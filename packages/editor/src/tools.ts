// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  PACING,
  type Pacing,
  labelSpeech,
  planStoryCut,
  quietSpans,
  widenRetakes,
  type RetakeCut,
  type SpeechToken,
  type StoryClip,
  type StoryPlan,
  type Transcript,
} from "@invook/core";
import {
  CAPTION_POSITIONS,
  DEFAULT_ZOOM_SCALE,
  TEMPLATES,
  TEMPLATE_NAMES,
  TimelineEditError,
  applyTemplate,
  applyTimelineEdits,
  captionStyleSchema,
  captionWordsFrom,
  captionsItem,
  layerTracks,
  outputToSource,
  placeClips,
  planZooms,
  timelineDuration,
  timelineEditSchema,
  videoClips,
  zoomItems,
  type LayerItem,
  type PlayedSpan,
  type TemplateName,
  type Timeline,
} from "@invook/schema";
import { z } from "zod";
import {
  MAX_WORD_DETAIL_SECONDS,
  clock,
  fixed,
  phraseLines,
  spokenText,
  tokensBetween,
  wordLines,
} from "./transcript-view.js";
import type { EditorWorkspace, QuietSpan, RenderedCut, SourceVideo } from "./workspace.js";

const MAX_LISTED_CLIPS = 60;
const MAX_LISTED_ITEMS = 30;
const MAX_LISTED_SPANS = 80;
const MAX_CLIP_TEXT = 180;
/** Without word times, pauses at least this long come out of the rough cut. */
const SILENCE_CUT_SECONDS = 0.25;
/** Without word times, this much of each pause stays on each side so speech is not clipped. */
const SILENCE_PAD_SECONDS = 0.03;

export type ToolImage = { readonly label: string; readonly jpeg: Uint8Array };

/** What a tool hands back: text for the agent, and frames or a render when it made them. */
export type ToolResult = {
  readonly text: string;
  readonly images?: readonly ToolImage[];
  readonly render?: RenderedCut;
  readonly draft?: {
    clips: ReturnType<typeof placeBlocks>;
    pauses: number;
    fillers: number;
    retakes: number;
  };
  /** The tool refused or failed. The text says why. */
  readonly isError?: boolean;
};

/**
 * One editing tool, independent of how an agent reaches it. The MCP servers,
 * the CLI and the built-in agent all wrap this same list.
 */
export type EditingTool = {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly input: z.ZodObject;
  readonly readOnly: boolean;
  /** Validates the input, runs the tool, and turns a refusal into an error result. */
  run(workspace: EditorWorkspace, input: unknown): Promise<ToolResult>;
};

function defineTool<S extends z.ZodObject>(definition: {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly input: S;
  readonly readOnly: boolean;
  readonly run: (workspace: EditorWorkspace, input: z.output<S>) => Promise<ToolResult>;
}): EditingTool {
  return {
    name: definition.name,
    title: definition.title,
    description: definition.description,
    input: definition.input,
    readOnly: definition.readOnly,
    async run(workspace, raw) {
      const parsed = definition.input.safeParse(raw ?? {});
      if (!parsed.success) {
        return { text: `Refused: ${z.prettifyError(parsed.error)}`, isError: true };
      }
      try {
        return await definition.run(workspace, parsed.data);
      } catch (error) {
        return { text: refusal(error), isError: true };
      }
    },
  };
}

const text = (value: string): ToolResult => ({ text: value });

function source(workspace: EditorWorkspace, sourceId: string): SourceVideo {
  const found = workspace.sources().find((item) => item.id === sourceId);
  if (!found) {
    const ids =
      workspace
        .sources()
        .map((item) => item.id)
        .join(", ") || "none yet";
    throw new TimelineEditError(`There is no source called ${sourceId}. Sources: ${ids}.`);
  }
  return found;
}

async function tokensFor(workspace: EditorWorkspace, sourceId: string): Promise<SpeechToken[]> {
  return labelSpeech(await workspace.transcript(sourceId));
}

async function save(workspace: EditorWorkspace, next: Timeline, before: Timeline): Promise<string> {
  await workspace.saveTimeline(next);
  return `Saved revision ${next.revision}. The cut is ${clock(timelineDuration(next))} long (was ${clock(timelineDuration(before))}), in ${placeClips(next).length} clips.`;
}

const sourceId = z.string().min(1).max(32).describe("Source id from list_sources, such as s1.");

/** Sources that play in the cut, in the order they first play. */
function sourcesOnTimeline(workspace: EditorWorkspace): SourceVideo[] {
  if (workspace.sources().length === 0) {
    return [];
  }
  const order: SourceVideo[] = [];
  for (const clip of placeClips(workspace.timeline())) {
    if (!order.some((video) => video.id === clip.sourceId)) {
      order.push(source(workspace, clip.sourceId));
    }
  }
  return order;
}

/**
 * Every source: those on the timeline in the order they first play, then any
 * the cut leaves out, in the order they were added.
 */
function everySource(workspace: EditorWorkspace): SourceVideo[] {
  const playing = sourcesOnTimeline(workspace);
  return [
    ...playing,
    ...workspace.sources().filter((video) => !playing.some((item) => item.id === video.id)),
  ];
}

