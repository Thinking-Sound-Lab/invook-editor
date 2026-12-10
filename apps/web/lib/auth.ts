// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { apiOrigin, authedClient, signInIsValid } from "./api";
import { currentToken, supabaseAuth, writeSession, type Session } from "./session";
import { emailCode, expiresSoon, nameForUser, oauthFailure } from "./sign-in-details";

/**
 * Sign-in for both setups (ADR 0048). With a Supabase project, people continue
 * with Google or use an email and password. Without one, a local API issues a
 * key for a display name.
 */
export type AuthMode = "hosted" | "local";

export function authMode(): AuthMode {
  return supabaseAuth() ? "hosted" : "local";
}

/** Signed in, or the email still has to be confirmed with the 6-digit code sent to it. */
export type AuthResult =
  | { readonly kind: "signed-in"; readonly session: Session }
  | { readonly kind: "confirm-email"; readonly email: string };

/** The Supabase SDK, loaded only by builds that sign in with Supabase. */
const supabase = () => import("./supabase");

/** Where Google brings the person back, and where to go after. */
const CALLBACK = "/auth/callback";
const NEXT_KEY = "invook-sign-in-next";

export async function signIn(input: {
  readonly email: string;
  readonly password: string;
  readonly displayName: string;
}): Promise<AuthResult> {
  if (authMode() === "local") {
    const name = requireName(input.displayName);
    return { kind: "signed-in", session: await startSession(await localToken(name), name) };
  }
  const client = await supabase();
  const auth = await client.passwordSignIn(input.email, input.password);
  if (!auth) {
    // The account was made but never confirmed: send a fresh code to finish with.
    await client.resendEmailCode(input.email).catch(() => undefined);
    return { kind: "confirm-email", email: input.email };
  }
  return { kind: "signed-in", session: await startSupabaseSession(auth) };
}

export async function signUp(input: {
  readonly email: string;
  readonly password: string;
  readonly displayName: string;
}): Promise<AuthResult> {
  if (authMode() === "local") {
    const name = requireName(input.displayName);
    return { kind: "signed-in", session: await startSession(await localToken(name), name) };
  }
  const auth = await (await supabase()).passwordSignUp(input.email, input.password);
  if (!auth) {
    return { kind: "confirm-email", email: input.email };
  }
  return { kind: "signed-in", session: await startSupabaseSession(auth) };
}

/** Confirms an email sign-up with the 6-digit code the email carries, and signs in. */
export async function confirmEmail(input: {
  readonly email: string;
  readonly code: string;
}): Promise<Session> {
  const code = emailCode(input.code);
  if (!code) {
    throw new Error("Enter the 6-digit code from the email.");
  }
  return startSupabaseSession(await (await supabase()).verifyEmailCode(input.email, code));
}

/** Sends the email a new 6-digit code. */
export async function resendEmailCode(email: string): Promise<void> {
  await (await supabase()).resendEmailCode(email);
}

/** Sends the person to Google through Supabase. They come back to the callback page. */
export async function signInWithGoogle(next: string): Promise<void> {
  const url = await (await supabase()).startGoogle(callbackUrl());
  try {
    sessionStorage.setItem(NEXT_KEY, next);
  } catch {
    // Without session storage the person lands on Home instead.
  }
  window.location.assign(url);
}

/** Finishes a Google sign-in on the callback page. Returns the same-site path to go to next. */
export async function finishSignIn(params: URLSearchParams): Promise<string> {
  const failure = oauthFailure(params);
  if (failure) {
    throw new Error(failure);
  }
  const code = params.get("code");
  if (!code) {
    throw new Error("This sign-in link has no code. Start again from sign in.");
  }
  await startSupabaseSession(await (await supabase()).finishCode(code));
  let next: string | null = null;
  try {
    next = sessionStorage.getItem(NEXT_KEY);
    sessionStorage.removeItem(NEXT_KEY);
  } catch {
    // Go to Home.
  }
  return safeNext(next);
}

/**
 * Makes the sign-in named by `token` usable: a Supabase token that has expired
 * is renewed. True when it can be used, false when it is gone, null when that
 * could not be found out. Local keys do not expire.
 */
export async function renewSignIn(token: string): Promise<boolean | null> {
  if (authMode() === "local") {
    return true;
  }
  if (!expiresSoon(currentToken(token), Date.now())) {
    // Start the client so it renews the token before it expires.
    void supabase().then((module) => module.supabaseClient());
    return true;
  }
  return (await supabase()).renew(token);
}

export function signOut(): void {
  writeSession(null);
  if (authMode() === "hosted") {
    void supabase()
      .then((module) => module.forget())
      .catch(() => undefined);
  }
}

/** Only same-site paths are followed after sign-in, never another origin. */
export function safeNext(next: string | null): string {
  if (next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\")) {
    return next;
  }
  return "/dashboard";
}

function callbackUrl(): string {
  return new URL(CALLBACK, window.location.origin).toString();
}

/**
 * A Supabase session becomes an Invook one. The API keeps the person's name;
 * someone new starts with the name on their Google account or their email's
 * first part, and can change it in Settings.
 */
async function startSupabaseSession(auth: {
  readonly access_token: string;
  readonly user: Parameters<typeof nameForUser>[0];
}): Promise<Session> {
  const token = auth.access_token;
  const accepted = await signInIsValid(token);
  if (accepted !== true) {
    void supabase()
      .then((module) => module.forget())
      .catch(() => undefined);
    throw new Error(
      accepted === false
        ? "Invook's API did not accept this sign-in. Its SUPABASE_URL must name the same project."
        : "Invook's API cannot be reached. Try again in a moment.",
    );
  }
  const saved = await currentName(token);
  return startSession(token, saved ?? nameForUser(auth.user), saved === null);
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
