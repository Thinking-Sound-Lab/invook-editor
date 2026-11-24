---
"@invook/api": minor
"@invook/contract": minor
"@invook/core": minor
"@invook/web": minor
---

The cut chat transcribes a phone video into words with times, then edits with the same trim, drop, and export tools. With no model key, a time range such as "cut 0:12 to 0:18" still uses the local stand-in. When a transcript is available, that stand-in can cut the words you name, for example "cut the part where I say we will circle back". With no transcription binary or key, nothing calls a transcription service; tests pass a fixture transcript.