/** The cut's clips as they play, for placing layers. */
function playedSpans(timeline: Timeline): PlayedSpan[] {
  return placeClips(timeline).map((clip) => ({
    sourceId: clip.sourceId,
    in: clip.in,
    out: clip.out,
    outputStart: clip.outputStart,
    speed: clip.speed,
  }));
}

/** One line per layer track, bottom to top, naming each item by its id. */
function layerLines(timeline: Timeline): string[] {
  const tracks = layerTracks(timeline);
  if (tracks.length === 0) {
    return [];
  }
  return [
    "Layer tracks, bottom to top (source times; change items by id with edit_timeline):",
    ...tracks.map((track) => {
      const items = track.items.slice(0, MAX_LISTED_ITEMS).map(describeItem);
      const more =
        track.items.length > MAX_LISTED_ITEMS
          ? `; … and ${track.items.length - MAX_LISTED_ITEMS} more`
          : "";
      return `${track.id} "${track.name}": ${items.join("; ")}${more}.`;
    }),
  ];
}

function describeItem(item: LayerItem): string {
  switch (item.kind) {
    case "captions":
      return `${item.id} captions, ${item.preset} preset, centred ${Math.round(item.position * 100)}% down the picture, ${item.words.length} words`;
    case "zoom":
      return `${item.id} zoom ${item.sourceId} ${fixed(item.start)}-${fixed(item.end)} ${item.scale}x ${item.motion}`;
    case "text":
      return `${item.id} text "${item.text}" ${item.preset} ${item.sourceId} ${fixed(item.start)}-${fixed(item.end)} at ${fixed(item.x)},${fixed(item.y)} size ${item.scale}`;
    case "motion": {
      const values = item.params.map((param) => `${param.key}=${JSON.stringify(param.value)}`);
      return `${item.id} motion "${item.name}" ${item.sourceId} ${fixed(item.start)}-${fixed(item.end)}${values.length > 0 ? ` settings ${values.join(" ")}` : ""}`;
    }
    case "image":
      return `${item.id} image "${item.name}" (asset ${item.assetId}) ${item.sourceId} ${fixed(item.start)}-${fixed(item.end)} ${item.layout === "top" ? "50/50 on top" : item.layout === "box" ? `box at ${fixed(item.x)},${fixed(item.y)} width ${item.scale}` : "full"}`;
    case "audio":
      return `${item.id} audio "${item.name}" (asset ${item.assetId}) from output ${fixed(item.at)} for ${fixed(item.length)}s, ${fixed(item.from)}s into the file, volume ${item.volume}`;
  }
}

const LAYERS_NOT_RENDERED =
  "Layers (captions, zooms, text, motion, pictures and added audio) are not in server renders yet. The person exports them from the editor, which draws and mixes them on their device.";

type Draft = {
  readonly video: SourceVideo;
  /** The spans kept, in source order. */
  readonly kept: readonly { start: number; end: number }[];
  readonly removed: Removal[];
  readonly method: string;
  /** Whether this source's clips are replaced. False leaves them as they were. */
  readonly replace: boolean;
};

/** Clips that take the place of some sources' clips on the timeline, as one block. */
type Block = { readonly sourceIds: readonly string[]; readonly clips: readonly StoryClip[] };

type Heard = {
  readonly video: SourceVideo;
  readonly transcript: Transcript | null;
};

async function hear(workspace: EditorWorkspace, video: SourceVideo): Promise<Heard> {
  if (!workspace.canTranscribe() || !video.hasAudio) return { video, transcript: null };
  return { video, transcript: await workspace.transcript(video.id) };
}

function speaks(heard: Heard): heard is Heard & { readonly transcript: Transcript } {
  return heard.transcript !== null && labelSpeech(heard.transcript).length > 0;
}

/**
 * The automatic cut of some sources. Sources with words are cut tight from
 * them and, with a language model, read together as one story: retakes across
 * every take come out and the pieces play in the order that makes the most
 * sense. They play as one block. Each source without words is cut from its
 * sound level and stays in its place.
 */
