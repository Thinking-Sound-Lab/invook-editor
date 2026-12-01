// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export const packageId = "@invook/editor" as const;

export { EDITING_GUIDE } from "./guide.js";
export { MediaWorkspace, PEAKS_PER_SECOND, createAnalysisCache } from "./media-workspace.js";
export type { AnalysisCache, MediaSource, MediaWorkspaceOptions } from "./media-workspace.js";
export { editingTool, editingTools, keepBetweenSilences, removedSpans } from "./tools.js";
export type { EditingTool, ToolImage, ToolResult } from "./tools.js";
export { clock } from "./transcript-view.js";
export type { EditorWorkspace, QuietSpan, RenderedCut, SourceVideo } from "./workspace.js";
