<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0002: Scenes stay on OSI-licensed building blocks

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

GSAP's standard licence is not an OSI licence. Shipping it would undermine the claim that Invook is fully open source.

## Decision

Scenes use HTML, CSS, the Web Animations API, and Invook's scene kit. GSAP is not a dependency. Libraries vendored for scenes are OSI-licensed and listed in a manifest.

## Consequences

Scene-kit and scene-lint enforce the authoring model. CI checks the scene-library allowlist when that manifest exists.
