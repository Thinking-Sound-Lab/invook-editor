// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  CAPTION_PRESETS,
  TEXT_PRESETS,
  momentIn,
  pageAt,
  type CaptionPage,
  type CaptionPreset,
  type ImageItem,
  type Overlay,
  type ShownPiece,
  type ShownWord,
  type TextItem,
} from "@invook/schema/layer-math";

/**
 * Draws the layers over the picture on a 2D canvas. The preview and the export
 * both call drawOverlays, so what plays in the editor is what exports (ADR
 * 0045). Captions and text are drawn from their preset's settings (ADR 0046), and sizes
 * are shares of the picture, so they look the same at any size or shape.
 */

export type CaptionFonts = { readonly title: string; readonly sans: string };

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const FALLBACK: CaptionFonts = { title: "system-ui, sans-serif", sans: "system-ui, sans-serif" };

/** The app's headline and text faces as canvas font families (Funnel Display and Geist). */
export function captionFonts(): CaptionFonts {
  if (typeof document === "undefined") {
    return FALLBACK;
  }
  const style = getComputedStyle(document.body);
  return {
    title: style.getPropertyValue("--font-title").trim() || FALLBACK.title,
    sans: style.getPropertyValue("--font-sans").trim() || FALLBACK.sans,
  };
}

/** Wait for the faces the presets use, so no frame is drawn in a fallback face. */
export async function loadCaptionFonts(fonts: CaptionFonts): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) {
    return;
  }
  const wanted = new Set(
    [...Object.values(CAPTION_PRESETS), ...Object.values(TEXT_PRESETS)].map(
      (preset) => `${preset.weight} 64px ${fonts[preset.face]}`,
    ),
  );
  await Promise.all([...wanted].map((font) => document.fonts.load(font))).catch(() => undefined);
}

export type OverlayFrame = {
  readonly width: number;
  readonly height: number;
  /** Finished-video seconds. */
  readonly time: number;
  readonly fonts: CaptionFonts;
};

/** Draw every visual layer at `frame.time`, in layer order. */
export function drawOverlays(
  context: Context,
  frame: OverlayFrame,
  overlays: readonly Overlay[],
  /** Motion items' frames for this moment, drawn by their code in a worker (motion-runner). */
  motion: ReadonlyMap<string, CanvasImageSource> = new Map(),
  /** Image items' pictures, by asset id. One still loading is left out. */
  pictures: ReadonlyMap<string, ImageBitmap> = new Map(),
): void {
  for (const overlay of overlays) {
    switch (overlay.kind) {
      case "captions":
        drawCaptions(
          context,
          frame,
          overlay.pages,
          CAPTION_PRESETS[overlay.item.preset],
          overlay.item.position,
        );
        break;
      case "text":
        drawText(context, frame, overlay.item, overlay.pieces);
        break;
      case "motion": {
        const image = motion.get(overlay.item.id);
        if (image && momentIn(overlay.pieces, frame.time)) {
          context.drawImage(image, 0, 0, frame.width, frame.height);
        }
        break;
      }
      case "image": {
        const picture = pictures.get(overlay.item.assetId);
        if (picture) {
          drawPicture(context, frame, overlay.item, overlay.pieces, picture);
        }
        break;
      }
    }
  }
}

/** How long a full-screen picture or a box takes to come in and go, at most. */
const PICTURE_FADE = 0.18;

/**
 * Draw a picture when the cut plays it. A 50/50 fills the top half and cuts in
 * with the video moving down (splitShift); a full-screen picture covers the
 * frame; both crop to fill. A box keeps the picture's shape, with rounded
 * corners and a shadow, and both fade and grow in.
 */
