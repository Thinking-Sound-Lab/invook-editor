// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { CancelledFailure, Context, heartbeat } from "@temporalio/activity";

export function createActivities(log) {
  return {
    async planRender(input) {
      log.push({ step: "planRender", renderId: input.renderId });
      return { chunkCount: input.chunkCount ?? 2, framesPerChunk: input.framesPerChunk ?? 4, hasAudio: false };
    },
    async renderChunk(input) {
      const context = Context.current();
      let heartbeats = 0;
      if (!input.markerPath) {
        heartbeat({ frame: input.frames ?? 1 });
        heartbeats += 1;
        log.push({ step: "renderChunk", index: input.index, heartbeats, stopped: false });
        return { index: input.index, stopped: false, heartbeats, standIn: "local-subprocess" };
      }
      const child = spawn(
        process.execPath,
        [fileURLToPath(new URL("./lambda-stand-in.mjs", import.meta.url)), JSON.stringify(input)],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      let output = "";
      let errorOutput = "";
      child.stdout.on("data", (chunk) => {
        output += chunk.toString();
      });
      child.stderr.on("data", (chunk) => {
        errorOutput += chunk.toString();
      });
      const exited = new Promise((resolve, reject) => {
        child.on("error", reject);
        child.on("close", (code) => resolve(code));
      });
      try {
        while (child.exitCode === null) {
          if (context.cancellationSignal.aborted) {
            log.push({ step: "renderChunk", index: input.index, heartbeats, stopped: true });
            throw new CancelledFailure("render cancelled");
          }
          heartbeat({ waiting: true });
          heartbeats += 1;
          await Promise.race([
            exited.then(() => {}),
            new Promise((resolve) => setTimeout(resolve, 300)),
          ]);
        }
      } finally {
        // The Lambda stand-in is not killed here. cancelRender writes the marker
        // the stand-in checks, which is the plan's mechanism.
      }
      const code = child.exitCode === null ? null : await exited;
      log.push({
        step: "renderChunk",
        index: input.index,
        heartbeats,
        code,
        output: output.trim(),
        stderr: errorOutput.trim().slice(0, 500),
      });
      return { index: input.index, heartbeats, code, output: output.trim(), standIn: "local-subprocess" };
    },
    async assemble(input) {
      log.push({ step: "assemble", renderId: input.renderId });
      return { renderId: input.renderId, stitched: true };
    },
    async cancelRender(input) {
      if (input.markerPath) {
        await writeFile(input.markerPath, "cancelled\n");
      }
      log.push({ step: "cancelRender", renderId: input.renderId, marker: input.markerPath ?? null });
      return { cancelled: true };
    },
  };
}
