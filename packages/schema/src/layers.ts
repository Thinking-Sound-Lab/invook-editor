// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { z } from "zod";
import { TimelineEditError } from "./errors.js";
import {
  CAPTION_STYLES,
  DEFAULT_CAPTION_POSITION,
  DEFAULT_ZOOM_FOCUS,
  DEFAULT_ZOOM_SCALE,
  ID_PREFIX,
  MAX_ZOOM_SCALE,
  MIN_ZOOM_SCALE,
  TRACK_NAMES,
  addItems,
  allItems,
  captionsItem,
  freshIds,
  removeItems,
  replaceCaptionText,
  replaceItem,
  type CaptionStyle,
  type LayerItem,
  type LayerTrack,
} from "./layer-math.js";

/**
 * The timeline's layer tracks and their items (ADR 0046): the schemas, and the
 * edits that change them. Items are pinned to source time, so edits to the cut
 * leave them alone and they follow their words.
 */

/** About 20 hours of speech: far more than the upload limits allow. */
export const MAX_CAPTION_WORDS = 20_000;
export const MAX_TRACKS = 20;
export const MAX_ITEMS_PER_TRACK = 1_000;

const idSchema = z.string().trim().min(1).max(128);
const secondsSchema = z.number().finite().nonnegative();

export const captionStyleSchema = z.enum(CAPTION_STYLES as [CaptionStyle, ...CaptionStyle[]]);
const positionSchema = z.number().min(0.1).max(0.9);
const scaleSchema = z.number().min(MIN_ZOOM_SCALE).max(MAX_ZOOM_SCALE);
const focusSchema = z.number().min(0).max(1);
const motionSchema = z.enum(["punch", "push"]);

export const captionWordSchema = z
  .object({
    sourceId: idSchema,
    start: secondsSchema,
    end: secondsSchema,
    text: z.string().trim().min(1).max(64),
  })
  .refine((word) => word.end > word.start, { message: "A word has to end after it starts." });

const captionWordsSchema = z.array(captionWordSchema).max(MAX_CAPTION_WORDS).readonly();

export const captionsItemSchema = z.object({
  id: idSchema,
  kind: z.literal("captions"),
  preset: captionStyleSchema,
  position: positionSchema,
  words: captionWordsSchema,
});

export const zoomItemSchema = z.object({
  id: idSchema,
  kind: z.literal("zoom"),
  sourceId: idSchema,
  start: secondsSchema,
  end: secondsSchema,
  scale: scaleSchema,
  x: focusSchema,
  y: focusSchema,
  motion: motionSchema,
});

export const layerItemSchema = z.discriminatedUnion("kind", [captionsItemSchema, zoomItemSchema]);

export const layerTrackSchema = z.object({
  id: idSchema,
  kind: z.literal("layer"),
  name: z.string().trim().min(1).max(60),
  items: z.array(layerItemSchema).max(MAX_ITEMS_PER_TRACK).readonly(),
});

/** An item to add: the id is made when it is left out, and the settings have defaults. */
const newItemSchema = z.discriminatedUnion("kind", [
  z.object({
    id: idSchema.optional(),
    kind: z.literal("captions"),
    preset: captionStyleSchema.default("pop"),
    position: positionSchema.default(DEFAULT_CAPTION_POSITION),
    words: captionWordsSchema,
  }),
  z.object({
    id: idSchema.optional(),
    kind: z.literal("zoom"),
    sourceId: idSchema,
    start: secondsSchema,
    end: secondsSchema,
    scale: scaleSchema.default(DEFAULT_ZOOM_SCALE),
    x: focusSchema.default(DEFAULT_ZOOM_FOCUS.x),
    y: focusSchema.default(DEFAULT_ZOOM_FOCUS.y),
    motion: motionSchema.default("punch"),
  }),
]);

/** The settings `update_item` can change. Each applies only to the kinds that have it. */
const itemChangesSchema = z.object({
  preset: captionStyleSchema.optional(),
  position: positionSchema.optional(),
  words: captionWordsSchema.optional(),
  sourceId: idSchema.optional(),
  start: secondsSchema.optional(),
  end: secondsSchema.optional(),
  scale: scaleSchema.optional(),
  x: focusSchema.optional(),
  y: focusSchema.optional(),
  motion: motionSchema.optional(),
});

/** The edits to layers that `edit_timeline` takes beside the edits to the cut. */
export const layerEditSchemas = [
  z.object({
    op: z.literal("add_item"),
    item: newItemSchema,
    trackId: idSchema.optional(),
    trackName: z.string().trim().min(1).max(60).optional(),
  }),
  z.object({ op: z.literal("update_item"), id: idSchema, changes: itemChangesSchema }),
  z.object({
    op: z.literal("remove_items"),
    ids: z.array(idSchema).min(1).max(MAX_ITEMS_PER_TRACK),
  }),
  z.object({ op: z.literal("set_track"), track: layerTrackSchema.omit({ kind: true }) }),
  z.object({ op: z.literal("remove_track"), trackId: idSchema }),
  z.object({ op: z.literal("move_track"), trackId: idSchema, to: z.number().int().nonnegative() }),
  z.object({
    op: z.literal("set_caption_text"),
    itemId: idSchema.optional(),
    sourceId: idSchema,
    start: secondsSchema,
    end: secondsSchema,
    text: z.string().max(400),
  }),
] as const;

export type LayerEdit = z.infer<(typeof layerEditSchemas)[number]>;

const LAYER_OPS = new Set<string>(layerEditSchemas.map((schema) => schema.shape.op.value));

