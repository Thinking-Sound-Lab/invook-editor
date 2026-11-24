// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import {
  resolve,
  type AssetResolver,
  type ProjectDocument,
  type RenderGraph,
  type ResolvedAsset,
} from "@invook/timeline";
import type { ServedFile } from "./server/loopback.js";

const require = createRequire(import.meta.url);

export type LocalAsset = {
  kind: ResolvedAsset["kind"];
  path?: string;
  bytes?: Uint8Array;
  mediaType?: string;
  hasAlpha?: boolean;
  width?: number;
  height?: number;
  duration?: number;
  fps?: ResolvedAsset["fps"];
  frameCount?: number;
  hasAudio?: boolean;
  /** 0-based sequence frames. Render reads these instead of a proxy. */
  frames?: readonly { index: number; bytes: Uint8Array }[];
  /** Preview proxy, when it is not the original file. */
  proxyBytes?: Uint8Array;
  proxyPath?: string;
  /** Extracted soundtrack. The picture proxy is silent. */
  audioBytes?: Uint8Array;
  audioPath?: string;
};

export type RenderSource = {
  document: ProjectDocument;
  assets: Record<string, LocalAsset>;
  scenes: Record<string, Record<string, string>>;
};

export async function prepareComposition(
  source: RenderSource,
  origin: string,
  files: Map<string, ServedFile>,
  scale = 1,
): Promise<{ graph: RenderGraph; notes: string[]; html: string; payload: PagePayload }> {
  const resolver: AssetResolver = (assetId) => {
    const asset = source.assets[assetId];
    if (!asset) return undefined;
    const original = `${origin}/assets/${encodeURIComponent(assetId)}`;
    const proxy =
      asset.proxyBytes || asset.proxyPath
        ? `${origin}/proxies/${encodeURIComponent(assetId)}`
        : undefined;
    const soundtrack =
      asset.audioBytes || asset.audioPath
        ? `${origin}/audio/${encodeURIComponent(assetId)}`
        : undefined;
    return {
      id: assetId,
      kind: asset.kind,
      url: proxy ?? original,
      ...(soundtrack || proxy ? { audioUrl: soundtrack ?? original } : {}),
      ...(asset.hasAlpha !== undefined ? { hasAlpha: asset.hasAlpha } : {}),
      ...(asset.width !== undefined ? { width: asset.width } : {}),
      ...(asset.height !== undefined ? { height: asset.height } : {}),
      ...(asset.duration !== undefined ? { duration: asset.duration } : {}),
      ...(asset.fps !== undefined ? { fps: asset.fps } : {}),
      ...(asset.frameCount !== undefined ? { frameCount: asset.frameCount } : {}),
      ...(asset.hasAudio !== undefined ? { hasAudio: asset.hasAudio } : {}),
    };
  };
  const graph = resolve(source.document, resolver);
  for (const [assetId, asset] of Object.entries(source.assets)) {
    if (asset.bytes || asset.path) {
      const body = asset.bytes ? Buffer.from(asset.bytes) : await readFile(asset.path ?? "");
      files.set(`/assets/${encodeURIComponent(assetId)}`, {
        body,
        type: asset.mediaType ?? "application/octet-stream",
      });
    }
    if (asset.proxyBytes || asset.proxyPath) {
      const proxy = asset.proxyBytes
        ? Buffer.from(asset.proxyBytes)
        : await readFile(asset.proxyPath ?? "");
      files.set(`/proxies/${encodeURIComponent(assetId)}`, { body: proxy, type: "video/mp4" });
    }
    if (asset.audioBytes || asset.audioPath) {
      const audio = asset.audioBytes
        ? Buffer.from(asset.audioBytes)
        : await readFile(asset.audioPath ?? "");
      const wav = audio[0] === 0x52 && audio[1] === 0x49 && audio[2] === 0x46 && audio[3] === 0x46;
      files.set(`/audio/${encodeURIComponent(assetId)}`, {
        body: audio,
        type: wav ? "audio/wav" : "audio/mp4",
      });
    }
  }
  const scenes: Record<string, { html: string; css: string; moduleUrl?: string }> = {};
  for (const scene of source.document.scenes) {
    const provided = source.scenes[scene.id] ?? {};
    for (const file of scene.files) {
      const content = provided[file.path];
      if (content === undefined) {
        throw new Error(`Scene ${scene.id} is missing ${file.path}.`);
      }
      const hash = createHash("sha256").update(content).digest("hex");
      if (hash !== file.hash) {
        throw new Error(`Scene ${scene.id} ${file.path} does not match its content hash.`);
      }
      if (file.path.endsWith(".js") || file.path.endsWith(".mjs")) {
        files.set(`/scenes/${scene.id}/${file.path}`, {
          body: Buffer.from(content),
          type: "text/javascript; charset=utf-8",
        });
      }
    }
    const html = provided["scene.html"] ?? "";
    const css = provided["scene.css"] ?? "";
    const moduleUrl =
      provided["scene.js"] !== undefined ? `${origin}/scenes/${scene.id}/scene.js` : undefined;
    scenes[scene.id] = {
      html,
      css,
      ...(moduleUrl ? { moduleUrl } : {}),
    };
  }
  const font = await readFile(interFontPath());
  files.set("/fonts/inter-latin-400-normal.woff2", { body: font, type: "font/woff2" });
  const payload = {
    graph,
    scenes,
    assets: Object.fromEntries(
      Object.keys(source.assets).map((id) => [id, `${origin}/assets/${encodeURIComponent(id)}`]),
    ),
  };
  const notes = graph.audio.some((source) => !source.muted && source.volume > 0)
    ? ["Audio is mixed to 48 kHz stereo AAC."]
    : [];
  return { graph, notes, html: compositionHtml(payload, graph, scale), payload };
}

