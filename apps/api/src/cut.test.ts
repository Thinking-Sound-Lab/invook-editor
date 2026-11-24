// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createLocalPlatform } from "./local.js";

describe("cut chat", () => {
  it("uploads a phone video, cuts it, and returns a shorter file", async () => {
    const origin = "http://127.0.0.1:3000";
    const platform = createLocalPlatform({ origin, uploadSecret: "secret" });
    const app = createApp({ platform, dev: true, origin, uploadSecret: "secret" });
    const key = (await (
      await app.request("/v1/dev/keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ displayName: "Ada" }),
      })
    ).json()) as { token: string };
    const auth = { authorization: `Bearer ${key.token}`, "content-type": "application/json" };
    const who = (await (await app.request("/v1/whoami", { headers: auth })).json()) as {
      user: { displayName: string };
    };
    expect(who.user.displayName).toBe("Ada");

    const project = (await (
      await app.request("/v1/projects", {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ name: "Cuts" }),
      })
    ).json()) as { projectId: string };
    const source = await colorClip(3);
    const upload = (await (
      await app.request(`/v1/projects/${project.projectId}/uploads`, {
        method: "POST",
        headers: auth,
        body: JSON.stringify({
          filename: "phone.mp4",
          sizeBytes: source.byteLength,
          contentType: "video/mp4",
        }),
      })
    ).json()) as { assetId: string; uploadUrl: string };
    const putUrl = new URL(upload.uploadUrl);
    const put = await app.request(`${putUrl.pathname}${putUrl.search}`, {
      method: "PUT",
      headers: { "content-type": "video/mp4" },
      body: source,
    });
    expect(put.status).toBe(200);
    expect(
      (
        await app.request(`/v1/assets/${upload.assetId}/complete`, {
          method: "POST",
          headers: auth,
          body: "{}",
        })
      ).status,
    ).toBe(200);

    const chat = await app.request("/v1/cut/chat", {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ assetId: upload.assetId, message: "cut 0:00 to 0:01" }),
    });
    expect(chat.status).toBe(200);
    const body = (await chat.json()) as {
      durationSeconds: number;
      mediaPath: string;
      filename: string;
      steps: { tool: string }[];
    };
    expect(body.steps.map((step) => step.tool)).toEqual(["trim", "export_cut"]);
    expect(body.durationSeconds).toBeLessThan(1.5);
    expect(body.filename.startsWith("cut-")).toBe(true);

    const media = await app.request(body.mediaPath, {
      headers: { authorization: auth.authorization },
    });
    expect(media.status).toBe(200);
    expect(media.headers.get("content-type")).toContain("video/mp4");
    const bytes = new Uint8Array(await media.arrayBuffer());
    expect(bytes.byteLength).toBeGreaterThan(200);
    const probed = await probeDuration(bytes);
    expect(probed).toBeLessThan(1.5);

    const listed = await app.request("/mcp", {
      method: "POST",
      headers: {
        authorization: auth.authorization,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        origin,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    const names = await listed.text();
    expect(names).toContain("trim");
    expect(names).toContain("drop_span");
    expect(names).toContain("export_cut");
    expect(names).toContain("create_project");
  });

  it("asks for a time range when no transcript is configured", async () => {
    const app = createApp({
      platform: createLocalPlatform({ origin: "http://127.0.0.1:3000", uploadSecret: "secret" }),
      dev: true,
      origin: "http://127.0.0.1:3000",
      uploadSecret: "secret",
    });
    const key = (await (
      await app.request("/v1/dev/keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ displayName: "Ada" }),
      })
    ).json()) as { token: string };
    const chat = await app.request("/v1/cut/chat", {
      method: "POST",
      headers: { authorization: `Bearer ${key.token}`, "content-type": "application/json" },
      body: JSON.stringify({
        assetId: "ast_missing",
        message: "cut the part where I say we will circle back",
      }),
    });
    expect(chat.status).toBe(400);
    const body = (await chat.json()) as { error: { message: string } };
    expect(body.error.message).toContain("No transcript is available");
    expect(body.error.message).toContain("cut 0:12 to 0:18");
  });

  it("cuts spoken words from a fixture transcript", async () => {
    const origin = "http://127.0.0.1:3000";
    const platform = createLocalPlatform({ origin, uploadSecret: "secret" });
    let transcribed = 0;
    const app = createApp({
      platform,
      dev: true,
      origin,
      uploadSecret: "secret",
      transcribe: () => {
        transcribed += 1;
        return Promise.resolve({
          words: [
            { text: "we", start: 1, end: 1.2 },
            { text: "will", start: 1.2, end: 1.45 },
            { text: "circle", start: 1.45, end: 1.9 },
            { text: "back", start: 1.9, end: 2.2 },
          ],
        });
      },
    });
    const key = (await (
      await app.request("/v1/dev/keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ displayName: "Ada" }),
      })
    ).json()) as { token: string };
    const auth = { authorization: `Bearer ${key.token}`, "content-type": "application/json" };
    const project = (await (
      await app.request("/v1/projects", {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ name: "Cuts" }),
      })
    ).json()) as { projectId: string };
    const source = await colorClip(4);
    const upload = (await (
      await app.request(`/v1/projects/${project.projectId}/uploads`, {
        method: "POST",
        headers: auth,
        body: JSON.stringify({
          filename: "phone.mp4",
          sizeBytes: source.byteLength,
          contentType: "video/mp4",
        }),
      })
    ).json()) as { assetId: string; uploadUrl: string };
    const putUrl = new URL(upload.uploadUrl);
    expect(
      (
        await app.request(`${putUrl.pathname}${putUrl.search}`, {
          method: "PUT",
          headers: { "content-type": "video/mp4" },
          body: source,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request(`/v1/assets/${upload.assetId}/complete`, {
          method: "POST",
          headers: auth,
          body: "{}",
        })
      ).status,
    ).toBe(200);

    const chat = await app.request("/v1/cut/chat", {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        assetId: upload.assetId,
        message: "cut the part where I say we will circle back",
      }),
    });
    expect(chat.status).toBe(200);
    const body = (await chat.json()) as {
      durationSeconds: number;
      steps: { tool: string; start?: number; end?: number }[];
      transcript: { words: { text: string }[] } | null;
    };
    expect(transcribed).toBe(1);
    expect(body.steps).toEqual([{ tool: "drop_span", start: 1, end: 2.2 }, { tool: "export_cut" }]);
    expect(body.transcript?.words.map((word) => word.text)).toEqual([
      "we",
      "will",
      "circle",
      "back",
    ]);
    expect(body.durationSeconds).toBeGreaterThan(2);
    expect(body.durationSeconds).toBeLessThan(3.6);
  });
});

async function colorClip(duration: number): Promise<Uint8Array> {
  const directory = await mkdtemp(join(tmpdir(), "invook-api-cut-"));
  try {
    const output = join(directory, "clip.mp4");
    const result = await ffmpeg([
      "-y",
      "-f",
      "lavfi",
      "-i",
      `color=c=green:s=160x90:d=${duration}:r=30`,
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=440:duration=${duration}`,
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

async function probeDuration(bytes: Uint8Array): Promise<number> {
  const directory = await mkdtemp(join(tmpdir(), "invook-api-probe-"));
  try {
    const source = join(directory, "cut.mp4");
    await writeFile(source, bytes);
    const result = await ffmpeg(["-hide_banner", "-i", source]);
    const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(result.stderr);
    if (!match?.[1] || !match[2] || !match[3]) {
      throw new Error(result.stderr.slice(-400));
    }
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function ffmpeg(args: readonly string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", [...args], { stdio: ["ignore", "ignore", "pipe"] });
    const stderr: Buffer[] = [];
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stderr: Buffer.concat(stderr).toString("utf8") });
    });
  });
}
