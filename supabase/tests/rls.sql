-- SPDX-FileCopyrightText: 2026 Invook contributors
-- SPDX-License-Identifier: Apache-2.0

-- Row-level security checks. Run as invook_login after the migrations.
-- One user must not see or change another user's projects, assets or keys.
-- `pnpm test:services` executes the same checks against Postgres.

BEGIN;
SET LOCAL ROLE invook_system;
INSERT INTO profiles (id, email, display_name, created_at)
VALUES ('user_a', 'a@example.com', 'A', '2026-11-23T00:00:00Z');
INSERT INTO projects (id, owner_id, name, document, created_at, updated_at)
VALUES (
  'prj_a',
  'user_a',
  'A',
  '{"id":"prj_a","schemaVersion":1,"revision":0,"settings":{"width":1,"height":1,"fps":{"numerator":30,"denominator":1},"background":"#000"}}',
  '2026-11-23T00:00:00Z',
  '2026-11-23T00:00:00Z'
);
INSERT INTO api_keys (id, user_id, hash, prefix, permissions, created_at)
VALUES ('key_a', 'user_a', 'hash_a', 'inv_a', '["projects:read"]', '2026-11-23T00:00:00Z');

SET LOCAL ROLE invook_user;
SELECT set_config('request.jwt.claims', '{"sub":"user_b","role":"authenticated"}', true);
SELECT set_config('request.jwt.claim.sub', 'user_b', true);

DO $$
DECLARE
  seen integer;
BEGIN
  SELECT count(*) INTO seen FROM projects;
  IF seen <> 0 THEN
    RAISE EXCEPTION 'user_b can see % projects', seen;
  END IF;
  SELECT count(*) INTO seen FROM api_keys;
  IF seen <> 0 THEN
    RAISE EXCEPTION 'user_b can see % api keys', seen;
  END IF;
  UPDATE projects SET name = 'stolen' WHERE id = 'prj_a';
  IF FOUND THEN
    RAISE EXCEPTION 'user_b updated user_a''s project';
  END IF;
END $$;

-- Supabase's Data API runs signed-in people as `authenticated`. That role must
-- reach no Invook table, or people could skip the API's checks (ADR 0049).
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM count(*) FROM assets;
    RAISE EXCEPTION 'authenticated can read assets through the Data API';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  BEGIN
    INSERT INTO footage_usage (asset_id, user_id, seconds, created_at)
    VALUES ('ast_forged', 'user_b', 0, '2026-11-23T00:00:00Z');
    RAISE EXCEPTION 'authenticated can add footage through the Data API';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;
ROLLBACK;
