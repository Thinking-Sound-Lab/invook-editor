-- SPDX-FileCopyrightText: 2026 Invook contributors
-- SPDX-License-Identifier: Apache-2.0

-- The API's signed-in requests run as their own role, invook_user, instead of
-- Supabase's `authenticated` (ADR 0049). Supabase's Data API serves the public
-- schema to anyone holding a session token, as `authenticated`. While the API
-- used that role too, a person could write their own rows through the Data API
-- and skip the API's checks: mark an upload ready without it being measured, or
-- change what a plan counts. invook_user cannot be reached through the Data API,
-- and `authenticated` keeps no rights on Invook's tables. The policies are the
-- same owner checks as before. Every statement can run again: the earlier
-- migrations run first on each deploy and grant `authenticated` again, and this
-- one takes it away.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invook_user') THEN
    CREATE ROLE invook_user NOLOGIN NOINHERIT;
  END IF;
END $$;

GRANT invook_user TO invook_login;
GRANT USAGE ON SCHEMA auth, public TO invook_user;
GRANT EXECUTE ON FUNCTION auth.uid() TO invook_user;

ALTER POLICY profiles_self ON profiles TO invook_user;
ALTER POLICY projects_owner ON projects TO invook_user;
ALTER POLICY assets_owner ON assets TO invook_user;
ALTER POLICY grants_owner ON grants TO invook_user;
ALTER POLICY api_keys_owner ON api_keys TO invook_user;
ALTER POLICY revisions_owner ON revisions TO invook_user;
ALTER POLICY snapshots_owner ON snapshots TO invook_user;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON profiles, projects, revisions, snapshots, assets, grants, api_keys
  TO invook_user;
