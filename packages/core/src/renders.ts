// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Principal } from "@invook/ports";
import { projectDurationFrames, secondsToFrames, type ProjectDocument } from "@invook/schema";
import { InvookError, type LintFinding } from "./errors.js";
import type { Platform } from "./platform.js";
import { ownedProject, sceneKey } from "./services.js";

export async function renderFrames(
  platform: Platform,
  principal: Principal,
  input: {
    readonly projectId: string;
    readonly times: readonly number[];
    readonly width?: number;
    readonly saveAsAsset?: boolean;
  },
) {
  const project = await ownedProject(platform, principal, input.projectId);
  const width = input.width ?? 640;
  const scenes = await sceneContents(platform, project.document);
  const frames = [];
  for (const time of input.times) {
    const frame = secondsToFrames(time, project.document.settings.fps);
    const still = await platform.render.renderStill({
      document: project.document,
      frame,
      width,
      scenes,
    });
    const base64 = Buffer.from(still.bytes).toString("base64");
    if (input.saveAsAsset) {
      const assetId = platform.newId("ast");
      const key = `assets/${project.id}/${assetId}/frame.png`;
      await platform.blobs.put(key, still.bytes, "image/png");
      const now = platform.now();
      await platform.assets.insert({
        id: assetId,
        projectId: project.id,
        ownerId: principal.userId,
        kind: "image",
        status: "ready",
        filename: `frame-${frame}.png`,
        contentType: "image/png",
        sizeBytes: still.bytes.byteLength,
        durationFrames: null,
        width,
        height: Math.max(
          1,
          Math.round((width * project.document.settings.height) / project.document.settings.width),
        ),
        hasAudio: false,
        hasAlpha: false,
        fps: null,
        frameCount: null,
        originalKey: key,
        proxyKey: null,
        thumbnailKeys: [],
        sourceUrl: null,
        attribution: null,
        error: null,
        createdAt: now,
        updatedAt: now,
      });
    }
    frames.push({ time, contentType: "image/png" as const, base64 });
  }
  return { revision: project.document.revision, frames };
}

export async function validateProject(
  platform: Platform,
  principal: Principal,
  input: { readonly projectId: string },
) {
  const project = await ownedProject(platform, principal, input.projectId);
  const errors: LintFinding[] = [];
  const warnings: LintFinding[] = [];
  for (const track of project.document.tracks) {
    const ordered = [...track.clips].sort((left, right) => left.start - right.start);
    for (let index = 0; index < ordered.length; index += 1) {
      const clip = ordered[index];
      const previous = ordered[index - 1];
      if (!clip) {
        continue;
      }
      if (previous && clip.start > previous.start + previous.duration) {
        warnings.push({
          severity: "warning",
          path: track.id,
          message: `Gap before clip ${clip.id}`,
        });
      }
      if (clip.type === "text" && clip.text.trim().length === 0) {
        errors.push({ severity: "error", path: clip.id, message: "Text clip is empty" });
      }
      if (
        clip.type === "text" &&
        (clip.transform.x > project.document.settings.width ||
          clip.transform.x < -project.document.settings.width)
      ) {
        warnings.push({
          severity: "warning",
          path: clip.id,
          message: "Text sits outside the frame",
        });
      }
      if (
        clip.type === "video" ||
        clip.type === "audio" ||
        clip.type === "image" ||
        clip.type === "sequence"
      ) {
        const asset = await platform.assets.get(clip.assetId);
        if (!asset || asset.status !== "ready") {
          errors.push({
            severity: "error",
            path: clip.id,
            message: `Asset ${clip.assetId} is not ready`,
          });
        }
      }
    }
  }
  for (const scene of project.document.scenes) {
    for (const file of scene.files) {
      if (!(await platform.blobs.get(sceneKey(file.hash)))) {
        errors.push({
          severity: "error",
          path: scene.id,
          message: `Scene file ${file.path} is missing from storage`,
        });
      }
    }
  }
  const duration = projectDurationFrames(project.document);
  if (duration > 0) {
    const samples = [0, Math.floor(duration / 2), duration - 1];
    const scenes = await sceneContents(platform, project.document);
    const ordered = [];
    for (const frame of samples) {
      ordered.push(
        await platform.render.renderStill({ document: project.document, frame, width: 8, scenes }),
      );
    }
    const reversed = [];
    for (const frame of [...samples].reverse()) {
      reversed.push(
        await platform.render.renderStill({ document: project.document, frame, width: 8, scenes }),
      );
    }
    reversed.reverse();
    for (let index = 0; index < ordered.length; index += 1) {
      const left = ordered[index]?.bytes.join(",");
      const right = reversed[index]?.bytes.join(",");
      if (left !== right) {
        errors.push({
          severity: "error",
          path: "seek-order",
          message: `Frame ${samples[index] ?? index} changes when seeks arrive in a different order`,
        });
      }
    }
  }
  return { errors, warnings };
}

