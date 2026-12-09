// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { Captions, Film, Focus, Layers, Plus, Shapes, Type, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CaptionPage, Overlay, ShownZoom } from "@invook/schema/layer-math";
import type { Filmstrip } from "@/lib/api";
import {
  gapLabel,
  layoutCut,
  moveEdge,
  outputToX,
  placeCut,
  segmentAt,
  segmentTime,
  sourceToOutput,
  type Cut,
  type CutSource,
  type Layout,
  type Segment,
  type Span,
  type Word,
} from "@/lib/cut-model";
import type { TimeStore } from "@/lib/time-store";

export type Peaks = { readonly perSecond: number; readonly values: Uint8Array };

export type TimelineSource = CutSource & {
  readonly filename: string;
  readonly peaks: Peaks | null;
  readonly filmstrip: Filmstrip | null;
  readonly words: readonly Word[] | null;
};

export type Selection =
  | { readonly kind: "kept"; readonly sourceId: string; readonly index: number }
  | {
      readonly kind: "edge";
      readonly sourceId: string;
      readonly index: number;
      readonly side: "start" | "end";
    }
  | { readonly kind: "gap"; readonly sourceId: string; readonly gap: Span }
  /** A caption, by when it starts in the finished video. */
  /** One caption of a captions item, by when it starts in the finished video. */
  | { readonly kind: "caption"; readonly itemId: string; readonly start: number }
  /** A layer item, such as a zoom. */
  | { readonly kind: "item"; readonly id: string };

/** A selection on the video track: a piece, one of its edges, or a cut part. */
export type CutSelection = Extract<Selection, { kind: "kept" | "edge" | "gap" }>;

export function onCut(selection: Selection | null): selection is CutSelection {
  return selection !== null && selection.kind !== "caption" && selection.kind !== "item";
}

const RULER_TOP = 4;
const VIDEO_TOP = 24;
const VIDEO_HEIGHT = 52;
const AUDIO_TOP = VIDEO_TOP + VIDEO_HEIGHT + 6;
const AUDIO_HEIGHT = 34;
const TRACKS_BOTTOM = AUDIO_TOP + AUDIO_HEIGHT;
/** Layer rows under the audio track, shown when the layer exists. */
const LANE_GAP = 6;
const CAPTION_HEIGHT = 22;
const ZOOM_HEIGHT = 18;
const ZOOM_COLOR = "oklch(0.78 0.14 75)";
const TEXT_COLOR = "oklch(0.72 0.12 265)";
const MOTION_COLOR = "oklch(0.74 0.12 175)";

/** One layer track as a row under the audio, with its items placed through the cut. */
export type LayerRow = {
  readonly trackId: string;
  readonly name: string;
  readonly overlays: readonly Overlay[];
  readonly zooms: readonly ShownZoom[];
};

type Lane = { readonly row: LayerRow; readonly top: number; readonly height: number };
type Lanes = { readonly rows: readonly Lane[]; readonly height: number };

/** Where each layer row sits, and the timeline's height with them. */
function lanesFor(rows: readonly LayerRow[]): Lanes {
  let bottom = TRACKS_BOTTOM;
  const lanes = rows.map((row) => {
    const top = bottom + LANE_GAP;
    const height = row.overlays.length > 0 ? CAPTION_HEIGHT : ZOOM_HEIGHT;
    bottom = top + height;
    return { row, top, height };
  });
  return { rows: lanes, height: bottom + 10 };
}

/** Width of a trim handle on the selected piece. */
const HANDLE = 12;
/** The audio track's colour, as in phone editors. */
const AUDIO_COLOR = "oklch(0.62 0.24 350)";
/** After the person scrolls, the playhead does not pull the strip back for this long. */
const HOLD_MS = 250;

type EdgeSelection = Extract<Selection, { kind: "edge" }>;

type Drag =
  | {
      readonly mode: "edge";
      readonly startX: number;
      readonly cut: Cut;
      readonly source: CutSource;
      readonly index: number;
      readonly side: "start" | "end";
      readonly time: number;
      latest: Cut;
    }
  | {
      readonly mode: "pan";
      readonly startClientX: number;
      readonly startScroll: number;
      moved: boolean;
    };

