<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# Invook

Invook is an open-source editor for talking-head and UGC video. Upload one take or several, and Invook makes a tight first rough cut straight away, so each phrase starts as soon as the last one ends. It cuts:

- every silence before, between and after the words;
- filler words (um, uh, you know, I mean, a filler "like");
- every pause over 0.12 s, down to 0.06 s of air at the join, with the room's sound carried over every cut, up to 0.1 s either side where it is quiet, so no gap or jump can be heard;
- retakes: a language model reads every take together, keeps the best delivery of a line said more than once, in the same take or another, and drops false starts and stumbles.

The model also works out what the video is saying and puts the pieces in the order that makes the most sense: an introduction recorded last moves to the front, as does a hook said late. Otherwise it keeps the order you recorded ([ADR 0049](docs/adr/0049-tight-first-pass-in-story-order.md)).

The editor then shows the cut on a timeline with thumbnails and the waveform, laid out like a phone video editor, with each kind of track in its own colour. Split a piece at the playhead, speed it up or slow it down with the voice's pitch kept, drag a piece's handle to trim it to the frame, put back any part that was cut, move a take or a moved section earlier or later, and play the result in the browser without waiting for a render. Export renders the mp4 on your own device, with the browser's hardware video encoder and a WebGL2 pass on the GPU, at 1080p unless you pick 720p or the original size. Browsers that cannot do that fall back to the server. A file over 1 GB or longer than 15 minutes is refused.

Captions and zooms sit on the timeline as layers. Captions come word by word from the transcript in three styles (Pop, Clean and Highlight), at the top, middle or bottom of the picture; tap one to fix its words or hide it. Agents can add zooms: auto zoom punches in from one clip to the next so the jump cuts read as deliberate, and any piece can get its own zoom, stronger, softer, punched or pushed. The editor shows them on the timeline to change or delete. Layers follow their words through every trim, and export draws them on your device. They are items on layer tracks that agents can add to and change by id ([ADR 0045](docs/adr/0045-editable-layers.md), [ADR 0046](docs/adr/0046-tracks-and-items.md)).

Text comes in four presets (Headline, Label, Lower third and Typewriter), each with its own entrance and exit. Motion graphics are written as code by an agent, or taken from the three that come with Invook, and run in a sandboxed worker; their settings show as fields. Agents can apply a template (Bold, Clean or Story), which lays out captions, zooms, a hook or your name, and a closing call to action, and every part stays editable ([ADR 0047](docs/adr/0047-text-motion-and-templates.md)).

Pictures go over the video: a screenshot as a 50/50 with you in the bottom half, full screen, or in a box, and they stay with the words they belong to. Music or a voiceover goes under the video at its own volume and plays on over every cut ([ADR 0051](docs/adr/0051-speed-pictures-and-sound.md)).

The same editing tools reach AI agents. Claude, ChatGPT, Cursor or any MCP client can edit a project through the API's `/mcp`, or files on the user's own computer through `invook mcp --local`. Connect makes an API key and shows each client's setup.

Nothing in Invook collects telemetry. The build scripts set `TURBO_TELEMETRY_DISABLED` and `NEXT_TELEMETRY_DISABLED` so the toolchain does not phone home either.

The editor is recorded in [ADR 0041](docs/adr/0041-talking-head-editor.md), and the agent tools in [ADR 0039](docs/adr/0039-agent-first-mcp-and-cli.md). The November 2026 planning draft, [docs/design/platform-plan.md](docs/design/platform-plan.md), describes a scene editor that is not in this tree. Later decisions are in [docs/adr/](docs/adr/).

## Licence

Apache-2.0. See [LICENSE](LICENSE), [NOTICE](NOTICE), and [TRADEMARKS](TRADEMARKS).

ffmpeg is a separate program. The pin and build script are in [third_party/ffmpeg](third_party/ffmpeg). No ffmpeg binary is committed.

## Quick start

Requirements: Node.js 22, pnpm 10.33.4 (`corepack enable`), and Python 3.12 if you want to run the licence check.

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm architecture
pnpm licence
pnpm licences
```

`pnpm licence` needs the [REUSE tool](https://reuse.software/) (`pip install reuse`). `pnpm licences` checks dependency licences in the lockfile and needs no extra tool.

## Local loop

No cloud account is required. `pnpm dev` starts `supabase start` and MinIO when those ports are closed, migrates, then starts the API and the web app at <http://127.0.0.1:5173>. It prints which tool is missing instead of continuing without it.

```sh
pnpm install
pnpm build
pnpm dev
```

Docker and the Supabase CLI have to be installed for `supabase start`. MinIO has to be on `PATH` (or `MINIO_BIN`). A port that is already open is left as it is. `docker compose` remains a Postgres and MinIO stand-in when you start those yourself. In another shell:

```sh
curl -s -X POST http://127.0.0.1:3000/v1/dev/keys
# set INVOOK_API_KEY from the token field, then:
pnpm --filter @invook/cli exec invook whoami
pnpm --filter @invook/cli exec invook project create --name "Demo"
pnpm --filter @invook/cli exec invook edit list-sources --project <projectId>
```

`POST /mcp` speaks MCP with the same bearer token. The API verifies Supabase JWTs against the project's JWKS when `SUPABASE_URL` is set. `INVOOK_DEV` exposes `POST /v1/dev/keys` for a local machine. Leave it unset anywhere else. `invook login` prints a Profile URL on the web app, which confirms the pairing code.

Do not add cloud account credentials to the repository.

## Quickest local run

`pnpm dev:local` needs no Docker or Supabase. It keeps projects and uploads in memory, so a restart forgets them. It needs ffmpeg (`brew install ffmpeg`, or `INVOOK_FFMPEG`). Copy `.env.example` to `.env`; `DEEPGRAM_API_KEY` or `OPENAI_API_KEY` there gives the tools word times. Then open the web address it prints, sign up with any display name, and choose New video.

## Run in Docker

`pnpm docker:up` builds and starts two containers from `docker-compose.app.yml`:

- **API:** the API with ffmpeg beside it, the image that runs on AWS (`apps/api/Dockerfile`).
- **Web:** the web app, for local use; production runs it on Vercel.

Keys come from `.env` when the containers start and are never copied into an image. The web app is at <http://127.0.0.1:5174> and the API at <http://127.0.0.1:3000>; both listen on loopback only. Projects and uploads live in the API's memory, so `pnpm docker:down` forgets them. After editing `.env`, run `pnpm docker:up` again to restart with the new keys.

Sign-in uses a local display name until `.env` names a Supabase project. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, turn on the Google provider in the project, and add `http://127.0.0.1:5174/auth/callback` to its redirect URLs; sign-in and sign-up then start with Google, with email and password below ([ADR 0048](docs/adr/0048-sign-in-with-google.md)).

