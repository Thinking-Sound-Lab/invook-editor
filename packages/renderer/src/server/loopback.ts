// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

export type ServedFile = {
  body: Buffer;
  type: string;
};

export type FrameResolver = (path: string) => Promise<ServedFile | undefined>;

export type Loopback = {
  origin: string;
  port: number;
  files: Map<string, ServedFile>;
  html: string;
  resolveFrame: FrameResolver | null;
  close: () => Promise<void>;
};

export async function startLoopback(): Promise<Loopback> {
  const state: {
    html: string;
    files: Map<string, ServedFile>;
    resolveFrame: FrameResolver | null;
  } = {
    html: "",
    files: new Map(),
    resolveFrame: null,
  };
  const server = createServer((request, response) => handle(request, response, state));
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Could not bind the loopback server.");
  return {
    origin: `http://127.0.0.1:${address.port}`,
    port: address.port,
    files: state.files,
    get html() {
      return state.html;
    },
    set html(value: string) {
      state.html = value;
    },
    get resolveFrame() {
      return state.resolveFrame;
    },
    set resolveFrame(value: FrameResolver | null) {
      state.resolveFrame = value;
    },
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

function handle(
  request: IncomingMessage,
  response: ServerResponse,
  state: { html: string; files: Map<string, ServedFile>; resolveFrame: FrameResolver | null },
): void {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const path = decodeURIComponent(url.pathname);
  if (path.includes("..")) {
    response.writeHead(400);
    response.end();
    return;
  }
  if (path === "/" || path === "/index.html") {
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    });
    response.end(state.html);
    return;
  }
  const file = state.files.get(path);
  if (!file && state.resolveFrame && path.startsWith("/frames/")) {
    void state
      .resolveFrame(path)
      .then((resolved) => {
        if (!resolved) {
          response.writeHead(404);
          response.end();
          return;
        }
        response.writeHead(200, { "content-type": resolved.type, "cache-control": "no-store" });
        response.end(resolved.body);
      })
      .catch((error: unknown) => {
        response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
        response.end(error instanceof Error ? error.message : "frame");
      });
    return;
  }
  if (!file) {
    response.writeHead(404);
    response.end();
    return;
  }
  response.writeHead(200, { "content-type": file.type, "cache-control": "no-store" });
  response.end(file.body);
}
