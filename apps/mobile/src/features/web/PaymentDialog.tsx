import { useEffect, useState } from 'react';

import { ChipRow, PrimaryButton, TextField } from '@/features/money/components/ui';
import { toErrorMessage } from '@/lib/api';
import { newClientKey } from '../money/accounts';
import { daysBefore, parseDisplayDate, toDisplayDate, toISODate } from '../money/dates';
import { formatRupees, paiseToInput, parseRupeesToPaise } from '../money/format';
import { Err, Label } from './ExpenseDialog';
import { useAddSharedPayment } from './hooks';
import { paymentPeople, paymentResult } from './model';
import type { SharedDetail } from './types';
import { Dialog, ErrorLine, Muted } from './ui';

export type PaymentPreset = { from: string; to: string; amountPaise: number } | null;
type When = 'today' | 'yesterday' | 'other';

/**
 * Record a payment you made or received. Paid to the person who made the group:
 * it counts once they confirm it in the app. Anyone else: it counts now.
 */
export function PaymentDialog({
  detail,
  preset,
  visible,
  onClose,
  onDone,
}: {
  detail: SharedDetail;
  preset: PaymentPreset;
  visible: boolean;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const save = useAddSharedPayment();
  const me = detail.group.me;
  const others = paymentPeople(detail.members);
  const now = new Date();
  const today = toISODate(now);

  const [iPaid, setIPaid] = useState(true);
  const [other, setOther] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [when, setWhen] = useState<When>('today');
  const [otherDate, setOtherDate] = useState('');
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setTried(false);
    setError(null);
    setWhen('today');
    setOtherDate('');
    if (preset) {
      setIPaid(preset.from === me);
      setOther(preset.from === me ? preset.to : preset.from);
      setAmount(paiseToInput(preset.amountPaise));
    } else {
      setIPaid(true);
      setOther(null);
      setAmount('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, preset]);

  const paise = parseRupeesToPaise(amount);
  const date = when === 'today' ? today : when === 'yesterday' ? daysBefore(now, 1) : parseDisplayDate(otherDate);
  const otherMember = others.find((m) => m.id === other);
  const problem = !other
    ? 'Choose who.'
    : !paise
      ? 'Enter an amount above ₹0.'
      : !date
        ? 'Enter the date as DD/MM/YYYY.'
        : date > today
          ? "This can't be in the future."
          : null;

  const submit = () => {
    setTried(true);
    if (problem || !other || !paise || !date) return;
    setError(null);
    save.mutate(
      {
        groupId: detail.group.id,
        today,
        body: { client_key: newClientKey(), from_member: iPaid ? me : other, to_member: iPaid ? other : me, amount_paise: paise, occurred_on: date },
      },
      {
        onSuccess: (status) => {
          onClose();
          onDone(paymentResult(status, detail.group.owner_name));
        },
        onError: (err) => setError(toErrorMessage(err, "Couldn't save it. Please try again.")),
      },
    );
  };

  return (
    <Dialog
      visible={visible}
      onClose={onClose}
      title="Record a payment"
      subtitle={`${detail.group.icon} ${detail.group.name}`}
      footer={<PrimaryButton label="Save" onPress={submit} loading={save.isPending} />}>
      <ChipRow
        options={[
          { value: 'paid' as const, label: 'I paid' },
          { value: 'got' as const, label: 'I was paid' },
        ]}
        value={iPaid ? 'paid' : 'got'}
        onChange={(v) => setIPaid(v === 'paid')}
      />
      <Label text={iPaid ? 'Paid to' : 'Paid by'} />
      <ChipRow options={others.map((m) => ({ value: m.id, label: m.name }))} value={other} onChange={setOther} />
      <TextField label="Amount" value={amount} onChangeText={setAmount} prefix="₹" keyboardType="decimal-pad" placeholder="0" />
      {paise && otherMember ? (
        <Muted>
          {iPaid ? `You paid ${otherMember.name} ${formatRupees(paise)}.` : `${otherMember.name} paid you ${formatRupees(paise)}.`}
          {iPaid && otherMember.is_owner ? ` It counts once ${otherMember.name} confirms it in the CUE app.` : ''}
        </Muted>
      ) : null}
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
      <Err show={tried} message={problem} />
      <ErrorLine message={error} />
    </Dialog>
  );
}
