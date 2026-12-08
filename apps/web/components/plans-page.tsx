// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import {
  Check,
  CircleAlert,
  CircleCheck,
  CreditCard,
  LoaderCircle,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { BillingInterval } from "@invook/schema/plans";
import { cn } from "@invook/ui/lib/utils";
import { FootageMeter } from "@/components/footage-meter";
import { PageHeader } from "@/components/page-header";
import { SiteActionButton } from "@/components/site/site-button";
import {
  changePlan,
  fetchBilling,
  monthlyPrice,
  openBillingPortal,
  shortDate,
  startCheckout,
  syncCheckout,
  type BillingSummary,
  type PaidBilling,
  type PlanOnSale,
  type PlanState,
} from "@/lib/billing";
import { useSession } from "@/lib/session";

type Notice = { readonly tone: "success" | "info" | "error"; readonly text: string };

const STATE_LABEL: Record<PlanState, string> = {
  none: "No plan",
  pending: "Confirming",
  trialing: "Free trial",
  active: "Active",
  payment_due: "Payment failed",
  paused: "Paused",
  ended: "Ended",
};

/**
 * The plans on sale and the person's own (ADR 0049): start a trial, switch
 * plan, or open the payment provider's portal. The checkout sends people back
 * here with ?checkout=done&subscription_id=…, which is read at once.
 */
export function PlansPage() {
  const session = useSession();
  const token = session?.token ?? null;
  const router = useRouter();
  const search = useSearchParams();
  const returned = search.get("checkout") === "done";
  const subscriptionId = search.get("subscription_id")?.trim() || null;
  const checkoutStatus = search.get("status");
  const [billing, setBilling] = useState<BillingSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [cycle, setCycle] = useState<BillingInterval | null>(null);
  const [working, setWorking] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancel = false;
    const load = async () => {
      if (returned && subscriptionId) {
        try {
          const synced = await syncCheckout(token, subscriptionId);
          if (cancel) {
            return;
          }
          setNotice(checkoutNotice(synced, checkoutStatus));
          return synced;
        } catch {
          // Reading the subscription back failed. The webhook still brings the
          // plan in, so show the page as it stands rather than an error.
          if (!cancel) {
            setNotice({
              tone: "info",
              text: "Your checkout is being confirmed. Your plan shows here in a minute.",
            });
          }
          return fetchBilling(token);
        } finally {
          // Drop the query either way, so a reload does not read it again.
          router.replace("/plans");
        }
      }
      if (returned) {
        setNotice({
          tone: checkoutStatus === "failed" ? "error" : "info",
          text:
            checkoutStatus === "failed"
              ? "The payment did not go through. Nothing was charged."
              : "The checkout was not finished. Nothing was charged.",
        });
        router.replace("/plans");
      }
      return fetchBilling(token);
    };
    load()
      .then((loaded) => {
        if (!cancel && loaded) {
          setBilling(loaded);
          setError(null);
        }
      })
      .catch((reason: unknown) => {
        if (!cancel) {
          setError(message(reason, "The plans could not be loaded. Is the API running?"));
        }
      });
    return () => {
      cancel = true;
    };
  }, [token, returned, subscriptionId, checkoutStatus, router]);

  // A checkout that just finished can take a moment to confirm: look again a few times.
  const pending = billing?.enabled === true && billing.current.state === "pending";
  useEffect(() => {
    if (!token || !pending) {
      return;
    }
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      fetchBilling(token)
        .then((loaded) => {
          setBilling(loaded);
          if (loaded.enabled && loaded.current.state !== "pending") {
            setNotice(checkoutNotice(loaded, null));
          }
        })
        .catch(() => undefined);
      if (tries >= 10) {
        window.clearInterval(timer);
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [token, pending]);

  const run = useCallback(async (key: string, action: () => Promise<void>) => {
    setWorking(key);
    setNotice(null);
    try {
      await action();
    } catch (reason) {
      setNotice({ tone: "error", text: message(reason, "That did not work. Try again.") });
    } finally {
      setWorking(null);
    }
  }, []);

  const toPortal = () =>
    run("portal", async () => {
      if (token) {
        window.location.assign(await openBillingPortal(token));
      }
    });

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-5 py-8 sm:px-8 lg:py-12">
      <PageHeader
        title="Plans"
        description="Plans are measured in hours of footage. Edits and exports never count."
      />

      {notice ? <NoticeLine notice={notice} /> : null}

      {error ? (
        <NoticeLine notice={{ tone: "error", text: error }} />
      ) : !billing ? (
        <div className="grid min-h-[40svh] place-items-center">
          <span className="sr-only">Loading</span>
          <LoaderCircle className="size-6 animate-spin text-site-weak" />
        </div>
      ) : !billing.enabled ? (
        <div className="flex items-center gap-3 rounded-lg bg-site-surface p-5 text-[15px] text-site-normal ring-1 ring-site-line">
          <CircleCheck className="size-5 shrink-0 text-emerald-500" />
          This server has no paid plans. Everything is unlocked.
        </div>
      ) : (
        <Paid
          billing={billing}
          cycle={cycle ?? billing.current.subscription?.interval ?? "month"}
          onCycle={setCycle}
          working={working}
          onPortal={() => void toPortal()}
          onChoose={(plan, interval) =>
            void run(plan.id, async () => {
              if (!token) {
                return;
              }
              const current = billing.current;
              if (current.state === "trialing" || current.state === "active") {
                const every = interval === "year" ? "yearly" : "monthly";
                const ok = window.confirm(
                  `Switch to ${plan.name}, billed ${every}? The difference is charged or credited now.`,
                );
                if (!ok) {
                  return;
                }
                const changed = await changePlan(token, plan.id, interval);
                setBilling(changed);
                // Say what the server now reports, which may still be the old plan
                // while the payment for the change is confirmed.
                const now = changed.enabled ? changed.current.plan : null;
                setNotice(
                  now === plan.id
                    ? { tone: "success", text: `You are on the ${plan.name} plan now.` }
                    : {
                        tone: "info",
                        text: `The switch to ${plan.name} is being confirmed. It shows here once the payment goes through.`,
                      },
                );
                return;
              }
              window.location.assign(await startCheckout(token, plan.id, interval));
            })
          }
        />
      )}
    </main>
  );
}

