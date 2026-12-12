'use strict';
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');
const audio = require('./audio');
const crypto = require('crypto');

let isSea = false;
try { isSea = require('node:sea').isSea(); } catch (e) {}
const dir = (isSea || process.pkg) ? path.dirname(process.execPath) : __dirname;
let file = {};
try {
  file = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));
} catch (e) {}
const env = process.env;
const cfg = {
  server: String(env.LB_SERVER || file.server || 'https://lua-browser.vercel.app').replace(/\/+$/, ''),
  key: env.BRIDGE_KEY || file.bridgeKey || '',
  ws: env.BROWSERLESS_WS || file.browserlessWs || '',
  chrome: env.CHROME_PATH || file.chromePath || '',
  quality: Math.min(90, Math.max(20, +(env.LB_QUALITY || file.quality || 50))),
  idleStop: +(file.idleStopMs || 20000),
  idleClose: +(file.idleCloseMs || 75000),
  maxTabs: 4,
  audio: file.audio !== false && env.LB_AUDIO !== '0',
  ffmpeg: env.FFMPEG_PATH || file.ffmpegPath || '',
};
const AOPT = { disabled: !cfg.audio, ffmpeg: audio.findFfmpeg(dir, cfg.ffmpeg), warned: false };
if (!AOPT.disabled && !fs.existsSync(AOPT.ffmpeg)) audio.fetchFfmpeg(dir).then((p) => { if (p) { AOPT.ffmpeg = p; console.log('[audio] ffmpeg ready'); } });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!cfg.key || cfg.key.indexOf('PASTE') === 0) {
  console.error('bridgeKey missing: create config.json next to the exe (see config.example.json)');
  process.exit(2);
}

const BLOCKED_HOST = /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.lan|.*\.home\.arpa)$/i;
function privV4(h) {
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const a = +m[1];
  const b = +m[2];
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}
function privV6(h) {
  h = h.replace(/^\[|\]$/g, '').toLowerCase();
  return h.indexOf(':') >= 0 && (h === '::1' || h === '::' || /^f[cd]/.test(h) || /^fe[89ab]/.test(h) || h.startsWith('::ffff:'));
}
function okUrl(u) {
  if (/^(about:blank|data:|blob:)/.test(u)) return true;
  let p;
  try {
    p = new URL(u);
  } catch (e) {
    return false;
  }
  if (p.protocol !== 'http:' && p.protocol !== 'https:') return false;
  const h = p.hostname;
  return !!h && !BLOCKED_HOST.test(h) && !privV4(h) && !privV6(h);
}

async function api(qs, opts) {
  opts = opts || {};
  const r = await fetch(cfg.server + '/api/bridge?' + qs, {
    method: opts.method || 'GET',
    headers: { 'x-bridge-key': cfg.key },
    signal: AbortSignal.timeout(opts.timeout || 30000),
  });
  if (r.status === 401) throw new Error('bridge key rejected');
  if (!r.ok) throw new Error('http ' + r.status);
  return r.json();
}

