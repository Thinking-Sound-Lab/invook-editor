---
"@invook/schema": minor
"@invook/ops": minor
"@invook/ports": minor
"@invook/core": minor
"@invook/contract": minor
"@invook/testing": minor
"@invook/sdk": minor
"@invook/api": minor
"@invook/cli": minor
"@invook/worker": minor
"@invook/db-postgres": minor
"@invook/storage-s3": minor
"@invook/auth-supabase": minor
"@invook/workflow-temporal": minor
"@invook/render-local": minor
"@invook/render-lambda": minor
"@invook/media-local": minor
"@invook/media-lambda": minor
"@invook/realtime-pg-notify": minor
"@invook/function-ingest": minor
"@invook/function-fetch": minor
---

<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: Apache-2.0
-->

Add the local platform loop: the project document, timeline operations, REST, MCP and the CLI. `pnpm dev` runs it against Postgres, MinIO and the Temporal development server, with row-level security on user requests. `render_frames` is still a schematic stand-in, not Chromium. `validate_project` warns when a scene looks too heavy for CPU rendering and when a sample frame is slow.
