// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import {
  ArrowLeft,
  ArrowRight,
  Captions,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Flag,
  FlagOff,
  EyeOff,
  Focus,
  LoaderCircle,
  Maximize2,
  Minus,
  Pause,
  Pencil,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Scissors,
  Sparkles,
  Trash2,
  TrendingUp,
  Shapes,
  SlidersHorizontal,
  Type,
  Undo2,
  Upload,
  WandSparkles,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  CAPTION_POSITIONS,
  CAPTION_PRESETS,
  CAPTION_STYLES,
  DEFAULT_CAPTION_POSITION,
  DEFAULT_ZOOM_FOCUS,
  DEFAULT_ZOOM_SCALE,
  ID_PREFIX,
  TRACK_NAMES,
  addItems,
  captionWordsFrom,
  captionsItem,
  planZooms,
  removeItems,
  renderPlan,
  replaceCaptionText,
  replaceItem,
  setCaptions,
  setZooms,
  TEXT_PRESETS,
  TEXT_STYLES,
  allItems,
  freshIds,
  textDraft,
  zoomItems,
  zoomsWithIds,
  type CaptionStyle,
  type CaptionsItem,
  type LayerItem,
  type LayerTrack,
  type PlayedSpan,
  type RenderPlan,
  type MotionItem,
  type MotionParam,
  type TextItem,
  type TextStyle,
  type ZoomItem,
} from "@invook/schema/layer-math";
import { MOTION_LIBRARY, type LibraryMotion } from "@invook/schema/motion-library";
import {
  TEMPLATES,
  TEMPLATE_NAMES,
  applyTemplate,
  type TemplateName,
} from "@invook/schema/templates";
import { Button } from "@invook/ui/components/button";
import { cn } from "@invook/ui/lib/utils";
import { LayerOverlay } from "@/components/editor/layer-overlay";
import {
  Timeline,
  clockLabel,
  type LayerRow,
  type Selection,
  type TimelineSource,
} from "@/components/editor/timeline";
import {
  exportCut,
  fetchEditor,
  fetchFilmstrip,
  fetchPeaks,
  roughCut,
  saveEdits,
  type EditorEdit,
  type EditorState,
  type ExportedVideo,
  type Filmstrip,
  type StoryNote,
} from "@/lib/api";
import { fetchBilling } from "@/lib/billing";
import {
  BLOCK_GAP_PX,
  clipsFromCut,
  cutDuration,
  cutFromClips,
  frameSeconds,
  gapLabel,
  isUncut,
  layoutCut,
  moveEdge,
  moveStretch,
  outputToSource,
  placeCut,
  removeSpan,
  restoreGap,
  sameCut,
  sourceToOutput,
  stepFrames,
  stretchPlace,
  stretchesOf,
  type Cut,
  type Span,
} from "@/lib/cut-model";
import type { ExportSize } from "@/lib/export-plan";
import { PreviewEngine } from "@/lib/preview-engine";
import { useSession } from "@/lib/session";
import { createTimeStore, type TimeStore } from "@/lib/time-store";

type Load =
  | { readonly state: "loading" }
  | { readonly state: "failed"; readonly message: string }
  | { readonly state: "ready"; readonly editor: EditorState };

type Cutting =
  | { readonly state: "idle" }
  | { readonly state: "running"; readonly videos: number }
  | { readonly state: "failed"; readonly message: string };

type Save = "saved" | "unsaved" | "saving" | "failed";

type Exporting =
  | { readonly state: "idle" }
  /** Rendering on this device with the GPU; `progress` runs from 0 to 1. */
  | { readonly state: "device"; readonly progress: number }
  /** Rendering on the server, because this browser could not (`reason`). */
  | { readonly state: "server"; readonly reason: string }
  | { readonly state: "done"; readonly video: ExportedVideo; readonly local: boolean }
  /** The cut has layers only this device draws, and this browser could not export (`reason`). */
  | { readonly state: "needs-device"; readonly reason: string }
  | { readonly state: "failed"; readonly message: string };

/** The layer tracks over the cut (ADR 0046). Tracks and items are replaced, never changed in place. */
type Layers = readonly LayerTrack[];
/** One undo step: the cut and its layers together. */
type Snapshot = { readonly cut: Cut; readonly layers: Layers };

const EMPTY_CUT: Cut = { pieces: [], order: [], kept: {} };
const NO_LAYERS: Layers = [];
const STRONGEST_ZOOM = 1.6;
const SOFTEST_ZOOM = 1.05;
const MIN_ZOOM = 2;
const MAX_ZOOM = 400;

/**
 * The talking-head editor, laid out like a phone video editor and always dark.
 * Opening a project cuts every video that has not been cut yet (silence, filler
 * words, pauses), then shows the result on a timeline to fix by hand. Captions
 * and zooms sit on the timeline as layers. The preview plays the cut and its
 * layers from the uploaded files; Export renders it once.
 */
