// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import {
  ArrowCounterClockwiseIcon,
  ArrowLeftIcon,
  ArrowLineLeftIcon,
  ArrowLineRightIcon,
  ArrowRightIcon,
  ArrowUUpLeftIcon,
  ArrowUUpRightIcon,
  CaretDoubleLeftIcon,
  CaretDoubleRightIcon,
  CaretLeftIcon,
  CircleNotchIcon,
  ClosedCaptioningIcon,
  DownloadSimpleIcon,
  CornersOutIcon,
  EyeIcon,
  GaugeIcon,
  ImageIcon,
  MusicNotesIcon,
  PictureInPictureIcon,
  SpeakerHighIcon,
  SquareSplitVerticalIcon,
  EyeSlashIcon,
  LightningIcon,
  MinusIcon,
  PaletteIcon,
  PauseIcon,
  PencilSimpleIcon,
  PlayIcon,
  PlusCircleIcon,
  PlusIcon,
  ScissorsIcon,
  SlidersHorizontalIcon,
  TextTIcon,
  TrashIcon,
  TrendUpIcon,
  XIcon,
  type Icon,
} from "@phosphor-icons/react";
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
  ID_PREFIX,
  TRACK_NAMES,
  addItems,
  captionWordsFrom,
  captionsItem,
  renderPlan,
  replaceCaptionText,
  replaceItem,
  setCaptions,
  DEFAULT_IMAGE_BOX,
  DEFAULT_MUSIC_VOLUME,
  MAX_IMAGE_SCALE,
  MIN_IMAGE_SCALE,
  SPEED_STEPS,
  TEXT_PRESETS,
  TEXT_STYLES,
  allItems,
  freshIds,
  textDraft,
  type AudioItem,
  type CaptionStyle,
  type CaptionsItem,
  type ImageItem,
  type ImageLayout,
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
import { Button } from "@invook/ui/components/button";
import { cn } from "@invook/ui/lib/utils";
import { LayerOverlay } from "@/components/editor/layer-overlay";
import {
  Timeline,
  clockLabel,
  spanHolding,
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
  uploadMedia,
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
  setSpeed,
  speedOf,
  splitSpan,
  stepFrames,
  stretchPlace,
  stretchesOf,
  type Cut,
  type Span,
} from "@/lib/cut-model";
import type { ExportSize } from "@/lib/export-plan";
import { PreviewEngine } from "@/lib/preview-engine";
import { PictureCache, SoundPlayer } from "@/lib/sound-player";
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
  // Cut parts fold to a red mark, as a phone editor shows a clean timeline; Cut parts shows them.
  const [showRemoved, setShowRemoved] = useState(false);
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
  const [timelineHeight, setTimelineHeight] = useTimelineHeight();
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
  const [speedSheet, setSpeedSheet] = useState(false);
  const [volumeFor, setVolumeFor] = useState<string | null>(null);
  /** The picture or sound file being sent, by name. */
  const [sending, setSending] = useState<string | null>(null);
  const pictureInput = useRef<HTMLInputElement>(null);
  const soundInput = useRef<HTMLInputElement>(null);
  const [pictures, setPictures] = useState<ReadonlyMap<string, ImageBitmap>>(new Map());
  const pictureCache = useRef<PictureCache | null>(null);
  const soundPlayer = useRef<SoundPlayer | null>(null);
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
    // A tab still loading in the background can report no width yet.
    const width = (timelineBox.current?.clientWidth || 390) * 0.86;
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
  /** Each uploaded picture's and sound file's link, by asset id. */
  const mediaUrls = useMemo(
    () => new Map((editor?.media ?? []).map((media) => [media.assetId, media.url])),
    [editor],
  );

  // Pictures load once each; the overlay redraws as each one arrives.
  useEffect(() => {
    const cache = new PictureCache(() => setPictures(new Map(cache.ready)));
    pictureCache.current = cache;
    return () => {
      cache.dispose();
      pictureCache.current = null;
    };
  }, []);
  useEffect(() => {
    pictureCache.current?.want(
      livePlan.overlays.flatMap((overlay) => {
        const url = overlay.kind === "image" ? mediaUrls.get(overlay.item.assetId) : undefined;
        return overlay.kind === "image" && url ? [{ assetId: overlay.item.assetId, url }] : [];
      }),
    );
  }, [livePlan, mediaUrls]);

  // Music and voiceovers play beside the video elements, in step with the playhead.
  const playingRef = useRef(false);
  playingRef.current = playing;
  const mutedRef = useRef(false);
  mutedRef.current = muted;
  useEffect(() => {
    const player = new SoundPlayer();
    soundPlayer.current = player;
    return () => {
      player.destroy();
      soundPlayer.current = null;
    };
  }, []);
  useEffect(() => {
    soundPlayer.current?.setSounds(livePlan.sounds, mediaUrls);
    soundPlayer.current?.sync(clock.time(), playingRef.current, mutedRef.current);
  }, [livePlan, mediaUrls, clock]);
  useEffect(
    () =>
      clock.subscribe(() =>
        soundPlayer.current?.sync(clock.time(), playingRef.current, mutedRef.current),
      ),
    [clock],
  );
  useEffect(() => {
    soundPlayer.current?.sync(clock.time(), playing, muted);
  }, [clock, playing, muted]);
  const layerRows = useMemo(() => rowsOf(livePlan), [livePlan]);
  const captions = useMemo(() => captionsItem(layers), [layers]);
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

  /** Send a picture or sound file to the project, then learn its link. Null when it failed. */
  const sendMedia = useCallback(
    async (file: File, kind: "image" | "audio"): Promise<string | null> => {
      if (!token || !projectId) {
        return null;
      }
      setSending(file.name);
      try {
        const assetId = await uploadMedia(token, projectId, file, kind);
        const fresh = await fetchEditor(token, projectId);
        setLoad((current) =>
          current.state === "ready"
            ? { state: "ready", editor: { ...current.editor, media: fresh.media } }
            : current,
        );
        return assetId;
      } catch (error) {
        setNotice(`${file.name} could not be added: ${message(error)}`);
        return null;
      } finally {
        setSending(null);
      }
    },
    [token, projectId],
  );

  /** Put an uploaded picture over the video at the playhead, as a 50/50 to start with. */
  const addPicture = useCallback(
    async (file: File) => {
      engine.current?.pause();
      const placed = placeCut(committedRef.current);
      const found = outputToSource(placed, engine.current?.currentTime() ?? 0);
      const source = found ? sourceById.get(found.span.sourceId) : undefined;
      if (!found || !source) {
        return;
      }
      const assetId = await sendMedia(file, "image");
      if (!assetId) {
        return;
      }
      const start = Math.max(0, Math.min(found.time, source.durationSeconds - 1));
      // About four seconds of the finished video, at the piece's speed.
      const end = Math.min(source.durationSeconds, start + 4 * found.span.speed);
      const [id] = freshIds(
        allItems(layersRef.current).map((item) => item.id),
        ID_PREFIX.image,
      );
      const item: ImageItem = {
        id: id!,
        kind: "image",
        assetId,
        name: file.name.slice(0, 120),
        sourceId: found.span.sourceId,
        start: Math.round(start * 1000) / 1000,
        end: Math.round(end * 1000) / 1000,
        layout: "top",
        ...DEFAULT_IMAGE_BOX,
      };
      commitLayers(addItems(layersRef.current, [item], { trackName: TRACK_NAMES.image }), {
        kind: "item",
        id: item.id,
      });
    },
    [commitLayers, sendMedia, sourceById],
  );

  /** Lay an uploaded sound file (music, a voiceover) under the video from the playhead. */
  const addSound = useCallback(
    async (file: File) => {
      engine.current?.pause();
      const total = cutDuration(committedRef.current);
      const now = engine.current?.currentTime() ?? 0;
      const at = now >= total - 0.5 ? 0 : Math.round(now * 1000) / 1000;
      const seconds = await soundLength(file);
      if (!seconds) {
        setNotice(`${file.name} could not be read as sound.`);
        return;
      }
      const assetId = await sendMedia(file, "audio");
      if (!assetId) {
        return;
      }
      const [id] = freshIds(
        allItems(layersRef.current).map((item) => item.id),
        ID_PREFIX.audio,
      );
      const item: AudioItem = {
        id: id!,
        kind: "audio",
        assetId,
        name: file.name.slice(0, 120),
        at,
        from: 0,
        length: Math.round(Math.max(0.1, Math.min(seconds, total - at)) * 1000) / 1000,
        volume: DEFAULT_MUSIC_VOLUME,
      };
      commitLayers(addItems(layersRef.current, [item], { trackName: TRACK_NAMES.audio }), {
        kind: "item",
        id: item.id,
      });
    },
    [commitLayers, sendMedia],
  );

  /** Start an audio item at the playhead, or end it there. */
  const soundEdge = useCallback(
    (id: string, side: "start" | "end") => {
      const now = Math.round((engine.current?.currentTime() ?? 0) * 1000) / 1000;
      updateItem<AudioItem>(id, (sound) => {
        if (side === "start") {
          return { ...sound, at: now };
        }
        if (now <= sound.at + 0.2) {
          setNotice("The sound has to end after it starts: move the playhead later.");
          return sound;
        }
        return { ...sound, length: Math.round((now - sound.at) * 1000) / 1000 };
      });
    },
    [updateItem],
  );

  /** Start or end a text or motion item where the playhead is, if it is in the same take. */
  const itemEdge = useCallback(
    (id: string, side: "start" | "end") => {
      const item = allItems(layersRef.current).find((candidate) => candidate.id === id);
      const found = outputToSource(
        placeCut(committedRef.current),
        engine.current?.currentTime() ?? 0,
      );
      if ((item?.kind !== "text" && item?.kind !== "motion" && item?.kind !== "image") || !found) {
        return;
      }
      const what = item.kind === "image" ? "picture" : item.kind === "text" ? "text" : "motion";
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
      updateItem<TextItem | MotionItem | ImageItem>(id, (span) => ({ ...span, [side]: time }));
    },
    [updateItem],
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

  /** Split the piece under the playhead in two, and select the part after the split. */
  const splitAtPlayhead = useCallback(() => {
    const found = outputToSource(
      placeCut(committedRef.current),
      engine.current?.currentTime() ?? 0,
    );
    if (!found) {
      return;
    }
    engine.current?.pause();
    const next = splitSpan(committedRef.current, found.span.sourceId, found.time);
    if (!next) {
      setNotice("Move the playhead further inside a piece to split it there.");
      return;
    }
    const at = Math.round(found.time * 1000) / 1000;
    const index = (next.kept[found.span.sourceId] ?? []).findIndex(
      (span) => Math.abs(span.start - at) < 0.0005,
    );
    commit(next, index === -1 ? null : { kind: "kept", sourceId: found.span.sourceId, index });
  }, [commit]);

  /** Play the selected piece's stretch one place earlier or later, keeping the piece selected. */
  const moveSelected = useCallback(
    (sourceId: string, index: number, step: -1 | 1) => {
      const before = committedRef.current;
      const span = before.kept[sourceId]?.[index];
      const next = moveStretch(before, sourceId, index, step);
      if (!span || next === before) {
        return;
      }
      // Moving can renumber the piece among its take's spans; find it again by its middle.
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
      const spans = next.kept[selection.sourceId] ?? [];
      const moved = spanHolding(spans, selection.side, span);
      const index = moved ? spans.indexOf(moved) : -1;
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
          media: editor.media,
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
      <header className="flex h-14 shrink-0 items-center gap-1.5 px-2 sm:px-4">
        <Link
          href="/dashboard"
          aria-label="Close the editor"
          className="grid size-10 place-items-center rounded-full text-foreground hover:bg-white/10"
        >
          <XIcon className="size-6" />
        </Link>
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
        <button
          type="button"
          className="h-8 rounded-lg bg-white px-3.5 text-[13px] font-semibold text-black transition-colors hover:bg-white/90 disabled:opacity-40"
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
        </button>
      </header>

      <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex flex-col items-center gap-2 px-3">
        {notice ? (
          <Toast tone="error" onClose={() => setNotice(null)}>
            {notice}
          </Toast>
        ) : null}
        {load.state === "failed" ? <Toast tone="error">{load.message}</Toast> : null}
        {sending ? (
          <Toast tone="info">
            <span className="flex items-center gap-2">
              <CircleNotchIcon className="size-4 shrink-0 animate-spin" />
              Adding {sending}…
            </span>
          </Toast>
        ) : null}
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
          className="relative h-full max-w-full overflow-hidden rounded-xl bg-black shadow-[0_8px_40px_rgb(0_0_0/0.5)]"
          style={{ aspectRatio: aspect }}
        >
          <video ref={videoA} className="absolute inset-0 size-full object-contain" />
          <video ref={videoB} className="absolute inset-0 size-full object-contain" />
          <LayerOverlay
            clock={clock}
            overlays={plan.overlays}
            zooms={plan.zooms}
            pictures={pictures}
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
              <CircleNotchIcon className="size-7 animate-spin" />
            </span>
          ) : null}
        </div>
      </section>

      {/* Time, play and undo span the full width, so play sits over the playhead. */}
      <div className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-3 sm:px-4">
        <TimeLabel clock={clock} total={finished} />
        <button
          type="button"
          className="grid size-11 place-items-center rounded-full hover:bg-white/10 disabled:opacity-40"
          aria-label={playing ? "Pause" : "Play"}
          onClick={() => engine.current?.toggle()}
          disabled={!editor || busy || finished <= 0}
        >
          {playing ? (
            <PauseIcon weight="fill" className="size-7" />
          ) : (
            <PlayIcon weight="fill" className="size-7" />
          )}
        </button>
        <div className="flex justify-end">
          <button
            type="button"
            className="grid size-10 place-items-center rounded-full hover:bg-white/10 disabled:opacity-30"
            onClick={undo}
            disabled={history.current.past.length === 0 || busy}
            aria-label="Undo"
          >
            <ArrowUUpLeftIcon className="size-[22px]" />
          </button>
          <button
            type="button"
            className="grid size-10 place-items-center rounded-full hover:bg-white/10 disabled:opacity-30"
            onClick={redo}
            disabled={history.current.future.length === 0 || busy}
            aria-label="Redo"
          >
            <ArrowUUpRightIcon className="size-[22px]" />
          </button>
        </div>
      </div>

      <div ref={timelineBox} className="relative shrink-0">
        <ResizeHandle
          height={timelineHeight}
          measure={() => timelineBox.current?.offsetHeight ?? 0}
          onChange={setTimelineHeight}
        />
        {editor ? (
          <Timeline
            height={timelineHeight}
            cut={cut}
            sources={sources}
            pixelsPerSecond={zoom}
            showRemoved={showRemoved}
            selection={selection}
            clock={clock}
            muted={muted}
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
          <div className="mx-4 h-[126px] animate-pulse rounded-lg bg-muted/40" />
        )}
        {cutting.state === "running" ? (
          <div className="absolute inset-0 grid place-items-center bg-background/85 backdrop-blur-sm">
            <p className="flex items-center gap-2 px-4 text-center text-sm font-medium">
              <CircleNotchIcon className="size-4 shrink-0 animate-spin" />
              {editor?.readsStory
                ? "Cutting silences, filler words, pauses and retakes, and putting the story in order"
                : "Cutting silences, filler words and pauses"}
              {cutting.videos > 1 ? ` from ${cutting.videos} videos` : ""}…
            </p>
          </div>
        ) : null}
      </div>

      <footer className="shrink-0 pb-[env(safe-area-inset-bottom)]">
        {selection ? (
          <p className="truncate px-4 pt-1 text-center text-[11px] text-muted-foreground">
            {describe(selection, committed, sourceById, allItems(layers))}
          </p>
        ) : null}
        <nav
          aria-label="Edit"
          className="flex items-stretch gap-0.5 overflow-x-auto px-2 pt-1.5 pb-2 [scrollbar-width:none] sm:justify-center [&::-webkit-scrollbar]:hidden"
        >
          {selection ? (
            <>
              <button
                type="button"
                aria-label="Back"
                className="grid w-10 shrink-0 place-items-center rounded-lg text-foreground hover:bg-white/5"
                onClick={() => setSelection(null)}
              >
                <CaretLeftIcon className="size-6" />
              </button>
              <span aria-hidden className="my-2 mr-1 w-px shrink-0 bg-white/10" />
            </>
          ) : null}
          {selection?.kind === "gap" ? (
            <Tool
              icon={ArrowCounterClockwiseIcon}
              label="Restore"
              onClick={() => restore(selection.sourceId, selection.gap)}
            />
          ) : selection?.kind === "caption" ? (
            <>
              <Tool
                icon={PencilSimpleIcon}
                label="Edit"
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
              <Tool icon={PaletteIcon} label="Style" onClick={() => setCaptionSheet(true)} />
              <Tool
                icon={EyeSlashIcon}
                label="Hide"
                onClick={() => rewordCaption(selection.itemId, selection.start, "")}
              />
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
              onVolume={(item) => setVolumeFor(item.id)}
              onSoundEdge={(side) => soundEdge(selection.id, side)}
            />
          ) : selection ? (
            <>
              <Tool icon={ScissorsIcon} label="Split" disabled={busy} onClick={splitAtPlayhead} />
              <Tool
                icon={GaugeIcon}
                label={(() => {
                  const piece = committed.pieces.find(
                    (item) =>
                      item.sourceId === selection.sourceId &&
                      item.start === committed.kept[selection.sourceId]?.[selection.index]?.start,
                  );
                  const speed = piece ? speedOf(piece) : 1;
                  return speed === 1 ? "Speed" : `${speed}×`;
                })()}
                disabled={busy}
                onClick={() => setSpeedSheet(true)}
              />
              {selection.kind === "edge" ? (
                <>
                  <Tool icon={ArrowLeftIcon} label="−1 frame" onClick={() => nudgeEdge(-1)} />
                  <Tool icon={ArrowRightIcon} label="+1 frame" onClick={() => nudgeEdge(1)} />
                </>
              ) : (
                <>
                  <Tool
                    icon={ArrowLineLeftIcon}
                    label="Trim start"
                    onClick={() => setSelection({ ...selection, kind: "edge", side: "start" })}
                  />
                  <Tool
                    icon={ArrowLineRightIcon}
                    label="Trim end"
                    onClick={() => setSelection({ ...selection, kind: "edge", side: "end" })}
                  />
                </>
              )}
              <Tool
                icon={TrashIcon}
                label="Delete"
                onClick={() => removePiece(selection.sourceId, selection.index)}
              />
              {stretches > 1 ? (
                <>
                  <Tool
                    icon={CaretDoubleLeftIcon}
                    label="Earlier"
                    disabled={stretchPlace(committed, selection.sourceId, selection.index) <= 0}
                    onClick={() => moveSelected(selection.sourceId, selection.index, -1)}
                  />
                  <Tool
                    icon={CaretDoubleRightIcon}
                    label="Later"
                    disabled={
                      stretchPlace(committed, selection.sourceId, selection.index) >= stretches - 1
                    }
                    onClick={() => moveSelected(selection.sourceId, selection.index, 1)}
                  />
                </>
              ) : null}
            </>
          ) : (
            <>
              <Tool icon={PlusCircleIcon} label="Add video" href={addHref} />
              <Tool
                icon={ScissorsIcon}
                label="Split"
                disabled={!editor || busy || finished <= 0}
                onClick={splitAtPlayhead}
              />
              <Tool
                icon={ClosedCaptioningIcon}
                label="Captions"
                active={captions !== null}
                disabled={!editor || busy}
                onClick={() => setCaptionSheet(true)}
              />
              <Tool
                icon={TextTIcon}
                label="Text"
                disabled={!editor || busy || finished <= 0}
                onClick={addText}
              />
              <Tool
                icon={ImageIcon}
                label="Overlay"
                disabled={!editor || busy || finished <= 0 || sending !== null}
                onClick={() => pictureInput.current?.click()}
              />
              <Tool
                icon={MusicNotesIcon}
                label="Audio"
                disabled={!editor || busy || finished <= 0 || sending !== null}
                onClick={() => soundInput.current?.click()}
              />
              <Tool
                icon={showRemoved ? EyeSlashIcon : EyeIcon}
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
            </>
          )}
        </nav>
        <input
          ref={pictureInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) {
              void addPicture(file);
            }
          }}
        />
        <input
          ref={soundInput}
          type="file"
          accept="audio/*"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) {
              void addSound(file);
            }
          }}
        />
      </footer>

      {speedSheet && selection && (selection.kind === "kept" || selection.kind === "edge") ? (
        <SpeedSheet
          speed={(() => {
            const start = committed.kept[selection.sourceId]?.[selection.index]?.start;
            const piece = committed.pieces.find(
              (item) => item.sourceId === selection.sourceId && item.start === start,
            );
            return piece ? speedOf(piece) : 1;
          })()}
          onPick={(speed, everywhere) => {
            const target = { sourceId: selection.sourceId, index: selection.index };
            const next = setSpeed(committedRef.current, speed, everywhere ? undefined : target);
            commit(next, { kind: "kept", ...target });
          }}
          onClose={() => setSpeedSheet(false)}
        />
      ) : null}

      {volumeFor
        ? (() => {
            const item = allItems(layers).find((candidate) => candidate.id === volumeFor);
            return item?.kind === "audio" ? (
              <VolumeSheet
                item={item}
                onChange={(volume) =>
                  updateItem<AudioItem>(item.id, (sound) => ({ ...sound, volume }))
                }
                onClose={() => setVolumeFor(null)}
              />
            ) : null;
          })()
        : null}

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
    if (item?.kind === "image") {
      return `${item.name} · ${item.layout === "top" ? "50/50, you below" : item.layout === "full" ? "full screen" : "in a box"} · it stays with its words when you trim`;
    }
    if (item?.kind === "audio") {
      return `${item.name} · ${item.length.toFixed(1)}s from ${clockLabel(item.at)} · ${Math.round(item.volume * 100)}% · it plays on over cuts`;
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
  readonly icon: Icon;
  readonly label: string;
  readonly onClick?: () => void;
  readonly href?: string;
  readonly disabled?: boolean;
  readonly active?: boolean;
}) {
  const Icon = props.icon;
  const className = cn(
    "flex min-w-[58px] shrink-0 flex-col items-center gap-1 rounded-lg px-1.5 pt-1.5 pb-1 text-[11px] font-medium text-foreground/90 transition-colors hover:bg-white/5 hover:text-foreground disabled:pointer-events-none disabled:opacity-35",
    props.active && "text-[oklch(0.87_0.17_92)] hover:text-[oklch(0.87_0.17_92)]",
  );
  const body = (
    <>
      <Icon className="size-5" weight={props.active ? "fill" : "regular"} />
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
              <CircleNotchIcon className="size-4 animate-spin" />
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
                    <DownloadSimpleIcon data-icon="inline-start" />
                    Download
                  </a>
                ) : (
                  <a
                    href={`${exporting.video.url}${exporting.video.url.includes("?") ? "&" : "?"}download=1`}
                  >
                    <DownloadSimpleIcon data-icon="inline-start" />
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
    speed: span.speed,
  }));
}

