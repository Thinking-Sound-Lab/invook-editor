// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { zoomAt, type Overlay, type ShownZoom } from "@invook/schema/layer-math";
import { captionFonts, drawOverlays, loadCaptionFonts } from "@/lib/caption-draw";
import type { TimeStore } from "@/lib/time-store";

type OverlayProps = {
  readonly clock: TimeStore;
  /** Visual layers, in layer order. */
  readonly overlays: readonly Overlay[];
  readonly zooms: readonly ShownZoom[];
  /** The preview's video elements, which zoom with a CSS transform. */
  readonly videos: readonly React.RefObject<HTMLVideoElement | null>[];
};

/**
 * The layers over the preview: visual layers drawn on a canvas the size of the
 * picture, and zooms as a transform on the video. It redraws with the
 * playhead, outside React, using the export's own drawing code.
 */
export function LayerOverlay(props: OverlayProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const fonts = useRef(captionFonts());

  const draw = useCallback(() => {
    const element = canvas.current;
    if (!element) {
      return;
    }
    const { clock, overlays, zooms, videos } = latest.current;
    const time = clock.time();
    const framing = zoomAt(zooms, time);
    for (const ref of videos) {
      const video = ref.current;
      if (video) {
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
    context.clearRect(0, 0, width, height);
    drawOverlays(context, { width, height, time, fonts: fonts.current }, overlays);
  }, []);

  useEffect(() => props.clock.subscribe(draw), [props.clock, draw]);
  useLayoutEffect(draw, [draw, props.overlays, props.zooms]);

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

  // Leave the video unzoomed when the overlay goes away.
  useEffect(
    () => () => {
      for (const ref of latest.current.videos) {
        if (ref.current) {
          ref.current.style.transform = "";
        }
      }
    },
    [],
  );

  return (
    <canvas ref={canvas} aria-hidden className="pointer-events-none absolute inset-0 size-full" />
  );
}
