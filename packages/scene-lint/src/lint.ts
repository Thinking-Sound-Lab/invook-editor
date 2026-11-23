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

const WEBGL_PATTERN =
  /getContext\s*\(\s*['"]webgl2?['"]|\bWebGLRenderingContext\b|from\s+['"]three['"]/;

/**
 * The measured CPU failure was 40 layers of blur(18px), about 1.5 fps.
 * A single blur is not this stack. 32 is below that failure and above ordinary scenes.
 */
export const HEAVY_BLUR_LAYERS = 32;

/**
 * Eight and 48 fragment-shader steps stayed near the same speed. 800 dependent
 * sin/cos steps measured under 1 fps. 256 sits between those measurements.
 */
export const HEAVY_SHADER_ITERATIONS = 256;

/** True when the file text looks like a WebGL or three.js scene. There is no schema flag for this. */
export function sceneUsesWebGL(content: string): boolean {
  return WEBGL_PATTERN.test(content);
}

/** Lint one scene file. The missing-scene.html check stays on {@link lintScene}. */
export function lintSceneFile(path: string, content: string): Finding[] {
  const findings: Finding[] = [];
  const file = { path, content };
  if (byteLength(content) > MAX_SCENE_FILE_BYTES) {
    findings.push(finding("error", "file-too-large", `${path} is larger than 256 KB.`, path, 1, 1));
  }
  if (path.endsWith(".html")) lintHtml(file, findings);
  else if (path.endsWith(".css")) lintCss(file, findings);
  else if (path.endsWith(".js") || path.endsWith(".mjs")) {
    lintScript(file, findings);
    if (path === "scene.js") lintSceneModule(file, findings);
  }
  lintHeavyCost(file, findings);
  return findings;
}

export function lintScene(files: readonly SceneLintFile[]): LintResult {
  const findings: Finding[] = [];
  if (!files.some((file) => file.path === "scene.html")) {
    findings.push(
      finding("error", "missing-html", "A scene needs scene.html.", "scene.html", 1, 1),
    );
  }
  for (const file of files) findings.push(...lintSceneFile(file.path, file.content));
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

function lintHeavyCost(file: SceneLintFile, findings: Finding[]): void {
  if (findings.some((item) => item.code === "heavy-filter-stack")) return;
  const layers = blurredLayers(file);
  if (layers >= HEAVY_BLUR_LAYERS) {
    findings.push(
      finding(
        "warning",
        "heavy-filter-stack",
        `This scene builds about ${layers} blurred layers. A 40-layer blur(18px) stack measured about 1.5 fps on the CPU path, under the 3 fps line. The scene still renders. A GPU route is not decided.`,
        file.path,
        1,
        1,
      ),
    );
  }
  const steps = heavyShaderSteps(file);
  if (steps >= HEAVY_SHADER_ITERATIONS) {
    findings.push(
      finding(
        "warning",
        "heavy-shader",
        `A fragment shader loops ${steps} times with sin or cos. An 800-step loop measured under 1 fps on the CPU path. Eight steps stayed above the line. The scene still renders. A GPU route is not decided.`,
        file.path,
        1,
        1,
      ),
    );
  }
}

function blurredLayers(file: SceneLintFile): number {
  const written = file.content.match(/blur\s*\(/gi)?.length ?? 0;
  let looped = 0;
  if (file.path.endsWith(".js") || file.path.endsWith(".mjs")) {
    const tree = parseScript(file.content);
    if (tree) {
      walk(tree, (node) => {
        if (node.type !== "ForStatement") return;
        const bound = forLoopBound(node);
        if (bound === undefined || bound < HEAVY_BLUR_LAYERS) return;
        const body = file.content.slice(node.start, node.end);
        if (/blur\s*\(/i.test(body)) looped = Math.max(looped, bound);
      });
    }
  }
  return Math.max(written, looped);
}

function heavyShaderSteps(file: SceneLintFile): number {
  if (!file.path.endsWith(".js") && !file.path.endsWith(".mjs")) return 0;
  const tree = parseScript(file.content);
  if (!tree) return 0;
  const bindings = numericBindings(tree);
  let steps = 0;
  walk(tree, (node) => {
    const source = shaderSource(node, bindings);
    if (!source || !/gl_FragColor|gl_FragCoord|out\s+vec4/i.test(source)) return;
    steps = Math.max(steps, trigLoopIterations(source));
  });
  return steps;
}

function parseScript(content: string): acorn.Node | undefined {
  try {
    return acorn.parse(content, { ecmaVersion: "latest", sourceType: "module", locations: true });
  } catch {
    return undefined;
  }
}

function forLoopBound(node: acorn.ForStatement): number | undefined {
  const test = node.test;
  if (!test || test.type !== "BinaryExpression" || test.operator !== "<") return undefined;
  if (test.right.type !== "Literal" || typeof test.right.value !== "number") return undefined;
  if (!Number.isInteger(test.right.value)) return undefined;
  return test.right.value;
}

function numericBindings(tree: acorn.Node): Map<string, number> {
  const bindings = new Map<string, number>();
  walk(tree, (node) => {
    if (node.type !== "VariableDeclarator") return;
    if (node.id.type !== "Identifier") return;
    if (node.init?.type !== "Literal" || typeof node.init.value !== "number") return;
    bindings.set(node.id.name, node.init.value);
  });
  return bindings;
}

function shaderSource(node: acorn.AnyNode, bindings: ReadonlyMap<string, number>): string {
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type !== "TemplateLiteral") return "";
  let text = "";
  node.quasis.forEach((quasi, index) => {
    text += quasi.value.cooked ?? "";
    const expression = node.expressions[index];
    if (!expression) return;
    if (expression.type === "Identifier") {
      const value = bindings.get(expression.name);
      text += value === undefined ? "0" : String(value);
      return;
    }
    if (expression.type === "Literal" && typeof expression.value === "number") {
      text += String(expression.value);
      return;
    }
    text += "0";
  });
  return text;
}

function trigLoopIterations(source: string): number {
  const defines = new Map<string, number>();
  for (const match of source.matchAll(/#define\s+(\w+)\s+(\d+)/g)) {
    const name = match[1];
    const value = match[2];
    if (name && value) defines.set(name, Number(value));
  }
  let max = 0;
  const header = /for\s*\(\s*(?:int\s+)?\w+\s*=\s*\d+\s*;\s*\w+\s*<\s*(\d+|\w+)\s*;/g;
  for (const match of source.matchAll(header)) {
    const raw = match[1];
    if (!raw || match.index === undefined) continue;
    const bound = /^\d+$/.test(raw) ? Number(raw) : defines.get(raw);
    if (bound === undefined || bound < HEAVY_SHADER_ITERATIONS) continue;
    const body = loopBody(source, match.index + match[0].length);
    if (/sin\s*\(|cos\s*\(/.test(body)) max = Math.max(max, bound);
  }
  return max;
}

function loopBody(source: string, from: number): string {
  const open = source.indexOf("{", from);
  if (open < 0) return "";
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const character = source[index];
    if (character === "{") depth += 1;
    if (character === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open, index + 1);
    }
  }
  return source.slice(open);
}
