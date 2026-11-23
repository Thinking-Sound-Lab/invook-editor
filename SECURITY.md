<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# Security policy

## Supported versions

No release has been published. Security fixes land on the default branch.

After the first release, and until 1.0, only the latest `0.y` release receives security fixes. From 1.0, the latest minor release receives them. Older releases are not supported.

## Reporting a vulnerability

Report vulnerabilities in private. Do not open a public issue, discussion, or pull request.

Use GitHub private vulnerability reporting:

<https://github.com/Thinking-Sound-Lab/invook-editor/security/advisories/new>

If that form is unavailable, email [abhishek@thinkingsoundlab.com](mailto:abhishek@thinkingsoundlab.com). Do not send a vulnerability to a public list.

## What to expect

- An acknowledgement within 3 working days.
- A first assessment within 10 working days.
- Coordinated disclosure. The fix is prepared in a private GitHub security advisory. A CVE is requested when one is warranted. The fix is released, then the advisory is published.
- The embargo is at most 90 days from the report.
- Reporters are credited unless they ask not to be.

Fixed vulnerabilities are listed in the release notes and as GitHub advisories.

## In scope

- Escape from the preview or render sandbox.
- Access to another user's project.
- Authentication and token handling.
- Server-side request forgery through URL import.

Out of scope: a missing hardening that an attacker cannot reach, and vulnerabilities in an unmodified third-party service (report those to that service). The deployment is self-hosted; the operator's cloud account is their own.

## Repository settings maintainers turn on

These are GitHub settings, not files in the tree:

- Private vulnerability reporting.
- Secret scanning and push protection.
- Branch protection on `main`: no direct pushes, no force pushes, no deletion, required status checks, and one approving review from someone other than the author.
- Discussions, so [SUPPORT.md](SUPPORT.md) has a place for questions.
- Two-factor authentication for maintainers.

Code scanning and dependency review are not workflows yet. [ADR 0025](docs/adr/0025-defer-codeql-and-dependency-review.md) says when to put them back.
