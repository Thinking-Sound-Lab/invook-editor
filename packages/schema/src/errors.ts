// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/** A refused edit, with a sentence a person or an agent can act on. */
export class TimelineEditError extends Error {
  override readonly name = "TimelineEditError";
}
