// STRIKEGRID - client/js/social/SocialClient.js
// In-game social glue: presence updates and realtime notifications pushed by
// the server through the WS connection (friends online, party invites...).

import { net } from '../network/NetClient.js';

export function bindSocialEvents(ui) {
  net.on('presence', (d) => ui && ui.refreshPresence && ui.refreshPresence(d));
  net.on('party:invite', (d) => ui && ui.onPartyInvite && ui.onPartyInvite(d));
  net.on('friend:request', (d) => ui && ui.onFriendRequest && ui.onFriendRequest(d));
  net.on('chat:message', (d) => ui && ui.onChatMessage && ui.onChatMessage(d));
}
