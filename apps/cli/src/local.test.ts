// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createProcessFfmpegRunner } from "@invook/renderer";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LocalProjects } from "./local-projects.js";
import { run } from "./main.js";
import { createLocalServer } from "./stdio.js";

let home = "";
let video = "";

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), "invook-cli-local-"));
  video = join(home, "talk.mp4");
  // 3.5 s of picture with a tone that stops from 1 s to 2.5 s.
  const result = await createProcessFfmpegRunner().exec([
    "-y",
    "-hide_banner",
    "-f",
    "lavfi",
    "-i",
    "color=c=blue:s=160x90:d=3.5:r=30",
    "-f",
    "lavfi",
    "-i",
    "aevalsrc=if(between(t\\,1\\,2.5)\\,0\\,0.5*sin(440*2*PI*t)):s=44100:d=3.5",
    "-shortest",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    video,
  ]);
  expect(result.code).toBe(0);
});

afterAll(async () => {
  await rm(home, { recursive: true, force: true });
});

describe("local editing", () => {
  it("edits a file on this computer from the command line", async () => {
    const deps = { home, env: {} };
    const created = await run(["local", "create", "--name", "Talk"], deps);
    expect(created.exitCode).toBe(0);
    const projectId = /as (\S+) in/.exec(created.stdout)?.[1] ?? "";
    expect(projectId).toMatch(/^talk-[0-9a-f]{6}$/);

    const added = await run(["local", "add", "--project", projectId, video], deps);
    expect(added.stdout).toContain("as s1");

    const cut = await run(
      ["edit", "rough-cut", "--project", projectId, "--local", "--source-id", "s1"],
      deps,
    );
    expect(cut.exitCode).toBe(0);
    expect(cut.stdout).toContain("Saved revision 1");

    const sheet = await run(
      [
        "edit",
        "contact-sheet",
        "--project",
        projectId,
        "--local",
        "--source-id",
        "s1",
        "--start",
        "0",
        "--end",
        "3",
        "--out",
        home,
      ],
      deps,
    );
    expect(sheet.stdout).toContain(join(home, "contact_sheet-1.jpg"));
    await access(join(home, "contact_sheet-1.jpg"));

    const rendered = await run(["edit", "render", "--project", projectId, "--local"], deps);
    expect(rendered.exitCode).toBe(0);
    const path = /here: (\S+\.mp4)/.exec(rendered.stdout)?.[1] ?? "";
    expect(path).toBe(join(home, "projects", projectId, "renders", "cut-r1.mp4"));
    await access(path);

    const listed = await run(["local", "list"], deps);
    expect(listed.stdout).toContain(`${projectId}  Talk  (1 videos)`);

    const unknown = await run(["edit", "speed-up", "--project", projectId, "--local"], deps);
    expect(unknown.exitCode).toBe(1);
    expect(unknown.stdout).toContain("rough-cut");
  });

  it("serves the same tools to an MCP client, keeping the cut between calls", async () => {
    const server = createLocalServer(new LocalProjects(home, null));
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientSide);
    const text = (result: unknown) =>
      ((result as { content: { type: string; text?: string }[] }).content[0]?.text ?? "") as string;

    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "create_project",
        "add_video",
        "list_sources",
        "rough_cut",
        "render",
      ]),
    );
    expect(client.getInstructions()).toContain("never uploaded");

    const created = text(
      await client.callTool({ name: "create_project", arguments: { name: "Mcp" } }),
    );
    const projectId = /projectId (\S+) in/.exec(created)?.[1] ?? "";
    expect(
      text(await client.callTool({ name: "list_sources", arguments: { projectId } })),
    ).toContain("add_video");
    await client.callTool({ name: "add_video", arguments: { projectId, path: video } });
    await client.callTool({ name: "rough_cut", arguments: { projectId, sourceId: "s1" } });
    // Take the source out of the cut entirely; reopening the project must not put it back.
    const removed = await client.callTool({
      name: "edit_timeline",
      arguments: {
        projectId,
        edits: [{ op: "remove_source_range", sourceId: "s1", start: 0, end: 1 }],
      },
    });
    expect(text(removed)).toContain("Saved revision 2");
    expect(
      text(await client.callTool({ name: "get_timeline", arguments: { projectId } })),
    ).toContain("Revision 2");

    const frames = await client.callTool({
      name: "look",
      arguments: { projectId, frames: [{ at: "output", time: 0.2 }] },
    });
    expect(
      (frames as { content: { type: string }[] }).content.some((item) => item.type === "image"),
    ).toBe(true);

    const saved = JSON.parse(
      await readFile(join(home, "projects", projectId, "project.json"), "utf8"),
    ) as { timeline: { revision: number }; sources: { placed?: boolean }[] };
    expect(saved.timeline.revision).toBe(2);
    expect(saved.sources[0]?.placed).toBe(true);
    await client.close();
  });
});
