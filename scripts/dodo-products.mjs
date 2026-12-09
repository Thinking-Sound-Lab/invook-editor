#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Creates Invook's plans as Dodo Payments subscription products (ADR 0050) and
 * prints the DODO_PRODUCT_* lines for .env. Products it made before are found by
 * their metadata and reused, so it is safe to run again.
 *
 *   DODO_PAYMENTS_API_KEY=… node scripts/dodo-products.mjs            # test mode
 *   DODO_PAYMENTS_API_KEY=… DODO_PAYMENTS_ENVIRONMENT=live_mode node scripts/dodo-products.mjs
 *
 * Prices come from packages/schema/src/plans.ts. To change a price later, edit
 * the product in the Dodo dashboard and that file together.
 */

import { createRequire } from "node:module";

const require = createRequire(
  new URL("../packages/adapters/billing-dodo/package.json", import.meta.url),
);
const { default: DodoPayments } = require("dodopayments");

// Mirrors PLANS and TRIAL_DAYS in packages/schema/src/plans.ts; a test keeps them equal.
export const PRODUCTS = [
  { plan: "creator", name: "Creator", month: 29, year: 228, hours: 10 },
  { plan: "pro", name: "Pro", month: 49, year: 396, hours: 30 },
  { plan: "studio", name: "Studio", month: 99, year: 792, hours: 100 },
];
export const TRIAL_DAYS = 3;

/** The Dodo product body for one plan and billing interval. */
export function productBody(product, interval) {
  const yearly = interval === "year";
  return {
    name: `Invook ${product.name}${yearly ? " (yearly)" : ""}`,
    description: `${product.hours} hours of footage a month. Billed ${yearly ? "yearly" : "monthly"}.`,
    tax_category: "saas",
    metadata: { invook_plan: product.plan, invook_interval: interval },
    price: {
      type: "recurring_price",
      currency: "USD",
      price: (yearly ? product.year : product.month) * 100,
      discount: 0,
      purchasing_power_parity: false,
      payment_frequency_count: 1,
      payment_frequency_interval: yearly ? "Year" : "Month",
      // Longer than one payment, so the subscription renews instead of expiring.
      subscription_period_count: 20,
      subscription_period_interval: "Year",
      trial_period_days: TRIAL_DAYS,
    },
  };
}

export function envName(plan, interval) {
  return `DODO_PRODUCT_${plan.toUpperCase()}_${interval === "year" ? "YEARLY" : "MONTHLY"}`;
}

async function main() {
  const apiKey = process.env.DODO_PAYMENTS_API_KEY;
  if (!apiKey) {
    console.error("Set DODO_PAYMENTS_API_KEY (Developer → API keys in the Dodo dashboard).");
    process.exit(1);
  }
  const environment =
    process.env.DODO_PAYMENTS_ENVIRONMENT === "live_mode" ? "live_mode" : "test_mode";
  const client = new DodoPayments({ bearerToken: apiKey, environment });

  const existing = new Map();
  for await (const product of client.products.list({ recurring: true })) {
    const plan = product.metadata?.invook_plan;
    const interval = product.metadata?.invook_interval;
    if (plan && interval) {
      existing.set(`${plan}:${interval}`, product.product_id);
    }
  }

  const lines = [];
  for (const product of PRODUCTS) {
    for (const interval of ["month", "year"]) {
      const key = `${product.plan}:${interval}`;
      let productId = existing.get(key);
      if (productId) {
        console.error(`kept    ${key} ${productId}`);
      } else {
        productId = (await client.products.create(productBody(product, interval))).product_id;
        console.error(`created ${key} ${productId}`);
      }
      lines.push(`${envName(product.plan, interval)}=${productId}`);
    }
  }
  console.error(`\nAdd these to .env (${environment}):\n`);
  console.log(`DODO_PAYMENTS_ENVIRONMENT=${environment}`);
  console.log(lines.join("\n"));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
