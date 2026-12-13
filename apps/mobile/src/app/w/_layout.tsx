import { Stack } from 'expo-router';
import Head from 'expo-router/head';

/** Khata on the web (S2), at khata.cuemoney.in/w. */
export default function WebLayout() {
  return (
    <>
      <Head>
        <title>CUE Khata</title>
        <meta name="description" content="Groups people shared with you on CUE: balances, expenses and who pays whom." />
        <meta name="robots" content="noindex" />
      </Head>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#FAF7F2' } }} />
    </>
  );
}
