// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import * as acorn from "acorn";

export const MAX_SCENE_FILE_BYTES = 256 * 1024;

export type SceneLintFile = {
  path: string;
  content: string;
};

export type Finding = {
  severity: "error" | "warning";
  code: string;
  message: string;
  file: string;
  line: number;
  column: number;
};

export type LintResult = {
  ok: boolean;
  findings: Finding[];
};

const REMOTE_URL = /^(?:https?:|wss?:|\/\/)/i;

export function lintScene(files: readonly SceneLintFile[]): LintResult {
  const findings: Finding[] = [];
  const paths = new Set(files.map((file) => file.path));
  if (!paths.has("scene.html")) {
    findings.push(
      finding("error", "missing-html", "A scene needs scene.html.", "scene.html", 1, 1),
    );
  }
  for (const file of files) {
    if (byteLength(file.content) > MAX_SCENE_FILE_BYTES) {
      findings.push(
        finding("error", "file-too-large", `${file.path} is larger than 256 KB.`, file.path, 1, 1),
      );
    }
    if (file.path.endsWith(".html")) lintHtml(file, findings);
    else if (file.path.endsWith(".css")) lintCss(file, findings);
    else if (file.path.endsWith(".js") || file.path.endsWith(".mjs")) lintScript(file, findings);
  }
  const script = files.find((file) => file.path === "scene.js");
  if (script) lintSceneModule(script, findings);
  return { ok: findings.every((item) => item.severity !== "error"), findings };
}

function lintHtml(file: SceneLintFile, findings: Finding[]): void {
  const script = /<script\b/i.exec(file.content);
  if (script) {
    const position = positionAt(file.content, script.index);
    findings.push(
      finding(
        "error",
        "inline-script",
        "scene.html cannot contain a script. Put code in scene.js.",
        file.path,
        position.line,
        position.column,
      ),
    );
  }
  scanRemoteUrls(file, findings);
}