function drawPicture(
  context: Context,
  frame: OverlayFrame,
  item: ImageItem,
  pieces: readonly ShownPiece[],
  picture: ImageBitmap,
): void {
  const moment = momentIn(pieces, frame.time);
  if (!moment || picture.width === 0 || picture.height === 0) {
    return;
  }
  const fade = Math.min(PICTURE_FADE, moment.duration / 4);
  const shown = clamp(Math.min(moment.t, moment.duration - moment.t) / fade, 0, 1);
  const { width, height } = frame;
  context.save();
  if (item.layout === "box") {
    const boxWidth = item.scale * width;
    const boxHeight = (boxWidth * picture.height) / picture.width;
    const grow = lerp(0.9, 1, easeOut(shown));
    context.globalAlpha = shown;
    context.translate(item.x * width, item.y * height);
    context.scale(grow, grow);
    const radius = Math.min(boxWidth, boxHeight) * 0.06;
    context.shadowColor = "rgba(0,0,0,0.45)";
    context.shadowBlur = width * 0.03;
    context.shadowOffsetY = width * 0.008;
    context.beginPath();
    context.roundRect(-boxWidth / 2, -boxHeight / 2, boxWidth, boxHeight, radius);
    context.fillStyle = "#000";
    context.fill();
    context.shadowColor = "transparent";
    context.clip();
    context.drawImage(picture, -boxWidth / 2, -boxHeight / 2, boxWidth, boxHeight);
  } else {
    const areaHeight = item.layout === "top" ? height / 2 : height;
    if (item.layout === "full") {
      context.globalAlpha = shown;
    }
    // Crop to fill the area, keeping the middle of the picture.
    const scale = Math.max(width / picture.width, areaHeight / picture.height);
    const cropWidth = width / scale;
    const cropHeight = areaHeight / scale;
    context.drawImage(
      picture,
      (picture.width - cropWidth) / 2,
      (picture.height - cropHeight) / 2,
      cropWidth,
      cropHeight,
      0,
      0,
      width,
      areaHeight,
    );
  }
  context.restore();
}

/** Seconds between letters when text types itself in, at most. */
const TYPE_PACE = 0.06;

/**
 * Draw a text item when the cut plays it: in its preset's look, coming in at
 * the start of its first part and going at the end of its last.
 */
function drawText(
  context: Context,
  frame: OverlayFrame,
  item: TextItem,
  pieces: readonly ShownPiece[],
): void {
  const moment = momentIn(pieces, frame.time);
  if (!moment) {
    return;
  }
  const preset = TEXT_PRESETS[item.preset];
  // Time on screen, so a cut inside the text does not skip its animation.
  const since = moment.t;
  const until = moment.duration - moment.t;
  const size = Math.max(8, preset.size * Math.min(frame.width, frame.height) * item.scale);
  context.save();
  context.font = `${preset.weight} ${size}px ${frame.fonts[preset.face]}`;
  context.textBaseline = "middle";
  context.textAlign = "left";
  const text = preset.uppercase ? item.text.toLocaleUpperCase() : item.text;

  // The whole text is laid out first, so a box keeps its size while letters type in.
  const lines = wrap(context, text, preset.maxWidth * frame.width);
  const widths = lines.map((line) => context.measureText(line).width);
  const lineHeight = size * preset.lineHeight;
  const padX = preset.box ? preset.box.padX * size : 0;
  const padY = preset.box ? preset.box.padY * size : 0;
  const accent = preset.accent ? size * 0.22 : 0;
  const boxWidth = Math.max(...widths, 1) + padX * 2 + accent;
  const boxHeight = lines.length * lineHeight + padY * 2;
  const margin = Math.min(frame.width, frame.height) * 0.03;
  const left = clamp(
    preset.align === "center" ? item.x * frame.width - boxWidth / 2 : item.x * frame.width,
    margin,
    frame.width - margin - boxWidth,
  );
  const top = clamp(
    item.y * frame.height - boxHeight / 2,
    margin,
    frame.height - margin - boxHeight,
  );

  const enter = clamp(since / preset.enter.seconds, 0, 1);
  const exit = preset.exit.kind === "cut" ? 0 : clamp(1 - until / preset.exit.seconds, 0, 1);
  let alpha = 1;
  let scale = 1;
  let shift = 0;
  let reveal = 1;
  let letters = text.length;
  switch (preset.enter.kind) {
    case "pop":
      scale = 0.6 + 0.4 * easeOutBack(enter);
      alpha = clamp(enter * 3, 0, 1);
      break;
    case "rise":
      shift = (1 - easeOut(enter)) * size * 0.9;
      alpha = easeOut(enter);
      break;
    case "wipe":
      reveal = easeOut(enter);
      break;
    case "type": {
      const pace = Math.min(TYPE_PACE, preset.enter.seconds / Math.max(1, text.length));
      letters = Math.min(text.length, Math.floor(since / pace) + 1);
      break;
    }
    case "fade":
      alpha = enter;
      break;
  }
  switch (preset.exit.kind) {
    case "fade":
      alpha *= 1 - exit;
      break;
    case "sink":
      shift += easeIn(exit) * size * 0.9;
      alpha *= 1 - exit;
      break;
    case "wipe":
      reveal *= 1 - easeIn(exit);
      break;
    case "cut":
      break;
  }
  if (alpha <= 0.001 || reveal <= 0.001) {
    context.restore();
    return;
  }

  context.globalAlpha = alpha;
  const centerX = left + boxWidth / 2;
  const centerY = top + boxHeight / 2;
  context.translate(centerX, centerY + shift);
  context.scale(scale, scale);
  context.translate(-centerX, -centerY);
  if (reveal < 1) {
    context.beginPath();
    context.rect(left - size, top - size, size + boxWidth * reveal, boxHeight + size * 2);
    context.clip();
  }
  if (preset.box) {
    if (preset.shadow) {
      context.shadowColor = "rgba(0,0,0,0.3)";
      context.shadowBlur = size * 0.5;
      context.shadowOffsetY = size * 0.12;
    }
    context.fillStyle = preset.box.color;
    context.beginPath();
    context.roundRect(left, top, boxWidth, boxHeight, preset.box.radius * size);
    context.fill();
    context.shadowColor = "transparent";
  }
  if (preset.accent) {
    const radius = (preset.box?.radius ?? 0) * size;
    context.fillStyle = preset.accent;
    context.beginPath();
    context.roundRect(left, top, accent, boxHeight, [radius, 0, 0, radius]);
    context.fill();
  }

  context.lineJoin = "round";
  context.miterLimit = 2;
  let remaining = letters;
  lines.forEach((line, index) => {
    if (remaining <= 0) {
      return;
    }
    const shown = line.slice(0, remaining);
    remaining -= line.length + 1;
    const x = preset.align === "center" ? centerX - widths[index]! / 2 : left + accent + padX;
    const y = top + padY + lineHeight * (index + 0.5);
    if (preset.shadow && !preset.box) {
      context.shadowColor = "rgba(0,0,0,0.5)";
      context.shadowBlur = size * 0.14;
      context.shadowOffsetY = size * 0.05;
    }
    if (preset.outline) {
      context.lineWidth = size * preset.outline.width;
      context.strokeStyle = preset.outline.color;
      context.strokeText(shown, x, y);
    }
    context.shadowColor = "transparent";
    context.fillStyle = preset.color;
    context.fillText(shown, x, y);
    // A cursor at the end of the typing line.
    if (letters < text.length && remaining <= 0) {
      context.fillRect(
        x + context.measureText(shown).width + size * 0.06,
        y - size * 0.45,
        size * 0.07,
        size * 0.9,
      );
    }
  });
  context.restore();
}

