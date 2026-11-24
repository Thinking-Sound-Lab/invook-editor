// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export type ClockController = {
  readonly timeMs: number;
  setTime(timeMs: number): void;
  flush(): void;
  restore(): void;
};

type Timer = {
  id: number;
  fireAt: number;
  period: number | undefined;
  run: () => void;
};

/**
 * Replace the document clock with one driven by the frame number.
 * `requestAnimationFrame` runs once per flush. Timers due at the virtual
 * time run during that flush. Seeking backwards does not un-run a timer.
 */
type ClockView = Window & { Date: DateConstructor };

export function installClock(view: Window): ClockController {
  const host = view as ClockView;
  const OriginalDate = host.Date;
  let timeMs = 0;
  let nextId = 1;
  const frames = new Map<number, FrameRequestCallback>();
  const timers = new Map<number, Timer>();

  function PatchedDate(this: Date, ...args: unknown[]): Date | string {
    if (!new.target) return new OriginalDate(timeMs).toString();
    if (args.length === 0) return new OriginalDate(timeMs);
    return new (OriginalDate as unknown as new (...inner: unknown[]) => Date)(...args);
  }
  PatchedDate.now = () => timeMs;
  PatchedDate.parse = OriginalDate.parse;
  PatchedDate.UTC = OriginalDate.UTC;
  PatchedDate.prototype = OriginalDate.prototype;
  host.Date = PatchedDate as unknown as DateConstructor;

  const performance = view.performance;
  const originalNow = performance.now.bind(performance);
  performance.now = () => timeMs;

  const originalRaf = view.requestAnimationFrame.bind(view);
  const originalCancel = view.cancelAnimationFrame.bind(view);
  const originalSetTimeout = view.setTimeout.bind(view);
  const originalSetInterval = view.setInterval.bind(view);
  const originalClearTimeout = view.clearTimeout.bind(view);
  const originalClearInterval = view.clearInterval.bind(view);

  view.requestAnimationFrame = (callback) => {
    const id = nextId++;
    frames.set(id, callback);
    return id;
  };
  view.cancelAnimationFrame = (id) => {
    frames.delete(id);
  };
  view.setTimeout = ((handler: TimerHandler, delay = 0, ...args: unknown[]) => {
    const id = nextId++;
    timers.set(id, {
      id,
      fireAt: timeMs + Number(delay),
      period: undefined,
      run: () => invoke(handler, args),
    });
    return id;
  }) as typeof view.setTimeout;
  view.setInterval = ((handler: TimerHandler, delay = 0, ...args: unknown[]) => {
    const id = nextId++;
    const period = Number(delay);
    timers.set(id, {
      id,
      fireAt: timeMs + period,
      period,
      run: () => invoke(handler, args),
    });
    return id;
  }) as typeof view.setInterval;
  const clear = ((id?: number) => {
    if (id !== undefined) timers.delete(id);
  }) as typeof view.clearTimeout;
  view.clearTimeout = clear;
  view.clearInterval = clear as typeof view.clearInterval;

  return {
    get timeMs() {
      return timeMs;
    },
    setTime(next) {
      timeMs = next;
    },
    flush() {
      const queued = [...frames.values()];
      frames.clear();
      for (const callback of queued) callback(timeMs);
      for (let step = 0; step < 20; step += 1) {
        const due = [...timers.values()]
          .filter((timer) => timer.fireAt <= timeMs)
          .sort((left, right) => left.fireAt - right.fireAt || left.id - right.id);
        if (due.length === 0) break;
        for (const timer of due) {
          if (!timers.has(timer.id)) continue;
          if (timer.period === undefined) timers.delete(timer.id);
          else timer.fireAt += timer.period;
          timer.run();
        }
      }
    },
    restore() {
      host.Date = OriginalDate;
      performance.now = originalNow;
      view.requestAnimationFrame = originalRaf;
      view.cancelAnimationFrame = originalCancel;
      view.setTimeout = originalSetTimeout;
      view.setInterval = originalSetInterval;
      view.clearTimeout = originalClearTimeout;
      view.clearInterval = originalClearInterval;
    },
  };
}

function invoke(handler: TimerHandler, args: unknown[]): void {
  if (typeof handler === "function") handler(...args);
}
