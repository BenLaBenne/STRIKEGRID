// STRIKEGRID - shared/validators/validators.js
// Small, dependency-free validation helpers used at every module boundary.

export function isObj(v) { return typeof v === 'object' && v !== null && !Array.isArray(v); }
export function isStr(v, min = 0, max = Infinity) { return typeof v === 'string' && v.length >= min && v.length <= max; }
export function isNum(v, min = -Infinity, max = Infinity) { return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max; }
export function isInt(v, min = -Infinity, max = Infinity) { return Number.isInteger(v) && v >= min && v <= max; }
export function isBool(v) { return typeof v === 'boolean'; }
export function isEnum(v, list) { return list.includes(v); }
export function isArr(v, min = 0, max = Infinity) { return Array.isArray(v) && v.length >= min && v.length <= max; }

export function cleanUsername(name) {
  if (!isStr(name, 3, 20)) return null;
  const clean = name.replace(/[^a-zA-Z0-9_\-]/g, '');
  return clean.length >= 3 ? clean : null;
}

export function cleanPassword(pw) {
  return isStr(pw, 8, 100) ? pw : null;   // min 8 chars, hashed with bcrypt
}

export function cleanChatText(text, maxLen = 300) {
  if (!isStr(text, 1, maxLen * 2)) return null;
  return text.slice(0, maxLen);
}

// Basic HTML-escape for any text that ends up rendered in a browser UI.
export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
