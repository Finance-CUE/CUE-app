import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addDays, endOfMonth, monthGrid, monthTitle, shiftMonth } from './components/calendar.ts';
import { assignLine, equalShares } from './groups/model.ts';

const fmt = (p: number) => `₹${(p / 100).toLocaleString('en-IN')}`;

test('the spare paisa goes to the payer, as on the server', () => {
  assert.deepEqual(equalShares(1_000_00, ['a', 'b', 'c'], 'b'), { a: 33_333, b: 33_334, c: 33_333 });
  assert.deepEqual(equalShares(1_000_00, ['a', 'b', 'c'], 'z'), { a: 33_334, b: 33_333, c: 33_333 });
  assert.deepEqual(equalShares(1_000_00, ['a', 'b', 'c']), { a: 33_334, b: 33_333, c: 33_333 });
});

test('By amounts says what is left to assign', () => {
  assert.equal(assignLine(1_000_00, { a: 800_00 }, fmt), '₹200 left to assign');
  assert.equal(assignLine(1_000_00, { a: 1_050_00 }, fmt), '₹50 over the total');
  assert.equal(assignLine(1_000_00, { a: 500_00, b: 500_00 }, fmt), null);
});

test('calendar month grid starts on Monday and covers the month', () => {
  const dec = monthGrid(2026, 11); // December 2026 starts on a Tuesday
  assert.deepEqual(dec[0], [null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assert.equal(dec.flat().filter(Boolean).length, 31);
  assert.ok(dec.every((w) => w.length === 7));
  assert.equal(monthTitle(2026, 11), 'December 2026');
});

test('quick picks and month steps cross year ends', () => {
  assert.equal(addDays('2026-12-28', 7), '2027-01-04');
  assert.equal(endOfMonth('2028-02-10'), '2028-02-29');
  assert.deepEqual(shiftMonth(2026, 11, 1), { year: 2027, month: 0 });
  assert.deepEqual(shiftMonth(2026, 0, -1), { year: 2025, month: 11 });
});
