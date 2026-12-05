// STRIKEGRID - server/simulation/rapier.js
// Rapier 3D singleton init (shared by every match instance).

import RAPIER from '@dimforge/rapier3d-compat';

let ready = null;
export function rapierReady() {
  if (!ready) ready = RAPIER.init();
  return ready;
}
export { RAPIER };
