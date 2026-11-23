# Milestone 0 spike

Throwaway measurements for the Invook platform plan, section 16. This folder is not a workspace package and must not move into `packages/`, `apps/`, or `functions/`.

The numbers in `results/` were produced on one x86_64 VM with `chrome-headless-shell` 158.0.8127.36 and ffmpeg 6.1.1. They are not an arm64 Lambda run. The report that grades them is in the project store at `docs/milestone-0-spike-report.md`. Cloud steps that were not run are in `RUNBOOK.md`.

## Browser

The shell is not committed. Download Chrome for Testing and point the spike at it:

```bash
mkdir -p /tmp/invook-m0/browsers
curl -fsSL -o /tmp/invook-m0/browsers/shell-158.zip \
  https://storage.googleapis.com/chrome-for-testing-public/158.0.8127.36/linux64/chrome-headless-shell-linux64.zip
unzip -q -d /tmp/invook-m0/browsers/v158 /tmp/invook-m0/browsers/shell-158.zip
export CHROME_HEADLESS_SHELL=/tmp/invook-m0/browsers/v158/chrome-headless-shell-linux64/chrome-headless-shell
```

`HeadlessExperimental.beginFrame` exists on this shell. It does not exist on system Google Chrome 157 in `--headless=new` or `--headless=old`. With begin-frame control enabled, `Page.captureScreenshot` waits until it times out, so the screenshot fallback launches a second process without those flags.

Software rendering flags are in `src/browser.mjs`: `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --enable-webgl --ignore-gpu-blocklist`, plus `--enable-begin-frame-control --run-all-compositor-stages-before-draw --disable-threaded-animation`. Do not set `HOME` to a directory that hides the X authority file. On this VM, SwiftShader's display path calls `xcb_connect`, and a missing authority file makes the WebGL context fail. Lambda has no X server; that path is unverified and is called out in the runbook.

## Reproduce

From this directory:

```bash
npm install
node src/run.mjs
node src/engine.mjs
TEMPORAL_CLI=/tmp/invook-m0/bin/temporal node src/temporal/run.mjs
node src/auth/standin.mjs
```

`run.mjs` is the graded 1080p matrix. It pins the pass line at 3 fps before it reads a number. Do not edit that line to fit a result.

`src/auth/standin.mjs` is a local OAuth shape check. It is not Supabase and it does not speak for a real MCP client. `src/auth/hook.sql` was not executed.
