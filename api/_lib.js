'use strict';
const crypto = require('crypto');

const DB = (process.env.FIREBASE_DB_URL || 'https://bot-database-8e9a2-default-rtdb.firebaseio.com').replace(/\/+$/, '');
const SECRET = process.env.LB_SECRET || '';
const BRIDGE_KEY = process.env.BRIDGE_KEY || '';
const MAX_SESSIONS = parseInt(process.env.MAX_SESSIONS || '12', 10);
const MAX_PER_IP = parseInt(process.env.MAX_PER_IP || '3', 10);
const TOKEN_TTL = 6 * 3600;

function hmac(s) {
  return crypto.createHmac('sha256', SECRET).update(String(s)).digest('base64url');
}
function eq(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function sign(p) {
  const b = Buffer.from(JSON.stringify(p)).toString('base64url');
  return b + '.' + hmac(b);
}
function verify(tok) {
  if (!SECRET || typeof tok !== 'string' || tok.length > 700) return null;
  const i = tok.indexOf('.');
  if (i < 1) return null;
  const body = tok.slice(0, i);
  if (!eq(tok.slice(i + 1), hmac(body))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!p || !p.sid || !p.exp || p.exp < Date.now() / 1000) return null;
    return p;
  } catch (e) {
    return null;
  }
}

async function fb(method, path, body, qs) {
  const r = await fetch(DB + '/' + path + '.json' + (qs ? '?' + qs : ''), {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(7000),
  });
  if (!r.ok) throw new Error('db ' + r.status);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

function ip(req) {
  return String(req.headers['x-real-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0] || (req.socket && req.socket.remoteAddress) || '0').trim();
}

const buckets = new Map();
const strikes = new Map();
const bans = new Map();

function prune() {
  if (buckets.size < 6000) return;
  const cut = Date.now() - 120000;
  for (const [k, v] of buckets) if (v.l < cut) buckets.delete(k);
  for (const [k, v] of strikes) if (v.t < cut) strikes.delete(k);
  for (const [k, v] of bans) if (v < Date.now()) bans.delete(k);
}
function allow(key, rate, burst) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b) {
    b = { t: burst, l: now };
    buckets.set(key, b);
    prune();
  }
  b.t = Math.min(burst, b.t + ((now - b.l) / 1000) * rate);
  b.l = now;
  if (b.t >= 1) {
    b.t -= 1;
    return true;
  }
  return false;
}
function strike(key) {
  const now = Date.now();
  let s = strikes.get(key);
  if (!s || now - s.t > 60000) s = { c: 0, t: now };
  s.c++;
  strikes.set(key, s);
  if (s.c >= 25) bans.set(key, now + 120000);
}
function banned(key) {
  const t = bans.get(key);
  if (!t) return false;
  if (t > Date.now()) return true;
  bans.delete(key);
  return false;
}

function base(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
}
function send(res, code, obj) {
  res.statusCode = code;
  res.end(JSON.stringify(obj));
}
function json(req, max) {
  const cl = parseInt(req.headers['content-length'] || '0', 10);
  if (cl > max) return null;
  let b = req.body;
  if (Buffer.isBuffer(b)) b = b.toString();
  if (typeof b === 'string') {
    try {
      b = JSON.parse(b);
    } catch (e) {
      return null;
    }
  }
  return b && typeof b === 'object' ? b : null;
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

const BLOCKED_HOST = /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.lan|.*\.home\.arpa|metadata\.google\.internal)$/i;
function privV4(h) {
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const a = +m[1];
  const b = +m[2];
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}
function privV6(h) {
  h = h.replace(/^\[|\]$/g, '').toLowerCase();
  if (h.indexOf(':') < 0) return false;
  return h === '::1' || h === '::' || /^f[cd]/.test(h) || /^fe[89ab]/.test(h) || h.startsWith('::ffff:');
}
function cleanUrl(u) {
  if (typeof u !== 'string' || u.length > 2048) return null;
  let p;
  try {
    p = new URL(u.trim());
  } catch (e) {
    return null;
  }
  if (p.protocol !== 'http:' && p.protocol !== 'https:') return null;
  if (p.username || p.password) return null;
  const h = p.hostname;
  if (!h || BLOCKED_HOST.test(h) || privV4(h) || privV6(h)) return null;
  if (p.port && ['80', '443', '8080', '8443'].indexOf(p.port) < 0) return null;
  return p.href;
}

function num(v, min, max) {
  v = Number(v);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : null;
}
const KEY_OK = /^[A-Za-z0-9+_\- ]{1,24}$/;
function cleanEvent(e) {
  if (!e || typeof e !== 'object') return null;
  switch (e.t) {
    case 'hb':
      return { t: 'hb' };
    case 'hc':
      return { t: 'hc' };
    case 'm': {
      const a = ['down', 'up', 'move', 'click', 'dbl', 'right'].indexOf(e.a) >= 0 ? e.a : null;
      const x = num(e.x, 0, 1);
      const y = num(e.y, 0, 1);
      if (!a || x === null || y === null) return null;
      return { t: 'm', a, x: +x.toFixed(4), y: +y.toFixed(4) };
    }
    case 'w': {
      const x = num(e.x, 0, 1);
      const y = num(e.y, 0, 1);
      const dx = num(e.dx, -3000, 3000);
      const dy = num(e.dy, -3000, 3000);
      if (x === null || y === null || dx === null || dy === null) return null;
      return { t: 'w', x: +x.toFixed(4), y: +y.toFixed(4), dx: Math.round(dx), dy: Math.round(dy) };
    }
    case 'k': {
      const a = ['press', 'down', 'up'].indexOf(e.a) >= 0 ? e.a : 'press';
      if (typeof e.k !== 'string' || !KEY_OK.test(e.k)) return null;
      return { t: 'k', a, k: e.k };
    }
    case 's': {
      if (typeof e.s !== 'string') return null;
      const s = e.s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, 400);
      return s ? { t: 's', s } : null;
    }
    case 'nav': {
      if (['back', 'fwd', 'reload', 'stop'].indexOf(e.u) >= 0) return { t: 'nav', u: e.u };
      const u = cleanUrl(e.u);
      return u ? { t: 'nav', u } : null;
    }
    case 'tab': {
      const a = ['new', 'close', 'switch'].indexOf(e.a) >= 0 ? e.a : null;
      if (!a) return null;
      const out = { t: 'tab', a };
      if (e.id !== undefined) {
        const id = num(e.id, 1, 99999);
        if (id === null) return null;
        out.id = Math.round(id);
      }
      if (e.u !== undefined) {
        const u = cleanUrl(e.u);
        if (u) out.u = u;
      }
      return out;
    }
    case 'vp': {
      const w = num(e.w, 320, 3840);
      const h = num(e.h, 240, 2160);
      if (w === null || h === null) return null;
      return { t: 'vp', w: Math.round(w), h: Math.round(h) };
    }
  }
  return null;
}

module.exports = {
  DB, SECRET, BRIDGE_KEY, MAX_SESSIONS, MAX_PER_IP, TOKEN_TTL,
  hmac, eq, sign, verify, fb, ip, allow, strike, banned, base, send, json, sleep, cleanUrl, cleanEvent, num,
};
