<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0036: Build the web app with Next.js and the shadcn preset, hosted on Vercel

- Status: accepted. The look, colours and fonts of the website and the app are in [ADR 0044](0044-premium-website.md).
- Date: 2026-11-26

## Context

[ADR 0023](0023-marketing-site-nextjs.md) made the web app a Vite client so that AWS would not run a Next server. The web app is now hosted on Vercel, which runs Next.js without an extra process on AWS. Video work stays on AWS. The interface follows one shadcn theme: preset `b6F9Piktc`, Radix primitives, the `radix-nova` style, a neutral base, and a pointer cursor on buttons.

## Decision

`apps/web` is a Next.js App Router app with three parts:

- `/` is the marketing page. Its header has Sign in and Sign up, or Open app for someone already signed in.
- `/sign-in` and `/sign-up` take an email and password when Supabase is configured, and a display name on a local API. Afterwards they return to `?next=`, which must be a same-site path, or to `/dashboard`.
- `/dashboard` (labelled Home: the edited videos), `/cut`, and `/profile` are the signed-in app. Large screens show them in a sidebar rail, and phones in a bottom tab bar. A visitor without a session is sent to sign-in and brought back, so the CLI's `/profile?code=` pairing link still works.

Pages that read the browser session are client components. The session store renders nothing signed in on the server and reads `localStorage` after hydration.

The Cut composer holds an attached video above the text box, with the send and attach icon buttons on the left of its bottom row. Enter sends.

`packages/ui` holds the shadcn theme, `globals.css`, and the components the shadcn CLI adds. Components are imported by path, as in `@invook/ui/components/button`. Both packages carry a `components.json`, so `pnpm dlx shadcn@latest add <component>` run in `apps/web` writes shared components into `packages/ui`.

The preset's fonts, Inter and Geist Mono, are self-hosted from the Fontsource packages with `next/font/local`. The build does not call Google Fonts. The browser variables are `NEXT_PUBLIC_INVOOK_ORIGIN`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or a legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY`, [ADR 0048](0048-sign-in-with-google.md)).

## Consequences

The web half of ADR 0023 is replaced. The landing page people sign in from lives in the web app, on the same domain as the session. `apps/site` remains a placeholder for documentation. TanStack Router and TanStack Query leave the web app. dependency-cruiser reads `apps/web/tsconfig.json` so it can resolve the `@/` alias.
