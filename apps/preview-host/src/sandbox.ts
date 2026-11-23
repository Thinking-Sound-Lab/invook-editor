// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/** Scripts run. The document does not keep the host's origin. */
export const COMPOSITION_SANDBOX = "allow-scripts";

const COMPOSITION_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src http: https: data: blob:",
  "media-src http: https: data: blob:",
  "font-src http: https: data:",
  "connect-src 'none'",
].join("; ");

export function compositionSrcdoc(script: string): string {
  const safe = script.replaceAll("</script", "<\\/script");
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${COMPOSITION_CSP}"></head><body style="margin:0;overflow:hidden"><div id="stage"></div><script>${safe}</script><script>InvookComposition.boot(document.getElementById("stage"))</script></body></html>`;
}
