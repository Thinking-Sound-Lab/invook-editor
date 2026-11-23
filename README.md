<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# Invook

Invook is an open-source, web-based AI video creation platform. A person connects an AI agent through MCP or the CLI. The agent edits a project, the person watches it in a live preview, and the final video renders in the cloud on that person's own AWS account.

The platform core runs locally: a project document, a REST and MCP API, and the `invook` CLI. The dashboard and the cloud render are still later milestones. Nothing in Invook collects telemetry. The build scripts set `TURBO_TELEMETRY_DISABLED` and `NEXT_TELEMETRY_DISABLED` so the toolchain does not phone home either.

The design document is [docs/design/platform-plan.md](docs/design/platform-plan.md). Architecture is sections 3 and 13. The roadmap is section 16. Decisions that change the design are recorded in [docs/adr/](docs/adr/).

## Licence

Apache-2.0. See [LICENSE](LICENSE), [NOTICE](NOTICE), and [TRADEMARKS](TRADEMARKS).

Container images, when they are published, also contain separately licensed programs (ffmpeg, Chromium, and fonts). Those binaries are not in this repository. ffmpeg is built from [third_party/ffmpeg](third_party/ffmpeg).

## Quick start

Requirements: Node.js 22, pnpm 10.33.4 (`corepack enable`), and Python 3.12 if you want to run the licence check.

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm architecture
pnpm licence
pnpm licences
```

`pnpm licence` needs the [REUSE tool](https://reuse.software/) (`pip install reuse`). `pnpm licences` checks dependency licences in the lockfile and needs no extra tool.

## Local platform loop

No cloud account is required. The API process keeps projects, files and jobs in memory and paints schematic PNG frames.

Start Postgres, MinIO and the Temporal development server, apply the migrations, then run the API and the worker:

```sh
pnpm install
pnpm build
docker compose up -d          # Postgres on 5432 and MinIO on 9000
temporal server start-dev --ip 127.0.0.1 --port 7233 --ui-port 8233
pnpm dev                       # migrates, then starts the API and the worker
```

`supabase start` is the plan's Postgres and Auth command when Docker and the Supabase CLI are available. `docker compose` is the Postgres and MinIO stand-in used here. `pnpm dev` does not download either. In another shell:

```sh
curl -s -X POST http://127.0.0.1:3000/v1/dev/keys
# set INVOOK_API_KEY from the token field, then:
pnpm --filter @invook/cli exec invook whoami
pnpm --filter @invook/cli exec invook project create --name "Demo"
```

`POST /mcp` speaks MCP with the same bearer token. The API verifies Supabase JWTs against the project's JWKS when `SUPABASE_URL` is set. It does not implement the section 5.2 authorization-server fallback. `INVOOK_DEV` exposes `POST /v1/dev/keys` for a local machine. Leave it unset anywhere else.

`render_frames` in this milestone returns a schematic PNG (`engine: "schematic-stand-in"`). It does not draw scene HTML in Chromium. That swap is ADR 0029, and it waits on Milestone 1. `LISTEN` uses the session pooler on port 5432. Port 6543 is refused.

Do not add AWS, Supabase, or Temporal credentials to the repository.

## Repository map

The layout matches section 14.1 of the design document.

- `apps/` — composition roots. Only apps construct adapters.
- `packages/` — domain, ports, core, contract, adapters, and shared libraries.
- `functions/` — Lambda entry points. npm names are `@invook/function-ingest`, `@invook/function-fetch`, and `@invook/function-render`.
- `packages/adapters/` — one package per external system. Adapters do not import each other.
- `infra/` — AWS CDK application, added in the deployment milestone.
- `supabase/` — local stack, migrations, and policy tests.
- `third_party/ffmpeg/` — separate ffmpeg image. No binary.
- `tests/golden/` — reference frames for the engine. Images only, no executables.
- `examples/`, `skills/` — samples and agent skills, added with the product.
- `docs/adr/` — architecture decision records.
- `packages/config/` — shared TypeScript, lint, and dependency rules.

`packageId` and `dependsOn` exports are scaffold markers so the dependency rules have a real graph. They are not a stable API. Replace the module body when you implement a package, and keep the package name and the dependency direction.

## Project documents

| File                                                                 | Purpose                                                 |
| -------------------------------------------------------------------- | ------------------------------------------------------- |
| [LICENSE](LICENSE)                                                   | Apache-2.0, the text GitHub and package registries read |
| [LICENSES/](LICENSES/)                                               | Licence texts for REUSE, including Apache-2.0           |
| [NOTICE](NOTICE)                                                     | Copyright line and third-party programme notices        |
| [CONTRIBUTING.md](CONTRIBUTING.md)                                   | Setup, reviews, sign-off, and engineering rules         |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)                             | Contributor Covenant 3.0                                |
| [SECURITY.md](SECURITY.md)                                           | How to report a vulnerability                           |
| [GOVERNANCE.md](GOVERNANCE.md)                                       | How decisions are made                                  |
| [MAINTAINERS.md](MAINTAINERS.md)                                     | Who holds which role                                    |
| [.github/CODEOWNERS](.github/CODEOWNERS)                             | Review ownership                                        |
| [SUPPORT.md](SUPPORT.md)                                             | Where to ask questions                                  |
| [CHANGELOG.md](CHANGELOG.md)                                         | Keep a Changelog history                                |
| [TRADEMARKS.md](TRADEMARKS.md)                                       | How the Invook name may be used                         |
| [REUSE.toml](REUSE.toml)                                             | Licence data for files that cannot carry a header       |
| [.github/ISSUE_TEMPLATE/](.github/ISSUE_TEMPLATE/)                   | Bug, rendering, feature, and documentation forms        |
| [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md) | What a pull request explains                            |
| [.github/dependabot.yml](.github/dependabot.yml)                     | Weekly dependency updates                               |
| [docs/adr/](docs/adr/)                                               | Architecture decision records                           |
| [DCO](DCO)                                                           | Developer Certificate of Origin 1.1                     |

## Help

Questions go to GitHub Discussions. Defects use the issue forms. Vulnerabilities go through [SECURITY.md](SECURITY.md), never through a public issue. See [SUPPORT.md](SUPPORT.md).
