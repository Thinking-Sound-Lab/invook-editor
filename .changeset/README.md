<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# Changesets

Invook uses [Changesets](https://github.com/changesets/changesets) in fixed mode. Every package shares one version.

```sh
pnpm changeset
```

Add a changeset when user-facing behaviour changes. Do not add one for a change that users cannot observe. The root package `invook` is ignored. New workspace packages join the fixed group in `config.json`.
