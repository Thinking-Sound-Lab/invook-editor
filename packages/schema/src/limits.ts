// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/** A phone video for the cut chat. Stricter than the storage ceiling. */
export const PHONE_VIDEO_BYTES = 1024 * 1024 * 1024;
export const PHONE_VIDEO_SECONDS = 15 * 60;

/** Names the phone-video limit a file crossed. A file inside both limits returns null. */
export function phoneVideoLimitMessage(input: {
  readonly sizeBytes?: number;
  readonly durationSeconds?: number;
}): string | null {
  const overSize = input.sizeBytes !== undefined && input.sizeBytes > PHONE_VIDEO_BYTES;
  const overTime =
    input.durationSeconds !== undefined && input.durationSeconds > PHONE_VIDEO_SECONDS;
  if (overSize && overTime) {
    return "This file is over 1 GB and longer than 15 minutes.";
  }
  if (overSize) {
    return "This file is over 1 GB.";
  }
  if (overTime) {
    return "This video is longer than 15 minutes.";
  }
  return null;
}
