import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { PrimaryButton, ChipRow } from '@/features/money/components/ui';
import { COLORS, HEADING_FONT } from '@/features/money/palette';
import { toErrorMessage } from '@/lib/api';
import { useAskToJoin, useJoinInfo } from './hooks';
import { freeNames, joinLine } from './model';
import { ErrorLine, LinkButton, Loading, Muted, Panel, WebOnly, WebPage } from './ui';

/**
 * Khata on the web (S2): from a group's shared link. Pick your name; the person
 * who made the group approves it in the CUE app, then the group opens here.
 */
export function JoinScreen() {
  return (
    <WebOnly>
      <Join />
    </WebOnly>
  );
}

function Join() {
  const router = useRouter();
  const { token = '' } = useLocalSearchParams<{ token?: string }>();
  const info = useJoinInfo(token, Boolean(token));
  const ask = useAskToJoin();
  const [pick, setPick] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (info.isLoading) return <Loading />;
  if (!info.data) {
    return (
      <WebPage back={{ label: 'Your groups', href: '/w' }}>
        <Panel>
          <ErrorLine message={toErrorMessage(info.error, "This link isn't working. Ask for a new one.")} />
        </Panel>
      </WebPage>
    );
  }

  const d = info.data;
  const free = freeNames(d);
  const send = () => {
    if (!pick) return setError('Pick your name.');
    setError(null);
    ask.mutate({ token, memberId: pick }, { onError: (err) => setError(toErrorMessage(err, "Couldn't send that. Please try again.")) });
  };

  return (
    <WebPage back={{ label: 'Your groups', href: '/w' }}>
      <View style={{ gap: 6, marginTop: 8 }}>
        <Text style={{ fontFamily: HEADING_FONT, fontSize: 30, color: COLORS.text }}>
          {d.group_icon} {d.group_name}
        </Text>
        <Muted>{joinLine(d)}</Muted>
      </View>
      {d.status === 'member' ? (
        <PrimaryButton label="Open the group" onPress={() => router.replace({ pathname: '/w/group/[id]', params: { id: d.group_id } })} />
      ) : d.status === 'waiting' ? (
        <Panel>
          <Muted>We'll open it here once {d.owner_name} approves. You can close this page.</Muted>
          <LinkButton label="Check again" onPress={() => void info.refetch()} />
        </Panel>
      ) : free.length ? (
        <Panel title="Which one is you?">
          <ChipRow options={free.map((m) => ({ value: m.id, label: m.name }))} value={pick} onChange={setPick} />
          <ErrorLine message={error} />
          <PrimaryButton label="Ask to join" onPress={send} loading={ask.isPending} />
          <Muted>{d.owner_name} sees your name and email, and approves it in the CUE app.</Muted>
        </Panel>
      ) : (
        <Panel>
          <Muted>Everyone in this group already has their name taken. Ask {d.owner_name} to add you in the CUE app, then open the link again.</Muted>
        </Panel>
      )}
    </WebPage>
  );
}
