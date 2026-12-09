// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { BillingInterval, PlanId } from "@invook/schema";

/** A payment provider's subscription states (Dodo Payments' names). */
export type SubscriptionStatus =
  "pending" | "active" | "on_hold" | "paused" | "cancelled" | "failed" | "expired" | "past_due";

/** One person's subscription, as last read from the payment provider. Times are ISO strings. */
export interface SubscriptionRecord {
  /** The provider's subscription id. */
  readonly id: string;
  readonly userId: string;
  readonly customerId: string;
  readonly productId: string;
  readonly plan: PlanId;
  readonly interval: BillingInterval;
  readonly status: SubscriptionStatus;
  /** When the free trial ends, or null for a subscription without one. */
  readonly trialEndsAt: string | null;
  /** Start of the billing period that is running. */
  readonly periodStart: string;
  /** The next billing date, which ends the period. */
  readonly periodEnd: string;
  readonly cancelAtPeriodEnd: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SubscriptionRepo {
  upsert(record: SubscriptionRecord): Promise<void>;
  get(id: string): Promise<SubscriptionRecord | null>;
  listForUser(userId: string): Promise<readonly SubscriptionRecord[]>;
}

/** The length of one uploaded take, counted against its owner's plan. */
export interface FootageRecord {
  readonly assetId: string;
  readonly userId: string;
  readonly seconds: number;
  readonly createdAt: string;
}

export interface FootageRepo {
  /** Counts an upload once. Recording the same asset again changes nothing. */
  record(entry: FootageRecord): Promise<void>;
  /** Whether this asset's length is already counted. */
  has(assetId: string): Promise<boolean>;
  /** Seconds of footage the person uploaded at or after `since`. */
  totalSince(userId: string, since: string): Promise<number>;
}

/** A subscription as the payment provider reports it. */
export interface ProviderSubscription {
  readonly id: string;
  readonly customerId: string;
  readonly productId: string;
  readonly status: SubscriptionStatus;
  readonly createdAt: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly cancelAtPeriodEnd: boolean;
  readonly trialDays: number;
  readonly metadata: Readonly<Record<string, string>>;
}

export type CheckoutCustomer =
  { readonly customerId: string } | { readonly email: string; readonly name: string | null };

/** A payment provider: hosted checkout, the customer's billing portal, and signed webhooks. */
export interface BillingProvider {
  /** A hosted checkout page for one subscription product. */
  createCheckout(input: {
    readonly productId: string;
    /** Null lets the checkout page ask for the email. */
    readonly customer: CheckoutCustomer | null;
    /** Stored on the subscription, so webhooks can name the person. */
    readonly metadata: Readonly<Record<string, string>>;
    readonly returnUrl: string;
    /**
     * Free days before the first charge: 0 for none, or null for the product's own
     * trial, which lets the provider refuse a second trial to the same email or card.
     */
    readonly trialDays: number | null;
  }): Promise<{ readonly url: string }>;
  /** A short-lived link to the customer's portal: invoices, payment method, cancellation. */
  portalUrl(input: { readonly customerId: string; readonly returnUrl: string }): Promise<string>;
  /** Moves a subscription to another product, charging or crediting the difference now. */
  changePlan(input: { readonly subscriptionId: string; readonly productId: string }): Promise<void>;
  getSubscription(id: string): Promise<ProviderSubscription | null>;
  /**
   * Checks a webhook's signature and says which subscription it is about, if any.
   * Throws when the signature does not verify.
   */
  readWebhook(
    body: string,
    headers: Readonly<Record<string, string>>,
  ): { readonly type: string; readonly subscriptionId: string | null };
}
