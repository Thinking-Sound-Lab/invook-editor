// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { Check, LoaderCircle, Plug } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@invook/ui/components/button";
import { useHydrated } from "@/hooks/use-hydrated";
import {
  ApiError,
  approveAuthorization,
  denyAuthorization,
  describeAuthorization,
  signInIsValid,
  type AuthorizationRequest,
} from "@/lib/api";
import { useSession, writeSession } from "@/lib/session";

/** Plain words for each permission an app can ask for. */
const PERMISSION_WORDS: Record<string, string> = {
  "projects:read": "See your projects, videos and cuts",
  "projects:write": "Create projects and edit your cuts",
  "assets:write": "Upload videos and render finished cuts",
};

type Loaded =
  | { readonly state: "loading" }
  | { readonly state: "failed"; readonly message: string }
  | { readonly state: "ready"; readonly request: AuthorizationRequest };

/**
 * The consent screen an AI client (Claude, ChatGPT, ...) sends people to when
 * it connects to Invook. Signing in comes first; then the person allows or
 * denies, and the browser goes back to the app.
 */
export function AuthorizePage() {
  const hydrated = useHydrated();
  const session = useSession();
  const router = useRouter();
  const request = useSearchParams().get("request") ?? "";
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [working, setWorking] = useState<"allow" | "deny" | null>(null);

  useEffect(() => {
    if (hydrated && !session) {
      const next = `${window.location.pathname}${window.location.search}`;
      router.replace(`/sign-in?next=${encodeURIComponent(next)}`);
    }
  }, [hydrated, session, router]);

  // A stored sign-in the API no longer accepts goes back through sign-in.
  const token = session?.token ?? null;
  useEffect(() => {
    if (token) {
      void signInIsValid(token).then((valid) => {
        if (valid === false) {
          writeSession(null);
        }
      });
    }
  }, [token]);

  useEffect(() => {
    if (!request) {
      setLoaded({ state: "failed", message: "This link is missing its sign-in request." });
      return;
    }
    let cancel = false;
    describeAuthorization(request)
      .then((described) => {
        if (!cancel) {
          setLoaded({ state: "ready", request: described });
        }
      })
      .catch((error: unknown) => {
        if (!cancel) {
          setLoaded({
            state: "failed",
            message: error instanceof Error ? error.message : "This request could not be read.",
          });
        }
      });
    return () => {
      cancel = true;
    };
  }, [request]);

  const decide = async (choice: "allow" | "deny") => {
    if (!session) {
      return;
    }
    setWorking(choice);
    try {
      const redirect =
        choice === "allow"
          ? await approveAuthorization(session.token, request)
          : await denyAuthorization(request);
      window.location.assign(redirect);
    } catch (error) {
      setWorking(null);
      if (error instanceof ApiError && error.status === 401) {
        writeSession(null);
        return;
      }
      setLoaded({
        state: "failed",
        message: error instanceof Error ? error.message : "That did not work. Try again.",
      });
    }
  };

  if (!hydrated || !session || loaded.state === "loading") {
    return (
      <div className="grid place-items-center py-10">
        <span className="sr-only">Loading</span>
        <LoaderCircle className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (loaded.state === "failed") {
    return (
      <div className="flex flex-col gap-3">
        <h1 className="font-title text-[30px] leading-[1.1] tracking-[-0.025em]">
          This sign-in can’t continue
        </h1>
        <p className="text-sm text-muted-foreground">{loaded.message}</p>
      </div>
    );
  }

  const { clientName, redirectHost, permissions } = loaded.request;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="grid size-11 place-items-center rounded-lg bg-site-inverted text-site-on-inverted">
          <Plug className="size-5" />
        </span>
        <h1 className="font-title text-[30px] leading-[1.1] tracking-[-0.025em] text-balance">
          Connect {clientName} to Invook
        </h1>
        <p className="text-sm text-muted-foreground">
          Signed in as <span className="text-foreground">{session.displayName}</span>
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">{clientName} will be able to:</p>
        <ul className="flex flex-col gap-2">
          {permissions.map((permission) => (
            <li key={permission} className="flex items-start gap-2 text-sm">
              <Check className="mt-0.5 size-4 shrink-0 text-site-brand" />
              {PERMISSION_WORDS[permission] ?? permission}
            </li>
          ))}
        </ul>
      </div>
      <p className="text-xs text-muted-foreground">
        After you allow it, you go back to {redirectHost}. You can disconnect it at any time on the
        Connect page.
      </p>
      <div className="flex flex-col gap-2">
        <Button onClick={() => void decide("allow")} disabled={working !== null}>
          {working === "allow" ? <LoaderCircle className="animate-spin" /> : null}
          Allow
        </Button>
        <Button variant="ghost" onClick={() => void decide("deny")} disabled={working !== null}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
