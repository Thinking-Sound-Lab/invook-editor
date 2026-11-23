-- SPDX-FileCopyrightText: 2026 Invook contributors
-- SPDX-License-Identifier: Apache-2.0

-- Invook platform tables. The API connects as the table owner and bypasses row
-- level security. Policies apply to invook_rls and authenticated, which have no
-- grant in a fresh database, so the Data API cannot read these tables.

CREATE SCHEMA IF NOT EXISTS auth;

CREATE OR REPLACE FUNCTION auth.uid() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invook_rls') THEN
    CREATE ROLE invook_rls NOLOGIN;
  END IF;
END $$;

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

DROP POLICY IF EXISTS projects_owner ON projects;
CREATE POLICY projects_owner ON projects FOR ALL TO invook_rls, authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS assets_owner ON assets;
CREATE POLICY assets_owner ON assets FOR ALL TO invook_rls, authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS renders_owner ON renders;
CREATE POLICY renders_owner ON renders FOR ALL TO invook_rls, authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO invook_rls;

-- Supabase calls this hook. The audience is a GUC because the migration does not
-- know the public MCP URL. Set it with: ALTER DATABASE postgres SET invook.mcp_audience = 'https://example';
CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  claims jsonb := event->'claims';
  audience text := nullif(current_setting('invook.mcp_audience', true), '');
BEGIN
  IF audience IS NOT NULL AND claims ? 'client_id' THEN
    claims := jsonb_set(claims, '{aud}', to_jsonb(audience));
  END IF;
  RETURN jsonb_set(event, '{claims}', claims);
END;
$$;
