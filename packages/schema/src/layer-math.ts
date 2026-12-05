// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * The timeline's layer tracks and items, and where they land in the finished
 * video (ADR 0045, ADR 0046). Shared by the server's tools and the browser's
 * preview and export. Items are pinned to source time; the functions here
 * place them through the clips. Pure and free of Zod, so the browser can load
 * it on its own.
 */

export type CaptionStyle = "pop" | "clean" | "highlight";
export const CAPTION_STYLES: readonly CaptionStyle[] = ["pop", "clean", "highlight"];

/**
 * A caption look, as data (ADR 0046). The browser draws any preset from these
 * settings, and the paging rules decide how words group into captions.
 */
export type CaptionPreset = {
  readonly label: string;
  /** The app's headline face (Funnel Display) or its text face (Geist). */
  readonly face: "title" | "sans";
  readonly weight: number;
  /** Font size as a share of the picture's short side. */
  readonly size: number;
  readonly uppercase: boolean;
  /** Drop each word's trailing punctuation. */
  readonly bare: boolean;
  readonly lineHeight: number;
  readonly color: string;
  /** Colour of the word being said. */
  readonly activeColor: string;
  /** How bright words not yet said are, from 0 to 1. */
  readonly upcoming: number;
  /** A dark outline around each word, as a share of the font size. */
  readonly outline: { readonly color: string; readonly width: number } | null;
  readonly shadow: boolean;
  /** A band behind each line. */
  readonly band: string | null;
  /** A box under the word being said, sliding from word to word. */
  readonly box: string | null;
  /** The word being said grows for a moment. */
  readonly lift: boolean;
  /** How each caption comes in: from 90% size, or from 95% size, or fading. */
  readonly entrance: "pop" | "rise" | "fade";
  readonly paging: {
    readonly maxWords: number;
    readonly maxChars: number;
    /** A comma ends a caption that has two words or more. */
    readonly comma: boolean;
  };
};

export const CAPTION_PRESETS: Readonly<Record<CaptionStyle, CaptionPreset>> = {
  pop: {
    label: "Pop",
    face: "title",
    weight: 800,
    size: 0.078,
    uppercase: true,
    bare: true,
    lineHeight: 1.08,
    color: "#ffffff",
    activeColor: "#ffd84d",
    upcoming: 1,
    outline: { color: "rgba(0,0,0,0.92)", width: 0.17 },
    shadow: true,
    band: null,
    box: null,
    lift: true,
    entrance: "pop",
    paging: { maxWords: 3, maxChars: 18, comma: true },
  },
  clean: {
    label: "Clean",
    face: "sans",
    weight: 600,
    size: 0.046,
    uppercase: false,
    bare: false,
    lineHeight: 1.42,
    color: "#ffffff",
    activeColor: "#ffffff",
    upcoming: 0.48,
    outline: null,
    shadow: false,
    band: "rgba(0,0,0,0.62)",
    box: null,
    lift: false,
    entrance: "fade",
    paging: { maxWords: 8, maxChars: 42, comma: false },
  },
  highlight: {
    label: "Highlight",
    face: "title",
    weight: 700,
    size: 0.062,
    uppercase: false,
    bare: true,
    lineHeight: 1.32,
    color: "#ffffff",
    activeColor: "#ffffff",
    upcoming: 1,
    outline: null,
    shadow: true,
    band: null,
    box: "#dd41c6",
    lift: false,
    entrance: "rise",
    paging: { maxWords: 5, maxChars: 28, comma: true },
  },
};

/** One captioned word: what it says and the span of its source video where it is said. */
export type CaptionWord = {
  readonly sourceId: string;
  readonly start: number;
  readonly end: number;
  readonly text: string;
};

/** Captions bound to the words they show. */
export type CaptionsItem = {
  readonly id: string;
  readonly kind: "captions";
  readonly preset: CaptionStyle;
  /** Height of the captions' middle on the picture, from 0 (top) to 1 (bottom). */
  readonly position: number;
  readonly words: readonly CaptionWord[];
};

