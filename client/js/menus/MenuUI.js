// STRIKEGRID - client/js/menus/MenuUI.js
// Hub screens: PLAY (matchmaking), LOADOUTS, SHOP, CAREER (profile/leaderboard/
// battle pass/quests), SOCIAL (friends/party/clans/chat), SETTINGS, NEWS.

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class MenuUI {
  constructor(net) {
    this.net = net;
    this.section = 'play';
    this.chatChannel = 'global';
    this.chatTab = 'global';
  }

  async refreshIdentity() {
    const me = await this.net.api('GET', '/profile/me');
    if (me.ok) {
      this.profile = me.data;
      $('user-name').textContent = me.data.user.username;
      $('user-level').textContent = 'LVL ' + me.data.profile.level;
      $('user-credits').textContent = (me.data.profile.credits ?? 0) + ' CR';
      localStorage.setItem('sg_user', JSON.stringify(me.data.user));
    }
  }

  show(section) {
    this.section = section;
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.section === section));
    const content = $('menu-content');
    content.innerHTML = '<div class="dim">Loading…</div>';
    const render = {
      play: () => this.renderPlay(content),
      loadouts: () => this.renderLoadouts(content),
      shop: () => this.renderShop(content),
      career: () => this.renderCareer(content),
      social: () => this.renderSocial(content),
      settings: () => this.renderSettings(content),
      news: () => this.renderNews(content),
    }[section];
    if (typeof render !== 'function') {
      content.innerHTML = '<div class="form-error">Unknown section.</div>';
      return;
    }
    // Promise.resolve: sync renderers (settings) must not break .catch (bugfix
    // "render() is undefined" when opening SETTINGS).
    Promise.resolve(render()).catch((e) => { content.innerHTML = '<div class="form-error">Failed to load: ' + esc(e.message) + '</div>'; });
  }

  // ------------------------------------------------------------------ PLAY
  async renderPlay(el) {
    const maps = await this.net.api('GET', '/maps?mode=classic');
    const crossplay = localStorage.getItem('sg_crossplay') !== '0';
    el.innerHTML = `
      <div class="grid-2">
        <div class="mode-card" id="play-classic">
          <div class="mode-name">CLASSIC 1v1</div>
          <div class="mode-desc">Best of three, 180 s rounds, sudden death on expiry.<br>Bot substitute after 10 s if no human is found. Full XP & credits.</div>
        </div>
        <div class="mode-card" id="play-ranked">
          <div class="mode-name">RANKED 1v1</div>
          <div class="mode-desc">Humans only — no bots. Competitive rating, seasonal ranks.<br>Bronze → Silver → Gold → Platinum → Diamond → Elite → Champion.</div>
        </div>
        <div class="mode-card wide">
          <div class="mode-name">ACTIVE MAPS</div>
          <div class="mode-desc">${(maps.ok ? maps.data.maps : []).map((m) => esc(m.name)).join(' · ') || '—'}</div>
          <label class="row" style="margin-top:12px">
            <input type="checkbox" id="opt-crossplay" ${crossplay ? 'checked' : ''}> Cross-play enabled (PC + mobile pools)
          </label>
        </div>
      </div>`;
    $('opt-crossplay').onchange = async (e) => {
      localStorage.setItem('sg_crossplay', e.target.checked ? '1' : '0');
      await this.net.api('PUT', '/profile/settings', { crossplay: e.target.checked, platform: matchMedia('(pointer: coarse)').matches ? 'mobile' : 'pc' });
    };
    $('play-classic').onclick = () => this.joinQueue('classic');
    $('play-ranked').onclick = () => this.joinQueue('ranked');
  }

  joinQueue(mode) {
    this.queueMode = mode; // remembered so a reconnect can re-join silently
    this.net.send('match:queue', { join: 1, mode });
    $('screen-menu').classList.remove('active');
    $('screen-queue').classList.add('active');
    $('queue-status').textContent = mode === 'ranked' ? 'SEARCHING FOR A HUMAN OPPONENT…' : 'SEARCHING FOR OPPONENT…';
  }

  // -------------------------------------------------------------- LOADOUTS
  async renderLoadouts(el) {
    const [lo, inv, weapons] = await Promise.all([
      this.net.api('GET', '/loadouts'),
      this.net.api('GET', '/inventory'),
      this.net.api('GET', '/admin/weapons').catch(() => null),
    ]);
    // weapon list comes from the client display defs as a fallback
    const weaponCodes = lo.ok ? ['scar', 'smg', 'shotgun', 'sniper'] : [];
    const grenades = ['smoke', 'flash', 'fire', 'explosive'];
    const rows = (lo.ok ? lo.data.loadouts : []).map((l) => {
      let gr = [];
      try { gr = JSON.parse(l.grenades || '[]'); } catch {}
      return `
      <div class="loadout-row ${l.active ? 'active' : ''}">
        <span class="lo-name">${esc(l.name)}</span>
        <select data-lo="${l.id}" data-field="weapon1">${weaponOptions(weaponCodes, l.weapon1)}</select>
        <select data-lo="${l.id}" data-field="weapon2">${weaponOptions(weaponCodes, l.weapon2)}</select>
        <span class="row">
          ${grenades.map((g) => `<label><input type="checkbox" data-lo="${l.id}" data-gr="${g}" ${gr.includes(g) ? 'checked' : ''}>${g}</label>`).join('')}
        </span>
        <button data-activate="${l.id}" class="btn-ghost">USE</button>
        <button data-del="${l.id}" class="btn-ghost">✕</button>
      </div>`;
    }).join('');
    el.innerHTML = `
      <div class="panel"><h2>LOADOUTS</h2>
        <div class="dim" style="margin-bottom:10px">Two primary weapons + up to 2 grenades. Ten saved loadouts.</div>
        ${rows || '<div class="dim">No loadouts yet.</div>'}
        <div class="row" style="margin-top:14px">
          <input type="text" id="new-lo-name" placeholder="New loadout name" style="flex:1">
          <button id="create-lo" class="btn-ghost">CREATE</button>
        </div>
      </div>`;
    el.querySelectorAll('[data-activate]').forEach((b) => b.onclick = async () => {
      await this.net.api('PUT', `/loadouts/${b.dataset.activate}`, { active: true });
      this.show('loadouts');
    });
    el.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
      await this.net.api('DELETE', `/loadouts/${b.dataset.del}`);
      this.show('loadouts');
    });
    el.querySelectorAll('select[data-lo]').forEach((s) => s.onchange = async () => {
      const id = s.dataset.lo;
      const l1 = el.querySelector(`select[data-lo="${id}"][data-field="weapon1"]`).value;
      const l2 = el.querySelector(`select[data-lo="${id}"][data-field="weapon2"]`).value;
      await this.net.api('PUT', `/loadouts/${id}`, { weapon1: l1 || null, weapon2: l2 || null });
    });
    el.querySelectorAll('input[data-gr]').forEach((c) => c.onchange = async () => {
      const id = c.dataset.lo;
      const selected = [...el.querySelectorAll(`input[data-lo="${id}"][data-gr]`)].filter((x) => x.checked).map((x) => x.dataset.gr);
      await this.net.api('PUT', `/loadouts/${id}`, { grenades: selected });
    });
    $('create-lo').onclick = async () => {
      const name = $('new-lo-name').value.trim() || 'Loadout';
      const r = await this.net.api('POST', '/loadouts', { name, weapon1: 'scar', weapon2: 'smg', grenades: ['smoke'] });
      if (!r.ok) alert(r.error);
      this.show('loadouts');
    };
    function weaponOptions(codes, cur) {
      return `<option value="">—</option>` + codes.map((c) => `<option value="${c}" ${c === cur ? 'selected' : ''}>${c.toUpperCase()}</option>`).join('');
    }
  }

  // ------------------------------------------------------------------ SHOP
  async renderShop(el) {
    const [shop, inv] = await Promise.all([this.net.api('GET', '/shop'), this.net.api('GET', '/inventory')]);
    const credits = this.profile?.profile?.credits ?? 0;
    const owned = new Set((inv.ok ? inv.data.items : []).map((i) => i.code));
    const items = shop.ok ? shop.data.items : [];
    el.innerHTML = `
      <div class="panel"><h2>ROTATING SHOP — ends ${shop.ok && shop.data.rotation ? new Date(shop.data.rotation.ends_at).toLocaleString() : 'soon'}</h2>
        <div class="dim" style="margin-bottom:12px">Cosmetics only. No pay-to-win (spec 27.3). Your credits: <b class="credits">${credits}</b></div>
        <div class="shop-grid">
          ${items.map((i) => `
            <div class="shop-item ${i.featured ? 'featured' : ''}">
              <div class="swatch"><div class="gun" style="width:70px;height:30px;background:#${((JSON.parse(i.data || '{}').colors || {}).body || '#3f464c').replace('#', '')}"></div></div>
              <div class="s-name">${esc(i.name)}</div>
              <span class="pill ${i.rarity}">${esc(i.rarity)}</span>
              <div class="s-price">${i.price} CR</div>
              ${owned.has(i.code) ? '<button disabled>OWNED</button>' : `<button data-buy="${i.code}" data-price="${i.price}">BUY</button>`}
            </div>`).join('')}
        </div>
        ${!items.length ? '<div class="dim">Shop rotation is empty.</div>' : ''}
      </div>`;
    el.querySelectorAll('[data-buy]').forEach((b) => b.onclick = async () => {
      b.disabled = true; b.textContent = '…';
      const r = await this.net.api('POST', '/shop/purchase', { itemCode: b.dataset.buy });
      if (r.ok) { b.textContent = 'OWNED'; b.disabled = true; }
      else { b.textContent = r.error; setTimeout(() => { b.disabled = false; b.textContent = 'BUY'; }, 1600); }
      this.refreshIdentity();
    });
  }

  // ---------------------------------------------------------------- CAREER
  async renderCareer(el) {
    const [me, board, season, quests] = await Promise.all([
      this.net.api('GET', '/profile/me'),
      this.net.api('GET', '/leaderboard'),
      this.net.api('GET', '/season'),
      this.net.api('GET', '/quests'),
    ]);
    const p = me.data.profile;
    const prog = season.data.progress;
    const rewards = season.data.rewards || [];
    const claimed = new Set(prog ? safeArr(prog.claimed) : []);
    const seasonTop = (board.ok ? board.data.leaderboard : []).slice(0, 15);
    const rank = me.data.rank;
    const questsList = quests.ok ? quests.data : { quests: [], progress: [] };
    const progressByQuest = new Map((questsList.progress || []).map((q) => [q.quest_id + ':' + q.period_key, q]));
    el.innerHTML = `
      <div class="grid-2">
        <div class="panel"><h2>CAREER</h2>
          <table class="list">
            <tr><td>Account level</td><td><b>${p.level}</b></td><td>XP</td><td>${p.xp}</td></tr>
            <tr><td>Credits</td><td><b class="credits">${p.credits}</b></td><td>Rating</td><td>${p.competitive_rating}${rank ? ' (' + esc(rank.tier) + (rank.division ? ' ' + romanize(rank.division) : '') + ')' : ''}</td></tr>
            <tr><td>Victories / Defeats</td><td>${p.victories} / ${p.defeats}</td><td>Eliminations</td><td>${p.eliminations}</td></tr>
            <tr><td>Matches</td><td>${p.matches_played}</td><td>Placement done</td><td>${p.placement_played >= 5 ? 'yes' : p.placement_played + '/5'}</td></tr>
          </table>
        </div>
        <div class="panel"><h2>LEADERBOARD</h2>
          <table class="list"><tr><th>#</th><th>Player</th><th>Rating</th><th>W/L</th></tr>
          ${seasonTop.map((r, i) => `<tr class="${r.username === me.data.user.username ? 'active' : ''}"><td>${i + 1}</td><td>${esc(r.username)}</td><td>${r.competitive_rating}</td><td>${r.victories}/${r.defeats}</td></tr>`).join('')}
          </table>
        </div>
        <div class="panel"><h2>BATTLE PASS — ${esc(season.data.season?.name || 'Season')}</h2>
          <div class="dim">Level ${prog ? prog.level : 0}/50 · XP ${prog ? prog.xp : 0}</div>
          <div class="bp-progress"><div style="width:${prog ? (prog.level / 50) * 100 : 0}%"></div></div>
          <div class="bp-track">
            ${rewards.slice(0, 50).map((r) => `
              <div class="bp-level ${prog && prog.level >= r.level ? 'reached' : ''} ${claimed.has(r.level) ? 'claimed' : ''}">
                <b>${r.level}</b>${r.type === 'item' ? esc((r.item_code || '').split('_').pop()) : r.credits + 'CR'}
                ${prog && prog.level >= r.level && !claimed.has(r.level) ? `<button data-claim="${r.level}">+</button>` : ''}
              </div>`).join('')}
          </div>
        </div>
        <div class="panel"><h2>MISSIONS</h2>
          <table class="list"><tr><th>Mission</th><th>Type</th><th>Progress</th><th>Claim</th></tr>
          ${questsList.quests.map((q) => {
            const pq = progressByQuest.get(q.id + ':' + periodKeyFor(q.type));
            const done = pq?.completed;
            return `<tr><td>${esc(q.title)} <span class="dim">(${esc(q.description)})</span></td><td>${q.type}</td>
              <td>${pq ? pq.progress + '/' + q.condition_value : '0/' + q.condition_value}</td>
              <td>${done && !pq.claimed ? `<button data-claimq="${q.id}">CLAIM</button>` : pq?.claimed ? 'claimed' : ''}</td></tr>`;
          }).join('')}
          </table>
        </div>
      </div>`;
    el.querySelectorAll('[data-claim]').forEach((b) => b.onclick = async () => {
      const r = await this.net.api('POST', `/season/claim/${b.dataset.claim}`);
      if (r.ok) this.show('career'); else alert(r.error);
      this.refreshIdentity();
    });
    el.querySelectorAll('[data-claimq]').forEach((b) => b.onclick = async () => {
      const r = await this.net.api('POST', `/quests/${b.dataset.claimq}/claim`);
      if (r.ok) this.show('career'); else alert(r.error);
      this.refreshIdentity();
    });
    function romanize(n) { return ['', 'I', 'II', 'III'][n || 1]; }
    function safeArr(s) { try { return JSON.parse(s || '[]'); } catch { return []; } }
    function periodKeyFor(type) {
      const now = new Date();
      if (type === 'daily') return 'd' + now.toISOString().slice(0, 10);
      if (type === 'weekly') return 'w' + now.toISOString().slice(0, 8) + '-' + Math.ceil(now.getUTCDate() / 7);
      return 's' + now.getUTCFullYear();
    }
  }

  // ---------------------------------------------------------------- SOCIAL
  async renderSocial(el) {
    const [friends, clans] = await Promise.all([this.net.api('GET', '/friends'), this.net.api('GET', '/clans')]);
    el.innerHTML = `
      <div class="grid-2">
        <div class="panel"><h2>FRIENDS</h2>
          <div class="row" style="margin-bottom:10px">
            <input id="friend-name" placeholder="username" style="flex:1"><button id="add-friend" class="btn-ghost">ADD</button>
          </div>
          <div id="friend-list">${(friends.ok ? friends.data.friends : []).map((f) => `
            <div class="row" style="justify-content:space-between;padding:4px 0">
              <span>${f.online ? '●' : '○'} ${esc(f.username)} ${f.inMatch ? '<span class="dim">(in match)</span>' : ''}</span>
              <button data-pm="${esc(f.username)}" data-id="${f.id}" class="btn-ghost">PM</button>
            </div>`).join('') || '<div class="dim">No friends yet.</div>'}
          </div>
          <div id="friend-requests">${(friends.ok ? friends.data.requests : []).map((r) => `
            <div class="row" style="padding:4px 0"><span>${esc(r.username)}</span>
              <button data-acc="${r.id}">ACCEPT</button><button data-rej="${r.id}">DECLINE</button>
            </div>`).join('')}
          </div>
        </div>
        <div class="panel"><h2>PARTY</h2><div id="party-box"><div class="dim">No party. Invite from your friends list.</div></div></div>
        <div class="panel"><h2>CLANS</h2>
          <div class="row" style="margin-bottom:10px">
            <input id="clan-name" placeholder="name" style="flex:1"><input id="clan-tag" placeholder="TAG" style="width:80px">
            <button id="create-clan" class="btn-ghost">FOUND</button>
          </div>
          <table class="list"><tr><th>Clan</th><th>Tag</th><th>Rating</th><th>W/L</th><th>Members</th></tr>
          ${(clans.ok ? clans.data.clans : []).slice(0, 12).map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(c.tag)}</td><td>${c.rating}</td><td>${c.victories}/${c.defeats}</td><td>${c.member_count}</td></tr>`).join('')}
          </table>
        </div>
        <div class="panel chat-panel"><h2>CHAT</h2>
          <div class="chat-tabs">
            <button data-chat="global" class="active">GLOBAL</button>
            <button data-chat="clan">CLAN</button>
          </div>
          <div class="chat-messages" id="chat-messages"></div>
          <div class="chat-input">
            <input id="chat-text" placeholder="message…" maxlength="300">
            <button id="chat-send" class="btn-ghost">SEND</button>
          </div>
        </div>
      </div>`;
    this.loadChatHistory('global');
    $('add-friend').onclick = async () => {
      const name = $('friend-name').value.trim();
      if (!name) return;
      // find user id via players search: use leaderboard? use friends API by name not available -> use clan? fallback: /api/players lookup
      const r = await this.net.api('GET', '/players/search?q=' + encodeURIComponent(name)).catch(() => null);
      if (r && r.ok && r.data.players.length) {
        await this.net.api('POST', '/friends/request', { userId: r.data.players[0].id });
        this.show('social');
      } else {
        alert('player not found');
      }
    };
    el.querySelectorAll('[data-acc]').forEach((b) => b.onclick = async () => {
      await this.net.api('POST', `/friends/request/${b.dataset.acc}/accept`);
      this.show('social');
    });
    el.querySelectorAll('[data-rej]').forEach((b) => b.onclick = async () => {
      await this.net.api('POST', `/friends/request/${b.dataset.rej}/decline`);
      this.show('social');
    });
    $('create-clan').onclick = async () => {
      const r = await this.net.api('POST', '/clans', { name: $('clan-name').value.trim(), tag: $('clan-tag').value.trim() });
      if (!r.ok) alert(r.error);
      this.show('social');
    };
    el.querySelectorAll('[data-chat]').forEach((b) => b.onclick = () => {
      el.querySelectorAll('[data-chat]').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      this.chatChannel = b.dataset.chat;
      this.loadChatHistory(this.chatChannel === 'clan' ? 'clan' : 'global');
    });
    $('chat-send').onclick = () => this.sendChat();
    $('chat-text').onkeydown = (e) => { if (e.key === 'Enter') this.sendChat(); };
  }

  sendChat() {
    const text = $('chat-text').value.trim();
    if (!text) return;
    $('chat-text').value = '';
    this.net.send('chat:send', { channel: this.chatChannel, text });
  }

  appendChat(channel, fromName, text, mine) {
    const box = $('chat-messages');
    if (!box) return;
    if (this.chatChannel !== channel && !(channel === 'pm')) return;
    const div = document.createElement('div');
    div.className = 'me';
    div.innerHTML = `<span class="from">${esc(fromName)}:</span> ${esc(text)}`;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }

  async loadChatHistory(channel) {
    const r = await this.net.api('GET', '/chat/' + channel).catch(() => null);
    const box = $('chat-messages');
    if (!box) return;
    box.innerHTML = '';
    if (r && r.ok) for (const m of r.data.messages) {
      const div = document.createElement('div');
      div.className = 'me';
      div.innerHTML = `<span class="from">${esc(m.username)}:</span> ${esc(m.content)}`;
      box.appendChild(div);
    }
    box.scrollTop = box.scrollHeight;
  }

  // -------------------------------------------------------------- SETTINGS
  async renderSettings(el) {
    const sens = parseFloat(localStorage.getItem('sg_sens') || '1.0');
    const invert = localStorage.getItem('sg_inverty') === '1';
    const quality = localStorage.getItem('sg_quality') || 'medium';
    el.innerHTML = `
      <div class="panel" style="max-width:560px">
        <h2>SETTINGS</h2>
        <div class="setting-row"><label>Mouse sensitivity (${sens.toFixed(2)}×)</label>
          <input type="range" id="set-sens" min="0.2" max="3" step="0.05" value="${sens}"></div>
        <div class="setting-row"><label>Invert vertical look</label>
          <input type="checkbox" id="set-invert" ${invert ? 'checked' : ''}></div>
        <div class="setting-row"><label>Graphics quality</label>
          <select id="set-quality">
            <option value="low" ${quality === 'low' ? 'selected' : ''}>Low (performance)</option>
            <option value="medium" ${quality === 'medium' ? 'selected' : ''}>Medium</option>
            <option value="high" ${quality === 'high' ? 'selected' : ''}>High (shadows ×2)</option>
          </select></div>
        <div class="setting-row"><label>Sound</label>
          <input type="checkbox" id="set-audio" checked></div>
        <div class="dim" style="margin-top:14px">PC controls: mouse look · LMB fire · RMB aim · WASD/ZQSD move · Space jump · Ctrl crouch · Shift run · R reload · E interact · 1/2 weapons · G grenade · Esc menu. Touch layout is fixed for now (repositioning is a roadmap item).</div>
      </div>`;
    $('set-sens').oninput = (e) => {
      localStorage.setItem('sg_sens', e.target.value);
      e.target.closest('.setting-row').querySelector('label').textContent = 'Mouse sensitivity (' + parseFloat(e.target.value).toFixed(2) + '×)';
    };
    $('set-invert').onchange = (e) => localStorage.setItem('sg_inverty', e.target.checked ? '1' : '0');
    $('set-quality').onchange = (e) => { localStorage.setItem('sg_quality', e.target.value); };
  }

  // ------------------------------------------------------------------ NEWS
  async renderNews(el) {
    const r = await this.net.api('GET', '/news');
    el.innerHTML = `<div class="panel" style="max-width:720px"><h2>NEWS</h2>
      ${(r.ok ? r.data.news : []).map((n) => `<div class="news-item">
        <div class="n-title">${esc(n.title)}</div>
        <div class="n-date">${new Date(n.created_at).toLocaleString()}</div>
        <div class="n-body">${esc(n.body)}</div>
      </div>`).join('') || '<div class="dim">No news yet.</div>'}
    </div>`;
  }
}
