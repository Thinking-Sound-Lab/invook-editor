<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0013: Run the worker as its own service from the same image

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

The API serves requests. The worker runs Temporal workflows. Sharing a process would couple their scaling and their failure domains.

## Decision

One container image is built. ECS runs it twice: `apps/api` and `apps/worker`. They are separate composition roots and already import different adapters.

## Consequences

The image is not built in the scaffold. The two packages stay separate so the platform milestone can wire each process without a shared mutable singleton.
