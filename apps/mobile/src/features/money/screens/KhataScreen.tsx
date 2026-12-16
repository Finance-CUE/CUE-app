import { useQueryClient } from '@tanstack/react-query';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Text, TouchableOpacity, View } from 'react-native';

import { COLORS, FONT, HEADING_FONT, ROLES, useDashboardTheme } from '@/features/money/palette';
import { LinkResponses } from '../components/LinkResponses';
import { Card, EmptyCard, Fab, Row, ScreenHeader, ScreenScroll, SectionHeader, useProfileAvatar } from '../components/ui';
import { toISODate } from '../dates';
import { myBalanceLine } from '../groups/model';
import { useSharedFlows } from '../groups/useSharedFlows';
import { useGroups, useKhataPeople, useLinkResponses, useNetWorth, useToday } from '../hooks';
import { directionWord, personalOpen, personSentence, personSubline, sortPeople } from '../khata';
import { useRupees } from '../privacy';
import { LightButton } from '../today/parts';
import type { KhataPerson } from '../types';
import { useScreenLoaded } from '@/features/events/hooks';

type Tab = 'people' | 'groups';
type Filter = 'owed' | 'owe' | null;

// "This is the ledger no bank app shows you": on the empty state, and once per session after that.
let footerShownThisSession = false;

/**
 * Khata (Khata spec K1): one balance per person across personal entries and
 * every group. The two tiles match the net worth breakdown to the rupee.
 * People lists everyone you have a balance with, overdue first; payments
 * start from a person, so the direction is never in doubt.
 * ?tab=groups opens Groups; ?filter=owed|owe filters People to one side.
 */
