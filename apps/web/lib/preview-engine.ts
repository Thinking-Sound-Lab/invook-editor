// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { outputToSource, type PlacedSpan } from "./cut-model";
import {
  JOIN_CROSSFADE_SECONDS,
  crossfadeGains,
  joinSides,
  type JoinSides,
  type Levels,
} from "./export-plan";

/** The shortest fade either side of a cut, where the sound beside it is not quiet. */
const LEAST_SIDE = JOIN_CROSSFADE_SECONDS / 2;
/**
 * The next span starts this early, silent and hidden, so it is already
 * playing when the join comes, however long the browser takes to start it.
 */
const PREROLL_SECONDS = 0.3;
/**
 * About how long a browser takes to start a paused, loaded video. A span at
 * the very start of its file has nothing before it to play early, so it is
 * started this long before the join instead.
 */
const START_DELAY_SECONDS = 0.06;
/** Fastest the early span plays, silent, to catch up when the browser was slow to start it. */
const CATCH_UP_RATE = 2;

/**
 * Plays the cut straight from the uploaded files, with nothing rendered.
 *
 * Two video elements take turns. While one plays a kept span, the other is
 * parked a moment before the next span. Shortly before the join it starts,
 * silent, and the two overlap over the cut as the export does (`joinSides`):
 * the next span fades in over the quiet sound before it while this one plays
 * on at full volume, and this one fades out over the quiet sound after it once
 * the next has taken over. A join the other element is not ready for switches
 * at the end of the span instead.
 *
 * A span with a speed plays at that playback rate, with the pitch kept. Times
 * compared with an element's clock are source seconds, so the crossfade and the
 * early start are scaled by the span's speed to last as long in the video.
 */
export class PreviewEngine {
  private placed: readonly PlacedSpan[] = [];
  /** How far each span's sound runs past its edges at the joins, in seconds of the video. */
  private sides: readonly JoinSides[] = [];
  private readonly levels = new Map<string, Levels>();
  private readonly urls = new Map<string, string>();
  private readonly fps = new Map<string, number>();
  private readonly pending = new WeakMap<HTMLVideoElement, number>();
  private readonly localUrls = new Set<string>();
  private readonly events = new AbortController();
  private generation = 0;
  private buffering = false;
  private active: 0 | 1 = 0;
  /** Index in `placed` of the span the active element plays. */
  private position = 0;
  /** Index in `placed` the standby element is parked for, or -1. */
  private standbyFor = -1;
  private parkedAt = 0;
  private playing = false;
  private frame = 0;
  private time = 0;
  /** A source frame outside the playhead is on screen, such as an edge being trimmed. */
  private holding = false;
  /** The cut changed while holding that frame; `position` catches up on the next play. */
  private stale = false;
  private muted = false;
  /** Index in `placed` of the span the standby element is already playing towards, or -1. */
  private early = -1;
  /** The element that played the last span, fading out past its end. */
  private fading: {
    readonly video: HTMLVideoElement;
    /** Source time where the fade starts: the end of its span. */
    readonly from: number;
    /** How long it lasts, in the element's source seconds. */
    readonly length: number;
  } | null = null;
  /** Whether the active element is still fading in after a crossfaded join. */
  private rising = false;

  constructor(
    private readonly videos: readonly [HTMLVideoElement, HTMLVideoElement],
    private readonly onTime: (time: number, playing: boolean) => void,
    private readonly onError: (sourceId: string) => void,
    private readonly onBuffering: (waiting: boolean) => void,
  ) {
    for (const video of videos) {
      video.playsInline = true;
      video.preload = "auto";
      // A faster or slower span keeps its voice's pitch.
      video.preservesPitch = true;
      const options = { signal: this.events.signal };
      const settle = () => {
        if (video.readyState < 1 || video.seeking) return;
        const target = this.pending.get(video);
        if (target !== undefined) {
          this.pending.delete(video);
          if (Math.abs(video.currentTime - target) > 0.001) {
            video.currentTime = target;
            return;
          }
        }
        if (video === this.videos[this.active] && video.readyState >= 2) {
          this.setBuffering(false);
          if (
            !this.holding &&
            this.standbyFor === -1 &&
            !this.fading &&
            this.placed[this.position + 1]
          ) {
            this.prepareStandby();
          }
        }
      };
      for (const event of ["loadedmetadata", "loadeddata", "seeked", "canplay", "playing"]) {
        video.addEventListener(event, settle, options);
      }
      video.addEventListener(
        "waiting",
        () => {
          if (video === this.videos[this.active] && this.playing) this.setBuffering(true);
        },
        options,
      );
      video.addEventListener(
        "error",
        () => {
          const sourceId = video.dataset["source"];
          if (sourceId) {
            this.pause();
            this.onError(sourceId);
          }
        },
        options,
      );
    }
    this.show();
  }

