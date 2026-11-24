// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describeActivity, type DocumentOperation } from "@invook/ops";
import {
  createLiveSession,
  isPreviewCommand,
  previewMessageVersion,
  type ActivityItem,
  type PreviewNotice,
} from "@invook/player";
import type { SceneBundle } from "@invook/runtime";
import type { ProjectDocument } from "@invook/schema";
import {
  resolve,
  type ProjectDocument as TimelineDocument,
  type RenderGraph,
  type ResolvedAsset,
} from "@invook/timeline";
import { COMPOSITION_SANDBOX, compositionSrcdoc } from "./sandbox.js";
import { takeSseEvents } from "./sse.js";

type WireAsset = {
  id: string;
  kind: ResolvedAsset["kind"];
  url: string;
  audioUrl?: string;
  hasAlpha?: boolean;
  hasAudio?: boolean;
  width?: number | null;
  height?: number | null;
  durationFrames?: number | null;
  fps?: { numerator: number; denominator: number } | null;
  frameCount?: number | null;
};

type WireScene = {
  id: string;
  files: { path: string; content: string }[];
};

type Snapshot = {
  name: string;
  revision: number;
  document: ProjectDocument;
  assets: WireAsset[];
  scenes: WireScene[];
  activity: { revision: number; actor: string; createdAt: string; ops: DocumentOperation[] }[];
  downloadUrl: string | null;
};

const params = new URLSearchParams(window.location.search);
const projectId = params.get("project") ?? "";
const token = params.get("token") ?? "";
const api = params.get("api") ?? "http://127.0.0.1:3000";
const parentOrigin = params.get("parent") ?? "http://127.0.0.1:5173";
const allowedApis = (
  import.meta.env.VITE_API_ORIGINS ?? "http://127.0.0.1:3000,http://localhost:3000"
)
  .split(",")
  .map((item: string) => item.trim())
  .filter((item: string) => item.length > 0);

const root = document.querySelector("#root");
if (!(root instanceof HTMLElement)) {
  throw new Error("Missing #root");
}

if (!projectId || !token) {
  root.textContent = "This preview needs a project and a read token.";
} else if (!allowedApis.includes(api)) {
  root.textContent = "This preview host is not allowed to call that API.";
} else {
  void start(root, projectId, token, api, parentOrigin).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "The preview failed";
    root.textContent = message;
    post({ type: "invook", version: previewMessageVersion, event: "error", message });
  });
}

async function start(
  host: HTMLElement,
  project: string,
  share: string,
  apiOrigin: string,
  parent: string,
): Promise<void> {
  const script = await fetch(new URL("/composition.js", window.location.origin)).then(
    (response) => {
      if (!response.ok) {
        throw new Error("The composition bundle is missing");
      }
      return response.text();
    },
  );
  const frame = document.createElement("iframe");
  frame.title = "Composition";
  frame.sandbox.value = COMPOSITION_SANDBOX;
  frame.setAttribute("sandbox", COMPOSITION_SANDBOX);
  frame.style.border = "0";
  frame.style.background = "#000";
  host.replaceChildren(frame);
  const snapshot = await readSnapshot(apiOrigin, project, share);
  fit(frame, snapshot.document.settings.width, snapshot.document.settings.height);
  const assets = new Map<string, ResolvedAsset>();
  const scenes: Record<string, SceneBundle> = {};
  rememberAssets(assets, snapshot.assets);
  rememberScenes(scenes, snapshot.scenes);
  let activity: ActivityItem[] = snapshot.activity.map((item) => ({
    revision: item.revision,
    actor: item.actor,
    createdAt: item.createdAt,
    summary: describeActivity(item.ops, snapshot.document.settings.fps),
  }));
  let latestGraph = resolve(snapshot.document as unknown as TimelineDocument, (id) =>
    assets.get(id),
  );
  let ready = false;
  const postGraph = (command: "load" | "graph", graph: RenderGraph): void => {
    frame.contentWindow?.postMessage(
      { channel: "invook-composition", command, graph, scenes: { ...scenes } },
      "*",
    );
  };
  const session = createLiveSession({
    document: snapshot.document,
    assets: (id) => assets.get(id),
    schedule: (callback, delay) => window.setTimeout(callback, delay),
    cancel: (handle) => window.clearTimeout(handle),
    applyGraph(graph) {
      latestGraph = graph;
      if (ready) {
        postGraph("graph", graph);
      }
    },
    onDocument(document) {
      post({
        type: "invook",
        version: previewMessageVersion,
        event: "document",
        document,
        activity,
        downloadUrl: snapshot.downloadUrl,
      });
    },
    onActivity(item) {
      activity = [...activity, item];
    },
    onGap() {
      currentAbort?.abort();
    },
  });
  post({
    type: "invook",
    version: previewMessageVersion,
    event: "document",
    document: snapshot.document,
    activity,
    downloadUrl: snapshot.downloadUrl,
  });
  window.addEventListener("message", (event) => {
    if (event.source === frame.contentWindow && event.origin === "null") {
      const data = event.data as {
        channel?: string;
        event?: string;
        frame?: number;
        seconds?: number;
        durationFrames?: number;
        playing?: boolean;
      };
      if (data.channel !== "invook-composition") {
        return;
      }
      if (data.event === "ready") {
        ready = true;
        postGraph("load", latestGraph);
        return;
      }
      if (data.event === "time" && typeof data.frame === "number") {
        post({
          type: "invook",
          version: previewMessageVersion,
          event: "time",
          frame: data.frame,
          seconds: data.seconds ?? 0,
          durationFrames: data.durationFrames ?? latestGraph.duration,
          playing: data.playing === true,
        });
      }
      return;
    }
    if (event.origin !== parent || !isPreviewCommand(event.data)) {
      return;
    }
    frame.contentWindow?.postMessage({ ...event.data, channel: "invook-composition" }, "*");
  });
  frame.srcdoc = compositionSrcdoc(script);
  let after = snapshot.revision;
  let closed = false;
  window.addEventListener("pagehide", () => {
    closed = true;
    currentAbort?.abort();
  });
  while (!closed) {
    currentAbort = new AbortController();
    try {
      after = await follow(apiOrigin, project, share, after, currentAbort.signal, (patch) => {
        rememberAssets(assets, patch.assets ?? []);
        rememberScenes(scenes, patch.scenes ?? []);
        session.push(patch);
      });
    } catch (error) {
      if (closed) {
        break;
      }
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        post({
          type: "invook",
          version: previewMessageVersion,
          event: "error",
          message: error instanceof Error ? error.message : "The preview stream dropped",
        });
      }
    }
    after = Math.max(after, session.document().revision);
    await new Promise((resolvePromise) => window.setTimeout(resolvePromise, 300));
  }
}

