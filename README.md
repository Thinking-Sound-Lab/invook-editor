<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# Invook

**An open-source editor for talking-head and UGC video.** Upload your takes, and Invook makes a tight rough cut before the editor opens. Fix it on a timeline, add captions, text, pictures and music, and export the mp4 on your own device. AI agents get the same editing tools over MCP.

Hosted at [invook.ai](https://invook.ai). Apache-2.0.

## What it does

**The rough cut.** Invook cuts, across one take or several:

- every silence before, between and after the words;
- filler words (um, uh, you know, I mean, a filler "like");
- every pause over 0.12 s, down to 0.06 s of air at the join, carrying the room's sound over each cut so no gap can be heard;
- retakes: a language model reads every take together, keeps the best delivery of a line said more than once, and drops false starts and stumbles.

The model also puts the pieces in the order that tells the story best, so an introduction recorded last moves to the front ([ADR 0049](docs/adr/0049-tight-first-pass-in-story-order.md)).

**The editor.** The cut opens on a timeline with thumbnails and the waveform, laid out like a phone video editor ([ADR 0041](docs/adr/0041-talking-head-editor.md)). Split, trim to the frame, speed a piece up or down with the voice's pitch kept, put back anything that was cut, reorder takes, and play the result without waiting for a render.

**Layers.** Word-by-word captions in three styles, zooms, four text presets, motion graphics that run in a sandboxed worker, and one-click templates. Pictures go over the video as a 50/50, full screen or a box, and music or a voiceover plays under it. Every layer stays editable and follows its words through every trim ([ADR 0045](docs/adr/0045-editable-layers.md), [0046](docs/adr/0046-tracks-and-items.md), [0047](docs/adr/0047-text-motion-and-templates.md), [0051](docs/adr/0051-speed-pictures-and-sound.md)).

**Export.** The mp4 renders on your device with the browser's hardware encoder and a WebGL2 pass, at 1080p, 720p or the original size. Browsers that cannot do that fall back to the server ([ADR 0043](docs/adr/0043-export-on-the-device.md)). A file over 1 GB or longer than 15 minutes is refused.

**Agents.** Claude, ChatGPT, Cursor or any MCP client can edit a project through the API's `/mcp`, or files on your own computer through `invook mcp --local` ([ADR 0039](docs/adr/0039-agent-first-mcp-and-cli.md)).

Invook collects no telemetry, and its build scripts turn off Turbo's and Next.js's.

## Run it

Use Docker. You need Docker, Node.js 22 and pnpm 10.33.4 (`corepack enable`).

```sh
pnpm install
cp .env.example .env   # optional: speech and model keys, Supabase sign-in
pnpm docker:up
```

The web app is at <http://127.0.0.1:5174> and the API at <http://127.0.0.1:3000>, both on loopback only. `pnpm docker:down` stops them. Run `pnpm docker:up` again after changing code or `.env`.

- **Keys.** `.env` is read when the containers start and is never copied into an image. `DEEPGRAM_API_KEY` or `OPENAI_API_KEY` gives the tools word times; `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` lets a language model cut retakes and set the order. Without them the cut works from the sound alone.
- **Sign-in.** Without Supabase you sign in with a display name. With `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, sign-in starts with Google, with email and password below ([ADR 0048](docs/adr/0048-sign-in-with-google.md)); add `http://127.0.0.1:5174/auth/callback` to the project's redirect URLs.
- **Memory.** The Docker API keeps projects and uploads in memory, so stopping it forgets them. The image has its own ffmpeg.

## Connect an AI agent

Add the MCP address, `<api>/mcp`, to your AI. claude.ai, ChatGPT and Claude Code sign you in through Invook: they open a consent page in the web app, you choose Allow, and they can edit your videos ([ADR 0040](docs/adr/0040-mcp-sign-in.md)).

```sh
claude mcp add --transport http invook https://api.invook.ai/mcp
# then run /mcp in Claude Code and choose Authenticate
```

Clients that cannot sign in, such as Cursor and `invook mcp`, use an API key from the Connect page, which also lists and disconnects connected apps. Ask the agent to edit: it creates a project, sends you to the Upload page for the video, edits with the tools, and replies with a link to the render.

To edit files on your own computer with nothing uploaded, run `claude mcp add invook-local -- invook mcp --local` (it needs ffmpeg). The same tools work from a terminal, for example `invook edit rough-cut --project <id> --source-id s1`; `invook --help` lists them.

## Hosting

Hosted Invook runs on AWS: the API as one Fargate task behind a load balancer, takes in S3, and the web app as static files on CloudFront, with Supabase for Postgres and sign-in ([ADR 0052](docs/adr/0052-host-on-aws.md)). The CDK app is in [infra/](infra), and [docs/deploy.md](docs/deploy.md) walks through a deploy. Plans are sold through Dodo Payments and measured in footage hours ([ADR 0050](docs/adr/0050-paid-plans-with-dodo-payments.md)); a server without the `DODO_*` keys sells nothing and limits nothing.

## Develop

```sh
pnpm build          # every package, in dependency order
pnpm typecheck
pnpm lint           # ESLint and Prettier
pnpm test           # unit tests; the ffmpeg ones need ffmpeg on PATH
pnpm architecture   # dependency rules between layers
pnpm licence        # REUSE headers (needs the reuse tool)
pnpm licences       # dependency licences in the lockfile
```

`pnpm test:services` runs the Postgres and S3 tests against a running stack, and `pnpm dev` starts one on your machine with the Supabase CLI and MinIO. See [CONTRIBUTING.md](CONTRIBUTING.md) for reviews, sign-off and the engineering rules.

## Repository map

| Path                       | What it is                                                                                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `apps/web`                 | The marketing page, sign-in, Home, Upload, the editor at `/edit`, Connect and Profile. Next.js with shadcn. |
| `apps/api`                 | REST and the hosted MCP server, the rough cut, and the editing tools over stored projects.                  |
| `apps/cli`                 | The `invook` command, `invook mcp` for an Invook account, and `invook mcp --local` for local files.         |
| `packages/editor`          | The editing tools every agent and the web editor use, and the guide agents read.                            |
| `packages/schema`          | Stored shapes, the timeline, and the layer maths shared by the tools and the browser.                       |
| `packages/core`, `ports`   | Use cases, and the interfaces they need. Core never picks an adapter.                                       |
| `packages/contract`, `sdk` | The operation registry behind REST, MCP and the CLI, and a typed client for it.                             |
| `packages/renderer`        | ffmpeg: probing, silence and shot detection, frames, and timeline renders.                                  |
| `packages/adapters/*`      | One package per outside system: Postgres, S3, Supabase sign-in, Dodo Payments, speech and language models.  |
| `packages/ui`, `testing`   | Shared React components and theme; in-memory fakes and port contract tests.                                 |
| `infra`                    | The AWS CDK app for hosted Invook.                                                                          |
| `supabase`                 | Migrations, the local Supabase stack, and row-level security tests.                                         |
| `third_party/ffmpeg`       | The pinned ffmpeg build, a separate program. No binary is committed.                                        |
| `docs`                     | Architecture decision records and the deploy guide.                                                         |

Only apps construct adapters, and adapters never import each other; `pnpm architecture` enforces both. [docs/adr/](docs/adr/) records every decision. The November 2026 planning draft, [docs/design/platform-plan.md](docs/design/platform-plan.md), describes an earlier scene editor and is kept for history.

## Licence

Apache-2.0. See [LICENSE](LICENSE), [NOTICE](NOTICE) and [TRADEMARKS.md](TRADEMARKS.md). ffmpeg is a separate program; its pin and build script are in [third_party/ffmpeg](third_party/ffmpeg).

| File                                                             | Purpose                                          |
| ---------------------------------------------------------------- | ------------------------------------------------ |
| [CONTRIBUTING.md](CONTRIBUTING.md)                               | Setup, reviews, sign-off, and engineering rules  |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)                         | Contributor Covenant 3.0                         |
| [SECURITY.md](SECURITY.md)                                       | How to report a vulnerability                    |
| [GOVERNANCE.md](GOVERNANCE.md), [MAINTAINERS.md](MAINTAINERS.md) | How decisions are made, and who holds which role |
| [SUPPORT.md](SUPPORT.md)                                         | Where to ask questions                           |
| [CHANGELOG.md](CHANGELOG.md)                                     | Release history                                  |
| [REUSE.toml](REUSE.toml), [LICENSES/](LICENSES/)                 | Licence data and texts for REUSE                 |
| [DCO](DCO)                                                       | Developer Certificate of Origin 1.1              |

## Help

Questions go to GitHub Discussions, defects to the issue forms, and vulnerabilities through [SECURITY.md](SECURITY.md), never a public issue. See [SUPPORT.md](SUPPORT.md).
