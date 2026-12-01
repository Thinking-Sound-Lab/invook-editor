// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@invook/ui"],
  // sharp is omitted in pnpm-workspace.yaml. Do not enable the image optimizer.
  images: { unoptimized: true },
  // The consent page must not be framed by another site (clickjacking).
  async headers() {
    return [
      {
        source: "/authorize",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        ],
      },
    ];
  },
};

export default nextConfig;
