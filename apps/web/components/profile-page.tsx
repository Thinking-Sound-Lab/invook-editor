// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CreditCard,
  LoaderCircle,
  LogOut,
  Plug,
  Terminal,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Input } from "@invook/ui/components/input";
import { Label } from "@invook/ui/components/label";
import { cn } from "@invook/ui/lib/utils";
import { FootageMeter } from "@/components/footage-meter";
import { PageHeader } from "@/components/page-header";
import { SiteActionButton, SiteButton } from "@/components/site/site-button";
import { ThemeChoice } from "@/components/theme-toggle";
import { apiOrigin, authedClient } from "@/lib/api";
import { authMode, signOut } from "@/lib/auth";
import { fetchBilling, shortDate, type PaidBilling } from "@/lib/billing";
import { currentToken, useSession, writeSession } from "@/lib/session";

type Pairing = { readonly state: "working" | "done" | "failed"; readonly message: string };

export function ProfilePage() {
  const session = useSession();
  const router = useRouter();
  const code = useSearchParams().get("code")?.trim() || null;
  const token = session?.token ?? null;
  const [displayName, setDisplayName] = useState(session?.displayName ?? "");
  const [email, setEmail] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pairing, setPairing] = useState<Pairing | null>(
    code ? { state: "working", message: `Confirming pairing code ${code}…` } : null,
  );
  const [billing, setBilling] = useState<PaidBilling | null>(null);

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancel = false;
    // A server without paid plans, or one that cannot say, shows no Plan row.
    fetchBilling(token)
      .then((loaded) => !cancel && setBilling(loaded.enabled ? loaded : null))
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [token]);

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancel = false;
    authedClient(token)
      .call("whoami")
      .then((body) => {
        const user = (body as { user?: { displayName?: string | null; email?: string | null } })
          .user;
        if (cancel) {
          return;
        }
        setEmail(user?.email ?? null);
        if (user?.displayName) {
          setDisplayName((current) => current || user.displayName || "");
        }
      })
      .catch(() => {
        if (!cancel) {
          // The token no longer works. The app shell sends the person to sign in.
          writeSession(null);
        }
      });
    return () => {
      cancel = true;
    };
  }, [token]);

  useEffect(() => {
    if (!token || !code) {
      return;
    }
    let cancel = false;
    confirmPairing(token, code)
      .then((message) => !cancel && setPairing({ state: "done", message }))
      .catch(
        (error: unknown) =>
          !cancel &&
          setPairing({
            state: "failed",
            message:
              error instanceof Error ? error.message : "The pairing code could not be confirmed.",
          }),
      );
    return () => {
      cancel = true;
    };
  }, [token, code]);

  async function onSave(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!token) {
      return;
    }
    const name = displayName.trim();
    if (!name) {
      setSaved("Enter a display name.");
      return;
    }
    try {
      await authedClient(token).call("update_profile", { displayName: name });
      writeSession({ token, displayName: name });
      setSaved("Saved.");
    } catch (error) {
      setSaved(error instanceof Error ? error.message : "The name could not be saved.");
    }
  }

  const signedOutWords =
    authMode() === "hosted"
      ? "You can sign back in with Google or your email."
      : "This browser forgets the local profile.";

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col px-5 py-8 sm:px-8 lg:py-12">
      <PageHeader
        title="Settings"
        description="Your profile, how Invook looks, and the tools you connect."
      />

      <div className="mt-10 flex flex-col">
        {pairing ? (
          <Row
            title="Command line"
            description={`Pairing code ${code ?? ""}`}
            icon={<Terminal className="size-4" />}
          >
            <p
              className={cn(
                "flex items-center gap-2 rounded-md px-3.5 py-3 text-[14px] ring-1",
                pairing.state === "failed"
                  ? "bg-destructive/5 text-destructive ring-destructive/20"
                  : "bg-site-surface text-site-strong ring-site-line",
              )}
            >
              {pairing.state === "done" ? (
                <CircleCheck className="size-4 text-emerald-500" />
              ) : pairing.state === "failed" ? (
                <CircleAlert className="size-4" />
              ) : (
                <LoaderCircle className="size-4 animate-spin text-site-weak" />
              )}
              {pairing.message}
            </p>
          </Row>
        ) : null}

        <Row title="Profile" description="The name shown in the app and to the agents you connect.">
          <form className="flex flex-col gap-5" onSubmit={(event) => void onSave(event)}>
            <div className="flex items-center gap-4">
              <span
                aria-hidden
                className="grid size-14 shrink-0 place-items-center rounded-lg bg-[linear-gradient(225deg,#f770e3_0%,#c33aae_100%)] font-title text-[20px] text-white"
              >
                {(displayName.trim()[0] ?? "?").toUpperCase()}
              </span>
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-[15px] font-medium text-site-strong">
                  {displayName.trim() || "No name yet"}
                </span>
                <span className="truncate text-[13px] text-site-weak">
                  {email ?? "Local profile on this server"}
                </span>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="display-name" className="text-[13px] font-medium text-site-strong">
                Display name
              </Label>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <Input
                  id="display-name"
                  value={displayName}
                  autoComplete="nickname"
                  className={INPUT}
                  onChange={(event) => {
                    setDisplayName(event.target.value);
                    setSaved(null);
                  }}
                />
                <SiteActionButton type="submit" size="lg">
                  Save
                </SiteActionButton>
              </div>
              {saved ? (
                <p role="status" className="text-[13px] text-site-weak">
                  {saved}
                </p>
              ) : null}
            </div>
            {email ? (
              <div className="flex flex-col gap-2">
                <Label htmlFor="email" className="text-[13px] font-medium text-site-strong">
                  Email
                </Label>
                <Input id="email" value={email} readOnly disabled className={INPUT} />
              </div>
            ) : null}
          </form>
        </Row>

        {billing ? <PlanRow billing={billing} /> : null}

        <Row
          title="Appearance"
          description="Light, dark, or follow your device. Press D to switch."
        >
          <ThemeChoice />
        </Row>

        <Row
          title="Connected AI"
          description="Claude, ChatGPT, Cursor and other MCP clients you let edit your videos."
        >
          <div className="flex flex-col gap-4 rounded-lg bg-site-surface p-4 ring-1 ring-site-line sm:flex-row sm:items-center">
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-site-inverted text-site-on-inverted">
              <Plug className="size-[18px]" />
            </span>
            <p className="flex-1 text-[14px] leading-relaxed text-site-normal">
              Add the MCP address to your AI, make an API key, or disconnect an app.
            </p>
            <SiteButton href="/connect" variant="secondary" icon={<ChevronRight />}>
              Manage
            </SiteButton>
          </div>
        </Row>

        <Row title="Sign out" description={signedOutWords}>
          <SiteActionButton
            id="sign-out"
            variant="secondary"
            size="lg"
            className="self-start hover:text-destructive"
            lead={<LogOut />}
            onClick={() => {
              signOut();
              router.replace("/");
            }}
          >
            Sign out
          </SiteActionButton>
        </Row>
      </div>
    </main>
  );
}

