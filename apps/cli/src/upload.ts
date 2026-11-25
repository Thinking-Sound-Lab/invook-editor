// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { InvookClient } from "@invook/sdk";

export type UploadDeps = {
  readonly fetch?: typeof fetch;
  readonly readFile?: (path: string) => Uint8Array;
};

export async function uploadLocalFile(
  argv: readonly string[],
  client: InvookClient,
  deps: UploadDeps = {},
): Promise<{ readonly exitCode: number; readonly stdout: string }> {
  const parsed = flags(argv);
  const projectId = typeof parsed["project"] === "string" ? parsed["project"] : "";
  const path = positional(argv);
  if (!projectId || !path) {
    return { exitCode: 1, stdout: "Usage: invook upload <file> --project <id>\n" };
  }
  if (parsed["sequence"] === true) {
    return { exitCode: 1, stdout: "Upload one video file.\n" };
  }
  const read = deps.readFile ?? ((file: string) => new Uint8Array(readFileSync(file)));
  const bytes = read(path);
  const filename = path.split("/").pop() ?? "upload.bin";
  const contentType = contentTypeOf(filename);
  const created = (await client.call("create_upload", {
    projectId,
    filename,
    sizeBytes: bytes.byteLength,
    contentType,
  })) as { assetId: string; uploadUrl: string };
  const upload = await (deps.fetch ?? fetch)(created.uploadUrl, {
    method: "PUT",
    headers: { "content-type": contentType },
    body: bytes,
  });
  if (!upload.ok) {
    return { exitCode: 1, stdout: "The upload was refused.\n" };
  }
  const completed = await client.call("complete_upload", { assetId: created.assetId });
  return { exitCode: 0, stdout: `${JSON.stringify(completed)}\n` };
}

function flags(argv: readonly string[]): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token?.startsWith("--")) continue;
    const key = token.slice(2).replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) {
      output[key] = true;
      continue;
    }
    index += 1;
    output[key] = /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value;
  }
  return output;
}

function positional(argv: readonly string[]): string | undefined {
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    const previous = argv[index - 1];
    if (!token || token.startsWith("--") || previous?.startsWith("--")) continue;
    return token;
  }
  return undefined;
}

function contentTypeOf(filename: string): string {
  if (filename.endsWith(".mp4") || filename.endsWith(".m4v")) return "video/mp4";
  if (filename.endsWith(".mov")) return "video/quicktime";
  if (filename.endsWith(".wav")) return "audio/wav";
  return "application/octet-stream";
}
