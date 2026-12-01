<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0028: One registry for MCP, REST and the CLI

- Status: accepted. The cut tools are removed, and the editing tools come from `@invook/editor`, in [ADR 0039](0039-agent-first-mcp-and-cli.md). Sign-in is in [ADR 0040](0040-mcp-sign-in.md).
- Date: 2026-11-23
- Source: design document, section 5

## Decision

`@invook/contract` lists the phase-one tools once. Each entry has the permission, the Zod input and output, the REST method and path, and the CLI words. MCP, the `/v1` API and `invook` all call that registry.

The tools are the session, projects, uploads, and the cut tools `trim`, `drop_span`, and `export_cut`. The MCP server also exposes `invook://guide/authoring` and the `cut-a-video` prompt. It does not publish a scene document.

MCP is stateless Streamable HTTP at `POST /mcp`. A browser `Origin` must be the app origin or localhost. A missing credential returns 401 and points at `/.well-known/oauth-protected-resource`.

## Consequences

Adding a tool means adding one registry entry and one core function. The CLI and the HTTP routes follow. The stdio MCP server and the skill file are a later milestone.
