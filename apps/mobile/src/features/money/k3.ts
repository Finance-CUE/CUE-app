/**
 * Khata K3: reminder messages, the group share summary, the Activity tab's words,
 * "Reminded 2 days ago" and the same-name prompt. Pure: no React, so every word
 * is unit-tested.
 */
import { dayMonth, daysTo } from './khata.ts';
import type { GroupActivity, ReminderTone } from './types.ts';

type Fmt = (paise: number) => string;

export const TONES: { value: ReminderTone; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'clear', label: 'Clear' },
  { value: 'group', label: 'Group' },
];

export type ReminderFacts = {
  name: string;
  paise: number;
  /** When the oldest open money started (YYYY-MM-DD). */
  since?: string | null;
  due?: string | null;
  /** The group tone: which group, and what this person pays me there. */
  group?: { name: string; paise: number } | null;
};

/**
 * The editable reminder text, in the user's own voice (Khata spec K3):
 *   Light  "Hey Tia! Just a small reminder about the ₹2,000 from 26 Nov. No rush 😊"
 *   Clear  "Hi Tia, the ₹2,000 from 26 Nov was due on 1 Dec. Could you send it this week?"
 *   Group  "Goa trip: to settle up, Tia pays me ₹1,000."
 */
export function reminderMessage(tone: ReminderTone, f: ReminderFacts, today: string, fmt: Fmt): string {
  const money = fmt(f.paise);
  const from = f.since ? ` from ${dayMonth(f.since)}` : '';
  if (tone === 'group' && f.group) return `${f.group.name}: to settle up, ${f.name} pays me ${fmt(f.group.paise)}.`;
  if (tone === 'clear') {
    const when = f.due
      ? daysTo(today, f.due) > 0
        ? ` is due on ${dayMonth(f.due)}`
        : ` was due on ${dayMonth(f.due)}`
      : ' is still open';
    return `Hi ${f.name}, the ${money}${from}${when}. Could you send it this week?`;
  }
  return `Hey ${f.name}! Just a small reminder about the ${money}${from}. No rush 😊`;
}

/** The tones this person can be reminded in: Group only when some of it is in a group. */
export function tonesFor(hasGroup: boolean) {
  return hasGroup ? TONES : TONES.filter((t) => t.value !== 'group');
}

/** WhatsApp opens its chat picker with the text filled in; SMS opens a new message. */
export function shareLinks(text: string) {
  const q = encodeURIComponent(text);
  return { whatsapp: `whatsapp://send?text=${q}`, whatsappWeb: `https://wa.me/?text=${q}`, sms: `sms:?body=${q}` };
}

/** "Reminded today", "Reminded yesterday", "Reminded 2 days ago". `on` is the local date it was sent. */
export function remindedLabel(on: string | null | undefined, today: string): string | null {
  if (!on) return null;
  const days = Math.max(0, daysTo(on, today));
  return days === 0 ? 'Reminded today' : days === 1 ? 'Reminded yesterday' : `Reminded ${days} days ago`;
}

/** An instant as the phone's local YYYY-MM-DD. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Group share summary ----------------------------------------------------------------

type Member = { id: string; name: string; is_me: boolean };
type Step = { from_member: string; to_member: string; amount_paise: number };

/**
 * Share summary for WhatsApp: total spent, each person's share and the
 * Settle up payments, in the user's voice ("Bakri pays me ₹1,000").
 */
