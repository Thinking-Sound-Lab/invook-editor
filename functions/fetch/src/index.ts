// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

export const packageId = "@invook/function-fetch" as const;

export interface FetchEvent {
  readonly url: string;
  readonly maxBytes: number;
}

export interface FetchReport {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly filename: string;
}

export interface FetchDeps {
  lookup(hostname: string): Promise<readonly string[]>;
  fetch(
    url: string,
    init: { redirect: "manual" },
  ): Promise<{
    status: number;
    headers: { get(name: string): string | null };
    arrayBuffer(): Promise<ArrayBuffer>;
  }>;
}

export type FunctionHandler = (event: unknown, context: unknown) => Promise<unknown>;

export const handler: FunctionHandler = async (event) => {
  if (!isEvent(event)) {
    throw new Error("fetch event is required");
  }
  return fetchPublicUrl(event.url, event.maxBytes, defaultDeps);
};

export async function fetchPublicUrl(
  url: string,
  maxBytes: number,
  deps: FetchDeps = defaultDeps,
): Promise<FetchReport> {
  let current = url;
  for (let hop = 0; hop < 5; hop += 1) {
    await assertPublic(current, deps);
    const response = await deps.fetch(current, { redirect: "manual" });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new Error("A redirect had no location");
      }
      current = new URL(location, current).toString();
      continue;
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`The URL returned ${response.status}`);
    }
    const body = new Uint8Array(await response.arrayBuffer());
    if (body.byteLength > maxBytes) {
      throw new Error("The download is larger than the limit");
    }
    const filename = new URL(current).pathname.split("/").pop() || "download";
    return {
      bytes: body,
      contentType: response.headers.get("content-type") ?? "application/octet-stream",
      filename,
    };
  }
  throw new Error("Too many redirects");
}

export async function assertPublic(url: string, deps: FetchDeps = defaultDeps): Promise<void> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http and https URLs can be fetched");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URLs must not carry credentials");
  }
  const addresses = isIP(parsed.hostname) ? [parsed.hostname] : await deps.lookup(parsed.hostname);
  if (addresses.length === 0 || addresses.some(isBlocked)) {
    throw new Error("The URL resolves to a private or special-use address");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Only public https URLs can be imported");
  }
}

const defaultDeps: FetchDeps = {
  async lookup(hostname) {
    const records = await dnsLookup(hostname, { all: true });
    return records.map((record) => record.address);
  },
  fetch: (url, init) => fetch(url, init),
};

function isBlocked(address: string): boolean {
  const value = address.toLowerCase();
  if (
    value === "::1" ||
    value === "0.0.0.0" ||
    value.startsWith("fe80:") ||
    value.startsWith("fc") ||
    value.startsWith("fd")
  ) {
    return true;
  }
  const parts = value.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) {
    return value.includes(":");
  }
  const [a, b] = parts;
  if (a === undefined || b === undefined) {
    return true;
  }
  return (
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a === 0 ||
    a >= 224
  );
}

function isEvent(event: unknown): event is FetchEvent {
  return typeof event === "object" && event !== null && "url" in event && "maxBytes" in event;
}
