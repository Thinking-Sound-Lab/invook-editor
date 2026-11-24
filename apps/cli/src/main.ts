// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { operations } from "@invook/contract";
import { packageId as contractPackageId } from "@invook/contract";
import { InvookClient } from "@invook/sdk";
import { uploadSequence } from "./upload.js";
import { packageId as sdkPackageId } from "@invook/sdk";

export const composition = {
  contract: contractPackageId,
  sdk: sdkPackageId,
} as const;

export interface RunDeps {
  readonly fetch?: typeof fetch;
  readonly home?: string;
  readonly env?: Record<string, string | undefined>;
  readonly readFile?: (path: string) => Uint8Array;
  readonly listFiles?: (path: string) => readonly { name: string; bytes: Uint8Array }[];
}

const help = `invook — Invook command line

Usage:
  invook --help
  invook --version
  invook login
  invook auth confirm <code>
  invook whoami
  invook project create --name "Demo"
  invook upload <projectId> <file>
  invook upload <path> --sequence --fps 24 --project <id>
  invook cut trim --asset-id <id> --start 12 --end 18
  invook cut drop --asset-id <id> --start 12 --end 18
  invook cut export --asset-id <id>
  invook mcp
  invook open <projectId>

Other commands follow the public tool list. Pass fields as --flag value.
Times are seconds. A missing verb exits with an error.
`;

export function readVersion(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const packageJson = JSON.parse(readFileSync(join(here, "../package.json"), "utf8")) as {
    version: string;
  };
  return packageJson.version;
}

export async function run(
  argv: readonly string[],
  deps: RunDeps = {},
): Promise<{ readonly exitCode: number; readonly stdout: string }> {
  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    return { exitCode: 0, stdout: help };
  }
  if (argv.includes("--version") || argv.includes("-v")) {
    return { exitCode: 0, stdout: `${readVersion()}\n` };
  }
  try {
    const config = loadConfig(argv, deps);
    const client = new InvookClient({
      baseUrl: config.baseUrl,
      ...(config.apiKey ? { apiKey: config.apiKey } : {}),
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
    });
    if (argv[0] === "login") {
      const pairing = (await client.request("POST", "/v1/pairing", {})) as {
        code: string;
        url: string;
      };
      let token = "";
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const polled = (await client.request("GET", `/v1/pairing/${pairing.code}`)) as {
          status: string;
          token?: string;
        };
        if (polled.token) {
          token = polled.token;
          break;
        }
      }
      if (!token) {
        return {
          exitCode: 1,
          stdout: `Open ${pairing.url} and confirm the code ${pairing.code}, then run invook login again.\n`,
        };
      }
      saveConfig(config.home, { baseUrl: config.baseUrl, apiKey: token });
      return { exitCode: 0, stdout: "Saved an API key.\n" };
    }
    if (argv[0] === "auth" && argv[1] === "confirm") {
      const code = argv[2];
      if (!code) {
        return { exitCode: 1, stdout: "Usage: invook auth confirm <code>\n" };
      }
      await client.request("POST", `/v1/pairing/${code}/confirm`, {});
      return { exitCode: 0, stdout: "Confirmed.\n" };
    }
    if (argv[0] === "mcp") {
      const { serveStdio } = await import("./stdio.js");
      await serveStdio({
        baseUrl: config.baseUrl,
        ...(config.apiKey ? { apiKey: config.apiKey } : {}),
        ...(deps.fetch ? { fetch: deps.fetch } : {}),
      });
      return { exitCode: 0, stdout: "" };
    }
    if (argv[0] === "upload" && (argv.includes("--sequence") || argv.includes("--project"))) {
      return uploadSequence(argv, client, deps);
    }
    if (argv[0] === "upload" && argv[2] && !argv[1]?.startsWith("--")) {
      const bytes = (deps.readFile ?? readFileSync)(argv[2]);
      const filename = argv[2].split("/").pop() ?? "upload.bin";
      const created = (await client.call("create_upload", {
        projectId: argv[1],
        filename,
        sizeBytes: bytes.byteLength,
        contentType: contentTypeOf(filename),
      })) as { assetId: string; uploadUrl: string };
      const upload = await (deps.fetch ?? fetch)(created.uploadUrl, {
        method: "PUT",
        headers: { "content-type": contentTypeOf(filename) },
        body: bytes,
      });
      if (!upload.ok) {
        return { exitCode: 1, stdout: "The upload was refused.\n" };
      }
      const completed = await client.call("complete_upload", { assetId: created.assetId });
      return { exitCode: 0, stdout: `${JSON.stringify(completed)}\n` };
    }
    if (argv[0] === "open" && argv[1]) {
      const link = await client.call("get_preview_link", { projectId: argv[1], access: "private" });
      return { exitCode: 0, stdout: `${JSON.stringify(link)}\n` };
    }
    const operation = operations.find(
      (item) => item.cli.length > 0 && item.cli.every((part, index) => argv[index] === part),
    );
    if (!operation) {
      return { exitCode: 1, stdout: `Unknown command.\n\n${help}` };
    }
    const input = flags(argv.slice(operation.cli.length));
    const result = await client.call(operation.tool, input);
    return { exitCode: 0, stdout: `${JSON.stringify(result)}\n` };
  } catch (error) {
    return {
      exitCode: 1,
      stdout: `${error instanceof Error ? error.message : "The command failed"}\n`,
    };
  }
}

