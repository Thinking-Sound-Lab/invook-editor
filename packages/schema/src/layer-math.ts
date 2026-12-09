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

export type TextStyle = "headline" | "label" | "lower-third" | "typewriter";
export const TEXT_STYLES: readonly TextStyle[] = ["headline", "label", "lower-third", "typewriter"];

/**
 * A text look and its animation, as data (ADR 0046). The browser draws any
 * preset from these settings. Sizes are shares of the picture's short side;
 * box padding and corners are shares of the font size.
 */
export type TextPreset = {
  readonly label: string;
  readonly face: "title" | "sans";
  readonly weight: number;
  readonly size: number;
  readonly uppercase: boolean;
  readonly color: string;
  readonly outline: { readonly color: string; readonly width: number } | null;
  readonly shadow: boolean;
  /** A box behind the whole text. */
  readonly box: {
    readonly color: string;
    readonly radius: number;
    readonly padX: number;
    readonly padY: number;
  } | null;
  /** A bar of colour down the box's left side. */
  readonly accent: string | null;
  /** Whether x is the text's centre or its left edge. */
  readonly align: "center" | "left";
  readonly lineHeight: number;
  /** Widest line, as a share of the picture's width. */
  readonly maxWidth: number;
  /** Where the text sits when an item does not say. */
  readonly position: { readonly x: number; readonly y: number };
  /**
   * How it comes in: pop (grows past full size and settles), rise (slides up),
   * wipe (revealed from the left), type (a letter at a time) or fade.
   */
  readonly enter: {
    readonly kind: "pop" | "rise" | "wipe" | "type" | "fade";
    readonly seconds: number;
  };
  /** How it goes: fade, sink (slides down), wipe (hidden to the left) or cut. */
  readonly exit: { readonly kind: "fade" | "sink" | "wipe" | "cut"; readonly seconds: number };
};

export const TEXT_PRESETS: Readonly<Record<TextStyle, TextPreset>> = {
  headline: {
    label: "Headline",
    face: "title",
    weight: 800,
    size: 0.085,
    uppercase: true,
    color: "#ffffff",
    outline: { color: "rgba(0,0,0,0.9)", width: 0.14 },
    shadow: true,
    box: null,
    accent: null,
    align: "center",
    lineHeight: 1.02,
    maxWidth: 0.86,
    position: { x: 0.5, y: 0.3 },
    enter: { kind: "pop", seconds: 0.35 },
    exit: { kind: "fade", seconds: 0.2 },
  },
  label: {
    label: "Label",
    face: "sans",
    weight: 600,
    size: 0.04,
    uppercase: false,
    color: "#171717",
    outline: null,
    shadow: true,
    box: { color: "#ffffff", radius: 0.5, padX: 0.75, padY: 0.42 },
    accent: null,
    align: "center",
    lineHeight: 1.25,
    maxWidth: 0.8,
    position: { x: 0.5, y: 0.16 },
    enter: { kind: "rise", seconds: 0.3 },
    exit: { kind: "sink", seconds: 0.22 },
  },
  "lower-third": {
    label: "Lower third",
    face: "sans",
    weight: 600,
    size: 0.042,
    uppercase: false,
    color: "#171717",
    outline: null,
    shadow: true,
    box: { color: "#ffffff", radius: 0.18, padX: 0.7, padY: 0.45 },
    accent: "#dd41c6",
    align: "left",
    lineHeight: 1.25,
    maxWidth: 0.7,
    position: { x: 0.07, y: 0.8 },
    enter: { kind: "wipe", seconds: 0.4 },
    exit: { kind: "wipe", seconds: 0.3 },
  },
  typewriter: {
    label: "Typewriter",
    face: "title",
    weight: 600,
    size: 0.058,
    uppercase: false,
    color: "#ffffff",
    outline: null,
    shadow: false,
    box: { color: "rgba(0,0,0,0.6)", radius: 0.22, padX: 0.55, padY: 0.32 },
    accent: null,
    align: "center",
    lineHeight: 1.22,
    maxWidth: 0.84,
    position: { x: 0.5, y: 0.5 },
    enter: { kind: "type", seconds: 1.4 },
    exit: { kind: "fade", seconds: 0.2 },
  },
};

/** Text over a span of one source: a title, a label, a lower third. */
export type TextItem = {
  readonly id: string;
  readonly kind: "text";
  readonly text: string;
  readonly preset: TextStyle;
  readonly sourceId: string;
  readonly start: number;
  readonly end: number;
  /** Where the text sits, from 0 to 1: its centre, or its left edge when the preset aligns left. */
  readonly x: number;
  readonly y: number;
  /** Size against the preset's: 1 is as designed. */
  readonly scale: number;
};

