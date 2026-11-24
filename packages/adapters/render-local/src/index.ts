// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash } from "node:crypto";
import type { RenderBackend, StillRequest } from "@invook/ports";
import { packageId as portsPackageId } from "@invook/ports";
import { renderDocumentStill, renderFrameRange } from "@invook/renderer";
import { encodeRgbPng } from "./png.js";

export const packageId = "@invook/render-local" as const;
export const adapterId = "render-local" as const;
export const dependsOn = [portsPackageId] as const;

export interface SpawnedProcess {
  (
    command: string,
    args: readonly string[],
    stdin: Uint8Array,
  ): Promise<{ readonly code: number; readonly stdout: Uint8Array; readonly stderr: string }>;
}

/**
 * Schematic stand-in, kept as a named test double behind RenderBackend.
 * The colour depends on the frame and the scene text. It does not draw HTML
 * and it does not start Chromium. Local development uses
 * {@link createChromiumRenderBackend}. See ADR 0029.
 */
export function createSchematicStandInBackend(): RenderBackend {
  return {
    async renderStill(input) {
      const digest = createHash("sha256").update(stillText(input)).digest();
      const width = Math.max(1, input.width);
      const height = Math.max(
        1,
        Math.round((width * input.document.settings.height) / input.document.settings.width),
      );
      const red = digest[0] ?? 0;
      const green = digest[1] ?? 0;
      const blue = digest[2] ?? 0;
      return {
        contentType: "image/png",
        bytes: encodeRgbPng(width, height, () => [red, green, blue]),
      };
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
        key: `renders/${input.renderId}/poster.png`,
        contentType: "image/png",
        byteLength: input.chunkKeys.length,
      };
    },
  };
}

/**
 * Real frames from `@invook/renderer` through the pinned chrome-headless-shell.
 * `renderStill` calls `renderDocumentStill`. A chunk calls `renderFrameRange`
 * for the half-open range `planRender` produced.
 */
export function createChromiumRenderBackend(): RenderBackend {
  return {
    async renderStill(input) {
      const still = await renderDocumentStill({
        document: input.document as Parameters<typeof renderDocumentStill>[0]["document"],
        frame: input.frame,
        width: input.width,
        scenes: input.scenes,
      });
      return { contentType: "image/png", bytes: still.bytes };
    },
    async renderChunk(input) {
      if (!input.document || !input.scenes || !input.width) {
        throw new Error("A Chromium chunk needs the project document, its scenes and a width.");
      }
      const captured = await renderFrameRange({
        document: input.document as Parameters<typeof renderFrameRange>[0]["document"],
        assets: {},
        scenes: Object.fromEntries(
          input.scenes.map((scene) => [
            scene.id,
            Object.fromEntries(scene.files.map((file) => [file.path, file.content])),
          ]),
        ),
        frameStart: input.frameStart,
        frameEnd: input.frameEnd,
        outputWidth: input.width,
      });
      const bytes = captured.pngs[0] ?? new Uint8Array();
      return {
        key: `renders/${input.renderId}/chunks/${input.index}.png`,
        byteLength: captured.pngs.reduce((total, png) => total + png.byteLength, 0),
        bytes,
      };
    },
    async mixAudio(input) {
      return { key: `renders/${input.renderId}/audio`, byteLength: 0 };
    },
    async assemble(input) {
      return {
        key: `renders/${input.renderId}/output.mp4`,
        contentType: "video/mp4",
        byteLength: input.chunkKeys.length,
      };
    },
  };
}

/** Runs the renderer container. `spawn` is injected so tests do not start Docker. */
export function createDockerRenderBackend(options: {
  readonly command: string;
  readonly spawn: SpawnedProcess;
}): RenderBackend {
  const run = async (method: string, body: unknown) => {
    const result = await options.spawn(
      options.command,
      [method],
      new TextEncoder().encode(JSON.stringify(body)),
    );
    if (result.code !== 0) {
      throw new Error(result.stderr || `Renderer exited ${result.code}`);
    }
    return result.stdout;
  };
  return {
    async renderStill(input) {
      const bytes = await run("still", input);
      if (bytes[0] !== 137) {
        throw new Error("The renderer did not return a PNG");
      }
      return { contentType: "image/png", bytes };
    },
    async renderChunk(input) {
      const bytes = await run("chunk", input);
      return {
        key: `renders/${input.renderId}/chunks/${input.index}`,
        byteLength: bytes.byteLength,
      };
    },
    async mixAudio(input) {
      const bytes = await run("audio", input);
      return { key: `renders/${input.renderId}/audio`, byteLength: bytes.byteLength };
    },
    async assemble(input) {
      const bytes = await run("assemble", input);
      const text = new TextDecoder().decode(bytes);
      const parsed = JSON.parse(text) as { key?: string; contentType?: string };
      return {
        key: parsed.key ?? `renders/${input.renderId}/output.mp4`,
        contentType: parsed.contentType ?? "video/mp4",
        byteLength: bytes.byteLength,
      };
    },
  };
}

function stillText(input: StillRequest): string {
  const scenes = input.scenes.map((scene) =>
    scene.files.map((file) => `${file.path}\n${file.content}`).join("\n"),
  );
  const text = input.document.tracks.flatMap((track) =>
    track.clips.map((clip) => (clip.type === "text" ? clip.text : clip.type)),
  );
  return JSON.stringify({ frame: input.frame, revision: input.document.revision, scenes, text });
}
