import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  activityText,
  activityWhen,
  groupSummary,
  nameChoices,
  needsNameChoice,
  remindedLabel,
  reminderMessage,
  shareLinks,
  tonesFor,
} from './k3.ts';
import { historyRow } from './splits.ts';
import type { GroupActivity } from './types.ts';

const fmt = (p: number) => `₹${(p / 100).toLocaleString('en-IN')}`;
const TODAY = '2026-12-04';

test('reminder tones read as the spec writes them', () => {
  const tia = { name: 'Tia', paise: 2_000_00, since: '2026-11-26', due: '2026-12-01' };
  assert.equal(reminderMessage('light', tia, TODAY, fmt), 'Hey Tia! Just a small reminder about the ₹2,000 from 26 Nov. No rush 😊');
  assert.equal(reminderMessage('clear', tia, TODAY, fmt), 'Hi Tia, the ₹2,000 from 26 Nov was due on 1 Dec. Could you send it this week?');
  assert.equal(
    reminderMessage('group', { ...tia, name: 'Bakri', group: { name: 'Goa trip', paise: 1_000_00 } }, TODAY, fmt),
    'Goa trip: to settle up, Bakri pays me ₹1,000.',
  );
});

test('clear tone before the due date, and with none', () => {
  const f = { name: 'Tia', paise: 2_000_00, since: '2026-11-26', due: '2026-12-10' };
  assert.equal(reminderMessage('clear', f, TODAY, fmt), 'Hi Tia, the ₹2,000 from 26 Nov is due on 10 Dec. Could you send it this week?');
  assert.equal(reminderMessage('clear', { ...f, due: null, since: null }, TODAY, fmt), 'Hi Tia, the ₹2,000 is still open. Could you send it this week?');
  // Group tone without a group falls back to Light.
  assert.match(reminderMessage('group', f, TODAY, fmt), /^Hey Tia!/);
  assert.deepEqual(tonesFor(false).map((t) => t.label), ['Light', 'Clear']);
  assert.deepEqual(tonesFor(true).map((t) => t.label), ['Light', 'Clear', 'Group']);
});

test('share links carry the text', () => {
  const l = shareLinks('Hi Tia & co?');
  assert.equal(l.whatsapp, 'whatsapp://send?text=Hi%20Tia%20%26%20co%3F');
  assert.equal(l.sms, 'sms:?body=Hi%20Tia%20%26%20co%3F');
  assert.equal(l.whatsappWeb, 'https://wa.me/?text=Hi%20Tia%20%26%20co%3F');
});

test('reminded label', () => {
  assert.equal(remindedLabel(null, TODAY), null);
  assert.equal(remindedLabel('2026-12-04', TODAY), 'Reminded today');
  assert.equal(remindedLabel('2026-12-03', TODAY), 'Reminded yesterday');
  assert.equal(remindedLabel('2026-12-02', TODAY), 'Reminded 2 days ago');
});

test('a reminder in the history reads "Reminded on 4 Dec"', () => {
  const row = historyRow({ kind: 'reminded', occurred_on: '2026-12-04', amount_paise: 0, tone: 'clear', channel: 'whatsapp' }, 'Tia', fmt);
  assert.deepEqual(row, { title: 'Reminded on 4 Dec', detail: 'Clear message · WhatsApp', amount: '', tone: 'soft' });
});

const members = [
  { id: 'me', name: 'You', is_me: true },
  { id: 'b', name: 'Bakri', is_me: false },
  { id: 'm', name: 'Mms', is_me: false },
];

test('group summary: total, shares and settle up in my voice', () => {
  const text = groupSummary(
    'Goa trip',
    members,
    [
      { amount_paise: 3_000_00, shares: { me: 1_000_00, b: 1_000_00, m: 1_000_00 } },
      { amount_paise: 600_00, shares: { me: 300_00, m: 300_00 } },
    ],
    [
      { from_member: 'b', to_member: 'me', amount_paise: 1_000_00 },
      { from_member: 'me', to_member: 'm', amount_paise: 300_00 },
    ],
    fmt,
  );
  assert.equal(
    text,
    ['Goa trip', 'Total spent: ₹3,600', 'Shares: Me ₹1,300 · Bakri ₹1,000 · Mms ₹1,300', 'To settle up:', 'Bakri pays me ₹1,000', 'I pay Mms ₹300'].join('\n'),
  );
  assert.match(groupSummary('Goa trip', members, [], [], fmt), /Everyone is settled up\.$/);
});

const act = (a: Partial<GroupActivity>): GroupActivity => ({
  at: '2026-11-27T10:10:00Z',
  action: 'added',
  subject: 'expense',
  subject_id: 'x',
  description: 'Dinner',
  amount_paise: 2_800_00,
  before_description: null,
  before_amount_paise: null,
  from_member: null,
  to_member: null,
  ...a,
});

test('activity rows', () => {
  assert.equal(activityText(act({}), members, fmt), 'You added Dinner: ₹2,800');
  assert.equal(activityText(act({ action: 'edited', amount_paise: 3_000_00, before_amount_paise: 2_800_00 }), members, fmt), 'You edited Dinner: ₹2,800 → ₹3,000');
  assert.equal(
    activityText(act({ action: 'edited', description: 'Dinner', before_description: 'Lunch', before_amount_paise: 2_800_00 }), members, fmt),
    'You edited Dinner (was Lunch)',
  );
  assert.equal(activityText(act({ action: 'deleted' }), members, fmt), 'You deleted Dinner: ₹2,800');
  assert.equal(activityText(act({ action: 'restored' }), members, fmt), 'You brought back Dinner: ₹2,800');
  assert.equal(
    activityText(act({ subject: 'settlement', description: null, amount_paise: 500_00, from_member: 'b', to_member: 'me' }), members, fmt),
    'You added a payment: Bakri paid you ₹500',
  );
  assert.equal(activityWhen(new Date(2026, 10, 27, 15, 40)), '27 Nov, 3:40 pm');
  assert.equal(activityWhen(new Date(2026, 10, 27, 0, 5)), '27 Nov, 12:05 am');
});

test('same-name prompt', () => {
  const known = ['Megha', 'Megha Jaiswal', 'Megha Sinha', 'Tia'];
  assert.deepEqual(nameChoices('megha', known), { choices: ['Megha', 'Megha Jaiswal', 'Megha Sinha'], canBeNew: false });
  assert.deepEqual(nameChoices('Megha J', known), { choices: ['Megha', 'Megha Jaiswal', 'Megha Sinha'], canBeNew: true });
  assert.equal(nameChoices('Megha Sinha', known), null); // a full name typed exactly
  assert.equal(nameChoices('Tia', known), null); // no one else is a Tia
  assert.equal(nameChoices('Riya', known), null);
  assert.deepEqual(nameChoices('Tia K', known), { choices: ['Tia'], canBeNew: true });
  assert.equal(needsNameChoice('megha', known, null), true);
  assert.equal(needsNameChoice('megha', known, 'Megha'), false);
  assert.equal(needsNameChoice('Megha Jaiswal', known, null), false);
});
