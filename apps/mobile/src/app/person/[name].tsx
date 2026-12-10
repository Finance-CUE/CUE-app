import { useLocalSearchParams } from 'expo-router';

import { PersonScreen } from '@/features/money/screens/PersonScreen';

export default function PersonRoute() {
  const { name } = useLocalSearchParams<{ name: string }>();
  return <PersonScreen name={name} />;
}
