import assert from 'node:assert/strict';
import { test } from 'node:test';

import { canQueue, enqueue, isOffline, offlineLine, pendingTxn } from './offline/model.ts';
import { readAmount, readDate, readMerchant, readReceipt } from './receipts/model.ts';
import type { EntryInput } from './types.ts';

const TODAY = '2026-11-28';

test('a typical restaurant bill', () => {
  const lines = [
    'TAX INVOICE',
    'Chaayos Cafe',
    'Koramangala, Bengaluru',
    'GSTIN 29ABCDE1234F1Z5',
    'Date: 27/11/2026  Time 19:42',
    'Masala Chai x2      240.00',
    'Bun Maska           120.00',
    'Sub Total           360.00',
    'CGST 2.5%             9.00',
    'SGST 2.5%             9.00',
    'Grand Total   ₹ 378.00',
  ];
  assert.deepEqual(readReceipt(lines, TODAY), { amountPaise: 378_00, merchant: 'Chaayos Cafe', date: '2026-11-27' });
});

test('amounts: the total line wins; otherwise the largest money-looking number', () => {
  assert.equal(readAmount(['Item 1,250.50', 'Total Amount Rs. 1,250.50']), 1_250_50);
  assert.equal(readAmount(['Subtotal 900.00', 'Discount 100.00', 'Amount payable 800.00']), 800_00);
  assert.equal(readAmount(['Milk 56.00', 'Bread 45.00']), 56_00);
  assert.equal(readAmount(['Thank you']), null);
});

test('shop and date reading', () => {
  assert.equal(readMerchant(['Receipt', 'DMART  AVENUE', 'Bill No 12345']), 'Dmart Avenue');
  assert.equal(readMerchant(['GSTIN 29ABC', '9876543210']), null);
  assert.equal(readDate(['12 Nov 2026'], TODAY), '2026-11-12');
  assert.equal(readDate(['Nov 3, 2026'], TODAY), '2026-11-03');
  assert.equal(readDate(['2026-11-20 10:30'], TODAY), '2026-11-20');
  assert.equal(readDate(['01-12-2026'], TODAY), null); // after today
  assert.equal(readDate(['31/02/2026'], TODAY), null); // not a real date
});

const input: EntryInput = { client_key: 'k1', type: 'expense', amount_paise: 250_00, account_id: 'a', category: 'food_delivery', description: 'Lunch', occurred_on: TODAY };

test('the offline queue: what queues, and once only', () => {
  assert.equal(isOffline({ isAxiosError: true, response: undefined }), true);
  assert.equal(isOffline({ isAxiosError: true, response: { status: 422 } }), false);
  assert.equal(isOffline(new Error('x')), false);
  assert.equal(canQueue(input), true);
  assert.equal(canQueue({ ...input, repeat: { frequency: 'monthly', next_on: '2026-12-28' } }), false);
  const once = enqueue([], input, '2026-11-28T10:00:00Z');
  assert.equal(enqueue(once, input, '2026-11-28T10:01:00Z').length, 1); // same client key
  const row = pendingTxn(once[0]);
  assert.deepEqual([row.id, row.pending, row.amount_paise, row.occurred_on], ['pending:k1', true, 250_00, TODAY]);
  assert.equal(offlineLine(Date.UTC(2026, 10, 28, 5, 12), () => '10:42 am'), "You're offline · showing figures from 10:42 am");
  assert.equal(offlineLine(null, () => ''), "You're offline");
});
