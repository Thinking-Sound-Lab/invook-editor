// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createDodoBilling, createDodoClient, dodoEnvironment } from "@invook/billing-dodo";
import type { BillingConfig, BillingProduct } from "@invook/core";
import { billingIntervals, planIds } from "@invook/schema";

/** The environment variable that holds a plan's Dodo product id, e.g. DODO_PRODUCT_PRO_MONTHLY. */
export function productVariable(plan: string, interval: string): string {
  return `DODO_PRODUCT_${plan.toUpperCase()}_${interval === "year" ? "YEARLY" : "MONTHLY"}`;
}

/**
 * Paid plans through Dodo Payments (ADR 0049), when the environment names an API
 * key, a webhook key and a monthly product for every plan. Yearly products are
 * optional. Otherwise null: the server sells nothing and limits nothing, which is
 * what a self-hosted server wants.
 */
export function billingFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  warn: (message: string) => void = (message) => console.warn(message),
): BillingConfig | null {
  const apiKey = env.DODO_PAYMENTS_API_KEY?.trim();
  const webhookKey = env.DODO_PAYMENTS_WEBHOOK_KEY?.trim();
  const products: BillingProduct[] = [];
  for (const plan of planIds) {
    for (const interval of billingIntervals) {
      const productId = env[productVariable(plan, interval)]?.trim();
      if (productId) {
        products.push({ productId, plan, interval });
      }
    }
  }
  if (!apiKey && !webhookKey && products.length === 0) {
    return null;
  }
  const missing = [
    ...(apiKey ? [] : ["DODO_PAYMENTS_API_KEY"]),
    ...(webhookKey ? [] : ["DODO_PAYMENTS_WEBHOOK_KEY"]),
    ...planIds
      .filter((plan) => !products.some((item) => item.plan === plan && item.interval === "month"))
      .map((plan) => productVariable(plan, "month")),
  ];
  if (missing.length > 0 || !apiKey || !webhookKey) {
    warn(`Paid plans are off: set ${missing.join(", ")}. Until then nothing is limited.`);
    return null;
  }
  const client = createDodoClient({
    apiKey,
    webhookKey,
    environment: dodoEnvironment(env.DODO_PAYMENTS_ENVIRONMENT),
  });
  return { provider: createDodoBilling(client), products };
}
