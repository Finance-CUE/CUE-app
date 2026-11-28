-- Delete account: removing a user removes everything they saved.
--
-- Deleting the login (auth.users) cascades to public.users (009) and from there
-- through every user_id column. But some links between the user's own rows
-- protect against deletes (an account used by transactions, a group member used
-- by expense shares, ...), and inside one cascade Postgres can reach a protected
-- row before the rows that use it, so the cascade fails.
--
-- delete_user_data removes the user's rows in a safe order (what uses a row goes
-- before the row), in one transaction, then the backend deletes the login, whose
-- cascade has nothing left that can block it. Protection for everyday deletes
-- (archiving an account that is still in use, removing a member with expenses)
-- is unchanged.
--
-- Run in the Supabase SQL editor after 015_insights.sql, before deploying the
-- backend that offers Delete account. Idempotent - safe to re-run.

begin;

create or replace function public.delete_user_data(p_user uuid) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Entries first: they point at accounts, Khata, groups and scheduled items.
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

revoke execute on function public.delete_user_data(uuid) from public, anon, authenticated;
grant execute on function public.delete_user_data(uuid) to service_role;

commit;
