/**
 * The offline queue (spec section 7, Offline): Quick Add entries made without a
 * connection wait on the phone with a "Will sync" tag. Each keeps its unique
 * client key, so sending it again later can never create a second record. Pure:
 * no React or storage, so the rules are unit-tested.
 */
import type { EntryInput, LedgerTxn } from '../types.ts';

export type Queued = { input: EntryInput; queuedAt: string };

/** No reply at all (no internet, or the server didn't answer in time): worth queuing. */
export function isOffline(err: unknown): boolean {
  const e = err as { isAxiosError?: boolean; response?: unknown; code?: string } | null;
  return Boolean(e && e.isAxiosError && !e.response);
}

/** Only new expenses, income and transfers queue; repeats and future dates need the server. */
export function canQueue(input: EntryInput): boolean {
  return ['expense', 'income', 'transfer'].includes(input.type) && !input.repeat;
}

/** A queued entry as a row in Today's list and history, tagged "Will sync". */
export function pendingTxn(q: Queued): LedgerTxn & { pending: true } {
  const i = q.input;
  return {
    id: `pending:${i.client_key}`,
    client_key: i.client_key,
    type: i.type,
    amount_paise: i.amount_paise,
    account_id: i.account_id,
    to_account_id: i.to_account_id ?? null,
    category: i.category ?? null,
    description: i.description ?? null,
    note: i.note ?? null,
    reason: null,
    occurred_on: i.occurred_on,
    created_at: q.queuedAt,
    deleted: false,
    pending: true,
  };
}

/** Adds an entry once, by client key (a double tap queues one). */
export function enqueue(list: Queued[], input: EntryInput, now: string): Queued[] {
  return list.some((q) => q.input.client_key === input.client_key) ? list : [...list, { input, queuedAt: now }];
}

/** "You're offline · showing figures from 10:42 am". */
export function offlineLine(updatedAt: number | null, time: (ms: number) => string): string {
  return updatedAt ? `You're offline · showing figures from ${time(updatedAt)}` : "You're offline";
}
