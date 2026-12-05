// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { ArrowRight, LoaderCircle, MailCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Input } from "@invook/ui/components/input";
import { Label } from "@invook/ui/components/label";
import { SiteActionButton, SiteButton } from "@/components/site/site-button";
import { useHydrated } from "@/hooks/use-hydrated";
import { authMode, safeNext, signIn, signUp } from "@/lib/auth";
import { useSession } from "@/lib/session";

type Mode = "sign-in" | "sign-up";

export function AuthForm(props: { readonly mode: Mode }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const hydrated = useHydrated();
  const session = useSession();
  const hosted = hydrated && authMode() === "hosted";
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);

  useEffect(() => {
    if (hydrated && session) {
      router.replace(next);
    }
  }, [hydrated, session, next, router]);

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (props.mode === "sign-in") {
        await signIn({ email, password, displayName });
      } else {
        const result = await signUp({ email, password, displayName });
        if (result.kind === "confirm-email") {
          setConfirmEmail(result.email);
          return;
        }
      }
      router.replace(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That did not work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (confirmEmail) {
    return (
      <div className="flex flex-col gap-6">
        <span className="grid size-11 place-items-center rounded-lg bg-site-brand-weak text-site-brand-strong">
          <MailCheck className="size-5" />
        </span>
        <div className="flex flex-col gap-2">
          <h1 className="font-title text-[34px] leading-[1.1] tracking-[-0.025em]">
            Check your email
          </h1>
          <p className="text-[15px] leading-relaxed text-site-normal">
            We sent a confirmation link to{" "}
            <span className="font-medium text-site-strong">{confirmEmail}</span>. Open it, then sign
            in.
          </p>
        </div>
        <SiteButton
          href={withNext("/sign-in", next)}
          variant="secondary"
          size="lg"
          className="w-full"
        >
          Go to sign in
        </SiteButton>
      </div>
    );
  }

  const signingUp = props.mode === "sign-up";
  const askName = signingUp || !hosted;
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2.5">
        <h1 className="font-title text-[34px] leading-[1.1] tracking-[-0.025em] md:text-[40px]">
          {signingUp ? "Create your account" : "Welcome back"}
        </h1>
        <p className="text-[15px] leading-relaxed text-site-normal">
          {hosted
            ? signingUp
              ? "Sign up with your email to start editing."
              : "Sign in with your email and password."
            : "This server uses a local profile. A display name is all it needs."}
        </p>
      </div>
      <form className="flex flex-col gap-5" onSubmit={(event) => void onSubmit(event)}>
        {askName ? (
          <Field id="display-name" label="Display name">
            <Input
              id="display-name"
              value={displayName}
              className={INPUT}
              autoComplete="nickname"
              required
              onChange={(event) => setDisplayName(event.target.value)}
            />
          </Field>
        ) : null}
        {hosted ? (
          <>
            <Field id="email" label="Email">
              <Input
                id="email"
                type="email"
                className={INPUT}
                value={email}
                autoComplete="username"
                required
                onChange={(event) => setEmail(event.target.value)}
              />
            </Field>
            <Field id="password" label="Password">
              <Input
                id="password"
                type="password"
                className={INPUT}
                value={password}
                autoComplete={signingUp ? "new-password" : "current-password"}
                minLength={signingUp ? 8 : undefined}
                required
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
          </>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="rounded-md bg-destructive/5 px-3 py-2.5 text-[14px] text-destructive ring-1 ring-destructive/20"
          >
            {error}
          </p>
        ) : null}
        <SiteActionButton
          id="sign-in"
          type="submit"
          variant="brand"
          size="lg"
          className="mt-1 w-full"
          disabled={busy || !hydrated}
          lead={busy ? <LoaderCircle className="animate-spin" /> : null}
          icon={busy ? null : <ArrowRight />}
        >
          {signingUp ? "Create account" : "Sign in"}
        </SiteActionButton>
      </form>
      <p className="border-t border-site-line pt-6 text-[14px] text-site-normal">
        {signingUp ? "Already have an account? " : "New to Invook? "}
        <Link
          className="font-medium text-site-strong underline underline-offset-4 transition-colors hover:text-site-brand-strong"
          href={withNext(signingUp ? "/sign-in" : "/sign-up", next)}
        >
          {signingUp ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </div>
  );
}

function Field(props: {
  readonly id: string;
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={props.id} className="text-[13px] font-medium text-site-strong">
        {props.label}
      </Label>
      {props.children}
    </div>
  );
}

const INPUT =
  "h-11 rounded-md border-site-line bg-site-raised px-3.5 text-[15px] shadow-[0_1px_2px_rgb(0_0_0/0.04)] focus-visible:border-site-brand focus-visible:ring-3 focus-visible:ring-site-brand/20 md:text-[15px] dark:bg-site-raised";

function withNext(path: string, next: string): string {
  return next === "/dashboard" ? path : `${path}?next=${encodeURIComponent(next)}`;
}
