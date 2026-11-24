// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { PREVIEW_HEARTBEAT_MS } from "./preview.js";

describe("live preview API", () => {
  it("keeps the heartbeat at 15 seconds", () => {
    expect(PREVIEW_HEARTBEAT_MS).toBe(15_000);
  });

  it("replays a missed patch and then streams the next edit to a share link", async () => {
    const app = createApp({
      dev: true,
      origin: "http://127.0.0.1:3000",
      webOrigin: "http://127.0.0.1:5173",
    });
    const key = await post(app, "/v1/dev/keys", { displayName: "Claude Code" });
    const token = String(key.token);
    const created = await post(app, "/v1/projects", { name: "Preview", fps: 24 }, token);
    const projectId = String(created.projectId);
    await post(
      app,
      `/v1/projects/${projectId}/ops`,
      { ops: [{ op: "addTrack", kind: "overlay", name: "Titles" }] },
      token,
    );
    const timeline = (await (
      await app.request(`/v1/projects/${projectId}?detail=timeline`, {
        headers: { authorization: `Bearer ${token}` },
      })
    ).json()) as { document: { tracks: { id: string; clips: { id: string }[] }[] } };
    const trackId = timeline.document.tracks[0]?.id;
    expect(trackId).toBeTruthy();
    await post(
      app,
      `/v1/projects/${projectId}/ops`,
      {
        ops: [
          {
            op: "addClip",
            trackId,
            clip: {
              type: "text",
              name: "Title",
              text: "Before",
              start: 0,
              duration: 8,
              fontSize: 64,
              fill: "#ffffff",
            },
          },
        ],
      },
      token,
    );
    const titled = (await (
      await app.request(`/v1/projects/${projectId}?detail=timeline`, {
        headers: { authorization: `Bearer ${token}` },
      })
    ).json()) as { document: { tracks: { clips: { id: string }[] }[] } };
    const clipId = titled.document.tracks[0]?.clips[0]?.id;
    expect(clipId).toBeTruthy();
    const link = await post(
      app,
      `/v1/projects/${projectId}/preview-link`,
      { access: "link" },
      token,
    );
    expect(String(link.url)).toContain("http://127.0.0.1:5173/p/");
    const share = String(link.token);

    const snapshot = await app.request(`/v1/projects/${projectId}/preview`, {
      headers: { authorization: `Bearer ${share}` },
    });
    expect(snapshot.status).toBe(200);
    const body = (await snapshot.json()) as { revision: number; activity: { actor: string }[] };
    expect(body.revision).toBeGreaterThan(0);
    expect(body.activity.some((item) => item.actor === "Claude Code")).toBe(true);

    const resumed = openStream(
      await app.request(
        `/v1/projects/${projectId}/events?after=0&token=${encodeURIComponent(share)}`,
      ),
    );
    const replay = await resumed.next(
      (event, data) => event === "patch" && data.includes("Before"),
    );
    expect(replay).toContain("Claude Code");
    await resumed.release();

    const live = openStream(
      await app.request(`/v1/projects/${projectId}/events?after=${body.revision}`, {
        headers: { authorization: `Bearer ${share}` },
      }),
    );
    await live.next((event) => event === "hello");
    const edited = await post(
      app,
      `/v1/projects/${projectId}/ops`,
      {
        ops: [
          {
            op: "updateClip",
            clipId,
            patch: { text: "After" },
          },
        ],
      },
      token,
    );
    expect(edited.revision).toBe(body.revision + 1);
    const patch = await live.next((event) => event === "patch");
    expect(patch).toContain("After");
    expect(patch).toContain("Claude Code");
    await live.release();

    const revoked = await post(
      app,
      `/v1/projects/${projectId}/preview-link/revoke`,
      { token: share },
      token,
    );
    expect(revoked).toEqual({ revoked: true });
    const denied = await app.request(`/v1/projects/${projectId}/preview`, {
      headers: { authorization: `Bearer ${share}` },
    });
    expect(denied.status).toBe(401);
  });
});

async function post(
  app: ReturnType<typeof createApp>,
  path: string,
  body: unknown,
  token?: string,
): Promise<Record<string, unknown>> {
  const response = await app.request(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const parsed = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(`${path} ${response.status} ${JSON.stringify(parsed)}`);
  }
  return parsed;
}

function openStream(response: Response): {
  next: (predicate: (event: string, data: string) => boolean) => Promise<string>;
  release: () => Promise<void>;
} {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("The preview stream has no body");
  }
  const decoder = new TextDecoder();
  let buffer = "";
  return {
    release: () => reader.cancel(),
    async next(predicate) {
      const timeout = setTimeout(() => {
        void reader.cancel();
      }, 3_000);
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split("\n\n");
          buffer = parts.pop() ?? "";
          for (const part of parts) {
            let event = "message";
            const data: string[] = [];
            for (const line of part.split("\n")) {
              if (line.startsWith("event:")) {
                event = line.slice(6).trim();
              } else if (line.startsWith("data:")) {
                data.push(line.slice(5).trim());
              }
            }
            const body = data.join("\n");
            if (predicate(event, body)) {
              return body;
            }
          }
        }
      } finally {
        clearTimeout(timeout);
      }
      throw new Error(`The preview stream ended before a matching event. Tail: ${buffer}`);
    },
  };
}
