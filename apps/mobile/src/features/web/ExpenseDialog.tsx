import { useEffect, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import { ChipRow, PrimaryButton, SecondaryButton, TextField } from '@/features/money/components/ui';
import { COLORS, FONT } from '@/features/money/palette';
import { toErrorMessage } from '@/lib/api';
import { newClientKey } from '../money/accounts';
import { daysBefore, parseDisplayDate, toDisplayDate, toISODate } from '../money/dates';
import { formatRupees, paiseToInput, parseRupeesToPaise } from '../money/format';
import { equalShares } from '../money/groups/model';
import { EXPENSE_CATEGORIES, suggestExpenseCategory } from '../money/quickAdd/model';
import { useAddSharedExpense, useDeleteSharedExpense, useEditSharedExpense } from './hooks';
import { exactHint, formFrom, validateWebExpense } from './model';
import type { SharedDetail, SharedExpense } from './types';
import { confirmWeb, Dialog, ErrorLine, Muted } from './ui';

type When = 'today' | 'yesterday' | 'other';

/**
 * Add or edit an expense on the web. Equally or by amounts. If the creator
 * paid, the balance counts now and they pick their account in the app.
 */
export function ExpenseDialog({
  detail,
  expense,
  visible,
  onClose,
  onDone,
}: {
  detail: SharedDetail;
  expense: SharedExpense | null;
  visible: boolean;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const add = useAddSharedExpense();
  const edit = useEditSharedExpense();
  const remove = useDeleteSharedExpense();
  const live = detail.members.filter((m) => !m.removed);
  const me = detail.group.me;
  const now = new Date();
  const today = toISODate(now);

  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState<string | null>(me);
  const [split, setSplit] = useState<'equal' | 'exact'>('equal');
  const [people, setPeople] = useState<string[]>([]);
  const [exact, setExact] = useState<Record<string, string>>({});
  // Null until picked: a guess from the description, as in the app.
  const [category, setCategory] = useState<string | null>(null);
  const [when, setWhen] = useState<When>('today');
  const [otherDate, setOtherDate] = useState('');
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setTried(false);
    setError(null);
    if (expense) {
      const f = formFrom(expense);
      setDescription(f.description);
      setAmount(paiseToInput(f.amountPaise ?? 0));
      setPaidBy(f.paidBy);
      setSplit(f.split);
      setPeople(f.participants);
      setExact(Object.fromEntries(Object.entries(f.shares).map(([k, v]) => [k, paiseToInput(v)])));
      setCategory(expense.category);
      setWhen(f.date === today ? 'today' : f.date === daysBefore(now, 1) ? 'yesterday' : 'other');
      setOtherDate(toDisplayDate(f.date ?? today));
    } else {
      setDescription('');
      setAmount('');
      setPaidBy(me);
      setSplit('equal');
      setPeople(live.map((m) => m.id));
      setExact({});
      setCategory(null);
      setWhen('today');
      setOtherDate('');
    }
    // Only when it opens: typing must not be reset by a refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, expense?.id]);

  const chosenCategory = category ?? suggestExpenseCategory(description) ?? 'other';
  const paise = parseRupeesToPaise(amount);
  const shares = Object.fromEntries(
    Object.entries(exact)
      .map(([k, v]) => [k, parseRupeesToPaise(v) ?? 0] as const)
      .filter(([, v]) => v > 0),
  );
  const date = when === 'today' ? today : when === 'yesterday' ? daysBefore(now, 1) : parseDisplayDate(otherDate);
  const form = { description, amountPaise: paise, paidBy, split, participants: people, shares, date };
  const errors = validateWebExpense(form, today, formatRupees);
  const ownerPaid = paidBy === live.find((m) => m.is_owner)?.id;
  const owner = detail.group.owner_name;
  const busy = add.isPending || edit.isPending || remove.isPending;

  const save = () => {
    setTried(true);
    if (Object.keys(errors).length || !paise || !paidBy || !date) return;
    setError(null);
    const body = {
      client_key: newClientKey(),
      description: description.trim(),
      category: chosenCategory,
      amount_paise: paise,
      paid_by: paidBy,
      split,
      participants: split === 'equal' ? people : [],
      shares: split === 'exact' ? shares : {},
      occurred_on: date,
    };
    const fail = (err: unknown) => setError(toErrorMessage(err, "Couldn't save it. Please try again."));
    if (expense) {
      edit.mutate({ id: expense.id, body, today }, { onSuccess: () => (onClose(), onDone('Expense saved')), onError: fail });
    } else {
      add.mutate({ groupId: detail.group.id, body, today }, { onSuccess: () => (onClose(), onDone('Expense added')), onError: fail });
    }
  };

  const del = () => {
    if (!expense || !confirmWeb(`Delete ${expense.description}? Everyone's balance in the group will update.`)) return;
    remove.mutate(expense.id, {
      onSuccess: () => (onClose(), onDone('Expense deleted')),
      onError: (err) => setError(toErrorMessage(err, "Couldn't delete it. Please try again.")),
    });
  };

  const name = (id: string) => {
    const m = live.find((x) => x.id === id);
    return m?.is_you ? 'You' : (m?.name ?? 'Someone');
  };
  const preview = split === 'equal' && paise ? equalShares(paise, people, paidBy) : null;

  return (
    <Dialog
      visible={visible}
      onClose={onClose}
      title={expense ? 'Edit expense' : 'Add expense'}
      subtitle={`${detail.group.icon} ${detail.group.name}`}
      footer={
        <>
          <PrimaryButton label="Save" onPress={save} loading={busy} />
          {expense ? <SecondaryButton label="Delete expense" onPress={del} /> : null}
        </>
      }>
      <TextField label="What was it for?" value={description} onChangeText={setDescription} placeholder="Dinner" maxLength={80} />
      <Err show={tried} message={errors.description} />
      <TextField label="Amount" value={amount} onChangeText={setAmount} prefix="₹" keyboardType="decimal-pad" placeholder="0" />
      <Err show={tried} message={errors.amount} />

      <Label text="Paid by" />
      <ChipRow options={live.map((m) => ({ value: m.id, label: name(m.id) }))} value={paidBy} onChange={setPaidBy} />
      <Err show={tried} message={errors.paidBy} />
      {ownerPaid ? <Muted>{owner} picks the account it came from in the CUE app. The balance counts now.</Muted> : null}

      <Label text="Split" />
      <ChipRow
        options={[
          { value: 'equal' as const, label: 'Equally' },
          { value: 'exact' as const, label: 'By amounts' },
        ]}
        value={split}
        onChange={setSplit}
      />
      {split === 'equal' ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {live.map((m) => {
            const on = people.includes(m.id);
            return (
              <TouchableOpacity
                key={m.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                onPress={() => setPeople((p) => (on ? p.filter((x) => x !== m.id) : [...p, m.id]))}
                style={{
                  paddingVertical: 8,
                  paddingHorizontal: 14,
                  borderRadius: 18,
                  borderWidth: 1,
                  borderColor: on ? COLORS.text : COLORS.border,
                  backgroundColor: on ? COLORS.text : COLORS.white,
                }}>
                <Text style={{ fontFamily: FONT.medium, fontSize: 14, color: on ? COLORS.white : COLORS.text }}>
                  {name(m.id)}
                  {preview && on ? ` · ${formatRupees(preview[m.id] ?? 0)}` : ''}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {live.map((m) => (
            <TextField
              key={m.id}
              label={name(m.id)}
              value={exact[m.id] ?? ''}
              onChangeText={(t) => setExact((e) => ({ ...e, [m.id]: t }))}
              prefix="₹"
              keyboardType="decimal-pad"
              placeholder="0"
            />
          ))}
          <Muted>{exactHint(paise, shares, formatRupees) ?? 'The amounts add up.'}</Muted>
        </View>
      )}
      <Err show={tried} message={errors.split} />

      <Label text="Category" />
      <ChipRow options={[...EXPENSE_CATEGORIES]} value={chosenCategory} onChange={setCategory} />

      <Label text="Date" />
      <ChipRow
        options={[
          { value: 'today' as const, label: 'Today' },
          { value: 'yesterday' as const, label: 'Yesterday' },
          { value: 'other' as const, label: 'Another day' },
        ]}
        value={when}
        onChange={setWhen}
      />
      {when === 'other' ? (
        <TextField label="Date (DD/MM/YYYY)" value={otherDate} onChangeText={setOtherDate} placeholder={toDisplayDate(today)} maxLength={10} />
      ) : null}
      <Err show={tried} message={errors.date} />
      <ErrorLine message={error} />
    </Dialog>
  );
}

export function Label({ text }: { text: string }) {
  return <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted, marginBottom: -6 }}>{text}</Text>;
}

export function Err({ show, message }: { show: boolean; message?: string | null }) {
  return show && message ? <Text style={{ fontFamily: FONT.regular, fontSize: 12.5, color: COLORS.error, marginTop: -6 }}>{message}</Text> : null;
}
