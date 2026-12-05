<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0046: Generic tracks and items, with presets as data

- Status: accepted. Text, the motion sandbox and templates are built as [ADR 0047](0047-text-motion-and-templates.md) describes.
- Date: 2026-12-05

## Context

[ADR 0045](0045-editable-layers.md) added captions and zooms as two kinds of track: one captions track and one zoom track, with the three caption styles written into the drawing code. That shape does not grow into templates:

- Two text items cannot overlap, and nothing sets which layer is on top.
- Every new kind of layer, and every new preset, needs a new kind of track and new code.
- An agent that wants an edit we did not foresee, such as a lower third, a chart or motion it wrote itself, has nowhere to put it.

Editors that people already know work another way. Premiere, Final Cut, Resolve and CapCut stack generic tracks in layer order, and any track holds clips of any kind. A preset is a clip with published settings (a Motion Graphics Template, a Motion template, a Fusion title, a CapCut text template), so presets are data rather than editor code. Zooms are keyframes on the clip, or an effect clip over a range.

## Decision

**The timeline is the cut plus layer tracks.**

- The video track holds the cut, as before ([ADR 0041](0041-talking-head-editor.md)).
- Any number of layer tracks follow it, in layer order: the first is drawn first, so later tracks sit on top.
- A layer track has an id, a name, and items of any kind. Items on one track may overlap; the later one is drawn on top.
- A track with no items is removed. Tracks are made when an item needs one.

**Items have a kind and a stable id.**

- `captions`: the caption words of [ADR 0045](0045-editable-layers.md), bound to the words they show, with a preset and a height on the picture.
- `zoom`: a camera move over a source span, with a scale, a focus point and a motion (punch or push).
- Ids are short and never reused while the item exists: `c1` for captions, `z1` for zooms, `t1` for tracks. The browser and the server make them the same way, from the next free number.
- Items stay pinned to source time ([ADR 0045](0045-editable-layers.md)), so they follow their words through every edit to the cut.

**Visual items draw over the picture; effect items change the picture.**

- Captions, and later text, shapes, images and motion, are drawn over the cut in track order.
- A zoom moves the cut's picture, wherever its track sits, so captions above it stay still. When zooms overlap, the one that started last applies.

**Presets are data.** An item names a preset, and the preset holds every setting of the look: faces, sizes, colours, outline, animation and how words group into captions. The three caption looks are the first presets. Items will be able to override single settings, such as the colour of the word being said, and templates will be recipes that place items with presets.

**One set of edits for every kind.** `edit_timeline` takes `add_item`, `update_item`, `remove_items`, `set_track`, `remove_track` and `move_track` beside the edits to the cut, plus `set_caption_text` to fix words without sending them all. `add_captions` and `auto_zoom` make items from the transcript. `get_timeline` lists every track and item with its id, so an agent can change any of them.

**Motion written as code will be one more kind, `motion`.**

- The code declares its editable settings (text, colours, numbers, the timing of each element) and exports a pure `draw(context, { t, duration, width, height, params })` that draws one frame on a canvas.
- The settings become fields in the editor. Only what the code declares can be edited: the editor cannot split arbitrary code into parts, so the contract asks for each element to be declared.
- The code runs in a sandboxed worker with no network, no access to the page and a time limit, never in the page that holds the person's sign-in. The same `t` must always draw the same frame.
- The preview and the export call `draw` for every frame, as they draw captions, so what plays is what exports. HTML and CSS animation is not accepted, because a browser cannot capture it frame by frame for the export; designs from After Effects can come in as Lottie, another kind.

## Consequences

- Captions and zooms keep their look and behaviour; only their place in the document changes, and the editor still shows them as rows under the audio.
- New kinds, presets and templates are additions to the item list and the preset table, not new track types.
- Agents can name and change any item by its id, and add items to any track.
- ADR 0045's captions and zoom tracks are replaced. Nothing stored them yet outside development.
- Server renders still leave layers out ([ADR 0045](0045-editable-layers.md)).
