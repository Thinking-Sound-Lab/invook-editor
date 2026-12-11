// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createServer } from "node:http";
import { createRemoteSupabaseVerifier } from "@invook/auth-supabase";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { silentLogger } from "./log.js";
import { createLocalPlatform } from "./local.js";

const origin = "http://127.0.0.1:3000";

async function listen(handler: (request: Request) => Promise<Response> | Response): Promise<{
  url: string;
  close(): Promise<void>;
}> {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(chunk as Buffer);
    }
    const init: RequestInit = {
      method: req.method ?? "GET",
      headers: req.headers as Record<string, string>,
    };
    if (req.method !== "GET" && req.method !== "HEAD") {
      init.body = Buffer.concat(chunks);
    }
    const response = await handler(new Request(`http://127.0.0.1${req.url ?? "/"}`, init));
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("no port");
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}

describe("API authentication", () => {
  it("accepts an API key, refuses a bad one, and hides another user's project", async () => {
    const platform = createLocalPlatform({ origin, uploadSecret: "secret" });
    const app = createApp({ logger: silentLogger, platform, dev: true, origin });
    const first = await app.request("/v1/dev/keys", {
      method: "POST",
      body: JSON.stringify({ email: "a@example.com" }),
    });
    const second = await app.request("/v1/dev/keys", {
      method: "POST",
      body: JSON.stringify({ email: "b@example.com" }),
    });
    const userA = (await first.json()) as { token: string };
    const userB = (await second.json()) as { token: string };
    const created = await app.request("/v1/projects", {
      method: "POST",
      headers: { authorization: `Bearer ${userA.token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Private" }),
    });
    const project = (await created.json()) as { projectId: string };
    const denied = await app.request(`/v1/projects/${project.projectId}`, {
      headers: { authorization: `Bearer ${userB.token}` },
    });
    expect(denied.status).toBe(404);
    const missing = await app.request("/v1/whoami", {
      headers: { authorization: "Bearer inv_not_a_real_key" },
    });
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toContain("oauth-protected-resource");
  });

  it("pairs a CLI, then confirms the code once", async () => {
    const platform = createLocalPlatform({ origin, uploadSecret: "secret" });
    const app = createApp({ logger: silentLogger, platform, dev: true, origin });
    const key = (await (
      await app.request("/v1/dev/keys", { method: "POST", body: "{}" })
    ).json()) as { token: string };
    const started = (await (
      await app.request("/v1/pairing", { method: "POST", body: "{}" })
    ).json()) as {
      code: string;
      url: string;
    };
    expect(started.url).toBe(`http://127.0.0.1:5173/profile?code=${started.code}`);
    expect(await (await app.request(`/v1/pairing/${started.code}`)).json()).toMatchObject({
      status: "pending",
    });
    const confirmed = await app.request(`/v1/pairing/${started.code}/confirm`, {
      method: "POST",
      headers: { authorization: `Bearer ${key.token}` },
    });
    expect(confirmed.status).toBe(200);
    const ready = (await (await app.request(`/v1/pairing/${started.code}`)).json()) as {
      token: string;
    };
    const who = await app.request("/v1/whoami", {
      headers: { authorization: `Bearer ${ready.token}` },
    });
    expect(who.status).toBe(200);
    expect((await app.request(`/v1/pairing/${started.code}`)).status).toBe(404);
  });

  it("checks a Supabase token against a grant", async () => {
    const keys = await generateKeyPair("RS256");
    const jwk = await exportJWK(keys.publicKey);
    jwk.kid = "local";
    jwk.alg = "RS256";
    jwk.use = "sig";
    const jwks = await listen(() => Response.json({ keys: [jwk] }));
    const issuer = `${jwks.url}/auth/v1`;
    const platform = createLocalPlatform({ origin, uploadSecret: "secret" });
    const app = createApp({
      logger: silentLogger,
      platform,
      origin,
      tokenVerifier: createRemoteSupabaseVerifier({
        issuer,
        audience: origin,
        jwksUrl: `${jwks.url}/jwks`,
      }),
    });
    const sign = (claims: Record<string, string>) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: "RS256", kid: "local" })
        .setSubject("user_supabase")
        .setIssuer(issuer)
        .setAudience(origin)
        .setExpirationTime("1h")
        .sign(keys.privateKey);
    const userOnly = await sign({ email: "s@example.com" });
    expect(
      (await app.request("/v1/whoami", { headers: { authorization: `Bearer ${userOnly}` } }))
        .status,
    ).toBe(200);
    const clientToken = await sign({ email: "s@example.com", client_id: "claude" });
    expect(
      (
        await app.request("/mcp", {
          method: "POST",
          headers: {
            authorization: `Bearer ${clientToken}`,
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
        })
      ).status,
    ).toBe(401);
    await platform.grants.upsert({
      id: "grant_1",
      userId: "user_supabase",
      clientId: "claude",
      permissions: ["projects:read", "projects:write", "assets:write"],
      createdAt: platform.now(),
      revokedAt: null,
      lastSeenAt: null,
    });
    const allowed = await app.request("/v1/whoami", {
      headers: { authorization: `Bearer ${clientToken}` },
    });
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toMatchObject({ client: { id: "claude" } });
    await platform.grants.upsert({
      id: "grant_1",
      userId: "user_supabase",
      clientId: "claude",
      permissions: ["projects:read"],
      createdAt: platform.now(),
      revokedAt: platform.now(),
      lastSeenAt: null,
    });
    expect(
      (await app.request("/v1/whoami", { headers: { authorization: `Bearer ${clientToken}` } }))
        .status,
    ).toBe(401);
    await jwks.close();
  });
});
