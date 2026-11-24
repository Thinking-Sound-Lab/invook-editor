<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0017: Upload image sequences as one archive and preview alpha through a proxy

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

Frame sequences are large. Transparent media has to preview in a browser and render frame-exactly.

## Decision

A sequence is uploaded as one archive. Preview uses a stacked-alpha H.264 proxy. Render reads the original frames.

## Consequences

The CLI, the stdio server, and ingest grow this behaviour in the media milestone. The scaffold does not implement it.
