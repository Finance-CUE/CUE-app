import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { displayRupees } from './format.ts';

const KEY = 'cue.amountsHidden';
const START_KEY = 'cue.startHidden';

interface PrivacyState {
  /** True when the eye toggle has hidden every amount in the app. */
  hidden: boolean;
  /** You › Security: open CUE with amounts hidden every time (spec suggestion 23). */
  startHidden: boolean;
  hydrate: () => Promise<void>;
  toggle: () => void;
  setStartHidden: (on: boolean) => void;
}

/** The eye toggle on the net worth card (Dashboard spec, section 7), remembered across restarts. */
export const usePrivacyStore = create<PrivacyState>((set, get) => ({
  hidden: false,
  startHidden: false,

  hydrate: async () => {
    try {
      const [hidden, start] = await Promise.all([AsyncStorage.getItem(KEY), AsyncStorage.getItem(START_KEY)]);
      const startHidden = start === '1';
      set({ startHidden, hidden: startHidden || hidden === '1' });
    } catch {
      // Unreadable storage: amounts stay visible, which is the default.
    }
  },

  setStartHidden: (on) => {
    set(on ? { startHidden: true, hidden: true } : { startHidden: false });
    AsyncStorage.setItem(START_KEY, on ? '1' : '0').catch(() => {
      // The choice still holds for this session.
    });
  },

  toggle: () => {
    const hidden = !get().hidden;
    set({ hidden });
    AsyncStorage.setItem(KEY, hidden ? '1' : '0').catch(() => {
      // The choice still holds for this session.
    });
  },
}));

/** Formats paise for display, masked while amounts are hidden. Typed input is never masked. */
export function useRupees(): (paise: number) => string {
  const hidden = usePrivacyStore((s) => s.hidden);
  return (paise) => displayRupees(paise, hidden);
}
