-- Khata K2: split a bill with one person, split a group expense by shares, and
-- choose per group whether Settle up shows the fewest payments.
--
-- A one-person split is one splits row plus its ledger rows and a Khata entry,
-- written together (spec flow C and "What each Khata entry does"):
--   I paid T, my share S      expense S + lend (T - S), both from my account;
--                             Khata entry: they owe me T - S
--   they paid T, my share S   expense S + borrow S, no account moves;
--                             Khata entry: I owe them S
-- The lend or borrow carries the Khata entry, so the person's one balance, the
-- payment button and net worth all count it like any other personal entry. The
-- expense carries split_id, so only my share is spending. Editing replaces the
-- rows; deleting is soft so Undo can restore it.
--
-- Run in the Supabase SQL editor after 016_account_deletion.sql, before
-- deploying the backend that uses it. Idempotent - safe to re-run.

begin;

-- 1. One-person splits ----------------------------------------------------------------

create table if not exists public.splits (
  id              uuid        primary key default gen_random_uuid(),
  user_id         uuid        not null references public.users (id) on delete cascade,
  client_key      uuid        not null,
  person          text        not null check (char_length(btrim(person)) between 1 and 60),
  description     text        not null check (char_length(btrim(description)) between 1 and 80),
  category        text        not null check (category in (
    'food_delivery', 'groceries', 'transport', 'shopping', 'bills', 'subscriptions',
    'entertainment', 'health', 'education', 'travel', 'personal_care', 'other')),
  amount_paise    bigint      not null check (amount_paise between 1 and 10000000000),
  paid_by_me      boolean     not null,
  method          text        not null check (method in ('equal', 'theirs', 'shares')),
  my_share_paise  bigint      not null check (my_share_paise >= 0),
  -- Shares only (for example 2 for a couple): each side's weight.
  my_weight       int         check (my_weight between 1 and 99),
  their_weight    int         check (their_weight between 1 and 99),
  -- The user's account when they paid; null when the other person did.
  account_id      uuid,
  occurred_on     date        not null,
  note            text        check (note is null or char_length(note) <= 120),
  khata_entry_id  uuid,
  deleted_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (user_id, client_key),
  unique (id, user_id),
  constraint splits_share_range check (my_share_paise < amount_paise or not paid_by_me),
  constraint splits_someone_owes check (paid_by_me or my_share_paise > 0),
  constraint splits_account_when_mine check (paid_by_me = (account_id is not null)),
  constraint splits_account_fk foreign key (account_id, user_id)
    references public.accounts (id, user_id) on delete restrict,
  -- Deleting the Khata entry (Person › Delete entry) removes the whole split.
  constraint splits_khata_fk foreign key (khata_entry_id, user_id)
    references public.khata_entries (id, user_id) on delete cascade
);

create index if not exists splits_user_idx on public.splits (user_id) where deleted_at is null;

alter table public.transactions add column if not exists split_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'transactions_split_fk') then
    alter table public.transactions add constraint transactions_split_fk
      foreign key (split_id, user_id) references public.splits (id, user_id) on delete cascade;
  end if;
end $$;

create index if not exists transactions_split_idx on public.transactions (split_id) where split_id is not null;

-- A split's rows: my share (expense) and the other side (lend or borrow). When the
-- other person paid, neither touches an account.
alter table public.transactions drop constraint if exists transactions_account_required;
alter table public.transactions add constraint transactions_account_required check (
  account_id is not null
  or source in ('migration', 'legacy')
  or (group_expense_id is not null and type in ('expense', 'borrow'))
  or (split_id is not null and type in ('expense', 'borrow'))
);

alter table public.transactions drop constraint if exists transactions_split_link;
alter table public.transactions add constraint transactions_split_link check (
  split_id is null
  or (type in ('expense', 'lend', 'borrow') and group_id is null)
);

