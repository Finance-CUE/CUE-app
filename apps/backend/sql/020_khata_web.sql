-- Khata S2: Khata on the web.
--
-- Groups stay stored under the CUE user who made them. People in a group can
-- now sign in on the web (khata.cuemoney.in), claim their name, and once the
-- creator approves, add and edit expenses and record payments.
--
--   group_members.linked_user_id   the CUE login that claimed this name.
--   group_expenses.recorded_by     the member who added it (null: the creator).
--   group_settlements.recorded_by  the same, for payments.
--   khata_activity.by_member       who made an edit, delete or restore.
--   link_responses                 now also holds, for the creator to answer:
--                                  'join'     someone claims a name (Approve / Decline)
--                                  'account'  an expense or payment of the creator's
--                                             own money was added on the web; it
--                                             waits for them to pick the account.
--
-- Run in the Supabase SQL editor after 019_khata_links.sql, before deploying the
-- backend that uses it. Idempotent - safe to re-run.

begin;

alter table public.group_members
  add column if not exists linked_user_id uuid references public.users (id) on delete set null;
create unique index if not exists group_members_linked_uidx
  on public.group_members (group_id, linked_user_id) where linked_user_id is not null;
create index if not exists group_members_linked_idx
  on public.group_members (linked_user_id) where linked_user_id is not null;

alter table public.group_expenses add column if not exists recorded_by uuid;
alter table public.group_settlements add column if not exists recorded_by uuid;
alter table public.khata_activity add column if not exists by_member uuid;

alter table public.link_responses alter column link_id drop not null;
alter table public.link_responses add column if not exists group_id uuid;
alter table public.link_responses
  add column if not exists requester_id uuid references public.users (id) on delete cascade;
alter table public.link_responses add column if not exists expense_id uuid;
alter table public.link_responses add column if not exists settlement_id uuid;

alter table public.link_responses drop constraint if exists link_responses_kind_check;
alter table public.link_responses add constraint link_responses_kind_check
  check (kind in ('paid', 'wrong', 'join', 'account'));
alter table public.link_responses drop constraint if exists link_responses_place;
alter table public.link_responses add constraint link_responses_place
  check (link_id is not null or group_id is not null);
alter table public.link_responses drop constraint if exists link_responses_join;
alter table public.link_responses add constraint link_responses_join
  check (kind <> 'join' or (requester_id is not null and from_member is not null and group_id is not null));
alter table public.link_responses drop constraint if exists link_responses_account;
alter table public.link_responses add constraint link_responses_account
  check (kind <> 'account' or ((expense_id is null) <> (settlement_id is null) and group_id is not null));

create index if not exists link_responses_requester_idx
  on public.link_responses (requester_id, created_at desc) where requester_id is not null;

-- A payment of the creator's own money, added on the web, gets its account (and
-- the creator's ledger row) once they pick it. False if it is gone.
create or replace function public.set_settlement_account(
  p_user    uuid,
  p_id      uuid,
  p_account uuid,
  p_txns    jsonb
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.group_settlements;
  v_txn jsonb;
begin
  update public.group_settlements set account_id = p_account
  where id = p_id and user_id = p_user and deleted_at is null
  returning * into v_row;
  if not found then
    return false;
  end if;
  delete from public.transactions where group_settlement_id = p_id and user_id = p_user;
  for v_txn in select * from jsonb_array_elements(p_txns) loop
    insert into public.transactions (user_id, type, amount_paise, account_id, description,
                                     occurred_on, source, group_id, group_settlement_id)
    values (p_user, v_txn->>'type', (v_txn->>'amount_paise')::bigint, (v_txn->>'account_id')::uuid,
            v_txn->>'description', v_row.occurred_on, 'app', v_row.group_id, v_row.id);
  end loop;
  return true;
end;
$$;

revoke execute on function public.set_settlement_account(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.set_settlement_account(uuid, uuid, uuid, jsonb) to service_role;

commit;
