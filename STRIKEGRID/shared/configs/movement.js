// STRIKEGRID - shared/configs/movement.js
// Player movement physics constants. Used identically by the client-side
// Rapier prediction and by the server authoritative simulation.

export const MOVEMENT = {
  WALK_SPEED: 4.5,        // m/s
  RUN_SPEED: 7.0,          // m/s (shift)
  CROUCH_SPEED: 2.5,       // m/s
  ADS_SPEED_FACTOR: 0.55,  // moving while aiming
  JUMP_VELOCITY: 5.2,      // m/s initial
  GRAVITY: 14.0,           // m/s^2 (downward, snappy arcade feel)
  ACCEL_GROUND: 60,        // m/s^2 acceleration toward desired velocity
  ACCEL_AIR: 12,
  FRICTION_GROUND: 10,
  STEP_HEIGHT: 0.35,       // handled by Rapier character controller offset
  SLOPE_LIMIT: 45,         // degrees
  MAX_PITCH: 89,           // degrees, camera clamp
};
