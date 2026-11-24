<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0020: The dashboard connects an agent and shows videos

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

The operator does not want a built-in prompt box. The agent the person already uses is the editor.

## Decision

The dashboard is a connect-your-agent panel and a video library. There is no prompt box in the first release. A prompt box is only a possible later phase.

## Consequences

`apps/web` is the home for that UI. The scaffold page is not the dashboard.
