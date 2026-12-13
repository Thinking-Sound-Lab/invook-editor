// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { create } from "zustand";

type Uploads = { project: string | null; files: ReadonlyMap<string, File> };
export const usePreview = create<Uploads & { buffering: boolean }>(() => ({
  project: null,
  files: new Map(),
  buffering: false,
}));

export function rememberUpload(project: string, assetId: string, file: File): void {
  usePreview.setState((state) => ({
    project,
    files: new Map(state.project === project ? state.files : []).set(assetId, file),
  }));
}

export function clearUploads(): void {
  usePreview.setState({ project: null, files: new Map(), buffering: false });
}

/** Only the editor owns object URLs. Export always reads the original asset. */
export function localSource(
  project: string,
  source: { readonly assetId: string; readonly videoCodec: string | null },
  video: HTMLVideoElement,
): File | null {
  const state = usePreview.getState();
  const file = state.files.get(source.assetId);
  if (state.project !== project || !file) return null;
  const codec = source.videoCodec;
  if (codec === "h264" && video.canPlayType('video/mp4; codecs="avc1.42E01E"')) return file;
  if (codec === "hevc" && video.canPlayType('video/mp4; codecs="hvc1"')) return file;
  if (codec === "vp9" && video.canPlayType('video/webm; codecs="vp9"')) return file;
  return null;
}
