<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0014: Run ingest, URL import, and transcription on Temporal

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

SQS was the earlier queue for those jobs. A second queue beside Temporal splits retries, cancellation, and local development.

## Decision

Ingest, URL import, and transcription are Temporal workflows. SQS is not used. Progress is written to Postgres, not streamed through Temporal.

## Consequences

The worker app owns those workflows. The API starts them through the `WorkflowEngine` port.
