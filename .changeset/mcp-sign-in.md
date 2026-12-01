---
"@invook/api": minor
"@invook/cli": minor
"@invook/contract": minor
"@invook/core": minor
"@invook/ports": minor
"@invook/renderer": minor
"@invook/web": minor
---

AI apps can now sign in to Invook. Add `<api>/mcp` as a custom connector in claude.ai or ChatGPT, or with `claude mcp add` in Claude Code. The app opens an Invook page where you choose Allow, and then it can edit your videos. There is no key to copy.

Invook runs its own OAuth 2.1 server for this, with dynamic client registration, PKCE, and refresh tokens that rotate. Its sign-in replies say which server sent them (RFC 9207). The Connect page lists connected apps and disconnects them. API keys remain for clients that cannot sign in.

The one-shot `trim`, `drop_span`, and `export_cut` tools are removed from MCP, REST, and the CLI, so agents cut through the timeline tools only.