let PKEY2 = null;
function pkey() {
  if (!PKEY2) PKEY2 = crypto.createHash('sha256').update('lbprof|' + cfg.key).digest();
  return PKEY2;
}
function enc(o) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', pkey(), iv);
  const b = Buffer.concat([c.update(JSON.stringify(o), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64');
}
function dec(s) {
  const b = Buffer.from(s, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', pkey(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
}
let DB = '';
async function fbGet(p) {
  const r = await fetch(DB + '/' + p + '.json', { signal: AbortSignal.timeout(8000) });
  return r.ok ? r.json() : null;
}
const CKF = ['name', 'value', 'domain', 'path', 'secure', 'httpOnly', 'sameSite'];
let HOME = 'https://www.google.com/';
async function fbPut(p, body) {
  const r = await fetch(DB + '/' + p + '.json?print=silent', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error('fb ' + r.status);
}
async function fbDel(p) {
  await fetch(DB + '/' + p + '.json', { method: 'DELETE', signal: AbortSignal.timeout(8000) });
}

const sessions = new Map();
let browser = null;
let launching = null;

function findChrome() {
  if (cfg.chrome) return cfg.chrome;
  const c = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  return c.find((p) => fs.existsSync(p));
}

async function getBrowser() {
  if (browser && browser.connected) return browser;
  if (launching) return launching;
  launching = (async () => {
    let b;
    if (cfg.ws) {
      b = await puppeteer.connect({ browserWSEndpoint: cfg.ws, defaultViewport: null });
    } else {
      const exe = findChrome();
      if (!exe) throw new Error('no Chrome/Edge found: set browserlessWs or chromePath in config.json');
      b = await puppeteer.launch({
        executablePath: exe,
        headless: true,
        defaultViewport: null,
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--mute-audio', '--disable-background-networking', '--no-first-run'],
      });
    }
    b.on('disconnected', () => {
      if (browser === b) {
        browser = null;
        for (const s of sessions.values()) s.dead = true;
        sessions.clear();
        log('browser disconnected');
      }
    });
    browser = b;
    log('browser ready', cfg.ws ? '(browserless)' : '(local)');
    return b;
  })().finally(() => {
    launching = null;
  });
  return launching;
}

const MODS = { Control: 1, Shift: 1, Alt: 1, Meta: 1 };
const INIT_JS = "document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[target]');if(a&&a.target!=='_self')a.target='_self';},true);window.open=function(u){if(u)location.href=u;return null;};";

class Sess {
  constructor(sid, vw, vh) {
    this.sid = sid;
    this.vw = vw;
    this.vh = vh;
    this.tabs = new Map();
    this.act = 0;
    this.nextId = 1;
    this.last = Date.now();
    this.n = 0;
    this.up = false;
    this.pend = null;
    this.paused = false;
    this.q = Promise.resolve();
    this.metaDirty = true;
    this.metaAt = 0;
    this.dead = false;
    this.ctx = null;
    this.pk = null;
    this.hist = [];
    this.hdirty = false;
    this.hat = 0;
    this.pat = Date.now();
  }
  enqueue(fn) {
    this.q = this.q.then(fn).catch((e) => log('q', e && e.message));
  }
  async init() {
    const b = await getBrowser();
    try {
      this.ctx = await b.createBrowserContext();
    } catch (e) {
      this.ctx = null;
    }
    try {
      const bs = await b.target().createCDPSession();
      await bs.send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId: this.ctx ? this.ctx.id : undefined });
      await bs.detach();
    } catch (e) {}
    let urls = [];
    try {
      urls = await this.restore();
    } catch (e) {
      log('restore:', e.message);
    }
    if (!urls.length) urls = [HOME];
    for (const u of urls.slice(0, cfg.maxTabs)) await this.newTab(u);
  }
  async cdpCookies(method, params) {
    const b = await getBrowser();
    const bs = await b.target().createCDPSession();
    try {
      return await bs.send(method, Object.assign({ browserContextId: this.ctx.id }, params || {}));
    } finally {
      bs.detach().catch(() => {});
    }
  }
  async restore() {
    if (!this.pk || !this.ctx) return [];
    const r = await fbGet('lbu/' + this.pk);
    if (!r || !r.d) return [];
    const o = dec(r.d);
    this.hist = Array.isArray(o.h) ? o.h.slice(-80) : [];
    this.hdirty = true;
    if (Array.isArray(o.c) && o.c.length) {
      const cookies = o.c.map((c) => {
        const x = {};
        for (const k of CKF) if (c[k] !== undefined) x[k] = c[k];
        if (c.expires > 0) x.expires = c.expires;
        return x;
      });
      await this.cdpCookies('Storage.setCookies', { cookies }).catch((e) => log('cookies:', e.message));
    }
    log('profile restored', this.sid.slice(0, 6), 'cookies', (o.c || []).length, 'hist', this.hist.length, 'tabs', (o.t || []).length);
    return (o.t || []).filter((u) => /^https?:/.test(u) && okUrl(u));
  }
  async save() {
    if (!this.pk || !this.ctx) {
      log('save skipped', this.sid.slice(0, 6), 'pk', !!this.pk, 'ctx', !!this.ctx);
      return;
    }
    const r = await this.cdpCookies('Storage.getCookies').catch((e) => log('save cookies:', e.message));
    if (!r) return;
    const act = this.tabs.get(this.act);
    const tabs = [...this.tabs.values()].filter((t) => t !== act).concat(act ? [act] : []).map((t) => t.url).filter((u) => /^https?:/.test(u));
    await fbPut('lbu/' + this.pk, { ts: Date.now(), d: enc({ c: r.cookies || [], h: this.hist.slice(-80), t: tabs }) })
      .then(() => log('saved', this.sid.slice(0, 6), 'cookies', (r.cookies || []).length))
      .catch((e) => log('save put:', e.message));
  }
  addHist(u) {
    if (!/^https?:/.test(u)) return;
    const l = this.hist[this.hist.length - 1];
    if (l && l.u === u) return;
    this.hist.push({ u: u.slice(0, 300), t: '', ts: Date.now() });
    if (this.hist.length > 100) this.hist.shift();
    this.hdirty = true;
  }
  setHistTitle(u, t) {
    for (let i = this.hist.length - 1; i >= 0 && i > this.hist.length - 4; i--) {
      if (this.hist[i].u === u) {
        this.hist[i].t = String(t).slice(0, 80);
        this.hdirty = true;
        break;
      }
    }
  }
  async flushHist() {
    if (!this.hdirty || Date.now() - this.hat < 1500) return;
    this.hdirty = false;
    this.hat = Date.now();
    await fbPut('lb/' + this.sid + '/hist', this.hist.slice(-60)).catch(() => {});
  }
  async guard(tab) {
    try {
      await tab.cdp.send('Fetch.enable', { patterns: [{ resourceType: 'Document', requestStage: 'Request' }] });
      tab.cdp.on('Fetch.requestPaused', async (ev) => {
        try {
          if (okUrl(ev.request.url)) await tab.cdp.send('Fetch.continueRequest', { requestId: ev.requestId });
          else await tab.cdp.send('Fetch.failRequest', { requestId: ev.requestId, errorReason: 'BlockedByClient' });
        } catch (e) {}
      });
    } catch (e) {}
  }
  async newTab(url) {
    if (this.tabs.size >= cfg.maxTabs) return;
    const b = await getBrowser();
    const page = this.ctx ? await this.ctx.newPage() : await b.newPage();
    const id = this.nextId++;
    await page.setViewport({ width: this.vw, height: this.vh, deviceScaleFactor: 1 });
    try {
      await page.evaluateOnNewDocument(INIT_JS);
    } catch (e) {}
    const cdp = await page.createCDPSession();
    const tab = { id, page, cdp, title: '', url: 'about:blank', live: false, bound: false };
    this.tabs.set(id, tab);
    await this.guard(tab);
    page.on('framenavigated', (f) => {
      if (f === page.mainFrame()) {
        tab.url = f.url();
        this.addHist(tab.url);
        this.metaDirty = true;
      }
    });
    page.on('domcontentloaded', async () => {
      try {
        tab.title = await page.title();
        this.setHistTitle(tab.url, tab.title);
        this.metaDirty = true;
      } catch (e) {}
    });
    page.on('popup', (p) => {
      p.close().catch(() => {});
    });
    try {
      await audio.attach(page, (d, fid) => this.audioIn(tab, d, fid), AOPT);
    } catch (e) {}
    const prev = this.tabs.get(this.act);
    this.act = id;
    if (prev) await this.freeze(prev);
    await this.startCast(tab);
    this.metaDirty = true;
    page.goto(url || HOME, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  }
  async freeze(t) {
    try {
      await t.cdp.send('Page.stopScreencast');
    } catch (e) {}
    try {
      await t.cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
    } catch (e) {}
    t.live = false;
  }
  async startCast(t) {
    if (t.live) return;
    try {
      await t.cdp.send('Page.setWebLifecycleState', { state: 'active' });
    } catch (e) {}
    if (!t.bound) {
      t.bound = true;
      t.cdp.on('Page.screencastFrame', (ev) => {
        t.cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {});
        if (this.act === t.id && !this.dead && !this.paused) this.offer(ev.data);
      });
    }
    await t.cdp.send('Page.startScreencast', { format: 'jpeg', quality: cfg.quality, maxWidth: this.vw, maxHeight: this.vh, everyNthFrame: 1 });
    t.live = true;
  }
  offer(b64) {
    this.pend = b64;
    if (!this.up) this.pump();
  }
  async pump() {
    this.up = true;
    try {
      while (this.pend && !this.dead) {
        const d = this.pend;
        this.pend = null;
        this.n++;
        try {
          await fbPut('lb/' + this.sid + '/f', { n: this.n, d });
          this.fails = 0;
        } catch (e) {
          this.fails = (this.fails || 0) + 1;
          await sleep(Math.min(2000, 100 * Math.pow(2, this.fails)));
        }
      }
    } finally {
      this.up = false;
    }
  }
  audioIn(tab, d, fid) {
    if (this.dead || this.paused || this.act !== tab.id) return;
    const now = Date.now();
    if (this.afid && this.afid !== fid && now - this.aat < 2500) return;
    this.afid = fid;
    this.aat = now;
    this.an = (this.an || 0) + 1;
    this.aq = this.aq || [];
    this.aq.push({ n: this.an, d });
    if (this.aq.length > 4) this.aq.shift();
    if (!this.au) this.aPump();
  }
  async aPump() {
    this.au = true;
    try {
      while (this.aq && this.aq.length && !this.dead) {
        const x = this.aq.shift();
        try {
          await fbPut('lb/' + this.sid + '/au', x);
        } catch (e) {}
      }
    } finally {
      this.au = false;
    }
  }
  async pause() {
    if (this.paused) return;
    this.paused = true;
    const t = this.tabs.get(this.act);
    if (t) {
      try {
        await t.cdp.send('Page.stopScreencast');
      } catch (e) {}
      t.live = false;
    }
  }
  async resume() {
    if (!this.paused) return;
    this.paused = false;
    const t = this.tabs.get(this.act);
    if (t) await this.startCast(t);
  }
  async kick() {
    this.last = Date.now();
    await this.resume();
    const t = this.tabs.get(this.act);
    if (t) {
      try {
        this.offer(await t.page.screenshot({ type: 'jpeg', quality: cfg.quality, encoding: 'base64' }));
      } catch (e) {}
    }
    this.metaDirty = true;
  }
  async switchTo(id) {
    const t = this.tabs.get(id);
    if (!t || id === this.act) return;
    const prev = this.tabs.get(this.act);
    this.act = id;
    if (prev) await this.freeze(prev);
    await this.startCast(t);
    this.metaDirty = true;
  }
  async closeTab(id) {
    const t = this.tabs.get(id);
    if (!t) return;
    this.tabs.delete(id);
    try {
      await t.page.close();
    } catch (e) {}
    if (this.act === id) {
      const ids = [...this.tabs.keys()];
      if (ids.length) {
        this.act = 0;
        await this.switchTo(ids[ids.length - 1]);
        this.act = ids[ids.length - 1];
      } else {
        this.act = 0;
        await this.newTab(HOME);
      }
    }
    this.metaDirty = true;
  }
  async handle(e) {
    if (this.paused) await this.resume();
    const t = this.tabs.get(this.act);
    switch (e.t) {
      case 'hb':
        return;
      case 'hc':
        this.hist = [];
        this.hdirty = true;
        return;
      case 'm': {
        if (!t) return;
        const x = Math.round(e.x * (this.vw - 1));
        const y = Math.round(e.y * (this.vh - 1));
        const m = t.page.mouse;
        if (e.a === 'move') await m.move(x, y);
        else if (e.a === 'down') {
          await m.move(x, y);
          await m.down();
        } else if (e.a === 'up') {
          await m.move(x, y);
          await m.up();
        } else if (e.a === 'click') await m.click(x, y);
        else if (e.a === 'dbl') await m.click(x, y, { count: 2 });
        else if (e.a === 'right') await m.click(x, y, { button: 'right' });
        return;
      }
      case 'w': {
        if (!t) return;
        await t.page.mouse.move(Math.round(e.x * (this.vw - 1)), Math.round(e.y * (this.vh - 1)));
        await t.page.mouse.wheel({ deltaX: e.dx, deltaY: e.dy });
        return;
      }
      case 'k': {
        if (!t) return;
        const kb = t.page.keyboard;
        const parts = e.k === '+' ? ['+'] : e.k.split('+').filter(Boolean);
        const key = parts[parts.length - 1] === ' ' ? 'Space' : parts[parts.length - 1];
        const mods = parts.slice(0, -1).filter((m) => MODS[m]);
        for (const m of mods) await kb.down(m);
        try {
          if (e.a === 'down') await kb.down(key);
          else if (e.a === 'up') await kb.up(key);
          else await kb.press(key);
        } finally {
          for (const m of mods.reverse()) await kb.up(m).catch(() => {});
        }
        return;
      }
      case 's':
        if (t) await t.page.keyboard.type(e.s);
        return;
      case 'nav': {
        if (!t) return;
        if (e.u === 'back') t.page.goBack({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
        else if (e.u === 'fwd') t.page.goForward({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
        else if (e.u === 'reload') t.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        else if (e.u === 'stop') t.cdp.send('Page.stopLoading').catch(() => {});
        else t.page.goto(e.u, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        return;
      }
      case 'tab':
        if (e.a === 'new') await this.newTab(e.u || HOME);
        else if (e.a === 'close') await this.closeTab(e.id || this.act);
        else if (e.a === 'switch') await this.switchTo(e.id);
        return;
      case 'vp': {
        if (Math.abs(e.w - this.vw) < 8 && Math.abs(e.h - this.vh) < 8) return;
        this.vw = e.w;
        this.vh = e.h;
        for (const x of this.tabs.values()) await x.page.setViewport({ width: e.w, height: e.h, deviceScaleFactor: 1 }).catch(() => {});
        if (t) {
          try {
            await t.cdp.send('Page.stopScreencast');
          } catch (er) {}
          t.live = false;
          await this.startCast(t);
        }
        this.metaDirty = true;
        return;
      }
    }
  }
  async flushMeta(force) {
    const now = Date.now();
    if (!force && (!this.metaDirty || now - this.metaAt < 400)) return;
    this.metaDirty = false;
    this.metaAt = now;
    const tabs = [...this.tabs.values()].map((t) => ({ id: t.id, t: String(t.title || '').slice(0, 60), u: String(t.url || '').slice(0, 200) }));
    await fbPut('lb/' + this.sid + '/meta', { st: 'live', act: this.act, tabs, vw: this.vw, vh: this.vh, ts: now, blk: this.blk > now ? this.blk : 0, dr: this.drops || 0, ok: this.okc || 0 }).catch(() => {});
  }
  async close() {
    if (this.dead) return;
    await this.save().catch(() => {});
    this.dead = true;
    sessions.delete(this.sid);
    for (const t of this.tabs.values()) await t.page.close().catch(() => {});
    if (this.ctx) await this.ctx.close().catch(() => {});
    await fbDel('lb/' + this.sid).catch(() => {});
    await api('op=end&sid=' + this.sid, { method: 'POST', timeout: 10000 }).catch(() => {});
    log('closed', this.sid.slice(0, 6));
  }
}

const LIM = { rate: 40, burst: 120, dropBlock: 300, blockMs: 300000, maxBatch: 48, maxSess: 12 };
const blocked = new Map();
function guard(s, n) {
  const now = Date.now();
  if (s.blk > now) return false;
  const have = s.tok === undefined ? LIM.burst : s.tok;
  s.tok = Math.min(LIM.burst, have + ((now - (s.tl || now)) / 1000) * LIM.rate);
  s.tl = now;
  if (s.tok >= n) {
    s.tok -= n;
    s.okc = (s.okc || 0) + n;
    return true;
  }
  if (now - (s.dw || 0) > 10000) {
    s.dw = now;
    s.dc = 0;
  }
  s.dc = (s.dc || 0) + n;
  s.drops = (s.drops || 0) + n;
  s.metaDirty = true;
  if (s.dc >= LIM.dropBlock) {
    s.blk = now + LIM.blockMs;
    blocked.set(s.sid, s.blk);
    log('blocked abusive session', s.sid.slice(0, 6), 'dropped', s.drops);
    s.enqueue(() => s.pause());
  }
  return false;
}

function dispatch(c) {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(c.sid || '')) return;
  let s = sessions.get(c.sid);
  if (c.c === 'open') {
    if (s) {
      s.enqueue(() => s.kick());
      return;
    }
    if ((blocked.get(c.sid) || 0) > Date.now() || sessions.size >= LIM.maxSess) {
      const why = (blocked.get(c.sid) || 0) > Date.now() ? 'blocked' : 'full';
      log('open refused', c.sid.slice(0, 6), why);
      fbPut('lb/' + c.sid + '/meta', { st: 'error', err: why, ts: Date.now() }).catch(() => {});
      api('op=end&sid=' + c.sid, { method: 'POST', timeout: 10000 }).catch(() => {});
      return;
    }
    const vw = Math.min(3840, Math.max(320, +c.vw || 1280));
    const vh = Math.min(2160, Math.max(240, +c.vh || 720));
    s = new Sess(c.sid, vw, vh);
    s.pk = /^[A-Za-z0-9_-]{16,40}$/.test(c.p || '') ? c.p : null;
    sessions.set(c.sid, s);
    log('open', c.sid.slice(0, 6), vw + 'x' + vh, s.pk ? 'profile' : 'guest');
    s.enqueue(async () => {
      try {
        await s.init();
        await s.flushMeta(true);
      } catch (e) {
        log('init failed:', e.message);
        sessions.delete(c.sid);
        s.dead = true;
        await fbPut('lb/' + c.sid + '/meta', { st: 'error', err: String(e.message).slice(0, 120) }).catch(() => {});
        await api('op=end&sid=' + c.sid, { method: 'POST', timeout: 10000 }).catch(() => {});
      }
    });
  } else if (c.c === 'ev' && s) {
    const evs = Array.isArray(c.e) ? c.e.slice(0, LIM.maxBatch) : [];
    if (!evs.length || !guard(s, evs.length)) return;
    s.last = Date.now();
    s.enqueue(async () => {
      for (const e of evs) {
        try {
          await s.handle(e);
        } catch (err) {
          log('ev', e.t, err.message);
        }
      }
    });
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of blocked) if (v < now) blocked.delete(k);
  for (const s of [...sessions.values()]) {
    if (s.dead) continue;
    const idle = now - s.last;
    if (idle > cfg.idleClose) s.close();
    else {
      if (idle > cfg.idleStop) s.enqueue(() => s.pause());
      s.enqueue(() => s.flushMeta(false));
      s.enqueue(() => s.flushHist());
      if (s.pk && now - s.pat > 60000 && idle < cfg.idleStop) {
        s.pat = now;
        s.enqueue(() => s.save());
      }
    }
  }
}, 1000).unref();

process.on('uncaughtException', (e) => log('uncaught', e && e.message));
process.on('unhandledRejection', (e) => log('unhandled', e && e.message));

async function shutdown() {
  log('shutting down');
  await Promise.all([...sessions.values()].map((s) => s.close().catch(() => {})));
  try {
    if (browser) await (cfg.ws ? browser.disconnect() : browser.close());
  } catch (e) {}
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

async function main() {
  let hello;
  for (let i = 0; ; i++) {
    try {
      hello = await api('op=hello');
      break;
    } catch (e) {
      if (/rejected/.test(e.message)) {
        console.error('bridge key rejected by server');
        process.exit(3);
      }
      log('hello failed:', e.message);
      await sleep(Math.min(8000, 500 * Math.pow(2, i)));
    }
  }
  DB = String(hello.db).replace(/\/+$/, '');
  HOME = hello.home || HOME;
  log('connected to', cfg.server, '| db', DB);
  setInterval(() => fbPut('lbbridge', { last: Date.now() }).catch(() => {}), 5000).unref();
  fbPut('lbbridge', { last: Date.now() }).catch(() => {});
  await dropStale().catch((e) => log('stale:', e.message));
  streamCmds();
}
async function dropStale() {
  const idx = (await fbGet('lbidx')) || {};
  for (const [sid, t] of Object.entries(idx)) {
    if (Date.now() - t < 60000 || sessions.has(sid)) continue;
    await api('op=end&sid=' + sid, { method: 'POST', timeout: 10000 });
    log('removed stale session', sid.slice(0, 6));
  }
}

// Commands come straight from Firebase over SSE: no Vercel invocations while idle.
const seenCmd = new Set();
function takeCmd(id, c) {
  if (!c || typeof c !== 'object' || seenCmd.has(id)) return;
  seenCmd.add(id);
  if (seenCmd.size > 500) seenCmd.delete(seenCmd.values().next().value);
  fbDel('lbq/' + id).catch(() => {});
  if (Date.now() - (c.t || 0) > 60000) return;
  dispatch(c);
}
function onQ(m) {
  const p = String(m.path || '/');
  if (p === '/') {
    if (m.data && typeof m.data === 'object') for (const id of Object.keys(m.data)) takeCmd(id, m.data[id]);
  } else {
    const a = p.split('/');
    if (a.length === 2) takeCmd(a[1], m.data);
  }
}
async function streamCmds() {
  let backoff = 500;
  for (;;) {
    const ac = new AbortController();
    let wd;
    const arm = () => {
      clearTimeout(wd);
      wd = setTimeout(() => ac.abort(), 70000);
    };
    try {
      arm();
      const r = await fetch(DB + '/lbq.json', { headers: { Accept: 'text/event-stream' }, signal: ac.signal });
      if (!r.ok || !r.body) throw new Error('sse ' + r.status);
      backoff = 500;
      log('command stream up');
      const dec = new TextDecoder();
      let buf = '';
      for await (const ch of r.body) {
        arm();
        buf += dec.decode(ch, { stream: true });
        let k;
        while ((k = buf.indexOf('\n\n')) >= 0) {
          const blk = buf.slice(0, k);
          buf = buf.slice(k + 2);
          let name = '';
          let data = '';
          for (const ln of blk.split('\n')) {
            if (ln.startsWith('event:')) name = ln.slice(6).trim();
            else if (ln.startsWith('data:')) data += ln.slice(5).trim();
          }
          if (name === 'put' || name === 'patch') {
            try {
              onQ(JSON.parse(data));
            } catch (e) {}
          }
        }
      }
    } catch (e) {
      log('stream:', e.message);
    }
    clearTimeout(wd);
    await sleep(backoff);
    backoff = Math.min(8000, backoff * 2);
  }
}
main();
