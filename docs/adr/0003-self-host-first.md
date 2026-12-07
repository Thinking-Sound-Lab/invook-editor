<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0003: Self-host first, multi-user, no billing

- Status: accepted; billing changed by [0049](0049-paid-plans-with-dodo-payments.md)
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

The first operator is someone deploying Invook into their own account. Billing, and a hosted multi-tenant service, are not required for that.

## Decision

The product is self-hosted, multi-user, and has no billing. Limits live in configuration.

## Consequences

Auth, data, and files still have to isolate users. Teams can be added later because records carry a workspace id, which is an open-question default recorded in the design document rather than a schema commitment.
