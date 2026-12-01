// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { speechServiceFromEnv } from "@invook/ai-models";
import { operations } from "@invook/contract";
import { packageId as contractPackageId } from "@invook/contract";
import { editingTool, editingTools } from "@invook/editor";
import { InvookClient } from "@invook/sdk";
import { LocalProjects } from "./local-projects.js";
import type { EditResponse } from "./stdio.js";
import { uploadLocalFile } from "./upload.js";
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

Connect an AI agent:
  invook mcp                 MCP server over stdio for your Invook account
  invook mcp --local         MCP server over stdio that edits files on this computer

Edit with the same tools from a terminal:
  invook edit <tool> --project <id> [--local] [--field value ...]
    tools: ${editingTools.map((tool) => tool.name.replace(/_/g, "-")).join(", ")}
    e.g.   invook edit rough-cut --project <id> --source-id s1
           invook edit render --project <id>
    Frames from look and contact-sheet are saved as JPEG files (--out <folder>).

Local projects (nothing is uploaded):
  invook local create --name "Demo"
  invook local add --project <id> <file>
  invook local list

Your Invook account:
  invook login
  invook auth confirm <code>
  invook whoami
  invook project create --name "Demo"
  invook upload <projectId> <file>

Other commands follow the public tool list. Pass fields as --flag value; JSON
values (such as --edits '[...]') are parsed. Times are seconds.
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
    if (argv[0] === "mcp" && argv.includes("--local")) {
      const { serveLocalStdio } = await import("./stdio.js");
      await serveLocalStdio(localProjects(config.home, deps));
      return { exitCode: 0, stdout: "" };
    }
    if (argv[0] === "local") {
      return await runLocal(argv, localProjects(config.home, deps));
    }
    if (argv[0] === "edit") {
      return await runEdit(argv, client, config.home, deps);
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
    if (argv[0] === "upload" && argv.includes("--project")) {
      return uploadLocalFile(argv, client, deps);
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

function localProjects(home: string, deps: RunDeps): LocalProjects {
  return new LocalProjects(home, speechServiceFromEnv(deps.env ?? process.env));
}

async function runLocal(
  argv: readonly string[],
  projects: LocalProjects,
): Promise<{ readonly exitCode: number; readonly stdout: string }> {
  const parsed = flags(argv.slice(2));
  if (argv[1] === "create") {
    const created = await projects.create(stringFlag(parsed, "name") ?? "Untitled");
    return {
      exitCode: 0,
      stdout: `Created ${created.name} as ${created.projectId} in ${created.folder}\n`,
    };
  }
  if (argv[1] === "list") {
    const listed = await projects.list();
    return {
      exitCode: 0,
      stdout:
        listed.length === 0
          ? "No local projects yet. Make one with: invook local create --name Demo\n"
          : listed
              .map((item) => `${item.projectId}  ${item.name}  (${item.sources} videos)`)
              .join("\n") + "\n",
    };
  }
  if (argv[1] === "add") {
    const projectId = stringFlag(parsed, "project");
    const file = positional(argv.slice(2));
    if (!projectId || !file) {
      return { exitCode: 1, stdout: "Usage: invook local add --project <id> <file>\n" };
    }
    return { exitCode: 0, stdout: `${await projects.addVideo(projectId, file)}\n` };
  }
  return { exitCode: 1, stdout: `Unknown command.\n\n${help}` };
}

async function runEdit(
  argv: readonly string[],
  client: InvookClient,
  home: string,
  deps: RunDeps,
): Promise<{ readonly exitCode: number; readonly stdout: string }> {
  const tool = editingTool((argv[1] ?? "").replace(/-/g, "_"));
  if (!tool) {
    return {
      exitCode: 1,
      stdout: `Name an editing tool: ${editingTools.map((item) => item.name.replace(/_/g, "-")).join(", ")}\n`,
    };
  }
  const parsed = flags(argv.slice(2));
  const projectId = stringFlag(parsed, "project") ?? stringFlag(parsed, "projectId");
  if (!projectId) {
    return { exitCode: 1, stdout: `Usage: invook edit ${argv[1]} --project <id> [--local]\n` };
  }
  const input: Record<string, unknown> = { ...parsed };
  for (const key of ["project", "projectId", "local", "out", "base", "apiKey"]) {
    delete input[key];
  }
  let result: EditResponse;
  if (parsed.local === true) {
    const ran = await tool.run(await localProjects(home, deps).open(projectId), input);
    result = {
      text: ran.text,
      images: (ran.images ?? []).map((image) => ({
        label: image.label,
        jpeg: Buffer.from(image.jpeg).toString("base64"),
      })),
      ...(ran.isError ? { isError: true } : {}),
    };
  } else {
    result = (await client.request(
      "POST",
      `/v1/projects/${encodeURIComponent(projectId)}/edit/${tool.name}`,
      input,
    )) as EditResponse;
  }
  const lines = [result.text];
  const images = result.images ?? [];
  if (images.length > 0) {
    const folder = resolve(stringFlag(parsed, "out") ?? ".");
    mkdirSync(folder, { recursive: true });
    for (const [index, image] of images.entries()) {
      const path = join(folder, `${tool.name}-${index + 1}.jpg`);
      writeFileSync(path, Buffer.from(image.jpeg, "base64"));
      lines.push(`Saved ${image.label} to ${path}`);
    }
  }
  return { exitCode: result.isError ? 1 : 0, stdout: `${lines.join("\n")}\n` };
}

/** The first argument that is not a flag or a flag's value. */
function positional(argv: readonly string[]): string | undefined {
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]!;
    if (token.startsWith("--")) {
      const next = argv[index + 1];
      if (next !== undefined && !next.startsWith("--")) {
        index += 1;
      }
      continue;
    }
    return token;
  }
  return undefined;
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
