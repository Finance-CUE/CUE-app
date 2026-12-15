import { useRouter } from 'expo-router';
import { Text, TouchableOpacity, View } from 'react-native';

import { useAuthStore } from '@/features/auth/store';
import { COLORS, FONT, HEADING_FONT } from '@/features/money/palette';
import { formatRupees } from '../money/format';
import { myBalanceLine } from '../money/groups/model';
import { useSharedGroups } from './hooks';
import { ErrorLine, LinkButton, Loading, Muted, Panel, WebOnly, WebPage } from './ui';

/** Khata on the web (S2): the groups people shared with you, and ones still waiting. */
export function GroupsScreen() {
  return (
    <WebOnly>
      <Groups />
    </WebOnly>
  );
}

function Groups() {
  const router = useRouter();
  const name = useAuthStore((s) => s.user?.full_name ?? '');
  const q = useSharedGroups();
  const first = name.trim().split(/\s+/)[0];

  return (
    <WebPage>
      <View style={{ gap: 6, marginTop: 8 }}>
        <Text style={{ fontFamily: HEADING_FONT, fontSize: 30, color: COLORS.text }}>{first ? `Hi ${first}` : 'Your groups'}</Text>
        <Muted>Groups people shared with you. To see your own money, use the CUE app.</Muted>
      </View>
      {q.isLoading ? <Loading /> : null}
      {q.isError ? (
        <Panel>
          <ErrorLine message="Couldn't load your groups." />
          <LinkButton label="Try again" onPress={() => void q.refetch()} />
        </Panel>
      ) : null}
      {q.data ? (
        <>
          {q.data.groups.map((g) => (
            <TouchableOpacity key={g.id} accessibilityRole="link" onPress={() => router.push({ pathname: '/w/group/[id]', params: { id: g.id } })}>
              <Panel>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Text style={{ fontSize: 28 }}>{g.icon}</Text>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontFamily: FONT.semibold, fontSize: 17, color: COLORS.text }}>{g.name}</Text>
                    <Muted>
                      {myBalanceLine(g.my_balance_paise, formatRupees)} · {g.owner_name}'s group
                    </Muted>
                  </View>
                  <Text style={{ fontSize: 18, color: COLORS.muted }}>›</Text>
                </View>
              </Panel>
            </TouchableOpacity>
          ))}
          {q.data.waiting.map((n) => (
            <Panel key={`w:${n}`}>
              <Text style={{ fontFamily: FONT.semibold, fontSize: 16, color: COLORS.text }}>{n}</Text>
              <Muted>You asked to join. It opens here once they approve it in the CUE app.</Muted>
            </Panel>
          ))}
          {!q.data.groups.length && !q.data.waiting.length ? (
            <Panel>
              <Text style={{ fontFamily: FONT.semibold, fontSize: 16, color: COLORS.text }}>No groups yet</Text>
              <Muted>Open the link someone sent you from CUE, then tap “Join to add expenses”.</Muted>
            </Panel>
          ) : null}
        </>
      ) : null}
    </WebPage>
  );
}
