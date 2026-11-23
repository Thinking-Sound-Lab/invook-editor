<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0029: Schematic frame stand-in

The Milestone 2 exit criterion says an agent checks frames of a video it built. Those frames have to be the scene's HTML drawn by Chromium. That renderer is Milestone 1, on `cursor/milestone-1-engine-core`, and it is not in this branch.

`createSchematicStandInBackend` in `@invook/render-local` implements `RenderBackend` by painting a flat PNG whose colour is a hash of the frame index and the scene text. A test can see that a patch changed the picture. It does not parse HTML, start Chromium, or encode an MP4. Render rows record `engine: "schematic-stand-in"`.

## What Milestone 1 swaps

Replace the call to `createSchematicStandInBackend` in `apps/api` and `apps/worker` with the renderer that draws scene HTML. The port stays `RenderBackend`: `renderStill` returns the captured PNG, and `renderChunk`, `mixAudio` and `assemble` return the segment keys the workflow already stores. `createDockerRenderBackend` is the process-shaped slot for that renderer. Golden frames from Milestone 1 replace any comparison against the schematic PNG.

Until that swap, the exit criterion's frame check is not met.

Draft v3.1 decides the first release renders on CPU with Lambda only. Scenes that are too heavy for that path get a warning from `validate_project`. The optional `ec2-gpu` adapter is Milestone 5b and is not built here.
