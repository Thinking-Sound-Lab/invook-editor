// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getConnInfo } from "@hono/node-server/conninfo";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { Hono, type Context } from "hono";
import {
  speechServiceFromEnv,
  storyReaderFromEnv,
  type SpeechService,
  type StoryReader,
} from "@invook/ai-models";
import { matchRest } from "@invook/contract";
import { editingTool } from "@invook/editor";
import {
  callOperation,
  confirmPairing,
  createApiKey,
  InvookError,
  issueDevKey,
  OAuthServer,
  ownedAsset,
  pollPairing,
  principalFromApiKey,
  allowedExportSize,
  requireAgentAccess,
  requireAgents,
  startPairing,
  type BillingConfig,
  type Platform,
} from "@invook/core";
import type { Principal, TokenVerifier } from "@invook/ports";
import { permissions, type Permission } from "@invook/schema";
import { billingFromEnv } from "./billing-config.js";
import { billingRoutes } from "./billing-routes.js";
import { editorRoutes, sendFile } from "./editor-routes.js";
import { createLocalPlatform, uploadIsValid } from "./local.js";
import { errorFields, type Logger } from "./log.js";
import { handleMcp } from "./mcp.js";
import { isPublicOAuthPath, oauthRoutes } from "./oauth-routes.js";
import { Preparations } from "./preparations.js";
import { ProjectWorkspaces, requireEditingPermission } from "./project-workspaces.js";
import { requestFields, requestLog } from "./request-log.js";

export type RequestActor =
  { readonly kind: "system" } | { readonly kind: "user"; readonly userId: string };

export interface AppOptions {
  readonly platform?: Platform;
  /**
   * One platform per request actor. User actors run as the `authenticated`
   * role so Postgres policies enforce tenancy. System actors run job and
   * pairing paths. When this is set, `platform` is not used.
   */
  readonly openPlatform?: (actor: RequestActor) => Platform;
  readonly tokenVerifier?: TokenVerifier;
  readonly dev?: boolean;
  /** With dev on, also issue dev keys to private network addresses, such as a container's gateway. */
  readonly devTrustPrivateNetwork?: boolean;
  readonly origin?: string;
  readonly webOrigin?: string;
  readonly uploadSecret?: string;
  /** Word times for the editing tools. Read from the environment when omitted; null turns them off. */
  readonly speech?: SpeechService | null;
  /**
   * Reads the transcripts for the rough cut: retakes across takes, and the
   * order. Read from the environment when omitted; null turns it off.
   */
  readonly story?: StoryReader | null;
  /** Signs links that play a render without signing in. Defaults to the upload secret. */
  readonly mediaSecret?: string;
  /**
   * Signs OAuth client ids, codes and tokens for MCP clients. Set it in
   * production (INVOOK_OAUTH_SECRET) so sign-ins survive a restart and work
   * across API processes. Derived from the media secret when omitted.
   */
  readonly oauthSecret?: string;
  /** Editing workspaces for the MCP and REST editing tools. Built from the options when omitted. */
  readonly projectWorkspaces?: ProjectWorkspaces;
  /**
   * Paid plans for the in-memory platform made here (ADR 0050). Read from the
   * environment when omitted; null sells nothing and limits nothing. A given
   * `platform` or `openPlatform` carries its own.
   */
  readonly billing?: BillingConfig | null;
  /** Where requests, errors and the first pass's steps are logged. */
  readonly logger: Logger;
}

/** How long a render link from the editing tools keeps working. */
const MEDIA_LINK_MS = 7 * 24 * 60 * 60 * 1000;

function signMedia(secret: string, assetId: string, expires: number): string {
  return createHmac("sha256", secret).update(`media.${assetId}.${expires}`).digest("base64url");
}

function mediaIsValid(secret: string, assetId: string, expires: string, token: string): boolean {
  const expiresAt = Number(expires);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) {
    return false;
  }
  const expected = Buffer.from(signMedia(secret, assetId, expiresAt));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const rejectedUploadSecret = "local-upload-secret";

