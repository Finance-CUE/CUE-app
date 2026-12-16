import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuthStore } from '@/features/auth/store';
import { track } from '@/features/events/tracker';
import { toErrorMessage } from '@/lib/api';
import { fetchConsent, giveConsent } from './api';
import { NOTICE_POINTS, NOTICE_TITLE, NOTICE_VERSION } from './notice';

const BG = '#FAF7F2';
const INK = '#292531';
const MUTED = '#6B6575';
const ACCENT = '#324357';
const ERROR = '#B3261E';

/**
 * v1.4 PRIV-01: once per version of the data notice, after sign-in, CUE says
 * plainly what it keeps and why, and asks the user to agree. Any failure to
 * check (offline, server asleep) lets the app run; it asks again next launch.
 */
export function ConsentGate() {
  const user = useAuthStore((s) => (s.status === 'authenticated' ? s.user : null));
  const signOut = useAuthStore((s) => s.signOut);
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = ['privacy', 'consent', user?.id ?? null];
  const consent = useQuery({ queryKey: key, queryFn: fetchConsent, enabled: Boolean(user), staleTime: Infinity, retry: 1 });

  // A server asking for a newer notice than this app has: wait for the update that brings its text.
  if (!user || !consent.data || consent.data.given || consent.data.version !== NOTICE_VERSION) return null;

  const agree = async () => {
    setBusy(true);
    setError(null);
    try {
      await giveConsent(NOTICE_VERSION);
      track('consent_given', { version: NOTICE_VERSION });
      queryClient.setQueryData(key, { ...consent.data, given: true });
    } catch (err) {
      setError(toErrorMessage(err, "Couldn't save that. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible animationType="fade" onRequestClose={() => undefined} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: BG, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 16 }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 28, gap: 18, paddingBottom: 16 }}>
          <Text accessibilityRole="header" style={{ fontSize: 26, lineHeight: 32, fontWeight: '600', color: INK }}>
            {NOTICE_TITLE}
          </Text>
          {NOTICE_POINTS.map((p) => (
            <View key={p.title} style={{ gap: 4 }}>
              <Text style={{ fontSize: 16, fontWeight: '600', color: INK }}>{p.title}</Text>
              <Text style={{ fontSize: 15, lineHeight: 22, color: MUTED }}>{p.body}</Text>
            </View>
          ))}
        </ScrollView>
        <View style={{ paddingHorizontal: 28, gap: 6 }}>
          {error ? <Text style={{ fontSize: 13, color: ERROR }}>{error}</Text> : null}
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => void agree()}
            disabled={busy}
            style={{ height: 54, borderRadius: 16, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' }}>
            {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={{ fontSize: 16, fontWeight: '600', color: '#FFFFFF' }}>I agree</Text>}
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => void signOut()}
            disabled={busy}
            style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 15, color: MUTED }}>Not now, sign out</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}
