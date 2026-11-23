// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export type SpringConfig = {
  mass?: number;
  damping?: number;
  stiffness?: number;
  overshootClamping?: boolean;
};

export type SpringOptions = {
  frame: number;
  fps: number;
  from?: number;
  to?: number;
  config?: SpringConfig;
};

/** Damped harmonic motion, sampled at a frame. The result is  a pure function of that frame. */
export function spring(options: SpringOptions): number {
  const mass = options.config?.mass ?? 1;
  const damping = options.config?.damping ?? 10;
  const stiffness = options.config?.stiffness ?? 100;
  const overshootClamping = options.config?.overshootClamping ?? false;
  const from = options.from ?? 0;
  const to = options.to ?? 1;
  if (!(options.fps > 0) || !(mass > 0) || !(stiffness > 0)) {
    throw new Error("spring requires a positive frame rate, mass and stiffness.");
  }
  const omega = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  const time = options.frame / options.fps;
  let progress: number;
  if (zeta < 1) {
    const omegaD = omega * Math.sqrt(1 - zeta * zeta);
    progress =
      1 -
      Math.exp(-zeta * omega * time) *
        (Math.cos(omegaD * time) + ((zeta * omega) / omegaD) * Math.sin(omegaD * time));
  } else if (zeta === 1) {
    progress = 1 - Math.exp(-omega * time) * (1 + omega * time);
  } else {
    const omegaD = omega * Math.sqrt(zeta * zeta - 1);
    progress =
      1 -
      Math.exp(-zeta * omega * time) *
        (Math.cosh(omegaD * time) + ((zeta * omega) / omegaD) * Math.sinh(omegaD * time));
  }
  if (overshootClamping) progress = Math.min(1, progress);
  return from + (to - from) * progress;
}
