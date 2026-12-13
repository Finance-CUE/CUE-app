/**
 * Khata S1: shared links. The words on the Share link sheet, the line a
 * reminder adds, what people said on a link, and where Confirm takes the user.
 * Pure: no React, so every word is unit-tested.
 */
import { dayMonth, daysTo, personalOpen } from './khata.ts';
import type { KhataPerson, LinkResponse, LinkTarget, ShareLink } from './types.ts';

type Fmt = (paise: number) => string;

/** Same rule as the server: name@bank. */
const UPI = /^[A-Za-z0-9._-]{2,256}@[A-Za-z]{2,64}$/;

export function validUpi(text: string): boolean {
  return UPI.test(text.trim());
}

/** The link that already works for this person or group, if any. */
export function linkFor(links: ShareLink[], target: LinkTarget): ShareLink | null {
  return (
    links.find((l) =>
      target.scope === 'person'
        ? l.scope === 'person' && (l.person ?? '').trim().toLowerCase() === target.person.trim().toLowerCase()
        : l.scope === 'group' && l.group_id === target.groupId,
    ) ?? null
  );
}

/** A reminder with the link on its own line, so WhatsApp shows it as a link. */
export function withLink(message: string, url: string | null): string {
  const text = message.trim();
  return url ? `${text}\n\nSee the details: ${url}` : text;
}

/** What Share link sends: a short line and the link. */
export function linkMessage(target: LinkTarget, groupName: string | null, url: string): string {
  if (target.scope === 'group') return `${groupName ?? 'Our group'} on CUE Khata: balances and who pays whom. ${url}`;
  return `Here's what's open between us on CUE Khata: ${url}`;
}

/** Who can see it, said plainly on the sheet. */
export function linkScopeLine(target: LinkTarget, groupName: string | null): string {
  return target.scope === 'group'
    ? `Anyone with the link can see ${groupName ?? 'this group'}: balances, Settle up and expenses. Nothing else.`
    : `Anyone with the link can see what's open between you and ${target.person}. Nothing else. It stops working once you're settled.`;
}

/** "Tia says “I've paid ₹2,000”", "Bakri: “I only had the starters”". */
export function responseTitle(r: LinkResponse, fmt: Fmt): string {
  const who = r.person ?? (r.scope === 'group' ? `Someone in ${r.group_name ?? 'the group'}` : 'Someone');
  if (r.kind === 'paid') return `${who} says “I've paid ${fmt(r.amount_paise ?? 0)}”`;
  if (r.kind === 'join') return `${r.note ?? 'Someone'} wants to join ${r.group_name ?? 'the group'} as ${r.person ?? 'a member'}`;
  if (r.kind === 'account') {
    return r.expense_id
      ? `${who} added ${r.note ?? 'an expense'}, ${fmt(r.amount_paise ?? 0)}, that you paid`
      : `${who} says you paid them ${fmt(r.amount_paise ?? 0)}`;
  }
  return `${who}: “${r.note ?? ''}”`;
}

/** "Goa trip · today", "From the link · 3 Dec". `today` is the phone's YYYY-MM-DD; `on` the day it came in. */
export function responseWhen(r: LinkResponse, on: string, today: string): string {
  const days = daysTo(on, today);
  const when = days <= 0 ? 'today' : days === 1 ? 'yesterday' : dayMonth(on);
  const place = r.scope === 'group' ? (r.group_name ?? 'Group') : 'From your link';
  return `${place} · ${when}`;
}

export type ConfirmPreset =
  | { kind: 'person'; person: string; fromThem: true; amountPaise: number }
  | { kind: 'group'; groupId: string; from?: string; to?: string; amountPaise: number };

/**
 * Where Confirm takes the user: the payment sheet, filled in. A person's
 * payment goes to what is open personally; if nothing is, to the group where
 * they owe the user most. A group link's payment is that Settle up row.
 */
export function confirmPreset(r: LinkResponse, people: KhataPerson[]): ConfirmPreset | null {
  const amountPaise = r.amount_paise ?? 0;
  if (r.kind !== 'paid' || amountPaise <= 0) return null;
  if (r.scope === 'group') {
    if (!r.group_id) return null;
    return { kind: 'group', groupId: r.group_id, from: r.from_member ?? undefined, to: r.to_member ?? undefined, amountPaise };
  }
  const name = r.person ?? '';
  const p = people.find((x) => x.key === name.trim().toLowerCase());
  if (!p) return null;
  if (personalOpen(p, true) > 0) return { kind: 'person', person: p.name, fromThem: true, amountPaise };
  const group = p.parts
    .filter((x) => x.place === 'group' && x.paise > 0 && x.group_id)
    .sort((a, b) => b.paise - a.paise)[0];
  return group?.group_id ? { kind: 'group', groupId: group.group_id, amountPaise } : null;
}
