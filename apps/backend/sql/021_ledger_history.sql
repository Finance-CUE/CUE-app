-- v1.4 P0, DATA-02: when an entry happened, how it was logged, and its history.
--
--   transactions.occurred_at   the time of day it happened, when known. Set
--                              for entries dated today (to when they were
--                              saved); left empty for backdated ones, because a
--                              guessed time would invent late-evening spending.
--                              created_at stays "when it was logged".
--   transactions.version       1 when saved, +1 on every change.
--   transactions.source        now also says how it was logged: quick_add, ask,
--                              voice, receipt (sent by the app), and split,
--                              group, khata, scheduled (filled in here from the
--                              row itself). 'app' stays for older rows.
--   transaction_versions       the row as it was before each edit, delete,
--                              restore or replacement, so an edit never loses
--                              what was there. Written by triggers, so every
--                              write path (the API and the SQL functions)
--                              keeps history without changes of its own.
--
-- Run in the Supabase SQL editor after 020_khata_web.sql, before deploying the
-- backend that uses it. Idempotent - safe to re-run.
--
-- Deleting an account: delete_user_data (redefined below) removes the history
-- too, and versions also go with the user's row (cascade).

begin;

alter table public.transactions add column if not exists occurred_at timestamptz;
alter table public.transactions add column if not exists version int not null default 1;

alter table public.transactions drop constraint if exists transactions_source_check;
alter table public.transactions add constraint transactions_source_check check (source in (
  'app', 'migration', 'legacy',
  'quick_add', 'ask', 'voice', 'receipt',
  'split', 'group', 'khata', 'scheduled'
));

create table if not exists public.transaction_versions (
  id             uuid        primary key default gen_random_uuid(),
  user_id        uuid        not null references public.users (id) on delete cascade,
  -- No foreign key: the history outlives a row that is replaced.
  transaction_id uuid        not null,
  -- The version the row had before this change.
  version        int         not null,
  change         text        not null check (change in ('edited', 'deleted', 'restored', 'replaced')),
  row_before     jsonb       not null,
  changed_at     timestamptz not null default now()
);

create index if not exists transaction_versions_txn_idx
  on public.transaction_versions (transaction_id, version);
create index if not exists transaction_versions_user_idx
  on public.transaction_versions (user_id, changed_at desc);


-- 1. On insert: the time of day and where it came from ----------------------------

create or replace function public.transactions_before_insert() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.occurred_at is null and new.occurred_on = (now() at time zone 'Asia/Kolkata')::date then
    new.occurred_at := now();
  end if;
  if new.source = 'app' then
    new.source := case
      when new.split_id is not null then 'split'
      when new.group_id is not null then 'group'
      when new.schedule_id is not null then 'scheduled'
      when new.khata_entry_id is not null then 'khata'
      else 'app'
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists transactions_before_insert on public.transactions;
create trigger transactions_before_insert
  before insert on public.transactions
  for each row execute function public.transactions_before_insert();


-- 2. On update: keep the old row, bump the version -------------------------------

create or replace function public.transactions_before_update() returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_change text;
begin
  -- A save that changes nothing (or only the timestamps) is not a new version.
  if (to_jsonb(new) - array['updated_at', 'version', 'occurred_at'])
     = (to_jsonb(old) - array['updated_at', 'version', 'occurred_at']) then
    return new;
  end if;

  -- A new date: the old time of day no longer applies.
  if new.occurred_on is distinct from old.occurred_on
     and new.occurred_at is not distinct from old.occurred_at then
    new.occurred_at := case
      when new.occurred_on = (now() at time zone 'Asia/Kolkata')::date then now()
    end;
  end if;

  v_change := case
    when old.deleted_at is null and new.deleted_at is not null then 'deleted'
    when old.deleted_at is not null and new.deleted_at is null then 'restored'
    else 'edited'
  end;
  insert into public.transaction_versions (user_id, transaction_id, version, change, row_before)
  values (old.user_id, old.id, old.version, v_change, to_jsonb(old));
  new.version := old.version + 1;
  return new;
end;
$$;

drop trigger if exists transactions_before_update on public.transactions;
create trigger transactions_before_update
  before update on public.transactions
  for each row execute function public.transactions_before_update();


-- 3. On delete: splits and group expenses replace their rows on edit --------------
-- Skipped during delete account (delete_user_data sets cue.deleting_user), so
-- nothing is written for an account that is being removed.

create or replace function public.transactions_after_delete() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(current_setting('cue.deleting_user', true), '') <> old.user_id::text then
    insert into public.transaction_versions (user_id, transaction_id, version, change, row_before)
    values (old.user_id, old.id, old.version, 'replaced', to_jsonb(old));
  end if;
  return old;
end;
$$;

drop trigger if exists transactions_after_delete on public.transactions;
create trigger transactions_after_delete
  after delete on public.transactions
  for each row execute function public.transactions_after_delete();


-- Delete account (017's version): the trigger above stays quiet, and history goes too.
create or replace function public.delete_user_data(p_user uuid) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Tells the history trigger (section 3) not to keep copies of these rows.
  perform set_config('cue.deleting_user', p_user::text, true);

  -- Entries first: they point at accounts, Khata, splits, groups and scheduled items.
  delete from public.transactions where user_id = p_user;

  delete from public.jar_moves where user_id = p_user;
  delete from public.goal_jars where user_id = p_user;

  delete from public.group_expense_shares s
  using public.group_expenses e
  where s.expense_id = e.id and e.user_id = p_user;
  delete from public.group_settlements where user_id = p_user;
  delete from public.group_expenses where user_id = p_user;
  delete from public.group_members where user_id = p_user;
  delete from public.groups where user_id = p_user;

  delete from public.splits where user_id = p_user;
  delete from public.subscription_cycles where user_id = p_user;
  delete from public.subscriptions where user_id = p_user;
  delete from public.khata_entries where user_id = p_user;
  delete from public.accounts where user_id = p_user;

  delete from public.note_log where user_id = p_user;
  delete from public.merchant_categories where user_id = p_user;

  delete from public.transaction_versions where user_id = p_user;

  -- Tables from before the ledger, if they are still there.
  if to_regclass('public.spends') is not null then
    delete from public.spends where user_id = p_user;
  end if;
  if to_regclass('public.balance_history') is not null then
    delete from public.balance_history where user_id = p_user;
  end if;
  if to_regclass('public.starting_money') is not null then
    delete from public.starting_money where user_id = p_user;
  end if;
  if to_regclass('public.assets') is not null then
    delete from public.assets where user_id = p_user;
  end if;
end;
$$;


-- 4. Lock it down (same as the ledger) ---------------------------------------------

alter table public.transaction_versions enable row level security;
drop policy if exists transaction_versions_select_own on public.transaction_versions;
create policy transaction_versions_select_own on public.transaction_versions
  for select using (auth.uid() = user_id);
revoke all on table public.transaction_versions from anon, authenticated;
grant select, insert on table public.transaction_versions to service_role;

revoke execute on function public.transactions_before_insert() from public, anon, authenticated;
revoke execute on function public.transactions_after_delete() from public, anon, authenticated;
revoke execute on function public.transactions_before_update() from public, anon, authenticated;

commit;
