// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { clearUploads } from "./preview-store";
import { useSyncExternalStore } from "react";

const storageKey = "invook-session";
const renewedKey = "invook-session-renewed";

export type Session = {
  readonly token: string;
  readonly displayName: string;
};

const listeners = new Set<() => void>();
let cachedRaw: string | null = null;
let cachedSession: Session | null = null;

export function readSession(): Session | null {
  if (typeof window === "undefined") {
    return null;
  }
  const raw = localStorage.getItem(storageKey);
  if (raw === cachedRaw) {
    return cachedSession;
  }
  cachedRaw = raw;
  cachedSession = parseSession(raw);
  return cachedSession;
}

function parseSession(raw: string | null): Session | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<Session>;
    if (typeof parsed.token !== "string" || typeof parsed.displayName !== "string") {
      return null;
    }
    return { token: parsed.token, displayName: parsed.displayName };
  } catch {
    return null;
  }
}

export function writeSession(session: Session | null): void {
  if (session) {
    localStorage.setItem(storageKey, JSON.stringify(session));
  } else {
    clearUploads();
    localStorage.removeItem(storageKey);
    localStorage.removeItem(renewedKey);
    localStorage.removeItem("invook-cuts-project");
  }
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === storageKey) {
      if (!event.newValue) clearUploads();
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The signed-in session. Null on the server and during hydration, then the stored value. */
export function useSession(): Session | null {
  return useSyncExternalStore(subscribeSession, readSession, () => null);
}

/**
 * The token to send for this sign-in. A Supabase sign-in gets a new access
 * token every hour (ADR 0048). The session keeps its first token as its name,
 * so pages that load data for it do not reload, and requests send the newest.
 */
export function currentToken(token: string): string {
  if (typeof window === "undefined") {
    return token;
  }
  try {
    const renewed = JSON.parse(localStorage.getItem(renewedKey) ?? "null") as {
      session?: unknown;
      token?: unknown;
    } | null;
    return renewed?.session === token && typeof renewed.token === "string" ? renewed.token : token;
  } catch {
    return token;
  }
}

/** Remembers a renewed access token for the session named by `token`. */
export function saveRenewedToken(token: string, renewed: string): void {
  localStorage.setItem(renewedKey, JSON.stringify({ session: token, token: renewed }));
}

/** This build's Supabase project, when it signs people in with Supabase. */
export function supabaseAuth(): { readonly url: string; readonly key: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // The publishable key (sb_publishable_…), or a project's legacy anon key.
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    return null;
  }
  return { url: url.replace(/\/+$/, ""), key };
}
