import { useState } from 'react';
import { Alert, Linking, Text, TouchableOpacity, View } from 'react-native';

import { track } from '@/features/events/tracker';
import { COLORS, FONT, HEADING_FONT, useDashboardTheme } from '@/features/money/palette';
import { Card, ChipRow, PrimaryButton } from '../components/ui';
import { useNudges, useSaveNudges } from '../hooks';
import { askForNotifications } from '../notifications';
import { DEFAULT_REMINDER, REMINDER_OPTIONS, timeLabel } from '../reminders';

/**
 * v1.4 P2: asks once for a time to remind the user to log. Shown on Today
 * until a time is picked or the user says "Not now"; You › Notifications can
 * change it any time. Notification permission is asked here, in context.
 */
export function ReminderCard() {
  const theme = useDashboardTheme();
  const nudges = useNudges();
  const save = useSaveNudges();
  const [time, setTime] = useState<string>(DEFAULT_REMINDER);

  // Only once the server says no time was ever picked (an older backend sends nothing).
  if (!nudges.data || !('log_time' in nudges.data) || nudges.data.log_time !== null) return null;
  const current = nudges.data;

  const choose = async (on: boolean) => {
    if (on) {
      const allowed = await askForNotifications();
      if (!allowed) {
        Alert.alert(
          'Notifications are off for CUE',
          `Your reminder is saved for ${timeLabel(time)}. Turn notifications on in Settings so it can reach you.`,
          [{ text: 'Later', style: 'cancel' }, { text: 'Open settings', onPress: () => Linking.openSettings() }],
        );
      }
    }
    track(on ? 'reminder_time_set' : 'reminder_declined', on ? { time } : undefined);
    save.mutate(
      { ...current, log: on, log_time: on ? time : DEFAULT_REMINDER },
      { onError: () => Alert.alert('Could not save', 'Please try again.') },
    );
  };

  return (
    <Card>
      <Text style={{ fontFamily: HEADING_FONT, fontSize: 18, color: COLORS.text }}>A reminder to log?</Text>
      <Text style={{ fontFamily: FONT.regular, fontSize: 14, color: COLORS.muted, marginTop: 4, marginBottom: 12 }}>
        Once a day at a time you pick, and only if you haven't logged anything yet. It takes about 20 seconds.
      </Text>
      <ChipRow options={REMINDER_OPTIONS} value={time} onChange={setTime} />
      <View style={{ marginTop: 14 }}>
        <PrimaryButton label={`Remind me at ${timeLabel(time)}`} onPress={() => void choose(true)} loading={save.isPending} />
      </View>
      <TouchableOpacity
        accessibilityRole="button"
        onPress={() => void choose(false)}
        disabled={save.isPending}
        hitSlop={8}
        style={{ alignSelf: 'center', paddingTop: 12, minHeight: 44, justifyContent: 'center' }}>
        <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: theme.accentText }}>Not now</Text>
      </TouchableOpacity>
    </Card>
  );
}
