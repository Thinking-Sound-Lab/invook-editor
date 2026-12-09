// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Paid plans (ADR 0050). The server checks every limit, because the editor's
 * code is open and runs in the browser. A plan is measured in footage hours:
 * each uploaded take counts once, by its length, when its upload completes.
 * Edits, rough cuts and exports never count.
 */

import type {
  CheckoutCustomer,
  Principal,
  ProviderSubscription,
  SubscriptionRecord,
  SubscriptionStatus,
} from "@invook/ports";
import {
  PLANS,
  TRIAL_DAYS,
  TRIAL_FOOTAGE_HOURS,
  footageLabel,
  planById,
  type BillingInterval,
  type PlanExportSize,
  type PlanId,
} from "@invook/schema";
import { InvookError } from "./errors.js";
import type { BillingConfig, BillingProduct, Platform } from "./platform.js";
import { LOCAL_DEV_EMAIL } from "./services.js";

/** The subscription metadata key that names the Invook user. */
export const USER_METADATA_KEY = "invook_user_id";

export type PlanState =
  /** No subscription yet. */
  | "none"
  /** Checkout finished; the provider is still confirming the payment. */
  | "pending"
  | "trialing"
  | "active"
  /** A renewal payment failed. */
  | "payment_due"
  | "paused"
  /** Cancelled, expired or failed. */
  | "ended";

export interface FootageAllowance {
  readonly usedSeconds: number;
  readonly limitSeconds: number;
  readonly periodStart: string;
  /** When the allowance starts again: the next monthly reset, or the end of the trial. */
  readonly resetsAt: string;
}

export interface Entitlement {
  /** False on a server that does not sell plans. Nothing is limited there. */
  readonly billing: boolean;
  readonly plan: PlanId | null;
  readonly state: PlanState;
  /** Whether another take can be uploaded now. */
  readonly canUpload: boolean;
  readonly agents: boolean;
  readonly maxExport: PlanExportSize;
  readonly footage: FootageAllowance | null;
  readonly subscription: SubscriptionRecord | null;
  /** Whether a new subscription would start with the free trial. */
  readonly trialAvailable: boolean;
}

const UNLIMITED: Entitlement = {
  billing: false,
  plan: null,
  state: "active",
  canUpload: true,
  agents: true,
  maxExport: "source",
  footage: null,
  subscription: null,
  trialAvailable: false,
};

/** Statuses that keep access. past_due is the provider's grace period after a failed renewal. */
const ENTITLED: ReadonlySet<SubscriptionStatus> = new Set(["active", "past_due"]);

const DAY_MS = 24 * 60 * 60 * 1000;

/** A checkout still pending after this long was abandoned: it neither blocks a new one nor uses the trial. */
const PENDING_GIVE_UP_MS = DAY_MS;

function stalePending(record: SubscriptionRecord, now: string): boolean {
  return (
    record.status === "pending" &&
    Date.parse(now) - Date.parse(record.createdAt) > PENDING_GIVE_UP_MS
  );
}

export async function readEntitlement(platform: Platform, userId: string): Promise<Entitlement> {
  if (!platform.billing) {
    return UNLIMITED;
  }
  const now = platform.now();
  const subscriptions = await platform.subscriptions.listForUser(userId);
  const current = currentSubscription(subscriptions, now);
  const trialAvailable = trialUnused(subscriptions, now);
  if (!current) {
    return {
      billing: true,
      plan: null,
      state: "none",
      canUpload: false,
      agents: false,
      maxExport: "1080p",
      footage: null,
      subscription: null,
      trialAvailable,
    };
  }
  const state = planState(current, now);
  const plan = planById(current.plan);
  const entitled = state === "trialing" || state === "active";
  if (!entitled) {
    return {
      billing: true,
      plan: current.plan,
      state,
      canUpload: false,
      agents: false,
      maxExport: "1080p",
      footage: null,
      subscription: current,
      trialAvailable,
    };
  }
  const window = footageWindow(current, now);
  const hours =
    state === "trialing" ? Math.min(TRIAL_FOOTAGE_HOURS, plan.footageHours) : plan.footageHours;
  const limitSeconds = hours * 3600;
  const usedSeconds = await platform.footage.totalSince(userId, window.start);
  return {
    billing: true,
    plan: current.plan,
    state,
    canUpload: usedSeconds < limitSeconds,
    agents: plan.agents,
    maxExport: plan.maxExport,
    footage: { usedSeconds, limitSeconds, periodStart: window.start, resetsAt: window.end },
    subscription: current,
    trialAvailable,
  };
}

