// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { timerFlush } from "d3";
import { registerSeekable } from "../registry.js";

// d3 timers read performance.now, which the runtime shim owns. Flushing
// applies that time on the seek instead of waiting for a real frame.
registerSeekable(() => {
  timerFlush();
});

export * from "d3";
