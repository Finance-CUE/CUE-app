import { useEffect, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import { COLORS, FONT, ROLES, useDashboardTheme } from '@/features/money/palette';
import { shortDay } from '../khata';
import { addDays, endOfMonth, monthGrid, monthTitle, shiftMonth } from './calendar';

const WEEK_HEAD = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * A due date picked from a calendar, never typed (Khata spec K1). Quick picks
 * for the usual choices; tapping the field opens a month grid. `min` greys out
 * earlier days.
 */
export function DateField({
  label,
  value,
  onChange,
  min,
  optional,
}: {
  label: string;
  value: string | null;
  onChange: (iso: string | null) => void;
  min: string;
  optional?: boolean;
}) {
  const theme = useDashboardTheme();
  const start = value ?? min;
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => ({ year: Number(start.slice(0, 4)), month: Number(start.slice(5, 7)) - 1 }));
  useEffect(() => {
    if (open) setView({ year: Number(start.slice(0, 4)), month: Number(start.slice(5, 7)) - 1 });
    // Jump to the chosen month each time the calendar opens.
  }, [open]);

  const quick = [
    { label: 'In 1 week', iso: addDays(min, 7) },
    { label: 'In 2 weeks', iso: addDays(min, 14) },
    { label: 'End of month', iso: endOfMonth(min) === min ? endOfMonth(addDays(min, 1)) : endOfMonth(min) },
  ];
  const pick = (iso: string | null) => {
    onChange(iso);
    setOpen(false);
  };
  const chip = (text: string, active: boolean, onPress: () => void, key: string) => (
    <TouchableOpacity
      key={key}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={{
        paddingVertical: 8,
        paddingHorizontal: 14,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: active ? theme.accent : COLORS.border,
        backgroundColor: active ? theme.tint : COLORS.card,
      }}>
      <Text style={{ fontFamily: active ? FONT.semibold : FONT.medium, fontSize: 14, color: active ? theme.accentText : COLORS.text }}>{text}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted }}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {optional ? chip('None', value === null, () => pick(null), 'none') : null}
        {quick.map((q) => chip(q.label, value === q.iso, () => pick(q.iso), q.label))}
        {chip(value && !quick.some((q) => q.iso === value) ? shortDay(value) : 'Pick a date', open || (value !== null && !quick.some((q) => q.iso === value)), () => setOpen((o) => !o), 'pick')}
      </View>
      {value ? (
        <Text style={{ fontFamily: FONT.regular, fontSize: 12.5, color: COLORS.muted }} accessibilityLiveRegion="polite">
          Due {shortDay(value)}
        </Text>
      ) : null}
      {open ? (
        <View style={{ borderWidth: 1, borderColor: COLORS.cardBorder, borderRadius: 16, backgroundColor: COLORS.card, padding: 10, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Previous month"
              onPress={() => setView((v) => shiftMonth(v.year, v.month, -1))}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 20, color: COLORS.text }}>‹</Text>
            </TouchableOpacity>
            <Text style={{ fontFamily: FONT.semibold, fontSize: 15, color: COLORS.text }}>{monthTitle(view.year, view.month)}</Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Next month"
              onPress={() => setView((v) => shiftMonth(v.year, v.month, 1))}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 20, color: COLORS.text }}>›</Text>
            </TouchableOpacity>
          </View>
          <View style={{ flexDirection: 'row' }}>
            {WEEK_HEAD.map((d, i) => (
              <Text key={i} style={{ flex: 1, textAlign: 'center', fontFamily: FONT.medium, fontSize: 12, color: COLORS.muted }}>
                {d}
              </Text>
            ))}
          </View>
          {monthGrid(view.year, view.month).map((week, w) => (
            <View key={w} style={{ flexDirection: 'row' }}>
              {week.map((day, i) => {
                if (!day) return <View key={i} style={{ flex: 1, height: 40 }} />;
                const off = day < min;
                const on = day === value;
                return (
                  <TouchableOpacity
                    key={day}
                    accessibilityRole="button"
                    accessibilityLabel={shortDay(day)}
                    accessibilityState={{ disabled: off, selected: on }}
                    disabled={off}
                    onPress={() => pick(day)}
                    style={{ flex: 1, height: 40, alignItems: 'center', justifyContent: 'center' }}>
                    <View
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 18,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: on ? theme.accent : 'transparent',
                      }}>
                      <Text style={{ fontFamily: on ? FONT.semibold : FONT.medium, fontSize: 14, color: on ? ROLES.onAccent : off ? COLORS.faint : COLORS.text }}>
                        {Number(day.slice(8, 10))}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
