// STRIKEGRID - server/core/ratelimit.js
// Token-bucket rate limiter used for login, register, chat, WS messages, API.

export class RateLimiter {
  constructor({ capacity, refillPerSecond, label = 'rl' } = {}) {
    this.capacity = capacity;
    this.refill = refillPerSecond;
    this.label = label;
    this.buckets = new Map(); // key -> { tokens, last }
    // periodic sweep so the map does not grow forever
    this.lastSweep = Date.now();
  }

  allow(key, cost = 1) {
    const now = Date.now();
    if (now - this.lastSweep > 60_000) {
      for (const [k, b] of this.buckets) if (now - b.last > 300_000) this.buckets.delete(k);
      this.lastSweep = now;
    }
    let b = this.buckets.get(key);
    if (!b) { b = { tokens: this.capacity, last: now }; this.buckets.set(key, b); }
    b.tokens = Math.min(this.capacity, b.tokens + ((now - b.last) / 1000) * this.refill);
    b.last = now;
    if (b.tokens >= cost) { b.tokens -= cost; return { ok: true, tokens: b.tokens }; }
    return { ok: false, retryInMs: Math.ceil(((cost - b.tokens) / this.refill) * 1000) };
  }
}

export function ipOf(req) {
  return (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
}
