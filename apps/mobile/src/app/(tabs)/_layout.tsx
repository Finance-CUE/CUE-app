import { type Href, Redirect, router, Tabs } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Alert, Animated, AppState } from 'react-native';

import { useAssessmentGate } from '@/features/assessment/hooks';
import { applyArchetype, COLORS } from '@/features/money/palette';
import { useArchetypeTheme } from '@/features/theme/useArchetypeTheme';
import { useAuthStore } from '@/features/auth/store';
import { TabBar } from '@/features/money/components/TabBar';
import { OutboxSync } from '@/features/money/offline/OutboxSync';
import { track } from '@/features/events/tracker';
import { markNotificationOpened } from '@/features/money/api';
import { useNudgePlan, useSummary } from '@/features/money/hooks';
import { routeFor } from '@/features/money/notificationRoutes';
import { syncNudgePlan, watchNotificationTaps } from '@/features/money/notifications';

export default function TabsLayout() {
  const status = useAuthStore((state) => state.status);
  const gate = useAssessmentGate();
  const plan = useNudgePlan(status === 'authenticated').data;
  const summary = useSummary(status === 'authenticated' && gate === 'clear');

  const queryClient = useQueryClient();
  // The dashboard takes the user's archetype colours. Applied before any screen
  // renders; the Tabs below remount when the archetype changes (a retake).
  const slug = useArchetypeTheme().slug;
  applyArchetype(slug);
  // A retake that changes the archetype cross-fades the new colours in over 0.4s (spec section 2).
  const fade = useRef(new Animated.Value(1)).current;
  const lastSlug = useRef(slug);
  useEffect(() => {
    if (lastSlug.current === slug) return;
    lastSlug.current = slug;
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 400, useNativeDriver: true }).start();
  }, [slug, fade]);

  // Refetch on resume so the 7-day schedule keeps rolling forward and dues that
  // came due surface without a cold start (Coming up's "Check"). Scoped to these;
  // other queries keep refetchOnWindowFocus off.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      queryClient.invalidateQueries({ queryKey: ['money', 'nudge-plan'] });
      queryClient.invalidateQueries({ queryKey: ['money', 'dues'] });
    });
    return () => sub.remove();
  }, [queryClient]);

  // v1.4 P2: every notification opens the screen it names. "Nothing today" on a
  // reminder to log counts as logging, so no more reminders come today.
  useEffect(() => {
    if (status !== 'authenticated') return;
    return watchNotificationTaps((tap) => {
      const kind = tap.id.split(':')[0];
      track('notification_opened', { kind, action: tap.action });
      const opened = markNotificationOpened(tap.id, tap.action).catch(() => {});
      queryClient.invalidateQueries({ queryKey: ['money', 'dues'] });
      queryClient.invalidateQueries({ queryKey: ['money', 'inbox'] });
      if (tap.action === 'nothing_today') {
        track('no_spend_day', { source: 'notification' });
        opened.then(() => queryClient.invalidateQueries({ queryKey: ['money', 'nudge-plan'] }));
        Alert.alert('Marked as a no-spend day', 'Thanks. No more reminders to log today.');
        return;
      }
      const route = routeFor(tap.action === 'add_expense' ? 'log' : tap.screen);
      if (!route) return;
      // navigate alone would push a second (tabs) over a stacked screen like /net-worth.
      if (router.canDismiss()) router.dismissAll();
      if (route.tab) router.navigate(route.href as Href);
      else router.push(route.href as Href);
    });
  }, [status, queryClient]);

  useEffect(() => {
    // A notification failure must never break the UI.
    if (plan) syncNudgePlan(plan).catch(() => {});
  }, [plan]);

  if (status === 'restoring' || (status === 'authenticated' && gate === 'loading')) {
    return null;
  }

  if (status !== 'authenticated') {
    return <Redirect href="/" />;
  }

  if (gate === 'required') {
    return <Redirect href="/assessment" />;
  }

  if (summary.isPending) {
    return null;
  }

  // A summary error never gates; only a loaded summary with no balance does.
  // (Cast: typed routes regenerate on the next expo start.)
  if (summary.data && summary.data.starting_money === null) {
    return <Redirect href={'/onboarding-balance' as Href} />;
  }

  return (
    <Animated.View style={{ flex: 1, opacity: fade }}>
    <OutboxSync />
    <Tabs
      key={slug ?? 'base'}
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: COLORS.background } }}>
      <Tabs.Screen name="today" options={{ title: 'Today' }} />
      <Tabs.Screen name="insights" options={{ title: 'Insights' }} />
      <Tabs.Screen name="khata" options={{ title: 'Khata' }} />
      <Tabs.Screen name="you" options={{ title: 'You' }} />
    </Tabs>
    </Animated.View>
  );
}
