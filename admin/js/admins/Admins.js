// STRIKEGRID - admin/js/admins/Admins.js (OWNER only)
export async function render(el, { api }) {
  const r = await api('GET', '/admin/admins');
  if (!r.ok) { el.innerHTML = '<div class="err">' + r.error + ' (owner only)</div>'; return; }
  const roles = ['player', 'moderator', 'admin'];
  el.innerHTML = `
    <h1>ADMINS &amp; PERMISSIONS</h1>
    <div class="hint" style="margin-bottom:10px">OWNER has full control and is the only role that can assign roles and validate permanent bans. Role changes are audit-logged.</div>
    <table class="list"><tr><th>ID</th><th>Username</th><th>Role</th><th>Status</th><th></th></tr>
    ${r.data.admins.map((a) => `<tr>
      <td>${a.id}</td><td>${esc(a.username)}</td><td>${a.role}</td><td>${a.account_status}</td>
      <td>${a.role !== 'owner' ? `<select data-role="${a.id}">${roles.map((rr) => `<option value="${rr}" ${a.role === rr ? 'selected' : ''}>${rr}</option>`).join('')}</select>
        <button class="btn" data-saverole="${a.id}">SET</button>` : '<span class="dim">protected</span>'}</td>
    </tr>`).join('')}</table>
    <div class="panel"><h3>Permission matrix</h3>
      <table class="list"><tr><th>Role</th><th>Permissions</th></tr>
      ${Object.entries(groupPerms(r.data.permissions)).map(([role, perms]) => `<tr><td>${role}</td><td>${perms.map((p) => `<code>${p}</code>`).join(' ')}</td></tr>`).join('')}
      </table></div>`;
  el.querySelectorAll('[data-saverole]').forEach((b) => b.onclick = async () => {
    const id = b.dataset.saverole;
    const role = el.querySelector(`select[data-role="${id}"]`).value;
    const res = await api('PUT', '/admin/admins/' + id + '/role', { role });
    alert(res.ok ? 'role updated (logged)' : res.error);
    render(el, { api });
  });
}
function groupPerms(list) {
  const byRole = {};
  for (const p of list) { (byRole[p.role] = byRole[p.role] || []).push(p.permission); }
  return byRole;
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
