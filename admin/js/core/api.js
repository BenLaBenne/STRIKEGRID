// STRIKEGRID - admin/js/core/api.js
let _token = localStorage.getItem('sg_admin_token') || null;
let _user = null;

export async function api(method, path, body) {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(_token ? { Authorization: 'Bearer ' + _token } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return res.json().catch(() => ({ ok: false, error: 'bad response' }));
}

export function token() { return _token; }
export function setToken(t) { _token = t; localStorage.setItem('sg_admin_token', t); }
export function user() { return _user; }
export function setUser(u) { _user = u; }
export { _token as _t };
