// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import * as motion from "motion";
import { bindAnimationFactory } from "../bind.js";

const bound = bindAnimationFactory(motion.animate, "s");

/** Seekable `animate`. The rest of Motion is on the `motion` namespace. */
export function animate(
  ...args: Parameters<typeof motion.animate>
): ReturnType<typeof motion.animate> {
  return bound.create(...args);
}

export { motion };
