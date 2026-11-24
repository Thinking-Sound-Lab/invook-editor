<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0001: Build Invook's own engine

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

Agents, the preview, and the renderer have to read one composition. Adopting HyperFrames, Remotion, or another video framework would put the format, the preview behaviour, and the licence under that project.

## Decision

Invook builds its own composition format, browser runtime, and renderer on headless Chromium frame capture, ffmpeg, and the Web Animations API. It does not depend on another video framework.

## Consequences

The engine packages (`timeline`, `runtime`, `player`, `renderer`, and the scene packages) stay free of cloud SDKs. Milestone 0 proves capture, stitching, and frame-exact video before the platform depends on them.
