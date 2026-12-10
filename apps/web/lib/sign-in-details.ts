// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Small, pure pieces of Supabase sign-in (ADR 0048): when an access token
 * expires, what to call a new person, what went wrong on the way back from
 * Google, and the code a sign-up email carries. Nothing here checks a token;
 * the API does that.
 */

function claims(token: string): { readonly exp?: unknown; readonly sub?: unknown } | null {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) {
    return null;
  }
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const parsed: unknown = JSON.parse(atob(padded));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/** When a JWT access token expires, in milliseconds since 1970, or null for any other token. */
export function tokenExpiresAt(token: string): number | null {
  const exp = claims(token)?.exp;
  return typeof exp === "number" ? exp * 1000 : null;
}

/** The user a JWT access token names, or null for any other token. */
export function tokenSubject(token: string): string | null {
  const sub = claims(token)?.sub;
  return typeof sub === "string" ? sub : null;
}

/** True when a JWT expires within `marginMs` of `now`. Local API keys never do. */
export function expiresSoon(token: string, now: number, marginMs = 60_000): boolean {
  const expiresAt = tokenExpiresAt(token);
  return expiresAt !== null && expiresAt - now < marginMs;
}

/** The name a new person starts with: the one on their Google account, else their email's first part. */
export function nameForUser(user: {
  readonly email?: string | null | undefined;
  readonly user_metadata?: Readonly<Record<string, unknown>> | null | undefined;
}): string {
  const metadata = user.user_metadata ?? {};
  for (const field of ["full_name", "name"]) {
    const value = metadata[field];
    if (typeof value === "string" && value.trim()) {
      return value.trim().slice(0, 80);
    }
  }
  return user.email?.split("@")[0]?.trim() || "You";
}

/** Why the sign-in failed, when Supabase sent the person back with an error instead of a code. */
export function oauthFailure(params: URLSearchParams): string | null {
  const error = params.get("error");
  const description = params.get("error_description")?.replace(/\+/g, " ").trim();
  if (!error && !description) {
    return null;
  }
  if (error === "access_denied" && !description) {
    return "Google sign-in was cancelled.";
  }
  return description || "Google sign-in did not finish.";
}

/**
 * The 6-digit code from a sign-up email, as typed or pasted (spaces and dashes
 * between the digits are fine), or null when it is not one.
 */
export function emailCode(value: string): string | null {
  const digits = value.replace(/[\s-]/g, "");
  return /^\d{6}$/.test(digits) ? digits : null;
}
