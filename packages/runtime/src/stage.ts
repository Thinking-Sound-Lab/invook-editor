// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  createRandom,
  hashSeed,
  isSceneModuleDefinition,
  mergeParams,
  seekLibraries,
  type SceneContext,
  type SceneModuleDefinition,
} from "@invook/scene-kit";
import { cuesAtFrame } from "@invook/subtitles";
import {
  frameToSeconds,
  framesPerSecond,
  isActive,
  localFrame,
  opacityAtFrame,
  type RenderGraph,
  type SceneLayer,
  type TextLayer,
  type VisualLayer,
} from "@invook/timeline";
import type { ClockController } from "./clock.js";
import { mountMedia, type MediaMode, type MediaMount } from "./media.js";
import { fillParams } from "./params.js";
import { reconcileByClipId } from "./reconcile.js";

export const MAX_SCENE_FILE_BYTES = 256 * 1024;

export class SceneError extends Error {
  readonly code = "E_SCENE";
  readonly sceneId: string;
  readonly frame: number;

  constructor(sceneId: string, frame: number, cause: unknown) {
    const message = cause instanceof Error ? cause.message : String(cause);
    super(`Scene ${sceneId} failed at frame ${frame}: ${message}`);
    this.name = "SceneError";
    this.sceneId = sceneId;
    this.frame = frame;
  }
}

export type SceneBundle = {
  html: string;
  css: string;
  module?: SceneModuleDefinition;
  loadModule?: () => Promise<{ default?: unknown } | undefined>;
};

export type MediaHandle = {
  id: string;
  element: HTMLVideoElement | null;
  expectedTime(frame: number): number;
  paint(): Promise<void>;
};

export type GraphUpdate = {
  readonly scenes?: Record<string, SceneBundle>;
  /** When playback is running, media elements keep their clocks. */
  readonly holdMedia?: boolean;
};

export type Runtime = {
  seek(frame: number, options?: { holdMedia?: boolean }): Promise<void>;
  /**
   * Swap in a resolved graph. Clips that did not change keep their DOM node
   * and playback state. Moved or restyled clips are updated in place. A scene
   * is remounted only when its files or parameters changed.
   */
  updateGraph(graph: RenderGraph, update?: GraphUpdate): Promise<void>;
  /** Video elements the preview corrects. Render mode returns canvases and a null element. */
  media(): MediaHandle[];
  dispose(): void;
  readonly frame: number;
};

export type RuntimeOptions = {
  document: Document;
  root: HTMLElement;
  graph: RenderGraph;
  scenes: Record<string, SceneBundle>;
  assets?: Record<string, string>;
  preRollFrames?: number;
  clock?: ClockController;
  /** Render fetches exact frames. Preview plays proxy video elements. */
  mode?: MediaMode;
  frameUrl?: (clipId: string, frame: number) => string;
};

type Mounted = {
  layer: VisualLayer;
  element: HTMLElement;
  shadow?: ShadowRoot;
  context?: SceneContext;
  frames: ((time: number) => void | Promise<void>)[];
  random?: ReturnType<typeof createRandom>;
  media?: MediaMount;
};

