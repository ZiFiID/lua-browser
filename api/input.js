'use strict';
const L = require('./_lib');

module.exports = async (req, res) => {
  L.base(res);
  if (req.method !== 'POST') return L.send(res, 405, { ok: false, e: 'method' });
  const ip = L.ip(req);
  if (L.banned(ip)) return L.send(res, 429, { ok: false, e: 'slow down' });
  const p = L.verify(req.headers['x-t']);
  if (!p) {
    L.strike(ip);
    return L.send(res, 401, { ok: false, e: 'token' });
  }
  if (!L.allow('in:' + p.sid, 30, 60) || !L.allow('inip:' + ip, 90, 180)) {
    L.strike(ip);
    res.setHeader('Retry-After', '1');
    return L.send(res, 429, { ok: false, e: 'rate' });
  }
  const b = L.json(req, 6000);
  if (!b || !Array.isArray(b.e)) return L.send(res, 400, { ok: false, e: 'body' });
  const evs = [];
  for (const e of b.e.slice(0, 24)) {
    const c = L.cleanEvent(e);
    if (c) evs.push(c);
  }
  if (!evs.length) return L.send(res, 200, { ok: true });
  try {
    await L.fb('POST', 'lbq', { sid: p.sid, t: Date.now(), c: 'ev', e: evs }, 'print=silent');
    return L.send(res, 200, { ok: true });
  } catch (e) {
    return L.send(res, 502, { ok: false, e: 'upstream' });
  }
};
