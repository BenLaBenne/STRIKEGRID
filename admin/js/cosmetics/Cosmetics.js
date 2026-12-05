// STRIKEGRID - admin/js/cosmetics/Cosmetics.js
const $ = (id) => document.getElementById(id);

export async function render(el, { api }) {
  const r = await api('GET', '/admin/cosmetics');
  if (!r.ok) { el.innerHTML = '<div class="err">' + r.error + '</div>'; return; }
  el.innerHTML = `
    <h1>COSMETICS</h1>
    <div class="panel">
      <div class="row">
        <input id="ci-code" placeholder="code (skin_player_x)" style="width:180px">
        <input id="ci-name" placeholder="name" style="width:180px">
        <select id="ci-type"><option value="skin_player">skin_player</option><option value="skin_weapon">skin_weapon</option><option value="emote">emote</option><option value="title">title</option></select>
        <select id="ci-rarity"><option>common</option><option>rare</option><option>super</option><option>epic</option><option>mythic</option><option>legendary</option></select>
        <input id="ci-price" type="number" placeholder="price" style="width:90px">
        <button class="btn ok" id="ci-create">CREATE</button>
      </div>
      <div class="hint">Rarity is collection-only presentation. Skins never change hitboxes or weapon performance (spec 6.5, 6.8).</div>
    </div>
    <table class="list"><tr><th>Code</th><th>Name</th><th>Type</th><th>Rarity</th><th>Price</th><th>Enabled</th><th></th></tr>
      ${r.data.items.map((i) => `<tr>
        <td><code>${i.code}</code></td><td>${esc(i.name)}</td><td>${i.type}</td><td>${i.rarity}</td><td>${i.price}</td>
        <td>${i.enabled ? 'yes' : 'no'}</td>
        <td><button class="btn" data-toggle="${i.code}" data-cur="${i.enabled}">${i.enabled ? 'DISABLE' : 'ENABLE'}</button></td>
      </tr>`).join('')}</table>`;
  $('ci-create').onclick = async () => {
    const res = await api('POST', '/admin/cosmetics', {
      code: $('ci-code').value.trim(), name: $('ci-name').value.trim(),
      type: $('ci-type').value, rarity: $('ci-rarity').value, price: parseInt($('ci-price').value || '0', 10),
      data: {},
    });
    alert(res.ok ? 'created' : res.error);
    if (res.ok) render(el, { api });
  };
  el.querySelectorAll('[data-toggle]').forEach((b) => b.onclick = async () => {
    await api('PUT', '/admin/cosmetics/' + b.dataset.toggle, { enabled: b.dataset.cur !== 'true' && b.dataset.cur !== '1' ? true : false });
    render(el, { api });
  });
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
