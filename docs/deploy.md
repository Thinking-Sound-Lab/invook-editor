<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# Deploy hosted Invook

Hosted Invook is the API on Fargate and the web app on CloudFront, in one AWS region, with Supabase for Postgres and sign-in ([ADR 0052](adr/0052-host-on-aws.md)). The CDK app is in [infra/](../infra). Its settings are in [infra/cdk.json](../infra/cdk.json); override any of them with `-c key=value`.

You need: an AWS account with CDK bootstrapped in the region, Docker, a Supabase project, and a way to edit the domain's DNS records. The commands below use the defaults in cdk.json: ap-south-1, invook.ai and api.invook.ai.

## 1. Database

Apply the migrations with the project's `postgres` connection string (Supabase dashboard, Connect):

```sh
INVOOK_DATABASE_ADMIN_URL='postgresql://postgres:...' pnpm db:migrate
```

Every migration can run again, so run this on each deploy. Then let the API's role sign in, with a long random password:

```sql
ALTER ROLE invook_login WITH LOGIN PASSWORD '<password>';
```

The API connects through Supabase's session pooler, because the direct database address is IPv6 only:
`postgresql://invook_login.<project-ref>:<password>@aws-1-<region>.pooler.supabase.com:5432/postgres`.

## 2. Sign-in

In the Supabase project:

- Authentication, URL Configuration: the site URL is `https://invook.ai`, and the redirect URLs include `https://invook.ai/auth/callback`.
- Authentication, Providers: turn on Google ([ADR 0048](adr/0048-sign-in-with-google.md)), and set your own SMTP server so sign-up emails reach people.
- Authentication, Emails: the "Confirm signup" email must contain `{{ .Token }}`, the 6-digit code the sign-up page asks for. Keep the code length at 6.
- Settings, JWT Keys: use asymmetric signing keys, which the API checks.

## 3. Secrets

Create one secret, `invook/api`, with a field for each name in `apiSecretKeys`:

```sh
aws secretsmanager create-secret --name invook/api --secret-string file://api-secret.json
```

```json
{
  "DATABASE_URL": "postgresql://invook_login.<project-ref>:<password>@aws-1-ap-south-1.pooler.supabase.com:5432/postgres",
  "INVOOK_OAUTH_SECRET": "<long random value>",
  "INVOOK_MEDIA_SECRET": "<another long random value>",
  "DEEPGRAM_API_KEY": "...",
  "OPENAI_API_KEY": "...",
  "ANTHROPIC_API_KEY": "..."
}
```

An empty value turns that feature off. To sell plans ([ADR 0050](adr/0050-paid-plans-with-dodo-payments.md)), add the `DODO_*` fields from `.env.example` to the secret and their names to `apiSecretKeys`. Without them the server sells nothing and limits nothing. Delete the JSON file once the secret exists.

## 4. The web certificate

CloudFront takes certificates only from us-east-1. Request one there once:

```sh
aws acm request-certificate --region us-east-1 --validation-method DNS \
  --domain-name invook.ai --subject-alternative-names www.invook.ai
aws acm describe-certificate --region us-east-1 --certificate-arn <arn> \
  --query 'Certificate.DomainValidationOptions[].ResourceRecord'
```

Add each CNAME it prints to the domain's DNS. If the domain has CAA records, add `0 issue "amazon.com"` so Amazon may issue the certificate. Keep the ARN for deploys: set it as `INVOOK_WEB_CERTIFICATE_ARN` (or pass `-c webCertificateArn=<arn>`). It names your AWS account, so it stays out of the repository.

## 5. Build the web app

The browser's settings are part of the build:

```sh
INVOOK_STATIC_EXPORT=1 \
NEXT_PUBLIC_INVOOK_ORIGIN=https://api.invook.ai \
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co \
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
pnpm exec turbo run build --filter=@invook/web
```

This writes apps/web/out, which the InvookWeb stack uploads.

## 6. Deploy

```sh
cd infra
pnpm exec cdk deploy --all
```

CDK builds the API image with Docker. The first deploy waits for the API's certificate: while it does, find the validation record with `aws acm list-certificates` and `aws acm describe-certificate` in the region, and add it to DNS. The deploy prints `LoadBalancerDns` and `DistributionDomain`.

## 7. DNS

| Name          | Type             | Value                           |
| ------------- | ---------------- | ------------------------------- |
| invook.ai     | ALIAS (or ANAME) | the `DistributionDomain` output |
| www.invook.ai | CNAME            | the `DistributionDomain` output |
| api.invook.ai | CNAME            | the `LoadBalancerDns` output    |

Then open https://invook.ai, sign in, upload a take, and check that the editor opens on the cut. `https://api.invook.ai/health` answers `{"status":"ok"}`.

## Logs

The API writes its logs to CloudWatch Logs, in the log group the deploy prints as `ApiLogGroup`. Lines are kept for 30 days. Follow them with:

```sh
aws logs tail <ApiLogGroup> --follow --format short
```

Each line is one JSON object with `time`, `level` and `event`:

| `event`                                           | When                                                                                                                                                                           |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `api.listening`, `api.features`                   | The API started, and whether it found the speech and language-model keys.                                                                                                      |
| `request`                                         | Every request but passing health checks: `requestId` (a UUID), `method`, `path`, `status`, `ms` until the response started, `bytes`, and the `range` a video player asked for. |
| `error`                                           | A failure no route expected, with the `requestId` of its request, the message and the stack.                                                                                   |
| `take.copy`                                       | A take copied from S3 to the task's disk for ffmpeg: `bytes` and `ms`.                                                                                                         |
| `take.transcribe`, `story.read`                   | The speech service and the language model, with `ms`.                                                                                                                          |
| `prepare.start`, `prepare.done`, `prepare.failed` | A project's first pass, with `ms` from start to finish.                                                                                                                        |

Logs Insights has three saved queries under `Invook/`: slow requests, errors, and uploads and first passes. Paths are logged without their query strings, where signed links keep their tokens, and with pairing codes left out.

## Later deploys

Run step 1's `pnpm db:migrate`, rebuild the web app (step 5), and run `pnpm exec cdk deploy --all` again. A deploy starts the new API task before it stops the old one; a rough cut in progress on the old task starts over.
