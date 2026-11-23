// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { CancellationScope, isCancellation, proxyActivities } from "@temporalio/workflow";

const steps = proxyActivities({
  startToCloseTimeout: "2 minutes",
  heartbeatTimeout: "4 seconds",
  retry: { maximumAttempts: 2 },
});

export async function renderVideo(input) {
  const plan = await steps.planRender(input);
  const chunks = [];
  for (let index = 0; index < plan.chunkCount; index += 1) {
    chunks.push(steps.renderChunk({ ...input, index, frames: plan.framesPerChunk }));
  }
  const rendered = await Promise.all(chunks);
  const assembled = await steps.assemble(input);
  return { plan, rendered, assembled };
}

export async function renderVideoCancel(input) {
  try {
    await steps.planRender(input);
    await steps.renderChunk({
      ...input,
      index: 0,
      frames: input.frames,
      frameMs: input.frameMs,
      checkEvery: input.checkEvery,
      markerPath: input.markerPath,
    });
    await steps.assemble(input);
    return { cancelled: false };
  } catch (error) {
    await CancellationScope.nonCancellable(async () => {
      if (isCancellation(error)) {
        await steps.cancelRender(input);
      }
    });
    throw error;
  }
}
