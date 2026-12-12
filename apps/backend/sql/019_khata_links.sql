-- Khata S1: shared links.
--
--   share_links      a long, unguessable link to one person's balance with the
--                    user, or to one group. Anyone with the link can look, tap
--                    "I've paid" or "Something's wrong"; nobody can change the
--                    numbers. Turning a link off or replacing it sets revoked_at.
--   link_responses   what someone did on a link: "I've paid" (waits for the
--                    user to Confirm or say Not received) or "Something's
--                    wrong" (a note for the user). A confirmed payment is
--                    recorded by the app through the usual payment sheet.
--   users.upi_id     the user's UPI ID, for the "Pay by UPI" button on their
--                    links. No money goes through CUE.
--
-- Run in the Supabase SQL editor after 018_khata_reminders.sql, before deploying
-- the backend that uses it. Idempotent - safe to re-run.
--
-- Deleting an account needs no change: links and responses go with the user's
-- row (cascade), group links with their group.

begin;

alter table public.users add column if not exists upi_id text
  check (upi_id is null or upi_id ~ '^[A-Za-z0-9._-]{2,256}@[A-Za-z]{2,64}$');

create table if not exists public.share_links (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references public.users (id) on delete cascade,
  -- 32 url-safe characters from the backend's secrets module.
  token       text        not null unique check (char_length(token) between 32 and 64),
  scope       text        not null check (scope in ('person', 'group')),
  person      text        check (person is null or char_length(btrim(person)) between 1 and 60),
  group_id    uuid,
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  constraint share_links_target check (
    (scope = 'person' and person is not null and group_id is null)
    or (scope = 'group' and group_id is not null and person is null)
  ),
  constraint share_links_group_fk foreign key (group_id, user_id)
    references public.groups (id, user_id) on delete cascade
);

create index if not exists share_links_user_idx on public.share_links (user_id, created_at desc);

create table if not exists public.link_responses (
  id           uuid        primary key default gen_random_uuid(),
  user_id      uuid        not null references public.users (id) on delete cascade,
  link_id      uuid        not null references public.share_links (id) on delete cascade,
  kind         text        not null check (kind in ('paid', 'wrong')),
  -- Who is speaking: the person on a person link; the payer on a group link
  -- ("I've paid" on a Settle up row), or the name they typed, if any.
  person       text        check (person is null or char_length(btrim(person)) between 1 and 60),
  from_member  uuid,
  to_member    uuid,
  amount_paise bigint      check (amount_paise is null or amount_paise > 0),
  note         text        check (note is null or char_length(note) <= 300),
  status       text        not null default 'pending'
                           check (status in ('pending', 'confirmed', 'rejected', 'dismissed')),
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz,
  constraint link_responses_paid check (kind <> 'paid' or amount_paise is not null)
);

create index if not exists link_responses_user_idx
  on public.link_responses (user_id, created_at desc) where status = 'pending';
create index if not exists link_responses_link_idx on public.link_responses (link_id, status);

alter table public.share_links enable row level security;
alter table public.link_responses enable row level security;
drop policy if exists share_links_select_own on public.share_links;
create policy share_links_select_own on public.share_links for select using (auth.uid() = user_id);
drop policy if exists link_responses_select_own on public.link_responses;
create policy link_responses_select_own on public.link_responses for select using (auth.uid() = user_id);
revoke all on table public.share_links, public.link_responses from anon, authenticated;
grant select, insert, update on table public.share_links, public.link_responses to service_role;

commit;
