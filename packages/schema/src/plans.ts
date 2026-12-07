// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * The paid plans a hosted Invook sells (ADR 0049). A self-hosted server without
 * billing keys sells nothing and has no plan limits.
 *
 * Plans are measured in footage hours: the length of the takes uploaded in a
 * month, counted once per upload. Edits, rough cuts and exports never count.
 */

export const planIds = ["creator", "pro", "studio"] as const;
export type PlanId = (typeof planIds)[number];

export const billingIntervals = ["month", "year"] as const;
export type BillingInterval = (typeof billingIntervals)[number];

/** The largest export a plan allows: 1080p, or the take's own size (up to 4K). */
export type PlanExportSize = "1080p" | "source";

export interface Plan {
  readonly id: PlanId;
  readonly name: string;
  readonly summary: string;
  /** US dollars: per month on monthly billing, and the whole year on yearly billing. */
  readonly priceUsd: { readonly month: number; readonly year: number };
  /** Footage that can be uploaded each month. */
  readonly footageHours: number;
  readonly maxExport: PlanExportSize;
  /** AI agents through MCP, the CLI and API keys. */
  readonly agents: boolean;
  readonly features: readonly string[];
}

export const PLANS: readonly Plan[] = [
  {
    id: "creator",
    name: "Creator",
    summary: "For one creator posting every week.",
    priceUsd: { month: 29, year: 228 },
    footageHours: 10,
    maxExport: "1080p",
    agents: false,
    features: [
      "10 hours of footage a month",
      "Rough cut: silences, filler words and retakes",
      "Captions, zooms, text and templates",
      "1080p exports, no watermark",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    summary: "For creators who post every day.",
    priceUsd: { month: 49, year: 396 },
    footageHours: 30,
    maxExport: "source",
    agents: true,
    features: [
      "30 hours of footage a month",
      "Everything in Creator",
      "4K exports",
      "AI agents through MCP and the CLI",
    ],
  },
  {
    id: "studio",
    name: "Studio",
    summary: "For teams and agencies editing for many channels.",
    priceUsd: { month: 99, year: 792 },
    footageHours: 100,
    maxExport: "source",
    agents: true,
    features: [
      "100 hours of footage a month",
      "Everything in Pro",
      "Priority processing and support",
    ],
  },
];

/** Every plan starts with this many free days, once per person. */
export const TRIAL_DAYS = 3;

/** Footage a trial may upload, whichever plan it is for. */
export const TRIAL_FOOTAGE_HOURS = 1;

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === "string" && (planIds as readonly string[]).includes(value);
}

export function isBillingInterval(value: unknown): value is BillingInterval {
  return typeof value === "string" && (billingIntervals as readonly string[]).includes(value);
}

export function planById(id: PlanId): Plan {
  const plan = PLANS.find((item) => item.id === id);
  if (!plan) {
    throw new Error(`Unknown plan ${id}`);
  }
  return plan;
}

/** "10 h", "2 h 14 min", "45 min", "30 s". */
export function footageLabel(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  if (hours > 0) {
    return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
  }
  if (minutes > 0) {
    return `${minutes} min`;
  }
  return `${whole} s`;
}
