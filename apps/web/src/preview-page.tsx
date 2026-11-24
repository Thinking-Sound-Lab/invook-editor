// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, useState } from "react";
import {
  isPreviewNotice,
  previewMessageVersion,
  type ActivityItem,
  type PreviewCommand,
} from "@invook/player";
import type { ProjectDocument } from "@invook/schema";
import { frameAtRatio, timelineView } from "./preview-timeline.js";

const apiOrigin = import.meta.env.VITE_API_ORIGIN ?? "http://127.0.0.1:3000";
const previewOrigin = import.meta.env.VITE_PREVIEW_ORIGIN ?? "http://127.0.0.1:5174";

export function PreviewPage(props: { readonly projectId: string; readonly token: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [documentState, setDocument] = useState<ProjectDocument | null>(null);
  const [activity, setActivity] = useState<readonly ActivityItem[]>([]);
  const [frameNumber, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(1);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const host = previewHost(props.projectId, props.token);

  useEffect(() => {
    function onMessage(event: MessageEvent): void {
      if (event.origin !== previewOrigin || event.source !== frame.current?.contentWindow) {
        return;
      }
      if (!isPreviewNotice(event.data)) {
        return;
      }
      if (event.data.event === "document") {
        setDocument(event.data.document);
        setActivity(event.data.activity);
        setDownloadUrl(event.data.downloadUrl);
      } else if (event.data.event === "time") {
        setFrame(event.data.frame);
        setPlaying(event.data.playing);
      } else if (event.data.event === "error") {
        setNote(event.data.message);
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const timeline = documentState ? timelineView(documentState.tracks) : null;
  const duration = timeline?.duration ?? 1;
  const seconds = documentState ? frameNumber / frames(documentState) : 0;

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 p-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Live preview</h1>
            <p className="text-sm text-neutral-400">Preview quality; the render is frame-exact.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              className="rounded border border-neutral-700 px-3 py-1"
              type="button"
              onClick={() => void copyLink()}
            >
              Copy link
            </button>
            <button
              className="rounded border border-neutral-700 px-3 py-1"
              type="button"
              onClick={() => void startRender(props.projectId, setNote)}
            >
              Start a render
            </button>
            {downloadUrl ? (
              <a className="rounded border border-neutral-700 px-3 py-1" href={downloadUrl}>
                Download the latest render
              </a>
            ) : (
              <button
                className="rounded border border-neutral-800 px-3 py-1 text-neutral-500"
                type="button"
                disabled
              >
                Download the latest render
              </button>
            )}
          </div>
        </header>
        {props.token ? (
          <iframe
            ref={frame}
            title="Invook preview"
            className="aspect-video w-full bg-black"
            src={host}
          />
        ) : (
          <p className="rounded border border-neutral-800 p-6 text-neutral-300">
            This preview is private. Ask the agent for a share link.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            className="rounded bg-white px-3 py-1 text-black"
            type="button"
            onClick={() =>
              send(
                frame.current,
                playing
                  ? { type: "invook", version: previewMessageVersion, command: "pause" }
                  : { type: "invook", version: previewMessageVersion, command: "play" },
              )
            }
          >
            {playing ? "Pause" : "Play"}
          </button>
          <label className="flex min-w-48 flex-1 items-center gap-2 text-sm">
            Time
            <input
              className="w-full"
              type="range"
              min={0}
              max={Math.max(duration - 1, 0)}
              value={Math.min(frameNumber, Math.max(duration - 1, 0))}
              onChange={(event) => {
                const next = Number(event.target.value);
                setFrame(next);
                send(frame.current, {
                  type: "invook",
                  version: previewMessageVersion,
                  command: "seek",
                  frame: next,
                });
              }}
            />
          </label>
          <span className="font-mono text-sm tabular-nums">
            {clock(seconds)} · frame {frameNumber}
            {playing ? " · playing" : ""}
          </span>
          <label className="flex items-center gap-2 text-sm">
            Volume
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={(event) => {
                const next = Number(event.target.value);
                setVolume(next);
                send(frame.current, {
                  type: "invook",
                  version: previewMessageVersion,
                  command: "volume",
                  volume: next,
                });
              }}
            />
          </label>
        </div>
        <section aria-readonly="true" aria-label="Timeline">
          <h2 className="mb-2 text-sm font-medium text-neutral-400">Timeline</h2>
          <div className="flex flex-col gap-2">
            {timeline?.tracks.map((track) => (
              <div key={track.id} className="grid grid-cols-[8rem_1fr] items-center gap-2">
                <span className="truncate text-sm text-neutral-300">{track.name}</span>
                <div
                  className="relative h-10 rounded bg-neutral-900"
                  onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    const ratio = rect.width === 0 ? 0 : (event.clientX - rect.left) / rect.width;
                    const next = frameAtRatio(duration, ratio);
                    setFrame(next);
                    send(frame.current, {
                      type: "invook",
                      version: previewMessageVersion,
                      command: "seek",
                      frame: next,
                    });
                  }}
                >
                  {track.clips.map((clip) => (
                    <div
                      key={clip.id}
                      className="pointer-events-none absolute top-1 h-8 overflow-hidden rounded bg-neutral-700 px-2 text-xs leading-8"
                      style={{
                        left: `${(clip.start / duration) * 100}%`,
                        width: `${Math.max((clip.duration / duration) * 100, 1)}%`,
                      }}
                    >
                      {clip.name}
                    </div>
                  ))}
                  <div
                    className="pointer-events-none absolute top-0 h-full w-px bg-white"
                    style={{ left: `${(Math.min(frameNumber, duration) / duration) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
        <section>
          <h2 className="mb-2 text-sm font-medium text-neutral-400">Activity</h2>
          {activity.length === 0 ? (
            <p className="text-sm text-neutral-500">No edits yet.</p>
          ) : (
            <ol className="flex flex-col gap-1 text-sm">
              {activity.map((item) => (
                <li key={item.revision}>
                  {item.actor} {item.summary}
                </li>
              ))}
            </ol>
          )}
        </section>
        {note ? <p className="text-sm text-amber-200">{note}</p> : null}
      </div>
    </main>
  );
}

function previewHost(projectId: string, token: string): string {
  const url = new URL(previewOrigin);
  url.searchParams.set("project", projectId);
  url.searchParams.set("token", token);
  url.searchParams.set("api", apiOrigin);
  url.searchParams.set("parent", window.location.origin);
  return url.toString();
}

function send(frame: HTMLIFrameElement | null, command: PreviewCommand): void {
  frame?.contentWindow?.postMessage(command, previewOrigin);
}

function frames(documentState: ProjectDocument): number {
  const rate = documentState.settings.fps.numerator / documentState.settings.fps.denominator;
  return rate > 0 ? rate : 24;
}

function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${minutes}:${secs.toString().padStart(2, "0")}`;
}

async function copyLink(): Promise<void> {
  await navigator.clipboard.writeText(window.location.href);
}

async function startRender(projectId: string, setNote: (note: string) => void): Promise<void> {
  const key = window.localStorage.getItem("invook.apiKey");
  if (!key) {
    setNote("The owner starts a render from a signed-in session.");
    return;
  }
  const response = await fetch(new URL(`/v1/projects/${projectId}/renders`, apiOrigin), {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ preset: "1080p" }),
  });
  if (!response.ok) {
    setNote("The render did not start.");
    return;
  }
  setNote("Render started.");
}
