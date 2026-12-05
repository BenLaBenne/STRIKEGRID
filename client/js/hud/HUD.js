// STRIKEGRID - client/js/hud/HUD.js
// In-match HUD: health/armor/ammo, BO3 pips, timer, sudden death, killfeed,
// hitmarker, damage vignette, flash-blind overlay, crosshair spread.

import { GAME } from '../../../shared/constants/Game.js';

const $ = (id) => document.getElementById(id);

export class HUD {
  constructor(net) {
    this.net = net;
    this.mySlot = null;
    this.lastHealth = GAME.BASE_HEALTH;
    this.el = {
      score: $('hud-score'), timer: $('hud-timer'), mode: $('hud-mode'),
      health: $('hud-health'), healthText: $('hud-health-text'),
      armor: $('hud-armor'), armorText: $('hud-armor-text'),
      weapon: $('hud-weapon'), ammo: $('hud-ammo'), reserve: $('hud-reserve'),
      grenades: $('hud-grenades'), killfeed: $('hud-killfeed'),
      hitmarker: $('hud-hitmarker'), damage: $('hud-damage'), blind: $('hud-blind'),
      banner: $('hud-banner'), suddendeath: $('hud-suddendeath'), countdown: $('hud-countdown'),
      crosshair: $('hud-crosshair'),
    };
    this.crossGap = 0;
  }

  reset() {
    this.el.killfeed.innerHTML = '';
    this.el.banner.classList.remove('show');
    this.el.suddendeath.classList.remove('on');
    this.el.blind.style.opacity = 0;
  }

  setIdentity(slot, mode) {
    this.mySlot = slot;
    this.el.mode.textContent = mode.toUpperCase();
  }

  updateFromSnapshot(d) {
    if (!d || !Array.isArray(d.players)) return;
    const me = d.players.find((p) => p.slot === this.mySlot);
    if (me) {
      if (me.health !== undefined) {
        this.el.health.style.width = Math.max(0, me.health) + '%';
        this.el.healthText.textContent = Math.max(0, Math.round(me.health));
        if (me.health < this.lastHealth) this.flashDamage();
        this.lastHealth = me.health;
      }
      if (me.armor !== undefined) {
        this.el.armor.style.width = Math.max(0, me.armor / GAME.BASE_ARMOR * 100) + '%';
        this.el.armorText.textContent = Math.max(0, Math.round(me.armor));
      }
      if (me.ammo !== undefined) {
        this.el.ammo.textContent = me.ammo;
        this.el.reserve.textContent = me.reserve;
        this.el.weapon.textContent = (me.weapon || '—').toUpperCase();
        this.setCrosshairSpread(me.weapon);
      }
      if (me.grenades) this.renderGrenades(me.grenades);
      this.el.blind.style.opacity = me.blinded ? 0.92 : 0;
    }
    // timer
    const t = Math.max(0, d.roundTimeLeft ?? 0);
    const mm = Math.floor(t / 60), ss = Math.floor(t % 60);
    this.el.timer.textContent = `${mm}:${ss < 10 ? '0' : ''}${ss}`;
    this.el.timer.classList.toggle('low', t < 15 && d.phase === 'live');
    this.el.suddendeath.classList.toggle('on', !!d.suddenDeath);
    // score pips
    this.renderScore(d.scores || [0, 0]);
  }

  renderScore(scores) {
    this.el.score.innerHTML = '';
    for (let s = 0; s < 2; s++) {
      const wrap = document.createElement('span');
      wrap.className = 'score-pips' + (s === 1 ? ' opponent-side' : '');
      for (let i = 0; i < GAME.ROUNDS_TO_WIN; i++) {
        const pip = document.createElement('span');
        pip.className = 'pip' + (i < scores[s] ? ' won' : '') + (s === this.mySlot ? ' me' : ' opponent');
        wrap.appendChild(pip);
      }
      this.el.score.appendChild(wrap);
      if (s === 0) {
        const dash = document.createElement('span');
        dash.textContent = '–';
        dash.className = 'dim';
        this.el.score.appendChild(dash);
      }
    }
  }

  renderGrenades(g) {
    this.el.grenades.innerHTML = '';
    for (const type of GAME.GRENADE_TYPES) {
      const div = document.createElement('div');
      div.className = 'g' + ((g[type] || 0) > 0 ? ' on' : '');
      div.textContent = type.slice(0, 3).toUpperCase();
      div.title = type;
      this.el.grenades.appendChild(div);
    }
  }

  setCrosshairSpread(weaponCode) {
    // widen crosshair per weapon class
    const base = { scar: 4, smg: 7, shotgun: 14, sniper: 2 }[weaponCode] || 4;
    this.el.crosshair.style.setProperty('--gap', base + 'px');
  }

  banner(text, ms = 2000) {
    this.el.banner.textContent = text;
    this.el.banner.classList.add('show');
    clearTimeout(this._bannerT);
    this._bannerT = setTimeout(() => this.el.banner.classList.remove('show'), ms);
  }

  countdown(text) {
    if (text == null) { this.el.countdown.classList.remove('on'); return; }
    this.el.countdown.textContent = text;
    this.el.countdown.classList.add('on');
  }

  killFeed(killerName, victimName, weapon, headshot) {
    const div = document.createElement('div');
    div.className = 'kf';
    div.innerHTML = `<b>${escapeHtml(killerName)}</b> <span class="vs">[${escapeHtml(weapon || '?')}]</span> ${headshot ? '<span class="hs">HEADSHOT</span> ' : ''}<b>${escapeHtml(victimName)}</b>`;
    this.el.killfeed.prepend(div);
    setTimeout(() => div.remove(), 6000);
    while (this.el.killfeed.children.length > 5) this.el.killfeed.lastChild.remove();
  }

  hit() {
    this.el.hitmarker.classList.remove('show');
    void this.el.hitmarker.offsetWidth; // restart animation
    this.el.hitmarker.classList.add('show');
  }

  flashDamage() {
    this.el.damage.classList.add('hurt');
    clearTimeout(this._dmgT);
    this._dmgT = setTimeout(() => this.el.damage.classList.remove('hurt'), 260);
  }
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