export function createRuntime(options: RuntimeOptions): Runtime {
  const mode = options.mode ?? "render";
  const frameUrl =
    options.frameUrl ?? ((clipId, frame) => `/frames/${encodeURIComponent(clipId)}/${frame}`);
  for (const bundle of Object.values(options.scenes)) {
    assertSceneSize(bundle.html, "scene.html");
    assertSceneSize(bundle.css, "scene.css");
  }

  const document = options.document;
  let graph = options.graph;
  const scenes: Record<string, SceneBundle> = { ...options.scenes };
  const assets = options.assets ?? {};
  const mounted = new Map<string, Mounted>();
  let current = -1;
  let disposed = false;

  function projectRate() {
    return graph.fps;
  }

  function projectFps(): number {
    return framesPerSecond(projectRate());
  }

  function preRollFrames(): number {
    return options.preRollFrames ?? Math.max(1, Math.round(projectFps() / 2));
  }

  const root = options.root;
  root.replaceChildren();
  root.style.position = "relative";
  root.style.width = `${graph.width}px`;
  root.style.height = `${graph.height}px`;
  root.style.overflow = "hidden";
  root.style.background = graph.background;

  async function seek(frame: number, seekOptions?: { holdMedia?: boolean }): Promise<void> {
    if (disposed) throw new Error("The runtime has been disposed.");
    if (!Number.isInteger(frame) || frame < 0)
      throw new Error("seek(frame) expects a whole frame >= 0.");
    const rate = projectRate();
    const preRoll = preRollFrames();
    const compositionMs = frameToSeconds(frame, rate) * 1000;
    options.clock?.setTime(compositionMs);
    const needed = new Set<string>();
    for (const layer of graph.layers) {
      if (frame < layer.start - preRoll || frame >= layer.start + layer.duration) continue;
      needed.add(layer.id);
      let entry = mounted.get(layer.id);
      if (!entry) {
        entry = await mount(layer);
        mounted.set(layer.id, entry);
      }
      const active = isActive(frame, layer.start, layer.duration);
      const local = localFrame(frame, layer.start, layer.speed, layer.sourceIn);
      applyBox(
        entry.element,
        layer,
        opacityAtFrame(local, layer.duration, layer.opacity, layer.enter, layer.exit),
        active,
      );
      entry.layer = layer;
      if (entry.media && (layer.kind === "video" || layer.kind === "sequence")) {
        entry.media.setLayer(layer);
      }
      if (layer.kind === "text") {
        paintText(entry.element, layer);
      }
      if (layer.kind === "shape") {
        entry.element.style.background = layer.fill;
        entry.element.style.borderRadius = layer.shape === "ellipse" ? "50%" : "0";
      }
      if (entry.context) {
        entry.context.duration = frameToSeconds(layer.duration, rate);
      }
      if (entry.context && active) {
        entry.context.frame = local;
        entry.context.time = frameToSeconds(local, rate);
        entry.random?.reset(local);
        try {
          await Promise.all(entry.frames.map((callback) => callback(entry.context?.time ?? 0)));
        } catch (error) {
          if (layer.kind === "scene") throw new SceneError(layer.sceneId, frame, error);
          throw error;
        }
      }
      if (entry.shadow) seekAnimations(entry.shadow, frameToSeconds(local, rate) * 1000);
      if (entry.media && active) {
        await entry.media.paint(frame, seekOptions?.holdMedia === true);
      }
    }
    paintCaptions(document, root, graph, frame);
    for (const [id, entry] of mounted) {
      if (!needed.has(id)) {
        entry.element.remove();
        mounted.delete(id);
      }
    }
    options.clock?.flush();
    seekLibraries({ timeMs: compositionMs, fps: projectFps() });
    await waitForAssets(document, root);
    current = frame;
  }

  async function mount(layer: VisualLayer): Promise<Mounted> {
    const element = document.createElement("div");
    element.dataset["clipId"] = layer.id;
    root.append(element);
    if (layer.kind === "image") mountImage(document, element, layer.url);
    if (layer.kind === "text") mountText(element, layer);
    if (layer.kind === "shape") mountShape(element, layer);
    if (layer.kind === "scene")
      return mountScene(document, element, layer, scenes, assets, projectRate());
    if (layer.kind === "video" || layer.kind === "sequence") {
      return {
        layer,
        element,
        frames: [],
        media: mountMedia(document, element, layer, projectRate(), mode, frameUrl),
      };
    }
    return { layer, element, frames: [] };
  }

  async function updateGraph(next: RenderGraph, update?: GraphUpdate): Promise<void> {
    if (disposed) throw new Error("The runtime has been disposed.");
    if (update?.scenes) {
      for (const [id, bundle] of Object.entries(update.scenes)) {
        assertSceneSize(bundle.html, "scene.html");
        assertSceneSize(bundle.css, "scene.css");
        scenes[id] = bundle;
      }
    }
    const plan = reconcileByClipId(graph, next);
    const drop = new Set([...plan.remount, ...plan.remove]);
    for (const id of drop) {
      const entry = mounted.get(id);
      if (!entry) continue;
      entry.element.remove();
      mounted.delete(id);
    }
    graph = next;
    root.style.width = `${graph.width}px`;
    root.style.height = `${graph.height}px`;
    root.style.background = graph.background;
    if (graph.duration <= 0) return;
    const frame = current < 0 ? 0 : Math.min(current, graph.duration - 1);
    await seek(frame, { holdMedia: update?.holdMedia === true });
  }

  return {
    seek,
    updateGraph,
    media() {
      const handles: MediaHandle[] = [];
      for (const entry of mounted.values()) {
        const media = entry.media;
        if (!media) continue;
        handles.push({
          id: media.id,
          element: media.video,
          expectedTime: (frame: number) => media.expectedTime(frame),
          paint: () => media.paint(current < 0 ? 0 : current, true),
        });
      }
      return handles;
    },
    dispose() {
      disposed = true;
      for (const entry of mounted.values()) entry.element.remove();
      mounted.clear();
      options.clock?.restore();
    },
    get frame() {
      return current;
    },
  };
}

