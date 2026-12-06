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
      // The editor runs motion code in workers (ADR 0046). Workers take the page's
      // policy, so this keeps that code, and the page, to Invook's own origins.
      // Development builds use eval and live reload, so the policy is for production.
      ...(process.env.NODE_ENV === "production"
        ? [
            {
              source: "/edit",
              headers: [{ key: "Content-Security-Policy", value: editorPolicy() }],
            },
          ]
        : []),
    ];
  },
};

/**
 * Same-origin and the API only: no other site can be reached from the editor or
 * its workers. A build that signs in with Supabase also reaches that one
 * project, which renews the sign-in (ADR 0048).
 */
function editorPolicy(): string {
  const api = new URL(process.env.NEXT_PUBLIC_INVOOK_ORIGIN || "http://127.0.0.1:3000").origin;
  const auth = process.env.NEXT_PUBLIC_SUPABASE_URL
    ? ` ${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin}`
    : "";
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' blob:",
    "worker-src 'self' blob:",
    `connect-src 'self' ${api}${auth} blob: data:`,
    `img-src 'self' ${api} blob: data:`,
    `media-src 'self' ${api} blob: data:`,
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export default nextConfig;
