import { useCallback, useState } from 'react';
import { Alert } from 'react-native';

import { toErrorMessage } from '@/lib/api';
import { Toast, type ToastMessage } from '../components/Toast';
import { toISODate } from '../dates';
import { useGroups, useKhataPeople, useResolveLinkResponse, useSetGroupEntryDeleted, useToday } from '../hooks';
import { confirmPreset } from '../s1';
import { KhataSheet } from '../sheets/KhataSheet';
import { RemindSheet } from '../sheets/RemindSheet';
import { ShareLinkSheet } from '../sheets/ShareLinkSheet';
import { SplitSheet, type SplitTarget } from '../sheets/SplitSheet';
import type { Account, Direction, GroupDetail, GroupExpense, KhataPerson, LinkResponse, LinkTarget } from '../types';
import { GroupExpenseSheet } from './GroupExpenseSheet';
import { GroupFormSheet } from './GroupFormSheet';
import { SettlementSheet, type SettlementPreset } from './SettlementSheet';

type Open =
  | { name: 'khata'; direction: Direction; prefill?: { person?: string; known?: boolean; amountPaise?: number; accountId?: string | null; occurredOn?: string } }
  | { name: 'expense'; groupId: string | null; expense: GroupExpense | null }
  // responseId: Confirm on "I've paid" (S1); saving the payment answers it.
  | { name: 'settle'; preset: SettlementPreset | null; responseId?: string }
  | { name: 'group'; detail: GroupDetail | null }
  | { name: 'split'; target: NonNullable<SplitTarget> }
  | { name: 'remind'; person: KhataPerson }
  | { name: 'share'; target: LinkTarget; groupName: string | null }
  | null;

/**
 * Shared money's sheets (spec P3), used by Quick Add, Khata and the group
 * screen: Lend, Borrow, Group Expense, Settlement, New / Edit group and (K2) a
 * split with one person, (K3) a reminder, (S1) a shared link and Confirm on
 * "I've paid", with a
 * 5-second Undo after deleting a group expense. One sheet at a time. Render
 * `elements` once, outside any scroll view.
 */
