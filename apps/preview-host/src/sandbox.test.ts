// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COMPOSITION_CSP, COMPOSITION_SANDBOX, HOST_CSP, compositionSrcdoc } from "./sandbox.js";

describe("composition sandbox", () => {
  it("uses an opaque origin and lets the blob store serve media on any port", () => {
    expect(COMPOSITION_SANDBOX.split(/\s+/)).toEqual(["allow-scripts"]);
    expect(COMPOSITION_SANDBOX).not.toContain("allow-same-origin");
    const html = compositionSrcdoc("function ok(){ return '</script>'; }");
    expect(html).toContain(COMPOSITION_CSP);
    expect(COMPOSITION_CSP).toContain("connect-src http: https:");
    expect(COMPOSITION_CSP).not.toContain("connect-src 'none'");
    expect(COMPOSITION_CSP).toContain("img-src http: https: data: blob:");
    expect(COMPOSITION_CSP).toContain("media-src http: https: data: blob:");
    expect(COMPOSITION_CSP).toContain("style-src 'unsafe-inline'");
    expect(COMPOSITION_CSP).toContain("script-src 'unsafe-inline'");
    expect(HOST_CSP).toContain("connect-src 'self' http: https:");
    expect(HOST_CSP).toContain("img-src 'self' http: https: data: blob:");
    expect(HOST_CSP).toContain("media-src 'self' http: https: data: blob:");
    expect(HOST_CSP).not.toContain(":9000");
    expect(HOST_CSP).not.toContain(":3000");
    const host = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    expect(host).toContain(`content="${HOST_CSP}"`);
    expect(html).toContain("function ok(){ return '<\\/script>'; }");
    expect(html).not.toContain("return '</script>'");
  });
});
