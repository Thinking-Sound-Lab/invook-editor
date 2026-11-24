// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type {
  Clip,
  JsonValue,
  ProjectSettings,
  SubtitleStyle,
  SubtitleTrack,
  Track,
} from "@invook/schema";

/**
 * One stored edit. Public tools build these after snapping seconds to frames.
 * `removeTrack`, `removeScene` and `removeSceneFile` are inverses: the public
 * batch tool does not send them, and undo appends them as a new revision.
 */
export type DocumentOperation =
  | { readonly type: "addTrack"; readonly track: Track }
  | { readonly type: "removeTrack"; readonly trackId: string }
  | { readonly type: "addClip"; readonly trackId: string; readonly clip: Clip }
  | { readonly type: "updateClip"; readonly clip: Clip }
  | {
      readonly type: "moveClip";
      readonly clipId: string;
      readonly toTrackId: string;
      readonly start: number;
    }
  | {
      readonly type: "splitClip";
      readonly clipId: string;
      readonly at: number;
      readonly newClipId: string;
    }
  | {
      readonly type: "trimClip";
      readonly clipId: string;
      readonly start: number;
      readonly duration: number;
      readonly sourceIn: number | null;
    }
  | { readonly type: "removeClip"; readonly clipId: string }
  | { readonly type: "rippleDelete"; readonly clipId: string }
  | { readonly type: "setSettings"; readonly settings: ProjectSettings }
  | {
      readonly type: "writeSceneFile";
      readonly sceneId: string;
      readonly name: string;
      readonly path: string;
      readonly hash: string;
      readonly duration: number;
      readonly paramsSchema?: Record<string, JsonValue>;
    }
  | { readonly type: "removeSceneFile"; readonly sceneId: string; readonly path: string }
  | { readonly type: "removeScene"; readonly sceneId: string }
  | { readonly type: "setSubtitleCues"; readonly track: SubtitleTrack }
  | { readonly type: "setSubtitleStyle"; readonly trackId: string; readonly style: SubtitleStyle }
  | { readonly type: "removeSubtitleTrack"; readonly trackId: string };

export interface OpResult {
  readonly index: number;
  readonly type: DocumentOperation["type"];
}

export type ApplySuccess = {
  readonly ok: true;
  readonly document: ProjectDocumentState;
  readonly inverses: readonly DocumentOperation[];
  readonly results: readonly OpResult[];
};

export type ApplyFailure = {
  readonly ok: false;
  readonly code: "E_CONFLICT" | "E_VALIDATION";
  readonly message: string;
  readonly index: number;
};

export type ApplyOutcome = ApplySuccess | ApplyFailure;

/** Alias so this module can name the document without a value import cycle in signatures. */
export type ProjectDocumentState = import("@invook/schema").ProjectDocument;

export interface LocatedClip {
  readonly track: Track;
  readonly clip: Clip;
  readonly trackIndex: number;
  readonly clipIndex: number;
}
