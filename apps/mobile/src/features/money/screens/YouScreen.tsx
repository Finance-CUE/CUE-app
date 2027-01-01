import { useQuery } from '@tanstack/react-query';
import * as Application from 'expo-application';
import { type Href, useRouter } from 'expo-router';
import * as Updates from 'expo-updates';
import { useEffect, useState } from 'react';
import { Alert, AppState, Linking, Switch, Text, TouchableOpacity, View } from 'react-native';

import { fetchResult } from '@/features/assessment/api';
import { COLORS, HEADING_FONT, FONT, useDashboardTheme } from '@/features/money/palette';
import { useAuthStore } from '@/features/auth/store';
import { track } from '@/features/events/tracker';
import { guideFor } from '@/features/assessment/archetypeGuide';
import { MascotAvatar } from '@/features/mascots/Mascot';
import { fetchExportLink } from '@/features/privacy/api';
import { toErrorMessage } from '@/lib/api';
import { versionLine } from '@/features/updates/version';
import { Sparkline } from '../components/Sparkline';
import { Card, ChipRow, ScreenHeader, ScreenScroll, SecondaryButton, useProfileAvatar } from '../components/ui';
import { categoryLabel } from '../categories';
import { startOfWeek, toISODate } from '../dates';
import { usePrivacyStore, useRupees } from '../privacy';
import { useNudgePlan, useNudges, useSaveNudges, useSpends, useToday, useTrend, useUpi } from '../hooks';
import { askForNotifications, notificationsBlocked } from '../notifications';
import { DEFAULT_REMINDER, REMINDER_OPTIONS, timeLabel } from '../reminders';
import { DeleteAccountSheet } from '../sheets/DeleteAccountSheet';
import { UpiSheet } from '../sheets/UpiSheet';
import { weeklyReflection } from '../reflection';
import type { Nudges, PlannedNudge } from '../types';

/** v1.4 P2: one switch per class. "utility" is bills and Khata together. */
type NudgeRow = 'log' | 'utility' | 'pre_spend' | 'patterns' | 'weekly';
const NUDGE_ROWS: { key: NudgeRow; title: string; subtitle: string }[] = [
  { key: 'log', title: 'Reminders to log', subtitle: 'Off' },
  { key: 'utility', title: 'Bills and Khata', subtitle: 'Bills 3 days ahead and on the day, Khata due dates' },
  { key: 'pre_spend', title: 'Pre-spend pause', subtitle: 'Before unplanned spends' },
  { key: 'patterns', title: 'Pattern nudges', subtitle: 'Spending, Goal Jars, streaks and payday, when there is evidence' },
  { key: 'weekly', title: 'Weekly reflection', subtitle: 'Sunday evenings' },
];

function rowValue(n: Nudges, key: NudgeRow): boolean {
  if (key === 'log') return Boolean(n.log && n.log_time);
  if (key === 'utility') return (n.bills ?? true) && (n.khata ?? true);
  return n[key];
}

function rowPatch(n: Nudges, key: NudgeRow, on: boolean): Partial<Nudges> {
  if (key === 'log') return { log: on, log_time: n.log_time ?? DEFAULT_REMINDER };
  if (key === 'utility') return { bills: on, khata: on };
  return { [key]: on };
}

/** "Next: Tue, 7:45 pm" for the soonest planned nudge of these kinds, in device local time. */
function nextLabel(plan: PlannedNudge[] | undefined, kinds: PlannedNudge['kind'][]): string | undefined {
  const now = Date.now();
  const next = (plan ?? [])
    .filter((n) => kinds.includes(n.kind) && new Date(n.fire_at).getTime() > now)
    .sort((a, b) => new Date(a.fire_at).getTime() - new Date(b.fire_at).getTime())[0];
  if (!next) return undefined;
  const at = new Date(next.fire_at);
  const day = at.toLocaleDateString('en-IN', { weekday: 'short' });
  const time = at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
  return `Next: ${day}, ${time}`;
}

