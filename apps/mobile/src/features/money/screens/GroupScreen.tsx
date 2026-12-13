import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, Share, Switch, Text, TouchableOpacity, View } from 'react-native';

import { COLORS, FONT, ROLES, TYPE, useDashboardTheme } from '@/features/money/palette';
import { toErrorMessage } from '@/lib/api';
import { LinkResponses } from '../components/LinkResponses';
import { PrimaryButton, SecondaryButton } from '../components/ui';
import { formatDate, toISODate } from '../dates';
import { formatRupees as realRupees } from '../format';
import { expenseMeta, memberLine, myBalanceLine, nameIn, stepLine } from '../groups/model';
import { useSharedFlows } from '../groups/useSharedFlows';
import { useArchiveGroup, useGroup, useGroupActivity, useLinkResponses, useNetWorth, useToday, useUnlinkGroupMember, useUpdateGroup } from '../hooks';
import { activityText, activityWhen, groupSummary, shareLinks } from '../k3';
import { DetailScreen, Headline, SignedIn } from '../month/parts';
import { useRupees } from '../privacy';
import { CardError, EmptyState, GhostChip, Skeleton, TodayCard } from '../today/parts';
import type { GroupDetail } from '../types';

export function GroupScreen({ id }: { id: string }) {
  return (
    <SignedIn>
      <GroupBody id={id} />
    </SignedIn>
  );
}

/**
 * One group (spec P3): your balance, everyone's balance, who pays whom to settle
 * up, expenses and settlements. Add expense, Settle up, Edit group, Archive.
 * K3: an Activity tab beside Expenses, and Share summary to WhatsApp.
 * S1: Share link, and what people said on it.
 * S2: members who use the group on the web say so; tap to stop that.
 * Opened with ?expense=<id> from a transaction row, it opens that expense's editor.
 */
