import { useState } from 'react';
import { Alert, Linking, Share, Text, TouchableOpacity, View } from 'react-native';

import { toErrorMessage } from '@/lib/api';
import { COLORS, FONT } from '@/features/money/palette';
import { PrimaryButton, SecondaryButton } from '../components/ui';
import { useLinks, useReplaceLink, useShareLink, useTurnOffLink, useUpi } from '../hooks';
import { shareLinks } from '../k3';
import { linkFor, linkMessage, linkScopeLine } from '../s1';
import type { LinkTarget } from '../types';
import { FormError, Sheet } from './Sheet';

/**
 * Share link (Khata spec S1): a page anyone can open from WhatsApp without
 * CUE, showing only this person's balance with the user, or only this group.
 * They can tap "I've paid" or "Something's wrong"; nothing they do changes the
 * numbers. The user can replace the link or turn it off at any time.
 */
export function ShareLinkSheet({
  target,
  groupName,
  onClose,
  onDone,
}: {
  target: LinkTarget | null;
  groupName: string | null;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const links = useLinks();
  const upi = useUpi().data ?? null;
  const create = useShareLink();
  const replace = useReplaceLink();
  const turnOff = useTurnOffLink();
  const [error, setError] = useState<string | null>(null);
  const link = target ? linkFor(links.data ?? [], target) : null;
  const busy = create.isPending || replace.isPending || turnOff.isPending;

  const close = () => {
    setError(null);
    onClose();
  };

  const make = async () => {
    if (!target) return;
    setError(null);
    try {
      await create.mutateAsync(target);
    } catch (err) {
      setError(toErrorMessage(err, "Couldn't make the link. Please try again."));
    }
  };

  const send = async (how: 'whatsapp' | 'other') => {
    if (!target || !link) return;
    const text = linkMessage(target, groupName, link.url);
    try {
      if (how === 'whatsapp') {
        const to = shareLinks(text);
        await Linking.openURL(to.whatsapp).catch(() => Linking.openURL(to.whatsappWeb));
      } else {
        await Share.share({ message: text });
      }
    } catch {
      setError("Couldn't open sharing on this phone.");
    }
  };

  const doReplace = () =>
    link &&
    Alert.alert('Replace the link?', 'The old link stops working. Send the new one to anyone who should still see it.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Replace',
        onPress: () =>
          void replace.mutateAsync(link.id).then(
            () => onDone('New link ready. The old one is off.'),
            (err) => setError(toErrorMessage(err, "Couldn't replace the link. Please try again.")),
          ),
      },
    ]);

  const doTurnOff = () =>
    link &&
    Alert.alert('Turn off the link?', 'Anyone who opens it will see that it isn\'t working.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Turn off',
        style: 'destructive',
        onPress: () =>
          void turnOff.mutateAsync(link.id).then(
            () => {
              close();
              onDone('Link turned off');
            },
            (err) => setError(toErrorMessage(err, "Couldn't turn the link off. Please try again.")),
          ),
      },
    ]);

  const title = target?.scope === 'group' ? `Share ${groupName ?? 'group'}` : target ? `Share with ${target.person}` : 'Share link';

  return (
    <Sheet
      visible={target !== null}
      onClose={close}
      title={title}
      subtitle="A page they can open from WhatsApp, without CUE."
      footer={
        link ? (
          <>
            <PrimaryButton label="Send on WhatsApp" onPress={() => void send('whatsapp')} disabled={busy} />
            <SecondaryButton label="Share another way" onPress={() => void send('other')} />
          </>
        ) : (
          <PrimaryButton label="Make a link" onPress={() => void make()} loading={create.isPending} disabled={links.isLoading} />
        )
      }>
      {target ? (
        <Text style={{ fontFamily: FONT.regular, fontSize: 14.5, lineHeight: 21, color: COLORS.text }}>
          {linkScopeLine(target, groupName)}
        </Text>
      ) : null}
      <Text style={{ fontFamily: FONT.regular, fontSize: 13.5, lineHeight: 20, color: COLORS.muted }}>
        They can tap "I've paid" or "Something's wrong". You'll see it in Khata and decide; their tap never changes your numbers.
      </Text>
      {!upi ? (
        <Text style={{ fontFamily: FONT.regular, fontSize: 13.5, lineHeight: 20, color: COLORS.muted }}>
          Add your UPI ID in You › Khata so they can pay you in one tap.
        </Text>
      ) : null}
      {link ? (
        <View style={{ gap: 10 }}>
          <View style={{ padding: 12, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white }}>
            <Text selectable numberOfLines={2} style={{ fontFamily: FONT.medium, fontSize: 13.5, color: COLORS.text }}>
              {link.url}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 18 }}>
            <TouchableOpacity accessibilityRole="button" onPress={doReplace} disabled={busy}>
              <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: COLORS.text }}>Replace link</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" onPress={doTurnOff} disabled={busy}>
              <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: COLORS.error }}>Turn off</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
      <FormError message={error} />
    </Sheet>
  );
}
