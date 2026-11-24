<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0009: The first release has a view-only timeline

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

The operator decided that the first release does not include hand editing. The agent is the editor.

## Decision

The browser timeline plays and scrubs. It does not edit. All edits go through the agent. Hand editing is a later milestone.

## Consequences

The operation log is still the only way the document changes. A later manual editor must emit the same operations.
