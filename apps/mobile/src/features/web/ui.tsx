import { Redirect, usePathname, useRouter } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Platform, ScrollView, Text, TouchableOpacity, View } from 'react-native';

import { useAuthStore } from '@/features/auth/store';
import { COLORS, FONT, HEADING_FONT } from '@/features/money/palette';

/**
 * Khata on the web (S2): the page frame, a centred dialog, a confirm and the
 * sign-in gate. React Native's Alert does nothing in a browser, so confirming
 * uses the browser's own dialog.
 */

const MAX_WIDTH = 560;
export const NAVY = '#324357';

export function WebPage({ children, back }: { children: ReactNode; back?: { label: string; href: string } }) {
  const router = useRouter();
  const signedIn = useAuthStore((s) => s.status === 'authenticated');
  const signOut = useAuthStore((s) => s.signOut);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: COLORS.background }} contentContainerStyle={{ alignItems: 'center', paddingVertical: 24 }}>
      <View style={{ width: '100%', maxWidth: MAX_WIDTH, paddingHorizontal: 20, gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 40 }}>
          <TouchableOpacity accessibilityRole="link" onPress={() => router.replace('/w')}>
            <Text style={{ fontFamily: HEADING_FONT, fontSize: 22, color: NAVY }}>
              CUE <Text style={{ fontFamily: FONT.medium, fontSize: 16, color: COLORS.muted }}>Khata</Text>
            </Text>
          </TouchableOpacity>
          {signedIn ? (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => void signOut().then(() => router.replace('/w/signin'))}
              style={{ minHeight: 40, justifyContent: 'center' }}>
              <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: COLORS.muted }}>Sign out</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {back ? (
          <TouchableOpacity accessibilityRole="link" onPress={() => router.replace(back.href as never)} style={{ alignSelf: 'flex-start' }}>
            <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: NAVY }}>← {back.label}</Text>
          </TouchableOpacity>
        ) : null}
        {children}
        <Text style={{ fontFamily: FONT.regular, fontSize: 12, lineHeight: 18, color: COLORS.muted, textAlign: 'center', marginTop: 24 }}>
          CUE keeps track of shared money. No money moves through CUE.
        </Text>
      </View>
    </ScrollView>
  );
}

export function Panel({ title, children, right }: { title?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <View style={{ backgroundColor: COLORS.white, borderRadius: 18, borderWidth: 1, borderColor: COLORS.cardBorder, padding: 18, gap: 10 }}>
      {title ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontFamily: FONT.semibold, fontSize: 13, letterSpacing: 0.4, color: COLORS.muted }}>{title.toUpperCase()}</Text>
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function LinkButton({ label, onPress, color = NAVY, danger }: { label: string; onPress: () => void; color?: string; danger?: boolean }) {
  return (
    <TouchableOpacity accessibilityRole="button" onPress={onPress} style={{ minHeight: 36, justifyContent: 'center' }}>
      <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: danger ? COLORS.error : color }}>{label}</Text>
    </TouchableOpacity>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text style={{ fontFamily: FONT.regular, fontSize: 13.5, lineHeight: 20, color: COLORS.muted }}>{children}</Text>;
}

export function ErrorLine({ message }: { message: string | null | undefined }) {
  return message ? <Text style={{ fontFamily: FONT.medium, fontSize: 14, color: COLORS.error }}>{message}</Text> : null;
}

/** A short message that fades after a few seconds. */
export function useNotice(): [string | null, (text: string) => void] {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (!text) return;
    const t = setTimeout(() => setText(null), 4000);
    return () => clearTimeout(t);
  }, [text]);
  return [text, setText];
}

export function NoticeLine({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <View accessibilityLiveRegion="polite" style={{ backgroundColor: '#F1F7F2', borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14 }}>
      <Text style={{ fontFamily: FONT.medium, fontSize: 14, color: '#3F6B4B' }}>{text}</Text>
    </View>
  );
}

/** A centred dialog: on a laptop a bottom sheet would stretch across the screen. */
export function Dialog({
  visible,
  title,
  subtitle,
  onClose,
  children,
  footer,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 }}>
        <TouchableOpacity
          accessibilityLabel="Close"
          activeOpacity={1}
          onPress={onClose}
          style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(41,37,49,0.35)' }}
        />
        <View style={{ width: '100%', maxWidth: 520, maxHeight: '92%', backgroundColor: COLORS.background, borderRadius: 20, padding: 22 }}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ fontFamily: HEADING_FONT, fontSize: 22, color: COLORS.text }}>{title}</Text>
                {subtitle ? <Text style={{ fontFamily: FONT.medium, fontSize: 14, color: COLORS.muted }}>{subtitle}</Text> : null}
              </View>
              <LinkButton label="Close" color={COLORS.muted} onPress={onClose} />
            </View>
            {children}
          </ScrollView>
          {footer ? <View style={{ paddingTop: 12, gap: 8 }}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

/** The browser's confirm dialog. */
export function confirmWeb(message: string): boolean {
  if (Platform.OS !== 'web') return true;
  return window.confirm(message);
}

export function Loading() {
  return (
    <View style={{ paddingVertical: 48, alignItems: 'center' }}>
      <ActivityIndicator color={NAVY} />
    </View>
  );
}

/**
 * Children only once signed in; otherwise off to sign-in, coming back here after.
 * Nothing here works in the phone app: it opens the app's own start instead.
 */
export function WebOnly({ children }: { children: ReactNode }) {
  const status = useAuthStore((s) => s.status);
  const path = usePathname();
  if (Platform.OS !== 'web') return <Redirect href="/" />;
  if (status === 'restoring') return <Loading />;
  if (status !== 'authenticated') return <Redirect href={{ pathname: '/w/signin', params: { next: path } }} />;
  return <>{children}</>;
}