/** The timeline's layer rows: one per track, with its items placed through the cut. */
function rowsOf(plan: RenderPlan): LayerRow[] {
  return plan.tracks.map((row) => ({
    trackId: row.track.id,
    name: row.track.name,
    overlays: row.overlays,
    zooms: row.zooms,
    sounds: row.sounds,
  }));
}

const SMALLEST_TEXT = 0.5;
const LARGEST_TEXT = 2;

/** What a selected layer item offers, by its kind. The back button leaves it. */
function ItemTools(props: {
  readonly item: LayerItem | undefined;
  readonly onChange: <T extends LayerItem>(change: (item: T) => T | null) => void;
  readonly onEditText: (item: TextItem) => void;
  readonly onStyle: (item: TextItem) => void;
  readonly onEdge: (side: "start" | "end") => void;
  readonly onSettings: (item: MotionItem) => void;
  readonly onVolume: (item: AudioItem) => void;
  readonly onSoundEdge: (side: "start" | "end") => void;
}) {
  const { item } = props;
  if (item?.kind === "zoom") {
    return <ZoomTools zoom={item} onChange={props.onChange} />;
  }
  if (item?.kind === "image") {
    const layout = (next: ImageLayout) =>
      props.onChange<ImageItem>((picture) => ({ ...picture, layout: next }));
    const sized = (step: number) =>
      props.onChange<ImageItem>((picture) => ({
        ...picture,
        scale:
          Math.round(
            Math.min(MAX_IMAGE_SCALE, Math.max(MIN_IMAGE_SCALE, picture.scale + step)) * 10,
          ) / 10,
      }));
    return (
      <>
        <Tool
          icon={SquareSplitVerticalIcon}
          label="50/50"
          active={item.layout === "top"}
          onClick={() => layout("top")}
        />
        <Tool
          icon={CornersOutIcon}
          label="Full"
          active={item.layout === "full"}
          onClick={() => layout("full")}
        />
        <Tool
          icon={PictureInPictureIcon}
          label="Box"
          active={item.layout === "box"}
          onClick={() => layout("box")}
        />
        {item.layout === "box" ? (
          <>
            <Tool
              icon={PlusIcon}
              label="Bigger"
              disabled={item.scale >= MAX_IMAGE_SCALE}
              onClick={() => sized(0.1)}
            />
            <Tool
              icon={MinusIcon}
              label="Smaller"
              disabled={item.scale <= MIN_IMAGE_SCALE}
              onClick={() => sized(-0.1)}
            />
          </>
        ) : null}
        <Tool icon={ArrowLineLeftIcon} label="Start here" onClick={() => props.onEdge("start")} />
        <Tool icon={ArrowLineRightIcon} label="End here" onClick={() => props.onEdge("end")} />
        <Tool icon={TrashIcon} label="Delete" onClick={() => props.onChange(() => null)} />
      </>
    );
  }
  if (item?.kind === "audio") {
    return (
      <>
        <Tool
          icon={SpeakerHighIcon}
          label={`${Math.round(item.volume * 100)}%`}
          onClick={() => props.onVolume(item)}
        />
        <Tool
          icon={ArrowLineLeftIcon}
          label="Start here"
          onClick={() => props.onSoundEdge("start")}
        />
        <Tool icon={ArrowLineRightIcon} label="End here" onClick={() => props.onSoundEdge("end")} />
        <Tool icon={TrashIcon} label="Delete" onClick={() => props.onChange(() => null)} />
      </>
    );
  }
  if (item?.kind === "motion") {
    return (
      <>
        <Tool
          icon={SlidersHorizontalIcon}
          label="Settings"
          disabled={item.params.length === 0}
          onClick={() => props.onSettings(item)}
        />
        <Tool icon={ArrowLineLeftIcon} label="Start here" onClick={() => props.onEdge("start")} />
        <Tool icon={ArrowLineRightIcon} label="End here" onClick={() => props.onEdge("end")} />
        <Tool icon={TrashIcon} label="Delete" onClick={() => props.onChange(() => null)} />
      </>
    );
  }
  if (item?.kind !== "text") {
    return null;
  }
  const sized = (step: number) =>
    props.onChange<TextItem>((text) => ({
      ...text,
      scale:
        Math.round(Math.min(LARGEST_TEXT, Math.max(SMALLEST_TEXT, text.scale + step)) * 10) / 10,
    }));
  return (
    <>
      <Tool icon={PencilSimpleIcon} label="Edit" onClick={() => props.onEditText(item)} />
      <Tool icon={PaletteIcon} label="Style" onClick={() => props.onStyle(item)} />
      <Tool icon={ArrowLineLeftIcon} label="Start here" onClick={() => props.onEdge("start")} />
      <Tool icon={ArrowLineRightIcon} label="End here" onClick={() => props.onEdge("end")} />
      <Tool
        icon={PlusIcon}
        label="Bigger"
        disabled={item.scale >= LARGEST_TEXT}
        onClick={() => sized(0.1)}
      />
      <Tool
        icon={MinusIcon}
        label="Smaller"
        disabled={item.scale <= SMALLEST_TEXT}
        onClick={() => sized(-0.1)}
      />
      <Tool icon={TrashIcon} label="Delete" onClick={() => props.onChange(() => null)} />
    </>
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
            <XIcon className="size-4" />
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
/** How loud an audio item plays under the video's own sound. */
function VolumeSheet(props: {
  readonly item: AudioItem;
  readonly onChange: (volume: number) => void;
  readonly onClose: () => void;
}) {
  const [draft, setDraft] = useState(Math.round(props.item.volume * 100));
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Volume"
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onClick={(event) => event.target === event.currentTarget && props.onClose()}
    >
      <div className="flex w-full max-w-md flex-col gap-4 rounded-t-2xl border border-border bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
        <div className="flex items-center justify-between">
          <p className="min-w-0 truncate font-medium">Volume · {props.item.name}</p>
          <button
            type="button"
            aria-label="Close"
            className="text-muted-foreground hover:text-foreground"
            onClick={props.onClose}
          >
            <XIcon className="size-4" />
          </button>
        </div>
        <label className="flex items-center gap-3 text-sm">
          <SpeakerHighIcon className="size-5 shrink-0 text-muted-foreground" />
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={draft}
            aria-label="Volume"
            className="w-full accent-[oklch(0.87_0.17_92)]"
            onChange={(event) => setDraft(Number(event.target.value))}
            onPointerUp={() => props.onChange(draft / 100)}
            onKeyUp={() => props.onChange(draft / 100)}
          />
          <span className="w-10 text-right font-mono tabular-nums">{draft}%</span>
        </label>
        <p className="text-xs text-muted-foreground">
          About 30% sits music under a voice. A voiceover usually wants 100%.
        </p>
        <Button
          onClick={() => {
            props.onChange(draft / 100);
            props.onClose();
          }}
        >
          Done
        </Button>
      </div>
    </div>
  );
}

/** How long a sound file plays, read by the browser, or null when it cannot read it. */
function soundLength(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const done = (seconds: number | null) => {
      URL.revokeObjectURL(url);
      resolve(seconds);
    };
    audio.preload = "metadata";
    audio.onloadedmetadata = () =>
      done(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null);
    audio.onerror = () => done(null);
    audio.src = url;
  });
}

