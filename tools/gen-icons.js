'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const N = 96;
const SS = 4;

const T = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = T[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const rect = (x, y, x0, y0, x1, y1) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
const rrect = (x, y, x0, y0, x1, y1, r) => {
  if (!rect(x, y, x0, y0, x1, y1)) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r;
};
const ring = (x, y, cx, cy, r0, r1) => {
  const d = Math.hypot(x - cx, y - cy);
  return d >= r0 && d <= r1;
};
const disc = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) <= r;
function seg(x, y, ax, ay, bx, by, w) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy)) <= w / 2;
}

function speaker(x, y) {
  if (rect(x, y, 0.14, 0.4, 0.3, 0.6)) return true;
  if (x >= 0.3 && x <= 0.5) {
    const k = (x - 0.3) / 0.2;
    const half = 0.1 + k * 0.2;
    return Math.abs(y - 0.5) <= half;
  }
  return false;
}
function waves(x, y) {
  const a = Math.atan2(y - 0.5, x - 0.5);
  if (x <= 0.52 || Math.abs(a) > 0.8) return false;
  return ring(x, y, 0.5, 0.5, 0.2, 0.26) || ring(x, y, 0.5, 0.5, 0.33, 0.39);
}

const ICONS = {
  settings(x, y) {
    const r = Math.hypot(x - 0.5, y - 0.5);
    if (r < 0.15) return false;
    if (r <= 0.34) return true;
    const a = Math.atan2(y - 0.5, x - 0.5);
    for (let k = 0; k < 8; k++) {
      const d = a - (k * Math.PI) / 4;
      const along = r * Math.cos(d);
      const perp = r * Math.sin(d);
      if (along > 0.25 && along < 0.45 && Math.abs(perp) < 0.075) return true;
    }
    return false;
  },
  volume(x, y) {
    return speaker(x, y) || waves(x, y);
  },
  mute(x, y) {
    return speaker(x, y) || seg(x, y, 0.62, 0.38, 0.84, 0.62, 0.06) || seg(x, y, 0.84, 0.38, 0.62, 0.62, 0.06);
  },
  lock(x, y) {
    const body = rrect(x, y, 0.24, 0.45, 0.76, 0.84, 0.07);
    const shackle = ring(x, y, 0.5, 0.42, 0.14, 0.22) && y <= 0.45;
    const hole = disc(x, y, 0.5, 0.6, 0.06) || rect(x, y, 0.475, 0.6, 0.525, 0.72);
    return (body || shackle) && !hole;
  },
  search(x, y) {
    return ring(x, y, 0.42, 0.42, 0.18, 0.27) || seg(x, y, 0.62, 0.62, 0.82, 0.82, 0.09) || disc(x, y, 0.82, 0.82, 0.045);
  },
};

const outDir = process.argv[2] || path.join(__dirname, '..', 'public', 'ui');
fs.mkdirSync(outDir, { recursive: true });
for (const [name, fn] of Object.entries(ICONS)) {
  const buf = Buffer.alloc(N * N * 4);
  for (let py = 0; py < N; py++) {
    for (let px = 0; px < N; px++) {
      let hit = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          if (fn((px + (sx + 0.5) / SS) / N, (py + (sy + 0.5) / SS) / N)) hit++;
        }
      }
      const o = (py * N + px) * 4;
      buf[o] = 255;
      buf[o + 1] = 255;
      buf[o + 2] = 255;
      buf[o + 3] = Math.round((hit / (SS * SS)) * 255);
    }
  }
  const b = png(N, N, buf);
  fs.writeFileSync(path.join(outDir, name + '.b64'), b.toString('base64'));
  fs.writeFileSync(path.join(outDir, '_' + name + '.png'), b);
  console.log(name, b.length);
}
