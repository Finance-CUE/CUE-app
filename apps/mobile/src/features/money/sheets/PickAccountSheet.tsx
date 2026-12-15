import { useEffect, useState } from 'react';
import { Text } from 'react-native';

import { COLORS, FONT } from '@/features/money/palette';
import { ChipRow, PrimaryButton } from '../components/ui';
import { toISODate } from '../dates';
import { formatRupees } from '../format';
import { useAccounts, usePickResponseAccount, useToday } from '../hooks';
import { responseTitle } from '../s1';
import type { LinkResponse } from '../types';
import { FieldError, FormError, Sheet, useGuardedSubmit } from './Sheet';

/**
 * Khata S2: someone in your group added an expense you paid, or a payment you
 * made, on the web. The group balance already counts it; this puts it in your
 * accounts, as if you had added it yourself.
 */
export function PickAccountSheet({
  response,
  onClose,
  onDone,
}: {
  response: LinkResponse | null;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const visible = response !== null;
  const today = toISODate(useToday());
  const accounts = useAccounts(today, visible).data ?? [];
  const pick = usePickResponseAccount();
  const { run, error } = useGuardedSubmit(visible);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setAccountId(null);
    setTried(false);
  }, [visible]);

  // A card can pay for an expense; a payment to a person moves through a bank or cash.
  const open = accounts.filter((a) => !a.archived && (response?.expense_id || a.kind !== 'credit_card'));

  const submit = () => {
    setTried(true);
    if (!response || !accountId) return;
    void run(
      () => pick.mutateAsync({ id: response.id, accountId }),
      () => {
        onClose();
        onDone('Added to your accounts');
      },
    );
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={response?.expense_id ? 'Which account did you pay from?' : 'Which account did it move through?'}
      subtitle={response ? responseTitle(response, formatRupees) : undefined}
      footer={<PrimaryButton label="Save" onPress={submit} loading={pick.isPending} />}>
      <ChipRow options={open.map((a) => ({ value: a.id, label: a.name }))} value={accountId} onChange={setAccountId} />
      <FieldError message={tried && !accountId ? 'Choose an account.' : null} />
      <Text style={{ fontFamily: FONT.regular, fontSize: 13.5, lineHeight: 20, color: COLORS.muted }}>
        The group balance already counts this. Only your accounts change.
      </Text>
      <FormError message={error} />
    </Sheet>
  );
}
