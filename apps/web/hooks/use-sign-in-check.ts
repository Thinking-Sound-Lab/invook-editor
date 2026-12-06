// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { useEffect, useState } from "react";
import { signInIsValid } from "@/lib/api";
import { authMode, renewSignIn } from "@/lib/auth";
import { currentToken, writeSession } from "@/lib/session";

/**
 * Keeps the stored sign-in usable, on load and whenever the tab comes back
 * (ADR 0048). An expired Supabase token is renewed before pages use it. Then
 * the API is asked whether it still knows the sign-in, since a local API
 * forgets every sign-in when it restarts. A sign-in that cannot be renewed,
 * or that the API refuses, is dropped and the person signs in again.
 *
 * Returns false only while a Supabase sign-in is first being checked, so pages
 * never start with a token that has expired.
 */
export function useSignInCheck(token: string | null): boolean {
  const [ready, setReady] = useState(authMode() === "local");

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancel = false;
    const check = async () => {
      const usable = await renewSignIn(token);
      if (cancel) {
        return;
      }
      if (usable === false) {
        writeSession(null);
        return;
      }
      setReady(true);
      const valid = await signInIsValid(currentToken(token));
      if (!cancel && valid === false) {
        writeSession(null);
      }
    };
    void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void check();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancel = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [token]);

  return ready;
}