async function roughCutOf(
  workspace: EditorWorkspace,
  videos: readonly SourceVideo[],
  options: { readonly retakes: boolean; readonly reorder: boolean; readonly pacing: Pacing },
): Promise<{ drafts: Draft[]; blocks: Block[]; story: string[] }> {
  // Each source is transcribed or measured at the same time.
  const heard = await Promise.all(videos.map((video) => hear(workspace, video)));
  // Takes in the order they play now, and in the order they were added: the
  // recorded order the model is told about.
  const playing = heard.filter(speaks);
  const added = workspace.sources().map((item) => item.id);
  const recorded = [...playing].sort(
    (left, right) => added.indexOf(left.video.id) - added.indexOf(right.video.id),
  );
  const story: string[] = [];
  let plan: StoryPlan | null = null;
  if (playing.length > 0 && (options.retakes || options.reorder) && workspace.canReadStory()) {
    plan = await workspace.story(recorded.map((item) => item.video.id));
  }
  const transcriptOf = new Map(playing.map((item) => [item.video.id, item.transcript]));
  // The model's cuts, widened over words repeated on both sides of a cut.
  const retakesOf = (id: string): readonly RetakeCut[] => {
    const cuts = options.retakes ? (plan?.cuts[id] ?? []) : [];
    const transcript = transcriptOf.get(id);
    return transcript && cuts.length > 0 ? widenRetakes(transcript, cuts) : cuts;
  };
  // Silence from the sound level, so pauses that word times stretch over come out too.
  const quiet = new Map<string, readonly { start: number; end: number }[]>();
  if (workspace.soundLevels) {
    for (const item of playing) {
      const levels = await workspace.soundLevels(item.video.id);
      if (!levels) throw new Error("Missing waveform for " + item.video.id);
      quiet.set(item.video.id, quietSpans(levels.values, levels.perSecond));
    }
  }
  // With the model's order, pieces play in it; without one, the takes keep the
  // order they play in now, which the person or an agent may have set.
  const ordered = options.reorder && plan !== null && plan.order.length > 0;
  const cut = planStoryCut(
    (ordered ? recorded : playing).map((item) => ({
      id: item.video.id,
      transcript: item.transcript,
      durationSeconds: item.video.durationSeconds,
      retakes: retakesOf(item.video.id),
      pacing: options.pacing,
      ...(quiet.has(item.video.id) ? { quiet: quiet.get(item.video.id)! } : {}),
    })),
    ordered ? plan!.order : [],
  );
  if (plan) {
    if (plan.summary) {
      story.push(`What it says: ${plan.summary}`);
    }
    story.push(
      ...(cut.reordered
        ? [
            `Order: ${plan.changes || "Moved pieces so the story reads in order."}`,
            "The clips now play out of recorded order; get_timeline lists them.",
          ]
        : ["Order: the recorded order."]),
    );
  }
  const drafts: Draft[] = [];
  const blocks: Block[] = [];
  const told: string[] = [];
  for (const item of heard) {
    const { video } = item;
    if (speaks(item)) {
      const retakes = retakesOf(video.id);
      const kept = cut.kept[video.id] ?? [];
      const note =
        !plan || !options.retakes
          ? ""
          : retakes.length > 0
            ? ", without retakes"
            : ", no retakes found";
      drafts.push({
        video,
        kept,
        removed: removedSpans(kept, video.durationSeconds, labelSpeech(item.transcript, retakes)),
        method: `from word times${note}`,
        // A take the model dropped as a whole comes off the timeline.
        replace: kept.length > 0 || retakes.length > 0,
      });
      told.push(video.id);
      continue;
    }
    const kept = keepBetweenSilences(
      await workspace.silences(video.id),
      video.durationSeconds,
      options.pacing,
    );
    drafts.push({
      video,
      kept,
      removed: removedSpans(kept, video.durationSeconds, []),
      method: item.transcript
        ? "from the sound level (no speech was found)"
        : "from the sound level (no word times)",
      replace: kept.length > 0,
    });
    blocks.push({
      sourceIds: [video.id],
      clips: kept.map((span) => ({ sourceId: video.id, ...span })),
    });
  }
  const replaced = new Set(drafts.filter((draft) => draft.replace).map((draft) => draft.video.id));
  const storyIds = told.filter((id) => replaced.has(id));
  if (storyIds.length > 0) {
    blocks.unshift({ sourceIds: storyIds, clips: cut.clips });
  }
  return {
    drafts,
    blocks: blocks.filter((block) => block.sourceIds.every((id) => replaced.has(id))),
    story,
  };
}

/**
 * The timeline's clips with each block in the place of the first clip of its
 * sources. Other sources' clips stay where they are.
 */
function placeBlocks(
  timeline: Timeline,
  blocks: readonly Block[],
): { sourceId: string; in: number; out: number; speed?: number | undefined }[] {
  const placed = new Set<Block>();
  const result: { sourceId: string; in: number; out: number; speed?: number | undefined }[] = [];
  // A new cut of a source keeps the speed its first clip had.
  const speeds = new Map<string, number | undefined>();
  for (const clip of videoClips(timeline)) {
    if (!speeds.has(clip.sourceId)) {
      speeds.set(clip.sourceId, clip.speed);
    }
  }
  const put = (block: Block) => {
    placed.add(block);
    result.push(
      ...block.clips.map((clip) => ({
        sourceId: clip.sourceId,
        in: clip.start,
        out: clip.end,
        speed: speeds.get(clip.sourceId),
      })),
    );
  };
  for (const clip of videoClips(timeline)) {
    const block = blocks.find((item) => item.sourceIds.includes(clip.sourceId));
    if (!block) {
      result.push({ sourceId: clip.sourceId, in: clip.in, out: clip.out, speed: clip.speed });
    } else if (!placed.has(block)) {
      put(block);
    }
  }
  for (const block of blocks) {
    if (!placed.has(block)) {
      put(block);
    }
  }
  return result;
}

