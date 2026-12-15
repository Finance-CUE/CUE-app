import assert from 'node:assert/strict';
import { test } from 'node:test';

import { historyRow, splitErrors, splitLine, splitShares, stepShare, weightedShares } from './splits.ts';
import { collapseGroupRows, isEditable, rowFor } from './transactions/model.ts';
import type { HistoryItem, LedgerTxn } from './types.ts';

const fmt = (p: number) => `₹${(p / 100).toLocaleString('en-IN')}`;

test('equal split: the spare paisa goes to whoever paid, as on the server', () => {
  assert.deepEqual(splitShares(1_001, 'equal', true, null, 1, 1), { mine: 501, theirs: 500 });
  assert.deepEqual(splitShares(1_001, 'equal', false, null, 1, 1), { mine: 500, theirs: 501 });
});

test('their share and shares methods', () => {
  assert.deepEqual(splitShares(1_500_00, 'theirs', true, 400_00, 1, 1), { mine: 1_100_00, theirs: 400_00 });
  assert.deepEqual(splitShares(900_00, 'shares', true, null, 1, 2), { mine: 300_00, theirs: 600_00 });
  assert.deepEqual(splitShares(1_000, 'shares', false, null, 1, 2), { mine: 333, theirs: 667 });
});

test('a split that leaves nothing owed is refused with a reason', () => {
  assert.deepEqual(splitShares(1_000, 'theirs', true, 0, 1, 1), { error: "Their share is ₹0, so there's nothing to split." });
  assert.deepEqual(splitShares(1_000, 'theirs', false, 1_000, 1, 1), { error: "Your share is ₹0, so you don't owe anything." });
  assert.deepEqual(splitShares(1_000, 'theirs', true, 1_001, 1, 1), { error: "Their share can't be more than the total." });
  assert.deepEqual(splitShares(1_000, 'theirs', true, null, 1, 1), { error: 'Enter their share.' });
});

test('the live line says what moves (spec tests 6 and 7)', () => {
  assert.equal(
    splitLine({ mine: 750_00, theirs: 750_00 }, true, 'Megha', 'Bank', fmt),
    'Bank ↓ ₹1,500 · Your spending ₹750 · Megha owes you ₹750',
  );
  assert.equal(
    splitLine({ mine: 600_00, theirs: 600_00 }, false, 'Megha', 'Bank', fmt),
    'No account changes · Your spending ₹600 · You owe Megha ₹600',
  );
  assert.equal(splitLine({ mine: 0, theirs: 500_00 }, true, ' ', null, fmt), 'Your account ↓ ₹500 · None of it is your spending · They owe you ₹500');
  assert.equal(splitLine({ mine: 600_00, theirs: 600_00 }, false, '', null, fmt), 'No account changes · Your spending ₹600 · You owe them ₹600');
});

test('split checks: person, account when I paid, no future date', () => {
  const today = '2026-11-16';
  assert.deepEqual(splitErrors({ person: 'Megha', paidByMe: true, accountId: 'a', date: today }, today), {});
  assert.deepEqual(splitErrors({ person: 'Megha', paidByMe: false, accountId: null, date: today }, today), {});
  const e = splitErrors({ person: ' you ', paidByMe: true, accountId: null, date: '2026-11-17' }, today);
  assert.deepEqual(Object.keys(e).sort(), ['account', 'date', 'person']);
});

test('group by shares matches the server', () => {
  assert.deepEqual(weightedShares(1_000, { a: 1, b: 2 }, 'a'), { a: 334, b: 666 });
  assert.deepEqual(weightedShares(3_000_00, { a: 1, b: 2, c: 3 }, 'z'), { a: 500_00, b: 1_000_00, c: 1_500_00 });
  assert.deepEqual(weightedShares(100, { a: 1, b: 1, c: 1 }, 'z'), { a: 34, b: 33, c: 33 });
  assert.equal(stepShare(1, -1), 1);
  assert.equal(stepShare(99, 1), 99);
  assert.equal(stepShare(2, 1), 3);
});

