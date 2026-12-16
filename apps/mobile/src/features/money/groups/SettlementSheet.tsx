import { useEffect, useState } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';

import { COLORS, FONT, useDashboardTheme } from '@/features/money/palette';
import { newClientKey } from '../accounts';
import { ChipRow, PrimaryButton, TextField } from '../components/ui';
import { daysBefore, parseDisplayDate, toDisplayDate, toISODate } from '../dates';
import { paiseToInput, parseRupeesToPaise } from '../format';
import { useAddGroupSettlement, useGroup, useSettlePerson } from '../hooks';
import { afterPaymentLine, personalOpen } from '../khata';
import { useRupees } from '../privacy';
import { FieldError, FormError, Sheet, useGuardedSubmit } from '../sheets/Sheet';
import type { Account, Group, KhataPerson } from '../types';
import { track } from '@/features/events/tracker';

type When = 'today' | 'yesterday' | 'other';
const WHEN: { value: When; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'other', label: 'Another day' },
];

export type SettlementPreset =
  | { kind: 'person'; person?: string; fromThem?: boolean; amountPaise?: number }
  | { kind: 'group'; groupId?: string; from?: string; to?: string; amountPaise?: number };

/**
 * Settlement (spec section 5, Khata K1): with a person or in a group. With a
 * person the title says who paid whom ("Megha paid you"), the amount starts at
 * the full open balance, and a live line shows what is left. Paying more than
 * is open offers two choices: settle up, or record it all and owe the rest.
 * Never income or an expense: money moves through the account.
 */
