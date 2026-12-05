// STRIKEGRID - admin/js/players/Players.js
// Player management: search, detail, sanctions (mute/suspend/warn; ban =
// OWNER only, human validation), gifts, sanction lifting.

export async function render(el, { api }) {
  el.innerHTML = `
    <h1>PLAYERS</h1>
    <div class="row"><input id="pq" placeholder="search username…"><button class="btn" id="pq-go">SEARCH</button></div>
    <div id="players-list"></div>
    <div id="player-detail"></div>`;
  const list = $('players-list');
  const detail = $('player-detail');
  $('pq-go').onclick = () => load($('pq').value.trim());
  $('pq').onkeydown = (e) => { if (e.key === 'Enter') load($('pq').value.trim()); };

  async function load(q = '') {
    const r = await api('GET', '/admin/players?q=' + encodeURIComponent(q));
    if (!r.ok) { list.innerHTML = '<div class="err">' + r.error + '</div>'; return; }
    list.innerHTML = `<table class="list"><tr><th>ID</th><th>Username</th><th>Role</th><th>Status</th><th>Level</th><th>Credits</th><th>Rating</th><th>W/L</th><th></th></tr>
      ${r.data.players.map((p) => `<tr>
        <td>${p.id}</td><td>${esc(p.username)}</td><td>${p.role}</td><td>${p.account_status}</td>
        <td>${p.level ?? '—'}</td><td>${p.credits ?? '—'}</td><td>${p.competitive_rating ?? '—'}</td>
        <td>${p.victories ?? 0}/${p.defeats ?? 0}</td>
        <td><button class="btn" data-open="${p.id}">VIEW</button></td></tr>`).join('')}</table>`;
    list.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => showDetail(b.dataset.open));
  }

  async function showDetail(id) {
    const r = await api('GET', '/admin/players/' + id);
    if (!r.ok) { detail.innerHTML = '<div class="err">' + r.error + '</div>'; return; }
    const p = r.data.player;
    detail.innerHTML = `
      <div class="panel" style="margin-top:14px">
        <h3>${esc(p.username)} — ${p.role} · ${p.account_status}</h3>
        <div class="dim">Created ${p.created_at} · last login ${p.last_login || 'never'} · XP ${p.xp}</div>
        <table class="list"><tr><th>Stat</th><th>Value</th><th>Stat</th><th>Value</th></tr>
          <tr><td>Level</td><td>${p.level}</td><td>Credits</td><td>${p.credits}</td></tr>
          <tr><td>Matches</td><td>${p.matches_played}</td><td>Eliminations</td><td>${p.eliminations}</td></tr>
          <tr><td>Rating</td><td>${p.competitive_rating}</td><td>W/L</td><td>${p.victories}/${p.defeats}</td></tr>
        </table>
        <div class="row" style="margin-top:10px">
          <input id="san-reason" placeholder="reason" style="flex:1">
          <input id="san-minutes" type="number" placeholder="minutes" style="width:90px">
          <button class="btn" data-san="warning">WARN</button>
          <button class="btn" data-san="mute">MUTE</button>
          <button class="btn" data-san="suspension">SUSPEND</button>
          <button class="btn danger" data-san="ban">BAN (owner)</button>
          <button class="btn" id="lift">LIFT ALL</button>
        </div>
        <div class="row">
          <input id="gift-credits" type="number" placeholder="credits" style="width:110px">
          <input id="gift-item" placeholder="item code" style="width:160px">
          <button class="btn ok" id="gift-send">GIFT</button>
        </div>
        <h3>Sanctions</h3>
        <table class="list"><tr><th>Type</th><th>Reason</th><th>Status</th><th>Expires</th></tr>
          ${r.data.sanctions.map((s) => `<tr><td>${s.type}</td><td>${esc(s.reason)}</td><td>${s.status}</td><td>${s.expires_at || '—'}</td></tr>`).join('') || '<tr><td colspan=4 class="dim">none</td></tr>'}
        </table>
        <h3>Recent matches</h3>
        <table class="list"><tr><th>Match</th><th>Mode</th><th>Result</th><th>XP</th><th>When</th></tr>
          ${r.data.matches.map((m) => `<tr><td>${m.id}</td><td>${m.mode}</td><td>${m.result || '—'}</td><td>${m.xp_gained}</td><td>${m.created_at}</td></tr>`).join('') || '<tr><td colspan=5 class="dim">none</td></tr>'}
        </table>
      </div>`;
    detail.querySelectorAll('[data-san]').forEach((b) => b.onclick = async () => {
      const body = { type: b.dataset.san, reason: detail.querySelector('#san-reason').value, durationMinutes: parseInt(detail.querySelector('#san-minutes').value || '0', 10) };
      const res = await api('POST', `/admin/players/${id}/sanction`, body);
      alert(res.ok ? 'sanction applied' : res.error);
      if (res.ok) showDetail(id);
    });
    detail.querySelector('#lift').onclick = async () => {
      const res = await api('POST', `/admin/players/${id}/lift`);
      alert(res.ok ? 'lifted' : res.error);
      showDetail(id);
    };
    detail.querySelector('#gift-send').onclick = async () => {
      const res = await api('POST', `/admin/players/${id}/gift`, {
        credits: parseInt(detail.querySelector('#gift-credits').value || '0', 10) || 0,
        itemCode: detail.querySelector('#gift-item').value.trim() || undefined,
      });
      alert(res.ok ? 'gift granted (logged)' : res.error);
    };
  }

  await load('');
}

const $ = (id) => document.getElementById(id);
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
