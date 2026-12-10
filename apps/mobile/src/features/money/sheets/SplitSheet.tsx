import { useEffect, useState } from 'react';
import { Alert, Text, TouchableOpacity } from 'react-native';

import { COLORS, FONT } from '@/features/money/palette';
import { toErrorMessage } from '@/lib/api';
import { newClientKey } from '../accounts';
import { ChipRow, PrimaryButton, TextField } from '../components/ui';
import { daysBefore, parseDisplayDate, toDisplayDate, toISODate } from '../dates';
import { paiseToInput, parseRupeesToPaise } from '../format';
import { useAddSplit, useEditSplit, useKhataPeople, useSetSplitDeleted, useSplit } from '../hooks';
import { needsNameChoice } from '../k3';
import { useRupees } from '../privacy';
import { EXPENSE_CATEGORIES, suggestExpenseCategory } from '../quickAdd/model';
import { splitErrors, splitLine, splitShares } from '../splits';
import type { Account } from '../types';
import { NAME_CHOICE_ERROR } from './NameMatch';
import { FieldError, FormError, Sheet, useGuardedSubmit } from './Sheet';
import { EMPTY_SPLIT, SplitFields, type SplitState } from './SplitFields';

type When = 'today' | 'yesterday' | 'other';
const WHEN: { value: When; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'other', label: 'Another day' },
];

/** What to open: an existing split to edit, or a new one with this person. */
export type SplitTarget = { id: string } | { person: string } | null;

/**
 * Split a bill with one person (Khata K2, flow C), outside Quick Add: "Split
 * with Megha" on the Person screen, and editing or deleting a split from its
 * row. Only my share is spending; the rest is what they owe me (or I owe them).
 */
