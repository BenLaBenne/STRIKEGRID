// STRIKEGRID - shared/schemas/protocol.js
// Versioned WebSocket protocol contract (spec 16.4 / 19.2).
// Envelope: { v, seq, t, d } — every message is validated against this table:
// type, size, allowed fields, frequency, auth, match state, permissions.

export const PROTOCOL_VERSION = 1;

// client -> server
export const C2S = {
  'player:input': {
    fields: {
      seq: 'uint', dt: 'float', moveX: 'float', moveY: 'float',
      yaw: 'float', pitch: 'float', buttons: 'uint',
    },
    perTick: true,   // rate = tick rate
  },
  'weapon:fire': {
    fields: { yaw: 'float', pitch: 'float' },
    perTick: false, rate: 20,   // intents/s cap (real ROF enforced per weapon)
  },
  'weapon:reload': { fields: {}, perTick: false, rate: 5 },
  'weapon:select': { fields: { slot: 'uint' }, perTick: false, rate: 10 },
  'grenade:throw': { fields: { type: 'string', yaw: 'float', pitch: 'float', charge: 'float' }, perTick: false, rate: 3 },
  'player:interact': { fields: {}, perTick: false, rate: 5 },
  'match:ready': { fields: { loadoutId: 'uint?' }, perTick: false, rate: 1 },
  'match:leave': { fields: {}, perTick: false, rate: 1 },
  'match:queue': { fields: { join: 'uint?', mode: 'string' }, perTick: false, rate: 3 },
  'spectator:follow': { fields: { target: 'uint' }, perTick: false, rate: 5 },
  'chat:send': { fields: { channel: 'string', to: 'uint?', text: 'string' }, perTick: false, rate: 1 },
  'ping': { fields: { time: 'uint' }, perTick: false, rate: 2 },
};

// server -> client
export const S2C = {
  'player:state': null,       // authoritative snapshot
  'weapon:state': null,
  'player:damaged': null,
  'player:eliminated': null,
  'round:started': null,
  'round:finished': null,
  'match:started': null,
  'match:finished': null,
  'match:state': null,        // full state on (re)join
  'effect:events': null,      // tracers, impacts, grenade fx (visual only)
  'pickup:taken': null,
  'pickup:respawn': null,
  'grenade:events': null,
  'chat:message': null,
  'error': null,
  'pong': null,
  'welcome': null,
};

// Input button bitmask (shared client/server)
export const BTN = {
  FIRE: 1 << 0,
  AIM: 1 << 1,
  JUMP: 1 << 2,
  CROUCH: 1 << 3,
  RUN: 1 << 4,
  INTERACT: 1 << 5,
  RELOAD: 1 << 6,
};

export const BUTTON_MASK =
  BTN.FIRE | BTN.AIM | BTN.JUMP | BTN.CROUCH | BTN.RUN | BTN.INTERACT | BTN.RELOAD;
