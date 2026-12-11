<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# Notes for coding agents

## Rules for all code

These apply to every change, in every package, tests included. Code written before them is brought in line as it is changed.

- **No fallbacks.** When something the code needs is missing or fails, stop with a clear error. Do not quietly use a default value, a second code path, or a lesser mode instead. Pass each dependency in explicitly rather than defaulting it when it is left out.
- **No timeouts.** Do not use `setTimeout`, `setInterval` or any other timer, and do not put time limits on work. Wait on events and promises instead.
- **IDs come from the `uuid` package:** `import { v4 as uuidv4 } from "uuid"`. Do not use `crypto.randomUUID()` or build IDs by hand.
- **SOLID.** Give each module and class one responsibility. Extend behaviour without editing its callers, and keep implementations swappable behind small interfaces. Pass dependencies in instead of creating them inside.
- **State in the web app lives in zustand stores.**

## Run the application in Docker

Always use Docker to run the application. Do not start it on the host with `pnpm dev`, `next dev`, `next start`, or by running the API directly.

- Start: `pnpm docker:up`. It builds the API and web images from `docker-compose.app.yml` and starts both containers in the background.
- Stop: `pnpm docker:down`.
- Web app: <http://127.0.0.1:5174>. API: <http://127.0.0.1:3000>. Both listen on loopback only.
- After changing code or `.env`, run `pnpm docker:up` again to rebuild the images and restart the containers.
- Logs: `docker compose -f docker-compose.app.yml logs -f api` (or `web`).
- Keys come from `.env` (see `.env.example`) when the containers start. Never copy `.env` into an image.
- The API image has its own ffmpeg, so the host does not need ffmpeg to run the app.
- The API keeps projects and uploads in memory, so stopping the containers forgets them.
- Sign-in: with `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in `.env`, people sign in with Google or an email through Supabase ([ADR 0048](docs/adr/0048-sign-in-with-google.md)); without them, with a local display name.

Checks are not the application. `pnpm test`, `pnpm typecheck`, `pnpm lint`, and the other check scripts still run on the host.

## Product shape

Invook is a talking-head editor ([ADR 0041](docs/adr/0041-talking-head-editor.md)). A creator uploads one or more takes, the server makes a tight rough cut in the background (silence, filler words, pauses, and retakes across takes) with the pieces in story order, and the editor opens on the finished cut ([ADR 0049](docs/adr/0049-tight-first-pass-in-story-order.md)), and they fix it on a timeline at `/edit?project=<id>` before exporting. The same editing tools reach AI agents through the MCP servers and the CLI ([ADR 0039](docs/adr/0039-agent-first-mcp-and-cli.md)). The tools live once in `packages/editor`. A new tool goes there, and the hosted MCP server (`apps/api/src/mcp.ts`), the CLI's servers (`apps/cli/src/stdio.ts`), `invook edit` and the web editor (through `POST /v1/projects/:projectId/edit/:tool`) all pick it up. The web editor's reads are in `apps/api/src/editor-routes.ts`; its cut model, preview player and browser export (WebCodecs and WebGL2, [ADR 0043](docs/adr/0043-export-on-the-device.md)) are in `apps/web/lib/`. Captions and zooms are items on generic layer tracks in the timeline, pinned to source time ([ADR 0045](docs/adr/0045-editable-layers.md), [ADR 0046](docs/adr/0046-tracks-and-items.md)); caption looks are presets in `CAPTION_PRESETS`. Text presets, motion code (run by `apps/web/lib/motion-runner.ts` in sandboxed workers) and templates (`packages/schema/src/templates.ts`) are in [ADR 0047](docs/adr/0047-text-motion-and-templates.md). Their maths is in `packages/schema/src/layer-math.ts`, shared by the tools and the browser; the browser draws captions with `apps/web/lib/caption-draw.ts` in both the preview and the export. Clip speed (with the pitch kept), image items (a 50/50, full screen or a box) and audio items, the first pinned to the finished video's time, are in [ADR 0051](docs/adr/0051-speed-pictures-and-sound.md).

Hosted Invook runs on AWS from the CDK app in `infra/`: the API as one Fargate task, takes in S3, and the web app as a static export on CloudFront at invook.ai, with Supabase for Postgres and sign-in ([ADR 0052](docs/adr/0052-host-on-aws.md)). The web app must stay static (no route handlers, server actions or per-request rendering); page headers go in `apps/web/page-headers.ts`, which CloudFront also reads. [docs/deploy.md](docs/deploy.md) has the deploy steps. The API logs JSON lines through the `Logger` each part is handed (`apps/api/src/log.ts`, requests in `apps/api/src/request-log.ts`), never `console`; on AWS they go to CloudWatch Logs (docs/deploy.md, Logs).

Hosted Invook sells three plans through Dodo Payments, measured in footage hours: the length of uploaded takes, counted once when an upload completes ([ADR 0050](docs/adr/0050-paid-plans-with-dodo-payments.md)). The plans are data in `packages/schema/src/plans.ts`, the limits are checked on the server in `packages/core/src/billing.ts`, and only `packages/adapters/billing-dodo` talks to Dodo. Without the `DODO_*` keys in `.env` the server sells nothing and limits nothing.
