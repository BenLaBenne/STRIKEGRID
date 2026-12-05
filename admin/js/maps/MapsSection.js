// STRIKEGRID - admin/js/maps/MapsSection.js
// Map management: list, versions (immutable published history), launch editor.

export async function render(el, { api }) {
  el.innerHTML = `
    <h1>MAPS &amp; EDITOR</h1>
    <div class="row">
      <input id="new-map-name" placeholder="new map name" style="width:220px">
      <button class="btn ok" id="create-map">CREATE MAP</button>
    </div>
    <div id="maps-list"></div>
    <div id="versions-list"></div>`;
  const mapsList = $('maps-list');
  const versionsList = $('versions-list');

  async function loadMaps() {
    const r = await api('GET', '/admin/maps');
    if (!r.ok) { mapsList.innerHTML = '<div class="err">' + r.error + '</div>'; return; }
    mapsList.innerHTML = `<table class="list"><tr><th>ID</th><th>Name</th><th>Versions</th><th>Published</th><th>Created</th><th></th></tr>
      ${r.data.maps.map((m) => `<tr>
        <td>${m.id}</td><td>${esc(m.name)}</td><td>${m.versions}</td>
        <td>${m.published_version ? 'v' + m.published_version : '<span class="dim">none</span>'}</td>
        <td class="dim">${new Date(m.created_at).toLocaleDateString()}</td>
        <td><button class="btn" data-versions="${m.id}">VERSIONS</button>
            <button class="btn ok" data-edit="${m.id}">EDITOR</button></td>
      </tr>`).join('')}</table>`;
    mapsList.querySelectorAll('[data-versions]').forEach((b) => b.onclick = () => loadVersions(b.dataset.versions));
    mapsList.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => launchEditor(b.dataset.edit));
  }

  async function loadVersions(mapId) {
    const r = await api('GET', '/admin/maps/' + mapId + '/versions');
    if (!r.ok) { versionsList.innerHTML = '<div class="err">' + r.error + '</div>'; return; }
    versionsList.innerHTML = `
      <div class="panel" style="margin-top:12px"><h3>Versions</h3>
      <table class="list"><tr><th>Version</th><th>Status</th><th>Published</th><th>By</th><th>Validation</th><th></th></tr>
      ${r.data.versions.map((v) => `<tr>
        <td>v${v.version}</td><td>${v.status}</td>
        <td>${v.published_at ? new Date(v.published_at).toLocaleString() : '—'}</td>
        <td>${esc(v.published_by_name || '—')}</td>
        <td>${v.validation && v.validation.ok ? 'valid' : (v.validation?.errors?.[0] || 'unknown')}</td>
        <td>
          <button class="btn" data-load="${v.id}">LOAD IN EDITOR</button>
          ${v.status === 'published' ? `<button class="btn danger" data-unpub="${v.id}">UNPUBLISH</button>` : `<button class="btn ok" data-pub="${v.id}">PUBLISH</button>`}
        </td></tr>`).join('')}</table>
      </div>`;
    versionsList.querySelectorAll('[data-pub]').forEach((b) => b.onclick = async () => {
      const res = await api('POST', '/admin/map-versions/' + b.dataset.pub + '/publish');
      alert(res.ok && res.data.ok ? 'published - validation passed' : (res.ok ? 'validation FAILED: ' + res.data.errors.join('; ') : res.error));
      loadMaps(); loadVersions(mapId);
    });
    versionsList.querySelectorAll('[data-unpub]').forEach((b) => b.onclick = async () => {
      await api('POST', '/admin/map-versions/' + b.dataset.unpub + '/unpublish');
      loadMaps(); loadVersions(mapId);
    });
    versionsList.querySelectorAll('[data-load]').forEach((b) => b.onclick = () => launchEditor(mapId, b.dataset.load));
  }

  $('create-map').onclick = async () => {
    const name = $('new-map-name').value.trim();
    if (!name) { alert('name required'); return; }
    const r = await api('POST', '/admin/maps', { name, description: '' });
    if (r.ok) { alert('map created - open the editor to build it'); loadMaps(); }
    else alert(r.error);
  };

  async function launchEditor(mapId, versionId) {
    const { openEditor } = await import('../map-editor/MapEditor.js');
    await openEditor({ api, mapId, versionId });
    loadMaps();
  }

  await loadMaps();
}

const $ = (id) => document.getElementById(id);
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
