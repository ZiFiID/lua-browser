'use strict';
const L = require('./_lib');

const ID_RE = /^-[A-Za-z0-9_-]{10,30}$/;

module.exports = async (req, res) => {
  L.base(res);
  const ip = L.ip(req);
  if (L.banned(ip)) return L.send(res, 429, { ok: false, e: 'slow down' });
  const key = req.headers['x-bridge-key'];
  if (!L.BRIDGE_KEY || typeof key !== 'string' || !L.eq(key, L.BRIDGE_KEY)) {
    L.strike(ip);
    return L.send(res, 401, { ok: false, e: 'auth' });
  }
  const q = req.query || {};
  try {
    if (q.op === 'hello') {
      await L.fb('PUT', 'lbbridge', { last: Date.now() }, 'print=silent');
      return L.send(res, 200, { ok: true, db: L.DB, home: process.env.HOME_URL || 'https://www.google.com/' });
    }

    if (q.op === 'cmds') {
      const wait = Math.min(18, Math.max(0, parseInt(q.wait || '0', 10) || 0));
      if (q.ack) {
        const ids = String(q.ack).split(',').filter((x) => ID_RE.test(x)).slice(0, 100);
        if (ids.length) {
          const patch = {};
          ids.forEach((i) => (patch[i] = null));
          await L.fb('PATCH', 'lbq', patch, 'print=silent');
        }
      }
      await L.fb('PUT', 'lbbridge', { last: Date.now() }, 'print=silent');
      const deadline = Date.now() + wait * 1000;
      for (;;) {
        const data = await L.fb('GET', 'lbq', undefined, 'orderBy=%22%24key%22&limitToFirst=60');
        if (data) {
          const now = Date.now();
          const out = [];
          const stale = {};
          for (const id of Object.keys(data).sort()) {
            const c = data[id];
            if (!c || typeof c !== 'object' || now - (c.t || 0) > 20000) stale[id] = null;
            else out.push(Object.assign({ id }, c));
          }
          if (Object.keys(stale).length) await L.fb('PATCH', 'lbq', stale, 'print=silent');
          if (out.length) return L.send(res, 200, { ok: true, cmds: out });
        }
        if (Date.now() >= deadline) return L.send(res, 200, { ok: true, cmds: [] });
        await L.sleep(120);
      }
    }

    if (q.op === 'end' && req.method === 'POST') {
      const sid = String(q.sid || '');
      if (!/^[A-Za-z0-9_-]{10,40}$/.test(sid)) return L.send(res, 400, { ok: false, e: 'sid' });
      const patch = {};
      patch['lb/' + sid] = null;
      patch['lbidx/' + sid] = null;
      await L.fb('PATCH', '', patch, 'print=silent');
      return L.send(res, 200, { ok: true });
    }

    return L.send(res, 400, { ok: false, e: 'op' });
  } catch (e) {
    return L.send(res, 502, { ok: false, e: 'upstream' });
  }
};
