// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  bigint,
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
} from "drizzle-orm/pg-core";
import type { SubscriptionRecord } from "@invook/ports";
import type { AssetRecord, JsonValue, Permission, ProjectDocument } from "@invook/schema";

export const profiles = pgTable("profiles", {
  id: text("id").primaryKey(),
  email: text("email"),
  displayName: text("display_name"),
  createdAt: text("created_at").notNull(),
});

export const projects = pgTable("projects", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  name: text("name").notNull(),
  document: jsonb("document").$type<ProjectDocument>().notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const revisions = pgTable(
  "revisions",
  {
    projectId: text("project_id").notNull(),
    revision: integer("revision").notNull(),
    ops: jsonb("ops").$type<JsonValue[]>().notNull(),
    inverses: jsonb("inverses").$type<JsonValue[]>().notNull(),
    authorId: text("author_id").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.revision] })],
);

export const snapshots = pgTable(
  "snapshots",
  {
    projectId: text("project_id").notNull(),
    revision: integer("revision").notNull(),
    document: jsonb("document").$type<ProjectDocument>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.revision] })],
);

export const assets = pgTable("assets", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  ownerId: text("owner_id").notNull(),
  kind: text("kind").$type<AssetRecord["kind"]>().notNull(),
  status: text("status").$type<AssetRecord["status"]>().notNull(),
  filename: text("filename").notNull(),
  contentType: text("content_type").notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  durationFrames: integer("duration_frames"),
  width: integer("width"),
  height: integer("height"),
  hasAudio: boolean("has_audio").notNull(),
  hasAlpha: boolean("has_alpha").notNull(),
  fps: jsonb("fps").$type<AssetRecord["fps"]>(),
  frameCount: integer("frame_count"),
  originalKey: text("original_key"),
  proxyKey: text("proxy_key"),
  thumbnailKeys: jsonb("thumbnail_keys").$type<string[]>().notNull(),
  sourceUrl: text("source_url"),
  attribution: text("attribution"),
  error: text("error"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const grants = pgTable("grants", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  clientId: text("client_id").notNull(),
  permissions: jsonb("permissions").$type<Permission[]>().notNull(),
  createdAt: text("created_at").notNull(),
  revokedAt: text("revoked_at"),
  lastSeenAt: text("last_seen_at"),
});

export const apiKeys = pgTable("api_keys", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  hash: text("hash").notNull(),
  prefix: text("prefix").notNull(),
  permissions: jsonb("permissions").$type<Permission[]>().notNull(),
  createdAt: text("created_at").notNull(),
  expiresAt: text("expires_at"),
  revokedAt: text("revoked_at"),
});

export const pairingCodes = pgTable("pairing_codes", {
  code: text("code").primaryKey(),
  permissions: jsonb("permissions").$type<Permission[]>().notNull(),
  createdAt: text("created_at").notNull(),
  expiresAt: text("expires_at").notNull(),
  userId: text("user_id"),
  token: text("token"),
});

export const subscriptions = pgTable("subscriptions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  customerId: text("customer_id").notNull(),
  productId: text("product_id").notNull(),
  plan: text("plan").$type<SubscriptionRecord["plan"]>().notNull(),
  interval: text("billing_interval").$type<SubscriptionRecord["interval"]>().notNull(),
  status: text("status").$type<SubscriptionRecord["status"]>().notNull(),
  trialEndsAt: text("trial_ends_at"),
  periodStart: text("period_start").notNull(),
  periodEnd: text("period_end").notNull(),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const footageUsage = pgTable("footage_usage", {
  assetId: text("asset_id").primaryKey(),
  userId: text("user_id").notNull(),
  seconds: doublePrecision("seconds").notNull(),
  createdAt: text("created_at").notNull(),
});