-- Create (p_split has no id) or replace (it has one) a split with its Khata entry
-- and ledger rows. The backend works out the shares and rows (splits.py). A retry
-- of a create with the same client key returns the split already made. Returns
-- null when the split to replace is missing or deleted.
create or replace function public.put_split(
  p_user  uuid,
  p_split jsonb,
  p_txns  jsonb
) returns public.splits
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row       public.splits;
  v_txn       jsonb;
  v_mine      boolean := (p_split->>'paid_by_me')::boolean;
  v_my_share  bigint := (p_split->>'my_share_paise')::bigint;
  v_total     bigint := (p_split->>'amount_paise')::bigint;
  v_direction text := case when v_mine then 'lent' else 'borrowed' end;
  v_owed      bigint := case when v_mine then v_total - v_my_share else v_my_share end;
  v_entry     uuid;
begin
  if p_split->>'id' is null then
    select * into v_row from public.splits
    where user_id = p_user and client_key = (p_split->>'client_key')::uuid;
    if found then
      return v_row;
    end if;
    insert into public.khata_entries (user_id, direction, person, amount_paise, note)
    values (p_user, v_direction, btrim(p_split->>'person'), v_owed, btrim(p_split->>'description'))
    returning id into v_entry;
    insert into public.splits (user_id, client_key, person, description, category, amount_paise, paid_by_me,
                               method, my_share_paise, my_weight, their_weight, account_id, occurred_on,
                               note, khata_entry_id)
    values (p_user, (p_split->>'client_key')::uuid, btrim(p_split->>'person'), btrim(p_split->>'description'),
            p_split->>'category', v_total, v_mine, p_split->>'method', v_my_share,
            (p_split->>'my_weight')::int, (p_split->>'their_weight')::int, (p_split->>'account_id')::uuid,
            (p_split->>'occurred_on')::date, nullif(p_split->>'note', ''), v_entry)
    returning * into v_row;
  else
    update public.splits set
      person = btrim(p_split->>'person'),
      description = btrim(p_split->>'description'),
      category = p_split->>'category',
      amount_paise = v_total,
      paid_by_me = v_mine,
      method = p_split->>'method',
      my_share_paise = v_my_share,
      my_weight = (p_split->>'my_weight')::int,
      their_weight = (p_split->>'their_weight')::int,
      account_id = (p_split->>'account_id')::uuid,
      occurred_on = (p_split->>'occurred_on')::date,
      note = nullif(p_split->>'note', ''),
      updated_at = now()
    where id = (p_split->>'id')::uuid and user_id = p_user and deleted_at is null
    returning * into v_row;
    if not found then
      return null;
    end if;
    update public.khata_entries set
      direction = v_direction, person = v_row.person, amount_paise = v_owed, note = v_row.description
    where id = v_row.khata_entry_id and user_id = p_user;
    -- Only the split's own rows; repayments against the entry stay.
    delete from public.transactions where split_id = v_row.id and user_id = p_user;
    v_entry := v_row.khata_entry_id;
  end if;

  for v_txn in select * from jsonb_array_elements(p_txns) loop
    insert into public.transactions (user_id, type, amount_paise, account_id, category, description,
                                     khata_entry_id, occurred_on, source, split_id)
    values (p_user, v_txn->>'type', (v_txn->>'amount_paise')::bigint, (v_txn->>'account_id')::uuid,
            v_txn->>'category', v_txn->>'description',
            case when v_txn->>'type' in ('lend', 'borrow') then v_entry end,
            v_row.occurred_on, 'app', v_row.id);
  end loop;

  return v_row;
end;
$$;

