// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export type CueTiming = {
  start: number;
  end: number;
  text: string;
};

export type CueStyle = {
  fontFamily: string;
  fontSize: number;
  color: string;
  background: string;
  position: "bottom" | "middle" | "top";
};

export type CueTrack = {
  burnIn: boolean;
  cues: readonly CueTiming[];
  style: CueStyle;
};

export type VisibleCue = {
  text: string;
  style: CueStyle;
};

/** Agent-supplied cues active at a frame. `start` is inclusive and `end` is exclusive. */
export function cuesAtFrame(tracks: readonly CueTrack[], frame: number): VisibleCue[] {
  const visible: VisibleCue[] = [];
  for (const track of tracks) {
    if (!track.burnIn) continue;
    for (const cue of track.cues) {
      if (frame >= cue.start && frame < cue.end && cue.text.trim().length > 0) {
        visible.push({ text: cue.text, style: track.style });
      }
    }
  }
  return visible;
}
