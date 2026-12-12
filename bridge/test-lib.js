'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const SERVER = process.env.LB_SERVER || 'https://lua-browser.vercel.app';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'dist', 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
const key = crypto.createHash('sha256').update('lbprof|' + cfg.bridgeKey).digest();
let fails = 0;
const check = (name, ok, info) => {
  if (!ok) fails++;
  console.log(ok ? 'PASS' : 'FAIL', name, info === undefined ? '' : info);
};
const done = () => {
  console.log(fails ? 'RESULT FAIL ' + fails : 'RESULT PASS');
  process.exit(fails ? 1 : 0);
};
const rnd = () => crypto.randomBytes(16).toString('hex');
async function post(p, body, headers) {
  const r = await fetch(SERVER + p, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers), body: JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
}
const get = async (o, p) => (await fetch(o.fb + '/' + p + '.json')).json();
const meta = (o) => get(o, 'lb/' + o.sid + '/meta');
const hist = async (o) => (await get(o, 'lb/' + o.sid + '/hist')) || [];
async function open(uid, pk, ua) {
  const r = await post('/api/open', { uid, vw: 800, vh: 450, pk }, ua ? { 'user-agent': ua } : {});
  if (!r.j || !r.j.ok) throw new Error('open ' + r.s + ' ' + (r.j && r.j.e));
  const o = Object.assign({ uid, ua, pkRaw: pk }, r.j);
  for (let i = 0; i < 60; i++) {
    const m = await meta(o);
    if (m && m.st === 'live') return o;
    if (m && m.st === 'error') throw new Error('session ' + m.err);
    await sleep(500);
  }
  throw new Error('session never live');
}
const send = (o, e) => post('/api/input', { e: [e] }, Object.assign({ 'x-t': o.token }, o.ua ? { 'user-agent': o.ua } : {}));
async function keep(list, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    for (const o of list) await send(o, { t: 'hb' });
    await sleep(Math.min(5000, Math.max(0, end - Date.now())));
  }
}
function decrypt(s) {
  const b = Buffer.from(s, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
}
const profileKeys = async (o) => Object.keys((await (await fetch(o.fb + '/lbu.json?shallow=true')).json()) || {});
async function freshProfiles(o, before) {
  const out = [];
  for (const k of await profileKeys(o)) {
    if (before.includes(k)) continue;
    const r = await get(o, 'lbu/' + k);
    if (r && r.d) out.push({ k, raw: r.d, data: decrypt(r.d) });
  }
  return out;
}
const FB = 'https://bot-database-8e9a2-default-rtdb.firebaseio.com';
module.exports = { sleep, check, done, rnd, open, send, keep, meta, hist, get, decrypt, post, profileKeys, freshProfiles, FB };

