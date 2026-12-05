// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { motionValues, type MotionItem } from "@invook/schema/layer-math";

/**
 * Runs motion code (ADR 0046) in Web Workers, one per item, never in the page.
 *
 * A worker has no DOM and no localStorage, so the code cannot reach the
 * person's sign-in. Before the code loads, the worker removes its network,
 * storage and messaging functions, freezes Date.now and seeds Math.random per
 * frame, so the same moment always draws the same frame. The editor's
 * Content-Security-Policy keeps any worker to Invook's own origins as well.
 * A frame that throws, or takes too long, stops the item: it then draws
 * nothing and reports why.
 */

/** A frame has this long to draw before its item is stopped. The first frame also loads the code. */
const FRAME_TIMEOUT_MS = 500;
const FIRST_FRAME_TIMEOUT_MS = 3000;

// Everything is inside a function, so the motion code's own top-level names
// (draw, canvas, and any it likes) cannot clash with these.
const BOOTSTRAP = `"use strict";
(() => {
  const load = self.importScripts.bind(self);
  const post = self.postMessage.bind(self);
  const BLOCKED = ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "importScripts",
    "indexedDB", "caches", "BroadcastChannel", "Worker", "SharedWorker", "WebTransport",
    "Notification", "Request", "Response", "Headers"];
  for (let target = self; target; target = Object.getPrototypeOf(target)) {
    for (const name of BLOCKED) {
      try { delete target[name]; } catch (error) {}
    }
  }
  for (const name of BLOCKED) {
    try { Object.defineProperty(self, name, { value: undefined, writable: false, configurable: false }); } catch (error) {}
  }
  let seed = 1;
  Math.random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  Date.now = () => 0;
  let canvas = null;
  let context = null;
  let draw = null;
  let failed = null;
  self.onmessage = (event) => {
    const message = event.data;
    if (message.type === "code") {
      try {
        load(message.url);
        draw = typeof self.draw === "function" ? self.draw : null;
        if (!draw) failed = "The code does not define function draw(ctx, frame).";
      } catch (error) {
        failed = "The code did not load: " + (error && error.message ? error.message : String(error));
      }
      return;
    }
    if (message.type !== "frame") return;
    if (failed) {
      post({ id: message.id, error: failed });
      return;
    }
    try {
      if (!canvas || canvas.width !== message.width || canvas.height !== message.height) {
        canvas = new OffscreenCanvas(message.width, message.height);
        context = canvas.getContext("2d");
      }
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.globalAlpha = 1;
      context.clearRect(0, 0, canvas.width, canvas.height);
      seed = (Math.floor(message.frame.t * 1000) + 1) >>> 0;
      context.save();
      draw(context, Object.freeze(Object.assign({}, message.frame, {
        width: canvas.width,
        height: canvas.height,
        params: Object.freeze(message.frame.params),
      })));
      context.restore();
      const bitmap = canvas.transferToImageBitmap();
      post({ id: message.id, bitmap }, [bitmap]);
    } catch (error) {
      post({ id: message.id, error: "The code failed while drawing: " + (error && error.message ? error.message : String(error)) });
    }
  };
})();`;

type Pending = {
  readonly resolve: (bitmap: ImageBitmap | null) => void;
  readonly timer: ReturnType<typeof setTimeout>;
};

type Runner = {
  readonly worker: Worker;
  readonly code: string;
  readonly pending: Map<number, Pending>;
  frames: number;
};

export type MotionMoment = { readonly t: number; readonly duration: number };

export class MotionRunner {
  private readonly runners = new Map<string, Runner>();
  private readonly failures = new Map<string, { readonly code: string; readonly reason: string }>();
  private bootstrapUrl: string | null = null;
  private next = 0;

  constructor(private readonly onFailure: (itemId: string, reason: string) => void = () => {}) {}

  /** Whether this browser can run motion code. */
  static available(): boolean {
    return typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined";
  }

