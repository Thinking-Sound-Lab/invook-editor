// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { NextConfig } from "next";
import { pageHeaders } from "./page-headers";

// The hosted web app is static files on S3 behind CloudFront (infra/), which sends
// the page headers itself. `next start`, as in Docker, sends them from here.
const staticExport = process.env.INVOOK_STATIC_EXPORT === "1";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@invook/ui"],
  // sharp is omitted in pnpm-workspace.yaml. Do not enable the image optimizer.
  images: { unoptimized: true },
  ...(staticExport
    ? { output: "export" }
    : {
        async headers() {
          return pageHeaders({
            apiOrigin: process.env.NEXT_PUBLIC_INVOOK_ORIGIN || "http://127.0.0.1:3000",
            ...(process.env.NEXT_PUBLIC_SUPABASE_URL
              ? { supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL }
              : {}),
            production: process.env.NODE_ENV === "production",
          }).map((page) => ({ source: page.source, headers: [...page.headers] }));
        },
      }),
};

export default nextConfig;
