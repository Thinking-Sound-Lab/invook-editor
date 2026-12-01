// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { LoaderCircle, MailCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@invook/ui/components/button";
import { Input } from "@invook/ui/components/input";
import { Label } from "@invook/ui/components/label";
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
      <div className="flex flex-col items-center gap-4 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-primary/15">
          <MailCheck className="size-5" />
        </span>
        <h1 className="text-2xl font-semibold tracking-tight">Check your email</h1>
        <p className="text-sm text-muted-foreground">
          We sent a confirmation link to {confirmEmail}. Open it, then sign in.
        </p>
        <Button asChild variant="outline" className="w-full">
          <Link href={withNext("/sign-in", next)}>Go to sign in</Link>
        </Button>
      </div>
    );
  }

  const signingUp = props.mode === "sign-up";
  const askName = signingUp || !hosted;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">
          {signingUp ? "Create your account" : "Welcome back"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {hosted
            ? signingUp
              ? "Sign up with your email to start editing."
              : "Sign in with your email and password."
            : "This server uses a local profile. A display name is all it needs."}
        </p>
      </div>
      <form className="flex flex-col gap-4" onSubmit={(event) => void onSubmit(event)}>
        {askName ? (
          <Field id="display-name" label="Display name">
            <Input
              id="display-name"
              value={displayName}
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
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button id="sign-in" type="submit" size="lg" disabled={busy || !hydrated}>
          {busy ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
          {signingUp ? "Create account" : "Sign in"}
        </Button>
      </form>
      <p className="text-center text-sm text-muted-foreground">
        {signingUp ? "Already have an account? " : "New to Invook? "}
        <Link
          className="font-medium text-foreground underline-offset-4 hover:underline"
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
      <Label htmlFor={props.id}>{props.label}</Label>
      {props.children}
    </div>
  );
}

function withNext(path: string, next: string): string {
  return next === "/dashboard" ? path : `${path}?next=${encodeURIComponent(next)}`;
}
