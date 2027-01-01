import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { routeFor } from './notificationRoutes.ts';

test('each screen code opens the screen it names', () => {
  assert.deepEqual(routeFor('log'), { href: '/today?log=expense', tab: true });
  assert.deepEqual(routeFor('dues'), { href: '/dues', tab: false });
  assert.deepEqual(routeFor('jar:3f2a'), { href: '/jar/3f2a', tab: false });
  assert.deepEqual(routeFor('person:Tia Rao'), { href: '/person/Tia%20Rao', tab: false });
});

test('unknown or empty codes open nothing new', () => {
  for (const code of [null, '', 'spaceship', 'jar:', ':x', 'wallet:1']) {
    assert.equal(routeFor(code), null, String(code));
  }
});
