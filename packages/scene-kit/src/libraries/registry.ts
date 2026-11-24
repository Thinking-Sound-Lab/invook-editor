// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

const CLOCK = Symbol.for("invook.clock");
const SEEKABLES = Symbol.for("invook.seekables");

export type SceneLibraryClock = {
  /** Composition time in milliseconds. One clock for the document. */
  timeMs: number;
  fps: number;
};

type GlobalBag = {
  [CLOCK]?: SceneLibraryClock;
  [SEEKABLES]?: Set<(clock: SceneLibraryClock) => void>;
};

function bag(): GlobalBag {
  return globalThis as GlobalBag;
}

export function publishClock(clock: SceneLibraryClock): void {
  bag()[CLOCK] = clock;
}

export function currentClock(): SceneLibraryClock {
  return bag()[CLOCK] ?? { timeMs: 0, fps: 30 };
}

export function registerSeekable(seek: (clock: SceneLibraryClock) => void): () => void {
  const store = bag();
  const seekables = store[SEEKABLES] ?? new Set<(clock: SceneLibraryClock) => void>();
  store[SEEKABLES] = seekables;
  seekables.add(seek);
  return () => {
    seekables.delete(seek);
  };
}

export function seekLibraries(clock: SceneLibraryClock): void {
  publishClock(clock);
  const seekables = bag()[SEEKABLES];
  if (!seekables) return;
  for (const seek of seekables) seek(clock);
}
