import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { useAuthStore } from '@/features/auth/store';
import { COLORS, FONT } from '@/features/money/palette';
import { toErrorMessage } from '@/lib/api';
import { TextField } from '../components/ui';
import { FormError, Sheet } from './Sheet';

const WHAT_GOES = [
  'Your bank, cash and card accounts, and every transaction',
  'Khata entries, groups, Goal Jars, subscriptions and bills',
  'Your assessment result, notes and remembered categories',
  'Your sign-in (email or Google) for CUE',
];

/**
 * Delete account: removes everything the user saved and their sign-in, for
 * good. The user types DELETE to confirm. Receipt photos stay in the phone's
 * gallery (CUE never uploaded them).
 */
export function DeleteAccountSheet({ visible, onClose, onDeleted }: { visible: boolean; onClose: () => void; onDeleted: () => void }) {
  const deleteAccount = useAuthStore((s) => s.deleteAccount);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setTyped('');
    setError(null);
  }, [visible]);

  const ready = typed.trim() === 'DELETE';
  const confirm = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAccount();
      onDeleted();
    } catch (err) {
      setError(toErrorMessage(err, "Your account wasn't deleted. Check your connection and try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={busy ? () => undefined : onClose} title="Delete your account?" subtitle="This can't be undone.">
      <View style={{ gap: 6 }}>
        <Text style={{ fontFamily: FONT.medium, fontSize: 14, color: COLORS.text }}>CUE will permanently delete:</Text>
        {WHAT_GOES.map((w) => (
          <Text key={w} style={{ fontFamily: FONT.regular, fontSize: 13.5, color: COLORS.text }}>
            •  {w}
          </Text>
        ))}
      </View>
      <Text style={{ fontFamily: FONT.regular, fontSize: 12.5, color: COLORS.muted }}>
        Receipt photos stay in your phone's gallery; CUE never uploaded them. You can sign up again later, but nothing
        from this account comes back.
      </Text>
      <TextField label="Type DELETE to confirm" value={typed} onChangeText={setTyped} placeholder="DELETE" maxLength={10} />
      <FormError message={error} />
      <Text
        accessibilityRole="button"
        accessibilityState={{ disabled: !ready || busy }}
        onPress={() => void confirm()}
        style={{
          textAlign: 'center',
          fontFamily: FONT.semibold,
          fontSize: 16,
          color: COLORS.white,
          backgroundColor: COLORS.error,
          opacity: ready && !busy ? 1 : 0.4,
          borderRadius: 16,
          paddingVertical: 15,
          overflow: 'hidden',
        }}>
        {busy ? 'Deleting…' : 'Delete my account'}
      </Text>
      <Text
        accessibilityRole="button"
        onPress={busy ? undefined : onClose}
        style={{ textAlign: 'center', fontFamily: FONT.medium, fontSize: 15, color: COLORS.muted, paddingVertical: 10 }}>
        Keep my account
      </Text>
    </Sheet>
  );
}
