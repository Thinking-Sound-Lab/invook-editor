// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash, randomBytes, createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import http from "node:http";

// Local stand-in for the OAuth shape in plan section 5.2. This is not Supabase
// and it does not speak for Claude, ChatGPT, Cursor, Claude Code, or Codex.

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const key = createPrivateKey(privateKey.export({ format: "pem", type: "pkcs8" }));
void publicKey;

function b64url(buffer) {
  return Buffer.from(buffer).toString("base64url");
}

function tokenFor(clientId) {
  const header = b64url(JSON.stringify({ alg: "EdDSA", typ: "JWT" }));
  const body = b64url(
    JSON.stringify({
      aud: "http://127.0.0.1/mcp",
      client_id: clientId,
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  );
  const signature = sign(null, Buffer.from(`${header}.${body}`), key);
  return `${header}.${body}.${b64url(signature)}`;
}

const clients = new Map();
const codes = new Map();

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, "http://127.0.0.1");
  if (request.method === "GET" && url.pathname === "/.well-known/oauth-protected-resource") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        resource: `${origin(request)}/mcp`,
        authorization_servers: [origin(request)],
      }),
    );
    return;
  }
  if (request.method === "POST" && url.pathname === "/mcp") {
    const header = request.headers.authorization ?? "";
    if (!header.startsWith("Bearer ")) {
      response.writeHead(401, {
        "www-authenticate": `Bearer resource_metadata="${origin(request)}/.well-known/oauth-protected-resource"`,
      });
      response.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ tool: "whoami", user: "local-stand-in", client: "measured-client" }));
    return;
  }
  if (request.method === "POST" && url.pathname === "/register") {
    const clientId = `client-${randomBytes(4).toString("hex")}`;
    clients.set(clientId, { clientId });
    response.writeHead(201, { "content-type": "application/json" });
    response.end(JSON.stringify({ client_id: clientId }));
    return;
  }
  if (request.method === "GET" && url.pathname === "/authorize") {
    const code = randomBytes(8).toString("hex");
    codes.set(code, {
      clientId: url.searchParams.get("client_id"),
      challenge: url.searchParams.get("code_challenge"),
      redirect: url.searchParams.get("redirect_uri"),
    });
    response.writeHead(302, { location: `${url.searchParams.get("redirect_uri")}?code=${code}` });
    response.end();
    return;
  }
  if (request.method === "POST" && url.pathname === "/token") {
    const body = await readBody(request);
    const params = new URLSearchParams(body);
    const saved = codes.get(params.get("code"));
    const digest = createHash("sha256").update(params.get("code_verifier")).digest();
    if (!saved || b64url(digest) !== saved.challenge) {
      response.writeHead(400);
      response.end(JSON.stringify({ error: "invalid_grant" }));
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ access_token: tokenFor(saved.clientId), token_type: "Bearer" }));
    return;
  }
  response.writeHead(404);
  response.end();
});

function origin(request) {
  return `http://${request.headers.host}`;
}

function readBody(request) {
  return new Promise((resolve) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
    });
    request.on("end", () => resolve(body));
  });
}

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const unauthenticated = await fetch(`${base}/mcp`, { method: "POST" });
const metadata = await fetch(`${base}/.well-known/oauth-protected-resource`);
const registered = await fetch(`${base}/register`, { method: "POST" });
const client = await registered.json();
const verifier = randomBytes(32).toString("base64url");
const challenge = b64url(createHash("sha256").update(verifier).digest());
const redirect = `${base}/callback`;
const authorize = await fetch(
  `${base}/authorize?client_id=${client.client_id}&code_challenge=${challenge}&code_challenge_method=S256&redirect_uri=${encodeURIComponent(redirect)}`,
  { redirect: "manual" },
);
const location = new URL(authorize.headers.get("location"));
const exchanged = await fetch(`${base}/token`, {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    grant_type: "authorization_code",
    code: location.searchParams.get("code"),
    code_verifier: verifier,
    client_id: client.client_id,
  }),
});
const tokens = await exchanged.json();
const authed = await fetch(`${base}/mcp`, {
  method: "POST",
  headers: { authorization: `Bearer ${tokens.access_token}` },
});
const tool = await authed.json();
server.close();

const result = {
  standIn: true,
  notSupabase: true,
  realClients: "not run",
  unauthenticatedStatus: unauthenticated.status,
  wwwAuthenticate: unauthenticated.headers.get("www-authenticate"),
  metadata: await metadata.json(),
  dynamicRegistration: client,
  authorizeStatus: authorize.status,
  tokenStatus: exchanged.status,
  whoamiStatus: authed.status,
  whoami: tool,
  pass:
    unauthenticated.status === 401 &&
    Boolean(unauthenticated.headers.get("www-authenticate")) &&
    exchanged.status === 200 &&
    authed.status === 200 &&
    tool.tool === "whoami",
};
console.log(JSON.stringify(result, null, 2));
const out = new URL("../../results/auth-standin.json", import.meta.url);
await import("node:fs/promises").then(({ writeFile, mkdir }) =>
  mkdir(new URL("../../results/", import.meta.url), { recursive: true }).then(() =>
    writeFile(out, JSON.stringify(result, null, 2)),
  ),
);
