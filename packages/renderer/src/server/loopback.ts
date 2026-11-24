// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

export type ServedFile = {
  body: Buffer;
  type: string;
};

export type Loopback = {
  origin: string;
  port: number;
  files: Map<string, ServedFile>;
  html: string;
  close: () => Promise<void>;
};

export async function startLoopback(): Promise<Loopback> {
  const state: { html: string; files: Map<string, ServedFile> } = {
    html: "",
    files: new Map(),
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
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

function handle(
  request: IncomingMessage,
  response: ServerResponse,
  state: { html: string; files: Map<string, ServedFile> },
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
  if (!file) {
    response.writeHead(404);
    response.end();
    return;
  }
  response.writeHead(200, { "content-type": file.type, "cache-control": "no-store" });
  response.end(file.body);
}
