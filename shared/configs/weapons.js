// STRIKEGRID - shared/configs/weapons.js
// Weapon catalog. Every field is admin-configurable at runtime (weapons table);
// these are the seeded default values ("proposition", spec section 26: to be
// balanced through testing). Adding a weapon = adding an entry here + seed.
// fireType: 'hitscan' (instant ray) or 'projectile' (physical bullet).

export const WEAPONS = [
  {
    id: 'scar',
    code: 'scar',
    name: 'SCAR',
    category: 'rifle',
    fireMode: 'auto',
    fireType: 'hitscan',
    damage: 22,
    headMultiplier: 1.8,
    rateOfFire: 600,          // rounds per minute
    magazineSize: 25,
    reserveAmmo: 75,
    reloadTime: 2.2,         // seconds
    range: 80,               // metres (full damage)
    falloffStart: 45,
    damageFalloff: 0.6,      // damage multiplier at max range
    recoil: 0.35,            // vertical kick per shot (deg)
    spread: 0.012,           // radians of cone at hip
    adsSpread: 0.004,        // spread while aiming
    projectileSpeed: 0,      // hitscan
    zoom: 1.5,               // ADS zoom factor
    rarity: 'common',
    enabled: true,
  },
  {
    id: 'smg',
    code: 'smg',
    name: 'SMG',
    category: 'smg',
    fireMode: 'auto',
    fireType: 'hitscan',
    damage: 14,
    headMultiplier: 1.5,
    rateOfFire: 900,
    magazineSize: 30,
    reserveAmmo: 120,
    reloadTime: 1.9,
    range: 40,
    falloffStart: 18,
    damageFalloff: 0.5,
    recoil: 0.22,
    spread: 0.03,
    adsSpread: 0.012,
    projectileSpeed: 0,
    zoom: 1.25,
    rarity: 'common',
    enabled: true,
  },
  {
    id: 'shotgun',
    code: 'shotgun',
    name: 'Shotgun',
    category: 'shotgun',
    fireMode: 'single',
    fireType: 'hitscan',
    damage: 9,                // per pellet
    pellets: 8,
    headMultiplier: 1.4,
    rateOfFire: 75,
    magazineSize: 6,
    reserveAmmo: 24,
    reloadTime: 3.0,
    range: 18,
    falloffStart: 6,
    damageFalloff: 0.25,      // harsh falloff: short range weapon
    recoil: 1.4,
    spread: 0.09,
    adsSpread: 0.06,
    projectileSpeed: 0,
    zoom: 1.1,
    rarity: 'common',
    enabled: true,
  },
  {
    id: 'sniper',
    code: 'sniper',
    name: 'Sniper',
    category: 'sniper',
    fireMode: 'single',
    fireType: 'projectile',   // hybrid system (spec 6.2): physical bullet
    damage: 90,
    headMultiplier: 1.55,      // headshot ~ lethal vs full armor target
    rateOfFire: 45,
    magazineSize: 5,
    reserveAmmo: 15,
    reloadTime: 3.5,
    range: 200,
    falloffStart: 200,
    damageFalloff: 1.0,        // no falloff: sniper
    recoil: 2.2,
    spread: 0.002,
    adsSpread: 0.0006,
    projectileSpeed: 300,      // m/s
    zoom: 4.0,
    rarity: 'rare',
    enabled: true,
  },
];

export const WEAPON_BY_CODE = Object.fromEntries(WEAPONS.map((w) => [w.code, w]));

export function validateWeaponConfig(w) {
  const errors = [];
  if (!w.id || !w.code || !w.name) errors.push('missing id/code/name');
  if (!['hitscan', 'projectile'].includes(w.fireType)) errors.push('bad fireType');
  if (!(w.damage >= 1 && w.damage <= 500)) errors.push('damage out of bounds');
  if (!(w.rateOfFire >= 1 && w.rateOfFire <= 3000)) errors.push('rateOfFire out of bounds');
  if (!(w.magazineSize >= 1 && w.magazineSize <= 200)) errors.push('magazineSize out of bounds');
  if (!(w.reloadTime >= 0.1 && w.reloadTime <= 15)) errors.push('reloadTime out of bounds');
  if (!(w.range > 0 && w.range <= 500)) errors.push('range out of bounds');
  if (w.fireType === 'projectile' && !(w.projectileSpeed >= 50)) errors.push('projectile weapon needs projectileSpeed >= 50');
  return errors;
}
