import '../../global.css';

import { useEffect } from 'react';
import { Platform, useColorScheme } from 'react-native';
import {
  DarkTheme,
  DefaultTheme,
  Stack,
  ThemeProvider,
} from 'expo-router';

import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import * as NavigationBar from 'expo-navigation-bar';
import * as SystemUI from 'expo-system-ui';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { AppProviders } from '@/providers/AppProviders';
import { useAuthStore } from '@/features/auth/store';
import { useAssessmentStore } from '@/features/assessment/store';
import { usePrivacyStore } from '@/features/money/privacy';
import { PrivacyShield } from '@/features/money/components/PrivacyShield';
import { FONT_ASSETS } from '@/features/theme/fonts';
import { UpdateGate } from '@/features/updates/UpdateGate';
import { useEventLog } from '@/features/events/hooks';
import { ConsentGate } from '@/features/privacy/ConsentGate';

const CUE_BACKGROUND = '#FAF7F2';
// Khata on the web (S2) runs this same app at khata.cuemoney.in: no app updates
// or privacy shield there, and no phone system bars to colour.
const WEB = Platform.OS === 'web';

export default function RootLayout() {
  const colorScheme = useColorScheme();
  // Dashboard fonts. Text falls back to the system font until they load (or if they fail).
  useFonts(FONT_ASSETS);
  const restore = useAuthStore((state) => state.restore);
  const hydrateAssessment = useAssessmentStore((state) => state.hydrate);
  // v1.4: the event log (app opened, screens, sign-in).
  useEventLog();

  // Rehydrate the session from the keychain once, on cold start.
  useEffect(() => {
    restore();
    hydrateAssessment();
    void usePrivacyStore.getState().hydrate();
  }, [restore, hydrateAssessment]);

  useEffect(() => {
    if (WEB) return;
    const configureSystemUI = async () => {
      try {
        await SystemUI.setBackgroundColorAsync(CUE_BACKGROUND);
        NavigationBar.setStyle('dark');
      } catch (error) {
        console.warn('Failed to configure system UI:', error);
      }
    };

    configureSystemUI();
  }, []);

  return (
    // Swipe actions (Coming up rows) need the gesture root.
    <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaProvider>
      <AppProviders>
        <ThemeProvider
          value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}
        >
          <StatusBar style="dark" />

          <AnimatedSplashOverlay />
          {WEB ? null : <PrivacyShield />}
          {WEB ? null : <ConsentGate />}
          {WEB ? null : <UpdateGate />}

          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: {
                backgroundColor: CUE_BACKGROUND,
              },
            }}>
            <Stack.Screen name="assessment/index" options={{ gestureEnabled: false }} />
          </Stack>
        </ThemeProvider>
      </AppProviders>
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}