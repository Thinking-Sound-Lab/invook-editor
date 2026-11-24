// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createLocalPlatform } from "./local.js";

const origin = "http://127.0.0.1:3000";

async function rpc(
  app: ReturnType<typeof createApp>,
  token: string,
  method: string,
  params: unknown,
  id: number,
): Promise<{ status: number; body: unknown }> {
  const response = await app.request("/mcp", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      origin,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

describe("MCP tools", () => {
  it("lists tools and runs the graphics loop's calls", async () => {
    const platform = createLocalPlatform({ origin, uploadSecret: "secret" });
    const app = createApp({ platform, dev: true, origin });
    const key = (await (
      await app.request("/v1/dev/keys", { method: "POST", body: "{}" })
    ).json()) as { token: string };
    const listed = await rpc(app, key.token, "tools/list", {}, 1);
    expect(listed.status).toBe(200);
    const names = JSON.stringify(listed.body);
    expect(names).toContain("create_project");
    expect(names).toContain("render_frames");

    const created = await rpc(
      app,
      key.token,
      "tools/call",
      { name: "create_project", arguments: { name: "MCP" } },
      2,
    );
    expect(created.status).toBe(200);
    const createdText = JSON.stringify(created.body);
    expect(createdText).toContain("prj_");

    const projectId = /prj_[a-z0-9_]+/.exec(createdText)?.[0];
    expect(projectId).toBeTruthy();
    const edited = await rpc(
      app,
      key.token,
      "tools/call",
      {
        name: "edit_timeline",
        arguments: {
          projectId,
          ops: [
            { op: "addTrack", id: "v1", kind: "video" },
            {
              op: "addClip",
              trackId: "v1",
              clip: { type: "text", text: "Title", start: 0, duration: 2 },
            },
          ],
        },
      },
      3,
    );
    expect(edited.status).toBe(200);
    expect(JSON.stringify(edited.body)).toContain("revision");

    const frames = await rpc(
      app,
      key.token,
      "tools/call",
      { name: "render_frames", arguments: { projectId, times: [0, 1], width: 8 } },
      4,
    );
    expect(frames.status).toBe(200);
    expect(JSON.stringify(frames.body)).toContain("base64");

    const who = await rpc(app, key.token, "tools/call", { name: "whoami", arguments: {} }, 5);
    expect(who.status).toBe(200);
    expect(JSON.stringify(who.body)).toContain("user");
  });
});
