// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { VideoProject } from "@/lib/api";

/** Where a project opens: the editor once it has a take, otherwise the upload page. */
export function projectHref(project: VideoProject): string {
  const id = encodeURIComponent(project.projectId);
  return project.takes > 0 ? `/edit?project=${id}` : `/upload?project=${id}&then=edit`;
}

/** Takes and length, as in "2 takes · 3:12". */
export function projectSummary(project: VideoProject): string {
  if (project.takes === 0) {
    return "No video yet";
  }
  const takes = project.takes === 1 ? "1 take" : `${project.takes} takes`;
  return project.recordedSeconds === null
    ? takes
    : `${takes} · ${formatDuration(project.recordedSeconds)}`;
}

/** m:ss */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** A small stable number from an id, to give each project its own colour. */
export function projectSeed(projectId: string): number {
  let hash = 0;
  for (const char of projectId) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return hash;
}