## Connect an AI agent

Add Invook to your AI with the MCP address, `<api>/mcp` (`http://127.0.0.1:3000/mcp` in the Docker stack). claude.ai, ChatGPT, and Claude Code sign you in through Invook ([ADR 0040](docs/adr/0040-mcp-sign-in.md)). They open the consent page in the web app, you choose Allow, and they can edit your videos. For example:

```sh
claude mcp add --transport http invook http://127.0.0.1:3000/mcp
# then run /mcp in Claude Code and choose Authenticate
```

claude.ai and ChatGPT reach the server from the internet, so they need Invook at a public https address. Production sets `INVOOK_OAUTH_SECRET`, so sign-ins survive restarts.

Clients that cannot sign in, such as Cursor and `invook mcp`, use an API key from the Connect page. That page also lists connected apps and disconnects them.

Then ask the agent to edit. It creates a project and sends you to the Upload page for the video. It edits with the tools and replies with a link to the render.

To edit files on your own computer instead, with nothing uploaded, run `claude mcp add invook-local -- invook mcp --local` (it needs ffmpeg). The same tools work from a terminal, for example `invook edit rough-cut --project <id> --source-id s1`; run `invook --help` for the list.

## Repository map

The tree is the cut editor.

- `apps/web` — marketing page, sign-in and sign-up, then Home, Upload, the editor at `/edit`, Connect, and Profile. Next.js with the shadcn theme from `packages/ui`.
- `apps/api` — REST and the hosted MCP server, with the editing tools over stored projects. Only apps construct adapters.
- `apps/cli` — the `invook` command, `invook mcp` for an Invook account, and `invook mcp --local` for files on this computer.
- `packages/` — domain, ports, core, contract, and adapters.
- `packages/editor` — the editing tools every agent uses, the media workspace over ffmpeg, and the guide agents read.
- `packages/adapters/ai-models` — word times from Deepgram or OpenAI speech, chosen by which key is set.
- `packages/schema` — stored shapes, including the timeline the agent edits.
- `packages/renderer` — CPU ffmpeg: probing, silence and shot detection, contact sheets and frames, and multi-source timeline renders.
- `packages/adapters/` — one package per external system. Adapters do not import each other.
- `supabase/` — local stack, migrations, and policy tests.
- `third_party/ffmpeg/` — separate ffmpeg build. No binary.
- `docs/adr/` — architecture decision records.
- `packages/config/` — shared TypeScript, lint, and dependency rules.

`packageId` and `dependsOn` exports are scaffold markers so the dependency rules have a real graph. They are not a stable API. Replace the module body when you implement a package, and keep the package name and the dependency direction.

## Project documents

| File                                                                 | Purpose                                                 |
| -------------------------------------------------------------------- | ------------------------------------------------------- |
| [LICENSE](LICENSE)                                                   | Apache-2.0, the text GitHub and package registries read |
| [LICENSES/](LICENSES/)                                               | Licence texts for REUSE, including Apache-2.0           |
| [NOTICE](NOTICE)                                                     | Copyright line and third-party programme notices        |
| [CONTRIBUTING.md](CONTRIBUTING.md)                                   | Setup, reviews, sign-off, and engineering rules         |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)                             | Contributor Covenant 3.0                                |
| [SECURITY.md](SECURITY.md)                                           | How to report a vulnerability                           |
| [GOVERNANCE.md](GOVERNANCE.md)                                       | How decisions are made                                  |
| [MAINTAINERS.md](MAINTAINERS.md)                                     | Who holds which role                                    |
| [.github/CODEOWNERS](.github/CODEOWNERS)                             | Review ownership                                        |
| [SUPPORT.md](SUPPORT.md)                                             | Where to ask questions                                  |
| [CHANGELOG.md](CHANGELOG.md)                                         | Keep a Changelog history                                |
| [TRADEMARKS.md](TRADEMARKS.md)                                       | How the Invook name may be used                         |
| [REUSE.toml](REUSE.toml)                                             | Licence data for files that cannot carry a header       |
| [.github/ISSUE_TEMPLATE/](.github/ISSUE_TEMPLATE/)                   | Bug, feature, and documentation forms                   |
| [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md) | What a pull request explains                            |
| [.github/dependabot.yml](.github/dependabot.yml)                     | Weekly dependency updates                               |
| [docs/adr/](docs/adr/)                                               | Architecture decision records                           |
| [DCO](DCO)                                                           | Developer Certificate of Origin 1.1                     |

## Help

Questions go to GitHub Discussions. Defects use the issue forms. Vulnerabilities go through [SECURITY.md](SECURITY.md), never through a public issue. See [SUPPORT.md](SUPPORT.md).
