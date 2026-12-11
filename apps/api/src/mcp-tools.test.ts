// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { silentLogger } from "./log.js";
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
  it("lists the editing tools and creates a project", async () => {
    const platform = createLocalPlatform({ origin, uploadSecret: "secret" });
    const app = createApp({ logger: silentLogger, platform, dev: true, origin });
    const key = (await (
      await app.request("/v1/dev/keys", { method: "POST", body: "{}" })
    ).json()) as { token: string };
    const listed = await rpc(app, key.token, "tools/list", {}, 1);
    expect(listed.status).toBe(200);
    const names = JSON.stringify(listed.body);
    expect(names).toContain("create_project");
    for (const removed of ['"trim"', '"drop_span"', '"export_cut"', "render_frames"]) {
      expect(names).not.toContain(removed);
    }
    for (const editing of [
      "list_sources",
      "rough_cut",
      "edit_timeline",
      "get_timeline",
      "render",
    ]) {
      expect(names).toContain(editing);
    }
    const resources = await rpc(app, key.token, "resources/list", {}, 4);
    expect(resources.status).toBe(200);
    const resourceText = JSON.stringify(resources.body);
    expect(resourceText).toContain("invook://guide/editing");
    expect(resourceText).not.toContain("invook://schema/project");
    expect(resourceText).not.toContain("tracks");

    const created = await rpc(
      app,
      key.token,
      "tools/call",
      { name: "create_project", arguments: { name: "MCP" } },
      2,
    );
    expect(created.status).toBe(200);
    expect(JSON.stringify(created.body)).toContain("prj_");

    const who = await rpc(app, key.token, "tools/call", { name: "whoami", arguments: {} }, 3);
    expect(who.status).toBe(200);
    const whoText = JSON.stringify(who.body);
    expect(whoText).toContain("user");
    expect(whoText).not.toContain("maxSequenceFrames");
    expect(whoText).not.toContain("tracks");
  });
});
