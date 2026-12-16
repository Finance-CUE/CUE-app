import { useEffect, useState } from 'react';
import { Linking, Switch, Text, TextInput, View } from 'react-native';

import { toErrorMessage } from '@/lib/api';
import { COLORS, FONT, useDashboardTheme } from '@/features/money/palette';
import { ChipRow, PrimaryButton, SecondaryButton } from '../components/ui';
import { toISODate } from '../dates';
import { formatRupees } from '../format';
import { usePerson, useSendReminder, useShareLink, useToday } from '../hooks';
import { reminderMessage, shareLinks, tonesFor } from '../k3';
import { withLink } from '../s1';
import type { KhataPerson, ReminderChannel, ReminderTone } from '../types';
import { FormError, Sheet } from './Sheet';
import { track } from '@/features/events/tracker';

/**
 * Remind on WhatsApp or SMS (Khata spec K3, Level 1). The user picks a tone,
 * edits the words if they like, and sends it from their own phone: WhatsApp
 * opens its chat picker, so no phone number is kept. CUE notes the reminder for
 * the person's history and suggests the same tone next time.
 *
 * The message always carries real amounts, even while amounts are hidden on
 * screen: it is written to be sent.
 *
 * S1: it ends with the person's link (on unless turned off), so they can see
 * the details, pay by UPI and tap "I've paid".
 */
export function RemindSheet({
  person,
  onClose,
  onSent,
}: {
  person: KhataPerson | null;
  onClose: () => void;
  onSent: (text: string) => void;
}) {
  const today = toISODate(useToday());
  const detail = usePerson(person?.name ?? null, today).data;
  const send = useSendReminder();
  const share = useShareLink();
  const theme = useDashboardTheme();
  const [withUrl, setWithUrl] = useState(true);
  const group = person?.parts
    .filter((p) => p.place === 'group' && p.paise > 0)
    .sort((a, b) => b.paise - a.paise)[0];
  const tones = tonesFor(Boolean(group));
  const remembered = detail?.tone && tones.some((t) => t.value === detail.tone) ? detail.tone : null;
  const [tone, setTone] = useState<ReminderTone>('light');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const words = (t: ReminderTone) =>
    person
      ? reminderMessage(
          t,
          {
            name: person.name,
            paise: person.net_paise,
            since: person.since,
            due: person.due_on,
            group: group ? { name: group.group_name ?? 'Our group', paise: group.paise } : null,
          },
          today,
          formatRupees,
        )
      : '';

  // A fresh message each time the sheet opens, in the tone used last time.
  useEffect(() => {
    if (!person) return;
    const t = remembered ?? 'light';
    setTone(t);
    setText(words(t));
    setError(null);
    setWithUrl(true);
    // Only when the sheet opens, or the remembered tone arrives.
  }, [person?.key, remembered]);

  const pickTone = (t: ReminderTone) => {
    setTone(t);
    setText(words(t));
  };

  const go = async (channel: ReminderChannel) => {
    if (!person || !text.trim()) return;
    setError(null);
    let message = text.trim();
    if (withUrl) {
      try {
        message = withLink(message, (await share.mutateAsync({ scope: 'person', person: person.name })).url);
      } catch (err) {
        setError(toErrorMessage(err, "Couldn't add the link. Turn it off to send without it."));
        return;
      }
    }
    const links = shareLinks(message);
    try {
      if (channel === 'sms') await Linking.openURL(links.sms);
      else await Linking.openURL(links.whatsapp).catch(() => Linking.openURL(links.whatsappWeb));
    } catch {
      setError(channel === 'sms' ? "Couldn't open messages on this phone." : "Couldn't open WhatsApp. Try SMS instead.");
      return;
    }
    track('reminder_prepared', { channel, tone, with_link: withUrl });
    // Opened: note it. A failed note never stops the reminder itself.
    await send.mutateAsync({ input: { person: person.name, tone, channel }, today }).catch(() => undefined);
    onClose();
    onSent(`Reminder ready for ${person.name}`);
  };

  return (
    <Sheet
      visible={person !== null}
      onClose={onClose}
      title={person ? `Remind ${person.name}` : 'Remind'}
      subtitle="You send it from your phone. CUE notes when you did."
      footer={
        <>
          <PrimaryButton label="Send on WhatsApp" onPress={() => void go('whatsapp')} disabled={!text.trim() || send.isPending || share.isPending} />
          <SecondaryButton label="Send by SMS" onPress={() => void go('sms')} />
        </>
      }>
      <ChipRow options={tones} value={tone} onChange={pickTone} />
      <View style={{ gap: 6 }}>
        <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted }}>Message</Text>
        <TextInput
          accessibilityLabel="Reminder message"
          value={text}
          onChangeText={setText}
          multiline
          maxLength={600}
          textAlignVertical="top"
          style={{
            minHeight: 120,
            padding: 14,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: COLORS.border,
            backgroundColor: COLORS.white,
            fontFamily: FONT.regular,
            fontSize: 15,
            lineHeight: 22,
            color: COLORS.text,
          }}
        />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: FONT.medium, fontSize: 14.5, color: COLORS.text }}>Add a link</Text>
          <Text style={{ fontFamily: FONT.regular, fontSize: 12.5, lineHeight: 18, color: COLORS.muted }}>
            {person?.name ?? 'They'} can see the details, pay by UPI and tap "I've paid". Only this balance, nothing else.
          </Text>
        </View>
        <Switch
          accessibilityLabel="Add a link"
          value={withUrl}
          onValueChange={setWithUrl}
          thumbColor={COLORS.white}
          trackColor={{ true: theme.accent, false: COLORS.track }}
          ios_backgroundColor={COLORS.track}
        />
      </View>
      {remembered ? (
        <Text style={{ fontFamily: FONT.regular, fontSize: 12.5, color: COLORS.muted }}>The tone you used last time with {person?.name}.</Text>
      ) : null}
      <FormError message={error} />
    </Sheet>
  );
}
