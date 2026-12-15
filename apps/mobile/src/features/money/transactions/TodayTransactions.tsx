import { useMemo } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import { COLORS, FONT, useDashboardTheme } from '@/features/money/palette';
import { RupeeIcon } from '../components/icons';
import { useTransactions } from '../hooks';
import { shortDay } from '../today/model';
import { CardError, EmptyState, Eyebrow, Skeleton, TodayCard } from '../today/parts';
import type { Account, LedgerTxn } from '../types';
import { latestForDay } from './model';
import { pendingTxn } from '../offline/model';
import { useOutbox } from '../offline/outbox';
import { TxnRow } from './TxnRow';

/**
 * Spec 4.9: "TODAY" (or the selected date) with View all, and that day's
 * latest five entries, newest first. Reads the ledger, so income, transfers
 * and Khata show here as well as spending.
 */
export function TodayTransactions({
  day,
  isToday,
  accounts,
  onOpen,
  onLongPress,
  onAdd,
  onViewAll,
}: {
  day: string;
  isToday: boolean;
  accounts: Account[];
  onOpen: (t: LedgerTxn) => void;
  onLongPress?: (t: LedgerTxn) => void;
  onAdd: () => void;
  onViewAll: () => void;
}) {
  const theme = useDashboardTheme();
  const query = useTransactions(day, day);
  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  // Entries waiting to sync show too, tagged "Will sync".
  const queued = useOutbox((s) => s.items);
  const waiting = queued.filter((q) => q.input.occurred_on === day).map(pendingTxn);
  const rows = query.data ? latestForDay([...waiting, ...query.data], day) : waiting.length ? waiting : null;

  const title = <Eyebrow>{isToday ? 'TODAY' : shortDay(day).toUpperCase()}</Eyebrow>;
  const viewAll = (
    <TouchableOpacity accessibilityRole="button" onPress={onViewAll} hitSlop={10}>
      <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: theme.accentText }}>View all</Text>
    </TouchableOpacity>
  );

  return (
    <TodayCard title={title} right={viewAll}>
      {rows === null ? (
        query.isError ? (
          <CardError message="Couldn't load your transactions." onRetry={() => void query.refetch()} />
        ) : (
          <Skeleton lines={[{ width: '100%', height: 36 }, { width: '100%', height: 36 }]} />
        )
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<RupeeIcon color={theme.accent} size={48} />}
          text={isToday ? 'Your financial story starts here. Add your first transaction.' : `Nothing logged on ${shortDay(day)}.`}
          action={isToday ? 'Add a transaction' : 'Add for this date'}
          onAction={onAdd}
        />
      ) : (
        <View>
          {rows.map((t) => (
            <TxnRow key={t.id} txn={t} accounts={byId} onPress={() => onOpen(t)} onLongPress={onLongPress ? () => onLongPress(t) : undefined} />
          ))}
        </View>
      )}
    </TodayCard>
  );
}
