-- SPDX-FileCopyrightText: 2026 Invook contributors
-- SPDX-License-Identifier: Apache-2.0

-- Custom access token hook for a Supabase project.
-- This file is the Milestone 0 artifact. It was not executed against Supabase.
-- The unverified question is whether an OAuth token's hook input, when the
-- hook is this Postgres function, contains claims.client_id.

create table if not exists public.hook_events (
  id bigint generated always as identity primary key,
  received_at timestamptz not null default now(),
  event jsonb not null
);

create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
as $$
declare
  claims jsonb := event -> 'claims';
  client_id text := event -> 'claims' ->> 'client_id';
begin
  insert into public.hook_events (event) values (event);
  if client_id is not null and client_id <> '' then
    claims := jsonb_set(claims, '{aud}', to_jsonb('https://example.invalid/mcp'::text), true);
  end if;
  return jsonb_build_object('claims', claims);
end;
$$;

-- Run this after one real OAuth login and one normal password login.
-- Pass condition: the OAuth row has a non-null claims.client_id and the
-- following token's aud is the MCP URL. A password row has no client_id.
-- select id, event ->> 'authentication_method' as method,
--        event -> 'claims' ->> 'client_id' as client_id
-- from public.hook_events
-- order by id desc
-- limit 10;
