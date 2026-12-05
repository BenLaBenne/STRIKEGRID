// STRIKEGRID - admin/js/main.js
// Admin SPA: auth (server-verified permissions), section routing. Every
// button here is cosmetic - the server re-checks permissions per route
// (spec 15.2).

import { api, token, setToken, user, setUser } from './core/api.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- login
$('admin-login-btn').onclick = async () => {
  const r = await api('POST', '/auth/login', { username: $('admin-user').value.trim(), password: $('admin-pass').value });
  if (!r.ok) { $('admin-login-err').textContent = r.error; return; }
  const me = await api('GET', '/auth/me');
  if (!me.ok) { $('admin-login-err').textContent = 'session failed'; return; }
  const role = me.data.user.role;
  if (role === 'player') { $('admin-login-err').textContent = 'this account has no admin role'; return; }
  setToken(r.data.token);
  setUser(me.data.user);
  openApp();
};

function openApp() {
  $('admin-login').hidden = true;
  $('admin-app').hidden = false;
  $('admin-who').textContent = `${user().username} · ${user().role}`;
  document.querySelectorAll('#admin-nav button').forEach((b) => {
    b.onclick = () => showSection(b.dataset.section);
  });
  showSection('dashboard');
}

$('admin-logout').onclick = () => { location.reload(); };

// ---------------------------------------------------------------- sections
async function showSection(name) {
  document.querySelectorAll('#admin-nav button').forEach((b) => b.classList.toggle('active', b.dataset.section === name));
  const el = $('admin-content');
  el.innerHTML = '<div class="dim">Loading…</div>';
  try {
    const mod = {
      dashboard: () => import('./dashboard/Dashboard.js'),
      players: () => import('./players/Players.js'),
      maps: () => import('./maps/MapsSection.js'),
      weapons: () => import('./weapons/Weapons.js'),
      cosmetics: () => import('./cosmetics/Cosmetics.js'),
      shop: () => import('./shop/Shop.js'),
      seasons: () => import('./seasons/Seasons.js'),
      moderation: () => import('./moderation/Moderation.js'),
      news: () => import('./news/News.js'),
      settings: () => import('./settings/Settings.js'),
      admins: () => import('./admins/Admins.js'),
      audit: () => import('./audit/Audit.js'),
    }[name];
    if (!mod) { el.innerHTML = '<div class="dim">unknown section</div>'; return; }
    const { render } = await mod();
    await render(el, { api, showSection });
  } catch (e) {
    el.innerHTML = `<div class="err">Failed: ${escapeHtml(String(e.message || e))}</div>`;
  }
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// stored session auto-login
if (token()) {
  const me = await api('GET', '/auth/me').catch(() => null);
  if (me && me.ok && me.data.user.role !== 'player') { setUser(me.data.user); openApp(); }
  else if (token()) { /* invalid */ }
}
