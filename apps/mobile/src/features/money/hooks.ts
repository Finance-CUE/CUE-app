import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import * as moneyApi from '@/features/money/api';
import { toISODate } from '@/features/money/dates';
import type { CashFlowPeriod } from '@/features/money/types';

/**
 * The current date, moved on when the app resumes on a new local calendar day.
 * Tab screens stay mounted, and React Compiler can freeze a `new Date()` made
 * during render. The time of day is whenever the day last changed: do not read it.
 */
export function useToday(): Date {
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      const now = new Date();
      setToday((prev) => (toISODate(prev) === toISODate(now) ? prev : now));
    });
    return () => sub.remove();
  }, []);
  return today;
}

export const useSpends = (start: string, end: string) =>
  useQuery({
    queryKey: ['money', 'spends', start, end],
    queryFn: () => moneyApi.fetchSpends(start, end),
  });

export const useSummary = (enabled = true) =>
  useQuery({ queryKey: ['money', 'summary'], queryFn: moneyApi.fetchSummary, enabled });

export const useAccounts = (today: string, enabled = true) =>
  useQuery({
    queryKey: ['money', 'accounts', today],
    queryFn: () => moneyApi.fetchAccounts(today),
    enabled,
  });

export const useAccountDetail = (id: string, today: string) =>
  useQuery({
    queryKey: ['money', 'account', id, today],
    queryFn: () => moneyApi.fetchAccountDetail(id, today),
  });

export const useNetWorth = (today: string) =>
  useQuery({ queryKey: ['money', 'net-worth', today], queryFn: () => moneyApi.fetchNetWorth(today) });

export const useTransactions = (start: string, end: string, enabled = true, recurring = false) =>
  useQuery({
    queryKey: ['money', 'transactions', start, end, recurring],
    queryFn: () => moneyApi.fetchTransactions(start, end, recurring),
    enabled,
  });

// P1 ------------------------------------------------------------------------------

export const useScheduled = (today: string) =>
  useQuery({ queryKey: ['money', 'scheduled', today], queryFn: () => moneyApi.fetchScheduled(today) });

export const useDues = (start: string, end: string, openBefore = false, enabled = true) =>
  useQuery({
    queryKey: ['money', 'dues', start, end, openBefore],
    queryFn: () => moneyApi.fetchDues(start, end, openBefore),
    enabled,
  });

export const useMonth = (today: string) =>
  useQuery({ queryKey: ['money', 'month', today], queryFn: () => moneyApi.fetchMonth(today) });

export const useMonths = (today: string, count = 6) =>
  useQuery({ queryKey: ['money', 'months', today, count], queryFn: () => moneyApi.fetchMonths(today, count) });

export const useCashFlow = (period: CashFlowPeriod, on: string, today: string) =>
  useQuery({
    queryKey: ['money', 'cash-flow', period, on, today],
    queryFn: () => moneyApi.fetchCashFlow(period, on, today),
    // Switching tabs keeps the last chart on screen instead of blanking it.
    placeholderData: (prev) => prev,
  });

export const useNetWorthHistory = (today: string, days: number) =>
  useQuery({
    queryKey: ['money', 'net-worth-history', today, days],
    queryFn: () => moneyApi.fetchNetWorthHistory(today, days),
    placeholderData: (prev) => prev,
  });

export const useNote = (today: string) =>
  useQuery({ queryKey: ['money', 'note', today], queryFn: () => moneyApi.fetchNote(today) });

export const useMerchantCategories = (enabled = true) =>
  useQuery({ queryKey: ['money', 'merchant-categories'], queryFn: moneyApi.fetchMerchantCategories, enabled });

export const useGroups = (enabled = true) =>
  useQuery({ queryKey: ['money', 'groups'], queryFn: moneyApi.fetchGroups, enabled });

export const useGroup = (id: string | null) =>
  useQuery({ queryKey: ['money', 'group', id], queryFn: () => moneyApi.fetchGroup(id ?? ''), enabled: id !== null });

