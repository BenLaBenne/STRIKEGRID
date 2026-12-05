import { initDb, query } from '../server/db/index.js';
import { seed } from '../database/seeds/seed.js';
await initDb();
await seed({ query });
import { loadCatalog } from '../server/weapons/RuntimeCatalog.js';
await loadCatalog();
import { loadSettings } from '../server/core/settings.js';
await loadSettings(query);
const mv = await query("SELECT * FROM map_versions WHERE status = 'published' ORDER BY id LIMIT 1");
const row = mv.rows[0];
console.log('map version id =', row.id);
const spawns = (await query('SELECT * FROM map_spawns WHERE map_version_id = $1', [row.id])).rows;
const pickups = (await query('SELECT * FROM map_pickups WHERE map_version_id = $1', [row.id])).rows;
const mapData = {
  name: 'test', dimensions: JSON.parse(row.dimensions),
  objects: JSON.parse(row.geometry),
  materials: JSON.parse(row.materials),
  spawns, pickups,
};
console.log('map loaded:', mapData.dimensions, 'objects:', mapData.objects.length, 'spawns:', spawns.length, 'pickups:', pickups.length);
import { Simulation } from '../server/simulation/Simulation.js';
const sim = new Simulation({
  mapData,
  players: [
    { slot: 0, userId: 1, name: 'Alice', isBot: false, loadout: { weapon1: 'scar', weapon2: 'smg', grenades: ['smoke'] }, skin: {} },
    { slot: 1, userId: 2, name: 'Bob', isBot: false, loadout: { weapon1: 'scar', weapon2: 'sniper', grenades: ['flash'] }, skin: {} },
  ],
  seed: 42,
});
await sim.init();
sim.roundNumber = 1;
sim.resetRound(mapData.spawns);
sim.setInput(0, { seq: 1, moveX: 0, moveY: 1, yaw: 0, pitch: 0, buttons: 0 });
const before = { ...sim.players.get(0).pos };
for (let i = 0; i < 60; i++) { sim.tick(1/30, 'live'); }
const p0 = sim.players.get(0);
const p1 = sim.players.get(1);
console.log('player0 moved:', JSON.stringify(before), '->', JSON.stringify(p0.pos), 'grounded:', p0.grounded);
const dx = p1.pos.x - p0.pos.x, dz = p1.pos.z - p0.pos.z;
const yaw = Math.atan2(-dx, -dz);
console.log('dist to enemy:', Math.hypot(dx, dz).toFixed(1), 'm, yaw:', yaw.toFixed(2));
let shots = 0;
while (p1.health > 0 && shots < 60) {
  sim.setInput(0, { seq: 3, moveX: 0, moveY: 0, yaw, pitch: 0, buttons: 0 });
  sim.fire(0);
  shots++;
  for (let i = 0; i < 3; i++) sim.tick(1/30, 'live');
}
console.log('after', shots, 'shots -> enemy health:', p1.health, 'armor:', p1.armor, 'alive:', p1.alive, 'kills:', p0.kills, 'ammo:', p0.weapons[0].ammo);
// grenade test
const alice = sim.players.get(0);
alice.grenades.smoke = 1;
sim.throwGrenade(0, { type: 'smoke', yaw: yaw, pitch: 0.3, charge: 1 });
for (let i = 0; i < 120; i++) sim.tick(1/30, 'live');
console.log('smoke zones active:', sim.zones.filter(z => z.type === 'smoke').length);
const snap = sim.snapshotFor(0);
console.log('snapshot: players', snap.players.length, 'zones', snap.zones.length, 'pickups', snap.pickups.length);
sim.dispose();
console.log('SIMULATION SMOKE TEST PASSED');
