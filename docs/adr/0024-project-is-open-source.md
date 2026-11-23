<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0024: The whole project is open source

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

A partially open core would make the self-host story and the licence story both conditional.

## Decision

The engine, the API, the worker, the web app, the CLI, the site, and the infrastructure code are in this Apache-2.0 repository.

## Consequences

Third-party programmes that cannot be Apache-2.0, notably GPL ffmpeg, stay outside the linked code and are named in NOTICE.
