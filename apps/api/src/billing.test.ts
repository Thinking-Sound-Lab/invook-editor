// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { BillingConfig } from "@invook/core";
import type { BillingProvider, ProviderSubscription } from "@invook/ports";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { silentLogger } from "./log.js";
import { billingFromEnv } from "./billing-config.js";
import { createLocalPlatform } from "./local.js";

const origin = "http://127.0.0.1:3000";

class FakeDodo implements BillingProvider {
  readonly remote = new Map<string, ProviderSubscription>();
  readonly checkouts: Parameters<BillingProvider["createCheckout"]>[0][] = [];

  async createCheckout(input: Parameters<BillingProvider["createCheckout"]>[0]) {
    this.checkouts.push(input);
    return { url: "https://test.checkout.dodopayments.com/cks_1" };
  }
  async portalUrl(input: { readonly customerId: string }) {
    return `https://portal.example/${input.customerId}`;
  }
  async changePlan(input: { readonly subscriptionId: string; readonly productId: string }) {
    const current = this.remote.get(input.subscriptionId);
    if (current) {
      this.remote.set(input.subscriptionId, { ...current, productId: input.productId });
    }
  }
  async getSubscription(id: string) {
    return this.remote.get(id) ?? null;
  }
  readWebhook(body: string, headers: Readonly<Record<string, string>>) {
    if (headers["webhook-signature"] !== "v1,good") {
      throw new Error("bad signature");
    }
    const event = JSON.parse(body) as { type: string; data: { subscription_id?: string } };
    return { type: event.type, subscriptionId: event.data.subscription_id ?? null };
  }
}

function paidApp() {
  const dodo = new FakeDodo();
  const billing: BillingConfig = {
    provider: dodo,
    products: [
      { productId: "pdt_creator", plan: "creator", interval: "month" },
      { productId: "pdt_pro", plan: "pro", interval: "month" },
      { productId: "pdt_studio", plan: "studio", interval: "month" },
    ],
  };
  const platform = createLocalPlatform({ origin, uploadSecret: "test-upload-secret", billing });
  const app = createApp({
    logger: silentLogger,
    platform,
    dev: true,
    origin,
    uploadSecret: "test-upload-secret",
    speech: null,
    story: null,
  });
  return { app, dodo, platform };
}

async function signIn(app: ReturnType<typeof createApp>) {
  const response = await app.request("/v1/dev/keys", {
    method: "POST",
    body: JSON.stringify({ email: "maya@example.com", displayName: "Maya" }),
  });
  const body = (await response.json()) as { token: string; userId: string };
  return {
    userId: body.userId,
    headers: { authorization: `Bearer ${body.token}`, "content-type": "application/json" },
  };
}

function remoteSubscription(userId: string, productId: string): ProviderSubscription {
  const now = Date.now();
  return {
    id: "sub_1",
    customerId: "cus_1",
    productId,
    status: "active",
    createdAt: new Date(now - 60_000).toISOString(),
    periodStart: new Date(now - 60_000).toISOString(),
    periodEnd: new Date(now + 30 * 86_400_000).toISOString(),
    cancelAtPeriodEnd: false,
    trialDays: 0,
    metadata: { invook_user_id: userId },
  };
}