type TimelineProps = {
  readonly cut: Cut;
  readonly sources: readonly TimelineSource[];
  readonly pixelsPerSecond: number;
  readonly showRemoved: boolean;
  readonly selection: Selection | null;
  readonly clock: TimeStore;
  readonly muted: boolean;
  readonly addHref: string;
  /** Captions as they play, or null when there are none. */
  /** Layer tracks, in layer order, as rows under the audio. */
  readonly layerRows: readonly LayerRow[];
  readonly onSelect: (selection: Selection | null) => void;
  /** The person moved through the video to a time in the finished cut. */
  readonly onScrub: (time: number) => void;
  /** The person stopped over a cut part: show that source frame; playing resumes at `resume`. */
  readonly onScrubRemoved: (sourceId: string, time: number, resume: number) => void;
  readonly onShowFrame: (sourceId: string, time: number) => void;
  readonly onLiveCut: (cut: Cut) => void;
  readonly onCommit: (cut: Cut, selection: Selection | null) => void;
  readonly onRestore: (sourceId: string, gap: Span) => void;
  readonly onZoom: (pixelsPerSecond: number) => void;
  readonly onToggleMute: () => void;
};

/**
 * The timeline, laid out like a phone video editor: the playhead stays in the
 * middle and the tracks slide under it. Scrolling or dragging moves through the
 * video; tapping a piece selects it and shows its trim handles.
 */
