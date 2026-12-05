// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { PageHeader } from "@/components/page-header";
import { ProjectGrid, useVideoProjects } from "@/components/project-tiles";
import { useSession } from "@/lib/session";

/** Every project the person has started, newest first. */
export function ProjectsPage() {
  const session = useSession();
  const library = useVideoProjects(session?.token ?? null);
  const count = library.state === "ready" ? library.projects.length : null;
  const description =
    count === null
      ? "Every video you have started, newest first."
      : count === 0
        ? "No projects yet. Start one with a single take or several."
        : `${count === 1 ? "1 project" : `${count} projects`}, newest first.`;
  return (
    <main className="flex flex-col gap-8 px-5 py-8 sm:px-8 md:px-12 lg:py-12">
      <PageHeader title="Projects" description={description} />
      <ProjectGrid library={library} />
    </main>
  );
}
