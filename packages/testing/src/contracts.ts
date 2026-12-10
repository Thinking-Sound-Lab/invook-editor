// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createProjectDocument, type AssetRecord } from "@invook/schema";
import type {
  AssetRepo,
  BlobStore,
  FootageRepo,
  ProjectRepo,
  SubscriptionRecord,
  SubscriptionRepo,
} from "@invook/ports";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

export async function blobStoreContract(store: BlobStore): Promise<void> {
  const body = new TextEncoder().encode("frames");
  await store.put("media/a", body, "text/plain");
  const stored = await store.get("media/a");
  assert(stored?.size === body.byteLength, "put then get returns the bytes");
  assert((await store.list("media/")).length === 1, "list returns the key");
  const upload = await store.presignPut({
    key: "media/a",
    contentType: "text/plain",
    expiresInSeconds: 60,
    contentLength: body.byteLength,
  });
  assert(upload.length > 0, "presign returns a URL");
  await store.delete("media/a");
  assert((await store.get("media/a")) === null, "delete removes the object");
}

export async function projectRepoContract(repo: ProjectRepo): Promise<void> {
  const now = "2026-11-23T00:00:00.000Z";
  const document = createProjectDocument({ id: "prj_contract" });
  await repo.insert({
    id: document.id,
    ownerId: "user_1",
    name: "Launch",
    document,
    createdAt: now,
    updatedAt: now,
  });
  const saved = await repo.append({
    id: document.id,
    expectedRevision: 0,
    document: { ...document, revision: 1 },
    ops: [{ type: "setSettings" }],
    inverses: [],
    authorId: "user_1",
    now,
  });
  assert(saved.ok, "the first append matches revision 0");
  const conflict = await repo.append({
    id: document.id,
    expectedRevision: 0,
    document: { ...document, revision: 2 },
    ops: [],
    inverses: [],
    authorId: "user_1",
    now,
  });
  assert(!conflict.ok && conflict.revision === 1, "a stale revision is rejected");
  const listed = await repo.list({ ownerId: "user_1", text: "laun", limit: 10 });
  assert(listed.projects.length === 1, "list filters by owner and name");
}

export async function assetContract(assets: AssetRepo): Promise<void> {
  const asset: AssetRecord = {
    id: "ast_1",
    projectId: "prj_contract",
    ownerId: "user_1",
    kind: "image",
    status: "uploading",
    filename: "a.png",
    contentType: "image/png",
    sizeBytes: 4,
    durationFrames: null,
    width: null,
    height: null,
    hasAudio: false,
    hasAlpha: false,
    fps: null,
    frameCount: null,
    originalKey: null,
    proxyKey: null,
    thumbnailKeys: [],
    sourceUrl: null,
    attribution: null,
    error: null,
    createdAt: "2026-11-23T00:00:00.000Z",
    updatedAt: "2026-11-23T00:00:00.000Z",
  };
  await assets.insert(asset);
  const ready = await assets.update("ast_1", {
    status: "ready",
    width: 10,
    height: 8,
    updatedAt: asset.updatedAt,
  });
  assert(ready.status === "ready" && ready.width === 10, "asset update keeps the other fields");
  assert((await assets.get("ast_1"))?.filename === "a.png", "the asset is stored");
}

/** Subscriptions are replaced whole by id; footage counts each asset once. */
export async function billingReposContract(
  subscriptions: SubscriptionRepo,
  footage: FootageRepo,
): Promise<void> {
  const record: SubscriptionRecord = {
    id: "sub_contract",
    userId: "user_1",
    customerId: "cus_1",
    productId: "pdt_creator_month",
    plan: "creator",
    interval: "month",
    status: "active",
    trialEndsAt: "2026-12-04T00:00:00.000Z",
    periodStart: "2026-12-01T00:00:00.000Z",
    periodEnd: "2026-12-04T00:00:00.000Z",
    cancelAtPeriodEnd: false,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
  await subscriptions.upsert(record);
  await subscriptions.upsert({ ...record, plan: "pro", productId: "pdt_pro_month" });
  const stored = await subscriptions.get("sub_contract");
  assert(stored?.plan === "pro" && stored.trialEndsAt === record.trialEndsAt, "upsert replaces");
  assert((await subscriptions.listForUser("user_1")).length === 1, "one subscription per id");
  assert((await subscriptions.listForUser("user_2")).length === 0, "lists one person's only");

  await footage.record({
    assetId: "ast_f1",
    userId: "user_1",
    seconds: 90.5,
    createdAt: "2026-12-02T00:00:00.000Z",
  });
  await footage.record({
    assetId: "ast_f1",
    userId: "user_1",
    seconds: 90.5,
    createdAt: "2026-12-02T00:00:00.000Z",
  });
  await footage.record({
    assetId: "ast_f2",
    userId: "user_1",
    seconds: 30,
    createdAt: "2026-11-02T00:00:00.000Z",
  });
  assert(
    (await footage.totalSince("user_1", "2026-12-01T00:00:00.000Z")) === 90.5,
    "an asset counts once, and only since the given time",
  );
  assert((await footage.totalSince("user_2", "2026-01-01T00:00:00.000Z")) === 0, "per person");
  assert(await footage.has("ast_f1"), "a counted asset is known");
  assert(!(await footage.has("ast_none")), "an uncounted asset is not");
}
