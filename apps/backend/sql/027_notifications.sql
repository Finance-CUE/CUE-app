-- v1.4 P2, NOTIF-01 to NOTIF-04: one notification scheduler, reminders to log,
-- and the notification inbox.
--
--   notifications   every notification the scheduler planned or held back.
--                   The phone schedules the planned ones; a row whose time has
--                   passed counts as sent, and You > Notifications shows the
--                   last 30 days of them. Held-back rows keep the reason
--                   (suppressed_reason), which is how we learn what the daily
--                   limit costs. Rows still in the future are replaced each
--                   time the plan is rebuilt.
--
--   users.nudge_log           reminders to log (off until a time is picked)
--   users.log_reminder_time   the time picked; null = never asked yet, so
--                             Today shows the "Pick a reminder time" card
--   users.nudge_bills         bill and subscription reminders
--
-- Deleting an account: these rows go with the user's row (cascade), like
-- app_events (023) and privacy_consents (025).
--
-- Run in the Supabase SQL editor after 026_perf_views.sql, before deploying
-- the backend that uses it. Idempotent - safe to re-run.

begin;

alter table public.users add column if not exists nudge_log boolean not null default false;
alter table public.users add column if not exists nudge_bills boolean not null default true;
alter table public.users add column if not exists log_reminder_time time;

create table if not exists public.notifications (
  user_id           uuid        not null references public.users (id) on delete cascade,
  -- The plan's id for it, e.g. 'log_reminder:2026-12-21' or 'milestone:<jar>:50'.
  nid               text        not null check (char_length(nid) between 1 and 200),
  kind              text        not null check (kind ~ '^[a-z]+(_[a-z]+)*$' and char_length(kind) <= 40),
  class             text        not null check (class in ('utility', 'log', 'behavioural', 'weekly')),
  title             text        not null check (char_length(title) between 1 and 200),
  body              text        not null check (char_length(body) between 1 and 400),
  -- Where a tap goes, e.g. 'log', 'dues', 'jar:<id>'.
  screen            text        check (screen is null or char_length(screen) <= 120),
  -- The archetype whose voice the copy uses; null for the neutral voice.
  archetype         text        check (archetype is null or archetype ~ '^[a-z_]+$'),
  fire_at           timestamptz not null,
  status            text        not null check (status in ('planned', 'suppressed')),
  suppressed_reason text        check (suppressed_reason is null or suppressed_reason ~ '^[a-z_]+$'),
  opened_at         timestamptz,
  opened_action     text        check (opened_action is null or opened_action in ('open', 'add_expense', 'nothing_today')),
  created_at        timestamptz not null default now(),
  primary key (user_id, nid),
  constraint notifications_reason check ((status = 'suppressed') = (suppressed_reason is not null))
);

create index if not exists notifications_user_fire_idx on public.notifications (user_id, fire_at desc);

alter table public.notifications enable row level security;
revoke all on table public.notifications from anon, authenticated;
grant select, insert, update, delete on table public.notifications to service_role;

commit;