export function Timeline(props: TimelineProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const expected = useRef(0);
  const lastUser = useRef(0);
  const [viewport, setViewport] = useState(0);
  const layout = useMemo(
    () => layoutCut(props.cut, props.sources, props.pixelsPerSecond, props.showRemoved),
    [props.cut, props.sources, props.pixelsPerSecond, props.showRemoved],
  );
  const sourceById = useMemo(
    () => new Map(props.sources.map((source) => [source.id, source])),
    [props.sources],
  );
  const lanes = useMemo(() => lanesFor(props.layerRows), [props.layerRows]);

  // The latest props for event handlers and the clock subscription.
  const latest = useRef<State>({ props, layout, sourceById, lanes });
  latest.current = { props, layout, sourceById, lanes };

  const draw = useCallback(() => {
    const element = canvas.current;
    const box = scroller.current;
    if (element && box) {
      paint(element, box.scrollLeft, box.clientWidth, latest.current);
    }
  }, []);

  /** Put a strip position under the playhead without treating it as the person's scroll. */
  const scrollTo = useCallback((x: number) => {
    const box = scroller.current;
    if (!box) {
      return;
    }
    expected.current = Math.max(0, Math.min(x, box.scrollWidth - box.clientWidth));
    box.scrollLeft = expected.current;
    expected.current = box.scrollLeft;
  }, []);

  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) {
      return;
    }
    const observer = new ResizeObserver(() => setViewport(box.clientWidth));
    observer.observe(box);
    setViewport(box.clientWidth);
    return () => observer.disconnect();
  }, []);

  // A new layout (an edit, a zoom, cut parts shown or hidden) keeps the playhead's time centred.
  useLayoutEffect(() => {
    if (!drag.current) {
      scrollTo(outputToX(layout, props.clock.time()));
    }
    draw();
  }, [layout, viewport, props.clock, scrollTo, draw]);

  useLayoutEffect(draw, [draw, props.selection, props.sources, props.layerRows]);

  // The strip follows the playhead while playing and after a seek from elsewhere.
  useEffect(
    () =>
      props.clock.subscribe(() => {
        const box = scroller.current;
        if (box && !drag.current && performance.now() - lastUser.current > HOLD_MS) {
          const x = outputToX(latest.current.layout, props.clock.time());
          if (Math.abs(box.scrollLeft - x) > 1) {
            scrollTo(x);
          }
        }
        draw();
      }),
    [props.clock, draw, scrollTo],
  );

  // Ctrl or Cmd with the wheel (and a trackpad pinch) zooms; the wheel alone scrolls.
  useEffect(() => {
    const box = scroller.current;
    if (!box) {
      return;
    }
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const current = latest.current.props.pixelsPerSecond;
        latest.current.props.onZoom(current * Math.exp(-event.deltaY * 0.01));
      } else if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
        event.preventDefault();
        box.scrollLeft += event.deltaY;
      }
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => box.removeEventListener("wheel", onWheel);
  }, []);

  /** Move through the video to the strip position under the playhead. */
  const scrubAt = (x: number) => {
    const { props: current, layout: strip } = latest.current;
    const segment = segmentAt(strip, x) ?? nearestSegment(strip, x);
    if (!segment) {
      return;
    }
    const time = segmentTime(segment, x);
    if (segment.kind === "kept") {
      current.onScrub(segment.outputStart + (time - segment.start));
    } else {
      current.onScrubRemoved(
        segment.sourceId,
        time,
        sourceToOutput(placeCut(current.cut), segment.sourceId, time),
      );
    }
  };

  const onScroll = () => {
    const box = scroller.current;
    draw();
    if (!box || Math.abs(box.scrollLeft - expected.current) <= 1.5) {
      return;
    }
    // The person scrolled: the playhead follows their hand, not the other way round.
    lastUser.current = performance.now();
    expected.current = box.scrollLeft;
    scrubAt(box.scrollLeft);
  };

  /** Strip position under a pointer. */
  const stripX = (event: React.PointerEvent | React.MouseEvent): number => {
    const box = scroller.current!;
    const rect = canvas.current!.getBoundingClientRect();
    return event.clientX - rect.left - box.clientWidth / 2 + box.scrollLeft;
  };

  const tap = (x: number, y: number) => {
    const { props: current, layout: strip, lanes: rows } = latest.current;
    const lane = rows.rows.find((item) => y >= item.top - 3 && y <= item.top + item.height + 3);
    if (lane) {
      current.onSelect(layerAt(strip, lane.row, x));
      return;
    }
    if (y < VIDEO_TOP - 4 || y > TRACKS_BOTTOM + 4) {
      current.onSelect(null);
      return;
    }
    const segment = segmentAt(strip, x) ?? foldedGapNear(strip, x);
    if (!segment) {
      current.onSelect(null);
    } else if (segment.kind === "kept") {
      current.onSelect({ kind: "kept", sourceId: segment.sourceId, index: segment.index });
    } else {
      current.onSelect({
        kind: "gap",
        sourceId: segment.sourceId,
        gap: { start: segment.start, end: segment.end },
      });
    }
  };

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) {
      return;
    }
    const { props: current, sourceById: byId } = latest.current;
    event.currentTarget.setPointerCapture(event.pointerId);
    const x = stripX(event);
    const handle = handleAt(latest.current, x, event.nativeEvent.offsetY);
    const source = handle ? byId.get(handle.sourceId) : undefined;
    const span = handle ? current.cut.kept[handle.sourceId]?.[handle.index] : undefined;
    if (handle && source && span) {
      const time = handle.side === "start" ? span.start : span.end;
      drag.current = {
        mode: "edge",
        startX: x,
        cut: current.cut,
        source,
        index: handle.index,
        side: handle.side,
        time,
        latest: current.cut,
      };
      current.onSelect(handle);
      current.onShowFrame(handle.sourceId, handle.side === "end" ? time - 0.001 : time);
      return;
    }
    drag.current = {
      mode: "pan",
      startClientX: event.clientX,
      startScroll: scroller.current!.scrollLeft,
      moved: false,
    };
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const active = drag.current;
    if (!active) {
      const over = handleAt(latest.current, stripX(event), event.nativeEvent.offsetY);
      event.currentTarget.style.cursor = over ? "ew-resize" : "grab";
      return;
    }
    if (active.mode === "pan") {
      const moved = event.clientX - active.startClientX;
      if (Math.abs(moved) > 3) {
        active.moved = true;
      }
      if (active.moved) {
        event.currentTarget.style.cursor = "grabbing";
        scroller.current!.scrollLeft = active.startScroll - moved;
      }
      return;
    }
    const current = latest.current.props;
    const time = active.time + (stripX(event) - active.startX) / current.pixelsPerSecond;
    const next = moveEdge(active.cut, active.source, active.index, active.side, time);
    active.latest = next;
    current.onLiveCut(next);
    const span = movedSpan(active, next);
    if (span) {
      const edge = active.side === "start" ? span.start : span.end;
      current.onShowFrame(active.source.id, active.side === "end" ? edge - 0.001 : edge);
    }
  };

  const onPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const active = drag.current;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    event.currentTarget.style.cursor = "grab";
    if (!active) {
      return;
    }
    if (active.mode === "pan") {
      if (!active.moved) {
        tap(stripX(event), event.nativeEvent.offsetY);
      }
      return;
    }
    const sourceId = active.source.id;
    const span = movedSpan(active, active.latest);
    const index = span ? (active.latest.kept[sourceId] ?? []).indexOf(span) : -1;
    latest.current.props.onCommit(
      active.latest,
      index === -1 ? null : { kind: "edge", sourceId, index, side: active.side },
    );
    // The trimmed piece moved what sits under the playhead; centre the playhead's time again.
    scrollTo(outputToX(latest.current.layout, latest.current.props.clock.time()));
    draw();
  };

  const onDoubleClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const x = stripX(event);
    const segment = segmentAt(latest.current.layout, x) ?? foldedGapNear(latest.current.layout, x);
    if (segment?.kind === "gap") {
      latest.current.props.onRestore(segment.sourceId, { start: segment.start, end: segment.end });
    }
  };

  return (
    <div className="relative select-none">
      <div
        ref={scroller}
        className="overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onScroll={onScroll}
      >
        <div style={{ width: layout.width + viewport }}>
          <canvas
            ref={canvas}
            className="sticky left-0 block cursor-grab touch-none"
            style={{ width: viewport, height: lanes.height }}
            role="img"
            aria-label="Timeline. Scroll to move through the video. Tap a piece to trim or move it; tap a red mark to see what was cut; tap a caption or a zoom to change it."
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={onDoubleClick}
          />
        </div>
      </div>

      {/* Track buttons sit over the start of each track, as in phone editors. */}
      <div
        className="pointer-events-none absolute left-0 flex w-12 flex-col items-center bg-linear-to-r from-background via-background/90 to-transparent"
        style={{ top: VIDEO_TOP, height: lanes.height - 10 - VIDEO_TOP }}
      >
        <span
          className="grid w-full place-items-center text-muted-foreground"
          style={{ height: VIDEO_HEIGHT }}
          title="Video"
        >
          <Film className="size-4" />
        </span>
        <button
          type="button"
          className="pointer-events-auto mt-1.5 grid w-full place-items-center text-muted-foreground hover:text-foreground"
          style={{ height: AUDIO_HEIGHT }}
          aria-label={props.muted ? "Turn the preview sound on" : "Mute the preview"}
          aria-pressed={props.muted}
          onClick={props.onToggleMute}
        >
          {props.muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
        </button>
        {lanes.rows.map((lane) => {
          const Icon = lane.row.overlays.some((overlay) => overlay.kind === "captions")
            ? Captions
            : lane.row.overlays.some((overlay) => overlay.kind === "text")
              ? Type
              : lane.row.overlays.length > 0
                ? Shapes
                : lane.row.zooms.length > 0
                  ? Focus
                  : Layers;
          return (
            <span
              key={lane.row.trackId}
              className="grid w-full place-items-center text-muted-foreground"
              style={{ height: lane.height, marginTop: LANE_GAP }}
              title={lane.row.name}
            >
              <Icon className="size-3.5" />
            </span>
          );
        })}
      </div>
      <Link
        href={props.addHref}
        aria-label="Add a video"
        className="absolute right-3 grid size-9 place-items-center rounded-lg bg-white text-black shadow-md transition-transform hover:scale-105"
        style={{ top: VIDEO_TOP + (VIDEO_HEIGHT - 36) / 2 }}
      >
        <Plus className="size-5" />
      </Link>
    </div>
  );
}