-- Delete (p_deleted true) or Undo (false) a split with its ledger rows. The
-- Khata entry is closed while deleted, so it leaves the open lists.
create or replace function public.set_split_deleted(
  p_user    uuid,
  p_id      uuid,
  p_deleted boolean
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stamp timestamptz := case when p_deleted then now() end;
  v_entry uuid;
begin
  update public.splits set deleted_at = v_stamp
  where id = p_id and user_id = p_user and (deleted_at is null) = p_deleted
  returning khata_entry_id into v_entry;
  if not found then
    return false;
  end if;
  update public.transactions set deleted_at = v_stamp where split_id = p_id and user_id = p_user;
  update public.khata_entries set settled_at = v_stamp where id = v_entry and user_id = p_user;
  return true;
end;
$$;


-- 2. Groups: split by shares, and the fewest-payments switch --------------------------

alter table public.groups add column if not exists simplify boolean not null default true;

alter table public.group_expenses drop constraint if exists group_expenses_split_check;
alter table public.group_expenses add constraint group_expenses_split_check
  check (split in ('equal', 'exact', 'shares'));

alter table public.group_expense_shares add column if not exists weight int;
alter table public.group_expense_shares drop constraint if exists group_expense_shares_weight_check;
alter table public.group_expense_shares add constraint group_expense_shares_weight_check
  check (weight is null or weight between 1 and 99);

-- As in 014, now also storing each member's weight for a split by shares.
create or replace function public.put_group_expense(
  p_user    uuid,
  p_expense jsonb,
  p_shares  jsonb,
  p_txns    jsonb
) returns public.group_expenses
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.group_expenses;
  v_txn jsonb;
begin
  if p_expense->>'id' is null then
    select * into v_row from public.group_expenses
    where user_id = p_user and client_key = (p_expense->>'client_key')::uuid;
    if found then
      return v_row;
    end if;
    insert into public.group_expenses (user_id, client_key, group_id, description, category, amount_paise,
                                       paid_by, split, occurred_on, note, account_id)
    values (p_user, (p_expense->>'client_key')::uuid, (p_expense->>'group_id')::uuid,
            btrim(p_expense->>'description'), p_expense->>'category', (p_expense->>'amount_paise')::bigint,
            (p_expense->>'paid_by')::uuid, p_expense->>'split', (p_expense->>'occurred_on')::date,
            nullif(p_expense->>'note', ''), (p_expense->>'account_id')::uuid)
    returning * into v_row;
  else
    update public.group_expenses set
      description = btrim(p_expense->>'description'),
      category = p_expense->>'category',
      amount_paise = (p_expense->>'amount_paise')::bigint,
      paid_by = (p_expense->>'paid_by')::uuid,
      split = p_expense->>'split',
      occurred_on = (p_expense->>'occurred_on')::date,
      note = nullif(p_expense->>'note', ''),
      account_id = (p_expense->>'account_id')::uuid,
      updated_at = now()
    where id = (p_expense->>'id')::uuid and user_id = p_user and deleted_at is null
    returning * into v_row;
    if not found then
      return null;
    end if;
    delete from public.group_expense_shares where expense_id = v_row.id;
    delete from public.transactions where group_expense_id = v_row.id and user_id = p_user;
  end if;

  insert into public.group_expense_shares (expense_id, member_id, share_paise, weight)
  select v_row.id, (s->>'member_id')::uuid, (s->>'share_paise')::bigint, (s->>'weight')::int
  from jsonb_array_elements(p_shares) s;

  for v_txn in select * from jsonb_array_elements(p_txns) loop
    insert into public.transactions (user_id, type, amount_paise, account_id, category, description,
                                     occurred_on, source, group_id, group_expense_id)
    values (p_user, v_txn->>'type', (v_txn->>'amount_paise')::bigint, (v_txn->>'account_id')::uuid,
            v_txn->>'category', v_txn->>'description', v_row.occurred_on, 'app',
            v_row.group_id, v_row.id);
  end loop;

  return v_row;
end;
$$;


-- 3. Delete account also removes splits (016, with splits before accounts) ------------

create or replace function public.delete_user_data(p_user uuid) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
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


-- 4. Lock everything down (same as the ledger) ----------------------------------------

alter table public.splits enable row level security;
drop policy if exists splits_select_own on public.splits;
create policy splits_select_own on public.splits for select using (auth.uid() = user_id);
revoke all on table public.splits from anon, authenticated;

revoke execute on function
  public.put_split(uuid, jsonb, jsonb),
  public.set_split_deleted(uuid, uuid, boolean),
  public.put_group_expense(uuid, jsonb, jsonb, jsonb),
  public.delete_user_data(uuid)
from public, anon, authenticated;

grant execute on function
  public.put_split(uuid, jsonb, jsonb),
  public.set_split_deleted(uuid, uuid, boolean),
  public.put_group_expense(uuid, jsonb, jsonb, jsonb),
  public.delete_user_data(uuid)
to service_role;

commit;
