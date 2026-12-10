<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0048: Sign in with Google through Supabase

- Status: accepted; email sign-up confirmed with a 6-digit code since 2026-12-10
- Date: 2026-12-06

## Context

Sign-up asked for a display name on a local API, or for a name, an email and a password with Supabase ([ADR 0006](0006-supabase-and-s3.md)). Creators expect to start with the Google account they already have. The web app called Supabase Auth's REST endpoints itself and kept only the access token, so a Supabase sign-in ended when that token expired an hour later. The local API that `pnpm docker:up` runs did not accept Supabase tokens at all.

## Decision

**With a Supabase project, sign-in and sign-up start with Google.**

- "Continue with Google" comes first, then email and password. Neither asks for a name: someone new starts with the name on their Google account, or their email's first part, and changes it in Settings.
- Without a project, the local display-name sign-in stays as it was, for development and self-hosting.
- Google sign-in uses Supabase's OAuth flow with PKCE. The browser keeps a one-time verifier, Google sends the person back to `/auth/callback` with a code, and the page trades the code for a session in the same browser.
- An email sign-up is confirmed with the 6-digit code Supabase emails (the "Confirm signup" template sends `{{ .Token }}`). The sign-up page asks for it and signs the person in, and signing in to an account that was never confirmed sends a new code and asks for it too.
- The page then asks Invook's API whether it accepts the token, saves a name for someone new, and goes on to the page the person started from (kept in session storage, so the callback address stays fixed for the allow-list).

**The web app uses supabase-js for Supabase Auth.** Supabase documents the SDK, not the raw endpoints, for the OAuth flow. The dependency rules already allow `@supabase/*` in `apps/web` for sign-in. Builds without a Supabase project never load it.

**Sign-ins renew themselves.**

- supabase-js keeps the refresh token in localStorage and renews the access token before it expires.
- The stored session keeps its first token as its name, and each request sends the newest token for it. Pages that load data for a sign-in, such as the editor, do not reload every hour.
- On load, and when a tab comes back, an expired token is renewed before pages use it. A sign-in Supabase no longer has, or that the API refuses, is dropped.

**The local API accepts Supabase sign-ins when `SUPABASE_URL` is set.** It checks tokens against the project's published JWT signing keys, with the audience `authenticated`, like the service API.

**Docker reads two settings from `.env`.** `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` go to the API and into the web build. The web app also accepts a legacy anon key as `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

## Consequences

- The Supabase project needs the Google provider turned on, with a Web OAuth client from Google Cloud, and each web origin's `/auth/callback` in its redirect allow-list.
- The API verifies tokens with JWKS, so the project must sign with asymmetric keys. A project still on the legacy shared secret migrates in its JWT signing keys settings.
- In production, the editor's Content-Security-Policy also allows the Supabase project's origin, so renewal works there. Motion code still has no network functions in its worker.
- The session's first token stays in localStorage after it expires, as the session's name. Requests send the newest token instead, and the API checks each one.
