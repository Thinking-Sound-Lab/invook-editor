// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { ArrowLeftIcon, SparkleIcon, WarningCircleIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createStore, useStore } from "zustand";
import { clearUploads, usePreview } from "@/lib/preview-store";
import { Button } from "@invook/ui/components/button";
import { EditorPage } from "@/components/editor/editor-page";
import { preparation, prepareProject, type Preparation } from "@/lib/api";
import { useSession } from "@/lib/session";

/** How often the waiting page asks how the cut is going. */
const POLL_MS = 2000;

type Phase =
  | { readonly state: "asking" }
  | {
      readonly state: "cutting";
      readonly videos: number;
      readonly startedAt: number;
      readonly transcribes: boolean;
      readonly readsStory: boolean;
    }
  | { readonly state: "failed"; readonly message: string }
  | { readonly state: "ready" };

/**
 * The editor opens on a finished cut. Until the server's first pass on the
 * project's new videos is done, this page waits and says what it is doing;
 * the cut runs on the server, so the page may close and open again later.
 */
export function EditGate() {
  const projectId = useSearchParams().get("project")?.trim() || null;
  return <ProjectGate key={projectId} projectId={projectId} />;
}

type Opening = {
  phase: Phase;
  cleaning: Extract<Phase, { state: "cutting" }> | null;
  opened: boolean;
  error: string | null;
};

