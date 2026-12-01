<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0023: Build the marketing site with Next.js static export

- Status: accepted. The web app half is replaced by [ADR 0036](0036-web-app-nextjs-shadcn.md).
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

The public site and docs benefit from a file-based router and MDX. The signed-in app does not: it is a static client, and a Next server would be another process on AWS.

## Decision

The marketing site is Next.js App Router exported as static files to S3 and CloudFront. The web app is Vite, React, TanStack Router, TanStack Query, Tailwind, and shadcn/ui.

## Consequences

`apps/site` is the Next app. `apps/web` is the product shell. MDX for the docs pages is added with the site's content, not in the scaffold.
