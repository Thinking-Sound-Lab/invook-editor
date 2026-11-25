<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

> Historical planning draft of 23 November 2026. The product that shipped is the cut editor in [ADR 0033](../adr/0033-cut-chat.md): Home, Cut, and Profile, with CPU ffmpeg. The scene renderer, live preview, Temporal workflows, and cloud render described below are not in the build. An ADR wins where it disagrees with this snapshot. CodeQL and dependency review are deferred by ADR 0025. The lockfile licence gate is `pnpm licences`.

# Invook: product and technical plan

Status: draft v3, 23 November 2026. Planning only; no repository exists yet.

Invook is an open-source, web-based AI video creation platform. A user connects any AI agent (Claude, ChatGPT, Cursor, OpenClaw and others) through MCP or a CLI. The agent uploads and edits footage or builds a video from a prompt, the user watches the composition change in a live preview link, and the final video renders in the cloud on the user's own AWS account.

What changed since draft v2:

- **Temporal Cloud is the workflow engine.** It replaces Step Functions for renders and replaces SQS for ingest, URL imports and transcription. A small worker service joins the API on Fargate (section 9).
- **Engineering principles.** A new section applies SOLID to the codebase: layers, interfaces for every external system, and extension points (section 13). The repository layout follows it (section 14).
- **Open-source project.** A new section lists what the repository ships from day one and the rules for contributions, security reports, releases and third-party licences (section 15).
- **The first release has a view-only timeline.** All edits go through the agent (sections 8 and 18.1).
- **Hosted sandboxes (Blaxel, boat.dev) were considered and not adopted.** Server-side script execution is defined as an optional later extension (sections 7.4 and 7.5).

Draft v2 had already settled Invook's own engine, hosted Supabase for the database and sign-in, S3 for files, the ap-south-1 region, the Apache-2.0 licence and the self-hosted model. Section 18.1 lists every recorded decision.

