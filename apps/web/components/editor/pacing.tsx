// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { useMemo, useRef } from "react";
import { createStore, useStore } from "zustand";
import { previewCut, type EditorState, type CutDraft, type Pace } from "@/lib/api";
import { cutDuration, cutFromClips, type Cut } from "@/lib/cut-model";
import { clockLabel } from "./timeline";

function durationLabel(cut: Cut): string {
  const tenths = Math.round(cutDuration(cut) * 10);
  return clockLabel(tenths / 10) + "." + (tenths % 10);
}

type Review = { pace: Pace; result: CutDraft | null; error: string | null; busy: boolean };
const choices = [
  ["natural", "Natural", "Keep more breathing room"],
  ["balanced", "Balanced", "Trim pauses over 0.3s"],
  ["tight", "Tight", "Close shorter gaps"],
] as const;

/** Request a dry run. Only Apply enters the editor's normal undo and save path. */
export function Pacing({
  editor,
  token,
  current,
  apply,
  onOpen,
}: {
  editor: EditorState;
  token: string;
  current: Cut;
  apply: (cut: Cut) => void;
  onOpen: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const store = useMemo(
    () => createStore<Review>(() => ({ pace: "balanced", result: null, error: null, busy: false })),
    [editor],
  );
  const state = useStore(store);
  const request = useRef(0);
  const review = async (pace: Pace) => {
    const id = ++request.current;
    store.setState({ pace, busy: true, result: null, error: null });
    try {
      const result = await previewCut(token, editor.projectId, pace);
      if (id === request.current) store.setState({ busy: false, result });
    } catch (error) {
      if (id === request.current) store.setState({ busy: false, error: String(error) });
    }
  };
  const next = state.result && cutFromClips(editor.sources, state.result.clips);
  return (
    <>
      <button
        type="button"
        className="shrink-0 rounded-lg border border-white/20 px-2.5 py-2 text-xs font-medium hover:bg-white/10"
        onClick={() => {
          onOpen();
          dialog.current!.showModal();
          void review(state.pace);
        }}
      >
        Pacing
      </button>
      <dialog
        ref={dialog}
        aria-label="Rough cut pacing"
        className="m-auto w-[min(92vw,420px)] rounded-2xl border border-border bg-card p-5 text-foreground backdrop:bg-black/70"
        onClose={() => {
          request.current++;
        }}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <h2 className="text-lg font-semibold">Rough cut pacing</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Compare a new cut of all takes with your current edit.
        </p>
        {!editor.transcribes ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Only pauses can be trimmed. Speech transcription is unavailable.
          </p>
        ) : !editor.readsStory ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Retake detection is unavailable. Takes stay in recorded order.
          </p>
        ) : null}
        <div className="my-4 grid gap-2">
          {choices.map(([pace, label, help]) => (
            <button
              type="button"
              key={pace}
              aria-pressed={state.pace === pace}
              disabled={state.busy}
              onClick={() => void review(pace)}
              className="flex items-center justify-between gap-2 rounded-xl border border-border p-3 text-left text-sm aria-pressed:border-yellow-300 aria-pressed:bg-yellow-300/10"
            >
              <span>{label}</span>
              <span className="text-xs text-muted-foreground">{help}</span>
            </button>
          ))}
        </div>
        <div aria-live="polite" className="min-h-14 text-sm">
          {state.busy && "Analyzing pauses…"}
          {state.error && <span role="alert">{state.error}</span>}
          {next && state.result && (
            <>
              <p className="font-medium tabular-nums">
                Current {durationLabel(current)} → Proposed {durationLabel(next)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Pauses {state.result.pauses} · Fillers {state.result.fillers} · Retakes{" "}
                {state.result.retakes}
              </p>
            </>
          )}
        </div>
        <p className="my-3 text-xs text-muted-foreground">
          Applying replaces trims, order and per-clip speeds. Layers stay editable. Undo restores
          the previous cut.
        </p>
        <div className="flex justify-end gap-3 text-sm">
          <button type="button" onClick={() => dialog.current!.close()}>
            Cancel
          </button>
          <button
            type="button"
            className="rounded-lg bg-white px-4 py-2 font-medium text-black disabled:opacity-40"
            disabled={!next}
            onClick={() => {
              if (next) {
                apply(next);
                dialog.current!.close();
              }
            }}
          >
            Apply cut
          </button>
        </div>
      </dialog>
    </>
  );
}
