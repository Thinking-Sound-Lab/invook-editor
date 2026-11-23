// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createRuntime, installClock, type SceneBundle } from "@invook/runtime";
import type { RenderGraph } from "@invook/timeline";
import { createPreview, type PreviewMeasurement } from "./preview.js";

type PageScene = {
  html: string;
  css: string;
  moduleUrl?: string;
};

type PagePayload = {
  graph: RenderGraph;
  scenes: Record<string, PageScene>;
  assets: Record<string, string>;
  preRollFrames?: number;
};

declare global {
  interface Window {
    __invook?: {
      ready: boolean;
      seek(frame: number): Promise<void>;
      play(): Promise<void>;
      pause(): void;
      measure(): PreviewMeasurement;
    };
  }
}

const nativeFrame = window.requestAnimationFrame.bind(window);
const cancelNativeFrame = window.cancelAnimationFrame.bind(window);

const payloadNode = document.getElementById("invook-project");
const root = document.getElementById("invook-root");
if (!payloadNode || !root) {
  throw new Error("The composition document is missing its runtime nodes.");
}

const payload = JSON.parse(payloadNode.textContent ?? "") as PagePayload;
const clock = installClock(window);
const scenes: Record<string, SceneBundle> = {};
for (const [id, scene] of Object.entries(payload.scenes)) {
  const bundle: SceneBundle = { html: scene.html, css: scene.css };
  if (scene.moduleUrl) {
    const moduleUrl = scene.moduleUrl;
    bundle.loadModule = () => import(moduleUrl);
  }
  scenes[id] = bundle;
}

const runtime = createRuntime({
  document,
  root,
  graph: payload.graph,
  scenes,
  assets: payload.assets,
  ...(payload.preRollFrames !== undefined ? { preRollFrames: payload.preRollFrames } : {}),
  clock,
  mode: "preview",
});

const context = new AudioContext({ sampleRate: 48_000 });

const preview = await createPreview({
  runtime,
  graph: payload.graph,
  context,
  scheduleFrame: nativeFrame,
  cancelFrame: cancelNativeFrame,
  loadBuffer: async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load audio ${url}`);
    const bytes = await response.arrayBuffer();
    return context.decodeAudioData(bytes.slice(0));
  },
});

window.__invook = {
  ready: true,
  seek: (frame) => preview.seek(frame),
  play: () => preview.play(),
  pause: () => preview.pause(),
  measure: () => preview.measure(),
};
