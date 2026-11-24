// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/** Patches that arrive inside this window are applied together. */
export const PATCH_BATCH_MS = 150;

export type PatchBatch<T> = {
  push(item: T): void;
  flush(): void;
  dispose(): void;
};

export function createPatchBatch<T>(options: {
  readonly delayMs: number;
  schedule(callback: () => void, delayMs: number): number;
  cancel(handle: number): void;
  apply(items: readonly T[]): void;
}): PatchBatch<T> {
  let queued: T[] = [];
  let handle: number | null = null;

  function flush(): void {
    if (handle !== null) {
      options.cancel(handle);
      handle = null;
    }
    const items = queued;
    queued = [];
    if (items.length > 0) {
      options.apply(items);
    }
  }

  return {
    push(item) {
      queued.push(item);
      if (handle !== null) {
        return;
      }
      handle = options.schedule(() => {
        handle = null;
        flush();
      }, options.delayMs);
    },
    flush,
    dispose() {
      if (handle !== null) {
        options.cancel(handle);
      }
      handle = null;
      queued = [];
    },
  };
}
