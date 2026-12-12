'use strict';
const L = require('./_lib');

module.exports = async (req, res) => {
  L.base(res);
  const ip = L.ip(req);
  if (!L.allow('health:' + ip, 1, 5)) return L.send(res, 429, { ok: false });
  try {
    const [b, idx] = await Promise.all([L.fb('GET', 'lbbridge/last'), L.fb('GET', 'lbidx')]);
    return L.send(res, 200, {
      ok: true,
      configured: !!(L.SECRET && L.BRIDGE_KEY),
      bridge: typeof b === 'number' && Date.now() - b < 15000,
      sessions: idx ? Object.keys(idx).length : 0,
    });
  } catch (e) {
    return L.send(res, 502, { ok: false });
  }
};
