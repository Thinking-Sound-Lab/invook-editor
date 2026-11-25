// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProcessFfmpegRunner } from "@invook/renderer";
import { frameRate, type AssetRecord } from "@invook/schema";
import {
  createMemoryApiKeyRepo,
  createMemoryAssetRepo,
  createMemoryBlobStore,
  createMemoryGrantRepo,
  createMemoryPairingRepo,
  createMemoryProjectRepo,
  createMemoryUserRepo,
} from "@invook/testing";
import { describe, expect, it } from "vitest";
import {
  callOperation,
  completeUpload,
  createUpload,
  issueDevKey,
  principalFromApiKey,
  runCutHarness,
} from "./index.js";
import type { Platform } from "./platform.js";

describe("cut tools", () => {
  it("trims, drops a span, and exports a shorter video", async () => {
    const local = platform();
    const key = await issueDevKey(local, { displayName: "Ada" });
    const principal = await principalFromApiKey(local, key.token);
    if (!principal) {
      throw new Error("dev key did not resolve");
    }
    const source = await colorClip(4);
    const assetId = await storeVideo(local, principal.userId, source);

    const trimmed = (await callOperation(local, principal, "trim", {
      assetId,
      start: 0,
      end: 1,
    })) as { assetId: string; durationSeconds: number };
    expect(trimmed.durationSeconds).toBeGreaterThan(0.7);
    expect(trimmed.durationSeconds).toBeLessThan(1.4);

    const joined = (await callOperation(local, principal, "drop_span", {
      assetId,
      start: 1,
      end: 3,
    })) as { durationSeconds: number };
    expect(joined.durationSeconds).toBeGreaterThan(1.6);
    expect(joined.durationSeconds).toBeLessThan(2.5);

    const exported = (await callOperation(local, principal, "export_cut", {
      assetId: trimmed.assetId,
    })) as { assetId: string; filename: string; mediaPath: string; durationSeconds: number };
    expect(exported.filename.startsWith("cut-")).toBe(true);
    expect(exported.mediaPath).toBe(`/v1/assets/${encodeURIComponent(exported.assetId)}/media`);
    expect(exported.durationSeconds).toBeLessThan(3);

    const chat = await runCutHarness(local, principal, {
      assetId,
      message: "cut 0:00 to 0:01",
    });
    expect(chat.steps.map((step) => step.tool)).toEqual(["trim", "export_cut"]);
    expect(chat.durationSeconds).toBeLessThan(1.4);
    expect(chat.filename.startsWith("cut-")).toBe(true);
  });

  it("drafts a shorter cut from word times when the message is empty", async () => {
    const local = platform();
    const key = await issueDevKey(local, { displayName: "Ada" });
    const principal = await principalFromApiKey(local, key.token);
    if (!principal) {
      throw new Error("dev key did not resolve");
    }
    const source = await colorClip(4);
    const assetId = await storeVideo(local, principal.userId, source);
    const chat = await runCutHarness(local, principal, {
      assetId,
      message: "",
      transcribe: async () => ({
        words: [
          { text: "um", start: 0.3, end: 0.6 },
          { text: "hello", start: 0.8, end: 1.2 },
          { text: "you", start: 2.0, end: 2.3 },
          { text: "know", start: 2.35, end: 2.6 },
          { text: "there", start: 3.1, end: 3.5 },
        ],
      }),
    });
    expect(chat.reply).toContain("First draft. Dropped silence, filler words, and air gaps.");
    expect(chat.steps).toEqual([
      {
        tool: "keep_spans",
        spans: [
          { start: 0.74, end: 1.26 },
          { start: 3.04, end: 3.56 },
        ],
      },
      { tool: "export_cut" },
    ]);
    expect(chat.durationSeconds).toBeGreaterThan(0.8);
    expect(chat.durationSeconds).toBeLessThan(1.4);
  });

  it("refuses an empty send when transcription is not configured", async () => {
    const local = platform();
    const key = await issueDevKey(local, { displayName: "Ada" });
    const principal = await principalFromApiKey(local, key.token);
    if (!principal) {
      throw new Error("dev key did not resolve");
    }
    const assetId = await storeVideo(local, principal.userId, await colorClip(1));
    await expect(runCutHarness(local, principal, { assetId, message: "   " })).rejects.toThrow(
      /Transcription is not configured/,
    );
  });

  it("refuses an upload over 1 GB and names that limit", async () => {
    const local = platform();
    const key = await issueDevKey(local, { displayName: "Ada" });
    const principal = await principalFromApiKey(local, key.token);
    if (!principal) {
      throw new Error("dev key did not resolve");
    }
    const created = (await callOperation(local, principal, "create_project", {
      name: "Cuts",
    })) as { projectId: string };
    await expect(
      createUpload(local, principal, {
        projectId: created.projectId,
        filename: "big.mp4",
        sizeBytes: 1024 * 1024 * 1024 + 1,
        contentType: "video/mp4",
      }),
    ).rejects.toThrow(/over 1 GB/);
  });

  it("refuses a probed video longer than 15 minutes", async () => {
    const local = platform();
    const key = await issueDevKey(local, { displayName: "Ada" });
    const principal = await principalFromApiKey(local, key.token);
    if (!principal) {
      throw new Error("dev key did not resolve");
    }
    const source = await longClip();
    const assetId = await storeVideo(local, principal.userId, source);
    await expect(
      callOperation(local, principal, "trim", { assetId, start: 0, end: 1 }),
    ).rejects.toThrow(/longer than 15 minutes/);
    await expect(
      callOperation(local, principal, "drop_span", { assetId, start: 0, end: 1 }),
    ).rejects.toThrow(/longer than 15 minutes/);
    await expect(callOperation(local, principal, "export_cut", { assetId })).rejects.toThrow(
      /longer than 15 minutes/,
    );

    const created = (await callOperation(local, principal, "create_project", {
      name: "Long",
    })) as { projectId: string };
    const upload = await createUpload(local, principal, {
      projectId: created.projectId,
      filename: "long.mp4",
      sizeBytes: source.byteLength,
      contentType: "video/mp4",
    });
    const asset = await local.assets.get(upload.assetId);
    if (!asset?.originalKey) {
      throw new Error("upload has no key");
    }
    await local.blobs.put(asset.originalKey, source, "video/mp4");
    await expect(completeUpload(local, principal, { assetId: upload.assetId })).rejects.toThrow(
      /longer than 15 minutes/,
    );
    expect((await local.assets.get(upload.assetId))?.status).toBe("failed");
    expect(await local.blobs.get(asset.originalKey)).toBeNull();
  });

  it("names the 1 GB limit before reading an oversized object", async () => {
    const local = platform();
    const key = await issueDevKey(local, { displayName: "Ada" });
    const principal = await principalFromApiKey(local, key.token);
    if (!principal) {
      throw new Error("dev key did not resolve");
    }
    const assetId = await storeVideo(local, principal.userId, await colorClip(1));
    const asset = await local.assets.get(assetId);
    const objectKey = asset?.originalKey;
    if (!objectKey) {
      throw new Error("video has no key");
    }
    let reads = 0;
    const guarded: Platform = {
      ...local,
      blobs: {
        ...local.blobs,
        async list(prefix: string) {
          return [{ key: objectKey, size: 1024 * 1024 * 1024 + 1 }].filter((item) =>
            item.key.startsWith(prefix),
          );
        },
        async get(storedKey: string) {
          reads += 1;
          return local.blobs.get(storedKey);
        },
      },
    };
    await expect(
      callOperation(guarded, principal, "trim", { assetId, start: 0, end: 0.2 }),
    ).rejects.toThrow(/over 1 GB/);
    expect(reads).toBe(0);
  });
});

