// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  createClient,
  type AuthChangeEvent,
  type Session as AuthSession,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { currentToken, readSession, saveRenewedToken, supabaseAuth } from "./session";
import { expiresSoon, tokenSubject } from "./sign-in-details";

/**
 * Supabase Auth in the browser (ADR 0048). Only builds with a Supabase project
 * load this module, so local builds never download the SDK. The client keeps
 * the refresh token in localStorage and renews the access token before it
 * expires; each new one is handed to the stored session.
 */

let client: SupabaseClient | null = null;

export function supabaseClient(): SupabaseClient {
  if (client) {
    return client;
  }
  const config = supabaseAuth();
  if (!config) {
    throw new Error("This server does not sign in with Supabase.");
  }
  client = createClient(config.url, config.key, {
    auth: {
      flowType: "pkce",
      persistSession: true,
      autoRefreshToken: true,
      // The callback page trades the code itself; a ?code= on any other page is left alone.
      detectSessionInUrl: false,
    },
  });
  client.auth.onAuthStateChange(follow);
  return client;
}

/**
 * Hands each renewed access token to the stored session, when both name the
 * same person. auth-js calls this while it holds its lock, so it must not call
 * back into auth-js.
 */
function follow(event: AuthChangeEvent, session: AuthSession | null): void {
  const stored = readSession();
  if (!stored || !session || (event !== "TOKEN_REFRESHED" && event !== "INITIAL_SESSION")) {
    return;
  }
  if (
    tokenSubject(stored.token) === session.user.id &&
    session.access_token !== currentToken(stored.token)
  ) {
    saveRenewedToken(stored.token, session.access_token);
  }
}

/**
 * Renews the access token of the session named by `token` when it has expired
 * or is about to. True when it is fresh, false when Supabase no longer has
 * that sign-in, null when Supabase could not be reached.
 */
export async function renew(token: string): Promise<boolean | null> {
  const auth = supabaseClient().auth;
  if (!expiresSoon(currentToken(token), Date.now())) {
    return true;
  }
  // getSession renews an expired session; one about to expire is renewed by hand.
  let { data, error } = await auth.getSession();
  if (data.session && expiresSoon(data.session.access_token, Date.now())) {
    ({ data, error } = await auth.refreshSession());
  }
  const fresh = data.session;
  if (!fresh) {
    return error && error.name === "AuthRetryableFetchError" ? null : false;
  }
  if (tokenSubject(token) !== fresh.user.id) {
    return false;
  }
  saveRenewedToken(token, fresh.access_token);
  return true;
}

/** The Google sign-in page's address, through Supabase. It sends the person back to `redirectTo`. */
export async function startGoogle(redirectTo: string): Promise<string> {
  const { data, error } = await supabaseClient().auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error || !data.url) {
    throw new Error(error?.message || "Google sign-in could not start.");
  }
  return data.url;
}

const exchanges = new Map<string, Promise<AuthSession>>();

/** Trades the code a sign-in sent back for a session, once per code. */
export function finishCode(code: string): Promise<AuthSession> {
  let exchange = exchanges.get(code);
  if (!exchange) {
    exchange = supabaseClient()
      .auth.exchangeCodeForSession(code)
      .then(({ data, error }) => {
        if (error || !data.session) {
          throw new Error(error?.message || "The sign-in did not finish.");
        }
        return data.session;
      });
    exchanges.set(code, exchange);
  }
  return exchange;
}

/** The session, or null when the account's email still waits for its 6-digit code. */
export async function passwordSignIn(email: string, password: string): Promise<AuthSession | null> {
  const { data, error } = await supabaseClient().auth.signInWithPassword({ email, password });
  if (error?.code === "email_not_confirmed") {
    return null;
  }
  if (error || !data.session) {
    throw new Error(error?.message || "Sign-in was refused.");
  }
  return data.session;
}

/**
 * A new account, signed in, or null while its email waits to be confirmed.
 * The email carries a 6-digit code (the project's "Confirm signup" template
 * sends {{ .Token }}), which the sign-up page asks for.
 */
export async function passwordSignUp(email: string, password: string): Promise<AuthSession | null> {
  const { data, error } = await supabaseClient().auth.signUp({ email, password });
  if (error) {
    throw new Error(error.message || "Sign-up was refused.");
  }
  return data.session;
}

/** Confirms an account's email with the 6-digit code sent to it, and signs in. */
export async function verifyEmailCode(email: string, code: string): Promise<AuthSession> {
  const { data, error } = await supabaseClient().auth.verifyOtp({
    email,
    token: code,
    type: "email",
  });
  if (error || !data.session) {
    throw new Error(
      error?.code === "otp_expired"
        ? "That code has expired or is not right. Send a new one and try again."
        : error?.message || "That code did not work.",
    );
  }
  return data.session;
}

/** Sends the account's email a new 6-digit code. */
export async function resendEmailCode(email: string): Promise<void> {
  const { error } = await supabaseClient().auth.resend({ type: "signup", email });
  if (error) {
    throw new Error(
      error.code === "over_email_send_rate_limit"
        ? "A code was sent a moment ago. Wait a minute, then ask again."
        : error.message || "A new code could not be sent.",
    );
  }
}

/** Forgets the Supabase session in this browser. */
export async function forget(): Promise<void> {
  await supabaseClient().auth.signOut({ scope: "local" });
}
