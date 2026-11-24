<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0029: Schematic frame stand-in

The Milestone 2 exit criterion says an agent checks frames of a video it built. Those frames are the scene's HTML drawn by Chromium, from Milestone 1's `@invook/renderer`.

`createSchematicStandInBackend` in `@invook/render-local` stays as the named test double. It paints a flat PNG whose colour is a hash of the frame index and the scene text. It does not parse HTML or start Chromium. Local development uses `createChromiumRenderBackend`, which calls `@invook/renderer`. Render rows record `engine: "chromium"` for that path and `engine: "schematic-stand-in"` for the double.

## What the port does

`renderStill` returns the PNG from `renderDocumentStill`. `renderChunk` calls `renderFrameRange` for the half-open range from `planRender`. `createDockerRenderBackend` remains the process-shaped slot for the renderer image. The schematic double is selected with `INVOOK_RENDER_BACKEND=schematic-stand-in`.

Draft v3.1 decides the first release renders on CPU with Lambda only. Scenes that are too heavy for that path get a warning from `validate_project`. The optional `ec2-gpu` adapter is Milestone 5b and is not built here.
