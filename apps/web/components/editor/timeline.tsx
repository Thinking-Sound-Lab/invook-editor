// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import {
  ClosedCaptioningIcon,
  FilmStripIcon,
  ImageIcon,
  MusicNotesIcon,
  MagnifyingGlassPlusIcon,
  ShapesIcon,
  SpeakerHighIcon,
  SpeakerSlashIcon,
  StackIcon,
  TextTIcon,
  type Icon,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CaptionPage, Overlay, ShownSound, ShownZoom } from "@invook/schema/layer-math";
import type { Filmstrip } from "@/lib/api";
import {
  gapLabel,
  layoutCut,
  moveEdge,
  outputToX,
  pinchAnchor,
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

const RULER_TOP = 4;
/** Layer rows sit above the video, as in phone editors, starting here. */
const LANES_TOP = 26;
/** A piece's pictures, then a band with the take's name, inside its blue frame. */
const VIDEO_HEIGHT = 56;
const THUMB_HEIGHT = 40;
/** The take's sound, drawn under its pictures as part of the same clip. */
const AUDIO_HEIGHT = 30;
const LANE_GAP = 6;
const CAPTION_HEIGHT = 24;
const ZOOM_HEIGHT = 20;

/** Each kind of track has its own colour, on the strip and on its button at the side. */
const VIDEO_COLOR = "oklch(0.56 0.12 250)";
const VIDEO_EDGE = "oklch(0.72 0.11 250)";
const AUDIO_COLOR = "oklch(0.6 0.11 150)";
const AUDIO_EDGE = "oklch(0.72 0.1 150)";
const WAVE_COLOR = "oklch(0.32 0.07 150)";
const CAPTION_COLOR = "oklch(0.54 0.09 40)";
const TEXT_COLOR = "oklch(0.55 0.15 300)";
const ZOOM_COLOR = "oklch(0.78 0.14 75)";
const MOTION_COLOR = "oklch(0.7 0.11 185)";
const PICTURE_COLOR = "oklch(0.62 0.19 350)";
const MUSIC_COLOR = "oklch(0.6 0.14 215)";
/** The selected piece's frame and trim handles. */
const SELECT_COLOR = "oklch(0.87 0.17 92)";
/** The column of track buttons, which the strip slides under. */
const HEADER_CLASS = "w-12 sm:w-36";

/** One layer track as a row under the audio, with its items placed through the cut. */
export type LayerRow = {
  readonly trackId: string;
  readonly name: string;
  readonly overlays: readonly Overlay[];
  readonly zooms: readonly ShownZoom[];
  /** Audio items, pinned to the finished video's time. */
  readonly sounds: readonly ShownSound[];
};

type Lane = { readonly row: LayerRow; readonly top: number; readonly height: number };
type Lanes = {
  readonly rows: readonly Lane[];
  readonly videoTop: number;
  readonly audioTop: number;
  readonly tracksBottom: number;
  readonly height: number;
};

/** How a layer row looks: its icon and colour, from what it holds. */
function rowLook(row: LayerRow): {
  readonly icon: Icon;
  readonly color: string;
  readonly ink: string;
} {
  if (row.overlays.some((overlay) => overlay.kind === "captions")) {
    return { icon: ClosedCaptioningIcon, color: CAPTION_COLOR, ink: "#fff" };
  }
  if (row.overlays.some((overlay) => overlay.kind === "text")) {
    return { icon: TextTIcon, color: TEXT_COLOR, ink: "#fff" };
  }
  if (row.overlays.some((overlay) => overlay.kind === "image")) {
    return { icon: ImageIcon, color: PICTURE_COLOR, ink: "#fff" };
  }
  if (row.sounds.length > 0) {
    return { icon: MusicNotesIcon, color: MUSIC_COLOR, ink: "#fff" };
  }
  if (row.overlays.length > 0) {
    return { icon: ShapesIcon, color: MOTION_COLOR, ink: "rgba(0,0,0,0.85)" };
  }
  if (row.zooms.length > 0) {
    return { icon: MagnifyingGlassPlusIcon, color: ZOOM_COLOR, ink: "rgba(0,0,0,0.85)" };
  }
  return { icon: StackIcon, color: "oklch(0.45 0 0)", ink: "#fff" };
}

/** Where each row sits: layer rows on top, then the video, then its sound. */
function lanesFor(rows: readonly LayerRow[]): Lanes {
  let bottom = LANES_TOP - LANE_GAP;
  const lanes = rows.map((row) => {
    const top = bottom + LANE_GAP;
    const height = row.overlays.length > 0 || row.sounds.length > 0 ? CAPTION_HEIGHT : ZOOM_HEIGHT;
    bottom = top + height;
    return { row, top, height };
  });
  const videoTop = lanes.length > 0 ? bottom + 10 : LANES_TOP;
  const audioTop = videoTop + VIDEO_HEIGHT + 2;
  const tracksBottom = audioTop + AUDIO_HEIGHT;
  return { rows: lanes, videoTop, audioTop, tracksBottom, height: tracksBottom + 12 };
}

/** Width of a trim handle on the selected piece. */
const HANDLE = 12;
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
  /** Captions as they play, or null when there are none. */
  /** Layer tracks, in layer order, as rows under the audio. */
  readonly layerRows: readonly LayerRow[];
  /** The panel's height when the person dragged it, or null to fit the tracks. */
  readonly height: number | null;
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
  const header = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, { clientX: number; clientY: number }>());
  const pinch = useRef<{
    anchor: (next: Layout) => number;
    distance: number;
    zoom: number;
    midpoint: number;
  } | null>(null);
  const multi = useRef(false);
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
  // The panel can be taller than the tracks; the strip fills it, and scrolls when shorter.
  const height = Math.max(lanes.height, props.height ?? 0);
  const latest = useRef<State>({ props, layout, sourceById, lanes, height });
  latest.current = { props, layout, sourceById, lanes, height };

  const draw = useCallback(() => {
    const element = canvas.current;
    const box = scroller.current;
    if (element && box) {
      paint(
        element,
        box.scrollLeft,
        box.clientWidth,
        header.current?.offsetWidth ?? 0,
        latest.current,
      );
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
    if (pinch.current) {
      alignPinch();
    } else if (!drag.current) {
      scrollTo(outputToX(layout, props.clock.time()));
    }
    draw();
  }, [layout, viewport, props.clock, scrollTo, draw]);

  useLayoutEffect(draw, [draw, props.selection, props.sources, props.layerRows, height]);

  // The strip follows the playhead while playing and after a seek from elsewhere.
  useEffect(
    () =>
      props.clock.subscribe(() => {
        const box = scroller.current;
        if (
          box &&
          !drag.current &&
          !multi.current &&
          performance.now() - lastUser.current > HOLD_MS
        ) {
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
      current.onScrub(segment.outputStart + (time - segment.start) / segment.speed);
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
    if (!box || multi.current || Math.abs(box.scrollLeft - expected.current) <= 1.5) {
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
    if (y < rows.videoTop - 4 || y > rows.tracksBottom + 4) {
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

  function alignPinch() {
    const gesture = pinch.current;
    const box = scroller.current;
    if (!gesture || !box) return;
    const before = box.scrollLeft;
    scrollTo(gesture.anchor(latest.current.layout) - gesture.midpoint);
    if (box.scrollLeft !== before) scrubAt(box.scrollLeft);
    draw();
  }

  function measurePair() {
    const [a, b] = pointers.current.values();
    const box = scroller.current!;
    return {
      midpoint: (a!.clientX + b!.clientX - box.clientWidth) / 2 - box.getBoundingClientRect().left,
      distance: Math.max(1, Math.hypot(a!.clientX - b!.clientX, a!.clientY - b!.clientY)),
    };
  }

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) {
      return;
    }
    const { props: current, sourceById: byId } = latest.current;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
    if (pointers.current.size > 1) {
      if (pointers.current.size > 2) return;
      multi.current = true;
      const active = drag.current;
      drag.current = null;
      const original = active?.mode === "edge" ? active.cut : current.cut;
      if (active?.mode === "edge") current.onLiveCut(original);
      const base = layoutCut(
        original,
        current.sources,
        current.pixelsPerSecond,
        current.showRemoved,
      );
      const pair = measurePair();
      pinch.current = {
        ...pair,
        zoom: current.pixelsPerSecond,
        anchor: pinchAnchor(base, scroller.current!.scrollLeft + pair.midpoint),
      };
      current.onScrub(current.clock.time());
      return;
    }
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
    if (pointers.current.has(event.pointerId))
      pointers.current.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
    if (multi.current) {
      const gesture = pinch.current;
      if (gesture && pointers.current.size === 2) {
        const pair = measurePair();
        gesture.midpoint = pair.midpoint;
        latest.current.props.onZoom((gesture.zoom * pair.distance) / gesture.distance);
        alignPinch();
      }
      return;
    }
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
    if (!pointers.current.delete(event.pointerId)) return;
    if (multi.current) {
      pinch.current = null;
      multi.current = pointers.current.size > 0;
      event.currentTarget.style.cursor = "grab";
      return;
    }
    const active = drag.current;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    event.currentTarget.style.cursor = "grab";
    if (!active) {
      return;
    }
    if (event.type !== "pointerup") {
      if (active.mode === "edge") {
        latest.current.props.onLiveCut(active.cut);
        latest.current.props.onScrub(latest.current.props.clock.time());
      }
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
    <div
      className="relative overflow-x-hidden overflow-y-auto select-none [scrollbar-width:thin]"
      style={{ height: props.height ?? undefined }}
    >
      <div
        ref={scroller}
        className="overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onScroll={onScroll}
      >
        <div style={{ width: layout.width + viewport }}>
          <canvas
            ref={canvas}
            className="sticky left-0 block cursor-grab touch-none"
            style={{ width: viewport, height }}
            role="img"
            aria-label="Timeline. Pinch with two fingers to zoom. Scroll to move through the video. Tap a piece to trim or move it; tap a red mark to see what was cut; tap a caption or a zoom to change it."
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onLostPointerCapture={onPointerUp}
            onDoubleClick={onDoubleClick}
          />
        </div>
      </div>

      {/* Track buttons in a solid column at the side; the strip slides under it. */}
      <div
        ref={header}
        className={`absolute top-0 left-0 z-10 border-r border-white/10 bg-background ${HEADER_CLASS}`}
        style={{ height }}
      >
        {lanes.rows.map((lane) => {
          const look = rowLook(lane.row);
          return (
            <TrackButton
              key={lane.row.trackId}
              top={lane.top}
              height={lane.height}
              icon={look.icon}
              color={look.color}
              ink={look.ink}
              label={lane.row.name}
            />
          );
        })}
        <TrackButton
          top={lanes.videoTop}
          height={VIDEO_HEIGHT}
          icon={FilmStripIcon}
          color={VIDEO_COLOR}
          ink="#fff"
          label="Video"
        />
        <TrackButton
          top={lanes.audioTop}
          height={AUDIO_HEIGHT}
          icon={props.muted ? SpeakerSlashIcon : SpeakerHighIcon}
          color={AUDIO_COLOR}
          ink="#fff"
          label={props.muted ? "Sound off" : "Sound"}
          muted={props.muted}
          onClick={props.onToggleMute}
          action={props.muted ? "Turn the preview sound on" : "Mute the preview"}
        />
      </div>
    </div>
  );
}

/** One track's button in the side column: a coloured chip, and its name on wider screens. */
function TrackButton(props: {
  readonly top: number;
  readonly height: number;
  readonly icon: Icon;
  readonly color: string;
  readonly ink: string;
  readonly label: string;
  readonly muted?: boolean;
  readonly onClick?: () => void;
  /** What clicking does, for screen readers; without it the button is only a label. */
  readonly action?: string;
}) {
  const Glyph = props.icon;
  const size = Math.min(24, props.height);
  const content = (
    <>
      <span
        className="grid shrink-0 place-items-center rounded-md"
        style={{
          width: size,
          height: size,
          background: props.muted ? "transparent" : props.color,
          color: props.muted ? props.color : props.ink,
          boxShadow: props.muted ? `inset 0 0 0 1.5px ${props.color}` : undefined,
        }}
      >
        <Glyph weight="bold" className="size-3.5" />
      </span>
      <span className="hidden min-w-0 truncate text-[11px] font-medium text-muted-foreground sm:block">
        {props.label}
      </span>
    </>
  );
  const place =
    "absolute inset-x-0 flex items-center justify-center gap-2 px-2 sm:justify-start sm:px-3";
  return props.onClick ? (
    <button
      type="button"
      className={`${place} hover:bg-white/5`}
      style={{ top: props.top, height: props.height }}
      aria-label={props.action}
      aria-pressed={props.muted}
      title={props.action}
      onClick={props.onClick}
    >
      {content}
    </button>
  ) : (
    <div className={place} style={{ top: props.top, height: props.height }} title={props.label}>
      {content}
    </div>
  );
}

/** The span an edge drag is shaping: the one that still holds the edge's other side. */
function movedSpan(active: Extract<Drag, { mode: "edge" }>, cut: Cut): Span | undefined {
  const original = active.cut.kept[active.source.id]?.[active.index];
  if (!original) {
    return undefined;
  }
  return spanHolding(cut.kept[active.source.id] ?? [], active.side, original);
}

/**
 * The span that still holds the side of `original` an edge drag did not move.
 * Split parts touch, so the anchor must sit inside the span, not on its far edge.
 */
export function spanHolding(
  spans: readonly Span[],
  side: "start" | "end",
  original: Span,
): Span | undefined {
  const anchor = side === "start" ? original.end : original.start;
  return spans.find((span) =>
    side === "start"
      ? anchor > span.start && anchor <= span.end
      : anchor >= span.start && anchor < span.end,
  );
}

type State = {
  readonly props: TimelineProps;
  readonly layout: Layout;
  readonly sourceById: ReadonlyMap<string, TimelineSource>;
  readonly lanes: Lanes;
  /** The strip's height: the tracks', or the panel's when the person made it taller. */
  readonly height: number;
};

/** Where a caption sits on the strip: from its first word to its last. */
/** The caption or item under a strip position on a layer row. */
function layerAt(layout: Layout, row: LayerRow, x: number): Selection | null {
  for (const sound of row.sounds) {
    if (
      x >= outputToX(layout, sound.outputStart) - 3 &&
      x <= endX(layout, sound.outputStart, sound.outputEnd) + 3
    ) {
      return { kind: "item", id: sound.item.id };
    }
  }
  for (const overlay of row.overlays) {
    if (overlay.kind !== "captions") {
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
  if (!segment || y < state.lanes.videoTop - 6 || y > state.lanes.tracksBottom + 6) {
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

/** Draw the strip. `inset` is how much of its left side the track buttons cover. */
function paint(
  element: HTMLCanvasElement,
  scroll: number,
  width: number,
  inset: number,
  state: State,
): void {
  const ratio = window.devicePixelRatio || 1;
  const height = state.height;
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
  const { props, layout, sourceById, lanes } = state;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.font = "10px ui-sans-serif, system-ui, sans-serif";
  context.textBaseline = "middle";
  const center = width / 2;
  const toScreen = (x: number) => x - scroll + center;
  const visible = (left: number, size: number) => left < width && left + size > inset;

  // Each track's lane, faintly, so its empty stretches still read as a track.
  context.fillStyle = "rgba(255,255,255,0.035)";
  for (const lane of lanes.rows) {
    context.fillRect(0, lane.top - 2, width, lane.height + 4);
  }
  context.fillRect(0, lanes.videoTop - 3, width, lanes.tracksBottom - lanes.videoTop + 6);

  // Ruler: finished-video time over the parts that play, a label then a dot.
  const step = tickStep(props.pixelsPerSecond);
  context.fillStyle = palette.muted;
  for (const block of layout.blocks) {
    for (const segment of block.segments) {
      const left = toScreen(segment.x);
      if (segment.kind !== "kept" || !visible(left, segment.width)) {
        continue;
      }
      // The ruler counts finished-video time, so a fast piece covers less of it.
      const length = (segment.end - segment.start) / segment.speed;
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
        drawPiece(context, lanes, source, segment, left, width, inset);
      } else if (props.showRemoved) {
        drawCutPart(context, lanes, source, segment, left, width, palette.destructive);
      } else {
        // A folded cut part: a red mark between the pieces.
        context.fillStyle = palette.destructive;
        roundRect(
          context,
          left + segment.width / 2 - 1.5,
          lanes.videoTop + 8,
          3,
          lanes.tracksBottom - lanes.videoTop - 16,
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
          lanes.videoTop - 3,
          segment.width + 2,
          lanes.tracksBottom - lanes.videoTop + 6,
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
      roundRect(context, left + 5, lanes.videoTop + 5, 16, 16, 8);
      context.fill();
      context.fillStyle = "#fff";
      context.fillText(
        label,
        left + 13 - context.measureText(label).width / 2,
        lanes.videoTop + 13.5,
      );
    }
  }

  // The selected piece: a yellow frame with a trim handle at each end, as in phone editors.
  const selected = selectedSegment(state);
  if (selected) {
    const left = toScreen(selected.x);
    const top = lanes.videoTop - 3;
    const height = lanes.tracksBottom - lanes.videoTop + 6;
    context.strokeStyle = SELECT_COLOR;
    context.lineWidth = 3;
    context.strokeRect(left, top + 1.5, selected.width, height - 3);
    const active = props.selection?.kind === "edge" ? props.selection.side : null;
    for (const side of ["start", "end"] as const) {
      const x = side === "start" ? left - HANDLE : left + selected.width;
      context.fillStyle = active === side ? "#fff" : SELECT_COLOR;
      roundRect(context, x, top, HANDLE, height, side === "start" ? [6, 0, 0, 6] : [0, 6, 6, 0]);
      context.fill();
      context.fillStyle = "rgba(0,0,0,0.75)";
      roundRect(context, x + HANDLE / 2 - 1, top + height / 2 - 9, 2, 18, 1);
      context.fill();
    }
  }

  drawLayers(context, state, toScreen, width);

  // The playhead, fixed in the middle, with a small head on the ruler.
  const middle = Math.round(center);
  context.fillStyle = "#fff";
  roundRect(context, middle - 1, RULER_TOP + 14, 2, height - RULER_TOP - 16, 1);
  context.fill();
  context.beginPath();
  context.moveTo(middle - 5, RULER_TOP + 11);
  context.lineTo(middle + 5, RULER_TOP + 11);
  context.lineTo(middle, RULER_TOP + 17);
  context.closePath();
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
  context.save();
  context.font = "600 10px ui-sans-serif, system-ui, sans-serif";
  for (const { row, top, height } of lanes.rows) {
    for (const sound of row.sounds) {
      const from = outputToX(layout, sound.outputStart);
      drawBlock(context, {
        left: toScreen(from),
        size: endX(layout, sound.outputStart, sound.outputEnd) - from,
        top,
        height,
        width,
        color: MUSIC_COLOR,
        selected: selection?.kind === "item" && selection.id === sound.item.id,
        label: `♪ ${sound.item.name}`,
        ink: "rgba(255,255,255,0.95)",
      });
    }
    for (const overlay of row.overlays) {
      if (overlay.kind === "image") {
        overlay.pieces.forEach((piece, index) => {
          const from = outputToX(layout, piece.outputStart);
          drawBlock(context, {
            left: toScreen(from),
            size: endX(layout, piece.outputStart, piece.outputEnd) - from,
            top,
            height,
            width,
            color: PICTURE_COLOR,
            selected: selection?.kind === "item" && selection.id === overlay.item.id,
            label:
              index === 0
                ? `${overlay.item.layout === "top" ? "50/50 · " : ""}${overlay.item.name}`
                : "",
            ink: "rgba(255,255,255,0.95)",
          });
        });
        continue;
      }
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
        context.globalAlpha = selected ? 1 : 0.92;
        context.fillStyle = CAPTION_COLOR;
        roundRect(context, left + 1, top, size, height, 5);
        context.fill();
        context.globalAlpha = 1;
        if (selected) {
          context.strokeStyle = "#fff";
          context.lineWidth = 1.5;
          context.stroke();
        }
        if (size > 22) {
          context.save();
          roundRect(context, left + 1, top, size, height, 5);
          context.clip();
          context.fillStyle = "rgba(255,255,255,0.95)";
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
  context.restore();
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
  context.globalAlpha = block.selected ? 1 : 0.9;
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

/**
 * A kept piece: thumbnails and the take's name in a blue frame, and its sound
 * in green under it.
 */
function drawPiece(
  context: CanvasRenderingContext2D,
  lanes: Lanes,
  source: TimelineSource,
  segment: Segment,
  left: number,
  width: number,
  inset: number,
): void {
  // A hairline between neighbouring pieces shows where each cut or split is.
  const x = left + 1;
  const w = Math.max(1, segment.width - 2);
  const top = lanes.videoTop;
  context.fillStyle = VIDEO_COLOR;
  roundRect(context, x, top, w, VIDEO_HEIGHT, [6, 6, 2, 2]);
  context.fill();
  if (w > 6) {
    context.save();
    roundRect(context, x + 2, top + 2, w - 4, THUMB_HEIGHT - 2, [4, 4, 1, 1]);
    context.clip();
    context.fillStyle = "#1c1c1c";
    context.fillRect(x + 2, top + 2, w - 4, THUMB_HEIGHT - 2);
    drawFilmstrip(context, source, segment, left, width, top + 2, THUMB_HEIGHT - 2, 1);
    context.restore();
  }
  context.strokeStyle = VIDEO_EDGE;
  context.lineWidth = 1;
  roundRect(context, x + 0.5, top + 0.5, w - 1, VIDEO_HEIGHT - 1, [6, 6, 2, 2]);
  context.stroke();
  if (w > 30) {
    // The take's name, kept in view while the piece's start is under the track buttons.
    const band = VIDEO_HEIGHT - THUMB_HEIGHT;
    context.save();
    context.beginPath();
    context.rect(x + 2, top + THUMB_HEIGHT, w - 4, band);
    context.clip();
    context.font = "600 10px ui-sans-serif, system-ui, sans-serif";
    context.fillStyle = "#fff";
    context.fillText(
      source.filename.replace(/\.[^.]+$/, ""),
      Math.max(x + 6, inset + 6),
      top + THUMB_HEIGHT + band / 2 + 0.5,
    );
    context.restore();
  }
  context.fillStyle = AUDIO_COLOR;
  roundRect(context, x, lanes.audioTop, w, AUDIO_HEIGHT, [2, 2, 6, 6]);
  context.fill();
  context.strokeStyle = AUDIO_EDGE;
  roundRect(context, x + 0.5, lanes.audioTop + 0.5, w - 1, AUDIO_HEIGHT - 1, [2, 2, 6, 6]);
  context.stroke();
  drawWave(context, lanes, source, segment, left, width, WAVE_COLOR);
  if (segment.speed !== 1 && w > 34) {
    // How fast it plays, in a badge at its top right.
    const label = `${segment.speed}×`;
    context.save();
    context.font = "700 10px ui-sans-serif, system-ui, sans-serif";
    const size = context.measureText(label).width + 10;
    const at = Math.min(x + w - size - 4, width - size - 4);
    context.fillStyle = "rgba(0,0,0,0.72)";
    roundRect(context, at, top + 5, size, 15, 7.5);
    context.fill();
    context.fillStyle = "#fff";
    context.fillText(label, at + 5, top + 13);
    context.restore();
  }
}

/** A cut part drawn to scale: dimmed, hatched red, and labelled with what it held. */
function drawCutPart(
  context: CanvasRenderingContext2D,
  lanes: Lanes,
  source: TimelineSource,
  segment: Segment,
  left: number,
  width: number,
  red: string,
): void {
  for (const [top, height] of [
    [lanes.videoTop, VIDEO_HEIGHT],
    [lanes.audioTop, AUDIO_HEIGHT],
  ] as const) {
    context.save();
    roundRect(context, left + 1, top, segment.width - 2, height, 6);
    context.clip();
    context.fillStyle = "#171717";
    context.fillRect(left, top, segment.width, height);
    if (top === lanes.videoTop) {
      drawFilmstrip(context, source, segment, left, width, top, height, 0.22);
    } else {
      drawWave(context, lanes, source, segment, left, width, "rgba(255,255,255,0.25)");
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
    roundRect(context, x - 5, lanes.videoTop + 5, textWidth + 10, 15, 7);
    context.fill();
    context.fillStyle = red;
    context.fillText(label, x, lanes.videoTop + 12.5);
  }
}

/** A segment's thumbnails, in a band from `top` that is `height` tall. */
function drawFilmstrip(
  context: CanvasRenderingContext2D,
  source: TimelineSource,
  segment: Segment,
  left: number,
  width: number,
  top: number,
  height: number,
  alpha: number,
): void {
  const strip = source.filmstrip;
  if (!strip || segment.width < 1) {
    return;
  }
  const length = segment.end - segment.start;
  const thumb = (height * strip.tileWidth) / strip.tileHeight;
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
      top,
      thumb,
      height,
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
  lanes: Lanes,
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
  const middle = lanes.audioTop + AUDIO_HEIGHT / 2;
  const reach = AUDIO_HEIGHT / 2 - 4;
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