/**
 * How fast the selected piece plays, or every piece. The voice keeps its pitch
 * in the preview and the export, and captions and text follow the new timing.
 */
function SpeedSheet(props: {
  readonly speed: number;
  readonly onPick: (speed: number, everywhere: boolean) => void;
  readonly onClose: () => void;
}) {
  const [everywhere, setEverywhere] = useState(false);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Speed"
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onClick={(event) => event.target === event.currentTarget && props.onClose()}
    >
      <div className="flex w-full max-w-md flex-col gap-4 rounded-t-2xl border border-border bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
        <div className="flex items-center justify-between">
          <p className="font-medium">Speed</p>
          <button
            type="button"
            aria-label="Close"
            className="text-muted-foreground hover:text-foreground"
            onClick={props.onClose}
          >
            <XIcon className="size-4" />
          </button>
        </div>
        <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Speed">
          {SPEED_STEPS.map((speed) => (
            <button
              key={speed}
              type="button"
              role="radio"
              aria-checked={props.speed === speed}
              onClick={() => props.onPick(speed, everywhere)}
              className={cn(
                "rounded-lg border border-border py-2.5 font-mono text-sm tabular-nums transition-colors hover:bg-white/5",
                props.speed === speed &&
                  "border-[oklch(0.87_0.17_92)] bg-[oklch(0.87_0.17_92)] font-semibold text-black hover:bg-[oklch(0.87_0.17_92)]",
              )}
            >
              {speed}×
            </button>
          ))}
        </div>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>
            Every clip
            <span className="block text-xs text-muted-foreground">
              Off changes only the selected clip.
            </span>
          </span>
          <input
            type="checkbox"
            className="size-4 accent-[oklch(0.87_0.17_92)]"
            checked={everywhere}
            onChange={(event) => {
              setEverywhere(event.target.checked);
              if (event.target.checked) {
                props.onPick(props.speed, true);
              }
            }}
          />
        </label>
        <p className="text-xs text-muted-foreground">
          The voice keeps its pitch. Captions and text move with the new timing.
        </p>
        <Button onClick={props.onClose}>Done</Button>
      </div>
    </div>
  );
}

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
            <XIcon className="size-4" />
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
}) {
  const { zoom } = props;
  if (!zoom) {
    return null;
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
        icon={PlusIcon}
        label="Stronger"
        disabled={zoom.scale >= STRONGEST_ZOOM}
        onClick={() => scaled(0.05)}
      />
      <Tool
        icon={MinusIcon}
        label="Softer"
        disabled={zoom.scale <= SOFTEST_ZOOM}
        onClick={() => scaled(-0.05)}
      />
      <Tool
        icon={zoom.motion === "push" ? LightningIcon : TrendUpIcon}
        label={zoom.motion === "push" ? "Punch in" : "Push in"}
        onClick={() =>
          props.onChange((item) => ({ ...item, motion: item.motion === "push" ? "punch" : "push" }))
        }
      />
      <Tool icon={TrashIcon} label="Delete" onClick={() => props.onChange(() => null)} />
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
            <XIcon className="size-4" />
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
      className="h-8 cursor-pointer appearance-none rounded-lg bg-white/10 px-2.5 text-xs font-semibold outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-ring"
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

const TIMELINE_MIN = 96;
const TIMELINE_KEY = "invook.timelineHeight";

/** The most the timeline may take: enough to leave the preview and the toolbars room. */
function timelineMax(): number {
  return Math.max(TIMELINE_MIN + 40, Math.round(window.innerHeight * 0.6));
}

/** The timeline panel's height the person chose, kept in this browser; null fits the tracks. */
function useTimelineHeight(): [number | null, (height: number | null) => void] {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem(TIMELINE_KEY));
      if (saved > 0) {
        setHeight(Math.min(timelineMax(), Math.max(TIMELINE_MIN, saved)));
      }
    } catch {
      // Storage can be blocked; the timeline then fits its tracks.
    }
  }, []);
  const change = useCallback((next: number | null) => {
    setHeight(next);
    try {
      if (next === null) {
        window.localStorage.removeItem(TIMELINE_KEY);
      } else {
        window.localStorage.setItem(TIMELINE_KEY, String(Math.round(next)));
      }
    } catch {
      // Not kept, which only costs the next visit its size.
    }
  }, []);
  return [height, change];
}