describe("paid plans over the API", () => {
  it("sells nothing and limits nothing without billing", async () => {
    const app = createApp({
      logger: silentLogger,
      dev: true,
      origin,
      billing: null,
      speech: null,
      story: null,
    });
    const { headers } = await signIn(app);
    const summary = await app.request("/v1/billing", { headers });
    expect(await summary.json()).toEqual({ enabled: false });
    expect((await app.request("/v1/keys", { method: "POST", headers, body: "{}" })).status).toBe(
      200,
    );
  });

  it("refuses uploads and agents until a webhook says the plan is active", async () => {
    const { app, dodo } = paidApp();
    const { headers, userId } = await signIn(app);
    const project = (await (
      await app.request("/v1/projects", {
        method: "POST",
        headers,
        body: JSON.stringify({ name: "Launch" }),
      })
    ).json()) as { projectId: string };
    const upload = () =>
      app.request(`/v1/projects/${project.projectId}/uploads`, {
        method: "POST",
        headers,
        body: JSON.stringify({ filename: "take.mov", sizeBytes: 1000, contentType: "video/mp4" }),
      });

    const refused = await upload();
    expect(refused.status).toBe(402);
    expect(((await refused.json()) as { error: { message: string } }).error.message).toContain(
      "http://127.0.0.1:5173/plans",
    );
    expect((await app.request("/v1/keys", { method: "POST", headers, body: "{}" })).status).toBe(
      402,
    );

    const checkout = await app.request("/v1/billing/checkout", {
      method: "POST",
      headers,
      body: JSON.stringify({ plan: "creator", interval: "month" }),
    });
    expect(await checkout.json()).toEqual({ url: "https://test.checkout.dodopayments.com/cks_1" });
    expect(dodo.checkouts[0]).toMatchObject({ productId: "pdt_creator", trialDays: null });

    dodo.remote.set("sub_1", remoteSubscription(userId, "pdt_creator"));
    const event = JSON.stringify({
      type: "subscription.active",
      data: { subscription_id: "sub_1" },
    });
    const forged = await app.request("/v1/billing/webhook", {
      method: "POST",
      headers: { "webhook-signature": "v1,bad" },
      body: event,
    });
    expect(forged.status).toBe(401);
    const delivered = await app.request("/v1/billing/webhook", {
      method: "POST",
      headers: { "webhook-id": "msg_1", "webhook-signature": "v1,good" },
      body: event,
    });
    expect(delivered.status).toBe(200);

    const summary = (await (await app.request("/v1/billing", { headers })).json()) as {
      current: { plan: string; state: string; footage: { limitSeconds: number } };
    };
    expect(summary.current).toMatchObject({
      plan: "creator",
      state: "active",
      footage: { limitSeconds: 36_000 },
    });
    expect((await upload()).status).toBe(200);

    // Creator has no agents and no 4K; moving to Pro brings both.
    expect((await app.request("/v1/keys", { method: "POST", headers, body: "{}" })).status).toBe(
      402,
    );
    const render = await app.request(`/v1/projects/${project.projectId}/edit/render`, {
      method: "POST",
      headers,
      body: JSON.stringify({ size: "source" }),
    });
    // Creator's original size is capped at 1080p rather than refused.
    expect(render.status).not.toBe(402);
    const again = await app.request("/v1/billing/checkout", {
      method: "POST",
      headers,
      body: JSON.stringify({ plan: "pro" }),
    });
    expect(again.status).toBe(409);
    const changed = await app.request("/v1/billing/change", {
      method: "POST",
      headers,
      body: JSON.stringify({ plan: "pro", interval: "month" }),
    });
    expect(((await changed.json()) as { current: { plan: string } }).current.plan).toBe("pro");
    expect((await app.request("/v1/keys", { method: "POST", headers, body: "{}" })).status).toBe(
      200,
    );
    const portal = await app.request("/v1/billing/portal", { method: "POST", headers });
    expect(await portal.json()).toEqual({ url: "https://portal.example/cus_1" });

    // An API key from the Connect page can edit while the plan has agents, but
    // never touch billing.
    const key = (await (
      await app.request("/v1/keys", { method: "POST", headers, body: "{}" })
    ).json()) as { token: string };
    const agent = { authorization: `Bearer ${key.token}`, "content-type": "application/json" };
    expect((await app.request("/v1/whoami", { headers: agent })).status).toBe(200);
    const spend = await app.request("/v1/billing/change", {
      method: "POST",
      headers: agent,
      body: JSON.stringify({ plan: "studio", interval: "month" }),
    });
    expect(spend.status).toBe(403);
    expect((await app.request("/v1/billing", { headers: agent })).status).toBe(403);

    // Back on Creator, the same key stops working on every route.
    await app.request("/v1/billing/change", {
      method: "POST",
      headers,
      body: JSON.stringify({ plan: "creator", interval: "month" }),
    });
    const blocked = await app.request("/v1/whoami", { headers: agent });
    expect(blocked.status).toBe(402);
    expect(
      (
        await app.request(`/v1/projects/${project.projectId}/edit/get_timeline`, {
          method: "POST",
          headers: agent,
          body: "{}",
        })
      ).status,
    ).toBe(402);
    // The web app's own sign-in is not an agent.
    expect((await app.request("/v1/whoami", { headers })).status).toBe(200);
  });

  it("refuses an upload URL once the upload is finished", async () => {
    const { app, platform } = paidApp();
    const { headers, userId } = await signIn(app);
    await platform.subscriptions.upsert({
      id: "sub_1",
      userId,
      customerId: "cus_1",
      productId: "pdt_creator",
      plan: "creator",
      interval: "month",
      status: "active",
      trialEndsAt: null,
      periodStart: new Date(Date.now() - 60_000).toISOString(),
      periodEnd: new Date(Date.now() + 86_400_000).toISOString(),
      cancelAtPeriodEnd: false,
      createdAt: new Date(Date.now() - 60_000).toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const project = (await (
      await app.request("/v1/projects", {
        method: "POST",
        headers,
        body: JSON.stringify({ name: "Launch" }),
      })
    ).json()) as { projectId: string };
    const created = (await (
      await app.request(`/v1/projects/${project.projectId}/uploads`, {
        method: "POST",
        headers,
        body: JSON.stringify({ filename: "take.mp4", sizeBytes: 4, contentType: "video/mp4" }),
      })
    ).json()) as { assetId: string; uploadUrl: string };
    const url = new URL(created.uploadUrl);
    const put = () =>
      app.request(`${url.pathname}${url.search}`, {
        method: "PUT",
        headers: { "content-type": "video/mp4" },
        body: new Uint8Array([1, 2, 3, 4]),
      });
    expect((await put()).status).toBe(200);
    await platform.assets.update(created.assetId, {
      status: "ready",
      updatedAt: new Date().toISOString(),
    });
    expect((await put()).status).toBe(409);
  });

  it("reads the subscription on the checkout return, for its owner", async () => {
    const { app, dodo } = paidApp();
    const maya = await signIn(app);
    const other = await signIn(app);
    dodo.remote.set("sub_1", remoteSubscription(maya.userId, "pdt_studio"));
    const theirs = await app.request("/v1/billing/sync", {
      method: "POST",
      headers: other.headers,
      body: JSON.stringify({ subscriptionId: "sub_1" }),
    });
    expect(((await theirs.json()) as { current: { plan: string | null } }).current.plan).toBeNull();
    const mine = await app.request("/v1/billing/sync", {
      method: "POST",
      headers: maya.headers,
      body: JSON.stringify({ subscriptionId: "sub_1" }),
    });
    expect(((await mine.json()) as { current: { plan: string } }).current.plan).toBe("studio");
  });
});

describe("billingFromEnv", () => {
  it("is off without keys, and warns when they are half set", () => {
    const warnings: string[] = [];
    expect(billingFromEnv({}, (message) => warnings.push(message))).toBeNull();
    expect(warnings).toEqual([]);
    expect(
      billingFromEnv(
        { DODO_PAYMENTS_API_KEY: "key", DODO_PRODUCT_PRO_MONTHLY: "pdt_pro" },
        (message) => warnings.push(message),
      ),
    ).toBeNull();
    expect(warnings[0]).toContain("DODO_PAYMENTS_WEBHOOK_KEY");
    expect(warnings[0]).toContain("DODO_PRODUCT_CREATOR_MONTHLY");
  });

  it("sells the monthly products, and the yearly ones that are set", () => {
    const config = billingFromEnv({
      DODO_PAYMENTS_API_KEY: "key",
      DODO_PAYMENTS_WEBHOOK_KEY: "whsec_c2VjcmV0",
      DODO_PRODUCT_CREATOR_MONTHLY: "pdt_c",
      DODO_PRODUCT_PRO_MONTHLY: "pdt_p",
      DODO_PRODUCT_STUDIO_MONTHLY: "pdt_s",
      DODO_PRODUCT_PRO_YEARLY: "pdt_py",
    });
    expect(config?.products).toEqual([
      { productId: "pdt_c", plan: "creator", interval: "month" },
      { productId: "pdt_p", plan: "pro", interval: "month" },
      { productId: "pdt_py", plan: "pro", interval: "year" },
      { productId: "pdt_s", plan: "studio", interval: "month" },
    ]);
  });
});
