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
import {
  authMode,
  confirmEmail as confirmEmailCode,
  resendEmailCode,
  safeNext,
  signIn,
  signInWithGoogle,
  signUp,
  type AuthResult,
} from "@/lib/auth";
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
  const [busy, setBusy] = useState<"form" | "google" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);

  useEffect(() => {
    if (hydrated && session) {
      router.replace(next);
    }
  }, [hydrated, session, next, router]);

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy("form");
    setError(null);
    try {
      const result: AuthResult =
        props.mode === "sign-in"
          ? await signIn({ email, password, displayName })
          : await signUp({ email, password, displayName });
      if (result.kind === "confirm-email") {
        setConfirmEmail(result.email);
        return;
      }
      router.replace(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That did not work. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function onGoogle(): Promise<void> {
    setBusy("google");
    setError(null);
    try {
      // The page goes to Google, so busy stays on until it does.
      await signInWithGoogle(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Google sign-in could not start.");
      setBusy(null);
    }
  }

  if (confirmEmail) {
    return (
      <EmailCode
        email={confirmEmail}
        signingUp={props.mode === "sign-up"}
        signInHref={withNext("/sign-in", next)}
        onSignedIn={() => router.replace(next)}
      />
    );
  }

  const signingUp = props.mode === "sign-up";
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2.5">
        <h1 className="font-title text-[34px] leading-[1.1] tracking-[-0.025em] md:text-[40px]">
          {signingUp ? "Create your account" : "Welcome back"}
        </h1>
        <p className="text-[15px] leading-relaxed text-site-normal">
          {hosted
            ? signingUp
              ? "Start with your Google account, or sign up with your email."
              : "Sign in with Google or your email."
            : "This server uses a local profile. A display name is all it needs."}
        </p>
      </div>
      <div className="flex flex-col gap-5">
        {hosted ? (
          <>
            <SiteActionButton
              id="google"
              variant="secondary"
              size="lg"
              className="w-full"
              disabled={busy !== null}
              lead={busy === "google" ? <LoaderCircle className="animate-spin" /> : <GoogleMark />}
              onClick={() => void onGoogle()}
            >
              Continue with Google
            </SiteActionButton>
            <div className="flex items-center gap-3 text-[13px] text-site-weak">
              <span className="h-px flex-1 bg-site-line" />
              or
              <span className="h-px flex-1 bg-site-line" />
            </div>
          </>
        ) : null}
        <form className="flex flex-col gap-5" onSubmit={(event) => void onSubmit(event)}>
          {!hosted ? (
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
          ) : (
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
          )}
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
            disabled={busy !== null || !hydrated}
            lead={busy === "form" ? <LoaderCircle className="animate-spin" /> : null}
            icon={busy === "form" ? null : <ArrowRight />}
          >
            {signingUp ? "Create account" : "Sign in"}
          </SiteActionButton>
        </form>
      </div>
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

/**
 * The last step of an email sign-up: the 6-digit code Supabase emailed. It
 * confirms the address and signs the person in, in this same browser.
 */
function EmailCode(props: {
  readonly email: string;
  readonly signingUp: boolean;
  readonly signInHref: string;
  readonly onSignedIn: () => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"verify" | "resend" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy("verify");
    setError(null);
    try {
      await confirmEmailCode({ email: props.email, code });
      props.onSignedIn();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That code did not work.");
    } finally {
      setBusy(null);
    }
  }

  async function onResend(): Promise<void> {
    setBusy("resend");
    setError(null);
    try {
      await resendEmailCode(props.email);
      setSent(true);
      setCode("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "A new code could not be sent.");
    } finally {
      setBusy(null);
    }
  }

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
          {props.signingUp
            ? "We sent a 6-digit code to "
            : "Confirm your email first. We sent a 6-digit code to "}
          <span className="font-medium text-site-strong">{props.email}</span>. Enter it here to
          finish.
          {props.signingUp ? " If you already have an account, sign in instead." : ""}
        </p>
      </div>
      <form className="flex flex-col gap-5" onSubmit={(event) => void onSubmit(event)}>
        <Field id="email-code" label="Code">
          <Input
            id="email-code"
            className={`${INPUT} font-mono tracking-[0.3em]`}
            value={code}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={9}
            placeholder="123456"
            autoFocus
            required
            onChange={(event) => setCode(event.target.value)}
          />
        </Field>
        {error ? (
          <p
            role="alert"
            className="rounded-md bg-destructive/5 px-3 py-2.5 text-[14px] text-destructive ring-1 ring-destructive/20"
          >
            {error}
          </p>
        ) : sent ? (
          <p role="status" className="text-[14px] text-site-normal">
            A new code is on its way.
          </p>
        ) : null}
        <SiteActionButton
          id="confirm-email"
          type="submit"
          variant="brand"
          size="lg"
          className="w-full"
          disabled={busy !== null}
          lead={busy === "verify" ? <LoaderCircle className="animate-spin" /> : null}
          icon={busy === "verify" ? null : <ArrowRight />}
        >
          Confirm email
        </SiteActionButton>
      </form>
      <div className="flex flex-col gap-3 border-t border-site-line pt-6">
        <SiteActionButton
          id="resend-code"
          variant="secondary"
          size="lg"
          className="w-full"
          disabled={busy !== null}
          lead={busy === "resend" ? <LoaderCircle className="animate-spin" /> : null}
          onClick={() => void onResend()}
        >
          Send a new code
        </SiteActionButton>
        <SiteButton href={props.signInHref} variant="ghost" size="lg" className="w-full">
          Back to sign in
        </SiteButton>
      </div>
    </div>
  );
}

/** Google's "G", as its sign-in branding asks for on the button. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden className="size-[18px]!">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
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
