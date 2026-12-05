// STRIKEGRID - admin/js/news/News.js
const $ = (id) => document.getElementById(id);

export async function render(el, { api }) {
  const r = await api('GET', '/admin/news');
  el.innerHTML = `
    <h1>NEWS</h1>
    <div class="panel">
      <div class="row"><input id="n-title" placeholder="title" style="width:260px"></div>
      <div class="row"><textarea id="n-body" rows="4" style="width:100%"></textarea></div>
      <div class="row"><label><input type="checkbox" id="n-pub"> publish immediately</label>
        <button class="btn ok" id="n-create">CREATE</button></div>
    </div>
    <table class="list"><tr><th>Title</th><th>Published</th><th>When</th><th></th></tr>
    ${r.ok ? r.data.news.map((n) => `<tr>
      <td>${esc(n.title)}</td><td>${n.published ? 'yes' : 'no'}</td><td class="dim">${new Date(n.created_at).toLocaleString()}</td>
      <td><button class="btn" data-toggle="${n.id}" data-cur="${n.published}">${n.published ? 'UNPUBLISH' : 'PUBLISH'}</button></td>
    </tr>`).join('') : '<tr><td colspan=4 class="dim">none</td></tr>'}</table>`;
  $('n-create').onclick = async () => {
    const res = await api('POST', '/admin/news', { title: $('n-title').value, body: $('n-body').value, publish: $('n-pub').checked });
    if (res.ok) render(el, { api }); else alert(res.error);
  };
  el.querySelectorAll('[data-toggle]').forEach((b) => b.onclick = async () => {
    const cur = b.dataset.cur === 'true' || b.dataset.cur === '1';
    await api('PUT', '/admin/news/' + b.dataset.toggle, { published: !cur });
    render(el, { api });
  });
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
