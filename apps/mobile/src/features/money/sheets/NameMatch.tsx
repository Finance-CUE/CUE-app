import { Text, TouchableOpacity, View } from 'react-native';

import { COLORS, FONT, useDashboardTheme } from '@/features/money/palette';
import { nameChoices, needsNameChoice } from '../k3';

/**
 * The same-name prompt (Khata K3, in place of merging people): typing "Megha"
 * when Megha Jaiswal and Megha Sinha are in Khata asks which one, or a new
 * person. Save waits for the answer (see needsNameChoice).
 */
export function NameMatch({
  typed,
  known,
  confirmed,
  onChoose,
}: {
  typed: string;
  known: string[];
  confirmed: string | null;
  onChoose: (name: string) => void;
}) {
  const theme = useDashboardTheme();
  if (!needsNameChoice(typed, known, confirmed)) return null;
  const match = nameChoices(typed, known);
  if (!match) return null;
  const chip = (name: string, label: string, hint: string) => (
    <TouchableOpacity
      key={label}
      accessibilityRole="button"
      accessibilityLabel={hint}
      onPress={() => onChoose(name)}
      style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: theme.tint, justifyContent: 'center' }}>
      <Text style={{ fontFamily: FONT.semibold, fontSize: 13, color: theme.accentText }}>{label}</Text>
    </TouchableOpacity>
  );
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ gap: 10, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: COLORS.cardBorder, backgroundColor: COLORS.card }}>
      <Text style={{ fontFamily: FONT.medium, fontSize: 13.5, lineHeight: 19, color: COLORS.text }}>
        Already in your Khata. Is this one of them?
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {match.choices.map((k) => chip(k, k, `Add to ${k}`))}
      </View>
      {match.canBeNew ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: COLORS.muted }}>or</Text>
          {chip(typed.trim(), `New person: ${typed.trim()}`, `Add ${typed.trim()} as a new person`)}
        </View>
      ) : null}
    </View>
  );
}

export const NAME_CHOICE_ERROR = 'Choose who this is: someone already in Khata, or a new person.';
