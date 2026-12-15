/** The date picker's month grid and quick picks. Pure, so it is unit-tested. */

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/** "December 2026". `month` is 0–11. */
export function monthTitle(year: number, month: number): string {
  return `${MONTH_NAMES[month]} ${year}`;
}

/** Weeks of ISO dates for one month, Monday first; null pads the edges. */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7; // Monday = 0
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => iso(year, month, i + 1))];
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** `days` after an ISO date. */
export function addDays(start: string, days: number): string {
  const [y, m, d] = start.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return iso(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
}

/** The last day of the month `start` is in. */
export function endOfMonth(start: string): string {
  const [y, m] = start.split('-').map(Number);
  return iso(y, m - 1, new Date(Date.UTC(y, m, 0)).getUTCDate());
}

/** The month before or after (year, month), by `step`. */
export function shiftMonth(year: number, month: number, step: number): { year: number; month: number } {
  const t = new Date(Date.UTC(year, month + step, 1));
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() };
}
