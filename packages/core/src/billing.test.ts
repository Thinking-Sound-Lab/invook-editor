// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type {
  BillingProvider,
  Principal,
  ProviderSubscription,
  SubscriptionRecord,
} from "@invook/ports";
import { permissions } from "@invook/schema";
import {
  createMemoryApiKeyRepo,
  createMemoryAssetRepo,
  createMemoryBlobStore,
  createMemoryFootageRepo,
  createMemoryGrantRepo,
  createMemoryPairingRepo,
  createMemoryProjectRepo,
  createMemorySubscriptionRepo,
  createMemoryUserRepo,
} from "@invook/testing";
import { describe, expect, it } from "vitest";
import {
  addMonths,
  billingSummary,
  changePlan,
  chargeFootage,
  createProject,
  createUpload,
  footageWindow,
  allowedExportSize,
  isAgentPrincipal,
  isFirstPartySession,
  readEntitlement,
  requireAgentAccess,
  requireAgents,
  startCheckout,
  syncSubscription,
  type BillingConfig,
  type Platform,
} from "./index.js";

const principal: Principal = {
  userId: "user_1",
  email: "maya@example.com",
  clientId: null,
  permissions: [...permissions],
  tokenKind: "supabase",
};

function subscription(patch: Partial<SubscriptionRecord> = {}): SubscriptionRecord {
  return {
    id: "sub_1",
    userId: "user_1",
    customerId: "cus_1",
    productId: "pdt_creator_month",
    plan: "creator",
    interval: "month",
    status: "active",
    trialEndsAt: null,
    periodStart: "2026-12-01T10:00:00.000Z",
    periodEnd: "2027-01-01T10:00:00.000Z",
    cancelAtPeriodEnd: false,
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...patch,
  };
}

class FakeProvider implements BillingProvider {
  readonly checkouts: Parameters<BillingProvider["createCheckout"]>[0][] = [];
  readonly changes: Parameters<BillingProvider["changePlan"]>[0][] = [];
  readonly remote = new Map<string, ProviderSubscription>();

  async createCheckout(input: Parameters<BillingProvider["createCheckout"]>[0]) {
    this.checkouts.push(input);
    return { url: "https://test.checkout.dodopayments.com/session/cks_1" };
  }
  async portalUrl(input: { readonly customerId: string }) {
    return `https://portal.example/${input.customerId}`;
  }
  async changePlan(input: Parameters<BillingProvider["changePlan"]>[0]) {
    this.changes.push(input);
    const current = this.remote.get(input.subscriptionId);
    if (current) {
      this.remote.set(input.subscriptionId, { ...current, productId: input.productId });
    }
  }
  failReads = false;
  async getSubscription(id: string) {
    if (this.failReads) {
      throw new Error("Dodo timed out");
    }
    return this.remote.get(id) ?? null;
  }
  readWebhook(): { readonly type: string; readonly subscriptionId: string | null } {
    throw new Error("not used");
  }
}

function billingConfig(provider: BillingProvider): BillingConfig {
  return {
    provider,
    products: [
      { productId: "pdt_creator_month", plan: "creator", interval: "month" },
      { productId: "pdt_creator_year", plan: "creator", interval: "year" },
      { productId: "pdt_pro_month", plan: "pro", interval: "month" },
      { productId: "pdt_studio_month", plan: "studio", interval: "month" },
    ],
  };
}

function platform(options: { billing?: BillingConfig | null; now?: string } = {}): Platform {
  let sequence = 0;
  return {
    projects: createMemoryProjectRepo(),
    assets: createMemoryAssetRepo(),
    grants: createMemoryGrantRepo(),
    apiKeys: createMemoryApiKeyRepo(),
    pairing: createMemoryPairingRepo(),
    users: createMemoryUserRepo(),
    subscriptions: createMemorySubscriptionRepo(),
    footage: createMemoryFootageRepo(),
    blobs: createMemoryBlobStore(),
    billing: options.billing === undefined ? billingConfig(new FakeProvider()) : options.billing,
    now: () => options.now ?? "2026-12-15T12:00:00.000Z",
    newId: (prefix) => {
      sequence += 1;
      return `${prefix}_${sequence}`;
    },
    appOrigin: "http://127.0.0.1:3000",
    webOrigin: "http://127.0.0.1:5174",
    async describeUpload() {
      return { uploadUrl: "http://127.0.0.1:3000/upload", expiresAt: "2026-12-15T13:00:00.000Z" };
    },
  };
}

