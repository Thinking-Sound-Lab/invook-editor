// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

const storageKey = "invook-session";

export type Session = {
  readonly token: string;
  readonly displayName: string;
};

const listeners = new Set<() => void>();

export function readSession(): Session | null {
  const raw = localStorage.getItem(storageKey);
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
    localStorage.removeItem(storageKey);
    localStorage.removeItem("invook-cuts-project");
  }
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function supabaseAuth(): { readonly url: string; readonly anonKey: string } | null {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return null;
  }
  return { url, anonKey };
}
