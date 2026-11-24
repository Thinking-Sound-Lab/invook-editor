// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { planLocalStack, withDevUploadSecret } from "./local-stack.mjs";

const binaries = {
  docker: "/usr/bin/docker",
  dockerRunning: true,
  supabase: "/usr/local/bin/supabase",
  minio: "/usr/local/bin/minio",
  minioData: "/tmp/minio-data",
  temporal: "/usr/local/bin/temporal",
  temporalDb: "/tmp/temporal.db",
};

describe("planLocalStack", () => {
  it("starts supabase, MinIO and the Temporal dev server when their ports are closed", () => {
    const plan = planLocalStack({
      ports: { postgres: false, minio: false, temporal: false },
      binaries,
    });
    expect(plan.missing).toEqual([]);
    expect(plan.steps.map((step) => step.name)).toEqual(["supabase", "minio", "temporal"]);
    expect(plan.steps[0]?.args).toEqual(["start"]);
    expect(plan.steps[0]?.env.INVOOK_DATABASE_ADMIN_URL).toContain("54322");
    expect(plan.steps[2]?.args).toContain("start-dev");
  });

  it("leaves a port that is already open", () => {
    const plan = planLocalStack({
      ports: { postgres: true, minio: true, temporal: true },
      binaries,
    });
    expect(plan.steps).toEqual([]);
    expect(plan.missing).toEqual([]);
  });

  it("names the missing tool instead of starting a partial stack", () => {
    const plan = planLocalStack({
      ports: { postgres: false, minio: false, temporal: false },
      binaries: {
        ...binaries,
        docker: undefined,
        dockerRunning: false,
        minio: undefined,
        temporal: undefined,
      },
    });
    expect(plan.steps).toEqual([]);
    expect(plan.missing.join("\n")).toMatch(/Docker is not installed/);
    expect(plan.missing.join("\n")).toMatch(/MinIO is not on PATH/);
    expect(plan.missing.join("\n")).toMatch(/Temporal CLI is not on PATH/);
  });

  it("says when the daemon is up but the socket is root-only", () => {
    const plan = planLocalStack({
      ports: { postgres: false, minio: true, temporal: true },
      binaries: { ...binaries, dockerRunning: false, dockerSocket: "root-only" },
    });
    expect(plan.steps).toEqual([]);
    expect(plan.missing[0]).toMatch(/docker.sock/);
  });

  it("says when Docker is installed but the daemon is not running", () => {
    const plan = planLocalStack({
      ports: { postgres: false, minio: true, temporal: true },
      binaries: { ...binaries, dockerRunning: false },
    });
    expect(plan.steps).toEqual([]);
    expect(plan.missing[0]).toMatch(/sudo dockerd/);
  });
});

describe("withDevUploadSecret", () => {
  it("sets a secret that is not the public literal", () => {
    const first = withDevUploadSecret({ INVOOK_DEV: "1" });
    const second = withDevUploadSecret({ INVOOK_DEV: "1" });
    expect(first.INVOOK_DEV).toBe("1");
    expect(first.INVOOK_UPLOAD_SECRET).not.toBe("local-upload-secret");
    expect(first.INVOOK_UPLOAD_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(second.INVOOK_UPLOAD_SECRET).not.toBe(first.INVOOK_UPLOAD_SECRET);
  });

  it("replaces a missing or literal secret and keeps a real one", () => {
    expect(withDevUploadSecret({ INVOOK_UPLOAD_SECRET: "" }).INVOOK_UPLOAD_SECRET).not.toBe(
      "local-upload-secret",
    );
    expect(
      withDevUploadSecret({ INVOOK_UPLOAD_SECRET: "local-upload-secret" }).INVOOK_UPLOAD_SECRET,
    ).not.toBe("local-upload-secret");
    const kept = withDevUploadSecret({ INVOOK_UPLOAD_SECRET: "already-a-real-secret" });
    expect(kept.INVOOK_UPLOAD_SECRET).toBe("already-a-real-secret");
  });
});
