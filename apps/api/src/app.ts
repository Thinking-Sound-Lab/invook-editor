// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { randomBytes } from "node:crypto";
import { getConnInfo } from "@hono/node-server/conninfo";
import { cors } from "hono/cors";
import { Hono, type Context } from "hono";
import { matchRest } from "@invook/contract";
import {
  callOperation,
  confirmPairing,
  InvookError,
  issueDevKey,
  ownedAsset,
  pollPairing,
  principalFromApiKey,
  runCutHarness,
  startPairing,
  type CutPlanner,
  type CutTranscriber,
  type Platform,
  type Transcript,
} from "@invook/core";
import type { Principal, TokenVerifier } from "@invook/ports";
import { permissions, type Permission } from "@invook/schema";
import { composition } from "./composition.js";
import { createLocalPlatform, uploadIsValid } from "./local.js";
import { handleMcp } from "./mcp.js";
import { mountPreviewRoutes } from "./preview.js";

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
  readonly origin?: string;
  readonly webOrigin?: string;
  readonly previewOrigin?: string;
  readonly uploadSecret?: string;
  readonly authorizationServers?: readonly string[];
  readonly heartbeatMs?: number;
  /** When omitted, the cut chat uses the deterministic stand-in. */
  readonly planCut?: CutPlanner;
  /** When omitted, no transcription binary or model is called. */
  readonly transcribe?: CutTranscriber;
  /** A fixture transcript. When set, transcription is not called. */
  readonly transcript?: Transcript | null;
}

const rejectedUploadSecret = "local-upload-secret";

function acceptUploadSecret(value: string | undefined): string | undefined {
  if (!value || value === rejectedUploadSecret) {
    return undefined;
  }
  return value;
}

function devKeyFromLoopback(context: Context): boolean {
  try {
    return isLoopback(getConnInfo(context).remote.address);
  } catch {
    // app.request() has no socket. pnpm dev binds 127.0.0.1, so a missing
    // address is an in-process call rather than a remote interface.
    return true;
  }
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
};

export function createApp(options: AppOptions = {}): Hono {
  const origin = options.origin ?? process.env.INVOOK_ORIGIN ?? "http://127.0.0.1:3000";
  const dev = options.dev ?? process.env.INVOOK_DEV === "1";
  const uploadSecret = acceptUploadSecret(options.uploadSecret ?? process.env.INVOOK_UPLOAD_SECRET);
  const fallback =
    options.openPlatform === undefined
      ? (options.platform ??
        createLocalPlatform({
          origin,
          uploadSecret: uploadSecret ?? randomBytes(32).toString("base64url"),
          ...(options.webOrigin ? { webOrigin: options.webOrigin } : {}),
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
  const app = new Hono();
  const allowedOrigins = new Set(
    [
      origin,
      options.webOrigin ?? process.env.INVOOK_WEB_ORIGIN ?? "http://127.0.0.1:5173",
      options.previewOrigin ?? process.env.INVOOK_PREVIEW_ORIGIN ?? "http://127.0.0.1:5174",
    ]
      .filter((value) => value.length > 0)
      .flatMap(loopbackTwins),
  );
  app.use(
    "*",
    cors({
      origin: (requestOrigin) => (allowedOrigins.has(requestOrigin) ? requestOrigin : null),
      allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      allowHeaders: ["Authorization", "Content-Type"],
      maxAge: 600,
    }),
  );

  app.get("/health", (context) => context.json({ status: "ok" }));
  app.get("/.well-known/oauth-protected-resource", (context) =>
    context.json({
      resource: origin,
      authorization_servers: options.authorizationServers ?? [],
      bearer_methods_supported: ["header"],
    }),
  );

  app.use("/mcp", async (context, next) => {
    if (!originAllowed(context.req.header("origin"), origin)) {
      return context.json({ error: "origin" }, 403);
    }
    return next();
  });
  app.post("/mcp", async (context) => {
    const principal = await authenticate(use, verifier, context.req.header("authorization"), true);
    if (!principal) {
      return unauthorized(context, origin);
    }
    return handleMcp(use({ kind: "user", userId: principal.userId }), principal, context.req.raw);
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
    const principal = await authenticate(use, verifier, context.req.header("authorization"), false);
    if (!principal) {
      return unauthorized(context, origin);
    }
    try {
      return context.json(
        await confirmPairing(use({ kind: "system" }), principal, context.req.param("code")),
      );
    } catch (error) {
      return fail(context, error);
    }
  });

  if (dev) {
    app.post("/v1/dev/keys", async (context) => {
      if (!devKeyFromLoopback(context)) {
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

  mountPreviewRoutes(app, {
    use,
    ...(options.heartbeatMs !== undefined ? { heartbeatMs: options.heartbeatMs } : {}),
  });

  app.get("/v1/assets/:assetId/media", async (context) => {
    const principal = await authenticate(use, verifier, context.req.header("authorization"), false);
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
      const stored = await platform.blobs.get(asset.originalKey);
      if (!stored) {
        return context.json(
          { error: { code: "E_NOT_FOUND", message: "The video is not ready" } },
          404,
        );
      }
      const filename = asset.filename.replace(/["\r\n\\]/g, "");
      const bytes = new Uint8Array(stored.body.byteLength);
      bytes.set(stored.body);
      return context.body(bytes, 200, {
        "content-type": stored.contentType || asset.contentType || "video/mp4",
        "content-disposition": `inline; filename="${filename}"`,
        "cache-control": "private, no-store",
      });
    } catch (error) {
      return fail(context, error);
    }
  });

  app.post("/v1/cut/chat", async (context) => {
    const principal = await authenticate(use, verifier, context.req.header("authorization"), false);
    if (!principal) {
      return unauthorized(context, origin);
    }
    const body = await readJson(context.req.raw);
    const assetId = typeof body.assetId === "string" ? body.assetId : "";
    const message = typeof body.message === "string" ? body.message : "";
    try {
      const result = await runCutHarness(
        use({ kind: "user", userId: principal.userId }),
        principal,
        {
          assetId,
          message,
          ...(options.planCut ? { plan: options.planCut } : {}),
          ...(options.transcribe ? { transcribe: options.transcribe } : {}),
          ...(options.transcript !== undefined ? { transcript: options.transcript } : {}),
        },
      );
      return context.json(result);
    } catch (error) {
      return fail(context, error);
    }
  });

  app.all("/v1/*", async (context) => {
    const principal = await authenticate(use, verifier, context.req.header("authorization"), false);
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
    `Bearer realm="invook", resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
  );
  return context.json(
    { error: { code: "E_UNAUTHORIZED", message: "Sign in or send an API key" } },
    401,
  );
}

function fail(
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

export { composition };
