<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0012: Apply SOLID and the open-source baseline from the first commit

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

The operator required SOLID in the codebase and established open-source practice in the project.

## Decision

Dependencies point inward, as section 13 describes, and dependency-cruiser fails the build when they do not. Day-one project files follow section 15: Apache-2.0, REUSE headers, DCO, Contributor Covenant 3.0, a security policy, SemVer, and Keep a Changelog.

## Consequences

A port, schema, or governance change needs an ADR. The scaffold does not declare port interfaces, because an interface is added only with a second implementation or a test fake. CodeQL and dependency review are deferred by [ADR 0025](0025-defer-codeql-and-dependency-review.md).
