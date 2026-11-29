import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync, deflateSync } from 'node:zlib';

const src = readFileSync(process.argv[2] || 'entry-raw.png');
const W = src.readUInt32BE(16), H = src.readUInt32BE(20);
let p = 8; const idat: Buffer[] = [];
while (p + 8 <= src.length) {
  const len = src.readUInt32BE(p); const t = src.subarray(p + 4, p + 8).toString('latin1');
  if (t === 'IDAT') idat.push(src.subarray(p + 8, p + 8 + len));
  p += 12 + len;
  if (t === 'IEND') break;
}
const raw = inflateSync(Buffer.concat(idat));
const BPP = 3, stride = W * BPP;
const out = Buffer.alloc(H * (stride + 1));
const prev = Buffer.alloc(stride);
const cur = Buffer.alloc(stride);
for (let y = 0; y < H; y++) {
  const off = y * (stride + 1); const ft = raw[off];
  for (let x = 0; x < stride; x++) {
    const v = raw[off + 1 + x];
    const a = x >= BPP ? cur[x - BPP] : 0, b = prev[x], c = x >= BPP ? prev[x - BPP] : 0;
    let outv = v;
    if (ft === 1) outv = v + a;
    else if (ft === 2) outv = v + b;
    else if (ft === 3) outv = v + ((a + b) >> 1);
    else if (ft === 4) {
      const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
      outv = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
    }
    cur[x] = outv & 255;
  }
  // deterministic re-encode: filter 0 (None) on every row, then deflate level 9
  const o2 = y * (stride + 1);
  out[o2] = 0;
  cur.copy(out, o2 + 1);
  cur.copy(prev);
}
const crcT = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc = (b: Buffer) => { let c = -1; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const mk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const tb = Buffer.from(type, 'latin1');
  const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(Buffer.concat([tb, data])));
  return Buffer.concat([len, tb, data, cr]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const png = Buffer.concat([
  Buffer.from('89504e470d0a1a0a', 'hex'),
  mk('IHDR', ihdr),
  mk('IDAT', deflateSync(out, { level: 9, memLevel: 8, strategy: 0 })),
  mk('IEND', Buffer.alloc(0)),
]);
writeFileSync(process.argv[3] || 'entry.png', png);
console.log('re-encoded', W + 'x' + H, 'color_type 2', png.length, 'bytes', (png.length / 1024).toFixed(1) + ' KB');
