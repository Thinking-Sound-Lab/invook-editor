<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0016: Use the DCO and maintainer-led governance

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

A CLA adds the power to relicense, which a project that means to stay open source does not need, and it raises friction. Governance that is only oral does not survive a second maintainer.

## Decision

Contributions use the Developer Certificate of Origin 1.1, enforced on pull requests. Governance is maintainer-led, written in GOVERNANCE.md. Lazy consensus is five working days, because the plan required a stated period and did not give one. The licence does not change without the agreement of contributors.

## Consequences

CI runs `pnpm dco`. CODEOWNERS stays comment-only until a GitHub team exists, so an unknown owner does not fail the file.
