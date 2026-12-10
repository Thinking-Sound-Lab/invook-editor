-- SPDX-FileCopyrightText: 2026 Invook contributors
-- SPDX-License-Identifier: Apache-2.0

-- On hosted Supabase the `postgres` role holds no grant option on the `auth`
-- schema, so the earlier GRANTs to invook_user and invook_system only warn, and
-- every policy that called auth.uid() failed with "permission denied for schema
-- auth". The policies now read the signed-in person from invook.user_id(), in a
-- schema Invook owns and the Data API does not serve. Wrapping the call in a
-- sub-select lets Postgres evaluate it once per query instead of once per row.
-- Every statement can run again: the earlier migrations run first on each
-- deploy, and this one replaces their policies.

CREATE SCHEMA IF NOT EXISTS invook;
REVOKE ALL ON SCHEMA invook FROM PUBLIC;
GRANT USAGE ON SCHEMA invook TO invook_user, invook_system;

-- The same claims the API sets for each request (db-postgres withActor).
CREATE OR REPLACE FUNCTION invook.user_id() RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(
    nullif(nullif(current_setting('request.jwt.claims', true), '')::json->>'sub', ''),
    nullif(current_setting('request.jwt.claim.sub', true), '')
  )
$$;

REVOKE ALL ON FUNCTION invook.user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION invook.user_id() TO invook_user, invook_system;

DROP POLICY IF EXISTS profiles_self ON profiles;
CREATE POLICY profiles_self ON profiles FOR ALL TO invook_user
  USING (id = (SELECT invook.user_id()))
  WITH CHECK (id = (SELECT invook.user_id()));

DROP POLICY IF EXISTS projects_owner ON projects;
CREATE POLICY projects_owner ON projects FOR ALL TO invook_user
  USING (owner_id = (SELECT invook.user_id()))
  WITH CHECK (owner_id = (SELECT invook.user_id()));

DROP POLICY IF EXISTS assets_owner ON assets;
CREATE POLICY assets_owner ON assets FOR ALL TO invook_user
  USING (owner_id = (SELECT invook.user_id()))
  WITH CHECK (owner_id = (SELECT invook.user_id()));

DROP POLICY IF EXISTS grants_owner ON grants;
CREATE POLICY grants_owner ON grants FOR ALL TO invook_user
  USING (user_id = (SELECT invook.user_id()))
  WITH CHECK (user_id = (SELECT invook.user_id()));

DROP POLICY IF EXISTS api_keys_owner ON api_keys;
CREATE POLICY api_keys_owner ON api_keys FOR ALL TO invook_user
  USING (user_id = (SELECT invook.user_id()))
  WITH CHECK (user_id = (SELECT invook.user_id()));

DROP POLICY IF EXISTS revisions_owner ON revisions;
CREATE POLICY revisions_owner ON revisions FOR ALL TO invook_user
  USING (EXISTS (
    SELECT 1 FROM projects p
    WHERE p.id = revisions.project_id AND p.owner_id = (SELECT invook.user_id())
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM projects p
    WHERE p.id = revisions.project_id AND p.owner_id = (SELECT invook.user_id())
  ));

DROP POLICY IF EXISTS snapshots_owner ON snapshots;
CREATE POLICY snapshots_owner ON snapshots FOR ALL TO invook_user
  USING (EXISTS (
    SELECT 1 FROM projects p
    WHERE p.id = snapshots.project_id AND p.owner_id = (SELECT invook.user_id())
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM projects p
    WHERE p.id = snapshots.project_id AND p.owner_id = (SELECT invook.user_id())
  ));

DROP POLICY IF EXISTS subscriptions_owner_read ON subscriptions;
CREATE POLICY subscriptions_owner_read ON subscriptions FOR SELECT TO invook_user
  USING (user_id = (SELECT invook.user_id()));

DROP POLICY IF EXISTS footage_usage_owner_read ON footage_usage;
CREATE POLICY footage_usage_owner_read ON footage_usage FOR SELECT TO invook_user
  USING (user_id = (SELECT invook.user_id()));

DROP POLICY IF EXISTS footage_usage_owner_insert ON footage_usage;
CREATE POLICY footage_usage_owner_insert ON footage_usage FOR INSERT TO invook_user
  WITH CHECK (user_id = (SELECT invook.user_id()));

-- The access token hook and its event table were a sign-in spike that never ran:
-- Invook issues its own OAuth tokens to AI clients (ADR 0040). On Supabase the
-- hook was also callable through the Data API, as a SECURITY DEFINER function
-- that anon and authenticated could execute by default.
DROP FUNCTION IF EXISTS public.custom_access_token_hook(jsonb);
DROP TABLE IF EXISTS hook_events;
