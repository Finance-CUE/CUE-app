import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Modal, Text, TouchableOpacity, View } from 'react-native';

import { api } from '@/lib/api';
import { isOlder } from './version';

type Gate = { kind: 'install'; url: string } | { kind: 'reload' } | null;

const EVERY_MS = 15 * 60 * 1000;
/** Time for the Modal to close before reloading: reloading under it left a blank screen. */
const CLOSE_MS = 350;
/** Still here after this long: the reload didn't happen, so ask for a restart. */
const STUCK_MS = 10_000;
const BG = '#FAF7F2';
const INK = '#292531';
const MUTED = '#6B6575';
const ACCENT = '#324357';

/**
 * Keeps every tester on the latest CUE, before and after sign-in.
 *
 * - A JavaScript-only change arrives as an update (EAS Update): it downloads in
 *   the background, then "A new version of CUE is ready" restarts the app on it.
 * - A change that needs a new APK: the server names the oldest build still
 *   allowed (APP_MIN_VERSION). Older installs see "Update CUE to continue", and
 *   the button opens the build page (APP_APK_URL) to download and install it.
 *
 * Both block the app until done. Checked on launch and on return to the app,
 * at most every 15 minutes. Any failure (offline, server asleep) lets the app run.
 *
 * Update (v1.4.2): reloading while the Modal was open left Android on a blank
 * screen until CUE was reopened. Now the Modal closes first, a plain
 * "Updating CUE..." screen shows, and the reload has its own native screen in
 * the same colours. If nothing has happened after 10 seconds, it says how to
 * finish by reopening CUE (the update is already saved).
 */
export function UpdateGate() {
  const [gate, setGate] = useState<Gate>(null);
  const [busy, setBusy] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [stuck, setStuck] = useState(false);
  const last = useRef(0);

  const check = useCallback(async () => {
    if (__DEV__ || Date.now() - last.current < EVERY_MS) return;
    last.current = Date.now();
    try {
      const { data } = await api.get<{ min_version: string | null; apk_url: string | null }>('/app/version', { timeout: 20000 });
      if (data.apk_url && isOlder(Application.nativeApplicationVersion, data.min_version)) {
        setGate({ kind: 'install', url: data.apk_url });
        return; // an update can't replace a missing native part
      }
    } catch {
      // Server asleep or offline: try the update check anyway.
    }
    if (!Updates.isEnabled) return;
    try {
      const found = await Updates.checkForUpdateAsync();
      if (!found.isAvailable) return;
      const fetched = await Updates.fetchUpdateAsync();
      if (fetched.isNew) setGate((g) => g ?? { kind: 'reload' });
    } catch {
      // Try again next time.
    }
  }, []);

  useEffect(() => {
    void check();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void check();
    });
    return () => sub.remove();
  }, [check]);

  const reload = () => {
    setStuck(false);
    setUpdating(true);
    const stuckTimer = setTimeout(() => setStuck(true), STUCK_MS);
    setTimeout(() => {
      Updates.reloadAsync({
        reloadScreenOptions: { backgroundColor: BG, fade: true, spinner: { enabled: true, color: ACCENT, size: 'large' } },
      }).catch(() => {
        clearTimeout(stuckTimer);
        setStuck(true);
      });
    }, CLOSE_MS);
  };

  if (updating) {
    return (
      <View
        accessibilityViewIsModal
        style={{
          position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 1000, elevation: 1000,
          backgroundColor: BG, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32, gap: 16,
        }}>
        {stuck ? (
          <>
            <Text accessibilityRole="header" style={{ fontSize: 22, lineHeight: 28, fontWeight: '600', color: INK, textAlign: 'center' }}>
              Almost there
            </Text>
            <Text style={{ fontSize: 15, lineHeight: 22, color: MUTED, textAlign: 'center' }}>
              The new version is saved. Close CUE and open it again to finish. Your account and data stay as they are.
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={reload}
              style={{ marginTop: 8, height: 54, alignSelf: 'stretch', borderRadius: 16, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '600', color: '#FFFFFF' }}>Try again</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <ActivityIndicator size="large" color={ACCENT} />
            <Text accessibilityLiveRegion="polite" style={{ fontSize: 16, color: INK }}>
              Updating CUE...
            </Text>
          </>
        )}
      </View>
    );
  }

  if (!gate) return null;

  const install = gate.kind === 'install';
  const go = async () => {
    if (gate.kind === 'reload') {
      // Close the Modal first; the reload happens on the plain screen above.
      setGate(null);
      reload();
      return;
    }
    setBusy(true);
    try {
      await Linking.openURL(gate.url);
    } catch {
      // Stay on the screen; the button can be tapped again.
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible animationType="fade" onRequestClose={() => undefined} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: BG, justifyContent: 'center', paddingHorizontal: 32, gap: 16 }}>
        <Text accessibilityRole="header" style={{ fontSize: 26, lineHeight: 32, fontWeight: '600', color: INK }}>
          {install ? 'Update CUE to continue' : 'A new version of CUE is ready'}
        </Text>
        <Text style={{ fontSize: 15, lineHeight: 22, color: MUTED }}>
          {install
            ? 'This version of CUE is out of date. Tap Download, open the file when it finishes, and tap Install. Your account and data stay as they are.'
            : 'Tap Update and CUE restarts on the new version in a moment. Your account and data stay as they are.'}
        </Text>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => void go()}
          disabled={busy}
          style={{ marginTop: 8, height: 54, borderRadius: 16, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' }}>
          {busy ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={{ fontSize: 16, fontWeight: '600', color: '#FFFFFF' }}>{install ? 'Download' : 'Update'}</Text>
          )}
        </TouchableOpacity>
        {install ? (
          <Text style={{ fontSize: 13, lineHeight: 19, color: MUTED }}>
            If Android asks, allow installing from this source. Install it over this CUE; there&apos;s no need to uninstall.
          </Text>
        ) : null}
      </View>
    </Modal>
  );
}