/** A text item before it has an id. */
export type TextDraft = Omit<TextItem, "id">;

export const MIN_TEXT_SCALE = 0.5;
export const MAX_TEXT_SCALE = 2;
export const MAX_TEXT_LENGTH = 200;

/** One editable setting of a motion item: what the editor shows a field for. */
export type MotionParam =
  | { readonly key: string; readonly label: string; readonly type: "text"; readonly value: string }
  | {
      readonly key: string;
      readonly label: string;
      readonly type: "number";
      readonly value: number;
      readonly min: number;
      readonly max: number;
      readonly step: number;
    }
  | {
      readonly key: string;
      readonly label: string;
      readonly type: "color";
      readonly value: string;
    };

/**
 * Motion written as code (ADR 0046): a script that defines
 * `function draw(ctx, frame)` and draws one frame on a 2D canvas, with
 * `frame` holding t, duration, progress, width, height and the params'
 * values by key. The browser runs it in a worker that cannot reach other
 * sites; the settings it declares are the only parts a person edits.
 */
export type MotionItem = {
  readonly id: string;
  readonly kind: "motion";
  readonly name: string;
  readonly code: string;
  readonly params: readonly MotionParam[];
  readonly sourceId: string;
  readonly start: number;
  readonly end: number;
};

export type MotionDraft = Omit<MotionItem, "id">;

export const MAX_MOTION_CODE = 64 * 1024;
export const MAX_MOTION_PARAMS = 20;

/**
 * How a picture sits over the video: over all of it, in the top half with the
 * speaker moved into the bottom half (a 50/50), or in a box.
 */
export type ImageLayout = "full" | "top" | "box";
export const IMAGE_LAYOUTS: readonly ImageLayout[] = ["full", "top", "box"];

/**
 * A picture uploaded to the project (a screenshot, a photo), over a source
 * span like text, so it stays with the words it belongs to.
 */
export type ImageItem = {
  readonly id: string;
  readonly kind: "image";
  /** The project's image asset. */
  readonly assetId: string;
  readonly name: string;
  readonly sourceId: string;
  readonly start: number;
  readonly end: number;
  readonly layout: ImageLayout;
  /** A box's centre, 0 to 1 across and down. */
  readonly x: number;
  readonly y: number;
  /** A box's width, as a share of the picture's. */
  readonly scale: number;
};

export type ImageDraft = Omit<ImageItem, "id">;
export const MIN_IMAGE_SCALE = 0.2;
export const MAX_IMAGE_SCALE = 1;
export const DEFAULT_IMAGE_BOX = { x: 0.5, y: 0.32, scale: 0.7 } as const;

/**
 * Music or a voiceover uploaded to the project. Unlike the other items it is
 * pinned to the finished video's time, so music runs on over every cut.
 */
export type AudioItem = {
  readonly id: string;
  readonly kind: "audio";
  /** The project's audio asset. */
  readonly assetId: string;
  readonly name: string;
  /** Finished-video seconds where it starts. */
  readonly at: number;
  /** Seconds into the file where it starts playing. */
  readonly from: number;
  /** Seconds it plays. The end of the video stops it sooner. */
  readonly length: number;
  /** 0 silent to 1 as loud as the file. */
  readonly volume: number;
};

export type AudioDraft = Omit<AudioItem, "id">;
/** Music sits under a voice at about this level. */
export const DEFAULT_MUSIC_VOLUME = 0.3;

export type LayerItem = CaptionsItem | ZoomItem | TextItem | MotionItem | ImageItem | AudioItem;

/** The settings' values by key, as the drawing code reads them. */
export function motionValues(params: readonly MotionParam[]): Record<string, string | number> {
  return Object.fromEntries(params.map((param) => [param.key, param.value]));
}

/** A layer track: items of any kind, drawn in the order of the tracks (ADR 0046). */
export type LayerTrack = {
  readonly id: string;
  readonly kind: "layer";
  readonly name: string;
  readonly items: readonly LayerItem[];
};

/** Id prefixes: c1 for captions, z1 zooms, x1 text, m1 motion, i1 images, a1 audio, t1 tracks. */
export const ID_PREFIX = {
  captions: "c",
  zoom: "z",
  text: "x",
  motion: "m",
  image: "i",
  audio: "a",
  track: "t",
} as const;
/** The track an item kind goes on when no track is named. */
export const TRACK_NAMES = {
  captions: "Captions",
  zoom: "Zoom",
  text: "Text",
  motion: "Motion",
  image: "Overlays",
  audio: "Audio",
} as const;