export async function startRender(
  platform: Platform,
  principal: Principal,
  input: { readonly projectId: string; readonly preset?: "draft" | "720p" | "1080p" },
) {
  const project = await ownedProject(platform, principal, input.projectId);
  await platform.projects.saveSnapshot(project.id, project.document.revision, project.document);
  const now = platform.now();
  const renderId = platform.newId("rnd");
  const duration = projectDurationFrames(project.document);
  await platform.renders.insert({
    id: renderId,
    projectId: project.id,
    ownerId: principal.userId,
    revision: project.document.revision,
    status: "pending",
    preset: input.preset ?? "1080p",
    format: "mp4",
    progressCompleted: 0,
    progressTotal: Math.max(1, Math.ceil(duration / 240)),
    outputKey: null,
    contentType: null,
    engine: platform.renderEngine,
    error: null,
    createdAt: now,
    updatedAt: now,
  });
  await platform.workflows.start({ kind: "render", id: renderId });
  return { renderId, status: "pending" };
}

export async function getRender(
  platform: Platform,
  principal: Principal,
  input: { readonly renderId: string; readonly waitSeconds?: number },
) {
  const deadline = Date.now() + (input.waitSeconds ?? 0) * 1000;
  let render = await platform.renders.get(input.renderId);
  while (
    render &&
    (render.status === "pending" || render.status === "running") &&
    Date.now() < deadline
  ) {
    await new Promise((resolve) => setTimeout(resolve, 15));
    render = await platform.renders.get(input.renderId);
  }
  if (!render || render.ownerId !== principal.userId) {
    throw new InvookError("E_NOT_FOUND", `Render ${input.renderId} does not exist`);
  }
  const outputUrl = render.outputKey
    ? await platform.blobs.presignGet({ key: render.outputKey, expiresInSeconds: 3600 })
    : null;
  return {
    renderId: render.id,
    status: render.status,
    progress: { completed: render.progressCompleted, total: render.progressTotal },
    outputUrl,
    engine: render.engine,
    error: render.error,
  };
}

export async function cancelRender(
  platform: Platform,
  principal: Principal,
  input: { readonly renderId: string },
) {
  const render = await platform.renders.get(input.renderId);
  if (!render || render.ownerId !== principal.userId) {
    throw new InvookError("E_NOT_FOUND", `Render ${input.renderId} does not exist`);
  }
  await platform.workflows.cancel({ kind: "render", id: render.id });
  if (render.status === "pending" || render.status === "running") {
    await platform.renders.update(render.id, { status: "cancelled", updatedAt: platform.now() });
  }
  return { renderId: render.id, status: "cancelled" };
}

async function sceneContents(platform: Platform, document: ProjectDocument) {
  const scenes = [];
  for (const scene of document.scenes) {
    const files = [];
    for (const file of scene.files) {
      const stored = await platform.blobs.get(sceneKey(file.hash));
      files.push({ path: file.path, content: stored ? new TextDecoder().decode(stored.body) : "" });
    }
    scenes.push({ id: scene.id, files });
  }
  return scenes;
}
