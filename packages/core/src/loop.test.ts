// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash } from "node:crypto";
import type { RenderBackend } from "@invook/ports";
import { encodeRgbPng } from "@invook/testing";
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
import {
  callOperation,
  confirmPairing,
  issueDevKey,
  pollPairing,
  principalFromApiKey,
  startPairing,
} from "./index.js";
import type { Platform } from "./platform.js";
import { runJob } from "./jobs.js";

function contentRenderer(): RenderBackend {
  return {
    async renderStill(input) {
      const digest = createHash("sha256")
        .update(
          `${input.frame}:${input.scenes.map((scene) => scene.files.map((file) => file.content).join("\n")).join("|")}`,
        )
        .digest();
      const red = digest[0] ?? 0;
      const green = digest[1] ?? 0;
      const blue = digest[2] ?? 0;
      return { contentType: "image/png", bytes: encodeRgbPng(2, 2, () => [red, green, blue]) };
    },
    async renderChunk(input) {
      return {
        key: `renders/${input.renderId}/chunks/${input.index}`,
        byteLength: input.frameEnd - input.frameStart,
      };
    },
    async mixAudio(input) {
      return { key: `renders/${input.renderId}/audio`, byteLength: 0 };
    },
    async assemble(input) {
      return {
        key: `renders/${input.renderId}/output.png`,
        contentType: "image/png",
        byteLength: input.chunkKeys.length,
      };
    },
  };
}

function platform(): Platform {
  const clock = Date.parse("2026-01-01T00:00:00.000Z");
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
    render: contentRenderer(),
    media: createMemoryMedia(),
    realtime: createMemoryRealtimeBus(),
    now: () => new Date(clock).toISOString(),
    newId: (prefix) => {
      sequence += 1;
      return `${prefix}_${sequence}`;
    },
    appOrigin: "http://127.0.0.1:8787",
    renderEngine: "schematic-stand-in",
    async describeUpload(input) {
      return {
        uploadUrl: `http://127.0.0.1:8787/v1/uploads/${input.assetId}`,
        expiresAt: "2026-01-01T01:00:00.000Z",
      };
    },
  };
  const workflows = createMemoryWorkflowEngine({
    onStart: (job) => runJob({ ...base, workflows }, job),
  });
  return { ...base, workflows };
}

async function owner(local: Platform) {
  const key = await issueDevKey(local, { email: "agent@example.com" });
  const principal = await principalFromApiKey(local, key.token);
  if (!principal) {
    throw new Error("dev key did not resolve");
  }
  return principal;
}