export type ZoomMotion = "punch" | "push";

/** A camera move on the video over a span of one source. It moves the cut's picture, not the layers. */
export type ZoomItem = {
  readonly id: string;
  readonly kind: "zoom";
  readonly sourceId: string;
  readonly start: number;
  readonly end: number;
  /** How far in: 1.15 shows the middle 87% of the picture. */
  readonly scale: number;
  /** The point that stays put, from 0 to 1 across and down the picture. */
  readonly x: number;
  readonly y: number;
  /** punch jumps in at the start; push eases in across the span. */
  readonly motion: ZoomMotion;
};

/** A zoom before it has an id. */
export type ZoomDraft = Omit<ZoomItem, "id">;

export type LayerItem = CaptionsItem | ZoomItem;

/** A layer track: items of any kind, drawn in the order of the tracks (ADR 0046). */
export type LayerTrack = {
  readonly id: string;
  readonly kind: "layer";
  readonly name: string;
  readonly items: readonly LayerItem[];
};

/** Id prefixes: c1 for captions, z1 for zooms, t1 for tracks. */
export const ID_PREFIX = { captions: "c", zoom: "z", track: "t" } as const;
/** The track an item kind goes on when no track is named. */
export const TRACK_NAMES = { captions: "Captions", zoom: "Zoom" } as const;

export const DEFAULT_CAPTION_POSITION = 0.72;
export const CAPTION_POSITIONS = { top: 0.2, middle: 0.5, bottom: DEFAULT_CAPTION_POSITION };
export const DEFAULT_ZOOM_SCALE = 1.15;
/** A talking head's face sits a little above the middle of the picture. */
export const DEFAULT_ZOOM_FOCUS = { x: 0.5, y: 0.4 } as const;
export const MIN_ZOOM_SCALE = 1.02;
export const MAX_ZOOM_SCALE = 2;

/** A clip as it plays: its source span and where it starts in the finished video. */
export type PlayedSpan = {
  readonly sourceId: string;
  readonly in: number;
  readonly out: number;
  readonly outputStart: number;
};

/** A caption word as the finished video shows it. */
export type ShownWord = {
  readonly text: string;
  /** Finished-video seconds. */
  readonly start: number;
  readonly end: number;
  readonly sourceId: string;
  readonly sourceStart: number;
  readonly sourceEnd: number;
};

/**
 * The caption words the cut plays, in the finished video's time and order. A
 * word belongs to the clip that plays its middle, so a word split by a cut
 * shows once.
 */
export function placeCaptionWords(
  spans: readonly PlayedSpan[],
  words: readonly CaptionWord[],
): ShownWord[] {
  const bySource = groupBySource(words);
  const shown: ShownWord[] = [];
  for (const span of spans) {
    const list = bySource.get(span.sourceId);
    if (!list) {
      continue;
    }
    // Words are in source order: start just before the first word that can play here.
    for (let index = firstEndingAfter(list, span.in); index < list.length; index += 1) {
      const word = list[index]!;
      if (word.start >= span.out) {
        break;
      }
      const middle = (word.start + word.end) / 2;
      if (middle < span.in || middle >= span.out) {
        continue;
      }
      shown.push({
        text: word.text,
        start: round3(span.outputStart + Math.max(word.start, span.in) - span.in),
        end: round3(span.outputStart + Math.min(word.end, span.out) - span.in),
        sourceId: word.sourceId,
        sourceStart: word.start,
        sourceEnd: word.end,
      });
    }
  }
  return shown;
}

/** One caption on screen: a few words shown together. */
export type CaptionPage = {
  readonly start: number;
  /** When it leaves: a moment after its last word, or when the next one starts. */
  readonly end: number;
  readonly words: readonly ShownWord[];
};

/** A pause at least this long starts a new caption. */
const CAPTION_PAUSE_SECONDS = 0.6;
/** A caption stays up this long after its last word unless the next one starts. */
const CAPTION_HOLD_SECONDS = 0.5;

