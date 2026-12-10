/**
 * Khata K2: splitting a bill with one person, splitting a group bill by shares,
 * and the words on a person's history. Pure: no React, so every sum and label
 * is unit-tested. The sums match the server's (splits.py, groups.py) to the paisa.
 */
import { dayMonth } from './khata.ts';
import type { HistoryItem, SplitMethod } from './types.ts';

type Fmt = (paise: number) => string;

export type SplitShares = { mine: number; theirs: number };

/**
 * My share and theirs, adding up to the amount. A spare paisa goes to whoever
 * paid, so the other person never owes a fraction more. Errors are the words
 * shown under the field.
 */
export function splitShares(
  amount: number,
  method: SplitMethod,
  paidByMe: boolean,
  theirShare: number | null,
  myWeight: number,
  theirWeight: number,
): SplitShares | { error: string } {
  if (!amount || amount <= 0) return { error: 'Enter an amount above ₹0.' };
  let mine: number;
  let theirs: number;
  if (method === 'theirs') {
    if (theirShare === null) return { error: 'Enter their share.' };
    if (theirShare > amount) return { error: "Their share can't be more than the total." };
    theirs = theirShare;
    mine = amount - theirs;
  } else {
    const [a, b] = method === 'equal' ? [1, 1] : [myWeight, theirWeight];
    if (a < 1 || b < 1) return { error: 'Give both of you a share.' };
    mine = Math.floor((amount * a) / (a + b));
    theirs = Math.floor((amount * b) / (a + b));
    const spare = amount - mine - theirs;
    if (paidByMe) mine += spare;
    else theirs += spare;
  }
  if (paidByMe && theirs <= 0) return { error: "Their share is ₹0, so there's nothing to split." };
  if (!paidByMe && mine <= 0) return { error: "Your share is ₹0, so you don't owe anything." };
  return { mine, theirs };
}

/**
 * The live line under the split (spec flow C):
 * "Bank ↓ ₹1,500 · Your spending ₹750 · Megha owes you ₹750", or
 * "No account changes · Your spending ₹600 · You owe Megha ₹600".
 */
export function splitLine(
  s: SplitShares,
  paidByMe: boolean,
  person: string,
  accountName: string | null,
  fmt: Fmt,
): string {
  const who = person.trim();
  const parts = [
    paidByMe ? `${accountName ?? 'Your account'} ↓ ${fmt(s.mine + s.theirs)}` : 'No account changes',
    s.mine > 0 ? `Your spending ${fmt(s.mine)}` : 'None of it is your spending',
    paidByMe ? `${who ? `${who} owes` : 'They owe'} you ${fmt(s.theirs)}` : `You owe ${who || 'them'} ${fmt(s.mine)}`,
  ];
  return parts.join(' · ');
}

/** "Split with Megha" errors before Save, under each field. */
export function splitErrors(f: { person: string; paidByMe: boolean; accountId: string | null; date: string | null }, today: string) {
  const e: Partial<Record<'person' | 'account' | 'date', string>> = {};
  const name = f.person.trim().toLowerCase();
  if (!name) e.person = 'Who are you splitting with?';
  else if (name === 'you' || name === 'me') e.person = "Enter the other person's name.";
  if (f.paidByMe && !f.accountId) e.account = 'Choose the account you paid from.';
  if (!f.date) e.date = 'Enter the date as DD/MM/YYYY.';
  else if (f.date > today) e.date = "A split can't be in the future.";
  return e;
}

/**
 * Group "By shares", as the server splits it: amount × weight ÷ total weight;
 * spare paise go to the payer when they share it, else one each to the first.
 */
export function weightedShares(amount: number, weights: Record<string, number>, payer?: string | null): Record<string, number> {
  const live = Object.entries(weights).filter(([, w]) => w > 0);
  const total = live.reduce((s, [, w]) => s + w, 0);
  if (total === 0) return {};
  const out: Record<string, number> = Object.fromEntries(live.map(([m, w]) => [m, Math.floor((amount * w) / total)]));
  let spare = amount - Object.values(out).reduce((s, v) => s + v, 0);
  if (payer && payer in out) out[payer] += spare;
  else for (const [m] of live) if (spare-- > 0) out[m] += 1;
  return out;
}

