---
"@invook/ai-models": minor
"@invook/api": minor
"@invook/editor": minor
"@invook/renderer": minor
"@invook/web": minor
---

The web app is a talking-head editor. New video uploads one take or several and opens the editor, which cuts every silence, filler word and pause, then shows the cut on a full-screen, dark timeline laid out like a phone video editor: a centred playhead, a thumbnail video track and a waveform audio track, and a toolbar that follows the selection. Drag a piece's handle to trim it to the frame, step it a frame at a time, put back any cut part, remove a piece, reorder takes, and undo. The preview plays the cut from the uploads with no render, and Export renders the mp4. `rough_cut` without `sourceId` cuts every source at once, and falls back to the sound level when a transcription fails. The API adds `GET /v1/projects/:projectId/editor`, waveform peaks and filmstrip thumbnails, and video links support byte ranges. Home lists projects. The Cut chat, `@invook/agent`, the agent lab, the `/v1/agent/*` routes and the chat models are removed.
