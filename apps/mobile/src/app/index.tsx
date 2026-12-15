import { Redirect } from 'expo-router';
import { Platform } from 'react-native';

import { useAssessmentGate } from '@/features/assessment/hooks';
import { WelcomeLoginScreen } from '@/features/auth/screens/WelcomeLoginScreen';
import { useAuthStore } from '@/features/auth/store';

export default function Index() {
  // Khata on the web (S2): the website is only Khata, at /w.
  if (Platform.OS === 'web') return <Redirect href="/w" />;
  return <AppIndex />;
}

function AppIndex() {
  const status = useAuthStore((state) => state.status);
  const hasPhone = useAuthStore((state) => Boolean(state.user?.phone));
  const gate = useAssessmentGate();

  // The splash overlay stays up while the keychain and storage are read, so
  // rendering nothing here avoids a flash of the login screen for a signed-in user.
  if (status === 'restoring' || (status === 'authenticated' && gate === 'loading')) {
    return null;
  }

  if (status === 'authenticated') {
    // Google sign-ups have no phone yet; every account needs one.
    if (!hasPhone) return <Redirect href="/auth/add-phone" />;
    return <Redirect href={gate === 'required' ? '/assessment' : '/today'} />;
  }

  return <WelcomeLoginScreen />;
}
