// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button } from "@invook/ui";
import { listCuts, loadMedia, type LibraryVideo } from "./api";
import { readSession, subscribeSession, type Session } from "./session";

export function HomePage() {
  const session = useSession();
  const [videos, setVideos] = useState<LibraryVideo[]>([]);
  const [status, setStatus] = useState("Loading videos…");

  useEffect(() => {
    if (!session) {
      setVideos([]);
      setStatus("Sign in on Profile to see videos you have made.");
      return;
    }
    let cancel = false;
    setStatus("Loading videos…");
    listCuts(session.token)
      .then((next) => {
        if (!cancel) {
          setVideos(next);
          setStatus(next.length === 0 ? "No videos yet." : "");
        }
      })
      .catch(() => {
        if (!cancel) {
          setStatus("The video library could not be loaded.");
        }
      });
    return () => {
      cancel = true;
    };
  }, [session]);

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-8">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Videos</h1>
          <p className="mt-2 text-neutral-600">Cuts you have already made.</p>
        </div>
        <Button asChild>
          <Link to="/cut">Cut a video</Link>
        </Button>
      </div>
      {status ? <p className="text-neutral-600">{status}</p> : null}
      <ul className="flex flex-col gap-4">
        {videos.map((video) => (
          <li key={video.assetId}>
            <LibraryCard video={video} token={session?.token ?? ""} />
          </li>
        ))}
      </ul>
    </main>
  );
}

function LibraryCard(props: { readonly video: LibraryVideo; readonly token: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let objectUrl = "";
    let cancel = false;
    loadMedia(props.token, props.video.mediaPath)
      .then((blob) => {
        if (cancel) {
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => setUrl(null));
    return () => {
      cancel = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [props.token, props.video.mediaPath]);
  const length =
    props.video.durationSeconds === null ? "" : `${props.video.durationSeconds.toFixed(1)}s`;
  return (
    <article className="flex flex-col gap-3 rounded-lg border border-neutral-200 bg-white p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-medium">{props.video.filename}</h2>
        <span className="text-sm text-neutral-500">{length}</span>
      </div>
      {url ? (
        <>
          <video className="w-full rounded-md bg-black" src={url} controls playsInline />
          <a className="text-sm font-medium underline" href={url} download={props.video.filename}>
            Download
          </a>
        </>
      ) : (
        <p className="text-sm text-neutral-500">Loading the video…</p>
      )}
    </article>
  );
}

function useSession(): Session | null {
  const [session, setSession] = useState<Session | null>(readSession);
  useEffect(() => subscribeSession(() => setSession(readSession())), []);
  return session;
}
