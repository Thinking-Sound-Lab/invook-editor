// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createProjectDocument, type AssetRecord, type RenderRecord } from "@invook/schema";
import type {
  AssetRepo,
  BlobStore,
  IdentityDirectory,
  MediaFunctions,
  ProjectRepo,
  RealtimeBus,
  RenderBackend,
  RenderRepo,
  TokenVerifier,
  WorkflowEngine,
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
  });
  const download = await store.presignGet({ key: "media/a", expiresInSeconds: 60 });
  assert(upload.length > 0 && download.length > 0, "presign returns URLs");
  const multipart = await store.createMultipart({
    key: "media/b",
    contentType: "application/octet-stream",
  });
  const partUrl = await store.presignPart({
    key: "media/b",
    uploadId: multipart.uploadId,
    partNumber: 1,
    expiresInSeconds: 60,
  });
  assert(partUrl.length > 0, "presign part returns a URL");
  await store.abortMultipart({ key: "media/b", uploadId: multipart.uploadId });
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
  const revisions = await repo.listRevisions(document.id, 10);
  assert(revisions[0]?.revision === 1, "the append is in the log");
}

export async function assetAndRenderContract(
  assets: AssetRepo,
  renders: RenderRepo,
): Promise<void> {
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
  const render: RenderRecord = {
    id: "rnd_1",
    projectId: "prj_contract",
    ownerId: "user_1",
    revision: 1,
    status: "pending",
    preset: "1080p",
    format: "mp4",
    progressCompleted: 0,
    progressTotal: 1,
    outputKey: null,
    contentType: null,
    engine: "schematic-stand-in",
    error: null,
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt,
  };
  await renders.insert(render);
  await renders.update("rnd_1", {
    status: "completed",
    progressCompleted: 1,
    updatedAt: asset.updatedAt,
  });
  assert((await renders.get("rnd_1"))?.status === "completed", "render status is stored");
}

export async function tokenVerifierContract(
  verifier: TokenVerifier,
  token: string,
  userId: string,
): Promise<void> {
  assert((await verifier.verify(token))?.userId === userId, "a known token verifies");
  assert((await verifier.verify("other")) === null, "an unknown token is refused");
}

export async function identityDirectoryContract(
  directory: IdentityDirectory,
  userId: string,
): Promise<void> {
  assert((await directory.getUser(userId))?.id === userId, "the directory returns the user");
  assert((await directory.getUser("missing")) === null, "an unknown user is absent");
}

export async function workflowEngineContract(engine: WorkflowEngine): Promise<void> {
  await engine.start({ kind: "ingest", id: "ast_1" });
  await engine.start({ kind: "ingest", id: "ast_1" });
  assert(
    (await engine.status({ kind: "ingest", id: "ast_1" })) === "completed",
    "a started job completes once",
  );
  await engine.start({ kind: "render", id: "rnd_1" });
  await engine.cancel({ kind: "render", id: "rnd_1" });
  assert(
    (await engine.status({ kind: "render", id: "rnd_1" })) === "cancelled",
    "cancel records the job",
  );
  assert(
    (await engine.status({ kind: "import-url", id: "missing" })) === "unknown",
    "an unseen job is unknown",
  );
}

export function workflowStartCounter(): {
  readonly engine: WorkflowEngine;
  readonly starts: () => number;
} {
  let starts = 0;
  return {
    starts: () => starts,
    engine: {
      async start(job) {
        starts += 1;
        void job;
      },
      async cancel() {},
      async status() {
        return "unknown";
      },
    },
  };
}

export async function renderBackendContract(backend: RenderBackend): Promise<void> {
  const document = createProjectDocument({ id: "prj_contract" });
  const first = await backend.renderStill({ document, frame: 0, width: 2, scenes: [] });
  const second = await backend.renderStill({ document, frame: 3, width: 2, scenes: [] });
  assert(first.contentType === "image/png" && first.bytes[0] === 137, "a still is a PNG");
  assert(first.bytes.join(",") !== second.bytes.join(","), "different frames differ");
  const chunk = await backend.renderChunk({
    renderId: "rnd_1",
    index: 0,
    frameStart: 0,
    frameEnd: 10,
  });
  const audio = await backend.mixAudio({ renderId: "rnd_1" });
  const assembled = await backend.assemble({
    renderId: "rnd_1",
    chunkKeys: [chunk.key],
    audioKey: audio.key,
  });
  assert(assembled.key.includes("rnd_1"), "assemble names the render");
}

export async function mediaFunctionsContract(media: MediaFunctions): Promise<void> {
  const ingested = await media.ingest({
    filename: "a.png",
    contentType: "image/png",
    bytes: new Uint8Array([1, 2, 3]),
    sequence: null,
  });
  assert(ingested.kind === "image" && ingested.error === null, "an image ingest succeeds");
  const fetched = await media.fetchUrl({ url: "https://example.com/clip.png", maxBytes: 100 });
  assert(fetched.bytes.byteLength > 0, "a public URL returns bytes");
  let refused = false;
  try {
    await media.fetchUrl({ url: "http://169.254.169.254/latest", maxBytes: 100 });
  } catch {
    refused = true;
  }
  assert(refused, "a non-https URL is refused");
}

export async function realtimeBusContract(bus: RealtimeBus): Promise<void> {
  const seen: unknown[] = [];
  const unsubscribe = await bus.subscribe("project:prj_1", (payload) => {
    seen.push(payload);
  });
  await bus.publish({ topic: "project:prj_1", payload: { revision: 2 } });
  await bus.publish({ topic: "project:other", payload: { revision: 9 } });
  await waitFor(() => seen.length >= 1);
  await unsubscribe();
  await bus.publish({ topic: "project:prj_1", payload: { revision: 3 } });
  await waitFor(() => false, 80);
  assert(
    seen.length === 1 && JSON.stringify(seen[0]) === JSON.stringify({ revision: 2 }),
    "a subscriber receives only its topic until it unsubscribes",
  );
}

/** Postgres NOTIFY is delivered after publish resolves. The in-memory bus is immediate. */
async function waitFor(ready: () => boolean, budgetMs = 1000): Promise<void> {
  const started = Date.now();
  while (!ready() && Date.now() - started < budgetMs) {
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}