const HOUR = 3600;

describe("footage windows", () => {
  it("adds months in UTC and keeps the day where the month has it", () => {
    expect(new Date(addMonths(Date.parse("2026-01-31T09:00:00.000Z"), 1)).toISOString()).toBe(
      "2026-02-28T09:00:00.000Z",
    );
    expect(new Date(addMonths(Date.parse("2026-12-15T09:00:00.000Z"), 2)).toISOString()).toBe(
      "2027-02-15T09:00:00.000Z",
    );
  });

  it("is the billing month for a monthly plan", () => {
    expect(footageWindow(subscription(), "2026-12-15T12:00:00.000Z")).toEqual({
      start: "2026-12-01T10:00:00.000Z",
      end: "2027-01-01T10:00:00.000Z",
    });
  });

  it("resets every month on a yearly plan", () => {
    const yearly = subscription({
      interval: "year",
      createdAt: "2026-03-10T00:00:00.000Z",
      periodStart: "2026-03-10T00:00:00.000Z",
      periodEnd: "2027-03-10T00:00:00.000Z",
    });
    expect(footageWindow(yearly, "2026-12-15T12:00:00.000Z")).toEqual({
      start: "2026-12-10T00:00:00.000Z",
      end: "2027-01-10T00:00:00.000Z",
    });
    expect(footageWindow(yearly, "2026-12-09T23:59:59.000Z").start).toBe(
      "2026-11-10T00:00:00.000Z",
    );
  });

  it("does not restart when a plan change restarts the billing period", () => {
    // Dodo's prorated change resets previous_billing_date to the day of the change.
    const changed = subscription({
      periodStart: "2026-12-14T09:00:00.000Z",
      periodEnd: "2027-01-14T09:00:00.000Z",
    });
    expect(footageWindow(changed, "2026-12-15T12:00:00.000Z").start).toBe(
      "2026-12-01T10:00:00.000Z",
    );
  });

  it("counts months from the end of the trial once it is paid", () => {
    const paid = subscription({
      createdAt: "2026-11-01T10:00:00.000Z",
      trialEndsAt: "2026-11-04T10:00:00.000Z",
    });
    expect(footageWindow(paid, "2026-12-15T12:00:00.000Z")).toEqual({
      start: "2026-12-04T10:00:00.000Z",
      end: "2027-01-04T10:00:00.000Z",
    });
  });

  it("is the whole trial while the trial runs", () => {
    const trial = subscription({
      createdAt: "2026-12-14T00:00:00.000Z",
      periodStart: "2026-12-14T00:00:00.000Z",
      periodEnd: "2026-12-17T00:00:00.000Z",
      trialEndsAt: "2026-12-17T00:00:00.000Z",
    });
    expect(footageWindow(trial, "2026-12-15T12:00:00.000Z")).toEqual({
      start: "2026-12-14T00:00:00.000Z",
      end: "2026-12-17T00:00:00.000Z",
    });
  });
});

