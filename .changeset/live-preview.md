---
"@invook/api": minor
"@invook/contract": minor
"@invook/core": minor
"@invook/ops": minor
"@invook/player": minor
"@invook/ports": minor
"@invook/preview-host": minor
"@invook/runtime": minor
"@invook/web": minor
---

The live preview plays a project in the browser and keeps playing while an agent edits it. Patches arrive on an SSE stream that resumes from the last revision. Clips are reconciled by id, so an unchanged clip keeps its picture and playback state. The timeline is view-only. A share link is an unguessable token that can be revoked.