const base = (over: Partial<LedgerTxn>): LedgerTxn => ({
  id: Math.random().toString(36),
  client_key: 'k',
  type: 'expense',
  amount_paise: 0,
  account_id: null,
  to_account_id: null,
  category: 'food_delivery',
  description: null,
  note: null,
  reason: null,
  occurred_on: '2026-11-16',
  created_at: '2026-11-16T10:00:00Z',
  deleted: false,
  ...over,
});

test('a split shows as one row in lists, with the person and my share', () => {
  const rows = [
    base({ type: 'expense', amount_paise: 750_00, account_id: 'bank', description: 'Dinner', split_id: 's1' }),
    base({ type: 'lend', amount_paise: 750_00, account_id: 'bank', description: 'Megha', split_id: 's1', category: null }),
    base({ type: 'expense', amount_paise: 600_00, description: 'Cab', split_id: 's2' }),
    base({ type: 'borrow', amount_paise: 600_00, description: 'Megha', split_id: 's2', category: null }),
  ];
  const one = collapseGroupRows(rows);
  assert.equal(one.length, 2);
  const accounts = new Map([['bank', { id: 'bank', name: 'Bank' } as never]]);
  const paid = rowFor(one[0], accounts, fmt);
  assert.equal(paid.title, 'Dinner');
  assert.equal(paid.subtitle, 'Split with Megha · Your share ₹750 · Bank');
  assert.equal(paid.amount, '− ₹1,500 paid');
  const theirs = rowFor(one[1], accounts, fmt);
  assert.equal(theirs.subtitle, 'Split with Megha · Your share ₹600 · Megha paid');
  assert.equal(theirs.amount, '− ₹600');
  // Day totals count the expense row: my share, once.
  assert.deepEqual(one.map((t) => [t.type, t.amount_paise]), [['expense', 750_00], ['expense', 600_00]]);
  assert.equal(isEditable(one[0]), false); // changed in the split editor
});

test('person history rows: running balance on personal rows only', () => {
  const lend: HistoryItem = { kind: 'lend', occurred_on: '2026-11-10', amount_paise: 2_000_00, delta_paise: 2_000_00, balance_paise: 2_000_00, account_name: 'Bank' };
  assert.deepEqual(historyRow(lend, 'Megha', fmt), { title: 'You lent Megha', detail: 'Bank · Balance: owes you ₹2,000', amount: '+ ₹2,000', tone: 'ink' });
  const paid: HistoryItem = { kind: 'paid_you', occurred_on: '2026-11-16', amount_paise: 2_000_00, delta_paise: -2_000_00, balance_paise: 0 };
  assert.equal(historyRow(paid, 'Megha', fmt).detail, 'Balance: settled');
  const split: HistoryItem = {
    kind: 'split', occurred_on: '2026-11-16', amount_paise: 1_200_00, delta_paise: -600_00, balance_paise: -600_00,
    description: 'Cab', paid_by_me: false, my_share_paise: 600_00, their_share_paise: 600_00, split_id: 's',
  };
  assert.deepEqual(historyRow(split, 'Megha', fmt), {
    title: 'Cab', detail: 'Split · Megha paid ₹1,200, your share ₹600 · Balance: you owe ₹600', amount: '− ₹600', tone: 'ink',
  });
  const group: HistoryItem = {
    kind: 'group_expense', occurred_on: '2026-11-16', amount_paise: 3_000_00, description: 'Villa', paid_by_me: false,
    my_share_paise: 1_000_00, their_share_paise: 1_000_00, group_name: 'Goa trip',
  };
  assert.deepEqual(historyRow(group, 'Megha', fmt), { title: 'Villa', detail: 'Goa trip · Megha paid ₹3,000, your share ₹1,000', amount: '₹3,000', tone: 'soft' });
});
