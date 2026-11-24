-- SPDX-FileCopyrightText: 2026 Invook contributors
-- SPDX-License-Identifier: Apache-2.0

-- Invook platform tables. The API and the worker connect as invook_login, which
-- has no table rights of its own. A user request SET LOCAL ROLE authenticated
-- and sets request.jwt.claims, so the policies enforce tenancy (plan section
-- 12.2). Job results and other system paths SET LOCAL ROLE invook_system, which
-- bypasses row-level security. Tables stay off the Data API: anon has no grants.

CREATE SCHEMA IF NOT EXISTS auth;

-- Supabase already defines auth.uid() RETURNS uuid. CREATE OR REPLACE cannot
-- change that return type, and the error would abort the rest of this script.
-- Create the text helper only when no auth.uid exists. Policies cast the
-- result, so both the uuid function and this text function compare as text.
DO $invook_auth_uid$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc
    JOIN pg_namespace ON pg_namespace.oid = pg_proc.pronamespace
    WHERE pg_namespace.nspname = 'auth'
      AND pg_proc.proname = 'uid'
  ) THEN
    CREATE FUNCTION auth.uid() RETURNS text
    LANGUAGE sql
    STABLE
    AS $invook_auth_uid_body$
      SELECT coalesce(
        nullif(current_setting('request.jwt.claims', true), '')::json->>'sub',
        nullif(current_setting('request.jwt.claim.sub', true), '')
      )
    $invook_auth_uid_body$;
  END IF;
END
$invook_auth_uid$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invook_system') THEN
    CREATE ROLE invook_system NOLOGIN BYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invook_login') THEN
    CREATE ROLE invook_login NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;

GRANT authenticated TO invook_login;
GRANT invook_system TO invook_login;
GRANT USAGE ON SCHEMA auth, public TO authenticated, invook_system, invook_login;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, invook_system, invook_login;

CREATE TABLE IF NOT EXISTS profiles (
  id text PRIMARY KEY,
  email text,
  display_name text,
  created_at text NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  name text NOT NULL,
  document jsonb NOT NULL,
  created_at text NOT NULL,
  updated_at text NOT NULL
);

CREATE TABLE IF NOT EXISTS revisions (
  project_id text NOT NULL,
  revision integer NOT NULL,
  ops jsonb NOT NULL,
  inverses jsonb NOT NULL,
  author_id text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (project_id, revision)
);

CREATE TABLE IF NOT EXISTS snapshots (
  project_id text NOT NULL,
  revision integer NOT NULL,
  document jsonb NOT NULL,
  PRIMARY KEY (project_id, revision)
);

CREATE TABLE IF NOT EXISTS assets (
  id text PRIMARY KEY,
  project_id text NOT NULL,
  owner_id text NOT NULL,
  kind text NOT NULL,
  status text NOT NULL,
  filename text NOT NULL,
  content_type text NOT NULL,
  size_bytes bigint NOT NULL,
  duration_frames integer,
  width integer,
  height integer,
  has_audio boolean NOT NULL,
  has_alpha boolean NOT NULL,
  fps jsonb,
  frame_count integer,
  original_key text,
  proxy_key text,
  thumbnail_keys jsonb NOT NULL,
  source_url text,
  attribution text,
  error text,
  created_at text NOT NULL,
  updated_at text NOT NULL
);

CREATE TABLE IF NOT EXISTS renders (
  id text PRIMARY KEY,
  project_id text NOT NULL,
  owner_id text NOT NULL,
  revision integer NOT NULL,
  status text NOT NULL,
  preset text NOT NULL,
  format text NOT NULL,
  progress_completed integer NOT NULL,
  progress_total integer NOT NULL,
  output_key text,
  content_type text,
  engine text NOT NULL,
  error text,
  created_at text NOT NULL,
  updated_at text NOT NULL
);

CREATE TABLE IF NOT EXISTS grants (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  client_id text NOT NULL,
  permissions jsonb NOT NULL,
  created_at text NOT NULL,
  revoked_at text,
  last_seen_at text
);

CREATE TABLE IF NOT EXISTS api_keys (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  hash text NOT NULL UNIQUE,
  prefix text NOT NULL,
  permissions jsonb NOT NULL,
  created_at text NOT NULL,
  expires_at text,
  revoked_at text
);

CREATE TABLE IF NOT EXISTS pairing_codes (
  code text PRIMARY KEY,
  permissions jsonb NOT NULL,
  created_at text NOT NULL,
  expires_at text NOT NULL,
  user_id text,
  token text
);

CREATE TABLE IF NOT EXISTS share_links (
  token text PRIMARY KEY,
  project_id text NOT NULL,
  created_at text NOT NULL,
  revoked_at text
);

