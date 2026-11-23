<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# Contributing to Invook

Thanks for helping. Invook is Apache-2.0. Contributions come in under that licence. There is no contributor licence agreement.

## Setup

Install Node.js 22 and pnpm 10.33.4 (`corepack enable`). Then:

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm architecture
pnpm licences
```

`pnpm licence`, after `pip install reuse==6.3.0`, checks file headers. It wraps `reuse lint` and ignores files Git already ignores, because reuse 6.3.0 still scans nested ignored directories such as `dist/` after a build. `pnpm licences` checks every dependency in the lockfile against the allowlist below. It does not use a GitHub feature. Before you open a pull request, run the same commands CI runs. See [.github/workflows/ci.yml](.github/workflows/ci.yml).

## Pull requests

1. Branch from `main`.
2. Keep the change focused. A package that needs "and" in its description is split.
3. Sign off every commit (below).
4. Fill in the pull request template: what changed and why, how you tested it, whether rendered output changes, and whether a changeset is included.
5. A maintainer other than the author reviews the change before it merges. `main` is protected: no direct pushes, no deletion, passing checks, and one approving review. Turning that protection on is a repository setting; the files here are what the checks are.

## Developer Certificate of Origin

Invook uses the [Developer Certificate of Origin 1.1](DCO), not a CLA. Add a `Signed-off-by` trailer to every commit:

```sh
git commit -s
```

By doing that you certify the statement in [DCO](DCO). CI rejects a pull request whose commits are missing the trailer.

The project's licence does not change without the agreement of contributors. See [GOVERNANCE.md](GOVERNANCE.md).

## Engineering principles

The design document, section 13, is the full statement. The rules a review checks are:

- **Direction of dependencies.** Domain and engine packages import no cloud SDK, database client, or application framework. Ports are interfaces and may depend on domain types. Core depends on domain and ports, never on an adapter. Adapters implement one port and do not import each other. Apps are the only composition roots that construct adapters. `apps/api/src/composition.ts` and `apps/worker/src/index.ts` are those roots.
- **dependency-cruiser enforces this.** `pnpm architecture` fails the build on a forbidden import, and it fails if the checked-in violations under `fixtures/` stop being violations. The `development` export condition points at TypeScript source so the checker can see workspace imports. Node and `tsc` do not use that condition.
- **Functions and interfaces, not class hierarchies.** Ports are interfaces. Adapters are factory functions. Domain logic is pure functions. Do not use inheritance to share behaviour.
- **No port without a second implementation.** Add an interface when two implementations exist, or when a test fake is needed. `SandboxProvider` is not in the code until that feature is built. Put contract tests in `@invook/testing` and run them from each adapter.
- **Constructor injection only.** A use case receives its ports as arguments. No global singletons and no service locator.
- **Where cloud SDKs may be imported.** `@aws-sdk/*` only in `storage-s3`, `render-lambda`, `media-lambda`, and `transcribe-aws`. `@temporalio/*` only in `workflow-temporal`. `@supabase/*` only in `auth-supabase` and `apps/web` (sign-in). `drizzle-orm` only in `db-postgres`. `aws-cdk-lib` only in `infra`. Extend the rule in the same pull request if a new home is required.
- **Decisions.** A change to a port, the project document schema, the scene authoring API, the public tool contract, security controls, or these governance rules needs an ADR in [docs/adr/](docs/adr/).

## Code and tests

TypeScript is strict. Prefer `import type` for types (`verbatimModuleSyntax` is on). Format with Prettier and lint with ESLint.

Add or update a test for behaviour you change. Vitest collects `*.test.ts` under apps, packages, functions, and infra. Tests run against built workspace packages, so build before you test.

User-facing changes add a changeset (`pnpm changeset`). Changesets runs in fixed mode: every package shares one platform version. Before 1.0 the version is `0.y.z` and a minor release may break things. A change that alters rendered pixels or audio is called out in the pull request even when the API is unchanged. A changeset is not required for a change with no user-facing effect. See [CHANGELOG.md](CHANGELOG.md).

Packages are `private` until the first release. Do not publish from a laptop. Releases are built in CI from a tag.

## Licence headers

Every source file starts with:

```ts
// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0
```

Code, scenes, and examples are Apache-2.0. Documentation is CC-BY-4.0. [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) is CC-BY-SA-4.0 because it is adapted from Contributor Covenant 3.0. Files that cannot hold a comment are listed in [REUSE.toml](REUSE.toml). `pnpm licence` must pass.

A new dependency is allowed only under Apache-2.0, MIT, BSD-2-Clause, BSD-3-Clause, ISC, 0BSD, CC0-1.0, Unlicense, MPL-2.0 used unmodified, OFL-1.1 for fonts, CC-BY-4.0 for documentation and data, or BlueOak-1.0.0. GPL, AGPL, LGPL, SSPL, the Business Source License, source-available licences, and packages with no licence are not linked into Invook. GSAP is out. GPL ffmpeg is allowed only as the separate program in `third_party/ffmpeg`. Do not add `ffmpeg-static` or any other bundled ffmpeg.

`pnpm licences` fails when a dependency's licence is not on that list. An `OR` expression passes when one side is allowed. ESLint 10 depends on minimatch 11, `@isaacs/nonrecursive-glob-match`, and `graceful-fs`, which use BlueOak-1.0.0, so that permissive licence is on the list. GitHub dependency review, which would also check known vulnerabilities, stays deferred ([ADR 0025](docs/adr/0025-defer-codeql-and-dependency-review.md)). Next.js lists `sharp` as an optional dependency. Invook removes it in `pnpm-workspace.yaml` so the LGPL libvips binary is not installed. Do not use `next/image` until that choice is revisited in an ADR.

## Secrets

Do not commit credentials, `.env` files, or cloud account identifiers that are secret. `pnpm setup:auth`, `pnpm setup:temporal`, and `pnpm secrets:set` print the environment they need and exit without calling a cloud API.

## Conduct

Be kind. Read [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Report vulnerabilities as [SECURITY.md](SECURITY.md) describes.
