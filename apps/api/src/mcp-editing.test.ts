// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { silentLogger } from "./log.js";
import { createLocalPlatform } from "./local.js";

const origin = "http://127.0.0.1:3000";

type McpContent = { type: string; text?: string; data?: string; mimeType?: string };
type McpResult = { content: McpContent[]; isError?: boolean };

describe("editing over MCP", () => {
  it("finds the upload, cuts its pause, renders, and plays the render from a signed link", async () => {
    const platform = createLocalPlatform({ origin, uploadSecret: "secret" });
    const app = createApp({
      logger: silentLogger,
      platform,
      dev: true,
      origin,
      webOrigin: "http://127.0.0.1:5174",
      uploadSecret: "secret",
      speech: null,
    });
    const key = (await (
      await app.request("/v1/dev/keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ displayName: "Ada" }),
      })
    ).json()) as { token: string };
    const auth = { authorization: `Bearer ${key.token}`, "content-type": "application/json" };
    let id = 0;
    const call = async (name: string, args: Record<string, unknown>): Promise<McpResult> => {
      id += 1;
      const response = await app.request("/mcp", {
        method: "POST",
        headers: { ...auth, accept: "application/json, text/event-stream" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      });
      expect(response.status).toBe(200);
      return ((await response.json()) as { result: McpResult }).result;
    };
    const textOf = (result: McpResult) => result.content.find((item) => item.type === "text")?.text;

    const project = (await call("create_project", { name: "Talk" })).content[0]?.text ?? "";
    const projectId = (JSON.parse(project) as { projectId: string }).projectId;

    const empty = await call("list_sources", { projectId });
    expect(textOf(empty)).toContain(`http://127.0.0.1:5174/upload?project=${projectId}`);

    const source = await toneWithPause();
    const upload = (await (
      await app.request(`/v1/projects/${projectId}/uploads`, {
        method: "POST",
        headers: auth,
        body: JSON.stringify({
          filename: "talk.mp4",
          sizeBytes: source.byteLength,
          contentType: "video/mp4",
        }),
      })
    ).json()) as { assetId: string; uploadUrl: string };
    const putUrl = new URL(upload.uploadUrl);
    await app.request(`${putUrl.pathname}${putUrl.search}`, {
      method: "PUT",
      headers: { "content-type": "video/mp4" },
      body: source,
    });
    await app.request(`/v1/assets/${upload.assetId}/complete`, {
      method: "POST",
      headers: auth,
      body: "{}",
    });

    const listed = textOf(await call("list_sources", { projectId }));
    expect(listed).toContain("s1: talk.mp4");
    expect(listed).toContain("Word times: not configured");

    const cut = await call("rough_cut", { projectId, sourceId: "s1" });
    expect(cut.isError).toBeUndefined();
    expect(textOf(cut)).toContain("from the sound level");
    expect(textOf(cut)).toMatch(/Saved revision 1\. The cut is 0:02\.\d long \(was 0:03\.5\)/);

    // The timeline is saved with the project, so a later call sees the cut.
    expect(textOf(await call("get_timeline", { projectId }))).toContain("Revision 1,");

    const sheet = await call("contact_sheet", { projectId, sourceId: "s1", start: 0, end: 3 });
    expect(
      sheet.content.some((item) => item.type === "image" && item.mimeType === "image/jpeg"),
    ).toBe(true);

    const missing = await call("get_transcript", { projectId, sourceId: "s9" });
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toContain("There is no source called s9");

    const rendered = textOf(await call("render", { projectId })) ?? "";
    const link = /(http:\/\/127\.0\.0\.1:3000\/v1\/media\/\S+)/.exec(rendered)?.[1];
    expect(link).toBeDefined();
    const media = await app.request(link!.replace(origin, ""));
    expect(media.status).toBe(200);
    expect(media.headers.get("content-type")).toContain("video/mp4");
    expect((await media.arrayBuffer()).byteLength).toBeGreaterThan(200);
    const forged = await app.request(
      link!.replace(origin, "").replace(/token=[^&]+/, "token=forged"),
    );
    expect(forged.status).toBe(401);

    // The render is a library video, not a new source.
    expect(textOf(await call("list_sources", { projectId }))).not.toContain("s2:");

    const rest = await app.request(`/v1/projects/${projectId}/edit/find_silences`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ sourceId: "s1" }),
    });
    expect(rest.status).toBe(200);
    expect(((await rest.json()) as { text: string }).text).toContain("pauses in s1");

    const stranger = (await (
      await app.request("/v1/dev/keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ displayName: "Eve" }),
      })
    ).json()) as { token: string };
    const denied = await app.request(`/v1/projects/${projectId}/edit/list_sources`, {
      method: "POST",
      headers: { authorization: `Bearer ${stranger.token}`, "content-type": "application/json" },
      body: "{}",
    });
    expect(denied.status).toBe(404);
  });
});

/** 3.5 s of picture with a tone that stops from 1 s to 2.5 s. */
async function toneWithPause(): Promise<Uint8Array> {
  const directory = await mkdtemp(join(tmpdir(), "invook-mcp-edit-"));
  try {
    const output = join(directory, "talk.mp4");
    const result = await ffmpeg([
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=c=blue:s=160x90:d=3.5:r=30",
      "-f",
      "lavfi",
      "-i",
      "aevalsrc=if(between(t\\,1\\,2.5)\\,0\\,0.5*sin(440*2*PI*t)):s=44100:d=3.5",
      "-shortest",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      output,
    ]);
    if (result.code !== 0) {
      throw new Error(result.stderr.slice(-400));
    }
    return new Uint8Array(await readFile(output));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function ffmpeg(args: readonly string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.INVOOK_FFMPEG || "ffmpeg", [...args], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    const stderr: Buffer[] = [];
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stderr: Buffer.concat(stderr).toString("utf8") });
    });
  });
}