export function SettlementSheet({
  visible,
  preset,
  people,
  groups,
  accounts,
  onClose,
  onDone,
}: {
  visible: boolean;
  preset: SettlementPreset | null;
  people: KhataPerson[];
  groups: Group[];
  accounts: Account[];
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const formatRupees = useRupees();
  const theme = useDashboardTheme();
  const open = accounts.filter((a) => !a.archived && a.kind !== 'credit_card');
  const [kind, setKind] = useState<'person' | 'group'>('person');
  const [person, setPerson] = useState<string | null>(null);
  const [fromThem, setFromThem] = useState(true);
  const [groupId, setGroupId] = useState<string | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [when, setWhen] = useState<When>('today');
  const [otherDate, setOtherDate] = useState('');
  const [tried, setTried] = useState(false);
  const [clientKey, setClientKey] = useState(newClientKey);
  const settlePerson = useSettlePerson();
  const addGroup = useAddGroupSettlement();
  const detail = useGroup(kind === 'group' && visible ? groupId : null).data;
  const { run, error } = useGuardedSubmit(visible);
  const todayISO = toISODate(new Date());
  // People with something open personally: the only ones a person payment can reach.
  const payable = people.filter((x) => personalOpen(x, true) > 0 || personalOpen(x, false) > 0);

  useEffect(() => {
    if (!visible) return;
    const p: SettlementPreset = preset ?? (people.length || !groups.length ? { kind: 'person' } : { kind: 'group' });
    setKind(p.kind);
    if (p.kind === 'person') {
      const first = p.person ?? payable[0]?.name ?? null;
      setPerson(first);
      const found = people.find((x) => x.key === (first ?? '').trim().toLowerCase());
      const them = p.fromThem ?? (found ? personalOpen(found, true) >= personalOpen(found, false) : true);
      setFromThem(them);
      // Pre-filled with the full open balance (Khata K1).
      const full = found ? personalOpen(found, them) : 0;
      setAmount(p.amountPaise ? paiseToInput(p.amountPaise) : full > 0 ? paiseToInput(full) : '');
    } else {
      setGroupId(p.groupId ?? groups[0]?.id ?? null);
      setFrom(p.from ?? null);
      setTo(p.to ?? null);
      setAmount(p.amountPaise ? paiseToInput(p.amountPaise) : '');
    }
    setAccountId(open.find((a) => a.kind === 'cash')?.id ?? open[0]?.id ?? null);
    setWhen('today');
    setOtherDate('');
    setTried(false);
    setClientKey(newClientKey());
    // Only when the sheet opens.
  }, [visible, preset]);

  const me = detail?.members.find((m) => m.is_me)?.id ?? null;
  const live = (detail?.members ?? []).filter((m) => !m.removed);
  const paise = parseRupeesToPaise(amount);
  const date = when === 'today' ? todayISO : when === 'yesterday' ? daysBefore(new Date(), 1) : parseDisplayDate(otherDate);
  const involvesMe = kind === 'person' || (me !== null && (from === me || to === me));
  const chosen = people.find((x) => x.key === (person ?? '').trim().toLowerCase());
  // What this payment can close: the person's open personal entries on this side.
  const openWith = chosen ? personalOpen(chosen, fromThem) : 0;
  const name = chosen?.name ?? person?.trim() ?? '';
  const hasGroups = chosen?.parts.some((x) => x.place === 'group') ?? false;

  const pickPerson = (n: string) => {
    setPerson(n);
    const found = people.find((x) => x.key === n.trim().toLowerCase());
    const them = found ? personalOpen(found, true) >= personalOpen(found, false) : true;
    setFromThem(them);
    const full = found ? personalOpen(found, them) : 0;
    setAmount(full > 0 ? paiseToInput(full) : '');
  };
  const switchSide = (them: boolean) => {
    setFromThem(them);
    const full = chosen ? personalOpen(chosen, them) : 0;
    setAmount(full > 0 ? paiseToInput(full) : '');
  };

  const problem = (() => {
    if (kind === 'person' && !person?.trim()) return 'Choose the person.';
    if (kind === 'group' && (!groupId || !from || !to)) return 'Choose who paid and who was paid.';
    if (kind === 'group' && from === to) return 'Choose two different people.';
    if (!paise || paise <= 0) return 'Enter an amount above ₹0.';
    if (involvesMe && !accountId) return 'Choose the account the money moved through.';
    if (!date) return 'Enter the date as DD/MM/YYYY.';
    if (date > todayISO) return "This can't be in the future.";
    return null;
  })();

  const send = (allowOver: boolean, amountPaise: number | null = paise) =>
    void run(
      async () => {
        const paise = amountPaise;
        if (kind === 'person' && person && paise && accountId && date) {
          await settlePerson.mutateAsync({
            client_key: clientKey,
            person: person.trim(),
            from_them: fromThem,
            amount_paise: paise,
            account_id: accountId,
            occurred_on: date,
            allow_over: allowOver,
          });
          const settled = paise === openWith ? ' · Settled' : '';
          track('person_settled', { from_them: fromThem, full: paise === openWith });
          onDone(fromThem ? `${name} paid you ${formatRupees(paise)}${settled}` : `You paid ${name} ${formatRupees(paise)}${settled}`);
        } else if (groupId && from && to && paise && date) {
          await addGroup.mutateAsync({
            groupId,
            today: todayISO,
            client_key: clientKey,
            from_member: from,
            to_member: to,
            amount_paise: paise,
            occurred_on: date,
            account_id: involvesMe ? accountId : null,
          });
          track('person_settled', { group: true });
          onDone('Settlement saved');
        }
      },
      onClose,
    );

  const save = () => {
    setTried(true);
    if (problem || !paise) return;
    if (kind === 'person' && paise > openWith) {
      // Khata K1: two choices, settling up at the open amount first.
      const extra = formatRupees(paise - openWith);
      const rest = fromThem ? `You'll owe ${name} ${extra}.` : `${name} will owe you ${extra}.`;
      Alert.alert(
        'More than is owed',
        openWith > 0 ? `Only ${formatRupees(openWith)} is open with ${name}.` : `Nothing is open this way with ${name}.`,
        [
          ...(openWith > 0 ? [{ text: `Record ${formatRupees(openWith)} and settle up`, onPress: () => send(false, openWith) }] : []),
          { text: `Record ${formatRupees(paise)}. ${rest}`, onPress: () => send(true) },
          { text: 'Edit amount', style: 'cancel' as const },
        ],
      );
      return;
    }
    send(false);
  };

  const memberChips = live.map((m) => ({ value: m.id, label: m.is_me ? 'You' : m.name }));
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={kind === 'person' && name ? (fromThem ? `${name} paid you` : `You paid ${name}`) : 'Settlement'}
      subtitle="Money paid back. Never income or spending."
      footer={
        <>
          <FormError message={error} />
          <PrimaryButton label="Save" onPress={save} disabled={settlePerson.isPending || addGroup.isPending} loading={settlePerson.isPending || addGroup.isPending} />
        </>
      }>
      {!preset ? (
        <ChipRow
          options={[
            { value: 'person', label: 'With a person' },
            { value: 'group', label: 'In a group' },
          ]}
          value={kind}
          onChange={setKind}
        />
      ) : null}

      {kind === 'person' ? (
        <>
          {preset?.kind === 'person' && preset.person ? null : (
            <>
              <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted, marginBottom: -8 }}>Who are you settling with?</Text>
              {payable.length ? (
                <ChipRow options={payable.map((p) => ({ value: p.name, label: p.name }))} value={chosen?.name ?? null} onChange={pickPerson} />
              ) : (
                <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: COLORS.muted }}>
                  Nobody owes you, and you owe nobody, outside groups right now.
                </Text>
              )}
            </>
          )}
          {name ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={fromThem ? `Switch to: you paid ${name}` : `Switch to: ${name} paid you`}
              onPress={() => switchSide(!fromThem)}
              style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
              <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: theme.accentText }}>
                Switch: {fromThem ? `you paid ${name}` : `${name} paid you`}
              </Text>
            </TouchableOpacity>
          ) : null}
        </>
      ) : (
        <>
          <ChipRow options={groups.map((g) => ({ value: g.id, label: `${g.icon} ${g.name}` }))} value={groupId} onChange={setGroupId} />
          <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted, marginBottom: -8 }}>Who paid</Text>
          <ChipRow options={memberChips} value={from} onChange={setFrom} />
          <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted, marginBottom: -8 }}>Who was paid</Text>
          <ChipRow options={memberChips.filter((c) => c.value !== from)} value={to} onChange={setTo} />
        </>
      )}

      <TextField label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" prefix="₹" />
      {kind === 'person' && openWith > 0 ? (
        <View style={{ gap: 8 }}>
          <ChipRow
            options={[
              { value: 'full', label: `Full ${formatRupees(openWith)}` },
              { value: 'half', label: 'Half' },
            ]}
            value={paise === openWith ? 'full' : paise === Math.round(openWith / 2) ? 'half' : null}
            onChange={(v) => setAmount(paiseToInput(v === 'full' ? openWith : Math.round(openWith / 2)))}
          />
          {paise && paise > 0 ? (
            <Text style={{ fontFamily: FONT.medium, fontSize: 13.5, color: COLORS.text }} accessibilityLiveRegion="polite">
              {afterPaymentLine(name, openWith, paise, fromThem, formatRupees)}
            </Text>
          ) : null}
        </View>
      ) : kind === 'person' && name ? (
        <Text style={{ fontFamily: FONT.regular, fontSize: 12.5, color: COLORS.muted }}>
          {fromThem ? `${name} doesn't owe you anything outside groups.` : `You don't owe ${name} anything outside groups.`}
        </Text>
      ) : null}
      {kind === 'person' && hasGroups ? (
        <Text style={{ fontFamily: FONT.regular, fontSize: 12.5, color: COLORS.muted }}>
          This closes personal entries. Group balances are settled inside each group.
        </Text>
      ) : null}
      {involvesMe ? (
        <>
          <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted, marginBottom: -8 }}>
            {kind === 'person' ? (fromThem ? 'Received in' : 'Paid from') : to === me ? 'Received in' : 'Paid from'}
          </Text>
          <ChipRow options={open.map((a) => ({ value: a.id, label: a.name }))} value={accountId} onChange={setAccountId} />
        </>
      ) : null}
      <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted, marginBottom: -8 }}>Date</Text>
      <ChipRow options={WHEN} value={when} onChange={setWhen} />
      {when === 'other' ? (
        <TextField
          label="Date (DD/MM/YYYY)"
          value={otherDate || toDisplayDate(todayISO)}
          onChangeText={setOtherDate}
          keyboardType="numbers-and-punctuation"
          maxLength={10}
        />
      ) : null}
      <FieldError message={tried ? problem : undefined} />
    </Sheet>
  );
}
