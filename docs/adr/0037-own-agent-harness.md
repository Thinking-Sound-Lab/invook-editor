<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0037: Run our own editing agent on the AI SDK, editing a timeline

- Status: superseded. The tools moved to `@invook/editor`, and the timeline is stored with the project, in [ADR 0039](0039-agent-first-mcp-and-cli.md). `@invook/agent` and the agent lab were deleted in [ADR 0041](0041-talking-head-editor.md).
- Date: 2026-11-26

## Context

The Cut chat in [ADR 0033](0033-cut-chat.md) plans one instruction with a regular expression or one model call. It has no memory of earlier turns, and each step re-encodes the whole video. The product needs an agent that holds a conversation, reads what was said, checks its own work, and later adds subtitles, graphics, and cut-outs. Claude Managed Agents was considered. The agent's tools are our own functions and need no sandbox, so hosting the loop ourselves costs little and keeps conversations in our database.

## Decision

`@invook/agent` is the editor: standing instructions, tools, and a `ToolLoopAgent` from the Vercel AI SDK. The caller passes the model, so the package holds no key, and tests use a scripted model. The default model is `claude-opus-5-5` at effort `high`, with Anthropic's server-side refusal fallback on.

The tools read and change a timeline, not video files:

- `list_sources`
- `get_transcript`, which returns phrases or word times
- `rough_cut`, which runs the ADR 0035 rules and lists every removed span
- `edit_timeline`
- `get_timeline`, which reads the cut back with its words
- `look`, which returns still frames

The timeline lives in `@invook/schema`. It holds a list of tracks, and its one track kind today is video clips, each a span of one source. Edits are pure functions, and the video is rendered once from the timeline. The renderer joins clips from several sources in one ffmpeg pass, with a 12 ms audio fade at each join.

Conversations only append. The instructions and the tool list stay fixed for a conversation, because Claude Opus 5.5 rejects a history whose earlier content changed.

Phase 0 is `apps/agent-lab`, a terminal bench. It runs the agent on local files, renders a preview after every turn that changes the cut, and logs each tool call. It also compares Deepgram, AssemblyAI, and OpenAI on how many filler words they keep. Deepgram is asked for `filler_words`, AssemblyAI for `disfluencies`, and whisper gets a filler prompt.

## Consequences

The timeline is not yet stored with a project. [ADR 0026](0026-project-document-schema.md) is unchanged until the API stores it in Phase 1. The same `EditorWorkspace` interface is then implemented over S3 and Postgres. Subtitles, graphics, and cut-outs become new track kinds and new tools.