function ProjectGate({ projectId }: { projectId: string | null }) {
  const token = useSession()?.token ?? null;
  const store = useMemo(
    () =>
      createStore<Opening>(() => ({
        phase: { state: "asking" },
        cleaning: null,
        opened: false,
        error: null,
      })),
    [],
  );
  const { phase, cleaning, opened, error } = useStore(store);
  const setPhase = useCallback(
    (next: Phase) => {
      if (next.state === "asking") {
        store.setState({ phase: next, opened: false, error: null, cleaning: null });
      } else if (next.state === "cutting") {
        store.setState({ phase: next, cleaning: next });
      } else {
        store.setState({ phase: next });
      }
    },
    [store],
  );
  const reveal = useCallback(() => store.setState({ opened: true }), [store]);
  const fail = useCallback((message: string) => store.setState({ error: message }), [store]);
  useEffect(
    () => () => {
      if (projectId && usePreview.getState().project === projectId) clearUploads();
    },
    [projectId],
  );

  const follow = useCallback((reply: Preparation): Phase => {
    if (reply.state === "cutting") {
      return {
        state: "cutting",
        videos: reply.videos,
        startedAt: Date.parse(reply.startedAt) || Date.now(),
        transcribes: reply.transcribes,
        readsStory: reply.readsStory,
      };
    }
    if (reply.state === "failed") {
      return { state: "failed", message: reply.message };
    }
    return { state: "ready" };
  }, []);

  const start = useCallback(() => {
    if (!token || !projectId) {
      return;
    }
    setPhase({ state: "asking" });
    prepareProject(token, projectId)
      .then((reply) => setPhase(follow(reply)))
      .catch((error: unknown) => setPhase({ state: "failed", message: String(error) }));
  }, [token, projectId, follow, setPhase]);

  useEffect(start, [start]);

  // While the cut runs, ask how it is going.
  const cutting = phase.state === "cutting";
  useEffect(() => {
    if (!cutting || !token || !projectId) {
      return;
    }
    const timer = window.setInterval(() => {
      preparation(token, projectId)
        .then((reply) => {
          if (reply.state !== "cutting") {
            setPhase(follow(reply));
          }
        })
        .catch((error: unknown) => setPhase({ state: "failed", message: String(error) }));
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [cutting, token, projectId, follow, setPhase]);

  // Leave both decoders mounted under the cleaning screen. Only the final
  // saved timeline can reveal the editor, even if a source loaded earlier.
  const present = opened || !projectId;
  const canLoad =
    !projectId || (token && !error && (phase.state === "cutting" || phase.state === "ready"));
  return (
    <>
      {canLoad && (
        <div inert={!present} aria-hidden={!present}>
          <EditorPage
            cutReady={phase.state === "ready"}
            interactive={present}
            onReady={reveal}
            onFailure={fail}
          />
        </div>
      )}
      {!present && (
        <div className="dark fixed inset-0 z-50 flex h-svh flex-col bg-background text-foreground">
          <header className="flex h-14 shrink-0 items-center px-2 sm:px-4">
            <Link
              href="/dashboard"
              className="flex h-10 items-center gap-2 rounded-full px-3 text-sm text-muted-foreground hover:bg-white/10 hover:text-foreground"
            >
              <ArrowLeftIcon className="size-4" />
              Projects
            </Link>
          </header>
          <main className="flex flex-1 items-center justify-center px-6 pb-16">
            {error ? (
              <div role="alert" className="flex max-w-sm flex-col items-center gap-4 text-center">
                <h1 className="text-xl font-semibold">Could not open the video</h1>
                <p className="text-sm text-muted-foreground">{error}</p>
                <Button onClick={() => store.setState({ error: null })}>Try again</Button>
              </div>
            ) : phase.state === "failed" ? (
              <Failed
                message={phase.message}
                onRetry={start}
                onOpen={() => setPhase({ state: "ready" })}
              />
            ) : cleaning ? (
              <Working phase={cleaning} />
            ) : (
              <p role="status" className="text-sm text-muted-foreground">
                Opening your project…
              </p>
            )}
          </main>
        </div>
      )}
    </>
  );
}

function Working(props: { readonly phase: Extract<Phase, { state: "cutting" }> }) {
  const { phase } = props;
  const steps = [
    "Removing silences and long pauses",
    ...(phase.transcribes ? ["Cutting filler words"] : []),
    ...(phase.readsStory
      ? ["Dropping retakes and false starts", "Putting the story in order"]
      : []),
  ];
  return (
    <div className="flex w-full max-w-sm flex-col items-center text-center" role="status">
      <div className="relative grid size-20 place-items-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-[oklch(0.87_0.17_92)]/15 [animation-duration:2.2s]" />
        <span className="absolute inset-2 rounded-full bg-[oklch(0.87_0.17_92)]/15" />
        <SparkleIcon weight="fill" className="relative size-9 text-[oklch(0.87_0.17_92)]" />
      </div>
      <h1 className="mt-6 text-xl font-semibold">
        {phase.videos > 1 ? `Cleaning your ${phase.videos} videos` : "Cleaning your video"}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        The editor opens as soon as the cut is ready.
        <Elapsed since={phase.startedAt} />
      </p>
      <div className="mt-6 h-1 w-full overflow-hidden rounded-full bg-white/10">
        <div className="h-full w-full animate-pulse rounded-full bg-[oklch(0.87_0.17_92)]/70" />
      </div>
      <ul className="mt-6 flex w-full flex-col gap-2.5 text-left text-sm">
        {steps.map((step) => (
          <li key={step} className="flex items-center gap-2.5 text-foreground/85">
            <span className="size-1.5 shrink-0 rounded-full bg-[oklch(0.87_0.17_92)]" />
            {step}
          </li>
        ))}
      </ul>
      <p className="mt-8 text-xs text-muted-foreground">
        You can close this page. The cut keeps going, and opening the project again picks it up.
      </p>
    </div>
  );
}

/** Minutes and seconds since the cut started, ticking. */
function Elapsed(props: { readonly since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - props.since) / 1000));
  return (
    <span className="ml-1 font-mono tabular-nums">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}

function Failed(props: {
  readonly message: string;
  readonly onRetry: () => void;
  readonly onOpen: () => void;
}) {
  return (
    <div className="flex w-full max-w-sm flex-col items-center text-center" role="alert">
      <WarningCircleIcon className="size-12 text-destructive" />
      <h1 className="mt-4 text-xl font-semibold">The cut stopped</h1>
      <p className="mt-2 text-sm text-muted-foreground">{props.message}</p>
      <div className="mt-6 flex w-full flex-col gap-2">
        <Button onClick={props.onRetry}>Try again</Button>
        <Button variant="ghost" onClick={props.onOpen}>
          Open the editor without the cut
        </Button>
      </div>
    </div>
  );
}