function platform(): Platform {
  let sequence = 0;
  return {
    projects: createMemoryProjectRepo(),
    assets: createMemoryAssetRepo(),
    grants: createMemoryGrantRepo(),
    apiKeys: createMemoryApiKeyRepo(),
    pairing: createMemoryPairingRepo(),
    users: createMemoryUserRepo(),
    blobs: createMemoryBlobStore(),
    now: () => "2026-01-01T00:00:00.000Z",
    newId: (prefix) => {
      sequence += 1;
      return `${prefix}_${sequence}`;
    },
    appOrigin: "http://127.0.0.1:8787",
    webOrigin: "http://127.0.0.1:5173",
    async describeUpload() {
      return { uploadUrl: "http://127.0.0.1:8787/upload", expiresAt: "2026-01-01T01:00:00.000Z" };
    },
  };
}

async function storeVideo(local: Platform, ownerId: string, bytes: Uint8Array): Promise<string> {
  const created = (await callOperation(
    local,
    {
      userId: ownerId,
      email: null,
      clientId: null,
      permissions: ["projects:write", "assets:write", "projects:read"],
      tokenKind: "api-key",
    },
    "create_project",
    { name: "Cuts" },
  )) as { projectId: string };
  const assetId = local.newId("ast");
  const key = `assets/${created.projectId}/${assetId}/original`;
  await local.blobs.put(key, bytes, "video/mp4");
  const now = local.now();
  const record: AssetRecord = {
    id: assetId,
    projectId: created.projectId,
    ownerId,
    kind: "video",
    status: "ready",
    filename: "phone.mp4",
    contentType: "video/mp4",
    sizeBytes: bytes.byteLength,
    durationFrames: 120,
    width: 160,
    height: 90,
    hasAudio: true,
    hasAlpha: false,
    fps: frameRate(30),
    frameCount: null,
    originalKey: key,
    proxyKey: null,
    thumbnailKeys: [],
    sourceUrl: null,
    attribution: null,
    error: null,
    createdAt: now,
    updatedAt: now,
  };
  await local.assets.insert(record);
  return assetId;
}

async function longClip(): Promise<Uint8Array> {
  const runner = createProcessFfmpegRunner();
  const directory = await mkdtemp(join(tmpdir(), "invook-cut-long-"));
  try {
    const output = join(directory, "long.mp4");
    const result = await runner.exec([
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=c=black:s=16x16:d=901:r=1",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-tune",
      "stillimage",
      "-an",
      output,
    ]);
    if (result.code !== 0) {
      throw new Error(result.stderr.slice(-400));
    }
    return new Uint8Array(await readFile(output));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function colorClip(duration: number): Promise<Uint8Array> {
  const runner = createProcessFfmpegRunner();
  const directory = await mkdtemp(join(tmpdir(), "invook-cut-src-"));
  try {
    const output = join(directory, "clip.mp4");
    const result = await runner.exec([
      "-y",
      "-f",
      "lavfi",
      "-i",
      `color=c=red:s=160x90:d=${duration}:r=30`,
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=440:duration=${duration}`,
      "-shortest",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      output,
    ]);
    if (result.code !== 0) {
      throw new Error(result.stderr.slice(-400));
    }
    return new Uint8Array(await readFile(output));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
