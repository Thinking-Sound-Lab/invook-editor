// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Response headers for the pages that need their own. `next start` sends them
 * through next.config.ts; the static build on CloudFront sends the same ones
 * through response header policies (infra/lib/web-stack.ts).
 */
export interface PageHeaders {
  /** The page's path, without a trailing slash or file extension. */
  readonly source: string;
  readonly headers: readonly { readonly key: string; readonly value: string }[];
}

export interface PageHeaderOptions {
  /** The API origin the browser talks to (NEXT_PUBLIC_INVOOK_ORIGIN). */
  readonly apiOrigin: string;
  /** The Supabase project that renews sign-ins (NEXT_PUBLIC_SUPABASE_URL), when there is one. */
  readonly supabaseUrl?: string;
  /**
   * Where the editor PUTs pictures and sound, when that is not the API: the S3
   * bucket that signed upload URLs point at.
   */
  readonly uploadOrigin?: string;
  /** Development builds use eval and live reload, so the editor policy is for production only. */
  readonly production: boolean;
}

export function pageHeaders(options: PageHeaderOptions): PageHeaders[] {
  return [
    // The consent page must not be framed by another site (clickjacking).
    {
      source: "/authorize",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
      ],
    },
    // The editor runs motion code in workers (ADR 0046). Workers take the page's
    // policy, so this keeps that code, and the page, to Invook's own origins.
    ...(options.production
      ? [
          {
            source: "/edit",
            headers: [{ key: "Content-Security-Policy", value: editorPolicy(options) }],
          },
        ]
      : []),
  ];
}

/**
 * Same-origin and the API only: no other site can be reached from the editor or
 * its workers. A build that signs in with Supabase also reaches that one
 * project, which renews the sign-in (ADR 0048), and a hosted build reaches the
 * bucket its uploads go to.
 */
function editorPolicy(options: PageHeaderOptions): string {
  const api = new URL(options.apiOrigin).origin;
  const auth = options.supabaseUrl ? ` ${new URL(options.supabaseUrl).origin}` : "";
  const uploads = options.uploadOrigin ? ` ${new URL(options.uploadOrigin).origin}` : "";
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' blob:",
    "worker-src 'self' blob:",
    `connect-src 'self' ${api}${auth}${uploads} blob: data:`,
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
