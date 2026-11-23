<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# Invook docs

The design document is [design/platform-plan.md](design/platform-plan.md), copied from the planning draft of 23 November 2026.

- **Architecture** — how the product is put together, and how the code is layered: sections 3 and 13.
- **Roadmap** — milestones and their exit tests: section 16.
- **Decisions** — the accepted records in [adr/](adr/). An ADR wins if it disagrees with the snapshot. CodeQL and dependency review are deferred until the repository is public or Code security is enabled. Until then, `pnpm licences` enforces the dependency licence allowlist ([ADR 0025](adr/0025-defer-codeql-and-dependency-review.md)).

Contributor setup, the dependency rules, and the sign-off requirement are in [CONTRIBUTING.md](../CONTRIBUTING.md).

## Working on the first milestones

The scaffold is the shared base. Implement inside the package that already has the name. Do not rename packages, and do not add a second copy of a layer. `packageId` and `dependsOn` are markers; replace them.

Milestone 0 is a spike. Keep it on its own branch. Do not merge throwaway capture or auth experiments into `packages/`.

Milestone 1 (engine) and milestone 2 (platform) can proceed together if they stay in these trees:

| Milestone  | Owns                                                                                                                                                                                                                                                                                          | Leaves alone                                                                                                 |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 0 Spike    | A branch that is thrown away                                                                                                                                                                                                                                                                  | `packages/`, `apps/`, CI, and the dependency rules                                                           |
| 1 Engine   | `packages/timeline`, `packages/runtime`, `packages/scene-kit`, `packages/scene-lint`, `packages/renderer`, `functions/render`, `tests/golden`, ffmpeg pins in `third_party/ffmpeg`                                                                                                            | `packages/schema`, `packages/ops`, `packages/ports`, `packages/core`, `apps/api`, `apps/worker`, `supabase/` |
| 2 Platform | `packages/schema`, `packages/ops`, `packages/ports`, `packages/core`, `packages/contract`, `packages/testing`, `packages/sdk`, `packages/adapters/*` for the local adapters, `apps/api`, `apps/worker`, `apps/cli`, `functions/ingest`, `functions/fetch`, `supabase/`, `scripts/setup-*.mjs` | Engine packages above, `apps/web`, `apps/site`, `apps/preview-host`, `infra/`                                |

`packages/player`, `packages/audio-plan`, and `packages/subtitles` wait for later milestones (4 and 3). `apps/web`, `apps/preview-host`, `apps/site`, and `infra` wait for the live-preview and cloud-render milestones.

Schema and operations belong to the platform track. The engine reads `@invook/schema` once it exists. Until then, keep a structural type inside the engine package rather than editing `packages/schema` from both tracks.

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
