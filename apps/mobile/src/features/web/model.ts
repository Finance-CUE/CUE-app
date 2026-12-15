/**
 * Khata S2, Khata on the web: labels and checks for the web pages. Pure, so
 * every line is unit-tested. The group lines reuse the app's (groups/model) by
 * treating "you" as the member this login holds.
 */
import { exactLeft, validateExpense, type ExpenseErrors } from '../money/groups/model.ts';
import type { GroupMember } from '../money/types.ts';
import type { JoinInfo, SharedDetail, SharedExpense, SharedMember } from './types.ts';

type Fmt = (paise: number) => string;

/** Where to go after signing in: only a page of Khata on the web, never another site. */
export function safeNext(next: string | string[] | undefined | null): string {
  const n = Array.isArray(next) ? next[0] : next;
  if (!n || !n.startsWith('/w') || n.startsWith('//') || n.includes('\\') || /[\s:]/.test(n)) return '/w';
  return n;
}

/** The web's members in the app's shape: "you" is the name this login holds. */
export function asMembers(members: SharedMember[]): GroupMember[] {
  return members.map((m) => ({ id: m.id, name: m.name, is_me: m.is_you, removed: m.removed, balance_paise: m.balance_paise }));
}

/** "Added by you", "Added by Mms", "Added by Tejal" (the creator added it in the app). */
export function addedBy(e: Pick<SharedExpense, 'recorded_by'>, members: SharedMember[]): string {
  const m = members.find((x) => x.id === e.recorded_by) ?? members.find((x) => x.is_owner);
  if (!m) return '';
  return m.is_you ? 'Added by you' : `Added by ${m.name}`;
}

/** People you can record a payment with: everyone else still in the group. */
export function paymentPeople(members: SharedMember[]): SharedMember[] {
  return members.filter((m) => !m.is_you && !m.removed);
}

/** What happened after "Record payment". A payment to the creator waits for their Confirm. */
export function paymentResult(status: 'saved' | 'waiting', ownerName: string): string {
  return status === 'waiting' ? `Sent to ${ownerName}. It counts once they confirm it.` : 'Payment saved';
}

export type WebExpenseForm = {
  description: string;
  amountPaise: number | null;
  paidBy: string | null;
  split: 'equal' | 'exact';
  participants: string[];
  shares: Record<string, number>;
  date: string | null;
};

/** The app's checks, minus the account: on the web nobody picks an account. */
export function validateWebExpense(f: WebExpenseForm, today: string, fmt: Fmt): ExpenseErrors {
  return validateExpense({ ...f, meId: null, accountId: null }, today, fmt);
}

/** "₹200 left" style hint for exact amounts, null once they add up. */
export function exactHint(amount: number | null, shares: Record<string, number>, fmt: Fmt): string | null {
  if (!amount) return null;
  const left = exactLeft(amount, shares);
  if (left === 0) return null;
  return left > 0 ? `${fmt(left)} left to assign` : `${fmt(-left)} over the total`;
}

/**
 * An expense opened for editing. A split by shares (made in the app) comes in
 * as exact amounts: the web has Equally and By amounts only.
 */
export function formFrom(e: SharedExpense): WebExpenseForm {
  const people = Object.keys(e.shares).filter((id) => (e.shares[id] ?? 0) > 0);
  const equal = e.split === 'equal';
  return {
    description: e.description,
    amountPaise: e.amount_paise,
    paidBy: e.paid_by,
    split: equal ? 'equal' : 'exact',
    participants: equal ? people : [],
    shares: equal ? {} : { ...e.shares },
    date: e.occurred_on.slice(0, 10),
  };
}

/** The join page's line under the group name. */
export function joinLine(info: Pick<JoinInfo, 'owner_name' | 'status'>): string {
  if (info.status === 'member') return "You're in this group.";
  if (info.status === 'waiting') return `You asked to join. ${info.owner_name} sees it in the CUE app and approves it there.`;
  return `${info.owner_name} shared this group. Pick your name to see it and add expenses.`;
}

/** Names nobody holds yet, for the join page. */
export function freeNames(info: Pick<JoinInfo, 'members'>): JoinInfo['members'] {
  return info.members.filter((m) => !m.taken);
}

/** You, as a member of this group. */
export function meIn(d: Pick<SharedDetail, 'members'>): SharedMember | undefined {
  return d.members.find((m) => m.is_you);
}
