// STRIKEGRID - admin/js/audit/Audit.js
export async function render(el, { api }) {
  const r = await api('GET', '/admin/audit-logs');
  el.innerHTML = `
    <h1>AUDIT LOGS</h1>
    <table class="list"><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr>
    ${r.ok ? r.data.logs.map((l) => `<tr>
      <td class="dim">${new Date(l.created_at).toLocaleString()}</td>
      <td>${esc(l.username || l.actor_id || 'system')}</td>
      <td>${esc(l.action)}</td><td>${esc(l.target || '—')}</td>
      <td class="dim">${esc((l.details || '').slice(0, 120))}</td>
    </tr>`).join('') : '<tr><td colspan=5 class="dim">no permission or empty logs</td></tr>'}</table>`;
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
