import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  MAX_QUEUED,
  endpointCode,
  enqueueEvent,
  safeProps,
  screenCode,
  withoutSent,
  type QueuedEvent,
} from './model.ts';

const ev = (id: string): QueuedEvent => ({ id, name: 'entry_saved', props: {}, at: '2026-12-15T10:00:00Z', session: 's' });

test('the queue keeps the newest events when it is full', () => {
  let q: QueuedEvent[] = [];
  for (let i = 0; i < MAX_QUEUED + 3; i += 1) q = enqueueEvent(q, ev(String(i)));
  assert.equal(q.length, MAX_QUEUED);
  assert.equal(q[0].id, '3');
  assert.equal(q[q.length - 1].id, String(MAX_QUEUED + 2));
});

test('only the events that were sent leave the queue', () => {
  const q = [ev('a'), ev('b'), ev('c')];
  assert.deepEqual(withoutSent(q, [ev('a'), ev('c')]).map((e) => e.id), ['b']);
});

test('request paths lose ids, names, dates and queries', () => {
  assert.equal(endpointCode('/money/transactions/3f2b0c1e-9a8d-4c1b-8e7f-1234567890ab'), '/money/transactions/[id]');
  assert.equal(endpointCode('/money/person/Megha/remind?tone=gentle'), '/money/person/[name]/remind');
  assert.equal(endpointCode('/money/khata/people/Megha%20Jaiswal'), '/money/khata/people/[name]');
  assert.equal(endpointCode('https://api.cuemoney.in/api/v1/money/position?on=2026-12-01'), '/money/position');
  assert.equal(endpointCode('/money/day/2026-12-01'), '/money/day/[date]');
  assert.equal(endpointCode(undefined), 'unknown');
});

test('screen names come from route segments', () => {
  assert.equal(screenCode(['(tabs)', 'today']), '(tabs)/today');
  assert.equal(screenCode(['person', '[name]']), 'person/[name]');
  assert.equal(screenCode([]), 'index');
});

test('props keep codes and numbers and drop free text', () => {
  assert.deepEqual(
    safeProps({ type: 'expense', seconds: 12.34567, backdated: false, note: 'dinner with Megha', Bad: 1, x: { a: 1 } }),
    { type: 'expense', seconds: 12.346, backdated: false },
  );
});
