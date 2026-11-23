<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# Governance

Invook is maintainer-led. The licence is Apache-2.0 and stays an OSI-approved licence. Changing the licence, or moving the project to a foundation, needs the agreement of contributors as well as a majority of maintainers.

## Roles

| Role        | What they may do                                                       |
| ----------- | ---------------------------------------------------------------------- |
| Contributor | Anyone with a merged change                                            |
| Reviewer    | Approve changes in the areas named in [MAINTAINERS.md](MAINTAINERS.md) |
| Maintainer  | Merge, release, and vote                                               |

The current maintainer is [@abhishekucs](https://github.com/abhishekucs), listed in [MAINTAINERS.md](MAINTAINERS.md). Release credentials and incoming security reports are limited to maintainers. Reports can also go to [abhishek@thinkingsoundlab.com](mailto:abhishek@thinkingsoundlab.com). Releases are built in CI from a tag. Nobody publishes a release from a laptop.

## Decisions

Ordinary changes use lazy consensus. A pull request or an ADR is accepted when no maintainer objects within **5 working days** of the proposal, the required review is in, and the checks are green. The design document required a stated period and did not give a number; five working days is that period.

A disagreement is settled by a majority of maintainers. Silence after the period is consent.

These changes need an ADR in [docs/adr/](docs/adr/):

- a port
- the project document schema
- the scene authoring API
- the public tool contract (MCP, REST, and CLI)
- a security control
- these governance rules

## Becoming a maintainer

Sustained, reviewed contributions, a nomination by a current maintainer, and approval by a majority of maintainers. The same majority can remove a maintainer who is inactive or who breaks the [code of conduct](CODE_OF_CONDUCT.md).

## Review

Every change is reviewed by someone other than its author before it merges. The main branch cannot be pushed to directly or deleted, and it requires the CI checks and one approving review. Maintainers use two-factor authentication.

## Later

If several organisations become regular contributors, the maintainers look at moving the project to a neutral foundation. That move is itself a decision under this document.
