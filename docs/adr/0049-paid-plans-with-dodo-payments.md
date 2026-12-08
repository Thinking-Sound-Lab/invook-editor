<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0049: Paid plans with Dodo Payments, measured in footage hours

- Status: accepted
- Date: 2026-12-07
- Changes: [0003](0003-self-host-first.md), which said there is no billing. A self-hosted server still has none.

## Context

Hosted Invook needs to charge. Competitors checked on 2026-12-07 sell three paid tiers:

- Descript: $24 / $35 / $65, limited by media hours.
- Gling: $20 / $40 / $100, limited by hours.
- Submagic: $19 / $39 / $69, limited by videos.
- CutAI: $19.99 / $49.99 / $89.99, limited by edits.

Invook's costs per video are transcription (Deepgram or Whisper, per minute of audio) and one language-model call to find retakes. Both run once per take and are cached with it. Exports run on the device (ADR 0043) and cost the server nothing.

Invook is open source and the editor runs in the browser. So a limit enforced only in the browser can be removed by changing the code. Limits have to be enforced on the server.

## Decision

**Three plans, no free tier, and a 3-day trial.**

| Plan    | Monthly | Yearly | Footage a month | Exports       | AI agents (MCP, CLI, API keys) |
| ------- | ------- | ------ | --------------- | ------------- | ------------------------------ |
| Creator | $29     | $228   | 10 h            | 1080p         | No                             |
| Pro     | $49     | $396   | 30 h            | Original (4K) | Yes                            |
| Studio  | $99     | $792   | 100 h           | Original (4K) | Yes                            |

- The plans are data in `packages/schema/src/plans.ts`.
- **Trial:** every plan starts with a 3-day trial, once per person, with a card on file. A trial may upload 1 hour of footage. The trial is set on the Dodo products. Turn on Dodo's Prevent Trial Misuse, which refuses a second trial to the same email or card, so a new Invook account does not get a new trial.
- **Yearly billing:** yearly plans are a third off, and their hours still reset every month.

**A footage hour is an hour of uploaded takes.**

- **Counted once:** a take counts by its length when its upload completes. The API already reads the length there.
- **Never counted:** edits, rough cuts, re-cuts and exports. Rendered cuts are made by the server, not uploaded, so they never count either.
- **Refusal before upload:** a new video upload is refused when nothing is left, before the file is sent.
- **No swapping:** a finished take moves to its own storage key, and its upload URL is refused, so a longer file cannot replace it after it was measured.
- **Retries:** a completion retried after its take was counted is accepted, not charged again.
- **Running over:** a take that completes while footage is left is accepted whole. The allowance can run over by one take, which is at most 15 minutes (ADR 0035).
- **Pictures, sound and fonts** are not footage.
- **When hours reset:** each month from the end of the trial, or from the start of a subscription without one. During the trial, the trial is one window. The months are fixed when the subscription starts. A plan change restarts Dodo's billing period, but it does not hand out new hours.

**Dodo Payments sells the plans.** It is the merchant of record, so it handles tax.

- **Adapter:** `packages/adapters/billing-dodo` implements the `BillingProvider` port. Only it imports the `dodopayments` SDK, and a dependency rule enforces that.
- **Checkout:** a hosted checkout session per plan. The Invook user id goes in the subscription's metadata. A first checkout leaves the trial to the product, so Dodo's repeat-trial check runs. Anyone who has had a subscription gets an explicit 0. A checkout still pending after a day counts as abandoned.
- **Plan changes:** these go through the API (`/v1/billing/change`) and are prorated at once.
- **Portal:** invoices, the card on file and cancelling are in Dodo's customer portal.
- **Webhooks:** `POST /v1/billing/webhook` checks the Standard Webhooks signature with the SDK. For any event about a subscription, it reads that subscription from Dodo again and stores it. So repeated or out-of-order deliveries change nothing.
- **Checkout return:** the page sends the `subscription_id` to `/v1/billing/sync`, which does the same read, so the plan shows before the webhook arrives. The stored state always comes from Dodo, never from the return URL.
- **Trials extended in Dodo:** while the first period is unpaid, Dodo's next billing date is the trial's end. So a trial support extends stays a trial in Invook.
- **Products Invook does not sell:** a subscription moved to one keeps its last plan, but its status and dates still follow Dodo, so a cancellation always lands.
- **Who can spend:** the billing routes answer only the person signed in to the web app. API keys and AI clients get 403, so an agent cannot change the plan or open the portal.

**The server enforces every limit.**

- **The API has its own database role.** Its signed-in requests now run as `invook_user` instead of Supabase's `authenticated`. Supabase's Data API serves the `public` schema to anyone signed in, as `authenticated`. While the API used that role too, a person could write their own rows and skip every check here, such as marking an upload ready or adding usage. `authenticated` now has no rights on Invook's tables, and `invook_user` cannot be reached through the Data API. The policies are the same owner checks.
- **Row-level security:** the `subscriptions` and `footage_usage` tables have it. Only the system role writes plans. The API adds usage rows as the uploader, and no one changes or deletes them. Seconds cannot be negative.
- The checks are in `packages/core/src/billing.ts`:
  - Uploads, in `createUpload` and `completeUpload`.
  - AI agents, on every request made with an API key or an OAuth client token, so a key made during a trial stops working when the plan no longer has agents. Making keys, pairing the CLI and OAuth consent check it too. The web app's own sign-in (Supabase, or the local dev sign-in, whose keys start with `inv_dev_`) is never an agent.
  - Exports at the original size, in the server `render` tool, which turns them into 1080p for Creator. That caps the short side only, so a take of 1080p or less exports unchanged. The editor's size menu offers the original size only where the plan allows it.
- A refused request gets `E_PAYMENT_REQUIRED` (HTTP 402) and a sentence with the plans page's address.
- Access lasts while Dodo reports `active` or `past_due` (its grace period). `on_hold`, `paused`, `cancelled`, `failed` and `expired` stop new uploads. Existing projects stay editable.

**Billing is off unless it is configured.**

- **Turning it on:** the API sells plans only when `DODO_PAYMENTS_API_KEY`, `DODO_PAYMENTS_WEBHOOK_KEY` and a monthly product id for every plan are set. Yearly product ids are optional.
- **Without them:** a self-hosted server limits nothing, as ADR 0003 intended.
- **Mode:** `DODO_PAYMENTS_ENVIRONMENT` is test mode unless it is exactly `live_mode`.
- **Creating the products:** `scripts/dodo-products.mjs` creates the six products and prints the lines for `.env`.

## Consequences

- **Exports above 1080p:** the 1080p cap for Creator holds for the `render` tool. The editor caps its own size menu, but a changed browser could still export at the original size. That will be enforced once exports move to the server, which is the next project ("server first").
- **Old upload URLs:** in S3, an upload URL can still write its original key for up to an hour after the upload finished. Nothing reads that key, so it can only leave an unused object, which a bucket lifecycle rule can clear.
- **Checking agents costs a lookup:** every request made with an API key reads the person's plan.
- **Race:** two uploads that complete at the same moment can both be accepted at the limit. The overrun is still at most a take or two.
- **The Docker setup keeps everything in memory:** subscriptions are forgotten on restart there. The next webhook or checkout return reads them again, and Postgres keeps them in production.
- **Same file twice:** uploading the same file twice counts twice.
