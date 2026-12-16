import { useSegments } from 'expo-router';
import { useEffect, useRef } from 'react';

import { useAuthStore } from '@/features/auth/store';

import { screenCode } from './model';
import { APP_START, setEventsUser, startEvents, track } from './tracker';

/** Root layout, once: start the event log, follow sign-in, and record each screen. */
export function useEventLog(): void {
  const segments = useSegments();
  const status = useAuthStore((s) => s.status);

  useEffect(() => {
    void startEvents();
    track('app_opened', { start: 'cold', ms: Date.now() - APP_START });
  }, []);

  useEffect(() => {
    if (status !== 'restoring') setEventsUser(status === 'authenticated');
  }, [status]);

  const screen = screenCode(segments);
  useEffect(() => {
    track('screen_viewed', { screen });
  }, [screen]);
}

let firstLoad = true;

/**
 * screen_loaded: how long from opening a screen to its numbers showing. The
 * first screen of a cold start also says how long since the app started
 * (the "cold start to Today with numbers" target).
 */
export function useScreenLoaded(screen: string, ready: boolean): void {
  const opened = useRef(Date.now());
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    const now = Date.now();
    track('screen_loaded', {
      screen,
      ms: now - opened.current,
      ...(firstLoad ? { cold: true, since_start_ms: now - APP_START } : {}),
    });
    firstLoad = false;
  }, [ready, screen]);
}
