// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { JobStatus } from "@invook/ports";
import { workflowEngineContract } from "@invook/testing";
import { describe, expect, it } from "vitest";
import {
  adapterId,
  createTemporalEngine,
  dependsOn,
  packageId,
  workflowName,
  type WorkflowClient,
} from "./index.js";

describe("@invook/workflow-temporal", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/workflow-temporal");
    expect([...dependsOn]).toEqual(["@invook/ports"]);
    expect(adapterId).toBe("workflow-temporal");
    expect(workflowName("import-url")).toBe("importFromUrl");
  });

  it("starts each workflow id once through the injected client", async () => {
    const jobs = new Map<string, JobStatus>();
    let starts = 0;
    const client: WorkflowClient = {
      async start(input) {
        starts += 1;
        if (!jobs.has(input.workflowId)) {
          jobs.set(input.workflowId, "completed");
        }
      },
      async cancel(workflowId) {
        jobs.set(workflowId, "cancelled");
      },
      async describe(workflowId) {
        return jobs.get(workflowId) ?? "unknown";
      },
    };
    await workflowEngineContract(createTemporalEngine(client));
    expect(starts).toBe(3);
  });
});
