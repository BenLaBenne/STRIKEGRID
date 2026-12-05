// STRIKEGRID - admin/js/weapons/Weapons.js
// Live weapon balancing (spec 6.1): params editable, every change audited to
// weapon_stats and hot-reloaded into the running match engine.

const NUM_FIELDS = ['damage', 'rateOfFire', 'magazineSize', 'reserveAmmo', 'reloadTime', 'range', 'falloffStart',
  'damageFalloff', 'recoil', 'spread', 'adsSpread', 'projectileSpeed', 'headMultiplier', 'zoom', 'pellets'];

export async function render(el, { api }) {
  const r = await api('GET', '/admin/weapons');
  if (!r.ok) { el.innerHTML = '<div class="err">' + r.error + '</div>'; return; }
  const weapons = r.data.weapons;
  el.innerHTML = `
    <h1>WEAPONS</h1>
    <div class="dim" style="margin-bottom:10px">Values are proposals to be balanced by testing (spec section 26). Changes hot-reload into live matches and are fully audited.</div>
    ${weapons.map((w) => `
      <div class="panel">
        <h3>${esc(w.name)} <code>${w.code}</code> · ${w.category} · ${w.fireMode} · ${w.fireType}
          <label class="row" style="float:right"><input type="checkbox" data-en="${w.code}" ${w.enabled ? 'checked' : ''}> enabled</label>
        </h3>
        <div class="row">
          ${NUM_FIELDS.map((f) => `<label>${f}<br><input type="number" step="0.01" data-f="${f}" data-w="${w.code}" value="${round(w[f] ?? 0)}" style="width:86px"></label>`).join('')}
        </div>
        <div class="row"><button class="btn ok" data-save="${w.code}">SAVE ${w.name.toUpperCase()}</button></div>
      </div>`).join('')}`;
  el.querySelectorAll('[data-save]').forEach((b) => b.onclick = async () => {
    const code = b.dataset.save;
    const params = {};
    el.querySelectorAll(`input[data-w="${code}"]`).forEach((inp) => { params[inp.dataset.f] = parseFloat(inp.value); });
    const enabled = el.querySelector(`input[data-en="${code}"]`)?.checked;
    const res = await api('PUT', '/admin/weapons/' + code, { params, enabled });
    alert(res.ok ? 'saved + hot-reloaded (audited)' : res.error);
  });
}

function round(v) { return Math.round(v * 100) / 100; }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
