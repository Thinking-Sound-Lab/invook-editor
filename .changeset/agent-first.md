---
"@invook/api": minor
"@invook/cli": minor
"@invook/contract": minor
"@invook/core": minor
"@invook/editor": minor
"@invook/schema": minor
"@invook/web": minor
---

Invook is now agent first: you edit from your own Claude, ChatGPT, Cursor or other MCP client. The editing tools are in a new `@invook/editor` package and work in three places. The hosted MCP server at `/mcp` takes a `projectId` and keeps the timeline with the project. `invook mcp --local` edits files on your computer without uploading them. `invook edit <tool>` runs the same tools from a terminal. The tools are transcript, pauses, shot changes, frames, rough cut, timeline edits and render. `render` replies with a signed link that plays and downloads the video. The website drops the Cut chat. It now has Upload, for videos an agent asks for, and Connect, which makes an API key and shows each client's setup.
