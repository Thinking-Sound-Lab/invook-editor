<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0041: A talking-head editor in the web app

- Status: accepted. Exports moved to the device, with the server as the fallback, in [ADR 0043](0043-export-on-the-device.md). The rough cut became tight and the editor keeps pieces in story order in [ADR 0049](0049-tight-first-pass-in-story-order.md).
- Date: 2026-12-01

## Context

Invook is for people who record talking-head and UGC video. They want a first rough cut quickly, with every silence, filler word and pause gone, and then to fix it by eye. Describing each fix to an agent is slower than dragging an edge. [ADR 0039](0039-agent-first-mcp-and-cli.md) made the web app a companion to an agent, but the rough cut and the timeline it needs already exist in `@invook/editor`.

## Decision

The web app is the editor for talking-head video. The MCP servers and the CLI stay, and they edit the same timeline.

- **New video.** Upload takes one video or several.
  - Without `?project=`, it starts a project named after the first file. It reserves the files in name order, sends them all at once, and opens `/edit?project=<id>`.
  - With `?project=`, it adds to that project. `&then=edit` returns to the editor.
- **Rough cut before the editor opens.**
  - `POST /v1/projects/:projectId/prepare` starts `rough_cut` in the background on every video that still plays in full; `GET` on the same path says how it stands (`apps/api/src/preparations.ts`). The upload page starts it as soon as the files are in.
  - `/edit` waits on that pass, saying what it does and for how long, and opens the editor on the finished cut. The page can close meanwhile: the cut runs on the server, and opening the project again picks it up. A failed pass offers Try again, or the editor without the cut.
  - All new videos are cut in one call, so the language model reads every take together; a video added later is cut on its own. The pass lives in the API's memory, so a restart forgets one that was running and the next visit starts it again.
  - Leaving out `sourceId` now cuts every source on the timeline in one revision. Their transcriptions run at the same time.
  - When a transcription fails, that source is cut from the sound level and the reply says why.
- **Layout.** The editor is full screen and always dark, laid out like a phone video editor: a close button, the project name, the export size and Export on top; the preview; the time, play and undo on one row, with play over the playhead; the timeline; and a toolbar of icons with labels along the bottom.
  - With nothing selected the toolbar offers Add video, Split, Captions, Text and Show cuts. A selection swaps in a back button and that selection's own tools, such as Split, Trim start, Trim end and Delete for a piece.
  - Templates, zooms and motion graphics have no buttons in the editor; agents add them, and the editor shows them on the timeline to change or delete.
- **Timeline.** The playhead stays in the middle and the tracks slide under it. Scrolling or dragging the strip moves through the video.
  - Each kind of track has its own colour: video blue, its sound green, captions brown, text purple, zooms amber and motion teal. Layer tracks sit above the video.
  - A column of track buttons in the same colours sits at the left, and the strip slides under it. The sound's button mutes the preview.
  - A video track shows thumbnails with the video's name under them, and its sound shows the waveform. Each video plays in order, with its number at its start.
  - Cut parts are folded to a red mark until Show cuts draws them to scale, and show what they held: the filler said, the words, or the length of the pause.
  - Tapping a piece selects it in a yellow frame with a trim handle at each end. Split cuts the piece under the playhead in two, so either part can be trimmed or deleted alone; the saved timeline joins parts that still touch, since they play the same. Dragging a handle trims the piece, and the preview shows the frame at the edge. The toolbar or the arrow keys move a selected edge one frame on that video's frame grid, or ten with Shift.
  - Tapping a cut part offers Restore; double-click or Enter also puts it back. Delete removes a piece. The toolbar plays a selected piece's video earlier or later.
  - Undo and redo cover every change.
- **Preview.** The browser plays the cut from the uploaded files, with nothing rendered. Two video elements take turns: while one plays a piece, the other waits on the first frame of the next.
- **Saving.**
  - Changes save 0.7 s after they stop, as one `edit_timeline` call with `set_clips`.
  - Export saves first, then calls `render`. The rendered video plays and downloads from its signed link.
- **API.**
  - `GET /v1/projects/:projectId/editor` returns the videos and the clips. Each video comes with its frame rate, a signed link that supports seeking, and any word times already made, with filler marked.
  - `GET /v1/projects/:projectId/sources/:sourceId/peaks` returns 50 waveform values a second.
  - `GET /v1/projects/:projectId/sources/:sourceId/filmstrip` returns thumbnails, one at least every half second and at most 600, tiled in one JPEG.
  - `/v1/media/:assetId` and `/v1/assets/:assetId/media` stream from the API's copy of the file and honour one byte range.
- **Home** lists projects, and each opens in the editor.
- **Removed.** The Cut chat page and composer, `@invook/agent`, the agent lab, and the `/v1/agent/*` routes are deleted. So is the language-model code in `@invook/ai-models`, which now only makes word times. ADR 0039 had kept these in the code base.

## Consequences

- The editor keeps each video's pieces in source order. A cut from an agent that interleaves videos or plays a span twice is put back in source order the next time someone edits it in the web app.
- Filler words need word times. Without `DEEPGRAM_API_KEY` or `OPENAI_API_KEY`, the editor says so and cuts pauses from the sound level. Deepgram keeps filler words more reliably than whisper.
- The preview depends on the browser decoding the upload. When it cannot, the editor says so, and Export still works.
- A browser and an agent editing one project at once overwrite each other's cut; the last save wins.
- The API copies an upload to its disk the first time the editor plays it or draws its waveform.
