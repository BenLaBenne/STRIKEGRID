// STRIKEGRID - shared/configs/grenades.js
// Grenade defaults (spec 6.6). Damage, durations, radii, activation times,
// possession limits: all configurable + server validated.

export const GRENADES = {
  smoke: {
    id: 'smoke', name: 'Smoke', type: 'smoke',
    radius: 4.5, duration: 12, activationDelay: 1.0,
    throwSpeed: 15, fuseTime: 2.0,
    damage: 0,
  },
  flash: {
    id: 'flash', name: 'Flash', type: 'flash',
    radius: 6.0, duration: 2.5, activationDelay: 0.5,
    throwSpeed: 16, fuseTime: 1.8,
    damage: 0,
  },
  fire: {
    id: 'fire', name: 'Fire', type: 'fire',
    radius: 3.0, duration: 6, activationDelay: 1.0,
    throwSpeed: 14, fuseTime: 2.0,
    damage: 12,          // damage per second inside the zone
  },
  explosive: {
    id: 'explosive', name: 'Explosive', type: 'explosive',
    radius: 4.0, duration: 0, activationDelay: 0,
    throwSpeed: 16, fuseTime: 2.5,
    damage: 90,          // centre damage, linear falloff to radius
  },
};

export const GRENADE_LIMITS = {
  perType: 1,    // max of each type carried
  total: 2,      // max grenades carried in total
};
