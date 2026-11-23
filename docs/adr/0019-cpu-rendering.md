<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0019: Render on CPU

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

A GPU would raise cost and quota work before anyone has measured a need. The render path is Chromium frame capture and ffmpeg.

## Decision

Rendering does not require a GPU. Lambda is the first render backend. A GPU backend is a later decision if heavy 3D demand appears.

## Consequences

Milestone 0 measures frames per second and cost per minute. The plan changes if CPU capture cannot meet the exit test.