function acceptUploadSecret(value: string | undefined): string | undefined {
  if (!value || value === rejectedUploadSecret) {
    return undefined;
  }
  return value;
}

function devKeyFromLoopback(context: Context, trustPrivateNetwork = false): boolean {
  try {
    const address = getConnInfo(context).remote.address;
    return isLoopback(address) || (trustPrivateNetwork && isPrivateNetwork(address));
  } catch {
    // app.request() has no socket. pnpm dev binds 127.0.0.1, so a missing
    // address is an in-process call rather than a remote interface.
    return true;
  }
}

/**
 * RFC 1918 and IPv6 unique-local addresses. In a container, a request from the
 * host's browser arrives from the container network's gateway, not loopback.
 */
export function isPrivateNetwork(address: string | undefined): boolean {
  if (!address) {
    return false;
  }
  const normalized = address.toLowerCase().replace(/^::ffff:/, "");
  if (/^f[cd][0-9a-f]{2}:/.test(normalized)) {
    return true;
  }
  const octets = normalized.split(".").map((octet) => Number(octet));
  if (
    octets.length !== 4 ||
    !octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255)
  ) {
    return false;
  }
  const [a, b] = octets as [number, number, number, number];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function isLoopback(address: string | undefined): boolean {
  if (!address) {
    return false;
  }
  const normalized = address.toLowerCase().replace(/^::ffff:/, "");
  if (normalized === "::1") {
    return true;
  }
  const numbers = normalized.split(".").map((octet) => Number(octet));
  return (
    numbers.length === 4 &&
    numbers.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255) &&
    numbers[0] === 127
  );
}

const statuses: Record<string, number> = {
  E_VALIDATION: 400,
  E_UNAUTHORIZED: 401,
  E_FORBIDDEN: 403,
  E_NOT_FOUND: 404,
  E_CONFLICT: 409,
  E_PAYMENT_REQUIRED: 402,
};