export function useSharedFlows({ accounts, onGroupCreated }: { accounts: Account[]; onGroupCreated?: (id: string) => void }) {
  const [open, setOpen] = useState<Open>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const clearToast = useCallback(() => setToast(null), []);
  const groups = useGroups().data?.groups ?? [];
  // One balance per person (Khata K1): the payment sheet reads the same figures as Khata.
  const people = useKhataPeople(toISODate(useToday())).data?.people ?? [];
  const setDeleted = useSetGroupEntryDeleted();
  const resolve = useResolveLinkResponse();
  const close = () => setOpen(null);
  const done = (text: string) => setToast({ id: `shared:${Date.now()}`, text });

  const deleteExpense = (e: GroupExpense) =>
    Alert.alert(`Delete ${e.description}?`, 'Everyone\'s balance in the group will update.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await setDeleted.mutateAsync({ kind: 'expenses', id: e.id, deleted: true });
          } catch (err) {
            done(toErrorMessage(err, "Couldn't delete it. Please try again."));
            return;
          }
          close();
          setToast({
            id: `gx-del:${e.id}:${Date.now()}`,
            text: 'Deleted',
            action: { label: 'Undo', onPress: () => void setDeleted.mutateAsync({ kind: 'expenses', id: e.id, deleted: false }).catch(() => undefined) },
          });
        },
      },
    ]);

  const elements = (
    <>
      <KhataSheet
        visible={open?.name === 'khata'}
        initialDirection={open?.name === 'khata' ? open.direction : 'lent'}
        prefill={open?.name === 'khata' ? (open.prefill ?? null) : null}
        onClose={close}
      />
      <GroupExpenseSheet
        visible={open?.name === 'expense'}
        groupId={open?.name === 'expense' ? open.groupId : null}
        expense={open?.name === 'expense' ? open.expense : null}
        groups={groups}
        accounts={accounts}
        onClose={close}
        onSaved={done}
        onDelete={deleteExpense}
      />
      <SettlementSheet
        visible={open?.name === 'settle'}
        preset={open?.name === 'settle' ? open.preset : null}
        people={people}
        groups={groups}
        accounts={accounts}
        onClose={close}
        onDone={(text) => {
          const id = open?.name === 'settle' ? open.responseId : undefined;
          // Recorded: "I've paid" is answered. If that note fails, the row just stays to clear later.
          if (id) void resolve.mutateAsync({ id, status: 'confirmed' }).catch(() => undefined);
          done(text);
        }}
      />
      <GroupFormSheet
        visible={open?.name === 'group'}
        detail={open?.name === 'group' ? open.detail : null}
        onClose={close}
        onSaved={(text, id) => {
          done(text);
          if (open?.name === 'group' && !open.detail) onGroupCreated?.(id);
        }}
      />
      <SplitSheet
        target={open?.name === 'split' ? open.target : null}
        accounts={accounts}
        onClose={close}
        onDone={(text, undo) => setToast({ id: `split:${Date.now()}`, text, ...(undo ? { action: { label: 'Undo', onPress: undo } } : {}) })}
      />
      <RemindSheet person={open?.name === 'remind' ? open.person : null} onClose={close} onSent={done} />
      <ShareLinkSheet
        target={open?.name === 'share' ? open.target : null}
        groupName={open?.name === 'share' ? open.groupName : null}
        onClose={close}
        onDone={done}
      />
      <Toast toast={toast} onDone={clearToast} />
    </>
  );

  return {
    openLend: (direction: Direction = 'lent', prefill?: { person?: string; known?: boolean; amountPaise?: number; accountId?: string | null; occurredOn?: string }) =>
      setOpen({ name: 'khata', direction, prefill }),
    openGroupExpense: (groupId: string | null = null, expense: GroupExpense | null = null) => setOpen({ name: 'expense', groupId, expense }),
    openSettlement: (preset: SettlementPreset | null = null) => setOpen({ name: 'settle', preset }),
    openGroupForm: (detail: GroupDetail | null = null) => setOpen({ name: 'group', detail }),
    /** Khata K2: a new split with this person, or edit one. */
    openSplit: (target: NonNullable<SplitTarget>) => setOpen({ name: 'split', target }),
    /** Khata K3: remind someone who owes you, on WhatsApp or SMS. */
    openRemind: (person: KhataPerson) => setOpen({ name: 'remind', person }),
    /** A short message at the bottom of the screen. */
    notify: done,
    /** Khata S1: a link to this person's balance or this group. */
    openShareLink: (target: LinkTarget, groupName: string | null = null) => setOpen({ name: 'share', target, groupName }),
    /** Khata S1: Confirm on "I've paid" opens the payment sheet, filled in. */
    openConfirm: (r: LinkResponse) => {
      const preset = confirmPreset(r, people);
      if (!preset) {
        Alert.alert('Record it yourself', `${r.person ?? 'They'} isn't in your Khata with anything open. Add the payment from Khata if it's right.`);
        return;
      }
      setOpen({ name: 'settle', preset, responseId: r.id });
    },
    deleteSettlement: async (id: string) => {
      try {
        await setDeleted.mutateAsync({ kind: 'settlements', id, deleted: true });
      } catch (err) {
        done(toErrorMessage(err, "Couldn't delete it. Please try again."));
        return;
      }
      setToast({
        id: `gs-del:${id}:${Date.now()}`,
        text: 'Settlement deleted',
        action: { label: 'Undo', onPress: () => void setDeleted.mutateAsync({ kind: 'settlements', id, deleted: false }).catch(() => undefined) },
      });
    },
    hasGroups: groups.length > 0,
    anyOpen: open !== null,
    elements,
  };
}