function lintCss(file: SceneLintFile, findings: Finding[]): void {
  const transition =
    /(?:^|[;{\s])transition(?:-property|-duration|-delay|-timing-function)?\s*:/i.exec(
      file.content,
    );
  if (transition) {
    const position = positionAt(file.content, transition.index);
    findings.push(
      finding(
        "warning",
        "css-transition",
        "A CSS transition runs on the real clock. Use an animation; the runtime seeks those.",
        file.path,
        position.line,
        position.column,
      ),
    );
  }
  scanRemoteUrls(file, findings);
}

function lintScript(file: SceneLintFile, findings: Finding[]): void {
  let tree: acorn.Node;
  try {
    tree = acorn.parse(file.content, {
      ecmaVersion: "latest",
      sourceType: "module",
      locations: true,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not parse the script.";
    findings.push(finding("error", "parse-error", message, file.path, 1, 1));
    return;
  }
  walk(tree, (node) => {
    if (node.type === "CallExpression") {
      const callee = node.callee;
      if (callee.type === "Identifier" && callee.name === "fetch") {
        findings.push(at(file, node, "error", "network", "Scenes cannot call fetch."));
      }
      if (
        callee.type === "MemberExpression" &&
        !callee.computed &&
        callee.property.type === "Identifier" &&
        callee.property.name === "sendBeacon"
      ) {
        findings.push(at(file, node, "error", "network", "Scenes cannot send network beacons."));
      }
    }
    if (
      node.type === "ImportExpression" &&
      node.source.type === "Literal" &&
      typeof node.source.value === "string"
    ) {
      if (REMOTE_URL.test(node.source.value)) {
        findings.push(at(file, node, "error", "remote-url", "Scenes cannot import a remote URL."));
      }
    }
    if (node.type === "NewExpression" && node.callee.type === "Identifier") {
      if (
        node.callee.name === "WebSocket" ||
        node.callee.name === "EventSource" ||
        node.callee.name === "XMLHttpRequest"
      ) {
        findings.push(
          at(file, node, "error", "network", `Scenes cannot open ${node.callee.name}.`),
        );
      }
    }
    if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") {
      if (
        node.object.type === "Identifier" &&
        node.object.name === "Math" &&
        node.property.name === "random"
      ) {
        findings.push(
          at(
            file,
            node,
            "warning",
            "math-random",
            "Math.random is not seek-safe. Use the seeded random on the scene context.",
          ),
        );
      }
      if (isDocumentAccess(node)) {
        findings.push(
          at(
            file,
            node,
            "warning",
            "document-query",
            "Query the scene root (ctx.root), not document.",
          ),
        );
      }
    }
    if (node.type === "Literal" && typeof node.value === "string" && REMOTE_URL.test(node.value)) {
      findings.push(at(file, node, "error", "remote-url", "Scenes cannot reference a remote URL."));
    }
    if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
      const cooked = node.quasis[0]?.value.cooked ?? "";
      if (REMOTE_URL.test(cooked)) {
        findings.push(
          at(file, node, "error", "remote-url", "Scenes cannot reference a remote URL."),
        );
      }
    }
  });
}

function lintSceneModule(file: SceneLintFile, findings: Finding[]): void {
  if (!file.content.includes("defineScene")) {
    findings.push(
      finding(
        "warning",
        "missing-duration",
        "scene.js should default-export defineScene with a duration.",
        file.path,
        1,
        1,
      ),
    );
    return;
  }
  const hasDuration = /defineScene\(\s*\{[\s\S]*?\bduration\s*:/.test(file.content);
  if (!hasDuration) {
    findings.push(
      finding("warning", "missing-duration", "defineScene is missing a duration.", file.path, 1, 1),
    );
  }
}

function isDocumentAccess(node: acorn.MemberExpression): boolean {
  if (node.property.type !== "Identifier") return false;
  if (node.object.type === "Identifier" && node.object.name === "document") return true;
  if (
    node.object.type === "MemberExpression" &&
    !node.object.computed &&
    node.object.property.type === "Identifier" &&
    node.object.property.name === "document" &&
    node.object.object.type === "Identifier" &&
    (node.object.object.name === "window" || node.object.object.name === "globalThis")
  ) {
    return true;
  }
  return false;
}

function scanRemoteUrls(file: SceneLintFile, findings: Finding[]): void {
  const pattern = /(?:https?:|wss?:)?\/\/[^\s"'()]+/gi;
  for (const match of file.content.matchAll(pattern)) {
    const value = match[0] ?? "";
    if (!REMOTE_URL.test(value) && !value.startsWith("//")) continue;
    const position = positionAt(file.content, match.index ?? 0);
    findings.push(
      finding(
        "error",
        "remote-url",
        "Scenes cannot reference a remote URL.",
        file.path,
        position.line,
        position.column,
      ),
    );
  }
}

function walk(node: acorn.Node, visit: (node: acorn.AnyNode) => void): void {
  visit(node as acorn.AnyNode);
  for (const key of Object.keys(node)) {
    if (key === "start" || key === "end" || key === "loc") continue;
    const value = (node as unknown as Record<string, unknown>)[key];
    if (!value || typeof value !== "object") continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (isNode(item)) walk(item, visit);
      }
    } else if (isNode(value)) {
      walk(value, visit);
    }
  }
}

function isNode(value: unknown): value is acorn.Node {
  return Boolean(
    value && typeof value === "object" && "type" in value && typeof value.type === "string",
  );
}

function at(
  file: SceneLintFile,
  node: acorn.Node,
  severity: Finding["severity"],
  code: string,
  message: string,
): Finding {
  return finding(
    severity,
    code,
    message,
    file.path,
    node.loc?.start.line ?? 1,
    node.loc?.start.column ?? 0,
  );
}

function finding(
  severity: Finding["severity"],
  code: string,
  message: string,
  file: string,
  line: number,
  column: number,
): Finding {
  return { severity, code, message, file, line, column: column + 1 };
}

function positionAt(content: string, index: number): { line: number; column: number } {
  let line = 1;
  let column = 0;
  for (let cursor = 0; cursor < index && cursor < content.length; cursor += 1) {
    if (content[cursor] === "\n") {
      line += 1;
      column = 0;
    } else {
      column += 1;
    }
  }
  return { line, column: column + 1 };
}

function byteLength(content: string): number {
  return new TextEncoder().encode(content).length;
}
