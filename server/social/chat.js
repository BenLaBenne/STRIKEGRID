// STRIKEGRID - server/social/chat.js
// Text chat over WebSocket (spec 13.4): global / clan / private(friends).
// Rate limited, length capped, mute-enforced, block-checked. No voice chat.

import { query } from '../db/index.js';
import { Bus } from '../core/bus.js';
import { getSetting } from '../core/settings.js';
import { cleanChatText } from '../../shared/validators/validators.js';
import { getSession } from '../game/registry.js';

const lastMessageAt = new Map();   // userId -> ms

export async function handleChatSend(session, msg) {
  const d = msg.d || {};
  const channel = String(d.channel || 'global');
  const text = cleanChatText(String(d.text || ''), getSetting('chat_max_length', 300));
  if (!text) return { error: 'empty message' };
  if (!['global', 'clan', 'pm'].includes(channel)) return { error: 'unknown channel' };

  // mute sanction check (spec 14.3)
  const mute = await query(
    `SELECT 1 FROM sanctions WHERE user_id = $1 AND type = 'mute' AND status = 'active'
       AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)`,
    [session.userId]);
  if (mute.rows.length) return { error: 'you are muted' };

  // rate limit (spec 13.4)
  const now = Date.now();
  const minInterval = getSetting('chat_min_interval_ms', 1000);
  const last = lastMessageAt.get(session.userId) || 0;
  if (now - last < minInterval) return { error: 'chatting too fast' };
  lastMessageAt.set(session.userId, now);

  const message = { t: 'chat:message', d: { channel, from: session.userId, fromName: session.username, text, at: now } };

  if (channel === 'global') {
    await persist('global', session.userId, null, null, text);
    Bus.emit('chat-broadcast', { scope: 'all', message });
    return { ok: true };
  }
  if (channel === 'clan') {
    const cm = await query('SELECT clan_id FROM clan_members WHERE user_id = $1', [session.userId]);
    if (!cm.rows.length) return { error: 'not in a clan' };
    const clanId = cm.rows[0].clan_id;
    const members = await query('SELECT user_id FROM clan_members WHERE clan_id = $1', [clanId]);
    await persist('clan', session.userId, null, clanId, text);
    Bus.emit('chat-broadcast', { scope: 'users', userIds: members.rows.map((m) => m.user_id), message });
    return { ok: true };
  }
  // private: friends only (spec 13.1/13.4)
  const to = parseInt(d.to, 10);
  if (!Number.isInteger(to)) return { error: 'bad recipient' };
  const friends = await query('SELECT 1 FROM friends WHERE user_id = $1 AND friend_id = $2', [session.userId, to]);
  if (!friends.rows.length) return { error: 'private chat is friends-only' };
  const blocked = await query('SELECT 1 FROM blocks WHERE user_id = $2 AND blocked_id = $1', [session.userId, to]);
  if (blocked.rows.length) return { error: 'not available' };
  await persist('pm', session.userId, to, null, text);
  const toSession = getSession(to);
  if (toSession) toSession.send(message);
  session.send(message);
  return { ok: true };
}

async function persist(channel, senderId, recipientId, clanId, content) {
  await query('INSERT INTO messages (channel, sender_id, recipient_id, clan_id, content) VALUES ($1,$2,$3,$4,$5)',
    [channel, senderId, recipientId, clanId, content]).catch(() => {});
}
