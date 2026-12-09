---
"@invook/api": minor
"@invook/web": minor
---

The rough cut runs on the server before the editor opens. `POST /v1/projects/:projectId/prepare` starts it in the background on every video that still plays in full, and `GET` says how it stands. The upload page starts it as soon as the files are in, and `/edit` shows what the cut is doing and for how long, then opens the editor on the finished cut. The page can close while it runs; a failed cut offers Try again, or the editor without the cut. The editor no longer runs the rough cut itself.
