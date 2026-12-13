import { useQueryClient } from '@tanstack/react-query';
import { type Href, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';

import { COLORS, FONT, HEADING_FONT, ROLES, useDashboardTheme } from '@/features/money/palette';
import { toErrorMessage } from '@/lib/api';
import { LinkResponses } from '../components/LinkResponses';
import { Card, PrimaryButton } from '../components/ui';
import { formatDate, toISODate } from '../dates';
import { useSharedFlows } from '../groups/useSharedFlows';
import { useDeleteKhata, useLinkResponses, useNetWorth, usePerson, useToday } from '../hooks';
import { localDay, remindedLabel } from '../k3';
import { dayMonth, dueLine, overdueDays, personalOpen, personSentence, shortDay } from '../khata';
import { DetailScreen, SignedIn } from '../month/parts';
import { useRupees } from '../privacy';
import { FormError } from '../sheets/Sheet';
import { historyRow } from '../splits';
import { CardError, LightButton, Skeleton, TodayCard } from '../today/parts';
import type { HistoryItem } from '../types';

export function PersonScreen({ name }: { name: string }) {
  return (
    <SignedIn>
      <PersonBody name={name} />
    </SignedIn>
  );
}

/**
 * One person (Khata spec K2, Person screen): how much and why, what to do next
 * (they paid / I paid, lend more, borrow, split a bill), where the balance comes
 * from, and the whole history with the running personal balance. K3: Remind on
 * WhatsApp when they owe you. S1: Share link, and what they said on it.
 */
function PersonBody({ name }: { name: string }) {
  // Masked while the eye toggle hides amounts; names and directions stay.
  const formatRupees = useRupees();
  const theme = useDashboardTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const today = toISODate(useToday());
  const query = usePerson(name, today);
  const accounts = useNetWorth(today).data?.accounts ?? [];
  const flows = useSharedFlows({ accounts });
  const remove = useDeleteKhata();
  const responses = useLinkResponses().data ?? [];
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const inFlight = useRef(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await queryClient.invalidateQueries({ queryKey: ['money'] });
    } finally {
      setRefreshing(false);
    }
  };

  const data = query.data;
  if (!data) {
    return (
      <DetailScreen title={name} overlay={flows.elements}>
        {query.isError ? (
          <CardError message={toErrorMessage(query.error, `Couldn't load ${name}.`)} onRetry={() => void query.refetch()} />
        ) : (
          <Skeleton lines={[{ width: '70%', height: 40 }, { width: '100%', height: 120 }]} />
        )}
      </DetailScreen>
    );
  }

  const person = data.person;
  const net = person.net_paise;
  const fromThem = net > 0;
  const canPay = net !== 0 && personalOpen(person, fromThem) > 0;
  const due = dueLine(person, today, formatRupees);
  const late = overdueDays(person, today) > 0;
  const partLine = (paise: number) => (paise > 0 ? `owes you ${formatRupees(paise)}` : `you owe ${formatRupees(-paise)}`);
  const pay = (them: boolean) => flows.openSettlement({ kind: 'person', person: person.name, fromThem: them });
  const theirs = responses.filter((r) => r.scope === 'person' && (r.person ?? '').trim().toLowerCase() === person.key);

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

  const openHistory = (h: HistoryItem) => {
    if (h.split_id) flows.openSplit({ id: h.split_id });
    else if (h.group_id) router.push((h.group_expense_id ? `/group/${h.group_id}?expense=${h.group_expense_id}` : `/group/${h.group_id}`) as Href);
  };

  return (
    <DetailScreen title={person.name} refreshing={refreshing} onRefresh={refresh} overlay={flows.elements}>
      <Text
        accessibilityRole="header"
        accessibilityLabel={`${personSentence(person.name, net, formatRupees)}${person.due_on && net !== 0 ? `, due ${shortDay(person.due_on)}` : ''}`}
        style={{ fontFamily: HEADING_FONT, fontSize: 28, lineHeight: 34, color: COLORS.text }}>
        {personSentence(person.name, net, formatRupees)}
      </Text>
      {due ? <Text style={{ fontFamily: FONT.medium, fontSize: 14, color: late ? ROLES.attention : COLORS.muted, marginTop: -6 }}>{due}</Text> : null}

      <LinkResponses responses={theirs} today={today} onConfirm={flows.openConfirm} onDone={flows.notify} />
      {canPay ? <PrimaryButton label={fromThem ? `${person.name} paid me` : `I paid ${person.name}`} onPress={() => pay(fromThem)} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {fromThem ? (
          <LightButton
            label={(data.last_reminded_at && remindedLabel(localDay(data.last_reminded_at), today)) || 'Remind on WhatsApp'}
            onPress={() => flows.openRemind(person)}
          />
        ) : null}
        {net !== 0 ? <LightButton label="Share link" onPress={() => flows.openShareLink({ scope: 'person', person: person.name })} /> : null}
        <LightButton label="Lend more" onPress={() => flows.openLend('lent', { person: person.name, known: true })} />
        <LightButton label="Borrow" onPress={() => flows.openLend('borrowed', { person: person.name, known: true })} />
        <LightButton label={`Split with ${person.name}`} onPress={() => flows.openSplit({ person: person.name })} />
        {!canPay && personalOpen(person, !fromThem) > 0 ? (
          <LightButton label={fromThem ? `I paid ${person.name}` : `${person.name} paid me`} onPress={() => pay(!fromThem)} />
        ) : null}
      </View>
      <FormError message={error} />

      {person.parts.length > 1 || person.parts.some((p) => p.place === 'group') ? (
        <TodayCard title="Where it comes from">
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
                onPress={() => p.group_id && router.push(`/group/${p.group_id}` as Href)}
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
              Total: {net === 0 ? 'settled' : partLine(net)}
            </Text>
          ) : null}
          {person.parts.some((p) => p.place === 'group') ? (
            <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted, paddingTop: 4 }}>Group balances are settled inside each group.</Text>
          ) : null}
        </TodayCard>
      ) : null}

      {person.entries.length ? (
        <TodayCard title="Open entries">
          {person.entries.map((e) => (
            <View key={e.id} style={{ gap: 4, paddingVertical: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontFamily: FONT.medium, fontSize: 15, color: COLORS.text }}>
                  {e.direction === 'lent' ? 'You lent' : 'You borrowed'} · {dayMonth(e.occurred_on)}
                </Text>
                <Text style={{ fontFamily: FONT.semibold, fontSize: 15, color: COLORS.text }}>{formatRupees(e.amount_paise)}</Text>
              </View>
              {e.outstanding_paise !== e.amount_paise ? (
                <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: COLORS.text }}>{formatRupees(e.outstanding_paise)} still open after part payments</Text>
              ) : null}
              {e.due_on ? (
                <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: e.due_on < today ? ROLES.attention : COLORS.text }}>
                  {e.due_on < today ? `Was due ${shortDay(e.due_on)}` : `Due ${shortDay(e.due_on)}`}
                </Text>
              ) : null}
              {e.note ? <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: COLORS.muted }}>{e.note}</Text> : null}
              <EntryAction
                entryId={e.id}
                history={data.history}
                busy={remove.isPending}
                onEditSplit={(id) => flows.openSplit({ id })}
                onDelete={() =>
                  Alert.alert(`Delete this ${formatRupees(e.amount_paise)} entry?`, 'Balances will update.', [
                    { text: 'Keep it', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => void del(e.id) },
                  ])
                }
              />
            </View>
          ))}
        </TodayCard>
      ) : null}

      <TodayCard title="History">
        {data.history.length === 0 ? (
          <Text style={{ fontFamily: FONT.medium, fontSize: 14, color: COLORS.muted }}>Nothing yet.</Text>
        ) : (
          data.history.map((h, i) => {
            const row = historyRow(h, person.name, formatRupees);
            const tappable = Boolean(h.split_id || h.group_id);
            return (
              <TouchableOpacity
                key={`${h.kind}:${h.split_id ?? h.group_expense_id ?? h.khata_entry_id ?? ''}:${i}`}
                accessibilityRole={tappable ? 'button' : undefined}
                accessibilityLabel={`${row.title}, ${formatDate(h.occurred_on)}, ${row.amount}. ${row.detail}`}
                disabled={!tappable}
                onPress={() => openHistory(h)}
                style={{ flexDirection: 'row', gap: 10, paddingVertical: 8, minHeight: 52 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: COLORS.text }}>{row.title}</Text>
                  <Text style={{ fontFamily: FONT.regular, fontSize: 12.5, lineHeight: 18, color: COLORS.muted }}>
                    {dayMonth(h.occurred_on)}
                    {row.detail ? ` · ${row.detail}` : ''}
                  </Text>
                </View>
                <Text
                  style={{
                    fontFamily: FONT.semibold,
                    fontSize: 14,
                    color: row.tone === 'positive' ? ROLES.positiveInk : row.tone === 'soft' ? COLORS.muted : COLORS.text,
                  }}>
                  {row.amount}
                </Text>
              </TouchableOpacity>
            );
          })
        )}
        {data.history.some((h) => h.group_id) ? (
          <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted, paddingTop: 4 }}>
            Group rows show what happened; the group&apos;s balance is worked out inside the group.
          </Text>
        ) : null}
      </TodayCard>
    </DetailScreen>
  );
}

/** A split's entry is changed in the split editor; any other entry can be deleted here. */
function EntryAction({
  entryId,
  history,
  busy,
  onEditSplit,
  onDelete,
}: {
  entryId: string;
  history: HistoryItem[];
  busy: boolean;
  onEditSplit: (splitId: string) => void;
  onDelete: () => void;
}) {
  const theme = useDashboardTheme();
  const split = history.find((h) => h.kind === 'split' && h.khata_entry_id === entryId)?.split_id;
  if (split) {
    return (
      <Text
        accessibilityRole="button"
        onPress={() => onEditSplit(split)}
        style={{ alignSelf: 'flex-start', fontFamily: FONT.semibold, fontSize: 14, color: theme.accentText, paddingVertical: 10 }}>
        Edit split
      </Text>
    );
  }
  return (
    <Text
      accessibilityRole="button"
      accessibilityState={{ disabled: busy }}
      onPress={busy ? undefined : onDelete}
      style={{ alignSelf: 'flex-start', fontFamily: FONT.semibold, fontSize: 14, color: COLORS.error, paddingVertical: 10, opacity: busy ? 0.4 : 1 }}>
      Delete entry
    </Text>
  );
}
