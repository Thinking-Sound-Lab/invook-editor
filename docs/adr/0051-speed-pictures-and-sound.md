<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0051: Speed, pictures and added sound

- Status: accepted
- Date: 2026-12-09

## Context

Creators speed up their talking-head videos, cut to screenshots in a 50/50 layout, and lay music or a voiceover under the voice. The editor had none of these. Speed changes the cut itself, so it belongs to clips. Pictures and sound sit over the cut, so they are layer items ([ADR 0046](0046-tracks-and-items.md)).

## Decision

**Speed is a property of a clip.**

- A clip has an optional `speed` from 0.5 to 3; a clip without one plays at 1. The editor offers 0.5×, 0.75×, 1×, 1.25×, 1.5×, 1.75×, 2× and 3× for the selected clip, or for every clip.
- A clip plays `(out - in) / speed` seconds of the finished video. Every mapping between source and output time uses that: the timeline's length, `remove_output_range`, layer placement (`playedTime` in `layer-math.ts`), the editor's cut model and its strip, which draws a piece as wide as it plays and marks its speed.
- Neighbouring clips of one source join only at the same speed. A new rough cut of a source keeps the speed its first clip had, and a part put back plays at the speed of the clip it rejoins.
- `edit_timeline` takes `set_speed`: every clip, or with `sourceId`, `start` and `end`, only what the cut plays of that source span. `set_clips` takes an optional speed per clip.
- The voice keeps its pitch everywhere. The preview sets each video element's `playbackRate` with `preservesPitch`, and scales its crossfades and early starts by the speed. The server's render uses `setpts` for the picture and `atempo` for the sound. The browser export reads the source frame at `in + t × speed` and stretches the sound with WSOLA (`stretchSound` in `export-plan.ts`): overlapping grains, each taken from where it best continues the last one.
- Each clip still ends on a whole output frame, in both exports, so the sound stays exactly as long as the picture.

**A picture is an image item, pinned to source time.**

- It holds a project image asset (uploaded like a take, but it joins no cut and is not footage), a name, a source span, a layout, and a box's centre and width.
- Layouts: `top` is a 50/50, with the picture filling the top half and the speaker moved into the bottom half with their face in its middle (`splitShift`); `full` covers the frame; `box` keeps the picture's shape with rounded corners and a shadow. Pictures crop to fill. A 50/50 cuts in with the video; the other two fade and grow in.
- The editor's Overlay button uploads a picture and adds it at the playhead as a 50/50 for about four seconds. A selected picture switches layout, grows or shrinks a box, moves its start or end to the playhead, or is deleted.

**Added sound is an audio item, pinned to the finished video's time.**

- It holds a project audio asset, a name, where it starts in the finished video (`at`), where in the file it starts (`from`), how long it plays (`length`) and its volume (0 to 1, 0.3 by default, which sits music under a voice).
- It is the first item pinned to output time rather than source time, so music runs on over every cut. The end of the video stops it.
- The editor's Audio button uploads a file and lays it from the playhead to the end of the file or the video. The preview plays it on an audio element kept in step with the playhead. The browser export decodes it at the export's sample rate and mixes it in, with 20 ms fades at its ends.

**Server renders leave pictures and added sound out**, like the other layers. The editor asks before falling back to the server, and the render tool says so.

## Consequences

- Timelines and edits saved before this still read: speed is optional, and the new item kinds are new members of the item union.
- Video overlays (b-roll, a second clip in a 50/50) are not here. They need an upload that is not a take, which the asset record cannot say yet.
- A split left untouched is still joined when the server saves, since it plays the same; so is a speed change back to the neighbours' speed.
