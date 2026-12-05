// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  LoaderCircle,
  Maximize2,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Scissors,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  X,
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
import { Button } from "@invook/ui/components/button";
import { cn } from "@invook/ui/lib/utils";
import {
  Timeline,
  clockLabel,
  type Selection,
  type TimelineSource,
} from "@/components/editor/timeline";
import {
  exportCut,
  fetchEditor,
  fetchFilmstrip,
  fetchPeaks,
  roughCut,
  saveClips,
  type EditorState,
  type ExportedVideo,
  type Filmstrip,
} from "@/lib/api";
import {
  BLOCK_GAP_PX,
  clipsFromCut,
  cutDuration,
  cutFromClips,
  frameSeconds,
  gapLabel,
  isUncut,
  moveEdge,
  moveSource,
  outputToSource,
  placeCut,
  removeSpan,
  restoreGap,
  sameCut,
  sourceToOutput,
  stepFrames,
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
  | { readonly state: "failed"; readonly message: string };

const EMPTY_CUT: Cut = { order: [], kept: {} };
const MIN_ZOOM = 2;
const MAX_ZOOM = 400;

/**
 * The talking-head editor, laid out like a phone video editor and always dark.
 * Opening a project cuts every video that has not been cut yet (silence, filler
 * words, pauses), then shows the result on a timeline to fix by hand. The
 * preview plays the cut from the uploaded files; Export renders it once.
 */
export function EditorPage() {
  const session = useSession();
  const token = session?.token ?? null;
  const projectId = useSearchParams().get("project")?.trim() || null;
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [cutting, setCutting] = useState<Cutting>({ state: "idle" });
  const [cut, setCut] = useState<Cut>(EMPTY_CUT);
  const [committed, setCommitted] = useState<Cut>(EMPTY_CUT);
  const history = useRef<{ past: Cut[]; future: Cut[] }>({ past: [], future: [] });
  const [, setHistoryVersion] = useState(0);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [showRemoved, setShowRemoved] = useState(true);
  const [zoom, setZoom] = useState(20);
  const [peaks, setPeaks] = useState<Record<string, TimelineSource["peaks"]>>({});
  const [strips, setStrips] = useState<Record<string, Filmstrip>>({});
  const [save, setSave] = useState<Save>("saved");
  const [exporting, setExporting] = useState<Exporting>({ state: "idle" });
  const [notice, setNotice] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [chosenSize, setChosenSize] = useState<ExportSize | null>(null);
  const exportAbort = useRef<AbortController | null>(null);
  const clock = useMemo(() => createTimeStore(), []);
  const engine = useRef<PreviewEngine | null>(null);
  const videoA = useRef<HTMLVideoElement>(null);
  const videoB = useRef<HTMLVideoElement>(null);
  const timelineBox = useRef<HTMLDivElement>(null);
  // What the server holds, the save in flight, and the newest committed cut for handlers.
  const saved = useRef<Cut>(EMPTY_CUT);
  const saving = useRef<Promise<void> | null>(null);
  const committedRef = useRef(committed);
  committedRef.current = committed;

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
    setSelection(null);
    setLoad({ state: "ready", editor: state });
  }, []);

  const fitZoom = useCallback((state: EditorState, nextCut: Cut, removed: boolean) => {
    const width = (timelineBox.current?.clientWidth ?? 390) * 0.86;
    const seconds = removed
      ? state.sources.reduce((total, source) => total + source.durationSeconds, 0)
      : cutDuration(nextCut);
    const gaps = Math.max(0, state.sources.length - 1) * BLOCK_GAP_PX;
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
      try {
        if (targets.length === state.sources.length) {
          await roughCut(token, projectId);
        } else {
          for (const source of targets) {
            await roughCut(token, projectId, source.id);
          }
        }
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
    if (sameCut(target, saved.current)) {
      setSave("saved");
      return;
    }
    setSave("saving");
    const run = saveClips(token, projectId, clipsFromCut(target))
      .then(() => {
        saved.current = target;
        setSave(sameCut(committedRef.current, target) ? "saved" : "unsaved");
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
    if (sameCut(committed, saved.current) && !saving.current) {
      setSave("saved");
      return;
    }
    setSave("unsaved");
    const timer = window.setTimeout(() => void flush(), 700);
    return () => window.clearTimeout(timer);
  }, [committed, flush]);

  const commit = useCallback((next: Cut, nextSelection?: Selection | null) => {
    const previous = committedRef.current;
    setCut(next);
    if (!sameCut(previous, next)) {
      history.current.past.push(previous);
      if (history.current.past.length > 200) {
        history.current.past.shift();
      }
      history.current.future = [];
      committedRef.current = next;
      setCommitted(next);
      setHistoryVersion((version) => version + 1);
    }
    if (nextSelection !== undefined) {
      setSelection(nextSelection);
    }
  }, []);

  const undo = useCallback(() => {
    const previous = history.current.past.pop();
    if (!previous) {
      return;
    }
    history.current.future.push(committedRef.current);
    setHistoryVersion((version) => version + 1);
    committedRef.current = previous;
    setCut(previous);
    setCommitted(previous);
    setSelection(null);
  }, []);

  const redo = useCallback(() => {
    const next = history.current.future.pop();
    if (!next) {
      return;
    }
    history.current.past.push(committedRef.current);
    setHistoryVersion((version) => version + 1);
    committedRef.current = next;
    setCut(next);
    setCommitted(next);
    setSelection(null);
  }, []);

  const sourceById = useMemo(
    () => new Map(sources.map((source) => [source.id, source])),
    [sources],
  );
  const pieces = useMemo(
    () => Object.values(committed.kept).reduce((total, spans) => total + spans.length, 0),
    [committed],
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

  const leadSource = editor?.sources.find((source) => source.id === committed.order[0]);
  const exportSize: ExportSize = chosenSize ?? defaultExportSize(leadSource);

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
          if (selection && selection.kind !== "gap") {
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
  const takes = editor?.sources.length ?? 0;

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
        {editor && editor.transcribes && !editor.findsRetakes ? (
          <Toast tone="info">
            No language model is set on the server, so lines said twice stay in. Set OPENAI_API_KEY
            or ANTHROPIC_API_KEY on the API to cut retakes too.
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
              {editor?.findsRetakes
                ? "Cutting silences, filler words, pauses and retakes"
                : "Cutting silences, filler words and pauses"}
              {cutting.videos > 1 ? ` from ${cutting.videos} videos` : ""}…
            </p>
          </div>
        ) : null}
      </div>

      <footer className="shrink-0 border-t border-border pb-[env(safe-area-inset-bottom)]">
        <p className="truncate px-4 pt-2 text-center text-[11px] text-muted-foreground">
          {describe(selection, committed, sourceById)}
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
                icon={Trash2}
                label="Delete"
                onClick={() => removePiece(selection.sourceId, selection.index)}
              />
              {takes > 1 ? (
                <>
                  <Tool
                    icon={ArrowLeft}
                    label="Take earlier"
                    disabled={committed.order[0] === selection.sourceId}
                    onClick={() => commit(moveSource(committed, selection.sourceId, -1))}
                  />
                  <Tool
                    icon={ArrowRight}
                    label="Take later"
                    disabled={committed.order.at(-1) === selection.sourceId}
                    onClick={() => commit(moveSource(committed, selection.sourceId, 1))}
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

      {exporting.state !== "idle" ? (
        <ExportSheet
          exporting={exporting}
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
): string {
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

/** The export size: 720p, 1080p, or the original, offered only when smaller than the original. */
function SizePicker(props: {
  readonly width: number;
  readonly height: number;
  readonly value: ExportSize;
  readonly onChange: (size: ExportSize) => void;
}) {
  const short = Math.min(props.width, props.height);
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
      <option className="bg-card" value="source">
        {resolution(props.width, props.height)}
      </option>
    </select>
  );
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
