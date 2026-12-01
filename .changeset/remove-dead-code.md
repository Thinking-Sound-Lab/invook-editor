---
"@invook/ai-models": patch
"@invook/api": minor
"@invook/contract": minor
"@invook/core": minor
"@invook/db-postgres": minor
"@invook/renderer": minor
"@invook/schema": minor
"@invook/ui": patch
"@invook/web": patch
---

Remove code nothing calls any more. The API no longer serves `POST /v1/cut/chat`. That old chat loop, its planners, and its transcription settings (`INVOOK_MODEL_API_KEY`, `INVOOK_TRANSCRIBE_BIN`, `INVOOK_TRANSCRIBE_API_KEY`) are gone, because the Cut page talks to the editing agent. Also removed are exports with no callers: `runCutHarness`, `keepCutSpans`, `keepSpansMedia`, `draftSummary`, `extractSpeechWav`, `operationByName`, `assertH264Encoder`, `ffmpegVersion`, `createPostgresRepositories`, `toJson`, `secondsToFrames`, `framesToSeconds`, `readProjectDocument`, and `MAX_MEDIA_BYTES`/`MAX_MEDIA_SECONDS`. The unused card and separator components are deleted too. The trim, drop, and export tools on REST, the CLI, and MCP are unchanged.
