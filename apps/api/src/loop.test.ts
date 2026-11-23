// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";

describe("local API loop", () => {
  it("builds a 30 second graphics video and checks frames", async () => {
    const app = createApp({ dev: true, origin: "http://127.0.0.1:8787" });
    const key = await app.request("/v1/dev/keys", {
      method: "POST",
      body: JSON.stringify({ email: "agent@example.com" }),
    });
    expect(key.status).toBe(200);
    const token = ((await key.json()) as { token: string }).token;
    const auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };

    const created = await app.request("/v1/projects", {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ name: "Thirty seconds", width: 1920, height: 1080, fps: 30 }),
    });
    const project = (await created.json()) as { projectId: string };
    const written = await app.request(`/v1/projects/${project.projectId}/scenes`, {
      method: "PUT",
      headers: auth,
      body: JSON.stringify({
        name: "Title",
        duration: 30,
        files: [{ path: "scene.html", content: "<main>Hello</main>" }],
      }),
    });
    expect(written.status).toBe(200);
    const scene = (await written.json()) as { sceneId: string };
    const edited = await app.request(`/v1/projects/${project.projectId}/ops`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        ops: [
          { op: "addTrack", id: "graphics", kind: "overlay" },
          {
            op: "addClip",
            trackId: "graphics",
            clip: { type: "scene", sceneId: scene.sceneId, start: 0, duration: 30 },
          },
        ],
      }),
    });
    expect(edited.status).toBe(200);

    const frames = await app.request(`/v1/projects/${project.projectId}/frames`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ times: [0, 15, 29.9], width: 8 }),
    });
    const first = (await frames.json()) as { frames: { base64: string }[] };
    expect(new Set(first.frames.map((frame) => frame.base64)).size).toBe(3);

    const patched = await app.request(`/v1/scenes/${scene.sceneId}/patch`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        path: "scene.html",
        edits: [{ oldText: "Hello", newText: "Goodbye" }],
      }),
    });
    expect(patched.status).toBe(200);
    const again = await app.request(`/v1/projects/${project.projectId}/frames`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ times: [15], width: 8 }),
    });
    const second = (await again.json()) as { frames: { base64: string }[] };
    expect(second.frames[0]?.base64).not.toBe(first.frames[1]?.base64);

    const started = await app.request(`/v1/projects/${project.projectId}/renders`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ preset: "draft" }),
    });
    const render = (await started.json()) as { renderId: string };
    const finished = await app.request(`/v1/renders/${render.renderId}?waitSeconds=2`, {
      headers: auth,
    });
    expect(await finished.json()).toMatchObject({
      status: "completed",
      engine: "schematic-stand-in",
    });
  });

  it("answers whoami over MCP", async () => {
    const app = createApp({ dev: true, origin: "http://127.0.0.1:8787" });
    const key = await app.request("/v1/dev/keys", { method: "POST", body: JSON.stringify({}) });
    const token = ((await key.json()) as { token: string }).token;
    const response = await app.request("/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "whoami", arguments: {} },
      }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(JSON.stringify(body)).toContain("maxUploadBytes");
  });

  it("requires a credential and refuses a foreign origin", async () => {
    const app = createApp({ origin: "http://127.0.0.1:8787" });
    const missing = await app.request("/v1/whoami");
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toContain("resource_metadata");
    const mcp = await app.request("/mcp", {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: "{}",
    });
    expect(mcp.status).toBe(403);
  });
});
