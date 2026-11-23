<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0021: Ship the agent connection in phase one

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

The product is the server and the web app between an agent and a finished video. Without MCP and the CLI, there is no editor.

## Decision

Phase one includes a remote MCP server, the CLI, the live preview link, and cloud render.

## Consequences

One contract in `@invook/contract` generates MCP, REST, and CLI. The scaffold reserves the package and does not generate tools yet.
