import { Text, TouchableOpacity, View } from 'react-native';

import { COLORS, FONT, useDashboardTheme } from '@/features/money/palette';
import { ChipRow, TextField } from '../components/ui';
import { needsNameChoice } from '../k3';
import { sharesWord, stepShare } from '../splits';
import type { SplitMethod } from '../types';
import { NameMatch } from './NameMatch';
import { FieldError } from './Sheet';

export type SplitState = {
  person: string;
  paidByMe: boolean;
  method: SplitMethod;
  theirShare: string;
  myWeight: number;
  theirWeight: number;
  /** K3: the name the user said this is, when it matched people already in Khata. */
  confirmed?: string | null;
};

export const EMPTY_SPLIT: SplitState = { person: '', paidByMe: true, method: 'equal', theirShare: '', myWeight: 1, theirWeight: 1, confirmed: null };

const METHODS: { value: SplitMethod; label: string }[] = [
  { value: 'equal', label: 'Equally' },
  { value: 'theirs', label: 'Their share' },
  { value: 'shares', label: 'By shares' },
];

/**
 * Split with someone (Khata K2, flow C): the person, who paid, how it's split,
 * and the live line saying what moves. Used inside Expense › More options and
 * in the split editor.
 */
export function SplitFields({
  value,
  onChange,
  known,
  line,
  errors,
  lockPerson = false,
}: {
  value: SplitState;
  onChange: (next: SplitState) => void;
  /** Names already in Khata, offered as chips. */
  known: string[];
  /** The live line, or the reason it can't be split yet. */
  line: { text: string; error: boolean } | null;
  errors: { person?: string; split?: string };
  /** Opened from a person: their name is fixed. */
  lockPerson?: boolean;
}) {
  const theme = useDashboardTheme();
  const set = (patch: Partial<SplitState>) => onChange({ ...value, ...patch });
  const name = value.person.trim() || 'Them';
  const typed = value.person.trim().toLowerCase();
  const offers = lockPerson ? [] : known.filter((k) => k.toLowerCase() !== typed && (!typed || k.toLowerCase().startsWith(typed))).slice(0, 6);
  return (
    <View style={{ gap: 14 }}>
      {lockPerson ? null : (
        <>
          <TextField label="Split with" value={value.person} onChangeText={(person) => set({ person })} placeholder="Megha" maxLength={60} />
          <NameMatch typed={value.person} known={known} confirmed={value.confirmed ?? null} onChoose={(person) => set({ person, confirmed: person })} />
          {offers.length > 0 && !needsNameChoice(value.person, known, value.confirmed) ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: -6 }}>
              {offers.map((k) => (
                <TouchableOpacity
                  key={k}
                  accessibilityRole="button"
                  accessibilityLabel={`Split with ${k}`}
                  onPress={() => set({ person: k, confirmed: k })}
                  style={{ minHeight: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: theme.tint, justifyContent: 'center' }}>
                  <Text style={{ fontFamily: FONT.semibold, fontSize: 13, color: theme.accentText }}>{k}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
          <FieldError message={errors.person} />
        </>
      )}
      <Label>Who paid</Label>
      <ChipRow
        options={[
          { value: 'me', label: 'I paid' },
          { value: 'them', label: `${name} paid` },
        ]}
        value={value.paidByMe ? 'me' : 'them'}
        onChange={(v) => set({ paidByMe: v === 'me' })}
      />
      <Label>How to split</Label>
      <ChipRow options={METHODS} value={value.method} onChange={(method) => set({ method })} />
      {value.method === 'theirs' ? (
        <TextField
          label={`${name}'s share`}
          value={value.theirShare}
          onChangeText={(theirShare) => set({ theirShare })}
          keyboardType="decimal-pad"
          prefix="₹"
          maxLength={12}
        />
      ) : null}
      {value.method === 'shares' ? (
        <View style={{ gap: 8 }}>
          <ShareStepper label="You" value={value.myWeight} onChange={(myWeight) => set({ myWeight })} />
          <ShareStepper label={name} value={value.theirWeight} onChange={(theirWeight) => set({ theirWeight })} />
        </View>
      ) : null}
      {line ? (
        <Text
          accessibilityLiveRegion="polite"
          style={{ fontFamily: FONT.medium, fontSize: 13, lineHeight: 19, color: line.error ? COLORS.error : COLORS.muted }}>
          {line.text}
        </Text>
      ) : null}
      <FieldError message={errors.split} />
    </View>
  );
}

/** "Megha  − 2 shares +  ₹1,000": 1 to 99 shares, with what that comes to. */
export function ShareStepper({
  label,
  value,
  onChange,
  amount,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  /** What these shares come to, already formatted. */
  amount?: string;
}) {
  const theme = useDashboardTheme();
  const button = (by: number, sign: string, hint: string) => (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${hint} for ${label}`}
      disabled={stepShare(value, by) === value}
      onPress={() => onChange(stepShare(value, by))}
      style={{
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.tint,
        opacity: stepShare(value, by) === value ? 0.4 : 1,
      }}>
      <Text style={{ fontFamily: FONT.semibold, fontSize: 18, color: theme.accentText }}>{sign}</Text>
    </TouchableOpacity>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
      <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONT.medium, fontSize: 15, color: COLORS.text }}>
        {label}
      </Text>
      {button(-1, '−', 'One share fewer')}
      <Text accessibilityLabel={`${label}: ${sharesWord(value)}`} style={{ minWidth: 70, textAlign: 'center', fontFamily: FONT.semibold, fontSize: 14, color: COLORS.text }}>
        {sharesWord(value)}
      </Text>
      {button(1, '+', 'One more share')}
      {amount !== undefined ? (
        <Text style={{ minWidth: 76, textAlign: 'right', fontFamily: FONT.medium, fontSize: 14, color: COLORS.muted }}>{amount}</Text>
      ) : null}
    </View>
  );
}

function Label({ children }: { children: string }) {
  return <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted, marginBottom: -8 }}>{children}</Text>;
}
