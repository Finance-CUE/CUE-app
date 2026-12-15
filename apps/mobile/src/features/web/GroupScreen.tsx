import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { ChipRow, PrimaryButton, SecondaryButton } from '@/features/money/components/ui';
import { COLORS, FONT, HEADING_FONT } from '@/features/money/palette';
import { toErrorMessage } from '@/lib/api';
import { formatDate } from '../money/dates';
import { formatRupees } from '../money/format';
import { expenseMeta, memberLine, myBalanceLine, nameIn, stepLine } from '../money/groups/model';
import { activityText, activityWhen } from '../money/k3';
import { ExpenseDialog } from './ExpenseDialog';
import { useSharedActivity, useSharedGroup } from './hooks';
import { addedBy, asMembers, meIn } from './model';
import { PaymentDialog, type PaymentPreset } from './PaymentDialog';
import type { SharedExpense } from './types';
import { ErrorLine, LinkButton, Loading, Muted, NoticeLine, Panel, useNotice, WebOnly, WebPage } from './ui';

/**
 * Khata on the web (S2): one group someone shared with you. Balances, Settle up,
 * expenses, payments and Activity, as in the app. Add expenses, change the ones
 * you added, and record payments you made or received.
 */
export function GroupScreen() {
  return (
    <WebOnly>
      <Group />
    </WebOnly>
  );
}

type Open = { name: 'expense'; expense: SharedExpense | null } | { name: 'payment'; preset: PaymentPreset } | null;

