// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { viewerRequestCode } from "./viewer-request.ts";

type Querystring = Record<string, { value: string; multiValue?: { value: string }[] }>;
interface Request {
  uri: string;
  headers: Record<string, { value: string }>;
  querystring: Querystring;
}

const handler = new Function(`${viewerRequestCode}; return handler;`)() as (event: {
  request: Request;
}) => Request | { statusCode: number; headers: { location: { value: string } } };

function visit(host: string, uri: string, querystring: Querystring = {}) {
  return handler({ request: { uri, headers: { host: { value: host } }, querystring } });
}

describe("viewer request", () => {
  it("serves each page from its exported file", () => {
    expect(visit("invook.ai", "/")).toMatchObject({ uri: "/" });
    expect(visit("invook.ai", "/edit")).toMatchObject({ uri: "/edit.html" });
    expect(visit("invook.ai", "/edit/")).toMatchObject({ uri: "/edit.html" });
    expect(visit("invook.ai", "/auth/callback")).toMatchObject({ uri: "/auth/callback.html" });
  });

  it("leaves files alone", () => {
    expect(visit("invook.ai", "/_next/static/chunks/app.js")).toMatchObject({
      uri: "/_next/static/chunks/app.js",
    });
    expect(visit("invook.ai", "/edit/__next.!KGFwcCk.edit.__PAGE__.txt")).toMatchObject({
      uri: "/edit/__next.!KGFwcCk.edit.__PAGE__.txt",
    });
  });

  it("sends www to the bare domain with the path and query", () => {
    const response = visit("www.invook.ai", "/edit", {
      project: { value: "prj_1" },
      tag: { value: "a", multiValue: [{ value: "a" }, { value: "b" }] },
    });
    expect(response).toMatchObject({
      statusCode: 301,
      headers: { location: { value: "https://invook.ai/edit?project=prj_1&tag=a&tag=b" } },
    });
  });
});
