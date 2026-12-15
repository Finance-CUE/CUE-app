import { useEffect, useState } from 'react';
import { Text } from 'react-native';

import { COLORS, FONT } from '@/features/money/palette';
import { PrimaryButton, SecondaryButton, TextField } from '../components/ui';
import { useSaveUpi } from '../hooks';
import { validUpi } from '../s1';
import { FieldError, FormError, Sheet, useGuardedSubmit } from './Sheet';

/**
 * Your UPI ID (Khata spec S1): your links show "Pay by UPI", which opens the
 * other person's UPI app with your ID and the amount filled in. No money goes
 * through CUE.
 */
export function UpiSheet({
  visible,
  current,
  onClose,
  onDone,
}: {
  visible: boolean;
  current: string | null;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const save = useSaveUpi();
  const { run, error } = useGuardedSubmit(visible);
  const [text, setText] = useState('');
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setText(current ?? '');
    setTried(false);
  }, [visible, current]);

  const ok = validUpi(text);
  const submit = () => {
    setTried(true);
    if (!ok) return;
    void run(
      () => save.mutateAsync(text.trim()),
      () => {
        onClose();
        onDone('UPI ID saved');
      },
    );
  };
  const remove = () =>
    void run(
      () => save.mutateAsync(null),
      () => {
        onClose();
        onDone('UPI ID removed');
      },
    );

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Your UPI ID"
      subtitle="For the Pay by UPI button on links you share."
      footer={
        <>
          <PrimaryButton label="Save" onPress={submit} loading={save.isPending} />
          {current ? <SecondaryButton label="Remove UPI ID" onPress={remove} /> : null}
        </>
      }>
      <TextField label="UPI ID" value={text} onChangeText={setText} placeholder="name@bank" keyboardType="email-address" maxLength={321} />
      <FieldError message={tried && !ok ? "That doesn't look like a UPI ID. It looks like name@bank." : null} />
      <Text style={{ fontFamily: FONT.regular, fontSize: 13.5, lineHeight: 20, color: COLORS.muted }}>
        People who open your link see it, so they can pay you. No money goes through CUE.
      </Text>
      <FormError message={error} />
    </Sheet>
  );
}
