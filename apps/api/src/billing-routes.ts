// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Context, Hono } from "hono";
import {
  billingSummary,
  changePlan,
  InvookError,
  isFirstPartySession,
  openBillingPortal,
  startCheckout,
  syncSubscription,
  type Platform,
} from "@invook/core";
import type { Principal } from "@invook/ports";
import { isBillingInterval, isPlanId, type BillingInterval, type PlanId } from "@invook/schema";
/** Who a request runs as: the signed-in person, or the system for webhooks. */
type Actor = { readonly kind: "system" } | { readonly kind: "user"; readonly userId: string };

export interface BillingRouteDeps {
  readonly use: (actor: Actor) => Platform;
  readonly session: (header: string | undefined) => Promise<Principal | null>;
  readonly unauthorized: (context: Context) => Response;
  readonly fail: (context: Context, error: unknown) => Response;
}

/**
 * Paid plans (ADR 0049): what is on sale, checkout, plan changes, the billing
 * portal, and the payment provider's webhook. Register before the /v1/* fallback.
 */
export function billingRoutes(app: Hono, deps: BillingRouteDeps): void {
  const signedIn = async (
    context: Context,
    run: (principal: Principal) => Promise<unknown>,
  ): Promise<Response> => {
    const principal = await deps.session(context.req.header("authorization"));
    if (!principal) {
      return deps.unauthorized(context);
    }
    try {
      // Plans cost money: only the person in the web app may see or change them,
      // never an API key or a connected AI client (ADR 0049).
      if (!isFirstPartySession(principal)) {
        throw new InvookError(
          "E_FORBIDDEN",
          "Billing is only open to you in the Invook web app, not to API keys or AI clients",
        );
      }
      return context.json(await run(principal));
    } catch (error) {
      return deps.fail(context, error);
    }
  };

  app.get("/v1/billing", (context) =>
    signedIn(context, (principal) =>
      billingSummary(deps.use({ kind: "user", userId: principal.userId }), principal),
    ),
  );

  app.post("/v1/billing/checkout", (context) =>
    signedIn(context, async (principal) =>
      startCheckout(
        deps.use({ kind: "user", userId: principal.userId }),
        principal,
        choice(await readBody(context)),
      ),
    ),
  );

  app.post("/v1/billing/change", (context) =>
    signedIn(context, async (principal) =>
      changePlan(
        deps.use({ kind: "user", userId: principal.userId }),
        deps.use({ kind: "system" }),
        principal,
        choice(await readBody(context)),
      ),
    ),
  );

  app.post("/v1/billing/portal", (context) =>
    signedIn(context, (principal) =>
      openBillingPortal(deps.use({ kind: "user", userId: principal.userId }), principal),
    ),
  );

  // The checkout page sends people back with ?subscription_id=…; read it from the
  // provider now, so the plan shows at once even before the webhook arrives.
  app.post("/v1/billing/sync", (context) =>
    signedIn(context, async (principal) => {
      const body = await readBody(context);
      const subscriptionId =
        typeof body.subscriptionId === "string" ? body.subscriptionId.trim() : "";
      if (!subscriptionId) {
        throw new InvookError("E_VALIDATION", "Send the subscriptionId from the checkout return");
      }
      await syncSubscription(deps.use({ kind: "system" }), subscriptionId);
      return billingSummary(deps.use({ kind: "user", userId: principal.userId }), principal);
    }),
  );

  // Dodo Payments signs every delivery; the stored state is always re-read from
  // Dodo, so repeats and out-of-order events change nothing.
  app.post("/v1/billing/webhook", async (context) => {
    const system = deps.use({ kind: "system" });
    if (!system.billing) {
      return context.json({ error: { code: "E_NOT_FOUND", message: "Billing is off" } }, 404);
    }
    const body = await context.req.text();
    let event: { readonly type: string; readonly subscriptionId: string | null };
    try {
      event = system.billing.provider.readWebhook(body, context.req.header());
    } catch {
      return context.json(
        { error: { code: "E_UNAUTHORIZED", message: "The webhook signature is not valid" } },
        401,
      );
    }
    if (event.subscriptionId) {
      try {
        await syncSubscription(system, event.subscriptionId);
      } catch (error) {
        console.error(`Billing webhook ${event.type} could not be stored`, error);
        // Not 2xx, so Dodo delivers it again later.
        return context.json({ error: { code: "E_UNAVAILABLE", message: "Try again later" } }, 503);
      }
    }
    return context.json({ received: true });
  });
}

function choice(body: Record<string, unknown>): {
  readonly plan: PlanId;
  readonly interval: BillingInterval;
} {
  if (!isPlanId(body.plan)) {
    throw new InvookError("E_VALIDATION", "Choose a plan: creator, pro or studio");
  }
  const interval = body.interval ?? "month";
  if (!isBillingInterval(interval)) {
    throw new InvookError("E_VALIDATION", "Choose monthly or yearly billing: month or year");
  }
  return { plan: body.plan, interval };
}

async function readBody(context: Context): Promise<Record<string, unknown>> {
  const text = await context.req.text();
  if (!text) {
    return {};
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    throw new InvookError("E_VALIDATION", "The body is not JSON");
  }
}