function Group() {
  const { id = '' } = useLocalSearchParams<{ id?: string }>();
  const q = useSharedGroup(id);
  const [tab, setTab] = useState<'expenses' | 'activity'>('expenses');
  const activity = useSharedActivity(id, tab === 'activity');
  const [open, setOpen] = useState<Open>(null);
  const [notice, notify] = useNotice();

  if (q.isLoading) return <Loading />;
  if (!q.data) {
    return (
      <WebPage back={{ label: 'Your groups', href: '/w' }}>
        <Panel>
          <ErrorLine message={toErrorMessage(q.error, "Couldn't load this group.")} />
          <LinkButton label="Try again" onPress={() => void q.refetch()} />
        </Panel>
      </WebPage>
    );
  }

  const d = q.data;
  const members = asMembers(d.members);
  const view = { members };
  const me = meIn(d);
  const close = () => setOpen(null);

  return (
    <WebPage back={{ label: 'Your groups', href: '/w' }}>
      <View style={{ gap: 4 }}>
        <Text style={{ fontFamily: HEADING_FONT, fontSize: 30, color: COLORS.text }}>
          {d.group.icon} {d.group.name}
        </Text>
        <Muted>
          {d.group.owner_name}'s group · you're {me?.name ?? 'in it'}
        </Muted>
      </View>

      <Panel title="Your balance">
        <Text style={{ fontFamily: HEADING_FONT, fontSize: 34, color: COLORS.text }}>{formatRupees(Math.abs(d.group.my_balance_paise))}</Text>
        <Muted>{myBalanceLine(d.group.my_balance_paise, formatRupees)}</Muted>
      </Panel>

      <NoticeLine text={notice} />
      <PrimaryButton label="Add expense" onPress={() => setOpen({ name: 'expense', expense: null })} />
      <SecondaryButton label="Record a payment" onPress={() => setOpen({ name: 'payment', preset: null })} />

      <Panel title="Balances">
        {members
          .filter((m) => !m.removed || m.balance_paise !== 0)
          .map((m) => (
            <View key={m.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 32, gap: 12 }}>
              <Text style={{ fontFamily: m.is_me ? FONT.semibold : FONT.medium, fontSize: 14, color: COLORS.text }}>{m.is_me ? 'You' : m.name}</Text>
              <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: COLORS.muted }}>{memberLine(m, formatRupees)}</Text>
            </View>
          ))}
      </Panel>

      <Panel title="To settle up">
        {d.settle_up.length ? (
          d.settle_up.map((s) => (
            <View key={`${s.from_member}:${s.to_member}`} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <Text style={{ flex: 1, fontFamily: FONT.medium, fontSize: 14, color: COLORS.text }}>{stepLine(view, s, formatRupees)}</Text>
              {s.from_member === d.group.me || s.to_member === d.group.me ? (
                <LinkButton
                  label="Record it"
                  onPress={() => setOpen({ name: 'payment', preset: { from: s.from_member, to: s.to_member, amountPaise: s.amount_paise } })}
                />
              ) : null}
            </View>
          ))
        ) : (
          <Muted>Everyone is settled up.</Muted>
        )}
      </Panel>

      <ChipRow
        options={[
          { value: 'expenses' as const, label: 'Expenses' },
          { value: 'activity' as const, label: 'Activity' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'expenses' ? (
        <>
          <Panel title="Expenses">
            {d.expenses.length ? (
              d.expenses.map((e, i) => (
                <View key={e.id} style={{ gap: 3, paddingTop: i ? 10 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: COLORS.cardBorder }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                    <Text style={{ flex: 1, fontFamily: FONT.semibold, fontSize: 15, color: COLORS.text }}>{e.description}</Text>
                    <Text style={{ fontFamily: FONT.semibold, fontSize: 15, color: COLORS.text }}>{formatRupees(e.amount_paise)}</Text>
                  </View>
                  <Muted>
                    {expenseMeta(view, e.paid_by, e.split, Object.values(e.shares).filter((v) => v > 0).length)} · {formatDate(e.occurred_on)}
                  </Muted>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                    <Text style={{ fontFamily: FONT.regular, fontSize: 12.5, color: COLORS.muted }}>{addedBy(e, d.members)}</Text>
                    {e.yours ? <LinkButton label="Edit" onPress={() => setOpen({ name: 'expense', expense: e })} /> : null}
                  </View>
                </View>
              ))
            ) : (
              <Muted>No expenses yet. Add the first one.</Muted>
            )}
          </Panel>
          {d.settlements.length ? (
            <Panel title="Payments">
              {d.settlements.map((s) => (
                <View key={s.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                  <Text style={{ flex: 1, fontFamily: FONT.medium, fontSize: 14, color: COLORS.text }}>
                    {nameIn(view, s.from_member)} paid {nameIn(view, s.to_member) === 'You' ? 'you' : nameIn(view, s.to_member)}
                  </Text>
                  <Text style={{ fontFamily: FONT.medium, fontSize: 14, color: COLORS.text }}>{formatRupees(s.amount_paise)}</Text>
                  <Text style={{ fontFamily: FONT.regular, fontSize: 12.5, color: COLORS.muted }}>{formatDate(s.occurred_on)}</Text>
                </View>
              ))}
            </Panel>
          ) : null}
        </>
      ) : (
        <Panel title="Activity">
          {activity.isLoading ? <Loading /> : null}
          {activity.isError ? <ErrorLine message="Couldn't load the activity." /> : null}
          {activity.data && !activity.data.length ? <Muted>Nothing yet.</Muted> : null}
          {(activity.data ?? []).map((a, i) => (
            <View key={`${a.at}:${i}`} style={{ gap: 2, paddingTop: i ? 8 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: COLORS.cardBorder }}>
              <Text style={{ fontFamily: FONT.medium, fontSize: 14, lineHeight: 20, color: COLORS.text }}>
                {activityText(a, members, formatRupees, d.group.owner_name)}
              </Text>
              <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted }}>{activityWhen(new Date(a.at))}</Text>
            </View>
          ))}
        </Panel>
      )}

      <ExpenseDialog
        detail={d}
        visible={open?.name === 'expense'}
        expense={open?.name === 'expense' ? open.expense : null}
        onClose={close}
        onDone={notify}
      />
      <PaymentDialog detail={d} visible={open?.name === 'payment'} preset={open?.name === 'payment' ? open.preset : null} onClose={close} onDone={notify} />
    </WebPage>
  );
}