async function mountScene(
  document: Document,
  element: HTMLElement,
  layer: SceneLayer,
  scenes: Record<string, SceneBundle>,
  assets: Record<string, string>,
  rate: RenderGraph["fps"],
): Promise<Mounted> {
  const bundle = scenes[layer.sceneId];
  if (!bundle)
    throw new SceneError(layer.sceneId, layer.start, new Error("Scene files were not provided."));
  let definition = bundle.module;
  if (!definition && bundle.loadModule) {
    try {
      const loaded = await bundle.loadModule();
      const candidate = loaded?.default;
      if (isSceneModuleDefinition(candidate)) definition = candidate;
    } catch (error) {
      throw new SceneError(layer.sceneId, layer.start, error);
    }
  }
  const params = mergeParams(definition?.params, layer.params);
  const shadow = element.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = bundle.css;
  const content = document.createElement("div");
  content.style.width = "100%";
  content.style.height = "100%";
  content.innerHTML = fillParams(bundle.html, params);
  shadow.append(style, content);
  const frames: ((time: number) => void | Promise<void>)[] = [];
  const random = createRandom(hashSeed(layer.id));
  const context: SceneContext = {
    root: shadow,
    params,
    assets: {
      url(assetId: string) {
        const url = assets[assetId];
        if (!url) throw new Error(`Scene asset ${assetId} was not resolved.`);
        return url;
      },
    },
    duration: frameToSeconds(layer.duration, rate),
    fps: framesPerSecond(rate),
    frame: 0,
    time: 0,
    random: () => random.next(),
    onFrame(callback) {
      frames.push(callback);
    },
  };
  try {
    await definition?.setup(context);
  } catch (error) {
    throw new SceneError(layer.sceneId, layer.start, error);
  }
  return { layer, element, shadow, context, frames, random };
}

function mountImage(document: Document, element: HTMLElement, url: string): void {
  const image = document.createElement("img");
  image.alt = "";
  image.src = url;
  image.style.width = "100%";
  image.style.height = "100%";
  image.style.objectFit = "fill";
  image.style.display = "block";
  element.append(image);
}

function paintText(element: HTMLElement, layer: TextLayer): void {
  const align =
    layer.align === "left" ? "flex-start" : layer.align === "right" ? "flex-end" : "center";
  const label = element.firstElementChild;
  if (!(label instanceof HTMLElement)) return;
  label.style.justifyContent = align;
  label.style.color = layer.fill;
  label.style.fontFamily = `"${layer.fontFamily}", sans-serif`;
  label.style.fontSize = `${layer.fontSize}px`;
  label.textContent = layer.text;
}