/** Khata K3: the group's Activity tab. */
export const useGroupActivity = (id: string | null, enabled = true) =>
  useQuery({
    queryKey: ['money', 'group-activity', id],
    queryFn: () => moneyApi.fetchGroupActivity(id ?? ''),
    enabled: enabled && id !== null,
  });

// Khata S1: shared links. Under ['money'], so every save refreshes them too.
export const useLinks = () => useQuery({ queryKey: ['money', 'links'], queryFn: moneyApi.fetchLinks });

/** What people said on links; checked again whenever the app comes back. */
export const useLinkResponses = () =>
  useQuery({ queryKey: ['money', 'link-responses'], queryFn: moneyApi.fetchLinkResponses, refetchOnWindowFocus: true });

export const useUpi = () => useQuery({ queryKey: ['money', 'upi'], queryFn: moneyApi.fetchUpi });

export const useJars = (today: string) =>
  useQuery({ queryKey: ['money', 'jars', today], queryFn: () => moneyApi.fetchJars(today) });

export const useJar = (id: string, today: string) =>
  useQuery({ queryKey: ['money', 'jar', id, today], queryFn: () => moneyApi.fetchJar(id, today) });

export const usePosition = (on: string | null) =>
  useQuery({
    queryKey: ['money', 'position', on],
    queryFn: () => moneyApi.fetchPosition(on ?? ''),
    enabled: on !== null,
  });

/** True once `pending` has lasted `ms`: the server may be waking from sleep (spec, states). */
export function useSlow(pending: boolean, ms = 6000): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!pending) {
      setSlow(false);
      return;
    }
    const t = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(t);
  }, [pending, ms]);
  return slow;
}

export const useKhata = () =>
  useQuery({ queryKey: ['money', 'khata'], queryFn: moneyApi.fetchKhata });

/** Khata K1: one balance per person; the same figures as the net worth rows. */
export const useKhataPeople = (today: string) =>
  useQuery({ queryKey: ['money', 'khata-people', today], queryFn: () => moneyApi.fetchKhataPeople(today) });

/** Khata K2: the Person screen. */
export const usePerson = (name: string | null, today: string) =>
  useQuery({
    queryKey: ['money', 'person', name, today],
    queryFn: () => moneyApi.fetchPerson(name ?? '', today),
    enabled: !!name,
  });

export const useSplit = (id: string | null) =>
  useQuery({ queryKey: ['money', 'split', id], queryFn: () => moneyApi.fetchSplit(id ?? ''), enabled: id !== null });

export const useTrend = (today: string) =>
  useQuery({ queryKey: ['money', 'trend', today], queryFn: () => moneyApi.fetchTrend(today) });

export const useNudges = () =>
  useQuery({ queryKey: ['profile', 'nudges'], queryFn: moneyApi.fetchNudges });

export const useNudgePlan = (enabled = true) =>
  useQuery({ queryKey: ['money', 'nudge-plan'], queryFn: moneyApi.fetchNudgePlan, enabled });

/** v1.4 P2: You › Notifications. */
export const useInbox = () => useQuery({ queryKey: ['money', 'inbox'], queryFn: moneyApi.fetchInbox });

/** retry: 0 so a timeout never silently double-posts; success refreshes all money data. */
function useMoneyMutation<TVars, TData>(fn: (vars: TVars) => Promise<TData>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    retry: 0,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['money'] }),
  });
}

