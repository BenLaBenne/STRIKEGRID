// STRIKEGRID - server/social/partyBus.js
// Realtime notifications for parties and friend requests (pushed over WS).

import { getSession } from '../game/registry.js';

export function notifyPartyInvite(userId, fromName, partyId) {
  const s = getSession(userId);
  if (s) s.send({ t: 'party:invite', d: { from: fromName, partyId } });
}

export function notifyFriendRequest(userId, fromName, requestId) {
  const s = getSession(userId);
  if (s) s.send({ t: 'friend:request', d: { from: fromName, requestId } });
}

// friends see each other's presence (spec 13.1)
export async function notifyPresence(userId, online, friendIds) {
  const msg = { t: 'presence', d: { userId, online } };
  for (const fid of friendIds) {
    const s = getSession(fid);
    if (s) s.send(msg);
  }
}
