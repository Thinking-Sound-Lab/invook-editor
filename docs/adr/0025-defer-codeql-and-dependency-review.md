<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0025: Defer CodeQL and dependency review

- Status: accepted
- Date: 2026-11-23
- Source: repository is internal; Code security is disabled

## Context

The design document lists CodeQL and GitHub dependency review as day-one checks. On this internal repository both fail before they review anything. CodeQL analyzes the tree, then upload is rejected with "Code Security must be enabled for this repository to use code scanning." Dependency review gets `403 Forbidden` from the dependency-review API. The maintainer decided those workflows are not needed until the repository is public or Code security is enabled.

## Decision

`.github/workflows/codeql.yml` and `.github/workflows/dependency-review.yml` are removed. `CI / verify`, OpenSSF Scorecard, and Dependabot stay.

Scorecard still runs on pushes to `main` and on its weekly schedule. It does not upload `results.sarif`. That step used `github/codeql-action/upload-sarif`, and code scanning rejects the upload with the same "Code Security must be enabled" error that removed CodeQL. Leaving the upload in place would turn `main` red after merge. The job does not request `security-events: write` until the upload returns.

Until dependency review returns, `pnpm licences` (`scripts/check-dependency-licences.mjs`) is the pull-request gate for dependency licences. It reads `pnpm licenses list --json` and fails when a licence is outside the allowlist in section 15.8, including BlueOak-1.0.0. `CI / verify` runs it. It does not detect known vulnerabilities, and it needs no GitHub setting. When `packages/scene-kit/libraries.json` exists, the same allowlist is applied to each library's `licence` field.

Restore both workflows when the repository is public, or when Code security is enabled at the repository's code-security settings (and the dependency graph, if that switch is separate). Do not skip the jobs to make a red check go green.

## How to restore

CodeQL (`github/codeql-action` `1bd86f2fdb4b86187fa4059f16f31a3202acc9ea`), on pull requests, pushes to `main`, and a weekly schedule. The job needs `actions: read`, `contents: read`, `security-events: write`, and `packages: read`. Language: `javascript-typescript`.

Dependency review (`actions/dependency-review-action` `bbc44d14a204704ccc493733616cd1e93a0321ec`) on pull requests only, with `contents: read`. Fail on severity `moderate`, with the licence check on. Allow Apache-2.0, MIT, BSD-2-Clause, BSD-3-Clause, ISC, 0BSD, CC0-1.0, Unlicense, MPL-2.0, OFL-1.1, CC-BY-4.0, and BlueOak-1.0.0. BlueOak-1.0.0 is the licence of minimatch 11, which ESLint 10 requires.

Checkout for both is `actions/checkout` `3d3c42e5aac5ba805825da76410c181273ba90b1` with `persist-credentials: false`.

Restore the Scorecard upload in the same change, once code scanning accepts it. After the Scorecard step, upload `results.sarif` with `github/codeql-action/upload-sarif` `1bd86f2fdb4b86187fa4059f16f31a3202acc9ea`, and give that job `security-events: write`.
