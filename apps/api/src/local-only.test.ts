// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { AssetRecord } from "@invook/schema";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createLocalPlatform, signUpload } from "./local.js";

const origin = "http://127.0.0.1:3000";
const literalSecret = "local-upload-secret";

function peer(address: string): {
  incoming: {
    socket: { remoteAddress: string; remotePort: number; remoteFamily: string };
  };
} {
  return {
    incoming: {
      socket: {
        remoteAddress: address,
        remotePort: 40000,
        remoteFamily: address.includes(":") ? "IPv6" : "IPv4",
      },
    },
  };
}

function uploadingAsset(id: string): AssetRecord {
  const now = "2026-11-23T00:00:00.000Z";
  return {
    id,
    projectId: "prj_1",
    ownerId: "user_1",
    kind: "image",
    status: "uploading",
    filename: "a.png",
    contentType: "image/png",
    sizeBytes: 64,
    durationFrames: null,
    width: null,
    height: null,
    hasAudio: false,
    hasAlpha: false,
    fps: null,
    frameCount: null,
    originalKey: `objects/${id}`,
    proxyKey: null,
    thumbnailKeys: [],
    sourceUrl: null,
    attribution: null,
    error: null,
    createdAt: now,
    updatedAt: now,
  };
}

async function objectText(
  platform: ReturnType<typeof createLocalPlatform>,
  key: string,
): Promise<string> {
  const stored = await platform.blobs.get(key);
  if (!stored) {
    throw new Error(`missing object ${key}`);
  }
  return new TextDecoder().decode(stored.body);
}

describe("local-only dev guards", () => {
  const previousSecret = process.env.INVOOK_UPLOAD_SECRET;

  afterEach(() => {
    if (previousSecret === undefined) {
      delete process.env.INVOOK_UPLOAD_SECRET;
    } else {
      process.env.INVOOK_UPLOAD_SECRET = previousSecret;
    }
  });

  it("does not mint a dev key for a remote address", async () => {
    const platform = createLocalPlatform({ origin, uploadSecret: "real-upload-secret" });
    let inserts = 0;
    const insert = platform.apiKeys.insert.bind(platform.apiKeys);
    platform.apiKeys.insert = async (record) => {
      inserts += 1;
      await insert(record);
    };
    const app = createApp({ dev: true, platform, uploadSecret: "real-upload-secret" });
    const remote = await app.request(
      "/v1/dev/keys",
      { method: "POST", body: "{}" },
      peer("10.0.0.5"),
    );
    expect(remote.status).toBe(403);
    expect(inserts).toBe(0);

    const mapped = await app.request(
      "/v1/dev/keys",
      { method: "POST", body: "{}" },
      peer("::ffff:203.0.113.8"),
    );
    expect(mapped.status).toBe(403);
    expect(inserts).toBe(0);

    const loopback = await app.request(
      "/v1/dev/keys",
      { method: "POST", body: "{}" },
      peer("127.0.0.1"),
    );
    expect(loopback.status).toBe(200);
    const ipv6 = await app.request("/v1/dev/keys", { method: "POST", body: "{}" }, peer("::1"));
    expect(ipv6.status).toBe(200);
    expect(inserts).toBe(2);
  });

  it("does not overwrite an object from the asset id or the public upload secret", async () => {
    delete process.env.INVOOK_UPLOAD_SECRET;
    const record = uploadingAsset("ast_lock");
    const platform = createLocalPlatform({ origin, uploadSecret: "real-upload-secret" });
    await platform.assets.insert(record);
    await platform.blobs.put(
      record.originalKey ?? "",
      new TextEncoder().encode("kept"),
      "text/plain",
    );
    const key = record.originalKey ?? "";
    const open = createApp({ platform });
    const bare = await open.request("/v1/uploads/ast_lock", { method: "PUT", body: "overwrite" });
    expect(bare.status).toBe(401);
    expect(await objectText(platform, key)).toBe("kept");

    const expires = Date.now() + 60_000;
    const forged = signUpload(literalSecret, "ast_lock", expires);
    const guessed = await open.request(`/v1/uploads/ast_lock?expires=${expires}&token=${forged}`, {
      method: "PUT",
      body: "overwrite",
    });
    expect(guessed.status).toBe(401);
    expect(await objectText(platform, key)).toBe("kept");

    const literal = createApp({ platform, uploadSecret: literalSecret });
    const accepted = await literal.request(
      `/v1/uploads/ast_lock?expires=${expires}&token=${forged}`,
      { method: "PUT", body: "overwrite" },
    );
    expect(accepted.status).toBe(401);
    expect(await objectText(platform, key)).toBe("kept");

    const locked = createApp({ platform, uploadSecret: "real-upload-secret" });
    const unsigned = await locked.request("/v1/uploads/ast_lock", {
      method: "PUT",
      body: "overwrite",
    });
    expect(unsigned.status).toBe(401);
    expect(await objectText(platform, key)).toBe("kept");

    const token = signUpload("real-upload-secret", "ast_lock", expires);
    const written = await locked.request(`/v1/uploads/ast_lock?expires=${expires}&token=${token}`, {
      method: "PUT",
      body: "fresh",
    });
    expect(written.status).toBe(200);
    expect(await objectText(platform, key)).toBe("fresh");
  });
});
