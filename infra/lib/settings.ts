// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { App } from "aws-cdk-lib";

/** One hosted deployment, read from cdk.json's context. Override any value with `cdk -c key=value`. */
export interface Settings {
  readonly region: string;
  /** The web app's domain. www.<webDomain> redirects to it. */
  readonly webDomain: string;
  readonly apiDomain: string;
  /**
   * CloudFront only takes certificates from us-east-1, and this deployment's
   * stacks are all in `region`, so the web certificate is requested once with
   * the AWS CLI. Its ARN names the AWS account, so it stays out of the public
   * repository: pass it as INVOOK_WEB_CERTIFICATE_ARN or -c webCertificateArn=…
   */
  readonly webCertificateArn: string;
  readonly supabaseUrl: string;
  /** A Secrets Manager secret holding one JSON field per name in apiSecretKeys. */
  readonly apiSecretName: string;
  readonly apiSecretKeys: readonly string[];
  readonly apiCpu: number;
  readonly apiMemoryMiB: number;
}

export function readSettings(app: App): Settings {
  const text = (key: string, envName?: string): string => {
    const context: unknown = app.node.tryGetContext(key);
    const value: unknown =
      typeof context === "string" && context.trim() !== ""
        ? context
        : envName
          ? process.env[envName]
          : context;
    if (typeof value !== "string" || value.trim() === "") {
      throw new Error(
        `Set the "${key}" context value in infra/cdk.json or with -c ${key}=...` +
          (envName ? `, or set ${envName}` : ""),
      );
    }
    return value.trim();
  };
  const number = (key: string): number => {
    const value = Number(app.node.tryGetContext(key));
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`The "${key}" context value must be a positive whole number`);
    }
    return value;
  };
  const keys: unknown = app.node.tryGetContext("apiSecretKeys");
  if (!Array.isArray(keys) || !keys.every((key) => typeof key === "string" && key.length > 0)) {
    throw new Error('The "apiSecretKeys" context value must be a list of names');
  }
  return {
    region: text("region"),
    webDomain: text("webDomain"),
    apiDomain: text("apiDomain"),
    webCertificateArn: text("webCertificateArn", "INVOOK_WEB_CERTIFICATE_ARN"),
    supabaseUrl: text("supabaseUrl").replace(/\/+$/, ""),
    apiSecretName: text("apiSecretName"),
    apiSecretKeys: keys as string[],
    apiCpu: number("apiCpu"),
    apiMemoryMiB: number("apiMemoryMiB"),
  };
}
