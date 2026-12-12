'use strict';
const L = require('./_lib');

module.exports = async (req, res) => {
  L.base(res);
  if (req.method !== 'POST') return L.send(res, 405, { ok: false, e: 'method' });
  if (!L.SECRET || !L.BRIDGE_KEY) return L.send(res, 500, { ok: false, e: 'not configured' });
  const ip = L.ip(req);
  if (L.banned(ip)) return L.send(res, 429, { ok: false, e: 'slow down' });
  if (!L.allow('open:' + ip, 0.4, 4)) {
    L.strike(ip);
    return L.send(res, 429, { ok: false, e: 'rate' });
  }
  const b = L.json(req, 2048);
  if (!b) {
    L.strike(ip);
    return L.send(res, 400, { ok: false, e: 'body' });
  }
  const uid = Number(b.uid);
  if (!Number.isSafeInteger(uid) || uid < 1) return L.send(res, 400, { ok: false, e: 'uid' });
  const vw = Math.round(L.num(b.vw || 1280, 320, 3840));
  const vh = Math.round(L.num(b.vh || 720, 240, 2160));
  const pkOk = typeof b.pk === 'string' && /^[A-Za-z0-9]{16,40}$/.test(b.pk);
  const pk = pkOk ? L.hmac('pk|' + uid + '|' + b.pk).slice(0, 24) : undefined;
  const ua = String(req.headers['user-agent'] || '').slice(0, 300);
  const sid = L.hmac('sid|' + ip + '|' + ua + '|' + uid).slice(0, 28);
  const ipk = L.hmac('ip|' + ip).slice(0, 16);
  const now = Date.now();

  try {
    const minute = Math.floor(now / 60000);
    const cnt = await L.fb('PUT', 'lbrl/' + ipk + '/' + minute, { '.sv': { increment: 1 } });
    if (typeof cnt === 'number' && cnt > 24) {
      L.strike(ip);
      return L.send(res, 429, { ok: false, e: 'rate' });
    }

    const [meta, idx, mine, bridge] = await Promise.all([
      L.fb('GET', 'lb/' + sid + '/meta'),
      L.fb('GET', 'lbidx'),
      L.fb('GET', 'lbip/' + ipk),
      L.fb('GET', 'lbbridge/last'),
    ]);
    const live = !!(idx && idx[sid]);
    if (!live) {
      const ids = idx ? Object.keys(idx) : [];
      if (ids.length >= L.MAX_SESSIONS) return L.send(res, 503, { ok: false, e: 'full' });
      const own = mine ? Object.keys(mine).filter((k) => idx && idx[k]).length : 0;
      if (own >= L.MAX_PER_IP) {
        L.strike(ip);
        return L.send(res, 429, { ok: false, e: 'limit' });
      }
    }
    const writes = {};
    writes['lbidx/' + sid] = now;
    writes['lbip/' + ipk + '/' + sid] = now;
    if (!meta) writes['lb/' + sid + '/meta'] = { c: now, vw, vh, st: 'starting' };
    await L.fb('PATCH', '', writes, 'print=silent');
    await L.fb('POST', 'lbq', { sid, t: now, c: 'open', vw, vh, p: pk }, 'print=silent');

    const token = L.sign({ sid, uid, exp: Math.floor(now / 1000) + L.TOKEN_TTL });
    return L.send(res, 200, {
      ok: true,
      token,
      sid,
      fb: L.DB,
      reused: live,
      bridge: typeof bridge === 'number' && now - bridge < 15000,
      maxTabs: 4,
    });
  } catch (e) {
    return L.send(res, 502, { ok: false, e: 'upstream' });
  }
};
