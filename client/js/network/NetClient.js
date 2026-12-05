// STRIKEGRID - client/js/network/NetClient.js
// HTTP API + WebSocket client. Token auth via Bearer header / ws query.

export class NetClient {
  constructor() {
    this.token = localStorage.getItem('sg_token') || null;
    this.user = null;
    this.ws = null;
    this.wsOpen = false;
    this.listeners = new Map();
    this.queue = [];
    this.seq = 1;
    this.latency = 0;
  }

  // ------------------------------------------------------------ HTTP
  async api(method, path, body) {
    const res = await fetch('/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(this.token ? { Authorization: 'Bearer ' + this.token } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({ ok: false, error: 'bad response' }));
    return json;
  }

  async register(username, password) {
    const r = await this.api('POST', '/auth/register', { username, password });
    if (r.ok) this.applyAuth(r.data);
    return r;
  }

  async login(username, password) {
    const r = await this.api('POST', '/auth/login', { username, password });
    if (r.ok) this.applyAuth(r.data);
    return r;
  }

  applyAuth({ user, token }) {
    this.token = token;
    this.user = user;
    localStorage.setItem('sg_token', token);
    localStorage.setItem('sg_user', JSON.stringify(user));
  }

  logout() {
    this.api('POST', '/auth/logout', {}).catch(() => {});
    this.token = null;
    this.user = null;
    localStorage.removeItem('sg_token');
    localStorage.removeItem('sg_user');
    if (this.ws) try { this.ws.close(); } catch {}
  }

  // ------------------------------------------------------------ WebSocket
  connect() {
    return new Promise((resolve, reject) => {
      if (!this.token) return reject(new Error('no token'));
      if (this.ws && this.wsOpen) return resolve();
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      this.ws = new WebSocket(`${proto}://${location.host}/ws?token=${this.token}`);
      const onopen = () => { this.wsOpen = true; flush(); resolve(); };
      const onerr = () => reject(new Error('ws error'));
      this.ws.onopen = onopen;
      this.ws.onerror = onerr;
      this.ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          this.emit(msg.t, msg.d, msg);
        } catch (e) { console.warn('[net] bad message', e); }
      };
      this.ws.onclose = () => {
        this.wsOpen = false;
        this.emit('$closed', {});
        // auto-reconnect with backoff (match reconnection flows through this)
        if (this.token && !this.manuallyClosed) {
          setTimeout(() => { if (this.token) this.connect().catch(() => {}); }, 2000);
        }
      };
    });
  }

  send(t, d) {
    const msg = { v: 1, seq: ++this.seq, t, d: d || {} };
    if (this.wsOpen) { try { this.ws.send(JSON.stringify(msg)); } catch {} }
    else this.queue.push(msg);
    return msg;
  }

  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
    return () => this.listeners.get(type).delete(fn);
  }

  emit(type, d, raw) {
    const set = this.listeners.get(type);
    if (set) for (const fn of set) { try { fn(d, raw); } catch (e) { console.error('[net] listener', type, e); } }
    const any = this.listeners.get('*');
    if (any) for (const fn of any) { try { fn(type, d, raw); } catch (e) {} }
  }

  close() { this.manuallyClosed = true; if (this.ws) try { this.ws.close(); } catch {} }
}

function flush() { /* placeholder for queued messages post-open */ }

export const net = new NetClient();