const importMap = `{
  "imports": {
    "@invook/scene-kit": "/runtime/scene-kit.js",
    "animejs": "/runtime/vendor/animejs.js",
    "motion": "/runtime/vendor/motion.js",
    "lottie-web": "/runtime/vendor/lottie-web.js",
    "three": "/runtime/vendor/three.js",
    "d3": "/runtime/vendor/d3.js"
  }
}`;

export function compositionHtml(
  payload: unknown,
  graph: { background: string; width: number; height: number },
  scale = 1,
): string {
  const json = JSON.stringify(payload).replaceAll("<", "\\u003c");
  const zoom = scale === 1 ? "" : ` zoom: ${scale};`;
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(importMap)}">
<style>
  html, body { margin: 0; padding: 0; width: ${graph.width}px; height: ${graph.height}px; overflow: hidden; background: ${cssColor(graph.background)};${zoom} }
  @font-face { font-family: "Invook Inter"; src: url("/fonts/inter-latin-400-normal.woff2") format("woff2"); font-weight: 400; font-style: normal; font-display: block; }
</style>
<script type="importmap">${importMap}</script>
</head>
<body>
<div id="invook-root"></div>
<script id="invook-project" type="application/json">${json}</script>
<script type="module" src="/runtime/page.js"></script>
</body>
</html>
`;
}

type PagePayload = {
  graph: RenderGraph;
  scenes: Record<string, { html: string; css: string; moduleUrl?: string }>;
  assets: Record<string, string>;
};

export function previewHtml(
  payload: PagePayload,
  graph: { background: string; width: number; height: number },
  scale = 1,
): string {
  const json = JSON.stringify(payload).replaceAll("<", "\\u003c");
  const zoom = scale === 1 ? "" : ` zoom: ${scale};`;
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${previewContentSecurityPolicy(importMap)}">
<style>
  html, body { margin: 0; padding: 0; width: ${graph.width}px; height: ${graph.height}px; overflow: hidden; background: ${cssColor(graph.background)};${zoom} }
  @font-face { font-family: "Invook Inter"; src: url("/fonts/inter-latin-400-normal.woff2") format("woff2"); font-weight: 400; font-style: normal; font-display: block; }
</style>
<script type="importmap">${importMap}</script>
</head>
<body>
<div id="invook-root"></div>
<script id="invook-project" type="application/json">${json}</script>
<script type="module" src="/runtime/preview.js"></script>
</body>
</html>
`;
}

function previewContentSecurityPolicy(script: string): string {
  const hash = createHash("sha256").update(script).digest("base64");
  return [
    "default-src 'none'",
    `script-src 'self' 'sha256-${hash}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "worker-src 'none'",
  ].join("; ");
}

function contentSecurityPolicy(script: string): string {
  const hash = createHash("sha256").update(script).digest("base64");
  return [
    "default-src 'none'",
    `script-src 'self' 'sha256-${hash}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "media-src 'none'",
    "connect-src 'none'",
    "worker-src 'none'",
  ].join("; ");
}

function cssColor(value: string): string {
  if (!/^#[0-9a-fA-F]{3,8}$/.test(value))
    throw new Error("The composition background must be a hex colour.");
  return value;
}

function interFontPath(): string {
  const packageJson = require.resolve("@fontsource/inter/package.json");
  return join(dirname(packageJson), "files", "inter-latin-400-normal.woff2");
}