export function createApp(options: AppOptions): Hono {
  const log = options.logger;
  const origin = options.origin ?? process.env.INVOOK_ORIGIN ?? "http://127.0.0.1:3000";
  const webOrigin = options.webOrigin ?? process.env.INVOOK_WEB_ORIGIN ?? "http://127.0.0.1:5173";
  const dev = options.dev ?? process.env.INVOOK_DEV === "1";
  // Only for a dev API in a container whose port is published on loopback.
  const trustPrivateNetwork =
    options.devTrustPrivateNetwork ?? process.env.INVOOK_DEV_TRUST_PRIVATE_NETWORK === "1";
  const configuredSecret = acceptUploadSecret(
    options.uploadSecret ?? process.env.INVOOK_UPLOAD_SECRET,
  );
  // An in-memory platform made here signs upload URLs with a secret of its own,
  // so the upload route has to check them with that same secret.
  const ownsPlatform = options.openPlatform === undefined && options.platform === undefined;
  const uploadSecret = ownsPlatform
    ? (configuredSecret ?? randomBytes(32).toString("base64url"))
    : configuredSecret;
  const fallback =
    options.openPlatform === undefined
      ? (options.platform ??
        createLocalPlatform({
          origin,
          webOrigin,
          uploadSecret: uploadSecret ?? "",
          billing: options.billing === undefined ? billingFromEnv(process.env) : options.billing,
        }))
      : options.platform;
  const use = (actor: RequestActor): Platform => {
    if (options.openPlatform) {
      return options.openPlatform(actor);
    }
    if (!fallback) {
      throw new Error("The API has no platform");
    }
    return fallback;
  };
  const verifier = options.tokenVerifier ?? {
    async verify() {
      return null;
    },
  };
  const speech = options.speech === undefined ? speechServiceFromEnv(process.env) : options.speech;
  const story = options.story === undefined ? storyReaderFromEnv(process.env) : options.story;
  const mediaSecret =
    options.mediaSecret ??
    acceptUploadSecret(process.env.INVOOK_MEDIA_SECRET) ??
    uploadSecret ??
    randomBytes(32).toString("base64url");
  const oauth = new OAuthServer({
    issuer: origin,
    secret:
      options.oauthSecret ??
      acceptUploadSecret(process.env.INVOOK_OAUTH_SECRET) ??
      createHmac("sha256", mediaSecret).update("oauth").digest("base64url"),
    consentPage: `${webOrigin}/authorize`,
  });
  const workspaces =
    options.projectWorkspaces ??
    new ProjectWorkspaces({
      speech,
      story,
      watchUrl: (assetId) => {
        const expires = Date.now() + MEDIA_LINK_MS;
        const query = new URLSearchParams({
          expires: String(expires),
          token: signMedia(mediaSecret, assetId, expires),
        });
        return `${origin}/v1/media/${encodeURIComponent(assetId)}?${query.toString()}`;
      },
      uploadPage: (projectId) => `${webOrigin}/upload?project=${encodeURIComponent(projectId)}`,
      log,
    });
  const preparations = new Preparations(workspaces, log);
  // Which keys the server found, so a deploy missing one shows it in the logs.
  log.info("api.features", {
    transcribes: workspaces.canTranscribe(),
    readsStory: workspaces.canReadStory(),
  });
  const app = new Hono();
  const allowedOrigins = new Set(
    [origin, webOrigin].filter((value) => value.length > 0).flatMap(loopbackTwins),
  );
  // An error no route expected: logged, so the server's failures can be found.
  const fail = (context: Context, error: unknown): Response => {
    if (!(error instanceof InvookError)) {
      log.error("error", { ...requestFields(context), ...errorFields(error) });
    }
    return failure(context, error);
  };
  // Hono's own answers, with a log line for the unexpected ones.
  app.onError((error, context) => {
    if (error instanceof HTTPException) {
      return error.getResponse();
    }
    log.error("error", { ...requestFields(context), ...errorFields(error) });
    return context.text("Internal Server Error", 500);
  });
  app.use("*", requestLog(log));
  app.use(
    "*",
    cors({
      // Discovery, registration and tokens are for any client; the rest only for Invook's own pages.
      origin: (requestOrigin, context) =>
        isPublicOAuthPath(context.req.path)
          ? requestOrigin || "*"
          : allowedOrigins.has(requestOrigin)
            ? requestOrigin
            : null,
      allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      allowHeaders: ["Authorization", "Content-Type", "Range"],
      // The editor exports in the browser and reads uploads by byte range.
      exposeHeaders: ["Content-Range", "Content-Length", "Accept-Ranges"],
      maxAge: 600,
    }),
  );

  // AI agents (API keys, OAuth clients) use the API only while the plan includes
  // them, checked on every request so a key made during a trial stops with it
  // (ADR 0050). The web app's own sign-ins pass straight through.
  app.use("/v1/*", async (context, next) => {
    const header = context.req.header("authorization");
    if (!header) {
      return next();
    }
    const principal = await authenticate(use, verifier, oauth, header, false);
    if (principal) {
      try {
        await requireAgentAccess(use({ kind: "user", userId: principal.userId }), principal);
      } catch (error) {
        return fail(context, error);
      }
    }
    return next();
  });

  app.get("/health", (context) => context.json({ status: "ok" }));
  oauthRoutes(app, {
    oauth,
    use,
    session: (header) => authenticate(use, verifier, oauth, header, false),
    unauthorized: (context) => unauthorized(context, origin),
  });

  app.use("/mcp", async (context, next) => {
    if (!originAllowed(context.req.header("origin"), origin)) {
      return context.json({ error: "origin" }, 403);
    }
    return next();
  });
  app.post("/mcp", async (context) => {
    const principal = await authenticate(
      use,
      verifier,
      oauth,
      context.req.header("authorization"),
      true,
    );
    if (!principal) {
      return unauthorized(context, origin);
    }
    const platform = use({ kind: "user", userId: principal.userId });
    try {
      await requireAgents(platform, principal.userId);
    } catch (error) {
      return fail(context, error);
    }
    return handleMcp(platform, principal, workspaces, context.req.raw);
  });

  app.put("/v1/uploads/:assetId", async (context) => {
    const assetId = context.req.param("assetId");
    const expires = context.req.query("expires") ?? "";
    const token = context.req.query("token") ?? "";
    if (!uploadSecret || !uploadIsValid(uploadSecret, assetId, expires, token)) {
      return context.json(
        { error: { code: "E_UNAUTHORIZED", message: "The upload URL is not valid" } },
        401,
      );
    }
    const asset = await use({ kind: "system" }).assets.get(assetId);
    if (!asset?.originalKey) {
      return context.json(
        { error: { code: "E_NOT_FOUND", message: "The upload does not exist" } },
        404,
      );
    }
    // A finished upload was measured and counted; its URL cannot replace it.
    if (asset.status !== "uploading") {
      return context.json(
        { error: { code: "E_CONFLICT", message: "This upload is already finished" } },
        409,
      );
    }
    const body = new Uint8Array(await context.req.arrayBuffer());
    if (body.byteLength > asset.sizeBytes) {
      return context.json(
        { error: { code: "E_VALIDATION", message: "The body is larger than the reserved size" } },
        400,
      );
    }
    await use({ kind: "system" }).blobs.put(
      asset.originalKey,
      body,
      context.req.header("content-type") ?? asset.contentType,
    );
    return context.json({ assetId, bytes: body.byteLength });
  });

  app.post("/v1/pairing", async (context) => {
    const body = await readJson(context.req.raw);
    const asked = Array.isArray(body.permissions)
      ? body.permissions.filter(isPermission)
      : undefined;
    return context.json(await startPairing(use({ kind: "system" }), asked));
  });
  app.get("/v1/pairing/:code", async (context) => {
    try {
      return context.json(await pollPairing(use({ kind: "system" }), context.req.param("code")));
    } catch (error) {
      return fail(context, error);
    }
  });
  app.post("/v1/pairing/:code/confirm", async (context) => {
    const principal = await authenticate(
      use,
      verifier,
      oauth,
      context.req.header("authorization"),
      false,
    );
    if (!principal) {
      return unauthorized(context, origin);
    }
    try {
      // The CLI is an agent client: pairing it is part of the plans with agents.
      await requireAgents(use({ kind: "user", userId: principal.userId }), principal.userId);
      return context.json(
        await confirmPairing(use({ kind: "system" }), principal, context.req.param("code")),
      );
    } catch (error) {
      return fail(context, error);
    }
  });

  // An API key for an AI client, made from the Connect page.
  app.post("/v1/keys", async (context) => {
    const principal = await authenticate(
      use,
      verifier,
      oauth,
      context.req.header("authorization"),
      false,
    );
    if (!principal) {
      return unauthorized(context, origin);
    }
    try {
      const platform = use({ kind: "user", userId: principal.userId });
      await requireAgents(platform, principal.userId);
      return context.json(await createApiKey(platform, principal));
    } catch (error) {
      return fail(context, error);
    }
  });

  if (dev) {
    app.post("/v1/dev/keys", async (context) => {
      if (!devKeyFromLoopback(context, trustPrivateNetwork)) {
        return context.json(
          { error: { code: "E_FORBIDDEN", message: "Dev keys are only issued to loopback" } },
          403,
        );
      }
      const body = await readJson(context.req.raw);
      const email = typeof body.email === "string" ? body.email : undefined;
      const displayName = typeof body.displayName === "string" ? body.displayName : undefined;
      return context.json(
        await issueDevKey(use({ kind: "system" }), {
          ...(email ? { email } : {}),
          ...(displayName ? { displayName } : {}),
        }),
      );
    });
  }

  app.get("/v1/assets/:assetId/media", async (context) => {
    const principal = await authenticate(
      use,
      verifier,
      oauth,
      context.req.header("authorization"),
      false,
    );
    if (!principal) {
      return unauthorized(context, origin);
    }
    try {
      const platform = use({ kind: "user", userId: principal.userId });
      const asset = await ownedAsset(platform, principal, context.req.param("assetId"));
      if (!asset.originalKey) {
        return context.json(
          { error: { code: "E_NOT_FOUND", message: "The video is not ready" } },
          404,
        );
      }
      const filename = asset.filename.replace(/["\r\n\\]/g, "");
      return await sendFile(
        await workspaces.mediaFile(platform, asset),
        context.req.header("range"),
        {
          "content-type": asset.contentType || "video/mp4",
          "content-disposition": `inline; filename="${filename}"`,
          "cache-control": "private, no-store",
        },
      );
    } catch (error) {
      return fail(context, error);
    }
  });

  // A render link from the editing tools: it plays (or, with download=1, saves) without signing in.
  app.get("/v1/media/:assetId", async (context) => {
    const assetId = context.req.param("assetId");
    if (
      !mediaIsValid(
        mediaSecret,
        assetId,
        context.req.query("expires") ?? "",
        context.req.query("token") ?? "",
      )
    ) {
      return context.json(
        {
          error: { code: "E_UNAUTHORIZED", message: "This video link is not valid or has expired" },
        },
        401,
      );
    }
    const system = use({ kind: "system" });
    const asset = await system.assets.get(assetId);
    if (!asset?.originalKey) {
      return context.json({ error: { code: "E_NOT_FOUND", message: "The video is gone" } }, 404);
    }
    try {
      if (context.req.query("preview") === "1") {
        if (asset.kind !== "video") throw new Error("A preview requires a video.");
        const path = await workspaces.previews.get(system.blobs, asset.projectId, asset.id, () =>
          workspaces.mediaFile(system, asset),
        );
        return await sendFile(path, context.req.header("range"), {
          "content-type": "video/mp4",
          "cache-control": "private, max-age=3600",
        });
      }
      const filename = asset.filename.replace(/["\r\n\\]/g, "");
      const disposition = context.req.query("download") === "1" ? "attachment" : "inline";
      // A signed link names one stored file that never changes, so the browser may keep it.
      return await sendFile(
        await workspaces.mediaFile(system, asset),
        context.req.header("range"),
        {
          "content-type": asset.contentType || "video/mp4",
          "content-disposition": `${disposition}; filename="${filename}"`,
          "cache-control": "private, max-age=3600",
        },
      );
    } catch (error) {
      return fail(context, error);
    }
  });

  // The editing tools over REST, for the CLI and the SDK. MCP clients use /mcp.
  app.post("/v1/projects/:projectId/edit/:tool", async (context) => {
    const principal = await authenticate(
      use,
      verifier,
      oauth,
      context.req.header("authorization"),
      false,
    );
    if (!principal) {
      return unauthorized(context, origin);
    }
    try {
      const tool = editingTool(context.req.param("tool"));
      if (!tool) {
        throw new InvookError(
          "E_NOT_FOUND",
          `There is no editing tool called ${context.req.param("tool")}`,
        );
      }
      requireEditingPermission(principal, tool);
      const platform = use({ kind: "user", userId: principal.userId });
      const input = await readJson(context.req.raw);
      if (tool.name === "render") {
        // Above the plan's cap the original size becomes 1080p (ADR 0050).
        input.size = await allowedExportSize(
          platform,
          principal.userId,
          String(input.size ?? "1080p"),
        );
      }
      const workspace = await workspaces.open(platform, principal, context.req.param("projectId"));
      const result = await tool.run(workspace, input);
      return context.json({
        text: result.text,
        images: (result.images ?? []).map((image) => ({
          label: image.label,
          jpeg: Buffer.from(image.jpeg).toString("base64"),
        })),
        ...(result.draft ? { draft: result.draft } : {}),
        ...(result.render ? { render: result.render } : {}),
        ...(result.isError ? { isError: true } : {}),
      });
    } catch (error) {
      return fail(context, error);
    }
  });

  billingRoutes(app, {
    use,
    session: (header) => authenticate(use, verifier, oauth, header, false),
    unauthorized: (context) => unauthorized(context, origin),
    fail,
  });

  editorRoutes(app, {
    use,
    session: (header) => authenticate(use, verifier, oauth, header, false),
    unauthorized: (context) => unauthorized(context, origin),
    fail,
    workspaces,
    preparations,
  });

  app.all("/v1/*", async (context) => {
    const principal = await authenticate(
      use,
      verifier,
      oauth,
      context.req.header("authorization"),
      false,
    );
    if (!principal) {
      return unauthorized(context, origin);
    }
    const matched = matchRest(context.req.method, new URL(context.req.url).pathname);
    if (!matched) {
      return context.json({ error: { code: "E_NOT_FOUND", message: "No such route" } }, 404);
    }
    const body = context.req.method === "GET" ? {} : await readJson(context.req.raw);
    const query = coerceQuery(context.req.query());
    try {
      const result = await callOperation(
        use({ kind: "user", userId: principal.userId }),
        principal,
        matched.operation.tool,
        {
          ...query,
          ...body,
          ...matched.params,
        },
      );
      return context.json(result);
    } catch (error) {
      return fail(context, error);
    }
  });

  return app;
}

async function authenticate(
  use: (actor: RequestActor) => Platform,
  verifier: TokenVerifier,
  oauth: OAuthServer,
  header: string | undefined,
  requireClient: boolean,
): Promise<Principal | null> {
  const token = header?.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) {
    return null;
  }
  if (token.startsWith("inv_")) {
    return principalFromApiKey(use({ kind: "system" }), token);
  }
  // An AI client signed in through Invook's own authorization server.
  const access = oauth.readAccessToken(token);
  if (access) {
    return oauth.principal(use({ kind: "user", userId: access.uid }), access);
  }
  const verified = await verifier.verify(token);
  if (!verified) {
    return null;
  }
  if (requireClient && !verified.clientId) {
    return null;
  }
  if (verified.clientId) {
    const grant = await use({ kind: "user", userId: verified.userId }).grants.getActive(
      verified.userId,
      verified.clientId,
    );
    if (!grant) {
      return null;
    }
    return {
      userId: verified.userId,
      email: verified.email,
      clientId: verified.clientId,
      permissions: grant.permissions,
      tokenKind: "supabase",
    };
  }
  return {
    userId: verified.userId,
    email: verified.email,
    clientId: null,
    permissions: [...permissions],
    tokenKind: "supabase",
  };
}

function unauthorized(
  context: {
    json: (body: unknown, status: number) => Response;
    header: (name: string, value: string) => void;
  },
  origin: string,
): Response {
  context.header(
    "WWW-Authenticate",
    `Bearer realm="invook", resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
  );
  return context.json(
    { error: { code: "E_UNAUTHORIZED", message: "Sign in or send an API key" } },
    401,
  );
}

function failure(
  context: { json: (body: unknown, status: number) => Response },
  error: unknown,
): Response {
  if (error instanceof InvookError) {
    return context.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.lint.length > 0 ? { lint: error.lint } : {}),
        },
      },
      statuses[error.code] ?? 400,
    );
  }
  return context.json(
    { error: { code: "E_VALIDATION", message: "The request could not be completed" } },
    400,
  );
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (!text) {
    return {};
  }
  const parsed = JSON.parse(text) as unknown;
  return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

function coerceQuery(query: Record<string, string>): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(query)) {
    if (key === "limit" || key === "waitSeconds") {
      output[key] = Number(value);
    } else if (value === "true" || value === "false") {
      output[key] = value === "true";
    } else {
      output[key] = value;
    }
  }
  return output;
}

function loopbackTwins(value: string): string[] {
  const swapped = value.includes("://127.0.0.1")
    ? value.replace("://127.0.0.1", "://localhost")
    : value.replace("://localhost", "://127.0.0.1");
  return swapped === value ? [value] : [value, swapped];
}

function originAllowed(originHeader: string | undefined, appOrigin: string): boolean {
  if (!originHeader) {
    return true;
  }
  if (originHeader === appOrigin) {
    return true;
  }
  try {
    const url = new URL(originHeader);
    return url.hostname === "localhost" || url.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && (permissions as readonly string[]).includes(value);
}
