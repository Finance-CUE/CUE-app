import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import type { NotificationAction, PlannedNudge } from '@/features/money/types';

const CHANNEL_ID = 'nudges';
/** v1.4 P2: reminders to log carry two buttons. */
const LOG_CATEGORY = 'log';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

// Every sync and cancel runs one at a time on this chain. Each call bumps the
// generation, so an older sync still in flight sees it is stale and stops
// before scheduling anything (e.g. the previous user's nudges after sign-out).
let chain: Promise<void> = Promise.resolve();
let generation = 0;

function enqueue(task: () => Promise<void>): Promise<void> {
  const run = chain.then(task);
  chain = run.catch(() => {});
  return run;
}

/** What a tap on a notification (or one of its buttons) asks for. */
export type NotificationTap = {
  id: string;
  /** "log", "dues", "jar:<id>", "person:<name>", ... */
  screen: string | null;
  action: NotificationAction;
};

/**
 * Where a notification goes. Ones scheduled by an older version of the app
 * carry no screen: subscriptions open Dues, Khata the person's screen.
 */
export function tapOf(response: Notifications.NotificationResponse): NotificationTap {
  const request = response.notification.request;
  const data = (request.content.data ?? {}) as { screen?: unknown; person?: unknown };
  const id = request.identifier;
  let screen = typeof data.screen === 'string' && data.screen ? data.screen : null;
  if (!screen && typeof data.person === 'string' && data.person) screen = `person:${data.person}`;
  if (!screen && id.startsWith('subscription:')) screen = 'dues';
  const button = response.actionIdentifier;
  const action: NotificationAction =
    button === 'add_expense' || button === 'nothing_today' ? button : 'open';
  return { id, screen, action };
}

/**
 * Calls onTap for each tap on a CUE notification, including the tap that
 * cold-started the app. Returns the unsubscribe function.
 */
export function watchNotificationTaps(onTap: (tap: NotificationTap) => void): () => void {
  if (Platform.OS === 'web') return () => {};
  const handle = (response: Notifications.NotificationResponse | null) => {
    if (!response) return;
    // Otherwise the same tap replays on the next subscribe (sign-out, then sign-in).
    Notifications.clearLastNotificationResponse();
    const tap = tapOf(response);
    // A button leaves the notification in the tray on Android; clear it.
    if (tap.action !== 'open') Notifications.dismissNotificationAsync(tap.id).catch(() => {});
    onTap(tap);
  };
  handle(Notifications.getLastNotificationResponse());
  const sub = Notifications.addNotificationResponseReceivedListener(handle);
  return () => sub.remove();
}

/** Cancels scheduled nudges and clears delivered ones from the tray. */
export function cancelAllNudges(): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  generation += 1;
  return enqueue(async () => {
    await Notifications.cancelAllScheduledNotificationsAsync();
    await Notifications.dismissAllNotificationsAsync();
  });
}

/** Whether CUE may show notifications. Web and errors count as granted (nothing to fix). */
export async function notificationsBlocked(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const current = await Notifications.getPermissionsAsync();
    return !current.granted && !current.canAskAgain;
  } catch {
    return false;
  }
}

async function ensureChannel(): Promise<void> {
  // Android 13+ only shows the permission prompt once a channel exists.
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Nudges',
    importance: Notifications.AndroidImportance.DEFAULT,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
  });
}

async function ensurePermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/**
 * v1.4 P2: asks for notification permission at the moment it makes sense
 * (picking a reminder time). True when CUE may notify; web counts as yes.
 */
export async function askForNotifications(): Promise<boolean> {
  if (Platform.OS === 'web') return true;
  try {
    await ensureChannel();
    return await ensurePermission();
  } catch {
    return false;
  }
}

async function ensureLogButtons(): Promise<void> {
  // Both open CUE: a button that runs in the background would need a new APK.
  await Notifications.setNotificationCategoryAsync(LOG_CATEGORY, [
    { identifier: 'add_expense', buttonTitle: 'Add expense', options: { opensAppToForeground: true } },
    { identifier: 'nothing_today', buttonTitle: 'Nothing today', options: { opensAppToForeground: true } },
  ]);
}

/** Replaces every scheduled notification with the server's plan. */
export function syncNudgePlan(plan: PlannedNudge[]): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  const gen = ++generation;
  const stale = () => gen !== generation;

  return enqueue(async () => {
    if (stale()) return;

    if (plan.length === 0) {
      await Notifications.cancelAllScheduledNotificationsAsync();
      return;
    }

    await ensureChannel();
    if (stale()) return;

    if (!(await ensurePermission()) || stale()) return;

    if (plan.some((n) => n.category === LOG_CATEGORY)) {
      // Best effort: without the buttons, a tap still opens the log sheet.
      await ensureLogButtons().catch(() => {});
    }

    await Notifications.cancelAllScheduledNotificationsAsync();

    const now = Date.now();
    for (const nudge of plan) {
      if (stale()) return;
      const date = new Date(nudge.fire_at);
      if (date.getTime() <= now) continue;
      const data: Record<string, string> = {};
      if (nudge.screen) data.screen = nudge.screen;
      if (nudge.person) data.person = nudge.person;
      // Inexact alarm (no SCHEDULE_EXACT_ALARM): Android may deliver a few minutes late.
      await Notifications.scheduleNotificationAsync({
        identifier: nudge.id,
        content: {
          title: nudge.title,
          body: nudge.body,
          data,
          ...(nudge.category ? { categoryIdentifier: nudge.category } : {}),
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId: CHANNEL_ID },
      });
    }
  });
}