  private setBuffering(waiting: boolean): void {
    if (this.buffering === waiting) return;
    this.buffering = waiting;
    this.onBuffering(waiting);
    performance.mark(waiting ? "invook.preview.wait" : "invook.preview.ready");
  }

  private startActive(video: HTMLVideoElement): void {
    const generation = ++this.generation;
    void video.play().catch(() => {
      if (generation !== this.generation || !this.playing) return;
      this.pause();
      this.onError(video.dataset["source"]!);
    });
  }

  setSources(
    sources: readonly { id: string; url: string; file: File | null; fps: number | null }[],
  ): void {
    for (const source of sources) {
      // A refreshed link to the same file would only make the element reload it.
      if (!this.urls.has(source.id)) {
        const url = source.file ? URL.createObjectURL(source.file) : source.url;
        if (source.file) this.localUrls.add(url);
        this.urls.set(source.id, url);
      }
      this.fps.set(source.id, source.fps && source.fps > 0 ? source.fps : 30);
    }
  }

  /** Warm the visible decoder without installing an unedited timeline. */
  preload(sourceId: string): void {
    if (this.placed.length) throw new Error("Cannot preload over an active cut.");
    this.load(this.videos[this.active], sourceId, 0);
  }

  /** Wait for the final seek, including one queued behind metadata or another seek. */
  firstFrame(signal: AbortSignal): Promise<void> {
    if (!this.placed.length) return Promise.resolve();
    const video = this.videos[this.active];
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        for (const event of events) video.removeEventListener(event, check);
        signal.removeEventListener("abort", cancel);
        this.events.signal.removeEventListener("abort", cancel);
      };
      const cancel = () => {
        cleanup();
        reject(new DOMException("Stopped opening the cut", "AbortError"));
      };
      const check = () => {
        if (signal.aborted || this.events.signal.aborted) return cancel();
        if (video.error) {
          cleanup();
          reject(new Error("Could not decode the first frame of the cut."));
        } else if (video.readyState >= 2 && !video.seeking && !this.pending.has(video)) {
          cleanup();
          resolve();
        }
      };
      const events = ["loadeddata", "seeked", "canplay", "error"];
      for (const event of events) video.addEventListener(event, check);
      signal.addEventListener("abort", cancel);
      this.events.signal.addEventListener("abort", cancel);
      check();
    });
  }

  /**
   * Use a new cut, keeping the time in the finished video. A frame shown with
   * showSourceFrame, such as an edge just trimmed, stays on screen until the
   * next play or seek.
   */
  setCut(placed: readonly PlacedSpan[]): void {
    this.placed = placed;
    this.measureJoins();
    const total = this.duration();
    if (total <= 0) {
      this.pause();
      this.time = 0;
      this.onTime(0, false);
      return;
    }
    const time = Math.min(this.time, total);
    if (this.holding) {
      this.time = time;
      this.stale = true;
      this.onTime(time, false);
    } else {
      this.seek(time);
    }
  }

  /** A source's sound level, so its joins overlap over the quiet sound beside each cut. */
  setLevels(sourceId: string, levels: Levels): void {
    this.levels.set(sourceId, levels);
    this.measureJoins();
  }

  private measureJoins(): void {
    this.sides = joinSides(
      this.placed.map((span) => ({
        sourceId: span.sourceId,
        in: span.start,
        out: span.end,
        speed: span.speed,
      })),
      (sourceId) => this.levels.get(sourceId) ?? null,
    );
  }

  duration(): number {
    return this.placed.at(-1)?.outputEnd ?? 0;
  }

  currentTime(): number {
    return this.time;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.videos[this.active].muted = muted;
    // An early standby is unmuted by the next tick, once it reaches its crossfade.
    if (this.fading) {
      this.fading.video.muted = muted;
    }
  }

  play(): void {
    if (this.placed.length === 0) {
      return;
    }
    if (this.time >= this.duration() - 0.02) {
      this.seek(0);
    } else if (this.stale) {
      this.seek(this.time);
    }
    this.playing = true;
    const video = this.videos[this.active];
    video.muted = this.muted;
    video.playbackRate = this.placed[this.position]?.speed ?? 1;
    this.startActive(video);
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(this.tick);
    this.onTime(this.time, true);
  }

  pause(): void {
    this.generation++;
    this.setBuffering(false);
    this.playing = false;
    cancelAnimationFrame(this.frame);
    for (const video of this.videos) {
      video.pause();
    }
    if (this.early !== -1 || this.fading) {
      // The standby was started or is still fading out: park it again.
      this.calm();
      this.prepareStandby();
    }
    this.onTime(this.time, false);
  }

  toggle(): void {
    if (this.playing) {
      this.pause();
    } else {
      this.play();
    }
  }

  /** Jump to a time in the finished video. */
  seek(time: number): void {
    const found = outputToSource(this.placed, Math.max(0, time));
    if (!found) {
      return;
    }
    this.calm();
    this.position = found.position;
    this.stale = false;
    this.holding = false;
    const video = this.videos[this.active];
    this.load(video, found.span.sourceId, found.time);
    video.playbackRate = found.span.speed;
    this.time = Math.max(0, Math.min(time, this.duration()));
    this.show();
    if (this.playing) {
      video.muted = this.muted;
      this.startActive(video);
    }
    this.prepareStandby();
    this.onTime(this.time, this.playing);
  }

  /** Show one source frame, even one the cut leaves out, such as an edge being dragged. */
  showSourceFrame(sourceId: string, time: number): void {
    if (this.playing) {
      this.pause();
    }
    this.calm();
    this.holding = true;
    this.stale = true;
    this.load(this.videos[this.active], sourceId, time);
    this.show();
  }

  destroy(): void {
    this.events.abort();
    this.playing = false;
    this.generation++;
    cancelAnimationFrame(this.frame);
    for (const video of this.videos) {
      video.pause();
      video.removeAttribute("src");
      delete video.dataset["source"];
      video.load();
    }
    for (const url of this.localUrls) URL.revokeObjectURL(url);
    this.localUrls.clear();
  }

  private readonly tick = (): void => {
    if (!this.playing) {
      return;
    }
    this.fadeOut();
    const span = this.placed[this.position];
    const video = this.videos[this.active];
    if (!span) {
      this.pause();
      return;
    }
    // Source seconds this span plays per second of video.
    const rate = span.speed;
    const halfFrame = (0.5 / (this.fps.get(span.sourceId) ?? 30)) * rate;
    const waiting = this.pending.has(video) || video.seeking || video.readyState < 2;
    if (waiting || (this.buffering && !video.ended && video.readyState < 3)) {
      this.setBuffering(true);
      if (this.early !== -1) {
        this.early = -1;
        this.prepareStandby();
      }
      this.frame = requestAnimationFrame(this.tick);
      return;
    }
    this.setBuffering(false);
    const now = video.currentTime;
    if (this.rising) {
      // Finish the fade-in this span started before its cut, if it arrived late.
      const before = Math.max(LEAST_SIDE, this.sides[this.position]?.before ?? 0) * rate;
      const at = (now - (span.start - before)) / before;
      video.volume = crossfadeGains(at).in;
      this.rising = at < 1;
    }
    const index = this.position + 1;
    const next = this.placed[index];
    const standby = this.videos[this.active === 0 ? 1 : 0];
    // How early the next span can start, in this span's source seconds: as far before it as it was parked.
    const lead = next
      ? Math.min(PREROLL_SECONDS, (next.start - this.parkedAt) / next.speed + START_DELAY_SECONDS) *
        rate
      : 0;
    if (
      next &&
      this.early === -1 &&
      !this.fading &&
      now >= span.end - lead &&
      this.isParked(index)
    ) {
      // Start the next span now, muted and hidden, so it is playing at the join.
      standby.volume = 0;
      standby.muted = true;
      this.early = index;
      const generation = this.generation;
      void standby.play().catch(() => {
        // The browser refused: park it again and switch at the end of the span instead.
        if (this.generation === generation && this.early === index) {
          this.early = -1;
          this.prepareStandby();
        }
      });
    }
    if (next && this.early === index) {
      // The next span fades in over the quiet sound before it, in its own source seconds.
      const fadeIn = Math.max(LEAST_SIDE, this.sides[index]?.before ?? 0) * next.speed;
      // Where the standby should be if it had started on time; catch up while silent.
      const behind = next.start - ((span.end - now) / rate) * next.speed - standby.currentTime;
      standby.playbackRate =
        next.speed *
        (behind > 0.005 && now < span.end - (fadeIn / next.speed) * rate
          ? Math.min(CATCH_UP_RATE, 1 + behind * 12)
          : 1);
      // This span keeps its own sound at full volume up to its cut; it fades out after it.
      video.volume = 1;
      const rising = (standby.currentTime - (next.start - fadeIn)) / fadeIn;
      standby.volume = crossfadeGains(rising).in;
      // Muted until its fade starts: iOS ignores volume, and what comes before is cut.
      standby.muted = this.muted || rising < 0;
      // The standby must really be moving: one parked right on its span has not started yet.
      // And the picture changes only at the end of this span, never before it.
      const arrived =
        standby.currentTime >= next.start &&
        standby.currentTime > this.parkedAt + 0.001 &&
        now >= span.end - halfFrame;
      if (arrived || now >= span.end + LEAST_SIDE * rate || video.ended) {
        this.handOver(span, next, index);
      } else {
        this.time =
          span.outputStart + Math.min(Math.max(now - span.start, 0), span.end - span.start) / rate;
        this.onTime(this.time, true);
      }
    } else if (now >= span.end - halfFrame || video.ended) {
      this.advance();
    } else {
      const into = Math.min(Math.max(now - span.start, 0), span.end - span.start);
      this.time = span.outputStart + into / rate;
      this.onTime(this.time, true);
    }
    if (this.playing) {
      this.frame = requestAnimationFrame(this.tick);
    }
  };

  /** The early standby reached the join: show it, and let the last span fade out under it. */
  private handOver(span: PlacedSpan, next: PlacedSpan, index: number): void {
    this.generation++;
    const current = this.videos[this.active];
    const standby = this.videos[this.active === 0 ? 1 : 0];
    standby.playbackRate = next.speed;
    standby.muted = this.muted;
    if (standby.currentTime < next.start - 0.01) {
      // It started too late to catch up: jump to the span, rather than show what was cut.
      standby.currentTime = next.start;
    }
    // It plays on past its cut, fading out over the quiet sound after it.
    this.fading = {
      video: current,
      from: span.end,
      length: Math.max(LEAST_SIDE, this.sides[this.position]?.after ?? 0) * span.speed,
    };
    this.active = this.active === 0 ? 1 : 0;
    this.show();
    this.early = -1;
    this.rising = true;
    this.position = index;
    this.time = next.outputStart;
    this.onTime(this.time, true);
    // The faded-out element is parked for the following span once its fade ends.
    this.standbyFor = -1;
  }

  /** Fade the last span out by its own clock; once silent, park it for the next join. */
  private fadeOut(): void {
    const fading = this.fading;
    if (!fading) {
      return;
    }
    const at = (fading.video.currentTime - fading.from) / fading.length;
    if (at >= 1 || fading.video.paused || fading.video.ended) {
      fading.video.pause();
      fading.video.volume = 1;
      fading.video.muted = true;
      this.fading = null;
      this.prepareStandby();
      return;
    }
    fading.video.volume = crossfadeGains(at).out;
  }

  /** Stop any join in progress: no early standby, nothing fading, every element at full volume. */
  private calm(): void {
    this.early = -1;
    this.rising = false;
    if (this.fading) {
      this.fading.video.pause();
      this.fading = null;
    }
    for (const video of this.videos) {
      video.volume = 1;
      video.playbackRate = 1;
    }
  }

  /** Whether the standby element is parked, loaded, a moment before span `index`. */
  private isParked(index: number): boolean {
    const next = this.placed[index];
    const standby = this.videos[this.active === 0 ? 1 : 0];
    return (
      next !== undefined &&
      this.standbyFor === index &&
      standby.dataset["source"] === next.sourceId &&
      !this.pending.has(standby) &&
      Math.abs(standby.currentTime - this.parkedAt) < 0.05 &&
      !standby.seeking &&
      standby.readyState >= 3
    );
  }

  /** Switch at the end of a span, without a crossfade: the standby was not ready to start early. */
  private advance(): void {
    const index = this.position + 1;
    const next = this.placed[index];
    if (!next) {
      this.time = this.duration();
      this.pause();
      return;
    }
    const current = this.videos[this.active];
    const standby = this.videos[this.active === 0 ? 1 : 0];
    this.calm();
    if (this.isParked(index)) {
      standby.currentTime = next.start;
      standby.muted = this.muted;
      standby.playbackRate = next.speed;
      this.startActive(standby);
      current.pause();
      current.muted = true;
      this.active = this.active === 0 ? 1 : 0;
      this.show();
    } else {
      this.load(current, next.sourceId, next.start);
      current.playbackRate = next.speed;
      this.startActive(current);
    }
    this.position = index;
    this.time = next.outputStart;
    this.onTime(this.time, true);
    this.prepareStandby();
  }

  private prepareStandby(): void {
    const index = this.position + 1;
    const next = this.placed[index];
    const standby = this.videos[this.active === 0 ? 1 : 0];
    standby.pause();
    standby.muted = true;
    standby.volume = 1;
    standby.playbackRate = 1;
    // The hidden player must not compete for the same HTTP ranges before
    // the visible player can show its first frame. The media events above
    // start it as soon as the active seek settles.
    const active = this.videos[this.active];
    if (!next || active.readyState < 2 || active.seeking || this.pending.has(active)) {
      this.standbyFor = -1;
      return;
    }
    // A short clip cannot provide the full preroll. Park nearer to the
    // incoming word so a late handoff doesn't need a second seek.
    const remaining = this.placed[this.position]!.outputEnd - this.time;
    const lead = Math.max(0, Math.min(PREROLL_SECONDS, remaining - START_DELAY_SECONDS));
    this.parkedAt = Math.max(0, next.start - lead * next.speed);
    this.load(standby, next.sourceId, this.parkedAt);
    this.standbyFor = index;
  }

  /** Point an element at a source and a time, waiting for the file's metadata when it is new. */
  private load(video: HTMLVideoElement, sourceId: string, time: number): void {
    const url = this.urls.get(sourceId);
    if (!url) {
      throw new Error(`Missing preview source ${sourceId}`);
    }
    if (video.dataset["source"] !== sourceId) {
      video.dataset["source"] = sourceId;
      this.pending.set(video, time);
      video.src = url;
      if (video === this.videos[this.active]) this.setBuffering(true);
      return;
    }
    // Only one seek in flight per decoder. The next media event drains the latest target.
    if (video.readyState < 1 || video.seeking) {
      this.pending.set(video, time);
      return;
    }
    this.pending.delete(video);
    if (Math.abs(video.currentTime - time) > 0.001) video.currentTime = time;
  }

  private show(): void {
    this.videos.forEach((video, index) => {
      video.style.opacity = index === this.active ? "1" : "0";
    });
  }
}