/**
 * One trial per person: anyone whose subscription ever started has had it. A
 * failed first payment or an abandoned checkout does not count.
 */
function trialUnused(subscriptions: readonly SubscriptionRecord[], now: string): boolean {
  return subscriptions.every((record) => record.status === "failed" || stalePending(record, now));
}

/** The subscription that decides what a person may do: one with access first, then the newest. */
export function currentSubscription(
  subscriptions: readonly SubscriptionRecord[],
  now: string,
): SubscriptionRecord | null {
  const rank = (record: SubscriptionRecord): number =>
    ENTITLED.has(record.status)
      ? 0
      : record.status === "pending" && !stalePending(record, now)
        ? 1
        : record.status === "on_hold" || record.status === "paused"
          ? 2
          : 3;
  const sorted = [...subscriptions].sort(
    (left, right) => rank(left) - rank(right) || right.createdAt.localeCompare(left.createdAt),
  );
  return sorted[0] ?? null;
}

export function planState(subscription: SubscriptionRecord, now: string): PlanState {
  switch (subscription.status) {
    case "active":
    case "past_due":
      return subscription.trialEndsAt && now < subscription.trialEndsAt ? "trialing" : "active";
    case "pending":
      return stalePending(subscription, now) ? "ended" : "pending";
    case "on_hold":
      return "payment_due";
    case "paused":
      return "paused";
    default:
      return "ended";
  }
}

/**
 * The stretch of time whose uploads count against the allowance. A trial is one
 * window. After it, windows are whole months from the end of the trial (or the
 * start of the subscription), so a yearly plan resets its hours every month too.
 * The anchor never moves: a plan change restarts the provider's billing period,
 * but it must not hand out a fresh month of footage.
 */
export function footageWindow(
  subscription: SubscriptionRecord,
  now: string,
): { readonly start: string; readonly end: string } {
  if (subscription.trialEndsAt && now < subscription.trialEndsAt) {
    return { start: subscription.createdAt, end: subscription.trialEndsAt };
  }
  const anchor = Date.parse(subscription.trialEndsAt ?? subscription.createdAt);
  const at = Date.parse(now);
  if (!Number.isFinite(anchor) || !Number.isFinite(at) || at < anchor) {
    const start = Number.isFinite(anchor) ? anchor : at;
    return { start: iso(start), end: iso(addMonths(start, 1)) };
  }
  const from = new Date(anchor);
  const to = new Date(at);
  let months =
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  while (months > 0 && addMonths(anchor, months) > at) {
    months -= 1;
  }
  while (addMonths(anchor, months + 1) <= at) {
    months += 1;
  }
  return { start: iso(addMonths(anchor, months)), end: iso(addMonths(anchor, months + 1)) };
}

/** Adds calendar months in UTC, keeping the day of the month where the month has it. */
export function addMonths(timeMs: number, months: number): number {
  const date = new Date(timeMs);
  const target = new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth() + months,
      1,
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds(),
    ),
  );
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return target.getTime();
}

function iso(timeMs: number): string {
  return new Date(timeMs).toISOString();
}

function plansUrl(platform: Platform): string {
  return `${platform.webOrigin}/plans`;
}

