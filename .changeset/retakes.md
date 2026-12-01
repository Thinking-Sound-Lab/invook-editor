---
"@invook/ai-models": minor
"@invook/api": minor
"@invook/core": minor
"@invook/editor": minor
"@invook/web": minor
---

The rough cut drops retakes. A language model (Claude Sonnet 5.5 with `ANTHROPIC_API_KEY`, else GPT-6.2 Sol with `OPENAI_API_KEY`, or `INVOOK_EDIT_MODEL`) reads each transcript for lines said twice, false starts, stumbles and asides like "let me say that again", and the cut keeps the last clean take. The result is stored per upload, so a video is read once. `rough_cut` takes `retakes` (default true) and lists them as `retake: "…"`, and the editor labels them `Retake` on the timeline so any can be put back.