function Paid(props: {
  readonly billing: PaidBilling;
  readonly cycle: BillingInterval;
  readonly onCycle: (cycle: BillingInterval) => void;
  readonly working: string | null;
  readonly onPortal: () => void;
  readonly onChoose: (plan: PlanOnSale, interval: BillingInterval) => void;
}) {
  const { billing, cycle } = props;
  const current = billing.current;
  const yearly = billing.plans.some((plan) => plan.intervals.includes("year"));
  const interval = yearly ? cycle : "month";
  return (
    <>
      {current.state !== "none" ? (
        <Status billing={billing} working={props.working} onPortal={props.onPortal} />
      ) : null}

      <section className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[16px] font-medium text-site-strong">
            {current.state === "trialing" || current.state === "active"
              ? "Change plan"
              : "Choose a plan"}
          </h2>
          {yearly ? <CycleToggle value={interval} onChange={props.onCycle} /> : null}
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {billing.plans.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              interval={interval}
              billing={billing}
              working={props.working}
              onChoose={() => props.onChoose(plan, interval)}
            />
          ))}
        </div>
        <p className="text-[13px] leading-relaxed text-site-weak">
          Hours are the length of the takes you upload, counted once per take. Edits, rough cuts and
          exports never count.
          {current.trialAvailable
            ? ` Every plan starts with a ${billing.trialDays}-day free trial with ${billing.trialFootageHours} h of footage. Your card is charged when it ends.`
            : ""}
        </p>
      </section>
    </>
  );
}

