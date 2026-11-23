<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0025: Project document schema version 1

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 4

## Context

The engine and the platform both need one document shape. Times, tracks and scene files have to be unambiguous before either side edits the other.

## Decision

`schemaVersion` is 1. Times inside the document are whole frames. The frame rate is a fraction and, for this version, one of 24, 25, 30 or 60 with denominator 1. Agents send seconds; the API snaps them with `Math.round(seconds * fps)`.

Tracks are ordered bottom to top. Clips on one track do not overlap. Clip types are `video`, `audio`, `image`, `sequence`, `text`, `shape` and `scene`. Media clips store `sourceIn`, `speed`, `volume`, `fadeIn` and `fadeOut`. A sequence stores `sourceIn` as a frame number and `atEnd` as `hold`, `loop` or `none`. `hasAlpha` is an asset property, not a clip property.

Scene files are stored by SHA-256. The document records the path and the hash. Assets live outside the document. The project name lives on the project row, not in the document.

## Consequences

`@invook/schema` is the type the engine should import. A structural copy kept while this package was landing should be deleted in favour of these types.
