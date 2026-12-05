// STRIKEGRID - server/core/bus.js
// Tiny in-process pub/sub used to decouple game/social services from the
// WebSocket gateway (no circular imports).

const handlers = new Map();

export const Bus = {
  on(topic, fn) {
    if (!handlers.has(topic)) handlers.set(topic, new Set());
    handlers.get(topic).add(fn);
    return () => handlers.get(topic)?.delete(fn);
  },
  emit(topic, payload) {
    const set = handlers.get(topic);
    if (!set) return;
    for (const fn of set) {
      try { fn(payload); } catch (e) { console.error('[bus]', topic, e); }
    }
  },
};
