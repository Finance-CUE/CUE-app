import { useQueryClient } from '@tanstack/react-query';
import { useNetworkState } from 'expo-network';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useOutbox } from './outbox';

/**
 * Sends queued Quick Add entries when the phone is back online, when CUE
 * returns to the foreground, and on launch. Renders nothing; mount it once
 * where the user is signed in.
 */
export function OutboxSync() {
  const queryClient = useQueryClient();
  const online = useNetworkState().isInternetReachable !== false;
  const count = useOutbox((s) => s.items.length);

  useEffect(() => {
    void useOutbox.getState().hydrate();
  }, []);

  useEffect(() => {
    if (!online || count === 0) return;
    void useOutbox
      .getState()
      .flush()
      .then((sent) => {
        if (sent > 0) void queryClient.invalidateQueries({ queryKey: ['money'] });
      });
  }, [online, count, queryClient]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      void useOutbox
        .getState()
        .flush()
        .then((sent) => {
          if (sent > 0) void queryClient.invalidateQueries({ queryKey: ['money'] });
        });
    });
    return () => sub.remove();
  }, [queryClient]);

  return null;
}
