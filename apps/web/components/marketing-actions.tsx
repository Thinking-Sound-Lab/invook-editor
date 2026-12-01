// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Button } from "@invook/ui/components/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { useSession } from "@/lib/session";

const primary =
  "rounded-full bg-brand-primary px-4 text-brand-on-primary hover:bg-brand-primary/90";

/** Sign in and sign up for visitors; a way back into the app for people already signed in. */
export function MarketingActions() {
  const hydrated = useHydrated();
  const session = useSession();
  if (hydrated && session) {
    return (
      <Button asChild className={primary}>
        <Link href="/dashboard">
          Open app
          <ArrowRight data-icon="inline-end" />
        </Link>
      </Button>
    );
  }
  return (
    <div className="flex items-center gap-1.5">
      <Button
        asChild
        variant="ghost"
        className="rounded-full text-brand-ink hover:bg-brand-butter/50"
      >
        <Link href="/sign-in">Sign in</Link>
      </Button>
      <Button asChild className={primary}>
        <Link href="/sign-up">Sign up</Link>
      </Button>
    </div>
  );
}