export function EditorPage() {
  const session = useSession();
  const token = session?.token ?? null;
  const projectId = useSearchParams().get("project")?.trim() || null;
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [cutting, setCutting] = useState<Cutting>({ state: "idle" });
  const [cut, setCut] = useState<Cut>(EMPTY_CUT);
  const [committed, setCommitted] = useState<Cut>(EMPTY_CUT);
  const [layers, setLayers] = useState<Layers>(NO_LAYERS);
  const history = useRef<{ past: Snapshot[]; future: Snapshot[] }>({ past: [], future: [] });
  const [, setHistoryVersion] = useState(0);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [showRemoved, setShowRemoved] = useState(true);
  const [zoom, setZoom] = useState(20);
  const [peaks, setPeaks] = useState<Record<string, TimelineSource["peaks"]>>({});
  const [strips, setStrips] = useState<Record<string, Filmstrip>>({});
  const [save, setSave] = useState<Save>("saved");
  const [exporting, setExporting] = useState<Exporting>({ state: "idle" });
  const [notice, setNotice] = useState<string | null>(null);
  /** What the rough cut's language model made of the takes, until dismissed. */
  const [story, setStory] = useState<StoryNote | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [chosenSize, setChosenSize] = useState<ExportSize | null>(null);
  // Plans without 4K export at 1080p at most (ADR 0050).
  const [sizeCapped, setSizeCapped] = useState(false);
  const [captionSheet, setCaptionSheet] = useState(false);
  const [editingText, setEditingText] = useState<
    | { kind: "caption"; itemId: string; start: number; text: string }
    | { kind: "text"; itemId: string; text: string }
    | null
  >(null);
  const [textStyleSheet, setTextStyleSheet] = useState<string | null>(null);
  const [motionSheet, setMotionSheet] = useState(false);
  const [templateSheet, setTemplateSheet] = useState(false);
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  const exportAbort = useRef<AbortController | null>(null);
  const clock = useMemo(() => createTimeStore(), []);
  const engine = useRef<PreviewEngine | null>(null);
  const videoA = useRef<HTMLVideoElement>(null);
  const videoB = useRef<HTMLVideoElement>(null);
  const videos = useMemo(() => [videoA, videoB], []);
  const timelineBox = useRef<HTMLDivElement>(null);
  // What the server holds, the save in flight, and the newest committed cut for handlers.
  const saved = useRef<Cut>(EMPTY_CUT);
  const savedLayers = useRef<Layers>(NO_LAYERS);
  const saving = useRef<Promise<void> | null>(null);
  const committedRef = useRef(committed);
  committedRef.current = committed;
  const layersRef = useRef(layers);
  layersRef.current = layers;

  const editor = load.state === "ready" ? load.editor : null;

  const sources = useMemo<TimelineSource[]>(
    () =>
      (editor?.sources ?? []).map((source) => ({
        id: source.id,
        durationSeconds: source.durationSeconds,
        fps: source.fps,
        filename: source.filename,
        peaks: peaks[source.id] ?? null,
        filmstrip: strips[source.id] ?? null,
        words: source.words,
      })),
    [editor, peaks, strips],
  );

  /** Start over from a server state: the cut it holds, with no undo history. */
  const adopt = useCallback((state: EditorState) => {
    const next = cutFromClips(state.sources, state.clips);
    history.current = { past: [], future: [] };
    setHistoryVersion((version) => version + 1);
    committedRef.current = next;
    setCut(next);
    setCommitted(next);
    saved.current = next;
    const nextLayers: Layers = state.tracks ?? NO_LAYERS;
    layersRef.current = nextLayers;
    setLayers(nextLayers);
    savedLayers.current = nextLayers;
    setSelection(null);
    setLoad({ state: "ready", editor: state });
  }, []);

  const fitZoom = useCallback((state: EditorState, nextCut: Cut, removed: boolean) => {
    const width = (timelineBox.current?.clientWidth ?? 390) * 0.86;
    const seconds = removed
      ? state.sources.reduce((total, source) => total + source.durationSeconds, 0)
      : cutDuration(nextCut);
    // One break between each stretch on the strip, as layoutCut draws them.
    const gaps =
      Math.max(0, layoutCut(nextCut, state.sources, 1, removed).blocks.length - 1) * BLOCK_GAP_PX;
    if (seconds > 0) {
      setZoom(clampZoom((width - gaps) / seconds));
    }
  }, []);

  const runRoughCut = useCallback(
    async (state: EditorState, which: "uncut" | "all") => {
      if (!token || !projectId) {
        return;
      }
      const current = cutFromClips(state.sources, state.clips);
      const targets =
        which === "all"
          ? state.sources
          : state.sources.filter((source) => isUncut(current, source));
      if (targets.length === 0) {
        return;
      }
      engine.current?.pause();
      setCutting({ state: "running", videos: targets.length });
      setStory(null);
      try {
        const notes: StoryNote[] = [];
        if (targets.length === state.sources.length) {
          notes.push(await roughCut(token, projectId));
        } else {
          for (const source of targets) {
            notes.push(await roughCut(token, projectId, source.id));
          }
        }
        setStory([...notes].reverse().find((note) => note.summary || note.failure) ?? null);
        const fresh = await fetchEditor(token, projectId);
        adopt(fresh);
        fitZoom(fresh, cutFromClips(fresh.sources, fresh.clips), true);
        setCutting({ state: "idle" });
      } catch (error) {
        setCutting({ state: "failed", message: message(error) });
      }
    },
    [token, projectId, adopt, fitZoom],
  );

  // Load the project, cut any video that still plays in full, and fetch each
  // video's waveform and thumbnails.
  useEffect(() => {
    if (!token || !projectId) {
      return;
    }
    let cancel = false;
    setLoad({ state: "loading" });
    fetchEditor(token, projectId)
      .then((state) => {
        if (cancel) {
          return;
        }
        adopt(state);
        fitZoom(state, cutFromClips(state.sources, state.clips), true);
        void runRoughCut(state, "uncut");
        for (const source of state.sources) {
          fetchFilmstrip(token, projectId, source.id)
            .then((strip) => {
              if (!cancel) {
                setStrips((current) => ({ ...current, [source.id]: strip }));
              }
            })
            .catch(() => undefined);
          if (source.hasAudio) {
            fetchPeaks(token, projectId, source.id)
              .then((values) => {
                if (!cancel) {
                  setPeaks((current) => ({ ...current, [source.id]: values }));
                }
              })
              .catch(() => undefined);
          }
        }
      })
      .catch((error: unknown) => {
        if (!cancel) {
          setLoad({ state: "failed", message: message(error) });
        }
      });
    return () => {
      cancel = true;
    };
  }, [token, projectId, adopt, fitZoom, runRoughCut]);

  // The preview engine lives as long as the page.
  useEffect(() => {
    const a = videoA.current;
    const b = videoB.current;
    if (!a || !b) {
      return;
    }
    const created = new PreviewEngine(
      [a, b],
      (time, isPlaying) => {
        clock.set(time, isPlaying);
        setPlaying(isPlaying);
      },
      (sourceId) => setNotice(`This browser cannot play ${sourceId}. Export still works.`),
    );
    engine.current = created;
    return () => {
      created.destroy();
      engine.current = null;
    };
  }, [clock, projectId]);

  useEffect(() => {
    engine.current?.setSources(
      (editor?.sources ?? []).map((source) => ({
        id: source.id,
        url: source.mediaUrl,
        fps: source.fps,
      })),
    );
    engine.current?.setCut(placeCut(committed));
  }, [editor, committed]);

  useEffect(() => {
    engine.current?.setMuted(muted);
  }, [muted]);

  // Save the cut a moment after it stops changing, one save at a time.
  const flush = useCallback(async (): Promise<void> => {
    if (!token || !projectId) {
      return;
    }
    while (saving.current) {
      await saving.current;
    }
    const target = committedRef.current;
    const targetLayers = layersRef.current;
    // Only what changed goes: captions can be thousands of words.
    const edits: EditorEdit[] = [];
    if (!sameCut(target, saved.current)) {
      edits.push({ op: "set_clips", clips: clipsFromCut(target) });
    }
    // A track goes only when it changed: tracks are replaced, never edited in place.
    const before = new Map(savedLayers.current.map((track) => [track.id, track]));
    for (const track of targetLayers) {
      if (before.get(track.id) !== track) {
        edits.push({
          op: "set_track",
          track: { id: track.id, name: track.name, items: track.items },
        });
      }
      before.delete(track.id);
    }
    for (const trackId of before.keys()) {
      edits.push({ op: "remove_track", trackId });
    }
    if (edits.length === 0) {
      setSave("saved");
      return;
    }
    setSave("saving");
    const run = saveEdits(token, projectId, edits)
      .then(() => {
        saved.current = target;
        savedLayers.current = targetLayers;
        setSave(
          sameCut(committedRef.current, target) && layersRef.current === targetLayers
            ? "saved"
            : "unsaved",
        );
      })
      .catch((error: unknown) => {
        setSave("failed");
        setNotice(message(error));
      })
      .finally(() => {
        saving.current = null;
      });
    saving.current = run;
    await run;
  }, [token, projectId]);

  useEffect(() => {
    // Back to what the server holds (an undo, say) with no save running: nothing to send.
    // While a save runs, schedule another anyway: that save may hold a cut that is now stale.
    if (sameCut(committed, saved.current) && layers === savedLayers.current && !saving.current) {
      setSave("saved");
      return;
    }
    setSave("unsaved");
    const timer = window.setTimeout(() => void flush(), 700);
    return () => window.clearTimeout(timer);
  }, [committed, layers, flush]);

  /** Keep the current cut and layers as one undo step, before a change. */
  const remember = useCallback(() => {
    history.current.past.push({ cut: committedRef.current, layers: layersRef.current });
    if (history.current.past.length > 200) {
      history.current.past.shift();
    }
    history.current.future = [];
    setHistoryVersion((version) => version + 1);
  }, []);

  const commit = useCallback(
    (next: Cut, nextSelection?: Selection | null) => {
      setCut(next);
      if (!sameCut(committedRef.current, next)) {
        remember();
        committedRef.current = next;
        setCommitted(next);
      }
      if (nextSelection !== undefined) {
        setSelection(nextSelection);
      }
    },
    [remember],
  );

  const commitLayers = useCallback(
    (next: Layers, nextSelection?: Selection | null) => {
      if (next !== layersRef.current) {
        remember();
        layersRef.current = next;
        setLayers(next);
      }
      if (nextSelection !== undefined) {
        setSelection(nextSelection);
      }
    },
    [remember],
  );

  const showSnapshot = useCallback((snapshot: Snapshot) => {
    setHistoryVersion((version) => version + 1);
    committedRef.current = snapshot.cut;
    setCut(snapshot.cut);
    setCommitted(snapshot.cut);
    layersRef.current = snapshot.layers;
    setLayers(snapshot.layers);
    setSelection(null);
  }, []);

  const undo = useCallback(() => {
    const previous = history.current.past.pop();
    if (previous) {
      history.current.future.push({ cut: committedRef.current, layers: layersRef.current });
      showSnapshot(previous);
    }
  }, [showSnapshot]);

  const redo = useCallback(() => {
    const next = history.current.future.pop();
    if (next) {
      history.current.past.push({ cut: committedRef.current, layers: layersRef.current });
      showSnapshot(next);
    }
  }, [showSnapshot]);

  const sourceById = useMemo(
    () => new Map(sources.map((source) => [source.id, source])),
    [sources],
  );
  const pieces = useMemo(
    () => Object.values(committed.kept).reduce((total, spans) => total + spans.length, 0),
    [committed],
  );

  // Layers are pinned to source time: place them through the cut as it plays.
  const plan = useMemo(() => renderPlan(playedSpans(committed), layers), [committed, layers]);
  const livePlan = useMemo(() => renderPlan(playedSpans(cut), layers), [cut, layers]);
  const layerRows = useMemo(() => rowsOf(livePlan), [livePlan]);
  const captions = useMemo(() => captionsItem(layers), [layers]);
  const zooms = useMemo(() => zoomItems(layers), [layers]);
  /** Every word the speech service heard, ready to become captions. */
  const transcriptWords = useMemo(
    () =>
      captionWordsFrom(
        (editor?.sources ?? []).flatMap((source) =>
          source.words ? [{ id: source.id, words: source.words }] : [],
        ),
      ),
    [editor],
  );

  const chooseCaptions = useCallback(
    (preset: CaptionStyle | null) => {
      const current = captionsItem(layersRef.current);
      if (preset === null) {
        commitLayers(setCaptions(layersRef.current, null));
      } else if (current) {
        commitLayers(replaceItem(layersRef.current, current.id, { ...current, preset }));
      } else if (transcriptWords.length > 0) {
        commitLayers(
          setCaptions(layersRef.current, {
            kind: "captions",
            preset,
            position: DEFAULT_CAPTION_POSITION,
            words: transcriptWords,
          }),
        );
      }
    },
    [commitLayers, transcriptWords],
  );

  const placeCaptions = useCallback(
    (position: number) => {
      const current = captionsItem(layersRef.current);
      if (current && current.position !== position) {
        commitLayers(replaceItem(layersRef.current, current.id, { ...current, position }));
      }
    },
    [commitLayers],
  );

  /** Change one caption's words, or hide them with empty text. */
  const rewordCaption = useCallback(
    (itemId: string, start: number, text: string) => {
      const overlay = plan.overlays.find((item) => item.item.id === itemId);
      if (overlay?.kind !== "captions") {
        return;
      }
      const page = overlay.pages.find((item) => Math.abs(item.start - start) < 0.001);
      if (!page) {
        return;
      }
      // A caption's words are all from one take (captions break at a new take).
      const words = replaceCaptionText(
        overlay.item.words,
        page.words[0]!.sourceId,
        Math.min(...page.words.map((word) => word.sourceStart)),
        Math.max(...page.words.map((word) => word.sourceEnd)),
        text,
      );
      if (words) {
        commitLayers(
          replaceItem(layersRef.current, itemId, { ...overlay.item, words }),
          text.trim() ? undefined : null,
        );
      }
    },
    [commitLayers, plan],
  );

  const toggleAutoZoom = useCallback(() => {
    if (zoomItems(layersRef.current).length > 0) {
      commitLayers(setZooms(layersRef.current, []), null);
      return;
    }
    const planned = planZooms(
      playedSpans(committedRef.current),
      transcriptWords.length > 0 ? transcriptWords : null,
    );
    if (planned.length === 0) {
      setNotice(
        "Auto zoom changes the framing from one clip to the next, and this cut is one clip. Tap a piece and choose Zoom to add one.",
      );
      return;
    }
    commitLayers(setZooms(layersRef.current, planned));
  }, [commitLayers, transcriptWords]);

  /** Zoom in on a piece, or take its zooms away. */
  const togglePieceZoom = useCallback(
    (sourceId: string, index: number) => {
      const span = committedRef.current.kept[sourceId]?.[index];
      if (!span) {
        return;
      }
      const over = zoomItems(layersRef.current).filter(
        (zoom) =>
          zoom.sourceId === sourceId &&
          zoom.end > span.start + 0.01 &&
          zoom.start < span.end - 0.01,
      );
      if (over.length > 0) {
        commitLayers(removeItems(layersRef.current, new Set(over.map((zoom) => zoom.id))));
        return;
      }
      const [added] = zoomsWithIds(layersRef.current, [
        {
          kind: "zoom",
          sourceId,
          start: span.start,
          end: span.end,
          scale: DEFAULT_ZOOM_SCALE,
          x: DEFAULT_ZOOM_FOCUS.x,
          y: DEFAULT_ZOOM_FOCUS.y,
          motion: "punch",
        },
      ]);
      commitLayers(addItems(layersRef.current, [added!], { trackName: TRACK_NAMES.zoom }), {
        kind: "item",
        id: added!.id,
      });
    },
    [commitLayers],
  );

  /** Change or delete (null) one item, keeping it selected. */
  const updateItem = useCallback(
    <T extends LayerItem>(id: string, change: (item: T) => T | null) => {
      const target = allItems(layersRef.current).find((item) => item.id === id) as T | undefined;
      if (!target) {
        return;
      }
      const changed = change(target);
      commitLayers(replaceItem(layersRef.current, id, changed), changed ? undefined : null);
    },
    [commitLayers],
  );

  /**
   * Put new text at the playhead, over the next three seconds of its take, and
   * ask for its words. It runs on across the rough cut's joins; cut parts hide it.
   */
  const addText = useCallback(() => {
    const placed = placeCut(committedRef.current);
    const found = outputToSource(placed, engine.current?.currentTime() ?? 0);
    const source = found ? sourceById.get(found.span.sourceId) : undefined;
    if (!found || !source) {
      return;
    }
    engine.current?.pause();
    const span = found.span;
    const start = Math.max(0, Math.min(found.time, source.durationSeconds - 1));
    const end = Math.min(source.durationSeconds, start + 3);
    const [id] = freshIds(
      allItems(layersRef.current).map((item) => item.id),
      ID_PREFIX.text,
    );
    const item: TextItem = {
      ...textDraft("Your title", "headline", { sourceId: span.sourceId, start, end }),
      id: id!,
    };
    commitLayers(addItems(layersRef.current, [item], { trackName: TRACK_NAMES.text }), {
      kind: "item",
      id: item.id,
    });
    setEditingText({ kind: "text", itemId: item.id, text: item.text });
  }, [commitLayers, sourceById]);

  /** Start or end a text or motion item where the playhead is, if it is in the same take. */
  const itemEdge = useCallback(
    (id: string, side: "start" | "end") => {
      const item = allItems(layersRef.current).find((candidate) => candidate.id === id);
      const found = outputToSource(
        placeCut(committedRef.current),
        engine.current?.currentTime() ?? 0,
      );
      if ((item?.kind !== "text" && item?.kind !== "motion") || !found) {
        return;
      }
      const what = item.kind === "text" ? "text" : "motion";
      if (found.span.sourceId !== item.sourceId) {
        setNotice(`Move the playhead into the take the ${what} is on first.`);
        return;
      }
      const time = Math.round(found.time * 1000) / 1000;
      if (side === "start" ? time >= item.end - 0.2 : time <= item.start + 0.2) {
        setNotice(
          side === "start"
            ? `The ${what} has to start before it ends: move the playhead earlier.`
            : `The ${what} has to end after it starts: move the playhead later.`,
        );
        return;
      }
      updateItem<TextItem | MotionItem>(id, (span) => ({ ...span, [side]: time }));
    },
    [updateItem],
  );

  /** Lay out a template's look over the cut, in place of the layers there were. */
  const pickTemplate = useCallback(
    (template: TemplateName, name: string) => {
      if (
        layersRef.current.length > 0 &&
        !window.confirm("Replace your captions, zooms, text and motion with this template?")
      ) {
        return;
      }
      const tracks = applyTemplate({
        template,
        spans: playedSpans(committedRef.current),
        words: transcriptWords.length > 0 ? transcriptWords : null,
        name,
      });
      if (tracks.length === 0) {
        setNotice("There is nothing in the cut for this template to work with yet.");
        return;
      }
      commitLayers(tracks, null);
      setTemplateSheet(false);
    },
    [commitLayers, transcriptWords],
  );

  /** Add a motion graphic from the library at the playhead. */
  const addMotion = useCallback(
    (motion: LibraryMotion) => {
      const found = outputToSource(
        placeCut(committedRef.current),
        engine.current?.currentTime() ?? 0,
      );
      const source = found ? sourceById.get(found.span.sourceId) : undefined;
      if (!found || !source) {
        return;
      }
      engine.current?.pause();
      const start = Math.round(Math.min(found.time, source.durationSeconds - 0.5) * 1000) / 1000;
      const [id] = freshIds(
        allItems(layersRef.current).map((item) => item.id),
        ID_PREFIX.motion,
      );
      const item: MotionItem = {
        id: id!,
        kind: "motion",
        name: motion.name,
        code: motion.code,
        params: motion.params,
        sourceId: source.id,
        start,
        end: Math.round(Math.min(source.durationSeconds, start + motion.seconds) * 1000) / 1000,
      };
      commitLayers(addItems(layersRef.current, [item], { trackName: TRACK_NAMES.motion }), {
        kind: "item",
        id: item.id,
      });
      setMotionSheet(false);
    },
    [commitLayers, sourceById],
  );

  const removePiece = useCallback(
    (sourceId: string, index: number) => {
      if (pieces <= 1) {
        setNotice("The cut needs at least one piece.");
        return;
      }
      commit(removeSpan(committedRef.current, sourceId, index), null);
    },
    [commit, pieces],
  );

  /** Play the selected piece's stretch one place earlier or later, keeping the piece selected. */
  const moveSelected = useCallback(
    (sourceId: string, index: number, step: -1 | 1) => {
      const before = committedRef.current;
      const span = before.kept[sourceId]?.[index];
      const next = moveStretch(before, sourceId, index, step);
      if (!span || next === before) {
        return;
      }
      // Moving can join the piece to a neighbour from the same take, which renumbers it.
      const middle = (span.start + span.end) / 2;
      const at = (next.kept[sourceId] ?? []).findIndex(
        (item) => middle >= item.start && middle <= item.end,
      );
      commit(next, at === -1 ? null : { kind: "kept", sourceId, index: at });
      const placed = placeCut(next);
      engine.current?.setCut(placed);
      engine.current?.seek(sourceToOutput(placed, sourceId, span.start));
    },
    [commit],
  );

  const restore = useCallback(
    (sourceId: string, gap: Span) => {
      const next = restoreGap(committedRef.current, sourceId, gap);
      const index = (next.kept[sourceId] ?? []).findIndex(
        (span) => gap.start >= span.start - 0.001 && gap.end <= span.end + 0.001,
      );
      commit(next, index === -1 ? null : { kind: "kept", sourceId, index });
      const placed = placeCut(next);
      engine.current?.setCut(placed);
      engine.current?.seek(sourceToOutput(placed, sourceId, gap.start));
    },
    [commit],
  );

  const nudgeEdge = useCallback(
    (frames: number) => {
      if (selection?.kind !== "edge") {
        return;
      }
      const source = sourceById.get(selection.sourceId);
      const span = committedRef.current.kept[selection.sourceId]?.[selection.index];
      if (!source || !span) {
        return;
      }
      const time = stepFrames(selection.side === "start" ? span.start : span.end, source, frames);
      const next = moveEdge(committedRef.current, source, selection.index, selection.side, time);
      const anchor = selection.side === "start" ? span.end : span.start;
      const index = (next.kept[selection.sourceId] ?? []).findIndex(
        (item) => anchor >= item.start && anchor <= item.end,
      );
      const moved = next.kept[selection.sourceId]?.[index];
      commit(next, index === -1 ? null : { ...selection, index });
      if (moved) {
        const edge = selection.side === "start" ? moved.start : moved.end;
        engine.current?.showSourceFrame(
          selection.sourceId,
          selection.side === "end" ? edge - 0.001 : edge,
        );
      }
    },
    [selection, sourceById, commit],
  );

  const stepPlayhead = useCallback(
    (direction: -1 | 1, big: boolean) => {
      const current = engine.current;
      if (!current) {
        return;
      }
      current.pause();
      const found = outputToSource(placeCut(committedRef.current), current.currentTime());
      const source = found ? sourceById.get(found.span.sourceId) : undefined;
      const step = big ? 1 : source ? frameSeconds(source) : 1 / 30;
      current.seek(current.currentTime() + direction * step);
    },
    [sourceById],
  );

  const changeZoom = useCallback((next: number) => setZoom(clampZoom(next)), []);

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancel = false;
    fetchBilling(token)
      .then((billing) => {
        if (!cancel) {
          setSizeCapped(billing.enabled && billing.current.maxExport === "1080p");
        }
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [token]);

  const leadSource = editor?.sources.find((source) => source.id === committed.order[0]);
  const exportSize: ExportSize = capExportSize(
    chosenSize ?? defaultExportSize(leadSource),
    leadSource,
    sizeCapped,
  );

  /**
   * Export on this device first: the browser's hardware decoder and encoder
   * and a WebGL2 pass do the work. Anything this browser cannot do falls back
   * to the server's render.
   */
  const doExport = useCallback(async () => {
    if (!token || !projectId || !editor) {
      return;
    }
    engine.current?.pause();
    const abort = new AbortController();
    exportAbort.current = abort;
    setExporting({ state: "device", progress: 0 });
    try {
      await flush();
      const clips = clipsFromCut(committedRef.current);
      const exportLayers = layersRef.current;
      const layered = exportLayers.length > 0;
      let reason = "";
      try {
        const { exportInBrowser } = await import("@/lib/browser-export");
        const file = await exportInBrowser({
          sources: editor.sources.map((source) => ({
            id: source.id,
            url: source.mediaUrl,
            width: source.width,
            height: source.height,
            fps: source.fps,
          })),
          clips,
          size: exportSize,
          tracks: exportLayers,
          signal: abort.signal,
          onProgress: (progress) => setExporting({ state: "device", progress }),
        });
        setExporting({
          state: "done",
          local: true,
          video: {
            url: URL.createObjectURL(file.blob),
            filename: `${fileName(editor.name)}.mp4`,
            durationSeconds: file.durationSeconds,
            revision: 0,
          },
        });
        return;
      } catch (error) {
        if (abort.signal.aborted) {
          setExporting({ state: "idle" });
          return;
        }
        reason = message(error);
      }
      if (layered) {
        // The server cannot draw captions or zooms yet: ask before leaving them out.
        setExporting({ state: "needs-device", reason });
        return;
      }
      setExporting({ state: "server", reason });
      setExporting({
        state: "done",
        local: false,
        video: await exportCut(token, projectId, exportSize),
      });
    } catch (error) {
      setExporting({ state: "failed", message: message(error) });
    } finally {
      exportAbort.current = null;
    }
  }, [token, projectId, editor, flush, exportSize]);

  /** The server's render, which leaves the layers out. */
  const exportOnServer = useCallback(async () => {
    if (!token || !projectId) {
      return;
    }
    setExporting({ state: "server", reason: "" });
    try {
      setExporting({
        state: "done",
        local: false,
        video: await exportCut(token, projectId, exportSize),
      });
    } catch (error) {
      setExporting({ state: "failed", message: message(error) });
    }
  }, [token, projectId, exportSize]);

  const redoRoughCut = useCallback(() => {
    if (
      editor &&
      window.confirm("Make a fresh rough cut of every video? Your trims will be replaced.")
    ) {
      void runRoughCut(editor, "all");
    }
  }, [editor, runRoughCut]);

  // Keyboard: Space plays, arrows step frames, Delete removes, Enter restores, Cmd+Z undoes.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }
      if (cutting.state === "running") {
        return;
      }
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }
      if (mod && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (mod) {
        return;
      }
      switch (event.key) {
        case " ":
          if (target?.tagName === "BUTTON") {
            return;
          }
          event.preventDefault();
          engine.current?.toggle();
          return;
        case "ArrowLeft":
        case "ArrowRight": {
          event.preventDefault();
          const direction = event.key === "ArrowLeft" ? -1 : 1;
          if (selection?.kind === "edge") {
            nudgeEdge(direction * (event.shiftKey ? 10 : 1));
          } else {
            stepPlayhead(direction, event.shiftKey);
          }
          return;
        }
        case "Delete":
        case "Backspace":
          if (selection?.kind === "item") {
            event.preventDefault();
            updateItem(selection.id, () => null);
          } else if (selection?.kind === "caption") {
            event.preventDefault();
            rewordCaption(selection.itemId, selection.start, "");
          } else if (selection?.kind === "kept" || selection?.kind === "edge") {
            event.preventDefault();
            removePiece(selection.sourceId, selection.index);
          }
          return;
        case "Enter":
          if (selection?.kind === "gap") {
            event.preventDefault();
            restore(selection.sourceId, selection.gap);
          }
          return;
        case "Escape":
          setSelection(null);
          return;
        case "Home":
          engine.current?.seek(0);
          return;
        case "End":
          engine.current?.seek(engine.current.duration());
          return;
        case "=":
        case "+":
          changeZoom(zoom * 1.25);
          return;
        case "-":
          changeZoom(zoom / 1.25);
          return;
        default:
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    cutting.state,
    selection,
    undo,
    redo,
    nudgeEdge,
    stepPlayhead,
    removePiece,
    restore,
    changeZoom,
    zoom,
    updateItem,
    rewordCaption,
  ]);

  if (!projectId) {
    return (
      <div className="dark grid h-svh place-items-center bg-background px-4 text-foreground">
        <div className="flex flex-col items-center gap-3 text-center">
          <p className="text-sm text-muted-foreground">No project was named.</p>
          <Button asChild>
            <Link href="/upload">Upload a video</Link>
          </Button>
        </div>
      </div>
    );
  }

  const original = (editor?.sources ?? []).reduce(
    (total, source) => total + source.durationSeconds,
    0,
  );
  const finished = cutDuration(cut);
  const first = editor?.sources[0];
  const aspect = first?.width && first.height ? `${first.width} / ${first.height}` : "9 / 16";
  const busy = cutting.state === "running";
  const addHref = `/upload?project=${encodeURIComponent(projectId)}&then=edit`;
  /** Stretches of one take that play in a row: each video, unless the order mixes them. */
  const stretches = stretchesOf(committed).length;

  return (
    <div className="dark flex h-svh flex-col overflow-hidden bg-background text-foreground">
      <header className="flex h-14 shrink-0 items-center gap-2 px-2 sm:px-4">
        <Button asChild variant="ghost" size="icon" aria-label="Close the editor">
          <Link href="/dashboard">
            <X />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[15px] font-semibold">{editor?.name ?? "Loading…"}</h1>
          <p className="truncate text-[11px] text-muted-foreground">
            {editor && original > 0
              ? `${clockLabel(original)} → ${clockLabel(finished)} · ${Math.round(
                  (1 - finished / original) * 100,
                )}% shorter · ${saveLabel(save)}`
              : " "}
          </p>
        </div>
        {leadSource?.width && leadSource.height ? (
          <SizePicker
            width={leadSource.width}
            height={leadSource.height}
            value={exportSize}
            capped={sizeCapped}
            onChange={setChosenSize}
          />
        ) : null}
        <Button
          size="sm"
          className="rounded-lg bg-white px-3 text-black hover:bg-white/90"
          disabled={
            !editor ||
            busy ||
            exporting.state === "device" ||
            exporting.state === "server" ||
            finished <= 0
          }
          onClick={() => void doExport()}
        >
          Export
        </Button>
      </header>

      <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex flex-col items-center gap-2 px-3">
        {notice ? (
          <Toast tone="error" onClose={() => setNotice(null)}>
            {notice}
          </Toast>
        ) : null}
        {load.state === "failed" ? <Toast tone="error">{load.message}</Toast> : null}
        {cutting.state === "failed" ? (
          <Toast tone="error" onClose={() => setCutting({ state: "idle" })}>
            The rough cut failed: {cutting.message}{" "}
            <button
              type="button"
              className="font-medium underline"
              onClick={() => editor && void runRoughCut(editor, "uncut")}
            >
              Try again
            </button>
          </Toast>
        ) : null}
        {story ? (
          <Toast tone="info" onClose={() => setStory(null)}>
            {story.failure ?? (
              <>
                {story.summary ? (
                  <span className="block text-foreground">{story.summary}</span>
                ) : null}
                {story.order ? <span className="block">Order: {story.order}</span> : null}
              </>
            )}
          </Toast>
        ) : null}
        {editor && editor.transcribes && !editor.readsStory ? (
          <Toast tone="info">
            No language model is set on the server, so lines said twice stay in and the takes play
            in the order you recorded them. Set ANTHROPIC_API_KEY or OPENAI_API_KEY on the API to
            cut retakes and put the story in order.
          </Toast>
        ) : null}
        {editor && !editor.transcribes ? (
          <Toast tone="info">
            No speech service is set on the server, so filler words stay in. Set DEEPGRAM_API_KEY on
            the API to cut them.
          </Toast>
        ) : null}
      </div>

      <section className="flex min-h-0 flex-1 items-center justify-center px-4 py-2">
        <div
          className="relative h-full max-w-full overflow-hidden rounded-md bg-black"
          style={{ aspectRatio: aspect }}
        >
          <video ref={videoA} className="absolute inset-0 size-full object-contain" />
          <video ref={videoB} className="absolute inset-0 size-full object-contain" />
          <LayerOverlay
            clock={clock}
            overlays={plan.overlays}
            zooms={plan.zooms}
            videos={videos}
            onMotionFailure={(id, reason) => {
              const failed = allItems(layersRef.current).find((item) => item.id === id);
              setNotice(
                `${failed?.kind === "motion" ? failed.name : id} stopped and is hidden: ${reason}`,
              );
            }}
          />
          {load.state === "loading" ? (
            <span className="absolute inset-0 grid place-items-center text-white/70">
              <LoaderCircle className="size-6 animate-spin" />
            </span>
          ) : null}
        </div>
      </section>

      <div className="flex h-12 shrink-0 items-center gap-1 px-3 sm:px-5">
        <Button
          variant="ghost"
          size="icon"
          aria-label={playing ? "Pause" : "Play"}
          onClick={() => engine.current?.toggle()}
          disabled={!editor || busy || finished <= 0}
        >
          {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
        </Button>
        <TimeLabel clock={clock} total={finished} />
        <Button
          variant="ghost"
          size="icon"
          onClick={undo}
          disabled={history.current.past.length === 0 || busy}
          aria-label="Undo"
        >
          <Undo2 />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={redo}
          disabled={history.current.future.length === 0 || busy}
          aria-label="Redo"
        >
          <Redo2 />
        </Button>
      </div>

      <div ref={timelineBox} className="relative shrink-0">
        {editor ? (
          <Timeline
            cut={cut}
            sources={sources}
            pixelsPerSecond={zoom}
            showRemoved={showRemoved}
            selection={selection}
            clock={clock}
            muted={muted}
            addHref={addHref}
            layerRows={layerRows}
            onSelect={setSelection}
            onScrub={(time) => {
              engine.current?.pause();
              engine.current?.seek(time);
            }}
            onScrubRemoved={(sourceId, time, resume) => {
              engine.current?.pause();
              engine.current?.seek(resume);
              engine.current?.showSourceFrame(sourceId, time);
            }}
            onShowFrame={(sourceId, time) => engine.current?.showSourceFrame(sourceId, time)}
            onLiveCut={setCut}
            onCommit={(next, nextSelection) => {
              commit(next, nextSelection);
              const edge = nextSelection?.kind === "edge" ? nextSelection : null;
              const span = edge ? next.kept[edge.sourceId]?.[edge.index] : undefined;
              if (edge && span) {
                const placed = placeCut(next);
                const time = edge.side === "start" ? span.start : span.end;
                engine.current?.setCut(placed);
                engine.current?.seek(
                  Math.max(
                    0,
                    sourceToOutput(placed, edge.sourceId, time) - (edge.side === "end" ? 0.04 : 0),
                  ),
                );
              }
            }}
            onRestore={restore}
            onZoom={changeZoom}
            onToggleMute={() => setMuted((value) => !value)}
          />
        ) : (
          <div className="mx-4 h-[134px] animate-pulse rounded-lg bg-muted/40" />
        )}
        {cutting.state === "running" ? (
          <div className="absolute inset-0 grid place-items-center bg-background/85 backdrop-blur-sm">
            <p className="flex items-center gap-2 px-4 text-center text-sm font-medium">
              <LoaderCircle className="size-4 shrink-0 animate-spin" />
              {editor?.readsStory
                ? "Cutting silences, filler words, pauses and retakes, and putting the story in order"
                : "Cutting silences, filler words and pauses"}
              {cutting.videos > 1 ? ` from ${cutting.videos} videos` : ""}…
            </p>
          </div>
        ) : null}
      </div>

      <footer className="shrink-0 border-t border-border pb-[env(safe-area-inset-bottom)]">
        <p className="truncate px-4 pt-2 text-center text-[11px] text-muted-foreground">
          {describe(selection, committed, sourceById, allItems(layers))}
        </p>
        <nav
          aria-label="Edit"
          className="flex gap-1 overflow-x-auto px-2 py-2 [scrollbar-width:none] sm:justify-center [&::-webkit-scrollbar]:hidden"
        >
          {selection?.kind === "gap" ? (
            <>
              <Tool
                icon={RotateCcw}
                label="Restore"
                onClick={() => restore(selection.sourceId, selection.gap)}
              />
              <Tool icon={Check} label="Done" onClick={() => setSelection(null)} />
            </>
          ) : selection?.kind === "caption" ? (
            <>
              <Tool
                icon={Pencil}
                label="Edit text"
                onClick={() => {
                  const overlay = plan.overlays.find((item) => item.item.id === selection.itemId);
                  const page =
                    overlay?.kind === "captions"
                      ? overlay.pages.find((item) => Math.abs(item.start - selection.start) < 0.001)
                      : undefined;
                  if (page) {
                    setEditingText({
                      kind: "caption",
                      itemId: selection.itemId,
                      start: page.start,
                      text: page.words.map((word) => word.text).join(" "),
                    });
                  }
                }}
              />
              <Tool
                icon={EyeOff}
                label="Hide"
                onClick={() => rewordCaption(selection.itemId, selection.start, "")}
              />
              <Tool icon={Captions} label="Style" onClick={() => setCaptionSheet(true)} />
              <Tool icon={Check} label="Done" onClick={() => setSelection(null)} />
            </>
          ) : selection?.kind === "item" ? (
            <ItemTools
              item={allItems(layers).find((item) => item.id === selection.id)}
              onChange={(change) => updateItem(selection.id, change)}
              onEditText={(item) =>
                setEditingText({ kind: "text", itemId: item.id, text: item.text })
              }
              onStyle={(item) => setTextStyleSheet(item.id)}
              onEdge={(side) => itemEdge(selection.id, side)}
              onSettings={(item) => setSettingsFor(item.id)}
              onDone={() => setSelection(null)}
            />
          ) : selection ? (
            <>
              {selection.kind === "edge" ? (
                <>
                  <Tool icon={ChevronLeft} label="−1 frame" onClick={() => nudgeEdge(-1)} />
                  <Tool icon={ChevronRight} label="+1 frame" onClick={() => nudgeEdge(1)} />
                </>
              ) : (
                <>
                  <Tool
                    icon={ChevronLeft}
                    label="Start"
                    onClick={() => setSelection({ ...selection, kind: "edge", side: "start" })}
                  />
                  <Tool
                    icon={ChevronRight}
                    label="End"
                    onClick={() => setSelection({ ...selection, kind: "edge", side: "end" })}
                  />
                </>
              )}
              <Tool
                icon={Focus}
                label="Zoom"
                active={zooms.some((item) => {
                  const span = committed.kept[selection.sourceId]?.[selection.index];
                  return (
                    span !== undefined &&
                    item.sourceId === selection.sourceId &&
                    item.end > span.start + 0.01 &&
                    item.start < span.end - 0.01
                  );
                })}
                onClick={() => togglePieceZoom(selection.sourceId, selection.index)}
              />
              <Tool
                icon={Trash2}
                label="Delete"
                onClick={() => removePiece(selection.sourceId, selection.index)}
              />
              {stretches > 1 ? (
                <>
                  <Tool
                    icon={ArrowLeft}
                    label="Earlier"
                    disabled={stretchPlace(committed, selection.sourceId, selection.index) <= 0}
                    onClick={() => moveSelected(selection.sourceId, selection.index, -1)}
                  />
                  <Tool
                    icon={ArrowRight}
                    label="Later"
                    disabled={
                      stretchPlace(committed, selection.sourceId, selection.index) >= stretches - 1
                    }
                    onClick={() => moveSelected(selection.sourceId, selection.index, 1)}
                  />
                </>
              ) : null}
              <Tool icon={Check} label="Done" onClick={() => setSelection(null)} />
            </>
          ) : (
            <>
              <Tool icon={Upload} label="Add video" href={addHref} />
              <Tool
                icon={Sparkles}
                label="Rough cut"
                disabled={!editor || busy}
                onClick={redoRoughCut}
              />
              <Tool
                icon={WandSparkles}
                label="Templates"
                disabled={!editor || busy || finished <= 0}
                onClick={() => setTemplateSheet(true)}
              />
              <Tool
                icon={Captions}
                label="Captions"
                active={captions !== null}
                disabled={!editor || busy}
                onClick={() => setCaptionSheet(true)}
              />
              <Tool
                icon={Focus}
                label="Auto zoom"
                active={zooms.length > 0}
                disabled={!editor || busy || finished <= 0}
                onClick={toggleAutoZoom}
              />
              <Tool
                icon={Type}
                label="Text"
                disabled={!editor || busy || finished <= 0}
                onClick={addText}
              />
              <Tool
                icon={Shapes}
                label="Motion"
                disabled={!editor || busy || finished <= 0}
                onClick={() => setMotionSheet(true)}
              />
              <Tool
                icon={Scissors}
                label={showRemoved ? "Hide cuts" : "Show cuts"}
                active={showRemoved}
                onClick={() => {
                  const next = !showRemoved;
                  setShowRemoved(next);
                  if (editor) {
                    fitZoom(editor, committed, next);
                  }
                }}
              />
              <Tool icon={ZoomOut} label="Zoom out" onClick={() => changeZoom(zoom / 1.5)} />
              <Tool icon={ZoomIn} label="Zoom in" onClick={() => changeZoom(zoom * 1.5)} />
              <Tool
                icon={Maximize2}
                label="Fit"
                onClick={() => editor && fitZoom(editor, committed, showRemoved)}
              />
            </>
          )}
        </nav>
      </footer>

      {captionSheet && editor ? (
        <CaptionSheet
          captions={captions}
          unavailable={
            transcriptWords.length > 0
              ? null
              : editor.transcribes
                ? "No speech has been found to caption yet."
                : "Captions need word times. Set DEEPGRAM_API_KEY on the API."
          }
          onStyle={chooseCaptions}
          onPosition={placeCaptions}
          onClose={() => setCaptionSheet(false)}
        />
      ) : null}

      {editingText ? (
        <TextSheet
          title={editingText.kind === "caption" ? "Edit caption" : "Edit text"}
          hint={
            editingText.kind === "caption"
              ? "The words keep their time in the video. Leave it empty to hide this caption."
              : "Leave it empty to delete this text."
          }
          text={editingText.text}
          onSave={(text) => {
            if (editingText.kind === "caption") {
              rewordCaption(editingText.itemId, editingText.start, text);
            } else {
              const words = text.trim().slice(0, 200);
              updateItem<TextItem>(editingText.itemId, (item) =>
                words ? { ...item, text: words } : null,
              );
            }
            setEditingText(null);
          }}
          onClose={() => setEditingText(null)}
        />
      ) : null}

      {templateSheet ? (
        <TemplateSheet
          name={session?.displayName ?? ""}
          withWords={transcriptWords.length > 0}
          onPick={pickTemplate}
          onClose={() => setTemplateSheet(false)}
        />
      ) : null}

      {motionSheet ? (
        <MotionSheet onPick={addMotion} onClose={() => setMotionSheet(false)} />
      ) : null}

      {settingsFor
        ? (() => {
            const item = allItems(layers).find((candidate) => candidate.id === settingsFor);
            return item?.kind === "motion" ? (
              <MotionSettingsSheet
                item={item}
                onChange={(params) =>
                  updateItem<MotionItem>(item.id, (motion) => ({ ...motion, params }))
                }
                onClose={() => setSettingsFor(null)}
              />
            ) : null;
          })()
        : null}

      {textStyleSheet
        ? (() => {
            const item = allItems(layers).find((candidate) => candidate.id === textStyleSheet);
            return item?.kind === "text" ? (
              <TextStyleSheet
                item={item}
                onPreset={(preset) =>
                  updateItem<TextItem>(item.id, (text) => ({
                    ...text,
                    preset,
                    x: TEXT_PRESETS[preset].position.x,
                    y: TEXT_PRESETS[preset].position.y,
                  }))
                }
                onPlace={(y) => updateItem<TextItem>(item.id, (text) => ({ ...text, y }))}
                onClose={() => setTextStyleSheet(null)}
              />
            ) : null;
          })()
        : null}

      {exporting.state !== "idle" ? (
        <ExportSheet
          exporting={exporting}
          onServer={() => void exportOnServer()}
          onCancel={() => exportAbort.current?.abort()}
          onClose={() => {
            if (exporting.state === "done" && exporting.local) {
              URL.revokeObjectURL(exporting.video.url);
            }
            setExporting({ state: "idle" });
          }}
        />
      ) : null}
    </div>
  );
}

/** One line about the selection, or how to use the timeline when nothing is selected. */
function describe(
  selection: Selection | null,
  cut: Cut,
  sources: ReadonlyMap<string, TimelineSource>,
  items: readonly LayerItem[],
): string {
  if (selection?.kind === "caption") {
    return "Caption · edit its words or hide it · it follows its words when you trim";
  }
  if (selection?.kind === "item") {
    const item = items.find((candidate) => candidate.id === selection.id);
    if (item?.kind === "zoom") {
      return `Zoom ${item.scale.toFixed(2)}× · ${item.motion === "push" ? "pushes in" : "punches in"} for ${(item.end - item.start).toFixed(1)}s`;
    }
    if (item?.kind === "text") {
      return `${TEXT_PRESETS[item.preset].label} · ${(item.end - item.start).toFixed(1)}s · move the playhead and tap Start here or End here`;
    }
    if (item?.kind === "motion") {
      return `${item.name} · motion · ${(item.end - item.start).toFixed(1)}s · its settings are under Settings`;
    }
    return "";
  }
  const source = selection ? sources.get(selection.sourceId) : undefined;
  if (!selection || !source) {
    return "Scroll to move · tap a piece to trim it · tap red to see a cut";
  }
  if (selection.kind === "gap") {
    const length = (selection.gap.end - selection.gap.start).toFixed(2);
    return `Cut from ${source.filename}: ${gapLabel(source.words, selection.gap, source.durationSeconds)} · ${length}s`;
  }
  const span = cut.kept[selection.sourceId]?.[selection.index];
  if (!span) {
    return "";
  }
  if (selection.kind === "edge") {
    const time = selection.side === "start" ? span.start : span.end;
    const side = selection.side === "start" ? "Start" : "End";
    const frame = Math.round(time / frameSeconds(source));
    return `${side} of piece ${selection.index + 1} · ${precise(time)} · frame ${frame} · drag the handle or step a frame`;
  }
  return `Piece ${selection.index + 1} of ${source.filename} · ${precise(span.start)} → ${precise(span.end)} · ${(span.end - span.start).toFixed(2)}s`;
}

function Tool(props: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly onClick?: () => void;
  readonly href?: string;
  readonly disabled?: boolean;
  readonly active?: boolean;
}) {
  const Icon = props.icon;
  const className = cn(
    "flex min-w-16 shrink-0 flex-col items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40",
    props.active && "text-foreground",
  );
  const body = (
    <>
      <Icon className="size-5" />
      <span className="whitespace-nowrap">{props.label}</span>
    </>
  );
  if (props.href) {
    return (
      <Link href={props.href} className={className}>
        {body}
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={className}
      onClick={props.onClick}
      disabled={props.disabled}
      aria-pressed={props.active}
    >
      {body}
    </button>
  );
}

function ExportSheet(props: {
  readonly exporting: Exporting;
  readonly onServer: () => void;
  readonly onCancel: () => void;
  readonly onClose: () => void;
}) {
  const { exporting } = props;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export"
      className="fixed inset-0 z-40 grid place-items-center bg-black/70 p-4"
    >
      <div className="flex w-full max-w-sm flex-col gap-3 rounded-2xl border border-border bg-card p-4">
        {exporting.state === "device" ? (
          <>
            <p className="text-sm font-medium">Rendering on this device…</p>
            <span className="h-1.5 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full bg-primary transition-[width]"
                style={{ width: `${Math.round(exporting.progress * 100)}%` }}
              />
            </span>
            <p className="flex justify-between text-xs text-muted-foreground">
              <span>Hardware video and the GPU do the work.</span>
              <span className="tabular-nums">{Math.round(exporting.progress * 100)}%</span>
            </p>
            <Button variant="outline" onClick={props.onCancel}>
              Cancel
            </Button>
          </>
        ) : exporting.state === "server" ? (
          <>
            <p className="flex items-center gap-2 text-sm font-medium">
              <LoaderCircle className="size-4 animate-spin" />
              Rendering on the server…
            </p>
            {exporting.reason ? (
              <p className="text-xs text-muted-foreground">
                This browser could not render here: {exporting.reason}
              </p>
            ) : null}
          </>
        ) : exporting.state === "needs-device" ? (
          <>
            <p className="text-sm font-medium">Captions and zooms export on this device</p>
            <p className="text-xs text-muted-foreground">
              This browser could not export here: {exporting.reason} Try Chrome, Edge or Safari 16.4
              or later, or export on the server without the captions and zooms.
            </p>
            <div className="flex gap-2">
              <Button className="flex-1" onClick={props.onServer}>
                Export without them
              </Button>
              <Button variant="outline" onClick={props.onClose}>
                Close
              </Button>
            </div>
          </>
        ) : exporting.state === "failed" ? (
          <>
            <p className="text-sm text-destructive">The export failed: {exporting.message}</p>
            <Button variant="outline" onClick={props.onClose}>
              Close
            </Button>
          </>
        ) : exporting.state === "done" ? (
          <>
            <video
              className="max-h-[50svh] w-full rounded-lg bg-black object-contain"
              src={exporting.video.url}
              controls
              playsInline
              preload="metadata"
            />
            <div>
              <p className="font-medium">Your video is ready</p>
              <p className="truncate text-sm text-muted-foreground">
                {exporting.video.filename} · {clockLabel(exporting.video.durationSeconds)}
              </p>
            </div>
            <div className="flex gap-2">
              <Button asChild className="flex-1">
                {exporting.local ? (
                  <a href={exporting.video.url} download={exporting.video.filename}>
                    <Download data-icon="inline-start" />
                    Download
                  </a>
                ) : (
                  <a
                    href={`${exporting.video.url}${exporting.video.url.includes("?") ? "&" : "?"}download=1`}
                  >
                    <Download data-icon="inline-start" />
                    Download
                  </a>
                )}
              </Button>
              <Button variant="outline" onClick={props.onClose}>
                Close
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

/** The cut's clips as they play, for placing layers. */
function playedSpans(cut: Cut): PlayedSpan[] {
  return placeCut(cut).map((span) => ({
    sourceId: span.sourceId,
    in: span.start,
    out: span.end,
    outputStart: span.outputStart,
  }));
}

/** The timeline's layer rows: one per track, with its items placed through the cut. */
function rowsOf(plan: RenderPlan): LayerRow[] {
  return plan.tracks.map((row) => ({
    trackId: row.track.id,
    name: row.track.name,
    overlays: row.overlays,
    zooms: row.zooms,
  }));
}

const SMALLEST_TEXT = 0.5;
const LARGEST_TEXT = 2;

/** What a selected layer item offers, by its kind. */
function ItemTools(props: {
  readonly item: LayerItem | undefined;
  readonly onChange: <T extends LayerItem>(change: (item: T) => T | null) => void;
  readonly onEditText: (item: TextItem) => void;
  readonly onStyle: (item: TextItem) => void;
  readonly onEdge: (side: "start" | "end") => void;
  readonly onSettings: (item: MotionItem) => void;
  readonly onDone: () => void;
}) {
  const { item } = props;
  if (item?.kind === "zoom") {
    return <ZoomTools zoom={item} onChange={props.onChange} onDone={props.onDone} />;
  }
  if (item?.kind === "motion") {
    return (
      <>
        <Tool
          icon={SlidersHorizontal}
          label="Settings"
          disabled={item.params.length === 0}
          onClick={() => props.onSettings(item)}
        />
        <Tool icon={Flag} label="Start here" onClick={() => props.onEdge("start")} />
        <Tool icon={FlagOff} label="End here" onClick={() => props.onEdge("end")} />
        <Tool icon={Trash2} label="Delete" onClick={() => props.onChange(() => null)} />
        <Tool icon={Check} label="Done" onClick={props.onDone} />
      </>
    );
  }
  if (item?.kind !== "text") {
    return <Tool icon={Check} label="Done" onClick={props.onDone} />;
  }
  const sized = (step: number) =>
    props.onChange<TextItem>((text) => ({
      ...text,
      scale:
        Math.round(Math.min(LARGEST_TEXT, Math.max(SMALLEST_TEXT, text.scale + step)) * 10) / 10,
    }));
  return (
    <>
      <Tool icon={Pencil} label="Edit text" onClick={() => props.onEditText(item)} />
      <Tool icon={Type} label="Style" onClick={() => props.onStyle(item)} />
      <Tool icon={Flag} label="Start here" onClick={() => props.onEdge("start")} />
      <Tool icon={FlagOff} label="End here" onClick={() => props.onEdge("end")} />
      <Tool
        icon={Plus}
        label="Bigger"
        disabled={item.scale >= LARGEST_TEXT}
        onClick={() => sized(0.1)}
      />
      <Tool
        icon={Minus}
        label="Smaller"
        disabled={item.scale <= SMALLEST_TEXT}
        onClick={() => sized(-0.1)}
      />
      <Tool icon={Trash2} label="Delete" onClick={() => props.onChange(() => null)} />
      <Tool icon={Check} label="Done" onClick={props.onDone} />
    </>
  );
}

/** Pick a template: a whole look laid out at once, every part editable after. */
function TemplateSheet(props: {
  readonly name: string;
  /** Whether word times exist, which captions and hooks need. */
  readonly withWords: boolean;
  readonly onPick: (template: TemplateName, name: string) => void;
  readonly onClose: () => void;
}) {
  const [name, setName] = useState(props.name);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Templates"
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onClick={(event) => event.target === event.currentTarget && props.onClose()}
    >
      <div className="flex max-h-[90svh] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-t-2xl border border-border bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
        <div className="flex items-center justify-between">
          <p className="font-medium">Templates</p>
          <button
            type="button"
            aria-label="Close"
            className="text-muted-foreground hover:text-foreground"
            onClick={props.onClose}
          >
            <X className="size-4" />
          </button>
        </div>
        <p className="text-xs text-muted-foreground">
          {props.withWords
            ? "Captions, zooms, text and motion in one tap. Change any part after; undo takes it all back."
            : "No word times yet, so a template adds zooms and motion but no captions or hook."}
        </p>
        <ul className="flex flex-col gap-2">
          {TEMPLATE_NAMES.map((template) => (
            <li key={template}>
              <button
                type="button"
                onClick={() => props.onPick(template, name)}
                className="flex w-full items-center gap-3 rounded-xl border border-border p-2.5 text-left transition-colors hover:border-foreground/40"
              >
                <TemplatePreview template={template} />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-medium">{TEMPLATES[template].label}</span>
                  <span className="text-xs text-muted-foreground">
                    {TEMPLATES[template].description}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          Your name, for templates with a lower third
          <input
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      </div>
    </div>
  );
}

/** A small phone-shaped picture of each template, drawn in CSS. */
function TemplatePreview(props: { readonly template: TemplateName }) {
  return (
    <span className="relative flex aspect-[9/16] w-14 shrink-0 flex-col items-center overflow-hidden rounded-lg bg-[linear-gradient(160deg,#3a3f4a,#15171c)] px-1 py-2">
      {props.template === "bold" ? (
        <>
          <span className="mt-2 font-title text-[9px] leading-none font-extrabold text-white uppercase [text-shadow:0_0_1px_#000,0_0_1px_#000]">
            3 tips
          </span>
          <span className="mt-auto mb-3 font-title text-[7px] font-extrabold text-white uppercase [text-shadow:0_0_1px_#000]">
            Film <span className="text-[#ffd84d]">it</span>
          </span>
          <span className="absolute bottom-1 rounded-full bg-[#dd41c6] px-1 text-[5px] text-white">
            Follow
          </span>
        </>
      ) : props.template === "clean" ? (
        <>
          <span className="mt-auto rounded-[2px] bg-black/60 px-1 text-[5.5px] font-semibold text-white">
            Talk to camera
          </span>
          <span className="absolute bottom-6 left-1 flex overflow-hidden rounded-[1px] bg-white text-[5px] font-semibold text-[#171717]">
            <span className="w-0.5 bg-[#dd41c6]" />
            <span className="px-0.5">Your name</span>
          </span>
        </>
      ) : (
        <>
          <span className="font-title text-[6.5px] font-bold text-white">
            the <span className="rounded-[1px] bg-[#dd41c6] px-0.5">story</span>
          </span>
          <span className="mt-auto mb-auto rounded-[2px] bg-black/60 px-1 font-title text-[6px] text-white">
            Typed in|
          </span>
        </>
      )}
    </span>
  );
}

/** The motion graphics that come with the editor, to add at the playhead. */
function MotionSheet(props: {
  readonly onPick: (motion: LibraryMotion) => void;
  readonly onClose: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Motion"
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onClick={(event) => event.target === event.currentTarget && props.onClose()}
    >
      <div className="flex w-full max-w-md flex-col gap-3 rounded-t-2xl border border-border bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
        <div className="flex items-center justify-between">
          <p className="font-medium">Motion</p>
          <button
            type="button"
            aria-label="Close"
            className="text-muted-foreground hover:text-foreground"
            onClick={props.onClose}
          >
            <X className="size-4" />
          </button>
        </div>
        <p className="text-xs text-muted-foreground">
          Added at the playhead. An agent connected to Invook can write new ones.
        </p>
        <ul className="flex flex-col gap-1.5">
          {MOTION_LIBRARY.map((motion) => (
            <li key={motion.name}>
              <button
                type="button"
                onClick={() => props.onPick(motion)}
                className="flex w-full items-center gap-3 rounded-xl border border-border p-3 text-left transition-colors hover:border-foreground/40"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted">
                  <Shapes className="size-4" />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm font-medium">{motion.name}</span>
                  <span className="text-xs text-muted-foreground">{motion.description}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Fields for a motion item's settings, made from what its code declares. */
function MotionSettingsSheet(props: {
  readonly item: MotionItem;
  readonly onChange: (params: readonly MotionParam[]) => void;
  readonly onClose: () => void;
}) {
  // Fields keep their own value while typing or dragging; a change is saved when it is done.
  const [draft, setDraft] = useState(props.item.params);
  const set = (key: string, value: string | number, done: boolean) => {
    const next = draft.map((param) =>
      param.key === key ? ({ ...param, value } as MotionParam) : param,
    );
    setDraft(next);
    if (done) {
      props.onChange(next);
    }
  };
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${props.item.name} settings`}
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onClick={(event) => event.target === event.currentTarget && props.onClose()}
    >
      <div className="flex w-full max-w-md flex-col gap-4 rounded-t-2xl border border-border bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
        <div className="flex items-center justify-between">
          <p className="font-medium">{props.item.name}</p>
          <button
            type="button"
            aria-label="Close"
            className="text-muted-foreground hover:text-foreground"
            onClick={props.onClose}
          >
            <X className="size-4" />
          </button>
        </div>
        {draft.map((param) => (
          <label key={param.key} className="flex flex-col gap-1.5 text-sm">
            <span className="flex justify-between text-xs text-muted-foreground">
              {param.label}
              {param.type === "number" ? <span className="tabular-nums">{param.value}</span> : null}
            </span>
            {param.type === "text" ? (
              <input
                value={param.value}
                maxLength={200}
                onChange={(event) => set(param.key, event.target.value, false)}
                onBlur={(event) => set(param.key, event.target.value, true)}
                className="h-10 rounded-lg border border-border bg-background px-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            ) : param.type === "number" && (param.max - param.min) / param.step > 200 ? (
              // A wide range is easier to type than to drag.
              <input
                type="number"
                min={param.min}
                max={param.max}
                step={param.step}
                value={param.value}
                onChange={(event) => set(param.key, Number(event.target.value), false)}
                onBlur={(event) =>
                  set(
                    param.key,
                    Math.min(param.max, Math.max(param.min, Number(event.target.value) || 0)),
                    true,
                  )
                }
                className="h-10 rounded-lg border border-border bg-background px-3 tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            ) : param.type === "number" ? (
              <input
                type="range"
                min={param.min}
                max={param.max}
                step={param.step}
                value={param.value}
                onChange={(event) => set(param.key, Number(event.target.value), false)}
                onPointerUp={(event) => set(param.key, Number(event.currentTarget.value), true)}
                onKeyUp={(event) => set(param.key, Number(event.currentTarget.value), true)}
                className="accent-foreground"
              />
            ) : (
              <input
                type="color"
                value={param.value}
                onChange={(event) => set(param.key, event.target.value, true)}
                className="h-10 w-full cursor-pointer rounded-lg border border-border bg-background p-1"
              />
            )}
          </label>
        ))}
        <Button
          onClick={() => {
            if (JSON.stringify(draft) !== JSON.stringify(props.item.params)) {
              props.onChange(draft);
            }
            props.onClose();
          }}
        >
          Done
        </Button>
      </div>
    </div>
  );
}

/** Text heights the style sheet offers. */
const TEXT_PLACES = { top: 0.2, middle: 0.5, bottom: 0.8 } as const;

/** Pick a text preset (its look and animation) and how high the text sits. */
function TextStyleSheet(props: {
  readonly item: TextItem;
  readonly onPreset: (preset: TextStyle) => void;
  readonly onPlace: (y: number) => void;
  readonly onClose: () => void;
}) {
  const { item } = props;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Text style"
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onClick={(event) => event.target === event.currentTarget && props.onClose()}
    >
      <div className="flex w-full max-w-md flex-col gap-4 rounded-t-2xl border border-border bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
        <div className="flex items-center justify-between">
          <p className="font-medium">Text style</p>
          <button
            type="button"
            aria-label="Close"
            className="text-muted-foreground hover:text-foreground"
            onClick={props.onClose}
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Text style">
          {TEXT_STYLES.map((preset) => (
            <StyleChoice
              key={preset}
              label={TEXT_PRESETS[preset].label}
              checked={item.preset === preset}
              onClick={() => props.onPreset(preset)}
            >
              <TextPreview preset={preset} />
            </StyleChoice>
          ))}
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-xs text-muted-foreground">Position</p>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
            {(["top", "middle", "bottom"] as const).map((place) => (
              <button
                key={place}
                type="button"
                aria-pressed={Math.abs(item.y - TEXT_PLACES[place]) < 0.01}
                onClick={() => props.onPlace(TEXT_PLACES[place])}
                className={cn(
                  "rounded-md py-1.5 text-xs font-medium capitalize text-muted-foreground transition-colors",
                  Math.abs(item.y - TEXT_PLACES[place]) < 0.01 && "bg-background text-foreground",
                )}
              >
                {place}
              </button>
            ))}
          </div>
        </div>
        <Button onClick={props.onClose}>Done</Button>
      </div>
    </div>
  );
}

/** A small picture of each text preset, drawn in CSS. */
function TextPreview(props: { readonly preset: TextStyle }) {
  switch (props.preset) {
    case "headline":
      return (
        <span className="font-title text-[17px] font-extrabold tracking-tight text-white uppercase [text-shadow:0_0_2px_#000,0_0_2px_#000,0_2px_4px_rgb(0_0_0/0.6)]">
          3 tips
        </span>
      );
    case "label":
      return (
        <span className="rounded-full bg-white px-2.5 py-0.5 font-sans text-[11px] font-semibold text-[#171717] shadow">
          New video
        </span>
      );
    case "lower-third":
      return (
        <span className="flex items-stretch self-end justify-self-start overflow-hidden rounded-[3px] bg-white font-sans text-[11px] font-semibold text-[#171717] shadow">
          <span className="w-1 bg-[#dd41c6]" />
          <span className="px-2 py-1">Ada Lovelace</span>
        </span>
      );
    case "typewriter":
      return (
        <span className="rounded-md bg-black/60 px-2 py-0.5 font-title text-[12px] font-semibold text-white">
          Typing it ou<span className="animate-pulse">|</span>
        </span>
      );
  }
}

/** What a selected zoom offers: stronger, softer, punch or push, delete. */
function ZoomTools(props: {
  readonly zoom: ZoomItem | undefined;
  readonly onChange: (change: (zoom: ZoomItem) => ZoomItem | null) => void;
  readonly onDone: () => void;
}) {
  const { zoom } = props;
  if (!zoom) {
    return <Tool icon={Check} label="Done" onClick={props.onDone} />;
  }
  const scaled = (step: number) =>
    props.onChange((item) => ({
      ...item,
      scale:
        Math.round(Math.min(STRONGEST_ZOOM, Math.max(SOFTEST_ZOOM, item.scale + step)) * 100) / 100,
    }));
  return (
    <>
      <Tool
        icon={Plus}
        label="Stronger"
        disabled={zoom.scale >= STRONGEST_ZOOM}
        onClick={() => scaled(0.05)}
      />
      <Tool
        icon={Minus}
        label="Softer"
        disabled={zoom.scale <= SOFTEST_ZOOM}
        onClick={() => scaled(-0.05)}
      />
      <Tool
        icon={zoom.motion === "push" ? Zap : TrendingUp}
        label={zoom.motion === "push" ? "Punch in" : "Push in"}
        onClick={() =>
          props.onChange((item) => ({ ...item, motion: item.motion === "push" ? "punch" : "push" }))
        }
      />
      <Tool icon={Trash2} label="Delete" onClick={() => props.onChange(() => null)} />
      <Tool icon={Check} label="Done" onClick={props.onDone} />
    </>
  );
}

/** The caption presets, named as their data names them. */
const STYLE_CHOICES = CAPTION_STYLES.map((style) => ({
  style,
  label: CAPTION_PRESETS[style].label,
}));

/** Pick a caption style, or none, and where the captions sit. */
function CaptionSheet(props: {
  readonly captions: CaptionsItem | null;
  /** Why captions cannot be added, or null when they can. */
  readonly unavailable: string | null;
  readonly onStyle: (style: CaptionStyle | null) => void;
  readonly onPosition: (position: number) => void;
  readonly onClose: () => void;
}) {
  const current = props.captions;
  const blocked = props.unavailable !== null && !current;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Captions"
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onClick={(event) => event.target === event.currentTarget && props.onClose()}
    >
      <div className="flex w-full max-w-md flex-col gap-4 rounded-t-2xl border border-border bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
        <div className="flex items-center justify-between">
          <p className="font-medium">Captions</p>
          <button
            type="button"
            aria-label="Close"
            className="text-muted-foreground hover:text-foreground"
            onClick={props.onClose}
          >
            <X className="size-4" />
          </button>
        </div>
        {props.unavailable && !current ? (
          <p className="text-xs text-muted-foreground">{props.unavailable}</p>
        ) : null}
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Caption style">
          <StyleChoice label="None" checked={current === null} onClick={() => props.onStyle(null)}>
            <span className="text-[11px] text-muted-foreground">No captions</span>
          </StyleChoice>
          {STYLE_CHOICES.map((choice) => (
            <StyleChoice
              key={choice.style}
              label={choice.label}
              checked={current?.preset === choice.style}
              disabled={blocked}
              onClick={() => props.onStyle(choice.style)}
            >
              <StylePreview style={choice.style} />
            </StyleChoice>
          ))}
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-xs text-muted-foreground">Position</p>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
            {(["top", "middle", "bottom"] as const).map((place) => (
              <button
                key={place}
                type="button"
                disabled={!current}
                aria-pressed={current?.position === CAPTION_POSITIONS[place]}
                onClick={() => props.onPosition(CAPTION_POSITIONS[place])}
                className={cn(
                  "rounded-md py-1.5 text-xs font-medium capitalize text-muted-foreground transition-colors disabled:opacity-40",
                  current?.position === CAPTION_POSITIONS[place] && "bg-background text-foreground",
                )}
              >
                {place}
              </button>
            ))}
          </div>
        </div>
        <Button onClick={props.onClose}>Done</Button>
      </div>
    </div>
  );
}

function StyleChoice(props: {
  readonly label: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.checked}
      disabled={props.disabled}
      onClick={props.onClick}
      className={cn(
        "flex flex-col gap-1.5 rounded-xl border border-border p-2 text-left transition-colors hover:border-foreground/40 disabled:pointer-events-none disabled:opacity-40",
        props.checked && "border-foreground ring-1 ring-foreground",
      )}
    >
      <span className="grid h-14 place-items-center overflow-hidden rounded-lg bg-[linear-gradient(160deg,#3a3f4a,#15171c)] px-2">
        {props.children}
      </span>
      <span className="text-xs font-medium">{props.label}</span>
    </button>
  );
}

/** A small picture of each style, drawn in CSS. */
function StylePreview(props: { readonly style: CaptionStyle }) {
  switch (props.style) {
    case "pop":
      return (
        <span className="font-title text-[15px] font-extrabold tracking-tight text-white uppercase [text-shadow:0_0_2px_#000,0_0_2px_#000,0_2px_4px_rgb(0_0_0/0.6)]">
          Talk <span className="text-[#ffd84d]">to</span> me
        </span>
      );
    case "clean":
      return (
        <span className="rounded-md bg-black/60 px-2 py-1 font-sans text-[11px] font-semibold text-white">
          Talk to <span className="opacity-50">the camera</span>
        </span>
      );
    case "highlight":
      return (
        <span className="font-title text-[14px] font-bold text-white">
          Talk <span className="rounded-[4px] bg-[#dd41c6] px-1">to</span> me
        </span>
      );
  }
}

/** Change a caption's or a text item's words. */
function TextSheet(props: {
  readonly title: string;
  readonly hint: string;
  readonly text: string;
  readonly onSave: (text: string) => void;
  readonly onClose: () => void;
}) {
  const [value, setValue] = useState(props.text);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={props.title}
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onClick={(event) => event.target === event.currentTarget && props.onClose()}
    >
      <form
        className="flex w-full max-w-md flex-col gap-3 rounded-t-2xl border border-border bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-2xl"
        onSubmit={(event) => {
          event.preventDefault();
          props.onSave(value);
        }}
      >
        <label htmlFor="caption-text" className="font-medium">
          {props.title}
        </label>
        <input
          id="caption-text"
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
          value={value}
          maxLength={400}
          onChange={(event) => setValue(event.target.value)}
          className="h-10 rounded-lg border border-border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <p className="text-xs text-muted-foreground">{props.hint}</p>
        <div className="flex gap-2">
          <Button type="submit" className="flex-1">
            Save
          </Button>
          <Button type="button" variant="outline" onClick={props.onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}

/**
 * The export size: 720p, 1080p, or the original, offered only when smaller than
 * the original. On a plan capped at 1080p, an original above it is shown but off.
 */
function SizePicker(props: {
  readonly width: number;
  readonly height: number;
  readonly value: ExportSize;
  readonly capped: boolean;
  readonly onChange: (size: ExportSize) => void;
}) {
  const short = Math.min(props.width, props.height);
  const sourceLocked = props.capped && short > 1080;
  return (
    <select
      aria-label="Export size"
      value={props.value}
      onChange={(event) => props.onChange(event.target.value as ExportSize)}
      className="cursor-pointer rounded-md bg-transparent px-1 py-1 text-xs font-semibold outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
    >
      {short > 720 ? (
        <option className="bg-card" value="720p">
          720p
        </option>
      ) : null}
      {short > 1080 ? (
        <option className="bg-card" value="1080p">
          1080p
        </option>
      ) : null}
      <option className="bg-card" value="source" disabled={sourceLocked}>
        {resolution(props.width, props.height)}
        {sourceLocked ? " with Pro" : ""}
      </option>
    </select>
  );
}

/** The size to export: the choice, with the original capped at 1080p on plans without 4K. */
function capExportSize(
  size: ExportSize,
  source: { readonly width: number | null; readonly height: number | null } | undefined,
  capped: boolean,
): ExportSize {
  if (!capped || size !== "source") {
    return size;
  }
  if (source?.width && source.height && Math.min(source.width, source.height) <= 1080) {
    return size;
  }
  return "1080p";
}

function defaultExportSize(
  source: { readonly width: number | null; readonly height: number | null } | undefined,
): ExportSize {
  if (!source?.width || !source.height) {
    return "1080p";
  }
  return Math.min(source.width, source.height) > 1080 ? "1080p" : "source";
}

/** A file name from the project name: letters, digits, spaces and dashes. */
function fileName(name: string): string {
  return (
    name
      .replace(/[^\p{L}\p{N} _-]+/gu, "")
      .trim()
      .slice(0, 80) || "video"
  );
}

function TimeLabel(props: { readonly clock: TimeStore; readonly total: number }) {
  const time = useSyncExternalStore(props.clock.subscribe, props.clock.time, () => 0);
  const tenth = Math.floor((Math.max(0, time) % 1) * 10);
  return (
    <div className="flex flex-1 flex-col items-center font-mono text-[11px] leading-tight tabular-nums">
      <span>
        {clockLabel(time)}
        <span className="text-muted-foreground">.{tenth}</span>
      </span>
      <span className="text-muted-foreground">{clockLabel(props.total)}</span>
    </div>
  );
}

function Toast(props: {
  readonly tone: "error" | "info";
  readonly children: ReactNode;
  readonly onClose?: () => void;
}) {
  return (
    <div
      role={props.tone === "error" ? "alert" : "status"}
      className={cn(
        "pointer-events-auto flex w-full max-w-md items-start gap-2 rounded-xl border p-3 text-xs shadow-lg",
        props.tone === "error"
          ? "border-destructive/40 bg-card text-destructive"
          : "border-border bg-card text-muted-foreground",
      )}
    >
      <span className="min-w-0 flex-1">{props.children}</span>
      {props.onClose ? (
        <button type="button" aria-label="Dismiss" onClick={props.onClose}>
          <X className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

function saveLabel(save: Save): string {
  switch (save) {
    case "saved":
      return "Saved";
    case "saving":
      return "Saving…";
    case "unsaved":
      return "Unsaved";
    case "failed":
      return "Not saved";
  }
}

/** The export's size class, as phone editors label it: 720p, 1080p, 4K. */
function resolution(width: number, height: number): string {
  const short = Math.min(width, height);
  return short >= 2160 ? "4K" : short >= 1440 ? "2K" : `${short}p`;
}

function precise(value: number): string {
  const total = Math.max(0, value);
  const minutes = Math.floor(total / 60);
  const rest = total - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${rest.toFixed(2).padStart(5, "0")}`;
}

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong.";
}