describe("entitlements", () => {
  it("limits nothing on a server without billing", async () => {
    const free = platform({ billing: null });
    const entitlement = await readEntitlement(free, "user_1");
    expect(entitlement).toMatchObject({ billing: false, canUpload: true, agents: true });
    await expect(requireAgents(free, "user_1")).resolves.toBeUndefined();
    expect(await allowedExportSize(free, "user_1", "source")).toBe("source");
  });

  it("needs a plan to upload, and offers the trial once", async () => {
    const paid = platform();
    expect(await readEntitlement(paid, "user_1")).toMatchObject({
      state: "none",
      canUpload: false,
      trialAvailable: true,
    });
    await createProject(paid, principal, { name: "Launch" });
    const project = (await paid.projects.list({ ownerId: "user_1", limit: 1 })).projects[0];
    await expect(
      createUpload(paid, principal, {
        projectId: project?.id ?? "",
        filename: "take.mov",
        sizeBytes: 10,
        contentType: "video/quicktime",
      }),
    ).rejects.toMatchObject({
      code: "E_PAYMENT_REQUIRED",
      message: expect.stringContaining("3-day free trial") as unknown,
    });
    // Pictures and fonts are not footage.
    await expect(
      createUpload(paid, principal, {
        projectId: project?.id ?? "",
        filename: "logo.png",
        sizeBytes: 10,
        contentType: "image/png",
      }),
    ).resolves.toMatchObject({ assetId: expect.any(String) as unknown });
  });

  it("counts each take once and stops uploads when the hours are used", async () => {
    const paid = platform();
    await paid.subscriptions.upsert(subscription());
    await chargeFootage(paid, principal, { assetId: "ast_a", seconds: 9 * HOUR });
    await chargeFootage(paid, principal, { assetId: "ast_a", seconds: 9 * HOUR });
    // Last month's footage does not count.
    await paid.footage.record({
      assetId: "ast_old",
      userId: "user_1",
      seconds: 5 * HOUR,
      createdAt: "2026-11-20T00:00:00.000Z",
    });
    let entitlement = await readEntitlement(paid, "user_1");
    expect(entitlement.footage).toMatchObject({ usedSeconds: 9 * HOUR, limitSeconds: 10 * HOUR });
    expect(entitlement.canUpload).toBe(true);

    // A take that finishes with footage left is accepted whole.
    await chargeFootage(paid, principal, { assetId: "ast_b", seconds: 2 * HOUR });
    entitlement = await readEntitlement(paid, "user_1");
    expect(entitlement.footage?.usedSeconds).toBe(11 * HOUR);
    expect(entitlement.canUpload).toBe(false);
    await expect(
      chargeFootage(paid, principal, { assetId: "ast_c", seconds: 60 }),
    ).rejects.toMatchObject({
      code: "E_PAYMENT_REQUIRED",
      message: expect.stringContaining("all 10 h of footage on Creator this month") as unknown,
    });
  });

  it("gives a trial one hour of footage", async () => {
    const paid = platform();
    await paid.subscriptions.upsert(
      subscription({
        plan: "studio",
        productId: "pdt_studio_month",
        createdAt: "2026-12-14T00:00:00.000Z",
        periodStart: "2026-12-14T00:00:00.000Z",
        periodEnd: "2026-12-17T00:00:00.000Z",
        trialEndsAt: "2026-12-17T00:00:00.000Z",
      }),
    );
    const entitlement = await readEntitlement(paid, "user_1");
    expect(entitlement).toMatchObject({ state: "trialing", agents: true, maxExport: "source" });
    expect(entitlement.footage?.limitSeconds).toBe(HOUR);
  });

  it("keeps access through past_due and stops it on hold or after the end", async () => {
    const paid = platform();
    await paid.subscriptions.upsert(subscription({ status: "past_due" }));
    expect((await readEntitlement(paid, "user_1")).canUpload).toBe(true);
    await paid.subscriptions.upsert(subscription({ status: "on_hold" }));
    expect(await readEntitlement(paid, "user_1")).toMatchObject({
      state: "payment_due",
      canUpload: false,
    });
    await paid.subscriptions.upsert(subscription({ status: "expired" }));
    expect(await readEntitlement(paid, "user_1")).toMatchObject({
      state: "ended",
      trialAvailable: false,
    });
  });

  it("keeps agents and 4K for Pro and Studio, and caps Creator at 1080p", async () => {
    const paid = platform();
    await paid.subscriptions.upsert(subscription());
    await expect(requireAgents(paid, "user_1")).rejects.toMatchObject({
      code: "E_PAYMENT_REQUIRED",
      message: expect.stringContaining("Pro and Studio") as unknown,
    });
    expect(await allowedExportSize(paid, "user_1", "720p")).toBe("720p");
    // 1080p caps the short side only, so a 1080p take still exports unchanged.
    expect(await allowedExportSize(paid, "user_1", "source")).toBe("1080p");
    await paid.subscriptions.upsert(subscription({ plan: "pro", productId: "pdt_pro_month" }));
    await expect(requireAgents(paid, "user_1")).resolves.toBeUndefined();
    expect(await allowedExportSize(paid, "user_1", "source")).toBe("source");
  });

  it("checks agents on every request, and never the web app's own sign-in", async () => {
    const paid = platform();
    const agent: Principal = { ...principal, tokenKind: "api-key" };
    const client: Principal = { ...principal, tokenKind: "oauth", clientId: "claude" };
    const local: Principal = { ...principal, tokenKind: "dev" };
    expect([agent, client].map(isAgentPrincipal)).toEqual([true, true]);
    expect([principal, local].map(isAgentPrincipal)).toEqual([false, false]);
    expect([principal, local, agent, client].map(isFirstPartySession)).toEqual([
      true,
      true,
      false,
      false,
    ]);
    // A key made during a Pro trial stops working once the plan is Creator.
    await paid.subscriptions.upsert(subscription());
    await expect(requireAgentAccess(paid, agent)).rejects.toMatchObject({
      code: "E_PAYMENT_REQUIRED",
    });
    await expect(requireAgentAccess(paid, principal)).resolves.toBeUndefined();
  });

  it("accepts a retried completion of a take it already counted", async () => {
    const paid = platform();
    await paid.subscriptions.upsert(subscription());
    await chargeFootage(paid, principal, { assetId: "ast_big", seconds: 10 * HOUR });
    // The first completion counted the take, then failed to mark it ready.
    await expect(
      chargeFootage(paid, principal, { assetId: "ast_big", seconds: 10 * HOUR }),
    ).resolves.toBeUndefined();
    await expect(
      chargeFootage(paid, principal, { assetId: "ast_next", seconds: 60 }),
    ).rejects.toMatchObject({ code: "E_PAYMENT_REQUIRED" });
  });

  it("forgets a checkout abandoned for a day", async () => {
    const paid = platform();
    await paid.subscriptions.upsert(
      subscription({ status: "pending", createdAt: "2026-12-13T00:00:00.000Z" }),
    );
    expect(await readEntitlement(paid, "user_1")).toMatchObject({
      state: "ended",
      trialAvailable: true,
    });
    const fresh = platform({ now: "2026-12-13T06:00:00.000Z" });
    await fresh.subscriptions.upsert(
      subscription({ status: "pending", createdAt: "2026-12-13T00:00:00.000Z" }),
    );
    expect((await readEntitlement(fresh, "user_1")).state).toBe("pending");
  });
});