/** The span an edge drag is shaping: the one that still holds the edge's other side. */
function movedSpan(active: Extract<Drag, { mode: "edge" }>, cut: Cut): Span | undefined {
  const original = active.cut.kept[active.source.id]?.[active.index];
  if (!original) {
    return undefined;
  }
  const anchor = active.side === "start" ? original.end : original.start;
  return cut.kept[active.source.id]?.find((span) => anchor >= span.start && anchor <= span.end);
}

type State = {
  readonly props: TimelineProps;
  readonly layout: Layout;
  readonly sourceById: ReadonlyMap<string, TimelineSource>;
  readonly lanes: Lanes;
};

/** Where a caption sits on the strip: from its first word to its last. */
/** The caption or item under a strip position on a layer row. */
function layerAt(layout: Layout, row: LayerRow, x: number): Selection | null {
  for (const overlay of row.overlays) {
    if (overlay.kind === "text" || overlay.kind === "motion") {
      const hit = overlay.pieces.some(
        (piece) =>
          x >= outputToX(layout, piece.outputStart) - 3 &&
          x <= endX(layout, piece.outputStart, piece.outputEnd) + 3,
      );
      if (hit) {
        return { kind: "item", id: overlay.item.id };
      }
      continue;
    }
    const page = overlay.pages.find((item) => {
      const [left, right] = pageExtent(layout, item);
      return x >= left - 3 && x <= right + 3;
    });
    if (page) {
      return { kind: "caption", itemId: overlay.item.id, start: page.start };
    }
  }
  const zoom = row.zooms.find(
    (item) =>
      x >= outputToX(layout, item.outputStart) - 3 &&
      x <= endX(layout, item.outputStart, item.outputEnd) + 3,
  );
  return zoom ? { kind: "item", id: zoom.id } : null;
}

