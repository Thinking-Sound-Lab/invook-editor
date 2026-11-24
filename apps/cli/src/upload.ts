// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { InvookClient, packTar } from "@invook/sdk";

export type UploadDeps = {
  readonly fetch?: typeof fetch;
  readonly readFile?: (path: string) => Uint8Array;
  readonly listFiles?: (path: string) => readonly { name: string; bytes: Uint8Array }[];
};

export async function uploadSequence(
  argv: readonly string[],
  client: InvookClient,
  deps: UploadDeps = {},
): Promise<{ readonly exitCode: number; readonly stdout: string }> {
  const parsed = flags(argv);
  const projectId = typeof parsed["project"] === "string" ? parsed["project"] : "";
  const fps = parsed["fps"];
  const path = positional(argv);
  if (!projectId || !path) {
    return {
      exitCode: 1,
      stdout: "Usage: invook upload <path> --project <id> [--sequence --fps 24]\n",
    };
  }
  const sequence = parsed["sequence"] === true;
  if (sequence && fps !== 24 && fps !== 25 && fps !== 30 && fps !== 60) {
    return { exitCode: 1, stdout: "Sequence fps must be 24, 25, 30 or 60.\n" };
  }
  const read = deps.readFile ?? ((file: string) => new Uint8Array(readFileSync(file)));
  let bytes: Uint8Array;
  let filename: string;
  let contentType: string;
  if (sequence) {
    const files = deps.listFiles
      ? deps.listFiles(path)
      : readdirSync(path)
          .filter((name) => name.toLowerCase().endsWith(".png"))
          .sort()
          .map((name) => ({ name, bytes: read(join(path, name)) }));
    if (files.length === 0) {
      return { exitCode: 1, stdout: "The folder has no PNG frames.\n" };
    }
    bytes = packTar(files.map((file) => ({ name: file.name, bytes: file.bytes })));
    filename = "sequence.tar";
    contentType = "application/x-tar";
  } else {
    bytes = read(path);
    filename = path.split("/").pop() ?? "upload.bin";
    contentType = contentTypeOf(filename);
  }
  const created = (await client.call("create_upload", {
    projectId,
    filename,
    sizeBytes: bytes.byteLength,
    contentType,
    ...(sequence && (fps === 24 || fps === 25 || fps === 30 || fps === 60)
      ? { sequence: { fps } }
      : {}),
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
  if (filename.endsWith(".png")) return "image/png";
  if (filename.endsWith(".wav")) return "audio/wav";
  if (filename.endsWith(".zip")) return "application/zip";
  if (filename.endsWith(".mp4") || filename.endsWith(".m4v")) return "video/mp4";
  if (filename.endsWith(".mov")) return "video/quicktime";
  return "application/octet-stream";
}
