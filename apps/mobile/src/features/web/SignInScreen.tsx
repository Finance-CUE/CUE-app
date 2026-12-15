import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, Text, View } from 'react-native';

import * as authApi from '@/features/auth/api';
import { AuthButton, AuthField } from '@/features/auth/components/AuthScaffold';
import { useAuthStore } from '@/features/auth/store';
import type { Session } from '@/features/auth/types';
import { validateEmail, validateFullName, validatePassword } from '@/features/auth/utils/passwordValidation';
import { validateIndianMobileNumber } from '@/features/auth/utils/phoneValidation';
import { COLORS, FONT, HEADING_FONT } from '@/features/money/palette';
import { errorCode, toErrorMessage } from '@/lib/api';

import { GoogleButton } from './GoogleButton';
import { safeNext } from './model';
import { ErrorLine, LinkButton, Loading, Muted, NoticeLine, Panel, WebPage } from './ui';

type Mode = 'signin' | 'signup' | 'code' | 'forgot' | 'reset';

/**
 * Khata on the web (S2): sign in with the same CUE account as the app: email and
 * password (a new account confirms its email with a code), or Google. Phone
 * sign-in comes later.
 */
export function SignInScreen() {
  const router = useRouter();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const status = useAuthStore((s) => s.status);
  const setSession = useAuthStore((s) => s.setSession);
  const goTo = safeNext(next);

  const [mode, setMode] = useState<Mode>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [googleOff, setGoogleOff] = useState(false);

  const done = useCallback(
    async (session: Session) => {
      await setSession(session);
      router.replace(goTo as never);
    },
    [goTo, router, setSession],
  );

  const run = async (action: () => Promise<void>, fallback: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(toErrorMessage(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  const onGoogle = useCallback(
    (idToken: string) => void run(async () => done(await authApi.googleSignIn(idToken)), "Google sign-in didn't work. Please try again."),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [done],
  );
  const hideGoogle = useCallback(() => setGoogleOff(true), []);

  if (Platform.OS !== 'web') return <Redirect href="/" />;
  if (status === 'restoring') return <Loading />;
  if (status === 'authenticated') return <Redirect href={goTo as never} />;

  const address = email.trim().toLowerCase();
  const switchTo = (m: Mode) => {
    setMode(m);
    setError(null);
    setNotice(null);
  };

  const signIn = () => {
    if (!validateEmail(address).isValid || !password) return setError('Enter your email and password.');
    void run(async () => {
      try {
        await done(await authApi.login({ email: address, password }));
      } catch (err) {
        if (errorCode(err) === 'email_not_verified') {
          switchTo('code');
          setNotice(`We sent a code to ${address}.`);
          return;
        }
        throw err;
      }
    }, "Couldn't sign you in. Please try again.");
  };

  const signUp = () => {
    const problem =
      validateFullName(name).message ??
      validateEmail(address).message ??
      validateIndianMobileNumber(phone).message ??
      validatePassword(password).message;
    if (problem) return setError(problem);
    void run(async () => {
      await authApi.signup({ full_name: name.trim(), email: address, phone: phone.replace(/\D/g, ''), password });
      switchTo('code');
      setNotice(`We sent a code to ${address}.`);
    }, "We couldn't create your account. Please try again.");
  };

  const verify = () => {
    const digits = code.replace(/\D/g, '');
    if (digits.length < 6) return setError('Enter the code from the email.');
    void run(async () => done(await authApi.verifyEmail({ email: address, code: digits })), "That code didn't work. Please try again.");
  };

  const sendReset = () => {
    if (!validateEmail(address).isValid) return setError('Enter your email.');
    void run(async () => {
      await authApi.forgotPassword(address);
      switchTo('reset');
      setNotice(`If ${address} has a CUE account, we sent it a code.`);
    }, "Couldn't send the code. Please try again.");
  };

  const reset = () => {
    const digits = code.replace(/\D/g, '');
    if (digits.length < 6) return setError('Enter the code from the email.');
    const problem = validatePassword(password).message;
    if (problem) return setError(problem);
    void run(
      async () => done(await authApi.resetPassword({ email: address, code: digits, new_password: password })),
      "Couldn't change your password. Please try again.",
    );
  };

  const titles: Record<Mode, [string, string]> = {
    signin: ['Sign in', 'Use your CUE account to see the groups people shared with you.'],
    signup: ['Create your account', 'The same account works in the CUE app.'],
    code: ['Check your email', `Enter the code we sent to ${address}.`],
    forgot: ['Reset your password', "We'll email you a code."],
    reset: ['Choose a new password', `Enter the code we sent to ${address}.`],
  };

  return (
    <WebPage>
      <View style={{ gap: 6, marginTop: 8 }}>
        <Text style={{ fontFamily: HEADING_FONT, fontSize: 30, color: COLORS.text }}>{titles[mode][0]}</Text>
        <Muted>{titles[mode][1]}</Muted>
      </View>
      <Panel>
        <NoticeLine text={notice} />
        {mode === 'signup' ? <AuthField label="Full name" value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" /> : null}
        {mode === 'signin' || mode === 'signup' || mode === 'forgot' ? (
          <AuthField label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" inputMode="email" />
        ) : null}
        {mode === 'signup' ? (
          <AuthField label="Mobile number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" placeholder="98765 43210" />
        ) : null}
        {mode === 'code' || mode === 'reset' ? (
          <AuthField label="Code" value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="one-time-code" maxLength={10} />
        ) : null}
        {mode === 'signin' || mode === 'signup' || mode === 'reset' ? (
          <AuthField
            label={mode === 'reset' ? 'New password' : 'Password'}
            value={password}
            onChangeText={setPassword}
            secure
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            onSubmitEditing={mode === 'signin' ? signIn : undefined}
          />
        ) : null}
        <ErrorLine message={error} />
        {mode === 'signin' ? <AuthButton label="Sign in" onPress={signIn} loading={busy} /> : null}
        {mode === 'signup' ? <AuthButton label="Create account" onPress={signUp} loading={busy} /> : null}
        {mode === 'code' ? <AuthButton label="Confirm" onPress={verify} loading={busy} /> : null}
        {mode === 'forgot' ? <AuthButton label="Send code" onPress={sendReset} loading={busy} /> : null}
        {mode === 'reset' ? <AuthButton label="Save and sign in" onPress={reset} loading={busy} /> : null}

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18 }}>
          {mode === 'signin' ? (
            <>
              <LinkButton label="Create an account" onPress={() => switchTo('signup')} />
              <LinkButton label="Forgot password?" color={COLORS.muted} onPress={() => switchTo('forgot')} />
            </>
          ) : null}
          {mode === 'code' ? (
            <LinkButton
              label="Send a new code"
              color={COLORS.muted}
              onPress={() =>
                void run(async () => {
                  await authApi.resendCode(address);
                  setNotice('We sent a new code.');
                }, "Couldn't send a new code. Try again in a minute.")
              }
            />
          ) : null}
          {mode !== 'signin' ? <LinkButton label="Back to sign in" onPress={() => switchTo('signin')} /> : null}
        </View>
      </Panel>
      {(mode === 'signin' || mode === 'signup') && !googleOff ? (
        <View style={{ gap: 10, alignItems: 'center' }}>
          <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted }}>or</Text>
          <GoogleButton onToken={onGoogle} onUnavailable={hideGoogle} />
        </View>
      ) : null}
    </WebPage>
  );
}
