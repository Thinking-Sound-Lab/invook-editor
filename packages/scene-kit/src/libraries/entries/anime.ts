// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { engine } from "animejs";
import { registerSeekable } from "../registry.js";

// Anime reads Date.now, which the runtime shim owns. Its own animation frame
// loop is switched off so a seek is the only thing that moves it.
engine.useDefaultMainLoop = false;

registerSeekable(() => {
  engine.update();
});

export * from "animejs";
