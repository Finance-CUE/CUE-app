-- Khata K3: reminders and clarity.
--
--   khata_activity   what happened in a group (expenses and payments added,
--                    edited, deleted, restored) and reminders sent to a person.
--                    The group Activity tab and "Reminded on 4 Dec" read it.
--                    Rows are written by the backend only, never edited.
--   nudge_khata      You › Notifications › Khata: the due-date and "open for a
--                    month" notifications (at most one a day).
--
-- Run in the Supabase SQL editor after 017_khata_splitting.sql, before deploying
-- the backend that uses it. Idempotent - safe to re-run.
--
-- Deleting an account needs no change: activity rows go with their group
-- (cascade), and the rest with the user's row.

begin;

alter table public.users add column if not exists nudge_khata boolean not null default true;

create table if not exists public.khata_activity (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references public.users (id) on delete cascade,
  -- A group's activity, or a person's (reminders).
  group_id    uuid,
  person      text        check (person is null or char_length(btrim(person)) between 1 and 60),
  action      text        not null check (action in ('added', 'edited', 'deleted', 'restored', 'reminded')),
  subject     text        not null check (subject in ('expense', 'settlement', 'reminder')),
  subject_id  uuid,
  -- What it was at the time: description and amount, the amounts before an
  -- edit, who paid whom, or a reminder's tone and channel.
  detail      jsonb       not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  constraint khata_activity_place check (group_id is not null or person is not null),
  constraint khata_activity_group_fk foreign key (group_id, user_id)
    references public.groups (id, user_id) on delete cascade
);

create index if not exists khata_activity_group_idx
  on public.khata_activity (user_id, group_id, created_at desc) where group_id is not null;
create index if not exists khata_activity_person_idx
  on public.khata_activity (user_id, lower(btrim(person)), created_at desc) where person is not null;

alter table public.khata_activity enable row level security;
drop policy if exists khata_activity_select_own on public.khata_activity;
create policy khata_activity_select_own on public.khata_activity for select using (auth.uid() = user_id);
revoke all on table public.khata_activity from anon, authenticated;
grant select, insert on table public.khata_activity to service_role;

commit;
