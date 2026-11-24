// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import lottieModule, {
  type AnimationConfigWithData,
  type AnimationConfigWithPath,
  type AnimationItem,
  type LottiePlayer,
} from "lottie-web";
import { registerSeekable } from "../registry.js";

const imported = lottieModule as unknown as LottiePlayer & { default?: LottiePlayer };
const lottie: LottiePlayer =
  typeof imported.loadAnimation === "function" ? imported : (imported.default ?? imported);
const running = new Set<AnimationItem>();
const loadAnimation = lottie.loadAnimation.bind(lottie);

lottie.loadAnimation = ((
  params: AnimationConfigWithPath | AnimationConfigWithData,
): AnimationItem => {
  const animation = loadAnimation({ ...params, autoplay: false });
  animation.pause();
  running.add(animation);
  return animation;
}) as typeof lottie.loadAnimation;

registerSeekable((clock) => {
  const frame = (clock.timeMs / 1000) * clock.fps;
  for (const animation of running) animation.goToAndStop(frame, true);
});

export default lottie;
