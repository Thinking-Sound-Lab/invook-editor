// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import puppeteer, { type Browser, type CDPSession, type Page } from "puppeteer-core";

/**
 * Software GL. SwiftShader on this host opens an X display unless Ozone is
 * headless, so the flag is always set. HOME is left as the process environment:
 * replacing it drops the X authority file and WebGL then fails to initialise.
 */
const SWIFTSHADER_ARGS = [
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--enable-webgl",
  "--ignore-gpu-blocklist",
  "--ozone-platform=headless",
];

/** These make Page.captureScreenshot time out. A screenshot browser does not get them. */
const BEGIN_FRAME_ARGS = [
  "--enable-begin-frame-control",
  "--run-all-compositor-stages-before-draw",
];

export const CHROME_ARGS = [
  "--no-sandbox",
  "--disable-dev-shm-usage",
  ...SWIFTSHADER_ARGS,
  "--disable-threaded-animation",
  "--disable-threaded-scrolling",
  "--disable-checker-imaging",
  "--disable-partial-raster",
  "--disable-skia-runtime-opts",
  "--disable-lcd-text",
  "--font-render-hinting=none",
  "--disable-font-subpixel-positioning",
  "--force-color-profile=srgb",
  "--force-device-scale-factor=1",
  "--hide-scrollbars",
  "--mute-audio",
  "--no-first-run",
  "--disable-background-networking",
  "--disable-sync",
  "--disable-extensions",
  "--disable-component-update",
  "--disable-breakpad",
  "--disable-domain-reliability",
  "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
];

export type CaptureKind = "begin-frame" | "screenshot";

/** One capture kind per browser. Screenshot launches omit the begin-frame flags. */
export function chromeLaunchArgs(kind: CaptureKind): string[] {
  return kind === "begin-frame" ? [...CHROME_ARGS, ...BEGIN_FRAME_ARGS] : [...CHROME_ARGS];
}

/**
 * Credential variables the Lambda function holds. Chromium's process must not
 * see them. Everything else, including HOME, stays: replacing HOME drops the
 * X authority file and SwiftShader then fails with eglInitialize.
 */
export const AWS_CREDENTIAL_ENV = [
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "AWS_SECURITY_TOKEN",
  "AWS_WEB_IDENTITY_TOKEN_FILE",
  "AWS_CONTAINER_CREDENTIALS_RELATIVE_URI",
  "AWS_CONTAINER_CREDENTIALS_FULL_URI",
  "AWS_CONTAINER_AUTHORIZATION_TOKEN",
  "AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE",
] as const;

/** A copy of the process environment with the AWS credential variables removed. */
export function chromeEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...source };
  for (const name of AWS_CREDENTIAL_ENV) delete env[name];
  return env;
}

/** Playback keeps the audio device and does not use begin-frame control. */
export function chromePreviewArgs(): string[] {
  return [
    ...CHROME_ARGS.filter((argument) => argument !== "--mute-audio"),
    "--autoplay-policy=no-user-gesture-required",
  ];
}

export async function launchPreviewChrome(executablePath: string): Promise<Browser> {
  return puppeteer.launch({
    executablePath,
    headless: true,
    protocolTimeout: 30_000,
    args: chromePreviewArgs(),
    env: chromeEnvironment(),
    defaultViewport: null,
  });
}

export async function launchChrome(
  executablePath: string,
  kind: CaptureKind = "begin-frame",
): Promise<Browser> {
  return puppeteer.launch({
    executablePath,
    headless: true,
    protocolTimeout: 30_000,
    args: chromeLaunchArgs(kind),
    env: chromeEnvironment(),
    defaultViewport: null,
  });
}

export async function openCapturePage(
  browser: Browser,
  options: { kind: CaptureKind; width: number; height: number; url: string; port: number },
): Promise<{ page: Page; session: CDPSession }> {
  const page =
    options.kind === "begin-frame"
      ? await pageWithBeginFrame(browser, options.width, options.height)
      : await browser.newPage();
  await page.setViewport({ width: options.width, height: options.height, deviceScaleFactor: 1 });
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    let allowed = false;
    try {
      const url = new URL(request.url());
      allowed = url.hostname === "127.0.0.1" && url.port === String(options.port);
    } catch {
      allowed = false;
    }
    if (allowed) void request.continue();
    else void request.abort();
  });
  await page.goto(options.url, { waitUntil: "load", timeout: 20_000 });
  const session = await page.createCDPSession();
  return { page, session };
}

async function pageWithBeginFrame(browser: Browser, width: number, height: number): Promise<Page> {
  const created = await browserCdp(browser, "Target.createTarget", {
    url: "about:blank",
    width,
    height,
    enableBeginFrameControl: true,
  });
  const targetId = created["targetId"];
  if (typeof targetId !== "string") throw new Error("Chrome did not return a begin-frame target.");
  const target = await browser.waitForTarget(
    (candidate) => candidate.url() !== "" && idOf(candidate as { _targetId?: string }) === targetId,
  );
  const page = await target.page();
  if (!page) throw new Error("Chrome did not attach a page to the begin-frame target.");
  return page;
}

function idOf(target: { _targetId?: string }): string | undefined {
  return target._targetId;
}

async function browserCdp(
  browser: Browser,
  method: string,
  params: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const socket = new WebSocket(browser.wsEndpoint());
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve(), { once: true });
    socket.addEventListener(
      "error",
      () => reject(new Error("Could not open the browser DevTools socket.")),
      {
        once: true,
      },
    );
  });
  const result = await new Promise<Record<string, unknown>>((resolve, reject) => {
    const id = 1;
    const onMessage = (event: MessageEvent) => {
      const message = JSON.parse(String(event.data)) as {
        id?: number;
        result?: Record<string, unknown>;
        error?: { message?: string };
      };
      if (message.id !== id) return;
      socket.removeEventListener("message", onMessage);
      socket.close();
      if (message.error) reject(new Error(message.error.message ?? "DevTools command failed."));
      else resolve(message.result ?? {});
    };
    socket.addEventListener("message", onMessage);
    socket.send(JSON.stringify({ id, method, params }));
  });
  return result;
}
