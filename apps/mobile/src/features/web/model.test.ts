import assert from 'node:assert/strict';
import test from 'node:test';

import { memberLine, stepLine } from '../money/groups/model.ts';
import { activityText } from '../money/k3.ts';
import { responseTitle } from '../money/s1.ts';
import type { GroupActivity, LinkResponse } from '../money/types.ts';
import {
  addedBy,
  asMembers,
  exactHint,
  formFrom,
  freeNames,
  joinLine,
  paymentPeople,
  paymentResult,
  safeNext,
  validateWebExpense,
} from './model.ts';
import type { SharedExpense, SharedMember } from './types.ts';

const fmt = (p: number) => `₹${p / 100}`;

const members: SharedMember[] = [
  { id: 'o', name: 'Tejal', is_owner: true, is_you: false, linked: false, removed: false, balance_paise: 600_00 },
  { id: 'm', name: 'Mms', is_owner: false, is_you: true, linked: true, removed: false, balance_paise: -300_00 },
  { id: 'b', name: 'Bakri', is_owner: false, is_you: false, linked: false, removed: false, balance_paise: -300_00 },
  { id: 'x', name: 'Old', is_owner: false, is_you: false, linked: false, removed: true, balance_paise: 0 },
];

test('after sign-in, only pages of Khata on the web', () => {
  assert.equal(safeNext('/w/join/abc'), '/w/join/abc');
  assert.equal(safeNext(['/w/group/1']), '/w/group/1');
  assert.equal(safeNext(undefined), '/w');
  assert.equal(safeNext('https://evil.example'), '/w');
  assert.equal(safeNext('//evil.example'), '/w');
  assert.equal(safeNext('/today'), '/w');
  assert.equal(safeNext('/w\\evil'), '/w');
  assert.equal(safeNext('/wjavascript:alert(1)'), '/w');
});

test('the app lines read from the web member', () => {
  const ms = asMembers(members);
  assert.equal(memberLine(ms[1]!, fmt), 'You owe ₹300');
  assert.equal(memberLine(ms[0]!, fmt), 'Tejal gets back ₹600');
  assert.equal(stepLine({ members: ms }, { from_member: 'm', to_member: 'o', amount_paise: 300_00 }, fmt), 'You pay Tejal ₹300');
  assert.equal(stepLine({ members: ms }, { from_member: 'b', to_member: 'm', amount_paise: 100_00 }, fmt), 'Bakri pays you ₹100');
});

test('who added an expense', () => {
  assert.equal(addedBy({ recorded_by: 'm' }, members), 'Added by you');
  assert.equal(addedBy({ recorded_by: 'b' }, members), 'Added by Bakri');
  assert.equal(addedBy({ recorded_by: null }, members), 'Added by Tejal');
});

test('payments are with everyone else still in the group', () => {
  assert.deepEqual(paymentPeople(members).map((m) => m.id), ['o', 'b']);
  assert.equal(paymentResult('waiting', 'Tejal'), 'Sent to Tejal. It counts once they confirm it.');
  assert.equal(paymentResult('saved', 'Tejal'), 'Payment saved');
});

test('the web form never asks for an account', () => {
  const ok = { description: 'Dinner', amountPaise: 900_00, paidBy: 'm', split: 'equal' as const, participants: ['m', 'o'], shares: {}, date: '2026-12-01' };
  assert.deepEqual(validateWebExpense(ok, '2026-12-13', fmt), {});
  const bad = validateWebExpense({ ...ok, description: ' ', amountPaise: null, participants: [], date: '2026-12-20' }, '2026-12-13', fmt);
  assert.deepEqual(Object.keys(bad).sort(), ['amount', 'date', 'description', 'split']);
  const exact = validateWebExpense({ ...ok, split: 'exact', shares: { m: 500_00 } }, '2026-12-13', fmt);
  assert.equal(exact.split, '₹400 left to assign.');
  assert.equal(exactHint(900_00, { m: 1_000_00 }, fmt), '₹100 over the total');
  assert.equal(exactHint(900_00, { m: 900_00 }, fmt), null);
});

test('editing a split by shares opens as amounts', () => {
  const e: SharedExpense = {
    id: 'e', description: 'Hotel', category: 'other', amount_paise: 900_00, paid_by: 'm', split: 'shares',
    shares: { m: 600_00, b: 300_00 }, weights: { m: 2, b: 1 }, occurred_on: '2026-12-01', note: null, recorded_by: 'm', yours: true,
  };
  assert.deepEqual(formFrom(e), {
    description: 'Hotel', amountPaise: 900_00, paidBy: 'm', split: 'exact', participants: [], shares: { m: 600_00, b: 300_00 }, date: '2026-12-01',
  });
  assert.deepEqual(formFrom({ ...e, split: 'equal', shares: { m: 450_00, b: 450_00, o: 0 } }).participants, ['m', 'b']);
});

test('the join page', () => {
  assert.equal(joinLine({ owner_name: 'Tejal', status: null }), 'Tejal shared this group. Pick your name to see it and add expenses.');
  assert.match(joinLine({ owner_name: 'Tejal', status: 'waiting' }), /Tejal sees it in the CUE app/);
  const info = { members: [{ id: 'o', name: 'Tejal', taken: true }, { id: 'm', name: 'Mms', taken: false }] };
  assert.deepEqual(freeNames(info).map((m) => m.id), ['m']);
});

const act = (over: Partial<GroupActivity>): GroupActivity => ({
  at: '2026-12-01T10:00:00Z', action: 'added', subject: 'expense', subject_id: 'e', description: 'Dinner', amount_paise: 900_00,
  before_description: null, before_amount_paise: null, from_member: null, to_member: null, by_member: null, ...over,
});

test('activity names who did it', () => {
  const app = [{ id: 'o', name: 'You', is_me: true }, { id: 'm', name: 'Mms', is_me: false }];
  assert.equal(activityText(act({}), app, fmt), 'You added Dinner: ₹900');
  assert.equal(activityText(act({ by_member: 'm' }), app, fmt), 'Mms added Dinner: ₹900');
  const web = asMembers(members);
  assert.equal(activityText(act({}), web, fmt, 'Tejal'), 'Tejal added Dinner: ₹900');
  assert.equal(activityText(act({ by_member: 'm', action: 'deleted' }), web, fmt, 'Tejal'), 'You deleted Dinner: ₹900');
  assert.equal(
    activityText(act({ by_member: 'm', subject: 'settlement', description: null, amount_paise: 300_00, from_member: 'o', to_member: 'm' }), web, fmt, 'Tejal'),
    'You added a payment: Tejal paid you ₹300',
  );
});

const resp = (over: Partial<LinkResponse>): LinkResponse => ({
  id: 'r', kind: 'join', scope: 'group', person: 'Mms', group_id: 'g', group_name: 'Goa', from_member: 'm', to_member: null,
  amount_paise: null, note: 'Mms Rao', created_at: '2026-12-01T10:00:00Z', ...over,
});

test('what the creator sees in From your links', () => {
  assert.equal(responseTitle(resp({}), fmt), 'Mms Rao wants to join Goa as Mms');
  assert.equal(responseTitle(resp({ kind: 'account', expense_id: 'e', note: 'Dinner', amount_paise: 900_00 }), fmt), 'Mms added Dinner, ₹900, that you paid');
  assert.equal(responseTitle(resp({ kind: 'account', settlement_id: 's', note: 'Tejal paid Mms', amount_paise: 300_00 }), fmt), 'Mms says you paid them ₹300');
});
