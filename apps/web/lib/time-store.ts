// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * The playhead, kept outside React state: it changes every frame while the
 * preview plays, and only the timeline canvas and the time label redraw.
 */
export type TimeStore = {
  time(): number;
  playing(): boolean;
  set(time: number, playing: boolean): void;
  subscribe(listener: () => void): () => void;
};

export function createTimeStore(): TimeStore {
  let time = 0;
  let playing = false;
  const listeners = new Set<() => void>();
  return {
    time: () => time,
    playing: () => playing,
    set(nextTime, nextPlaying) {
      if (nextTime === time && nextPlaying === playing) {
        return;
      }
      time = nextTime;
      playing = nextPlaying;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
