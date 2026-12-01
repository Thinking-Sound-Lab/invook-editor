<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0040: Sign MCP clients in with Invook's own OAuth server

- Status: accepted
- Date: 2026-11-29

## Context

[ADR 0039](0039-agent-first-mcp-and-cli.md) made Invook a set of tools for people's own AI agents. claude.ai, ChatGPT, and Claude Code add a remote MCP server by its address and then sign the person in with OAuth 2.1. A pasted API key does not work in those apps.

The platform plan assumed Supabase Auth would issue the tokens, with a grant per client checked by the API. The `grants` table and the `client_id` claim check exist for that. But Supabase is not running in local mode or in the Docker stack, and the clients need a few things it does not control:

- the protected resource metadata `resource` must equal the address people type, `https://<api>/mcp`;
- every authorization response must carry `iss` (RFC 9207), which is what lets ChatGPT use its stable callback;
- the token endpoint must take form-encoded requests and rotate refresh tokens.

## Decision

The API is its own authorization server, with the API origin as the issuer. It serves:

- `/.well-known/oauth-protected-resource/mcp` (and the same document at the root path). The `resource` is `<origin>/mcp` and the authorization server is the origin.
- `/.well-known/oauth-authorization-server` (RFC 8414). It advertises `authorization_response_iss_parameter_supported: true`, S256 PKCE, and the `none` client authentication method.
- `POST /oauth/register`, for dynamic client registration (RFC 7591). Redirect URIs must be https, or http on a loopback host. A loopback redirect matches on any port, because Claude Code listens on a new port each time.
- `GET /oauth/authorize`. It checks the client and its redirect URI first, and refuses outright when either is wrong, so it can never be used as an open redirect. Other problems go back to the client as OAuth errors, with `iss`. A good request sends the browser to the web app's consent page.
- `POST /oauth/token`, for `authorization_code` with PKCE S256 and for `refresh_token`.

The consent page is `/authorize` in the web app. It signs the person in first if needed, says in plain words what the app may do, and calls `POST /v1/oauth/approve` or `POST /v1/oauth/deny`. Approving records a grant for the person and the client. The page cannot be framed by another site. A token issued to an app cannot approve another app.

Only grants are stored. Client ids, consent requests, codes, access tokens, and refresh tokens are signed with `INVOOK_OAUTH_SECRET` (HMAC-SHA256) and carry their own expiry:

| Signed item        | Lifetime   |
| ------------------ | ---------- |
| Consent request    | 15 minutes |
| Authorization code | 2 minutes  |
| Access token       | 1 hour     |
| Refresh token      | 30 days    |

Access tokens name `<origin>/mcp` as their audience. Each request checks that the grant is still active, so disconnecting an app ends every token it holds. The Connect page lists connected apps and disconnects them through `/v1/connections`. A client's name travels inside its client id, so the grants table needs no new column.

Codes and refresh tokens are single use. Each refresh returns a new refresh token, and the one it replaces stops working.

API keys stay for clients that cannot sign in, such as Cursor and `invook mcp`.

## Consequences

- **Reaching the server.** claude.ai and ChatGPT reach the server from the internet, so connecting them needs Invook at a public https address. Locally, Claude Code can sign in against `http://127.0.0.1:3000/mcp`.
- **The secret.** Production must set `INVOOK_OAUTH_SECRET` and share it between API processes. Without it, the secret comes from a per-process value, and sign-ins end when the process restarts.
- **Single use.** Codes and refresh tokens are marked used in the memory of one process. Running several API processes needs that record in the database, as does keeping it across a restart.
- **Registration.** Client ID Metadata Documents are not supported yet. Claude and ChatGPT fall back to dynamic registration, which creates one client per connection.
- **Supabase.** A Supabase access token that carries a `client_id` is still accepted when a grant matches. Supabase remains the sign-in for the web app.