export function KhataScreen() {
  // Masked while the eye toggle hides amounts; names and directions stay visible.
  const formatRupees = useRupees();
  const theme = useDashboardTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const avatar = useProfileAvatar();
  const params = useLocalSearchParams<{ tab?: string; filter?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === 'groups' ? 'groups' : 'people');
  const [filter, setFilter] = useState<Filter>(params.filter === 'owed' || params.filter === 'owe' ? params.filter : null);
  const [showSettled, setShowSettled] = useState(false);
  useEffect(() => {
    if (params.tab === 'groups') setTab('groups');
    if (params.tab === 'people' || params.tab === 'personal') setTab('people');
    setFilter(params.filter === 'owed' || params.filter === 'owe' ? params.filter : null);
  }, [params.tab, params.filter]);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await queryClient.invalidateQueries({ queryKey: ['money'] });
    } finally {
      setRefreshing(false);
    }
  };
  const today = toISODate(useToday());
  const peopleQuery = useKhataPeople(today);
  useScreenLoaded('khata', Boolean(peopleQuery.data));
  const groups = useGroups();
  const accounts = useNetWorth(today).data?.accounts ?? [];
  const flows = useSharedFlows({ accounts, onGroupCreated: (id) => router.push(`/group/${id}` as Href) });
  const responses = useLinkResponses().data ?? [];

  const data = peopleQuery.data;
  const everyone = sortPeople(data?.people ?? [], today);

  const owesYou = everyone.filter((p) => p.net_paise > 0);
  const youOwe = everyone.filter((p) => p.net_paise < 0);
  const settled = everyone.filter((p) => p.net_paise === 0);
  const empty = peopleQuery.isSuccess && everyone.length === 0;
  const [showFooter] = useState(() => !footerShownThisSession);
  useEffect(() => {
    footerShownThisSession = true;
  }, []);

  const pay = (p: KhataPerson, fromThem: boolean) => flows.openSettlement({ kind: 'person', person: p.name, fromThem });
  // Khata K2: a person opens their own screen, with the whole history.
  const openPerson = (p: KhataPerson) => router.push(`/person/${encodeURIComponent(p.name)}` as Href);

  // Khata K3: a long press on someone who owes you offers a reminder too.
  const longPress = (p: KhataPerson, canPay: boolean) => {
    if (p.net_paise <= 0) {
      if (canPay) pay(p, false);
      return;
    }
    Alert.alert(p.name, personSentence(p.name, p.net_paise, formatRupees), [
      { text: 'Remind on WhatsApp', onPress: () => flows.openRemind(p) },
      ...(canPay ? [{ text: 'Record a payment', onPress: () => pay(p, true) }] : []),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };

  const personRow = (p: KhataPerson) => {
    const sub = personSubline(p, today);
    const side = p.net_paise > 0;
    const canPay = p.net_paise !== 0 && personalOpen(p, side) > 0;
    const hasMenu = side || canPay;
    return (
      <TouchableOpacity
        key={p.key}
        accessibilityRole="button"
        accessibilityLabel={`${personSentence(p.name, p.net_paise, formatRupees)}${sub ? `, ${sub.text}` : ''}`}
        accessibilityHint={side ? 'Long press to remind or record a payment' : canPay ? 'Long press to record a payment' : undefined}
        onPress={() => openPerson(p)}
        onLongPress={hasMenu ? () => longPress(p, canPay) : undefined}
        activeOpacity={0.7}
        style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }}>
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: theme.tint, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: FONT.semibold, fontSize: 16, color: theme.accentText }}>{p.name.slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: FONT.semibold, fontSize: 15, color: COLORS.text }} numberOfLines={1}>
            {p.name}
          </Text>
          {sub ? (
            <Text style={{ fontFamily: sub.overdue ? FONT.medium : FONT.regular, fontSize: 12.5, color: sub.overdue ? ROLES.attention : COLORS.muted }}>
              {sub.text}
              {sub.overdue && side ? (
                <Text
                  accessibilityRole="button"
                  accessibilityLabel={`Remind ${p.name}`}
                  onPress={() => flows.openRemind(p)}
                  style={{ fontFamily: FONT.semibold, color: theme.accentText }}>
                  {'  ·  Remind'}
                </Text>
              ) : null}
            </Text>
          ) : null}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontFamily: FONT.semibold, fontSize: 15, color: COLORS.text }}>{formatRupees(Math.abs(p.net_paise))}</Text>
          <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted }}>{directionWord(p.net_paise)}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  const section = (title: string, list: KhataPerson[]) =>
    list.length ? (
      <>
        <SectionHeader
          title={title}
          right={
            <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted }}>
              {formatRupees(Math.abs(list.reduce((s, p) => s + p.net_paise, 0)))}
            </Text>
          }
        />
        <Card>{list.map(personRow)}</Card>
      </>
    ) : null;

  const tile = (label: string, paise: number, line: string, side: 'owed' | 'owe') => {
    const on = filter === side;
    return (
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        accessibilityLabel={`${label} ${formatRupees(paise)}, ${line}. ${on ? 'Showing only these people. Tap to show everyone.' : 'Tap to show only these people.'}`}
        onPress={() => {
          setTab('people');
          setFilter(on ? null : side);
        }}
        activeOpacity={0.8}
        style={{ flex: 1 }}>
        <Card style={{ gap: 2, borderColor: on ? theme.accent : COLORS.cardBorder }}>
          <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted }}>{label}</Text>
          <Text style={{ fontFamily: HEADING_FONT, fontSize: 22, color: COLORS.text }}>{formatRupees(paise)}</Text>
          <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted }}>{line}</Text>
        </Card>
      </TouchableOpacity>
    );
  };
  const count = (n: number, to: 'from' | 'to') => `${to} ${n} ${n === 1 ? 'person' : 'people'}`;
  const g = groups.data;
  const activeGroups = (g?.groups ?? []).filter((x) => x.my_balance_paise !== 0);
  const squareGroups = (g?.groups ?? []).filter((x) => x.my_balance_paise === 0);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.background }}>
      <ScreenScroll refreshing={refreshing} onRefresh={refresh}>
        <ScreenHeader eyebrow="The quiet ledger" title="Khata" {...avatar} />
        {data ? (
          <View style={{ flexDirection: 'row', gap: 12 }}>
            {tile('Owed to you', data.owed_to_you_paise, count(data.owed_count, 'from'), 'owed')}
            {tile('You owe', data.you_owe_paise, count(data.owe_count, 'to'), 'owe')}
          </View>
        ) : null}
        <LinkResponses responses={responses} today={today} onConfirm={flows.openConfirm} onDone={flows.notify} />
        <View style={{ flexDirection: 'row', backgroundColor: COLORS.card, borderRadius: 16, borderWidth: 1, borderColor: COLORS.cardBorder, padding: 4 }}>
          {(['people', 'groups'] as const).map((t) => (
            <TouchableOpacity
              key={t}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === t }}
              onPress={() => setTab(t)}
              style={{ flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: tab === t ? ROLES.accentSoft : 'transparent' }}>
              <Text style={{ fontFamily: tab === t ? FONT.semibold : FONT.medium, fontSize: 14, color: tab === t ? ROLES.accent : COLORS.muted }}>
                {t === 'people' ? 'People' : 'Groups'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {tab === 'people' ? (
          <>
            {filter ? (
              <TouchableOpacity accessibilityRole="button" onPress={() => setFilter(null)} style={{ minHeight: 44, justifyContent: 'center' }}>
                <Text style={{ fontFamily: FONT.medium, fontSize: 13.5, color: theme.accentText }}>
                  Showing {filter === 'owed' ? 'people who owe you' : 'people you owe'} · Show everyone
                </Text>
              </TouchableOpacity>
            ) : null}
            {peopleQuery.isLoading ? (
              <Card>
                <ActivityIndicator color={theme.accent} />
              </Card>
            ) : peopleQuery.isError && !data ? (
              <EmptyCard text="Couldn't load your Khata. Pull down to try again." />
            ) : empty ? (
              <EmptyCard text="Lent someone money, or split a bill? Keep track here, so nothing is forgotten." />
            ) : (
              <>
                {filter !== 'owe' ? section('Owe you', owesYou) : null}
                {filter !== 'owed' ? section('You owe', youOwe) : null}
                {!filter && owesYou.length === 0 && youOwe.length === 0 ? <EmptyCard text="You're all square with everyone ✓" /> : null}
                {!filter && settled.length ? (
                  <>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityState={{ expanded: showSettled }}
                      onPress={() => setShowSettled((v) => !v)}
                      style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={{ fontFamily: FONT.semibold, fontSize: 15, color: COLORS.text }}>Settled ({settled.length})</Text>
                      <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted }}>{showSettled ? 'Hide' : 'Show'}</Text>
                    </TouchableOpacity>
                    {showSettled ? <Card>{settled.map(personRow)}</Card> : null}
                  </>
                ) : null}
              </>
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <LightButton label="Lend" onPress={() => flows.openLend('lent')} />
              <LightButton label="Borrow" onPress={() => flows.openLend('borrowed')} />
              <LightButton label="Split a bill" onPress={() => flows.openSplit({ person: '' })} />
            </View>
          </>
        ) : (
          <>
            <SectionHeader title="Your groups" />
            {groups.isLoading ? (
              <Card>
                <ActivityIndicator color={theme.accent} />
              </Card>
            ) : groups.isError ? (
              <EmptyCard text="Couldn't load your groups. Pull down to try again." />
            ) : g && g.groups.length ? (
              <Card>
                {[...activeGroups, ...squareGroups].map((x) => (
                  <Row
                    key={x.id}
                    left={<Text style={{ fontSize: 22 }}>{x.icon}</Text>}
                    title={x.name}
                    subtitle={`${x.member_count} people · ${x.my_balance_paise === 0 ? 'Settled' : myBalanceLine(x.my_balance_paise, formatRupees)}`}
                    onPress={() => router.push(`/group/${x.id}` as Href)}
                  />
                ))}
              </Card>
            ) : (
              <EmptyCard text="Trips, flats, dinners: split them in a group and CUE counts only your share as spending." />
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <LightButton label="+ New group" onPress={() => flows.openGroupForm(null)} />
              {g && g.groups.length ? <LightButton label="Add expense" onPress={() => flows.openGroupExpense(null)} /> : null}
            </View>
          </>
        )}

        {empty || showFooter ? (
          <Card style={{ backgroundColor: COLORS.sageTint, borderColor: COLORS.sageTint, borderRadius: 22, padding: 22 }}>
            <Text style={{ textAlign: 'center', fontSize: 16, lineHeight: 24, color: COLORS.text, fontFamily: HEADING_FONT }}>
              {'This is the ledger no bank app shows you.\nEvery rupee lent, borrowed or shared, on record and counted in your net worth.'}
            </Text>
          </Card>
        ) : null}
      </ScreenScroll>

      <Fab
        accessibilityLabel={tab === 'people' ? 'Lend or borrow' : 'Add a group expense'}
        onPress={() => (tab === 'people' ? flows.openLend('lent') : g && g.groups.length ? flows.openGroupExpense(null) : flows.openGroupForm(null))}
      />
      {flows.elements}
    </View>
  );
}