/**
 * Group shown words into captions, as many as the style holds at once. A new
 * caption starts at a pause, a sentence end, a new take, a comma in the punchy
 * styles, or when the current one is full.
 */
export function captionPages(words: readonly ShownWord[], style: CaptionStyle): CaptionPage[] {
  const rules = CAPTION_PRESETS[style].paging;
  const groups: ShownWord[][] = [];
  let current: ShownWord[] = [];
  let chars = 0;
  for (const word of words) {
    const previous = current.at(-1);
    const length = word.text.length + (current.length > 0 ? 1 : 0);
    const full =
      current.length >= rules.maxWords || (chars + length > rules.maxChars && current.length > 0);
    const pause = previous !== undefined && word.start - previous.end >= CAPTION_PAUSE_SECONDS;
    const take = previous !== undefined && previous.sourceId !== word.sourceId;
    const sentence = previous !== undefined && /[.!?…]["”’)]*$/.test(previous.text);
    const comma =
      rules.comma &&
      previous !== undefined &&
      current.length >= 2 &&
      /[,;:]["”’)]*$/.test(previous.text);
    if (previous && (full || pause || take || sentence || comma)) {
      groups.push(current);
      current = [];
      chars = 0;
    }
    chars += word.text.length + (current.length > 0 ? 1 : 0);
    current.push(word);
  }
  if (current.length > 0) {
    groups.push(current);
  }
  return groups.map((group, index) => {
    const start = group[0]!.start;
    const last = group.at(-1)!.end + CAPTION_HOLD_SECONDS;
    const next = groups[index + 1]?.[0]?.start ?? Number.POSITIVE_INFINITY;
    return { start, end: round3(Math.min(last, next)), words: group };
  });
}

/** The caption on screen at a finished-video time, if any. */
export function pageAt(pages: readonly CaptionPage[], time: number): CaptionPage | null {
  let low = 0;
  let high = pages.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const page = pages[middle]!;
    if (time < page.start) {
      high = middle - 1;
    } else if (time >= page.end) {
      low = middle + 1;
    } else {
      return page;
    }
  }
  return null;
}

/** A zoom, or the part of one that a clip plays, in the finished video's time. */
export type ShownZoom = ZoomItem & {
  readonly outputStart: number;
  readonly outputEnd: number;
  /** Source time at outputStart, so a push keeps easing across a cut. */
  readonly sourceAt: number;
};

/** Each zoom's parts that the cut plays, in playing order. */
export function placeZooms(spans: readonly PlayedSpan[], zooms: readonly ZoomItem[]): ShownZoom[] {
  const shown: ShownZoom[] = [];
  for (const span of spans) {
    for (const zoom of zooms) {
      if (zoom.sourceId !== span.sourceId) {
        continue;
      }
      const from = Math.max(zoom.start, span.in);
      const to = Math.min(zoom.end, span.out);
      if (to - from < 0.02) {
        continue;
      }
      shown.push({
        ...zoom,
        outputStart: round3(span.outputStart + from - span.in),
        outputEnd: round3(span.outputStart + to - span.in),
        sourceAt: from,
      });
    }
  }
  return shown.sort((left, right) => left.outputStart - right.outputStart);
}

export type Framing = { readonly scale: number; readonly x: number; readonly y: number };
const FULL_FRAME: Framing = { scale: 1, x: DEFAULT_ZOOM_FOCUS.x, y: DEFAULT_ZOOM_FOCUS.y };

/** How the picture is framed at a finished-video time. */
export function zoomAt(zooms: readonly ShownZoom[], time: number): Framing {
  let found: ShownZoom | null = null;
  for (const zoom of zooms) {
    if (zoom.outputStart > time) {
      break;
    }
    if (time < zoom.outputEnd) {
      found = zoom;
    }
  }
  if (!found) {
    return FULL_FRAME;
  }
  if (found.motion === "punch") {
    return { scale: found.scale, x: found.x, y: found.y };
  }
  const sourceTime = found.sourceAt + (time - found.outputStart);
  const progress = clamp((sourceTime - found.start) / (found.end - found.start), 0, 1);
  return { scale: 1 + (found.scale - 1) * easeInOut(progress), x: found.x, y: found.y };
}

/** Clips longer than this get a new beat at a sentence end. */
const LONG_BEAT_SECONDS = 7;
/** No beat made by splitting is shorter than this. */
const MIN_SPLIT_SECONDS = 2.5;
/** Beats shorter than this keep the framing of the beat before them. */
const MIN_BEAT_SECONDS = 1;

type Beat = { sourceId: string; in: number; out: number };

/**
 * Auto zoom: alternate the full frame and a punch-in from one beat to the next,
 * so the rough cut's jump cuts read as deliberate. A beat is a clip, or part
 * of a long clip split at a sentence end. Every third zoom long enough is a push.
 */
export function planZooms(
  spans: readonly PlayedSpan[],
  words: readonly CaptionWord[] | null,
  scale: number = DEFAULT_ZOOM_SCALE,
): ZoomDraft[] {
  const bySource = groupBySource(words ?? []);
  const beats: Beat[] = [];
  for (const span of spans) {
    let start = span.in;
    if (span.out - span.in > LONG_BEAT_SECONDS) {
      for (const word of bySource.get(span.sourceId) ?? []) {
        const end = word.end;
        if (end <= start + MIN_SPLIT_SECONDS || end >= span.out - MIN_SPLIT_SECONDS) {
          continue;
        }
        if (/[.!?…]["”’)]*$/.test(word.text) && end - start >= MIN_SPLIT_SECONDS) {
          beats.push({ sourceId: span.sourceId, in: start, out: end });
          start = end;
        }
      }
    }
    beats.push({ sourceId: span.sourceId, in: start, out: span.out });
  }
  const zooms: ZoomDraft[] = [];
  let zoomed = false;
  let made = 0;
  for (const [index, beat] of beats.entries()) {
    if (index > 0 && beat.out - beat.in >= MIN_BEAT_SECONDS) {
      zoomed = !zoomed;
    }
    if (!zoomed) {
      continue;
    }
    made += 1;
    const push = made % 3 === 0 && beat.out - beat.in >= 3;
    const previous = zooms.at(-1);
    if (
      previous &&
      previous.sourceId === beat.sourceId &&
      Math.abs(previous.end - beat.in) < 0.001 &&
      previous.motion === "punch" &&
      !push
    ) {
      // A short beat kept the zoom: one zoom across both.
      zooms[zooms.length - 1] = { ...previous, end: round3(beat.out) };
      continue;
    }
    zooms.push({
      kind: "zoom",
      sourceId: beat.sourceId,
      start: round3(beat.in),
      end: round3(beat.out),
      scale: push ? round3(scale + 0.05) : scale,
      x: DEFAULT_ZOOM_FOCUS.x,
      y: DEFAULT_ZOOM_FOCUS.y,
      motion: push ? "push" : "punch",
    });
  }
  return zooms;
}

/** The next `count` free ids with a prefix: z4, z5 after z1 to z3. Removed ids are not reused while higher ones exist. */
export function freshIds(taken: Iterable<string>, prefix: string, count = 1): string[] {
  let highest = 0;
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  for (const id of taken) {
    const match = pattern.exec(id);
    if (match) {
      highest = Math.max(highest, Number(match[1]));
    }
  }
  return Array.from({ length: count }, (_, index) => `${prefix}${highest + index + 1}`);
}

export function allItems(tracks: readonly LayerTrack[]): LayerItem[] {
  return tracks.flatMap((track) => track.items);
}

/** The first captions item, which the editor's Captions tool shows. */
export function captionsItem(tracks: readonly LayerTrack[]): CaptionsItem | null {
  for (const item of allItems(tracks)) {
    if (item.kind === "captions") {
      return item;
    }
  }
  return null;
}

export function zoomItems(tracks: readonly LayerTrack[]): ZoomItem[] {
  return allItems(tracks).filter((item): item is ZoomItem => item.kind === "zoom");
}

/** Tracks without the ones left empty. */
function tidy(tracks: readonly LayerTrack[]): LayerTrack[] {
  return tracks.filter((track) => track.items.length > 0);
}

/** Replace one item, or remove it with null. */
export function replaceItem(
  tracks: readonly LayerTrack[],
  id: string,
  next: LayerItem | null,
): LayerTrack[] {
  return tidy(
    tracks.map((track) =>
      track.items.some((item) => item.id === id)
        ? {
            ...track,
            items: track.items.flatMap((item) => (item.id === id ? (next ? [next] : []) : [item])),
          }
        : track,
    ),
  );
}

export function removeItems(tracks: readonly LayerTrack[], ids: ReadonlySet<string>): LayerTrack[] {
  return tidy(
    tracks.map((track) =>
      track.items.some((item) => ids.has(item.id))
        ? { ...track, items: track.items.filter((item) => !ids.has(item.id)) }
        : track,
    ),
  );
}

/**
 * Add items to a track: the one with `trackId`, else the first one named
 * `trackName`, else a new track with that name on top.
 */
export function addItems(
  tracks: readonly LayerTrack[],
  items: readonly LayerItem[],
  place: { readonly trackId?: string | undefined; readonly trackName: string },
): LayerTrack[] {
  if (items.length === 0) {
    return [...tracks];
  }
  const target =
    tracks.find((track) => track.id === place.trackId) ??
    (place.trackId === undefined
      ? tracks.find((track) => track.name === place.trackName)
      : undefined);
  if (target) {
    return tracks.map((track) =>
      track === target ? { ...track, items: [...track.items, ...items] } : track,
    );
  }
  const [id] = freshIds(
    tracks.map((track) => track.id),
    ID_PREFIX.track,
  );
  return [...tracks, { id: place.trackId ?? id!, kind: "layer", name: place.trackName, items }];
}

/** Give zoom drafts fresh ids, after the ids these tracks already use. */
export function zoomsWithIds(
  tracks: readonly LayerTrack[],
  drafts: readonly ZoomDraft[],
): ZoomItem[] {
  const ids = freshIds(
    allItems(tracks).map((item) => item.id),
    ID_PREFIX.zoom,
    drafts.length,
  );
  return drafts.map((draft, index) => ({ ...draft, id: ids[index]! }));
}

/** Put captions in place of the current ones, or on a new Captions track; null removes them. */
export function setCaptions(
  tracks: readonly LayerTrack[],
  captions: Omit<CaptionsItem, "id"> | null,
): LayerTrack[] {
  const current = captionsItem(tracks);
  if (current) {
    return replaceItem(tracks, current.id, captions ? { ...captions, id: current.id } : null);
  }
  if (!captions) {
    return [...tracks];
  }
  const [id] = freshIds(
    allItems(tracks).map((item) => item.id),
    ID_PREFIX.captions,
  );
  return addItems(tracks, [{ ...captions, id: id! }], { trackName: TRACK_NAMES.captions });
}

/** Replace every zoom with these, on the Zoom track. */
export function setZooms(
  tracks: readonly LayerTrack[],
  drafts: readonly ZoomDraft[],
): LayerTrack[] {
  const cleared = removeItems(tracks, new Set(zoomItems(tracks).map((zoom) => zoom.id)));
  return addItems(cleared, zoomsWithIds(cleared, drafts), { trackName: TRACK_NAMES.zoom });
}

/** A visual item over the picture, ready to draw. */
export type Overlay = {
  readonly trackId: string;
  readonly item: CaptionsItem;
  readonly pages: readonly CaptionPage[];
};

/** What the cut shows over its picture, and how the picture moves. */
export type RenderPlan = {
  readonly zooms: readonly ShownZoom[];
  /** In drawing order: track by track, item by item. */
  readonly overlays: readonly Overlay[];
  /** The same, track by track, for the timeline's rows. */
  readonly tracks: readonly {
    readonly track: LayerTrack;
    readonly overlays: readonly Overlay[];
    readonly zooms: readonly ShownZoom[];
  }[];
};

/** Place every layer item through the cut as it plays. */
export function renderPlan(
  spans: readonly PlayedSpan[],
  tracks: readonly LayerTrack[],
): RenderPlan {
  const rows = tracks.map((track) => {
    const overlays: Overlay[] = [];
    const zooms: ZoomItem[] = [];
    for (const item of track.items) {
      if (item.kind === "captions") {
        overlays.push({
          trackId: track.id,
          item,
          pages: captionPages(placeCaptionWords(spans, item.words), item.preset),
        });
      } else {
        zooms.push(item);
      }
    }
    return { track, overlays, zooms: placeZooms(spans, zooms) };
  });
  return {
    zooms: rows
      .flatMap((row) => row.zooms)
      .sort((left, right) => left.outputStart - right.outputStart),
    overlays: rows.flatMap((row) => row.overlays),
    tracks: rows,
  };
}

/** Caption words from transcripts, in source order. */
export function captionWordsFrom(
  sources: readonly {
    readonly id: string;
    readonly words: readonly {
      readonly text: string;
      readonly start: number;
      readonly end: number;
    }[];
  }[],
): CaptionWord[] {
  return sources.flatMap((source) =>
    source.words
      .map((word) => ({
        sourceId: source.id,
        start: round3(word.start),
        end: round3(word.end),
        text: word.text.trim().slice(0, 64),
      }))
      .filter((word) => word.text.length > 0 && word.end > word.start),
  );
}

/**
 * Replace the caption words said in a source span with new text. The new
 * words share the old words' time in proportion to their length. Empty text
 * removes the words. Returns null when no caption word is in the span.
 */
export function replaceCaptionText(
  words: readonly CaptionWord[],
  sourceId: string,
  start: number,
  end: number,
  text: string,
): CaptionWord[] | null {
  const inside = (word: CaptionWord) =>
    word.sourceId === sourceId && word.start >= start - 0.02 && word.end <= end + 0.02;
  const first = words.findIndex(inside);
  if (first === -1) {
    return null;
  }
  const old = words.filter(inside);
  const from = old[0]!.start;
  const to = old.at(-1)!.end;
  const parts = text
    .split(/\s+/)
    .map((part) => part.slice(0, 64))
    .filter(Boolean);
  const weights = parts.map((part) => part.length + 1);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let cursor = from;
  const fresh = parts.map((part, index) => {
    const length = ((to - from) * weights[index]!) / total;
    const word = { sourceId, start: round3(cursor), end: round3(cursor + length), text: part };
    cursor += length;
    return word;
  });
  const kept = words.filter((word) => !inside(word));
  const at = kept.findIndex((word) => word.sourceId === sourceId && word.start >= from);
  const position = at === -1 ? first : at;
  return [...kept.slice(0, position), ...fresh, ...kept.slice(position)];
}

function groupBySource(words: readonly CaptionWord[]): Map<string, CaptionWord[]> {
  const bySource = new Map<string, CaptionWord[]>();
  for (const word of words) {
    const list = bySource.get(word.sourceId);
    if (list) {
      list.push(word);
    } else {
      bySource.set(word.sourceId, [word]);
    }
  }
  for (const list of bySource.values()) {
    list.sort((left, right) => left.start - right.start);
  }
  return bySource;
}

/** Index of the first word that ends after a time, in a list sorted by start. */
function firstEndingAfter(words: readonly CaptionWord[], time: number): number {
  let low = 0;
  let high = words.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (words[middle]!.start + 30 < time) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  // Words are at most a few seconds long; 30 s of slack keeps the search exact.
  while (low < words.length && words[low]!.end <= time) {
    low += 1;
  }
  return low;
}

function easeInOut(value: number): number {
  return value < 0.5 ? 4 * value ** 3 : 1 - (-2 * value + 2) ** 3 / 2;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
