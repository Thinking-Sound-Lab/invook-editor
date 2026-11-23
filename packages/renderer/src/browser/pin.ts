// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * chrome-headless-shell 158.0.8127.36, the Stable channel on 22 November 2026.
 * The sha256 is of the zip downloaded from the Chrome for Testing URL below.
 * Platforms that are not listed here are not pinned: do not invent a checksum.
 *
 * System Google Chrome 157 does not expose HeadlessExperimental.beginFrame in
 * either headless mode. The renderer uses this pin and does not fall back to it.
 */
export const CHROME_VERSION = "158.0.8127.36";

export type ChromePin = {
  url: string;
  sha256: string;
  archiveFolder: string;
  binaryName: string;
};

export const CHROME_PINS: Record<string, ChromePin> = {
  "linux-x64": {
    url: "https://storage.googleapis.com/chrome-for-testing-public/158.0.8127.36/linux64/chrome-headless-shell-linux64.zip",
    sha256: "2d3a23017323c54fd457a678e4351f895c4076d8050e39d5aa6247f93448b73a",
    archiveFolder: "chrome-headless-shell-linux64",
    binaryName: "chrome-headless-shell",
  },
};

export function hostChromeKey(): string {
  const platform = process.platform === "linux" ? "linux" : process.platform;
  const arch = process.arch === "x64" ? "x64" : process.arch;
  return `${platform}-${arch}`;
}