export function SplitSheet({
  target,
  accounts,
  onClose,
  onDone,
}: {
  target: SplitTarget;
  accounts: Account[];
  onClose: () => void;
  /** A toast line, with Undo when there is something to undo. */
  onDone: (text: string, undo?: () => void) => void;
}) {
  const formatRupees = useRupees();
  const visible = target !== null;
  const editId = target && 'id' in target ? target.id : null;
  const presetPerson = target && 'person' in target ? target.person : null;
  const existing = useSplit(editId).data ?? null;
  const known = (useKhataPeople(toISODate(new Date())).data?.people ?? []).map((p) => p.name);
  const open = accounts.filter((a) => !a.archived);
  const add = useAddSplit();
  const edit = useEditSplit();
  const setDeleted = useSetSplitDeleted();
  const pending = add.isPending || edit.isPending || setDeleted.isPending;
  const { run, error } = useGuardedSubmit(visible, 'Not saved. Check your connection and try again.');
  const todayISO = toISODate(new Date());

  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [when, setWhen] = useState<When>('today');
  const [otherDate, setOtherDate] = useState('');
  const [note, setNote] = useState('');
  const [split, setSplit] = useState<SplitState>(EMPTY_SPLIT);
  const [tried, setTried] = useState(false);
  const [clientKey, setClientKey] = useState(newClientKey);
  const [ready, setReady] = useState(false);

  // Fill the form once per opening: from the split being edited, or blank for the person.
  useEffect(() => {
    if (!visible) {
      setReady(false);
      return;
    }
    if (ready || (editId && !existing)) return;
    const start = existing?.occurred_on ?? todayISO;
    setAmount(existing ? paiseToInput(existing.amount_paise) : '');
    setDescription(existing?.description ?? '');
    setCategory(existing?.category ?? null);
    setAccountId(existing?.account_id ?? open.find((a) => a.kind !== 'credit_card')?.id ?? open[0]?.id ?? null);
    setWhen(start === todayISO ? 'today' : start === daysBefore(new Date(), 1) ? 'yesterday' : 'other');
    setOtherDate(toDisplayDate(start));
    setNote(existing?.note ?? '');
    setSplit(
      existing
        ? {
            person: existing.person,
            paidByMe: existing.paid_by_me,
            method: existing.method,
            theirShare: paiseToInput(existing.their_share_paise),
            myWeight: existing.my_weight ?? 1,
            theirWeight: existing.their_weight ?? 1,
            confirmed: existing.person,
          }
        : { ...EMPTY_SPLIT, person: presetPerson ?? '', confirmed: presetPerson },
    );
    setTried(false);
    setClientKey(newClientKey());
    setReady(true);
  }, [visible, existing, editId, presetPerson, ready]);

  const paise = parseRupeesToPaise(amount);
  const date = when === 'today' ? todayISO : when === 'yesterday' ? daysBefore(new Date(), 1) : parseDisplayDate(otherDate);
  const theirShare = split.method === 'theirs' ? parseRupeesToPaise(split.theirShare) : null;
  const shares = paise ? splitShares(paise, split.method, split.paidByMe, theirShare, split.myWeight, split.theirWeight) : null;
  const chosenCategory = category ?? suggestExpenseCategory(description) ?? 'other';
  const errors: Partial<Record<'amount' | 'description' | 'person' | 'account' | 'date' | 'split', string>> = {
    ...splitErrors({ person: split.person, paidByMe: split.paidByMe, accountId, date }, todayISO),
  };
  if (!errors.person && needsNameChoice(split.person, known, split.confirmed)) errors.person = NAME_CHOICE_ERROR;
  if (!paise) errors.amount = 'Enter an amount above ₹0.';
  if (!description.trim()) errors.description = 'Say what it was for.';
  if (shares && 'error' in shares) errors.split = shares.error;
  const show = (f: keyof typeof errors) => (tried ? errors[f] : undefined);

  const save = () => {
    setTried(true);
    if (Object.keys(errors).length || !paise || !date || !shares || 'error' in shares) return;
    const input = {
      client_key: existing?.client_key ?? clientKey,
      person: split.person.trim(),
      description: description.trim(),
      category: chosenCategory,
      amount_paise: paise,
      paid_by_me: split.paidByMe,
      method: split.method,
      their_share_paise: split.method === 'theirs' ? theirShare : null,
      my_weight: split.method === 'shares' ? split.myWeight : null,
      their_weight: split.method === 'shares' ? split.theirWeight : null,
      account_id: split.paidByMe ? accountId : null,
      occurred_on: date,
      note: note.trim() || null,
    };
    void run(
      async () => {
        if (existing) {
          await edit.mutateAsync({ id: existing.id, today: todayISO, ...input });
          onDone(`${input.description} updated`);
        } else {
          const made = await add.mutateAsync({ today: todayISO, ...input });
          onDone(`Split with ${made.person} saved`, () => void setDeleted.mutateAsync({ id: made.id, deleted: true }).catch(() => undefined));
        }
      },
      onClose,
    );
  };

  const remove = () => {
    if (!existing) return;
    Alert.alert(`Delete ${existing.description}?`, `Your spending and what ${existing.person} owes will update.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await setDeleted.mutateAsync({ id: existing.id, deleted: true });
          } catch (err) {
            Alert.alert("Couldn't delete it", toErrorMessage(err, 'Please try again.'));
            return;
          }
          onClose();
          onDone('Split deleted', () => void setDeleted.mutateAsync({ id: existing.id, deleted: false }).catch(() => undefined));
        },
      },
    ]);
  };

  const accountName = open.find((a) => a.id === accountId)?.name ?? null;
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={editId ? 'Edit split' : presetPerson ? `Split with ${presetPerson}` : 'Split with someone'}
      tall
      footer={
        <>
          <FormError message={error} />
          <PrimaryButton label="Save" onPress={save} disabled={pending || !ready} loading={add.isPending || edit.isPending} />
          {existing ? (
            <Text
              accessibilityRole="button"
              onPress={pending ? undefined : remove}
              style={{ textAlign: 'center', fontFamily: FONT.semibold, fontSize: 15, color: COLORS.error, paddingVertical: 10 }}>
              Delete
            </Text>
          ) : (
            <TouchableOpacity accessibilityRole="button" onPress={onClose} style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ fontFamily: FONT.medium, fontSize: 15, color: COLORS.muted }}>Cancel</Text>
            </TouchableOpacity>
          )}
        </>
      }>
      <TextField label="What was it?" value={description} onChangeText={setDescription} placeholder="Dinner" maxLength={80} />
      <FieldError message={show('description')} />
      <TextField label="Total amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" prefix="₹" maxLength={12} />
      <FieldError message={show('amount')} />
      <SplitFields
        value={split}
        onChange={setSplit}
        known={known}
        lockPerson={Boolean(presetPerson)}
        line={shares && !('error' in shares) ? { text: splitLine(shares, split.paidByMe, split.person, accountName, formatRupees), error: false } : null}
        errors={{ person: show('person'), split: paise ? errors.split : undefined }}
      />
      {split.paidByMe ? (
        <>
          <Label>Paid from</Label>
          <ChipRow options={open.map((a) => ({ value: a.id, label: a.name }))} value={accountId} onChange={setAccountId} />
          <FieldError message={show('account')} />
        </>
      ) : null}
      <Label>Category</Label>
      <ChipRow options={[...EXPENSE_CATEGORIES]} value={chosenCategory} onChange={setCategory} />
      <Label>Date</Label>
      <ChipRow options={WHEN} value={when} onChange={setWhen} />
      {when === 'other' ? (
        <TextField label="Date (DD/MM/YYYY)" value={otherDate} onChangeText={setOtherDate} keyboardType="numbers-and-punctuation" maxLength={10} />
      ) : null}
      <FieldError message={show('date')} />
      <TextField label="Notes" value={note} onChangeText={setNote} maxLength={120} />
      <Text style={{ fontFamily: FONT.regular, fontSize: 12.5, color: COLORS.muted }}>
        Only your share counts as spending. The rest is a loan in Khata, paid back like any other.
      </Text>
    </Sheet>
  );
}

function Label({ children }: { children: string }) {
  return <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted, marginBottom: -8 }}>{children}</Text>;
}