/** Lines no wider than `width`, broken between words and at line breaks. */
function wrap(context: Context, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\n/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && context.measureText(next).width > width) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    lines.push(line);
  }
  return lines;
}

type Placed = {
  readonly word: ShownWord;
  readonly text: string;
  /** Centre of the word. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
};

type Line = { readonly left: number; readonly width: number; readonly y: number };

/** Draw the caption on screen at `frame.time`, if there is one. */
function drawCaptions(
  context: Context,
  frame: OverlayFrame,
  pages: readonly CaptionPage[],
  preset: CaptionPreset,
  position: number,
): void {
  const page = pageAt(pages, frame.time);
  if (!page) {
    return;
  }
  const unit = Math.min(frame.width, frame.height);
  const size = Math.max(10, preset.size * unit);
  const portrait = frame.height >= frame.width;
  context.save();
  context.font = `${preset.weight} ${size}px ${frame.fonts[preset.face]}`;
  context.textBaseline = "middle";
  context.textAlign = "center";
  const { placed, lines, top, height } = layout(context, page, preset, size, {
    width: frame.width,
    height: frame.height,
    maxWidth: frame.width * (portrait ? 0.84 : 0.62),
    position,
  });
  // The word being said: the last one that has started.
  let active = -1;
  placed.forEach((item, index) => {
    if (item.word.start <= frame.time + 0.001) {
      active = index;
    }
  });

  const since = frame.time - page.start;
  const centerX = frame.width / 2;
  const centerY = top + height / 2;
  const enter = easeOut(clamp(since / (preset.entrance === "fade" ? 0.12 : 0.09), 0, 1));
  context.globalAlpha = enter;
  if (preset.entrance !== "fade") {
    const from = preset.entrance === "pop" ? 0.9 : 0.95;
    const scale = from + (1 - from) * enter;
    context.translate(centerX, centerY);
    context.scale(scale, scale);
    context.translate(-centerX, -centerY);
  }

  if (preset.band) {
    const padX = size * 0.5;
    const padY = size * 0.26;
    context.fillStyle = preset.band;
    for (const line of lines) {
      context.beginPath();
      context.roundRect(
        line.left - padX,
        line.y - size / 2 - padY,
        line.width + padX * 2,
        size + padY * 2,
        size * 0.32,
      );
      context.fill();
    }
  }

  const current = placed[active];
  if (preset.box && current) {
    const previous = placed[active - 1];
    // The box moves from the last word to this one over a tenth of a second.
    const move = previous ? easeOut(clamp((frame.time - current.word.start) / 0.1, 0, 1)) : 1;
    const from = previous ?? current;
    const x = lerp(from.x - from.width / 2, current.x - current.width / 2, move);
    const y = lerp(from.y, current.y, move);
    const width = lerp(from.width, current.width, move);
    const padX = size * 0.2;
    context.fillStyle = preset.box;
    context.beginPath();
    context.roundRect(x - padX, y - size * 0.62, width + padX * 2, size * 1.24, size * 0.24);
    context.fill();
  }

  context.lineJoin = "round";
  context.miterLimit = 2;
  const base = context.globalAlpha;
  placed.forEach((item, index) => {
    const isActive = index === active;
    const lift =
      preset.lift && isActive
        ? Math.sin(Math.PI * clamp((frame.time - item.word.start) / 0.16, 0, 1))
        : 0;
    context.save();
    context.globalAlpha = base * (index <= active ? 1 : preset.upcoming);
    context.translate(item.x, item.y);
    context.scale(1 + 0.12 * lift, 1 + 0.12 * lift);
    // A word on the box needs no shadow; elsewhere the shadow lifts it off the picture.
    const shadow = preset.shadow && !(preset.box && isActive);
    if (shadow) {
      context.shadowColor = "rgba(0,0,0,0.5)";
      context.shadowBlur = size * (preset.outline ? 0.14 : 0.18);
      context.shadowOffsetY = size * 0.05;
    }
    if (preset.outline) {
      context.lineWidth = size * preset.outline.width;
      context.strokeStyle = preset.outline.color;
      context.strokeText(item.text, 0, 0);
      context.shadowColor = "transparent";
    }
    context.fillStyle = isActive ? preset.activeColor : preset.color;
    context.fillText(item.text, 0, 0);
    context.restore();
  });
  context.restore();
}

function layout(
  context: Context,
  page: CaptionPage,
  preset: CaptionPreset,
  size: number,
  box: { width: number; height: number; maxWidth: number; position: number },
): { placed: Placed[]; lines: Line[]; top: number; height: number } {
  const space = context.measureText(" ").width;
  const words = page.words.map((word) => {
    let text = preset.bare ? word.text.replace(/[.,;:!?…]+(["”’)]*)$/u, "$1") : word.text;
    text = preset.uppercase ? text.toLocaleUpperCase() : text;
    return { word, text: text || word.text, width: context.measureText(text || word.text).width };
  });
  const rows: (typeof words)[] = [];
  let row: typeof words = [];
  let rowWidth = 0;
  for (const item of words) {
    const extra = row.length > 0 ? space + item.width : item.width;
    if (row.length > 0 && rowWidth + extra > box.maxWidth) {
      rows.push(row);
      row = [];
      rowWidth = 0;
    }
    rowWidth += row.length > 0 ? space + item.width : item.width;
    row.push(item);
  }
  if (row.length > 0) {
    rows.push(row);
  }
  const lineHeight = size * preset.lineHeight;
  const height = rows.length * lineHeight;
  const margin = box.height * 0.06;
  const top = Math.min(
    Math.max(margin, box.height * box.position - height / 2),
    box.height - margin - height,
  );
  const placed: Placed[] = [];
  const lines: Line[] = [];
  rows.forEach((items, index) => {
    const width = items.reduce((sum, item) => sum + item.width, 0) + space * (items.length - 1);
    const left = (box.width - width) / 2;
    const y = top + lineHeight * (index + 0.5);
    lines.push({ left, width, y });
    let x = left;
    for (const item of items) {
      placed.push({
        word: item.word,
        text: item.text,
        x: x + item.width / 2,
        y,
        width: item.width,
      });
      x += item.width + space;
    }
  });
  return { placed, lines, top, height };
}

function easeOut(value: number): number {
  return 1 - (1 - value) ** 3;
}

function easeIn(value: number): number {
  return value ** 3;
}

/** Goes a little past 1 and settles back, for a pop. */
function easeOutBack(value: number): number {
  const overshoot = 1.70158;
  return 1 + (overshoot + 1) * (value - 1) ** 3 + overshoot * (value - 1) ** 2;
}

function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
