<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0045: Editable layers on the timeline, starting with captions and zooms

- Status: accepted. The one-track-per-kind model and the caption styles in code are replaced by generic tracks, items and presets as data in [ADR 0046](0046-tracks-and-items.md).
- Date: 2026-12-05

## Context

Cleaning a take is not enough to sell on its own: Gling and Descript already cut silences and filler. Short-form creators pay for the finished look: word-by-word captions, punch-in zooms, text that pops, sound effects. Tools that make that look today, such as agent skills that render a reel in one go, hand back a finished file. Changing a single word or a single zoom means asking for the whole video again.

Invook already keeps the edit as a document (the timeline of [ADR 0041](0041-talking-head-editor.md)) and plays it in the browser without rendering. The look should live in the same document, as layers a person can see and change on the timeline, and that agents can change through the same tools.

Templates (a caption style, zooms and text on a beat, chosen together) come next. They need the layer kinds underneath first, so this record sets the layer model and the renderer, and adds the first two kinds: captions and zooms.

## Decision

**Layers are more kinds of track in the timeline.**

- The timeline keeps its video track and gains a captions track and a zoom track. Text, graphics, cut-outs of the speaker and sound come later as more kinds.
- One document drives the preview, the export, the editor's timeline and the agents' tools, so they cannot disagree.
- Changes go through `edit_timeline`, like changes to the cut: `set_captions`, `set_caption_style`, `set_caption_text`, `set_zooms`, `add_zoom` and `remove_zooms`. Each batch of edits is one revision.
- Two tools make layers from the transcript: `add_captions` and `auto_zoom`. The editor makes the same layers in the browser and saves them with the cut.

**Layers are pinned to source time, not to the finished video's time.**

- A caption word or a zoom names its source video and a span of that video, as the words of the transcript do.
- Where it appears in the finished video is worked out from the clips every time it is drawn. Trimming, restoring a cut part or reordering takes moves the layers with their words, with no extra step.
- A layer whose words are cut out disappears with them and comes back when they are restored.
- Graphics that are not tied to speech, such as an intro title, can be pinned to the finished video's time when they arrive.

**Captions keep their own copy of the words.**

- Adding captions copies the transcript's words (text and source times) into the captions track, so a person can correct a misheard word without changing the transcript the rough cut uses.
- The track holds a style (Pop, Clean or Highlight) and a height on the picture. Lines are laid out when they are drawn, from the words the cut plays, the style and the picture's size, so they reflow after any edit and in any shape.
- A new caption starts at a pause, after a sentence, at a new take, after a comma in the punchy styles, or when the current one is full.

**Zooms are camera moves on the video.**

- A zoom is a source span with a scale and a focus point. A punch jumps in at the start and out at the end; a push eases in across the span.
- Auto zoom alternates between the full frame and a punch-in from one clip to the next, so the jump cuts of a rough cut read as deliberate. It splits clips longer than 7 seconds at sentence ends.

**One renderer, ours, in the browser.**

- The layer maths (where words and zooms land, how words group into captions, how much a zoom scales at a moment) is pure TypeScript in `@invook/schema/layer-math`, shared by the server tools and the browser.
- Captions are drawn by one function on a 2D canvas, used by both the preview and the export, so the preview is what exports. Zooms are a CSS transform on the preview's video and the same transform in the export's WebGL2 pass ([ADR 0043](0043-export-on-the-device.md)).
- Caption styles use the app's OFL fonts, Funnel Display and Geist.
- We do not use Remotion: companies of more than three people need a paid licence, which does not fit an Apache-2.0 project people can host themselves. Lottie (MIT) can be one more layer kind later, for elements designed in After Effects.

**Server renders do not draw layers yet.**

- The server's ffmpeg is built without libass or FreeType, so it cannot draw text.
- When a project has layers, the editor exports on the device. If the browser cannot, the editor says so and offers to export without the layers on the server. The `render` tool says the same to agents.

## Consequences

- A creator gets captions and zooms on the rough cut in one tap, and can change any word, the style, any zoom or its strength on the timeline, with undo.
- Templates become recipes over these layer kinds, applied after the rough cut.
- Each save sends the whole captions track when it changed: about 150 KB for a 15-minute take. The editor only sends the layers that changed.
- Agents can add and edit layers, but their server renders show the cut without them until the server can draw them, by adding libass and FreeType to the ffmpeg build or by running the same renderer in a headless browser.