function pageExtent(layout: Layout, page: CaptionPage): readonly [number, number] {
  return [
    outputToX(layout, page.start),
    endX(layout, page.start, page.words.at(-1)?.end ?? page.end),
  ];
}

/**
 * The strip position where something ending at `end` stops. A time on a join
 * belongs to the next piece, so read a hair earlier to stay on this one.
 */
function endX(layout: Layout, start: number, end: number): number {
  return outputToX(layout, Math.max(start, end - 0.001));
}

function selectedSegment(state: State): Segment | null {
  const selection = state.props.selection;
  if (!selection || (selection.kind !== "kept" && selection.kind !== "edge")) {
    return null;
  }
  for (const block of state.layout.blocks) {
    const found = block.segments.find(
      (item) =>
        item.kind === "kept" &&
        item.sourceId === selection.sourceId &&
        item.index === selection.index,
    );
    if (found) {
      return found;
    }
  }
  return null;
}

/** A trim handle of the selected piece under a strip position, if any. */
function handleAt(state: State, x: number, y: number): EdgeSelection | null {
  const segment = selectedSegment(state);
  if (!segment || y < VIDEO_TOP - 6 || y > TRACKS_BOTTOM + 6) {
    return null;
  }
  const reach = 6;
  if (x >= segment.x - HANDLE - reach && x <= segment.x + reach) {
    return { kind: "edge", sourceId: segment.sourceId, index: segment.index, side: "start" };
  }
  const end = segment.x + segment.width;
  if (x >= end - reach && x <= end + HANDLE + reach) {
    return { kind: "edge", sourceId: segment.sourceId, index: segment.index, side: "end" };
  }
  return null;
}

function nearestSegment(layout: Layout, x: number): Segment | null {
  const all = layout.blocks.flatMap((block) => block.segments);
  if (all.length === 0) {
    return null;
  }
  return x < 0 ? all[0]! : all.at(-1)!;
}

/** A cut part within reach of a tap, so a thin folded mark is easy to hit. */
function foldedGapNear(layout: Layout, x: number): Segment | null {
  for (const block of layout.blocks) {
    for (const segment of block.segments) {
      if (segment.kind === "gap" && x >= segment.x - 6 && x <= segment.x + segment.width + 6) {
        return segment;
      }
    }
  }
  return null;
}

type Colors = { muted: string; primary: string; destructive: string };

function colors(element: HTMLElement): Colors {
  const style = getComputedStyle(element);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    muted: read("--muted-foreground", "#a1a1a1"),
    primary: read("--primary", "#f5c400"),
    destructive: read("--destructive", "#ff6467"),
  };
}

