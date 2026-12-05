// STRIKEGRID - client/js/mobile/TouchControls.js
// Landscape touch UI (spec 2.2): virtual joystick, look zone, action buttons.
// Only possible combos are forwarded; sensitivity/invert via settings.

import { BTN } from '../../../shared/schemas/protocol.js';

export class TouchControls {
  constructor(controller, net) {
    this.controller = controller;
    this.net = net;
    const $ = (id) => document.getElementById(id);
    this.joyBase = $('joy-base');
    this.joyKnob = $('joy-knob');
    this.look = $('touch-look');

    this.joy = { active: false, id: null, cx: 0, cy: 0 };
    this.lookTouch = { id: null, x: 0, y: 0 };
    this.sens = parseFloat(localStorage.getItem('sg_sens') || '1.0');
    this.invertY = localStorage.getItem('sg_inverty') === '1';

    this.bindJoystick();
    this.bindLook();
    this.bindButtons([
      ['tb-fire', 'fire'], ['tb-ads', 'ads'], ['tb-reload', 'reload'], ['tb-jump', 'jump'],
      ['tb-crouch', 'crouch'], ['tb-interact', 'interact'], ['tb-w1', 'w1'], ['tb-w2', 'w2'],
      ['tb-grenade', 'grenade'],
    ]);
  }

  bindJoystick() {
    const base = this.joyBase, knob = this.joyKnob;
    const onStart = (ev) => {
      const t = ev.changedTouches[0];
      this.joy.active = true;
      this.joy.id = t.identifier;
      const r = base.getBoundingClientRect();
      this.joy.cx = r.left + r.width / 2;
      this.joy.cy = r.top + r.height / 2;
      ev.preventDefault();
    };
    const onMove = (ev) => {
      for (const t of ev.changedTouches) {
        if (t.identifier !== this.joy.id) continue;
        const dx = t.clientX - this.joy.cx, dy = t.clientY - this.joy.cy;
        const R = 52;
        const len = Math.hypot(dx, dy) || 1;
        const cl = Math.min(R, len);
        knob.style.transform = `translate(calc(-50% + ${(dx / len) * cl}px), calc(-50% + ${(dy / len) * cl}px))`;
        this.controller.move.x = Math.max(-1, Math.min(1, dx / R));
        this.controller.move.y = Math.max(-1, Math.min(1, -dy / R));
        ev.preventDefault();
      }
    };
    const onEnd = (ev) => {
      for (const t of ev.changedTouches) {
        if (t.identifier !== this.joy.id) continue;
        this.joy.active = false;
        this.joy.id = null;
        knob.style.transform = 'translate(-50%, -50%)';
        this.controller.move.x = 0;
        this.controller.move.y = 0;
      }
    };
    base.addEventListener('touchstart', onStart, { passive: false });
    base.addEventListener('touchmove', onMove, { passive: false });
    base.addEventListener('touchend', onEnd);
    base.addEventListener('touchcancel', onEnd);
  }

  bindLook() {
    this.look.addEventListener('touchstart', (ev) => {
      const t = ev.changedTouches[0];
      this.lookTouch.id = t.identifier;
      this.lookTouch.x = t.clientX;
      this.lookTouch.y = t.clientY;
    }, { passive: true });
    this.look.addEventListener('touchmove', (ev) => {
      for (const t of ev.changedTouches) {
        if (t.identifier !== this.lookTouch.id) continue;
        const dx = t.clientX - this.lookTouch.x;
        const dy = t.clientY - this.lookTouch.y;
        this.lookTouch.x = t.clientX;
        this.lookTouch.y = t.clientY;
        this.controller.yaw -= dx * this.sens * 0.0045;
        this.controller.pitch -= dy * this.sens * 0.0045 * (this.invertY ? -1 : 1);
        const lim = 89 * Math.PI / 180;
        this.controller.pitch = Math.max(-lim, Math.min(lim, this.controller.pitch));
      }
      ev.preventDefault();
    }, { passive: false });
    this.look.addEventListener('touchend', (ev) => {
      for (const t of ev.changedTouches) if (t.identifier === this.lookTouch.id) this.lookTouch.id = null;
    });
  }

  bindButtons(defs) {
    for (const [id, action] of defs) {
      const el = document.getElementById(id);
      if (!el) continue;
      const down = (ev) => {
        el.classList.add('pressed');
        this.onAction(action, true);
        ev.preventDefault();
      };
      const up = (ev) => {
        el.classList.remove('pressed');
        this.onAction(action, false);
        ev.preventDefault();
      };
      el.addEventListener('touchstart', down, { passive: false });
      el.addEventListener('touchend', up, { passive: false });
      el.addEventListener('touchcancel', up);
    }
  }

  onAction(action, down) {
    const c = this.controller;
    switch (action) {
      case 'fire': c.firing = down; break;
      case 'ads': if (down) c.buttons |= BTN.AIM; else c.buttons &= ~BTN.AIM; break;
      case 'jump': if (down) c.buttons |= BTN.JUMP; else c.buttons &= ~BTN.JUMP; break;
      case 'crouch': if (down) c.buttons ^= BTN.CROUCH; break;   // toggle on tap
      case 'interact': if (down) this.net.send('player:interact', {}); break;
      case 'reload': if (down) this.net.send('weapon:reload', {}); break;
      case 'w1': if (down) this.net.send('weapon:select', { slot: 0 }); break;
      case 'w2': if (down) this.net.send('weapon:select', { slot: 1 }); break;
      case 'grenade': if (down) c.throwGrenade(); break;
      default: break;
    }
  }
}
