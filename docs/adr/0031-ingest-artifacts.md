<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0031: Ingest returns the proxy, the soundtrack and the frames

- Status: accepted
- Date: 2026-11-23
- Source: design document, sections 6 and 16, milestone 3

## Context

A video or a frame sequence has to preview from a proxy and render from the original frames. The media port previously returned only a probe. The bytes of the proxy, the extracted audio and each sequence frame had nowhere to go without the platform inventing a second probe.

## Decision

`IngestResult` may include `artifacts`. Each artifact is a proxy, an audio extract, or one sequence frame, with a name, a content type and the bytes. The core ingest job stores a proxy at `assets/{project}/{id}/proxy.mp4`, audio at `assets/{project}/{id}/audio.m4a`, and frames at `assets/{project}/{id}/frames/{name}`. The archive itself stays in the original object. `artifacts` is optional, so a probe that only classifies a file stays valid.

The public tool list does not gain `upload_file`. That tool reads a path on the machine running the stdio server, so it stays on `invook mcp` and is not a REST operation.

## Consequences

Callers that ignore `artifacts` keep working. A local render job still does not carry frame bytes through the platform render request: the engine tests pass the frames to the renderer directly. Deleting the archive after the frames are stored is left until a later milestone.
