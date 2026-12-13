// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from "vitest";
import { cutFromClips, placeCut } from "./cut-model";
import { PreviewEngine } from "./preview-engine";
import { clearUploads, localSource, rememberUpload } from "./preview-store";

class Decoder extends EventTarget {
  dataset: Record<string, string> = {};
  style = {};
  src = "";
  readyState = 0;
  seeking = false;
  targets: number[] = [];
  pause = vi.fn();
  play = vi.fn(async () => {});
  load = vi.fn();
  removeAttribute = vi.fn();
  canPlayType = vi.fn(() => "probably");
  get currentTime() {
    return this.targets.at(-1) ?? 0;
  }
  set currentTime(target: number) {
    this.seeking = true;
    this.targets.push(target);
  }
  complete(event: string) {
    this.seeking = false;
    this.readyState = 4;
    this.dispatchEvent(new Event(event));
  }
  element() {
    return this as unknown as HTMLVideoElement;
  }
}

function createPlayer(file: File | null) {
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  const a = new Decoder();
  const b = new Decoder();
  const waiting = vi.fn();
  const error = vi.fn();
  const engine = new PreviewEngine([a.element(), b.element()], vi.fn(), error, waiting);
  engine.setSources([{ id: "s1", url: "/preview", file, fps: 30 }]);
  return { a, b, waiting, error, engine };
}

function setup(file: File | null) {
  const player = createPlayer(file);
  player.engine.setCut(
    placeCut(
      cutFromClips(
        [{ id: "s1", fps: 30, durationSeconds: 10 }],
        [
          { sourceId: "s1", in: 1, out: 5 },
          { sourceId: "s1", in: 7, out: 9 },
        ],
      ),
    ),
  );
  return player;
}
afterEach(() => {
  clearUploads();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("preview", () => {
  it("keeps the preloaded player and waits for the first kept frame, even after a late cut", async () => {
    const { a, engine } = createPlayer(null);
    engine.preload("s1");
    a.complete("loadedmetadata");
    a.complete("loadeddata");
    expect(a.src).toBe("/preview");
    engine.setSources([{ id: "s1", url: "/refreshed", file: null, fps: 30 }]);
    engine.setCut(
      placeCut(
        cutFromClips(
          [{ id: "s1", fps: 30, durationSeconds: 10 }],
          [{ sourceId: "s1", in: 4.5, out: 8 }],
        ),
      ),
    );
    const shown = vi.fn();
    const wait = engine.firstFrame(new AbortController().signal).then(shown);
    await Promise.resolve();
    expect(shown).not.toHaveBeenCalled();
    expect(a.src).toBe("/preview");
    expect(a.targets).toEqual([4.5]);
    a.complete("seeked");
    await wait;
    expect(shown).toHaveBeenCalledTimes(1);
    expect(a.play).not.toHaveBeenCalled();
    engine.destroy();
  });

  it("waits for the new opening take when a story reorder replaces the preloaded source", async () => {
    const { a, engine } = createPlayer(null);
    engine.preload("s1");
    engine.setSources([{ id: "s2", url: "/second", file: null, fps: 30 }]);
    engine.setCut(
      placeCut(
        cutFromClips(
          [
            { id: "s1", fps: 30, durationSeconds: 10 },
            { id: "s2", fps: 30, durationSeconds: 10 },
          ],
          [{ sourceId: "s2", in: 2, out: 3 }],
        ),
      ),
    );
    const shown = vi.fn();
    const wait = engine.firstFrame(new AbortController().signal).then(shown);
    expect(a.src).toBe("/second");
    a.complete("loadedmetadata");
    await Promise.resolve();
    expect(shown).not.toHaveBeenCalled();
    expect(a.targets).toEqual([2]);
    a.complete("seeked");
    await wait;
    expect(shown).toHaveBeenCalledTimes(1);
    engine.destroy();
  });

  it("cancels a pending opening on navigation and reports a failed decode", async () => {
    const { a, engine } = setup(null);
    const controller = new AbortController();
    const pending = engine.firstFrame(controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    const next = engine.firstFrame(new AbortController().signal);
    Object.assign(a, { error: new Error("decode") });
    a.dispatchEvent(new Event("error"));
    await expect(next).rejects.toThrow("decode the first frame");
    engine.destroy();
  });

  it("shares one local URL, scoped to the project, and releases it on close", () => {
    const file = new File(["video"], "take.mp4", { type: "video/mp4" });
    rememberUpload("project", "take", file);
    const source = { assetId: "take", videoCodec: "h264" };
    const player = new Decoder();
    expect(localSource("other", source, player.element())).toBeNull();
    expect(localSource("project", source, player.element())).toBe(file);
    player.canPlayType.mockReturnValue("");
    expect(localSource("project", source, player.element())).toBeNull();
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    const { a, b, engine } = setup(file);
    expect(a.src).toMatch(/^blob:/);
    a.complete("loadedmetadata");
    a.complete("seeked");
    expect(b.src).toBe(a.src);
    engine.destroy();
    expect(revoke).toHaveBeenCalledExactlyOnceWith(a.src);
  });

  it("opens on the first kept frame without needing a play click", () => {
    const { a, b, engine, waiting } = setup(null);
    expect(waiting).toHaveBeenLastCalledWith(true);
    expect(b.src).toBe("");
    a.complete("loadedmetadata");
    expect(a.targets).toEqual([1]);
    expect(b.src).toBe("");
    expect(waiting).toHaveBeenLastCalledWith(true);
    a.complete("seeked");
    expect(waiting).toHaveBeenLastCalledWith(false);
    expect(b.src).toBe("/preview");
    expect(a.play).not.toHaveBeenCalled();
    engine.destroy();
  });

  it("coalesces seeks before metadata and while decoding, and ignores standby stalls", () => {
    const { a, b, engine, waiting } = setup(null);
    expect(a.src).toBe("/preview");
    engine.seek(0.4);
    engine.seek(1);
    expect(a.targets).toEqual([]);
    a.complete("loadedmetadata");
    engine.seek(2);
    engine.seek(3);
    expect(a.targets).toEqual([2]);
    a.complete("seeked");
    expect(a.targets).toEqual([2, 4]);
    a.complete("seeked");
    engine.play();
    b.dispatchEvent(new Event("waiting"));
    expect(waiting).toHaveBeenLastCalledWith(false);
    a.dispatchEvent(new Event("waiting"));
    expect(waiting).toHaveBeenLastCalledWith(true);
    a.complete("playing");
    expect(waiting).toHaveBeenLastCalledWith(false);
    engine.destroy();
  });

  it("ignores a superseded play rejection after a new seek", async () => {
    const { a, engine, error } = setup(null);
    a.play.mockRejectedValueOnce(new Error("interrupted"));
    engine.play();
    engine.seek(1);
    await Promise.resolve();
    expect(error).not.toHaveBeenCalled();
    expect(engine.isPlaying()).toBe(true);
    engine.destroy();
  });
});
