// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  CancellationScope,
  executeChild,
  isCancellation,
  proxyActivities,
} from "@temporalio/workflow";

interface Activities {
  ingestAsset(id: string): Promise<void>;
  fetchAsset(id: string): Promise<void>;
  renderProject(id: string): Promise<void>;
  cancelRender(id: string): Promise<void>;
}

/**
 * Two minutes, as plan section 9.3 specifies. The SDK forwards a heartbeat to
 * the server at most every 80% of this timeout, about 96 seconds, and each one
 * that arrives is a billed action. Calling heartbeat more often does not add
 * actions. A dead worker is noticed within this timeout.
 *
 * Cancellation does not wait for that heartbeat. `TRY_CANCEL` (the SDK
 * default, named here) fails the activity call in the workflow immediately, so
 * `cancelRender` can write the cancel marker without waiting for the chunk.
 * The activity itself learns about the cancel on its next delivered heartbeat.
 * See ADR 0030.
 */
const activities = proxyActivities<Activities>({
  startToCloseTimeout: "30 minutes",
  heartbeatTimeout: "2 minutes",
  cancellationType: "TRY_CANCEL",
});

export async function ingestAsset(id: string): Promise<void> {
  await activities.ingestAsset(id);
}

export async function importFromUrl(id: string): Promise<void> {
  await activities.fetchAsset(id);
  await executeChild(ingestAsset, { workflowId: `ingest-${id}`, args: [id] });
}

export async function renderProject(id: string): Promise<void> {
  try {
    await activities.renderProject(id);
  } catch (error) {
    if (isCancellation(error)) {
      await CancellationScope.nonCancellable(() => activities.cancelRender(id));
    }
    throw error;
  }
}
