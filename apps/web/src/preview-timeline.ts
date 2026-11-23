// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export type TimelineClipView = {
  readonly id: string;
  readonly name: string;
  readonly start: number;
  readonly duration: number;
};

export type TimelineTrackView = {
  readonly id: string;
  readonly name: string;
  readonly clips: readonly TimelineClipView[];
};

type ClipLike = {
  readonly id: string;
  readonly name?: string | undefined;
  readonly type: string;
  readonly start: number;
  readonly duration: number;
  readonly text?: string | undefined;
};

type TrackLike = {
  readonly id: string;
  readonly name?: string | undefined;
  readonly kind: string;
  readonly clips: readonly ClipLike[];
};

/** A read-only drawing of the tracks. It does not describe a drag, trim, or delete. */
export function timelineView(tracks: readonly TrackLike[]): {
  readonly duration: number;
  readonly tracks: readonly TimelineTrackView[];
} {
  let duration = 1;
  const views = tracks.map((track) => {
    const clips = track.clips.map((clip) => {
      duration = Math.max(duration, clip.start + clip.duration);
      return {
        id: clip.id,
        name: clip.name ?? clip.text ?? clip.type,
        start: clip.start,
        duration: clip.duration,
      };
    });
    return { id: track.id, name: track.name ?? track.kind, clips };
  });
  return { duration, tracks: views };
}

/** A click on the ruler becomes a frame. It never becomes an edit. */
export function frameAtRatio(duration: number, ratio: number): number {
  if (duration <= 1) {
    return 0;
  }
  const clamped = Math.min(1, Math.max(0, ratio));
  return Math.min(duration - 1, Math.floor(clamped * duration));
}
