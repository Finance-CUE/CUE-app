-- v1.4 P0, DATA-01: the app's event log.
--
--   app_events   one row per thing a user did in the app (opened it, opened
--                the log sheet, saved an entry, answered a question, ...),
--                named object_action in the past tense. The phone queues them,
--                survives being offline, and sends them in batches; the id the
--                phone gave each event makes a resent batch harmless.
--
-- What is never stored here: amounts, names, notes, descriptions or any other
-- text the user typed. Properties are short codes and numbers (the backend
-- checks), so this table can feed the founder dashboard without exposing
-- anyone's money.
--
-- Run in the Supabase SQL editor after 022_engine_rules.sql, before deploying
-- the backend that uses it. Idempotent - safe to re-run.
--
-- Deleting an account needs no change: events go with the user's row (cascade).

begin;

create table if not exists public.app_events (
  id              uuid        primary key default gen_random_uuid(),
  user_id         uuid        not null references public.users (id) on delete cascade,
  -- Made on the phone; a retried batch never stores an event twice.
  client_event_id uuid        not null,
  name            text        not null check (name ~ '^[a-z]+(_[a-z0-9]+)*$' and char_length(name) <= 60),
  props           jsonb       not null default '{}'::jsonb check (jsonb_typeof(props) = 'object'),
  -- When it happened on the phone, and when the server got it.
  occurred_at     timestamptz not null,
  received_at     timestamptz not null default now(),
  session_id      uuid        not null,
  app_version     text        not null check (char_length(app_version) between 1 and 40),
  platform        text        not null check (platform in ('android', 'ios', 'web')),
  unique (user_id, client_event_id)
);

create index if not exists app_events_user_idx on public.app_events (user_id, occurred_at desc);
create index if not exists app_events_name_idx on public.app_events (name, occurred_at desc);

alter table public.app_events enable row level security;
revoke all on table public.app_events from anon, authenticated;
grant select, insert on table public.app_events to service_role;

commit;