function mountText(element: HTMLElement, layer: TextLayer): void {
  const label = element.ownerDocument.createElement("div");
  label.style.display = "flex";
  label.style.alignItems = "center";
  label.style.width = "100%";
  label.style.height = "100%";
  label.style.fontWeight = "400";
  label.style.lineHeight = "1.2";
  label.style.whiteSpace = "pre-wrap";
  // A layer of its own, painted at full opacity. The clip opacity is applied
  // when that layer is composited, so a fade does not re-rasterise the glyphs.
  label.style.transform = "translateZ(0)";
  element.append(label);
  paintText(element, layer);
}

function mountShape(element: HTMLElement, layer: Extract<VisualLayer, { kind: "shape" }>): void {
  element.style.background = layer.fill;
  element.style.borderRadius = layer.shape === "ellipse" ? "50%" : "0";
}

function applyBox(
  element: HTMLElement,
  layer: VisualLayer,
  opacity: number,
  visible: boolean,
): void {
  const box = layer.box;
  element.style.position = "absolute";
  element.style.margin = "0";
  element.style.left = `${box.x}px`;
  element.style.top = `${box.y}px`;
  element.style.width = `${box.width}px`;
  element.style.height = `${box.height}px`;
  element.style.transformOrigin = "center";
  element.style.transform = `rotate(${box.rotation}deg) scale(${box.scale})`;
  element.style.opacity = visible ? String(opacity) : "0";
  element.style.visibility = visible ? "visible" : "hidden";
  element.style.zIndex = String(layer.stacking);
  element.style.pointerEvents = "none";
}

function seekAnimations(root: ParentNode, timeMs: number): void {
  const elements = root.querySelectorAll("*");
  for (const element of elements) {
    for (const animation of element.getAnimations()) {
      animation.pause();
      try {
        animation.currentTime = timeMs;
      } catch {
        animation.currentTime = Math.max(0, timeMs);
      }
    }
    if (element.shadowRoot) seekAnimations(element.shadowRoot, timeMs);
  }
}

async function waitForAssets(document: Document, root: HTMLElement): Promise<void> {
  const images = [...root.querySelectorAll("img")];
  await Promise.all(
    images.map(async (image) => {
      if (image.complete && image.naturalWidth > 0) return;
      if (typeof image.decode === "function") {
        await image.decode().catch(() => undefined);
      }
    }),
  );
  await document.fonts?.ready;
}

function paintCaptions(
  document: Document,
  root: HTMLElement,
  graph: RenderGraph,
  frame: number,
): void {
  const cues = cuesAtFrame(graph.subtitles, frame);
  const existing = root.querySelector<HTMLElement>("[data-invook-captions]");
  if (cues.length === 0) {
    existing?.remove();
    return;
  }
  const node = existing ?? document.createElement("div");
  node.dataset["invookCaptions"] = "true";
  node.style.position = "absolute";
  node.style.left = "0";
  node.style.width = "100%";
  node.style.zIndex = "100000";
  node.style.display = "flex";
  node.style.flexDirection = "column";
  node.style.alignItems = "center";
  node.style.gap = "4px";
  node.style.pointerEvents = "none";
  const position = cues[0]?.style.position ?? "bottom";
  node.style.top = position === "top" ? "8%" : position === "middle" ? "42%" : "";
  node.style.bottom = position === "bottom" ? "8%" : "";
  node.replaceChildren();
  for (const cue of cues) {
    const line = document.createElement("p");
    line.textContent = cue.text;
    line.style.margin = "0";
    line.style.padding = "2px 8px";
    line.style.color = cue.style.color;
    line.style.background = cue.style.background;
    line.style.fontFamily = `"${cue.style.fontFamily}", "Invook Inter", sans-serif`;
    line.style.fontSize = `${cue.style.fontSize}px`;
    line.style.lineHeight = "1.2";
    node.append(line);
  }
  if (!existing) root.append(node);
}

function assertSceneSize(content: string, label: string): void {
  if (new TextEncoder().encode(content).length > MAX_SCENE_FILE_BYTES) {
    throw new Error(`${label} is larger than 256 KB.`);
  }
}