  /** Why an item stopped, or null when it runs. Changed code gets another chance. */
  failure(item: MotionItem): string | null {
    const failed = this.failures.get(item.id);
    return failed && failed.code === item.code ? failed.reason : null;
  }

  /** The item's frame at a moment, at this size; null when it cannot draw. */
  frame(
    item: MotionItem,
    moment: MotionMoment,
    width: number,
    height: number,
  ): Promise<ImageBitmap | null> {
    if (!MotionRunner.available() || this.failure(item)) {
      return Promise.resolve(null);
    }
    const runner = this.runner(item);
    const id = this.next++;
    const first = runner.frames === 0;
    runner.frames += 1;
    return new Promise((resolve) => {
      const timer = setTimeout(
        () => {
          runner.pending.delete(id);
          this.stop(item.id, item.code, "It took too long to draw a frame.");
          resolve(null);
        },
        first ? FIRST_FRAME_TIMEOUT_MS : FRAME_TIMEOUT_MS,
      );
      runner.pending.set(id, { resolve, timer });
      runner.worker.postMessage({
        type: "frame",
        id,
        width: Math.max(1, Math.round(width)),
        height: Math.max(1, Math.round(height)),
        frame: {
          t: moment.t,
          duration: moment.duration,
          progress: moment.duration > 0 ? Math.min(1, Math.max(0, moment.t / moment.duration)) : 0,
          params: motionValues(item.params),
        },
      });
    });
  }

  /** Stop the workers of items that are gone. */
  keep(ids: ReadonlySet<string>): void {
    for (const id of [...this.runners.keys()]) {
      if (!ids.has(id)) {
        this.end(id);
      }
    }
  }

  dispose(): void {
    for (const id of [...this.runners.keys()]) {
      this.end(id);
    }
    if (this.bootstrapUrl) {
      URL.revokeObjectURL(this.bootstrapUrl);
      this.bootstrapUrl = null;
    }
  }

  private runner(item: MotionItem): Runner {
    const current = this.runners.get(item.id);
    if (current && current.code === item.code) {
      return current;
    }
    if (current) {
      this.end(item.id);
    }
    this.bootstrapUrl ??= URL.createObjectURL(new Blob([BOOTSTRAP], { type: "text/javascript" }));
    const worker = new Worker(this.bootstrapUrl, { name: `motion ${item.id}` });
    const runner: Runner = { worker, code: item.code, pending: new Map(), frames: 0 };
    worker.onmessage = (
      event: MessageEvent<{ id: number; bitmap?: ImageBitmap; error?: string }>,
    ) => {
      const reply = event.data;
      const waiting = runner.pending.get(reply.id);
      if (!waiting) {
        reply.bitmap?.close();
        return;
      }
      clearTimeout(waiting.timer);
      runner.pending.delete(reply.id);
      if (reply.error) {
        this.stop(item.id, item.code, reply.error);
        waiting.resolve(null);
      } else {
        waiting.resolve(reply.bitmap ?? null);
      }
    };
    worker.onerror = (event) => {
      event.preventDefault();
      this.stop(item.id, item.code, event.message || "The code failed.");
    };
    const codeUrl = URL.createObjectURL(new Blob([item.code], { type: "text/javascript" }));
    worker.postMessage({ type: "code", url: codeUrl });
    // The worker reads the code before its first frame; the link is not needed after.
    setTimeout(() => URL.revokeObjectURL(codeUrl), FIRST_FRAME_TIMEOUT_MS);
    this.runners.set(item.id, runner);
    return runner;
  }

  private stop(itemId: string, code: string, reason: string): void {
    if (this.failures.get(itemId)?.code !== code) {
      this.failures.set(itemId, { code, reason });
      this.onFailure(itemId, reason);
    }
    this.end(itemId);
  }

  private end(itemId: string): void {
    const runner = this.runners.get(itemId);
    if (!runner) {
      return;
    }
    runner.worker.terminate();
    for (const waiting of runner.pending.values()) {
      clearTimeout(waiting.timer);
      waiting.resolve(null);
    }
    this.runners.delete(itemId);
  }
}
