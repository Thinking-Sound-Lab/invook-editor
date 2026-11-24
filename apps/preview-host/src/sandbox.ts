// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/** Scripts run. The document does not keep the host's origin. */
export const COMPOSITION_SANDBOX = "allow-scripts";

/**
 * The host page's policy. A srcdoc frame inherits it, so presigned blob URLs
 * have to be allowed here as well as in the composition document. `http:` and
 * `https:` match any host and port, which is what MinIO needs in local dev.
 */
export const HOST_CSP = [
  "default-src 'self'",
  "connect-src 'self' http: https:",
  "img-src 'self' http: https: data: blob:",
  "media-src 'self' http: https: data: blob:",
  "font-src 'self' http: https: data:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline'",
  "frame-src *",
].join("; ");

/**
 * Pictures and sound come from the blob store. `media-src` covers video and
 * image sequences. Soundtrack decode uses `fetch`, which is `connect-src`.
 * Titles keep inline styles. Scripts stay inline.
 */
export const COMPOSITION_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src http: https: data: blob:",
  "media-src http: https: data: blob:",
  "font-src http: https: data:",
  "connect-src http: https:",
].join("; ");

export function compositionSrcdoc(script: string): string {
  const safe = script.replaceAll("</script", "<\\/script");
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${COMPOSITION_CSP}"></head><body style="margin:0;overflow:hidden"><div id="stage"></div><script>${safe}</script><script>InvookComposition.boot(document.getElementById("stage"))</script></body></html>`;
}
