// STRIKEGRID - tests/unit/test_weapon_and_rank.mjs
// Weapon config validation + rank tier mapping + hit math.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWeaponConfig } from '../../shared/configs/weapons.js';
import { tierOf } from '../../server/progression/ProgressionService.js';

test('default weapon configs are valid', async () => {
  const { WEAPONS } = await import('../../shared/configs/weapons.js');
  for (const w of WEAPONS) {
    assert.deepEqual(validateWeaponConfig(w), [], w.code + ' config errors');
  }
});

test('bad weapon config is rejected', () => {
  assert.notDeepEqual(validateWeaponConfig({ id: 'x', code: 'x', name: 'x', fireType: 'magic', damage: 999, rateOfFire: 0, magazineSize: 0, reloadTime: 99, range: -1 }), []);
});

test('rank tiers map correctly', () => {
  assert.equal(tierOf(0).tier, 'Bronze');
  assert.equal(tierOf(999).tier, 'Bronze');
  assert.equal(tierOf(1000).tier, 'Silver');
  assert.equal(tierOf(1199).tier, 'Silver');
  assert.equal(tierOf(1200).tier, 'Gold');
  assert.equal(tierOf(1500).tier, 'Platinum');
  assert.equal(tierOf(1999).tier, 'Elite');
  assert.equal(tierOf(2000).tier, 'Champion');
  assert.equal(tierOf(2500).division, 1);          // Champion: single division
  assert.ok(tierOf(1250).division >= 1 && tierOf(1250).division <= 3);
});
