// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@invook/ui";
import { ensureCutsProject, loadMedia, sendCut, uploadPhoneVideo } from "./api";
import { readSession, subscribeSession, type Session } from "./session";

type ChatItem = {
  readonly id: string;
  readonly role: "user" | "agent";
  readonly text: string;
  readonly videoUrl?: string;
  readonly filename?: string;
  readonly durationSeconds?: number;
};

export function CutPage() {
  const session = useSession();
  const [items, setItems] = useState<ChatItem[]>([]);
  const [assetId, setAssetId] = useState<string | null>(null);
  const [sourceSeconds, setSourceSeconds] = useState<number | null>(null);
  const [message, setMessage] = useState("cut 0:00 to 0:01");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Upload an mp4 or mov, then ask for a cut.");
  const videoUrls = useRef<string[]>([]);

  useEffect(() => {
    const urls = videoUrls.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
    };
  }, []);

  if (!session) {
    return (
      <main className="mx-auto flex max-w-3xl flex-col gap-4 px-6 py-8">
        <h1 className="text-3xl font-semibold tracking-tight">Cut</h1>
        <p className="text-neutral-600">
          <Link className="font-medium underline" to="/profile">
            Sign in
          </Link>{" "}
          before uploading a video.
        </p>
      </main>
    );
  }
  const signedIn = session;

  async function onFile(file: File): Promise<void> {
    setBusy(true);
    setNotice(`Uploading ${file.name}…`);
    try {
      const seconds = await measure(file);
      setSourceSeconds(seconds);
      const projectId = await ensureCutsProject(signedIn.token);
      const uploaded = await uploadPhoneVideo(signedIn.token, projectId, file);
      setAssetId(uploaded);
      setNotice(
        seconds
          ? `${file.name} is ${seconds.toFixed(1)}s. Ask for a cut.`
          : `${file.name} is ready. Ask for a cut.`,
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The upload failed.");
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!assetId) {
      setNotice("Upload a video first.");
      return;
    }
    const text = message.trim();
    if (!text) {
      return;
    }
    setBusy(true);
    setItems((current) => [...current, { id: newId(), role: "user", text }]);
    try {
      const reply = await sendCut(signedIn.token, assetId, text);
      const blob = await loadMedia(signedIn.token, reply.mediaPath);
      const videoUrl = URL.createObjectURL(blob);
      videoUrls.current.push(videoUrl);
      setAssetId(reply.assetId);
      setItems((current) => [
        ...current,
        {
          id: newId(),
          role: "agent",
          text: reply.reply,
          videoUrl,
          filename: reply.filename,
          durationSeconds: reply.durationSeconds,
        },
      ]);
      setNotice("The cut is ready.");
    } catch (error) {
      setItems((current) => [
        ...current,
        {
          id: newId(),
          role: "agent",
          text: error instanceof Error ? error.message : "The cut failed.",
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[calc(100vh-4.5rem)] max-w-3xl flex-col gap-4 px-6 py-8">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Cut</h1>
        <p className="mt-2 text-neutral-600">
          Upload a phone video and say what to keep or drop. A time range such as cut 0:12 to 0:18
          works on its own. When a transcript is available, name the words, for example cut the part
          where I say we will circle back. There is no timeline on this screen.
        </p>
      </div>
      <p id="cut-status" className="text-sm text-neutral-600">
        {notice}
        {sourceSeconds !== null ? (
          <span id="source-length"> Source length {sourceSeconds.toFixed(1)}s.</span>
        ) : null}
      </p>
      <label className="flex flex-col gap-2 text-sm">
        Phone video
        <input
          id="cut-file"
          type="file"
          accept="video/mp4,video/quicktime,.mp4,.mov"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              void onFile(file);
            }
          }}
        />
      </label>
      <ol className="flex flex-1 flex-col gap-4">
        {items.map((item) => (
          <li
            key={item.id}
            className={
              item.role === "user"
                ? "self-end max-w-[80%] rounded-lg bg-neutral-900 px-3 py-2 text-sm text-white"
                : "flex max-w-full flex-col gap-3 rounded-lg border border-neutral-200 bg-white p-3"
            }
          >
            <p>{item.text}</p>
            {item.videoUrl ? (
              <div className="flex flex-col gap-2">
                <p id="result-length" className="text-sm text-neutral-600">
                  Result length {item.durationSeconds?.toFixed(1)}s
                  {sourceSeconds !== null && item.durationSeconds !== undefined
                    ? item.durationSeconds < sourceSeconds
                      ? ", shorter than the upload."
                      : "."
                    : "."}
                </p>
                <video
                  id="cut-result"
                  className="w-full rounded-md bg-black"
                  src={item.videoUrl}
                  controls
                  playsInline
                />
                <a
                  className="text-sm font-medium underline"
                  href={item.videoUrl}
                  download={item.filename}
                >
                  Download
                </a>
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      <form className="flex flex-col gap-3" onSubmit={(event) => void onSubmit(event)}>
        <label className="flex flex-col gap-2 text-sm" htmlFor="cut-message">
          Ask for a cut
          <textarea
            id="cut-message"
            className="min-h-20 rounded-md border border-neutral-300 bg-white px-3 py-2"
            value={message}
            disabled={busy}
            onChange={(event) => setMessage(event.target.value)}
          />
        </label>
        <Button id="cut-send" type="submit" disabled={busy}>
          Send
        </Button>
      </form>
    </main>
  );
}

function useSession(): Session | null {
  const [session, setSession] = useState<Session | null>(readSession);
  useEffect(() => subscribeSession(() => setSession(readSession())), []);
  return session;
}

function measure(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : null;
      URL.revokeObjectURL(url);
      resolve(duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    video.src = url;
  });
}

function newId(): string {
  return Math.random().toString(36).slice(2);
}
