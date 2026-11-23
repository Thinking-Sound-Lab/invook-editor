// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { executeChild, proxyActivities } from "@temporalio/workflow";

interface Activities {
  ingestAsset(id: string): Promise<void>;
  fetchAsset(id: string): Promise<void>;
  renderProject(id: string): Promise<void>;
}

const activities = proxyActivities<Activities>({
  startToCloseTimeout: "30 minutes",
  heartbeatTimeout: "1 minute",
});

export async function ingestAsset(id: string): Promise<void> {
  await activities.ingestAsset(id);
}

export async function importFromUrl(id: string): Promise<void> {
  await activities.fetchAsset(id);
  await executeChild(ingestAsset, { workflowId: `ingest-${id}`, args: [id] });
}

export async function renderProject(id: string): Promise<void> {
  await activities.renderProject(id);
}
