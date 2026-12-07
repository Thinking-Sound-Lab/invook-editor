// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { PLANS, TRIAL_DAYS } from "../packages/schema/src/plans.ts";
import { describe, expect, it } from "vitest";
import {
  PRODUCTS,
  TRIAL_DAYS as SCRIPT_TRIAL_DAYS,
  envName,
  productBody,
} from "./dodo-products.mjs";

describe("dodo-products", () => {
  it("sells the plans at the prices the app shows", () => {
    expect(
      PRODUCTS.map((product) => ({
        plan: product.plan,
        month: product.month,
        year: product.year,
        hours: product.hours,
      })),
    ).toEqual(
      PLANS.map((plan) => ({
        plan: plan.id,
        month: plan.priceUsd.month,
        year: plan.priceUsd.year,
        hours: plan.footageHours,
      })),
    );
    expect(SCRIPT_TRIAL_DAYS).toBe(TRIAL_DAYS);
  });

  it("makes renewing USD products with the trial", () => {
    const body = productBody(PRODUCTS[1], "year");
    expect(body.metadata).toEqual({ invook_plan: "pro", invook_interval: "year" });
    expect(body.price).toMatchObject({
      type: "recurring_price",
      currency: "USD",
      price: 39_600,
      payment_frequency_interval: "Year",
      subscription_period_count: 20,
      trial_period_days: 3,
    });
    expect(envName("pro", "year")).toBe("DODO_PRODUCT_PRO_YEARLY");
    expect(envName("creator", "month")).toBe("DODO_PRODUCT_CREATOR_MONTHLY");
  });
});
