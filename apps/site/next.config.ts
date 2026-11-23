// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  reactStrictMode: true,
  // sharp is omitted in pnpm-workspace.yaml. Do not enable the image optimizer.
  images: { unoptimized: true },
};

export default nextConfig;
