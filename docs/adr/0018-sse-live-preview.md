<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0018: Sync the live preview over Invook's own SSE channel

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

Supabase Realtime would put access control and resume-by-revision in a second system. The preview is drawn on the viewer's device, so the server only has to deliver document patches.

## Decision

Edits arrive as document patches on an SSE channel owned by the API. Supabase Realtime is not used. Resume is by revision.

## Consequences

`RealtimeBus` is still a port, for messages between API tasks. Its cloud adapter is Postgres LISTEN/NOTIFY (`realtime-pg-notify`), not Supabase Realtime. The in-memory fake belongs in `@invook/testing`.
