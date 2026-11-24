---
"@invook/api": minor
"@invook/cli": minor
"@invook/contract": minor
"@invook/core": minor
"@invook/renderer": minor
"@invook/web": minor
---

Home, Cut, and Profile are the main screens. Cut is a chat that uploads a phone video and asks ffmpeg to trim a range or drop a span and join what remains. The same trim, drop_span, and export_cut tools are on the CLI and the MCP server. With no model API key, a local stand-in runs those tools from an instruction such as "cut 0:12 to 0:18".
