// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Principal } from "@invook/ports";
import { timeSampleFrames } from "@invook/renderer";
import { lintScene } from "@invook/scene-lint";
import { projectDurationFrames, secondsToFrames, type ProjectDocument } from "@invook/schema";
import type { ProjectDocument as TimelineDocument } from "@invook/timeline";
import { InvookError, type LintFinding } from "./errors.js";
import type { Platform } from "./platform.js";
import { planDocumentRender } from "./render-plan.js";
import { fromEngine, lintSceneFile } from "./scene-check.js";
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
        if (
          clip.type === "sequence" &&
          asset?.fps &&
          (asset.fps.numerator !== project.document.settings.fps.numerator ||
            asset.fps.denominator !== project.document.settings.fps.denominator)
        ) {
          warnings.push({
            severity: "warning",
            path: clip.id,
            message: `Sequence frame rate ${asset.fps.numerator}/${asset.fps.denominator} does not match the project. Matching rates look best.`,
          });
        }
      }
    }
  }
  for (const scene of project.document.scenes) {
    const loaded: { path: string; content: string }[] = [];
    for (const file of scene.files) {
      const stored = await platform.blobs.get(sceneKey(file.hash));
      if (!stored) {
        errors.push({
          severity: "error",
          path: scene.id,
          message: `Scene file ${file.path} is missing from storage`,
        });
        continue;
      }
      const content = new TextDecoder().decode(stored.body);
      loaded.push({ path: file.path, content });
      for (const finding of lintSceneFile(file.path, content)) {
        if (finding.message.startsWith("Scene paths")) {
          const named = { ...finding, path: scene.id, message: `${file.path}: ${finding.message}` };
          errors.push(named);
        }
      }
    }
    const lint = lintScene(loaded);
    for (const finding of lint.findings) {
      const named = {
        ...fromEngine(finding),
        path: scene.id,
        message: `${finding.file}: ${finding.message}`,
      };
      if (finding.severity === "error") {
        errors.push(named);
      } else {
        warnings.push(named);
      }
    }
  }
  const duration = projectDurationFrames(project.document);
  if (duration > 0) {
    const samples = [0, Math.floor(duration / 2), duration - 1];
    const scenes = await sceneContents(platform, project.document);
    if (platform.renderEngine === "chromium") {
      const timing = await timeSampleFrames({
        document: project.document as unknown as TimelineDocument,
        assets: {},
        scenes: Object.fromEntries(
          scenes.map((scene) => [
            scene.id,
            Object.fromEntries(scene.files.map((file) => [file.path, file.content])),
          ]),
        ),
        frames: samples,
        outputWidth: 1920,
      });
      if (timing.belowCpuLine) {
        const names = project.document.scenes.map((scene) => scene.id).join(", ") || "frames";
        warnings.push({
          severity: "warning",
          path: names,
          message: `Sample frames ran at ${timing.framesPerSecond.toFixed(2)} fps, below ${3} fps at 1920 wide. The CPU render will be slow and cost more. Use fewer filtered layers, a pre-blurred image, a smaller shader loop, or a smaller canvas scaled up.`,
        });
      }
    } else {
      const ordered = new Map<number, string>();
      for (const frame of samples) {
        const still = await platform.render.renderStill({
          document: project.document,
          frame,
          width: 8,
          scenes,
        });
        ordered.set(frame, still.bytes.join(","));
      }
      const shuffled = new Map<number, string>();
      for (const frame of shuffledFrames(samples)) {
        const still = await platform.render.renderStill({
          document: project.document,
          frame,
          width: 8,
          scenes,
        });
        shuffled.set(frame, still.bytes.join(","));
      }
      for (const frame of samples) {
        if (ordered.get(frame) !== shuffled.get(frame)) {
          errors.push({
            severity: "error",
            path: "seek-order",
            message: `Frame ${frame} changes when seeks arrive in a different order`,
          });
        }
      }
    }
  }
  return { errors, warnings };
}

function shuffledFrames(frames: readonly number[]): number[] {
  const copy = [...frames];
  let seed = 0x5eed;
  for (let index = copy.length - 1; index > 0; index -= 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const swap = seed % (index + 1);
    const left = copy[index];
    const right = copy[swap];
    if (left === undefined || right === undefined) {
      continue;
    }
    copy[index] = right;
    copy[swap] = left;
  }
  if (copy.every((frame, index) => frame === frames[index])) {
    const first = copy[0];
    const second = copy[1];
    if (first !== undefined && second !== undefined) {
      copy[0] = second;
      copy[1] = first;
    }
  }
  return copy;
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
  const sceneText = [];
  for (const scene of project.document.scenes) {
    let content = "";
    for (const file of scene.files) {
      const stored = await platform.blobs.get(sceneKey(file.hash));
      content += stored ? new TextDecoder().decode(stored.body) : "";
    }
    sceneText.push({ id: scene.id, content });
  }
  const plan = planDocumentRender(project.document, sceneText);
  await platform.renders.insert({
    id: renderId,
    projectId: project.id,
    ownerId: principal.userId,
    revision: project.document.revision,
    status: "pending",
    preset: input.preset ?? "1080p",
    format: "mp4",
    progressCompleted: 0,
    progressTotal: Math.max(1, plan.chunks.length),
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
