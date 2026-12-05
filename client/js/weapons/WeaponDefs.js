// STRIKEGRID - client/js/weapons/WeaponDefs.js
// Client-side weapon display data. AUTHORITATIVE values live on the server
// (weapons table); this is presentation + prediction aid only.

const DEFAULTS = {
  scar: { code: 'scar', name: 'SCAR', rateOfFire: 600, magazineSize: 25, zoom: 1.5, category: 'rifle' },
  smg: { code: 'smg', name: 'SMG', rateOfFire: 900, magazineSize: 30, zoom: 1.25, category: 'smg' },
  shotgun: { code: 'shotgun', name: 'Shotgun', rateOfFire: 75, magazineSize: 6, zoom: 1.1, category: 'shotgun' },
  sniper: { code: 'sniper', name: 'Sniper', rateOfFire: 45, magazineSize: 5, zoom: 4.0, category: 'sniper' },
};

let activeCode = 'scar';

export function setClientWeapon(code) { if (DEFAULTS[code]) activeCode = code; }
export function getWeaponConfig() { return DEFAULTS[activeCode] || null; }
export function getWeaponDef(code) { return DEFAULTS[code] || null; }
export { DEFAULTS as WEAPON_DISPLAY };
