import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  afterPaymentLine,
  directionWord,
  dueLine,
  personalOpen,
  personSentence,
  personSubline,
  placesLine,
  shortDay,
  personBalances,
  sortPeople,
} from './khata.ts';
import type { KhataPerson } from './types.ts';

const e = (id: string, direction: 'lent' | 'borrowed', person: string, amount_paise: number) => ({
  id,
  direction,
  person,
  amount_paise,
  note: null,
  created_at: '2026-11-06T00:00:00Z',
});

test('net is lent minus borrowed, sorted by abs net then name', () => {
  const r = personBalances([e('1', 'lent', 'Asha', 500), e('2', 'borrowed', 'Ravi', 900), e('3', 'borrowed', 'Asha', 100)]);
  assert.deepEqual(r.map((p) => [p.person, p.net_paise]), [['Ravi', -900], ['Asha', 400]]);
  assert.equal(r[1].entries.length, 2);
});

test('same name in different case merges under a lowercase key', () => {
  const r = personBalances([e('1', 'lent', 'Asha', 500), e('2', 'lent', ' asha ', 200)]);
  assert.equal(r.length, 1);
  assert.equal(r[0].key, 'asha');
  assert.equal(r[0].net_paise, 700);
});

test('zero net is kept', () => {
  const r = personBalances([e('1', 'lent', 'Asha', 500), e('2', 'borrowed', 'Asha', 500)]);
  assert.equal(r[0].net_paise, 0);
});

// Khata K1 -------------------------------------------------------------------------------

const fmt = (p: number) => `₹${(p / 100).toLocaleString('en-IN')}`;
const TODAY = '2026-12-04';
const person = (over: Partial<KhataPerson>): KhataPerson => ({
  key: 'megha',
  name: 'Megha',
  net_paise: 150000,
  parts: [{ place: 'personal', paise: 150000 }],
  entries: [],
  due_on: null,
  since: null,
  ...over,
});

test('direction is in words, never by colour alone', () => {
  assert.equal(personSentence('Megha', 150000, fmt), 'Megha owes you ₹1,500');
  assert.equal(personSentence('Megha', -50000, fmt), 'You owe Megha ₹500');
  assert.equal(personSentence('Megha', 0, fmt), 'You and Megha are settled');
  assert.deepEqual([directionWord(1), directionWord(-1), directionWord(0)], ['owes you', 'you owe', 'settled']);
});

test('dates read Mon 1 Dec', () => {
  assert.equal(shortDay('2026-12-01'), 'Tue 1 Dec');
  assert.equal(shortDay('2026-11-30'), 'Mon 30 Nov');
});

test('sub-line order: overdue, due, places, since', () => {
  const entries = [{ id: 'e', direction: 'lent' as const, amount_paise: 200000, outstanding_paise: 200000, occurred_on: '2026-11-26', due_on: '2026-12-01' }];
  assert.deepEqual(personSubline(person({ due_on: '2026-12-01', entries }), TODAY), { text: '3 days overdue', overdue: true });
  assert.deepEqual(personSubline(person({ due_on: '2026-12-07' }), TODAY), { text: 'Due Mon 7 Dec', overdue: false });
  const two = person({ parts: [{ place: 'personal', paise: 200000 }, { place: 'group', group_id: 'g', paise: -50000 }], since: '2026-11-26' });
  assert.equal(placesLine(two), 'In 1 group · 1 personal');
  assert.deepEqual(personSubline(two, TODAY), { text: 'In 1 group · 1 personal', overdue: false });
  assert.deepEqual(personSubline(person({ since: '2026-11-26' }), TODAY), { text: 'Since 26 Nov', overdue: false });
  assert.equal(personSubline(person({ net_paise: 0, since: '2026-11-26' }), TODAY), null);
});

test('overdue people first, then largest amount', () => {
  const a = person({ key: 'a', name: 'A', net_paise: 900000 });
  const b = person({ key: 'b', name: 'B', net_paise: 100000, due_on: '2026-12-01' });
  const c = person({ key: 'c', name: 'C', net_paise: -950000 });
  assert.deepEqual(sortPeople([a, b, c], TODAY).map((p) => p.name), ['B', 'C', 'A']);
});

test('due line names the amount due and how late it is', () => {
  const entries = [
    { id: '1', direction: 'lent' as const, amount_paise: 200000, outstanding_paise: 200000, occurred_on: '2026-11-26', due_on: '2026-12-01' },
    { id: '2', direction: 'lent' as const, amount_paise: 50000, outstanding_paise: 50000, occurred_on: '2026-11-27' },
  ];
  assert.equal(dueLine(person({ due_on: '2026-12-01', entries }), TODAY, fmt), '₹2,000 was due 1 Dec, 3 days ago');
  assert.equal(dueLine(person({ due_on: '2026-12-01', entries }), '2026-11-30', fmt), '₹2,000 due Tue 1 Dec');
  assert.equal(personalOpen({ entries }, true), 250000);
  assert.equal(personalOpen({ entries }, false), 0);
});

test('payment live line, including paying more than is owed', () => {
  assert.equal(afterPaymentLine('Megha', 150000, 100000, true, fmt), 'After this: Megha owes you ₹500');
  assert.equal(afterPaymentLine('Megha', 150000, 150000, true, fmt), 'After this: all settled ✓');
  assert.equal(afterPaymentLine('Megha', 150000, 200000, true, fmt), "After this: you'll owe Megha ₹500");
  assert.equal(afterPaymentLine('Yh', 89600, 50000, false, fmt), 'After this: you owe Yh ₹396');
});
