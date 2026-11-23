<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0010: Do not adopt a hosted sandbox service

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

Blaxel and boat.dev were considered for running agent code. A hosted sandbox adds a vendor and a second place where code executes.

## Decision

Agent code runs in the browser: a sandboxed iframe on a separate origin for preview, and headless Chromium in Lambda for render. There is no server-side execution of arbitrary scripts in the first release. `SandboxProvider` is not implemented until that later feature is built.

## Consequences

The preview host (`apps/preview-host`) is the sandbox origin. The API does not evaluate scene JavaScript.
