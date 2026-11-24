<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0011: Accept frames made outside Invook

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

A confirmed use case is frames from another tool, such as Blender, combined with a code scene, audio, and captions.

## Decision

Invook ingests those frames and composites them. It does not run Blender, or any other external renderer, in the first release.

## Consequences

Image sequences and alpha video are engine work (milestone 3). Server-side script execution would be a later `SandboxProvider` adapter, not a silent dependency of ingest.