function loadConfig(
  argv: readonly string[],
  deps: RunDeps,
): { baseUrl: string; apiKey?: string; home: string } {
  const env = deps.env ?? process.env;
  const home = deps.home ?? env.INVOOK_HOME ?? join(env.HOME ?? ".", ".invook");
  const stored = readStored(home);
  const parsed = flags(argv);
  const baseUrl =
    stringFlag(parsed, "base") ?? env.INVOOK_API_URL ?? stored.baseUrl ?? "http://127.0.0.1:3000";
  const apiKey = stringFlag(parsed, "apiKey") ?? env.INVOOK_API_KEY ?? stored.apiKey;
  return { baseUrl, ...(apiKey ? { apiKey } : {}), home };
}

function readStored(home: string): { baseUrl?: string; apiKey?: string } {
  try {
    return JSON.parse(readFileSync(join(home, "config.json"), "utf8")) as {
      baseUrl?: string;
      apiKey?: string;
    };
  } catch {
    return {};
  }
}

function saveConfig(home: string, config: { baseUrl: string; apiKey: string }): void {
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, "config.json"), `${JSON.stringify(config, null, 2)}\n`);
}

function flags(argv: readonly string[]): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token?.startsWith("--")) {
      continue;
    }
    const key = token.slice(2).replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) {
      output[key] = true;
      continue;
    }
    index += 1;
    output[key] = coerce(value);
  }
  return output;
}

function coerce(value: string): unknown {
  if (value.startsWith("{") || value.startsWith("[")) {
    return JSON.parse(value) as unknown;
  }
  if (value === "true" || value === "false") {
    return value === "true";
  }
  if (/^-?\d+(\.\d+)?$/.test(value)) {
    return Number(value);
  }
  return value;
}

function stringFlag(flags: Record<string, unknown>, key: string): string | undefined {
  const value = flags[key];
  return typeof value === "string" ? value : undefined;
}

function contentTypeOf(filename: string): string {
  if (filename.endsWith(".png")) {
    return "image/png";
  }
  if (filename.endsWith(".wav")) {
    return "audio/wav";
  }
  if (filename.endsWith(".zip")) {
    return "application/zip";
  }
  if (filename.endsWith(".mp4") || filename.endsWith(".m4v")) {
    return "video/mp4";
  }
  if (filename.endsWith(".mov")) {
    return "video/quicktime";
  }
  return "application/octet-stream";
}
