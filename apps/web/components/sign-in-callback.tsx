// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { LoaderCircle, TriangleAlert } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { SiteButton } from "@/components/site/site-button";
import { authMode, finishSignIn } from "@/lib/auth";

/** One run per callback address, even when React runs the effect twice. */
const finishing = new Map<string, Promise<string>>();

/**
 * Where Google, through Supabase, sends the person back with a one-time code
 * (ADR 0048). Emailed confirmation links land here too. The code is traded for
 * a session in this browser, then the person goes on to where they started.
 */
export function SignInCallback() {
  const router = useRouter();
  const params = useSearchParams();
  const query = params.toString();
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (authMode() !== "hosted") {
      setFailure("This server does not sign in with Google.");
      return;
    }
    let cancel = false;
    let run = finishing.get(query);
    if (!run) {
      run = finishSignIn(new URLSearchParams(query));
      finishing.set(query, run);
    }
    run
      .then((next) => !cancel && router.replace(next))
      .catch(
        (error: unknown) =>
          !cancel &&
          setFailure(error instanceof Error ? error.message : "The sign-in did not finish."),
      );
    return () => {
      cancel = true;
    };
  }, [query, router]);

  if (failure) {
    return (
      <div className="flex flex-col gap-6">
        <span className="grid size-11 place-items-center rounded-lg bg-destructive/10 text-destructive">
          <TriangleAlert className="size-5" />
        </span>
        <div className="flex flex-col gap-2">
          <h1 className="font-title text-[34px] leading-[1.1] tracking-[-0.025em]">
            Sign-in did not finish
          </h1>
          <p role="alert" className="text-[15px] leading-relaxed text-site-normal">
            {failure}
          </p>
        </div>
        <SiteButton href="/sign-in" variant="secondary" size="lg" className="w-full">
          Back to sign in
        </SiteButton>
      </div>
    );
  }

  return (
    <div role="status" className="flex items-center gap-3 text-[15px] text-site-normal">
      <LoaderCircle className="size-5 animate-spin text-site-brand" />
      Signing you in…
    </div>
  );
}
