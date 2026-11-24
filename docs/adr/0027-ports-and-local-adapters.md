<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0027: Ports ship with a local adapter and a fake

- Status: accepted
- Date: 2026-11-23
- Source: design document, sections 3, 9 and 13

## Decision

A port is an interface in `@invook/ports`. The in-memory fake lives in `@invook/testing`. The local or cloud adapter lives in `packages/adapters`. Core receives the port and does not choose an implementation.

The blob port is split into read, write and upload signing. Repositories cover projects, assets, grants, API keys, pairing codes, share links and users. Identity is a token verifier plus a directory. Cuts run ffmpeg in the API process. They do not start a workflow or a render backend.

The API-key check is a second verifier implemented in core, not an adapter.

## Consequences

`pnpm dev` expects Postgres, MinIO, the API, and the web app. The API connects as `invook_login` and sets the `authenticated` role per request so row-level security applies. In-memory fakes stay in `@invook/testing` for unit tests. `LISTEN` uses the session connection on port 5432 and refuses port 6543.
