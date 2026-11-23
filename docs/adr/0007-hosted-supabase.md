<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0007: Use hosted Supabase, and keep the data layer portable

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

Self-hosting the database was considered. The operator chose Supabase cloud in Mumbai so the AWS account does not run Postgres.

## Decision

The default database is hosted Supabase. Schema and policies are still ordinary Postgres, described with Drizzle and applied by the Supabase CLI, so a self-hosted Postgres remains possible.

## Consequences

The API does not call Supabase from core. `db-postgres` and `auth-supabase` are the adapters. Local development uses the Supabase stack.
