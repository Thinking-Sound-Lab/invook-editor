// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RenderBackend } from "@invook/ports";
import { createProcessFfmpegRunner } from "@invook/renderer";
import { frameRate, type AssetRecord } from "@invook/schema";
import {
  createMemoryApiKeyRepo,
  createMemoryAssetRepo,
  createMemoryBlobStore,
  createMemoryGrantRepo,
  createMemoryMedia,
  createMemoryPairingRepo,
  createMemoryProjectRepo,
  createMemoryRealtimeBus,
  createMemoryRenderRepo,
  createMemoryShareRepo,
  createMemoryUserRepo,
  createMemoryWorkflowEngine,
} from "@invook/testing";
import { describe, expect, it } from "vitest";
import { callOperation, issueDevKey, principalFromApiKey, runCutHarness } from "./index.js";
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
    expect(chat.transcript).toBeNull();
  });

  it("cuts the spoken words from a fixture transcript with the same tools", async () => {
    const local = platform();
    const key = await issueDevKey(local, { displayName: "Ada" });
    const principal = await principalFromApiKey(local, key.token);
    if (!principal) {
      throw new Error("dev key did not resolve");
    }
    const source = await colorClip(4);
    const assetId = await storeVideo(local, principal.userId, source);
    let seenBytes = 0;
    const chat = await runCutHarness(local, principal, {
      assetId,
      message: "cut the part where I say we will circle back",
      transcribe: (input) => {
        seenBytes = input.bytes.byteLength;
        return Promise.resolve({
          words: [
            { text: "we", start: 1, end: 1.2 },
            { text: "will", start: 1.2, end: 1.45 },
            { text: "circle", start: 1.45, end: 1.9 },
            { text: "back", start: 1.9, end: 2.2 },
          ],
        });
      },
    });
    expect(seenBytes).toBe(source.byteLength);
    expect(chat.steps).toEqual([{ tool: "drop_span", start: 1, end: 2.2 }, { tool: "export_cut" }]);
    expect(chat.durationSeconds).toBeGreaterThan(2);
    expect(chat.durationSeconds).toBeLessThan(3.6);
    expect(chat.transcript?.words).toHaveLength(4);
    expect(chat.filename.startsWith("cut-")).toBe(true);
  });
});

function platform(): Platform {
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
    render: idleRenderer(),
    media: createMemoryMedia(),
    realtime: createMemoryRealtimeBus(),
    now: () => "2026-01-01T00:00:00.000Z",
    newId: (prefix) => {
      sequence += 1;
      return `${prefix}_${sequence}`;
    },
    appOrigin: "http://127.0.0.1:8787",
    renderEngine: "schematic-stand-in",
    async describeUpload() {
      return { uploadUrl: "http://127.0.0.1:8787/upload", expiresAt: "2026-01-01T01:00:00.000Z" };
    },
  };
  return { ...base, workflows: createMemoryWorkflowEngine() };
}

async function storeVideo(local: Platform, ownerId: string, bytes: Uint8Array): Promise<string> {
  const created = (await callOperation(
    local,
    {
      userId: ownerId,
      email: null,
      clientId: null,
      permissions: ["projects:write", "assets:write", "projects:read", "renders:write"],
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

function idleRenderer(): RenderBackend {
  return {
    async renderStill() {
      return { contentType: "image/png", bytes: new Uint8Array() };
    },
    async renderChunk(input) {
      return { key: input.renderId, byteLength: 0 };
    },
    async mixAudio(input) {
      return { key: input.renderId, byteLength: 0 };
    },
    async assemble(input) {
      return { key: input.renderId, contentType: "video/mp4", byteLength: input.chunkKeys.length };
    },
  };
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
