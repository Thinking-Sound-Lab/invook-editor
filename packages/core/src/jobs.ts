// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { JobRef } from "@invook/ports";
import { MAX_SEQUENCE_FRAMES, frameRate, projectDurationFrames } from "@invook/schema";
import type { Platform } from "./platform.js";
import { planDocumentRender } from "./render-plan.js";
import { sceneKey } from "./services.js";

export async function runJob(platform: Platform, job: JobRef): Promise<void> {
  if (job.kind === "ingest") {
    await runIngest(platform, job.id);
    return;
  }
  if (job.kind === "import-url") {
    await runImport(platform, job.id);
    return;
  }
  if (job.kind === "render") {
    await runRender(platform, job.id);
    return;
  }
  throw new Error("Transcription is not part of this milestone");
}

export async function runIngest(platform: Platform, assetId: string): Promise<void> {
  const asset = await platform.assets.get(assetId);
  if (!asset || asset.status === "ready" || asset.status === "failed") {
    return;
  }
  try {
    if (!asset.originalKey) {
      throw new Error("The asset has no original object");
    }
    const stored = await platform.blobs.get(asset.originalKey);
    if (!stored) {
      throw new Error("The original object is missing");
    }
    const probed = await platform.media.ingest({
      filename: asset.filename,
      contentType: stored.contentType || asset.contentType,
      bytes: stored.body,
      sequence: asset.kind === "sequence" && asset.fps ? { fps: asset.fps.numerator } : null,
    });
    if (probed.error) {
      throw new Error(probed.error);
    }
    let proxyKey = asset.proxyKey;
    for (const artifact of probed.artifacts ?? []) {
      if (artifact.role === "proxy") {
        proxyKey = `assets/${asset.projectId}/${asset.id}/proxy.mp4`;
        await platform.blobs.put(proxyKey, artifact.bytes, artifact.contentType);
      } else if (artifact.role === "audio") {
        await platform.blobs.put(
          `assets/${asset.projectId}/${asset.id}/audio.m4a`,
          artifact.bytes,
          artifact.contentType,
        );
      } else {
        await platform.blobs.put(
          `assets/${asset.projectId}/${asset.id}/frames/${artifact.name}`,
          artifact.bytes,
          artifact.contentType,
        );
      }
    }
    if (probed.frameCount !== null && probed.frameCount > MAX_SEQUENCE_FRAMES) {
      throw new Error(`An image sequence is limited to ${MAX_SEQUENCE_FRAMES} frames`);
    }
    const fps = probed.fps ?? (probed.kind === "sequence" ? frameRate(30) : null);
    await platform.assets.update(asset.id, {
      status: "ready",
      kind: probed.kind,
      contentType: stored.contentType || asset.contentType,
      sizeBytes: stored.size,
      durationFrames: probed.durationFrames,
      width: probed.width,
      height: probed.height,
      hasAudio: probed.hasAudio,
      hasAlpha: probed.hasAlpha,
      fps,
      frameCount: probed.frameCount,
      proxyKey,
      error: null,
      updatedAt: platform.now(),
    });
  } catch (error) {
    await platform.assets.update(asset.id, {
      status: "failed",
      error: error instanceof Error ? error.message : "Ingest failed",
      updatedAt: platform.now(),
    });
  }
}

export async function runImport(platform: Platform, assetId: string): Promise<void> {
  const asset = await platform.assets.get(assetId);
  if (!asset?.sourceUrl || !asset.originalKey) {
    return;
  }
  try {
    const fetched = await platform.media.fetchUrl({
      url: asset.sourceUrl,
      maxBytes: asset.kind === "sequence" ? 8 * 1024 * 1024 * 1024 : 2 * 1024 * 1024 * 1024,
    });
    await platform.blobs.put(asset.originalKey, fetched.bytes, fetched.contentType);
    await platform.assets.update(asset.id, {
      contentType: fetched.contentType,
      filename: asset.filename || fetched.filename,
      sizeBytes: fetched.bytes.byteLength,
      updatedAt: platform.now(),
    });
    await runIngest(platform, assetId);
  } catch (error) {
    await platform.assets.update(asset.id, {
      status: "failed",
      error: error instanceof Error ? error.message : "Import failed",
      updatedAt: platform.now(),
    });
  }
}

export async function runRender(platform: Platform, renderId: string): Promise<void> {
  const render = await platform.renders.get(renderId);
  if (!render || render.status === "cancelled" || render.status === "completed") {
    return;
  }
  try {
    const project = await platform.projects.get(render.projectId);
    if (!project) {
      throw new Error("The project no longer exists");
    }
    await platform.renders.update(render.id, { status: "running", updatedAt: platform.now() });
    const document = project.document;
    const duration = Math.max(1, projectDurationFrames(document));
    const scenes = [];
    const sceneText = [];
    for (const scene of document.scenes) {
      const files = [];
      let content = "";
      for (const file of scene.files) {
        const stored = await platform.blobs.get(sceneKey(file.hash));
        const text = stored ? new TextDecoder().decode(stored.body) : "";
        content += text;
        files.push({ path: file.path, content: text });
      }
      scenes.push({ id: scene.id, files });
      sceneText.push({ id: scene.id, content });
    }
    const plan = planDocumentRender(document, sceneText);
    const chunks =
      plan.chunks.length > 0 ? plan.chunks : [{ index: 0, frameStart: 0, frameEnd: duration }];
    const width =
      render.preset === "draft" ? 640 : render.preset === "720p" ? 1280 : document.settings.width;
    const still = await platform.render.renderStill({ document, frame: 0, width, scenes });
    const posterKey = `renders/${render.id}/poster.png`;
    await platform.blobs.put(posterKey, still.bytes, "image/png");
    const chunkKeys: string[] = [];
    for (const planned of chunks) {
      const current = await platform.renders.get(render.id);
      if (current?.status === "cancelled") {
        return;
      }
      const chunk = await platform.render.renderChunk({
        renderId: render.id,
        index: planned.index,
        frameStart: planned.frameStart,
        frameEnd: Math.max(planned.frameStart, planned.frameEnd),
        document,
        width,
        scenes,
      });
      if (chunk.bytes) {
        await platform.blobs.put(chunk.key, chunk.bytes, "image/png");
      }
      chunkKeys.push(chunk.key);
      await platform.renders.update(render.id, {
        progressCompleted: chunkKeys.length,
        progressTotal: chunks.length,
        updatedAt: platform.now(),
      });
      await platform.realtime.publish({
        topic: `render:${render.id}`,
        payload: { completed: chunkKeys.length, total: chunks.length },
      });
    }
    const hasAudio = document.tracks.some((track) =>
      track.clips.some((clip) => clip.type === "audio"),
    );
    const audio = hasAudio ? await platform.render.mixAudio({ renderId: render.id }) : undefined;
    const assembled = await platform.render.assemble({
      renderId: render.id,
      chunkKeys,
      ...(audio ? { audioKey: audio.key } : {}),
    });
    const outputKey = assembled.contentType === "video/mp4" ? assembled.key : posterKey;
    const contentType = outputKey === posterKey ? "image/png" : assembled.contentType;
    await platform.renders.update(render.id, {
      status: "completed",
      outputKey,
      contentType,
      progressCompleted: chunks.length,
      progressTotal: chunks.length,
      updatedAt: platform.now(),
    });
  } catch (error) {
    await platform.renders.update(render.id, {
      status: "failed",
      error: error instanceof Error ? error.message : "Render failed",
      updatedAt: platform.now(),
    });
  }
}