-- One row per hook invocation, so a real Supabase login can be inspected for
-- claims.client_id. The Milestone 0 spike wrote this table and never ran it.
CREATE TABLE IF NOT EXISTS hook_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  received_at timestamptz NOT NULL DEFAULT now(),
  event jsonb NOT NULL
);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE renders ENABLE ROW LEVEL SECURITY;
ALTER TABLE grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE pairing_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE share_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE hook_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE projects FORCE ROW LEVEL SECURITY;
ALTER TABLE revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE snapshots FORCE ROW LEVEL SECURITY;
ALTER TABLE assets FORCE ROW LEVEL SECURITY;
ALTER TABLE renders FORCE ROW LEVEL SECURITY;
ALTER TABLE grants FORCE ROW LEVEL SECURITY;
ALTER TABLE api_keys FORCE ROW LEVEL SECURITY;
ALTER TABLE pairing_codes FORCE ROW LEVEL SECURITY;
ALTER TABLE share_links FORCE ROW LEVEL SECURITY;
ALTER TABLE hook_events FORCE ROW LEVEL SECURITY;

-- Workspace membership is Milestone 7. These policies are owner checks.
DROP POLICY IF EXISTS profiles_self ON profiles;
CREATE POLICY profiles_self ON profiles FOR ALL TO authenticated
  USING (id = (auth.uid())::text) WITH CHECK (id = (auth.uid())::text);

DROP POLICY IF EXISTS projects_owner ON projects;
CREATE POLICY projects_owner ON projects FOR ALL TO authenticated
  USING (owner_id = (auth.uid())::text) WITH CHECK (owner_id = (auth.uid())::text);

DROP POLICY IF EXISTS assets_owner ON assets;
CREATE POLICY assets_owner ON assets FOR ALL TO authenticated
  USING (owner_id = (auth.uid())::text) WITH CHECK (owner_id = (auth.uid())::text);

DROP POLICY IF EXISTS renders_owner ON renders;
CREATE POLICY renders_owner ON renders FOR ALL TO authenticated
  USING (owner_id = (auth.uid())::text) WITH CHECK (owner_id = (auth.uid())::text);

DROP POLICY IF EXISTS grants_owner ON grants;
CREATE POLICY grants_owner ON grants FOR ALL TO authenticated
  USING (user_id = (auth.uid())::text) WITH CHECK (user_id = (auth.uid())::text);

DROP POLICY IF EXISTS api_keys_owner ON api_keys;
CREATE POLICY api_keys_owner ON api_keys FOR ALL TO authenticated
  USING (user_id = (auth.uid())::text) WITH CHECK (user_id = (auth.uid())::text);

DROP POLICY IF EXISTS revisions_owner ON revisions;
CREATE POLICY revisions_owner ON revisions FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = revisions.project_id AND p.owner_id = (auth.uid())::text))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = revisions.project_id AND p.owner_id = (auth.uid())::text));

DROP POLICY IF EXISTS snapshots_owner ON snapshots;
CREATE POLICY snapshots_owner ON snapshots FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = snapshots.project_id AND p.owner_id = (auth.uid())::text))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = snapshots.project_id AND p.owner_id = (auth.uid())::text));

DROP POLICY IF EXISTS share_links_owner ON share_links;
CREATE POLICY share_links_owner ON share_links FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = share_links.project_id AND p.owner_id = (auth.uid())::text))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = share_links.project_id AND p.owner_id = (auth.uid())::text));

-- Pairing codes and hook events have no authenticated policy. The code is the
-- secret, and the API's system role reads and writes them (plan section 12.2).

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated, invook_system;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO invook_system;

-- Supabase calls this hook. The audience is a GUC because the migration does not
-- know the public MCP URL. Set it with:
--   ALTER DATABASE postgres SET invook.mcp_audience = 'https://example/mcp';
-- The function records the raw event. An OAuth token should carry client_id;
-- a password token should not. Whether Supabase's hook input includes client_id
-- is still only verified by calling this function with a fixture event.
CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  claims jsonb := coalesce(event->'claims', '{}'::jsonb);
  client_id text := nullif(event->'claims'->>'client_id', '');
  audience text := nullif(current_setting('invook.mcp_audience', true), '');
BEGIN
  INSERT INTO public.hook_events (event) VALUES (event);
  IF client_id IS NOT NULL AND audience IS NOT NULL THEN
    claims := jsonb_set(claims, '{aud}', to_jsonb(audience), true);
  END IF;
  RETURN jsonb_build_object('claims', claims);
END;
$$;

REVOKE ALL ON FUNCTION public.custom_access_token_hook(jsonb) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    GRANT EXECUTE ON FUNCTION public.custom_access_token_hook(jsonb) TO supabase_auth_admin;
  END IF;
END $$;
