// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createPreview, type PreviewController } from "@invook/player";
import { createRuntime, installClock, type Runtime, type SceneBundle } from "@invook/runtime";
import type { RenderGraph } from "@invook/timeline";

type CompositionCommand = {
  readonly channel?: string;
  readonly command?: string;
  readonly graph?: RenderGraph;
  readonly scenes?: Record<string, SceneBundle>;
  readonly frame?: number;
  readonly volume?: number;
};

const nativeFrame = window.requestAnimationFrame.bind(window);
const cancelNativeFrame = window.cancelAnimationFrame.bind(window);
const nativeInterval = window.setInterval.bind(window);
const nativeClearInterval = window.clearInterval.bind(window);

export function boot(root: HTMLElement): void {
  const clock = installClock(window);
  let runtime: Runtime | null = null;
  let preview: PreviewController | null = null;
  let graph: RenderGraph | null = null;
  let timer = 0;

  window.addEventListener("message", (event) => {
    const data = event.data as CompositionCommand;
    if (data?.channel !== "invook-composition") {
      return;
    }
    void handle(data);
  });

  async function handle(data: CompositionCommand): Promise<void> {
    if (data.command === "load" && data.graph) {
      graph = data.graph;
      runtime = createRuntime({
        document,
        root,
        graph,
        scenes: data.scenes ?? {},
        assets: {},
        clock,
        mode: "preview",
      });
      const context = new AudioContext({ sampleRate: 48_000 });
      preview = await createPreview({
        runtime,
        graph,
        context,
        scheduleFrame: nativeFrame,
        cancelFrame: cancelNativeFrame,
        loadBuffer: loadAudio,
      });
      await preview.seek(0);
      publish();
      return;
    }
    if (!preview || (!data.graph && data.command === "graph")) {
      return;
    }
    if (data.command === "graph" && data.graph && preview) {
      graph = data.graph;
      await preview.replaceGraph(data.graph, data.scenes ? { scenes: data.scenes } : undefined);
      publish();
      return;
    }
    if (data.command === "play") {
      await preview?.play();
    } else if (data.command === "pause") {
      preview?.pause();
    } else if (data.command === "seek" && typeof data.frame === "number") {
      await preview?.seek(data.frame);
    } else if (data.command === "volume" && typeof data.volume === "number") {
      preview?.setVolume(data.volume);
    }
    publish();
  }

  function publish(): void {
    if (!preview || !graph) {
      return;
    }
    const measured = preview.measure();
    window.parent.postMessage(
      {
        channel: "invook-composition",
        event: "time",
        frame: measured.frame,
        seconds: measured.masterSeconds,
        durationFrames: graph.duration,
        playing: preview.playing,
      },
      "*",
    );
  }

  timer = nativeInterval(publish, 100);
  window.parent.postMessage({ channel: "invook-composition", event: "ready" }, "*");
  window.addEventListener("pagehide", () => {
    nativeClearInterval(timer);
    preview?.dispose();
  });
}

async function loadAudio(url: string): Promise<AudioBuffer> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not load audio ${url}`);
  }
  const bytes = await response.arrayBuffer();
  const context = new AudioContext({ sampleRate: 48_000 });
  return context.decodeAudioData(bytes.slice(0));
}
