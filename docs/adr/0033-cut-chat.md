<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0033: Cut a phone video in a chat

- Status: accepted
- Date: 2026-11-24

## Context

The library in [ADR 0020](0020-dashboard-without-prompt-box.md) shows videos a person has already made. A phone video is a different job from a scene: the person uploads an mp4 or mov and asks for a shorter cut. Drawing frames for that would use the renderer for something ffmpeg already does.

## Decision

The web app’s main navigation is Home, Cut, and Profile. Home lists exported cuts. Cut is a chat: the person uploads a video and writes an instruction. Profile is sign-in, a display name, and sign-out. Hosted Supabase is used when it is configured. A local profile is enough when it is not.

The chat is a small server-side loop. It reads the message and calls three tools: `trim` (keep a range), `drop_span` (remove a range and join the kept parts), and `export_cut` (copy the result into the library). Those tools are the same registry entries the CLI and the MCP server already expose. They run through `FfmpegRunner` on CPU. They do not draw frames and they do not add a render backend.

When `INVOOK_MODEL_API_KEY` is unset, a deterministic stand-in plans the tools. `cut 0:12 to 0:18` keeps that span and then exports. `drop 0:12 to 0:18` removes it. No key is invented. Scene, preview, and timeline code stay in the build. They are not linked from this navigation.

## Consequences

A phone cut is an ffmpeg trim or concat of the uploaded file. The timeline remains view-only for project previews and is not a control on Home, Cut, or Profile.