export const DEFAULT_CAPTION_POSITION = 0.72;
export const CAPTION_POSITIONS = { top: 0.2, middle: 0.5, bottom: DEFAULT_CAPTION_POSITION };
export const DEFAULT_ZOOM_SCALE = 1.15;
/** A talking head's face sits a little above the middle of the picture. */
export const DEFAULT_ZOOM_FOCUS = { x: 0.5, y: 0.4 } as const;
export const MIN_ZOOM_SCALE = 1.02;
export const MAX_ZOOM_SCALE = 2;

/**
 * How fast a clip can play: half speed to three times. The sound keeps its
 * pitch. A clip without a speed plays at 1.
 */
export const MIN_SPEED = 0.5;
export const MAX_SPEED = 3;
/** The speeds the editor offers. Any value between MIN_SPEED and MAX_SPEED is allowed. */
export const SPEED_STEPS: readonly number[] = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3];

/** A clip as it plays: its source span and where it starts in the finished video. */
export type PlayedSpan = {
  readonly sourceId: string;
  readonly in: number;
  readonly out: number;
  readonly outputStart: number;
  /** Playback speed; 1 when left out. */
  readonly speed?: number | undefined;
};

/** Where a source time inside a played span lands in the finished video. */
export function playedTime(span: PlayedSpan, time: number): number {
  return span.outputStart + (time - span.in) / (span.speed ?? 1);
}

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
        start: round3(playedTime(span, Math.max(word.start, span.in))),
        end: round3(playedTime(span, Math.min(word.end, span.out))),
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

/** The part of a source span that one clip plays, in the finished video's time. */
export type ShownPiece = {
  readonly outputStart: number;
  readonly outputEnd: number;
  /** Source time at outputStart, so an animation keeps going across a cut. */
  readonly sourceAt: number;
};

/** The parts of a source span the cut plays, in playing order. */
export function placeSpan(
  spans: readonly PlayedSpan[],
  span: { readonly sourceId: string; readonly start: number; readonly end: number },
): ShownPiece[] {
  const pieces: ShownPiece[] = [];
  for (const played of spans) {
    if (played.sourceId !== span.sourceId) {
      continue;
    }
    const from = Math.max(span.start, played.in);
    const to = Math.min(span.end, played.out);
    if (to - from < 0.02) {
      continue;
    }
    pieces.push({
      outputStart: round3(playedTime(played, from)),
      outputEnd: round3(playedTime(played, to)),
      sourceAt: from,
    });
  }
  return pieces;
}

/** A zoom, or the part of one that a clip plays, in the finished video's time. */
export type ShownZoom = ZoomItem & ShownPiece;

