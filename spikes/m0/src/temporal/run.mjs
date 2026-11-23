// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, Connection } from "@temporalio/client";
import { NativeConnection, Worker } from "@temporalio/worker";
import { createActivities } from "./activities.mjs";

const temporal = process.env.TEMPORAL_CLI ?? "/tmp/invook-m0/bin/temporal";
const address = "127.0.0.1:7233";
const namespace = "default";
const taskQueue = "invook-m0";
const log = [];
const db = await mkdtemp(join(tmpdir(), "invook-temporal-"));

const server = spawn(temporal, ["server", "start-dev", "--ip", "127.0.0.1", "--port", "7233", "--ui-port", "8233", "--db-filename", join(db, "dev.db"), "--log-format", "json"], {
  stdio: ["ignore", "pipe", "pipe"],
});
let serverLog = "";
server.stdout.on("data", (chunk) => {
  serverLog += chunk.toString();
});
server.stderr.on("data", (chunk) => {
  serverLog += chunk.toString();
});

async function waitForPort() {
  const started = Date.now();
  while (Date.now() - started < 20000) {
    try {
      const connection = await Connection.connect({ address });
      await connection.close();
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  throw new Error(`temporal dev server did not open\n${serverLog.slice(-1500)}`);
}

const EVENT_NAMES = {
  1: "EVENT_TYPE_WORKFLOW_EXECUTION_STARTED",
  2: "EVENT_TYPE_WORKFLOW_EXECUTION_COMPLETED",
  5: "EVENT_TYPE_WORKFLOW_TASK_SCHEDULED",
  6: "EVENT_TYPE_WORKFLOW_TASK_STARTED",
  7: "EVENT_TYPE_WORKFLOW_TASK_COMPLETED",
  10: "EVENT_TYPE_ACTIVITY_TASK_SCHEDULED",
  11: "EVENT_TYPE_ACTIVITY_TASK_STARTED",
  12: "EVENT_TYPE_ACTIVITY_TASK_COMPLETED",
  15: "EVENT_TYPE_ACTIVITY_TASK_CANCEL_REQUESTED",
  16: "EVENT_TYPE_ACTIVITY_TASK_CANCELED",
  17: "EVENT_TYPE_TIMER_STARTED",
  20: "EVENT_TYPE_WORKFLOW_EXECUTION_CANCEL_REQUESTED",
  21: "EVENT_TYPE_WORKFLOW_EXECUTION_CANCELED",
  26: "EVENT_TYPE_WORKFLOW_EXECUTION_SIGNALED",
};

function eventName(eventType) {
  if (typeof eventType === "string") {
    return eventType;
  }
  return EVENT_NAMES[eventType] ?? `EVENT_TYPE_${eventType}`;
}

function countEvents(history) {
  const counts = {};
  for (const event of history.events ?? []) {
    const type = eventName(event.eventType);
    counts[type] = (counts[type] ?? 0) + 1;
  }
  const scheduled = counts.EVENT_TYPE_ACTIVITY_TASK_SCHEDULED ?? 0;
  const startedWorkflow = counts.EVENT_TYPE_WORKFLOW_EXECUTION_STARTED ?? 0;
  const timers = counts.EVENT_TYPE_TIMER_STARTED ?? 0;
  const signals = counts.EVENT_TYPE_WORKFLOW_EXECUTION_SIGNALED ?? 0;
  return {
    counts,
    actionsFromHistory: startedWorkflow + scheduled + timers + signals,
    note: "This sum follows Temporal Cloud's published action map: a workflow start, each ACTIVITY_TASK_SCHEDULED, each TIMER_STARTED, and each signal. Activity heartbeats are billable only when they reach the server and have no history event, so they are counted from activity logs. Workflow-task events are not actions. A local dev server is not a Cloud bill.",
  };
}

await waitForPort();
const connection = await NativeConnection.connect({ address });
const worker = await Worker.create({
  connection,
  namespace,
  taskQueue,
  workflowsPath: fileURLToPath(new URL("./workflows.mjs", import.meta.url)),
  activities: createActivities(log),
});
const workerRun = worker.run();
const client = new Client({ connection: await Connection.connect({ address }), namespace });

const happyId = `render-measured-${Date.now()}`;
const measured = await client.workflow.execute("renderVideo", {
  taskQueue,
  workflowId: happyId,
  args: [{ renderId: happyId, chunkCount: 2, framesPerChunk: 4 }],
});
const measuredHistory = await client.workflow.getHandle(happyId).fetchHistory();

const markerDir = await mkdtemp(join(tmpdir(), "invook-cancel-"));
const markerPath = join(markerDir, "cancel-marker");
const statusPath = join(markerDir, "lambda-status.json");
const cancelId = `render-cancel-${Date.now()}`;
const cancelHandle = await client.workflow.start("renderVideoCancel", {
  taskQueue,
  workflowId: cancelId,
  args: [
    {
      renderId: cancelId,
      frames: 400,
      frameMs: 15,
      checkEvery: 50,
      markerPath,
      statusPath,
    },
  ],
});
await new Promise((resolve) => setTimeout(resolve, 1200));
await cancelHandle.cancel();
let cancelError = null;
try {
  await cancelHandle.result();
} catch (error) {
  cancelError = error.name ?? String(error);
}
await new Promise((resolve) => setTimeout(resolve, 3000));
let lambdaStatus = null;
try {
  lambdaStatus = JSON.parse(await readFile(statusPath, "utf8"));
} catch {
  lambdaStatus = null;
}
const cancelHistory = await cancelHandle.fetchHistory();

worker.shutdown();
await workerRun.catch(() => {});
await connection.close();
server.kill("SIGTERM");
await rm(db, { recursive: true, force: true }).catch(() => {});

const heartbeats = log.filter((entry) => entry.step === "renderChunk").reduce((sum, entry) => sum + (entry.heartbeats ?? 0), 0);
const result = {
  devServer: "temporal server start-dev",
  temporalCli: temporal,
  happy: measured,
  twoChunkHistory: countEvents(measuredHistory),
  heartbeatCallsRecorded: heartbeats,
  cancel: {
    error: cancelError,
    lambdaStatus,
    history: countEvents(cancelHistory),
    markerWritten: log.some((entry) => entry.step === "cancelRender"),
    stoppedBeforeEnd: Boolean(lambdaStatus?.stopped) && lambdaStatus.frame < 400,
  },
  activityLog: log,
};
const out = new URL("../../results/temporal.json", import.meta.url);
await writeFile(out, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
