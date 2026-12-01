// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { Film, Plus, Scissors, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@invook/ui/components/badge";
import { Button } from "@invook/ui/components/button";
import { Skeleton } from "@invook/ui/components/skeleton";
import { PageHeader } from "@/components/page-header";
import { listVideoProjects, type VideoProject } from "@/lib/api";
import { useSession } from "@/lib/session";

type Library =
  | { readonly state: "loading" }
  | { readonly state: "failed" }
  | { readonly state: "ready"; readonly projects: readonly VideoProject[] };

export function HomePage() {
  const session = useSession();
  const token = session?.token ?? null;
  const [library, setLibrary] = useState<Library>({ state: "loading" });

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancel = false;
    setLibrary({ state: "loading" });
    listVideoProjects(token)
      .then((projects) => {
        if (!cancel) {
          setLibrary({ state: "ready", projects });
        }
      })
      .catch(() => {
        if (!cancel) {
          setLibrary({ state: "failed" });
        }
      });
    return () => {
      cancel = true;
    };
  }, [token]);

  const count = library.state === "ready" ? library.projects.length : null;
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-5 sm:px-6 lg:py-8">
      <PageHeader
        title={session ? `Hi, ${session.displayName}` : "Home"}
        description={count === null ? "Your videos" : count === 1 ? "1 video" : `${count} videos`}
        action={
          <Button asChild>
            <Link href="/upload">
              <Plus data-icon="inline-start" />
              New video
            </Link>
          </Button>
        }
      />

      {library.state === "loading" ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Loading videos">
          {[0, 1, 2].map((key) => (
            <li key={key}>
              <Skeleton className="h-28 w-full rounded-xl" />
            </li>
          ))}
        </ul>
      ) : library.state === "failed" ? (
        <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Your videos could not be loaded. Check that the API is running, then reload.
        </p>
      ) : library.projects.length === 0 ? (
        <EmptyLibrary />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {library.projects.map((project) => (
            <li key={project.projectId}>
              <ProjectCard project={project} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function EmptyLibrary() {
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-border px-6 py-16 text-center">
      <span className="grid size-12 place-items-center rounded-full bg-primary/15">
        <Scissors className="size-5" />
      </span>
      <div className="flex flex-col gap-1">
        <h2 className="font-medium">Your first rough cut is a minute away</h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          Upload a talking-head or UGC video, or several takes. Invook cuts every silence, filler
          word and pause, and gives you a timeline to fine-tune it.
        </p>
      </div>
      <Button asChild>
        <Link href="/upload">
          <Upload data-icon="inline-start" />
          Upload a video
        </Link>
      </Button>
    </div>
  );
}

function ProjectCard(props: { readonly project: VideoProject }) {
  const { project } = props;
  const href =
    project.takes > 0
      ? `/edit?project=${encodeURIComponent(project.projectId)}`
      : `/upload?project=${encodeURIComponent(project.projectId)}&then=edit`;
  return (
    <Link
      href={href}
      className="group flex h-full items-start gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:bg-muted/50"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/15">
        <Film className="size-5" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate font-medium" title={project.name}>
          {project.name}
        </span>
        <span className="text-sm text-muted-foreground">
          {project.takes === 0
            ? "No video yet"
            : `${project.takes === 1 ? "1 take" : `${project.takes} takes`}${
                project.recordedSeconds !== null ? ` · ${duration(project.recordedSeconds)}` : ""
              }`}
        </span>
        {project.exports > 0 ? (
          <Badge variant="secondary" className="w-fit">
            {project.exports === 1 ? "Exported" : `Exported ${project.exports} times`}
          </Badge>
        ) : null}
      </span>
    </Link>
  );
}

function duration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
