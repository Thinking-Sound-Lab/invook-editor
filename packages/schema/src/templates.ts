// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  ID_PREFIX,
  TRACK_NAMES,
  addItems,
  allItems,
  freshIds,
  placeCaptionWords,
  planZooms,
  setCaptions,
  setZooms,
  textDraft,
  type CaptionStyle,
  type CaptionWord,
  type LayerTrack,
  type MotionItem,
  type PlayedSpan,
  type TextStyle,
} from "./layer-math.js";
import { MOTION_LIBRARY } from "./motion-library.js";

/**
 * Templates (ADR 0046): recipes that lay out a finished look in one go, from
 * the cut and its words. A template is data; applying it makes ordinary
 * items on layer tracks, so every part stays editable afterwards. The editor
 * and the agents' apply_template use this same function.
 */

export type TemplateName = "bold" | "clean" | "story";
export const TEMPLATE_NAMES: readonly TemplateName[] = ["bold", "clean", "story"];

export type Template = {
  readonly label: string;
  readonly description: string;
  readonly captions: { readonly preset: CaptionStyle; readonly position: number } | null;
  /** Auto zoom at this strength; push makes every zoom ease in. */
  readonly zoom: { readonly scale: number; readonly motion: "mixed" | "push" } | null;
  /** A headline over the opening words, up to a sentence end or this many words. */
  readonly hook: { readonly preset: TextStyle; readonly words: number } | null;
  /** The speaker's name as a lower third over the first seconds, when a name is given. */
  readonly nameplate: boolean;
  /** A motion graphic from the library over the last seconds. */
  readonly outro: { readonly motion: string; readonly seconds: number } | null;
};

export const TEMPLATES: Readonly<Record<TemplateName, Template>> = {
  bold: {
    label: "Bold",
    description:
      "Big Pop captions, punch-in zooms, a headline hook and a call to action to end on.",
    captions: { preset: "pop", position: 0.72 },
    zoom: { scale: 1.15, motion: "mixed" },
    hook: { preset: "headline", words: 5 },
    nameplate: false,
    outro: { motion: "Call to action", seconds: 3.5 },
  },
  clean: {
    label: "Clean",
    description: "A calm sentence band, gentle zooms and your name as a lower third.",
    captions: { preset: "clean", position: 0.78 },
    zoom: { scale: 1.08, motion: "mixed" },
    hook: null,
    nameplate: true,
    outro: null,
  },
  story: {
    label: "Story",
    description: "Highlight captions up top, slow push-ins and a hook typed out at the start.",
    captions: { preset: "highlight", position: 0.2 },
    zoom: { scale: 1.2, motion: "push" },
    hook: { preset: "typewriter", words: 8 },
    nameplate: false,
    outro: null,
  },
};

/** A hook stays up at least this long. */
const HOOK_SECONDS = 2.5;
const NAMEPLATE_SECONDS = 4;

/**
 * The layer tracks a template makes for this cut. They replace whatever layers
 * were there. Without words there are no captions and no hook.
 */
export function applyTemplate(input: {
  readonly template: TemplateName;
  readonly spans: readonly PlayedSpan[];
  readonly words: readonly CaptionWord[] | null;
  readonly name?: string | undefined;
}): LayerTrack[] {
  const recipe = TEMPLATES[input.template];
  const words = input.words ?? [];
  let tracks: LayerTrack[] = [];
  if (recipe.captions && words.length > 0) {
    tracks = setCaptions(tracks, { kind: "captions", ...recipe.captions, words });
  }
  if (recipe.zoom) {
    const zoom = recipe.zoom;
    const drafts = planZooms(input.spans, words.length > 0 ? words : null, zoom.scale);
    tracks = setZooms(
      tracks,
      zoom.motion === "push" ? drafts.map((draft) => ({ ...draft, motion: "push" })) : drafts,
    );
  }
  const text = (draft: ReturnType<typeof textDraft>) => {
    const [id] = freshIds(
      allItems(tracks).map((item) => item.id),
      ID_PREFIX.text,
    );
    tracks = addItems(tracks, [{ ...draft, id: id! }], { trackName: TRACK_NAMES.text });
  };
  const opening = hookWords(placeCaptionWords(input.spans, words), recipe.hook?.words ?? 0);
  if (recipe.hook && opening) {
    text(
      textDraft(opening.text, recipe.hook.preset, {
        sourceId: opening.sourceId,
        start: opening.start,
        end: Math.max(opening.end, opening.start + HOOK_SECONDS),
      }),
    );
  }
  const first = input.spans[0];
  const name = input.name?.trim();
  if (recipe.nameplate && name && first) {
    text(
      textDraft(name, "lower-third", {
        sourceId: first.sourceId,
        start: first.in,
        end: first.in + NAMEPLATE_SECONDS,
      }),
    );
  }
  const last = input.spans.at(-1);
  const outro = recipe.outro
    ? MOTION_LIBRARY.find((motion) => motion.name === recipe.outro?.motion)
    : undefined;
  if (recipe.outro && outro && last) {
    const [id] = freshIds(
      allItems(tracks).map((item) => item.id),
      ID_PREFIX.motion,
    );
    const item: MotionItem = {
      id: id!,
      kind: "motion",
      name: outro.name,
      code: outro.code,
      params: outro.params,
      sourceId: last.sourceId,
      start: Math.max(last.in, last.out - recipe.outro.seconds),
      end: last.out,
    };
    tracks = addItems(tracks, [item], { trackName: TRACK_NAMES.motion });
  }
  return tracks;
}

/** The cut's opening words, up to a sentence end or `limit` words, said in one take. */
function hookWords(
  shown: ReturnType<typeof placeCaptionWords>,
  limit: number,
): { text: string; sourceId: string; start: number; end: number } | null {
  const first = shown[0];
  if (!first || limit <= 0) {
    return null;
  }
  const said: typeof shown = [];
  for (const word of shown) {
    if (word.sourceId !== first.sourceId) {
      break;
    }
    said.push(word);
    if (said.length >= limit || /[.!?…]["”’)]*$/.test(word.text)) {
      break;
    }
  }
  const text = said
    .map((word) => word.text)
    .join(" ")
    .replace(/[.,;:!?…]+$/u, "");
  return {
    text,
    sourceId: first.sourceId,
    start: said[0]!.sourceStart,
    end: said.at(-1)!.sourceEnd,
  };
}
