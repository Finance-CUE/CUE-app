import { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';

import { GOOGLE_WEB_CLIENT_ID } from '@/lib/env';

/**
 * Google's own "Continue with Google" button (Google Identity Services), for
 * Khata on the web. It hands back an ID token, which the backend trades for a
 * CUE session exactly as the app's Google sign-in does. Hidden when the
 * client ID isn't set or the script can't load.
 */

type Gis = {
  accounts: {
    id: {
      initialize: (o: { client_id: string; callback: (r: { credential?: string }) => void; ux_mode?: string }) => void;
      renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
    };
  };
};

let loading: Promise<Gis> | null = null;

function loadGis(): Promise<Gis> {
  const w = window as unknown as { google?: Gis };
  if (w.google?.accounts?.id) return Promise.resolve(w.google);
  loading =
    loading ??
    new Promise<Gis>((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => (w.google?.accounts?.id ? resolve(w.google) : reject(new Error('no gis')));
      s.onerror = () => {
        loading = null;
        reject(new Error('gis failed'));
      };
      document.head.appendChild(s);
    });
  return loading;
}

export function GoogleButton({ onToken, onUnavailable }: { onToken: (idToken: string) => void; onUnavailable?: () => void }) {
  const box = useRef<View>(null);
  const latest = useRef(onToken);
  latest.current = onToken;

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!GOOGLE_WEB_CLIENT_ID) {
      onUnavailable?.();
      return;
    }
    let live = true;
    loadGis()
      .then((g) => {
        const el = box.current as unknown as HTMLElement | null;
        if (!live || !el) return;
        g.accounts.id.initialize({
          client_id: GOOGLE_WEB_CLIENT_ID,
          ux_mode: 'popup',
          callback: (r) => {
            if (r.credential) latest.current(r.credential);
          },
        });
        g.accounts.id.renderButton(el, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: 300 });
      })
      .catch(() => onUnavailable?.());
    return () => {
      live = false;
    };
  }, [onUnavailable]);

  if (Platform.OS !== 'web' || !GOOGLE_WEB_CLIENT_ID) return null;
  return <View ref={box} style={{ alignItems: 'center', minHeight: 44 }} />;
}
