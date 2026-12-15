import type { KhataEntry, KhataPerson } from './types.ts';

type Fmt = (paise: number) => string;

export type PersonBalance = { key: string; person: string; net_paise: number; entries: KhataEntry[] };

// ponytail: people are keyed by trimmed lowercase name, so two people with the same name merge.
export function personBalances(entries: KhataEntry[]): PersonBalance[] {
  const map = new Map<string, PersonBalance>();
  for (const e of entries) {
    const key = e.person.trim().toLowerCase();
    const p = map.get(key) ?? { key, person: e.person.trim(), net_paise: 0, entries: [] };
    // What is still open after part payments (older servers send only the amount).
    const open = e.outstanding_paise ?? e.amount_paise;
    p.net_paise += e.direction === 'lent' ? open : -open;
    p.entries.push(e);
    map.set(key, p);
  }
  return [...map.values()].sort(
    (a, b) => Math.abs(b.net_paise) - Math.abs(a.net_paise) || a.person.localeCompare(b.person),
  );
}

// Khata K1: one balance per person, in words ---------------------------------------------

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const utc = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

/** Whole days from today to `iso`; negative once it has passed. Both YYYY-MM-DD. */
export function daysTo(today: string, iso: string): number {
  return Math.round((utc(iso) - utc(today)) / 86_400_000);
}

/** "26 Nov". */
export function dayMonth(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

/** "Mon 1 Dec": dates never read 01/12. */
export function shortDay(iso: string): string {
  return `${WEEKDAYS[new Date(utc(iso)).getUTCDay()]} ${dayMonth(iso)}`;
}

/** "Megha owes you ₹1,500", "You owe Megha ₹500", "You and Megha are settled". */
export function personSentence(name: string, net: number, fmt: Fmt): string {
  if (net > 0) return `${name} owes you ${fmt(net)}`;
  if (net < 0) return `You owe ${name} ${fmt(-net)}`;
  return `You and ${name} are settled`;
}

/** The words under the amount on a People row. */
export function directionWord(net: number): string {
  return net > 0 ? 'owes you' : net < 0 ? 'you owe' : 'settled';
}

/** Days past the person's due date, or 0. */
export function overdueDays(p: Pick<KhataPerson, 'due_on' | 'net_paise'>, today: string): number {
  if (!p.due_on || p.net_paise === 0) return 0;
  return Math.max(0, -daysTo(today, p.due_on));
}

/** "In 2 groups · 1 personal" when the balance comes from more than one place. */
export function placesLine(p: Pick<KhataPerson, 'parts'>): string | null {
  if (p.parts.length < 2) return null;
  const groups = p.parts.filter((x) => x.place === 'group').length;
  const personal = p.parts.some((x) => x.place === 'personal');
  return [groups ? `In ${groups} ${groups === 1 ? 'group' : 'groups'}` : null, personal ? '1 personal' : null]
    .filter(Boolean)
    .join(' · ');
}

/**
 * A People row's sub-line, most important first: overdue (shown in the
 * attention colour), due date, several places, the oldest open entry.
 */
export function personSubline(p: KhataPerson, today: string): { text: string; overdue: boolean } | null {
  const late = overdueDays(p, today);
  if (late > 0) return { text: `${late} ${late === 1 ? 'day' : 'days'} overdue`, overdue: true };
  if (p.due_on && p.net_paise !== 0) return { text: `Due ${shortDay(p.due_on)}`, overdue: false };
  const places = placesLine(p);
  if (places) return { text: places, overdue: false };
  if (p.since && p.net_paise !== 0) return { text: `Since ${dayMonth(p.since)}`, overdue: false };
  return null;
}

/** Overdue first, then the largest amount, then by name. */
export function sortPeople(list: KhataPerson[], today: string): KhataPerson[] {
  return [...list].sort(
    (a, b) =>
      Number(overdueDays(b, today) > 0) - Number(overdueDays(a, today) > 0) ||
      Math.abs(b.net_paise) - Math.abs(a.net_paise) ||
      a.name.localeCompare(b.name),
  );
}

/** "₹2,000 due Mon 1 Dec", or "₹2,000 was due 1 Dec, 3 days ago". */
export function dueLine(p: KhataPerson, today: string, fmt: Fmt): string | null {
  if (!p.due_on || p.net_paise === 0) return null;
  const side = p.net_paise > 0 ? 'lent' : 'borrowed';
  const amount = p.entries
    .filter((e) => e.direction === side && e.due_on === p.due_on)
    .reduce((s, e) => s + e.outstanding_paise, 0);
  const late = overdueDays(p, today);
  if (late === 0) return `${fmt(amount)} due ${shortDay(p.due_on)}`;
  return `${fmt(amount)} was due ${dayMonth(p.due_on)}, ${late} ${late === 1 ? 'day' : 'days'} ago`;
}

/** What a person's personal entries leave open on one side: what a payment can close. */
export function personalOpen(p: Pick<KhataPerson, 'entries'>, fromThem: boolean): number {
  const side = fromThem ? 'lent' : 'borrowed';
  return p.entries.filter((e) => e.direction === side).reduce((s, e) => s + e.outstanding_paise, 0);
}

/** The payment sheet's live line: "After this: Megha owes you ₹500" or "After this: all settled ✓". */
export function afterPaymentLine(name: string, open: number, paise: number, fromThem: boolean, fmt: Fmt): string {
  const left = open - paise;
  if (left === 0) return 'After this: all settled ✓';
  if (left > 0) return fromThem ? `After this: ${name} owes you ${fmt(left)}` : `After this: you owe ${name} ${fmt(left)}`;
  return fromThem ? `After this: you'll owe ${name} ${fmt(-left)}` : `After this: ${name} will owe you ${fmt(-left)}`;
}
