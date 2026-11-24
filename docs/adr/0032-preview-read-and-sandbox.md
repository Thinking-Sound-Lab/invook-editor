<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0032: Preview read access and the composition sandbox

- Status: accepted
- Date: 2026-11-24
- Source: design document, sections 7.1 and 8

## Context

The live preview is the page at `/p/<projectId>`. Share-link viewers have no account, so they cannot use a Supabase session. The composition runs agent-written scene code, which must not see the viewer's credentials or the web app's origin.

## Decision

- `GET /v1/projects/:id/preview` returns the document, scene files, and signed asset URLs. `GET /v1/projects/:id/events?after=<revision>` is an SSE stream of the operations committed after that revision, then a heartbeat every 15 seconds. The server fills gaps from the operation log.
- A request is allowed when it carries the owner's API key in `Authorization`, or an active share token in that header or in `token`. An API key is never accepted from the query string. `revoke_preview_link` sets `revokedAt` on the share row.
- The web app embeds the preview host from a different origin. The host holds only the share token. The composition runs in an inner iframe with `sandbox="allow-scripts"` and no `allow-same-origin`. A srcdoc frame inherits the host policy, so both policies allow images, media, fonts, and `fetch` from `http` and `https`. Video, image, and sequence elements need `img-src` and `media-src`. Soundtrack decode uses `fetch`, which is `connect-src`. Scheme sources are required because a presigned URL's host and port are the blob store's: MinIO in local dev is not the API port, and that port is not fixed. Scripts and styles stay inline. The composition's `default-src` stays `'none'`.
- The web app and the host exchange play, pause, seek, volume, time, document, and error messages. Each side checks the sender's origin and the message shape.

## Consequences

`ShareRepo` gains `revoke`. Browsers resume a dropped stream by sending the last revision they applied. A revoked token receives 401 on the next request.
