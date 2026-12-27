// Draws the toolbar icons (icons/icon-<size>.png) with no dependencies:
// a blue rounded square with three white "form lines" and an orange NEW dot.
//   node scripts/make-icons.mjs

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'icons');
const SIZES = [16, 32, 48, 128];
const BLUE = [29, 78, 216];
const WHITE = [255, 255, 255];
const ORANGE = [245, 158, 11];

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

// LeftBlank mark, in unit coordinates (0..1): a form with two filled fields (white bars)
// and one field left blank for you (amber outline with a cursor). Returns a colour or null.
function inRoundRect(x, y, x0, y0, x1, y1, r) {
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r && x >= x0 && x <= x1 && y >= y0 && y <= y1;
}
function shade(x, y) {
  if (!inRoundRect(x, y, 0, 0, 1, 1, 0.24)) return null;
  const bar = (y0, x1) => inRoundRect(x, y, 0.2, y0, x1, y0 + 0.12, 0.06);
  if (bar(0.2, 0.8) || bar(0.38, 0.62)) return WHITE;
  // The blank field: outline only.
  const outer = inRoundRect(x, y, 0.2, 0.58, 0.8, 0.82, 0.07);
  const inner = inRoundRect(x, y, 0.27, 0.65, 0.73, 0.75, 0.03);
  if (outer && !inner) return ORANGE;
  if (x >= 0.32 && x <= 0.37 && y >= 0.645 && y <= 0.755) return ORANGE; // cursor
  return BLUE;
}

function png(size) {
  const ss = 4; // supersampling for smooth edges
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let rr = 0, gg = 0, bb = 0, aa = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const c = shade((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size);
          if (!c) continue;
          rr += c[0]; gg += c[1]; bb += c[2]; aa += 1;
        }
      }
      const o = py * (size * 4 + 1) + 1 + px * 4;
      if (aa) {
        raw[o] = Math.round(rr / aa);
        raw[o + 1] = Math.round(gg / aa);
        raw[o + 2] = Math.round(bb / aa);
      }
      raw[o + 3] = Math.round((aa / (ss * ss)) * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const s of SIZES) fs.writeFileSync(path.join(OUT_DIR, `icon-${s}.png`), png(s));
console.log(`Wrote ${SIZES.map((s) => `icon-${s}.png`).join(', ')} to ${OUT_DIR}`);