export const editingTools: readonly EditingTool[] = [
  defineTool({
    name: "list_sources",
    title: "List source videos",
    description:
      "List the project's videos (id, file name, length, picture size, sound), whether word times are available, and the current length of the cut. Start here.",
    input: z.object({}),
    readOnly: true,
    run: async (workspace) => {
      const sources = workspace.sources();
      if (sources.length === 0) {
        return text(`No video is in this project yet. ${workspace.noSourcesHint()}`);
      }
      const lines = sources.map(
        (item) =>
          `${item.id}: ${item.filename}, ${clock(item.durationSeconds)} (${fixed(item.durationSeconds)}s), ` +
          `${item.width ?? "?"}x${item.height ?? "?"}, ${item.hasAudio ? "with sound" : "no sound"}`,
      );
      const timeline = workspace.timeline();
      return text(
        [
          ...lines,
          workspace.canTranscribe()
            ? "Word times: available through get_transcript."
            : "Word times: not configured. Use find_silences for pauses and look or contact_sheet for the picture.",
          workspace.canReadStory()
            ? "Story: rough_cut reads every transcript with the server's language model, drops retakes across takes and puts the pieces in the order that makes the most sense."
            : "Story: no language model on the server; read the transcripts for lines said twice and for the order.",
          `Timeline revision ${timeline.revision}: ${clock(timelineDuration(timeline))} long, ${placeClips(timeline).length} clips.`,
        ].join("\n"),
      );
    },
  }),

  defineTool({
    name: "get_transcript",
    title: "Read the transcript",
    description:
      "Read what is said in one source video, with source times in seconds. " +
      "detail=phrases gives one line per run of speech with pauses between them; filler the rough cut would drop is in {braces}. " +
      `detail=words gives start-end times per word (filler marked *) for at most ${MAX_WORD_DETAIL_SECONDS} seconds; use it to find exact cut points.`,
    input: z.object({
      sourceId,
      from: z.number().nonnegative().optional().describe("Source time to start at, seconds."),
      to: z.number().positive().optional().describe("Source time to stop at, seconds."),
      detail: z.enum(["phrases", "words"]).default("phrases"),
    }),
    readOnly: true,
    run: async (workspace, input) => {
      const video = source(workspace, input.sourceId);
      if (!workspace.canTranscribe()) {
        return text(
          "Word times are not available here. Use find_silences to find pauses, and look or contact_sheet to see the picture.",
        );
      }
      const from = input.from ?? 0;
      const to = input.to ?? video.durationSeconds;
      if (input.detail === "words" && to - from > MAX_WORD_DETAIL_SECONDS) {
        return text(
          `Word detail covers at most ${MAX_WORD_DETAIL_SECONDS} seconds. Ask for a narrower from/to range.`,
        );
      }
      const tokens = tokensBetween(await tokensFor(workspace, video.id), from, to);
      if (tokens.length === 0) {
        return text(
          `No speech was found in ${video.id} between ${fixed(from)}s and ${fixed(to)}s.`,
        );
      }
      const lines = input.detail === "words" ? wordLines(tokens) : phraseLines(tokens);
      return text([`${video.id} (${video.filename}), source seconds:`, ...lines].join("\n"));
    },
  }),

  defineTool({
    name: "find_silences",
    title: "Find pauses",
    description:
      "Find pauses in one source from the sound level alone (no speech service needed): spans quieter than speech for at least minSeconds. Source seconds.",
    input: z.object({
      sourceId,
      minSeconds: z.number().min(0.4).max(10).default(0.4),
    }),
    readOnly: true,
    run: async (workspace, input) => {
      const video = source(workspace, input.sourceId);
      if (!video.hasAudio) {
        return text(`${video.id} has no sound.`);
      }
      const spans = (await workspace.silences(video.id)).filter(
        (span) => span.end - span.start >= input.minSeconds,
      );
      if (spans.length === 0) {
        return text(`No pauses of ${input.minSeconds}s or longer in ${video.id}.`);
      }
      const total = spans.reduce((sum, span) => sum + (span.end - span.start), 0);
      return text(
        [
          `${spans.length} pauses in ${video.id}, ${fixed(total)}s in all (source seconds):`,
          ...listSpans(spans),
        ].join("\n"),
      );
    },
  }),

  defineTool({
    name: "find_scenes",
    title: "Find shot changes",
    description:
      "Find where the picture cuts to a new shot in one source (source seconds). Use it to understand footage with several shots, or to avoid cutting just before a shot change.",
    input: z.object({ sourceId }),
    readOnly: true,
    run: async (workspace, input) => {
      const video = source(workspace, input.sourceId);
      const cuts = await workspace.scenes(video.id);
      return text(
        cuts.length === 0
          ? `${video.id} is one continuous shot.`
          : `${video.id} changes shot at: ${cuts.map((time) => `${fixed(time)}s`).join(", ")}.`,
      );
    },
  }),

  defineTool({
    name: "contact_sheet",
    title: "Watch a stretch as one image",
    description:
      "Watch a stretch of one source as a single image: `count` frames spread evenly from start to end, tiled 4 per row, left to right then down. Good for seeing what happens over time; use look for exact frames.",
    input: z.object({
      sourceId,
      start: z.number().nonnegative(),
      end: z.number().positive(),
      count: z.number().int().min(4).max(16).default(12),
    }),
    readOnly: true,
    run: async (workspace, input) => {
      const video = source(workspace, input.sourceId);
      const sheet = await workspace.contactSheet(video.id, input.start, input.end, input.count);
      const label = `${video.id} from ${fixed(input.start)}s to ${fixed(Math.min(input.end, video.durationSeconds))}s. Tile times in order: ${sheet.times.map((time) => `${fixed(time)}s`).join(", ")}.`;
      return { text: label, images: [{ label, jpeg: sheet.jpeg }] };
    },
  }),

  defineTool({
    name: "rough_cut",
    title: "Make a rough cut",
    description:
      "Make a speech cut. Choose natural, balanced or tight pacing. Preserve sentence pauses, check the waveform, and drop isolated fillers. " +
      "When the server has a language model (list_sources says so) it reads every transcript together, as an editor: it drops retakes (lines said again, in the same take or another one, keeping the best delivery), false starts and stumbles, and puts the pieces in the order that makes the most sense, such as a hook said late moved to the front or takes recorded out of order. It keeps the recorded order unless there is a clear reason. " +
      "Set retakes=false to keep every take, or reorder=false to keep the recorded order. " +
      "Without word times it uses the same pacing to trim pauses detected in the audio. " +
      "Give sourceId to cut one source; leave it out to cut every source at once, including any the cut left out, so a take dropped as a retake is read again. " +
      "With apply=true it replaces those sources' clips on the timeline in one revision. It lists every removed span with what it held, so you can restore any that should stay. Read the cut back afterwards with get_timeline: the model can miss a retake, take one too many, or move something that should stay.",
    input: z.object({
      sourceId: sourceId.optional(),
      apply: z.boolean().default(true),
      pacing: z.enum(["natural", "balanced", "tight"]).default("balanced"),
      retakes: z.boolean().default(true),
      reorder: z.boolean().default(true),
    }),
    readOnly: false,
    run: async (workspace, input) => {
      const videos = input.sourceId ? [source(workspace, input.sourceId)] : everySource(workspace);
      if (videos.length === 0) {
        return text(`There is no video to cut. ${workspace.noSourcesHint()}`);
      }
      const { drafts, blocks, story } = await roughCutOf(workspace, videos, input);
      const lines: string[] = [];
      for (const { video, kept, removed, method } of drafts) {
        const total = kept.reduce((sum, span) => sum + (span.end - span.start), 0);
        lines.push(
          `Draft for ${video.id} ${method}: keeps ${kept.length} spans, ${clock(total)} of ${clock(video.durationSeconds)}. Removed (source seconds):`,
        );
        lines.push(
          ...removed
            .slice(0, MAX_LISTED_SPANS)
            .map(
              (span) =>
                `${fixed(span.start)}-${fixed(span.end)} (${fixed(span.end - span.start)}s) ${span.reason}`,
            ),
        );
        if (removed.length > MAX_LISTED_SPANS) {
          lines.push(`… and ${removed.length - MAX_LISTED_SPANS} more.`);
        }
      }
      lines.push(...story);
      const clips = blocks.flatMap((block) => block.clips);
      if (!clips.length)
        throw new Error("No speech remains to build a cut. Check the source or transcript.");
      const removals = drafts.filter((d) => d.replace).flatMap((d) => d.removed);
      const draft = {
        clips: placeBlocks(workspace.timeline(), blocks),
        pauses: removals.filter((r) => r.reason === "pause" || r.reason.startsWith("silence"))
          .length,
        fillers: removals.filter((r) => r.reason.startsWith("filler:")).length,
        retakes: removals.filter((r) => r.reason.startsWith("retake:")).length,
      };
      if (!input.apply) return { text: [...lines, "Not applied."].join("\n"), draft };
      const skipped = drafts.filter((draft) => !draft.replace);
      if (skipped.length > 0) {
        lines.push(
          `Nothing to keep in ${skipped.map((draft) => draft.video.id).join(", ")}, so those stay as they were.`,
        );
      }
      const before = workspace.timeline();
      const next = applyTimelineEdits(
        before,
        [{ op: "set_clips", clips: draft.clips }],
        workspace.sources(),
      );
      return text([...lines, await save(workspace, next, before)].join("\n"));
    },
  }),

  defineTool({
    name: "edit_timeline",
    title: "Edit the cut",
    description:
      "Change the cut. Edits apply in order and save as one revision. " +
      "keep_source_spans replaces one source's clips with these source spans. " +
      "remove_source_range / restore_source_range take out or put back a span of one source wherever it plays. " +
      "remove_output_range cuts a span of the current cut, in output time (what the user sees in the player). " +
      "set_clips replaces the whole cut with clips in the given order (use it to reorder or combine sources); a clip's speed is optional. " +
      "set_speed plays every clip at a speed from 0.5 to 3 (1.25 or 1.5 tightens a talk), or with sourceId and a start and end, only what the cut plays of that source span; the sound keeps its pitch, and layers follow. " +
      "Layer tracks sit over the cut in layer order and hold items, pinned to source time so they follow their words through every cut (get_timeline lists them by id). " +
      "add_item adds an item: kind=captions (preset pop, clean or highlight; position 0.1 top to 0.9 bottom; words) or kind=zoom (a punch-in, or motion=push to ease in, over a source span; scale 1.02-2 around focus x,y from 0 to 1, default 0.5,0.4) " +
      "or kind=text (text over a source span, so it follows the words it belongs to; preset headline = big word pop, label = a pill that slides up, lower-third = a name bar wiped in from the left, typewriter = typed a letter at a time; x,y place it from 0 to 1, the centre or for lower-third the left edge, defaulting to the preset's place; scale 0.5-2). " +
      "or kind=motion (motion graphics written as code over a source span: name, code, params) " +
      "or kind=image (a picture uploaded to the project, by assetId, over a source span; layout top = a 50/50 with the picture in the top half and the speaker moved into the bottom half, full = over the whole picture, box = a card centred at x,y with width scale 0.2-1) " +
      "or kind=audio (music or a voiceover uploaded to the project, by assetId; unlike the others it is pinned to output time: at = output seconds where it starts, from = seconds into the file, length = seconds it plays, volume 0-1, default 0.3 under a voice). " +
      "Motion code is a plain script that defines function draw(ctx, frame) and draws one frame on a 2D canvas (ctx), transparent where nothing is drawn. " +
      "frame has t (seconds on screen so far), duration, progress (t/duration, 0-1), width and height in pixels, and params (the settings' values by key). " +
      "Draw from frame alone so the same t always draws the same frame: no timers, no network, no DOM; Math.random is seeded per frame. Size everything from width and height. " +
      "params lists the settings a person can change in the editor: {key, label, type: text|number|color, value}, numbers also with min, max and step. Only declared settings can be edited, so declare each element's text, colour and timing you want editable. " +
      "It goes on trackId, or a track named trackName, or the kind's own track. " +
      "update_item changes an item's settings by id (for motion, changes.values sets params by key); remove_items removes items by id; move_track sets a track's place in the layer order (0 is the bottom); remove_track removes a track and its items; set_track replaces a whole track. " +
      "set_caption_text replaces the caption words said in a source span (fix a misheard word; empty text hides them). Zooms move the picture under every layer; when zooms overlap, the one that starts last applies. " +
      "Times are seconds. Do not cut inside a word: use word times from get_transcript and leave about 0.02s before a word and 0.04s after one; the sound crossfades 25 ms either side of every join.",
    input: z.object({
      edits: z.array(timelineEditSchema).min(1).max(50),
    }),
    readOnly: false,
    run: async (workspace, input) => {
      const before = workspace.timeline();
      const next = applyTimelineEdits(before, input.edits, workspace.sources());
      return text(await save(workspace, next, before));
    },
  }),

  defineTool({
    name: "get_timeline",
    title: "Read the cut back",
    description:
      "Read the cut back: each clip with its output time, the source span it plays, and the words spoken in it when word times exist. " +
      "Use it after edits to check that sentences still read naturally across every join.",
    input: z.object({
      includeText: z.boolean().default(true),
    }),
    readOnly: true,
    run: async (workspace, input) => {
      const timeline = workspace.timeline();
      const placed = placeClips(timeline);
      const withText = input.includeText && workspace.canTranscribe();
      const lines: string[] = [
        `Revision ${timeline.revision}, ${clock(timelineDuration(timeline))} long, ${placed.length} clips. Output time <- source span:`,
      ];
      for (const [index, clip] of placed.slice(0, MAX_LISTED_CLIPS).entries()) {
        let said = "";
        if (withText) {
          const tokens = await tokensFor(workspace, clip.sourceId).catch(() => []);
          const words = spokenText(tokens, clip.in, clip.out);
          said = words
            ? ` "${words.length > MAX_CLIP_TEXT ? `${words.slice(0, MAX_CLIP_TEXT)}…` : words}"`
            : " (no speech)";
        }
        lines.push(
          `#${index + 1} ${clock(clip.outputStart)}-${clock(clip.outputEnd)} <- ${clip.sourceId} ${fixed(clip.in)}-${fixed(clip.out)}${clip.speed ? ` at ${clip.speed}x` : ""}${said}`,
        );
      }
      if (placed.length > MAX_LISTED_CLIPS) {
        lines.push(`… and ${placed.length - MAX_LISTED_CLIPS} more clips.`);
      }
      lines.push(...layerLines(timeline));
      return text(lines.join("\n"));
    },
  }),

  defineTool({
    name: "look",
    title: "Look at frames",
    description:
      "See still frames, to check framing, what is on screen, or a spot the user pointed at. " +
      "at=output reads a time in the current cut; at=source reads a time in one source video (give sourceId). At most 4 frames per call.",
    input: z.object({
      frames: z
        .array(
          z.object({
            at: z.enum(["output", "source"]),
            time: z.number().nonnegative(),
            sourceId: z.string().max(32).optional(),
          }),
        )
        .min(1)
        .max(4),
    }),
    readOnly: true,
    run: async (workspace, input) => {
      const timeline = workspace.timeline();
      const images: ToolImage[] = [];
      const notes: string[] = [];
      for (const request of input.frames) {
        const target =
          request.at === "output"
            ? outputToSource(timeline, request.time)
            : request.sourceId
              ? { sourceId: request.sourceId, sourceTime: request.time }
              : null;
        const label =
          request.at === "output"
            ? `cut ${clock(request.time)}${target ? ` (${target.sourceId} ${fixed(target.sourceTime)}s)` : ""}`
            : `${request.sourceId ?? "?"} ${fixed(request.time)}s`;
        if (!target) {
          notes.push(
            `${label}: ${
              request.at === "output"
                ? `the cut is only ${clock(timelineDuration(timeline))} long.`
                : "give sourceId when at=source."
            }`,
          );
          continue;
        }
        try {
          images.push({ label, jpeg: await workspace.frame(target.sourceId, target.sourceTime) });
          notes.push(label);
        } catch (error) {
          notes.push(`${label}: ${error instanceof Error ? error.message : "no frame."}`);
        }
      }
      return {
        text: `Frames, in order: ${notes.join("; ")}`,
        images,
        ...(images.length === 0 ? { isError: true } : {}),
      };
    },
  }),

  defineTool({
    name: "add_captions",
    title: "Add captions",
    description:
      "Caption the cut word by word from the transcript, replacing any captions there were. " +
      "style: pop (a few big words at a time, the word being said in colour), clean (a sentence on a dark band, words light up as they are said) or highlight (a coloured box moves under the word being said). " +
      "position: top, middle or bottom of the picture. Captions follow the words through later cuts. " +
      "Fix a word afterwards with edit_timeline set_caption_text. " +
      LAYERS_NOT_RENDERED,
    input: z.object({
      style: captionStyleSchema.default("pop"),
      position: z.enum(["top", "middle", "bottom"]).default("bottom"),
    }),
    readOnly: false,
    run: async (workspace, input) => {
      if (!workspace.canTranscribe()) {
        return text(
          "Captions need word times, and no speech service is set on the server (DEEPGRAM_API_KEY or OPENAI_API_KEY).",
        );
      }
      const videos = sourcesOnTimeline(workspace).filter((video) => video.hasAudio);
      if (videos.length === 0) {
        return text(`There is no video with sound to caption. ${workspace.noSourcesHint()}`);
      }
      const transcripts = await Promise.all(
        videos.map(async (video) => ({
          id: video.id,
          words: await tokensFor(workspace, video.id),
        })),
      );
      const words = captionWordsFrom(transcripts);
      if (words.length === 0) {
        return text("No speech was found to caption.");
      }
      const before = workspace.timeline();
      const existing = captionsItem(layerTracks(before));
      const settings = { preset: input.style, position: CAPTION_POSITIONS[input.position], words };
      const next = applyTimelineEdits(
        before,
        [
          existing
            ? { op: "update_item", id: existing.id, changes: settings }
            : { op: "add_item", item: { kind: "captions", ...settings } },
        ],
        workspace.sources(),
      );
      return text(
        `Captioned ${words.length} words in ${input.style} style at the ${input.position}. ${await save(workspace, next, before)}`,
      );
    },
  }),

  defineTool({
    name: "auto_zoom",
    title: "Zoom on the beat",
    description:
      "Add punch-in zooms that alternate with the full frame from one clip to the next, so a rough cut's jump cuts read as deliberate. " +
      "Clips longer than 7 seconds get a new beat at a sentence end, and every third zoom eases in (a push). Replaces any zooms there were; remove=true removes them all. " +
      "Change one afterwards with edit_timeline update_item, add_item or remove_items. " +
      LAYERS_NOT_RENDERED,
    input: z.object({
      scale: z.number().min(1.05).max(1.6).default(DEFAULT_ZOOM_SCALE),
      remove: z.boolean().default(false),
    }),
    readOnly: false,
    run: async (workspace, input) => {
      const before = workspace.timeline();
      const old = zoomItems(layerTracks(before)).map((zoom) => zoom.id);
      const clear = old.length > 0 ? [{ op: "remove_items" as const, ids: old }] : [];
      if (input.remove) {
        if (old.length === 0) {
          return text("There are no zooms to remove.");
        }
        const next = applyTimelineEdits(before, clear, workspace.sources());
        return text(`Removed every zoom. ${await save(workspace, next, before)}`);
      }
      const spans = playedSpans(before);
      if (spans.length === 0) {
        return text(`There is nothing on the timeline to zoom. ${workspace.noSourcesHint()}`);
      }
      let words = null;
      if (workspace.canTranscribe()) {
        const videos = sourcesOnTimeline(workspace).filter((video) => video.hasAudio);
        const transcripts = await Promise.all(
          videos.map(async (video) => ({
            id: video.id,
            words: await tokensFor(workspace, video.id).catch(() => []),
          })),
        );
        words = captionWordsFrom(transcripts);
      }
      const zooms = planZooms(spans, words, input.scale);
      if (zooms.length === 0) {
        return text(
          "Auto zoom changes the framing from one clip to the next, and this cut is one short clip. Add a zoom with edit_timeline add_item instead.",
        );
      }
      const next = applyTimelineEdits(
        before,
        [...clear, ...zooms.map((zoom) => ({ op: "add_item" as const, item: zoom }))],
        workspace.sources(),
      );
      return text(
        `Added ${zooms.length} zooms at ${input.scale}x. ${await save(workspace, next, before)}`,
      );
    },
  }),

  defineTool({
    name: "apply_template",
    title: "Apply a template",
    description:
      "Lay out a finished look in one go, replacing every layer there was: " +
      TEMPLATE_NAMES.map((name) => `${name} (${TEMPLATES[name].description})`).join("; ") +
      ". name is the speaker's name for templates with a lower third. " +
      "Everything it makes is ordinary items, so change any of them afterwards with edit_timeline. Make the rough cut first. " +
      LAYERS_NOT_RENDERED,
    input: z.object({
      template: z.enum(TEMPLATE_NAMES as [TemplateName, ...TemplateName[]]),
      name: z.string().trim().max(80).optional(),
    }),
    readOnly: false,
    run: async (workspace, input) => {
      const before = workspace.timeline();
      const spans = playedSpans(before);
      if (spans.length === 0) {
        return text(`There is nothing on the timeline yet. ${workspace.noSourcesHint()}`);
      }
      let words = null;
      if (workspace.canTranscribe()) {
        const videos = sourcesOnTimeline(workspace).filter((video) => video.hasAudio);
        const transcripts = await Promise.all(
          videos.map(async (video) => ({
            id: video.id,
            words: await tokensFor(workspace, video.id).catch(() => []),
          })),
        );
        words = captionWordsFrom(transcripts);
      }
      const tracks = applyTemplate({ template: input.template, spans, words, name: input.name });
      const next = applyTimelineEdits(
        before,
        [
          ...layerTracks(before).map((track) => ({
            op: "remove_track" as const,
            trackId: track.id,
          })),
          ...tracks.map((track) => ({
            op: "set_track" as const,
            track: { id: track.id, name: track.name, items: track.items },
          })),
        ],
        workspace.sources(),
      );
      return text(
        [
          `Applied ${TEMPLATES[input.template].label}${words && words.length > 0 ? "" : " without captions or a hook (no word times)"}.`,
          ...layerLines(next),
          await save(workspace, next, before),
        ].join("\n"),
      );
    },
  }),

  defineTool({
    name: "render",
    title: "Render the cut",
    description:
      "Render the current cut to an mp4 and return where the user can watch and download it. Call it once, after the edits for this request are done. " +
      "size caps the short side of the picture: 1080p (the default, fast), 720p, or source to keep the original size, which is much slower for 4K phone video. " +
      LAYERS_NOT_RENDERED,
    input: z.object({
      size: z.enum(["720p", "1080p", "source"]).default("1080p"),
    }),
    readOnly: false,
    run: async (workspace, input) => {
      const cut = await workspace.render({ size: input.size });
      const layered = layerLines(workspace.timeline()).length > 0;
      return {
        text: `Rendered revision ${cut.revision}: ${clock(cut.durationSeconds)} long, ${cut.filename}. Watch and download it here: ${cut.url}${layered ? ` ${LAYERS_NOT_RENDERED}` : ""}`,
        render: cut,
      };
    },
  }),
];

