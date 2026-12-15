import { type Href, Redirect, router, Tabs } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Animated, AppState } from 'react-native';

import { useAssessmentGate } from '@/features/assessment/hooks';
import { applyArchetype, COLORS } from '@/features/money/palette';
import { useArchetypeTheme } from '@/features/theme/useArchetypeTheme';
import { useAuthStore } from '@/features/auth/store';
import { TabBar } from '@/features/money/components/TabBar';
import { OutboxSync } from '@/features/money/offline/OutboxSync';
import { useNudgePlan, useSummary } from '@/features/money/hooks';
import { syncNudgePlan, watchKhataTaps, watchSubscriptionTaps } from '@/features/money/notifications';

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

  useEffect(() => {
    if (status !== 'authenticated') return;
    return watchSubscriptionTaps(() => {
      queryClient.invalidateQueries({ queryKey: ['money', 'dues'] });
      // navigate alone would push a second (tabs) over a stacked screen like /net-worth.
      if (router.canDismiss()) router.dismissAll();
      router.navigate('/today');
    });
  }, [status, queryClient]);

  // Khata K3: a Khata notification opens that person's screen.
  useEffect(() => {
    if (status !== 'authenticated') return;
    return watchKhataTaps((person) => {
      if (router.canDismiss()) router.dismissAll();
      router.push(`/person/${encodeURIComponent(person)}` as Href);
    });
  }, [status]);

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
