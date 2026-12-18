import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ARCHETYPE_GUIDES } from '../assessment/archetypeGuide.ts';
import { MASCOT_ANIMALS, mascotLabel, mascotXml } from './mascots.ts';

test('every archetype has both mascot drawings and an animal', () => {
  for (const slug of Object.keys(ARCHETYPE_GUIDES)) {
    for (const variant of ['full', 'animal'] as const) {
      const xml = mascotXml(slug, variant);
      assert.ok(xml?.startsWith('<svg'), `${slug} ${variant}`);
      // Nothing react-native-svg can't draw.
      assert.ok(!/style=|<filter|<style/.test(xml!), `${slug} ${variant} has styles or filters`);
      // A nested <svg> is drawn in the wrong place on Android: one root only.
      assert.equal(xml!.match(/<svg/g)?.length, 1, `${slug} ${variant} nests an <svg>`);
    }
    assert.ok(MASCOT_ANIMALS[slug], slug);
  }
  assert.equal(Object.keys(MASCOT_ANIMALS).length, 10);
});

test('unknown or missing archetypes draw nothing', () => {
  assert.equal(mascotXml(undefined), null);
  assert.equal(mascotXml(''), null);
  assert.equal(mascotXml('not_an_archetype'), null);
});

test('the screen reader label names the animal and archetype', () => {
  assert.equal(mascotLabel('comfort_spender', 'The Comfort Spender'), 'Bear, the Comfort Spender mascot');
  assert.equal(mascotLabel('curator'), 'Fox mascot');
  assert.equal(mascotLabel('nope'), undefined);
});