function takenLabel(computedAt: string | null): string | null {
  if (!computedAt) return null;
  const days = Math.max(0, Math.floor((Date.now() - new Date(computedAt).getTime()) / 86_400_000));
  const when = days === 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`;
  return `Based on your full assessment · taken ${when}`;
}

/** True when the user has turned CUE's notifications off in system settings. Rechecked on resume. */
function useNotificationsBlocked(): boolean {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const check = () => {
      notificationsBlocked().then(setBlocked, () => setBlocked(false));
    };
    check();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') check();
    });
    return () => sub.remove();
  }, []);
  return blocked;
}

export function YouScreen() {
  // Masked while the eye toggle hides amounts.
  const formatRupees = useRupees();
  const theme = useDashboardTheme();
  const startHidden = usePrivacyStore((s) => s.startHidden);
  const [deleting, setDeleting] = useState(false);
  const [editingUpi, setEditingUpi] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const upi = useUpi();
  const setStartHidden = usePrivacyStore((s) => s.setStartHidden);
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const result = useQuery({ queryKey: ['assessment', 'result'], queryFn: fetchResult });
  const nudges = useNudges();
  const plan = useNudgePlan(true).data;
  const now = useToday();
  const today = toISODate(now);
  const lastWeekStart = startOfWeek(now);
  lastWeekStart.setDate(lastWeekStart.getDate() - 7);
  const spends = useSpends(toISODate(lastWeekStart), today).data;
  const trend = useTrend(today);
  const reflection = spends ? weeklyReflection(spends, now) : null;
  const subtitles: Partial<Record<NudgeRow, string | undefined>> = {
    log:
      nudges.data?.log && nudges.data.log_time
        ? `Every day at ${timeLabel(nudges.data.log_time)}, unless you've logged`
        : undefined,
    pre_spend: nextLabel(plan, ['pre_spend']),
    patterns: nextLabel(plan, ['pattern', 'spending_up', 'milestone', 'streak', 'streak_broken', 'salary', 'large_purchase']),
    weekly:
      reflection && reflection.count > 0
        ? `${formatRupees(reflection.thisWeekPaise)} this week, ${formatRupees(reflection.lastWeekPaise)} last week${
            reflection.topCategory ? ` · ${categoryLabel(reflection.topCategory)}` : ''
          }`
        : undefined,
    utility: nextLabel(plan, ['khata', 'bill', 'subscription']),
  };
  const save = useSaveNudges();
  const blocked = useNotificationsBlocked();
  // Optimistic value for the switch being saved; cleared on settle so errors revert it.
  const [pending, setPending] = useState<Partial<Record<NudgeRow, boolean>>>({});

  const name = user?.full_name?.trim() || 'there';
  const { avatarLetter } = useProfileAvatar();
  const primary = result.data?.primary;
  const taken = takenLabel(result.data?.computed_at ?? null);

  const saveNudges = (patch: Partial<Nudges>, row?: NudgeRow, value?: boolean) => {
    if (!nudges.data || save.isPending) return;
    if (row) setPending({ [row]: value });
    save.mutate(
      { ...nudges.data, ...patch },
      {
        onError: () => Alert.alert('Could not save', 'Your notification setting was not saved. Please try again.'),
        onSettled: () => setPending({}),
      },
    );
  };
  const toggle = async (key: NudgeRow, value: boolean) => {
    if (!nudges.data) return;
    // Asked in context: turning on a reminder is when the permission makes sense.
    if (key === 'log' && value) await askForNotifications();
    saveNudges(rowPatch(nudges.data, key, value), key, value);
  };

  return (
    <ScreenScroll>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <ScreenHeader eyebrow="Your profile" title={name} avatarLetter={avatarLetter} />
        </View>
        <Sparkline points={trend.data ?? []} onPress={() => router.push('/net-worth' as Href) /* typed routes regenerate on next expo start */} />
      </View>

      <Card style={{ borderLeftWidth: 4, borderLeftColor: theme.accent }}>
        {result.isError ? (
          <>
            <Text style={{ fontFamily: FONT.medium, fontSize: 15, color: COLORS.muted }}>Could not load your pattern</Text>
            <TouchableOpacity accessibilityRole="button" onPress={() => result.refetch()} style={{ paddingVertical: 8 }}>
              <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: theme.accentText }}>Try again</Text>
            </TouchableOpacity>
          </>
        ) : primary ? (
          <>
            <Text style={{ fontFamily: FONT.regular, fontSize: 11, letterSpacing: 1, color: COLORS.muted }}>THE PATTERN CUE CURRENTLY SEES</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 }}>
              <MascotAvatar slug={primary.slug} size={44} background={`${guideFor(primary.slug).soft}88`} name={primary.name} />
              <Text style={{ flex: 1, fontSize: 24, color: COLORS.text, fontFamily: HEADING_FONT }}>{primary.name}</Text>
            </View>
            {result.data?.secondary ? (
              <Text style={{ fontFamily: FONT.medium, fontSize: 14, color: COLORS.text, marginTop: 4 }}>
                with {result.data.secondary.name} and {result.data.tertiary.name} in the mix
              </Text>
            ) : null}
            {taken ? <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted, marginTop: 6 }}>{taken}</Text> : null}
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => router.push('/profile' as Href)}
              hitSlop={8}
              style={{ paddingTop: 12 }}>
              <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: theme.accentText }}>
                See your full profile ›
              </Text>
            </TouchableOpacity>
          </>
        ) : result.data === null ? (
          <Text style={{ fontFamily: FONT.medium, fontSize: 15, color: COLORS.muted }}>Take the assessment to see your pattern</Text>
        ) : null}
      </Card>

      <SecondaryButton label="Retake assessment" onPress={() => router.push('/assessment?retake=1')} />

      <Card>
        <Text style={{ fontSize: 18, color: COLORS.text, marginBottom: 6, fontFamily: HEADING_FONT }}>Notifications</Text>
        {blocked ? (
          <View style={{ backgroundColor: COLORS.peachTint, borderRadius: 12, padding: 12, marginBottom: 6, gap: 6 }}>
            <Text style={{ fontFamily: FONT.medium, fontSize: 14, color: COLORS.text }}>
              Notifications are off for CUE, so reminders and nudges can't reach you.
            </Text>
            <TouchableOpacity accessibilityRole="button" onPress={() => Linking.openSettings()} hitSlop={8}>
              <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: theme.accentText }}>Open settings</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        {NUDGE_ROWS.map((r) => (
          <View key={r.key}>
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: FONT.medium, fontSize: 15, color: COLORS.text }}>{r.title}</Text>
                <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted }}>{subtitles[r.key] ?? r.subtitle}</Text>
              </View>
              <Switch
                value={pending[r.key] ?? (nudges.data ? rowValue(nudges.data, r.key) : r.key !== 'log')}
                disabled={!nudges.data || save.isPending}
                onValueChange={(v) => void toggle(r.key, v)}
                thumbColor={COLORS.white}
                trackColor={{ true: theme.accent, false: COLORS.track }}
                ios_backgroundColor={COLORS.track}
              />
            </View>
            {r.key === 'log' && nudges.data && rowValue(nudges.data, 'log') ? (
              <View style={{ paddingBottom: 8 }}>
                <ChipRow
                  options={REMINDER_OPTIONS}
                  value={nudges.data.log_time ?? DEFAULT_REMINDER}
                  onChange={(t) => saveNudges({ log_time: t })}
                />
              </View>
            ) : null}
          </View>
        ))}
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => router.push('/notifications' as Href)}
          hitSlop={8}
          style={{ paddingTop: 10, minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: theme.accentText }}>
            Notifications from the last 30 days ›
          </Text>
        </TouchableOpacity>
      </Card>

      <Card>
        <Text style={{ fontSize: 18, color: COLORS.text, marginBottom: 6, fontFamily: HEADING_FONT }}>Khata</Text>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={upi.data ? `Your UPI ID, ${upi.data}. Change` : 'Add your UPI ID'}
          onPress={() => setEditingUpi(true)}
          disabled={upi.isLoading}
          style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: FONT.medium, fontSize: 15, color: COLORS.text }}>Your UPI ID</Text>
            <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted }}>
              {upi.data ?? 'So people can pay you in one tap from links you share'}
            </Text>
          </View>
          <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: theme.accentText }}>{upi.data ? 'Change' : 'Add'}</Text>
        </TouchableOpacity>
      </Card>
      <UpiSheet visible={editingUpi} current={upi.data ?? null} onClose={() => setEditingUpi(false)} onDone={() => undefined} />

      <Card>
        <Text style={{ fontSize: 18, color: COLORS.text, marginBottom: 6, fontFamily: HEADING_FONT }}>Security</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: FONT.medium, fontSize: 15, color: COLORS.text }}>Start with amounts hidden</Text>
            <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted }}>
              Every time CUE opens, amounts show as ₹ ••••• until you tap the eye.
            </Text>
          </View>
          <Switch
            accessibilityLabel="Start with amounts hidden"
            value={startHidden}
            onValueChange={setStartHidden}
            thumbColor={COLORS.white}
            trackColor={{ true: theme.accent, false: COLORS.track }}
            ios_backgroundColor={COLORS.track}
          />
        </View>
        <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted }}>
          While amounts are hidden, CUE's preview in your recent apps is covered, and screenshots are blocked on Android.
        </Text>
      </Card>

      <Card>
        <Text style={{ fontSize: 18, color: COLORS.text, marginBottom: 6, fontFamily: HEADING_FONT }}>Your data</Text>
        <TouchableOpacity
          accessibilityRole="button"
          disabled={exporting}
          onPress={async () => {
            setExporting(true);
            setExportNote(null);
            try {
              const link = await fetchExportLink();
              await Linking.openURL(link.url);
              track('data_exported');
              setExportNote('Your browser is saving the file. The link works for ten minutes.');
            } catch (err) {
              setExportNote(toErrorMessage(err, "Couldn't make the download. Please try again."));
            } finally {
              setExporting(false);
            }
          }}
          style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: FONT.medium, fontSize: 15, color: COLORS.text }}>Download my data</Text>
            <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted }}>
              Everything CUE keeps for you, as one file (JSON) your browser saves.
            </Text>
          </View>
          <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: theme.accentText }}>{exporting ? 'Making…' : 'Download'}</Text>
        </TouchableOpacity>
        {exportNote ? <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted }}>{exportNote}</Text> : null}
      </Card>

      <TouchableOpacity
        accessibilityRole="button"
        onPress={async () => {
          await signOut();
          router.replace('/');
        }}
        style={{ alignSelf: 'center', paddingVertical: 12 }}>
        <Text style={{ fontFamily: FONT.medium, fontSize: 15, color: COLORS.muted }}>Sign out</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" onPress={() => setDeleting(true)} style={{ alignSelf: 'center', paddingVertical: 12 }}>
        <Text style={{ fontFamily: FONT.semibold, fontSize: 15, color: COLORS.error }}>Delete account</Text>
      </TouchableOpacity>
      <DeleteAccountSheet
        visible={deleting}
        onClose={() => setDeleting(false)}
        onDeleted={() => {
          setDeleting(false);
          router.replace('/');
        }}
      />
      <Text style={{ alignSelf: 'center', fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted, paddingBottom: 8 }}>
        {versionLine(Application.nativeApplicationVersion, Updates.isEmbeddedLaunch ? null : (Updates.createdAt ?? null))}
      </Text>
    </ScreenScroll>
  );
}
