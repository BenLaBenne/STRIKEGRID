// STRIKEGRID - tests/unit/test_map_validator.mjs
// Map validation rules (spec 7.4).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateMap } from '../../shared/validators/map-validator.js';

const floor = (w, h) => ({
  id: 'floor', kind: 'floor', x: 0, y: -0.1, z: 0,
  sx: w * 2, sy: 0.2, sz: h * 2, rotY: 0, material: 'concrete', solid: true,
});

function baseMap() {
  const dims = { w: 6, h: 8 };
  return {
    name: 'Test',
    dimensions: { ...dims },
    objects: [
      floor(dims.w, dims.h),
      { id: 'w1', kind: 'wall', x: 0, y: 1.5, z: -3, sx: 0.6, sy: 3, sz: 4, rotY: 0, material: 'concrete', solid: true },
    ],
    spawns: [
      { id: 's1', x: -4, y: 0, z: -5, yaw: 0.5, side: 0 },
      { id: 's2', x: 4, y: 0, z: 5, yaw: -2.5, side: 1 },
    ],
    pickups: [{ id: 'p1', x: 0, y: 0.6, z: 0, weaponCode: 'shotgun' }],
    materials: {},
    compatibleModes: ['classic', 'ranked'],
  };
}

test('valid map passes', () => {
  const r = validateMap(baseMap());
  assert.equal(r.ok, true, JSON.stringify(r.errors));
});

test('needs two spawns', () => {
  const m = baseMap();
  m.spawns = [m.spawns[0]];
  const r = validateMap(m);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('two spawn')));
});

test('spawn inside obstacle is rejected', () => {
  const m = baseMap();
  m.objects.push({ id: 'blocker', kind: 'wall', x: -4, y: 1.5, z: -5, sx: 2, sy: 3, sz: 2, rotY: 0, material: 'metal', solid: true });
  const r = validateMap(m);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('inside/blocked')));
});

test('connectivity: wall splitting the arena blocks spawn reachability', () => {
  const m = baseMap();
  m.objects.push({ id: 'bigwall', kind: 'wall', x: 0, y: 1.5, z: 0, sx: 2, sy: 3, sz: 18, rotY: 0, material: 'metal', solid: true });
  const r = validateMap(m);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('unreachable')));
});

test('pickup behind a sealed wall is unreachable', () => {
  const m = baseMap();
  m.pickups = [{ id: 'p1', x: -5, y: 0.6, z: 0, weaponCode: 'sniper' }];
  m.objects.push({ id: 'bigwall', kind: 'wall', x: -2, y: 1.5, z: 0, sx: 2, sy: 3, sz: 18, rotY: 0, material: 'metal', solid: true });
  const r = validateMap(m);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('pickup') && e.includes('reachable')));
});

test('map needs floor', () => {
  const m = baseMap();
  m.objects = m.objects.filter((o) => o.kind !== 'floor');
  const r = validateMap(m);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('floor')));
});

test('mode compatibility check', () => {
  const m = baseMap();
  const r = validateMap(m, { mode: 'ranked' });
  assert.equal(r.ok, true);
  m.compatibleModes = ['classic'];
  const r2 = validateMap(m, { mode: 'ranked' });
  assert.equal(r2.ok, false);
});

test('spawns too close', () => {
  const m = baseMap();
  m.spawns[1].x = -3.9;
  m.spawns[1].z = -4.9;
  const r = validateMap(m);
  assert.ok(r.errors.some((e) => e.includes('too close')));
});
