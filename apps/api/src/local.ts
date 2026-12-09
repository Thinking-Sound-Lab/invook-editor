// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { BillingConfig, Platform } from "@invook/core";
import {
  createMemoryApiKeyRepo,
  createMemoryAssetRepo,
  createMemoryBlobStore,
  createMemoryFootageRepo,
  createMemoryGrantRepo,
  createMemoryPairingRepo,
  createMemoryProjectRepo,
  createMemorySubscriptionRepo,
  createMemoryUserRepo,
} from "@invook/testing";

export function createLocalPlatform(options: {
  readonly origin: string;
  readonly uploadSecret: string;
  readonly webOrigin?: string;
  /** Paid plans (ADR 0050). Subscriptions and usage live in memory with everything else. */
  readonly billing?: BillingConfig | null;
}): Platform {
  let sequence = 0;
  return {
    projects: createMemoryProjectRepo(),
    assets: createMemoryAssetRepo(),
    grants: createMemoryGrantRepo(),
    apiKeys: createMemoryApiKeyRepo(),
    pairing: createMemoryPairingRepo(),
    users: createMemoryUserRepo(),
    subscriptions: createMemorySubscriptionRepo(),
    footage: createMemoryFootageRepo(),
    blobs: createMemoryBlobStore(),
    billing: options.billing ?? null,
    now: () => new Date().toISOString(),
    newId: (prefix) => {
      sequence += 1;
      return `${prefix}_${sequence.toString(36)}_${randomBytes(3).toString("hex")}`;
    },
    appOrigin: options.origin,
    webOrigin: options.webOrigin ?? "http://127.0.0.1:5173",
    async describeUpload(input) {
      const expires = Date.now() + 60 * 60 * 1000;
      const token = signUpload(options.uploadSecret, input.assetId, expires);
      const url = new URL(`/v1/uploads/${input.assetId}`, options.origin);
      url.searchParams.set("expires", String(expires));
      url.searchParams.set("token", token);
      return { uploadUrl: url.toString(), expiresAt: new Date(expires).toISOString() };
    },
  };
}

export function signUpload(secret: string, assetId: string, expires: number): string {
  return createHmac("sha256", secret).update(`${assetId}.${expires}`).digest("base64url");
}

export function uploadIsValid(
  secret: string,
  assetId: string,
  expires: string,
  token: string,
): boolean {
  const expiresAt = Number(expires);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) {
    return false;
  }
  const expected = Buffer.from(signUpload(secret, assetId, expiresAt));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