/**
 * A grip on the timeline's top edge: drag it up for more room for tracks, down
 * for a bigger preview, between TIMELINE_MIN and timelineMax(). A double click
 * fits the tracks again.
 */
function ResizeHandle(props: {
  readonly height: number | null;
  readonly measure: () => number;
  readonly onChange: (height: number | null) => void;
}) {
  const drag = useRef<{ readonly y: number; readonly height: number } | null>(null);
  const step = (change: number) => {
    const start = props.height ?? props.measure();
    props.onChange(Math.min(timelineMax(), Math.max(TIMELINE_MIN, start + change)));
  };
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Timeline height. Drag, or use the up and down arrow keys."
      aria-valuenow={Math.round(props.height ?? props.measure())}
      aria-valuemin={TIMELINE_MIN}
      tabIndex={0}
      className="group relative z-20 -mb-1 flex h-3 cursor-row-resize touch-none items-center justify-center outline-none"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { y: event.clientY, height: props.height ?? props.measure() };
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (start) {
          props.onChange(
            Math.min(timelineMax(), Math.max(TIMELINE_MIN, start.height + start.y - event.clientY)),
          );
        }
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onDoubleClick={() => props.onChange(null)}
      onKeyDown={(event) => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          event.stopPropagation();
          step(event.key === "ArrowUp" ? 24 : -24);
        }
      }}
    >
      <span className="h-1 w-10 rounded-full bg-white/20 transition-colors group-hover:bg-white/45 group-focus-visible:bg-white/60" />
    </div>
  );
}

function TimeLabel(props: { readonly clock: TimeStore; readonly total: number }) {
  const time = useSyncExternalStore(props.clock.subscribe, props.clock.time, () => 0);
  const tenth = Math.floor((Math.max(0, time) % 1) * 10);
  return (
    <p className="font-mono text-xs tabular-nums">
      <span className="text-foreground">
        {clockLabel(time)}
        <span className="text-muted-foreground">.{tenth}</span>
      </span>
      <span className="text-muted-foreground"> / {clockLabel(props.total)}</span>
    </p>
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
          <XIcon className="size-4" />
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
