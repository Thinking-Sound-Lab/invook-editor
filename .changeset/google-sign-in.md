---
"@invook/web": minor
"@invook/api": minor
---

Sign in with Google. With a Supabase project, sign-in and sign-up start with "Continue with Google", then email and password, and no longer ask for a name: someone new starts with their Google name or their email's first part. Supabase sign-ins now renew themselves instead of ending after an hour, and the local API that `pnpm docker:up` runs accepts them when `SUPABASE_URL` is set. Docker reads `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` from `.env`. Without a project, sign-in keeps using a local display name.
