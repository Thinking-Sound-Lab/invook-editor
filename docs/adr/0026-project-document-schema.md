<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0026: Project document schema version 1

- Status: accepted
- Date: 2026-11-23
- Updated: 2026-11-29: the optional `editing` field is from [ADR 0039](0039-agent-first-mcp-and-cli.md).

## Context

A project row needs a small document so the name, revision, and picture settings stay together. The cut editor does not compose tracks, scenes, or subtitles.

## Decision

`schemaVersion` is 1. The document stores an id, a revision, and settings: width, height, a frame rate of 24, 25, 30, or 60, and a background colour. It does not store tracks, clips, scenes, or subtitle tracks. Agents are not given a scene schema. Cuts use `trim`, `drop_span`, and `export_cut` on one uploaded video.

The project name lives on the project row, not in the document. Assets live outside the document.

## Consequences

`@invook/schema` is the stored shape. A stored document from the old scene editor still reads when it has these fields. Extra timeline fields are ignored. Since ADR 0039 the document may also carry `editing`: the source list (`s1` and its asset id, and so on) and the timeline an agent has edited. A document without it is a project nobody has edited.
