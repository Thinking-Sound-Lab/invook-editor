<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0038: Run the editing agent behind the Cut chat, on any configured model

- Status: superseded. The chat left the website in [ADR 0039](0039-agent-first-mcp-and-cli.md), and its agent, routes and components were deleted in [ADR 0041](0041-talking-head-editor.md).
- Date: 2026-11-26

## Context

[ADR 0037](0037-own-agent-harness.md) built the editing agent and tried it from a terminal. The product is a chat window: a person attaches a video, the agent listens to the sound and looks at the picture, cuts the video, and hands it back in the chat. The operator has an OpenAI key and wants to choose between models.

## Decision

The API serves `POST /v1/agent/chat`, which streams an AI SDK UI message stream, and `GET /v1/agent/models`. The Cut page uses `useChat`. It sends only its newest message. Attachments are `data-attachment` parts that carry an asset id. The server holds the history and only appends to it, and a chat belongs to the person who started it.

Each chat holds a `MediaWorkspace` from `@invook/agent`: uploads as local files, the timeline, and cached analysis. The agent's tools come in four groups:

- **Sound:**
  - `get_transcript`: word times.
  - `find_silences`: ffmpeg `silencedetect`, which needs no speech service.
- **Picture:**
  - `find_scenes`: shot changes from ffmpeg's scene score.
  - `contact_sheet`: evenly spaced frames tiled into one image.
  - `look`: single frames.
- **Editing:** `rough_cut`, `edit_timeline`, `get_timeline`. Without word times, `rough_cut` cuts pauses found from the sound level.
- **Output:** `render`, which saves the cut to the library and plays it inline.

`@invook/ai-models` is the one adapter that knows providers. It offers a model only when its key is set:

- Claude Opus 5.5 and Claude Sonnet 5.5 with `ANTHROPIC_API_KEY`. Opus is the default when present.
- GPT-6.2 Sol and GPT-6.2 Astra with `OPENAI_API_KEY`.

Word times come from Deepgram with filler words kept, when `DEEPGRAM_API_KEY` is set. Otherwise they come from OpenAI whisper-1 with a filler prompt. A chat keeps one model for its whole life, because providers cannot read each other's reasoning history.

All analysis runs on the server with ffmpeg; WebGPU is not used. The file and ffmpeg are already there, and silence and shot detection take seconds. In-browser speech models would download tens to hundreds of megabytes onto every device, and phone browsers limit WebGPU memory.

## Consequences

The earlier `POST /v1/cut/chat` loop is removed, along with its stand-in planner, the `INVOOK_MODEL_API_KEY` planner, and the `INVOOK_TRANSCRIBE_BIN` and `INVOOK_TRANSCRIBE_API_KEY` transcription settings ([ADR 0033](0033-cut-chat.md), [ADR 0035](0035-cut-first-draft.md)).

Chats and their workspaces live in API memory: a restart forgets them, and one API process serves them. The next step stores messages and timelines in Postgres and reads uploads from S3 without loading them whole. `pnpm dev:local` runs the in-memory API and the web app without Docker, reading keys from `.env`.
