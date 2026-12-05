// STRIKEGRID - server/moderation/AntiCheat.js
// Detection signals (spec 14.1): impossible fire rate, abnormal movement,
// protocol violations, message spam... Automatic measures stay proportional;
// signals are recorded for human review, never auto-ban (spec 14.2).

import { query } from '../db/index.js';

export async function record(userId, type, details, severity = 'info') {
  await query('INSERT INTO anti_cheat_events (user_id, type, details, severity) VALUES ($1,$2,$3,$4)',
    [userId, type, JSON.stringify(details || {}).slice(0, 2000), severity]).catch(() => {});
}

// per-user protocol violation counters in the current process
const violationCounts = new Map();
export function protocolViolation(userId, kind, details) {
  const n = (violationCounts.get(userId) || 0) + 1;
  violationCounts.set(userId, n);
  const severity = n > 50 ? 'high' : n > 10 ? 'medium' : 'low';
  record(userId, 'protocol_violation', { kind, details, count: n }, severity);
  return n;
}

export function noteSuspiciousMovement(userId, details) {
  record(userId, 'suspicious_movement', details, 'medium');
}
