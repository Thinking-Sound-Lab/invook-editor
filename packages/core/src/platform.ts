// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type {
  ApiKeyRepo,
  AssetRepo,
  BillingProvider,
  BlobStore,
  FootageRepo,
  GrantRepo,
  PairingRepo,
  ProjectRepo,
  SubscriptionRepo,
  UserRepo,
} from "@invook/ports";
import type { BillingInterval, PlanId } from "@invook/schema";

/** One product on sale at the payment provider: a plan, billed monthly or yearly. */
export interface BillingProduct {
  readonly productId: string;
  readonly plan: PlanId;
  readonly interval: BillingInterval;
}

/** How this server sells plans (ADR 0049). A server without it has no plan limits. */
export interface BillingConfig {
  readonly provider: BillingProvider;
  readonly products: readonly BillingProduct[];
}

export interface Platform {
  readonly projects: ProjectRepo;
  readonly assets: AssetRepo;
  readonly grants: GrantRepo;
  readonly apiKeys: ApiKeyRepo;
  readonly pairing: PairingRepo;
  readonly users: UserRepo;
  readonly subscriptions: SubscriptionRepo;
  readonly footage: FootageRepo;
  readonly blobs: BlobStore;
  /** Paid plans, when this server sells them (ADR 0049). Null: nothing is limited. */
  readonly billing: BillingConfig | null;
  now(): string;
  newId(prefix: string): string;
  readonly appOrigin: string;
  /** Browser origin that serves Home, Cut, and Profile. */
  readonly webOrigin: string;
  describeUpload(input: {
    readonly assetId: string;
    readonly key: string;
    readonly contentType: string;
    readonly sizeBytes: number;
  }): Promise<{ readonly uploadUrl: string; readonly expiresAt: string }>;
}
