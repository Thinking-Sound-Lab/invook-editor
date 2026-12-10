// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

// Hosted Invook on AWS (docs/deploy.md). Both stacks live in one region and use
// the account's default VPC; only the web certificate is in us-east-1, because
// CloudFront requires it there.

import { App } from "aws-cdk-lib";
import { ApiStack } from "../lib/api-stack.ts";
import { readSettings } from "../lib/settings.ts";
import { WebStack } from "../lib/web-stack.ts";

const app = new App();
const settings = readSettings(app);
const account = process.env.CDK_DEFAULT_ACCOUNT;
if (!account) {
  throw new Error("No AWS account found. Sign in first (e.g. aws sso login) and set AWS_PROFILE.");
}
const env = { account, region: settings.region };
const webOrigin = `https://${settings.webDomain}`;

const api = new ApiStack(app, "InvookApi", {
  env,
  description: "Invook API on Fargate, and the bucket for takes and renders",
  apiDomain: settings.apiDomain,
  webOrigin,
  supabaseUrl: settings.supabaseUrl,
  secretName: settings.apiSecretName,
  secretKeys: settings.apiSecretKeys,
  cpu: settings.apiCpu,
  memoryMiB: settings.apiMemoryMiB,
});

new WebStack(app, "InvookWeb", {
  env,
  description: "Invook web app: static files on S3 behind CloudFront",
  domain: settings.webDomain,
  certificateArn: settings.webCertificateArn,
  apiOrigin: `https://${settings.apiDomain}`,
  supabaseUrl: settings.supabaseUrl,
  uploadOrigin: api.uploadOrigin,
});

app.synth();