function paint(element: HTMLCanvasElement, scroll: number, width: number, state: State): void {
  const ratio = window.devicePixelRatio || 1;
  const height = state.lanes.height;
  const pixelWidth = Math.max(1, Math.round(width * ratio));
  const pixelHeight = Math.round(height * ratio);
  if (element.width !== pixelWidth || element.height !== pixelHeight) {
    element.width = pixelWidth;
    element.height = pixelHeight;
  }
  const context = element.getContext("2d");
  if (!context) {
    return;
  }
  const palette = colors(element);
  const { props, layout, sourceById } = state;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.font = "10px ui-sans-serif, system-ui, sans-serif";
  context.textBaseline = "middle";
  const center = width / 2;
  const toScreen = (x: number) => x - scroll + center;
  const visible = (left: number, size: number) => left < width && left + size > 0;

  // Ruler: finished-video time over the parts that play, a label then a dot.
  const step = tickStep(props.pixelsPerSecond);
  context.fillStyle = palette.muted;
  for (const block of layout.blocks) {
    for (const segment of block.segments) {
      const left = toScreen(segment.x);
      if (segment.kind !== "kept" || !visible(left, segment.width)) {
        continue;
      }
      const length = segment.end - segment.start;
      const half = step / 2;
      let tick = Math.ceil(segment.outputStart / half) * half;
      while (tick < segment.outputStart + length) {
        const x = left + ((tick - segment.outputStart) / length) * segment.width;
        if (Math.abs(tick / step - Math.round(tick / step)) < 1e-6) {
          const label = clockLabel(tick);
          context.fillText(
            label,
            Math.round(x - context.measureText(label).width / 2),
            RULER_TOP + 6,
          );
        } else {
          context.beginPath();
          context.arc(Math.round(x), RULER_TOP + 6, 1.2, 0, Math.PI * 2);
          context.fill();
        }
        tick += half;
      }
    }
  }

  const takes = new Set(layout.blocks.map((block) => block.sourceId)).size;
  for (const block of layout.blocks) {
    const source = sourceById.get(block.sourceId);
    if (!source || !visible(toScreen(block.x) - HANDLE, block.width + HANDLE * 2)) {
      continue;
    }
    for (const segment of block.segments) {
      const left = toScreen(segment.x);
      if (!visible(left - HANDLE, segment.width + HANDLE * 2)) {
        continue;
      }
      if (segment.kind === "kept") {
        drawPiece(context, source, segment, left, width);
      } else if (props.showRemoved) {
        drawCutPart(context, source, segment, left, width, palette.destructive);
      } else {
        // A folded cut part: a red mark between the pieces.
        context.fillStyle = palette.destructive;
        roundRect(
          context,
          left + segment.width / 2 - 1.5,
          VIDEO_TOP + 8,
          3,
          TRACKS_BOTTOM - VIDEO_TOP - 16,
          2,
        );
        context.fill();
      }
      const selection = props.selection;
      if (
        segment.kind === "gap" &&
        selection?.kind === "gap" &&
        selection.sourceId === segment.sourceId &&
        Math.abs(selection.gap.start - segment.start) < 0.001
      ) {
        context.strokeStyle = palette.destructive;
        context.lineWidth = 2;
        roundRect(
          context,
          left - 1,
          VIDEO_TOP - 3,
          segment.width + 2,
          TRACKS_BOTTOM - VIDEO_TOP + 6,
          7,
        );
        context.stroke();
      }
    }
    if (takes > 1) {
      // Which take this stretch comes from, at its start.
      const left = toScreen(block.x);
      const label = String(block.take);
      context.fillStyle = "rgba(0,0,0,0.72)";
      roundRect(context, left + 4, VIDEO_TOP + 4, 16, 16, 8);
      context.fill();
      context.fillStyle = "#fff";
      context.fillText(label, left + 12 - context.measureText(label).width / 2, VIDEO_TOP + 12.5);
    }
  }

  // The selected piece: a white frame with a trim handle at each end.
  const selected = selectedSegment(state);
  if (selected) {
    const left = toScreen(selected.x);
    const top = VIDEO_TOP - 3;
    const height = TRACKS_BOTTOM - VIDEO_TOP + 6;
    context.strokeStyle = "#fff";
    context.lineWidth = 2;
    context.strokeRect(left, top + 1, selected.width, height - 2);
    const active = props.selection?.kind === "edge" ? props.selection.side : null;
    for (const side of ["start", "end"] as const) {
      const x = side === "start" ? left - HANDLE : left + selected.width;
      context.fillStyle = active === side ? palette.primary : "#fff";
      roundRect(context, x, top, HANDLE, height, side === "start" ? [6, 0, 0, 6] : [0, 6, 6, 0]);
      context.fill();
      context.fillStyle = "#111";
      roundRect(context, x + HANDLE / 2 - 1, top + height / 2 - 9, 2, 18, 1);
      context.fill();
    }
  }

  drawLayers(context, state, toScreen, width);

  // The playhead, fixed in the middle.
  context.fillStyle = "#fff";
  roundRect(context, Math.round(center) - 1, RULER_TOP + 13, 2, height - RULER_TOP - 15, 1);
  context.fill();
}

