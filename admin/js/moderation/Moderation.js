// STRIKEGRID - admin/js/moderation/Moderation.js
// Reports queue + sanctions + anti-cheat signals + appeals (spec 14).
export async function render(el, { api }) {
  const [reports, sanctions, anticheat] = await Promise.all([
    api('GET', '/admin/reports'), api('GET', '/admin/sanctions'), api('GET', '/admin/anti-cheat'),
  ]);
  el.innerHTML = `
    <h1>REPORTS &amp; MODERATION</h1>
    <div class="panel"><h3>Open reports</h3>
      <table class="list"><tr><th>ID</th><th>Reporter</th><th>Reported</th><th>Reason</th><th>Details</th><th>When</th><th></th></tr>
      ${reports.ok ? reports.data.reports.map((r) => `<tr>
        <td>${r.id}</td><td>${esc(r.reporter || '—')}</td><td>${esc(r.reported || '—')}</td>
        <td>${r.reason}</td><td>${esc((r.details || '').slice(0, 60))}</td><td class="dim">${new Date(r.created_at).toLocaleString()}</td>
        <td><button class="btn" data-res="${r.id}:dismissed">DISMISS</button> <button class="btn danger" data-res="${r.id}:actioned">ACTIONED</button></td>
      </tr>`).join('') : '<tr><td colspan=7 class="dim">none</td></tr>'}</table>
      <div class="hint">A single report is a signal, never a proof (spec 14.2). Verify via sanctions history and anti-cheat signals before acting.</div>
    </div>
    <div class="panel"><h3>Active sanctions</h3>
      <table class="list"><tr><th>User</th><th>Type</th><th>Reason</th><th>Status</th><th>Expires</th><th>Appeal</th><th></th></tr>
      ${sanctions.ok ? sanctions.data.sanctions.map((s) => `<tr>
        <td>${esc(s.username || s.user_id)}</td><td>${s.type}</td><td>${esc(s.reason)}</td><td>${s.status}</td>
        <td>${s.expires_at ? new Date(s.expires_at).toLocaleString() : '—'}</td>
        <td>${s.appeal_status}</td>
        <td>
          <button class="btn" data-appeal="${s.id}:upheld">UPHOLD</button>
          <button class="btn ok" data-appeal="${s.id}:overturned">OVERTURN</button>
        </td></tr>`).join('') : '<tr><td colspan=7 class="dim">none</td></tr>'}</table>
    </div>
    <div class="panel"><h3>Anti-cheat signals (24h window shown)</h3>
      <table class="list"><tr><th>User</th><th>Type</th><th>Severity</th><th>Details</th><th>When</th></tr>
      ${anticheat.ok ? anticheat.data.events.map((e) => `<tr>
        <td>${esc(e.username || e.user_id || '—')}</td><td>${e.type}</td><td>${e.severity}</td><td class="dim">${esc((e.details || '').slice(0, 90))}</td>
        <td class="dim">${new Date(e.created_at).toLocaleString()}</td></tr>`).join('') : '<tr><td colspan=5 class="dim">none</td></tr>'}</table>
      <div class="hint">Automatic detections are signals, not proof. Permanent bans require OWNER human validation (enforced by the server).</div>
    </div>`;
  el.querySelectorAll('[data-res]').forEach((b) => b.onclick = async () => {
    const [id, res] = b.dataset.res.split(':');
    await api('POST', '/admin/reports/' + id + '/handle', { resolution: res });
    render(el, { api });
  });
  el.querySelectorAll('[data-appeal]').forEach((b) => b.onclick = async () => {
    const [id, decision] = b.dataset.appeal.split(':');
    const res = await api('POST', '/admin/appeals/' + id, { decision });
    alert(res.ok ? 'appeal ' + decision : res.error);
    render(el, { api });
  });
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
