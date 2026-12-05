// STRIKEGRID - admin/js/settings/Settings.js
// Runtime settings (spec 15.4) - hot reloaded into the live engine.
const $ = (id) => document.getElementById(id);

export async function render(el, { api }) {
  const r = await api('GET', '/admin/settings');
  if (!r.ok) { el.innerHTML = '<div class="err">' + r.error + '</div>'; return; }
  const labels = {
    reconnect_window_s: 'Reconnection window (s)',
    spectator_delay_s: 'Spectator delay (s, server-side)',
    tick_rate: 'Server tick (Hz)',
    clan_max_size: 'Max clan size',
    chat_min_interval_ms: 'Chat min interval (ms)',
    chat_max_length: 'Chat max length',
    chat_mute_default_minutes: 'Default mute duration (min)',
    base_health: 'Base health (HP)',
    base_armor: 'Base armor',
    armor_absorb_ratio: 'Armor absorb ratio',
    round_time_s: 'Round time (s)',
    bot_fallback_after_s: 'Bot fallback after (s, classic only)',
    bot_reaction_ms: 'Bot reaction (ms)',
    bot_accuracy: 'Bot accuracy (0-1)',
    bot_decision_ms: 'Bot decision (ms)',
    bot_speed_factor: 'Bot speed factor',
    starting_credits: 'Starting credits',
    shop_rotation_hours: 'Shop rotation (h)',
    max_login_attempts_per_15min: 'Login attempts / 15 min',
    max_ws_messages_per_s: 'WS messages / s per user',
  };
  el.innerHTML = `
    <h1>SETTINGS</h1>
    <div class="panel">
      ${Object.entries(r.data.settings).map(([k, v]) => `
        <div class="row"><label style="width:280px">${labels[k] || k}</label>
        <input type="number" step="0.01" data-set="${k}" value="${v}" style="width:110px"></div>`).join('')}
      <div class="row"><button class="btn ok" id="set-save">SAVE ALL (hot-reload)</button></div>
      <div class="hint">Settings apply immediately to new matches, chat limits and spectators. Weapon stats live in the WEAPONS section.</div>
    </div>`;
  $('set-save').onclick = async () => {
    const body = {};
    el.querySelectorAll('[data-set]').forEach((inp) => { body[inp.dataset.set] = parseFloat(inp.value); });
    const res = await api('PUT', '/admin/settings', body);
    alert(res.ok ? 'saved: ' + Object.keys(res.data.applied).length + ' settings' : res.error);
  };
}
