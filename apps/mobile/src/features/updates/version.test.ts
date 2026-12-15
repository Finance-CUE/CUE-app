import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isOlder, versionLine } from './version.ts';

test('older installs are asked to update', () => {
  assert.equal(isOlder('1.3.2', '1.3.3'), true);
  assert.equal(isOlder('1.2.9', '1.3.0'), true);
  assert.equal(isOlder('1.3.3', '1.3.3'), false);
  assert.equal(isOlder('1.3.10', '1.3.9'), false); // numbers, not text
  assert.equal(isOlder('2.0.0', '1.9.9'), false);
});

test('anything unreadable never blocks', () => {
  assert.equal(isOlder(null, '1.3.3'), false);
  assert.equal(isOlder('1.3.2', null), false);
  assert.equal(isOlder('1.3', '1.3.3'), false);
});

test('version line', () => {
  assert.equal(versionLine('1.3.3', null), 'CUE 1.3.3');
  assert.equal(versionLine('1.3.3', new Date(2026, 11, 11)), 'CUE 1.3.3 · updated 11 Dec');
});
