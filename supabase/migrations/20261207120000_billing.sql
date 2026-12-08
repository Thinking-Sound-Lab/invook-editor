-- SPDX-FileCopyrightText: 2026 Invook contributors
-- SPDX-License-Identifier: Apache-2.0

-- Paid plans (ADR 0049). Subscriptions mirror the payment provider and are
-- written only by the system role, from webhooks and checkout returns. The API
-- reads a person's own as invook_user. Footage usage is one row per uploaded
-- take, added by the API as the uploader when the upload completes; no one can
-- change or delete a row. Neither table is open to Supabase's Data API.
-- Every statement can run again.

CREATE TABLE IF NOT EXISTS subscriptions (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  customer_id text NOT NULL,
  product_id text NOT NULL,
  plan text NOT NULL,
  billing_interval text NOT NULL,
  status text NOT NULL,
  trial_ends_at text,
  period_start text NOT NULL,
  period_end text NOT NULL,
  cancel_at_period_end boolean NOT NULL,
  created_at text NOT NULL,
  updated_at text NOT NULL
);

CREATE INDEX IF NOT EXISTS subscriptions_user_id ON subscriptions (user_id);

CREATE TABLE IF NOT EXISTS footage_usage (
  asset_id text PRIMARY KEY,
  user_id text NOT NULL,
  seconds double precision NOT NULL CHECK (seconds >= 0),
  created_at text NOT NULL
);

CREATE INDEX IF NOT EXISTS footage_usage_user_time ON footage_usage (user_id, created_at);

ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE footage_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE footage_usage FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS subscriptions_owner_read ON subscriptions;
CREATE POLICY subscriptions_owner_read ON subscriptions FOR SELECT TO invook_user
  USING (user_id = (auth.uid())::text);

DROP POLICY IF EXISTS footage_usage_owner_read ON footage_usage;
CREATE POLICY footage_usage_owner_read ON footage_usage FOR SELECT TO invook_user
  USING (user_id = (auth.uid())::text);

DROP POLICY IF EXISTS footage_usage_owner_insert ON footage_usage;
CREATE POLICY footage_usage_owner_insert ON footage_usage FOR INSERT TO invook_user
  WITH CHECK (user_id = (auth.uid())::text);

-- The API may read a person's plan and add their uploads, never change or delete them.
REVOKE ALL ON subscriptions, footage_usage FROM anon, authenticated, invook_user, PUBLIC;
GRANT SELECT ON subscriptions TO invook_user;
GRANT SELECT, INSERT ON footage_usage TO invook_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON subscriptions, footage_usage TO invook_system;