/** Each zoom's parts that the cut plays, in playing order. */
export function placeZooms(spans: readonly PlayedSpan[], zooms: readonly ZoomItem[]): ShownZoom[] {
  return zooms
    .flatMap((zoom) => placeSpan(spans, zoom).map((piece) => ({ ...zoom, ...piece })))
    .sort((left, right) => left.outputStart - right.outputStart);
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

/**
 * Where a piece-placed item is at a finished-video time: seconds since it came
 * in, how long it shows in all, or null when the cut is not playing it.
 */
export function momentIn(
  pieces: readonly ShownPiece[],
  time: number,
): { readonly t: number; readonly duration: number } | null {
  const first = pieces[0];
  const last = pieces.at(-1);
  if (
    !first ||
    !last ||
    !pieces.some((piece) => time >= piece.outputStart && time < piece.outputEnd)
  ) {
    return null;
  }
  const duration = pieces.reduce((sum, piece) => sum + (piece.outputEnd - piece.outputStart), 0);
  // Time it has been on screen, so a cut inside it does not skip its animation.
  let t = 0;
  for (const piece of pieces) {
    if (time >= piece.outputEnd) {
      t += piece.outputEnd - piece.outputStart;
    } else if (time >= piece.outputStart) {
      t += time - piece.outputStart;
      break;
    }
  }
  return { t, duration };
}

export function textItems(tracks: readonly LayerTrack[]): TextItem[] {
  return allItems(tracks).filter((item): item is TextItem => item.kind === "text");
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

/** A new text item's defaults: the preset's place, at its designed size. */
export function textDraft(
  text: string,
  preset: TextStyle,
  span: { readonly sourceId: string; readonly start: number; readonly end: number },
): TextDraft {
  const look = TEXT_PRESETS[preset];
  return {
    kind: "text",
    text: text.slice(0, MAX_TEXT_LENGTH),
    preset,
    sourceId: span.sourceId,
    start: round3(span.start),
    end: round3(span.end),
    x: look.position.x,
    y: look.position.y,
    scale: 1,
  };
}

/** A visual item over the picture, ready to draw. */
export type Overlay =
  | {
      readonly kind: "captions";
      readonly trackId: string;
      readonly item: CaptionsItem;
      readonly pages: readonly CaptionPage[];
    }
  | {
      readonly kind: "text";
      readonly trackId: string;
      readonly item: TextItem;
      /** The parts the cut plays: it comes in at the first and goes at the end of the last. */
      readonly pieces: readonly ShownPiece[];
    }
  | {
      readonly kind: "motion";
      readonly trackId: string;
      readonly item: MotionItem;
      readonly pieces: readonly ShownPiece[];
    }
  | {
      readonly kind: "image";
      readonly trackId: string;
      readonly item: ImageItem;
      readonly pieces: readonly ShownPiece[];
    };

/** An audio item as the finished video plays it. */
export type ShownSound = {
  readonly trackId: string;
  readonly item: AudioItem;
  /** Finished-video seconds it plays, cut short by the end of the video. */
  readonly outputStart: number;
  readonly outputEnd: number;
};

/** What the cut shows over its picture, how the picture moves, and the sound laid under it. */
export type RenderPlan = {
  readonly zooms: readonly ShownZoom[];
  /** In drawing order: track by track, item by item. */
  readonly overlays: readonly Overlay[];
  readonly sounds: readonly ShownSound[];
  /** The same, track by track, for the timeline's rows. */
  readonly tracks: readonly {
    readonly track: LayerTrack;
    readonly overlays: readonly Overlay[];
    readonly zooms: readonly ShownZoom[];
    readonly sounds: readonly ShownSound[];
  }[];
};

/** Place every layer item through the cut as it plays. */
export function renderPlan(
  spans: readonly PlayedSpan[],
  tracks: readonly LayerTrack[],
): RenderPlan {
  const last = spans.at(-1);
  const total = last ? playedTime(last, last.out) : 0;
  const rows = tracks.map((track) => {
    const overlays: Overlay[] = [];
    const zooms: ZoomItem[] = [];
    const sounds: ShownSound[] = [];
    for (const item of track.items) {
      if (item.kind === "captions") {
        overlays.push({
          kind: "captions",
          trackId: track.id,
          item,
          pages: captionPages(placeCaptionWords(spans, item.words), item.preset),
        });
      } else if (item.kind === "text") {
        const pieces = placeSpan(spans, item);
        if (pieces.length > 0) {
          overlays.push({ kind: "text", trackId: track.id, item, pieces });
        }
      } else if (item.kind === "motion") {
        const pieces = placeSpan(spans, item);
        if (pieces.length > 0) {
          overlays.push({ kind: "motion", trackId: track.id, item, pieces });
        }
      } else if (item.kind === "image") {
        const pieces = placeSpan(spans, item);
        if (pieces.length > 0) {
          overlays.push({ kind: "image", trackId: track.id, item, pieces });
        }
      } else if (item.kind === "audio") {
        const outputEnd = round3(Math.min(item.at + item.length, total));
        if (outputEnd - item.at > 0.02) {
          sounds.push({ trackId: track.id, item, outputStart: item.at, outputEnd });
        }
      } else {
        zooms.push(item);
      }
    }
    return { track, overlays, zooms: placeZooms(spans, zooms), sounds };
  });
  return {
    zooms: rows
      .flatMap((row) => row.zooms)
      .sort((left, right) => left.outputStart - right.outputStart),
    overlays: rows.flatMap((row) => row.overlays),
    sounds: rows.flatMap((row) => row.sounds),
    tracks: rows,
  };
}

/**
 * Whether a 50/50 picture is on screen at a finished-video time: then the
 * speaker plays in the bottom half, under it. Returns how far down the video
 * moves, as a share of the picture's height, so the face (DEFAULT_ZOOM_FOCUS)
 * sits in the middle of that half; or null when no picture is split above it.
 */
export function splitShift(overlays: readonly Overlay[], time: number): number | null {
  const split = overlays.some(
    (overlay) =>
      overlay.kind === "image" && overlay.item.layout === "top" && momentIn(overlay.pieces, time),
  );
  return split ? clamp(0.75 - DEFAULT_ZOOM_FOCUS.y, 0, 0.5) : null;
}

/** Where a sound's file is at a finished-video time, or null when it is not playing then. */
export function soundTime(sound: ShownSound, time: number): number | null {
  return time >= sound.outputStart && time < sound.outputEnd
    ? sound.item.from + (time - sound.outputStart)
    : null;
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
