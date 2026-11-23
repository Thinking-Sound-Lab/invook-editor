<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0026: Ports ship with a local adapter and a fake

- Status: accepted
- Date: 2026-11-23
- Source: design document, sections 3, 9 and 13

## Decision

A port is an interface in `@invook/ports`. The in-memory fake lives in `@invook/testing`. The local or cloud adapter lives in `packages/adapters`. Core receives the port and does not choose an implementation.

The blob port is split into read, write and upload signing. Repositories cover projects, assets, renders, grants, API keys, pairing codes, share links and users. Identity is a token verifier plus a directory. The workflow engine starts, cancels and reads `render`, `ingest`, `import-url` and `transcribe` jobs, keyed by the row id. The render backend exposes still, chunk, mix and assemble. Media functions are ingest and fetch. A realtime bus publishes and subscribes.

The API-key check is a second verifier implemented in core, not an adapter. Transcription and sandboxes are not ports in this milestone.

## Consequences

The default local process uses the in-memory fakes, the builtin still renderer, and the in-process media functions, so a fresh clone needs no cloud account. Postgres, S3 or MinIO, Supabase JWT verification and Temporal are selected by environment variables. Their cloud paths are unit-tested with an injected client.
