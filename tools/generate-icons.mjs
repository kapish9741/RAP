// Generates the PWA icons (192/512/maskable/apple-touch) for the three apps without any image
// tooling: pixels are drawn in JS and encoded as PNG with node:zlib. Run: node tools/generate-icons.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

function png(size, paint) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = paint(x + 0.5, y + 0.5, size);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = a;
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
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const BG = [24, 24, 27]; // zinc-900
const FG = [250, 250, 250];

/** A map-pin mark: circle head with a hole, tapering to a point. Antialiased by coverage. */
function mark(x, y, size, scale, accent) {
  const cx = size / 2;
  const cy = size * 0.45;
  const R = size * 0.2 * scale;
  const d = Math.hypot(x - cx, y - cy);
  const head = d <= R;
  const hole = d <= R * 0.42;
  // Tail: triangle from the head's sides down to the tip.
  const tipY = cy + R * 1.75;
  const t = (y - cy) / (tipY - cy);
  const halfWidth = R * 0.92 * (1 - t);
  const tail = y > cy && y < tipY && Math.abs(x - cx) <= halfWidth;
  if (hole) return accent;
  return head || tail ? FG : null;
}

function icon(size, { maskable, accent }) {
  return png(size, (x, y, s) => {
    const r = s * 0.22;
    const inside =
      maskable ||
      (() => {
        const dx = Math.max(Math.abs(x - s / 2) - (s / 2 - r), 0);
        const dy = Math.max(Math.abs(y - s / 2) - (s / 2 - r), 0);
        return Math.hypot(dx, dy) <= r;
      })();
    if (!inside) return [0, 0, 0, 0];
    const m = mark(x, y, s, maskable ? 0.78 : 1, accent);
    return [...(m ?? BG), 255];
  });
}

const apps = {
  'customer-web': [220, 38, 38], // the pin's dot marks each app
  'mechanic-web': [37, 99, 235],
  'admin-web': [161, 161, 170],
};
for (const [app, accent] of Object.entries(apps)) {
  const dir = new URL(`../apps/${app}/public/icons/`, import.meta.url);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL('icon-192.png', dir), icon(192, { maskable: false, accent }));
  writeFileSync(new URL('icon-512.png', dir), icon(512, { maskable: false, accent }));
  writeFileSync(new URL('icon-maskable-512.png', dir), icon(512, { maskable: true, accent }));
  writeFileSync(new URL('apple-touch-icon.png', dir), icon(180, { maskable: true, accent }));
}
console.log('icons written');