/** Each layer row: a pill per caption, a block per zoom. */
function drawLayers(
  context: CanvasRenderingContext2D,
  state: State,
  toScreen: (x: number) => number,
  width: number,
): void {
  const { props, layout, lanes } = state;
  const selection = props.selection;
  for (const { row, top, height } of lanes.rows) {
    for (const overlay of row.overlays) {
      if (overlay.kind === "text" || overlay.kind === "motion") {
        const text = overlay.kind === "text";
        overlay.pieces.forEach((piece, index) => {
          drawBlock(context, {
            left: toScreen(outputToX(layout, piece.outputStart)),
            size:
              endX(layout, piece.outputStart, piece.outputEnd) -
              outputToX(layout, piece.outputStart),
            top,
            height,
            width,
            color: text ? TEXT_COLOR : MOTION_COLOR,
            selected: selection?.kind === "item" && selection.id === overlay.item.id,
            label:
              index === 0 ? (overlay.kind === "text" ? overlay.item.text : overlay.item.name) : "",
            ink: text ? "rgba(255,255,255,0.95)" : "rgba(0,0,0,0.85)",
          });
        });
        continue;
      }
      for (const page of overlay.pages) {
        const [from, to] = pageExtent(layout, page);
        const left = toScreen(from);
        const size = Math.max(3, to - from - 2);
        if (left > width || left + size < 0) {
          continue;
        }
        const selected =
          selection?.kind === "caption" &&
          selection.itemId === overlay.item.id &&
          Math.abs(selection.start - page.start) < 0.001;
        context.fillStyle = selected ? "rgba(255,255,255,0.32)" : "rgba(255,255,255,0.14)";
        roundRect(context, left + 1, top, size, height, 5);
        context.fill();
        if (selected) {
          context.strokeStyle = "#fff";
          context.lineWidth = 1.5;
          context.stroke();
        }
        if (size > 22) {
          context.save();
          roundRect(context, left + 1, top, size, height, 5);
          context.clip();
          context.fillStyle = "rgba(255,255,255,0.9)";
          context.fillText(
            page.words.map((word) => word.text).join(" "),
            left + 6,
            top + height / 2 + 0.5,
          );
          context.restore();
        }
      }
    }
    for (const zoom of row.zooms) {
      const from = outputToX(layout, zoom.outputStart);
      drawBlock(context, {
        left: toScreen(from),
        size: endX(layout, zoom.outputStart, zoom.outputEnd) - from,
        top,
        height,
        width,
        color: ZOOM_COLOR,
        selected: selection?.kind === "item" && selection.id === zoom.id,
        label: `${zoom.scale.toFixed(2)}×${zoom.motion === "push" ? " push" : ""}`,
        ink: "rgba(0,0,0,0.85)",
      });
    }
  }
}

/** A layer item's block on its row, with a label when it fits. */
function drawBlock(
  context: CanvasRenderingContext2D,
  block: {
    readonly left: number;
    readonly size: number;
    readonly top: number;
    readonly height: number;
    readonly width: number;
    readonly color: string;
    readonly selected: boolean;
    readonly label: string;
    readonly ink: string;
  },
): void {
  const size = Math.max(3, block.size - 2);
  if (block.left > block.width || block.left + size < 0) {
    return;
  }
  context.globalAlpha = block.selected ? 1 : 0.78;
  context.fillStyle = block.color;
  roundRect(context, block.left + 1, block.top, size, block.height, 5);
  context.fill();
  context.globalAlpha = 1;
  if (block.selected) {
    context.strokeStyle = "#fff";
    context.lineWidth = 1.5;
    context.stroke();
  }
  if (block.label && size > 22) {
    context.save();
    roundRect(context, block.left + 1, block.top, size, block.height, 5);
    context.clip();
    context.fillStyle = block.ink;
    context.fillText(block.label, block.left + 6, block.top + block.height / 2 + 0.5);
    context.restore();
  }
}

/** A kept piece: thumbnails on the video track and the waveform on the audio track. */
function drawPiece(
  context: CanvasRenderingContext2D,
  source: TimelineSource,
  segment: Segment,
  left: number,
  width: number,
): void {
  // A hairline between neighbouring pieces shows where each cut is.
  const x = left + 1;
  const w = Math.max(1, segment.width - 2);
  context.save();
  roundRect(context, x, VIDEO_TOP, w, VIDEO_HEIGHT, 6);
  context.clip();
  context.fillStyle = "#262626";
  context.fillRect(x, VIDEO_TOP, w, VIDEO_HEIGHT);
  drawFilmstrip(context, source, segment, left, width, 1);
  context.restore();
  context.fillStyle = AUDIO_COLOR;
  roundRect(context, x, AUDIO_TOP, w, AUDIO_HEIGHT, 6);
  context.fill();
  drawWave(context, source, segment, left, width, "rgba(255,255,255,0.85)");
}

