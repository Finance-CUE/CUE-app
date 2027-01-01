import { useQueryClient } from '@tanstack/react-query';
import { type Href, useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import { guideFor } from '@/features/assessment/archetypeGuide';
import { MascotAvatar } from '@/features/mascots/Mascot';
import { COLORS, FONT, useDashboardTheme } from '@/features/money/palette';
import { markNotificationOpened } from '../api';
import { useInbox } from '../hooks';
import { DetailScreen, SignedIn } from '../month/parts';
import { routeFor } from '../notificationRoutes';
import { CardError, EmptyState, Skeleton, TodayCard } from '../today/parts';
import type { InboxItem } from '../types';

const AVATAR = 40;

export function NotificationsScreen() {
  return (
    <SignedIn>
      <NotificationsBody />
    </SignedIn>
  );
}

/** "Today, 9 pm", "Yesterday, 10 am" or "Mon 14 Dec, 6 pm", in device time. */
function whenLabel(iso: string, now: Date): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
  const days = Math.round(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
      new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()) /
      86_400_000,
  );
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return `${at.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}, ${time}`;
}

/** The archetype's mascot on its colour at 22%, or CUE's own mark for the neutral voice. */
function Avatar({ slug }: { slug: string | null }) {
  const theme = useDashboardTheme();
  if (slug) return <MascotAvatar slug={slug} size={AVATAR} background={`${guideFor(slug).color}38`} />;
  return (
    <View
      style={{ width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2, backgroundColor: theme.tint, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontFamily: FONT.semibold, fontSize: 11, color: theme.accentText }}>CUE</Text>
    </View>
  );
}

/** You › Notifications: everything CUE sent in the last 30 days, newest first. */
function NotificationsBody() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const inbox = useInbox();
  const [refreshing, setRefreshing] = useState(false);
  const now = new Date();

  const refresh = async () => {
    setRefreshing(true);
    try {
      await inbox.refetch();
    } finally {
      setRefreshing(false);
    }
  };

  const open = (item: InboxItem) => {
    if (!item.opened) {
      markNotificationOpened(item.id, 'open')
        .then(() => queryClient.invalidateQueries({ queryKey: ['money', 'inbox'] }))
        .catch(() => {});
    }
    const route = routeFor(item.screen);
    if (route) router.push(route.href as Href);
  };

  return (
    <DetailScreen title="Notifications" refreshing={refreshing} onRefresh={refresh}>
      {!inbox.data ? (
        inbox.isError ? (
          <CardError message="Couldn't load your notifications." onRetry={() => void inbox.refetch()} />
        ) : (
          <Skeleton lines={[{ width: '100%', height: 64 }, { width: '100%', height: 64 }]} />
        )
      ) : inbox.data.length === 0 ? (
        <TodayCard>
          <EmptyState text="Nothing in the last 30 days. Reminders and nudges you get will show up here." />
        </TodayCard>
      ) : (
        <TodayCard>
          {inbox.data.map((item, i) => (
            <TouchableOpacity
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}. ${item.body}. ${whenLabel(item.fire_at, now)}`}
              onPress={() => open(item)}
              activeOpacity={0.7}
              style={{
                flexDirection: 'row',
                gap: 12,
                paddingVertical: 12,
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: COLORS.cardBorder,
              }}>
              <Avatar slug={item.archetype} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: item.opened ? FONT.medium : FONT.semibold, fontSize: 15, color: COLORS.text }}>
                  {item.title}
                </Text>
                <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: COLORS.muted, marginTop: 2 }}>{item.body}</Text>
                <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted, marginTop: 4 }}>
                  {whenLabel(item.fire_at, now)}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </TodayCard>
      )}
      <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: COLORS.muted }}>
        CUE sends at most 2 notifications a day and nothing between 10 pm and 8 am. Change what you get in You.
      </Text>
    </DetailScreen>
  );
}