function day(value: string): string {
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** Why the person cannot upload now, in words they can act on. */
function refusal(platform: Platform, entitlement: Entitlement): string {
  const url = plansUrl(platform);
  const name = entitlement.plan ? planById(entitlement.plan).name : null;
  const yourPlan = name ? `Your ${name} plan` : "Your plan";
  switch (entitlement.state) {
    case "none":
      return entitlement.trialAvailable
        ? `Choose a plan to upload videos. Every plan starts with a ${TRIAL_DAYS}-day free trial: ${url}`
        : `Choose a plan to upload videos: ${url}`;
    case "pending":
      return "Your payment is still being confirmed. Try again in a minute.";
    case "payment_due":
      return `Your last payment did not go through, so uploads are paused. Update your payment method: ${url}`;
    case "paused":
      return `${yourPlan} is paused. Resume it to upload again: ${url}`;
    case "ended":
      return `${yourPlan} has ended. Choose a plan to upload again: ${url}`;
    default: {
      const footage = entitlement.footage;
      if (!footage) {
        return `Choose a plan to upload videos: ${url}`;
      }
      if (entitlement.state === "trialing") {
        return `Your free trial includes ${footageLabel(footage.limitSeconds)} of footage, and it is used up. ${yourPlan}'s full hours start when the trial ends on ${day(footage.resetsAt)}.`;
      }
      return `You have used all ${footageLabel(footage.limitSeconds)} of footage on ${name ?? "your plan"} this month. It resets on ${day(footage.resetsAt)}. For more, move to a bigger plan: ${url}`;
    }
  }
}

/** Refuses a new upload when the person has no plan or no footage left. */
export async function requireUploadRoom(platform: Platform, principal: Principal): Promise<void> {
  const entitlement = await readEntitlement(platform, principal.userId);
  if (!entitlement.canUpload) {
    throw new InvookError("E_PAYMENT_REQUIRED", refusal(platform, entitlement));
  }
}

/**
 * Counts a finished upload's length against the plan. A take that finishes while
 * footage is left is accepted whole, so the allowance can run over by one take.
 */
export async function chargeFootage(
  platform: Platform,
  principal: Principal,
  input: { readonly assetId: string; readonly seconds: number },
): Promise<void> {
  if (!platform.billing) {
    return;
  }
  // A retried completion finds its take already counted and goes on.
  if (await platform.footage.has(input.assetId)) {
    return;
  }
  const entitlement = await readEntitlement(platform, principal.userId);
  if (!entitlement.canUpload) {
    throw new InvookError("E_PAYMENT_REQUIRED", refusal(platform, entitlement));
  }
  await platform.footage.record({
    assetId: input.assetId,
    userId: principal.userId,
    seconds: Math.max(0, input.seconds),
    createdAt: platform.now(),
  });
}

/** AI agents (MCP, the CLI, API keys) come with the plans that include them. */
export async function requireAgents(platform: Platform, userId: string): Promise<void> {
  const entitlement = await readEntitlement(platform, userId);
  if (entitlement.agents) {
    return;
  }
  const withAgents = PLANS.filter((plan) => plan.agents)
    .map((plan) => plan.name)
    .join(" and ");
  throw new InvookError(
    "E_PAYMENT_REQUIRED",
    `AI agents through MCP, the CLI and API keys come with the ${withAgents} plans: ${plansUrl(platform)}`,
  );
}

/**
 * Requests from AI agents: API keys from the Connect page, Invook OAuth clients,
 * and any token that names a client. The web app's own sign-ins are not agents.
 */
export function isAgentPrincipal(principal: Principal): boolean {
  return (
    principal.clientId !== null ||
    principal.tokenKind === "api-key" ||
    principal.tokenKind === "oauth"
  );
}

/** The person themselves, signed in to the web app: the only caller allowed to spend money. */
export function isFirstPartySession(principal: Principal): boolean {
  return (
    principal.clientId === null &&
    (principal.tokenKind === "supabase" || principal.tokenKind === "dev")
  );
}

/**
 * Checks an agent's plan on every request, not only when its key or grant was
 * made, so keys keep working only while the plan includes agents.
 */
export async function requireAgentAccess(platform: Platform, principal: Principal): Promise<void> {
  if (isAgentPrincipal(principal)) {
    await requireAgents(platform, principal.userId);
  }
}

/**
 * The export size a plan allows. Above the plan's cap, the original size becomes
 * 1080p. That caps only the short side, so a take of 1080p or less comes out
 * unchanged.
 */
export async function allowedExportSize<Size extends string>(
  platform: Platform,
  userId: string,
  size: Size,
): Promise<Size | "1080p"> {
  if (size !== "source") {
    return size;
  }
  const entitlement = await readEntitlement(platform, userId);
  return entitlement.maxExport === "source" ? size : "1080p";
}

function requireBilling(platform: Platform): BillingConfig {
  if (!platform.billing) {
    throw new InvookError("E_NOT_FOUND", "This server does not sell plans");
  }
  return platform.billing;
}

function productFor(
  config: BillingConfig,
  plan: PlanId,
  interval: BillingInterval,
): BillingProduct {
  const product = config.products.find((item) => item.plan === plan && item.interval === interval);
  if (!product) {
    throw new InvookError(
      "E_VALIDATION",
      `The ${planById(plan).name} plan is not sold with ${interval === "year" ? "yearly" : "monthly"} billing`,
    );
  }
  return product;
}

/** What the plans page and Settings show: the plans on sale and the person's own. */
export async function billingSummary(platform: Platform, principal: Principal) {
  if (!platform.billing) {
    return { enabled: false as const };
  }
  const config = platform.billing;
  const entitlement = await readEntitlement(platform, principal.userId);
  const subscription = entitlement.subscription;
  return {
    enabled: true as const,
    trialDays: TRIAL_DAYS,
    trialFootageHours: TRIAL_FOOTAGE_HOURS,
    plans: PLANS.map((plan) => ({
      ...plan,
      intervals: config.products
        .filter((product) => product.plan === plan.id)
        .map((product) => product.interval),
    })),
    current: {
      plan: entitlement.plan,
      state: entitlement.state,
      canUpload: entitlement.canUpload,
      agents: entitlement.agents,
      maxExport: entitlement.maxExport,
      footage: entitlement.footage,
      trialAvailable: entitlement.trialAvailable,
      subscription: subscription
        ? {
            interval: subscription.interval,
            status: subscription.status,
            trialEndsAt: subscription.trialEndsAt,
            periodEnd: subscription.periodEnd,
            cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
          }
        : null,
    },
  };
}

/** A hosted checkout page for a plan. People who already pay change plan instead. */
export async function startCheckout(
  platform: Platform,
  principal: Principal,
  input: { readonly plan: PlanId; readonly interval: BillingInterval },
): Promise<{ readonly url: string }> {
  const config = requireBilling(platform);
  const product = productFor(config, input.plan, input.interval);
  const now = platform.now();
  const subscriptions = await platform.subscriptions.listForUser(principal.userId);
  const current = currentSubscription(subscriptions, now);
  const state = current ? planState(current, now) : "none";
  if (current && state !== "ended" && state !== "none") {
    const name = planById(current.plan).name;
    const reason: Record<Exclude<PlanState, "none" | "ended">, string> = {
      trialing: `You already have the ${name} plan. Switch plans on the plans page instead of buying another.`,
      active: `You already have the ${name} plan. Switch plans on the plans page instead of buying another.`,
      pending: "Your last checkout is still being confirmed. Try again in a few minutes.",
      payment_due: `Your last payment for the ${name} plan did not go through. Update your payment method under Manage billing instead of buying another plan.`,
      paused: `Your ${name} plan is paused. Resume it under Manage billing instead of buying another plan.`,
    };
    throw new InvookError("E_CONFLICT", reason[state]);
  }
  const known = subscriptions.find((record) => record.customerId);
  const profile = await platform.users.get(principal.userId);
  const given = principal.email ?? profile?.email ?? null;
  const email = given && given !== LOCAL_DEV_EMAIL ? given : null;
  const name = profile?.displayName ?? null;
  const customer: CheckoutCustomer | null = known
    ? { customerId: known.customerId }
    : email
      ? { email, name }
      : null;
  return config.provider.createCheckout({
    productId: product.productId,
    customer,
    metadata: {
      [USER_METADATA_KEY]: principal.userId,
      invook_plan: input.plan,
      invook_interval: input.interval,
    },
    returnUrl: `${platform.webOrigin}/plans?checkout=done`,
    // null keeps the product's own trial, so the provider's check for repeat
    // trials (same email or card) still runs; 0 refuses a second one outright.
    trialDays: trialUnused(subscriptions, now) ? null : 0,
  });
}

/** Moves a paying person to another plan or billing interval, prorated now. */
export async function changePlan(
  platform: Platform,
  system: Platform,
  principal: Principal,
  input: { readonly plan: PlanId; readonly interval: BillingInterval },
) {
  const config = requireBilling(platform);
  const product = productFor(config, input.plan, input.interval);
  const now = platform.now();
  const current = currentSubscription(
    await platform.subscriptions.listForUser(principal.userId),
    now,
  );
  const state = current ? planState(current, now) : "none";
  if (!current || (state !== "active" && state !== "trialing")) {
    throw new InvookError(
      "E_CONFLICT",
      state === "payment_due" || state === "paused"
        ? "Update your payment method or resume the plan under Manage billing first."
        : "There is no running plan to change. Choose a plan instead.",
    );
  }
  if (current.productId !== product.productId) {
    try {
      await config.provider.changePlan({
        subscriptionId: current.id,
        productId: product.productId,
      });
    } catch (error) {
      throw new InvookError(
        "E_CONFLICT",
        `The plan could not be changed: ${error instanceof Error ? error.message : "the payment provider refused it"}`,
      );
    }
    try {
      await syncSubscription(system, current.id);
    } catch (error) {
      // The change went through; the webhook brings the new plan in shortly.
      console.error(`Plan changed, but subscription ${current.id} could not be read back`, error);
    }
  }
  return billingSummary(platform, principal);
}

/** A link to the payment provider's portal, for invoices, the card on file and cancelling. */
export async function openBillingPortal(
  platform: Platform,
  principal: Principal,
): Promise<{ readonly url: string }> {
  const config = requireBilling(platform);
  const current = currentSubscription(
    await platform.subscriptions.listForUser(principal.userId),
    platform.now(),
  );
  if (!current) {
    throw new InvookError("E_NOT_FOUND", "There is no billing account yet. Choose a plan first.");
  }
  const url = await config.provider.portalUrl({
    customerId: current.customerId,
    returnUrl: `${platform.webOrigin}/plans`,
  });
  return { url };
}

/**
 * Reads a subscription from the payment provider and stores it. Webhooks and the
 * checkout return both call this, so the stored state is always the provider's
 * latest, whatever order events arrive in. Runs as the system actor.
 */
export async function syncSubscription(
  system: Platform,
  subscriptionId: string,
): Promise<SubscriptionRecord | null> {
  const config = system.billing;
  if (!config) {
    return null;
  }
  const remote = await config.provider.getSubscription(subscriptionId);
  if (!remote) {
    return null;
  }
  const existing = await system.subscriptions.get(remote.id);
  const known = config.products.find((item) => item.productId === remote.productId);
  // Moved to a product this server does not sell (in the dashboard, say): keep
  // the last plan known, but follow its status and dates, or a cancellation
  // would never reach Invook.
  const product: BillingProduct | null =
    known ??
    (existing
      ? { productId: remote.productId, plan: existing.plan, interval: existing.interval }
      : null);
  if (!product) {
    // Another product of the same business, not an Invook plan.
    return null;
  }
  const userId = remote.metadata[USER_METADATA_KEY] || existing?.userId;
  if (!userId) {
    return null;
  }
  const record = subscriptionRecord(remote, product, userId, system.now(), existing);
  await system.subscriptions.upsert(record);
  return record;
}

export function subscriptionRecord(
  remote: ProviderSubscription,
  product: BillingProduct,
  userId: string,
  now: string,
  existing: SubscriptionRecord | null = null,
): SubscriptionRecord {
  const createdAt = normalTime(remote.createdAt) ?? now;
  const periodStart = normalTime(remote.periodStart) ?? createdAt;
  const periodEnd = normalTime(remote.periodEnd) ?? createdAt;
  return {
    id: remote.id,
    userId,
    customerId: remote.customerId,
    productId: remote.productId,
    plan: product.plan,
    interval: product.interval,
    status: remote.status,
    trialEndsAt: trialEnd(remote.trialDays, createdAt, periodStart, periodEnd, existing),
    periodStart,
    periodEnd,
    cancelAtPeriodEnd: remote.cancelAtPeriodEnd,
    createdAt,
    updatedAt: now,
  };
}

/**
 * When the trial ends. While the first period has not been paid, the provider's
 * next billing date is the trial's end, and it moves when support extends a
 * trial. The latest end seen is kept, so the end stays put once the trial is paid.
 */
function trialEnd(
  trialDays: number,
  createdAt: string,
  periodStart: string,
  periodEnd: string,
  existing: SubscriptionRecord | null,
): string | null {
  if (trialDays <= 0) {
    return null;
  }
  const nominal = iso(Date.parse(createdAt) + trialDays * DAY_MS);
  const inTrial = periodStart < nominal;
  const seen = inTrial && periodEnd > nominal ? periodEnd : nominal;
  return existing?.trialEndsAt && existing.trialEndsAt > seen ? existing.trialEndsAt : seen;
}

/** Provider times come in several ISO shapes; stored times are all `toISOString()`, so they sort as text. */
function normalTime(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? iso(parsed) : null;
}
