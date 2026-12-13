import { useState } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';

import { toErrorMessage } from '@/lib/api';
import { COLORS, FONT, useDashboardTheme } from '@/features/money/palette';
import { useResolveLinkResponse } from '../hooks';
import { localDay } from '../k3';
import { formatRupees } from '../format';
import { responseTitle, responseWhen } from '../s1';
import { PickAccountSheet } from '../sheets/PickAccountSheet';
import type { LinkResponse } from '../types';
import { Card } from './ui';

/**
 * What people said on links you shared (Khata spec S1, "Trust: confirming
 * payments"). "I've paid" counts only once you Confirm: that opens the payment
 * sheet, filled in. Not received tells nobody anything; it just clears the row.
 * Real amounts even while amounts are hidden: these are their words.
 *
 * Khata S2: Approve or Decline someone joining a group on the web, and pick the
 * account for an expense or payment of yours they added there.
 */
export function LinkResponses({
  responses,
  today,
  onConfirm,
  onDone,
}: {
  responses: LinkResponse[];
  today: string;
  onConfirm: (r: LinkResponse) => void;
  onDone?: (text: string) => void;
}) {
  const theme = useDashboardTheme();
  const resolve = useResolveLinkResponse();
  const [picking, setPicking] = useState<LinkResponse | null>(null);
  if (!responses.length) return null;

  const answer = (r: LinkResponse, status: 'confirmed' | 'rejected' | 'dismissed', done?: string) =>
    void resolve
      .mutateAsync({ id: r.id, status })
      .then(() => (done ? onDone?.(done) : undefined))
      .catch((err) => Alert.alert(toErrorMessage(err, "Couldn't save that. Please try again.")));

  const decline = (r: LinkResponse) =>
    Alert.alert('Decline?', `${r.note ?? 'They'} won't be able to use ${r.group_name ?? 'the group'} on the web. They can ask again from the link.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Decline', style: 'destructive', onPress: () => answer(r, 'rejected') },
    ]);

  const skip = (r: LinkResponse) =>
    Alert.alert('Skip it?', 'The group balance stays as it is. Your accounts won\'t show this money.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Skip', onPress: () => answer(r, 'dismissed') },
    ]);

  const notReceived = (r: LinkResponse) =>
    Alert.alert('Not received?', `${r.person ?? 'They'} won't be told. Their balance stays as it is.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Not received', style: 'destructive', onPress: () => answer(r, 'rejected') },
    ]);

  return (
    <Card style={{ gap: 4, borderColor: theme.accent }}>
      <Text style={{ fontFamily: FONT.semibold, fontSize: 13, letterSpacing: 0.4, color: theme.accentText }}>
        FROM YOUR LINKS
      </Text>
      {responses.map((r, i) => (
        <View key={r.id} style={{ paddingVertical: 10, gap: 6, borderTopWidth: i ? 1 : 0, borderTopColor: COLORS.cardBorder }}>
          <Text style={{ fontFamily: FONT.medium, fontSize: 15, lineHeight: 21, color: COLORS.text }}>{responseTitle(r, formatRupees)}</Text>
          <Text style={{ fontFamily: FONT.regular, fontSize: 12.5, color: COLORS.muted }}>{responseWhen(r, localDay(r.created_at), today)}</Text>
          <View style={{ flexDirection: 'row', gap: 18, marginTop: 2 }}>
            {r.kind === 'paid' ? (
              <>
                <Action label="Confirm" color={theme.accentText} onPress={() => onConfirm(r)} />
                <Action label="Not received" color={COLORS.muted} onPress={() => notReceived(r)} />
              </>
            ) : r.kind === 'join' ? (
              <>
                <Action label="Approve" color={theme.accentText} onPress={() => answer(r, 'confirmed', `${r.person ?? 'They'} can use the group on the web`)} />
                <Action label="Decline" color={COLORS.muted} onPress={() => decline(r)} />
              </>
            ) : r.kind === 'account' ? (
              <>
                <Action label="Pick account" color={theme.accentText} onPress={() => setPicking(r)} />
                <Action label="Skip" color={COLORS.muted} onPress={() => skip(r)} />
              </>
            ) : (
              <Action label="Got it" color={theme.accentText} onPress={() => answer(r, 'dismissed')} />
            )}
          </View>
        </View>
      ))}
      <PickAccountSheet response={picking} onClose={() => setPicking(null)} onDone={(t) => onDone?.(t)} />
    </Card>
  );
}

function Action({ label, color, onPress }: { label: string; color: string; onPress: () => void }) {
  return (
    <TouchableOpacity accessibilityRole="button" onPress={onPress} style={{ minHeight: 36, justifyContent: 'center' }}>
      <Text style={{ fontFamily: FONT.semibold, fontSize: 14.5, color }}>{label}</Text>
    </TouchableOpacity>
  );
}
