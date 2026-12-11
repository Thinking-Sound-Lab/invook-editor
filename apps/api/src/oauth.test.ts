// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { silentLogger } from "./log.js";
import { createLocalPlatform } from "./local.js";

const origin = "http://127.0.0.1:3000";
const webOrigin = "http://127.0.0.1:5174";
const callback = "https://claude.ai/api/mcp/auth_callback";

function setup() {
  const platform = createLocalPlatform({ origin, webOrigin, uploadSecret: "secret" });
  const app = createApp({
    logger: silentLogger,
    platform,
    dev: true,
    origin,
    webOrigin,
    uploadSecret: "secret",
    oauthSecret: "oauth-test-secret",
  });
  return { app, platform };
}

async function signUp(app: ReturnType<typeof setup>["app"]): Promise<string> {
  const key = (await (
    await app.request("/v1/dev/keys", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ displayName: "Ada" }),
    })
  ).json()) as { token: string };
  return key.token;
}

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

function form(fields: Record<string, string>) {
  return {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  };
}

function mcp(token: string, method: string, params: object = {}) {
  return {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  };
}

describe("sign-in for MCP clients", () => {
  it("publishes discovery documents that point at Invook's own authorization server", async () => {
    const { app } = setup();
    const missing = await app.request("/mcp", mcp("", "tools/list"));
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toContain(
      `resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
    );
    for (const path of [
      "/.well-known/oauth-protected-resource/mcp",
      "/.well-known/oauth-protected-resource",
    ]) {
      const resource = (await (await app.request(path)).json()) as Record<string, unknown>;
      expect(resource).toMatchObject({
        resource: `${origin}/mcp`,
        authorization_servers: [origin],
      });
    }
    const server = (await (
      await app.request("/.well-known/oauth-authorization-server")
    ).json()) as Record<string, unknown>;
    expect(server).toMatchObject({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      authorization_response_iss_parameter_supported: true,
    });
    const preflight = await app.request("/oauth/token", {
      method: "OPTIONS",
      headers: { origin: "https://claude.ai", "access-control-request-method": "POST" },
    });
    expect(preflight.headers.get("access-control-allow-origin")).toBe("https://claude.ai");
  });

  it("registers a client, asks the person, and lets the client edit until it is disconnected", async () => {
    const { app } = setup();
    const session = await signUp(app);

    const refused = await app.request("/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Evil", redirect_uris: ["http://evil.example/cb"] }),
    });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toBe("invalid_redirect_uri");

    const registered = await app.request("/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Claude", redirect_uris: [callback] }),
    });
    expect(registered.status).toBe(201);
    const client = (await registered.json()) as { client_id: string };
    const { verifier, challenge } = pkce();
    const authorize = (extra: Record<string, string> = {}) =>
      app.request(
        `/oauth/authorize?${new URLSearchParams({
          response_type: "code",
          client_id: client.client_id,
          redirect_uri: callback,
          code_challenge: challenge,
          code_challenge_method: "S256",
          state: "s-123",
          resource: `${origin}/mcp`,
          ...extra,
        }).toString()}`,
      );

    // A redirect URI the client never registered is refused here, never redirected to.
    const elsewhere = await authorize({ redirect_uri: "https://evil.example/cb" });
    expect(elsewhere.status).toBe(400);
    // Other problems go back to the client, with the issuer named (RFC 9207).
    const plain = new URL(
      (await authorize({ code_challenge_method: "plain" })).headers.get("location")!,
    );
    expect(plain.origin + plain.pathname).toBe(callback);
    expect(plain.searchParams.get("error")).toBe("invalid_request");
    expect(plain.searchParams.get("iss")).toBe(origin);
    expect(plain.searchParams.get("state")).toBe("s-123");

    const consent = new URL((await authorize()).headers.get("location")!);
    expect(`${consent.origin}${consent.pathname}`).toBe(`${webOrigin}/authorize`);
    const request = consent.searchParams.get("request")!;
    const described = await (
      await app.request(`/v1/oauth/request?request=${encodeURIComponent(request)}`)
    ).json();
    expect(described).toEqual({
      clientName: "Claude",
      redirectHost: "claude.ai",
      permissions: ["projects:read", "projects:write", "assets:write"],
    });

    const approved = await app.request("/v1/oauth/approve", {
      method: "POST",
      headers: { authorization: `Bearer ${session}`, "content-type": "application/json" },
      body: JSON.stringify({ request }),
    });
    expect(approved.status).toBe(200);
    const back = new URL(((await approved.json()) as { redirect: string }).redirect);
    expect(back.origin + back.pathname).toBe(callback);
    expect(back.searchParams.get("state")).toBe("s-123");
    expect(back.searchParams.get("iss")).toBe(origin);
    const code = back.searchParams.get("code")!;

    const wrongVerifier = await app.request(
      "/oauth/token",
      form({
        grant_type: "authorization_code",
        code,
        redirect_uri: callback,
        client_id: client.client_id,
        code_verifier: pkce().verifier,
      }),
    );
    expect(wrongVerifier.status).toBe(400);
    expect(((await wrongVerifier.json()) as { error: string }).error).toBe("invalid_grant");

    const exchange = {
      grant_type: "authorization_code",
      code,
      redirect_uri: callback,
      client_id: client.client_id,
      code_verifier: verifier,
      resource: `${origin}/mcp`,
    };
    const issued = await app.request("/oauth/token", form(exchange));
    expect(issued.status).toBe(200);
    expect(issued.headers.get("cache-control")).toBe("no-store");
    const tokens = (await issued.json()) as {
      access_token: string;
      refresh_token: string;
      token_type: string;
      expires_in: number;
    };
    expect(tokens.token_type).toBe("Bearer");
    expect(tokens.expires_in).toBe(3600);
    // A code works once.
    expect((await app.request("/oauth/token", form(exchange))).status).toBe(400);

    const listed = await app.request("/mcp", mcp(tokens.access_token, "tools/list"));
    expect(listed.status).toBe(200);
    expect(await listed.text()).toContain("rough_cut");
    // A client cannot use its own token to approve another client.
    const sneaky = await app.request("/v1/oauth/approve", {
      method: "POST",
      headers: {
        authorization: `Bearer ${tokens.access_token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ request }),
    });
    expect(sneaky.status).toBe(400);

    const refreshed = (await (
      await app.request(
        "/oauth/token",
        form({
          grant_type: "refresh_token",
          refresh_token: tokens.refresh_token,
          client_id: client.client_id,
        }),
      )
    ).json()) as { access_token: string; refresh_token: string };
    expect(refreshed.refresh_token).not.toBe(tokens.refresh_token);
    // Refresh tokens rotate: the old one is spent.
    const replayed = await app.request(
      "/oauth/token",
      form({ grant_type: "refresh_token", refresh_token: tokens.refresh_token }),
    );
    expect(((await replayed.json()) as { error: string }).error).toBe("invalid_grant");

    const connections = (await (
      await app.request("/v1/connections", { headers: { authorization: `Bearer ${session}` } })
    ).json()) as { connections: { clientId: string; name: string }[] };
    expect(connections.connections.map((item) => item.name)).toEqual(["Claude"]);
    const removed = await app.request(
      `/v1/connections/${encodeURIComponent(connections.connections[0]!.clientId)}`,
      { method: "DELETE", headers: { authorization: `Bearer ${session}` } },
    );
    expect(await removed.json()).toMatchObject({ disconnected: true });
    expect((await app.request("/mcp", mcp(refreshed.access_token, "tools/list"))).status).toBe(401);
    const afterDisconnect = await app.request(
      "/oauth/token",
      form({ grant_type: "refresh_token", refresh_token: refreshed.refresh_token }),
    );
    expect(((await afterDisconnect.json()) as { error: string }).error).toBe("invalid_grant");
  });

  it("accepts a loopback redirect on any port, as Claude Code uses", async () => {
    const { app } = setup();
    const session = await signUp(app);
    const client = (await (
      await app.request("/oauth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Claude Code",
          redirect_uris: ["http://localhost:3118/callback"],
        }),
      })
    ).json()) as { client_id: string };
    const { verifier, challenge } = pkce();
    const redirect = "http://localhost:51234/callback";
    const consent = new URL(
      (
        await app.request(
          `/oauth/authorize?${new URLSearchParams({
            response_type: "code",
            client_id: client.client_id,
            redirect_uri: redirect,
            code_challenge: challenge,
            code_challenge_method: "S256",
          }).toString()}`,
        )
      ).headers.get("location")!,
    );
    const approved = (await (
      await app.request("/v1/oauth/approve", {
        method: "POST",
        headers: { authorization: `Bearer ${session}`, "content-type": "application/json" },
        body: JSON.stringify({ request: consent.searchParams.get("request") }),
      })
    ).json()) as { redirect: string };
    const back = new URL(approved.redirect);
    expect(back.port).toBe("51234");
    const issued = await app.request(
      "/oauth/token",
      form({
        grant_type: "authorization_code",
        code: back.searchParams.get("code")!,
        redirect_uri: redirect,
        client_id: client.client_id,
        code_verifier: verifier,
      }),
    );
    expect(issued.status).toBe(200);
  });
});
