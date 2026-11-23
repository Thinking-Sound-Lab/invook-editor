# Cloud runbook

Nothing in this file was executed. The spike had no AWS, Supabase, or Temporal Cloud credentials, and it does not invent those results. Run these only in the account that will host Invook. Do not commit the values.

## Values the operator must supply

| Value | Where it is used |
| --- | --- |
| AWS account, with permission to create a Lambda function, an ECR repository, and an IAM role in `ap-south-1` | Capture and encode on the real function |
| Lambda role that can read the originals bucket and write the render prefix, and nothing else. No database secret and no Temporal credential on the function | The render function |
| ECR repository the function pulls from | The container image |
| Temporal Cloud account, a namespace in `aws-ap-south-1`, and an API key from a service account scoped to that namespace | The worker |
| Temporal endpoint `<namespace>.<account>.tmprl.cloud:7233` | The worker's connection |
| A Fargate task definition on the default VPC, public subnet, 0.25 vCPU, 1 GB, able to reach that endpoint | The plan's worker shape |
| A Supabase project (Mumbai), with the OAuth 2.1 server and dynamic client registration turned on | Agent sign-in |
| The project's URL, publishable key, and secret key. The secret goes in Secrets Manager, not in git | API verification |
| Session-mode pooler connection string, port **5432** | `LISTEN/NOTIFY` |
| Custom access token hook set to `public.custom_access_token_hook` from `src/auth/hook.sql` | The `aud` claim |

Transaction-mode pooler port 6543 drops `LISTEN`. That is Supabase's documented behaviour, not a measurement from this spike.

## Lambda arm64, 10 GB, software rendering

The image is arm64 and contains the pinned `chrome-headless-shell` (158.0.8127.36 or a later pin chosen by Milestone 1) and the same ffmpeg build the project will ship. Memory is 10,240 MB. The function is not attached to a VPC.

Flags match `src/browser.mjs`, including SwiftShader and begin-frame control. Before trusting WebGL, run one frame with no `DISPLAY` and with `--ozone-platform=headless`. On the spike VM, SwiftShader opened an X display; Lambda has no X server, so a context that only works when `DISPLAY` is set is a failed check.

Re-run the five scenes in `src/run.mjs` (DOM, canvas, WebGL at 8 iterations, the 40-layer blur stack, WebGL at 800 iterations) at 1080p inside the function. Record capture fps, encode fps, and the pipelined fps. Grade them with the same rule as `src/run.mjs`: pass at 3 fps or above on the pipelined rate. Do not reuse the x86 numbers in this repository as if they were arm64.

The spike graded a 300-frame chunk against a 10-minute budget, which is 0.5 fps. The plan's Lambda row says 30 minutes per invocation. Confirm the timeout the account actually allows before treating 0.5 fps as the product limit. Either budget still finishes every scene measured here. The pass line that matters is 3 fps.

## Temporal Cloud and cancel

Start the two-chunk workflow from `src/temporal/workflows.mjs` against the namespace, with the activity invoking the Lambda function instead of `lambda-stand-in.mjs`. Count actions from the Cloud usage view, not from a local history. The local dev server in this spike is not a bill.

Cancel one running render. The workflow's cancel path must write the marker the function checks, and the function must exit before its frame budget. Heartbeats reach the server only on the SDK's throttle, which is 80% of `heartbeatTimeout`. The plan's production timeout is 2 minutes, so a cancel can sit for about 96 seconds before the activity notices. The spike proved the marker path with a 4-second timeout. If cancel should be faster than that, shorten the timeout in the workflow, then re-count heartbeats, because each heartbeat that reaches the server is an action.

## Supabase hook and real clients

1. Apply `src/auth/hook.sql` in the Supabase SQL editor.
2. Set the custom access token hook to `public.custom_access_token_hook`.
3. Sign in once with a password and once through an OAuth client.
4. Run the query in the SQL file's comment. The pass condition is a non-null `claims.client_id` on the OAuth row and `aud` equal to the MCP URL on the following token. A password row has no `client_id`. If `client_id` is absent, the hook input does not carry it and the plan's audience step has to change. Do not fill that in from a blog post.

Then point Claude, ChatGPT, Cursor, Claude Code, and Codex at `POST /mcp`, complete the OAuth flow, and call `whoami`. Each client that returns 200 with the tool result is a pass. A client that cannot register or cannot complete PKCE is a fail for that client. The local stand-in in `src/auth/standin.mjs` does not count as any of those five.

`LISTEN/NOTIFY` is checked with two sessions on the session-mode pooler (port 5432): one `LISTEN invook_test`, the other `NOTIFY invook_test, 'ok'`. A notification that arrives is a pass. The same statement on port 6543 is expected to fail and is not the configuration.

## What not to do

Do not put the API key, the database URL, or the Supabase secret in this repository. Do not treat a green local run as the Lambda, Temporal Cloud, or Supabase result.