let currentAbort: AbortController | null = null;

function post(notice: PreviewNotice): void {
  if (window.parent === window) {
    return;
  }
  window.parent.postMessage(notice, parentOrigin);
}

async function readSnapshot(apiOrigin: string, project: string, share: string): Promise<Snapshot> {
  const response = await fetch(new URL(`/v1/projects/${project}/preview`, apiOrigin), {
    headers: { authorization: `Bearer ${share}` },
  });
  if (!response.ok) {
    throw new Error("The preview link was refused");
  }
  return (await response.json()) as Snapshot;
}

async function follow(
  apiOrigin: string,
  project: string,
  share: string,
  after: number,
  signal: AbortSignal,
  onPatch: (patch: {
    revision: number;
    ops: DocumentOperation[];
    actor: string;
    createdAt: string;
    assets?: WireAsset[];
    scenes?: WireScene[];
  }) => void,
): Promise<number> {
  const url = new URL(`/v1/projects/${project}/events`, apiOrigin);
  url.searchParams.set("after", String(after));
  const response = await fetch(url, { headers: { authorization: `Bearer ${share}` }, signal });
  if (!response.ok || !response.body) {
    throw new Error("The preview stream was refused");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let revision = after;
  while (!signal.aborted) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    const taken = takeSseEvents(buffer);
    buffer = taken.rest;
    for (const event of taken.events) {
      if (event.event !== "patch") {
        continue;
      }
      const patch = JSON.parse(event.data) as {
        revision: number;
        ops: DocumentOperation[];
        actor: string;
        createdAt: string;
        assets?: WireAsset[];
        scenes?: WireScene[];
      };
      revision = Math.max(revision, patch.revision);
      onPatch(patch);
    }
  }
  return revision;
}

function rememberAssets(assets: Map<string, ResolvedAsset>, list: readonly WireAsset[]): void {
  for (const asset of list) {
    const fps = asset.fps ?? undefined;
    assets.set(asset.id, {
      id: asset.id,
      kind: asset.kind,
      url: asset.url,
      ...(asset.audioUrl ? { audioUrl: asset.audioUrl } : {}),
      ...(asset.hasAlpha !== undefined ? { hasAlpha: asset.hasAlpha } : {}),
      ...(asset.hasAudio !== undefined ? { hasAudio: asset.hasAudio } : {}),
      ...(asset.width ? { width: asset.width } : {}),
      ...(asset.height ? { height: asset.height } : {}),
      ...(fps ? { fps } : {}),
      ...(asset.frameCount ? { frameCount: asset.frameCount } : {}),
      ...(asset.durationFrames && fps
        ? { duration: asset.durationFrames / (fps.numerator / fps.denominator) }
        : {}),
    });
  }
}

function rememberScenes(scenes: Record<string, SceneBundle>, list: readonly WireScene[]): void {
  for (const scene of list) {
    scenes[scene.id] = {
      html: scene.files.find((file) => file.path.endsWith(".html"))?.content ?? "",
      css: scene.files.find((file) => file.path.endsWith(".css"))?.content ?? "",
    };
  }
}

function fit(frame: HTMLIFrameElement, width: number, height: number): void {
  const scale = Math.min(window.innerWidth / width, window.innerHeight / height);
  frame.style.width = `${width}px`;
  frame.style.height = `${height}px`;
  frame.style.transform = `scale(${Number.isFinite(scale) && scale > 0 ? scale : 1})`;
  frame.style.transformOrigin = "top left";
}
