<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# Invook

Invook is an open-source browser editor for one phone video. Home lists exported cuts. Cut uploads an mp4 or mov. An empty send drafts a shorter cut from the spoken words: silence, filler words, and air gaps come out. A typed time range still trims or drops a span with CPU ffmpeg. A file over 1 GB or longer than 15 minutes is refused. Profile is sign-in. The same cut tools are on the CLI and the MCP server.

Nothing in Invook collects telemetry. The build scripts set `TURBO_TELEMETRY_DISABLED` and `NEXT_TELEMETRY_DISABLED` so the toolchain does not phone home either.

The product is recorded in [ADR 0033](docs/adr/0033-cut-chat.md) and [ADR 0035](docs/adr/0035-cut-first-draft.md). The November 2026 planning draft, [docs/design/platform-plan.md](docs/design/platform-plan.md), describes a scene editor that is not in this tree. Later decisions are in [docs/adr/](docs/adr/).

## Licence

Apache-2.0. See [LICENSE](LICENSE), [NOTICE](NOTICE), and [TRADEMARKS](TRADEMARKS).

ffmpeg is a separate program. The pin and build script are in [third_party/ffmpeg](third_party/ffmpeg). No ffmpeg binary is committed.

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

## Local loop

No cloud account is required. `pnpm dev` starts `supabase start` and MinIO when those ports are closed, migrates, then starts the API and the web app at <http://127.0.0.1:5173>. It prints which tool is missing instead of continuing without it.

```sh
pnpm install
pnpm build
pnpm dev
```

Docker and the Supabase CLI have to be installed for `supabase start`. MinIO has to be on `PATH` (or `MINIO_BIN`). A port that is already open is left as it is. `docker compose` remains a Postgres and MinIO stand-in when you start those yourself. In another shell:

```sh
curl -s -X POST http://127.0.0.1:3000/v1/dev/keys
# set INVOOK_API_KEY from the token field, then:
pnpm --filter @invook/cli exec invook whoami
pnpm --filter @invook/cli exec invook project create --name "Demo"
pnpm --filter @invook/cli exec invook cut trim --asset-id <id> --start 0 --end 1
```

`POST /mcp` speaks MCP with the same bearer token. The API verifies Supabase JWTs against the project's JWKS when `SUPABASE_URL` is set. `INVOOK_DEV` exposes `POST /v1/dev/keys` for a local machine. Leave it unset anywhere else. `invook login` prints a Profile URL on the web app, which confirms the pairing code.

Do not add cloud account credentials to the repository.

## Repository map

The tree is the cut editor.

- `apps/web` — Home, Cut, and Profile.
- `apps/api` — REST and MCP. Only apps construct adapters.
- `apps/cli` — `invook` command and the stdio MCP server.
- `packages/` — domain, ports, core, contract, and adapters.
- `packages/renderer` — CPU ffmpeg trim, drop, and join.
- `packages/adapters/` — one package per external system. Adapters do not import each other.
- `supabase/` — local stack, migrations, and policy tests.
- `third_party/ffmpeg/` — separate ffmpeg build. No binary.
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
| [.github/ISSUE_TEMPLATE/](.github/ISSUE_TEMPLATE/)                   | Bug, feature, and documentation forms                   |
| [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md) | What a pull request explains                            |
| [.github/dependabot.yml](.github/dependabot.yml)                     | Weekly dependency updates                               |
| [docs/adr/](docs/adr/)                                               | Architecture decision records                           |
| [DCO](DCO)                                                           | Developer Certificate of Origin 1.1                     |

## Help

Questions go to GitHub Discussions. Defects use the issue forms. Vulnerabilities go through [SECURITY.md](SECURITY.md), never through a public issue. See [SUPPORT.md](SUPPORT.md).
