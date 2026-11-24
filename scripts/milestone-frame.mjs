#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { writeFile } from "node:fs/promises";

const origin = process.env.INVOOK_ORIGIN ?? "http://127.0.0.1:3000";
const out =
  process.env.FRAME_OUT ??
  "/cursor/stores/bc-5b261d38-1849-4a8b-8317-d4b4e9d592c5/media/milestone-2-frame.png";

const scene = `<!doctype html>
<meta charset="utf-8">
<style>
  html, body { margin: 0; height: 100%; background: #102018; color: #f4efe4; font-family: Liberation Sans, sans-serif; }
  main { height: 100%; display: flex; align-items: center; justify-content: center; }
  .card { width: 64%; padding: 48px; background: #e85d04; border-radius: 24px; }
  h1 { margin: 0 0 12px; font-size: 72px; }
  p { margin: 0; font-size: 32px; }
</style>
<main><section class="card"><h1>Invook</h1><p>30 second graphics timeline</p></section></main>`;

const key = await post("/v1/dev/keys", {});
const token = key.token;
let id = 1;
const created = await tool("create_project", { name: "Milestone 2" });
const projectId = created.projectId;
const written = await tool("write_scene", {
  projectId,
  name: "Title",
  duration: 30,
  files: [{ path: "scene.html", content: scene }],
});
await tool("edit_timeline", {
  projectId,
  ops: [
    { op: "addTrack", id: "graphics", kind: "overlay" },
    {
      op: "addClip",
      trackId: "graphics",
      clip: { type: "scene", sceneId: written.sceneId, start: 0, duration: 30 },
    },
  ],
});
const validation = await tool("validate_project", { projectId });
const rendered = await tool("render_frames", { projectId, times: [1], width: 960 });
const frame = rendered.frames?.[0];
if (!frame?.base64) {
  throw new Error(`render_frames returned no PNG: ${JSON.stringify(rendered)}`);
}
const bytes = Buffer.from(frame.base64, "base64");
if (bytes.length < 8 || bytes[0] !== 0x89 || bytes.toString("ascii", 1, 4) !== "PNG") {
  throw new Error("the returned frame is not a PNG");
}
await writeFile(out, bytes);
console.log(
  JSON.stringify({
    projectId,
    revision: rendered.revision,
    errors: validation.errors,
    warnings: validation.warnings,
    bytes: bytes.length,
    out,
  }),
);

async function tool(name, args) {
  const body = await rpc("tools/call", { name, arguments: args });
  const text = body?.result?.content?.[0]?.text;
  if (!text) {
    throw new Error(`${name} failed: ${JSON.stringify(body)}`);
  }
  const parsed = JSON.parse(text);
  if (body.result.isError) {
    throw new Error(`${name}: ${text}`);
  }
  return parsed;
}

async function post(path, payload) {
  const response = await fetch(`${origin}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(`${path} ${response.status} ${await response.text()}`);
  }
  return response.json();
}

async function rpc(method, params) {
  const response = await fetch(`${origin}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      origin,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: id++, method, params }),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`/mcp ${response.status} ${text}`);
  }
  const dataLine = text.startsWith("event:")
    ? text.split("\n").find((line) => line.startsWith("data:"))
    : text;
  return JSON.parse(dataLine?.replace(/^data:\s*/, "") ?? text);
}
