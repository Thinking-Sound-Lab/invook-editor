<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0033: Cut a phone video in a chat

- Status: accepted. The chat loop is replaced by [ADR 0038](0038-agent-chat.md), and the `trim`, `drop_span`, and `export_cut` tools are removed by [ADR 0039](0039-agent-first-mcp-and-cli.md).
- Date: 2026-11-24

## Context

The library in [ADR 0020](0020-dashboard-without-prompt-box.md) shows videos a person has already made. A phone video is a different job: the person uploads an mp4 or mov and asks for a shorter cut. ffmpeg trims and joins that file.

## Decision

The web app’s main navigation is Home, Cut, and Profile. Home lists exported cuts. Cut is a chat: the person uploads a video and writes an instruction. Profile is sign-in, a display name, and sign-out. `invook login` opens Profile with a pairing code, and that page confirms the code. Hosted Supabase is used when it is configured. A local profile is enough when it is not.

The chat is a small server-side loop. It reads the message and calls three tools: `trim` (keep a range), `drop_span` (remove a range and join the kept parts), and `export_cut` (copy the result into the library). Those tools are the same registry entries the CLI and the MCP server already expose. They run through `FfmpegRunner` on CPU. They do not draw frames and they do not add a render backend.

When `INVOOK_MODEL_API_KEY` is unset, a deterministic stand-in plans the tools. `cut 0:12 to 0:18` keeps that span and then exports. `drop 0:12 to 0:18` removes it. An empty message is a first draft. [ADR 0035](0035-cut-first-draft.md) specifies that draft, the transcription path it follows, and the 1 GB and 15 minute limits. No API key is invented.

## Consequences

A phone cut is an ffmpeg trim or concat of the uploaded file. Home, Cut, and Profile do not draw a timeline, a scene, or a live preview.