export function groupSummary(
  group: string,
  members: Member[],
  expenses: { amount_paise: number; shares: Record<string, number> }[],
  steps: Step[],
  fmt: Fmt,
): string {
  const total = expenses.reduce((s, e) => s + e.amount_paise, 0);
  const share: Record<string, number> = {};
  for (const e of expenses) for (const [id, p] of Object.entries(e.shares)) share[id] = (share[id] ?? 0) + p;
  const who = (id: string, subject: boolean) => {
    const m = members.find((x) => x.id === id);
    return m?.is_me ? (subject ? 'I' : 'me') : (m?.name ?? 'Someone');
  };
  const shares = members
    .filter((m) => (share[m.id] ?? 0) > 0)
    .map((m) => `${m.is_me ? 'Me' : m.name} ${fmt(share[m.id])}`);
  const lines = [`${group}`, `Total spent: ${fmt(total)}`];
  if (shares.length) lines.push(`Shares: ${shares.join(' · ')}`);
  if (steps.length) {
    lines.push('To settle up:');
    for (const s of steps) {
      const from = who(s.from_member, true);
      lines.push(`${from} ${from === 'I' ? 'pay' : 'pays'} ${who(s.to_member, false)} ${fmt(s.amount_paise)}`);
    }
  } else {
    lines.push('Everyone is settled up.');
  }
  return lines.join('\n');
}

// Activity tab ----------------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "27 Nov, 3:40 pm", in the phone's time. */
export function activityWhen(d: Date): string {
  const h = d.getHours();
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${h % 12 || 12}:${mm} ${h < 12 ? 'am' : 'pm'}`;
}

const VERB = { added: 'added', edited: 'edited', deleted: 'deleted', restored: 'brought back' } as const;

/**
 * "You edited Dinner: ₹2,800 → ₹3,000", "Megha added a payment: Megha paid you ₹500".
 * Whoever did it: `by_member` when someone in the group changed it on the web
 * (Khata S2), else the group's creator, named `creator` ("You" in their own app).
 */
export function activityText(a: GroupActivity, members: Member[], fmt: Fmt, creator = 'You'): string {
  const verb = VERB[a.action];
  const name = (id: string | null | undefined, subject: boolean) => {
    const m = members.find((x) => x.id === id);
    return m?.is_me ? (subject ? 'You' : 'you') : (m?.name ?? 'Someone');
  };
  const who = a.by_member ? name(a.by_member, true) : creator;
  if (a.subject === 'settlement') {
    const what = a.from_member ? `${name(a.from_member, true)} paid ${name(a.to_member, false)} ${fmt(a.amount_paise ?? 0)}` : fmt(a.amount_paise ?? 0);
    return `${who} ${verb} a payment: ${what}`;
  }
  const title = a.description ?? 'an expense';
  if (a.action === 'edited') {
    const moved = a.before_amount_paise != null && a.amount_paise != null && a.before_amount_paise !== a.amount_paise;
    const renamed = a.before_description && a.before_description !== a.description ? ` (was ${a.before_description})` : '';
    return `${who} edited ${title}${moved ? `: ${fmt(a.before_amount_paise!)} → ${fmt(a.amount_paise!)}` : ''}${renamed}`;
  }
  return `${who} ${verb} ${title}${a.amount_paise != null ? `: ${fmt(a.amount_paise)}` : ''}`;
}

// Same-name prompt ------------------------------------------------------------------

const key = (s: string) => s.trim().toLowerCase();
const first = (s: string) => key(s).split(/\s+/)[0] ?? '';

/**
 * People already in Khata who might be the one being typed (Khata K3, in place
 * of merging): "Megha" could be Megha, Megha Jaiswal or Megha Sinha.
 * Null when there is nothing to ask: no one shares the first name, or a full
 * name was typed exactly. `canBeNew` is false when the typed name already exists,
 * since a new "Megha" would be the same person.
 */
export function nameChoices(typed: string, known: string[]): { choices: string[]; canBeNew: boolean } | null {
  const t = key(typed);
  if (t.length < 2) return null;
  const exact = known.find((k) => key(k) === t) ?? null;
  if (exact && t.split(/\s+/).length > 1) return null;
  const alike = known.filter((k) => key(k) !== t && first(k) === first(t));
  if (!alike.length) return null;
  const choices = [...(exact ? [exact] : []), ...alike].slice(0, 5);
  return { choices, canBeNew: !exact };
}

/** Save waits until the user has said who this is, when there is a choice to make. */
export function needsNameChoice(typed: string, known: string[], confirmed: string | null | undefined): boolean {
  return nameChoices(typed, known) !== null && key(confirmed ?? '') !== key(typed);
}
