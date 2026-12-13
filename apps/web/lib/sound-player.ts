// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { soundTime, type ShownSound } from "@invook/schema/layer-math";

/** How far an audio element may drift from the playhead before it is moved back. */
const DRIFT_SECONDS = 0.05;

/**
 * Plays audio items (music, a voiceover) in the preview, in step with the
 * playhead: one audio element per item, playing only while the playhead is
 * inside it. The export mixes the same items from the decoded files.
 */
export class SoundPlayer {
  private readonly elements = new Map<string, HTMLAudioElement>();
  private sounds: readonly ShownSound[] = [];

  /** Use these items, with each file's link by asset id. */
  setSounds(sounds: readonly ShownSound[], urls: ReadonlyMap<string, string>): void {
    this.sounds = sounds;
    const ids = new Set(sounds.map((sound) => sound.item.id));
    for (const [id, element] of this.elements) {
      if (!ids.has(id)) {
        element.pause();
        element.removeAttribute("src");
        element.load();
        this.elements.delete(id);
      }
    }
    for (const sound of sounds) {
      const url = urls.get(sound.item.assetId);
      let element = this.elements.get(sound.item.id);
      if (!url) {
        continue;
      }
      if (!element) {
        element = new Audio();
        element.preload = "auto";
        this.elements.set(sound.item.id, element);
      }
      if (element.dataset["asset"] !== sound.item.assetId) {
        element.dataset["asset"] = sound.item.assetId;
        element.src = url;
      }
    }
  }

  /** Follow the playhead: play what it is inside, at the right place in each file. */
  sync(time: number, playing: boolean, muted: boolean): void {
    for (const sound of this.sounds) {
      const element = this.elements.get(sound.item.id);
      if (!element) {
        continue;
      }
      const at = soundTime(sound, time);
      if (!playing || at === null) {
        if (!element.paused) {
          element.pause();
        }
        if (at !== null && Math.abs(element.currentTime - at) > 0.05) {
          element.currentTime = at;
        }
        continue;
      }
      element.volume = sound.item.volume;
      element.muted = muted;
      if (Math.abs(element.currentTime - at) > DRIFT_SECONDS) {
        element.currentTime = at;
      }
      if (element.paused) {
        void element.play().catch(() => undefined);
      }
    }
  }

  destroy(): void {
    for (const element of this.elements.values()) {
      element.pause();
      element.removeAttribute("src");
      element.load();
    }
    this.elements.clear();
  }
}

/** Pictures by asset id, fetched once and decoded, for the preview and the export to draw. */
export class PictureCache {
  private readonly pictures = new Map<string, ImageBitmap>();
  private readonly loading = new Map<string, Promise<ImageBitmap | null>>();

  constructor(private readonly onLoad: () => void = () => undefined) {}

  /** The decoded pictures so far. */
  get ready(): ReadonlyMap<string, ImageBitmap> {
    return this.pictures;
  }

  /** Start fetching any of these pictures not fetched yet. */
  want(assets: Iterable<{ readonly assetId: string; readonly url: string }>): void {
    for (const asset of assets) {
      void this.load(asset.assetId, asset.url);
    }
  }

  /** One picture, fetched and decoded; null when it cannot be read. */
  load(assetId: string, url: string): Promise<ImageBitmap | null> {
    const known = this.loading.get(assetId);
    if (known) {
      return known;
    }
    const loading = fetch(url)
      .then((response) => (response.ok ? response.blob() : Promise.reject(new Error("gone"))))
      .then((blob) => createImageBitmap(blob))
      .then((bitmap) => {
        this.pictures.set(assetId, bitmap);
        this.onLoad();
        return bitmap;
      })
      .catch(() => null);
    this.loading.set(assetId, loading);
    return loading;
  }

  dispose(): void {
    for (const bitmap of this.pictures.values()) {
      bitmap.close();
    }
    this.pictures.clear();
    this.loading.clear();
  }
}
