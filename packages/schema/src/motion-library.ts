// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { MotionParam } from "./layer-math.js";

/**
 * Motion graphics that come with the editor, written to the same contract as
 * motion an agent writes (ADR 0046): a script with function draw(ctx, frame),
 * and the settings a person can change. Adding one copies its code into the
 * project, so later changes here do not change finished videos.
 */
export type LibraryMotion = {
  readonly name: string;
  readonly description: string;
  /** Seconds it lasts when added. */
  readonly seconds: number;
  readonly code: string;
  readonly params: readonly MotionParam[];
};

export const MOTION_LIBRARY: readonly LibraryMotion[] = [
  {
    name: "Progress bar",
    description: "A bar across the top that fills while it shows.",
    seconds: 8,
    params: [
      { key: "color", label: "Colour", type: "color", value: "#dd41c6" },
      {
        key: "thickness",
        label: "Thickness",
        type: "number",
        value: 1.2,
        min: 0.4,
        max: 4,
        step: 0.1,
      },
    ],
    code: `function draw(ctx, frame) {
  const { width, height, progress, params } = frame;
  const size = Math.max(2, (Math.min(width, height) * params.thickness) / 100);
  ctx.fillStyle = "rgba(255,255,255,0.28)";
  ctx.fillRect(0, 0, width, size);
  ctx.fillStyle = params.color;
  ctx.fillRect(0, 0, width * progress, size);
}`,
  },
  {
    name: "Counter",
    description: "A number that counts up, with a line under it.",
    seconds: 3,
    params: [
      { key: "to", label: "Count to", type: "number", value: 1000, min: 0, max: 1000000, step: 1 },
      { key: "suffix", label: "After the number", type: "text", value: "+" },
      { key: "label", label: "Line under it", type: "text", value: "creators edit this way" },
      { key: "color", label: "Colour", type: "color", value: "#ffd84d" },
    ],
    code: `function draw(ctx, frame) {
  const { width, height, t, duration, params } = frame;
  const unit = Math.min(width, height);
  const counting = Math.min(1, t / Math.max(0.3, duration * 0.6));
  const value = Math.round(params.to * (1 - Math.pow(1 - counting, 3)));
  ctx.globalAlpha = Math.max(0, Math.min(1, t / 0.2, (duration - t) / 0.2));
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  const y = height * 0.36;
  ctx.font = "800 " + unit * 0.17 + "px system-ui, sans-serif";
  const text = value.toLocaleString("en-US") + params.suffix;
  ctx.lineWidth = unit * 0.02;
  ctx.strokeStyle = "rgba(0,0,0,0.65)";
  ctx.strokeText(text, width / 2, y);
  ctx.fillStyle = params.color;
  ctx.fillText(text, width / 2, y);
  ctx.font = "600 " + unit * 0.05 + "px system-ui, sans-serif";
  ctx.lineWidth = unit * 0.012;
  ctx.strokeText(params.label, width / 2, y + unit * 0.13);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(params.label, width / 2, y + unit * 0.13);
}`,
  },
  {
    name: "Call to action",
    description: "A pill that rises in near the bottom, with a nudging arrow.",
    seconds: 4,
    params: [
      { key: "text", label: "Text", type: "text", value: "Follow for part 2" },
      { key: "color", label: "Colour", type: "color", value: "#dd41c6" },
    ],
    code: `function draw(ctx, frame) {
  const { width, height, t, duration, params } = frame;
  const unit = Math.min(width, height);
  const enter = 1 - Math.pow(1 - Math.min(1, t / 0.45), 3);
  const leave = Math.max(0, Math.min(1, (duration - t) / 0.3));
  ctx.font = "700 " + unit * 0.05 + "px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  const pillHeight = unit * 0.11;
  const pillWidth = ctx.measureText(params.text).width + unit * 0.2;
  const x = width / 2 - pillWidth / 2;
  const y = height * 0.8 - pillHeight / 2 + (1 - enter) * unit * 0.2;
  ctx.globalAlpha = Math.min(enter, leave);
  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = unit * 0.03;
  ctx.shadowOffsetY = unit * 0.01;
  ctx.fillStyle = params.color;
  ctx.beginPath();
  ctx.roundRect(x, y, pillWidth, pillHeight, pillHeight / 2);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(params.text, x + unit * 0.06, y + pillHeight / 2);
  const nudge = Math.sin(t * 6) * unit * 0.008;
  const ax = x + pillWidth - unit * 0.075 + nudge;
  const ay = y + pillHeight / 2;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = unit * 0.009;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(ax - unit * 0.028, ay);
  ctx.lineTo(ax + unit * 0.01, ay);
  ctx.moveTo(ax - unit * 0.006, ay - unit * 0.016);
  ctx.lineTo(ax + unit * 0.01, ay);
  ctx.lineTo(ax - unit * 0.006, ay + unit * 0.016);
  ctx.stroke();
}`,
  },
];
