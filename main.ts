import { readFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PIC, DIG, TOTAL, regionCounts, badgeCounts } from './stories.ts';
import { SCENES } from './scenes.ts';
import { PINS } from './map.ts';

function header(buf: Buffer) {
  if (buf.length < 33 || buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('not a PNG');
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), depth: buf[24], color: buf[25] };
}

function chunkTypes(buf: Buffer) {
  const out: string[] = [];
  let p = 8;
  while (p + 8 <= buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.subarray(p + 4, p + 8).toString('latin1');
    out.push(type);
    p += 12 + len;
    if (type === 'IEND') break;
  }
  return out;
}

const src = process.argv[2] || 'entry.png';
const buf = readFileSync(src);
const h = header(buf);
const types = chunkTypes(buf);
const kb = buf.length / 1024;
const rc = regionCounts();
const bc = badgeCounts();
const regions = Object.keys(rc).length;
const regionSum = Object.values(rc).reduce((a, b) => a + b, 0);
const scenes = Object.keys(SCENES).length;
const ok: string[] = [];
const bad: string[] = [];
const chk = (cond: boolean, pass: string, fail: string) => (cond ? ok.push(pass) : bad.push(fail));

chk(h.w === 1024 && h.h === 1024, 'dimensions 1024x1024', `dimensions ${h.w}x${h.h}`);
chk(h.color === 2, 'RGB truecolor (color_type 2)', `color_type ${h.color}`);
chk(h.depth === 8, 'bit depth 8', `bit depth ${h.depth}`);
chk(types[0] === 'IHDR' && types[types.length - 1] === 'IEND', `chunk order IHDR..IEND (${types.length} chunks)`, 'chunk order wrong');
chk(kb >= 250 && kb <= 300, `file ${kb.toFixed(1)} KB inside 250-300 KB`, `file ${kb.toFixed(1)} KB outside 250-300 KB`);
chk(TOTAL === 39 && PIC.length === 10 && DIG.length === 29, 'stories 39 = 10 pictured + 29 digest', `stories ${TOTAL}`);
chk(regions === 12 && regionSum === 39, 'regions 12, counts sum 39', `regions ${regions} sum ${regionSum}`);
chk(scenes === 10, 'scenes 10', `scenes ${scenes}`);
chk(PINS.length === 10, 'pins 10', `pins ${PINS.length}`);
chk(bc.OFFICIAL === 2 && bc.CONFIRMED === 6 && bc.REPORTED === 1 && bc.CLAIM === 1, 'badges 2/6/1/1 = 10', JSON.stringify(bc));

const sha = createHash('sha256').update(buf).digest('hex');
console.log(`AUDIT stories=${TOTAL} pictured=${PIC.length} digest=${DIG.length} regions=${regions} scenes=${scenes} pins=${PINS.length}`);
console.log('REGIONS ' + JSON.stringify(rc));
console.log('BADGES ' + JSON.stringify(bc));
console.log(`PNG ${h.w}x${h.h} depth=${h.depth} color=${h.color} ${kb.toFixed(1)} KB chunks=${types.length}`);
console.log('SHA256 ' + sha);
console.log('PASS: ' + ok.join(' | '));
if (bad.length) { console.log('FAIL: ' + bad.join(' | ')); process.exit(1); }

const outdir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
mkdirSync(outdir, { recursive: true });
copyFileSync(src, outdir + '/entry.png');
console.log('copied -> ' + outdir + '/entry.png');
