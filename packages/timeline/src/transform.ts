// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Transform } from "./document.js";
import type { LayerBox } from "./graph.js";

export { defaultTransform } from "./document.js";

/**
 * x and y are the top left of the unscaled box. Scale and rotation are around
 * its centre. Text uses the project frame as its box, because a text clip has
 * alignment but no width. Shapes use their own width and height. Images, video
 * and sequences use the asset's dimensions.
 */
export function placeBox(transform: Transform, width: number, height: number): LayerBox {
  return {
    x: transform.x,
    y: transform.y,
    width,
    height,
    scale: transform.scale,
    rotation: transform.rotation,
  };
}