/** The person's plan and how much footage is left, with a way to the plans page. */
function PlanRow(props: { readonly billing: PaidBilling }) {
  const { current, plans } = props.billing;
  const plan = plans.find((item) => item.id === current.plan);
  const running = current.state === "trialing" || current.state === "active";
  const status = (() => {
    switch (current.state) {
      case "none":
        return "No plan yet. Uploads need one.";
      case "trialing":
        return current.subscription?.trialEndsAt
          ? `Free trial until ${shortDate(current.subscription.trialEndsAt)}`
          : "Free trial";
      case "active":
        return current.subscription?.cancelAtPeriodEnd
          ? `Ends ${shortDate(current.subscription.periodEnd)}`
          : current.subscription
            ? `Renews ${shortDate(current.subscription.periodEnd)}`
            : "Active";
      case "pending":
        return "Payment being confirmed";
      case "payment_due":
        return "Payment failed. Update your payment method.";
      case "paused":
        return "Paused";
      default:
        return "Ended";
    }
  })();
  const warn = current.state === "payment_due" || current.state === "paused";
  return (
    <Row title="Plan" description="Your plan and the footage you have left this month.">
      <div className="flex flex-col gap-4 rounded-lg bg-site-surface p-4 ring-1 ring-site-line">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <span className="grid size-10 shrink-0 place-items-center rounded-md bg-site-inverted text-site-on-inverted">
            <CreditCard className="size-[18px]" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-[15px] font-medium text-site-strong">
              {plan && current.state !== "none" ? plan.name : "No plan"}
            </span>
            <span className={cn("text-[13px]", warn ? "text-destructive" : "text-site-weak")}>
              {status}
            </span>
          </div>
          <SiteButton href="/plans" variant="secondary" icon={<ChevronRight />}>
            {running || warn ? "Change plan" : "Choose a plan"}
          </SiteButton>
        </div>
        {current.footage ? <FootageMeter footage={current.footage} state={current.state} /> : null}
      </div>
    </Row>
  );
}

const INPUT =
  "h-11 rounded-md border-site-line bg-site-raised px-3.5 text-[15px] shadow-[0_1px_2px_rgb(0_0_0/0.04)] focus-visible:border-site-brand focus-visible:ring-3 focus-visible:ring-site-brand/20 md:text-[15px] dark:bg-site-raised";

/** One setting: its name and what it does on the left, the control on the right. */
function Row(props: {
  readonly title: string;
  readonly description?: string | undefined;
  readonly icon?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="grid gap-5 border-t border-site-line py-8 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-10">
      <div className="flex flex-col gap-1.5">
        <h2 className="flex items-center gap-2 text-[16px] font-medium text-site-strong">
          {props.icon}
          {props.title}
        </h2>
        {props.description ? (
          <p className="text-[14px] leading-relaxed text-site-weak">{props.description}</p>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col">{props.children}</div>
    </section>
  );
}

async function confirmPairing(token: string, code: string): Promise<string> {
  const response = await fetch(
    new URL(`/v1/pairing/${encodeURIComponent(code)}/confirm`, apiOrigin()),
    { method: "POST", headers: { authorization: `Bearer ${currentToken(token)}` } },
  );
  if (response.ok || response.status === 409) {
    return `Confirmed pairing code ${code}. Return to the terminal.`;
  }
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: string };
  } | null;
  throw new Error(body?.error?.message ?? "The pairing code could not be confirmed.");
}
