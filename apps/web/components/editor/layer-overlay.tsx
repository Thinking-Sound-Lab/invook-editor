// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import {
  momentIn,
  splitShift,
  zoomAt,
  type MotionItem,
  type Overlay,
  type ShownZoom,
} from "@invook/schema/layer-math";
import { captionFonts, drawOverlays, loadCaptionFonts } from "@/lib/caption-draw";
import { MotionRunner } from "@/lib/motion-runner";
import type { TimeStore } from "@/lib/time-store";

type OverlayProps = {
  readonly clock: TimeStore;
  /** Visual layers, in layer order. */
  readonly overlays: readonly Overlay[];
  readonly zooms: readonly ShownZoom[];
  /** The preview's video elements, which zoom with a CSS transform. */
  readonly videos: readonly React.RefObject<HTMLVideoElement | null>[];
  /** A motion item's code failed or hung, and it stopped. */
  readonly onMotionFailure?: (itemId: string, reason: string) => void;
  /** Image items' pictures, by asset id, as they finish loading. */
  readonly pictures: ReadonlyMap<string, ImageBitmap>;
};

/** Motion frames are asked for on this grid, so a still playhead asks once. */
const MOTION_FPS = 30;

type MotionFrame = {
  readonly item: MotionItem;
  readonly t: number;
  readonly width: number;
  readonly bitmap: ImageBitmap;
};

/**
 * The layers over the preview: visual layers drawn on a canvas the size of the
 * picture, and zooms as a transform on the video. It redraws with the
 * playhead, outside React, using the export's own drawing code. Motion code
 * draws in workers; the newest frame each one sent is shown.
 */
export function LayerOverlay(props: OverlayProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const fonts = useRef(captionFonts());
  const runner = useRef<MotionRunner | null>(null);
  const frames = useRef(new Map<string, MotionFrame>());
  const asking = useRef(new Set<string>());

  const draw = useCallback(() => {
    const element = canvas.current;
    if (!element) {
      return;
    }
    const { clock, overlays, zooms, videos, pictures } = latest.current;
    const time = clock.time();
    const framing = zoomAt(zooms, time);
    // Under a 50/50 picture the speaker moves into the bottom half, as the export draws it.
    const shift = splitShift(overlays, time);
    for (const ref of videos) {
      const video = ref.current;
      if (!video) {
        continue;
      }
      if (shift !== null) {
        video.style.transformOrigin = "50% 50%";
        video.style.transform = `translateY(${shift * 100}%)`;
        video.style.clipPath = `inset(${(0.5 - shift) * 100}% 0 0 0)`;
      } else {
        video.style.clipPath = "";
        video.style.transformOrigin = `${framing.x * 100}% ${framing.y * 100}%`;
        video.style.transform = framing.scale === 1 ? "" : `scale(${framing.scale})`;
      }
    }
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(element.clientWidth * ratio));
    const height = Math.max(1, Math.round(element.clientHeight * ratio));
    if (element.width !== width || element.height !== height) {
      element.width = width;
      element.height = height;
    }
    const context = element.getContext("2d");
    if (!context) {
      return;
    }

    const motion = new Map<string, ImageBitmap>();
    for (const overlay of overlays) {
      if (overlay.kind !== "motion") {
        continue;
      }
      const moment = momentIn(overlay.pieces, time);
      if (!moment) {
        continue;
      }
      const item = overlay.item;
      const shown = frames.current.get(item.id);
      if (shown && shown.item.code === item.code) {
        motion.set(item.id, shown.bitmap);
      }
      const t = Math.round(moment.t * MOTION_FPS) / MOTION_FPS;
      const current = shown?.item === item && shown.t === t && shown.width === width;
      if (current || asking.current.has(item.id)) {
        continue;
      }
      runner.current ??= new MotionRunner((id, reason) =>
        latest.current.onMotionFailure?.(id, reason),
      );
      asking.current.add(item.id);
      void runner.current
        .frame(item, { t, duration: moment.duration }, width, height)
        .then((bitmap) => {
          asking.current.delete(item.id);
          if (!bitmap) {
            return;
          }
          frames.current.get(item.id)?.bitmap.close();
          frames.current.set(item.id, { item, t, width, bitmap });
          // Show it now, even with the playhead still.
          requestAnimationFrame(() => draw());
        });
    }

    context.clearRect(0, 0, width, height);
    drawOverlays(
      context,
      { width, height, time, fonts: fonts.current },
      overlays,
      motion,
      pictures,
    );
  }, []);

  useEffect(() => props.clock.subscribe(draw), [props.clock, draw]);
  useLayoutEffect(draw, [draw, props.overlays, props.zooms, props.pictures]);

  // Let go of the workers and frames of motion items that are gone.
  useEffect(() => {
    const ids = new Set(
      props.overlays.flatMap((overlay) => (overlay.kind === "motion" ? [overlay.item.id] : [])),
    );
    runner.current?.keep(ids);
    for (const [id, frame] of frames.current) {
      if (!ids.has(id)) {
        frame.bitmap.close();
        frames.current.delete(id);
      }
    }
  }, [props.overlays]);

  useEffect(() => {
    let live = true;
    fonts.current = captionFonts();
    void loadCaptionFonts(fonts.current).then(() => live && draw());
    const element = canvas.current;
    const observer = element ? new ResizeObserver(draw) : null;
    if (element) {
      observer?.observe(element);
    }
    return () => {
      live = false;
      observer?.disconnect();
    };
  }, [draw]);

  // Leave the video unzoomed and the workers stopped when the overlay goes away.
  useEffect(
    () => () => {
      for (const ref of latest.current.videos) {
        if (ref.current) {
          ref.current.style.transform = "";
          ref.current.style.clipPath = "";
        }
      }
      runner.current?.dispose();
      for (const frame of frames.current.values()) {
        frame.bitmap.close();
      }
      frames.current.clear();
    },
    [],
  );

  return (
    <canvas ref={canvas} aria-hidden className="pointer-events-none absolute inset-0 size-full" />
  );
}
