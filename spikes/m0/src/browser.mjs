// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import net from "node:net";
import http from "node:http";

export const CHROME =
  process.env.CHROME_HEADLESS_SHELL ??
  "/tmp/invook-m0/browsers/v158/chrome-headless-shell-linux64/chrome-headless-shell";

export const WIDTH = 1920;
export const HEIGHT = 1080;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function waitForJson(port, timeoutMs) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const request = http.get(
        { host: "127.0.0.1", port, path: "/json/version", timeout: 500 },
        (response) => {
          let body = "";
          response.on("data", (chunk) => {
            body += chunk;
          });
          response.on("end", () => {
            try {
              resolve(JSON.parse(body));
            } catch (error) {
              retry(error);
            }
          });
        },
      );
      request.on("error", retry);
      request.on("timeout", () => {
        request.destroy();
        retry(new Error("devtools timeout"));
      });
    };
    const retry = (error) => {
      if (Date.now() - started > timeoutMs) {
        reject(error);
      } else {
        setTimeout(attempt, 80);
      }
    };
    attempt();
  });
}

function getJson(port, path) {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port, path }, (response) => {
        let body = "";
        response.on("data", (chunk) => {
          body += chunk;
        });
        response.on("end", () => {
          try {
            resolve(JSON.parse(body));
          } catch (error) {
            reject(error);
          }
        });
      })
      .on("error", reject);
  });
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
  }

  async open() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", () => resolve(), { once: true });
      this.ws.addEventListener(
        "error",
        () => reject(new Error("devtools websocket failed")),
        { once: true },
      );
    });
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (!message.id || !this.pending.has(message.id)) {
        return;
      }
      const pending = this.pending.get(message.id);
      clearTimeout(pending.timer);
      this.pending.delete(message.id);
      if (message.error) {
        pending.reject(new Error(`${message.error.message} ${JSON.stringify(message.error)}`));
      } else {
        pending.resolve(message.result ?? {});
      }
    });
  }

  send(method, params = {}, timeoutMs = 20000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`timeout ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // The browser may already be gone.
    }
  }
}

export function chromeArgs({ debugPort, userDataDir, beginFrame }) {
  const args = [
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
    "--force-device-scale-factor=1",
    `--window-size=${WIDTH},${HEIGHT}`,
    "--hide-scrollbars",
    "--mute-audio",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-sync",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-breakpad",
    "--disable-features=Translate,BackForwardCache,PaintHolding",
    "--force-color-profile=srgb",
    "--font-render-hinting=none",
    "--disable-lcd-text",
    "--disable-font-subpixel-positioning",
    "--disable-threaded-animation",
    "--disable-threaded-scrolling",
    "--disable-checker-imaging",
    "--disable-new-content-rendering-timeout",
    "--disable-partial-raster",
  ];
  if (beginFrame) {
    args.push("--enable-begin-frame-control", "--run-all-compositor-stages-before-draw");
  }
  args.push("about:blank");
  return args;
}

export async function launchChrome({ beginFrame, deviceMetrics = true }) {
  const debugPort = await freePort();
  const userDataDir = await mkdtemp(join(tmpdir(), "invook-m0-chrome-"));
  const started = Date.now();
  let logs = "";
  const child = spawn(CHROME, chromeArgs({ debugPort, userDataDir, beginFrame }), {
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: process.env,
  });
  child.stdout.on("data", (chunk) => {
    logs += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    logs += chunk.toString();
  });
  let version;
  try {
    version = await waitForJson(debugPort, 15000);
  } catch (error) {
    killChrome(child);
    await rm(userDataDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    throw new Error(`devtools did not open: ${error.message}\n${logs.slice(-2000)}`);
  }
  const pages = await getJson(debugPort, "/json/list");
  const page = pages.find((target) => target.type === "page" && target.webSocketDebuggerUrl);
  if (!page) {
    killChrome(child);
    throw new Error(`no page target\n${logs.slice(-1000)}`);
  }
  const cdp = new Cdp(page.webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  let nextTick = 0;
  const frameLog = [];
  if (deviceMetrics) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });
  }
  return {
    browser: version.Browser,
    launchMs: Date.now() - started,
    beginFrame,
    async navigate(url) {
      await cdp.send("Page.navigate", { url });
      for (let attempt = 0; attempt < 50; attempt += 1) {
        const ready = await evaluate(
          cdp,
          "document.readyState === 'complete' && typeof window.__invook === 'object'",
        );
        if (ready === true) {
          return;
        }
        await delay(100);
      }
      throw new Error(`runtime did not load ${url}`);
    },
    evaluate(expression) {
      return evaluate(cdp, expression);
    },
    async beginFrameShot(tick) {
      const start = Math.max(nextTick, Number(tick) || 0);
      let lastDamage = null;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const frameTick = start + attempt * (1000 / 30);
        const result = await cdp.send(
          "HeadlessExperimental.beginFrame",
          {
            frameTimeTicks: frameTick,
            interval: 1000 / 30,
            screenshot: { format: "png" },
          },
          20000,
        );
        nextTick = frameTick + 1000 / 30;
        lastDamage = result.hasDamage;
        if (result.screenshotData) {
          frameLog.push({ tick: frameTick, attempts: attempt + 1 });
          return {
            png: Buffer.from(result.screenshotData, "base64"),
            hasDamage: result.hasDamage,
            tick: frameTick,
            attempts: attempt + 1,
          };
        }
      }
      throw new Error(`beginFrame returned no screenshot after 5 ticks hasDamage=${lastDamage}`);
    },
    async screenshot() {
      const result = await cdp.send(
        "Page.captureScreenshot",
        { format: "png", fromSurface: true, captureBeyondViewport: false },
        30000,
      );
      return Buffer.from(result.data, "base64");
    },
    async close() {
      cdp.close();
      killChrome(child);
      await delay(100);
      await rm(userDataDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    },
    logs() {
      return logs.slice(-2000);
    },
    frameLog,
  };
}

async function evaluate(cdp, expression) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    const text =
      result.exceptionDetails.exception?.description ||
      result.exceptionDetails.text ||
      "page exception";
    throw new Error(text);
  }
  return result.result?.value;
}

function killChrome(child) {
  if (!child.pid) {
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      // already exited
    }
  }
}

export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createStaticServer(routes) {
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://127.0.0.1");
      const handled = await routes(url, request, response);
      if (!handled) {
        response.writeHead(404);
        response.end("not found");
      }
    } catch (error) {
      response.writeHead(500);
      response.end(String(error));
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        origin: `http://127.0.0.1:${port}`,
        close() {
          server.close();
        },
      });
    });
  });
}
