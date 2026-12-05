// STRIKEGRID - admin/js/shop/Shop.js
const $ = (id) => document.getElementById(id);

export async function render(el, { api }) {
  const items = await api('GET', '/admin/cosmetics');
  const shop = await api('GET', '/admin/shop');
  if (!items.ok) { el.innerHTML = '<div class="err">' + items.error + '</div>'; return; }
  el.innerHTML = `
    <h1>SHOP ROTATIONS</h1>
    <div class="panel">
      <h3>New rotation</h3>
      <div class="row"><label>hours <input id="rot-hours" type="number" value="24" style="width:70px"></label></div>
      <div class="row" id="rot-offers">
        ${items.data.items.slice(0, 12).map((i) => `
          <label class="row"><input type="checkbox" data-code="${i.code}" data-price="${i.price}"> ${esc(i.name)} <input type="number" data-pricein="${i.code}" value="${i.price}" style="width:80px"> <input type="checkbox" data-featured="${i.code}"> featured</label>`).join('')}
      </div>
      <div class="row"><button class="btn ok" id="rot-create">ACTIVATE NEW ROTATION</button></div>
    </div>
    <h3>History</h3>
    ${shop.ok ? shop.data.rotations.map((r) => `
      <div class="panel">
        <div class="dim">#${r.id} · ${r.active ? '<b>ACTIVE</b> · ' : ''}${new Date(r.starts_at).toLocaleString()} → ${new Date(r.ends_at).toLocaleString()} · ${r.items.length} offers</div>
        <table class="list"><tr><th>Item</th><th>Price</th><th>Featured</th><th>Rarity</th></tr>
        ${r.items.map((si) => `<tr><td>${esc(si.name)}</td><td>${si.price}</td><td>${si.featured ? 'yes' : ''}</td><td>${si.rarity}</td></tr>`).join('')}
        </table>
      </div>`).join('') : '<div class="dim">none</div>'}`;
  $('rot-create').onclick = async () => {
    const offers = [];
    el.querySelectorAll('input[data-code]').forEach((cb) => {
      if (cb.checked) {
        const code = cb.dataset.code;
        const priceIn = el.querySelector(`input[data-pricein="${code}"]`);
        const feat = el.querySelector(`input[data-featured="${code}"]`);
        offers.push({ itemCode: code, price: parseInt(priceIn?.value || cb.dataset.price, 10) || 0, featured: !!feat?.checked });
      }
    });
    const res = await api('POST', '/admin/shop/rotation', { hours: parseInt($('rot-hours').value, 10) || 24, offers });
    alert(res.ok ? 'rotation activated (previous deactivated)' : res.error);
    if (res.ok) render(el, { api });
  };
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