export function editingTool(name: string): EditingTool | undefined {
  return editingTools.find((item) => item.name === name);
}

type Removal = { start: number; end: number; reason: string };

/** Keep everything except pauses long enough to cut, leaving a little air on each side. */
export function keepBetweenSilences(
  quiet: readonly QuietSpan[],
  durationSeconds: number,
  pacing?: Pacing,
): { start: number; end: number }[] {
  const rhythm = pacing ? PACING[pacing] : null;
  const kept: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const span of quiet) {
    if (span.end - span.start < (rhythm ? rhythm.threshold : SILENCE_CUT_SECONDS)) {
      continue;
    }
    const atStart = span.start <= 0.01;
    const atEnd = span.end >= durationSeconds - 0.01;
    const cutFrom = atStart ? 0 : span.start + (rhythm ? rhythm.tail : SILENCE_PAD_SECONDS);
    const cutTo = atEnd ? durationSeconds : span.end - (rhythm ? rhythm.lead : SILENCE_PAD_SECONDS);
    if (cutTo - cutFrom <= 0.05) {
      continue;
    }
    if (cutFrom > cursor) {
      kept.push({ start: cursor, end: cutFrom });
    }
    cursor = Math.max(cursor, cutTo);
  }
  if (durationSeconds > cursor) {
    kept.push({ start: cursor, end: durationSeconds });
  }
  return kept
    .map((span) => ({ start: round3(span.start), end: round3(span.end) }))
    .filter((span) => span.end - span.start >= 0.05);
}

