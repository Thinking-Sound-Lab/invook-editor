<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0047: Text, motion code and templates

- Status: accepted
- Date: 2026-12-05

## Context

[ADR 0046](0046-tracks-and-items.md) made layers generic: tracks hold items of any kind, and looks are presets kept as data. It named the next kinds, text and motion written as code, and said templates would be recipes over items. This record says how each one works.

## Decision

**Text is an item kind with presets.**

- A text item has its words, a preset, a source span (so it follows the words it belongs to), a place on the picture and a size against the preset.
- Four presets, as data in `TEXT_PRESETS`: Headline (a big outlined word that pops in), Label (a white pill that rises in), Lower third (a white bar with a magenta edge, wiped in from the left) and Typewriter (typed a letter at a time on a dark box). A preset holds the face, size, colours, box, accent, alignment, default place, and how the text comes in and goes.
- Animation runs on time on screen, not on the finished video's clock, so a cut inside a text item does not skip its entrance or exit.
- In the editor, Text adds a headline at the playhead and asks for its words. A selected text item can change its words, preset, height and size, and its start or end moves to the playhead with Start here and End here.

**Motion code runs in a sandbox in the browser.**

- A motion item holds a name, the code, its settings (text, numbers with a range, colours) and a source span. The code is a plain script that defines `draw(ctx, frame)`; `frame` has `t`, `duration`, `progress`, `width`, `height` and the settings' values. The schema refuses code without `function draw` and caps it at 64 KB.
- Each item runs in its own Web Worker, never in the page, so the code cannot reach the DOM or the sign-in in localStorage. Before the code loads, the worker removes fetch, XMLHttpRequest, WebSocket, EventSource, importScripts, IndexedDB, caches and messaging from its global object and their prototypes, freezes `Date.now` and seeds `Math.random` from `t`.
- The editor page sends a Content-Security-Policy in production that keeps the page and every worker to Invook's own origin and the API, so code that finds a way to make a request still cannot reach another site.
- A frame that throws, or takes longer than half a second (three seconds for the first, which also loads the code), stops the item. The editor hides it and says why; an export leaves it out and says so.
- Workers draw on an OffscreenCanvas the size of the picture and send back an ImageBitmap. The preview shows each item's newest frame; the export waits for the exact frame before it finishes each one.
- Three motion graphics come with the editor, written to the same contract: Progress bar, Counter and Call to action. Adding one copies its code into the project, so later changes to the library do not change finished videos.

**Templates are recipes, kept as data.**

- `TEMPLATES` names three looks: Bold (Pop captions, punch-in zooms, a headline hook from the opening words, and a call to action over the last 3.5 seconds), Clean (Clean captions, gentle zooms and the speaker's name as a lower third) and Story (Highlight captions at the top, push-in zooms, and a typed hook).
- One function, `applyTemplate`, turns a template, the cut and its words into layer tracks. The editor and the agents' `apply_template` tool both call it.
- Applying a template replaces the layers there were, after asking in the editor. Everything it makes is an ordinary item, and one undo takes it all back.
- Without word times, a template still adds zooms and motion, but no captions or hook.

## Consequences

- A creator can get a finished short in one tap after the rough cut and still change any word, preset, zoom, text or setting.
- Agents can write their own motion graphics and place them, and people can edit what the code declares, but not the code itself.
- Motion code is drawn in the browser only. Server renders leave every layer out, as in [ADR 0045](0045-editable-layers.md).
- Motion code uses the browser's own fonts, not the app's, because workers do not share the page's loaded fonts.
- A text or motion item is pinned to one take. A graphic that should run across the whole video, such as a progress bar, needs items pinned to the finished video's time, which comes later.
