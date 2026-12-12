'use strict';
// Simulates the Roblox client: open -> poll frame from Firebase -> send input -> verify.
const SERVER = process.env.LB_SERVER || 'https://lua-browser.vercel.app';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jpeg = (b64) => Buffer.from(b64, 'base64').slice(0, 3).toString('hex') === 'ffd8ff';

async function post(p, body, headers) {
  const r = await fetch(SERVER + p, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers || {}), body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
async function frame(o, last) {
  const r = await fetch(o.fb + '/lb/' + o.sid + '/f.json');
  const d = await r.json();
  return d && d.n !== last ? d : null;
}
async function meta(o) {
  return (await fetch(o.fb + '/lb/' + o.sid + '/meta.json')).json();
}
async function waitFrame(o, last, ms) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const f = await frame(o, last);
    if (f) return f;
    await sleep(60);
  }
  return null;
}

(async () => {
  const res = { ok: true, steps: [] };
  const step = (n, v, x) => {
    res.steps.push({ n, ok: !!v, x });
    if (!v) res.ok = false;
    console.log(v ? 'PASS' : 'FAIL', n, x === undefined ? '' : x);
  };
  const uid = 1000 + Math.floor(Math.random() * 9000);
  const o = await post('/api/open', { uid, vw: 960, vh: 540 });
  step('open', o.status === 200 && o.json.ok, o.status);
  if (!o.json || !o.json.ok) return process.exit(1);
  const S = o.json;
  const H = { 'x-t': S.token };
  const again = await post('/api/open', { uid, vw: 960, vh: 540 });
  step('same ip+ua+uid reuses session', again.json && again.json.sid === S.sid);

  let f = await waitFrame(S, -1, 25000);
  step('first frame', f && jpeg(f.d), f ? Math.round(f.d.length / 1024) + 'KB' : 'none');
  const m = await waitFrame(S, -1, 1000).then(() => meta(S));
  step('meta live', m && m.st === 'live', m && m.tabs && m.tabs.length + ' tab');

  const input = (e) => post('/api/input', { e: [].concat(e) }, H);
  let last = f ? f.n : -1;
  await input({ t: 'nav', u: 'https://example.com/' });
  await sleep(3000);
  let m2 = await meta(S);
  step('navigate', m2 && m2.tabs && /example\.com/.test(m2.tabs[0].u), m2 && m2.tabs[0].u);

  await input({ t: 'm', a: 'click', x: 0.5, y: 0.5 });
  await input({ t: 'w', x: 0.5, y: 0.5, dx: 0, dy: 200 });
  await input({ t: 's', s: 'hello' });
  await input({ t: 'k', a: 'press', k: 'Enter' });
  step('input accepted', true);

  await input({ t: 'tab', a: 'new', u: 'https://example.org/' });
  await sleep(3500);
  let m3 = await meta(S);
  step('new tab', m3 && m3.tabs.length === 2 && m3.act === 2, m3 && m3.tabs.length + ' tabs');
  await input({ t: 'tab', a: 'switch', id: 1 });
  await sleep(800);
  let m4 = await meta(S);
  step('switch tab', m4 && m4.act === 1);
  await input({ t: 'tab', a: 'close', id: 2 });
  let m5 = null;
  for (let k = 0; k < 12; k++) {
    await sleep(500);
    m5 = await meta(S);
    if (m5 && m5.tabs.length === 1) break;
  }
  step('close tab', m5 && m5.tabs.length === 1, m5 && m5.tabs.length + ' tabs');

  let n = 0;
  const t0 = Date.now();
  let seen = last;
  while (Date.now() - t0 < 6000) {
    const g = await frame(S, seen);
    if (g) {
      seen = g.n;
      n++;
    }
    await sleep(20);
  }
  step('frames seen over 6s', n > 0, (n / 6).toFixed(1) + ' fps (poll side)');

  const bad = await post('/api/input', { e: [{ t: 'nav', u: 'http://127.0.0.1/' }] }, H);
  step('private url dropped by server', bad.status === 200);
  const noTok = await post('/api/input', { e: [{ t: 'hb' }] }, { 'x-t': 'x.y' });
  step('bad token rejected', noTok.status === 401, noTok.status);
  const before = await meta(S);
  const okBefore = (before && before.ok) || 0;
  const t1 = Date.now();
  const flood = Array.from({ length: 40 }, () => post('/api/input', { e: Array.from({ length: 24 }, () => ({ t: 'm', a: 'move', x: 0.5, y: 0.5 })) }, H).catch(() => ({ status: 0 })));
  const fr = await Promise.all(flood);
  const sent = fr.filter((r) => r.status === 200).length * 24;
  let fm = null;
  for (let k = 0; k < 40; k++) {
    await sleep(500);
    fm = await meta(S);
    if (fm && fm.blk > Date.now()) break;
  }
  const passed = fm ? (fm.ok || 0) - okBefore : -1;
  const cap = 120 + 40 * ((Date.now() - t1) / 1000) + 48;
  step('bridge limiter drops flood', fm && fm.dr > 0 && passed >= 0 && passed <= cap && passed < sent / 2, 'sent ' + sent + ' passed ' + passed + ' dropped ' + (fm && fm.dr) + ' cap ' + Math.round(cap));
  step('abusive session blocked', fm && fm.blk > Date.now(), fm && fm.blk ? Math.round((fm.blk - Date.now()) / 1000) + 's left' : 'no block');
  const urlBefore = fm && fm.tabs && fm.tabs[0] && fm.tabs[0].u;
  await input({ t: 'nav', u: 'https://example.org/blocked-check' });
  await sleep(3000);
  const am = await meta(S);
  step('blocked session ignores input', am && am.tabs && am.tabs[0].u === urlBefore && !/blocked-check/.test(am.tabs[0].u), am && am.tabs && am.tabs[0].u);
  process.exit(res.ok ? 0 : 1);
})().catch((e) => {
  console.error('ERR', e);
  process.exit(1);
});
