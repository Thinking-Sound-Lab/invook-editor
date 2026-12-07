// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { BillingInterval, Plan, PlanExportSize, PlanId } from "@invook/schema/plans";
import { authedClient } from "./api";

/** Where a person's plan stands (ADR 0049). */
export type PlanState =
  "none" | "pending" | "trialing" | "active" | "payment_due" | "paused" | "ended";

export type FootageAllowance = {
  readonly usedSeconds: number;
  readonly limitSeconds: number;
  readonly periodStart: string;
  /** The next monthly reset, or the end of the trial. */
  readonly resetsAt: string;
};

/** A plan, with the billing intervals this server sells it with. */
export type PlanOnSale = Plan & { readonly intervals: readonly BillingInterval[] };

export type CurrentPlan = {
  readonly plan: PlanId | null;
  readonly state: PlanState;
  readonly canUpload: boolean;
  readonly agents: boolean;
  readonly maxExport: PlanExportSize;
  readonly footage: FootageAllowance | null;
  readonly trialAvailable: boolean;
  readonly subscription: {
    readonly interval: BillingInterval;
    readonly status: string;
    readonly trialEndsAt: string | null;
    readonly periodEnd: string;
    readonly cancelAtPeriodEnd: boolean;
  } | null;
};

/** GET /v1/billing. A server without billing keys sells nothing and limits nothing. */
export type BillingSummary =
  | { readonly enabled: false }
  | {
      readonly enabled: true;
      readonly trialDays: number;
      readonly trialFootageHours: number;
      readonly plans: readonly PlanOnSale[];
      readonly current: CurrentPlan;
    };

export type PaidBilling = Extract<BillingSummary, { readonly enabled: true }>;

export async function fetchBilling(token: string): Promise<BillingSummary> {
  return (await authedClient(token).request("GET", "/v1/billing")) as BillingSummary;
}

const sells = new Map<string, Promise<boolean>>();

/** Whether this server sells plans, asked once per sign-in. False when it cannot say. */
export function sellsPlans(token: string): Promise<boolean> {
  let known = sells.get(token);
  if (!known) {
    known = fetchBilling(token).then(
      (summary) => summary.enabled,
      () => {
        sells.delete(token);
        return false;
      },
    );
    sells.set(token, known);
  }
  return known;
}

/** A hosted checkout page for the plan. Send the browser there. */
export async function startCheckout(
  token: string,
  plan: PlanId,
  interval: BillingInterval,
): Promise<string> {
  const created = (await authedClient(token).request("POST", "/v1/billing/checkout", {
    plan,
    interval,
  })) as { url: string };
  return created.url;
}

/** Moves a paying person to another plan. The difference is charged or credited now. */
export async function changePlan(
  token: string,
  plan: PlanId,
  interval: BillingInterval,
): Promise<BillingSummary> {
  return (await authedClient(token).request("POST", "/v1/billing/change", {
    plan,
    interval,
  })) as BillingSummary;
}

/** The payment provider's portal: invoices, the card on file, cancelling. */
export async function openBillingPortal(token: string): Promise<string> {
  const opened = (await authedClient(token).request("POST", "/v1/billing/portal", {})) as {
    url: string;
  };
  return opened.url;
}

/** Reads the subscription the checkout made, so the plan shows before the webhook lands. */
export async function syncCheckout(token: string, subscriptionId: string): Promise<BillingSummary> {
  return (await authedClient(token).request("POST", "/v1/billing/sync", {
    subscriptionId,
  })) as BillingSummary;
}

const PLANS_LINK = /:\s*https?:\/\/\S+\/plans\/?$/;

/**
 * The server's plan messages end with ": <web origin>/plans". On a page, that
 * link reads better as a button, so the text drops it and says one is due.
 */
export function planMessage(message: string): { readonly text: string; readonly plans: boolean } {
  if (!PLANS_LINK.test(message)) {
    return { text: message, plans: false };
  }
  return { text: `${message.replace(PLANS_LINK, "").trimEnd()}.`, plans: true };
}

/** "Jan 5". */
export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** The monthly price a yearly plan comes to, rounded to whole dollars. */
export function monthlyPrice(plan: Plan, interval: BillingInterval): number {
  return interval === "year" ? Math.round(plan.priceUsd.year / 12) : plan.priceUsd.month;
}