function Status(props: {
  readonly billing: PaidBilling;
  readonly working: string | null;
  readonly onPortal: () => void;
}) {
  const { current } = props.billing;
  const plan = props.billing.plans.find((item) => item.id === current.plan);
  const subscription = current.subscription;
  const every = subscription?.interval === "year" ? "yearly" : "monthly";
  const line = (() => {
    switch (current.state) {
      case "trialing":
        return subscription?.trialEndsAt
          ? `Free trial ends ${shortDate(subscription.trialEndsAt)}. Your card is charged then, ${every}.`
          : "Free trial.";
      case "active":
        return subscription?.cancelAtPeriodEnd
          ? `Ends ${shortDate(subscription.periodEnd)}. It will not renew.`
          : subscription
            ? `Renews ${shortDate(subscription.periodEnd)}, billed ${every}.`
            : "Active.";
      case "pending":
        return "Your payment is being confirmed. This page updates by itself.";
      case "payment_due":
        return "Your last payment did not go through. Uploads are paused until you update your payment method.";
      case "paused":
        return "Your plan is paused. Resume it from billing to upload again.";
      case "ended":
        return "Your plan has ended. Choose a plan below to start again.";
      default:
        return "";
    }
  })();
  const warn = current.state === "payment_due" || current.state === "paused";
  return (
    <section
      className={cn(
        "flex flex-col gap-5 rounded-lg bg-site-raised p-5 ring-1 ring-site-line sm:p-6",
        warn && "ring-destructive/30",
      )}
    >
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-title text-[22px] tracking-[-0.02em] text-site-strong">
              {plan ? `${plan.name} plan` : "Your plan"}
            </h2>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[12px] font-medium ring-1",
                warn
                  ? "bg-destructive/5 text-destructive ring-destructive/20"
                  : "bg-site-surface text-site-normal ring-site-line",
              )}
            >
              {STATE_LABEL[current.state]}
            </span>
          </div>
          <p
            className={cn(
              "flex items-start gap-2 text-[14px] leading-relaxed",
              warn ? "text-destructive" : "text-site-normal",
            )}
          >
            {warn ? <CircleAlert className="mt-0.5 size-4 shrink-0" /> : null}
            {line}
          </p>
        </div>
        <SiteActionButton
          variant={warn ? "primary" : "secondary"}
          lead={
            props.working === "portal" ? <LoaderCircle className="animate-spin" /> : <CreditCard />
          }
          disabled={props.working !== null}
          onClick={props.onPortal}
        >
          {current.state === "payment_due" ? "Update payment method" : "Manage billing"}
        </SiteActionButton>
      </div>
      {current.footage ? <FootageMeter footage={current.footage} state={current.state} /> : null}
    </section>
  );
}