describe("checkout and sync", () => {
  it("starts the first checkout with the trial and the person's email", async () => {
    const provider = new FakeProvider();
    const paid = platform({ billing: billingConfig(provider) });
    const result = await startCheckout(paid, principal, { plan: "pro", interval: "month" });
    expect(result.url).toContain("checkout");
    expect(provider.checkouts[0]).toMatchObject({
      productId: "pdt_pro_month",
      customer: { email: "maya@example.com", name: null },
      metadata: { invook_user_id: "user_1", invook_plan: "pro", invook_interval: "month" },
      returnUrl: "http://127.0.0.1:5174/plans?checkout=done",
      // The product's own trial, so Dodo can refuse a second one to the same card.
      trialDays: null,
    });
  });

  it("gives no second trial, reuses the customer, and refuses a second plan", async () => {
    const provider = new FakeProvider();
    const paid = platform({ billing: billingConfig(provider) });
    await paid.subscriptions.upsert(subscription({ status: "expired" }));
    await startCheckout(paid, principal, { plan: "creator", interval: "year" });
    expect(provider.checkouts[0]).toMatchObject({
      productId: "pdt_creator_year",
      customer: { customerId: "cus_1" },
      trialDays: 0,
    });
    await paid.subscriptions.upsert(subscription({ id: "sub_2", status: "on_hold" }));
    await expect(
      startCheckout(paid, principal, { plan: "pro", interval: "month" }),
    ).rejects.toMatchObject({
      code: "E_CONFLICT",
      message: expect.stringContaining("Update your payment method") as unknown,
    });
    await expect(
      changePlan(paid, paid, principal, { plan: "pro", interval: "month" }),
    ).rejects.toMatchObject({ message: expect.stringContaining("Manage billing") as unknown });
    await paid.subscriptions.upsert(subscription({ id: "sub_2", status: "active" }));
    await expect(
      startCheckout(paid, principal, { plan: "pro", interval: "month" }),
    ).rejects.toMatchObject({
      code: "E_CONFLICT",
      message: expect.stringContaining("Switch plans") as unknown,
    });
    await expect(
      startCheckout(paid, principal, { plan: "pro", interval: "year" }),
    ).rejects.toMatchObject({ code: "E_VALIDATION" });
  });

  it("stores what the provider reports and ignores other products", async () => {
    const provider = new FakeProvider();
    const paid = platform({ billing: billingConfig(provider) });
    provider.remote.set("sub_9", {
      id: "sub_9",
      customerId: "cus_9",
      productId: "pdt_pro_month",
      status: "active",
      createdAt: "2026-12-14T08:00:00Z",
      periodStart: "2026-12-14T08:00:00Z",
      periodEnd: "2026-12-17T08:00:00Z",
      cancelAtPeriodEnd: false,
      trialDays: 3,
      metadata: { invook_user_id: "user_1" },
    });
    provider.remote.set("sub_other", {
      ...provider.remote.get("sub_9")!,
      id: "sub_other",
      productId: "pdt_ebook",
    });
    expect(await syncSubscription(paid, "sub_other")).toBeNull();
    const stored = await syncSubscription(paid, "sub_9");
    expect(stored).toMatchObject({
      userId: "user_1",
      plan: "pro",
      interval: "month",
      createdAt: "2026-12-14T08:00:00.000Z",
      trialEndsAt: "2026-12-17T08:00:00.000Z",
    });
    const summary = await billingSummary(paid, principal);
    expect(summary).toMatchObject({
      enabled: true,
      current: { plan: "pro", state: "trialing", trialAvailable: false },
    });
    if (summary.enabled) {
      expect(summary.plans.find((plan) => plan.id === "creator")?.intervals).toEqual([
        "month",
        "year",
      ]);
      expect(summary.plans.find((plan) => plan.id === "pro")?.intervals).toEqual(["month"]);
    }

    await changePlan(paid, paid, principal, { plan: "studio", interval: "month" });
    expect(provider.changes).toEqual([{ subscriptionId: "sub_9", productId: "pdt_studio_month" }]);
    expect((await paid.subscriptions.get("sub_9"))?.plan).toBe("studio");

    // The change went through but reading it back failed: no error, and the
    // webhook brings the new plan later.
    provider.failReads = true;
    await expect(
      changePlan(paid, paid, principal, { plan: "pro", interval: "month" }),
    ).resolves.toMatchObject({ current: { plan: "studio" } });
    provider.failReads = false;

    // Moved to a product this server does not sell, then cancelled: the plan
    // stays as last known, and the cancellation still lands.
    provider.remote.set("sub_9", {
      ...provider.remote.get("sub_9")!,
      productId: "pdt_unknown",
      status: "cancelled",
    });
    expect(await syncSubscription(paid, "sub_9")).toMatchObject({
      plan: "studio",
      productId: "pdt_unknown",
      status: "cancelled",
    });
    expect((await readEntitlement(paid, "user_1")).state).toBe("ended");
  });

  it("follows a trial that support extends, and keeps its end once paid", async () => {
    const provider = new FakeProvider();
    const paid = platform({ billing: billingConfig(provider) });
    const trial = {
      id: "sub_t",
      customerId: "cus_t",
      productId: "pdt_pro_month",
      status: "active" as const,
      createdAt: "2026-12-14T08:00:00Z",
      periodStart: "2026-12-14T08:00:00Z",
      periodEnd: "2026-12-24T08:00:00Z",
      cancelAtPeriodEnd: false,
      trialDays: 3,
      metadata: { invook_user_id: "user_1" },
    };
    provider.remote.set("sub_t", trial);
    expect((await syncSubscription(paid, "sub_t"))?.trialEndsAt).toBe("2026-12-24T08:00:00.000Z");
    expect((await readEntitlement(paid, "user_1")).state).toBe("trialing");
    provider.remote.set("sub_t", {
      ...trial,
      periodStart: "2026-12-24T08:00:00Z",
      periodEnd: "2027-01-24T08:00:00Z",
    });
    expect((await syncSubscription(paid, "sub_t"))?.trialEndsAt).toBe("2026-12-24T08:00:00.000Z");
  });
});
