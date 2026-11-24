// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { operationByTool } from "@invook/contract";

export interface ClientOptions {
  readonly baseUrl: string;
  readonly apiKey?: string;
  readonly fetch?: typeof fetch;
}

export class InvookClient {
  constructor(private readonly options: ClientOptions) {}

  async call(tool: string, input: Record<string, unknown> = {}): Promise<unknown> {
    const operation = operationByTool(tool);
    if (!operation) {
      throw new Error(`Unknown tool ${tool}`);
    }
    const fields = { ...input };
    let path = operation.rest.path;
    for (const part of operation.rest.path.split("/")) {
      if (!part.startsWith(":")) {
        continue;
      }
      const key = part.slice(1);
      const value = fields[key];
      if (typeof value !== "string") {
        throw new Error(`Missing ${key}`);
      }
      path = path.replace(part, encodeURIComponent(value));
      delete fields[key];
    }
    const query = operation.rest.method === "GET" ? fields : undefined;
    return this.request(
      operation.rest.method,
      path,
      operation.rest.method === "GET" ? undefined : fields,
      query,
    );
  }

  async request(
    method: string,
    path: string,
    body?: unknown,
    query?: Record<string, unknown>,
  ): Promise<unknown> {
    const url = new URL(path, this.options.baseUrl);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) {
        url.searchParams.set(key, String(value));
      }
    }
    const headers: Record<string, string> = {};
    if (this.options.apiKey) {
      headers.authorization = `Bearer ${this.options.apiKey}`;
    }
    if (body !== undefined) {
      headers["content-type"] = "application/json";
    }
    const response = await (this.options.fetch ?? fetch)(url, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    const parsed = text ? (JSON.parse(text) as unknown) : null;
    if (!response.ok) {
      const message = isErrorBody(parsed) ? parsed.error.message : response.statusText;
      throw new Error(message);
    }
    return parsed;
  }
}

function isErrorBody(value: unknown): value is { error: { message: string } } {
  return typeof value === "object" && value !== null && "error" in value;
}