export function isLayerEdit(edit: { readonly op: string }): edit is LayerEdit {
  return LAYER_OPS.has(edit.op);
}

/** Apply one layer edit. Throws TimelineEditError with a sentence a person or an agent can act on. */
export function applyLayerEdit(
  tracks: readonly LayerTrack[],
  edit: LayerEdit,
  durations: ReadonlyMap<string, number>,
): LayerTrack[] {
  switch (edit.op) {
    case "add_item": {
      if (edit.trackId !== undefined && !tracks.some((track) => track.id === edit.trackId)) {
        throw new TimelineEditError(`There is no track called ${edit.trackId}.`);
      }
      const taken = allItems(tracks).map((item) => item.id);
      const id = edit.item.id ?? freshIds(taken, ID_PREFIX[edit.item.kind])[0]!;
      if (taken.includes(id)) {
        throw new TimelineEditError(`An item called ${id} is already on the timeline.`);
      }
      const item = checkItem(durations, { ...edit.item, id });
      return addItems(tracks, [item], {
        trackId: edit.trackId,
        trackName: edit.trackName ?? TRACK_NAMES[item.kind],
      });
    }
    case "update_item": {
      const current = requireItem(tracks, edit.id);
      const merged = layerItemSchema.safeParse({
        ...current,
        ...edit.changes,
        id: current.id,
        kind: current.kind,
      });
      if (!merged.success) {
        throw new TimelineEditError(
          `Those changes do not fit ${edit.id}: ${z.prettifyError(merged.error)}`,
        );
      }
      return replaceItem(tracks, edit.id, checkItem(durations, merged.data));
    }
    case "remove_items": {
      edit.ids.forEach((id) => requireItem(tracks, id));
      return removeItems(tracks, new Set(edit.ids));
    }
    case "set_track": {
      const track: LayerTrack = {
        ...edit.track,
        kind: "layer",
        items: edit.track.items.map((item) => checkItem(durations, item)),
      };
      const others = tracks.filter((item) => item.id !== track.id);
      const seen = new Set(allItems(others).map((item) => item.id));
      for (const item of track.items) {
        if (seen.has(item.id)) {
          throw new TimelineEditError(`An item called ${item.id} is already on another track.`);
        }
        seen.add(item.id);
      }
      const at = tracks.findIndex((item) => item.id === track.id);
      const next =
        at === -1 ? [...tracks, track] : tracks.map((item, index) => (index === at ? track : item));
      if (next.length > MAX_TRACKS) {
        throw new TimelineEditError(`A timeline holds at most ${MAX_TRACKS} layer tracks.`);
      }
      return next.filter((item) => item.items.length > 0);
    }
    case "remove_track": {
      requireTrack(tracks, edit.trackId);
      return tracks.filter((track) => track.id !== edit.trackId);
    }
    case "move_track": {
      const track = requireTrack(tracks, edit.trackId);
      const rest = tracks.filter((item) => item !== track);
      const to = Math.min(edit.to, rest.length);
      return [...rest.slice(0, to), track, ...rest.slice(to)];
    }
    case "set_caption_text": {
      const captions = edit.itemId ? requireItem(tracks, edit.itemId) : captionsItem(tracks);
      if (!captions || captions.kind !== "captions") {
        throw new TimelineEditError(
          edit.itemId
            ? `${edit.itemId} is not a captions item.`
            : "There are no captions yet. Add them with add_captions first.",
        );
      }
      checkRange(edit.start, edit.end);
      const words = replaceCaptionText(
        captions.words,
        edit.sourceId,
        edit.start,
        edit.end,
        edit.text,
      );
      if (!words) {
        throw new TimelineEditError(
          `No caption word of ${edit.sourceId} lies between ${edit.start.toFixed(2)}s and ${edit.end.toFixed(2)}s.`,
        );
      }
      return replaceItem(tracks, captions.id, { ...captions, words });
    }
  }
}

/** Check an item's sources and spans, and keep a zoom inside its source. */
function checkItem(durations: ReadonlyMap<string, number>, item: LayerItem): LayerItem {
  if (item.kind === "captions") {
    item.words.forEach((word) => checkSource(durations, word.sourceId));
    return item;
  }
  const duration = checkSource(durations, item.sourceId);
  checkRange(item.start, item.end);
  if (item.start >= duration) {
    throw new TimelineEditError(
      `${item.sourceId} is ${duration.toFixed(2)} seconds long, so a zoom at ${item.start.toFixed(2)} is past its end.`,
    );
  }
  return { ...item, end: Math.min(item.end, duration) };
}

function requireItem(tracks: readonly LayerTrack[], id: string): LayerItem {
  const item = allItems(tracks).find((candidate) => candidate.id === id);
  if (!item) {
    throw new TimelineEditError(`There is no item called ${id}. get_timeline lists them.`);
  }
  return item;
}

function requireTrack(tracks: readonly LayerTrack[], id: string): LayerTrack {
  const track = tracks.find((candidate) => candidate.id === id);
  if (!track) {
    throw new TimelineEditError(`There is no track called ${id}. get_timeline lists them.`);
  }
  return track;
}

function checkSource(durations: ReadonlyMap<string, number>, sourceId: string): number {
  const duration = durations.get(sourceId);
  if (duration === undefined) {
    throw new TimelineEditError(`There is no source video called ${sourceId}.`);
  }
  return duration;
}

function checkRange(start: number, end: number): void {
  if (!(end > start)) {
    throw new TimelineEditError("The end time has to be after the start time.");
  }
}
