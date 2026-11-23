// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeRgbaPng } from "../../../tests/golden/png.ts";

const here = dirname(fileURLToPath(import.meta.url));

const sceneHtml = `<div class="card"><p class="label">{{label}}</p><div class="bar"></div></div>\n`;
const sceneCss = `.card { position: absolute; left: 12px; bottom: 12px; }
.label { margin: 0; color: #f4f1ea; font-family: "Invook Inter", sans-serif; font-size: 18px; animation: rise 500ms linear both; }
.bar { height: 10px; background: #3dd6c6; }
@keyframes rise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
`;
const sceneJs = `import { defineScene, interpolate } from "@invook/scene-kit";
export default defineScene({
  duration: 0.5,
  params: { label: { type: "string", default: "Scene" } },
  setup(ctx) {
    const bar = ctx.root.querySelector(".bar");
    ctx.onFrame((time) => {
      if (!(bar instanceof HTMLElement)) return;
      bar.style.width = interpolate(time, [0, 0.5], [8, 120]) + "px";
    });
  },
});
`;

function sha256(content) {
  return createHash("sha256").update(content).digest("hex");
}

function markPng() {
  const size = 48;
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const inside = x >= 8 && x < 40 && y >= 8 && y < 40;
      const offset = (y * size + x) * 4;
      rgba[offset] = inside ? 61 : 0;
      rgba[offset + 1] = inside ? 214 : 0;
      rgba[offset + 2] = inside ? 198 : 0;
      rgba[offset + 3] = inside ? 255 : 0;
    }
  }
  return encodeRgbaPng(size, size, rgba);
}

const identity = { x: 0, y: 0, scale: 1, rotation: 0 };
const none = { kind: "none" };
const media = { sourceIn: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0 };
const flags = { muted: false, hidden: false, locked: false };

const document = {
  id: "graphics",
  schemaVersion: 1,
  revision: 1,
  settings: {
    width: 320,
    height: 180,
    fps: { numerator: 24, denominator: 1 },
    background: "#1b2433",
  },
  tracks: [
    {
      id: "base",
      kind: "overlay",
      ...flags,
      clips: [
        {
          id: "panel",
          type: "shape",
          shape: "rect",
          fill: "#e24a4a",
          width: 100,
          height: 64,
          start: 0,
          duration: 12,
          transform: { x: 28, y: 58, scale: 1, rotation: 0 },
          opacity: 1,
          enter: none,
          exit: none,
        },
      ],
    },
    {
      id: "media",
      kind: "overlay",
      ...flags,
      clips: [
        {
          id: "mark",
          type: "image",
          assetId: "mark",
          start: 0,
          duration: 12,
          transform: { x: 226, y: 54, scale: 1.5, rotation: 0 },
          opacity: 1,
          enter: none,
          exit: none,
          ...media,
        },
      ],
    },
    {
      id: "type",
      kind: "overlay",
      ...flags,
      clips: [
        {
          id: "title",
          type: "text",
          text: "Invook",
          fontFamily: "Invook Inter",
          fontSize: 42,
          fill: "#f4f1ea",
          align: "center",
          start: 0,
          duration: 12,
          transform: { x: 0, y: 8, scale: 1, rotation: 0 },
          opacity: 1,
          enter: { kind: "fade", duration: 8 },
          exit: none,
        },
      ],
    },
    {
      id: "code",
      kind: "overlay",
      ...flags,
      clips: [
        {
          id: "lower",
          type: "scene",
          sceneId: "lower",
          start: 0,
          duration: 12,
          params: { label: "Scene" },
          transform: identity,
          opacity: 1,
          enter: none,
          exit: none,
        },
      ],
    },
  ],
  scenes: [
    {
      id: "lower",
      name: "Lower third",
      duration: 12,
      files: [
        { path: "scene.html", hash: sha256(sceneHtml) },
        { path: "scene.css", hash: sha256(sceneCss) },
        { path: "scene.js", hash: sha256(sceneJs) },
      ],
    },
  ],
  subtitleTracks: [],
};

const project = {
  document,
  assets: {
    mark: {
      kind: "image",
      path: "functions/render/sample/mark.png",
      mediaType: "image/png",
      hasAlpha: true,
      width: 48,
      height: 48,
    },
  },
  scenes: {
    lower: { "scene.html": sceneHtml, "scene.css": sceneCss, "scene.js": sceneJs },
  },
};

await writeFile(join(here, "mark.png"), markPng());
await writeFile(join(here, "project.json"), `${JSON.stringify(project, null, 2)}\n`);
