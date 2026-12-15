import * as ScreenCapture from 'expo-screen-capture';
import { useEffect } from 'react';

import { usePrivacyStore } from '../privacy';

/**
 * Spec suggestion 23: while amounts are hidden, cover CUE's preview in the
 * recent-apps screen. On Android this is FLAG_SECURE, which also blocks
 * screenshots and screen recording; with amounts showing, both work as normal.
 * Renders nothing; mount it once near the root.
 */
export function PrivacyShield() {
  const hidden = usePrivacyStore((s) => s.hidden);
  useEffect(() => {
    const run = async () => {
      try {
        if (hidden) {
          await ScreenCapture.preventScreenCaptureAsync('cue-amounts-hidden');
          await ScreenCapture.enableAppSwitcherProtectionAsync(0.6).catch(() => undefined);
        } else {
          await ScreenCapture.allowScreenCaptureAsync('cue-amounts-hidden');
          await ScreenCapture.disableAppSwitcherProtectionAsync().catch(() => undefined);
        }
      } catch {
        // Not available on this device or build: the eye toggle still masks every amount.
      }
    };
    void run();
  }, [hidden]);
  return null;
}