function CycleToggle(props: {
  readonly value: BillingInterval;
  readonly onChange: (value: BillingInterval) => void;
}) {
  const options: readonly { readonly value: BillingInterval; readonly label: string }[] = [
    { value: "month", label: "Monthly" },
    { value: "year", label: "Yearly" },
  ];
  return (
    <div
      role="radiogroup"
      aria-label="Billing"
      className="inline-flex rounded-md bg-site-surface p-0.5 ring-1 ring-site-line"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={props.value === option.value}
          onClick={() => props.onChange(option.value)}
          className={cn(
            "h-8 rounded-[5px] px-3 text-[13px] font-medium text-site-normal transition-colors outline-none hover:text-site-strong focus-visible:ring-2 focus-visible:ring-site-brand",
            props.value === option.value &&
              "bg-site-raised text-site-strong shadow-[0_1px_2px_rgb(0_0_0/0.08),inset_0_0_0_1px_var(--site-line)]",
          )}
        >
          {option.label}
          {option.value === "year" ? (
            <span className="ml-1.5 text-site-brand-strong">Save a third</span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

function PlanCard(props: {
  readonly plan: PlanOnSale;
  readonly interval: BillingInterval;
  readonly billing: PaidBilling;
  readonly working: string | null;
  readonly onChoose: () => void;
}) {
  const { plan, interval, billing } = props;
  const current = billing.current;
  const popular = plan.id === "pro";
  const sold = plan.intervals.includes(interval);
  const running = current.state === "trialing" || current.state === "active";
  const mine = current.plan === plan.id && current.state !== "ended";
  const isCurrent = mine && (current.subscription?.interval ?? "month") === interval;
  const blocked =
    current.state === "pending" || current.state === "payment_due" || current.state === "paused";
  const label = !sold
    ? "Monthly only"
    : isCurrent
      ? "Current plan"
      : running
        ? `Switch to ${plan.name}`
        : current.trialAvailable
          ? `Start ${billing.trialDays}-day free trial`
          : `Choose ${plan.name}`;
  const busy = props.working === plan.id;
  return (
    <article
      className={cn(
        "relative flex flex-col gap-5 rounded-lg bg-site-raised p-5 ring-1 ring-site-line sm:p-6",
        popular && "ring-2 ring-site-brand/60",
        mine && !popular && "ring-site-line-strong",
      )}
    >
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <h3 className="text-[17px] font-medium text-site-strong">{plan.name}</h3>
          {popular ? (
            <span className="flex items-center gap-1 rounded-full bg-site-brand/10 px-2 py-0.5 text-[12px] font-medium text-site-brand-strong">
              <Sparkles className="size-3" />
              Most popular
            </span>
          ) : null}
        </div>
        <p className="text-[14px] text-site-weak">{plan.summary}</p>
      </div>
      <div className="flex flex-col gap-1">
        <p className="flex items-baseline gap-1">
          <span className="font-title text-[38px] leading-none tracking-[-0.03em] text-site-strong">
            ${monthlyPrice(plan, interval)}
          </span>
          <span className="text-[14px] text-site-weak">/month</span>
        </p>
        <p className="text-[13px] text-site-weak">
          {interval === "year" ? `Billed $${plan.priceUsd.year} yearly` : "Billed monthly"}
        </p>
      </div>
      <ul className="flex flex-1 flex-col gap-2.5">
        {plan.features.map((feature) => (
          <Feature key={feature} icon={Check} text={feature} />
        ))}
      </ul>
      <SiteActionButton
        variant={popular ? "brand" : isCurrent ? "secondary" : "primary"}
        size="lg"
        className="w-full"
        lead={busy ? <LoaderCircle className="animate-spin" /> : undefined}
        disabled={!sold || isCurrent || blocked || props.working !== null}
        onClick={props.onChoose}
      >
        {label}
      </SiteActionButton>
    </article>
  );
}

function Feature(props: { readonly icon: LucideIcon; readonly text: string }) {
  const Icon = props.icon;
  return (
    <li className="flex items-start gap-2.5 text-[14px] leading-snug text-site-normal">
      <Icon className="mt-0.5 size-4 shrink-0 text-site-brand" />
      {props.text}
    </li>
  );
}

function NoticeLine(props: { readonly notice: Notice }) {
  const { tone, text } = props.notice;
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 rounded-md px-3.5 py-3 text-[14px] ring-1",
        tone === "error"
          ? "bg-destructive/5 text-destructive ring-destructive/20"
          : "bg-site-surface text-site-strong ring-site-line",
      )}
    >
      {tone === "error" ? (
        <CircleAlert className="mt-0.5 size-4 shrink-0" />
      ) : (
        <CircleCheck
          className={cn(
            "mt-0.5 size-4 shrink-0",
            tone === "success" ? "text-emerald-500" : "text-site-weak",
          )}
        />
      )}
      {text}
    </p>
  );
}

/** What to say when the checkout sends the person back. */
function checkoutNotice(billing: BillingSummary, status: string | null): Notice {
  if (!billing.enabled) {
    return { tone: "info", text: "This server has no paid plans." };
  }
  const plan = billing.plans.find((item) => item.id === billing.current.plan);
  switch (billing.current.state) {
    case "trialing":
      return {
        tone: "success",
        text: `Your free trial of ${plan?.name ?? "your plan"} has started. Upload your first take.`,
      };
    case "active":
      return { tone: "success", text: `You are on the ${plan?.name ?? "new"} plan. Thank you.` };
    case "pending":
      return { tone: "info", text: "Your payment is being confirmed. This takes a moment." };
    default:
      return status === "failed"
        ? { tone: "error", text: "The payment did not go through. Nothing was charged." }
        : { tone: "info", text: "The checkout was not finished. Nothing was charged." };
  }
}

function message(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}
