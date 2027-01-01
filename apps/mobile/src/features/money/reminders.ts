/**
 * v1.4 P2: reminders to log. The user picks a time once (Today asks; You can
 * change it). Default 9 PM, the end of most spending days. Times after 9:45 PM
 * would land in quiet hours, so they aren't offered.
 */
export const DEFAULT_REMINDER = '21:00';

export const REMINDER_TIMES = ['18:00', '19:00', '20:00', '21:00', '21:30', '21:45'] as const;

/** "21:30" -> "9:30 pm". */
export function timeLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const hour = h % 12 === 0 ? 12 : h % 12;
  const minutes = m ? `:${String(m).padStart(2, '0')}` : '';
  return `${hour}${minutes} ${h < 12 ? 'am' : 'pm'}`;
}

export const REMINDER_OPTIONS = REMINDER_TIMES.map((value) => ({ value, label: timeLabel(value) }));
