-- v1.4 P0, ACCT-01: the last pieces of more than one bank account.
--
--   accounts.is_default    the account entry forms fall back to when there is
--                          no last-used one. At most one per user, never an
--                          archived one.
--   delete_empty_account   an account with no entries (only its opening
--                          balance) can be deleted; one with entries can only
--                          be archived, so its history stays.
--
-- Two rules change in the backend with this release (no SQL needed):
--   - an account can be archived with money in it: it leaves the pickers but
--     its balance still counts in net worth (tech spec ACCT-01);
--   - at most 10 open accounts.
--
-- Run in the Supabase SQL editor after 023_app_events.sql, before deploying the
-- backend that uses it. Idempotent - safe to re-run.

begin;

alter table public.accounts add column if not exists is_default boolean not null default false;

create unique index if not exists accounts_one_default_uidx
  on public.accounts (user_id) where is_default and archived_at is null;

-- Make one account the default (and no other). False if it is gone or archived.
create or replace function public.set_default_account(p_user uuid, p_id uuid) returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.accounts where id = p_id and user_id = p_user and archived_at is null
  ) then
    return false;
  end if;
  update public.accounts set is_default = false where user_id = p_user and is_default and id <> p_id;
  update public.accounts set is_default = true where id = p_id and user_id = p_user;
  return true;
end;
$$;

-- 'deleted', 'has_entries' (anything but its opening balance), 'in_use' (a
-- scheduled payment, Goal Jar, split or group entry points at it) or 'not_found'.
create or replace function public.delete_empty_account(p_user uuid, p_id uuid) returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.accounts where id = p_id and user_id = p_user) then
    return 'not_found';
  end if;
  if exists (
    select 1 from public.transactions
    where user_id = p_user and (account_id = p_id or to_account_id = p_id)
      and type <> 'opening' and deleted_at is null
  ) then
    return 'has_entries';
  end if;
  begin
    -- The opening balance, and entries deleted earlier (kept only for Undo).
    delete from public.transactions
    where user_id = p_user and (account_id = p_id or to_account_id = p_id);
    delete from public.accounts where id = p_id and user_id = p_user;
  exception when foreign_key_violation or restrict_violation then
    return 'in_use';
  end;
  return 'deleted';
end;
$$;

revoke execute on function public.set_default_account(uuid, uuid) from public, anon, authenticated;
grant execute on function public.set_default_account(uuid, uuid) to service_role;
revoke execute on function public.delete_empty_account(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_empty_account(uuid, uuid) to service_role;

commit;
