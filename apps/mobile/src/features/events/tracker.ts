import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import { AppState, Platform } from 'react-native';

import { newClientKey } from '@/features/money/accounts';
import { api, setRequestFailedHandler } from '@/lib/api';
import {
  BATCH_SIZE,
  SEND_AT,
  SESSION_GAP_MS,
  endpointCode,
  enqueueEvent,
  safeProps,
  withoutSent,
  type QueuedEvent,
} from './model';

/**
 * The app's event log (v1.4 DATA-01). track() never throws and never waits:
 * the event joins a queue kept in phone storage, and batches go to POST /events
 * every 30 seconds, when 20 are waiting, and when the app goes to the
 * background. Offline, they wait; a resent batch is harmless (the server keys
 * each event by its id). Not on the web (Khata on the web is for friends).
 */

const KEY = 'cue.events';
const TICK_MS = 30_000;
const ENABLED = Platform.OS !== 'web';

/** When this JavaScript started: app_opened's "ms to first render" counts from here. */
export const APP_START = Date.now();

let queue: QueuedEvent[] = [];
let hydrated = false;
let sending = false;
let signedIn = false;
let session = newClientKey();
let backgroundAt: number | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

/** The native version, plus the update id when running an update. */
export function appVersion(): string {
  const native = Application.nativeApplicationVersion ?? '0';
  const update = !Updates.isEmbeddedLaunch && Updates.updateId ? `+${Updates.updateId.slice(0, 8)}` : '';
  return `${native}${update}`.slice(0, 40);
}

function persist(): void {
  AsyncStorage.setItem(KEY, JSON.stringify(queue)).catch(() => undefined);
}

export function track(name: string, props?: Record<string, unknown>): void {
  if (!ENABLED) return;
  queue = enqueueEvent(queue, {
    id: newClientKey(),
    name,
    props: safeProps(props),
    at: new Date().toISOString(),
    session,
  });
  persist();
  if (queue.length >= SEND_AT) void flushEvents();
}

export async function flushEvents(): Promise<void> {
  if (!ENABLED || sending || !signedIn || !hydrated || queue.length === 0) return;
  sending = true;
  const batch = queue.slice(0, BATCH_SIZE);
  try {
    await api.post('/events', { events: batch, app_version: appVersion(), platform: Platform.OS });
    queue = withoutSent(queue, batch);
    persist();
  } catch (error) {
    // Refused for good (a bad batch): drop it so the queue can't jam. Otherwise keep and retry.
    const status = (error as { response?: { status?: number } }).response?.status;
    if (status === 400 || status === 413 || status === 422) {
      queue = withoutSent(queue, batch);
      persist();
    }
  } finally {
    sending = false;
  }
}

/** Sign-in and sign-out. Events wait for a signed-in user; sign-out drops them,
 * so one person's events never go out under another account. */
export function setEventsUser(isSignedIn: boolean): void {
  if (!ENABLED) return;
  if (signedIn && !isSignedIn) {
    queue = [];
    AsyncStorage.removeItem(KEY).catch(() => undefined);
  }
  signedIn = isSignedIn;
  if (isSignedIn) void flushEvents();
}

/** Once, at start: load what was queued, start the timer, watch the app's state. */
export async function startEvents(): Promise<void> {
  if (!ENABLED || timer) return;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const saved = raw ? (JSON.parse(raw) as QueuedEvent[]) : [];
    // Anything tracked before loading finished goes after what was saved.
    queue = [...saved, ...queue].slice(-500);
  } catch {
    // Unreadable storage: start empty.
  }
  hydrated = true;
  timer = setInterval(() => void flushEvents(), TICK_MS);
  AppState.addEventListener('change', (next) => {
    if (next === 'background') {
      backgroundAt = Date.now();
      track('app_backgrounded');
      void flushEvents();
    } else if (next === 'active' && backgroundAt !== null) {
      if (Date.now() - backgroundAt > SESSION_GAP_MS) session = newClientKey();
      backgroundAt = null;
      track('app_opened', { start: 'warm' });
    }
  });
  // Every failed request, as a code (never its body or the names in its path).
  setRequestFailedHandler((url, code) => {
    const endpoint = endpointCode(url);
    if (endpoint === '/events') return;
    track('request_failed', { endpoint, code });
  });
}
