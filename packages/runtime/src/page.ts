// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { RenderGraph } from "@invook/timeline";
import { installClock } from "./clock.js";
import { createRuntime, type SceneBundle } from "./stage.js";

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
    };
  }
}

const payloadNode = document.getElementById("invook-project");
const root = document.getElementById("invook-root");
if (!payloadNode || !root)
  throw new Error("The composition document is missing its runtime nodes.");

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
});

window.__invook = {
  ready: true,
  seek: (frame) => runtime.seek(frame),
};
