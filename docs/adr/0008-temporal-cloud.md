<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0008: Use Temporal Cloud as the workflow engine

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

Step Functions and SQS were the earlier sketch. The operator chose Temporal so workflows are ordinary TypeScript that also runs locally and on a self-hosted Temporal server.

## Decision

Temporal Cloud is the production workflow engine. The TypeScript SDK lives in `@invook/workflow-temporal`. Activities invoke Lambda. Step Functions and SQS are not used.

## Consequences

Core sees a `WorkflowEngine` port with start, cancel, and status. An in-memory engine runs the same job tests. A Temporal outage pauses jobs; editing and preview do not depend on it.