/** The spans a draft leaves out, each with what was in it. */
export function removedSpans(
  kept: readonly { readonly start: number; readonly end: number }[],
  durationSeconds: number,
  tokens: readonly SpeechToken[],
): Removal[] {
  const gaps: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const span of kept) {
    if (span.start - cursor > 0.01) {
      gaps.push({ start: cursor, end: span.start });
    }
    cursor = Math.max(cursor, span.end);
  }
  if (durationSeconds - cursor > 0.01) {
    gaps.push({ start: cursor, end: durationSeconds });
  }
  return gaps.map((gap) => {
    const words = tokens.filter(
      (token) => token.start >= gap.start - 0.02 && token.end <= gap.end + 0.02,
    );
    if (words.length > 0) {
      const kind = words.some((token) => token.retake)
        ? "retake"
        : words.every((token) => token.filler)
          ? "filler"
          : "words";
      return { ...gap, reason: `${kind}: "${words.map((token) => token.text).join(" ")}"` };
    }
    if (gap.start === 0) {
      return { ...gap, reason: "silence before the first word" };
    }
    if (gap.end === durationSeconds) {
      return { ...gap, reason: "silence after the last word" };
    }
    return { ...gap, reason: "pause" };
  });
}

function listSpans(spans: readonly QuietSpan[]): string[] {
  const lines = spans
    .slice(0, MAX_LISTED_SPANS)
    .map((span) => `${fixed(span.start)}-${fixed(span.end)} (${fixed(span.end - span.start)}s)`);
  if (spans.length > MAX_LISTED_SPANS) {
    lines.push(`… and ${spans.length - MAX_LISTED_SPANS} more.`);
  }
  return lines;
}

function refusal(error: unknown): string {
  if (error instanceof Error) {
    return `Refused: ${error.message}`;
  }
  return "Refused: the tool failed.";
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
