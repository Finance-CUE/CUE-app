import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { addTransaction } from '../api';
import type { EntryInput } from '../types';
import { enqueue, isOffline, type Queued } from './model';

const KEY = 'cue.outbox';

interface OutboxState {
  items: Queued[];
  syncing: boolean;
  hydrate: () => Promise<void>;
  add: (input: EntryInput) => void;
  remove: (clientKey: string) => void;
  /** Sign-out and Delete account: queued entries never cross to another account. */
  clearAll: () => void;
  /** Sends every queued entry; returns how many went through. */
  flush: () => Promise<number>;
}

const save = (items: Queued[]) => AsyncStorage.setItem(KEY, JSON.stringify(items)).catch(() => undefined);

/**
 * Quick Add entries waiting for a connection (spec section 7). Kept in phone
 * storage, so they survive closing the app. The server dedupes by client key,
 * so a send that timed out but did arrive is never recorded twice.
 */
export const useOutbox = create<OutboxState>((set, get) => ({
  items: [],
  syncing: false,

  hydrate: async () => {
    try {
      const raw = await AsyncStorage.getItem(KEY);
      if (raw) set({ items: JSON.parse(raw) as Queued[] });
    } catch {
      // Unreadable storage: nothing queued.
    }
  },

  add: (input) => {
    const items = enqueue(get().items, input, new Date().toISOString());
    set({ items });
    void save(items);
  },

  remove: (clientKey) => {
    const items = get().items.filter((q) => q.input.client_key !== clientKey);
    set({ items });
    void save(items);
  },

  clearAll: () => {
    set({ items: [] });
    AsyncStorage.removeItem(KEY).catch(() => undefined);
  },

  flush: async () => {
    if (get().syncing || get().items.length === 0) return 0;
    set({ syncing: true });
    let sent = 0;
    try {
      for (const q of [...get().items]) {
        try {
          await addTransaction(q.input);
        } catch (err) {
          if (isOffline(err)) break; // still offline: try again later
          // The server refused it (e.g. the account was archived): drop it rather than retry forever.
        }
        get().remove(q.input.client_key);
        sent += 1;
      }
    } finally {
      set({ syncing: false });
    }
    return sent;
  },
}));
