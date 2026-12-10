<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0052: Host on AWS, with the web app as static files

- Status: accepted
- Date: 2026-12-10

## Context

Hosted Invook needs a public home for the API, which runs ffmpeg and the rough cut, and for the web app, which serves the marketing page and the editor. The earlier plan put the web app on Vercel. Vercel's free plan does not allow a commercial site, and Invook sells plans ([ADR 0050](0050-paid-plans-with-dodo-payments.md)). The AWS account that hosts Invook already runs other products, uses a role that cannot create IAM roles, and has CDK bootstrapped only in ap-south-1. The domain, invook.ai, keeps its DNS at Vercel.

Every page of the web app is a static shell around client components: none reads cookies or headers, uses a route handler, or renders per request. Only next.config.ts's response headers needed a server.

## Decision

- **The API runs as one Fargate task** behind an application load balancer at api.invook.ai, in the account's default VPC with public subnets, so there is no NAT gateway ([ADR 0005](0005-region-ap-south-1.md)). The image is apps/api/Dockerfile, built for ARM64. It reads Postgres and Supabase sign-ins as before ([ADR 0007](0007-hosted-supabase.md)), keeps takes and renders in a private S3 bucket, and reaches S3 with its task role.
- **The web app is a static export** (`INVOOK_STATIC_EXPORT=1 next build`) on a private S3 bucket behind CloudFront at invook.ai. A CloudFront function redirects www to the bare domain and serves `/edit` from `edit.html`. The page headers that `next start` sends (the consent page's frame rules and the editor's content security policy) live in apps/web/page-headers.ts, which both next.config.ts and CloudFront's response header policies read, so they cannot drift.
- **infra/ is a CDK app** with two stacks in ap-south-1, InvookApi and InvookWeb. CloudFront's certificate must be in us-east-1, where CDK is not bootstrapped, so it is requested once with the AWS CLI and named in cdk.json. Secrets live in one Secrets Manager secret, `invook/api`, which the task reads field by field.
- **DNS stays at Vercel.** Certificate validation records and the records for invook.ai, www and api are added there by hand. docs/deploy.md lists every step.
- **Policies read the signed-in person from `invook.user_id()`** instead of `auth.uid()`. On hosted Supabase the `postgres` role cannot grant the `auth` schema, so the API's roles could not call `auth.uid()`.

## Consequences

- The web app cannot use server features (route handlers, server actions, per-request rendering, `next/headers`). A page that needs one means revisiting this decision.
- One API task keeps the rough cut's progress in memory, so a deploy that replaces the task restarts any cut in progress. More tasks need that state moved out of memory first.
- The editor's content security policy names the upload bucket, because the editor PUTs pictures and sound to signed S3 URLs.
- Docker keeps running the web app with `next start`, so local runs need no CloudFront.
