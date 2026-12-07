// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Context, Hono } from "hono";
import {
  InvookError,
  OAuthError,
  disconnect,
  listConnections,
  requireAgents,
  type OAuthServer,
  type Platform,
} from "@invook/core";
import type { Principal } from "@invook/ports";

/** Paths any origin may call from a browser: discovery, registration and the token endpoint. */
export function isPublicOAuthPath(path: string): boolean {
  return (
    path.startsWith("/.well-known/oauth-") || path === "/oauth/register" || path === "/oauth/token"
  );
}

const noStore = { "cache-control": "no-store", pragma: "no-cache" };

/**
 * The OAuth routes MCP clients use to sign in (RFC 8414, 9728, 7591, 6749
 * with PKCE), and the routes the web app's consent page and Connect page call.
 */
export function oauthRoutes(
  app: Hono,
  deps: {
    readonly oauth: OAuthServer;
    readonly use: (actor: { readonly kind: "user"; readonly userId: string }) => Platform;
    /** The signed-in person from an Authorization header, or null. */
    readonly session: (header: string | undefined) => Promise<Principal | null>;
    readonly unauthorized: (context: Context) => Response;
  },
): void {
  const { oauth, use, session } = deps;
  const resourceMetadata = (context: Context) => context.json(oauth.resourceMetadata());
  app.get("/.well-known/oauth-protected-resource", resourceMetadata);
  app.get("/.well-known/oauth-protected-resource/mcp", resourceMetadata);
  app.get("/.well-known/oauth-authorization-server", (context) => context.json(oauth.metadata()));

  app.post("/oauth/register", async (context) => {
    try {
      return context.json(oauth.register(await readBody(context)), 201, noStore);
    } catch (error) {
      return oauthFailure(context, error);
    }
  });

  app.get("/oauth/authorize", (context) => {
    try {
      const result = oauth.authorize(context.req.query());
      return context.redirect(result.url, 302);
    } catch (error) {
      const message =
        error instanceof OAuthError ? error.message : "This sign-in link is not valid.";
      return context.text(`Invook could not start this sign-in. ${message}`, 400);
    }
  });

  app.post("/oauth/token", async (context) => {
    try {
      const form = await readBody(context);
      const strings = Object.fromEntries(
        Object.entries(form).flatMap(([key, value]) =>
          typeof value === "string" ? [[key, value]] : [],
        ),
      );
      const tokens = await oauth.token((userId) => use({ kind: "user", userId }), strings);
      return context.json(tokens, 200, noStore);
    } catch (error) {
      return oauthFailure(context, error);
    }
  });

  // The consent page reads what it is approving, then approves or denies it.
  app.get("/v1/oauth/request", (context) => {
    try {
      return context.json(oauth.describe(context.req.query("request") ?? ""));
    } catch (error) {
      return failure(context, error);
    }
  });
  app.post("/v1/oauth/approve", async (context) => {
    const principal = await session(context.req.header("authorization"));
    if (!principal) {
      return deps.unauthorized(context);
    }
    try {
      const body = await readBody(context);
      const request = typeof body.request === "string" ? body.request : "";
      const platform = use({ kind: "user", userId: principal.userId });
      // Connecting an AI client is part of the plans with agents (ADR 0049).
      await requireAgents(platform, principal.userId);
      const redirect = await oauth.approve(platform, principal, request);
      return context.json({ redirect }, 200, noStore);
    } catch (error) {
      return failure(context, error);
    }
  });
  app.post("/v1/oauth/deny", async (context) => {
    try {
      const body = await readBody(context);
      return context.json({
        redirect: oauth.deny(typeof body.request === "string" ? body.request : ""),
      });
    } catch (error) {
      return failure(context, error);
    }
  });

  // Apps the person has connected, and disconnecting one.
  app.get("/v1/connections", async (context) => {
    const principal = await session(context.req.header("authorization"));
    if (!principal || principal.tokenKind === "oauth") {
      return deps.unauthorized(context);
    }
    return context.json({
      connections: await listConnections(
        use({ kind: "user", userId: principal.userId }),
        principal,
      ),
    });
  });
  app.delete("/v1/connections/:clientId", async (context) => {
    const principal = await session(context.req.header("authorization"));
    if (!principal || principal.tokenKind === "oauth") {
      return deps.unauthorized(context);
    }
    return context.json(
      await disconnect(
        use({ kind: "user", userId: principal.userId }),
        principal,
        context.req.param("clientId"),
      ),
    );
  });
}

/** JSON or form-encoded: RFC 6749 token requests are form-encoded, registration is JSON. */
async function readBody(context: Context): Promise<Record<string, unknown>> {
  const type = context.req.header("content-type") ?? "";
  if (type.includes("application/x-www-form-urlencoded") || type.includes("multipart/form-data")) {
    return (await context.req.parseBody()) as Record<string, unknown>;
  }
  const text = await context.req.text();
  if (!text) {
    return {};
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    throw new OAuthError("invalid_request", "The body is not valid JSON or form data.");
  }
}

/** RFC 6749 §5.2 error body. */
function oauthFailure(context: Context, error: unknown): Response {
  if (error instanceof OAuthError) {
    return context.json(
      { error: error.code, error_description: error.message },
      error.code === "invalid_client" ? 401 : 400,
      noStore,
    );
  }
  return context.json(
    { error: "server_error", error_description: "The request could not be completed." },
    500,
    noStore,
  );
}

/** The API's own error body, for the routes the web app calls. */
function failure(context: Context, error: unknown): Response {
  if (error instanceof OAuthError) {
    return context.json({ error: { code: error.code, message: error.message } }, 400);
  }
  if (error instanceof InvookError) {
    return context.json(
      { error: { code: error.code, message: error.message } },
      error.code === "E_PAYMENT_REQUIRED" ? 402 : 400,
    );
  }
  return context.json(
    { error: { code: "E_VALIDATION", message: "The request could not be completed" } },
    400,
  );
}
