// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { cssEasing } from "./easing.js";
import type { SceneContext } from "./define-scene.js";

export type TweenProps = {
  opacity?: number;
  x?: number;
  y?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  rotate?: number;
};

export type TweenOptions = {
  duration: number;
  delay?: number;
  stagger?: number;
  ease?: string | readonly [number, number, number, number];
};

type TransformParts = {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotate: number;
};

const IDENTITY: TransformParts = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotate: 0 };

export type SceneTimeline = {
  to: (targets: TweenTarget, props: TweenProps, options: TweenOptions) => SceneTimeline;
  from: (targets: TweenTarget, props: TweenProps, options: TweenOptions) => SceneTimeline;
};

type TweenTarget = Element | Element[] | NodeListOf<Element>;

export function timeline(context: SceneContext): SceneTimeline {
  // Tweens are Web Animations. The runtime seeks them; the context keeps the call on the scene.
  void context;
  const api: SceneTimeline = {
    to(targets, props, options) {
      animateTargets(targets, props, options, "to");
      return api;
    },
    from(targets, props, options) {
      animateTargets(targets, props, options, "from");
      return api;
    },
  };
  return api;
}

function animateTargets(
  targets: TweenTarget,
  props: TweenProps,
  options: TweenOptions,
  direction: "to" | "from",
): void {
  if (!(options.duration >= 0)) {
    throw new Error("A scene tween needs a duration in seconds.");
  }
  const elements = asElements(targets);
  elements.forEach((element, index) => {
    const delay = (options.delay ?? 0) + index * (options.stagger ?? 0);
    const timing: KeyframeAnimationOptions = {
      duration: options.duration * 1000,
      delay: delay * 1000,
      easing: cssEasing(options.ease),
      fill: "both",
    };
    const current = readTransform(element);
    if (hasTransform(props)) {
      const from = direction === "to" ? current : applyProps(current, props);
      const to = direction === "to" ? applyProps(current, props) : current;
      const animation = element.animate(
        [{ transform: formatTransform(from) }, { transform: formatTransform(to) }],
        timing,
      );
      animation.pause();
    }
    if (props.opacity !== undefined) {
      const computed = Number(
        element.ownerDocument.defaultView?.getComputedStyle(element).opacity ?? "1",
      );
      const from = direction === "to" ? computed : props.opacity;
      const to = direction === "to" ? props.opacity : computed;
      const animation = element.animate(
        [{ opacity: String(from) }, { opacity: String(to) }],
        timing,
      );
      animation.pause();
    }
  });
}

function asElements(targets: TweenTarget): Element[] {
  if (targets instanceof Element) return [targets];
  return [...targets];
}

function hasTransform(props: TweenProps): boolean {
  return (
    props.x !== undefined ||
    props.y !== undefined ||
    props.scale !== undefined ||
    props.scaleX !== undefined ||
    props.scaleY !== undefined ||
    props.rotate !== undefined
  );
}

function applyProps(base: TransformParts, props: TweenProps): TransformParts {
  return {
    x: props.x ?? base.x,
    y: props.y ?? base.y,
    scaleX: props.scaleX ?? props.scale ?? base.scaleX,
    scaleY: props.scaleY ?? props.scale ?? base.scaleY,
    rotate: props.rotate ?? base.rotate,
  };
}

function formatTransform(parts: TransformParts): string {
  return `translate(${parts.x}px, ${parts.y}px) rotate(${parts.rotate}deg) scale(${parts.scaleX}, ${parts.scaleY})`;
}

function readTransform(element: Element): TransformParts {
  const value = element.ownerDocument.defaultView?.getComputedStyle(element).transform ?? "none";
  if (!value || value === "none") return { ...IDENTITY };
  const match = /matrix\(\s*([^)]+)\)/.exec(value);
  const body = match?.[1];
  if (!body) return { ...IDENTITY };
  const parts = body.split(",").map((part) => Number(part.trim()));
  const [a, b, c, d, e, f] = parts;
  if ([a, b, c, d, e, f].some((part) => part === undefined || Number.isNaN(part)))
    return { ...IDENTITY };
  return {
    x: e as number,
    y: f as number,
    scaleX: Math.hypot(a as number, b as number) || 1,
    scaleY: Math.hypot(c as number, d as number),
    rotate: (Math.atan2(b as number, a as number) * 180) / Math.PI,
  };
}
