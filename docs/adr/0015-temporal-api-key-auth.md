<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0015: Authenticate to Temporal Cloud with a namespace API key

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

mTLS was the other Temporal Cloud option. An API key from a namespace-scoped service account is enough and is easier to rotate.

## Decision

The worker uses a Temporal API key limited to one namespace. The key is not committed. Rotation is a script (`pnpm setup:temporal`), which the scaffold reserves and does not implement.

## Consequences

A leaked key can start and cancel jobs. The key stays in the operator's secret store. The repository never contains it.
