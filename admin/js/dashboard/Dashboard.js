// STRIKEGRID - admin/js/dashboard/Dashboard.js

export async function render(el, { api }) {
  const r = await api('GET', '/admin/dashboard');
  if (!r.ok) { el.innerHTML = '<div class="err">failed: ' + r.error + '</div>'; return; }
  const d = r.data;
  const matches = await api('GET', '/admin/matches');
  const live = matches.ok ? matches.data.live : [];
  el.innerHTML = `
    <h1>DASHBOARD</h1>
    <div class="stat-grid">
      <div class="stat"><b>${d.online}</b><span>ONLINE</span></div>
      <div class="stat"><b>${d.registered}</b><span>ACCOUNTS</span></div>
      <div class="stat"><b>${d.activeMatches}</b><span>LIVE MATCHES</span></div>
      <div class="stat"><b>${d.queue}</b><span>IN QUEUE</span></div>
      <div class="stat"><b>${d.matchesToday}</b><span>MATCHES 24H</span></div>
      <div class="stat"><b>${d.openReports}</b><span>OPEN REPORTS</span></div>
      <div class="stat"><b>${d.activeSanctions}</b><span>ACTIVE SANCTIONS</span></div>
      <div class="stat"><b>${d.antiCheat24h}</b><span>ANTI-CHEAT 24H</span></div>
    </div>
    <div class="panel" style="margin-top:14px">
      <div class="dim">Season: <b>${d.season ? d.season.name + ' (#' + d.season.number + ')' : 'none'}</b>
      ${d.season ? ' · ends ' + new Date(d.season.ends_at).toLocaleString() : ''}</div>
    </div>
    <div class="panel">
      <h3>LIVE MATCHES</h3>
      ${live.length ? `<table class="list"><tr><th>ID</th><th>Mode</th><th>Map</th><th>Phase</th><th>Round</th><th>Score</th><th>Players</th><th>Spectators</th></tr>
      ${live.map((m) => `<tr><td>${m.id}</td><td>${m.mode}</td><td>${m.map}</td><td>${m.phase}</td><td>${m.round}</td><td>${m.scores.join(':')}</td><td>${m.players.map((p) => p.name + (p.isBot ? ' (bot)' : '')).join(' vs ')}</td><td>${m.spectators}</td></tr>`).join('')}</table>` : '<div class="dim">no live matches</div>'}
    </div>`;
}
