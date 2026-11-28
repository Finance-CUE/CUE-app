import { useEffect, useRef, useState } from 'react';

type Listener = { remove: () => void };
type SpeechModule = {
  start: (options: Record<string, unknown>) => void;
  stop: () => void;
  abort: () => void;
  requestPermissionsAsync: () => Promise<{ granted: boolean }>;
  isRecognitionAvailable?: () => boolean;
  addListener: (event: string, cb: (e: any) => void) => Listener;
};

/** The phone's speech recognition (Google's service on Android). Missing in Expo Go, so loaded lazily. */
function speech(): SpeechModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('expo-speech-recognition') as { ExpoSpeechRecognitionModule: SpeechModule }).ExpoSpeechRecognitionModule;
  } catch {
    return null;
  }
}

/**
 * Voice entry (spec section 5): tap to speak; the words come back as text for
 * Ask CUE's reader, which fills the form. Nothing is saved without a tap.
 */
export function useVoice(onFinal: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [partial, setPartial] = useState('');
  const [error, setError] = useState<string | null>(null);
  const finalRef = useRef(onFinal);
  finalRef.current = onFinal;
  const subs = useRef<Listener[]>([]);

  const clear = () => {
    subs.current.forEach((s) => s.remove());
    subs.current = [];
  };
  useEffect(() => clear, []);

  const start = async () => {
    const mod = speech();
    if (!mod) {
      setError('Voice entry needs the CUE app from the APK, not Expo Go.');
      return;
    }
    setError(null);
    setPartial('');
    try {
      const perm = await mod.requestPermissionsAsync();
      if (!perm.granted) {
        setError('Microphone access is off for CUE. You can type instead.');
        return;
      }
      clear();
      subs.current = [
        mod.addListener('result', (e: { isFinal?: boolean; results?: { transcript: string }[] }) => {
          const text = e.results?.[0]?.transcript ?? '';
          setPartial(text);
          if (e.isFinal && text.trim()) {
            setListening(false);
            clear();
            finalRef.current(text.trim());
          }
        }),
        mod.addListener('error', (e: { error?: string; message?: string }) => {
          setListening(false);
          clear();
          setError(e.error === 'no-speech' ? "CUE didn't hear anything. Try again." : "CUE couldn't hear that. Try again, or type instead.");
        }),
        mod.addListener('end', () => setListening(false)),
      ];
      mod.start({ lang: 'en-IN', interimResults: true, continuous: false });
      setListening(true);
    } catch {
      setListening(false);
      setError('Voice entry is not available on this phone. You can type instead.');
    }
  };

  const stop = () => {
    speech()?.stop();
    setListening(false);
  };

  return { listening, partial, error, start, stop };
}
