<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0006: Supabase for data and auth, S3 for files

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

The operator chose Supabase for the database and for sign-in, and Amazon S3 for uploaded video. Supabase Storage and RDS were considered and dropped.

## Decision

Postgres and Auth are Supabase. Uploaded video is S3. The API and ffmpeg read those objects.

## Consequences

Storage is a port (`BlobStore` split into reader, writer, and upload signer). The database is repository ports. Replacing either is an adapter and a configuration change.
