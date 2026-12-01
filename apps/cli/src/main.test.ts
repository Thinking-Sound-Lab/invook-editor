// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "./main.js";

function appFetch(state: { confirmed: boolean; project: boolean }): typeof fetch {
  return async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url,
    );
    const method = init?.method ?? "GET";
    const path = url.pathname;
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    if (method === "POST" && path === "/v1/pairing") {
      return json({ code: "abc123", url: "http://127.0.0.1:3000/pair?code=abc123" });
    }
    if (method === "GET" && path === "/v1/pairing/abc123") {
      return json(
        state.confirmed ? { status: "ready", token: "inv_cli_token" } : { status: "pending" },
      );
    }
    if (method === "POST" && path === "/v1/pairing/abc123/confirm") {
      state.confirmed = true;
      return json({ status: "confirmed" });
    }
    if (method === "POST" && path === "/v1/projects") {
      state.project = true;
      return json({
        projectId: "prj_cli",
        revision: 0,
        previewUrl: "http://127.0.0.1:3000/p/prj_cli",
      });
    }
    if (method === "GET" && path === "/v1/whoami") {
      return json({ user: { id: "user_cli", email: "cli@example.com" }, client: null, limits: {} });
    }
    if (method === "POST" && path === "/v1/projects/prj_cli/uploads") {
      return json({
        assetId: "ast_cli",
        uploadUrl: "http://127.0.0.1:3000/v1/uploads/ast_cli",
      });
    }
    if (method === "PUT" && path === "/v1/uploads/ast_cli") {
      return new Response("ok");
    }
    if (method === "POST" && path === "/v1/assets/ast_cli/complete") {
      return json({ assetId: "ast_cli", status: "ready" });
    }
    if (method === "POST" && path === "/v1/projects/prj_cli/preview-link") {
      return json({ url: "http://127.0.0.1:3000/p/prj_cli", token: "share" });
    }
    return json({ error: { message: `unexpected ${method} ${path}` } }, 404);
  };
}

describe("invook cli", () => {
  it("prints help and rejects an unknown command", async () => {
    expect((await run(["--help"])).stdout).toContain("invook login");
    expect((await run(["--version"])).exitCode).toBe(0);
    expect((await run(["nope"])).exitCode).toBe(1);
    expect((await run(["auth", "confirm"])).stdout).toContain("Usage");
  });

  it("logs in, creates a project, and uploads a file", async () => {
    const home = mkdtempSync(join(tmpdir(), "invook-cli-"));
    const state = { confirmed: false, project: false };
    const fetchImpl = appFetch(state);
    const env = { INVOOK_API_URL: "http://127.0.0.1:3000", HOME: home };
    const login = await run(["login"], { fetch: fetchImpl, home, env });
    expect(login.exitCode).toBe(1);
    state.confirmed = true;
    expect((await run(["login"], { fetch: fetchImpl, home, env })).stdout).toContain(
      "Saved an API key",
    );
    const created = await run(["project", "create", "--name", "Demo"], {
      fetch: fetchImpl,
      home,
      env,
    });
    expect(created.exitCode).toBe(0);
    expect(created.stdout).toContain("prj_cli");
    expect((await run(["whoami"], { fetch: fetchImpl, home, env })).stdout).toContain("user_cli");
    const uploaded = await run(["upload", "prj_cli", "notes.txt"], {
      fetch: fetchImpl,
      home,
      env,
      readFile: () => new Uint8Array([1, 2, 3]),
    });
    expect(uploaded.exitCode).toBe(0);
    expect(uploaded.stdout).toContain("ast_cli");
    expect(
      (await run(["auth", "confirm", "abc123"], { fetch: fetchImpl, home, env })).stdout,
    ).toContain("Confirmed");
  });

  it("sends an editing tool to the project's edit route", async () => {
    let path = "";
    let body = "";
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      path = url.pathname;
      body = String(init?.body ?? "");
      return new Response(JSON.stringify({ text: "Saved revision 1.", images: [] }), {
        headers: { "content-type": "application/json" },
      });
    };
    const result = await run(
      ["edit", "rough-cut", "--project", "prj_1", "--source-id", "s1", "--apply", "false"],
      { fetch: fetchImpl, env: { INVOOK_API_URL: "http://127.0.0.1:3000" } },
    );
    expect(result).toEqual({ exitCode: 0, stdout: "Saved revision 1.\n" });
    expect(path).toBe("/v1/projects/prj_1/edit/rough_cut");
    expect(JSON.parse(body)).toEqual({ sourceId: "s1", apply: false });
    const help = (await run(["--help"])).stdout;
    expect(help).toContain("invook edit <tool>");
    expect(help).not.toContain("invook cut");
  });
});
