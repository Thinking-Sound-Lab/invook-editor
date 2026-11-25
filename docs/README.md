<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# Invook docs

The product is Home, Cut, and Profile, recorded in [ADR 0033](adr/0033-cut-chat.md) and [ADR 0035](adr/0035-cut-first-draft.md). The planning draft [design/platform-plan.md](design/platform-plan.md) is historical. It describes a scene editor, a live preview, and a cloud render that are not in this tree.

- **Decisions** — the accepted records in [adr/](adr/). An ADR wins where it disagrees with the planning draft. CodeQL and dependency review are deferred until the repository is public or Code security is enabled. Until then, `pnpm licences` enforces the dependency licence allowlist ([ADR 0025](adr/0025-defer-codeql-and-dependency-review.md)).

Contributor setup, the dependency rules, and the sign-off requirement are in [CONTRIBUTING.md](../CONTRIBUTING.md).

## What is in the tree

Home, Cut, and Profile live in `apps/web`. The API, CLI, and MCP server expose the same cut tools. ffmpeg trim, drop, and join live in `packages/renderer`. Sign-in and upload storage stay behind ports.

A port interface lands only together with a local adapter and a test fake, plus the contract tests in `@invook/testing`. Cloud SDKs are imported only from the adapter named in `packages/config/dependency-rules.cjs`.

These files conflict when two branches edit them. Rebase and regenerate; do not hand-merge the lockfile:

- `pnpm-lock.yaml`
- `pnpm-workspace.yaml`
- `turbo.json`
- `packages/config/dependency-rules.cjs`
- `REUSE.toml`
- `.github/workflows/ci.yml`
- `.changeset/config.json`

Add a new workspace package to the fixed group in `.changeset/config.json` in the same change.
