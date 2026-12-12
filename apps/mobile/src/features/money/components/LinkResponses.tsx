import { Alert, Text, TouchableOpacity, View } from 'react-native';

import { toErrorMessage } from '@/lib/api';
import { COLORS, FONT, useDashboardTheme } from '@/features/money/palette';
import { useResolveLinkResponse } from '../hooks';
import { localDay } from '../k3';
import { formatRupees } from '../format';
import { responseTitle, responseWhen } from '../s1';
import type { LinkResponse } from '../types';
import { Card } from './ui';

/**
 * What people said on links you shared (Khata spec S1, "Trust: confirming
 * payments"). "I've paid" counts only once you Confirm: that opens the payment
 * sheet, filled in. Not received tells nobody anything; it just clears the row.
 * Real amounts even while amounts are hidden: these are their words.
 */
export function LinkResponses({
  responses,
  today,
  onConfirm,
}: {
  responses: LinkResponse[];
  today: string;
  onConfirm: (r: LinkResponse) => void;
}) {
  const theme = useDashboardTheme();
  const resolve = useResolveLinkResponse();
  if (!responses.length) return null;

  const answer = (r: LinkResponse, status: 'rejected' | 'dismissed') =>
    void resolve.mutateAsync({ id: r.id, status }).catch((err) => Alert.alert(toErrorMessage(err, "Couldn't save that. Please try again.")));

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
            ) : (
              <Action label="Got it" color={theme.accentText} onPress={() => answer(r, 'dismissed')} />
            )}
          </View>
        </View>
      ))}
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
