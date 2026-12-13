// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { silentLogger } from "./log.js";
import type { EditorState } from "./editor-routes.js";
import { parseRange, sendFile } from "./editor-routes.js";
import { createLocalPlatform } from "./local.js";

const origin = "http://127.0.0.1:3000";

describe("the web editor's routes", () => {
  it("open two takes, cut both at once, draw their sound, and stream them with seeking", async () => {
    const platform = createLocalPlatform({ origin, uploadSecret: "secret" });
    const app = createApp({
      logger: silentLogger,
      platform,
      dev: true,
      origin,
      uploadSecret: "secret",
      speech: null,
      story: null,
    });
    const key = (await (
      await app.request("/v1/dev/keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ displayName: "Ada" }),
      })
    ).json()) as { token: string };
    const auth = { authorization: `Bearer ${key.token}`, "content-type": "application/json" };
    const { projectId } = (await (
      await app.request("/v1/projects", {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ name: "Two takes" }),
      })
    ).json()) as { projectId: string };

    const take = await toneWithPause();
    for (const filename of ["take 1.mp4", "take 2.mp4"]) {
      const upload = (await (
        await app.request(`/v1/projects/${projectId}/uploads`, {
          method: "POST",
          headers: auth,
          body: JSON.stringify({ filename, sizeBytes: take.byteLength, contentType: "video/mp4" }),
        })
      ).json()) as { assetId: string; uploadUrl: string };
      const put = new URL(upload.uploadUrl);
      await app.request(`${put.pathname}${put.search}`, {
        method: "PUT",
        headers: { "content-type": "video/mp4" },
        body: take,
      });
      await app.request(`/v1/assets/${upload.assetId}/complete`, {
        method: "POST",
        headers: auth,
        body: "{}",
      });
    }

    const read = async () => {
      const response = await app.request(`/v1/projects/${projectId}/editor`, { headers: auth });
      expect(response.status).toBe(200);
      return (await response.json()) as EditorState;
    };
    const opened = await read();
    expect(opened.name).toBe("Two takes");
    expect(opened.transcribes).toBe(false);
    expect(opened.sources.map((source) => [source.id, source.filename])).toEqual([
      ["s1", "take 1.mp4"],
      ["s2", "take 2.mp4"],
    ]);
    expect(opened.sources[0]).toMatchObject({ fps: 30, hasAudio: true, words: null });
    // A new upload plays in full until it is cut.
    expect(opened.clips).toEqual([
      { sourceId: "s1", in: 0, out: 3.5 },
      { sourceId: "s2", in: 0, out: 3.5 },
    ]);

    const cut = (await (
      await app.request(`/v1/projects/${projectId}/edit/rough_cut`, {
        method: "POST",
        headers: auth,
        body: "{}",
      })
    ).json()) as { text: string; isError?: boolean };
    expect(cut.isError).toBeUndefined();
    expect(cut.text).toContain("Draft for s1 from the sound level");
    expect(cut.text).toContain("Draft for s2 from the sound level");
    const after = await read();
    expect(after.revision).toBe(opened.revision + 1);
    expect(after.clips.map((clip) => clip.sourceId)).toEqual(["s1", "s1", "s2", "s2"]);

    // The editor saves a whole cut at once with set_clips.
    const saved = (await (
      await app.request(`/v1/projects/${projectId}/edit/edit_timeline`, {
        method: "POST",
        headers: auth,
        body: JSON.stringify({
          edits: [
            {
              op: "set_clips",
              clips: [
                { sourceId: "s2", in: 0, out: 1 },
                { sourceId: "s1", in: 0, out: 1.1 },
              ],
            },
          ],
        }),
      })
    ).json()) as { text: string };
    expect(saved.text).toContain("in 2 clips");
    expect((await read()).clips).toEqual([
      { sourceId: "s2", in: 0, out: 1 },
      { sourceId: "s1", in: 0, out: 1.1 },
    ]);
    expect((await read()).tracks).toEqual([]);

    // Layers save with the same tool, and come back pinned to source time.
    const layered = (await (
      await app.request(`/v1/projects/${projectId}/edit/edit_timeline`, {
        method: "POST",
        headers: auth,
        body: JSON.stringify({
          edits: [
            {
              op: "add_item",
              item: {
                kind: "captions",
                preset: "highlight",
                words: [{ sourceId: "s1", start: 0.2, end: 0.6, text: "hello" }],
              },
            },
            { op: "add_item", item: { kind: "zoom", sourceId: "s2", start: 0, end: 0.8 } },
          ],
        }),
      })
    ).json()) as { text: string; isError?: boolean };
    expect(layered.isError).toBeUndefined();
    expect((await read()).tracks).toEqual([
      {
        id: "t1",
        kind: "layer",
        name: "Captions",
        items: [
          {
            id: "c1",
            kind: "captions",
            preset: "highlight",
            position: 0.72,
            words: [{ sourceId: "s1", start: 0.2, end: 0.6, text: "hello" }],
          },
        ],
      },
      {
        id: "t2",
        kind: "layer",
        name: "Zoom",
        items: [
          {
            id: "z1",
            kind: "zoom",
            sourceId: "s2",
            start: 0,
            end: 0.8,
            scale: 1.15,
            x: 0.5,
            y: 0.4,
            motion: "punch",
          },
        ],
      },
    ]);

    const peaks = (await (
      await app.request(`/v1/projects/${projectId}/sources/s1/peaks`, { headers: auth })
    ).json()) as { perSecond: number; peaks: string };
    const values = Buffer.from(peaks.peaks, "base64");
    expect(peaks.perSecond).toBe(50);
    expect(values.length).toBeGreaterThanOrEqual(170);
    expect(values[25]!).toBeGreaterThan(50);
    expect(values[90]!).toBe(0);
    const strip = (await (
      await app.request(`/v1/projects/${projectId}/sources/s2/filmstrip`, { headers: auth })
    ).json()) as { times: number[]; tileWidth: number; tileHeight: number; jpeg: string };
    expect(strip).toMatchObject({ tileWidth: 170, tileHeight: 96 });
    expect(strip.times[0]).toBe(0);
    expect([...Buffer.from(strip.jpeg, "base64").subarray(0, 2)]).toEqual([0xff, 0xd8]);
    const unknown = await app.request(`/v1/projects/${projectId}/sources/s9/peaks`, {
      headers: auth,
    });
    expect(unknown.status).toBe(404);

    const preview = new URL(after.sources[0]!.previewUrl);
    expect(after.sources[0]!.videoCodec).toBe("h264");
    const [head, tail] = await Promise.all(
      ["bytes=0-255", "bytes=-100"].map((range) =>
        app.request(preview.pathname + preview.search, { headers: { range } }),
      ),
    );
    expect(head!.status).toBe(206);
    expect(head!.headers.get("content-type")).toBe("video/mp4");
    expect(Buffer.from(await head!.arrayBuffer()).toString("latin1")).toContain("moov");
    expect((await tail!.arrayBuffer()).byteLength).toBe(100);
    preview.searchParams.delete("token");
    expect((await app.request(preview.pathname + preview.search)).status).toBe(401);

    const media = new URL(after.sources[0]!.mediaUrl);
    const part = await app.request(`${media.pathname}${media.search}`, {
      headers: { range: "bytes=0-99" },
    });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 0-99/${take.byteLength}`);
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(take.slice(0, 100));
    const whole = await app.request(`${media.pathname}${media.search}`);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    expect((await whole.arrayBuffer()).byteLength).toBe(take.byteLength);

    const stranger = (await (
      await app.request("/v1/dev/keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ displayName: "Eve" }),
      })
    ).json()) as { token: string };
    const denied = await app.request(`/v1/projects/${projectId}/editor`, {
      headers: { authorization: `Bearer ${stranger.token}` },
    });
    expect(denied.status).toBe(404);
    expect((await app.request(`/v1/projects/${projectId}/editor`)).status).toBe(401);
  });

  it("reads the story with the language model once, and marks retakes for the editor", async () => {
    const platform = createLocalPlatform({ origin, uploadSecret: "secret" });
    let reads = 0;
    const app = createApp({
      logger: silentLogger,
      platform,
      dev: true,
      origin,
      uploadSecret: "secret",
      speech: {
        name: "deepgram",
        transcribe: async () => ({
          words: [
            { text: "so", start: 0.1, end: 0.3 },
            { text: "today", start: 0.35, end: 0.6 },
            { text: "so", start: 2.6, end: 2.8 },
            { text: "today", start: 2.85, end: 3.1 },
            { text: "we", start: 3.15, end: 3.3 },
            { text: "start.", start: 3.32, end: 3.45 },
          ],
        }),
      },
      story: {
        model: "test:reader",
        read: async (recordings) => {
          reads += 1;
          expect(recordings.map((recording) => recording.id)).toEqual(["s1"]);
          expect(recordings[0]!.words.map((word) => word.text)).toEqual([
            "so",
            "today",
            "so",
            "today",
            "we",
            "start.",
          ]);
          return {
            summary: "Where we start.",
            changes: "Kept the recorded order.",
            cuts: { s1: [{ from: 0, to: 1, note: "said again at 2.6s" }] },
            order: [],
          };
        },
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
    const { projectId } = (await (
      await app.request("/v1/projects", {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ name: "Retakes" }),
      })
    ).json()) as { projectId: string };
    const take = await toneWithPause();
    const upload = (await (
      await app.request(`/v1/projects/${projectId}/uploads`, {
        method: "POST",
        headers: auth,
        body: JSON.stringify({
          filename: "take.mp4",
          sizeBytes: take.byteLength,
          contentType: "video/mp4",
        }),
      })
    ).json()) as { assetId: string; uploadUrl: string };
    const put = new URL(upload.uploadUrl);
    await app.request(`${put.pathname}${put.search}`, {
      method: "PUT",
      headers: { "content-type": "video/mp4" },
      body: take,
    });
    await app.request(`/v1/assets/${upload.assetId}/complete`, {
      method: "POST",
      headers: auth,
      body: "{}",
    });
    const editor = async () =>
      (await (
        await app.request(`/v1/projects/${projectId}/editor`, { headers: auth })
      ).json()) as EditorState;
    expect((await editor()).readsStory).toBe(true);

    const cut = async () =>
      (await (
        await app.request(`/v1/projects/${projectId}/edit/rough_cut`, {
          method: "POST",
          headers: auth,
          body: "{}",
        })
      ).json()) as { text: string };
    const first = await cut();
    expect(first.text).toContain("Draft for s1 from word times, without retakes");
    expect(first.text).toContain('retake: "so today"');
    expect(first.text).toContain("What it says: Where we start.");
    const state = await editor();
    expect(state.clips).toEqual([{ sourceId: "s1", in: 2.54, out: 3.5 }]);
    expect(state.sources[0]!.words!.map((word) => Boolean(word.retake))).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
    const review = await app.request(`/v1/projects/${projectId}/edit/rough_cut`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ apply: false, pacing: "tight" }),
    });
    expect(await review.json()).toMatchObject({
      draft: { clips: [{ sourceId: "s1", in: 2.56, out: 3.5 }], retakes: 1 },
    });
    expect((await editor()).clips).toEqual(state.clips);
    // A second rough cut reads the stored result instead of asking the model again.
    await cut();
    expect(reads).toBe(1);
    // The same words with corrected times must invalidate cached story decisions.
    const keyName = `assets/${projectId}/${upload.assetId}/transcript.json`;
    const stored = await platform.blobs.get(keyName);
    const transcript = JSON.parse(new TextDecoder().decode(stored!.body));
    transcript.words[0].start = 0.05;
    await platform.blobs.put(
      keyName,
      new TextEncoder().encode(JSON.stringify(transcript)),
      "application/json",
    );
    await cut();
    expect(reads).toBe(2);
  });

  it("reads one byte range of a file", async () => {
    expect(parseRange("bytes=0-9", 100)).toEqual({ start: 0, end: 9 });
    expect(parseRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=50-500", 100)).toEqual({ start: 50, end: 99 });
    expect(parseRange("bytes=100-", 100)).toBeNull();
    expect(parseRange("bytes=0-1,5-6", 100)).toBeNull();
    const directory = await mkdtemp(join(tmpdir(), "invook-range-"));
    try {
      const path = join(directory, "file.bin");
      await writeFile(path, new Uint8Array([1, 2, 3, 4, 5]));
      const refused = await sendFile(path, "bytes=9-", {});
      expect(refused.status).toBe(416);
      expect(refused.headers.get("content-range")).toBe("bytes */5");
      const tail = await sendFile(path, "bytes=3-", {});
      expect([...new Uint8Array(await tail.arrayBuffer())]).toEqual([4, 5]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

/** 3.5 s of picture with a tone that stops from 1 s to 2.5 s. */
async function toneWithPause(): Promise<Uint8Array> {
  const directory = await mkdtemp(join(tmpdir(), "invook-editor-routes-"));
  try {
    const output = join(directory, "take.mp4");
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