function GroupBody({ id }: { id: string }) {
  const formatRupees = useRupees();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { expense: expenseParam } = useLocalSearchParams<{ expense?: string }>();
  const todayISO = toISODate(useToday());
  const detail = useGroup(id);
  const accounts = useNetWorth(todayISO).data?.accounts ?? [];
  const flows = useSharedFlows({ accounts });
  const archive = useArchiveGroup();
  const update = useUpdateGroup();
  const unlink = useUnlinkGroupMember();
  const responses = (useLinkResponses().data ?? []).filter((r) => r.scope === 'group' && r.group_id === id);
  const theme = useDashboardTheme();
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<'expenses' | 'activity'>('expenses');
  const activity = useGroupActivity(id, tab === 'activity');
  const openedParam = useRef(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await queryClient.invalidateQueries({ queryKey: ['money'] });
    } finally {
      setRefreshing(false);
    }
  };

  const d = detail.data;
  // A transaction row's "edit this group expense".
  useEffect(() => {
    if (!d || !expenseParam || openedParam.current) return;
    const e = d.expenses.find((x) => x.id === expenseParam);
    if (e) {
      openedParam.current = true;
      flows.openGroupExpense(id, e);
    }
  }, [d, expenseParam, flows, id]);

  if (!d) {
    return (
      <DetailScreen title="Group">
        {detail.isError ? (
          <CardError message="Couldn't load this group." onRetry={() => void detail.refetch()} />
        ) : (
          <Skeleton lines={[{ width: '60%', height: 40 }, { width: '100%', height: 120 }]} />
        )}
      </DetailScreen>
    );
  }

  const me = d.members.find((m) => m.is_me);
  // Khata K2: with three or more people, the fewest payments can differ from who owes whom.
  const simplify = d.group.simplify !== false;
  const canSimplify = d.members.filter((m) => !m.removed).length > 2;
  const setSimplify = async (on: boolean) => {
    try {
      await update.mutateAsync({ id: d.group.id, name: d.group.name, icon: d.group.icon, simplify: on, add_members: [], remove_members: [] });
    } catch (err) {
      Alert.alert("Couldn't change it", toErrorMessage(err, 'Please try again.'));
    }
  };
  const confirmArchive = () =>
    Alert.alert(`Archive ${d.group.name}?`, 'It leaves your groups. Its history stays in Transactions.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Archive',
        style: 'destructive',
        onPress: async () => {
          try {
            await archive.mutateAsync(d.group.id);
            router.back();
          } catch (err) {
            Alert.alert("Couldn't archive", toErrorMessage(err, 'Please try again.'));
          }
        },
      },
    ]);

  const confirmUnlink = (m: GroupDetail['members'][number]) =>
    Alert.alert(`${m.name} uses ${d.group.name} on the web`, `They can see it and add expenses at khata.cuemoney.in. Stop that? They can ask again from your link.`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Stop',
        style: 'destructive',
        onPress: () =>
          void unlink
            .mutateAsync({ groupId: d.group.id, memberId: m.id })
            .then(() => flows.notify(`${m.name} can't use it on the web now`))
            .catch((err) => Alert.alert("Couldn't change it", toErrorMessage(err, 'Please try again.'))),
      },
    ]);

  return (
    <DetailScreen title={`${d.group.icon} ${d.group.name}`} refreshing={refreshing} onRefresh={refresh} overlay={flows.elements}>
      <Headline
        label="YOUR BALANCE"
        amount={formatRupees(Math.abs(d.group.my_balance_paise))}
        sub={myBalanceLine(d.group.my_balance_paise, formatRupees)}
      />
      <LinkResponses responses={responses} today={todayISO} onConfirm={flows.openConfirm} onDone={flows.notify} />
      <PrimaryButton label="Add expense" onPress={() => flows.openGroupExpense(d.group.id)} />
      <SecondaryButton label="Settle up" onPress={() => flows.openSettlement({ kind: 'group', groupId: d.group.id })} />

      <TodayCard title="Balances">
        {d.members
          .filter((m) => !m.removed || m.balance_paise !== 0)
          .map((m) => (
            <View key={m.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 36 }}>
              {m.linked ? (
                <TouchableOpacity accessibilityRole="button" accessibilityHint="Stop them using this group on the web" onPress={() => confirmUnlink(m)}>
                  <Text style={{ fontFamily: FONT.medium, fontSize: 14, color: COLORS.text }}>
                    {m.name}
                    <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: theme.accentText }}>  · on the web</Text>
                  </Text>
                </TouchableOpacity>
              ) : (
                <Text style={{ fontFamily: m.is_me ? FONT.semibold : FONT.medium, fontSize: 14, color: COLORS.text }}>{m.is_me ? 'You' : m.name}</Text>
              )}
              <Text style={{ fontFamily: FONT.regular, fontSize: 12.5, color: COLORS.muted }}>{memberLine(m, formatRupees)}</Text>
            </View>
          ))}
      </TodayCard>

      {d.settle_up.length || canSimplify ? (
        <TodayCard title="To settle up">
          {canSimplify ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
              <Text style={{ flex: 1, fontFamily: FONT.regular, fontSize: 12.5, lineHeight: 18, color: COLORS.muted }}>
                {simplify ? 'Shown as the fewest payments. Turn off to see who owes whom.' : 'Shown as who owes whom. Turn on for the fewest payments.'}
              </Text>
              <Switch
                accessibilityLabel="Fewest payments"
                value={simplify}
                disabled={update.isPending}
                onValueChange={(on) => void setSimplify(on)}
                trackColor={{ true: theme.accent, false: COLORS.border }}
              />
            </View>
          ) : null}
          {d.settle_up.length === 0 ? (
            <Text style={{ fontFamily: FONT.medium, fontSize: 14, color: COLORS.muted, minHeight: 36 }}>Everyone is square.</Text>
          ) : null}
          {d.settle_up.map((s) => (
            <TouchableOpacity
              key={`${s.from_member}:${s.to_member}`}
              accessibilityRole="button"
              accessibilityHint="Records this settlement"
              onPress={() => flows.openSettlement({ kind: 'group', groupId: d.group.id, from: s.from_member, to: s.to_member, amountPaise: s.amount_paise })}
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 }}>
              <Text style={{ fontFamily: FONT.medium, fontSize: 14, color: COLORS.text, flex: 1 }}>{stepLine(d, s, formatRupees)}</Text>
              <Text style={{ fontFamily: FONT.semibold, fontSize: 13, color: ROLES.accent }}>Record ›</Text>
            </TouchableOpacity>
          ))}
        </TodayCard>
      ) : null}

      <View style={{ flexDirection: 'row', backgroundColor: COLORS.card, borderRadius: 16, borderWidth: 1, borderColor: COLORS.cardBorder, padding: 4 }}>
        {(['expenses', 'activity'] as const).map((t) => (
          <TouchableOpacity
            key={t}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t }}
            onPress={() => setTab(t)}
            style={{ flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: tab === t ? ROLES.accentSoft : 'transparent' }}>
            <Text style={{ fontFamily: tab === t ? FONT.semibold : FONT.medium, fontSize: 14, color: tab === t ? ROLES.accent : COLORS.muted }}>
              {t === 'expenses' ? 'Expenses' : 'Activity'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {tab === 'activity' ? (
        <TodayCard title="Activity">
          {activity.data ? (
            activity.data.length === 0 ? (
              <Text style={{ fontFamily: FONT.medium, fontSize: 14, color: COLORS.muted }}>Nothing yet.</Text>
            ) : (
              activity.data.map((a, i) => (
                <View key={`${a.at}:${a.subject_id ?? ''}:${i}`} style={{ gap: 2, paddingVertical: 8, minHeight: 48 }}>
                  <Text style={{ fontFamily: FONT.medium, fontSize: 13.5, lineHeight: 19, color: COLORS.text }}>{activityText(a, d.members, formatRupees)}</Text>
                  <Text style={{ ...TYPE.meta, color: COLORS.muted }}>{activityWhen(new Date(a.at))}</Text>
                </View>
              ))
            )
          ) : activity.isError ? (
            <CardError message="Couldn't load the activity." onRetry={() => void activity.refetch()} />
          ) : (
            <Skeleton lines={[{ width: '90%', height: 18 }, { width: '70%', height: 18 }]} />
          )}
        </TodayCard>
      ) : null}

      {tab === 'expenses' ? (
        <TodayCard title="Expenses">
          {d.expenses.length === 0 ? (
            <EmptyState text="Nothing shared yet." action="Add expense" onAction={() => flows.openGroupExpense(d.group.id)} />
          ) : (
            d.expenses.map((e) => (
              <TouchableOpacity
                key={e.id}
                accessibilityRole="button"
                onPress={() => flows.openGroupExpense(d.group.id, e)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: FONT.semibold, fontSize: 13.5, color: COLORS.text }}>{e.description}</Text>
                  <Text style={{ ...TYPE.meta, color: COLORS.muted }}>
                    {formatDate(e.occurred_on)} · {expenseMeta(d, e.paid_by, e.split, Object.keys(e.shares).length)}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ ...TYPE.rowAmount, color: COLORS.text }}>{formatRupees(e.amount_paise)}</Text>
                  <Text style={{ ...TYPE.meta, color: COLORS.muted }}>
                    {e.my_share_paise ? `Your share ${formatRupees(e.my_share_paise)}` : 'Not your share'}
                  </Text>
                </View>
              </TouchableOpacity>
            ))
          )}
        </TodayCard>
      ) : null}

      {tab === 'expenses' && d.settlements.length ? (
        <TodayCard title="Settlements">
          {d.settlements.map((s) => (
            <TouchableOpacity
              key={s.id}
              accessibilityRole="button"
              accessibilityHint="Offers to delete this settlement"
              onPress={() =>
                Alert.alert('Delete this settlement?', `${stepLine(d, s, formatRupees)} on ${formatDate(s.occurred_on)}.`, [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => void flows.deleteSettlement(s.id) },
                ])
              }
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 }}>
              <View>
                <Text style={{ fontFamily: FONT.medium, fontSize: 13.5, color: COLORS.text }}>
                  {nameIn(d, s.from_member)} paid {nameIn(d, s.to_member) === 'You' ? 'you' : nameIn(d, s.to_member)}
                </Text>
                <Text style={{ ...TYPE.meta, color: COLORS.muted }}>{formatDate(s.occurred_on)}</Text>
              </View>
              <Text style={{ ...TYPE.rowAmount, color: COLORS.text }}>{formatRupees(s.amount_paise)}</Text>
            </TouchableOpacity>
          ))}
        </TodayCard>
      ) : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {d.expenses.length ? <GhostChip label="Share summary" onPress={() => void shareSummary(d)} /> : null}
        <GhostChip label="Share link" onPress={() => flows.openShareLink({ scope: 'group', groupId: d.group.id }, d.group.name)} />
        <GhostChip label="Edit group" onPress={() => flows.openGroupForm(d)} />
        <GhostChip label="Archive" onPress={confirmArchive} />
      </View>
      <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted }}>
        Only your share of each expense counts as your spending. {me ? myBalanceLine(me.balance_paise, formatRupees) : ''} in this group,
        counted in your net worth apart from personal Khata.
      </Text>
    </DetailScreen>
  );
}


/**
 * Share summary (K3): total, each share and the Settle up payments, to WhatsApp's
 * chat picker. Real amounts, even while they are hidden on screen: it is written
 * to be sent. Without WhatsApp, the phone's share sheet.
 */
async function shareSummary(d: GroupDetail) {
  const text = groupSummary(`${d.group.icon} ${d.group.name}`, d.members, d.expenses, d.settle_up, realRupees);
  const links = shareLinks(text);
  try {
    await Linking.openURL(links.whatsapp);
  } catch {
    await Share.share({ message: text }).catch(() => undefined);
  }
}
