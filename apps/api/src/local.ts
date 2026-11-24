// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { fetchPublicUrl } from "@invook/function-fetch";
import { inspectMedia } from "@invook/function-ingest";
import { createLocalMedia } from "@invook/media-local";
import type { Platform } from "@invook/core";
import { runJob } from "@invook/core";
import { createSchematicStandInBackend } from "@invook/render-local";
import {
  createMemoryApiKeyRepo,
  createMemoryAssetRepo,
  createMemoryBlobStore,
  createMemoryGrantRepo,
  createMemoryPairingRepo,
  createMemoryProjectRepo,
  createMemoryRealtimeBus,
  createMemoryRenderRepo,
  createMemoryShareRepo,
  createMemoryUserRepo,
  createMemoryWorkflowEngine,
} from "@invook/testing";

export function createLocalPlatform(options: {
  readonly origin: string;
  readonly uploadSecret: string;
  readonly webOrigin?: string;
  readonly render?: Platform["render"];
}): Platform {
  let sequence = 0;
  const base: Omit<Platform, "workflows"> = {
    projects: createMemoryProjectRepo(),
    assets: createMemoryAssetRepo(),
    renders: createMemoryRenderRepo(),
    grants: createMemoryGrantRepo(),
    apiKeys: createMemoryApiKeyRepo(),
    pairing: createMemoryPairingRepo(),
    shares: createMemoryShareRepo(),
    users: createMemoryUserRepo(),
    blobs: createMemoryBlobStore(),
    render: options.render ?? createSchematicStandInBackend(),
    media: createLocalMedia({
      ingest: async (input) => inspectMedia(input),
      fetchUrl: (input) => fetchPublicUrl(input.url, input.maxBytes),
    }),
    realtime: createMemoryRealtimeBus(),
    now: () => new Date().toISOString(),
    newId: (prefix) => {
      sequence += 1;
      return `${prefix}_${sequence.toString(36)}_${randomBytes(3).toString("hex")}`;
    },
    appOrigin: options.origin,
    ...(options.webOrigin ? { previewPageOrigin: options.webOrigin } : {}),
    renderEngine: "schematic-stand-in",
    async describeUpload(input) {
      const expires = Date.now() + 60 * 60 * 1000;
      const token = signUpload(options.uploadSecret, input.assetId, expires);
      const url = new URL(`/v1/uploads/${input.assetId}`, options.origin);
      url.searchParams.set("expires", String(expires));
      url.searchParams.set("token", token);
      return { uploadUrl: url.toString(), expiresAt: new Date(expires).toISOString() };
    },
  };
  const workflows = createMemoryWorkflowEngine({
    background: true,
    onStart: (job) => runJob({ ...base, workflows }, job),
  });
  return { ...base, workflows };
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