/** "1 share", "2 shares". */
export const sharesWord = (n: number) => `${n} ${n === 1 ? 'share' : 'shares'}`;

/** A step of 1 to 99 shares. */
export const stepShare = (n: number, by: number) => Math.min(99, Math.max(1, n + by));

export type HistoryRow = { title: string; detail: string; amount: string; tone: 'positive' | 'ink' | 'soft' };

/**
 * One row of a person's history. Personal rows end with the running personal
 * balance ("Balance: owes you ₹2,750"); group rows don't carry one.
 */
export function historyRow(h: HistoryItem, name: string, fmt: Fmt): HistoryRow {
  const balance =
    h.balance_paise == null
      ? null
      : h.balance_paise > 0
        ? `owes you ${fmt(h.balance_paise)}`
        : h.balance_paise < 0
          ? `you owe ${fmt(-h.balance_paise)}`
          : 'settled';
  const tail = (...bits: (string | null | undefined)[]) => [...bits, balance ? `Balance: ${balance}` : null].filter(Boolean).join(' · ');
  const delta = h.delta_paise ?? 0;
  const signed = (p: number) => `${p > 0 ? '+' : '−'} ${fmt(Math.abs(p))}`;
  switch (h.kind) {
    case 'lend':
      return { title: `You lent ${name}`, detail: tail(h.description && h.description !== name ? h.description : null, h.account_name), amount: signed(delta), tone: 'ink' };
    case 'borrow':
      return { title: `You borrowed from ${name}`, detail: tail(h.description && h.description !== name ? h.description : null, h.account_name), amount: signed(delta), tone: 'ink' };
    case 'paid_you':
      return { title: `${name} paid you`, detail: tail(h.account_name), amount: signed(delta), tone: 'positive' };
    case 'you_paid':
      return { title: `You paid ${name}`, detail: tail(h.account_name), amount: signed(delta), tone: 'ink' };
    case 'split': {
      const total = fmt(h.amount_paise);
      const how = h.paid_by_me ? `You paid ${total}` : `${name} paid ${total}`;
      const share = h.paid_by_me ? `their share ${fmt(h.their_share_paise ?? 0)}` : `your share ${fmt(h.my_share_paise ?? 0)}`;
      return { title: h.description ?? 'Split', detail: tail(`Split · ${how}, ${share}`), amount: signed(delta), tone: 'ink' };
    }
    case 'group_expense': {
      const how = h.paid_by_me
        ? `You paid ${fmt(h.amount_paise)}, ${name}'s share ${fmt(h.their_share_paise ?? 0)}`
        : `${name} paid ${fmt(h.amount_paise)}, your share ${fmt(h.my_share_paise ?? 0)}`;
      return { title: h.description ?? 'Group expense', detail: [h.group_name, how].filter(Boolean).join(' · '), amount: fmt(h.amount_paise), tone: 'soft' };
    }
    case 'group_settlement':
      return {
        title: h.paid_by_me ? `You paid ${name}` : `${name} paid you`,
        detail: [h.group_name, h.account_name].filter(Boolean).join(' · '),
        amount: fmt(h.amount_paise),
        tone: h.paid_by_me ? 'ink' : 'positive',
      };
    case 'reminded': {
      const tone = h.tone ? `${h.tone[0].toUpperCase()}${h.tone.slice(1)} message` : null;
      const via = h.channel === 'sms' ? 'SMS' : h.channel === 'whatsapp' ? 'WhatsApp' : null;
      return { title: `Reminded on ${dayMonth(h.occurred_on)}`, detail: [tone, via].filter(Boolean).join(' · '), amount: '', tone: 'soft' };
    }
  }
}
