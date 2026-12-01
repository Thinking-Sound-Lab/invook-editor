// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { apiOrigin, authedClient } from "./api";
import { supabaseAuth, writeSession, type Session } from "./session";

/**
 * Sign-in for both setups. With Supabase configured, people use an email and
 * password. Without it, a local API issues a key for a display name.
 */
export type AuthMode = "hosted" | "local";

export function authMode(): AuthMode {
  return supabaseAuth() ? "hosted" : "local";
}

export type SignUpResult =
  | { readonly kind: "signed-in"; readonly session: Session }
  | { readonly kind: "confirm-email"; readonly email: string };

export async function signIn(input: {
  readonly email: string;
  readonly password: string;
  readonly displayName: string;
}): Promise<Session> {
  const hosted = supabaseAuth();
  if (!hosted) {
    return startSession(await localToken(requireName(input.displayName)), input.displayName);
  }
  const token = await passwordToken(hosted, input.email, input.password);
  const name = await currentName(token);
  return startSession(token, name ?? input.email.split("@")[0] ?? "You", false);
}

export async function signUp(input: {
  readonly email: string;
  readonly password: string;
  readonly displayName: string;
}): Promise<SignUpResult> {
  const name = requireName(input.displayName);
  const hosted = supabaseAuth();
  if (!hosted) {
    return { kind: "signed-in", session: await startSession(await localToken(name), name) };
  }
  const response = await fetch(`${hosted.url.replace(/\/$/, "")}/auth/v1/signup`, {
    method: "POST",
    headers: authHeaders(hosted.anonKey),
    body: JSON.stringify({
      email: input.email,
      password: input.password,
      data: { display_name: name },
    }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    error_description?: string;
    msg?: string;
  };
  if (!response.ok) {
    throw new Error(body.error_description || body.msg || "Sign-up was refused.");
  }
  if (!body.access_token) {
    return { kind: "confirm-email", email: input.email };
  }
  return { kind: "signed-in", session: await startSession(body.access_token, name) };
}

export function signOut(): void {
  writeSession(null);
}

/** Only same-site paths are followed after sign-in, never another origin. */
export function safeNext(next: string | null): string {
  if (next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\")) {
    return next;
  }
  return "/dashboard";
}

async function startSession(token: string, displayName: string, saveName = true) {
  if (saveName) {
    await authedClient(token).call("update_profile", { displayName });
  }
  const session = { token, displayName };
  writeSession(session);
  return session;
}

async function currentName(token: string): Promise<string | null> {
  try {
    const body = (await authedClient(token).call("whoami")) as {
      user?: { displayName?: string | null };
    };
    return body.user?.displayName || null;
  } catch {
    return null;
  }
}

function requireName(value: string): string {
  const name = value.trim();
  if (!name) {
    throw new Error("Enter a display name.");
  }
  return name;
}

async function localToken(displayName: string): Promise<string> {
  const response = await fetch(new URL("/v1/dev/keys", apiOrigin()), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ displayName }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    token?: string;
    error?: { message?: string };
  };
  if (!response.ok || !body.token) {
    throw new Error(body.error?.message ?? "Local sign-in is not available. Is the API running?");
  }
  return body.token;
}

async function passwordToken(
  hosted: { readonly url: string; readonly anonKey: string },
  email: string,
  password: string,
): Promise<string> {
  const response = await fetch(
    `${hosted.url.replace(/\/$/, "")}/auth/v1/token?grant_type=password`,
    {
      method: "POST",
      headers: authHeaders(hosted.anonKey),
      body: JSON.stringify({ email, password }),
    },
  );
  const body = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    error_description?: string;
    msg?: string;
  };
  if (!response.ok || !body.access_token) {
    throw new Error(body.error_description || body.msg || "Sign-in was refused.");
  }
  return body.access_token;
}

function authHeaders(anonKey: string): Record<string, string> {
  return {
    apikey: anonKey,
    authorization: `Bearer ${anonKey}`,
    "content-type": "application/json",
  };
}