Facts about licences, service availability, limits and prices were checked on the web on 23 November 2026; sources are in [References](#19-references). AWS prices are for ap-south-1 and come from the AWS price list API. Anything marked "unverified" or "to measure" was not confirmed and is called out again in the roadmap spike.

## 1. Decisions at a glance

| Area | Decision | Main reason |
| --- | --- | --- |
| Phase one | Agent connection: remote MCP server, CLI, live preview link, cloud render | The user's stated initial focus |
| Source of truth | One versioned JSON project document per project, changed only through an ordered log of typed operations | Agents, preview and renderer all read the same document; edits are small, validated and streamable |
| Engine | Invook's own: a composition format, a browser runtime and player, and a renderer built on headless Chromium frame capture and ffmpeg. No dependency on HyperFrames, Remotion or any other video framework | Decided by the user. Full control of format, preview behaviour and licence |
| Code-driven graphics | "Scenes": HTML, CSS and an optional JavaScript module that are a pure function of time. Animation through CSS keyframes, the Web Animations API and Invook's own helpers. No GSAP | Agents write HTML well; every part is under an OSI licence |
| Sandboxing | Agent code runs only in a browser: a sandboxed iframe on a separate origin for preview, headless Chromium in Lambda for render. No server-side execution of arbitrary scripts. No hosted sandbox service | Smallest attack surface that still covers the use case |
| Live preview | The page the agent's link opens. It shows a player and a view-only timeline, and draws the video on the viewer's own device. Edits arrive as document patches over Invook's own server-sent events (SSE) channel. Supabase Realtime is not used | No server renders the preview, so edits show at once and watching costs no compute; access control and resume-by-revision stay in the API |
| Editing in the first release | All edits go through the agent. The timeline in the browser is view-only, with play and scrub. Hand editing comes later | Decided by the user |
| Cloud render | Parallel chunk rendering on Lambda, one audio mixdown, stream-copy stitching | Scales to zero, short wall-clock time, needs no VPC and no GPU |
| Workflow engine | Temporal Cloud, namespace in ap-south-1. Workflows and activities in TypeScript run in Invook's worker service; activities invoke Lambda. Step Functions and SQS are not used | Decided by the user. Workflows are ordinary TypeScript that also runs locally and on a self-hosted Temporal server |
| MCP transport | Remote Streamable HTTP with OAuth 2.1 as the primary path; a stdio server inside the CLI for local agents | Remote works in chat products with nothing to install; stdio adds local file access |
| Database | Hosted Supabase Postgres in Mumbai (`ap-south-1`), reached through the shared pooler in session mode | Decided by the user. No database to run in AWS |
| Auth | Supabase Auth for web sign-in and, through its OAuth 2.1 server, for MCP clients. Invook keeps per-client permissions and API keys in its own tables | Decided by the user. One identity system for the app and the agents |
| File storage | Amazon S3 for originals, proxies, scene files and renders. Supabase Storage is not used | Decided by the user. The render function and ffmpeg read S3 directly |
| Backend | One container image run as two ECS Fargate services: the API (Hono) and the worker service (Temporal worker). S3 and CloudFront | Portable, simple to run locally, fits the default VPC without a NAT gateway |
| Code structure | SOLID: domain and core code depend on interfaces; AWS, Supabase and Temporal are adapters chosen in configuration | The user's requirement. Providers can be replaced and everything runs locally |
| Open-source practice | DCO sign-off, REUSE licence headers, Contributor Covenant, private vulnerability reporting, SemVer, OpenSSF Baseline and Scorecard from day one | The user's requirement |
| Infrastructure | AWS CDK (TypeScript) in ap-south-1, default VPC looked up, no networking created, default CloudFront domains | The user's requirements |
| Hosting model | Self-host first, multi-user, no billing | Decided by the user |
| Dashboard | Connect-your-agent panel and a video library. No built-in prompt box | Decided by the user |
| Marketing site | Next.js, statically exported to S3 and CloudFront | The user's requirement; no server to run |
| Licence | Apache-2.0 | Decided by the user |

## 2. Product scope

### 2.1 Positioning

Invook is the server and web app that sit between an AI agent and a finished video. The agent is the editor. Invook holds the project, shows it live, and renders it.

Three things define it: it is a web platform a team deploys to its own AWS account; every part of it is open source, including the engine that previews and renders; and the live preview link is a first-class feature that works with any agent.

### 2.2 Core user flows

1. **Connect an agent.** The user opens the dashboard, picks their agent, copies one MCP URL or one CLI command, and signs in when the agent opens the consent page. The dashboard shows the agent as connected.
2. **Upload and edit.** The user gives the agent a video. A coding agent uploads it with the CLI; a chat agent hands the user an upload link. Invook probes the file, builds a preview proxy and reports back. The agent trims, splits, reorders, adds titles, music and overlays through timeline operations.
3. **Create from a prompt.** The agent creates a project, imports images from URLs, writes scenes (animated titles, charts, diagrams) as HTML, places everything on the timeline, and checks its work by asking Invook for rendered frames.
4. **Live preview.** The user says "open the live preview". The agent returns a link, and the user opens it in their browser (or the agent opens it in its own browser panel). The page shows a player and a view-only timeline, and updates as the agent edits. The user can press play and scrub at any time. The page builds each frame on the viewer's own device from the project's clips, text and scenes; it is not a rendered file and not a video stream from a server (section 8).
5. **Render and export.** The agent (or the user, from the dashboard) starts a render. Invook renders in the cloud and returns a download link for the MP4, plus subtitle files when the project has subtitles.

### 2.3 Worked example: Blender frames, a code scene, voiceover and captions

The user confirmed this use case: frames made outside Invook are combined with code-driven scenes, audio and captions, and rendered in the cloud. Invook does not run Blender; the user or the agent renders the frames elsewhere and uploads them.

1. **Render in Blender, outside Invook.** The user renders a 10-second animated logo on their own machine: 240 PNG frames at 24 fps with a transparent background, saved as `./logo/0001.png` to `0240.png`.
2. **Upload the frames as one asset.** A coding agent runs `invook upload ./logo --sequence --fps 24 --project <id>`. The CLI packs the folder into one archive and uploads it in parallel parts. Ingest checks the frames, stores them, and builds a preview proxy that keeps the transparency. `get_asset` reports 240 frames, 24 fps, alpha: yes. (A chat agent gives the user an upload page that takes the folder or a ZIP.)
3. **Upload the voiceover.** `invook upload ./voiceover.wav`.
4. **Write a code scene.** The agent writes an animated background and a lower-third title as HTML and CSS with `write_scene`.
5. **Build the timeline.** One `edit_timeline` call places the scene on the bottom track, the Blender sequence on the track above it (its transparent areas show the scene underneath), and the voiceover on an audio track.
6. **Add captions.** The agent has the script, so it supplies caption text and timings with `set_subtitles({ cues })`. From Milestone 6, `transcribe` produces word timings from the voiceover instead.
7. **Check and share.** The agent calls `render_frames` at a few times to see the composite, then gives the user the preview link. The user presses play and watches the logo over the scene with the voiceover and captions.
8. **Render in the cloud.** `start_render` produces a 1080p MP4 with the captions drawn into the picture. The render reads the original PNG frames, not the proxy.

Everything in this flow is in the first release. Image sequences and transparent video inputs are built in **Milestone 3** ("Media in the engine"), together with ordinary video clips, because they use the same proxy and frame-delivery machinery; they render in the cloud from Milestone 5, the first release (section 16). Separate `.srt` files, caption style presets and automatic transcription follow in Milestone 6, and EXR input with them.

### 2.4 Scope by phase

Phase 1 is Milestones 0 to 5 in section 16, Phase 2 is Milestone 6, Phase 3 is Milestone 7.

| Capability | Phase 1 (MVP) | Phase 2 | Phase 3 | Later |
| --- | --- | --- | --- | --- |
| Agent access | Remote MCP, CLI, stdio MCP, API keys | Inline preview in chat hosts through MCP Apps; local folder sync (`invook dev`) | | Built-in agent prompt box (possible) |
| Projects | Create, list, read, revisions, undo | Named checkpoints, duplicate | Workspaces and members | |
| Media | Upload, import from URL, proxies, thumbnails; image sequences (PNG) and video with an alpha channel, with transparency kept in preview and render | Waveforms, larger files through Fargate; EXR sequences | Shared asset library | Generative media through provider plugins with the user's own keys; running external renderers such as Blender server-side |
| Timeline | Tracks; video, audio, image, image-sequence, text, shape and scene clips; trim, split, move, ripple delete; transform and opacity; fade in and out; volume and audio fades | Transitions, speed, crop, keyframes, audio ducking, transcript-based cuts | Manual editing in the browser | Colour grading, templates, brand kits |
| Code-driven scenes | Write, patch, lint, parameters; CSS, Web Animations, canvas and WebGL (software-rendered in the cloud) | Scene and skill catalog | | WebGPU |
| Preview | Live link, play, scrub, view-only timeline, activity feed | Frame-accurate scrubbing with WebCodecs; comments | Selection and manual edits | |
| Subtitles | Agent-supplied cues rendered as a text track | Transcription, style presets, burn-in and sidecar files | Caption editor | Translation presets |
| Render | MP4 (H.264, AAC) up to 1080p, progress, download | WebM, draft renders, alpha output | 4K and long-form through Fargate | HDR, GPU backend |
| Dashboard | Connect panel, library, preview page, renders list | Skills row with catalog | Workspace views | |
| Deployment | CDK for AWS in ap-south-1 with hosted Supabase; Supabase CLI and MinIO for local development | Prebuilt images | | Other clouds |

Subtitles are listed in the requirements but sit in Phase 2 so that Phase 1 stays focused on the agent connection and the engine. An agent can still put captions on screen in Phase 1 by supplying the cues itself.

### 2.5 Out of scope

Screen recording, analytics, billing and payment, and a mobile app are not planned. Running Blender or other external renderers on Invook's side is not part of the first release (section 7.5).

## 3. Architecture

### 3.1 Components

```mermaid
flowchart LR
  subgraph AG["Agents"]
    A1["Chat agents<br/>Claude, ChatGPT"]
    A2["Coding agents<br/>Claude Code, Cursor, Codex, OpenClaw"]
  end
  subgraph BR["User's browser"]
    WEB["Web app<br/>dashboard and preview page"]
    PH["Preview host<br/>sandbox origin, Invook runtime"]
  end
  subgraph SBX["Supabase cloud, Mumbai"]
    AUTH["Supabase Auth<br/>sign-in and OAuth 2.1 server"]
    DB[("Supabase Postgres")]
  end
  CF["CloudFront"]
  subgraph VPC["Default VPC in ap-south-1, public subnets"]
    ALB["Application Load Balancer"]
    API["API service on Fargate<br/>REST, MCP, SSE"]
    WRK["Worker service on Fargate<br/>workflows and job steps"]
  end
  TC["Temporal Cloud<br/>namespace in ap-south-1"]
  S3[("S3 media bucket")]
  ING["Ingest function<br/>Lambda, ffmpeg"]
  FET["URL fetch function<br/>Lambda"]
  TR["Amazon Transcribe"]
  RL["Render function<br/>Lambda, Chromium and ffmpeg"]

  A1 -- "MCP over HTTPS" --> CF
  A2 -- "MCP or CLI" --> CF
  A1 -. "OAuth" .-> AUTH
  WEB --> CF
  WEB -. "sign-in" .-> AUTH
  PH --> CF
  CF --> ALB --> API
  CF --> S3
  API -- "pooler, TLS" --> DB
  API -. "verify tokens" .-> AUTH
  API --> S3
  API -- "start and cancel jobs" --> TC
  WRK -- "polls for work, outbound only" --> TC
  WRK -- "job results and progress" --> DB
  WRK -- "invoke" --> ING --> S3
  WRK -- "invoke" --> FET --> S3
  WRK -- "invoke" --> RL --> S3
  WRK --> TR
  API -- "still frames" --> RL
```

| Component | Role | Runs on |
| --- | --- | --- |
| API service | REST API, MCP endpoint, token checks, SSE streams. Writes every edit; starts and cancels jobs | ECS Fargate, one task |
| Worker service | Runs the workflows and job steps: plans renders, invokes the Lambda functions, writes job results and progress to the database | ECS Fargate, one task from the same image as the API |
| Workflow engine | Keeps each job's history and decides what runs next. Runs none of Invook's code | Temporal Cloud (hosted, ap-south-1) |
| Database | Project documents, operation log, assets, renders, grants, API keys | Supabase Postgres (hosted, Mumbai) |
| Identity | Users, sessions, OAuth clients and tokens | Supabase Auth (hosted) |
| Web app | Dashboard, library, preview page, sign-in, consent and upload pages | Static files on S3 behind CloudFront |
| Preview host | Small static page on a separate origin that loads the Invook runtime and plays the project | Static files on S3 behind a second CloudFront distribution |
| Marketing site | Landing pages and documentation | Next.js static export on S3 and CloudFront |
| CLI | Commands for every API operation, file upload, and a stdio MCP server | The user's machine, from npm |
| Ingest function | Probes media, builds preview proxies, thumbnails and waveforms | Lambda container image |
| URL fetch function | Downloads agent-requested URLs into S3 with SSRF protection | Lambda, outside the VPC |
| Transcription | Speech to text with word timings | Amazon Transcribe, behind a provider interface |
| Render function | Renders one chunk, mixes audio, or assembles the file, as told by the render workflow | Lambda container image, invoked by the worker service |
| Still frames | Renders single frames for agent feedback and thumbnails | The same render image, invoked directly by the API |

### 3.2 How the parts talk

- Agents and the CLI call the API over HTTPS. MCP tools, REST endpoints and CLI commands are generated from one contract (section 5.5).
- Every edit becomes an operation appended to the project's log in Postgres. The API then pushes a patch to every open preview over SSE.
- The browser talks to Supabase only to sign in. All project data goes through the Invook API.
- Background jobs (renders, ingest, URL imports, transcription) are Temporal workflows. The API starts a job; the worker service carries it out (section 9).
- Lambda functions do not connect to the database or to Temporal. They read and write S3 and return a result to the worker service, which invoked them and which writes that result to Postgres. This keeps Lambda functions out of the VPC, so no NAT gateway is needed, and keeps database credentials in Invook's own two services.
- A word on names: "worker service" in this plan always means the Temporal worker on Fargate. The Lambda pieces are called functions.
- Media goes directly between the client and S3 with presigned URLs. It never passes through the API container.

## 4. The project document

### 4.1 Model

Each project is one JSON document. It is the single source of truth: agents change it, the preview plays it in the browser, and the renderer plays the same revision in the cloud.

```mermaid
classDiagram
  class Project {
    id
    schemaVersion
    revision
    settings: width, height, fps, background
  }
  class Track {
    id
    kind: video, audio or overlay
    muted, hidden, locked
  }
  class Clip {
    id
    type: video, audio, image, sequence, text, shape or scene
    start, duration
    transform, opacity
    enter, exit
  }
  class Asset {
    id
    kind: video, audio, image, sequence or font
    status, duration, dimensions
    hasAlpha, fps, frameCount
    original, proxy, thumbnails
    sourceUrl, attribution
  }
  class Scene {
    id
    files: path and content hash
    paramsSchema
    duration
  }
  class SubtitleTrack {
    id
    cues: start, end, text, words
    style
    burnIn
  }
  class Transcript {
    id
    language
    words: start, end, text, confidence
  }
  Project "1" --> "*" Track
  Track "1" --> "*" Clip
  Project "1" --> "*" Scene
  Project "1" --> "*" SubtitleTrack
  Clip --> Asset : video, audio, image, sequence
  Clip --> Scene : scene clips, with params
  SubtitleTrack --> Transcript : optional source
  Asset --> Transcript : optional
```

Rules that keep the model predictable:

- **Tracks are ordered bottom to top.** Clips on one track do not overlap; overlapping content goes on another track. Track order is stacking order.
- **Times are stored as whole frames** at the project frame rate. The frame rate is stored as a fraction; the MVP accepts 24, 25, 30 and 60. The API accepts seconds and snaps to the nearest frame, so agents can think in seconds and stored values never drift.
- **Media clips carry source timing**: `sourceIn`, `speed`, `volume`, `fadeIn`, `fadeOut`. Trimming and splitting change these numbers and never touch the source file.
- **An image sequence is one asset and one clip.** A sequence asset is a numbered set of frames with a declared frame rate (`fps`), a frame count and an alpha flag. A `sequence` clip places it on the timeline like a silent video clip, with `sourceIn` (a frame number), `speed`, and `atEnd` (`hold` the last frame, `loop`, or show nothing). Section 6.5 covers how it previews and renders.
- **Transparency is a property of the asset.** `hasAlpha` is set at ingest for image sequences, PNG and WebP images, and video files that carry an alpha channel. Transparent pixels show the tracks below; no clip setting is needed.
- **Scene clips reference a scene and pass parameters.** The same scene can be used many times with different text, colours or data.
- **Scene files are part of the revision.** Writing a scene file is an operation that records the file's content hash. File contents are stored immutably by hash in S3, so a revision always points at exact code.
- **Assets live outside the document.** The document references asset IDs; metadata and variants are rows in the database.

### 4.2 Operations and revisions

All changes go through `applyOps(projectId, ops[])`:

- An operation is a small typed object, for example `addClip`, `updateClip`, `moveClip`, `splitClip`, `trimClip`, `removeClip`, `rippleDelete`, `addTrack`, `setSettings`, `writeSceneFile`, `setSubtitleCues`, `setSubtitleStyle`.
- The server validates the batch against the schema, applies it atomically, increments `revision`, and stores the operations with their inverses. A batch either applies fully or not at all.
- Operations address elements by ID, so two agents editing different clips do not conflict. A caller may send `baseRevision`; if a target no longer exists the call fails with `E_CONFLICT` and a short description of the current state.
- Undo appends the inverse operations as a new revision. History is append-only.
- A snapshot of the full document is saved every 50 revisions and before every render. A render records the revision and the engine version it used, so any render can be reproduced.

A server-ordered operation log is enough because the server sees every edit. A CRDT such as Yjs would only pay off with offline or peer-to-peer editing, which is not planned.

### 4.3 From document to frames

There is no compile step to another framework's format. The Invook runtime reads the project document directly.

`resolve(document, assetResolver)` in `@invook/timeline` is a pure function that turns a document into a **render graph**: a flat list of visual layers and audio sources, each with an absolute frame range, stacking index, source timing and resolved URLs. The asset resolver decides which files the graph points at, so the same document resolves to 720p proxies for preview and to original files for render.

Three consumers read the render graph and nothing else: the runtime (what is on screen at frame `f`), the audio plan (what is audible and how loud), and the render planner (how to split the work into chunks). Section 6 describes them.

## 5. Agent interface: MCP server and CLI

### 5.1 Transport

| Path | Used by | How it works |
| --- | --- | --- |
| Remote Streamable HTTP (primary) | Claude web and desktop, ChatGPT, Cursor, Claude Code, Codex, any MCP client that takes a URL | One endpoint, `POST https://<host>/mcp`. Each request is its own POST and gets JSON or a short SSE stream back. The current MCP specification (2026-07-28) removed protocol-level sessions, so the endpoint is stateless and any API task can serve any request |
| Local stdio (secondary) | Coding agents that prefer a local command, and any case that needs local files | `npx -y invook mcp` starts a stdio server that forwards to the same API with the CLI's stored credentials. It adds tools that read local paths, such as `upload_file` |
| CLI | OpenClaw and other shell-driven agents, scripts, CI | `invook <noun> <verb> --json`. Paired with an installable agent skill that teaches the workflow |

Remote is the default because chat products can only reach remote servers and because nothing has to be installed. The stdio server is a thin proxy, not a second implementation.

The deployment is in Mumbai. Agents whose servers run in the United States will see a longer round trip per tool call (an estimate of 200 to 250 ms, unverified). The batch design of `edit_timeline` keeps the number of calls low.

### 5.2 Authentication on Supabase Auth

**Web sign-in.** The web app uses `supabase-js` for sign-in: email and password, magic link, and Google or GitHub. The project uses Supabase's asymmetric JWT signing keys. The API verifies every token itself against the project's public key set (`/auth/v1/.well-known/jwks.json`), checking signature, issuer, audience and expiry; no call to Supabase is made per request. Supabase's built-in email sender is limited to two messages an hour and delivers only to members of the Supabase organisation, so a deployment that offers email sign-in must configure its own SMTP provider in Supabase.

**Remote MCP: OAuth 2.1 with Supabase as the authorization server.** Supabase Auth includes an OAuth 2.1 server that turns the project into an identity provider for third-party clients. It supports the authorization code flow with PKCE, refresh tokens with rotation, dynamic client registration, and discovery metadata. Invook uses it as follows.

```mermaid
sequenceDiagram
  participant Client as MCP client
  participant API as Invook API
  participant SB as Supabase Auth
  participant Web as Invook web app
  Client->>API: POST /mcp without a token
  API-->>Client: 401 with a link to the resource metadata
  Client->>API: GET /.well-known/oauth-protected-resource
  API-->>Client: authorization server is the Supabase project
  Client->>SB: read server metadata and register
  Client->>SB: authorize with PKCE
  SB-->>Web: redirect to /oauth/consent with authorization_id
  Web->>SB: sign in if needed and read the request details
  Web->>API: save the grant for this user and client
  Web->>SB: approve
  SB-->>Client: redirect with a code
  Client->>SB: exchange code and verifier for tokens
  Client->>API: POST /mcp with the access token
  API-->>Client: tool result
```

- The Invook API is the **protected resource**. It publishes protected-resource metadata (RFC 9728) that names the Supabase project as the authorization server, and answers unauthenticated calls with `401` and a `WWW-Authenticate` header that points to that metadata.
- **Clients register themselves** through dynamic client registration, which is switched on in the Supabase dashboard. Claude, ChatGPT, Cursor, VS Code and Gemini CLI all use or fall back to it.
- **The consent page is part of the Invook web app.** Supabase redirects the user to `/oauth/consent?authorization_id=…`. The page signs the user in if needed, shows the client's name and redirect host, lets the user choose permissions, saves that choice through the Invook API, and then approves the request with `supabase-js`.
- **The access token is a normal Supabase JWT** with one extra claim, `client_id`. It lasts one hour and the client refreshes it. On `/mcp` the API requires a `client_id` claim and a matching grant row.
- **Permissions live in Invook, not in the token.** Supabase supports only the standard scopes (`openid`, `email`, `profile`, `phone`); custom scopes are not available. Invook therefore stores `projects:read`, `projects:write`, `assets:write` and `renders:write` as a grant per user and `client_id` in its own table. The Agents page lists grants and revokes them, which also revokes the client's refresh tokens in Supabase.
- **Audience.** A Custom Access Token Hook (a Postgres function kept in the migrations) sets the `aud` claim of tokens issued to OAuth clients to the Invook MCP URL, and the API checks it. Whether the hook receives `client_id` when written as a Postgres function is unverified and is tested in Milestone 0.

Supabase's OAuth server does not yet meet every point of the 2026-07-28 MCP authorization profile. The known gaps on 23 November 2026, and what Invook does about each:

| Gap in Supabase Auth | Effect | Handling |
| --- | --- | --- |
| Client ID Metadata Documents are not advertised (open pull requests) | Clients fall back to dynamic client registration, which the specification has deprecated | Accept. Switch when Supabase ships it; no Invook change needed |
| Custom scopes are not supported | Tokens cannot carry Invook permissions | Per-client grants in Invook's database, as above |
| Resource indicators (RFC 8707) are ignored; `aud` is `authenticated` unless a hook changes it | A token is not bound to one resource by the request | Fixed audience through the hook; the Supabase project serves only Invook; Invook tables are not reachable through Supabase's Data API (section 12.2) |
| No `iss` parameter in the authorization response (RFC 9207) | Strict clients may warn or refuse | Test with each target client in Milestone 0 |
| Loopback redirects on any port are not accepted; redirect URIs must match exactly | A CLI cannot use the usual loopback login | The CLI uses a pairing code instead (below) |

If the Milestone 0 spike shows that a target client cannot connect because of these gaps, the fallback is for the Invook API to act as its own thin OAuth 2.1 authorization server that sends the user to Supabase Auth to sign in. That change is confined to the API's auth module and the two metadata documents.

**CLI login.** `invook login` prints a short pairing code and a URL, and opens the URL when a browser is available. The user, signed in to the web app, confirms the code and the permissions. The API then issues an API key to the waiting CLI. This works on headless machines and in cloud sandboxes, where coding agents often run, and does not depend on Supabase's redirect rules. The stdio MCP server uses the same stored key.

**API keys.** Personal access tokens (`inv_…`) are sent as a bearer token, for the CLI, CI and MCP clients that accept a header but cannot run OAuth. Invook stores only a hash, with the key's permissions, owner and optional expiry, and verifies keys itself. Supabase is not involved.

The MCP endpoint validates the `Origin` header on every request, as the specification requires.

### 5.3 Tools

The tool set is deliberately small. Timeline edits go through one batch tool so that a set of related changes is atomic and produces one preview update. Every tool returns short text plus structured content, and every result that changes a project includes the new `revision` and the `previewUrl`.

| Tool | Signature (brief) | Notes |
| --- | --- | --- |
| `whoami` | `() → { user, client, limits }` | Lets the user test the connection; marks the client as connected in the dashboard |
| `list_projects` | `({ query?, limit?, cursor? }) → { projects[] }` | |
| `create_project` | `({ name, width?, height?, fps?, aspect? }) → { projectId, previewUrl }` | Defaults: 1920×1080, 30 fps |
| `get_project` | `({ projectId, detail?: "summary" \| "timeline" \| "full" }) → document` | `summary` is a compact outline that fits small context windows |
| `get_preview_link` | `({ projectId, access?: "private" \| "link" }) → { url }` | `link` creates a revocable read-only share token |
| `create_upload` | `({ projectId, filename, sizeBytes, contentType, sequence?: { fps, startNumber? } }) → { assetId, uploadUrl \| parts[], curl, uploadPageUrl, expiresAt }` | See section 5.4. With `sequence`, the file is an archive of numbered frames and becomes one image-sequence asset |
| `complete_upload` | `({ assetId, parts? }) → { status }` | Starts ingest |
| `import_asset_from_url` | `({ projectId, url, name?, attribution?, sequence?: { fps, startNumber? } }) → { assetId, status }` | Server-side fetch; images, audio and video, or a frame archive when `sequence` is given |
| `list_assets` | `({ projectId, kind? }) → { assets[] }` | |
| `get_asset` | `({ assetId }) → { status, kind, duration, width, height, hasAudio, hasAlpha, fps?, frameCount?, transcriptId? }` | Agents poll this while ingest runs |
| `edit_timeline` | `({ projectId, ops[], baseRevision?, dryRun? }) → { revision, results[], warnings[] }` | The batch tool for all track, clip and settings operations |
| `write_scene` | `({ projectId, sceneId?, name, files: { path, content }[], paramsSchema?, duration? }) → { sceneId, lint[] }` | Creates or replaces a scene; returns lint findings immediately |
| `patch_scene` | `({ sceneId, path, edits: { oldText, newText }[] }) → { lint[] }` | Small edits without resending the file |
| `read_scene` | `({ sceneId, path? }) → { files[] }` | |
| `list_scene_libraries` | `() → { libraries: { name, version, licence, importPath }[] }` | The scene kit and the allowlisted, vendored open-source libraries |
| `render_frames` | `({ projectId, times[], width?, saveAsAsset? }) → images` | Returns downscaled frames from the cloud renderer so the agent can see its work |
| `validate_project` | `({ projectId }) → { errors[], warnings[] }` | Missing assets, gaps, scene lint, text outside the frame, and the seek-order test from section 6.3 |
| `transcribe` (Phase 2) | `({ assetId, language? }) → { transcriptId, status }` | |
| `get_transcript` (Phase 2) | `({ transcriptId, format?: "words" \| "segments" \| "srt" \| "vtt" }) → transcript` | |
| `set_subtitles` | `({ projectId, trackId?, fromTranscript? \| cues[], style? }) → { trackId, revision }` | Cues supplied by the agent work in Phase 1 |
| `start_render` | `({ projectId, preset?: "draft" \| "720p" \| "1080p", format?, range?, subtitles?: "burn" \| "sidecar" \| "both" \| "none" }) → { renderId }` | Returns at once |
| `get_render` | `({ renderId, waitSeconds? }) → { status, progress, outputUrl?, error? }` | `waitSeconds` long-polls up to 50 seconds |
| `cancel_render` | `({ renderId }) → { status }` | |
| `list_revisions` | `({ projectId, limit? }) → { revisions[] }` | |
| `undo` | `({ projectId, toRevision? }) → { revision }` | |

The server also exposes two MCP resources, `invook://guide/authoring` (how to make a good video with these tools, including the scene contract) and `invook://schema/project` (the document and operation schemas), and one prompt that starts the standard loop: plan, gather assets, build the timeline, write scenes, check frames, share the preview, render.

Of these tools, `render_frames` has the largest effect on quality. An agent that cannot see its output produces poor video; with frames to look at, it can check and correct its own work.

### 5.4 Large uploads from an agent

An MCP tool call carries JSON, so a video file cannot travel through it. Four paths cover the cases:

| Situation | Path |
| --- | --- |
| Agent with a shell and the file on disk (Claude Code, Cursor, Codex, OpenClaw) | `invook upload ./clip.mp4 --project <id>`, or the stdio tool `upload_file({ path })`. The CLI does an S3 multipart upload with presigned part URLs, in parallel, and can resume. Without the CLI, `create_upload` returns a ready-to-run `curl` command for files under 5 GB |
| Chat agent, file on the user's computer (Claude or ChatGPT on the web) | `create_upload` returns `uploadPageUrl`. The agent gives the user that link; the page uploads the file from the browser straight to S3 and shows progress. The agent then polls `get_asset` |
| File or image already on the internet | `import_asset_from_url`. The fetch function downloads it, checks type and size, and records the source URL and any attribution the agent supplies |
| Many numbered frames (an image sequence from Blender or another renderer) | One archive, not thousands of uploads. See "Image sequences" below |

```mermaid
sequenceDiagram
  participant Agent
  participant API
  participant S3
  participant Worker as Worker service
  participant Ingest as Ingest function
  Agent->>API: create_upload(filename, size)
  API-->>Agent: assetId, presigned part URLs
  Agent->>S3: PUT parts (CLI, curl or browser page)
  Agent->>API: complete_upload(assetId)
  API->>Worker: start ingestAsset workflow (through Temporal)
  Worker->>Ingest: invoke
  Ingest->>S3: read original, write proxy, thumbnails, waveform
  Ingest-->>Worker: metadata
  Worker->>API: asset row ready (Postgres, then NOTIFY)
  Agent->>API: get_asset(assetId)
  API-->>Agent: status ready, duration, dimensions
```

**Image sequences.** A sequence travels as one archive: a tar or ZIP file holding the numbered frames, stored without compression because PNG frames are already compressed. One archive means one multipart upload with parallel, resumable parts, instead of one request and one signed URL per frame.

| Agent | How the frames are sent |
| --- | --- |
| Coding agent with the CLI | `invook upload ./frames --sequence --fps 24 --project <id>`. The CLI accepts a folder or a pattern such as `shot_####.png`, builds the archive as a stream (no temporary copy on disk) and uploads it |
| Local agent through the stdio MCP server | `upload_file({ path: "./frames", sequence: { fps: 24 } })`, which does the same |
| Agent with a shell but no CLI | `tar -cf frames.tar -C ./frames .`, then `create_upload({ ..., sequence: { fps: 24 } })` and the returned `curl` command (archives under 5 GB) |
| Chat agent | `create_upload` returns `uploadPageUrl`. The page accepts a dropped folder or a ZIP file and uploads from the browser |
| Frames already online | `import_asset_from_url` with a link to the archive and `sequence: { fps }` |

Frames are ordered by the number in their file names. A missing number fails ingest with a list of the gaps, so a broken render is caught at upload and not in the finished video. Section 6.5 describes what ingest does with the frames.

Phase 1 limits: 2 GB or 60 minutes per media file; 3,600 frames or 8 GB per image sequence, with longer shots split into several sequences. Larger files need the Fargate ingest path in Phase 2.

### 5.5 One contract for MCP, REST and CLI

A single registry in `packages/contract` defines each operation once: name, description, Zod input and output schemas, the permission it needs, and whether it is read-only or destructive. Three surfaces are generated from it:

| Contract entry | MCP tool | REST | CLI |
| --- | --- | --- | --- |
| `projects.create` | `create_project` | `POST /v1/projects` | `invook project create --name "Launch"` |
| `projects.get` | `get_project` | `GET /v1/projects/:id` | `invook project get <id> --detail timeline` |
| `timeline.edit` | `edit_timeline` | `POST /v1/projects/:id/ops` | `invook timeline edit <id> --ops ops.json` |
| `scenes.write` | `write_scene` | `PUT /v1/projects/:id/scenes/:sceneId` | `invook scene push <id> ./scenes/title` |
| `frames.render` | `render_frames` | `POST /v1/projects/:id/frames` | `invook frames <id> --at 2.5,7 --out ./frames` |
| `renders.start` | `start_render` | `POST /v1/projects/:id/renders` | `invook render start <id> --preset 1080p --wait` |

The CLI adds commands that only make sense locally: `login`, `upload`, `open` (opens the preview in a browser), `mcp` (the stdio server) and, in Phase 2, `dev` (watches a local folder of scene files and pushes each save, so a coding agent can edit scenes as ordinary files and the preview follows).

An agent skill in `skills/invook` (a `SKILL.md` plus references) teaches the workflow to agents that use the CLI. The same text backs the MCP guide resource, so the two paths give the agent identical instructions.

## 6. The Invook engine

### 6.1 What is being built

Invook builds its own engine from open building blocks: the web platform in the browser, headless Chromium for capture, and ffmpeg for decoding, encoding and mixing. It depends on no video framework. The engine is the largest single piece of work in the plan (section 16).

```mermaid
flowchart LR
  DOC["Project document<br/>at one revision"] --> RES["resolve<br/>invook/timeline"]
  RES --> G["Render graph<br/>layers, audio, frame ranges"]
  G --> RT["Runtime<br/>seek to frame f"]
  G --> AP["Audio plan<br/>gain envelopes"]
  G --> PL["Render planner<br/>chunks"]
  RT --> PV["Preview driver<br/>real-time clock, proxies"]
  RT --> RD["Render driver<br/>seek, wait, capture"]
  AP --> WA["Web Audio in the browser"]
  AP --> FF["ffmpeg mixdown"]
  PL --> RD
  RD --> ENC["ffmpeg encode per chunk"]
  ENC --> OUT["Concatenate and mux to MP4"]
  FF --> OUT
```

| Package | What it does | Runs in |
| --- | --- | --- |
| `@invook/timeline` | `resolve()`: document to render graph. Pure functions for clip timing, transforms, fades and keyframes | Browser, API, worker service, render function |
| `@invook/runtime` | Builds the stage in one HTML document from a render graph and exposes `seek(frame)`. Mounts scenes, positions layers, draws video frames, drives animations, reports when a frame is ready | Browser (preview) and headless Chromium (render) |
| `@invook/player` | Preview driver: play, pause, scrub, master clock, audio through Web Audio, applying live patches | Browser |
| `@invook/renderer` | Render driver: launches Chromium, serves assets and decoded video frames on loopback, seeks and captures frames, encodes with ffmpeg; also the render planner and the assemble step | Node: Lambda, local Docker, later Fargate |
| `@invook/audio-plan` | Pure function from render graph to a list of audio sources with gain envelopes | Browser and render function |
| `@invook/scene-kit` | Invook's own animation helpers for scenes, Apache-2.0 | Inside scenes |
| `@invook/scene-lint` | Static checks on scene files | API (`write_scene`) and CLI |

### 6.2 The scene authoring model

A composition is the project document. Timeline-level elements (video, audio, image, text and shape clips, subtitles, transforms, fades) are built in and need no code. Code-driven graphics are **scenes**.

A scene is a folder with fixed file names:

| File | Purpose |
| --- | --- |
| `scene.html` | Markup. No inline scripts |
| `scene.css` | Styles and `@keyframes` (optional) |
| `scene.js` | An ES module with a default export from `defineScene` (optional) |
| other files | Extra modules, SVG, JSON data, up to 256 KB per file |

The runtime mounts each scene clip in its own shadow root inside the composition document, sized to the clip's box. Styles do not leak between scenes. Fonts are registered at document level by the runtime from project font assets, because `@font-face` rules do not work inside a shadow root.

Agents can work at two levels.

**Level A: declarative, no JavaScript.** Markup plus CSS keyframe animations. The runtime pauses every animation in the scene and sets its position from the timeline, so ordinary CSS becomes frame-accurate without the agent doing anything.

```html
<!-- scene.html -->
<h1 class="title">{{title}}</h1>
```

```css
/* scene.css */
.title { animation: rise 600ms cubic-bezier(.2,.8,.2,1) both; }
@keyframes rise { from { opacity: 0; transform: translateY(40px); } }
```

**Level B: a JavaScript module**, for canvas, WebGL, SVG and data-driven work.

```js
// scene.js
import { defineScene, timeline, interpolate } from "@invook/scene-kit";

export default defineScene({
  duration: 4,
  params: { values: { type: "number[]", default: [3, 5, 8] } },
  setup(ctx) {
    const bars = ctx.root.querySelectorAll(".bar");
    timeline(ctx).to(bars, { scaleY: 1 }, { duration: 0.8, stagger: 0.1 });
    ctx.onFrame((t) => {
      ctx.root.querySelector(".count").textContent =
        Math.round(interpolate(t, [0, 2], [0, ctx.params.values.at(-1)]));
    });
  },
});
```

`setup(ctx)` runs once per clip instance. `ctx` gives the shadow root, the parameters, resolved asset URLs, the clip duration, the frame rate and a seeded random function. `ctx.onFrame(t)` is called on every seek with the scene's local time in seconds and may return a promise, which the runtime awaits before the frame counts as ready.

`@invook/scene-kit` is Invook's own code under Apache-2.0: `timeline()` with `to` and `from` tweens (built on the Web Animations API, so the runtime can seek them), `interpolate()`, `spring()`, easing functions, `random(seed)`, text splitting, and asset helpers.

A small allowlist of vendored libraries, each under an OSI licence and each seekable, is available through `list_scene_libraries`: Anime.js (MIT), Motion (MIT), lottie-web (MIT), Three.js (MIT) and D3 (ISC). Each has an adapter that connects it to the runtime's clock. GSAP is not included, not supported and not needed: its licence is proprietary. Theatre.js core (Apache-2.0) is a candidate for later; its studio is AGPL and would not be shipped.

A scene clip can span the whole timeline. An agent that prefers to author an entire video as one scene can do so, and the timeline model still handles the footage, audio and subtitles around it.

### 6.3 Time control and determinism

One clock exists, and the runtime owns it. Time is always derived from a frame number: `t = frame / fps`.

Every seek runs the same steps:

1. Work out which clips are active at the frame, mount those that are not yet mounted (with a short pre-roll so assets load before they are needed) and unmount those that are no longer needed.
2. For each active clip, compute local time: `(frame − clip.start) / fps × speed + sourceIn`.
3. Apply the clip's transform, opacity, fades and keyframes. These are pure functions in `@invook/timeline`.
4. Put the right frame of each video clip on screen (section 6.5).
5. Set `currentTime` on every animation in each scene's shadow root, then call the scene's `onFrame` callbacks and await any promises.
6. Wait for readiness: fonts loaded, images decoded, video frames drawn.
7. Report `frameReady(frame)`.

**The contract: a scene is a pure function of time.** Seeks can arrive in any order, because the user scrubs and because each render chunk starts in a fresh page in the middle of the timeline. A scene must not keep state that depends on which frames were shown before.

Enforcement has four parts:

- **Clock shims.** In the composition document, in preview and in render alike, `Date.now`, `performance.now`, `requestAnimationFrame`, `setTimeout` and `setInterval` are replaced with versions tied to the runtime clock. `requestAnimationFrame` callbacks run once per seek with the virtual time.
- **Lint.** `@invook/scene-lint` rejects network calls and remote URLs, flags `Math.random` (the kit's seeded version replaces it), CSS transitions used as a time source, queries on `document` outside the scene root, and missing durations. Findings come back in the `write_scene` result so the agent can fix them in the same turn.
- **Seek-order test.** `validate_project` renders a sample of frames twice, once in order and once in shuffled order, and compares pixel hashes. A difference means the scene keeps hidden state, and the tool names the scene.
- **Golden frames.** The engine's own test suite renders reference projects on every change and compares frames, so an engine or Chromium upgrade cannot change output unnoticed.

Chromium's virtual time budget (a DevTools feature) is kept as optional extra hardening for render, not as the basis of determinism.

### 6.4 One runtime, two drivers

The same runtime bundle, with the same scene code, runs in the preview and in the render. Only the driver differs.

| | Preview driver (`@invook/player`) | Render driver (`@invook/renderer`) |
| --- | --- | --- |
| Clock | Real time, taken from the Web Audio clock while playing | Frame counter |
| Seek rate | Once per display frame; skips frames if the device is slow | Every frame, in order within a chunk; never skips |
| Video frames | `<video>` elements on 720p proxies | Exact frames decoded by ffmpeg from the originals |
| Audio | Web Audio graph built from the audio plan | Not played; mixed separately by ffmpeg from the same audio plan |
| Graphics | The viewer's browser and GPU | Headless Chromium with software rendering |
| Output | The screen | One image per frame, piped to the encoder |

The runtime bundle is versioned by content hash. A render records the runtime version, the Chromium version and the ffmpeg version it used.

Because Invook owns the runtime, the preview does not reload when the agent edits. A patch updates the render graph, and the runtime reconciles by clip ID: unchanged clips keep their DOM, and only scenes whose files changed are remounted (section 8.1).

### 6.5 Video clips, image sequences and transparency

**Video clips.**

| | Preview | Render |
| --- | --- | --- |
| Source | 720p H.264 proxy with a keyframe about every half second, constant frame rate | The original file |
| Decoder | The browser's `<video>` element | ffmpeg in the render function |
| Sync | While playing, the element runs freely and the runtime corrects drift against the master clock; when paused or scrubbing, the runtime sets `currentTime` | Exact: the frame for timeline frame `f` is computed and delivered before capture |

In render, the chunk handler starts one ffmpeg decode process per video clip that is active in the chunk. It seeks accurately to the first source frame the chunk needs, converts to sRGB at the size the clip is shown, and streams frames to a small HTTP server on loopback. The runtime, in render mode, shows a canvas in place of the `<video>` element, fetches the frame for the current timeline frame, draws it and only then reports ready. ffmpeg reads the original straight from S3 over HTTPS range requests, so large sources are not copied.

Reasons for decoding outside the browser: seeking a `<video>` element frame by frame is slow and not exact; one decoder then handles every format ffmpeg knows (H.264, HEVC, VP9, AV1, ProRes), including rotation flags, variable frame rate and colour conversion; and the render does not depend on which codecs a given Chromium build includes. The frame transport format (raw RGBA or high-quality JPEG) is chosen by measurement in Milestone 0.

Phase 2 adds a WebCodecs path in the preview (through Mediabunny, MPL-2.0, or mp4box.js, BSD-3) for frame-accurate scrubbing. It is not needed for the MVP.

**Image sequences.** A sequence is a numbered set of frames made outside Invook, for example by Blender, with a declared frame rate. The first release accepts PNG, 8 or 16 bits per channel, with or without an alpha channel. Invook does not produce these frames; it composites them (section 7.5).

| Stage | What happens |
| --- | --- |
| Ingest | The ingest function reads the uploaded archive from S3 as a stream. It checks that every entry is a PNG of the same size, writes each frame to S3 under the asset as `frames/000001.png` onward, and feeds the same frames to ffmpeg to build the preview proxy in one pass. It records the frame count, size, frame rate and whether any pixel is transparent, then deletes the archive |
| Preview | The clip plays from its proxy under the same sync rules as a video clip |
| Render | No proxy and no decoder. For each timeline frame the chunk handler works out the source frame number and reads that one file from S3. An 8-bit PNG is passed to the page unchanged and Chromium decodes it, transparency included; a 16-bit PNG is first reduced to 8 bits. One timeline frame maps to exactly one file, so the result is frame-exact by construction. The planner lists the frame range each chunk needs, and the handler fetches a few frames ahead |

When the sequence's frame rate differs from the project's, each timeline frame shows the latest source frame at or before it. Frames are not blended. `validate_project` warns about the mismatch, because matching rates look best.

**A preview proxy that keeps transparency.** Browsers do not agree on transparent video:

| Proxy format | Browser support | Verdict |
| --- | --- | --- |
| VP9 with alpha in WebM | Chrome, Edge and Firefox show the transparency. Safari, up to version 27.0, plays the file but ignores the alpha channel; a fix was merged into WebKit in November 2026 and has not shipped | Not yet usable alone |
| HEVC with alpha | Safari only, so it would be a second proxy for every transparent clip | No |
| **Stacked-alpha H.264** | Every browser. It is an ordinary H.264 file twice the height of the picture: colour in the top half, the alpha channel as a greyscale picture in the bottom half. The runtime draws the clip through a small WebGL shader that puts the two halves back together | **Chosen** |

The stacked proxy uses the same encoder, keyframe spacing and playback path as every other proxy. Colour is stored multiplied by alpha, which avoids bright fringes on soft edges. All transparent clips in a composition share one WebGL context. Opaque sequences get a normal proxy.

Colour and alpha rules, stated so that Blender users know what to export:

- Frames are treated as sRGB. Blender's PNG output has its view transform (Filmic, AgX or Standard) baked in, so the frames composite as they looked in Blender.
- PNG alpha is "straight" (not multiplied into the colour), which is what Blender writes and what browsers expect.
- Layers are blended by Chromium in sRGB. Blender's own compositor blends in linear light, so soft glows and semi-transparent edges over a background can look slightly different from a composite done inside Blender.
- Output video is 8 bits per channel.

**EXR: later, converted at ingest.** EXR is practical only as an input convenience, and it arrives in Milestone 6. ffmpeg decodes single-layer RGBA EXR files; ingest converts them to 16-bit PNG render frames with a plain linear-to-sRGB curve, clipping values above 1.0. Blender does not apply its view transform to EXR output, so EXR frames will not match the Blender viewport, and multi-layer EXR files are rejected. The recommendation for users is to export PNG.

**Video files with an alpha channel.** These are accepted as ordinary video uploads in the first release. Ingest detects the alpha channel, sets `hasAlpha` and builds a stacked-alpha proxy.

| Input | Notes |
| --- | --- |
| ProRes 4444 and 4444 XQ in MOV | The usual transparent export from editing and motion-graphics tools. Read by ffmpeg's ProRes decoder |
| VP8 or VP9 with alpha in WebM | The render must select ffmpeg's libvpx decoder for these files; ffmpeg's built-in VP9 decoder drops the alpha channel. The ffmpeg build therefore includes libvpx (BSD licence) |
| HEVC with alpha in MOV (from Apple devices) | ffmpeg has decoded the alpha layer since 2025. Confirmed by a golden test in Milestone 3 before it is listed as supported |
| QuickTime Animation and PNG-in-MOV | Read by ffmpeg |

In render, the frame server delivers these clips as RGBA through a lossless transport (raw RGBA or PNG), never JPEG, and the runtime draws them to the same canvas as any other video frame.

Transparent *output* (an exported video with an alpha channel) is a separate feature and stays in Phase 2.

### 6.6 Audio

Scenes are silent. Audio comes only from audio clips and from the audio of video clips on the timeline. This is what makes audio independent of frame capture.

`@invook/audio-plan` turns the render graph into a list of sources, each with a start time, source offset, speed, and a gain envelope built from clip volume and fades.

- **Preview**: the player builds a Web Audio graph from the plan, one gain node per source, and uses the audio clock as the master clock for playback.
- **Render**: one Lambda builds an ffmpeg filter graph from the same plan (`atrim`, `adelay`, `atempo`, `volume`, `afade`, `amix` without normalisation) and mixes the whole timeline once to 48 kHz stereo AAC. Audio is never split into chunks, so there are no audio seams to hide. It runs in parallel with the video chunks.

### 6.7 Frame capture and encoding

- **Browser**: `chrome-headless-shell` from Chrome for Testing, pinned to one version. A linux-arm64 build exists from version 153. It is too large for a Lambda ZIP, so the render function is a Lambda container image that also carries the shared libraries and fonts the base image lacks (Latin, Indic scripts, CJK, emoji).
- **Capture**: `HeadlessExperimental.beginFrame` through the DevTools protocol on Linux. It makes Chromium run layout, paint and compositing for exactly one frame and return the screenshot, which removes the race between "the page says it is ready" and "the compositor has drawn it". Chromium runs with begin-frame control, deterministic mode, threaded animation off, and software GL. A fallback path with `Page.captureScreenshot` sits behind the same interface for local rendering on macOS and Windows, where begin-frame control is not available.
- **Encoding**: frames are piped to ffmpeg and encoded to H.264 at a constant frame rate. Every chunk uses identical settings, a fixed closed GOP and starts with a keyframe, so chunks can be joined without re-encoding.
- **Stitching**: the assemble step joins the video segments with ffmpeg's concat demuxer in stream-copy mode, adds the mixed audio, moves the index to the front of the file for streaming, and writes subtitle sidecar files. No frame is re-encoded.

Section 9 covers how chunks are planned and run in parallel on AWS.

### 6.8 Considered and rejected

These options were evaluated in draft v1. None is a dependency. They remain useful as prior art.

| Option | Licence | Why it is not used | What Invook learns from it |
| --- | --- | --- | --- |
| HyperFrames (HeyGen) | Apache-2.0 | The user chose to build the engine. Also pre-1.0 and controlled by a company with a competing hosted product | Seek-driven capture, injecting decoded video frames into the page, software GL for identical chunks, linting agent-written HTML |
| Remotion | Remotion License: source-available, not open source. Companies above three people pay | Incompatible with a fully open-source project | Chunked Lambda rendering, off-thread video frame extraction, the `interpolate` and `spring` helper style |
| Revideo | MIT | Momentum moved to the team's closed product; scenes need a bundler | Generator-style scene authoring, as a contrast |
| Motion Canvas | MIT | No headless rendering; built around its own editor | Its animation API design |
| ffmpeg filters only | LGPL or GPL by build | Cannot run code-driven graphics; no browser preview that matches | Used as a component, not as the engine |
| GSAP | Proprietary "no charge" licence with a restriction on competing visual animation tools | Not open source | Nothing is taken; `@invook/scene-kit` covers timelines and tweens |

### 6.9 The hardest parts

Stated plainly, in order of difficulty:

1. **Frame-accurate video in render that matches the preview.** Variable frame rate sources, rotation metadata, limited versus full colour range, BT.601 versus BT.709, HDR sources, long GOPs. Each one can put the wrong frame or the wrong colour on screen.
2. **Deterministic, fast capture from Chromium.** Begin-frame control is an experimental interface. Capture speed decides render cost.
3. **Preview playback quality.** Audio and video sync, drift correction across several clips, and swapping content while playing without a visible jump.
4. **Seamless stitching.** No duplicated or dropped frame at chunk boundaries, no visible quality step, and audio that stays in sync over a long video.
5. **Chromium on Lambda arm64.** Image size, cold starts, memory, missing libraries and fonts.
6. **Holding agent-written code to the purity contract.** Lint and the seek-order test catch most problems, not all.

Milestone 0 exists to test items 1, 2, 4 and 5 before anything else is built.

## 7. Safe execution of agent-written code

The threat is code the platform did not write: an agent may be wrong, may have been prompt-injected by a web page it read, or may belong to another user whose share link someone opens. Invook limits where such code can run and what it can reach.

**Design rule: agent code runs only inside a browser engine.** There is no tool that executes Python, Node or shell on Invook's servers. An agent that wants to generate an image with a script runs the script in its own environment and uploads the result, or writes a scene and bakes a frame with `render_frames({ saveAsAsset: true })`.

Scenes in one project share one composition document and are not isolated from each other; shadow roots separate styles, not trust. The security boundary is the composition document.

### 7.1 In the preview

| Layer | Control |
| --- | --- |
| Separate origin | The preview host is served from its own CloudFront domain, so it shares no cookies or storage with the web app, and holds no Supabase session |
| Sandboxed iframe | The composition runs in an inner iframe with `sandbox="allow-scripts"` and no `allow-same-origin`, which gives it an opaque origin. It cannot navigate the top window, open pop-ups or submit forms |
| Content Security Policy | The composition document allows scripts, images, media and fonts only from the asset domain and inline sources. `connect-src` is `'none'`. No other host can be contacted |
| Narrow message channel | The app talks to the preview host with a fixed `postMessage` protocol: play, pause, seek, patches, time updates, errors. Messages are checked by origin and shape |
| Scoped credentials | The preview host holds only a read-only token for one project. Asset URLs are signed and expire after a few hours. The asset domain sends CORS headers so media can feed the Web Audio graph |

If a composition escaped the inner sandbox it would reach an origin that holds nothing but a read-only token for a project the viewer was already allowed to see.

### 7.2 In the render

| Layer | Control |
| --- | --- |
| Isolation | Each render chunk runs in a Lambda execution environment, which is a Firecracker microVM. The functions are not attached to the VPC, so there is no private network to reach |
| Network | The page has no network. Chromium's host resolver maps every name except the function's own loopback server to "not found"; request interception allows only that exact origin and port; the Content Security Policy repeats the rule. This also keeps the page away from the Lambda runtime API, which listens on loopback |
| Credentials | Chromium is started with a cleaned environment, so it never sees the function's AWS credentials. The render role can read originals, scene files and fonts and write only under the render prefix. It has no database access and no Temporal credentials |
| Limits | Function timeout and memory, a per-frame time limit, a cap on output duration and resolution, a per-user limit on concurrent renders, and a reserved-concurrency ceiling on the function |
| Hygiene | A fresh browser profile and a cleaned temporary directory for each invocation |

Two residual risks:

- Lambda reuses execution environments between invocations, and Chromium on Lambda runs without its own process sandbox. A Chromium exploit could therefore affect a later render in the same environment.
- WebGL in the render runs on SwiftShader, Chromium's software renderer, which must be switched on with `--enable-unsafe-swiftshader`. Chromium's own documentation says this mode is meant for testing and not for untrusted content. `render.webgl` is therefore a deployment setting: on by default for a self-hosted team, where the agents are the team's own.

Both are acceptable for a self-hosted deployment used by one organisation. A public multi-tenant service would need per-tenant function isolation and WebGL off or isolated before launch.

### 7.3 Other inputs

- **URL imports** run in a Lambda with no VPC access and write-only permission to a staging prefix. The function resolves DNS once, refuses private and special-use addresses, re-validates redirects, and enforces size, time and content-type limits.
- **Uploads** are probed with ffprobe before anything else touches them, and only recognised media types are accepted.
- **Image-sequence archives** are unpacked by the ingest function as a stream. Entry paths are ignored (frames are renamed by number), entry count and total size are capped, and every frame must decode as an image of the same size (section 6.5).
- **Tool results that contain user content** (transcripts, imported file names) are returned as data, clearly separated from instructions, to limit prompt injection through Invook.

### 7.4 Hosted sandboxes considered: Blaxel and boat.dev

The user asked whether Blaxel or boat.dev could be the sandbox. **Neither is adopted.** The preview stays in the viewer's browser and rendering stays in the self-hoster's own AWS account.

| | Blaxel | boat.dev |
| --- | --- | --- |
| What it is | Hosted microVM sandboxes for AI agents, with an API, SDKs and a built-in MCP server. Acquired by Baseten in September 2026 | Hosted Linux virtual machines for AI agents (formerly "Box"), with Chrome and ffmpeg preinstalled |
| Could it serve the live preview? | No | No |
| Could it run the render? | Yes, from a custom image with Chromium and ffmpeg | Yes, on a pool of machines |
| Could it run agent scripts? | Yes; this is what it is built for | Yes, with weaker controls |
| Regions | Oregon, North Virginia, London, Frankfurt. None in Asia | Germany, Finland, France. None in Asia; the region cannot be chosen |
| Network control for untrusted code | Outbound allowlist, in public preview | None in the API; firewall rules are set up inside the machine by the user |
| Price | $0.0000115 per GB of memory per second while active; no monthly fee | $0.018 to $0.20 an hour by size; $20 a month minimum |
| Covered by AWS credits | No | No |
| Open source or self-hostable | No (SDKs are MIT; the platform is closed) | No |

Reasons for the verdict:

- **The preview cannot use one.** The composition is drawn in the viewer's browser (section 8). A hosted sandbox could only stream a remote browser to the viewer, which is slower, costs money per viewer and sends the picture through another company.
- **For rendering, neither is better than what the plan has.** Blaxel costs about the same per vCPU-second as Lambda. boat is about nine times cheaper than Lambda, but Fargate Spot in Mumbai, already planned for Phase 3, costs the same as boat and stays inside AWS. Both run x86 machines far from Mumbai, so every read of source footage from S3 would cross about 105 to 150 ms of network and pay S3's internet transfer price ($0.109 per GB).
- **Both add a bill outside AWS credits and an account for every self-hoster.** Their terms do not allow one shared account for all Invook installations.
- **Both are closed platforms**, which sits badly with a project whose every part is open source.

The one new thing a hosted sandbox would bring is running agent scripts on Invook's side. Section 7.5 defines where that would plug in.

### 7.5 Server-side script execution: an optional later extension

**Not in the first release.** Today an agent that needs Python, Node or an external tool runs it in its own environment and uploads the result. In particular, **Invook does not run Blender or any other external renderer**: the agent or the user renders elsewhere and uploads the frames (section 6.5). Whether to add server-side execution at all is open question 8 in section 18.2; the default answer is no.

If it is added later, it sits behind one interface, in line with section 13. Core depends on the interface; each way of running code is an adapter; nothing else changes.

```ts
// packages/ports/src/sandbox-provider.ts  (not built in the first release)
export interface SandboxSpec {
  runtime: "python" | "node";
  memoryMb: number;
  timeoutSeconds: number;
  network: "none" | { allowDomains: string[] };
}

export interface SandboxCapabilities {
  enforcesNoNetwork: boolean;   // the provider itself blocks outbound traffic
  freshMachinePerRun: boolean;
  maxTimeoutSeconds: number;
  gpu: boolean;
}

export interface Sandbox {
  putFile(path: string, data: Uint8Array): Promise<void>;
  run(command: string[]): Promise<{ exitCode: number; stdout: string; stderr: string; timedOut: boolean }>;
  getFile(path: string): Promise<Uint8Array>;
  destroy(): Promise<void>;
}

export interface SandboxProvider {
  readonly name: string;
  readonly capabilities: SandboxCapabilities;
  create(spec: SandboxSpec): Promise<Sandbox>;
}
```

| Setting `sandbox.provider` | Adapter | For whom |
| --- | --- | --- |
| `none` (**default**) | No adapter. The `run_script` tool is not registered, so agents do not see it | Everyone, until the feature is wanted |
| `local` | Docker on the developer's machine | Development |
| `aws` | Runs in the self-hoster's own account in Mumbai: a Lambda function with no VPC access and an empty role, or Amazon Bedrock AgentCore Code Interpreter. A short spike picks one | The production default if the feature is switched on: no new account, covered by AWS credits |
| `blaxel`, `boat`, `e2b` | Optional packages such as `@invook/sandbox-blaxel`, maintained outside the core | Self-hosters who choose a paid or self-run service and supply their own key |

Rules that come with the interface:

- **Off means absent.** With `none`, no code path can execute a script.
- **Capabilities are declared and enforced.** The API refuses to enable a provider whose `enforcesNoNetwork` is false unless the operator overrides it in configuration.
- **One contract test suite for every adapter**: no cloud credentials are visible inside the sandbox, there is no network when the policy says none, the time limit kills the process, and output size is capped.
- **Outputs enter through ingest.** A file a script produces becomes an asset through the same probing path as any upload.
- **External renderers would use the same slot.** Running Blender on Invook's side would need a provider with long time limits and a GPU (`capabilities.gpu`), for example EC2 GPU instances behind the `aws` adapter. That is not planned (section 9.7).

## 8. Live preview

**What it is, in plain terms.**

- **It is a web page.** The live preview is the page that opens when someone follows the link the agent returns. The user opens it in their own browser. An agent host with a built-in browser panel (Cursor, for example) can open the same link there.
- **It shows two things**: a player with play, pause and scrub controls, and a timeline underneath that shows the tracks and clips. In the first release the timeline is **view-only**. The user can play, scrub and look, and every edit is made by the agent. Editing by hand in the browser comes later (Milestone 7).
- **The page draws the video itself, on the viewer's device.** Invook's server does not render the preview and does not stream it. The page downloads the project (a small JSON document) and the media it refers to (preview-quality video files, images, audio and scene code), and then builds each frame in the browser as it plays, the way a web page draws an animation. That is what "the composition runs in the browser" means.
- **Why it matters.** An edit shows up in about a second, because only a small description of the change travels to the page and nothing has to be rendered first. Watching costs no cloud compute. Playback smoothness depends on the viewer's device: a heavy scene may skip frames on a slow laptop.
- **It is not the final file.** The finished MP4 is produced by the cloud render (section 9), which draws the same project one frame at a time and never skips a frame.

### 8.1 How an edit reaches the screen

```mermaid
sequenceDiagram
  participant User
  participant Agent
  participant API
  participant DB as Supabase Postgres
  participant Page as Preview page
  User->>Agent: "Open the live preview"
  Agent->>API: get_preview_link(projectId)
  API-->>Agent: https://app/p/abc
  User->>Page: opens link
  Page->>API: GET document at current revision
  Page->>API: subscribe to SSE stream from that revision
  Agent->>API: edit_timeline(ops)
  API->>DB: append ops, revision 42
  API-->>Page: SSE patch for revision 42
  Page->>Page: apply patch, resolve, reconcile by clip ID
  User->>Page: presses play
```

- **Write path**: every change, from any agent or later from the browser, is a call to the same operations endpoint.
- **Read path**: the preview page loads the document once, then listens to `GET /v1/projects/:id/events`, an SSE stream of JSON patches. Each event carries its revision. On reconnect the page sends the last revision it saw and the server replays what it missed from the operation log, so a dropped connection never leaves the preview stale.
- **Fan-out between API tasks**: the task that applied the edit issues a Postgres `NOTIFY` with the project ID and revision; every API task holds one dedicated listening connection and forwards the matching operations to its own subscribers. Supabase's shared pooler supports `LISTEN/NOTIFY` in session mode, which is the mode the API uses. No Redis or message broker is needed. The stream sends a heartbeat every 15 seconds to stay inside CloudFront and load balancer idle timeouts.
- **Applying a patch**: the page applies the patch to its copy of the document, runs `resolve()` again (a few milliseconds) and hands the new render graph to the runtime. The runtime compares it with the old one by clip ID: clips that did not change keep their DOM and playback state; moved or restyled clips are updated in place; a scene is remounted only when its files or parameters changed. Playback continues. Patches arriving within 150 ms are batched.

**SSE or Supabase Realtime: keep the SSE channel.** Supabase Realtime Broadcast could carry the patches, but it is the weaker fit here:

| | Invook SSE (chosen) | Supabase Realtime Broadcast |
| --- | --- | --- |
| Who may listen | Decided by the API, including share-link viewers who have no account | Private channels are authorised by row-level security on `realtime.messages` with a Supabase JWT, so share-link viewers would need anonymous sign-ins or minted tokens |
| Catching up after a drop | Replay from the operation log by revision, built in | Broadcast replay returns at most 25 messages per request; a catch-up fetch from the API is needed anyway |
| Sandbox | The preview host's Content Security Policy allows one origin, the API | The policy would also have to allow the Supabase WebSocket host |
| Limits and cost | None beyond the API task | 200 concurrent connections on Free, 500 on Pro; 2 million or 5 million messages a month, then $2.50 per million |
| Coupling | Works unchanged on any Postgres | Ties the preview to Supabase |

Supabase Realtime remains the fallback for one narrow job: if `LISTEN/NOTIFY` through the pooler proves unreliable in Milestone 0, the API tasks can use a Realtime channel as the bus between themselves. Browsers would still connect to SSE.

### 8.2 Playback

The player draws the composition in real time on the viewer's device. Video clips play from 720p proxies with frequent keyframes, so scrubbing is responsive even when the originals are 4K. Heavy scenes may drop frames in preview; the render never does, because it captures one frame at a time. The page states this where it matters ("Preview quality; the render is frame-exact").

The preview page shows:

- the player, with play, scrub, time and volume controls;
- a **view-only timeline**: tracks, clips, their names and lengths, and a playhead. Clicking the timeline moves the playhead. Clips cannot be dragged, trimmed or deleted there in the first release (decided by the user; section 18.1);
- an activity feed ("Claude Code added a title at 0:04");
- buttons to copy the link, start a render and download the latest render.

### 8.3 Sharing

A preview link is `https://<app>/p/<projectId>`. It is private to the owner by default. Link sharing is opt-in per project and adds an unguessable, revocable token that grants read-only access to that project and signed URLs for its assets. Anyone with the link sees the same live composition. Phase 2 adds inline preview inside chat hosts by exposing the preview host as an MCP Apps UI resource, which Claude and ChatGPT both render.

## 9. Cloud rendering and background jobs

### 9.1 Compute options for rendering

| Option | Strengths | Weaknesses | Verdict |
| --- | --- | --- | --- |
| Lambda, driven by a Temporal workflow | Scales to zero. Renders many chunks in parallel, so wall-clock time is short. Needs no VPC | 30-minute limit per invocation, 10,240 MB memory and 10,240 MB temporary storage. No GPU on standard functions. New AWS accounts start with a reduced concurrency quota | **Default** |
| ECS Fargate task | No time limit, up to 16 vCPU and 120 GB memory, Spot capacity at roughly a third of the price. Runs in the default VPC with a public IP | 30 to 60 seconds to start. No GPU | Phase 3, for long-form and 4K, running the same renderer image |
| AWS Batch or ECS on EC2 GPU instances; Lambda Managed Instances with GPU | GPU available | Instances to manage or pay for while idle; slower to scale from zero | Only if a GPU backend is ever added (section 9.7) |
| Always-on EC2 or ECS render machines | Fastest start | Pays for idle time | Rejected |

### 9.2 Workflow engine: Temporal Cloud

**Decided by the user: Temporal Cloud is the workflow engine.** It runs every multi-step background job in Invook: renders, ingest, URL imports and transcription. Step Functions and SQS are no longer part of the design.

How Temporal fits:

- A **workflow** is a TypeScript function that describes the order of steps. An **activity** is a TypeScript function that does one step (call a Lambda function, write a row). Both are Invook code.
- Invook's code runs in a **worker service** that Invook deploys on Fargate (section 9.4). The worker service connects out to Temporal Cloud, asks for work, runs it and reports the result.
- **Temporal Cloud** stores each workflow's history and decides what runs next. It never runs Invook's code and never opens a connection into the AWS account. If the worker service restarts, the workflow continues from its history.
- **Rendering stays on Lambda.** Activities invoke the render function; Temporal replaces only the orchestration.

Facts checked on Temporal's site on 23 November 2026:

| Topic | Finding |
| --- | --- |
| Licence | Temporal Server and the TypeScript SDK are MIT |
| Region | Temporal Cloud runs in AWS **ap-south-1 (Mumbai)** itself, so the namespace sits in the same region as the rest of the stack |
| Price | Pay as you go, with no base fee and no minimum. $50 per million actions ($0.00005 each). Storage is $0.042 per GB-hour while a workflow is running and $0.00105 per GB-hour for retained history. The entry support plan adds 10% of usage. New accounts get $150 of credit, valid for 90 days |
| Billing | Billed by Temporal, **outside AWS credits**. It can also be bought through AWS Marketplace, but credits normally do not apply to Marketplace purchases. The Marketplace listing still mentions a $100 monthly plan fee, which contradicts the pricing page; check before buying that way |
| What counts as an action | Starting a workflow, each activity start or retry, each timer, each signal or query, and each activity heartbeat that reaches the server. Replaying history is free |
| Limits | 51,200 events or 50 MB of history per workflow; 2 MB per payload |
| Retention | Closed workflows are kept for 1 to 90 days, set per namespace (default 30) |

**The workflow engine interface.** The rest of Invook does not import Temporal. It uses one small interface, and Temporal is an adapter behind it (section 13):

```ts
// packages/ports/src/workflow-engine.ts
export type JobKind = "render" | "ingest" | "import-url" | "transcribe";
export interface JobRef { kind: JobKind; id: string } // id is the job's row id in Postgres

export interface WorkflowEngine {
  start(job: JobRef): Promise<void>;  // idempotent: the same job id never starts twice
  cancel(job: JobRef): Promise<void>;
  status(job: JobRef): Promise<"running" | "completed" | "failed" | "cancelled" | "unknown">;
}
```

Two rules keep the interface this small:

- **A job's input is only its ID.** Every step loads what it needs from Postgres and S3. Nothing about the project travels through the engine.
- **Progress is not the engine's business.** Steps write progress to Postgres, and the API pushes it to browsers over SSE (section 8.1).

The steps themselves (`planRender`, `renderChunk`, `mixAudio`, `assemble` and the ingest, import and transcription steps) are plain async functions in `packages/core` that depend only on interfaces. The Temporal adapter registers them as activities and holds the workflow functions that order them. A different engine would reuse the same steps.

**Why Step Functions was the alternative.** Draft v2 used Step Functions Standard. It has no always-on process, it is covered by AWS credits, and CDK creates it. It lost on three points: workflows would be written in Amazon's JSON state language instead of TypeScript; the workflow could not run on a developer's machine in the same form; and orchestration would be tied to AWS. Usage cost is not the difference: 500 three-minute renders are about 41,000 state transitions ($1.05) on Step Functions or about 27,000 actions ($1.50) on Temporal Cloud. The real costs of choosing Temporal are one small always-on container (about $10 a month, on AWS credits) and a second bill outside AWS credits (a few dollars a month at this scale).

### 9.3 The render workflow

One workflow, `renderVideo`, and one Lambda container image with four handlers: chunk, audio, assemble and still.

```mermaid
flowchart LR
  A["start_render"] --> B["API pins revision,<br/>writes render row"]
  B --> C["Start workflow<br/>ID render-id"]
  C --> P["planRender activity<br/>plan and render graph to S3"]
  P --> E["renderChunk activities<br/>in parallel, each invokes<br/>the render function"]
  P --> F["mixAudio activity<br/>one invocation"]
  E --> G["assemble activity<br/>concatenate, mux, sidecar files"]
  F --> G
  G --> H["MP4 in S3,<br/>render row complete"]
  H --> J["get_render returns<br/>signed download URL"]
```

1. **Start (API).** `start_render` pins the project's current revision, writes a `renders` row with status `pending` and calls `WorkflowEngine.start`. The workflow ID is `render-<renderId>`, so a repeated call cannot start a second run. The tool returns the `renderId` at once. If Temporal cannot be reached, the row stays `pending` and a dispatcher loop in the API retries the start.
2. **Plan (activity, runs in the worker service).** The step loads the pinned revision, resolves it with the render asset resolver, and runs the planner, a pure function. The planner cuts the timeline into chunks of about 150 to 300 frames, prefers clip boundaries as cut points, uses smaller chunks where WebGL scenes are active, and lists for each chunk the scene files, fonts, images and video frame ranges it needs. The render graph and the plan are written to S3. The step returns the chunk count, the parallelism limit and whether there is audio. (In draft v2 the API did this inside the request; it now runs in the background.)
3. **Render chunks (activities, each invoking Lambda).** The workflow runs one `renderChunk` activity per chunk, at most 40 at a time by default (a 10-minute video at 30 fps is 18,000 frames, or 60 to 120 chunks). The activity calls the render function synchronously and waits for it. Inside the function, the chunk handler downloads the small files it needs into `/tmp` (cached by content hash across warm invocations), starts the loopback asset and frame server, starts Chromium, seeks and captures its frame range, encodes a video-only segment and writes it to S3. When the function returns, the activity records the finished chunk in a `render_chunks` row.
4. **Mix audio (activity).** In parallel with the chunks, one invocation mixes the whole timeline (section 6.6).
5. **Assemble (activity).** One invocation joins the segments in stream-copy mode, muxes the audio, and writes the MP4 and any subtitle files. The step then marks the render row complete. The output is delivered through a signed CloudFront URL.

The workflow function is short. This sketch shows its shape; it is not final code:

```ts
// packages/adapters/workflow-temporal/src/workflows/render-video.ts
import { proxyActivities, CancellationScope, isCancellation } from "@temporalio/workflow";
import type { RenderSteps } from "@invook/core";

const steps = proxyActivities<RenderSteps>({
  startToCloseTimeout: "11 minutes",
  heartbeatTimeout: "2 minutes",
  retry: { maximumAttempts: 3, nonRetryableErrorTypes: ["SceneError", "PlanError"] },
});

export async function renderVideo({ renderId }: { renderId: string }) {
  try {
    const plan = await steps.planRender(renderId);
    const audio = plan.hasAudio ? steps.mixAudio(renderId) : undefined;
    await mapWithLimit(plan.chunkCount, plan.maxParallel, (index) =>
      steps.renderChunk({ renderId, index }));
    await audio;
    await steps.assemble(renderId);
  } catch (err) {
    await CancellationScope.nonCancellable(() =>
      isCancellation(err) ? steps.cancelRender(renderId) : steps.failRender(renderId));
    throw err;
  }
}
```

| Concern | Handling |
| --- | --- |
| Progress | Each finished chunk is a row in Postgres. The insert issues a `NOTIFY`, and the API pushes "34 of 80 chunks" to the dashboard and preview page over SSE. `get_render` reads the same rows. Progress costs no Temporal actions |
| Retries | Temporal retries a failed activity up to three times with backoff. Rendering is deterministic and each chunk writes to a fixed S3 key, so a retry produces the same segment. Lambda throttling is retried with a longer backoff. Errors caused by the project itself (a scene that throws, a frame that exceeds its time limit, a missing asset) are marked non-retryable, so the render fails at once and names the scene and frame |
| Timeouts | The chunk function's timeout is 10 minutes in the MVP; the activity allows 11. The activity sends a heartbeat about once a minute while it waits, with a 2-minute heartbeat timeout, so a crashed worker service is noticed in 2 minutes and the chunk is handed to another attempt |
| Cancellation | `cancel_render` calls `WorkflowEngine.cancel`. Temporal cancels the workflow and its waiting activities. The workflow then runs `cancelRender`, which cannot itself be cancelled: it writes a cancel marker to S3, sets the render's status and deletes partial segments. A Lambda invocation cannot be stopped from outside, so the chunk handler checks for the marker every 50 frames and exits |
| Worker service restarts | Workflow state lives in Temporal Cloud. After a deploy or crash, the new task picks up where the old one stopped. An activity that was waiting on Lambda is retried and first checks whether its segment already exists in S3 |
| History size | About three history events per activity. A 120-chunk render is about 400 events against the 51,200 limit. Long-form video (Milestone 7) splits chunks into child workflows of a few hundred chunks each |
| What Temporal Cloud stores | Job IDs, chunk indexes and S3 keys. No project content, scene code or user text passes through Temporal. Error details that may contain user content are written to Postgres and referenced by ID. Client-side payload encryption is available through the SDK and is off by default because there is nothing sensitive to encrypt |
| Changing workflow code | Workflow functions must be deterministic, so they contain only ordering; anything that reads a clock, a network or a database is an activity. Renders finish in minutes, so a deploy rarely meets a running workflow; when it does, the SDK's patching API keeps old runs on the old path |

`render_frames` does not use a workflow. The API invokes the still handler directly and returns the image, because the agent is waiting and the call takes seconds.

The renderer runs unchanged in three places behind the `RenderBackend` interface: `local` (the same container under Docker, for development), `aws-lambda` (default) and `fargate` (Phase 3).

### 9.4 The worker service

**Where it runs.** The Temporal worker can run inside the API container, and that mode is kept for local development and the smallest installs. The default is a separate service:

| Option | For | Against | Verdict |
| --- | --- | --- | --- |
| Inside the API container | No extra task and no extra cost | Workflow and planning work shares CPU and memory with request handling and open SSE streams; one deploy and one failure for both; the API's role must also carry every job permission | Supported as a setting (`INVOOK_ROLE=all`). Not the default |
| **A second Fargate service from the same image** | A busy render cannot slow the API; each can be deployed, scaled and restarted alone; the worker's security group has no inbound rules; each role holds only what it needs | About $9.90 a month (task $6.25, public IPv4 address $3.65), on AWS credits | **Default** |
| Temporal Serverless Workers on Lambda | No always-on process at all: Temporal invokes a Lambda function when work arrives | Public Preview. Temporal needs an IAM role it can assume to invoke the function | Revisit when it is generally available |

The worker service is `apps/worker`, started from the same container image as the API with a different command. It runs as one task of 0.25 vCPU and 1 GB on arm64. That is enough because activities mostly wait on Lambda; the only CPU work is planning. A second task can be added for availability; Temporal shares work between all tasks that listen on the same task queue.

Its IAM role may invoke the render, ingest and fetch functions, read and write the media bucket, call Amazon Transcribe and read its own secrets. It connects to Supabase Postgres with the system database role. The API's role loses the permissions it no longer needs, apart from invoking the still handler.

**Reaching Temporal Cloud without a NAT gateway.**

- The worker service and the API open outbound connections to the namespace's endpoint, `<namespace>.<account>.tmprl.cloud:7233`, using gRPC over TLS. The worker holds long-lived polling connections; the API connects only to start, cancel and query workflows.
- Both run in the default VPC's public subnets with public IP addresses, so outbound traffic leaves through the internet gateway, the same path they use for Supabase and the container registry. No NAT gateway is involved.
- Temporal Cloud never connects in. The worker's security group therefore has no inbound rules at all.
- Lambda functions never talk to Temporal. They are invoked by activities and return a result.
- Optional hardening: Temporal Cloud offers AWS PrivateLink in ap-south-1. One interface endpoint costs $0.013 an hour (about $9.50 a month) per availability zone plus $0.01 per GB. It is not needed: the connection is encrypted and authenticated.

**Namespace, authentication and secrets.**

| Item | Choice |
| --- | --- |
| Namespace | One per environment (for example `invook-prod`) in region `aws-ap-south-1`. Retention 7 days; Invook's own tables are the long-term record of jobs |
| Authentication | **API key**, not mTLS. An API key needs no certificate authority or certificate renewal, and rotation is a secret update. mTLS would add a private CA and client certificates to issue, store and renew for no gain at this size. Note that Temporal does not let a namespace created for API keys add mTLS later |
| Identity | A Temporal Cloud **service account scoped to that one namespace**. The key belongs to the service account, not to a person |
| Key lifetime | 90 days. Temporal emails owners 30, 20 and 10 days before expiry. Rotation: create a second key, update the secret, restart the two services, delete the old key. A CloudWatch alarm fires when the worker cannot authenticate |
| Storage | The key is one secret in AWS Secrets Manager, injected into the API and worker tasks as an environment variable. The namespace name and endpoint are plain configuration |
| Provisioning | `pnpm setup:temporal` uses Temporal's `tcld` CLI to create the namespace, the service account and the key, and writes the key to Secrets Manager. Temporal's Terraform provider is the alternative. CDK does not manage Temporal resources |

### 9.5 Other background jobs

**Recommendation: move ingest, URL import and transcription onto Temporal as well, and remove SQS.** Running two job systems side by side would mean two retry models, two places to look when something is stuck, and a queue consumer in the API that exists only to hear back from Lambda.

| Job | Draft v2 | Now | Reason |
| --- | --- | --- | --- |
| Render | Step Functions | `renderVideo` workflow (section 9.3) | Decided |
| Ingest | SQS queue, Lambda, result on a second queue | `ingestAsset` workflow. One activity invokes the ingest function (probe, proxy, thumbnails, waveform, audio track); the worker writes the result to Postgres | Same retry and cancel model; a stuck file is visible in one place |
| URL import | SQS queue, fetch Lambda | `importFromUrl` workflow: a fetch activity, then `ingestAsset` as a child workflow | Two steps in order |
| Transcription (Phase 2) | The API starts Amazon Transcribe and polls it | `transcribeAsset` workflow: start the job, wait on a timer, check, repeat, store the transcript | Waiting minutes or hours without holding a process is what durable timers do |
| Nightly housekeeping | Not specified | A Temporal Schedule runs the database backup to S3 and deletes expired share tokens | No cron host needed |
| Still frames (`render_frames`) | Direct Lambda invocation from the API | **Unchanged** | Interactive and short |
| Media uploads | Client to S3 with presigned URLs | **Unchanged** | No job involved |
| Live preview fan-out | Postgres `NOTIFY` | **Unchanged** | Not a job |

Long calls: chunk renders are kept to a few minutes by chunk size, so the activity waits on a synchronous invocation with TCP keep-alive on. Ingest of a long upload can run for many minutes, so that activity invokes the function asynchronously and checks S3 for the result file while sending heartbeats.

**The rule about the database changes with this.** In draft v2 no background process touched the database; Lambda functions reported through a queue. Now: Lambda functions still never connect to the database and still stay out of the VPC. They return their result to the activity that invoked them, and the worker service, which is Invook's own trusted code, writes to Postgres. Agent-written code runs only inside the render function, which has neither database nor Temporal credentials.

**Trade-off to accept.** With SQS gone, a Temporal Cloud outage pauses all background processing, not only renders. Uploads to S3 still succeed, edits and the live preview keep working, and pending jobs start when the connection returns.

### 9.6 Local development and self-hosted Temporal

**Local development.** `pnpm dev` starts the Supabase stack, MinIO, the Temporal development server (`temporal server start-dev`, part of the Temporal CLI), the API and the worker. The development server is a single program with its own web UI on `localhost:8233`; it is not for production. Renders use the local renderer backend, so no AWS account is needed. Workflow tests use `@temporalio/testing`, whose test server skips over timers, and steps are tested as plain functions with fakes.

**Pointing the same code at a self-hosted Temporal server.** This works without code changes. Invook uses only the standard `@temporalio/*` SDK and core features: workflows, activities, heartbeats, timers, cancellation, child workflows and schedules. The adapter's configuration is an address, a namespace, and either an API key or a TLS certificate pair. Four things differ for the self-hoster:

- **Authentication.** API keys as described above are a Temporal Cloud feature. A self-hosted server is protected with mTLS or by keeping its port reachable only from the API and worker security groups. Temporal's documentation warns against exposing the server to the internet.
- **A server to run.** The Temporal server is four services (frontend, history, matching, worker) that can run in one container, plus an optional web UI. Schema upgrades are a manual step with Temporal's admin tools on each server upgrade.
- **A database to run.** Temporal needs Cassandra, MySQL or PostgreSQL. **Hosted Supabase Postgres is not a sound choice for it**, so RDS comes back:
  - Temporal tests against PostgreSQL 13 to 16. New Supabase projects run PostgreSQL 17 (taken from Supabase's changelog as reported by a third party; unverified), which Temporal does not list.
  - Each of the four services opens up to 20 connections to each of two stores by default, up to 160 in total. A Supabase Micro instance allows 60 direct connections and 200 pooler clients, shared with the API.
  - From an IPv4-only VPC, every workflow state change would cross the public internet through Supabase's shared pooler.
  - Temporal's tables would sit inside the Supabase project next to Invook's, and a Free project pauses after a week without activity.
- **Cost on AWS in ap-south-1** (all covered by credits):

| Item | Per month |
| --- | --- |
| Temporal server task, 1 vCPU and 2 GB, arm64 | $21.21 |
| Public IPv4 address for that task | $3.65 |
| RDS PostgreSQL `db.t4g.micro` with 20 GB | About $17.95 |
| Optional web UI task, 0.25 vCPU and 0.5 GB, with its address | $8.95 |
| **Total** | **About $43, or $52 with the UI** |

Self-hosted Temporal therefore costs about $40 a month more than Temporal Cloud at this scale and adds a server and a database to operate. It makes sense for a self-hoster who wants no service outside their AWS account, and the CDK app offers it as an option (`workflow.engine: "temporal-self-hosted"`) from Milestone 6.

### 9.7 Do we need a GPU?

No. The engine described here renders on CPU.

- Chromium lays out, paints and composites each frame on the CPU; ffmpeg decodes source video and encodes H.264 on the CPU. Speed comes from running many chunks in parallel, not from a faster single machine.
- Standard Lambda functions have no GPU, and the plan does not need one. (Since November 2026 AWS also offers GPU functions on Lambda Managed Instances, which run on EC2 G-series instances in the customer's account at EC2 prices. That is a different capacity model and is not used here.)
- **WebGL scenes work without a GPU.** The render function runs WebGL through SwiftShader, Chromium's software implementation. Three.js and shader scenes render correctly, and every invocation runs the same code path, which is what lets chunks rendered on different machines join without visible differences. Chromium no longer falls back to SwiftShader on its own, so the renderer opts in explicitly (section 7.2).
- **Software WebGL is slower, not lower quality.** The render is seek-driven, so a slow frame is still a complete frame; nothing is dropped. A heavy 3D scene costs more Lambda time, and complex shaders at 1080p can take seconds per frame. The planner uses smaller chunks for WebGL scenes and a per-frame time limit turns a runaway scene into a clear error.
- **Preview and render can differ slightly in WebGL scenes.** The live preview uses the viewer's real GPU; the render uses software. Anti-aliasing and shader precision can differ by small amounts. For DOM, CSS and canvas content the difference is at most sub-pixel. The render is the reference, and `render_frames` always shows the agent the render's pixels.
- WebGPU is not supported in scenes in the MVP; the linter rejects it.

A GPU would matter in four cases, none of which is in the MVP:

- **Running Blender or another external renderer on Invook's side.** This is the clearest case: Blender's Cycles renderer is many times faster on a GPU. Invook does not do this. The user or agent renders in Blender elsewhere and uploads the frames as an image sequence (section 6.5), and compositing those frames needs no GPU. If server-side rendering is ever added, it goes in the `SandboxProvider` slot with a GPU-capable provider (section 7.5).
- Heavy 3D or shader-driven scenes rendered at scale.
- Self-hosted Whisper for transcription (the default is Amazon Transcribe, a managed service).
- Self-hosted generative models (out of scope).

Adding a GPU backend for Invook's own renderer later is not only a hardware change: chunks would need to run on identical GPU types, or a WebGL scene would have to render on one machine, to keep chunk output identical.

### 9.8 Cost notes for a credit-funded account

Verified prices for ap-south-1 (Mumbai):

| Service | Price |
| --- | --- |
| Lambda, arm64 | $0.0000133334 per GB-second; $0.20 per million requests. A 10 GB function costs about $0.008 per minute |
| Fargate, arm64 | $0.02383 per vCPU-hour and $0.00261 per GB-hour; Spot about $0.00745 and $0.00082 |
| Amazon Transcribe, batch | $0.006 per audio minute |
| S3 Standard | $0.025 per GB-month; Standard-IA $0.0138 |
| Application Load Balancer | $0.0239 per hour plus $0.008 per LCU-hour |
| Public IPv4 address | $0.005 per hour each |
| CloudFront, India edge | $0.109 per GB for the first 10 TB; the always-free tier covers 1 TB and 10 million requests a month |
| Temporal Cloud (not AWS) | $50 per million actions, no base fee; 10% support charge on the entry plan |

**Temporal Cloud usage.** Action counts are estimates from the workflow designs above and are measured in Milestone 0.

| Job | Actions | Cost |
| --- | --- | --- |
| Render with N chunks | About 6 + 2N: one start, one activity and about one heartbeat per chunk, and the plan, audio and assemble steps | 1-minute video (8 chunks): 22 actions, $0.0011. 10-minute video (80 chunks): 166 actions, $0.0083 |
| Ingest | About 5 | $0.00025 |
| URL import, including its ingest | About 9 | $0.00045 |
| Transcription | About 20, mostly timers and status checks | $0.001 |

A small team's month: 500 three-minute renders (27,000 actions), 1,000 uploads (5,000), 500 URL imports (4,500) and 200 transcriptions (4,000) come to about 40,500 actions. That is $2.03, plus 10% support, plus a few cents of storage: **about $2.50 a month**. Ten times that volume is about $25 a month. The $150 starting credit covers the first 90 days.

Estimates:

| Item | Estimate | Basis |
| --- | --- | --- |
| Rendering | Roughly $0.03 to $0.30 per finished minute at 1080p. **To measure in Milestone 0** | One minute at 30 fps is 1,800 frames. At 3 to 10 captured frames per second per 10 GB function, capture alone costs $0.02 to $0.08; decoding, audio, assembly and retries add to it. A first, unoptimised version of an own engine is likely to sit at the slow end. Heavy WebGL scenes cost more |
| Workflow | About $0.001 to $0.01 per render, **billed by Temporal** | 6 + 2N actions |
| Still frames | Well under $0.001 each once warm | A few seconds of one Lambda invocation |
| Ingest | About $0.01 for a ten-minute clip | About a minute of one 10 GB Lambda invocation |
| Transcription | $0.36 per hour of audio | Verified price |
| AWS idle baseline | About $50 to $55 a month | Load balancer $17.45, API task (0.5 vCPU, 1 GB) $10.60, worker task (0.25 vCPU, 1 GB) $6.25, four public IPv4 addresses $14.60, secrets and logs a few dollars (unverified) |
| Supabase | $0 on Free or from $25 a month on Pro, **billed by Supabase, outside AWS credits** | Free includes a 500 MB database and pauses a project after a week without activity. Pro includes one Micro compute instance, 8 GB of disk, daily backups, and never pauses |
| Temporal Cloud | About $2.50 a month for a small team, **billed by Temporal, outside AWS credits** | See above. No minimum |

Practical guidance:

- AWS credits normally cover every AWS service in this plan. They do not cover Supabase or Temporal Cloud. Both can be bought through AWS Marketplace, which puts them on the AWS invoice, but credits normally do not apply to Marketplace purchases either.
- Money leaving the account outside credits is therefore about $27.50 a month with Supabase Pro, or about $2.50 while on Supabase Free.
- Dropping RDS removed about $18 a month from the AWS bill; dropping Step Functions and SQS removed almost nothing; the worker service adds about $10.
- Set an AWS Budgets alert when the stack is first deployed. The CDK app creates one by default. Check Temporal Cloud's usage page during the first weeks, because the action counts above are estimates.
- Cap render concurrency with reserved concurrency on the render function so a runaway agent cannot fan out without limit.
- Add S3 lifecycle rules: delete render chunks after a day and unused proxies after 30 days; move old renders to infrequent access.

## 10. Subtitles

### 10.1 Transcription

Transcription sits behind a `TranscriptionProvider` interface that returns words with start time, end time and confidence.

- **Default on AWS: Amazon Transcribe.** It is available in ap-south-1, needs nothing to operate, returns word-level timestamps, costs $0.006 per minute and is covered by credits. Its batch languages include Indian English, Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil and Telugu.
- **Open-source provider (Phase 2 or later): Whisper** through faster-whisper or whisper.cpp (both MIT) in a container, for self-hosters who want no managed service and for local development. On Lambda's CPUs this needs audio split at silences to stay inside the invocation limit; running it on a GPU needs EC2 capacity.
- **Agent-supplied cues** always work: `set_subtitles({ cues })` accepts text and timings from any source, including an SRT file the user already has.

The ingest function extracts a mono 16 kHz audio track for every video, so transcription never reprocesses the original. A transcription runs as a Temporal workflow that starts the provider's job, waits, and stores the result (section 9.5).

Translation needs no extra service. The agent reads the transcript, translates it, and writes a second subtitle track.

### 10.2 Styling

`@invook/subtitles` turns a word-level transcript into cues: it breaks lines by character count and reading speed, enforces minimum and maximum display times, and keeps words that belong together on one line. Agents can override any cue.

A subtitle style has a preset (clean line, boxed, bold word highlight, karaoke), font, size, colour, outline, shadow, background, position anchored to the safe area, maximum lines, and per-word emphasis. Fonts are bundled open-licence families with wide script coverage, including Indic scripts, loaded from the asset domain so preview and render use the same files.

Subtitles are a built-in layer of the runtime, drawn as HTML and CSS. The live preview therefore shows exactly what a burned-in render will contain, and styled or animated captions need no separate pipeline.

### 10.3 Burn-in and sidecar files

Both are supported, chosen per render with `subtitles: "burn" | "sidecar" | "both" | "none"`.

- The default is `both` when the project has a visible subtitle track: what the preview shows is what the video contains, and `.srt` and `.vtt` files are written next to the MP4 at no extra cost.
- `sidecar` hides the track in the render and delivers only the files, for platforms that take caption uploads.
- A soft subtitle stream embedded in the MP4 is a later addition; it is one extra ffmpeg mux step at assembly.

## 11. Dashboard and UI direction

The reference is the Tella dashboard screenshot at `/cursor/stores/bc-5b261d38-1849-4a8b-8317-d4b4e9d592c5/internal/reference/tella-dashboard.png`. Invook borrows its structure (a narrow sidebar, a focused action area at the top, a row of examples, and a video grid) and none of its branding. Where Tella puts a "What do you want to make?" prompt box, Invook puts a connect-your-agent panel, because in Invook the agent lives outside the app.

### 11.1 Layout

```text
┌──────────────┬────────────────────────────────────────────────────────────┐
│ Workspace ▾  │  Connect your agent                                     ⌃  │
│              │  [Claude] [Claude Code] [ChatGPT] [Cursor] [Codex] [CLI]   │
│ [New project]│  1. Copy the server URL      https://…/mcp        [Copy]   │
│ [Upload]     │  2. Add it as a connector    (steps for this agent)        │
│              │  3. Sign in when asked                                     │
│ Videos     3 │  ○ Waiting for your agent…   → ● Claude Code connected     │
│ Renders      ├────────────────────────────────────────────────────────────┤
│ Assets       │  Try asking your agent                     Browse skills ↗ │
│ Agents     ● │  [card] [card] [card] [card] [card] [card] →               │
│              ├────────────────────────────────────────────────────────────┤
│ Get started  │  Videos 3        Search…   Last modified ↓   Filter   ▦ ☰  │
│ Docs ↗       │  ┌────────┐ ┌────────┐ ┌────────┐                          │
│ Trash        │  │ thumb  │ │ thumb  │ │ thumb  │                          │
│              │  │  01:19 │ │● Live  │ │  00:12 │                          │
│ Usage        │  └────────┘ └────────┘ └────────┘                          │
│ v0.1 · GitHub│  Title · Edited 1d ago · Rendered                          │
└──────────────┴────────────────────────────────────────────────────────────┘
```

- Dark theme by default with a light option, one accent colour, and a content column capped at a comfortable width, as in the reference.
- The sidebar is fixed on desktop and collapses to icons below 1024 px. Below 768 px it becomes a drawer and the grid drops to one column.

### 11.2 Sidebar

| Item | Purpose |
| --- | --- |
| Workspace switcher | Shows the account name. Phase 1 has one personal workspace; the control is in place for teams later |
| New project (primary button) | Creates an empty project and opens its preview page with a prompt to copy: "Work on my Invook project <name>" |
| Upload (secondary button) | Uploads media to the asset library, or creates a project from a video |
| Videos, with count | The project library; the default view |
| Renders | Finished and running exports with status, size and download |
| Assets | Uploaded and imported media across projects |
| Agents, with status dot | Connected clients with their permissions, API keys, last activity, and revoke. Green when at least one agent has been active recently |
| Get started | A short checklist: connect an agent, make a first video, open a live preview, render |
| Docs | Opens the documentation on the marketing site |
| Trash | Deleted projects, recoverable for 30 days |
| Footer card | Usage this month (render minutes, storage), the running version and a GitHub link. This replaces the upgrade card in the reference |

Tella's Record, Analytics and Playlists items are not carried over. Folders or playlists can be added when libraries grow.

### 11.3 Connect-your-agent panel

This panel takes the place of the reference's prompt area at the top of the page.

- **Agent tabs**: Claude, Claude Code, ChatGPT, Cursor, Codex, OpenClaw, and "Other" for any MCP client or shell.
- **Each tab shows two or three numbered steps and one copyable snippet**: the server URL for chat products; a one-line command such as `claude mcp add --transport http invook https://<host>/mcp` for Claude Code; a JSON block for `mcp.json` and an "Add to Cursor" button for Cursor; and `npm i -g invook && invook login` plus the skill install command for CLI-driven agents. Snippets contain the deployment's real host.
- **Snippets come from one registry file** (`agents.json`) shared with the documentation, so each agent's instructions are maintained in one place. Exact menu names and commands are verified per agent when the registry is written, since hosts change them.
- **Connection status** sits under the steps. It starts as "Waiting for your agent…" and changes without a refresh to "Connected: Claude Code, active just now" when the first authenticated call arrives. The panel suggests a test: "Ask your agent: check my Invook connection", which calls `whoami`.
- **After the first connection the panel collapses** to a single status bar listing connected agents with an "Add agent" button. The chevron reopens it. New users see it expanded; returning users see their videos first.
- **API keys** are created from the Agents page, linked from the "Other" tab.

No prompt is typed into Invook. A built-in agent prompt box is a possible later phase and is not designed here.

### 11.4 Example prompts and skills row

A horizontally scrolling row of cards, each with a short looping thumbnail and one line of text, as in the reference. Because the agent is external, clicking a card copies the prompt to the clipboard and confirms with "Copied. Paste it into your agent."

Starter set:

- Make a 20-second launch video from my website
- Make an animated title for my intro
- Add lower thirds with my name and role
- Cut the long pauses out of this recording
- Make a chart that compares three results
- Make an animated logo reveal
- Turn this article into a vertical explainer
- Add captions to my talking-head clip (appears with Phase 2)

"Browse skills" on the right of the row links to the skill catalog. A skill is an installable instruction pack for the agent, sometimes with scene templates, for example lower thirds, chart races or kinetic captions. Phase 1 ships the single core `invook` skill and the example prompts. Phase 2 adds the catalog, where each skill card shows a preview loop, a one-line description and a copyable install command.

### 11.5 Video library

- **Header**: "Videos" with the count, then search, sort, filter, a grid or list toggle, and an overflow menu for multi-select and bulk actions.
- **Search** matches project names as the user types. Phase 2 extends it to transcript text.
- **Sort**: last modified (default), date created, name, duration.
- **Filter**: status (draft, rendering, rendered, failed), aspect ratio, which agent last edited, and whether the project has subtitles.
- **Card**: a 16:9 thumbnail taken from a frame of the composition, a duration badge, the title (click to rename), and "Edited 1d ago". Three additions specific to Invook: a pulsing "Live" badge while an agent is editing, a render status chip with progress, and a small icon for the agent that last touched the project.
- **Hover actions**: open preview, copy preview link, render, download the latest render, duplicate, move to trash.
- **List view** shows the same fields as columns plus resolution and last render date.
- **The library is live.** A project appears the moment an agent creates it, through a per-user SSE stream, so a user watching the dashboard sees work start without refreshing.
- **Empty state**: a dashed card reading "No videos yet. Connect an agent and ask it to make one", with the first example prompt ready to copy.

Clicking a card opens the preview page described in section 8.2.

## 12. AWS deployment with CDK

### 12.1 Region and the default VPC

The CDK app deploys to **ap-south-1 (Mumbai)**. It looks up the account's default VPC and creates no VPC, subnets, NAT gateways or route tables.

```ts
const vpc = ec2.Vpc.fromLookup(this, "DefaultVpc", { isDefault: true });
```

Every AWS service the plan uses was checked for ap-south-1 and is available there: Lambda (arm64, container images), ECS and Fargate (arm64, Spot), S3, Secrets Manager, CloudFront, CloudWatch, AWS Budgets, ACM and Amazon Transcribe batch jobs. Step Functions, SQS and EventBridge are no longer used. Temporal Cloud, which is not an AWS service, also runs in ap-south-1.

Consequences the design accounts for:

- The lookup needs an explicit account and region on the stack.
- A default VPC has only public subnets and no NAT gateway. The API task and the worker task therefore run in public subnets with public IPs so they can reach AWS services, Supabase, Temporal Cloud and the image registry. Security groups keep the API reachable only from the load balancer; the worker's security group has no inbound rules.
- Lambda functions stay outside the VPC, because a VPC-attached function in a public subnet has no internet access without a NAT gateway. This is why Lambda functions never touch the database and instead return their results to the worker service that invoked them.
- Temporal Cloud is reached by outbound connections only (section 9.4), so it adds no inbound rule, no endpoint and no NAT gateway.
- CloudFront's private "VPC origins" feature needs private subnets, so it is not used. The load balancer is internet-facing but accepts traffic only from CloudFront's managed prefix list and only with a secret header. That prefix list counts as 55 rules against the default limit of 60 per security group, so the load balancer's security group opens exactly one port and nothing else.
- If the default VPC was deleted, `aws ec2 create-default-vpc` restores it. The deploy command checks for this first and says so.

**Networking with the database outside AWS.** Supabase Postgres is not in the VPC, so there is no database security group or subnet group to create.

- The API and worker tasks connect over the public internet with TLS and certificate verification. Supabase's Mumbai region runs in the same AWS region, so latency is low.
- A default VPC is IPv4-only unless changed. Supabase's direct database address is IPv6-only without a paid add-on; its shared pooler is IPv4 on every plan. Both services use the **shared pooler in session mode (port 5432)**, which supports prepared statements and `LISTEN/NOTIFY`. Transaction mode (port 6543) supports neither and is not used.
- Supabase can restrict database access to listed IP addresses. That needs a stable outbound address, which a Fargate task with a public IP does not have without a NAT gateway or similar, which the plan avoids. The database is therefore protected by TLS, a dedicated least-privilege database role and a strong secret, not by an IP allowlist. Supabase PrivateLink would close this gap but is offered only on Team and Enterprise plans.
- Migrations run from the deploying machine or CI with the Supabase CLI, not from inside the VPC.

### 12.2 Services

| Need | Service | Notes |
| --- | --- | --- |
| Media and render storage | S3 | One bucket with prefixes for originals, proxies, scene files, fonts and renders. Block public access on; CORS for browser uploads |
| Database | Supabase Postgres (hosted, Mumbai) | Project documents as JSONB, operation log, assets, renders, grants, API keys. Not created by CDK |
| Auth | Supabase Auth (hosted) | Web sign-in and the OAuth 2.1 server for MCP clients. Not created by CDK |
| API compute | ECS Fargate, arm64, 0.5 vCPU and 1 GB, one task | Scales out on CPU; stateless |
| Job compute | ECS Fargate, arm64, 0.25 vCPU and 1 GB, one task from the same image | The worker service: Temporal workflows and job steps. No inbound traffic |
| Workflow engine | Temporal Cloud namespace in `aws-ap-south-1` | Not created by CDK. Set up by `pnpm setup:temporal` (section 9.4) |
| Entry point | CloudFront in front of an Application Load Balancer | One distribution serves the web app from S3 and routes `/v1/*`, `/mcp` and `/.well-known/*` to the load balancer |
| Sandbox origin | A second CloudFront distribution | Serves the preview host, the runtime bundle and signed asset URLs from a different domain |
| Media functions | Lambda container images, arm64 | Ingest (ffmpeg) and URL fetch, invoked by the worker service |
| Render | One Lambda container image, arm64 | Handlers for chunk, audio, assemble and still frames, invoked by the worker service (still frames by the API) |
| Realtime | SSE from the API, Postgres `LISTEN/NOTIFY` between tasks | No extra service |
| Transcription | Amazon Transcribe | Behind the provider interface |
| Secrets | Secrets Manager | Database connection string, Supabase secret key, Temporal API key, origin header secret, CloudFront signing key |
| Observability | CloudWatch Logs, metrics and alarms; AWS Budgets | Alarms on API errors, jobs pending too long, worker authentication failures, failed renders and spend. Temporal's web UI shows each job's steps |
| Marketing site | S3 and CloudFront | Next.js static export; optional for self-hosters |

**How the services use the database.** Only the API and the worker service write to it, and the browser never queries Supabase for project data. Invook's tables live in their own Postgres schema, which is not exposed through Supabase's Data API, so the publishable key that ships in the web app cannot read them. Row-level security is still enabled on every table, deny by default, with owner and workspace policies. For a user's request the API opens a transaction, switches to the `authenticated` role, and sets the JWT claims, so the policies enforce tenancy even if a query in the API is wrong. The worker service and the API's system paths (job results, cleanup) use a separate system role.

### 12.3 Stack layout

```mermaid
flowchart TB
  subgraph CDK["CDK app in infra/, region ap-south-1"]
    DATA["InvookData<br/>S3 media bucket, secrets"]
    MEDIA["InvookMedia<br/>ingest and fetch functions"]
    RENDER["InvookRender<br/>render image and function"]
    APP["InvookApp<br/>ECS cluster, API service,<br/>worker service, load balancer"]
    EDGE["InvookEdge<br/>CloudFront distributions, web and preview buckets"]
    SITE["InvookSite<br/>marketing site, optional"]
    CERT["InvookCert in us-east-1<br/>only with a custom domain"]
  end
  VPC["Default VPC, looked up"]
  SB["Supabase project<br/>outside AWS, not in CDK"]
  TC["Temporal Cloud namespace<br/>outside AWS, not in CDK"]
  DATA --> APP
  MEDIA --> APP
  RENDER --> APP
  APP --> EDGE
  CERT -.-> EDGE
  VPC -.-> APP
  SB -.-> APP
  TC -.-> APP
```

The bucket is in its own stack with a retain policy, so the application stacks can be destroyed and redeployed without losing media. The database and the Temporal namespace are outside CloudFormation entirely. The stacks hold no queues, state machines or event rules. `InvookApp` gives the worker service its own task role and a security group without inbound rules; an optional `InvookTemporal` stack (Milestone 6) adds a self-hosted Temporal server and its RDS database for those who want no Temporal Cloud account (section 9.6).

By default the app uses the two CloudFront domains, which provide HTTPS and need no certificate. A custom domain is optional: CloudFront requires its certificate to be in us-east-1, so that case adds one small certificate stack in us-east-1 and a Route 53 hosted zone.

### 12.4 What a self-hoster needs

1. An AWS account with a default VPC in ap-south-1 and credentials that can deploy CloudFormation.
2. A Supabase account. Create a project in the **South Asia (Mumbai)** region; the region cannot be changed later. The Pro plan is recommended for anything beyond a trial, because Free projects pause after a week without activity.
3. A Temporal Cloud account (pay as you go, billed outside AWS credits).
4. Node 22, pnpm, Docker, the Supabase CLI and Temporal's `tcld` CLI on the deploying machine. Docker builds the container images; prebuilt images remove this requirement in Phase 2.
5. A config file (`invook.config.ts`) with the region, the Supabase project URL and publishable key, the Temporal namespace and endpoint, sign-up mode (open, invite-only or single user), limits, and optionally a custom domain. The database connection string (session pooler) and the Supabase secret key go into Secrets Manager with `pnpm secrets:set`.
6. `pnpm setup:temporal`, which uses `tcld` to create the namespace in `aws-ap-south-1`, a service account limited to that namespace and an API key, and stores the key in Secrets Manager.
7. `pnpm db:migrate`, which applies the SQL in `supabase/migrations/` (tables, row-level security policies, the access token hook) with `supabase db push`.
8. `npx cdk bootstrap` once, then `pnpm deploy`, which wraps `cdk deploy --all` and prints the app URL and the MCP URL.
9. `pnpm setup:auth`, which uses the Supabase Management API to switch on asymmetric signing keys, the OAuth 2.1 server and dynamic client registration, set the consent page path to `https://<app-domain>/oauth/consent`, and set the site and redirect URLs. It prints the same settings for anyone who prefers to enter them in the Supabase dashboard.
10. In the Supabase dashboard: add an SMTP provider if email sign-in is wanted, and Google or GitHub credentials if those are wanted.

A self-hoster therefore needs three accounts: AWS, Supabase and Temporal Cloud. The last can be avoided from Milestone 6 by running Temporal in the AWS account instead (section 9.6).

Things to check on a new AWS account: the Lambda concurrency quota (the default is 1,000 but new accounts start lower and AWS raises it with use; it limits how many chunks render at once), and that a default VPC exists. A recurring task: the Temporal API key expires and must be rotated (section 9.4).

For local development, `pnpm dev` starts everything on one machine: `supabase start` runs Postgres and Supabase Auth in Docker, MinIO stands in for S3, `temporal server start-dev` stands in for Temporal Cloud, the API and the worker run on the host, and renders use the local backend. No AWS, Supabase or Temporal account is needed. Whether the local Supabase stack includes the OAuth 2.1 server is unverified; API keys cover agent access locally if it does not.

**Portability.** Every external system sits behind an interface (section 13.3), and each is chosen by configuration:

- The data layer depends on three settings: the Supabase URL, its keys and a Postgres connection string. Pointing them at a self-hosted Supabase works without code changes, provided that installation's Auth version includes the OAuth 2.1 server (unverified). Hosted Supabase is the supported path.
- The workflow engine depends on an address, a namespace and a credential. Pointing them at a self-hosted Temporal server works without code changes (section 9.6). Temporal Cloud is the supported path.

## 13. Engineering principles

The user asked for the codebase to follow SOLID. This section says what each principle means for Invook in practice, so that a reviewer can check a pull request against it.

### 13.1 Layers and the direction of dependencies

```mermaid
flowchart TB
  APPS["Apps: api, worker, cli, web<br/>the only code that picks adapters"]
  ADP["Adapters<br/>S3, Postgres, Supabase Auth, Temporal,<br/>Lambda, Transcribe, Postgres notify"]
  CORE["Core<br/>use cases and job steps"]
  PORTS["Ports<br/>interfaces only"]
  DOM["Domain and engine<br/>schema, ops, timeline, runtime, renderer"]
  APPS --> ADP
  APPS --> CORE
  ADP --> PORTS
  CORE --> PORTS
  CORE --> DOM
  PORTS --> DOM
```

- **Domain and engine** packages hold the project document, operations, timing maths, the runtime and the renderer. They import no cloud SDK, no database client and no framework.
- **Ports** are TypeScript interfaces for everything outside the process: storage, database, identity, workflow engine, render backend, transcription, realtime.
- **Core** holds the use cases (create a project, apply operations, start a render) and the job steps (plan, render a chunk, ingest). It depends on the domain and on ports, never on an adapter.
- **Adapters** implement one port each for one external system. AWS, Supabase and Temporal appear only here.
- **Apps** are the composition roots. `apps/api/src/main.ts` and `apps/worker/src/main.ts` read the configuration, construct the adapters and pass them into core. No other file chooses an implementation.

Arrows point from the code that depends to the code it depends on. Nothing points at an adapter except an app.

### 13.2 The five principles applied

| Principle | What it means here |
| --- | --- |
| **Single responsibility** | Each package has one reason to change. `timeline` changes when timing rules change; `storage-s3` changes when S3 handling changes; `contract` changes when the public tool surface changes. A package that needs "and" to describe it is split. The API service handles requests and the worker service runs jobs, for the same reason |
| **Open/closed** | New behaviour is added by registering something, not by editing a switch statement. Section 13.4 lists the registries |
| **Liskov substitution** | Any adapter can stand in for another behind the same port. Each port has a **contract test suite**, and every adapter must pass it: S3 and MinIO pass the same storage tests; the local and Lambda render backends must produce identical golden frames; the Temporal adapter runs against the development server and the in-memory engine runs the same job tests |
| **Interface segregation** | Ports are small and split by caller. The render function receives a blob reader and writer and nothing else. Checking a token is a separate interface from managing users. The workflow engine port has three methods |
| **Dependency inversion** | Core defines what it needs as ports; the cloud implements them. Replacing Supabase Auth, S3 or Temporal means writing an adapter and changing configuration, not editing core |

### 13.3 Ports and their adapters

| Port | What core asks for | Cloud adapter (default) | Local or test adapter | Possible later adapters |
| --- | --- | --- | --- | --- |
| `BlobStore` (split into `BlobReader`, `BlobWriter`, `UploadSigner`) | Read, write, list, delete; presigned upload and download URLs | `storage-s3` on Amazon S3 | `storage-s3` pointed at MinIO; in-memory for tests | Other S3-compatible stores |
| Repositories (`ProjectRepo`, `AssetRepo`, `RenderRepo`, `GrantRepo`) | Load and save records; append operations in a transaction | `db-postgres` with Drizzle on Supabase Postgres | `db-postgres` on the local Supabase stack | Any PostgreSQL |
| `TokenVerifier` and `IdentityDirectory` | Verify a token and return the user and client; look up a user | `auth-supabase` | `auth-supabase` against the local stack; a fixed-user fake for tests | Another OAuth 2.1 provider; the thin authorization server from section 5.2 |
| `WorkflowEngine` | Start, cancel and read the status of a job (section 9.2) | `workflow-temporal` on Temporal Cloud | `workflow-temporal` on the development server; in-memory engine for unit tests | Self-hosted Temporal (same adapter) |
| `RenderBackend` | `renderChunk`, `mixAudio`, `assemble`, `renderStill` | `render-lambda` | `render-local` (Docker) | `render-fargate` |
| `TranscriptionProvider` | Start a transcription, read its status, fetch words with timings | `transcribe-aws` | A fixture provider for tests | Whisper |
| `RealtimeBus` | `publish(topic, message)` and `subscribe(topic)` between API tasks | `realtime-pg-notify` | `realtime-memory` | Supabase Realtime, Redis |
| `MediaFunctions` | Run ingest and URL fetch for an asset | `media-lambda` | `media-local` (child process) | Fargate ingest for large files |
| `SandboxProvider` (optional, not in the first release; section 7.5) | Create a sandbox, put files, run a command, get files, destroy | `none`: the feature is absent | `sandbox-local` (Docker) | `sandbox-aws`; third-party `sandbox-blaxel`, `sandbox-boat`, `sandbox-e2b` |

Invook's own API keys are checked by a second `TokenVerifier` implementation in core, since they are Invook's data and not an external system.

The engine has the same pattern inside it: `VideoFrameSource` (the browser's video element in preview, the ffmpeg frame server in render), `FrameCapturer` (begin-frame capture or screenshots) and `FfmpegRunner` (the one place that starts an ffmpeg process).

### 13.4 Extension points

| To add | What a contributor writes | What they do not touch |
| --- | --- | --- |
| A tool | One entry in the contract registry (name, schemas, permission) and one use case in core | MCP, REST and CLI code, which are generated from the registry |
| A timeline operation | A reducer, its inverse and its schema, registered in `ops` | The API, the log and the preview transport |
| A clip or layer type | A `LayerRenderer` registered with the runtime, plus its schema. The image-sequence clip is built this way | The player and the renderer |
| A scene library | A `SceneLibraryAdapter` (`name`, `version`, `licence`, `load()`, `bindClock()`) and an entry in the scene-kit manifest. `bindClock` is how the library's animations are driven by `seek(frame)` | The runtime. The licence field is checked against the allowlist in CI (section 15.8) |
| A provider (storage, transcription, render backend, auth, realtime, workflow engine) | A new adapter package that passes the port's contract tests, and a configuration key | Core and the other adapters |
| A background job | Its steps in core and a workflow in the workflow adapter | The API's job endpoints, which work on any `JobRef` |
| A subtitle style or export format | A preset or a serialiser registered in `subtitles` | The runtime's subtitle layer |

### 13.5 How the rules are kept

- **Checked in CI.** A dependency rule set (dependency-cruiser) fails the build when domain or core imports an adapter, a cloud SDK or `@temporalio/*`, or when one adapter imports another.
- **Functions and interfaces, not class hierarchies.** Ports are interfaces; adapters are factory functions that return objects; domain logic is pure functions. Inheritance is not used to share behaviour.
- **No port without a second implementation.** An interface is added only where there are at least two implementations or a test fake is needed. Every port in section 13.3 that ships in the first release has a cloud and a local implementation from the first milestone, so none is speculative. `SandboxProvider` is the exception: it is written down now so the slot is agreed, and it is added to the code only if the feature is built.
- **Constructor injection only.** No global singletons and no service locator; a use case receives its ports as arguments. This is what makes core testable without AWS, Supabase or Temporal.
- **Decisions are written down.** A change to a port, to the document schema or to these rules needs an architecture decision record in `docs/adr/`.

## 14. Repository, stack and licence

### 14.1 Monorepo layout

The layout follows the layers in section 13.1.

```text
invook/
├─ apps/                     Composition roots and user interfaces
│  ├─ api/                   REST, MCP and SSE service (Hono, container)
│  ├─ worker/                Temporal worker service: runs workflows and job steps (same image as api)
│  ├─ web/                   Dashboard, sign-in, consent and preview page (Vite, React)
│  ├─ preview-host/          Sandbox-origin page that loads the runtime and player
│  ├─ site/                  Marketing site and docs (Next.js, static export)
│  └─ cli/                   `invook` CLI and stdio MCP server
├─ packages/
│  │                         Domain and engine: no cloud SDKs
│  ├─ schema/                Project document types, Zod schemas, document migrations
│  ├─ ops/                   Operation reducer, inverses, validation (pure functions)
│  ├─ timeline/              resolve(): document to render graph; timing and transform maths
│  ├─ runtime/               Stage, seek(frame), scene mounting, clock shims
│  ├─ player/                Preview driver: playback, Web Audio, live patches
│  ├─ renderer/              Render driver: Chromium, capture, frame server, FfmpegRunner, planner
│  ├─ audio-plan/            Render graph to audio sources and gain envelopes
│  ├─ scene-kit/             Animation helpers for scenes; scene library adapters and manifest
│  ├─ scene-lint/            Static checks for scene files
│  ├─ subtitles/             Cue segmentation, styles, SRT and VTT
│  │                         Application
│  ├─ ports/                 Interfaces only: BlobStore, repositories, TokenVerifier, WorkflowEngine,
│  │                         RenderBackend, MediaFunctions, TranscriptionProvider, RealtimeBus
│  ├─ core/                  Use cases and job steps; imports domain packages and ports only
│  ├─ contract/              Operation registry that generates MCP, REST and CLI
│  ├─ adapters/              One package per external system
│  │  ├─ storage-s3/         Amazon S3 and MinIO
│  │  ├─ db-postgres/        Drizzle schema with row-level security policies; repositories
│  │  ├─ auth-supabase/      Token verification and user lookup against Supabase Auth
│  │  ├─ workflow-temporal/  Temporal client, workflow functions, activity registration
│  │  ├─ render-lambda/      Invokes the render function
│  │  ├─ render-local/       Runs the renderer image under Docker
│  │  ├─ media-lambda/       Invokes the ingest and fetch functions
│  │  ├─ media-local/        Runs ingest and fetch as local processes
│  │  ├─ transcribe-aws/     Amazon Transcribe
│  │  └─ realtime-pg-notify/ Postgres LISTEN/NOTIFY
│  ├─ testing/               Contract test suites for every port; in-memory fakes
│  ├─ sdk/                   Typed client for the REST API
│  ├─ ui/                    Shared React components
│  └─ config/                Shared TypeScript, lint and dependency rules
├─ functions/                Lambda entry points; thin wrappers around packages
│  ├─ ingest/                ffprobe, proxies, thumbnails, waveforms
│  ├─ fetch/                 URL import with SSRF protection
│  └─ render/                Handlers: chunk, audio, assemble, still; Dockerfile
├─ third_party/
│  └─ ffmpeg/                Dockerfile and build script for the ffmpeg image; no binaries (section 15.9)
├─ supabase/
│  ├─ config.toml            Local stack and auth settings
│  ├─ migrations/            SQL: tables, policies, roles, access token hook
│  ├─ tests/                 pgTAP tests for row-level security
│  └─ seed.sql               Local development data
├─ infra/                    AWS CDK app
├─ scripts/                  setup:auth (Supabase), setup:temporal (namespace and key), secrets:set
├─ skills/                   Agent skills
├─ examples/                 Sample projects, scenes and prompts
├─ tests/golden/             Reference projects and expected frames for the engine
├─ docs/adr/                 Architecture decision records
├─ LICENSES/                 Licence texts (REUSE)
├─ .github/                  Issue forms, pull request template, workflows, CODEOWNERS, dependabot.yml
└─ LICENSE, NOTICE, README.md, CONTRIBUTING.md, CODE_OF_CONDUCT.md, SECURITY.md, GOVERNANCE.md,
   MAINTAINERS.md, SUPPORT.md, CHANGELOG.md, TRADEMARKS.md, REUSE.toml
```

Changes from draft v2: `packages/db` became `packages/adapters/db-postgres`; `workers/` became `functions/`, because "worker" now means the Temporal worker service in `apps/worker`; the transcription adapter moved under `packages/adapters/`; `ports`, `core`, `testing` and `third_party/ffmpeg` are new. Optional adapters added later (`render-fargate`, a Whisper transcription adapter, sandbox adapters from section 7.5) are new folders under `packages/adapters/` and change nothing else.

**Migrations and row-level security.** Tables and policies are defined once in TypeScript in `packages/adapters/db-postgres` with Drizzle (`pgTable.withRLS`, `pgPolicy`, and the Supabase roles from `drizzle-orm/supabase`). `drizzle-kit generate` produces SQL, a script writes it as a timestamped file in `supabase/migrations/`, and the Supabase CLI applies it. Hand-written SQL (the access token hook, grants, the schema that keeps tables off the Data API) lives in the same folder. pgTAP tests in `supabase/tests/` assert that one user cannot read or change another user's rows, and run in CI against the local stack.

### 14.2 Tech stack

| Layer | Choice |
| --- | --- |
| Language and tooling | TypeScript throughout, Node 22, pnpm workspaces, Turborepo |
| API | Hono, Zod, Drizzle ORM, `jose` for token verification, the official MCP TypeScript SDK |
| Background jobs | Temporal TypeScript SDK (`@temporalio/client`, `worker`, `workflow`, `activity`, `testing`), Temporal Cloud in production, the Temporal CLI's development server locally |
| Database and auth | Supabase Postgres and Supabase Auth (hosted), `supabase-js` in the web app for sign-in only, Supabase CLI for migrations and local development |
| Web app | React, Vite, TanStack Router and Query, Tailwind CSS, shadcn/ui |
| Marketing site | Next.js App Router with static export, MDX for docs |
| Engine | Invook's own runtime, player and renderer; `chrome-headless-shell`; ffmpeg; the Web Animations API and Web Audio; Puppeteer-core or a thin DevTools protocol client |
| Infrastructure | AWS CDK v2 in TypeScript; `tcld` for Temporal Cloud setup |
| Testing | Vitest for units, port contract suites, Temporal's test server for workflows, Playwright for the web app, golden-frame and seek-order tests for the engine, pgTAP for policies, an MCP conformance suite run against real clients where possible |
| Project hygiene | dependency-cruiser for layer rules, the REUSE tool for licence headers, GitHub dependency review and OSS Review Toolkit for third-party licences, CodeQL, OpenSSF Scorecard (section 15) |
| Releases | Changesets, npm trusted publishing for the CLI and packages, container images with attestations on a public registry |

The web app is a static single-page app, not a Next.js server, because everything in it is behind sign-in and renders on the client, and static files need no server on AWS. Next.js is used where it helps: the public marketing site and docs.

### 14.3 Licence: Apache-2.0

Decided. Apache-2.0 carries an explicit patent grant, which matters for video software, and places no conditions on people who self-host or build on Invook. Section 15 covers how the licence is applied in practice: headers, sign-off, notices and third-party checks.

Third-party terms that need attention:

- **Animation libraries**: only OSI-licensed libraries are vendored. GSAP is excluded.
- **ffmpeg**: a build with libx264 is GPL. Invook calls ffmpeg as a separate program and builds it separately (section 15.9), so Invook's own code stays Apache-2.0. See open question 5 in section 18.2.
- **Chromium**: the plan downloads `chrome-headless-shell` from Chrome for Testing when the image is built. Whether prebuilt public images may redistribute that binary needs a licence check before Phase 2; a distribution-packaged Chromium headless shell is the fallback (unverified).
- **Fonts**: bundled fonts must be under the SIL Open Font License or equivalent.
- **Temporal**: the SDK that Invook depends on is MIT. Temporal Cloud is a hosted service, not shipped code, and a self-hoster can replace it with the MIT-licensed Temporal server (section 9.6).

## 15. Open-source project

This section lists what the repository contains on the day it becomes public, and the rules contributors and maintainers follow. Each choice names one option. Guidance was checked against the current versions of the standards named in section 15.10.

### 15.1 Files in the repository from day one

| File | Content |
| --- | --- |
| `LICENSE` and `LICENSES/Apache-2.0.txt` | The Apache-2.0 text. The `LICENSES/` folder is what the REUSE specification expects; `LICENSE` at the root is what GitHub and package registries read |
| `NOTICE` | Invook's copyright line, the attributions Apache-2.0 requires to be carried forward, and a statement that container images also contain separately licensed programs (ffmpeg, Chromium, fonts) with pointers to their licences |
| `README.md` | What Invook is, a quick start, how to deploy, how to get help, links to every file in this table |
| `CONTRIBUTING.md` | How to set up the repository, the pull request process, the sign-off rule, coding and test expectations, and the engineering principles from section 13 |
| `CODE_OF_CONDUCT.md` | Contributor Covenant 3.0, with a private contact address for reports |
| `SECURITY.md` | Supported versions, how to report a vulnerability privately, and what the reporter can expect (section 15.5) |
| `GOVERNANCE.md` and `MAINTAINERS.md` | How decisions are made and who makes them (section 15.4) |
| `.github/CODEOWNERS` | Which maintainers review which paths |
| `SUPPORT.md` | Where to ask questions (GitHub Discussions) and what belongs in an issue |
| `CHANGELOG.md` | Human-readable history in the Keep a Changelog format |
| `TRADEMARKS.md` | How the Invook name and logo may be used, which the licence does not cover |
| `REUSE.toml` | Licence information for files that cannot carry a header (images, JSON fixtures, golden frames) |
| `.github/ISSUE_TEMPLATE/` | Forms for a bug, a rendering bug (asks for a project export, the frame number, and preview versus render), a feature request and a documentation problem. Blank issues are off; `config.yml` links to Discussions and to private security reporting |
| `.github/PULL_REQUEST_TEMPLATE.md` | What changed and why, how it was tested, whether rendered output changes, whether a changeset is included, sign-off reminder |
| `.github/dependabot.yml` | Weekly updates for npm packages, GitHub Actions and container base images |
| `docs/adr/` | Architecture decision records, starting with the decisions in section 18.1 |

No telemetry is collected by default, and the README says so.

### 15.2 Licence headers

Every source file starts with two comment lines, following the REUSE specification, version 3.3:

```ts
// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0
```

- Code, scenes and examples are Apache-2.0. Documentation text is CC-BY-4.0. Bundled fonts keep their own licence (SIL Open Font License).
- Files that cannot hold a comment are covered in `REUSE.toml`.
- `reuse lint` runs in CI and fails when any file lacks licence information.

The short SPDX form is used instead of the long Apache header because tools read it reliably and it is two lines.

### 15.3 Contributions: DCO, not a CLA

| | Developer Certificate of Origin 1.1 (**chosen**) | Contributor licence agreement |
| --- | --- | --- |
| What the contributor does | Adds `Signed-off-by` to each commit (`git commit -s`) | Signs a legal document once, often through a bot; employers may need to sign too |
| What it gives the project | A statement that the contributor has the right to submit the work under the project's licence | The same, plus usually the right for one company to relicense the code |
| Friction | Low | Higher; some contributors and employers refuse |
| Patent grant | Already in Apache-2.0, section 3 | Often repeated in the agreement |

**Recommendation: DCO.** Contributions come in under the same licence the project goes out under. A CLA's main extra is the power to relicense, which a project that promises to stay open source does not need, and `GOVERNANCE.md` states that the licence will not change without the agreement of contributors. A DCO check blocks any pull request with an unsigned commit.

### 15.4 Governance and maintainers

**Recommendation: maintainer-led governance, written down from the start.**

- **Roles.** Contributor (anyone with a merged change), reviewer (may approve changes in named areas), maintainer (may merge, release and vote). `MAINTAINERS.md` lists who holds each role and who has access to release credentials and security reports.
- **Decisions.** Lazy consensus on pull requests and ADRs: a proposal passes if no maintainer objects within a stated period. A disagreement is settled by a majority of maintainers.
- **Becoming a maintainer.** Sustained, reviewed contributions and a nomination by an existing maintainer, approved by majority.
- **Changes that need an ADR.** Ports, the project document schema, the scene authoring API, the public tool contract, security controls, and these governance rules.
- **Review.** Every change is reviewed by someone other than its author before merging, and the main branch is protected.
- **Later.** If several organisations become regular contributors, move the project to a neutral foundation.

### 15.5 Security policy and disclosure

- **Reporting channel.** GitHub private vulnerability reporting is switched on for the repository; `SECURITY.md` points to it and gives a fallback email address. Security problems are never reported in public issues.
- **Response.** Acknowledge a report within 3 working days and give a first assessment within 10. The OpenSSF Best Practices badge requires a first response within 14 days.
- **Disclosure.** Coordinated disclosure: fix in private through a GitHub security advisory, request a CVE, release the fix, then publish the advisory. The embargo is at most 90 days from the report. Reporters are credited unless they ask not to be.
- **Supported versions.** The latest minor release receives security fixes; `SECURITY.md` says so.
- **Scope called out.** Escape from the preview or render sandbox, access to another user's project, authentication and token handling, and server-side request forgery through URL imports.
- **Published record.** Fixed vulnerabilities are listed in release notes and as GitHub advisories.

### 15.6 Versioning, changelog and releases

- **Semantic Versioning 2.0.0, one version for the whole platform.** All packages, images and the CLI share a version number, managed by Changesets in fixed mode. A self-hoster deploys "Invook 0.8.0", not a matrix of package versions.
- **What counts as the public API.** The MCP tools, REST `/v1` and CLI commands (one contract); the project document schema; the scene authoring API; the exports of published npm packages; and the deployment configuration file. A breaking change to any of these raises the major version.
- **Before 1.0.** Versions are 0.y.z and minor releases may break things, as SemVer allows. 1.0 is declared when the tool contract and the scene API are stable.
- **Rendered output.** A change that alters rendered pixels or audio for an existing project is listed under its own heading in the release notes, even when the API is unchanged.
- **Changelog.** Each pull request that affects users adds a changeset file. Changesets builds the release notes; `CHANGELOG.md` follows Keep a Changelog headings (Added, Changed, Deprecated, Removed, Fixed, Security). GitHub Releases carry the same notes plus upgrade steps.
- **Releases are built only in CI, from a tag.** npm packages are published through npm trusted publishing (OpenID Connect from GitHub Actions), which needs no long-lived token and adds provenance automatically. Container images are published with GitHub artifact attestations and a software bill of materials. No maintainer publishes from a laptop.

### 15.7 CI checks

Every pull request must pass these before it can be merged:

| Group | Checks |
| --- | --- |
| Code | Lint and formatting; type check; unit tests; build of every package and app; `cdk synth` |
| Engine | Golden-frame tests and the seek-order test |
| Platform | Port contract tests against local adapters; workflow tests on the Temporal test server; pgTAP tests for row-level security; Playwright tests for the web app |
| Architecture | Dependency rules from section 13.5 |
| Licensing | `reuse lint`; DCO sign-off; dependency licence policy (section 15.8) |
| Security | CodeQL static analysis; secret scanning with push protection; dependency review for known vulnerabilities; container image scan on images that changed |
| Changes | A changeset is present when user-facing behaviour changes |

The OpenSSF Scorecard action runs weekly and on pushes to the main branch and publishes its result.

Workflow hardening, which Scorecard and the OSPS Baseline both check:

- Third-party actions are pinned to a full commit SHA.
- The default token permission is read-only; each job asks for what it needs.
- Workflows triggered by pull requests from forks get no secrets and never check out untrusted code in a privileged context.
- The main branch cannot be pushed to directly or deleted, and requires passing checks and one approving review.
- Maintainers use two-factor authentication.

### 15.8 Third-party licences

**Policy.** A dependency may be added only if its licence is on the allowlist.

| | Licences |
| --- | --- |
| Allowed | Apache-2.0, MIT, BSD-2-Clause, BSD-3-Clause, ISC, 0BSD, CC0-1.0, Unlicense, MPL-2.0 (used unmodified), SIL OFL-1.1 for fonts, CC-BY-4.0 for documentation and data |
| Not allowed in Invook's code or anything it links | GPL, AGPL, LGPL, SSPL, Business Source License, "source available" and custom licences (which excludes GSAP), and packages with no licence |
| Allowed only as a separate program | GPL ffmpeg (section 15.9); Chromium |

**Tools: one gate and one audit.**

- **Gate on every pull request: GitHub dependency review** with the allowlist above. It fails a pull request that adds a dependency with another licence or a known vulnerability.
- **Audit on every release: OSS Review Toolkit (ORT).** It scans the full dependency tree, including transitive packages and container contents, and generates the third-party notices file shipped with each release.
- Libraries vendored for scenes (the scene library allowlist) are listed in a manifest with name, version, source URL and licence, and the same policy check reads that manifest.

### 15.9 Keeping the GPL ffmpeg build separate

Output in H.264 needs the x264 encoder, and ffmpeg built with x264 is GPL. Invook stays Apache-2.0 by treating ffmpeg as a separate program at every level:

| Rule | How it is kept |
| --- | --- |
| Never linked | Invook starts `ffmpeg` and `ffprobe` as separate processes through one interface, `FfmpegRunner`. No libav bindings and no WebAssembly ffmpeg are used in Invook's code |
| Never in the source repository or npm packages | The repository holds no ffmpeg binary. npm packages that bundle one (for example `ffmpeg-static`) are on the deny list. The CLI and the published packages contain no ffmpeg |
| Built in its own place | `third_party/ffmpeg/` holds a Dockerfile and build script that compile ffmpeg from a pinned, checksummed source tarball into its own image. The flags are `--enable-gpl --enable-libx264 --enable-libvpx` (libvpx is BSD-licensed and reads transparent WebM). `--enable-nonfree` is never used, because it produces a binary that may not be distributed; AAC audio uses ffmpeg's built-in encoder |
| Only copied into images | The render and ingest images copy the two binaries from that image, together with the GPL text. Each image is labelled `Apache-2.0 AND GPL-2.0-or-later` |
| Source is provided | Every image release publishes the exact ffmpeg and x264 source tarballs and the build script as release assets, and the image's licence file says where they are |
| Explained | `NOTICE` and the README state that the images aggregate Invook (Apache-2.0) with separately licensed programs |
| Replaceable | A build argument produces an LGPL-only ffmpeg without x264 for VP9 and Opus output (open question 5 in section 18.2). Self-hosters who want no GPL binary build with it |

Two notes. This arrangement relies on the common reading that running a GPL program as a separate process, and shipping it beside other software in one image, does not extend the GPL to that other software; a lawyer should confirm it before the first public image, along with the Chromium redistribution question in section 14.3. And H.264 is covered by patents in some countries regardless of software licence; whether that matters for a given deployment is the deployer's call.

### 15.10 Standards followed

| Standard | Target | When |
| --- | --- | --- |
| OpenSSF OSPS Baseline, version 2026-08-28 | Level 1: two-factor authentication, protected main branch, safe CI on untrusted input, no secrets or generated binaries in the repository, a licence file, public change history, a dependency list, a contribution guide, a defect reporting guide, security contacts | Day one |
| | Level 2: signed or attested releases with a change log, sign-off on every commit, automated tests and status checks before merge, a documented disclosure policy with a response time, a design document and a security assessment | By 1.0 |
| OpenSSF Best Practices badge | "Passing" level | By the first public release |
| OpenSSF Scorecard | Published score from the Scorecard action; no failing result on Branch-Protection, Code-Review, Dangerous-Workflow, Token-Permissions, Pinned-Dependencies, Security-Policy, License, Binary-Artifacts, SAST, Dependency-Update-Tool or Vulnerabilities | Day one |
| REUSE specification 3.3 | `reuse lint` passes | Day one |
| SPDX licence identifiers | In every file header and package manifest | Day one |
| Semantic Versioning 2.0.0 and Keep a Changelog 1.1.0 | Section 15.6 | Day one |
| Contributor Covenant 3.0 | `CODE_OF_CONDUCT.md` | Day one |
| Developer Certificate of Origin 1.1 | Enforced on pull requests | Day one |
| Build provenance (SLSA) | npm provenance through trusted publishing; GitHub artifact attestations on images | First release |

The golden-frame fixtures are the one place where binary files are committed. They are images, not executables, so they do not conflict with the Baseline's rule against generated executables, and `REUSE.toml` records their licence.

## 16. Roadmap

Milestones are ordered by dependency and each has an exit test. No calendar dates are given.

**What building the engine adds.** In draft v1 the engine was a dependency and the platform was most of the work. Now four of the six MVP milestones contain engine work, and the engine is the main source of schedule and quality risk. Two tracks run side by side: the engine (runtime, player, renderer) and the platform (API, auth, MCP, CLI, dashboard, CDK). They meet at Milestone 4. A small team should put its strongest browser and media engineer on the engine track from the first day.

| Milestone | Engine track | Platform track | Done when |
| --- | --- | --- | --- |
| 0. Spike | A throwaway runtime that seeks DOM, CSS, Web Animations and canvas content; begin-frame capture; one video clip through the ffmpeg frame server; a two-chunk render stitched with stream copy; the same on Lambda arm64 in ap-south-1; one transparent PNG frame composited over a scene | OAuth from Claude, ChatGPT, Cursor, Claude Code and Codex against a stub MCP server backed by Supabase Auth; `LISTEN/NOTIFY` through the session pooler; the access token hook; a Temporal Cloud namespace in ap-south-1 reached from a Fargate task in the default VPC; the two-chunk render driven by a Temporal workflow that invokes Lambda, with a cancel | Identical frames from two seek orders; no visible or measured seam at the chunk boundary; frame-exact video against a reference; frames per second and cost per minute measured; Temporal actions per render counted; a cancelled render stops its Lambda work; each target agent calls an authenticated tool, or the auth fallback in section 5.2 is chosen |
| 1. Engine core, graphics only | `@invook/timeline`, `@invook/runtime` with clock shims and scene mounting, `@invook/scene-kit`, `@invook/scene-lint`, local renderer in Docker, still frames, golden-frame harness | | A project of image, text, shape and scene clips renders locally to a silent MP4, and the golden and seek-order tests pass in CI |
| 2. Platform core loop (parallel with 1) | | Repository set up to section 15 (community files, licence headers, CI checks, dependency rules); `ports`, `core` and the local adapters with contract tests; schema and operations; database, policies and migrations; API with Supabase tokens, grants and API keys; MCP endpoint and CLI with pairing login; projects, assets, upload; the worker app, with ingest and URL import as workflows on the Temporal development server; `edit_timeline`, scene tools, `render_frames` on the local renderer | An agent builds a 30-second graphics-only video from a prompt in local development, checking its own frames |
| 3. Media in the engine | Video clips in preview (proxies, drift correction) and render (frame server); **image-sequence clips and video with alpha**: stacked-alpha proxies and their shader in preview, frame-exact reads of original frames in render; `@invook/audio-plan`; Web Audio preview; ffmpeg mixdown; the subtitle layer for agent-supplied cues; sync tests with test patterns and tones | Proxy and audio extraction settings in ingest; archive upload of frame sequences in the CLI, the stdio server and the upload page; sequence ingest | An uploaded clip with music and titles previews in sync and renders locally with audio within one frame of the picture. The worked example in section 2.3 (Blender PNG frames with transparency over a code scene, with voiceover and captions) previews and renders locally, and a golden test confirms that every sequence frame lands on the right timeline frame |
| 4. Live preview | `@invook/player`, patch reconcile by clip ID | Preview host and sandbox origin, SSE patches with resume, activity feed, share links | A user watches edits appear within a second of the agent's call, and playback continues through an edit |
| 5. Cloud render and dashboard (MVP release) | Render planner, Lambda container image, chunk, audio and assemble handlers, the `renderVideo` workflow with retries, cancellation and progress rows | CDK stacks in ap-south-1 with the API and worker services; Supabase and Temporal Cloud setup scripts; the Lambda adapters; dashboard with connect panel, library and renders; stdio MCP, skill, docs, marketing site; first public release under the rules in section 15 | A new user deploys to their AWS account with a Supabase project and a Temporal Cloud namespace, connects an agent from the dashboard, uploads a clip, edits it, previews it live and downloads a 1080p MP4. The section 2.3 example renders in the cloud |
| 6. Subtitles and editing depth | Transitions, speed, crop, keyframes; WebM output; draft renders; WebCodecs scrubbing in preview; EXR sequences converted at ingest | Transcription as a workflow, subtitle styles, burn-in and sidecar; transcript-based cuts; larger uploads through Fargate ingest; `invook dev`; MCP Apps inline preview; skill catalog; prebuilt images; optional CDK stack for self-hosted Temporal | An agent captions a talking-head clip and removes its pauses in one conversation |
| 7. Manual editing, teams and long form | Fargate render backend; child workflows for long videos; 4K | Browser timeline editing through the same operations; comments; workspaces and roles | A user fixes a caption or nudges a clip by hand while an agent keeps working; a 60-minute video renders |
| 8. Later | GPU backend if heavy 3D demand appears; WebGPU; HDR | Generative media providers, brand kits, templates, a built-in agent prompt box if wanted, other clouds; server-side script execution through `SandboxProvider` and, with it, external renderers such as Blender, if wanted; Temporal Serverless Workers once generally available | Decided after MVP feedback |

Milestone 0 is a real gate. If begin-frame capture, frame-exact video or stitching cannot be made to work at acceptable speed on Lambda, the plan changes before the platform is built on top of it: the first fallbacks are the screenshot capture path, x86 instead of arm64, and Fargate instead of Lambda.

## 17. Key risks

| Risk | Effect | Mitigation |
| --- | --- | --- |
| The engine is larger and harder than expected | The MVP slips; quality problems in video, sync or stitching | Milestone 0 spike on the hardest parts (section 6.9); graphics-only engine first, media second; golden-frame tests from the first milestone; MVP limits on duration, resolution and formats; prior art is open to read |
| Preview and render differ | Users stop trusting the preview | One runtime in both; pinned Chromium; bundled fonts; proxies made at the source frame rate; `render_frames` always shows render pixels; the WebGL difference is documented |
| Render is slow or costly on Lambda | Renders take long; credits drain faster | Measure in Milestone 0; tune the render function's memory and the number of pages per invocation; chunk parallelism; draft preset; reserved concurrency and budgets |
| Experimental Chromium interfaces change | Capture breaks on a Chromium upgrade | Pin the browser; capture behind one interface with a second implementation; golden tests gate every upgrade |
| Agent-written code breaks determinism | Flicker or different frames across chunks | Clock shims, lint, the seek-order test, and clear error messages that name the scene |
| Agent-written code escapes its sandbox | Data exposure, cross-tenant impact | Section 7 controls; no server-side script execution; WebGL setting; security review before any public multi-tenant launch |
| Supabase's OAuth server lags the MCP specification | Some clients cannot connect, or connect with weaker token binding | Milestone 0 tests real clients; per-client grants and fixed audience; API keys and the CLI as escape routes; the thin authorization server fallback |
| Dependence on two vendors outside AWS (Supabase and Temporal Cloud) | A "self-host first" project needs two hosted services by default. A Supabase outage stops sign-in and all edits; a Temporal Cloud outage pauses renders, ingest and imports; two bills outside AWS credits; Free Supabase projects pause | Both sit behind interfaces with a self-hosted alternative (sections 9.6 and 12.4). Supabase: Pro plan for real use; daily backups plus a scheduled `pg_dump` to S3; the API caches signing keys. Temporal: jobs wait as `pending` rows and start when the connection returns; editing and preview do not depend on it |
| Temporal API key expires or leaks | The worker cannot connect and every job stops; or someone else can start and cancel jobs | Key belongs to a service account limited to one namespace; 90-day lifetime with Temporal's expiry emails; an alarm on authentication failures; rotation is one script |
| Workflow code changes break running jobs | A deploy during a render fails or corrupts that render | Workflow functions contain only ordering; workflow tests replay recorded histories in CI; renders are short; the SDK's patching API for incompatible changes |
| Temporal action counts are estimates | The Temporal bill is higher than the $2.50 a month expected | Measured in Milestone 0; progress and logs go to Postgres, not through Temporal; heartbeats kept to about one per chunk; usage checked in the first weeks |
| A long synchronous Lambda call drops | A chunk is rendered twice | TCP keep-alive; chunks kept to a few minutes; each chunk writes to a fixed S3 key and the retry checks for it first |
| Transparent media looks different from the source tool | Blender overlays show fringes or shifted colours | Golden tests with known alpha frames; straight-alpha and sRGB rules documented for users; `render_frames` shows the composite before a full render |
| Image sequences are large | Slow uploads, storage growth, long ingest | One archive with parallel parts; limits of 3,600 frames or 8 GB per sequence; lifecycle rules; the upload archive is deleted after ingest |
| The interfaces add indirection | More packages and more code to read than a direct implementation | A port exists only where two implementations exist; dependency rules checked by a tool, not by review; contract tests shared between adapters |
| Database reachable from the internet | Larger attack surface than a private database | TLS with verification, dedicated role, row-level security on every table, schema kept off the Data API, secret in Secrets Manager; PrivateLink if the plan is ever upgraded |
| Agents make poor videos | The product looks bad regardless of the platform | `render_frames`, lint feedback in tool results, a strong authoring guide and skills, good defaults and templates |
| MCP clients behave differently | Connection failures for some agents | Spike against real clients; API keys and the CLI as escape routes; a tested per-agent snippet registry |
| Lambda limits | Long or heavy projects fail to render | Phase 1 limits with clear errors; chunk sizing; Fargate backend in Phase 3; concurrency quota check at deploy |
| Spend on credits | Credits drain unnoticed | Budget alerts, reserved concurrency, per-user limits, lifecycle rules, cost shown per render |
| Default VPC constraints | Public subnets only; some accounts lack a default VPC | Design needs no NAT or private subnets; deploy checks for the VPC; tight security groups |
| Third-party licence terms | A dependency undermines the "fully open source" claim | No GSAP; licence allowlist enforced on every pull request and audited on every release; GPL ffmpeg built and shipped as a separate program (section 15.9); Chromium redistribution checked |
| Open-source process is more than a small team keeps up | Unanswered issues and security reports; stale badges | Automate what can be automated (section 15.7); one channel for questions; a stated response time that the maintainers can meet |
| Media rights | Agents import images the user may not use | Record source URL and attribution on every import; show them in the asset view; state in the docs that the user is responsible for rights |
| Scope | "Everything a video editor has" is unbounded | The phase table in section 2.4 is the contract; features outside it wait |

## 18. Decisions recorded and open questions

### 18.1 Decided

| Decision | Source |
| --- | --- |
| **Engine: build our own.** Invook's own composition format, browser player and cloud renderer on open building blocks (headless Chromium frame capture, ffmpeg, WebCodecs where useful). No dependency on HyperFrames, Remotion or another video framework | User, 23 November 2026 |
| Animation stays fully open source. No GSAP dependency; scenes use CSS, the Web Animations API, Invook's scene kit and OSI-licensed libraries | User, 23 November 2026 |
| **Hosting model: self-host first, multi-user, no billing.** Limits are set in configuration | User, 23 November 2026 |
| **Licence: Apache-2.0** | User, 23 November 2026 |
| **Region: ap-south-1 (Mumbai)**, default CloudFront domains, custom domain optional | User, 23 November 2026 |
| **Supabase for the database and for authentication; Amazon S3 for file storage** (video, assets, renders). Supabase Storage is not used and RDS is dropped | User, 23 November 2026 |
| **Hosted Supabase** (Supabase cloud, Mumbai region), not self-hosted Supabase. The data layer stays portable | User, 23 November 2026 |
| **Workflow engine: Temporal Cloud**, replacing Step Functions. Workflows and activities are written in TypeScript; chunk rendering stays on Lambda, invoked from activities | User, 23 November 2026 |
| **The first release has a view-only timeline** with play and scrub. All edits go through the agent. Hand editing in the browser comes later (Milestone 7) | User, 23 November 2026 |
| **Hosted sandboxes: neither Blaxel nor boat.dev is adopted.** The preview stays in the browser and rendering stays in the self-hoster's AWS account | User, 23 November 2026 |
| **Use case confirmed: frames made outside Invook** (for example in Blender) are combined with code-driven scenes, audio and captions and rendered in the cloud. Invook does not run Blender itself in the first release | User, 23 November 2026 |
| The codebase follows SOLID, and the project follows established open-source practice (sections 13 and 15) | User requirement, 23 November 2026 |
| The worker service is a separate Fargate service from the API, built from the same image | This plan, section 9.4 |
| Ingest, URL import and transcription also run on Temporal; SQS is removed | This plan, section 9.5 |
| Temporal Cloud authentication uses an API key from a namespace-scoped service account, not mTLS | This plan, section 9.4 |
| Contributions use the DCO, not a CLA; governance is maintainer-led | This plan, sections 15.3 and 15.4 |
| Image sequences are uploaded as one archive; transparent media previews through a stacked-alpha H.264 proxy | This plan, sections 5.4 and 6.5 |
| Live preview sync uses Invook's own SSE channel, not Supabase Realtime | This plan, section 8.1 |
| Rendering runs on CPU; no GPU is required | This plan, section 9.7 |
| The dashboard shows how to connect an external agent (MCP or CLI) and the videos it makes. There is no built-in agent prompt box. A connect-your-agent panel sits where the reference has its prompt area. A built-in prompt box is only a possible later phase | User, 23 November 2026 |
| The agent connection (MCP server and CLI) is phase one | User requirement |
| Deploy with AWS CDK into the account's default VPC; create no networking | User requirement |
| The marketing site is built with Next.js | User requirement |
| The whole project is open source | User requirement |

### 18.2 Open questions

Each question lists the assumption this plan uses until the user answers.

1. **What limits should the MVP have?** *Default: 1080p output at up to 60 fps, up to 10 minutes per video, uploads up to 2 GB or 60 minutes, image sequences up to 3,600 frames or 8 GB, Lambda only.* Longer or 4K output pulls the Fargate backend forward.
2. **Which transcription default?** *Default: Amazon Transcribe behind a provider interface, with a self-hosted Whisper adapter later.* If no managed AI service is acceptable, Whisper moves into Milestone 6 and needs GPU capacity for long audio.
3. **Should Invook generate media itself (images, video, voice, music) through third-party models?** *Default: no. Agents bring or import media; provider plugins using the user's own keys come after the MVP.*
4. **Are teams needed early?** *Default: one personal workspace per user, with a workspace ID on every record so teams can be added without a migration.*
5. **Output codec and ffmpeg build.** H.264 in MP4 is what every platform accepts, but the x264 encoder makes the bundled ffmpeg a GPL build. *Default: ship a GPL ffmpeg build as a separate program with its notice and source offer, and output MP4 with H.264 and AAC; add royalty-free WebM (VP9, Opus) in Milestone 6.* The alternative is an LGPL-only ffmpeg and WebM as the only output, which keeps every shipped binary permissive but produces files some platforms and devices handle poorly.
6. **Which Supabase plan?** It is billed outside AWS credits. *Default: Pro ($25 a month) for the shared deployment, because Free projects pause after a week without activity; Free for trials.*
7. **Which sign-in methods?** *Default: Google and GitHub sign-in plus email and password.* Email sign-in needs an SMTP provider configured in Supabase; without one, only Google and GitHub are offered.
8. **Should agents be able to run Python or Node scripts on Invook's side in the first release?** *Default: no.* Agents run scripts in their own environment and upload the result; external renderers such as Blender run outside Invook. If the answer becomes yes, the `SandboxProvider` interface in section 7.5 is where it plugs in, with an adapter inside the self-hoster's AWS account as the default and hosted services as optional adapters.

## 19. References

All accessed 23 November 2026.

Engine building blocks and prior art:

- Chrome for Testing downloads, including `chrome-headless-shell` for linux-arm64: https://googlechromelabs.github.io/chrome-for-testing/
- Chrome DevTools Protocol, `HeadlessExperimental.beginFrame`: https://chromedevtools.github.io/devtools-protocol/tot/HeadlessExperimental/
- Chromium and SwiftShader, including the removal of automatic WebGL fallback: https://chromium.googlesource.com/chromium/src/+/refs/heads/main/docs/gpu/swiftshader.md, https://groups.google.com/a/chromium.org/g/blink-dev/c/yhFguWS_3pM
- Web Animations API: https://developer.mozilla.org/en-US/docs/Web/API/Web_Animations_API
- Mediabunny: https://mediabunny.dev/
- Anime.js: https://animejs.com/
- GSAP standard licence: https://gsap.com/community/standard-license/
- HyperFrames repository, determinism and frame sources (prior art): https://github.com/heygen-com/hyperframes, https://hyperframes.heygen.com/concepts/determinism, https://hyperframes.heygen.com/guides/frame-sources
- Remotion licence (prior art, rejected): https://raw.githubusercontent.com/remotion-dev/remotion/main/LICENSE.md
- Revideo and Motion Canvas (prior art, rejected): https://github.com/midrender/revideo, https://github.com/motion-canvas/motion-canvas

Transparent media and image sequences:

- Transparent video in browsers: Chrome's WebM alpha support, https://developer.chrome.com/blog/alpha-transparency-in-chrome-video; the WebKit fix for VP9 alpha, merged 11 November 2026, https://github.com/WebKit/WebKit/pull/64837
- ffmpeg alpha decoding: libvpx decoder, https://www.ffmpeg.org/doxygen/trunk/libvpxdec_8c_source.html; HEVC alpha layer, https://ffmpeg.org/pipermail/ffmpeg-cvslog/2025-February/147203.html; OpenEXR decoder, https://ffmpeg.org/doxygen/8.0/exr_8c.html
- Blender image formats and how colour management is applied on output: https://docs.blender.org/manual/en/latest/files/media/image_formats.html

Hosted sandboxes considered:

- Blaxel regions and pricing: https://docs.blaxel.ai/Infrastructure/Regions, https://blaxel.ai/pricing
- boat.dev pricing, regions and firewall guidance: https://docs.boat.dev/pricing, https://docs.boat.dev/compliance, https://docs.boat.dev/hosting/firewall
- Amazon Bedrock AgentCore Code Interpreter: https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/code-interpreter-tool.html

Temporal:

- Temporal Cloud pricing, actions and limits: https://temporal.io/pricing, https://docs.temporal.io/cloud/pricing, https://docs.temporal.io/cloud/actions, https://docs.temporal.io/cloud/limits
- Temporal Cloud regions (including `aws-ap-south-1`) and AWS PrivateLink: https://docs.temporal.io/cloud/regions, https://docs.temporal.io/cloud/connectivity/aws-connectivity
- API keys, service accounts and the `tcld` CLI: https://docs.temporal.io/cloud/api-keys, https://docs.temporal.io/cloud/service-accounts, https://docs.temporal.io/cloud/tcld
- Temporal Cloud on AWS Marketplace: https://aws.amazon.com/marketplace/pp/prodview-xx2x66m6fp2lo
- Licences of the server and the TypeScript SDK (MIT): https://github.com/temporalio/temporal/blob/main/LICENSE, https://github.com/temporalio/sdk-typescript
- TypeScript SDK: cancellation, timeouts and testing: https://docs.temporal.io/develop/typescript/cancellation, https://docs.temporal.io/develop/typescript/failure-detection, https://docs.temporal.io/develop/typescript/testing-suite
- Development server (`temporal server start-dev`): https://docs.temporal.io/cli/server
- Self-hosting: deployment, persistence, defaults and security: https://docs.temporal.io/self-hosted-guide/deployment, https://docs.temporal.io/temporal-service/persistence, https://docs.temporal.io/self-hosted-guide/defaults, https://docs.temporal.io/self-hosted-guide/security
- Serverless Workers (Public Preview): https://docs.temporal.io/serverless-workers
- Payload codecs and encryption: https://docs.temporal.io/production-deployment/data-encryption

Open-source practice:

- OpenSSF OSPS Baseline, version 2026-08-28: https://baseline.openssf.org/versions/2026-08-28
- OpenSSF Best Practices badge criteria: https://www.bestpractices.dev/en/criteria/0
- OpenSSF Scorecard checks: https://github.com/ossf/scorecard/blob/main/docs/checks.md
- REUSE specification 3.3: https://reuse.software/spec-3.3/
- Contributor Covenant 3.0: https://www.contributor-covenant.org/version/3/0/code_of_conduct/
- Developer Certificate of Origin 1.1: https://developercertificate.org/
- Semantic Versioning 2.0.0 and Keep a Changelog 1.1.0: https://semver.org/, https://keepachangelog.com/en/1.1.0/
- Changesets: https://github.com/changesets/changesets
- npm trusted publishing: https://docs.npmjs.com/trusted-publishers
- GitHub: private vulnerability reporting, artifact attestations, dependency review, Actions hardening: https://docs.github.com/en/code-security/security-advisories/working-with-repository-security-advisories/configuring-private-vulnerability-reporting-for-a-repository, https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations/using-artifact-attestations-to-establish-provenance-for-builds, https://docs.github.com/en/code-security/supply-chain-security/understanding-your-software-supply-chain/about-dependency-review, https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions
- OSS Review Toolkit: https://github.com/oss-review-toolkit/ort
- dependency-cruiser: https://github.com/sverweij/dependency-cruiser
- ffmpeg licence and legal considerations: https://www.ffmpeg.org/legal.html
- Apache License 2.0: https://www.apache.org/licenses/LICENSE-2.0

MCP:

- MCP specification 2026-07-28, transport and authorization: https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http, https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
- MCP Apps extension: https://modelcontextprotocol.io/extensions/apps/overview

Supabase:

- OAuth 2.1 server, getting started and flows: https://supabase.com/docs/guides/auth/oauth-server/getting-started, https://supabase.com/docs/guides/auth/oauth-server/oauth-flows
- MCP authentication with Supabase Auth: https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication
- Token security, row-level security and the access token hook: https://supabase.com/docs/guides/auth/oauth-server/token-security, https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook
- Supabase Auth open issues on resource indicators and Client ID Metadata Documents: https://github.com/supabase/auth/issues/2610, https://github.com/supabase/auth/pulls
- JWT signing keys and verification: https://supabase.com/docs/guides/auth/signing-keys, https://supabase.com/docs/guides/auth/jwts
- Auth email limits and custom SMTP: https://supabase.com/docs/guides/auth/rate-limits, https://supabase.com/docs/guides/auth/auth-smtp
- Regions, pricing and AWS Marketplace: https://supabase.com/docs/guides/platform/regions, https://supabase.com/pricing, https://supabase.com/docs/guides/platform/aws-marketplace
- Connecting to Postgres, pooler modes and IPv4: https://supabase.com/docs/guides/database/connecting-to-postgres
- Realtime limits, pricing and authorization: https://supabase.com/docs/guides/realtime/limits, https://supabase.com/docs/guides/realtime/pricing, https://supabase.com/docs/guides/realtime/authorization
- PrivateLink: https://supabase.com/docs/guides/platform/privatelink
- Drizzle row-level security and Supabase: https://orm.drizzle.team/docs/rls, https://orm.drizzle.team/docs/tutorials/drizzle-with-supabase

AWS:

- AWS price list API for ap-south-1 (Lambda, Fargate, S3, Transcribe, Elastic Load Balancing, VPC, CloudFront, RDS, and Step Functions for the comparison in section 9.2): https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/index.json
- Lambda quotas: https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html
- GPU functions on Lambda Managed Instances: https://docs.aws.amazon.com/lambda/latest/dg/lambda-managed-instances-gpu.html, https://aws.amazon.com/about-aws/whats-new/2026/11/aws-lambda-gpu-managed-instances/
- Lambda Invoke API, synchronous invocation and client timeouts: https://docs.aws.amazon.com/lambda/latest/api/API_Invoke.html
- AWS PrivateLink pricing: https://aws.amazon.com/privatelink/pricing/
- AWS-managed prefix lists and their weight: https://docs.aws.amazon.com/vpc/latest/userguide/working-with-aws-managed-prefix-lists.html
- CloudFront VPC origins prerequisites: https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html
- Amazon Transcribe supported languages: https://docs.aws.amazon.com/transcribe/latest/dg/supported-languages.html