export const useAddKhata = () => useMoneyMutation(moneyApi.addKhata);
export const useAddAccount = () => useMoneyMutation(moneyApi.addAccount);
export const useUpdateAccount = () => useMoneyMutation(moneyApi.updateAccount);
export const useArchiveAccount = () => useMoneyMutation(moneyApi.archiveAccount);
export const useUnarchiveAccount = () => useMoneyMutation(moneyApi.unarchiveAccount);
export const useMakeDefaultAccount = () => useMoneyMutation(moneyApi.makeDefaultAccount);
export const useDeleteAccount = () => useMoneyMutation(moneyApi.deleteAccount);
export const useAdjustBalance = () => useMoneyMutation(moneyApi.adjustBalance);
export const useAddTransaction = () => useMoneyMutation(moneyApi.addTransaction);
export const useDeleteTransaction = () => useMoneyMutation(moneyApi.deleteTransaction);
export const useUpdateTransaction = () => useMoneyMutation(moneyApi.updateTransaction);
export const useRestoreTransaction = () => useMoneyMutation(moneyApi.restoreTransaction);
export const useSettleKhata = () => useMoneyMutation(moneyApi.settleKhata);
export const useDeleteKhata = () => useMoneyMutation(moneyApi.deleteKhata);
export const useDismissNote = () => useMoneyMutation(moneyApi.dismissNote);
export const useFixCategory = () => useMoneyMutation(moneyApi.fixCategory);
export const useAskCue = () => useMutation({ mutationFn: moneyApi.askCue, retry: 0 });
export const useSettlePerson = () => useMoneyMutation(moneyApi.settlePerson);
export const useSendReminder = () => useMoneyMutation(moneyApi.sendReminder);
export const useShareLink = () => useMoneyMutation(moneyApi.shareLink);
export const useReplaceLink = () => useMoneyMutation(moneyApi.replaceLink);
export const useTurnOffLink = () => useMoneyMutation(moneyApi.turnOffLink);
export const useResolveLinkResponse = () => useMoneyMutation(moneyApi.resolveLinkResponse);
export const usePickResponseAccount = () => useMoneyMutation(moneyApi.pickResponseAccount);
export const useUnlinkGroupMember = () => useMoneyMutation(moneyApi.unlinkGroupMember);
export const useSaveUpi = () => useMoneyMutation(moneyApi.saveUpi);
export const useCreateGroup = () => useMoneyMutation(moneyApi.createGroup);
export const useUpdateGroup = () => useMoneyMutation(moneyApi.updateGroup);
export const useArchiveGroup = () => useMoneyMutation(moneyApi.archiveGroup);
export const useAddGroupExpense = () => useMoneyMutation(moneyApi.addGroupExpense);
export const useEditGroupExpense = () => useMoneyMutation(moneyApi.editGroupExpense);
export const useSetGroupEntryDeleted = () => useMoneyMutation(moneyApi.setGroupEntryDeleted);
export const useAddGroupSettlement = () => useMoneyMutation(moneyApi.addGroupSettlement);
export const useAddSplit = () => useMoneyMutation(moneyApi.addSplit);
export const useEditSplit = () => useMoneyMutation(moneyApi.editSplit);
export const useSetSplitDeleted = () => useMoneyMutation(moneyApi.setSplitDeleted);
export const useCreateJar = () => useMoneyMutation(moneyApi.createJar);
export const useUpdateJar = () => useMoneyMutation(moneyApi.updateJar);
export const useMoveJar = () => useMoneyMutation(moneyApi.moveJar);
export const useUndoJarMove = () => useMoneyMutation(moneyApi.undoJarMove);
export const useAnswerContribution = () => useMoneyMutation(moneyApi.answerContribution);
export const useJarAction = () => useMoneyMutation(moneyApi.jarAction);
export const useAddScheduled = () => useMoneyMutation(moneyApi.addScheduled);
export const useUpdateScheduled = () => useMoneyMutation(moneyApi.updateScheduled);
export const useCancelScheduled = () => useMoneyMutation(moneyApi.cancelScheduled);
export const usePayScheduled = () => useMoneyMutation(moneyApi.payScheduled);
export const useSkipScheduled = () => useMoneyMutation(moneyApi.skipScheduled);
export const useUnskipScheduled = () => useMoneyMutation(moneyApi.unskipScheduled);

export function useSaveNudges() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: moneyApi.putNudges,
    retry: 0,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['profile', 'nudges'] }),
        queryClient.invalidateQueries({ queryKey: ['money', 'nudge-plan'] }),
      ]),
  });
}
