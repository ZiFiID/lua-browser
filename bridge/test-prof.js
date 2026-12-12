'use strict';
// Profile isolation test: two users (pk A/B), cookie + history persistence across a closed session.
const SERVER = process.env.LB_SERVER || 'https://lua-browser.vercel.app';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (p, b, h) => { const r = await fetch(SERVER + p, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, h || {}), body: JSON.stringify(b) }); return { s: r.status, j: await r.json().catch(() => null) }; };
const rnd = () => Array.from({ length: 24 }, () => 'abcdef0123456789'[Math.floor(Math.random() * 16)]).join('');
async function open(uid, pk) { const r = await post('/api/open', { uid, vw: 800, vh: 450, pk }); if (!r.j || !r.j.ok) throw new Error('open ' + r.s); return r.j; }
async function ev(o, e) { return post('/api/input', { e }, { 'x-t': o.token }); }
async function meta(o) { return (await fetch(o.fb + '/lb/' + o.sid + '/meta.json')).json(); }
async function hist(o) { return (await fetch(o.fb + '/lb/' + o.sid + '/hist.json')).json(); }
(async () => {
  const uid = 4000000 + Math.floor(Math.random() * 99999);
  const pkA = rnd(), pkB = rnd();
  const A = await open(uid, pkA);
  console.log('A open', A.sid.slice(0, 6));
  await sleep(4000);
  await ev(A, [{ t: 'nav', u: 'https://httpbin.org/cookies/set?userA=secretA' }]);
  await sleep(9000);
  const h = await hist(A);
  console.log(h && h.length ? 'PASS history recorded ' + h.length : 'FAIL history', JSON.stringify((h || []).map((x) => x.u)));
  console.log('waiting for periodic save + idle close (~85s)...');
  await sleep(85000);
  const B = await open(uid + 1, pkB);
  await sleep(6000);
  const mb = await meta(B);
  console.log('B tabs', JSON.stringify((mb && mb.tabs || []).map((t) => t.u)), 'hist', JSON.stringify(await hist(B)));
  const A2 = await open(uid, pkA);
  await sleep(7000);
  const ma = await meta(A2);
  console.log('A again tabs', JSON.stringify((ma && ma.tabs || []).map((t) => t.u)), 'hist', ((await hist(A2)) || []).length);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
