import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  confirmPreset,
  linkFor,
  linkMessage,
  linkScopeLine,
  responseTitle,
  responseWhen,
  validUpi,
  withLink,
} from './s1.ts';
import type { KhataPerson, LinkResponse, ShareLink } from './types.ts';

const fmt = (p: number) => `₹${(p / 100).toLocaleString('en-IN')}`;
const URL = 'https://api.cuemoney.in/k/abcdefghijklmnopqrstuvwxyz012345';

const link = (over: Partial<ShareLink>): ShareLink => ({
  id: 'l1', scope: 'person', person: 'Tia', group_id: null, url: URL, created_at: '2026-12-12T10:00:00Z', ...over,
});

const response = (over: Partial<LinkResponse>): LinkResponse => ({
  id: 'r1', kind: 'paid', scope: 'person', person: 'Tia', group_id: null, group_name: null,
  from_member: null, to_member: null, amount_paise: 2_000_00, note: null, created_at: '2026-12-12T10:00:00Z', ...over,
});

const person = (over: Partial<KhataPerson>): KhataPerson => ({
  key: 'tia', name: 'Tia', net_paise: 2_000_00, parts: [], entries: [], ...over,
});

test('UPI IDs look like name@bank', () => {
  assert.equal(validUpi(' tejal.shah@okhdfc '), true);
  assert.equal(validUpi('9876543210@ybl'), true);
  assert.equal(validUpi('tejal'), false);
  assert.equal(validUpi('tejal@123'), false);
  assert.equal(validUpi('te jal@okhdfc'), false);
});

test('the link for a person ignores case and spaces; groups match by id', () => {
  const links = [link({}), link({ id: 'l2', scope: 'group', person: null, group_id: 'g1' })];
  assert.equal(linkFor(links, { scope: 'person', person: ' TIA ' })?.id, 'l1');
  assert.equal(linkFor(links, { scope: 'group', groupId: 'g1' })?.id, 'l2');
  assert.equal(linkFor(links, { scope: 'person', person: 'Megha' }), null);
});

test('a reminder carries the link on its own line', () => {
  assert.equal(withLink('Hey Tia! No rush 😊 ', URL), `Hey Tia! No rush 😊\n\nSee the details: ${URL}`);
  assert.equal(withLink('Hey Tia!', null), 'Hey Tia!');
});

test('share link words say exactly what is shared', () => {
  assert.equal(linkMessage({ scope: 'person', person: 'Tia' }, null, URL), `Here's what's open between us on CUE Khata: ${URL}`);
  assert.equal(linkMessage({ scope: 'group', groupId: 'g1' }, 'Goa trip', URL), `Goa trip on CUE Khata: balances and who pays whom. ${URL}`);
  assert.match(linkScopeLine({ scope: 'person', person: 'Tia' }, null), /between you and Tia\. Nothing else\. It stops working once you're settled\./);
  assert.match(linkScopeLine({ scope: 'group', groupId: 'g1' }, 'Goa trip'), /^Anyone with the link can see Goa trip: balances, Settle up and expenses/);
});

test('what people said on a link', () => {
  assert.equal(responseTitle(response({}), fmt), 'Tia says “I\'ve paid ₹2,000”');
  assert.equal(responseTitle(response({ kind: 'wrong', note: 'I only had the starters', amount_paise: null }), fmt), 'Tia: “I only had the starters”');
  assert.equal(
    responseTitle(response({ kind: 'wrong', scope: 'group', person: null, group_name: 'Goa trip', note: 'Hmm' }), fmt),
    'Someone in Goa trip: “Hmm”',
  );
  assert.equal(responseWhen(response({}), '2026-12-12', '2026-12-12'), 'From your link · today');
  assert.equal(responseWhen(response({ scope: 'group', group_name: 'Goa trip' }), '2026-12-11', '2026-12-12'), 'Goa trip · yesterday');
  assert.equal(responseWhen(response({}), '2026-12-03', '2026-12-12'), 'From your link · 3 Dec');
});

test('Confirm opens the payment sheet where the money is open', () => {
  const lent = { id: 'e1', direction: 'lent' as const, amount_paise: 2_000_00, outstanding_paise: 2_000_00, occurred_on: '2026-11-26' };
  // Open personally: a person payment.
  assert.deepEqual(confirmPreset(response({ amount_paise: 1_500_00 }), [person({ entries: [lent] })]), {
    kind: 'person', person: 'Tia', fromThem: true, amountPaise: 1_500_00,
  });
  // Only in groups: the group where they owe the most.
  const groupsOnly = person({
    parts: [
      { place: 'group', group_id: 'g1', group_name: 'Goa', paise: 300_00 },
      { place: 'group', group_id: 'g2', group_name: 'Flat', paise: 1_700_00 },
    ],
  });
  assert.deepEqual(confirmPreset(response({}), [groupsOnly]), { kind: 'group', groupId: 'g2', amountPaise: 2_000_00 });
  // A group link: that Settle up row.
  assert.deepEqual(
    confirmPreset(response({ scope: 'group', group_id: 'g1', from_member: 'm1', to_member: 'm0', amount_paise: 1_000_00 }), []),
    { kind: 'group', groupId: 'g1', from: 'm1', to: 'm0', amountPaise: 1_000_00 },
  );
  // Notes and people who are gone: nothing to confirm.
  assert.equal(confirmPreset(response({ kind: 'wrong', amount_paise: null }), []), null);
  assert.equal(confirmPreset(response({}), []), null);
});
