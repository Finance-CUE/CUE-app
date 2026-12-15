import { useOutbox } from '@/features/money/offline/outbox';
import { usePrivacyStore } from '@/features/money/privacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { setSessionExpiredHandler } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { cancelAllNudges } from '@/features/money/notifications';
import * as authApi from '@/features/auth/api';
import { forgetGoogleAccount } from '@/features/auth/google';
import {
  clearTokens,
  loadTokens,
  saveTokens,
} from '@/features/auth/session';
import type { AuthUser, Session } from '@/features/auth/types';

type AuthStatus = 'restoring' | 'authenticated' | 'unauthenticated';

interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  setSession: (session: Session) => Promise<void>;
  setUser: (user: AuthUser) => void;
  restore: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Delete account on the server, then wipe everything CUE kept on this phone. Throws if the server refused. */
  deleteAccount: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'restoring',
  user: null,

  setSession: async (session) => {
    await saveTokens(session.access_token, session.refresh_token);
    // Query keys carry no user id, so a different user must start from an
    // empty cache. Cleared synchronously before `set` so no screen renders
    // the previous user's data.
    if (get().user?.id !== session.user.id) {
      queryClient.clear();
      cancelAllNudges().catch(() => {});
    }
    set({ status: 'authenticated', user: session.user });
  },

  setUser: (user) => set({ user }),

  restore: async () => {
    const hasTokens = await loadTokens();

    if (!hasTokens) {
      set({ status: 'unauthenticated', user: null });
      return;
    }

    try {
      // Confirms the token still verifies server-side rather than trusting
      // whatever is in the keychain. A 401 here is refreshed by the axios
      // interceptor; if that also fails the request throws and we sign out.
      const user = await authApi.fetchMe();
      set({ status: 'authenticated', user });
    } catch {
      await clearTokens();
      set({ status: 'unauthenticated', user: null });
    }
  },

  signOut: async () => {
    try {
      await authApi.logout();
    } catch {
      // Revocation is best effort. Local tokens go regardless, so the device
      // is signed out even with no connectivity.
    }

    await clearTokens();
    queryClient.clear();
    cancelAllNudges().catch(() => {});
    // Entries still waiting to sync belong to this account: never send them as the next one.
    useOutbox.getState().clearAll();
    // Otherwise the next Google tap silently reuses this account.
    await forgetGoogleAccount();
    set({ status: 'unauthenticated', user: null });
  },

  deleteAccount: async () => {
    // The server deletes first; if it fails, nothing on the phone is touched and the error shows.
    await authApi.deleteAccount();
    await clearTokens();
    queryClient.clear();
    cancelAllNudges().catch(() => {});
    await forgetGoogleAccount();
    useOutbox.getState().clearAll();
    usePrivacyStore.setState({ hidden: false, startHidden: false });
    // What CUE kept on this phone: queued entries, receipt links, privacy choices.
    await AsyncStorage.multiRemove(['cue.outbox', 'cue.receipts', 'cue.amountsHidden', 'cue.startHidden']).catch(() => {});
    set({ status: 'unauthenticated', user: null });
  },
}));

// A refresh failure anywhere in the app drops straight to signed out.
setSessionExpiredHandler(() => {
  queryClient.clear();
  cancelAllNudges().catch(() => {});
  useAuthStore.setState({ status: 'unauthenticated', user: null });
});
