import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { DEFAULT_REMINDER, REMINDER_TIMES, timeLabel } from './reminders.ts';

test('reminder times read like a clock', () => {
  assert.equal(timeLabel('21:00'), '9 pm');
  assert.equal(timeLabel('21:30'), '9:30 pm');
  assert.equal(timeLabel('08:15'), '8:15 am');
  assert.equal(timeLabel('00:00'), '12 am');
  assert.equal(timeLabel('12:00'), '12 pm');
});

test('every offered time is on the quarter hour and outside quiet hours', () => {
  assert.ok((REMINDER_TIMES as readonly string[]).includes(DEFAULT_REMINDER));
  for (const t of REMINDER_TIMES) {
    const [h, m] = t.split(':').map(Number);
    assert.ok(h >= 8 && h < 22 && m % 15 === 0, t);
  }
});
