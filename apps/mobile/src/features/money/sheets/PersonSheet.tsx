import { useEffect, useRef, useState } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';

import { COLORS, FONT, HEADING_FONT, ROLES, useDashboardTheme } from '@/features/money/palette';
import { toErrorMessage } from '@/lib/api';
import { Card, PrimaryButton } from '../components/ui';
import { useDeleteKhata } from '../hooks';
import { dayMonth, dueLine, overdueDays, personalOpen, personSentence, shortDay } from '../khata';
import { useRupees } from '../privacy';
import { LightButton } from '../today/parts';
import type { Direction, KhataPerson } from '../types';
import { FormError, Sheet } from './Sheet';

/**
 * One person (Khata K1): how much, why, and what to do. The balance is one
 * figure across personal Khata and every group; payments start here, so the
 * direction is never in doubt ("Megha paid me" / "I paid Megha").
 */
export function PersonSheet({
  person,
  today,
  onClose,
  onPay,
  onLend,
  onOpenGroup,
}: {
  person: KhataPerson | undefined;
  today: string;
  onClose: () => void;
  /** Opens the payment sheet: they paid me (true) or I paid them (false). */
  onPay: (person: KhataPerson, fromThem: boolean) => void;
  onLend: (person: KhataPerson, direction: Direction) => void;
  onOpenGroup: (groupId: string) => void;
}) {
  // Masked while the eye toggle hides amounts; names and directions stay.
  const formatRupees = useRupees();
  const theme = useDashboardTheme();
  const remove = useDeleteKhata();
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    setError(null);
  }, [person?.key]);

  const del = async (id: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    try {
      await remove.mutateAsync(id);
    } catch (err) {
      setError(toErrorMessage(err, "We couldn't delete this entry. Please try again."));
    } finally {
      inFlight.current = false;
    }
  };

  if (!person) {
    return (
      <Sheet visible={false} onClose={onClose} title="">
        {null}
      </Sheet>
    );
  }

  const net = person.net_paise;
  const fromThem = net > 0;
  const canPay = net !== 0 && personalOpen(person, fromThem) > 0;
  const due = dueLine(person, today, formatRupees);
  const late = overdueDays(person, today) > 0;
  const showPlaces = person.parts.length > 1 || person.parts.some((p) => p.place === 'group');
  const partLine = (paise: number) => (paise > 0 ? `owes you ${formatRupees(paise)}` : `you owe ${formatRupees(-paise)}`);

  return (
    <Sheet visible onClose={onClose} title={person.name}>
      <Text
        accessibilityRole="header"
        accessibilityLabel={`${personSentence(person.name, net, formatRupees)}${person.due_on && net !== 0 ? `, due ${shortDay(person.due_on)}` : ''}`}
        style={{ fontFamily: HEADING_FONT, fontSize: 28, lineHeight: 34, color: COLORS.text }}>
        {personSentence(person.name, net, formatRupees)}
      </Text>
      {due ? (
        <Text style={{ fontFamily: FONT.medium, fontSize: 14, color: late ? ROLES.attention : COLORS.muted, marginTop: -6 }}>{due}</Text>
      ) : null}

      {canPay ? (
        <PrimaryButton label={fromThem ? `${person.name} paid me` : `I paid ${person.name}`} onPress={() => onPay(person, fromThem)} />
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <LightButton label="Lend more" onPress={() => onLend(person, 'lent')} />
        <LightButton label="Borrow" onPress={() => onLend(person, 'borrowed')} />
        {!canPay && personalOpen(person, !fromThem) > 0 ? (
          <LightButton label={fromThem ? `I paid ${person.name}` : `${person.name} paid me`} onPress={() => onPay(person, !fromThem)} />
        ) : null}
      </View>
      <FormError message={error} />

      {showPlaces ? (
        <Card style={{ gap: 4 }}>
          <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: COLORS.text, marginBottom: 4 }}>Where it comes from</Text>
          {person.parts.map((p) =>
            p.place === 'personal' ? (
              <Text key="personal" style={{ fontFamily: FONT.regular, fontSize: 14, color: COLORS.text, paddingVertical: 8 }}>
                Personal: {partLine(p.paise)}
              </Text>
            ) : (
              <TouchableOpacity
                key={p.group_id ?? ''}
                accessibilityRole="button"
                accessibilityHint="Opens the group"
                onPress={() => p.group_id && onOpenGroup(p.group_id)}
                style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ flex: 1, fontFamily: FONT.regular, fontSize: 14, color: COLORS.text }}>
                  {p.group_icon ? `${p.group_icon} ` : ''}
                  {p.group_name} (group): {partLine(p.paise)}
                </Text>
                <Text style={{ fontFamily: FONT.semibold, fontSize: 13, color: theme.accentText }}>Open ›</Text>
              </TouchableOpacity>
            ),
          )}
          {person.parts.length > 1 ? (
            <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: COLORS.text, paddingTop: 6, borderTopWidth: 1, borderTopColor: COLORS.cardBorder }}>
              Total: {net === 0 ? 'settled ✓' : partLine(net)}
            </Text>
          ) : null}
          {person.parts.some((p) => p.place === 'group') ? (
            <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted, paddingTop: 4 }}>
              Group balances are settled inside each group.
            </Text>
          ) : null}
        </Card>
      ) : null}

      {person.entries.length ? (
        <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: COLORS.text }}>Open entries</Text>
      ) : null}
      {person.entries.map((e) => (
        <Card key={e.id} style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontFamily: FONT.medium, fontSize: 15, color: COLORS.text }}>
              {e.direction === 'lent' ? 'You lent' : 'You borrowed'} · {dayMonth(e.occurred_on)}
            </Text>
            <Text style={{ fontFamily: FONT.semibold, fontSize: 15, color: COLORS.text }}>{formatRupees(e.amount_paise)}</Text>
          </View>
          {e.outstanding_paise !== e.amount_paise ? (
            <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: COLORS.text }}>
              {formatRupees(e.outstanding_paise)} still open after part payments
            </Text>
          ) : null}
          {e.due_on ? (
            <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: e.due_on < today ? ROLES.attention : COLORS.text }}>
              {e.due_on < today ? `Was due ${shortDay(e.due_on)}` : `Due ${shortDay(e.due_on)}`}
            </Text>
          ) : null}
          {e.note ? <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: COLORS.muted }}>{e.note}</Text> : null}
          <Text
            accessibilityRole="button"
            accessibilityState={{ disabled: remove.isPending }}
            onPress={
              remove.isPending
                ? undefined
                : () =>
                    Alert.alert(`Delete this ${formatRupees(e.amount_paise)} entry?`, 'Balances will update.', [
                      { text: 'Keep it', style: 'cancel' },
                      { text: 'Delete', style: 'destructive', onPress: () => void del(e.id) },
                    ])
            }
            style={{ alignSelf: 'flex-start', fontFamily: FONT.semibold, fontSize: 14, color: COLORS.error, paddingVertical: 10, opacity: remove.isPending ? 0.4 : 1 }}>
            Delete entry
          </Text>
        </Card>
      ))}
    </Sheet>
  );
}
