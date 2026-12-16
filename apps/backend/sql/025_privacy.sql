-- v1.4 P0, PRIV-01: consent, and what "Download my data" may read.
--
--   privacy_consents   one row each time a user agrees to a version of the
--                      data notice ("what CUE keeps and why"). A new version
--                      of the notice asks again; old rows stay as the record.
--
-- "Download my data" needs no table: the link carries a signed, ten-minute
-- token, and the file is built from the user's rows when it is opened.
--
-- Deleting an account: these rows go with the user's row (cascade), like
-- app_events (023) and engine_runs (022).
--
-- Run in the Supabase SQL editor after 024_accounts.sql, before deploying the
-- backend that uses it. Idempotent - safe to re-run.

begin;

create table if not exists public.privacy_consents (
  user_id      uuid        not null references public.users (id) on delete cascade,
  -- The notice's version, e.g. '2026-12-v1'.
  version      text        not null check (version ~ '^[0-9]{4}-[0-9]{2}-v[0-9]+$'),
  given_at     timestamptz not null default now(),
  platform     text        not null check (platform in ('android', 'ios', 'web')),
  app_version  text        not null check (char_length(app_version) between 1 and 40),
  primary key (user_id, version)
);

alter table public.privacy_consents enable row level security;
drop policy if exists privacy_consents_select_own on public.privacy_consents;
create policy privacy_consents_select_own on public.privacy_consents
  for select using (auth.uid() = user_id);
revoke all on table public.privacy_consents from anon, authenticated;
grant select, insert on table public.privacy_consents to service_role;

commit;
