<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0039: Agent first: the editing tools over MCP and the CLI, with no chat in the app

- Status: accepted. The web app became the talking-head editor, and the chat code was deleted, in [ADR 0041](0041-talking-head-editor.md).
- Date: 2026-11-29

## Context

[ADR 0038](0038-agent-chat.md) put the editing agent behind a chat on the Cut page, running on a model and an API key that Invook pays for. Most people who would edit video by talking already pay for Claude or ChatGPT, and those apps can call MCP tools. Invook's value is the tools and the rendering, not one more chat window. This returns to the direction of [ADR 0020](0020-dashboard-without-prompt-box.md) and [ADR 0021](0021-agent-connection-is-phase-one.md).

## Decision

The editing tools are written once in `@invook/editor`, which has no AI SDK in it:

- `list_sources`, `get_transcript`, `find_silences`, `find_scenes`
- `contact_sheet` and `look`, which return JPEG frames
- `rough_cut`, `edit_timeline`, `get_timeline`
- `render`

The package also holds the `EditorWorkspace` interface, `MediaWorkspace` over files and ffmpeg, and the guide an agent reads. The hosted MCP server, the CLI's two MCP servers, the CLI's `invook edit` commands, and the built-in agent in `@invook/agent` all wrap this one list.

Hosted editing:

- **Tools.** `/mcp` lists the public contract tools from [ADR 0028](0028-public-tool-contract.md), then the editing tools. Each editing tool takes a `projectId`. The server sends the editing guide as its MCP instructions. The CLI calls the same tools at `POST /v1/projects/:projectId/edit/:tool`.
- **Permissions.** A read-only tool needs `projects:read`. The others also need `projects:write` and `assets:write`.
- **Sources.** A project's sources are its uploaded videos, never the videos Invook made from them. Ids (`s1`, `s2`, ...) follow upload order and never change. A new upload joins the end of the cut.
- **Storage.** The source list and the timeline are saved in the project document's optional `editing` field, which amends [ADR 0026](0026-project-document-schema.md). Each save is a new document revision, and a write that meets a newer revision fails with `E_CONFLICT`. A transcript is stored next to its upload, so each file is transcribed once.
- **Renders.** `render` saves the cut to the project's library. It returns a link to `/v1/media/:assetId`, signed with HMAC, that plays and downloads the mp4 for seven days without signing in.
- **Uploads.** An agent on claude.ai or chatgpt.com cannot send a file. When a project has no video, the tools give the agent a link to the web app's Upload page for that project. A client that can send files uses `create_upload`, or `upload_file` in `invook mcp`.

Local editing: `invook mcp --local` and `invook edit --local` keep projects in `~/.invook/projects`. They read videos where they are, never upload them, and run ffmpeg on that computer. Word times come from Deepgram or OpenAI when `DEEPGRAM_API_KEY` or `OPENAI_API_KEY` is set. Without one, the tools work from the sound level and the picture.

The web app becomes a companion to the agent:

- **Home** lists renders.
- **Upload** takes `?project=` from the link an agent sends.
- **Connect** makes an API key (`POST /v1/keys`) and gives setup for Claude Code, Cursor, and apps that run the CLI.
- **Profile** is unchanged.

The Cut chat is gone from the navigation and the routes. Its components, the `/v1/agent/*` routes, `@invook/agent`, and the agent lab stay in the code base, so the chat can return.

## Consequences

claude.ai, ChatGPT, and Claude Code sign in through Invook's own OAuth server ([ADR 0040](0040-mcp-sign-in.md)). API keys stay for Cursor and anything that runs `invook mcp`.

Each tool call rebuilds the project's workspace from storage:

- Uploads are copied to the API's disk the first time they are needed.
- Silence and shot results are kept in memory per API process.
- As in ADR 0038, one API process serves every project.

Transcription is paid by Invook, because an MCP client cannot send audio to the user's model. The one-shot `trim`, `drop_span`, and `export_cut` tools from [ADR 0033](0033-cut-chat.md) are removed from MCP, REST, and the CLI, so agents have one way to cut: the timeline.

The CLI is not published to npm yet, so the setup for Claude Desktop and other CLI-based apps needs the CLI built from this repository.
