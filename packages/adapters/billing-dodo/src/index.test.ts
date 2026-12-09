// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHmac, randomBytes } from "node:crypto";
import { BadRequestError, NotFoundError } from "dodopayments";
import { describe, expect, it } from "vitest";
import {
  adapterId,
  createDodoBilling,
  createDodoClient,
  dependsOn,
  dodoEnvironment,
  packageId,
  providerSubscription,
  type DodoClient,
} from "./index.js";

const secretBytes = randomBytes(24);
const webhookKey = `whsec_${secretBytes.toString("base64")}`;

/** Signs a body the way Standard Webhooks (and so Dodo Payments) does. */
function signed(body: string, id = "msg_1", at = Math.floor(Date.now() / 1000)) {
  const signature = createHmac("sha256", secretBytes)
    .update(`${id}.${at}.${body}`)
    .digest("base64");
  return {
    "webhook-id": id,
    "webhook-timestamp": String(at),
    "webhook-signature": `v1,${signature}`,
  };
}

const subscriptionPayload = {
  subscription_id: "sub_1",
  customer: { customer_id: "cus_1", email: "maya@example.com", name: "Maya" },
  product_id: "pdt_pro_month",
  status: "active",
  created_at: "2026-12-14T08:00:00.123456Z",
  previous_billing_date: "2026-12-14T08:00:00Z",
  next_billing_date: "2026-12-17T08:00:00Z",
  cancel_at_next_billing_date: false,
  trial_period_days: 3,
  metadata: { invook_user_id: "user_1" },
};

describe("@invook/billing-dodo", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/billing-dodo");
    expect(adapterId).toBe("billing-dodo");
    expect([...dependsOn]).toEqual(["@invook/ports"]);
  });

  it("only goes live when told exactly", () => {
    expect(dodoEnvironment("live_mode")).toBe("live_mode");
    expect(dodoEnvironment("live")).toBe("test_mode");
    expect(dodoEnvironment(undefined)).toBe("test_mode");
  });

  it("verifies webhook signatures with the Dodo SDK", () => {
    const billing = createDodoBilling(
      createDodoClient({ apiKey: "test-key", webhookKey, environment: "test_mode" }),
    );
    const body = JSON.stringify({
      business_id: "bus_1",
      type: "subscription.active",
      timestamp: "2026-12-14T08:00:01Z",
      data: { payload_type: "Subscription", ...subscriptionPayload },
    });
    expect(billing.readWebhook(body, signed(body))).toEqual({
      type: "subscription.active",
      subscriptionId: "sub_1",
    });
    expect(() => billing.readWebhook(`${body} `, signed(body))).toThrow();
    expect(() =>
      billing.readWebhook(body, { ...signed(body), "webhook-signature": "v1,AAAA" }),
    ).toThrow();

    const refund = JSON.stringify({
      business_id: "bus_1",
      type: "refund.succeeded",
      timestamp: "2026-12-14T08:00:01Z",
      data: { payload_type: "Refund", refund_id: "ref_1" },
    });
    expect(billing.readWebhook(refund, signed(refund, "msg_2"))).toEqual({
      type: "refund.succeeded",
      subscriptionId: null,
    });
  });

  it("asks Dodo for a checkout with the trial, metadata and customer", async () => {
    const calls: unknown[] = [];
    const client = {
      checkoutSessions: {
        create: async (params: unknown) => {
          calls.push(params);
          return { session_id: "cks_1", checkout_url: "https://checkout.example/cks_1" };
        },
      },
    } as unknown as DodoClient;
    const billing = createDodoBilling(client);
    const result = await billing.createCheckout({
      productId: "pdt_pro_month",
      customer: { email: "maya@example.com", name: null },
      metadata: { invook_user_id: "user_1" },
      returnUrl: "http://127.0.0.1:5174/plans?checkout=done",
      trialDays: null,
    });
    expect(result.url).toBe("https://checkout.example/cks_1");
    // No trial length: the product's trial applies, with Dodo's repeat-trial check.
    expect(calls[0]).toEqual({
      product_cart: [{ product_id: "pdt_pro_month", quantity: 1 }],
      customer: { email: "maya@example.com" },
      metadata: { invook_user_id: "user_1" },
      return_url: "http://127.0.0.1:5174/plans?checkout=done",
    });
    await billing.createCheckout({
      productId: "pdt_pro_month",
      customer: { customerId: "cus_1" },
      metadata: {},
      returnUrl: "http://127.0.0.1:5174/plans",
      trialDays: 0,
    });
    expect(calls[1]).toMatchObject({
      customer: { customer_id: "cus_1" },
      subscription_data: { trial_period_days: 0 },
    });
  });

  it("treats an unknown or malformed subscription id as none", async () => {
    const failing = (error: Error) =>
      createDodoBilling({
        subscriptions: {
          retrieve: async () => {
            throw error;
          },
        },
      } as unknown as DodoClient);
    const headers = new Headers();
    await expect(
      failing(new NotFoundError(404, {}, "missing", headers)).getSubscription("sub_x"),
    ).resolves.toBeNull();
    await expect(
      failing(new BadRequestError(400, {}, "bad id", headers)).getSubscription("garbage"),
    ).resolves.toBeNull();
    await expect(failing(new Error("network")).getSubscription("sub_1")).rejects.toThrow("network");
  });

  it("reads a Dodo subscription", () => {
    const read = providerSubscription(
      subscriptionPayload as unknown as Parameters<typeof providerSubscription>[0],
    );
    expect(read).toEqual({
      id: "sub_1",
      customerId: "cus_1",
      productId: "pdt_pro_month",
      status: "active",
      createdAt: "2026-12-14T08:00:00.123456Z",
      periodStart: "2026-12-14T08:00:00Z",
      periodEnd: "2026-12-17T08:00:00Z",
      cancelAtPeriodEnd: false,
      trialDays: 3,
      metadata: { invook_user_id: "user_1" },
    });
  });
});