describe("local graphics loop", () => {
  it("builds a 30 second scene, checks frames, and sees a patch", async () => {
    const local = platform();
    const principal = await owner(local);
    const created = await callOperation(local, principal, "create_project", {
      name: "Thirty seconds",
      width: 1920,
      height: 1080,
      fps: 30,
    });
    expect(created).toMatchObject({ revision: 0 });
    const projectId = (created as { projectId: string }).projectId;

    const written = await callOperation(local, principal, "write_scene", {
      projectId,
      name: "Title",
      duration: 30,
      files: [{ path: "scene.html", content: "<main>Hello</main>" }],
    });
    const sceneId = (written as { sceneId: string }).sceneId;

    const edited = await callOperation(local, principal, "edit_timeline", {
      projectId,
      ops: [
        { op: "addTrack", id: "graphics", kind: "overlay", name: "Graphics" },
        {
          op: "addClip",
          trackId: "graphics",
          clip: { type: "scene", sceneId, start: 0, duration: 30 },
        },
      ],
    });
    expect(edited).toMatchObject({ revision: 2 });

    const first = await callOperation(local, principal, "render_frames", {
      projectId,
      times: [0, 15, 29.9],
      width: 16,
    });
    const frames = (first as { frames: { base64: string }[] }).frames;
    expect(frames).toHaveLength(3);
    expect(new Set(frames.map((frame) => frame.base64)).size).toBe(3);

    await callOperation(local, principal, "patch_scene", {
      sceneId,
      path: "scene.html",
      edits: [{ oldText: "Hello", newText: "Goodbye" }],
    });
    const second = await callOperation(local, principal, "render_frames", {
      projectId,
      times: [15],
      width: 16,
    });
    expect((second as { frames: { base64: string }[] }).frames[0]?.base64).not.toBe(
      frames[1]?.base64,
    );

    const validation = await callOperation(local, principal, "validate_project", { projectId });
    expect(validation).toEqual({ errors: [], warnings: [] });

    const started = await callOperation(local, principal, "start_render", {
      projectId,
      preset: "draft",
    });
    const renderId = (started as { renderId: string }).renderId;
    const finished = await callOperation(local, principal, "get_render", { renderId });
    expect(finished).toMatchObject({
      status: "completed",
      engine: "schematic-stand-in",
      error: null,
    });
    expect((finished as { outputUrl: string | null }).outputUrl).toContain("poster.png");
  });

  it("rejects an overlapping edit and a script tag", async () => {
    const local = platform();
    const principal = await owner(local);
    const created = (await callOperation(local, principal, "create_project", {
      name: "Checks",
    })) as { projectId: string };
    await expect(
      callOperation(local, principal, "write_scene", {
        projectId: created.projectId,
        name: "Bad",
        files: [{ path: "scene.html", content: "<script>alert(1)</script>" }],
      }),
    ).rejects.toMatchObject({ code: "E_VALIDATION" });

    await callOperation(local, principal, "edit_timeline", {
      projectId: created.projectId,
      ops: [
        { op: "addTrack", id: "v1", kind: "video" },
        { op: "addClip", trackId: "v1", clip: { type: "text", text: "A", start: 0, duration: 2 } },
      ],
    });
    await expect(
      callOperation(local, principal, "edit_timeline", {
        projectId: created.projectId,
        ops: [
          {
            op: "addClip",
            trackId: "v1",
            clip: { type: "text", text: "B", start: 1, duration: 2 },
          },
        ],
      }),
    ).rejects.toMatchObject({ code: "E_VALIDATION" });
  });

  it("ingests an upload and undoes a timeline edit", async () => {
    const local = platform();
    const principal = await owner(local);
    const created = (await callOperation(local, principal, "create_project", {
      name: "Assets",
    })) as { projectId: string };
    const upload = (await callOperation(local, principal, "create_upload", {
      projectId: created.projectId,
      filename: "dot.png",
      sizeBytes: 8,
      contentType: "image/png",
    })) as { assetId: string };
    const asset = await local.assets.get(upload.assetId);
    if (!asset?.originalKey) {
      throw new Error("missing key");
    }
    await local.blobs.put(asset.originalKey, new Uint8Array([1, 2, 3, 4]), "image/png");
    await callOperation(local, principal, "complete_upload", { assetId: upload.assetId });
    const ready = await callOperation(local, principal, "get_asset", { assetId: upload.assetId });
    expect(ready).toMatchObject({ status: "ready", kind: "image", hasAlpha: true });

    await callOperation(local, principal, "edit_timeline", {
      projectId: created.projectId,
      ops: [{ op: "addTrack", kind: "overlay" }],
    });
    const undone = await callOperation(local, principal, "undo", { projectId: created.projectId });
    expect(undone).toMatchObject({ revision: 2 });
    const project = (await callOperation(local, principal, "get_project", {
      projectId: created.projectId,
      detail: "timeline",
    })) as { document: { tracks: unknown[] } };
    expect(project.document.tracks).toEqual([]);
  });

  it("rejects a stale baseRevision and does not bump the revision", async () => {
    const local = platform();
    const principal = await owner(local);
    const created = (await callOperation(local, principal, "create_project", {
      name: "Conflict",
    })) as { projectId: string; revision: number };
    await expect(
      callOperation(local, principal, "edit_timeline", {
        projectId: created.projectId,
        baseRevision: 4,
        ops: [{ op: "addTrack", kind: "video" }],
      }),
    ).rejects.toMatchObject({ code: "E_CONFLICT" });
    const project = (await callOperation(local, principal, "get_project", {
      projectId: created.projectId,
    })) as { revision: number };
    expect(project.revision).toBe(created.revision);
  });

  it("reports a heavy scene and a slow sample frame", async () => {
    const local = platform();
    const principal = await owner(local);
    const created = (await callOperation(local, principal, "create_project", {
      name: "Heavy",
    })) as { projectId: string };
    const blur = Array.from({ length: 40 }, () => "filter: blur(18px);").join("\n");
    const written = (await callOperation(local, principal, "write_scene", {
      projectId: created.projectId,
      name: "Blur",
      duration: 2,
      files: [{ path: "scene.css", content: blur }],
    })) as { sceneId: string; lint: { message: string }[] };
    expect(written.lint.some((finding) => finding.message.includes("filter stack"))).toBe(true);
    await callOperation(local, principal, "edit_timeline", {
      projectId: created.projectId,
      ops: [
        { op: "addTrack", id: "graphics", kind: "overlay" },
        {
          op: "addClip",
          trackId: "graphics",
          clip: { type: "scene", sceneId: written.sceneId, start: 0, duration: 2 },
        },
      ],
    });
    const validation = (await callOperation(local, principal, "validate_project", {
      projectId: created.projectId,
    })) as { warnings: { message: string }[]; errors: unknown[] };
    expect(validation.errors).toEqual([]);
    expect(validation.warnings.some((finding) => finding.message.includes("filter stack"))).toBe(
      true,
    );

    const slow = platform();
    const original = slow.render.renderStill.bind(slow.render);
    slow.render.renderStill = async (input) => {
      if (input.frame === 0) {
        await new Promise((resolve) => setTimeout(resolve, 520));
      }
      return original(input);
    };
    const slowPrincipal = await owner(slow);
    const slowCreated = (await callOperation(slow, slowPrincipal, "create_project", {
      name: "Slow",
    })) as { projectId: string };
    const scene = (await callOperation(slow, slowPrincipal, "write_scene", {
      projectId: slowCreated.projectId,
      name: "Plain",
      duration: 2,
      files: [{ path: "scene.html", content: "<main>Hi</main>" }],
    })) as { sceneId: string };
    await callOperation(slow, slowPrincipal, "edit_timeline", {
      projectId: slowCreated.projectId,
      ops: [
        { op: "addTrack", id: "graphics", kind: "overlay" },
        {
          op: "addClip",
          trackId: "graphics",
          clip: { type: "scene", sceneId: scene.sceneId, start: 0, duration: 2 },
        },
      ],
    });
    const timed = (await callOperation(slow, slowPrincipal, "validate_project", {
      projectId: slowCreated.projectId,
    })) as { warnings: { message: string }[] };
    expect(timed.warnings.some((finding) => finding.message.includes("took"))).toBe(true);
  });

  it("pairs a client and returns the key once", async () => {
    const local = platform();
    const principal = await owner(local);
    const pairing = await startPairing(local);
    expect(pairing.url).toContain(pairing.code);
    expect(await pollPairing(local, pairing.code)).toEqual({ status: "pending" });
    await confirmPairing(local, principal, pairing.code);
    const ready = await pollPairing(local, pairing.code);
    expect(ready.status).toBe("ready");
    if (ready.status !== "ready") {
      return;
    }
    const paired = await principalFromApiKey(local, ready.token);
    expect(paired?.userId).toBe(principal.userId);
    await expect(pollPairing(local, pairing.code)).rejects.toMatchObject({ code: "E_NOT_FOUND" });
  });
});