/** A cut part drawn to scale: dimmed, hatched red, and labelled with what it held. */
function drawCutPart(
  context: CanvasRenderingContext2D,
  source: TimelineSource,
  segment: Segment,
  left: number,
  width: number,
  red: string,
): void {
  for (const [top, height] of [
    [VIDEO_TOP, VIDEO_HEIGHT],
    [AUDIO_TOP, AUDIO_HEIGHT],
  ] as const) {
    context.save();
    roundRect(context, left + 1, top, segment.width - 2, height, 6);
    context.clip();
    context.fillStyle = "#171717";
    context.fillRect(left, top, segment.width, height);
    if (top === VIDEO_TOP) {
      drawFilmstrip(context, source, segment, left, width, 0.22);
    } else {
      drawWave(context, source, segment, left, width, "rgba(255,255,255,0.25)");
    }
    stripes(context, left, top, segment.width, height, red);
    context.restore();
  }
  const label = gapLabel(
    source.words,
    { start: segment.start, end: segment.end },
    source.durationSeconds,
  );
  const textWidth = context.measureText(label).width;
  if (textWidth + 12 < segment.width) {
    const x = left + (segment.width - textWidth) / 2;
    context.fillStyle = "rgba(0,0,0,0.7)";
    roundRect(context, x - 5, VIDEO_TOP + 5, textWidth + 10, 15, 7);
    context.fill();
    context.fillStyle = red;
    context.fillText(label, x, VIDEO_TOP + 12.5);
  }
}

function drawFilmstrip(
  context: CanvasRenderingContext2D,
  source: TimelineSource,
  segment: Segment,
  left: number,
  width: number,
  alpha: number,
): void {
  const strip = source.filmstrip;
  if (!strip || segment.width < 1) {
    return;
  }
  const length = segment.end - segment.start;
  const thumb = (VIDEO_HEIGHT * strip.tileWidth) / strip.tileHeight;
  // Start at the first thumbnail slot that can be seen.
  const skipped = Math.max(0, Math.floor(-left / thumb));
  context.globalAlpha = alpha;
  for (let x = left + skipped * thumb; x < Math.min(width, left + segment.width); x += thumb) {
    const time = segment.start + ((x + thumb / 2 - left) / segment.width) * length;
    const index = tileAt(strip.times, time);
    context.drawImage(
      strip.image,
      (index % strip.columns) * strip.tileWidth,
      Math.floor(index / strip.columns) * strip.tileHeight,
      strip.tileWidth,
      strip.tileHeight,
      x,
      VIDEO_TOP,
      thumb,
      VIDEO_HEIGHT,
    );
  }
  context.globalAlpha = 1;
}

/** The last tile at or before a source time. */
function tileAt(times: readonly number[], time: number): number {
  let low = 0;
  let high = times.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((times[middle] ?? 0) <= time) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return Math.max(0, low);
}

function drawWave(
  context: CanvasRenderingContext2D,
  source: TimelineSource,
  segment: Segment,
  left: number,
  width: number,
  color: string,
): void {
  const peaks = source.peaks;
  if (!peaks || peaks.values.length === 0 || segment.width < 1) {
    return;
  }
  const length = segment.end - segment.start;
  const from = Math.max(0, Math.floor(left) + 2);
  const to = Math.min(width, Math.ceil(left + segment.width) - 2);
  const middle = AUDIO_TOP + AUDIO_HEIGHT / 2;
  const reach = AUDIO_HEIGHT / 2 - 5;
  context.fillStyle = color;
  for (let x = from; x < to; x += 2) {
    const t0 = segment.start + ((x - left) / segment.width) * length;
    const t1 = segment.start + ((x + 2 - left) / segment.width) * length;
    const first = Math.max(0, Math.floor(t0 * peaks.perSecond));
    const last = Math.min(
      peaks.values.length,
      Math.max(first + 1, Math.ceil(t1 * peaks.perSecond)),
    );
    let loudest = 0;
    for (let index = first; index < last; index += 1) {
      loudest = Math.max(loudest, peaks.values[index] ?? 0);
    }
    const height = Math.max(0.75, Math.sqrt(loudest / 255) * reach);
    context.fillRect(x, middle - height, 1.2, height * 2);
  }
}

function stripes(
  context: CanvasRenderingContext2D,
  left: number,
  top: number,
  width: number,
  height: number,
  color: string,
): void {
  context.strokeStyle = color;
  context.globalAlpha = 0.35;
  context.lineWidth = 1;
  for (let x = left - height; x < left + width; x += 7) {
    context.beginPath();
    context.moveTo(x, top + height);
    context.lineTo(x + height, top);
    context.stroke();
  }
  context.globalAlpha = 1;
}

function roundRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number | number[],
): void {
  context.beginPath();
  context.roundRect(x, y, Math.max(0, width), height, radius);
}

/** Seconds between labelled ruler ticks, so labels stay about 80 pixels apart or more. */
function tickStep(pixelsPerSecond: number): number {
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  return steps.find((step) => step * pixelsPerSecond >= 80) ?? 600;
}

/** Minutes and seconds, as phone editors show them: 01:27. */
export function clockLabel(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds + 1e-6));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
