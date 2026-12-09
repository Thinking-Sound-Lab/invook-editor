// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { BillingProvider, ProviderSubscription, SubscriptionStatus } from "@invook/ports";
import { packageId as portsPackageId } from "@invook/ports";
import DodoPayments, {
  BadRequestError,
  NotFoundError,
  UnprocessableEntityError,
} from "dodopayments";

export const packageId = "@invook/billing-dodo" as const;
export const adapterId = "billing-dodo" as const;
export const dependsOn = [portsPackageId] as const;

export type DodoEnvironment = "test_mode" | "live_mode";

export interface DodoOptions {
  readonly apiKey: string;
  /** The webhook endpoint's signing secret (whsec_…). */
  readonly webhookKey: string;
  readonly environment: DodoEnvironment;
}

/** Anything but "live_mode" is test mode, so a typo never charges real cards. */
export function dodoEnvironment(value: string | undefined): DodoEnvironment {
  return value === "live_mode" ? "live_mode" : "test_mode";
}

const statuses: ReadonlySet<string> = new Set<SubscriptionStatus>([
  "pending",
  "active",
  "on_hold",
  "paused",
  "cancelled",
  "failed",
  "expired",
  "past_due",
]);

/** The Dodo client calls the adapter needs. A narrow seam, so tests can stand in for Dodo. */
export interface DodoClient {
  readonly checkoutSessions: Pick<DodoPayments["checkoutSessions"], "create">;
  readonly customers: {
    readonly customerPortal: Pick<DodoPayments["customers"]["customerPortal"], "create">;
  };
  readonly subscriptions: Pick<DodoPayments["subscriptions"], "retrieve" | "changePlan">;
  readonly webhooks: Pick<DodoPayments["webhooks"], "unwrap">;
}

export function createDodoClient(options: DodoOptions): DodoClient {
  return new DodoPayments({
    bearerToken: options.apiKey,
    webhookKey: options.webhookKey,
    environment: options.environment,
  });
}

export function createDodoBilling(client: DodoClient): BillingProvider {
  return {
    async createCheckout(input) {
      const session = await client.checkoutSessions.create({
        product_cart: [{ product_id: input.productId, quantity: 1 }],
        ...(input.customer
          ? {
              customer:
                "customerId" in input.customer
                  ? { customer_id: input.customer.customerId }
                  : {
                      email: input.customer.email,
                      ...(input.customer.name ? { name: input.customer.name } : {}),
                    },
            }
          : {}),
        // Without a length the product's trial applies, and with it Dodo's check for
        // repeat trials by email and card. An explicit 0 refuses a trial.
        ...(input.trialDays === null
          ? {}
          : { subscription_data: { trial_period_days: input.trialDays } }),
        metadata: { ...input.metadata },
        return_url: input.returnUrl,
      });
      if (!session.checkout_url) {
        throw new Error("Dodo Payments did not return a checkout page");
      }
      return { url: session.checkout_url };
    },

    async portalUrl(input) {
      const portal = await client.customers.customerPortal.create(input.customerId, {
        return_url: input.returnUrl,
      });
      return portal.link;
    },

    async changePlan(input) {
      await client.subscriptions.changePlan(input.subscriptionId, {
        product_id: input.productId,
        quantity: 1,
        proration_billing_mode: "prorated_immediately",
        on_payment_failure: "prevent_change",
      });
    },

    async getSubscription(id) {
      try {
        const subscription = await client.subscriptions.retrieve(id);
        return providerSubscription(subscription);
      } catch (error) {
        // A malformed or unknown id (from a checkout return URL, say) is no subscription.
        if (
          error instanceof NotFoundError ||
          error instanceof BadRequestError ||
          error instanceof UnprocessableEntityError
        ) {
          return null;
        }
        throw error;
      }
    },

    readWebhook(body, headers) {
      const event = client.webhooks.unwrap(body, {
        headers: {
          "webhook-id": headers["webhook-id"] ?? "",
          "webhook-signature": headers["webhook-signature"] ?? "",
          "webhook-timestamp": headers["webhook-timestamp"] ?? "",
        },
      });
      const data = event.data as { readonly subscription_id?: unknown };
      return {
        type: event.type,
        subscriptionId:
          typeof data.subscription_id === "string" && data.subscription_id.length > 0
            ? data.subscription_id
            : null,
      };
    },
  };
}

type DodoSubscription = Awaited<ReturnType<DodoPayments["subscriptions"]["retrieve"]>>;

export function providerSubscription(subscription: DodoSubscription): ProviderSubscription {
  const metadata: Record<string, string> = {};
  for (const [key, value] of Object.entries(subscription.metadata ?? {})) {
    if (typeof value === "string") {
      metadata[key] = value;
    }
  }
  return {
    id: subscription.subscription_id,
    customerId: subscription.customer.customer_id,
    productId: subscription.product_id,
    status: statuses.has(subscription.status)
      ? (subscription.status as SubscriptionStatus)
      : "pending",
    createdAt: subscription.created_at,
    periodStart: subscription.previous_billing_date,
    periodEnd: subscription.next_billing_date,
    cancelAtPeriodEnd: subscription.cancel_at_next_billing_date,
    trialDays: subscription.trial_period_days ?? 0,
    metadata,
  };
}
