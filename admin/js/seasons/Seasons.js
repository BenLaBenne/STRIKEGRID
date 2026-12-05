// STRIKEGRID - admin/js/seasons/Seasons.js
const $ = (id) => document.getElementById(id);

export async function render(el, { api }) {
  const r = await api('GET', '/admin/seasons');
  if (!r.ok) { el.innerHTML = '<div class="err">' + r.error + '</div>'; return; }
  el.innerHTML = `
    <h1>SEASONS &amp; BATTLE PASS</h1>
    <div class="panel">
      <div class="row">
        <input id="se-number" type="number" placeholder="number" style="width:80px">
        <input id="se-name" placeholder="season name" style="width:220px">
        <input id="se-days" type="number" value="90" style="width:70px"> days
        <button class="btn ok" id="se-create">CREATE (50 levels)</button>
      </div>
      <div class="hint">Battle pass: 50 levels, XP per level configurable. Status flow: draft → scheduled → active → ended. Only one season is active at a time; activating a new one ends the current.</div>
    </div>
    <table class="list"><tr><th>#</th><th>Name</th><th>Status</th><th>Starts</th><th>Ends</th><th>Levels</th><th>XP/level</th><th></th></tr>
    ${r.data.seasons.map((s) => `<tr>
      <td>${s.number}</td><td>${esc(s.name)}</td><td>${s.status}</td>
      <td>${s.starts_at ? new Date(s.starts_at).toLocaleDateString() : '—'}</td>
      <td>${s.ends_at ? new Date(s.ends_at).toLocaleDateString() : '—'}</td>
      <td>${s.levels}</td><td>${s.xp_per_level}</td>
      <td>${['draft', 'scheduled'].includes(s.status) ? `<button class="btn ok" data-activate="${s.id}">ACTIVATE</button>` : ''}
          ${s.status === 'active' ? `<button class="btn danger" data-end="${s.id}">END</button>` : ''}</td>
    </tr>`).join('')}</table>`;
  $('se-create').onclick = async () => {
    const res = await api('POST', '/admin/seasons', { number: parseInt($('se-number').value, 10), name: $('se-name').value.trim(), days: parseInt($('se-days').value, 10) });
    alert(res.ok ? 'season created (scheduled) with 50 reward levels' : res.error);
    if (res.ok) render(el, { api });
  };
  el.querySelectorAll('[data-activate]').forEach((b) => b.onclick = async () => {
    await api('POST', '/admin/seasons/' + b.dataset.activate + '/status', { status: 'active' });
    render(el, { api });
  });
  el.querySelectorAll('[data-end]').forEach((b) => b.onclick = async () => {
    await api('POST', '/admin/seasons/' + b.dataset.end + '/status', { status: 'ended' });
    render(el, { api });
  });
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
