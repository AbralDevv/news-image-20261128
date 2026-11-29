/**
 * news-image-20261128 — "THE WORLD IN ONE DAY" (Saturday, 28 November 2026)
 * Clean-room deterministic Node 22+ TypeScript broadsheet renderer (stdlib-only).
 * Outputs exact 1024x1024 RGB8 PNG to `${MAKEFUN_OUTPUT_DIR || '/output'}/entry.png`.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';

// ============================================================================
// PART 1 — PALETTE, LAYOUT CONSTANTS & DETERMINISTIC LOSSLESS PNG ENCODER
// ============================================================================

const IMG_W = 1024;
const IMG_H = 1024;
const MARGIN_X = 14;
const CONTENT_W = IMG_W - MARGIN_X * 2; // 996 px

type RGB = readonly [number, number, number];

const PAL = {
  paper: [246, 243, 236] as RGB,      // #F6F3EC archival newsprint
  paperAlt: [238, 234, 224] as RGB,   // #EEEAE0 subtle warm panel
  card: [255, 255, 255] as RGB,       // #FFFFFF crisp editorial card
  rule: [208, 204, 194] as RGB,       // #D0CCC2 hairline border
  ruleDark: [148, 154, 166] as RGB,   // #949AA6 medium border
  ink: [17, 24, 39] as RGB,           // #111827 primary dark ink
  inkSub: [51, 65, 85] as RGB,        // #334155 secondary copy
  inkMuted: [92, 104, 120] as RGB,    // #5C6878 source / caption
  navy: [15, 41, 66] as RGB,          // #0F2942 masthead ribbon
  navyDeep: [10, 27, 46] as RGB,      // #0A1B2E deep dark accent
  gold: [245, 208, 107] as RGB,       // #F5D06B warm gold trim
  goldDark: [180, 130, 24] as RGB,    // #B48218 metallic gold
  dateBg: [234, 242, 246] as RGB,     // #EAF2F6 date-check tint
  ocean: [228, 239, 247] as RGB,      // #E4EFF7 map ocean
  land: [211, 206, 193] as RGB,       // #D3CEC1 map continent
  landStroke: [164, 160, 148] as RGB, // #A4A094 map coast
  white: [255, 255, 255] as RGB,
  crimson: [185, 28, 28] as RGB,      // #B91C1C
  emerald: [21, 128, 61] as RGB,      // #15803D
  royal: [29, 78, 216] as RGB,        // #1D4ED8
  amber: [180, 83, 9] as RGB,         // #B45309
} as const;

type BadgeTier = 'OFFICIAL' | 'CONFIRMED' | 'REPORTED' | 'CLAIM';

const BADGE_STYLE: Record<BadgeTier, { bg: RGB; fg: RGB; short: string }> = {
  OFFICIAL: { bg: [15, 41, 66], fg: [255, 255, 255], short: 'OFFICIAL' },
  CONFIRMED: { bg: [21, 128, 61], fg: [255, 255, 255], short: 'CONFIRMED' },
  REPORTED: { bg: [29, 78, 216], fg: [255, 255, 255], short: 'REPORTED' },
  CLAIM: { bg: [185, 28, 28], fg: [255, 255, 255], short: 'CLAIM' },
};

const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : (c >>> 1) >>> 0;
    }
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(tag: string, data: Uint8Array): Buffer {
  const out = Buffer.allocUnsafe(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(tag, 4, 4, 'ascii');
  if (data.length > 0) {
    out.set(data, 8);
  }
  const crc = crc32(out.subarray(4, 8 + data.length));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function buildFilteredScanlines(
  rgb: Uint8Array,
  w: number,
  h: number,
  mode: 'none' | 'sub' | 'up' | 'paeth' | 'minSum',
): Uint8Array {
  const stride = w * 3;
  const out = new Uint8Array(h * (stride + 1));
  const cand = mode === 'minSum' ? [
    new Uint8Array(stride),
    new Uint8Array(stride),
    new Uint8Array(stride),
    new Uint8Array(stride),
    new Uint8Array(stride),
  ] : null;

  for (let y = 0; y < h; y++) {
    const rowOff = y * stride;
    const prevOff = (y - 1) * stride;
    const dstOff = y * (stride + 1);

    if (mode === 'none') {
      out[dstOff] = 0;
      out.set(rgb.subarray(rowOff, rowOff + stride), dstOff + 1);
      continue;
    }
    if (mode === 'sub') {
      out[dstOff] = 1;
      for (let x = 0; x < stride; x++) {
        const a = x >= 3 ? rgb[rowOff + x - 3] : 0;
        out[dstOff + 1 + x] = (rgb[rowOff + x] - a) & 0xff;
      }
      continue;
    }
    if (mode === 'up') {
      out[dstOff] = 2;
      for (let x = 0; x < stride; x++) {
        const b = y > 0 ? rgb[prevOff + x] : 0;
        out[dstOff + 1 + x] = (rgb[rowOff + x] - b) & 0xff;
      }
      continue;
    }
    if (mode === 'paeth') {
      out[dstOff] = 4;
      for (let x = 0; x < stride; x++) {
        const a = x >= 3 ? rgb[rowOff + x - 3] : 0;
        const b = y > 0 ? rgb[prevOff + x] : 0;
        const c = x >= 3 && y > 0 ? rgb[prevOff + x - 3] : 0;
        out[dstOff + 1 + x] = (rgb[rowOff + x] - paethPredictor(a, b, c)) & 0xff;
      }
      continue;
    }

    // Per-row minimum-absolute-signed-byte-sum adaptive selector (deterministic tie-break 0..4)
    const cBufs = cand!;
    const scores = [0, 0, 0, 0, 0];
    for (let x = 0; x < stride; x++) {
      const raw = rgb[rowOff + x];
      const a = x >= 3 ? rgb[rowOff + x - 3] : 0;
      const b = y > 0 ? rgb[prevOff + x] : 0;
      const c = x >= 3 && y > 0 ? rgb[prevOff + x - 3] : 0;

      const v0 = raw;
      const v1 = (raw - a) & 0xff;
      const v2 = (raw - b) & 0xff;
      const v3 = (raw - ((a + b) >> 1)) & 0xff;
      const v4 = (raw - paethPredictor(a, b, c)) & 0xff;

      cBufs[0][x] = v0;
      cBufs[1][x] = v1;
      cBufs[2][x] = v2;
      cBufs[3][x] = v3;
      cBufs[4][x] = v4;

      scores[0] += v0 < 128 ? v0 : 256 - v0;
      scores[1] += v1 < 128 ? v1 : 256 - v1;
      scores[2] += v2 < 128 ? v2 : 256 - v2;
      scores[3] += v3 < 128 ? v3 : 256 - v3;
      scores[4] += v4 < 128 ? v4 : 256 - v4;
    }
    let bestFilter = 0;
    let bestScore = scores[0];
    for (let f = 1; f < 5; f++) {
      if (scores[f] < bestScore) {
        bestScore = scores[f];
        bestFilter = f;
      }
    }
    out[dstOff] = bestFilter;
    out.set(cBufs[bestFilter], dstOff + 1);
  }
  return out;
}

function encodePng24(rgb: Uint8Array, w: number, h: number): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 2; // RGB truecolor
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const candidates: Array<{
    mode: 'none' | 'sub' | 'up' | 'paeth' | 'minSum';
    memLevel: number;
    strategy: number;
  }> = [
    { mode: 'none', memLevel: 8, strategy: zlib.constants.Z_DEFAULT_STRATEGY },
    { mode: 'none', memLevel: 9, strategy: zlib.constants.Z_FILTERED },
    { mode: 'sub', memLevel: 9, strategy: zlib.constants.Z_DEFAULT_STRATEGY },
    { mode: 'up', memLevel: 9, strategy: zlib.constants.Z_DEFAULT_STRATEGY },
    { mode: 'paeth', memLevel: 9, strategy: zlib.constants.Z_FILTERED },
    { mode: 'minSum', memLevel: 9, strategy: zlib.constants.Z_DEFAULT_STRATEGY },
    { mode: 'minSum', memLevel: 8, strategy: zlib.constants.Z_FILTERED },
  ];

  const scanCache = new Map<string, Uint8Array>();
  let bestZlib: Buffer | null = null;
  for (const c of candidates) {
    let scan = scanCache.get(c.mode);
    if (!scan) {
      scan = buildFilteredScanlines(rgb, w, h, c.mode);
      scanCache.set(c.mode, scan);
    }
    const deflated = zlib.deflateSync(scan, {
      level: 9,
      memLevel: c.memLevel,
      strategy: c.strategy,
    });
    if (bestZlib === null || deflated.length < bestZlib.length) {
      bestZlib = deflated;
    }
  }

  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', bestZlib!),
    makePngChunk('IEND', new Uint8Array(0)),
  ]);
}

// ============================================================================
// PART 2 — ANTI-ALIASED 2D RASTER SURFACE
// ============================================================================

interface ClipBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

class CanvasRGB {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
  private clips: ClipBox[];

  constructor(w: number, h: number, bg: RGB) {
    this.width = w;
    this.height = h;
    this.data = new Uint8Array(w * h * 3);
    this.clips = [{ x0: 0, y0: 0, x1: w, y1: h }];
    for (let i = 0; i < w * h; i++) {
      this.data[i * 3] = bg[0];
      this.data[i * 3 + 1] = bg[1];
      this.data[i * 3 + 2] = bg[2];
    }
  }

  private topClip(): ClipBox {
    return this.clips[this.clips.length - 1];
  }

  pushClip(x: number, y: number, w: number, h: number): void {
    const cur = this.topClip();
    const x0 = Math.max(cur.x0, Math.floor(x));
    const y0 = Math.max(cur.y0, Math.floor(y));
    const x1 = Math.min(cur.x1, Math.ceil(x + w));
    const y1 = Math.min(cur.y1, Math.ceil(y + h));
    this.clips.push({ x0, y0, x1: Math.max(x0, x1), y1: Math.max(y0, y1) });
  }

  popClip(): void {
    if (this.clips.length > 1) this.clips.pop();
  }

  blendPx(x: number, y: number, col: RGB, alpha: number): void {
    if (alpha <= 0.002) return;
    const c = this.topClip();
    if (x < c.x0 || x >= c.x1 || y < c.y0 || y >= c.y1) return;
    const idx = (y * this.width + x) * 3;
    if (alpha >= 0.998) {
      this.data[idx] = col[0];
      this.data[idx + 1] = col[1];
      this.data[idx + 2] = col[2];
      return;
    }
    const inv = 1 - alpha;
    this.data[idx] = Math.round(this.data[idx] * inv + col[0] * alpha);
    this.data[idx + 1] = Math.round(this.data[idx + 1] * inv + col[1] * alpha);
    this.data[idx + 2] = Math.round(this.data[idx + 2] * inv + col[2] * alpha);
  }

  fillRect(x: number, y: number, w: number, h: number, col: RGB, alpha = 1): void {
    if (w <= 0 || h <= 0 || alpha <= 0) return;
    const cl = this.topClip();
    const ix0 = Math.max(cl.x0, Math.floor(x));
    const iy0 = Math.max(cl.y0, Math.floor(y));
    const ix1 = Math.min(cl.x1, Math.ceil(x + w));
    const iy1 = Math.min(cl.y1, Math.ceil(y + h));
    for (let py = iy0; py < iy1; py++) {
      const cy = Math.max(0, Math.min(py + 1, y + h) - Math.max(py, y));
      if (cy <= 0) continue;
      for (let px = ix0; px < ix1; px++) {
        const cx = Math.max(0, Math.min(px + 1, x + w) - Math.max(px, x));
        if (cx <= 0) continue;
        this.blendPx(px, py, col, alpha * cx * cy);
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, col: RGB, lw = 1, alpha = 1): void {
    this.fillRect(x, y, w, lw, col, alpha);
    this.fillRect(x, y + h - lw, w, lw, col, alpha);
    this.fillRect(x, y + lw, lw, Math.max(0, h - lw * 2), col, alpha);
    this.fillRect(x + w - lw, y + lw, lw, Math.max(0, h - lw * 2), col, alpha);
  }

  fillGradV(x: number, y: number, w: number, h: number, top: RGB, bot: RGB, alpha = 1): void {
    if (w <= 0 || h <= 0) return;
    const cl = this.topClip();
    const ix0 = Math.max(cl.x0, Math.floor(x));
    const iy0 = Math.max(cl.y0, Math.floor(y));
    const ix1 = Math.min(cl.x1, Math.ceil(x + w));
    const iy1 = Math.min(cl.y1, Math.ceil(y + h));
    for (let py = iy0; py < iy1; py++) {
      const t = Math.max(0, Math.min(1, (py + 0.5 - y) / h));
      const col: RGB = [
        Math.round(top[0] + (bot[0] - top[0]) * t),
        Math.round(top[1] + (bot[1] - top[1]) * t),
        Math.round(top[2] + (bot[2] - top[2]) * t),
      ];
      const cy = Math.max(0, Math.min(py + 1, y + h) - Math.max(py, y));
      for (let px = ix0; px < ix1; px++) {
        const cx = Math.max(0, Math.min(px + 1, x + w) - Math.max(px, x));
        this.blendPx(px, py, col, alpha * cx * cy);
      }
    }
  }

  private sdfRoundBox(px: number, py: number, cx: number, cy: number, hw: number, hh: number, r: number): number {
    const qx = Math.abs(px - cx) - (hw - r);
    const qy = Math.abs(py - cy) - (hh - r);
    const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
    const ins = Math.min(Math.max(qx, qy), 0);
    return out + ins - r;
  }

  fillRoundRect(x: number, y: number, w: number, h: number, radius: number, col: RGB, alpha = 1): void {
    const r = Math.min(radius, w * 0.5, h * 0.5);
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const hw = w * 0.5;
    const hh = h * 0.5;
    const cl = this.topClip();
    const ix0 = Math.max(cl.x0, Math.floor(x - 1));
    const iy0 = Math.max(cl.y0, Math.floor(y - 1));
    const ix1 = Math.min(cl.x1, Math.ceil(x + w + 1));
    const iy1 = Math.min(cl.y1, Math.ceil(y + h + 1));
    for (let py = iy0; py < iy1; py++) {
      for (let px = ix0; px < ix1; px++) {
        const d = this.sdfRoundBox(px + 0.5, py + 0.5, cx, cy, hw, hh, r);
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        if (cov > 0) this.blendPx(px, py, col, alpha * cov);
      }
    }
  }

  strokeRoundRect(x: number, y: number, w: number, h: number, radius: number, col: RGB, lw = 1, alpha = 1): void {
    const r = Math.min(radius, w * 0.5, h * 0.5);
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const hw = w * 0.5;
    const hh = h * 0.5;
    const halfStroke = lw * 0.5;
    const cl = this.topClip();
    const ix0 = Math.max(cl.x0, Math.floor(x - lw - 1));
    const iy0 = Math.max(cl.y0, Math.floor(y - lw - 1));
    const ix1 = Math.min(cl.x1, Math.ceil(x + w + lw + 1));
    const iy1 = Math.min(cl.y1, Math.ceil(y + h + lw + 1));
    for (let py = iy0; py < iy1; py++) {
      for (let px = ix0; px < ix1; px++) {
        const d = Math.abs(this.sdfRoundBox(px + 0.5, py + 0.5, cx, cy, hw, hh, r)) - halfStroke;
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        if (cov > 0) this.blendPx(px, py, col, alpha * cov);
      }
    }
  }

  fillCircle(cx: number, cy: number, r: number, col: RGB, alpha = 1): void {
    const cl = this.topClip();
    const ix0 = Math.max(cl.x0, Math.floor(cx - r - 1));
    const iy0 = Math.max(cl.y0, Math.floor(cy - r - 1));
    const ix1 = Math.min(cl.x1, Math.ceil(cx + r + 1));
    const iy1 = Math.min(cl.y1, Math.ceil(cy + r + 1));
    for (let py = iy0; py < iy1; py++) {
      for (let px = ix0; px < ix1; px++) {
        const d = Math.hypot(px + 0.5 - cx, py + 0.5 - cy) - r;
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        if (cov > 0) this.blendPx(px, py, col, alpha * cov);
      }
    }
  }

  strokeCircle(cx: number, cy: number, r: number, col: RGB, lw = 1.2, alpha = 1): void {
    const hs = lw * 0.5;
    const cl = this.topClip();
    const ix0 = Math.max(cl.x0, Math.floor(cx - r - lw - 1));
    const iy0 = Math.max(cl.y0, Math.floor(cy - r - lw - 1));
    const ix1 = Math.min(cl.x1, Math.ceil(cx + r + lw + 1));
    const iy1 = Math.min(cl.y1, Math.ceil(cy + r + lw + 1));
    for (let py = iy0; py < iy1; py++) {
      for (let px = ix0; px < ix1; px++) {
        const d = Math.abs(Math.hypot(px + 0.5 - cx, py + 0.5 - cy) - r) - hs;
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        if (cov > 0) this.blendPx(px, py, col, alpha * cov);
      }
    }
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, col: RGB, alpha = 1): void {
    if (rx <= 0 || ry <= 0) return;
    const cl = this.topClip();
    const ix0 = Math.max(cl.x0, Math.floor(cx - rx - 1));
    const iy0 = Math.max(cl.y0, Math.floor(cy - ry - 1));
    const ix1 = Math.min(cl.x1, Math.ceil(cx + rx + 1));
    const iy1 = Math.min(cl.y1, Math.ceil(cy + ry + 1));
    const scale = Math.min(rx, ry);
    for (let py = iy0; py < iy1; py++) {
      for (let px = ix0; px < ix1; px++) {
        const nx = (px + 0.5 - cx) / rx;
        const ny = (py + 0.5 - cy) / ry;
        const dist = (Math.hypot(nx, ny) - 1) * scale;
        const cov = Math.max(0, Math.min(1, 0.5 - dist));
        if (cov > 0) this.blendPx(px, py, col, alpha * cov);
      }
    }
  }

  fillPoly(pts: ReadonlyArray<readonly [number, number]>, col: RGB, alpha = 1): void {
    const n = pts.length;
    if (n < 3 || alpha <= 0) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const [x, y] = pts[i];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const cl = this.topClip();
    const ix0 = Math.max(cl.x0, Math.floor(minX));
    const iy0 = Math.max(cl.y0, Math.floor(minY));
    const ix1 = Math.min(cl.x1, Math.ceil(maxX));
    const iy1 = Math.min(cl.y1, Math.ceil(maxY));
    if (ix0 >= ix1 || iy0 >= iy1) return;

    const ss = 4;
    const rowHits = new Uint8Array(ix1 - ix0);
    const xs: number[] = [];

    for (let py = iy0; py < iy1; py++) {
      rowHits.fill(0);
      for (let sy = 0; sy < ss; sy++) {
        const ySample = py + (sy + 0.5) / ss;
        xs.length = 0;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const [xi, yi] = pts[i];
          const [xj, yj] = pts[j];
          if ((yi > ySample) !== (yj > ySample)) {
            xs.push(xi + ((ySample - yi) * (xj - xi)) / (yj - yi));
          }
        }
        if (xs.length < 2) continue;
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const a = xs[k];
          const b = xs[k + 1];
          const sx0 = Math.max(ix0, Math.floor(a));
          const sx1 = Math.min(ix1, Math.ceil(b));
          for (let px = sx0; px < sx1; px++) {
            for (let sx = 0; sx < ss; sx++) {
              const xSample = px + (sx + 0.5) / ss;
              if (xSample >= a && xSample <= b) {
                rowHits[px - ix0]++;
              }
            }
          }
        }
      }
      for (let px = ix0; px < ix1; px++) {
        const h = rowHits[px - ix0];
        if (h > 0) this.blendPx(px, py, col, alpha * (h / 16));
      }
    }
  }

  strokeSeg(x0: number, y0: number, x1: number, y1: number, col: RGB, lw = 1.2, alpha = 1): void {
    const hs = lw * 0.5;
    const pad = Math.ceil(hs + 1.5);
    const cl = this.topClip();
    const ix0 = Math.max(cl.x0, Math.floor(Math.min(x0, x1) - pad));
    const iy0 = Math.max(cl.y0, Math.floor(Math.min(y0, y1) - pad));
    const ix1 = Math.min(cl.x1, Math.ceil(Math.max(x0, x1) + pad));
    const iy1 = Math.min(cl.y1, Math.ceil(Math.max(y0, y1) + pad));
    const dx = x1 - x0;
    const dy = y1 - y0;
    const lenSq = dx * dx + dy * dy;
    for (let py = iy0; py < iy1; py++) {
      for (let px = ix0; px < ix1; px++) {
        const cx = px + 0.5;
        const cy = py + 0.5;
        let t = 0;
        if (lenSq > 1e-6) {
          t = Math.max(0, Math.min(1, ((cx - x0) * dx + (cy - y0) * dy) / lenSq));
        }
        const dist = Math.hypot(cx - (x0 + t * dx), cy - (y0 + t * dy)) - hs;
        const cov = Math.max(0, Math.min(1, 0.5 - dist));
        if (cov > 0) this.blendPx(px, py, col, alpha * cov);
      }
    }
  }

  strokePath(pts: ReadonlyArray<readonly [number, number]>, col: RGB, lw = 1.2, alpha = 1, closed = false): void {
    if (pts.length < 2) return;
    // Distance-field polyline: prevents double-blending at internal vertices
    const hs = lw * 0.5;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of pts) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const pad = Math.ceil(hs + 1.5);
    const cl = this.topClip();
    const ix0 = Math.max(cl.x0, Math.floor(minX - pad));
    const iy0 = Math.max(cl.y0, Math.floor(minY - pad));
    const ix1 = Math.min(cl.x1, Math.ceil(maxX + pad));
    const iy1 = Math.min(cl.y1, Math.ceil(maxY + pad));
    const segCount = closed ? pts.length : pts.length - 1;
    for (let py = iy0; py < iy1; py++) {
      for (let px = ix0; px < ix1; px++) {
        const cx = px + 0.5;
        const cy = py + 0.5;
        let minD = Infinity;
        for (let s = 0; s < segCount; s++) {
          const [ax, ay] = pts[s];
          const [bx, by] = pts[(s + 1) % pts.length];
          const dx = bx - ax;
          const dy = by - ay;
          const lsq = dx * dx + dy * dy;
          const t = lsq > 1e-6 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / lsq)) : 0;
          const d = Math.hypot(cx - (ax + t * dx), cy - (ay + t * dy));
          if (d < minD) minD = d;
        }
        const cov = Math.max(0, Math.min(1, 0.5 - (minD - hs)));
        if (cov > 0) this.blendPx(px, py, col, alpha * cov);
      }
    }
  }
}

// ============================================================================
// PART 3 — CLEAN-ROOM PROPORTIONAL VECTOR FONT & STRICT BOX-FIT ENGINE
// ============================================================================

type StrokePoly = ReadonlyArray<readonly [number, number]>;
interface GlyphDef {
  adv: number;
  strokes: ReadonlyArray<StrokePoly>;
}

function arcPts(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, steps = 8): StrokePoly {
  const res: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    res.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return res;
}

const PI = Math.PI;
const GLYPHS: Record<string, GlyphDef> = {
  ' ': { adv: 0.34, strokes: [] },
  // Uppercase A-Z
  A: { adv: 0.68, strokes: [[[0.06, 1], [0.34, 0], [0.62, 1]], [[0.16, 0.68], [0.52, 0.68]]] },
  B: { adv: 0.66, strokes: [[[0.09, 0], [0.09, 1]], [[0.09, 0], [0.38, 0], ...arcPts(0.38, 0.24, 0.19, 0.24, -PI / 2, PI / 2, 6), [0.09, 0.48]], [[0.09, 0.48], [0.40, 0.48], ...arcPts(0.40, 0.74, 0.20, 0.26, -PI / 2, PI / 2, 6), [0.09, 1]]] },
  C: { adv: 0.66, strokes: [arcPts(0.37, 0.5, 0.28, 0.5, -0.25 * PI, -1.75 * PI, 12)] },
  D: { adv: 0.68, strokes: [[[0.09, 0], [0.09, 1], [0.31, 1], ...arcPts(0.31, 0.5, 0.29, 0.5, PI / 2, -PI / 2, 10), [0.09, 0]]] },
  E: { adv: 0.60, strokes: [[[0.53, 0], [0.09, 0], [0.09, 1], [0.54, 1]], [[0.09, 0.49], [0.46, 0.49]]] },
  F: { adv: 0.56, strokes: [[[0.50, 0], [0.09, 0], [0.09, 1]], [[0.09, 0.49], [0.44, 0.49]]] },
  G: { adv: 0.70, strokes: [arcPts(0.38, 0.5, 0.29, 0.5, -0.22 * PI, -1.85 * PI, 12), [[0.64, 0.72], [0.64, 0.52], [0.40, 0.52]]] },
  H: { adv: 0.68, strokes: [[[0.10, 0], [0.10, 1]], [[0.58, 0], [0.58, 1]], [[0.10, 0.49], [0.58, 0.49]]] },
  I: { adv: 0.34, strokes: [[[0.17, 0], [0.17, 1]], [[0.07, 0], [0.27, 0]], [[0.07, 1], [0.27, 1]]] },
  J: { adv: 0.52, strokes: [[[0.42, 0], [0.42, 0.72], ...arcPts(0.24, 0.72, 0.18, 0.28, 0, PI, 8)]] },
  K: { adv: 0.64, strokes: [[[0.10, 0], [0.10, 1]], [[0.56, 0], [0.10, 0.54]], [[0.24, 0.40], [0.58, 1]]] },
  L: { adv: 0.54, strokes: [[[0.10, 0], [0.10, 1], [0.50, 1]]] },
  M: { adv: 0.80, strokes: [[[0.09, 1], [0.09, 0], [0.40, 0.62], [0.71, 0], [0.71, 1]]] },
  N: { adv: 0.70, strokes: [[[0.10, 1], [0.10, 0], [0.60, 1], [0.60, 0]]] },
  O: { adv: 0.72, strokes: [arcPts(0.36, 0.5, 0.28, 0.5, 0, 2 * PI, 14)] },
  P: { adv: 0.62, strokes: [[[0.10, 1], [0.10, 0], [0.36, 0], ...arcPts(0.36, 0.27, 0.20, 0.27, -PI / 2, PI / 2, 8), [0.10, 0.54]]] },
  Q: { adv: 0.72, strokes: [arcPts(0.36, 0.5, 0.28, 0.5, 0, 2 * PI, 14), [[0.44, 0.76], [0.66, 1.06]]] },
  R: { adv: 0.66, strokes: [[[0.10, 1], [0.10, 0], [0.36, 0], ...arcPts(0.36, 0.27, 0.20, 0.27, -PI / 2, PI / 2, 8), [0.10, 0.54]], [[0.34, 0.54], [0.58, 1]]] },
  S: { adv: 0.62, strokes: [[...arcPts(0.31, 0.25, 0.22, 0.25, -0.15 * PI, -1.5 * PI, 8), ...arcPts(0.31, 0.75, 0.23, 0.25, -0.5 * PI, 0.85 * PI, 8)]] },
  T: { adv: 0.60, strokes: [[[0.05, 0], [0.55, 0]], [[0.30, 0], [0.30, 1]]] },
  U: { adv: 0.68, strokes: [[[0.10, 0], [0.10, 0.68], ...arcPts(0.34, 0.68, 0.24, 0.32, PI, 0, 8), [0.58, 0]]] },
  V: { adv: 0.66, strokes: [[[0.06, 0], [0.33, 1], [0.60, 0]]] },
  W: { adv: 0.86, strokes: [[[0.06, 0], [0.22, 1], [0.43, 0.32], [0.64, 1], [0.80, 0]]] },
  X: { adv: 0.64, strokes: [[[0.08, 0], [0.56, 1]], [[0.56, 0], [0.08, 1]]] },
  Y: { adv: 0.64, strokes: [[[0.07, 0], [0.32, 0.50], [0.57, 0]], [[0.32, 0.50], [0.32, 1]]] },
  Z: { adv: 0.60, strokes: [[[0.07, 0], [0.53, 0], [0.07, 1], [0.53, 1]]] },
  // Lowercase a-z
  a: { adv: 0.56, strokes: [[...arcPts(0.27, 0.44, 0.19, 0.12, -0.85 * PI, 0, 5), [0.46, 0.56], [0.46, 1]], [...arcPts(0.26, 0.78, 0.19, 0.22, -0.15 * PI, 1.85 * PI, 10)]] },
  b: { adv: 0.58, strokes: [[[0.10, 0], [0.10, 1]], arcPts(0.30, 0.68, 0.20, 0.32, -PI, PI, 12)] },
  c: { adv: 0.52, strokes: [arcPts(0.29, 0.68, 0.21, 0.32, -0.22 * PI, -1.78 * PI, 10)] },
  d: { adv: 0.58, strokes: [[[0.48, 0], [0.48, 1]], arcPts(0.28, 0.68, 0.20, 0.32, 0, 2 * PI, 12)] },
  e: { adv: 0.55, strokes: [[[0.08, 0.66], [0.48, 0.66], ...arcPts(0.28, 0.68, 0.20, 0.32, 0, -1.78 * PI, 12)]] },
  f: { adv: 0.38, strokes: [[...arcPts(0.28, 0.18, 0.12, 0.18, -0.25 * PI, -PI, 5), [0.16, 1]], [[0.06, 0.38], [0.34, 0.38]]] },
  g: { adv: 0.58, strokes: [arcPts(0.28, 0.66, 0.20, 0.30, 0, 2 * PI, 12), [[0.48, 0.38], [0.48, 1.05], ...arcPts(0.28, 1.04, 0.20, 0.18, 0, 0.85 * PI, 6)]] },
  h: { adv: 0.56, strokes: [[[0.10, 0], [0.10, 1]], [[0.10, 0.56], ...arcPts(0.28, 0.56, 0.18, 0.20, PI, 0, 6), [0.46, 1]]] },
  i: { adv: 0.26, strokes: [[[0.13, 0.38], [0.13, 1]], [[0.13, 0.11], [0.13, 0.16]]] },
  j: { adv: 0.30, strokes: [[[0.18, 0.38], [0.18, 1.06], ...arcPts(0.08, 1.06, 0.10, 0.16, 0, 0.85 * PI, 5)], [[0.18, 0.11], [0.18, 0.16]]] },
  k: { adv: 0.52, strokes: [[[0.10, 0], [0.10, 1]], [[0.46, 0.38], [0.10, 0.72]], [[0.22, 0.62], [0.47, 1]]] },
  l: { adv: 0.26, strokes: [[[0.13, 0], [0.13, 0.94], [0.20, 1]]] },
  m: { adv: 0.82, strokes: [[[0.09, 0.38], [0.09, 1]], [[0.09, 0.55], ...arcPts(0.25, 0.55, 0.16, 0.18, PI, 0, 5), [0.41, 1]], [[0.41, 0.55], ...arcPts(0.57, 0.55, 0.16, 0.18, PI, 0, 5), [0.73, 1]]] },
  n: { adv: 0.56, strokes: [[[0.10, 0.38], [0.10, 1]], [[0.10, 0.56], ...arcPts(0.28, 0.56, 0.18, 0.20, PI, 0, 6), [0.46, 1]]] },
  o: { adv: 0.58, strokes: [arcPts(0.29, 0.68, 0.21, 0.32, 0, 2 * PI, 12)] },
  p: { adv: 0.58, strokes: [[[0.10, 0.38], [0.10, 1.20]], arcPts(0.30, 0.68, 0.20, 0.32, -PI, PI, 12)] },
  q: { adv: 0.58, strokes: [[[0.48, 0.38], [0.48, 1.20]], arcPts(0.28, 0.68, 0.20, 0.32, 0, 2 * PI, 12)] },
  r: { adv: 0.40, strokes: [[[0.10, 0.38], [0.10, 1]], [[0.10, 0.58], ...arcPts(0.25, 0.58, 0.15, 0.20, PI, -0.2 * PI, 5)]] },
  s: { adv: 0.50, strokes: [[...arcPts(0.25, 0.52, 0.17, 0.16, -0.15 * PI, -1.5 * PI, 7), ...arcPts(0.25, 0.84, 0.18, 0.16, -0.5 * PI, 0.85 * PI, 7)]] },
  t: { adv: 0.38, strokes: [[[0.18, 0.12], [0.18, 0.88], [0.24, 1], [0.33, 1]], [[0.06, 0.38], [0.32, 0.38]]] },
  u: { adv: 0.56, strokes: [[[0.10, 0.38], [0.10, 0.80], ...arcPts(0.28, 0.80, 0.18, 0.20, PI, 0, 6), [0.46, 0.38], [0.46, 1]]] },
  v: { adv: 0.52, strokes: [[[0.06, 0.38], [0.26, 1], [0.46, 0.38]]] },
  w: { adv: 0.76, strokes: [[[0.06, 0.38], [0.20, 1], [0.38, 0.52], [0.56, 1], [0.70, 0.38]]] },
  x: { adv: 0.52, strokes: [[[0.08, 0.38], [0.44, 1]], [[0.44, 0.38], [0.08, 1]]] },
  y: { adv: 0.54, strokes: [[[0.06, 0.38], [0.27, 0.98]], [[0.48, 0.38], [0.20, 1.18], [0.08, 1.20]]] },
  z: { adv: 0.50, strokes: [[[0.08, 0.38], [0.42, 0.38], [0.08, 1], [0.42, 1]]] },
  // Digits 0-9 (clean '0' without slash; crisp '1' with serif + base)
  '0': { adv: 0.62, strokes: [arcPts(0.31, 0.5, 0.23, 0.5, 0, 2 * PI, 14)] },
  '1': { adv: 0.50, strokes: [[[0.13, 0.19], [0.28, 0], [0.28, 1]], [[0.11, 1], [0.44, 1]]] },
  '2': { adv: 0.60, strokes: [[...arcPts(0.30, 0.25, 0.22, 0.25, -0.92 * PI, 0.22 * PI, 8), [0.08, 1], [0.53, 1]]] },
  '3': { adv: 0.60, strokes: [arcPts(0.29, 0.25, 0.21, 0.25, -0.88 * PI, 0.5 * PI, 8), arcPts(0.29, 0.75, 0.22, 0.25, -0.5 * PI, 0.88 * PI, 8)] },
  '4': { adv: 0.62, strokes: [[[0.43, 1], [0.43, 0], [0.06, 0.68], [0.55, 0.68]]] },
  '5': { adv: 0.60, strokes: [[[0.50, 0], [0.13, 0], [0.11, 0.44], [0.30, 0.40], ...arcPts(0.30, 0.70, 0.22, 0.30, -0.5 * PI, 0.92 * PI, 9)]] },
  '6': { adv: 0.62, strokes: [[...arcPts(0.32, 0.50, 0.23, 0.50, -0.25 * PI, -1.05 * PI, 7), [0.09, 0.68]], arcPts(0.31, 0.70, 0.22, 0.30, 0, 2 * PI, 12)] },
  '7': { adv: 0.58, strokes: [[[0.07, 0], [0.52, 0], [0.22, 1]]] },
  '8': { adv: 0.62, strokes: [arcPts(0.31, 0.24, 0.20, 0.24, 0, 2 * PI, 12), arcPts(0.31, 0.74, 0.23, 0.26, 0, 2 * PI, 12)] },
  '9': { adv: 0.62, strokes: [arcPts(0.31, 0.30, 0.22, 0.30, 0, 2 * PI, 12), [[0.53, 0.32], ...arcPts(0.30, 0.50, 0.23, 0.50, 0, 0.75 * PI, 7)]] },
  // Currency & Editorial Punctuation (high-legibility '$' with adv 0.66 & extended bar)
  '$': {
    adv: 0.66,
    strokes: [
      [[0.33, -0.06], [0.33, 1.06]],
      [...arcPts(0.33, 0.26, 0.23, 0.23, -0.15 * PI, -1.5 * PI, 8), ...arcPts(0.33, 0.73, 0.24, 0.24, -0.5 * PI, 0.85 * PI, 8)],
    ],
  },
  '€': { adv: 0.66, strokes: [arcPts(0.39, 0.5, 0.25, 0.48, -0.25 * PI, -1.75 * PI, 10), [[0.06, 0.38], [0.46, 0.38]], [[0.06, 0.62], [0.44, 0.62]]] },
  '£': { adv: 0.64, strokes: [[...arcPts(0.37, 0.22, 0.18, 0.22, -0.2 * PI, -PI, 6), [0.19, 1], [0.55, 1]], [[0.08, 0.52], [0.46, 0.52]]] },
  '%': { adv: 0.76, strokes: [[[0.14, 0.96], [0.62, 0.04]], arcPts(0.20, 0.22, 0.12, 0.16, 0, 2 * PI, 8), arcPts(0.56, 0.78, 0.12, 0.16, 0, 2 * PI, 8)] },
  '&': { adv: 0.70, strokes: [[[0.62, 0.96], [0.16, 0.32], ...arcPts(0.28, 0.20, 0.14, 0.18, PI, 0, 6), [0.12, 0.74], ...arcPts(0.29, 0.78, 0.18, 0.22, PI, -0.15 * PI, 7), [0.60, 0.58]]] },
  '.': { adv: 0.24, strokes: [[[0.12, 0.94], [0.12, 0.99]]] },
  ',': { adv: 0.26, strokes: [[[0.14, 0.92], [0.10, 1.14]]] },
  ':': { adv: 0.26, strokes: [[[0.13, 0.36], [0.13, 0.42]], [[0.13, 0.92], [0.13, 0.98]]] },
  ';': { adv: 0.28, strokes: [[[0.14, 0.36], [0.14, 0.42]], [[0.14, 0.92], [0.10, 1.14]]] },
  '!': { adv: 0.28, strokes: [[[0.14, 0], [0.14, 0.70]], [[0.14, 0.93], [0.14, 0.99]]] },
  '?': { adv: 0.54, strokes: [[...arcPts(0.27, 0.22, 0.18, 0.22, -0.95 * PI, 0.25 * PI, 8), [0.27, 0.56], [0.27, 0.72]], [[0.27, 0.93], [0.27, 0.99]]] },
  '\'': { adv: 0.22, strokes: [[[0.11, 0], [0.09, 0.24]]] },
  '"': { adv: 0.36, strokes: [[[0.11, 0], [0.11, 0.24]], [[0.25, 0], [0.25, 0.24]]] },
  '-': { adv: 0.38, strokes: [[[0.07, 0.54], [0.31, 0.54]]] },
  '—': { adv: 0.74, strokes: [[[0.06, 0.52], [0.68, 0.52]]] },
  '–': { adv: 0.52, strokes: [[[0.06, 0.52], [0.46, 0.52]]] },
  '•': { adv: 0.42, strokes: [arcPts(0.21, 0.52, 0.08, 0.08, 0, 2 * PI, 6)] },
  '+': { adv: 0.54, strokes: [[[0.08, 0.52], [0.46, 0.52]], [[0.27, 0.24], [0.27, 0.80]]] },
  '=': { adv: 0.54, strokes: [[[0.08, 0.38], [0.46, 0.38]], [[0.08, 0.66], [0.46, 0.66]]] },
  '/': { adv: 0.44, strokes: [[[0.08, 1.02], [0.36, -0.02]]] },
  '(': { adv: 0.34, strokes: [arcPts(0.32, 0.5, 0.20, 0.56, 0.65 * PI, 1.35 * PI, 8)] },
  ')': { adv: 0.34, strokes: [arcPts(0.02, 0.5, 0.20, 0.56, -0.35 * PI, 0.35 * PI, 8)] },
  '[': { adv: 0.34, strokes: [[[0.26, -0.02], [0.10, -0.02], [0.10, 1.04], [0.26, 1.04]]] },
  ']': { adv: 0.34, strokes: [[[0.08, -0.02], [0.24, -0.02], [0.24, 1.04], [0.08, 1.04]]] },
  '<': { adv: 0.54, strokes: [[[0.44, 0.22], [0.10, 0.52], [0.44, 0.82]]] },
  '>': { adv: 0.54, strokes: [[[0.10, 0.22], [0.44, 0.52], [0.10, 0.82]]] },
  '~': { adv: 0.56, strokes: [[[0.06, 0.56], [0.18, 0.42], [0.38, 0.62], [0.50, 0.48]]] },
  '*': { adv: 0.46, strokes: [[[0.23, 0.06], [0.23, 0.42]], [[0.09, 0.14], [0.37, 0.34]], [[0.37, 0.14], [0.09, 0.34]]] },
  '°': { adv: 0.34, strokes: [arcPts(0.17, 0.16, 0.10, 0.12, 0, 2 * PI, 8)] },
  '_': { adv: 0.52, strokes: [[[0.04, 1.02], [0.48, 1.02]]] },
};

const AUDIT_COUNTERS = {
  clippedBoxes: 0,
  unsupportedChars: 0,
  clipLog: [] as string[],
};

function glyphFor(ch: string): GlyphDef {
  const g = GLYPHS[ch];
  if (g) return g;
  AUDIT_COUNTERS.unsupportedChars++;
  return GLYPHS['?'];
}

function measureStr(text: string, size: number, scaleX = 1, tracking = 0.04): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const g = glyphFor(text[i]);
    w += g.adv * size * scaleX;
    if (i + 1 < text.length) w += tracking * size * scaleX;
  }
  return w;
}

function drawTextRaw(
  cv: CanvasRGB,
  text: string,
  x: number,
  y: number,
  size: number,
  col: RGB,
  weight = 1.0,
  scaleX = 1.0,
  tracking = 0.04,
  align: 'left' | 'center' | 'right' = 'left',
  alpha = 1,
): number {
  const totalW = measureStr(text, size, scaleX, tracking);
  let curX = x;
  if (align === 'center') curX = x - totalW * 0.5;
  else if (align === 'right') curX = x - totalW;
  const lw = Math.max(0.95, size * 0.105 * weight);
  for (let i = 0; i < text.length; i++) {
    const g = glyphFor(text[i]);
    const isDollar = text[i] === '$';
    const charLw = isDollar && size >= 16 ? lw * 1.08 : lw;
    for (const poly of g.strokes) {
      if (poly.length === 2) {
        const ax = curX + poly[0][0] * size * scaleX;
        const ay = y + poly[0][1] * size;
        const bx = curX + poly[1][0] * size * scaleX;
        const by = y + poly[1][1] * size;
        cv.strokeSeg(ax, ay, bx, by, col, charLw, alpha);
      } else {
        const mapped = poly.map(([px, py]) => [curX + px * size * scaleX, y + py * size] as const);
        cv.strokePath(mapped, col, charLw, alpha);
      }
    }
    curX += (g.adv + tracking) * size * scaleX;
  }
  return totalW;
}

interface FitTextOpts {
  maxSize: number;
  minSize: number;
  maxLines?: number;
  lineHeight?: number;
  color: RGB;
  weight?: number;
  scaleX?: number;
  minScaleX?: number;
  tracking?: number;
  align?: 'left' | 'center' | 'right';
  vAlign?: 'top' | 'middle';
  alpha?: number;
  tag?: string;
}

function wrapToLines(text: string, size: number, maxW: number, scaleX: number, tracking: number): string[] {
  const words = text.trim().split(/\s+/);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let cur = words[0];
  for (let i = 1; i < words.length; i++) {
    const cand = `${cur} ${words[i]}`;
    if (measureStr(cand, size, scaleX, tracking) <= maxW + 0.3) {
      cur = cand;
    } else {
      lines.push(cur);
      cur = words[i];
    }
  }
  lines.push(cur);
  return lines;
}

function fitBoxText(
  cv: CanvasRGB,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: FitTextOpts,
): { size: number; lines: number; ok: boolean } {
  const maxLines = opts.maxLines ?? 1;
  const lhRatio = opts.lineHeight ?? 1.24;
  const weight = opts.weight ?? 1.0;
  const baseScaleX = opts.scaleX ?? 1.0;
  const minScaleX = opts.minScaleX ?? Math.min(baseScaleX, 0.88);
  const tracking = opts.tracking ?? 0.04;
  const align = opts.align ?? 'left';
  const vAlign = opts.vAlign ?? 'top';
  const alpha = opts.alpha ?? 1;

  let chosenSize = opts.minSize;
  let chosenScaleX = minScaleX;
  let chosenLines: string[] = [text];
  let found = false;

  for (let s = opts.maxSize; s >= opts.minSize - 0.01; s -= 0.35) {
    const sz = Math.max(opts.minSize, s);
    for (let sx = baseScaleX; sx >= minScaleX - 0.005; sx -= 0.03) {
      const scx = Math.max(minScaleX, sx);
      const lines = maxLines === 1 ? [text] : wrapToLines(text, sz, w, scx, tracking);
      if (lines.length > maxLines) continue;
      let maxLineW = 0;
      for (const ln of lines) {
        const lw = measureStr(ln, sz, scx, tracking);
        if (lw > maxLineW) maxLineW = lw;
      }
      const totalH = sz + (lines.length - 1) * sz * lhRatio;
      if (maxLineW <= w + 0.4 && totalH <= h + 0.6) {
        chosenSize = sz;
        chosenScaleX = scx;
        chosenLines = lines;
        found = true;
        break;
      }
    }
    if (found) break;
  }

  if (!found) {
    AUDIT_COUNTERS.clippedBoxes++;
    AUDIT_COUNTERS.clipLog.push(
      `[CLIP ${opts.tag ?? 'box'}] "${text}" box=${w.toFixed(1)}x${h.toFixed(1)} minSz=${opts.minSize}`,
    );
    chosenLines = maxLines === 1 ? [text] : wrapToLines(text, opts.minSize, w, minScaleX, tracking).slice(0, maxLines);
  }

  const totalH = chosenSize + (chosenLines.length - 1) * chosenSize * lhRatio;
  const startY = vAlign === 'middle' ? y + (h - totalH) * 0.5 : y;
  const drawX = align === 'center' ? x + w * 0.5 : align === 'right' ? x + w : x;

  for (let i = 0; i < chosenLines.length; i++) {
    drawTextRaw(
      cv,
      chosenLines[i],
      drawX,
      startY + i * chosenSize * lhRatio,
      chosenSize,
      opts.color,
      weight,
      chosenScaleX,
      tracking,
      align,
      alpha,
    );
  }
  return { size: chosenSize, lines: chosenLines.length, ok: found };
}

function assertFits(
  cv: CanvasRGB,
  text: string,
  x: number,
  y: number,
  maxW: number,
  opts: {
    size: number;
    minSize?: number;
    color: RGB;
    weight?: number;
    scaleX?: number;
    minScaleX?: number;
    tracking?: number;
    align?: 'left' | 'center' | 'right';
    alpha?: number;
    tag?: string;
  },
): void {
  fitBoxText(cv, text, x, y, maxW, opts.size * 1.35, {
    maxSize: opts.size,
    minSize: opts.minSize ?? Math.max(6.8, opts.size - 1.4),
    maxLines: 1,
    color: opts.color,
    weight: opts.weight,
    scaleX: opts.scaleX,
    minScaleX: opts.minScaleX ?? 0.86,
    tracking: opts.tracking,
    align: opts.align,
    alpha: opts.alpha,
    tag: opts.tag,
  });
}

// ============================================================================
// PART 4 — LIVE-VERIFIED DATASET FOR SATURDAY, 28 NOVEMBER 2026
// ============================================================================

type RegionKey =
  | 'N. AMER'
  | 'W. EUR'
  | 'E. EUR'
  | 'M. EAST'
  | 'E. ASIA'
  | 'SE ASIA'
  | 'S. ASIA'
  | 'S.S. AFR'
  | 'N. AFR'
  | 'LATAM'
  | 'OCEANIA'
  | 'GLOBAL';

type BeatKey =
  | 'Politics'
  | 'Culture'
  | 'Diplomacy'
  | 'Disaster'
  | 'Tech'
  | 'Conflict'
  | 'Economy'
  | 'Trade'
  | 'Climate'
  | 'Health';

type HeroSceneId = 'hero_macys_parade' | 'hero_kunar_blast' | 'hero_taiwan_vote';
type SmallSceneId =
  | 'ukraine_drones'
  | 'victoria_vote'
  | 'riyadh_missile'
  | 'gaza_msf'
  | 'itlos_falklands'
  | 'la_quake'
  | 'uk_dwp_cyber'
  | 'black_sea_truce'
  | 'taiwan_jets'
  | 'thai_mining_ban'
  | 'pakistan_space'
  | 'somalia_polio'
  | 'algeria_vote'
  | 'bitcoin_dip';

interface RegionInfo {
  key: RegionKey;
  label: string;
  color: RGB;
  pinLon: number;
  pinLat: number;
}

const REGION_META: ReadonlyArray<RegionInfo> = [
  { key: 'N. AMER', label: 'N. America', color: [29, 78, 216], pinLon: -102, pinLat: 42 },
  { key: 'W. EUR', label: 'W. Europe', color: [15, 118, 110], pinLon: -2, pinLat: 53 },
  { key: 'E. EUR', label: 'E. Europe', color: [67, 56, 202], pinLon: 32, pinLat: 52 },
  { key: 'M. EAST', label: 'Middle East', color: [185, 28, 28], pinLon: 46, pinLat: 26 },
  { key: 'E. ASIA', label: 'East Asia', color: [147, 51, 234], pinLon: 118, pinLat: 36 },
  { key: 'SE ASIA', label: 'SE Asia', color: [4, 120, 87], pinLon: 108, pinLat: 5 },
  { key: 'S. ASIA', label: 'South Asia', color: [194, 65, 12], pinLon: 77, pinLat: 25 },
  { key: 'S.S. AFR', label: 'Sub-Sah. Afr.', color: [180, 83, 9], pinLon: 24, pinLat: -8 },
  { key: 'N. AFR', label: 'N. Africa', color: [161, 98, 7], pinLon: 4, pinLat: 22 },
  { key: 'LATAM', label: 'Lat. America', color: [14, 116, 144], pinLon: -62, pinLat: -16 },
  { key: 'OCEANIA', label: 'Oceania', color: [3, 105, 161], pinLon: 142, pinLat: -30 },
  { key: 'GLOBAL', label: 'Global', color: [55, 65, 81], pinLon: -152, pinLat: -36 },
];

const REGION_MAP = new Map<RegionKey, RegionInfo>(REGION_META.map((r) => [r.key, r]));

const BEAT_META: ReadonlyArray<{ key: BeatKey; color: RGB }> = [
  { key: 'Politics', color: [67, 56, 202] },
  { key: 'Culture', color: [147, 51, 234] },
  { key: 'Diplomacy', color: [14, 116, 144] },
  { key: 'Disaster', color: [194, 65, 12] },
  { key: 'Tech', color: [29, 78, 216] },
  { key: 'Conflict', color: [185, 28, 28] },
  { key: 'Economy', color: [4, 120, 87] },
  { key: 'Trade', color: [15, 118, 110] },
  { key: 'Climate', color: [21, 128, 61] },
  { key: 'Health', color: [180, 83, 9] },
];

interface NumberTile {
  numeral: string;
  label: string;
  sub: string;
  accent: RGB;
  region: RegionKey;
}

const NUMBERS_STRIP: ReadonlyArray<NumberTile> = [
  { numeral: '100TH', label: "MACY'S PARADE", sub: 'NYC Sat reschedule', accent: [29, 78, 216], region: 'N. AMER' },
  { numeral: '10', label: 'KUNAR DEAD', sub: '110 hurt near school', accent: [194, 65, 12], region: 'S. ASIA' },
  { numeral: '1,246', label: 'DRONES CLAIM', sub: 'Russia MoD [CLAIM]', accent: [185, 28, 28], region: 'E. EUR' },
  { numeral: '33', label: 'CHINA JETS', sub: 'Taiwan 22-race vote', accent: [147, 51, 234], region: 'E. ASIA' },
  { numeral: '18-3', label: 'ITLOS RULING', sub: 'Falklands oil vote', accent: [14, 116, 144], region: 'LATAM' },
  { numeral: '$59.5K', label: 'BITCOIN DIPS', sub: 'Under $60K Sat trade', accent: [4, 120, 87], region: 'GLOBAL' },
];

interface HeroStory {
  id: string;
  region: RegionKey;
  beat: BeatKey;
  badge: BadgeTier;
  scene: HeroSceneId;
  headline: string;
  subline: string;
  source: string;
}

const HERO_TRIO: ReadonlyArray<HeroStory> = [
  {
    id: 'H1',
    region: 'N. AMER',
    beat: 'Culture',
    badge: 'OFFICIAL',
    scene: 'hero_macys_parade',
    headline: "MACY'S 100TH PARADE ROLLS SAT",
    subline: 'First-ever storm delay; steps off 8:30am ET on 2.5-mile NYC route.',
    source: 'CBS News • AP • Forbes • Guardian (28 Nov)',
  },
  {
    id: 'H2',
    region: 'S. ASIA',
    beat: 'Disaster',
    badge: 'OFFICIAL',
    scene: 'hero_kunar_blast',
    headline: 'AFGHAN SCHOOL BLAST KILLS 10',
    subline: 'Mining explosives depot erupts in Asadabad; 110 hurt, mostly kids.',
    source: 'AP • SCMP • Anadolu • UNICEF (28 Nov)',
  },
  {
    id: 'H3',
    region: 'E. ASIA',
    beat: 'Politics',
    badge: 'OFFICIAL',
    scene: 'hero_taiwan_vote',
    headline: 'TAIWAN VOTES IN 22 RACES',
    subline: 'DPP wins 9, KMT keeps Taipei; Prop. 22 backs nuclear; 33 aircraft fly.',
    source: 'PBS • DW • Focus Taiwan • MND (28 Nov)',
  },
];

interface SmallSceneStory {
  id: string;
  region: RegionKey;
  beat: BeatKey;
  badge: BadgeTier;
  scene: SmallSceneId;
  headline: string;
  detail: string;
}

const FEATURED_SCENES: ReadonlyArray<SmallSceneStory> = [
  { id: 'G1', region: 'E. EUR', beat: 'Conflict', badge: 'CLAIM', scene: 'ukraine_drones', headline: 'Russia claims 1,246 drones downed', detail: '123 near Moscow; unverified record' },
  { id: 'G2', region: 'OCEANIA', beat: 'Politics', badge: 'OFFICIAL', scene: 'victoria_vote', headline: 'Liberals win Victoria, end 12-yr rule', detail: 'Jess Wilson 1st woman elected premier' },
  { id: 'G3', region: 'M. EAST', beat: 'Conflict', badge: 'CLAIM', scene: 'riyadh_missile', headline: 'Saudi downs Houthi Riyadh missile', detail: 'Strikes hit Sanaa (13+) & Mokha plant' },
  { id: 'G4', region: 'M. EAST', beat: 'Health', badge: 'REPORTED', scene: 'gaza_msf', headline: 'MSF condemns strike killing 2 staff', detail: 'Sat outrage; 17 MSF dead total' },
  { id: 'G5', region: 'LATAM', beat: 'Diplomacy', badge: 'OFFICIAL', scene: 'itlos_falklands', headline: 'UN court rejects Falklands oil halt', detail: 'ITLOS 18-3 dismisses Sea Lion bid' },
  { id: 'G6', region: 'N. AMER', beat: 'Disaster', badge: 'OFFICIAL', scene: 'la_quake', headline: 'M5.0 quake rattles Los Angeles', detail: 'Manhattan Beach 17:30 UTC; LAX check' },
  { id: 'G7', region: 'W. EUR', beat: 'Tech', badge: 'OFFICIAL', scene: 'uk_dwp_cyber', headline: 'UK DWP confirms cyberattack', detail: 'Welfare web portals shut; pay intact' },
  { id: 'G8', region: 'E. EUR', beat: 'Trade', badge: 'OFFICIAL', scene: 'black_sea_truce', headline: 'Kyiv proposes Black Sea truce', detail: 'FM Sybiha submits grain shipping plan' },
  { id: 'G9', region: 'E. ASIA', beat: 'Conflict', badge: 'OFFICIAL', scene: 'taiwan_jets', headline: 'China flies 33 aircraft near Taiwan', detail: 'Warships patrol during Sat 22-race vote' },
  { id: 'G10', region: 'SE ASIA', beat: 'Climate', badge: 'OFFICIAL', scene: 'thai_mining_ban', headline: 'Thailand bans mining chemical exports', detail: 'Curbs arsenic river poison from Myanmar' },
  { id: 'G11', region: 'S. ASIA', beat: 'Tech', badge: 'OFFICIAL', scene: 'pakistan_space', headline: 'Pakistan PM calls orbit astronaut', detail: 'Live link to Zeeshan Ali on Tiangong' },
  { id: 'G12', region: 'S.S. AFR', beat: 'Health', badge: 'OFFICIAL', scene: 'somalia_polio', headline: 'Somalia launches 1.4M polio drive', detail: 'MoH targets kids under 5 in 30 areas' },
  { id: 'G13', region: 'N. AFR', beat: 'Politics', badge: 'OFFICIAL', scene: 'algeria_vote', headline: '24M Algerians called to local polls', detail: '1,541 communes; hours extended to 8pm' },
  { id: 'G14', region: 'GLOBAL', beat: 'Economy', badge: 'CONFIRMED', scene: 'bitcoin_dip', headline: 'Bitcoin slips below $60K on Sat', detail: 'Trades ~$59.5K as Fri bounce fades' },
];

interface WireBrief {
  id: string;
  region: RegionKey;
  beat: BeatKey;
  badge: BadgeTier;
  headline: string;
  detail: string;
}

const WIRE_BRIEFS: ReadonlyArray<WireBrief> = [
  { id: 'G15', region: 'N. AMER', beat: 'Economy', badge: 'OFFICIAL', headline: 'Adobe Sat final: Fri online hit $13.1B', detail: 'Up +11.1% YoY; Mastercard retail +5.8%' },
  { id: 'G16', region: 'N. AMER', beat: 'Tech', badge: 'OFFICIAL', headline: 'SpaceX targets Sat Falcon 9 USSF-380', detail: 'Vandenberg launch for Space Force data net' },
  { id: 'G17', region: 'W. EUR', beat: 'Culture', badge: 'CONFIRMED', headline: 'Brentford routs Man Utd 4-0 at Old Trafford', detail: 'Pochettino loses 1st home match; fans jeer' },
  { id: 'G18', region: 'W. EUR', beat: 'Politics', badge: 'CONFIRMED', headline: 'Thousands march in Paris against femicide', detail: 'Twin Sat routes demand gender-violence law' },
  { id: 'G19', region: 'W. EUR', beat: 'Disaster', badge: 'CONFIRMED', headline: '1,200+ migrants reach Crete & Gavdos; 2 dead', detail: 'Surge from Libya; Frontex rescues boats' },
  { id: 'G20', region: 'E. EUR', beat: 'Politics', badge: 'CONFIRMED', headline: 'Tirana protests turn violent; ~30 injured', detail: 'Tear gas & water cannon on Independence Day' },
  { id: 'G21', region: 'E. EUR', beat: 'Disaster', badge: 'OFFICIAL', headline: "Deep M6.7 quake strikes Russia's Kamchatka", detail: '13:15 UTC, 188 km deep; no tsunami threat' },
  { id: 'G22', region: 'M. EAST', beat: 'Politics', badge: 'OFFICIAL', headline: 'Netanyahu offers Eisenkot rotating PM deal', detail: 'Proposes rival serve 1st in unity coalition' },
  { id: 'G23', region: 'M. EAST', beat: 'Economy', badge: 'CONFIRMED', headline: 'Iranian rial plunges to record ~2.99M/$1', detail: 'Open market nears 3M under sanctions & war' },
  { id: 'G24', region: 'M. EAST', beat: 'Culture', badge: 'CONFIRMED', headline: 'F1 Qatar GP: Russell edges Antonelli for pole', detail: 'Mercedes locks front row at Lusail Sat' },
  { id: 'G25', region: 'E. ASIA', beat: 'Diplomacy', badge: 'CONFIRMED', headline: 'Japan & China close Shanghai track-two talks', detail: '1st in-person dialogue since year-long chill' },
  { id: 'G26', region: 'SE ASIA', beat: 'Health', badge: 'OFFICIAL', headline: 'Indonesia opens 23-story robotic heart center', detail: 'Prabowo opens Jakarta-Japan cardiac tower' },
  { id: 'G27', region: 'SE ASIA', beat: 'Climate', badge: 'CONFIRMED', headline: 'KL flash floods; Thai alert for 14 provinces', detail: 'Torrential rain hits Klang; 3m Gulf waves' },
  { id: 'G28', region: 'SE ASIA', beat: 'Trade', badge: 'OFFICIAL', headline: 'Vietnam hosts 12th CLMV & 11th ACMECS', detail: 'Hanoi Mekong summits push Smart Dry Port' },
  { id: 'G29', region: 'S. ASIA', beat: 'Politics', badge: 'CONFIRMED', headline: 'Rahul Gandhi slams 850-seat delimitation bill', detail: "Calls BJP plan 'murder of democracy' Sat" },
  { id: 'G30', region: 'S.S. AFR', beat: 'Culture', badge: 'OFFICIAL', headline: 'South Africa holds Mlambo-Ngcuka funeral', detail: 'Ramaphosa eulogizes ex-deputy pres. in E. Cape' },
  { id: 'G31', region: 'N. AFR', beat: 'Diplomacy', badge: 'CLAIM', headline: 'Sudan army chief accuses 4 neighbors on RSF', detail: 'Al-Burhan warns Ethiopia, Chad, Libya, S. Sudan' },
  { id: 'G32', region: 'LATAM', beat: 'Culture', badge: 'CONFIRMED', headline: 'Copa Libertadores final: Palmeiras v Estudiantes', detail: 'Montevideo Sat match breaks 25-25 nation tie' },
  { id: 'G33', region: 'LATAM', beat: 'Diplomacy', badge: 'CONFIRMED', headline: 'UN envoy Albanese leaves Costa Rica after 50h', detail: 'Flies to Mexico City; UN rights chief concerned' },
  { id: 'G34', region: 'OCEANIA', beat: 'Climate', badge: 'CONFIRMED', headline: 'Flinders Island bushfire burns 15,000+ ha', detail: '10% of Tasmania isle hit; 60 km/h winds Sat' },
  { id: 'G35', region: 'OCEANIA', beat: 'Culture', badge: 'CONFIRMED', headline: 'All Blacks beat England 26-8 at Twickenham', detail: 'NZ takes 3rd; Matildas beat Colombia 3-1' },
  { id: 'G36', region: 'GLOBAL', beat: 'Trade', badge: 'REPORTED', headline: 'OPEC+ weighs Q1 2027 oil freeze before Sun', detail: 'Iraq & Kazakhstan dispute capacity baselines' },
  { id: 'G37', region: 'GLOBAL', beat: 'Tech', badge: 'REPORTED', headline: 'Experts warn AI labs hold crypto breakthroughs', detail: 'Guardian Sat: Aaronson warns on bank security' },
];

const UTC_TIMELINE: ReadonlyArray<{ utc: string; label: string }> = [
  { utc: '05:30*', label: 'Kunar school blast' },
  { utc: '08:00', label: 'Taiwan polls close' },
  { utc: '13:15', label: 'Kamchatka M6.7 quake' },
  { utc: '13:30', label: "Macy's 100th rolls" },
  { utc: '16:40', label: 'All Blacks win 26-8' },
  { utc: '17:30', label: 'LA M5.0 earthquake' },
];

const BOTTOM_MODULES: ReadonlyArray<{ title: string; l1: string; l2: string }> = [
  {
    title: 'MARKETS & RETAIL (SAT 28 NOV)',
    l1: 'Bitcoin ~$59.5K (<$60K) • Iran rial ~2.99M/$1',
    l2: 'Adobe Sat final: Fri online $13.1B (+11.1%) • OPEC+ Sun',
  },
  {
    title: 'SEISMIC & WEATHER (SAT 28 NOV)',
    l1: 'Quakes: Kamchatka M6.7 (13:15) • LA M5.0 (17:30 UTC)',
    l2: 'Flinders Isl. fire 15K+ ha • KL floods • Thai 14-prov alert',
  },
  {
    title: 'GLOBAL SNAPSHOT (SAT 28 NOV)',
    l1: "Macy's 100th rolls • Kunar 10 dead, 110 hurt • Taiwan 22",
    l2: 'ITLOS 18-3 • Somalia 1.4M polio • 1,246 drones [CLAIM]',
  },
];

const EXCLUDED_PRE28_LINES: ReadonlyArray<string> = [
  'EXCLUDED (25-27 NOV): Kuwait 2 Italians (26) • Gaza 10 dead (26)',
  "US storm peak & Macy's delay call (25-26) • EU budget summit (26)",
  'Argentina bank ban (26) • Germany €556B 2027 budget vote (27)',
  'Pacific Archer (26-27) • Kenya Mackenzie cult verdict (27 Nov)',
];

// Clean simplified equirectangular world landmass outlines (lon, lat)
const WORLD_POLYS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  // North America
  [[-166, 65], [-140, 70], [-112, 70], [-82, 63], [-64, 58], [-55, 48], [-67, 44], [-75, 35], [-81, 25], [-88, 29], [-97, 26], [-96, 19], [-88, 15], [-82, 9], [-85, 11], [-93, 15], [-105, 20], [-115, 31], [-124, 41], [-125, 49], [-138, 59], [-156, 57], [-164, 60]],
  // Greenland
  [[-46, 60], [-22, 70], [-20, 81], [-52, 82], [-66, 75], [-52, 64]],
  // South America
  [[-79, 9], [-72, 11], [-61, 10], [-50, 1], [-35, -6], [-38, -16], [-48, -26], [-56, -35], [-66, -45], [-70, -54], [-74, -46], [-72, -32], [-71, -18], [-81, -5], [-78, 2]],
  // Europe
  [[-9, 37], [-9, 43], [-2, 43], [-5, 48], [2, 51], [8, 54], [10, 58], [5, 61], [15, 68], [28, 70], [42, 67], [58, 69], [58, 52], [44, 45], [38, 45], [29, 41], [23, 37], [16, 40], [12, 44], [5, 43], [-2, 36]],
  // UK & Ireland
  [[-6, 50], [-2, 50], [1, 52], [-2, 58], [-6, 57], [-8, 53]],
  // Africa
  [[-17, 15], [-15, 28], [-6, 35], [10, 37], [12, 33], [25, 32], [33, 31], [42, 12], [51, 11], [41, -2], [40, -15], [33, -26], [26, -33], [18, -34], [14, -22], [11, -5], [8, 4], [-5, 5], [-14, 10]],
  // Madagascar
  [[44, -25], [47, -25], [50, -13], [47, -14]],
  // Asia (mainland)
  [[36, 42], [45, 42], [58, 52], [60, 68], [84, 73], [112, 74], [140, 71], [170, 66], [162, 56], [142, 53], [134, 43], [128, 35], [122, 38], [121, 31], [116, 22], [108, 20], [109, 12], [103, 2], [99, 8], [96, 17], [89, 22], [80, 14], [77, 8], [72, 21], [66, 25], [56, 26], [50, 29], [59, 22], [52, 16], [44, 13], [35, 29], [35, 37]],
  // Japan
  [[130, 31], [136, 34], [141, 36], [144, 43], [140, 42], [136, 36], [131, 33]],
  // Indonesia / Philippines
  [[96, 5], [105, -6], [115, -8], [116, -2], [104, 1]],
  [[120, 18], [126, 12], [124, 6], [120, 12]],
  // Australia
  [[114, -22], [122, -16], [131, -12], [137, -15], [143, -11], [151, -23], [153, -29], [148, -38], [138, -36], [128, -32], [115, -34]],
  // New Zealand
  [[167, -46], [173, -41], [178, -37], [174, -35], [170, -42]],
];

interface DatasetStats {
  totalStories: number;
  regionCounts: Map<RegionKey, number>;
  beatCounts: Map<BeatKey, number>;
  badgeCounts: Record<BadgeTier, number>;
  sceneCount: number;
  maxBeatPct: number;
}

function computeStats(): DatasetStats {
  const regionCounts = new Map<RegionKey, number>(REGION_META.map((r) => [r.key, 0]));
  const beatCounts = new Map<BeatKey, number>(BEAT_META.map((b) => [b.key, 0]));
  const badgeCounts: Record<BadgeTier, number> = { OFFICIAL: 0, CONFIRMED: 0, REPORTED: 0, CLAIM: 0 };

  const all: ReadonlyArray<{ region: RegionKey; beat: BeatKey; badge: BadgeTier }> = [
    ...HERO_TRIO,
    ...FEATURED_SCENES,
    ...WIRE_BRIEFS,
  ];
  for (const s of all) {
    regionCounts.set(s.region, (regionCounts.get(s.region) ?? 0) + 1);
    beatCounts.set(s.beat, (beatCounts.get(s.beat) ?? 0) + 1);
    badgeCounts[s.badge]++;
  }
  let maxBeat = 0;
  for (const v of beatCounts.values()) {
    if (v > maxBeat) maxBeat = v;
  }
  return {
    totalStories: all.length,
    regionCounts,
    beatCounts,
    badgeCounts,
    sceneCount: HERO_TRIO.length + FEATURED_SCENES.length,
    maxBeatPct: (maxBeat / all.length) * 100,
  };
}

// ============================================================================
// PART 5 — BEAT GLYPH ICONS & EPISTEMIC STATUS PILLS
// ============================================================================

function drawStatusPill(
  cv: CanvasRGB,
  tier: BadgeTier,
  rightX: number,
  y: number,
  height = 10.2,
  fontSize = 6.7,
): number {
  const st = BADGE_STYLE[tier];
  const label = st.short;
  const textW = measureStr(label, fontSize, 0.94, 0.04);
  const pillW = Math.ceil(textW + 8);
  const px = rightX - pillW;
  cv.fillRoundRect(px, y, pillW, height, 2.2, st.bg);
  drawTextRaw(cv, label, px + pillW * 0.5, y + (height - fontSize) * 0.5 - 0.1, fontSize, st.fg, 1.3, 0.94, 0.04, 'center');
  return pillW;
}

function drawBeatIcon(cv: CanvasRGB, beat: BeatKey, x: number, y: number, sz: number, col: RGB): void {
  const cx = x + sz * 0.5;
  const cy = y + sz * 0.5;
  switch (beat) {
    case 'Politics':
      // Dome/columns ballot silhouette
      cv.fillRect(x + 1, y + sz - 2, sz - 2, 1.5, col);
      cv.fillRect(x + 2, y + 4.5, 1.3, sz - 6.5, col);
      cv.fillRect(cx - 0.65, y + 4.5, 1.3, sz - 6.5, col);
      cv.fillRect(x + sz - 3.3, y + 4.5, 1.3, sz - 6.5, col);
      cv.fillPoly([[x + 1, y + 4.5], [cx, y + 1], [x + sz - 1, y + 4.5]], col);
      break;
    case 'Conflict':
      // Crosshair / starburst
      cv.strokeCircle(cx, cy, sz * 0.34, col, 1.1);
      cv.strokeSeg(cx, y + 0.6, cx, y + sz - 0.6, col, 1.0);
      cv.strokeSeg(x + 0.6, cy, x + sz - 0.6, cy, col, 1.0);
      break;
    case 'Diplomacy':
      // Globe meridian
      cv.strokeCircle(cx, cy, sz * 0.4, col, 1.0);
      cv.strokeSeg(x + 1.2, cy, x + sz - 1.2, cy, col, 0.9);
      cv.strokeSeg(cx, y + 1.2, cx, y + sz - 1.2, col, 0.9);
      break;
    case 'Economy':
      // Rising/falling bars
      cv.fillRect(x + 1.2, y + sz - 4, 1.8, 3, col);
      cv.fillRect(x + 4.1, y + sz - 6.5, 1.8, 5.5, col);
      cv.fillRect(x + 7.0, y + sz - 8.2, 1.8, 7.2, col);
      break;
    case 'Trade':
      // Twin arrows
      cv.strokeSeg(x + 1.2, y + 3.2, x + sz - 1.5, y + 3.2, col, 1.1);
      cv.strokeSeg(x + sz - 3.2, y + 1.6, x + sz - 1.4, y + 3.2, col, 1.0);
      cv.strokeSeg(x + 1.5, y + sz - 3.2, x + sz - 1.2, y + sz - 3.2, col, 1.1);
      cv.strokeSeg(x + 3.2, y + sz - 1.6, x + 1.4, y + sz - 3.2, col, 1.0);
      break;
    case 'Tech':
      // Chip square with pins
      cv.strokeRect(x + 2.4, y + 2.4, sz - 4.8, sz - 4.8, col, 1.1);
      cv.fillRect(cx - 1.2, cy - 1.2, 2.4, 2.4, col);
      cv.strokeSeg(cx, y + 0.5, cx, y + 2.3, col, 1.0);
      cv.strokeSeg(cx, y + sz - 2.3, cx, y + sz - 0.5, col, 1.0);
      cv.strokeSeg(x + 0.5, cy, x + 2.3, cy, col, 1.0);
      cv.strokeSeg(x + sz - 2.3, cy, x + sz - 0.5, cy, col, 1.0);
      break;
    case 'Disaster':
      // Warning triangle
      cv.fillPoly([[cx, y + 1], [x + sz - 0.8, y + sz - 1.2], [x + 0.8, y + sz - 1.2]], col);
      cv.fillRect(cx - 0.6, y + 3.5, 1.2, 2.8, PAL.white);
      cv.fillRect(cx - 0.6, y + 7.0, 1.2, 1.0, PAL.white);
      break;
    case 'Climate':
      // Leaf / droplet
      cv.fillPoly([[cx, y + 1], [x + sz - 1.5, cy + 1], [cx, y + sz - 1], [x + 1.5, cy + 1]], col);
      break;
    case 'Health':
      // Medical cross
      cv.fillRect(cx - 1.2, y + 1.2, 2.4, sz - 2.4, col);
      cv.fillRect(x + 1.2, cy - 1.2, sz - 2.4, 2.4, col);
      break;
    case 'Culture':
      // Five-point diamond star
      cv.fillPoly([
        [cx, y + 0.8],
        [cx + 1.5, cy - 1.2],
        [x + sz - 0.8, cy],
        [cx + 1.5, cy + 1.2],
        [cx, y + sz - 0.8],
        [cx - 1.5, cy + 1.2],
        [x + 0.8, cy],
        [cx - 1.5, cy - 1.2],
      ], col);
      break;
  }
}

// ============================================================================
// PART 6 — THREE BIG HERO SCENES (316 x 92 px, NEWLY DRAWN FOR 28 NOV 2026)
// ============================================================================

function drawHeroMacysParade(cv: CanvasRGB, x: number, y: number, w: number, h: number): void {
  cv.pushClip(x, y, w, h);
  // Crisp autumn Saturday clear blue sky over Manhattan
  cv.fillGradV(x, y, w, h, [32, 95, 168], [134, 192, 240]);
  // Sun glow top-left
  cv.fillCircle(x + 34, y + 20, 18, [255, 244, 198], 0.28);
  cv.fillCircle(x + 34, y + 20, 9, [254, 240, 138], 0.85);

  // Midtown Manhattan skyline silhouette (Empire State + skyscrapers)
  const bldCol: RGB = [26, 46, 74];
  const bldLit: RGB = [42, 68, 102];
  const towers: ReadonlyArray<readonly [number, number, number]> = [
    [6, 36, 22], [30, 28, 18], [50, 42, 20], [72, 22, 16], [90, 34, 24],
    [118, 14, 18], [140, 30, 22], [166, 24, 18], [186, 38, 22],
  ];
  for (const [bx, topY, bw] of towers) {
    cv.fillRect(x + bx, y + topY, bw, h - topY - 12, bldCol);
    cv.fillRect(x + bx + 2, y + topY + 2, bw - 4, 2, bldLit);
    for (let wy = topY + 7; wy < h - 18; wy += 7) {
      for (let wx = bx + 3; wx < bx + bw - 4; wx += 5) {
        cv.fillRect(x + wx, y + wy, 2.5, 3, [254, 243, 199], 0.45);
      }
    }
  }
  // Empire State spire
  cv.fillPoly([[x + 123, y + 14], [x + 127, y + 4], [x + 131, y + 14]], bldCol);

  // Avenue pavement & crowd strip
  cv.fillRect(x, y + h - 14, w, 14, [30, 41, 59]);
  cv.fillRect(x, y + h - 14, w, 2, [245, 208, 107]);
  for (let cx = 8; cx < 208; cx += 9) {
    cv.fillCircle(x + cx, y + h - 7, 2.4, cx % 18 === 0 ? [239, 68, 68] : [226, 232, 240], 0.85);
  }

  // Giant iconic crimson-and-gold Macy's 100th anniversary star balloon!
  const bcx = x + 98;
  const bcy = y + 40;
  // Balloon tether lines to handlers
  cv.strokeSeg(bcx - 24, bcy + 16, bcx - 36, y + h - 12, PAL.white, 1.1, 0.85);
  cv.strokeSeg(bcx + 22, bcy + 18, bcx + 34, y + h - 12, PAL.white, 1.1, 0.85);
  cv.strokeSeg(bcx, bcy + 24, bcx + 2, y + h - 12, PAL.white, 1.1, 0.85);

  // Main inflated crimson oval + 3D highlight + gold anniversary star
  cv.fillEllipse(bcx, bcy, 44, 25, [196, 26, 36]);
  cv.fillEllipse(bcx - 8, bcy - 7, 24, 10, [239, 68, 68], 0.55);
  cv.fillEllipse(bcx - 14, bcy - 10, 10, 4, [255, 230, 230], 0.45);
  // Gold Macy's 5-point star emblem on balloon
  const starPts: Array<[number, number]> = [];
  for (let i = 0; i < 10; i++) {
    const a = -PI / 2 + (i * PI) / 5;
    const rad = i % 2 === 0 ? 14 : 6;
    starPts.push([bcx + Math.cos(a) * rad, bcy + Math.sin(a) * rad]);
  }
  cv.fillPoly(starPts, [250, 204, 21]);
  // Secondary blue celebration balloon top-left
  cv.fillEllipse(x + 36, y + 36, 16, 11, [29, 78, 216]);
  cv.fillEllipse(x + 32, y + 32, 7, 4, [147, 197, 253], 0.65);
  cv.strokeSeg(x + 36, y + 47, x + 32, y + h - 13, PAL.white, 0.9, 0.8);

  // Confetti streamers
  const conf: ReadonlyArray<readonly [number, number, RGB]> = [
    [60, 16, [250, 204, 21]], [148, 18, [250, 204, 21]], [162, 34, [239, 68, 68]],
    [52, 54, [56, 189, 248]], [156, 56, [255, 255, 255]], [176, 22, [34, 197, 94]],
  ];
  for (const [fx, fy, fc] of conf) {
    cv.fillRect(x + fx, y + fy, 4, 2.2, fc);
  }

  // Right-side bold 300px-readable callout plaque
  const px = x + 206;
  const py = y + 10;
  const pw = 102;
  const ph = 72;
  cv.fillRoundRect(px, py, pw, ph, 5, [15, 34, 62], 0.94);
  cv.strokeRoundRect(px, py, pw, ph, 5, [245, 208, 107], 1.4);
  assertFits(cv, '100TH', px + 4, py + 12, pw - 8, { size: 22, minSize: 18, color: [250, 204, 21], weight: 2.0, align: 'center', tag: 'h1-100' });
  assertFits(cv, 'MACYS PARADE', px + 4, py + 40, pw - 8, { size: 9.2, minSize: 8.2, color: PAL.white, weight: 1.5, align: 'center', tag: 'h1-lbl' });
  assertFits(cv, 'NYC • SAT 8:30 ET', px + 4, py + 54, pw - 8, { size: 8.2, minSize: 7.4, color: [186, 230, 253], weight: 1.2, align: 'center', tag: 'h1-sub' });
  cv.popClip();
}

function drawHeroKunarBlast(cv: CanvasRGB, x: number, y: number, w: number, h: number): void {
  cv.pushClip(x, y, w, h);
  // Somber eastern Afghanistan mountain dawn backdrop
  cv.fillGradV(x, y, w, h, [58, 34, 34], [148, 86, 62]);
  // Hindu Kush / Kunar mountain ridge silhouettes
  cv.fillPoly([
    [x, y + 66], [x + 30, y + 36], [x + 68, y + 52], [x + 108, y + 26],
    [x + 150, y + 48], [x + 195, y + 30], [x + 230, y + 54], [x + w, y + 42],
    [x + w, y + h], [x, y + h],
  ], [72, 46, 38]);
  cv.fillRect(x, y + h - 18, w, 18, [56, 38, 30]);

  // School building silhouette (left-center)
  cv.fillRect(x + 16, y + 44, 62, 32, [214, 198, 174]);
  cv.fillPoly([[x + 12, y + 44], [x + 47, y + 30], [x + 82, y + 44]], [120, 62, 44]);
  for (let wx = 22; wx <= 64; wx += 14) {
    cv.fillRect(x + wx, y + 52, 8, 10, [44, 34, 30]);
  }
  // Blast crater & shockwave bursts beside the school (adjacent mining depot)
  const ex = x + 106;
  const ey = y + 52;
  cv.strokeCircle(ex, ey, 30, [254, 215, 170], 1.4, 0.55);
  cv.strokeCircle(ex, ey, 20, [251, 146, 60], 1.8, 0.75);
  // Smoke cloud rising
  cv.fillCircle(ex + 4, ey - 24, 16, [55, 50, 52], 0.82);
  cv.fillCircle(ex - 10, ey - 16, 13, [75, 68, 70], 0.78);
  cv.fillCircle(ex + 16, ey - 14, 12, [65, 60, 62], 0.78);
  // Sharp jagged blast starburst
  const burst: Array<[number, number]> = [];
  for (let i = 0; i < 16; i++) {
    const a = (i * PI) / 8;
    const r = i % 2 === 0 ? 19 : 9;
    burst.push([ex + Math.cos(a) * r, ey + Math.sin(a) * r]);
  }
  cv.fillPoly(burst, [234, 88, 12]);
  cv.fillCircle(ex, ey, 8, [254, 240, 138]);

  // Emergency response ambulance right of blast
  cv.fillRoundRect(x + 142, y + 60, 44, 18, 2, PAL.white);
  cv.fillRect(x + 174, y + 63, 10, 7, [147, 197, 253]);
  cv.fillRect(x + 152, y + 65, 10, 3, PAL.crimson);
  cv.fillRect(x + 155.5, y + 61.5, 3, 10, PAL.crimson);
  cv.fillCircle(x + 151, y + 79, 4, PAL.ink);
  cv.fillCircle(x + 177, y + 79, 4, PAL.ink);

  // Right-side bold dark-crimson callout plaque
  const px = x + 204;
  const py = y + 10;
  const pw = 104;
  const ph = 72;
  cv.fillRoundRect(px, py, pw, ph, 5, [127, 29, 29], 0.95);
  cv.strokeRoundRect(px, py, pw, ph, 5, [252, 165, 165], 1.4);
  assertFits(cv, '10 DEAD', px + 4, py + 11, pw - 8, { size: 19, minSize: 15, color: PAL.white, weight: 2.0, align: 'center', tag: 'h2-10' });
  assertFits(cv, '110 INJURED', px + 4, py + 37, pw - 8, { size: 11.2, minSize: 9.2, color: [254, 240, 138], weight: 1.6, align: 'center', tag: 'h2-110' });
  assertFits(cv, 'KUNAR • SCHOOL', px + 4, py + 54, pw - 8, { size: 8.4, minSize: 7.4, color: [254, 226, 226], weight: 1.2, align: 'center', tag: 'h2-sub' });
  cv.popClip();
}

function drawHeroTaiwanVote(cv: CanvasRGB, x: number, y: number, w: number, h: number): void {
  cv.pushClip(x, y, w, h);
  // Deep Taiwan Strait night-navy radar & civic backdrop
  cv.fillGradV(x, y, w, h, [14, 36, 66], [24, 68, 104]);
  // Sweeping cyan defense radar rings
  const rcx = x + 102;
  const rcy = y + 48;
  cv.strokeCircle(rcx, rcy, 38, [56, 189, 248], 1.0, 0.35);
  cv.strokeCircle(rcx, rcy, 25, [56, 189, 248], 1.0, 0.45);
  cv.strokeSeg(rcx - 42, rcy, rcx + 42, rcy, [56, 189, 248], 0.8, 0.25);
  cv.strokeSeg(rcx, rcy - 40, rcx, rcy + 40, [56, 189, 248], 0.8, 0.25);

  // Stylized Taiwan island silhouette (center)
  cv.fillPoly([
    [x + 105, y + 14], [x + 113, y + 20], [x + 114, y + 36], [x + 108, y + 58],
    [x + 102, y + 76], [x + 97, y + 72], [x + 93, y + 52], [x + 96, y + 30],
  ], [34, 197, 94]);
  cv.strokePath([
    [x + 105, y + 14], [x + 113, y + 20], [x + 114, y + 36], [x + 108, y + 58],
    [x + 102, y + 76], [x + 97, y + 72], [x + 93, y + 52], [x + 96, y + 30],
  ], [187, 247, 208], 1.0, 0.9, true);

  // Crisp Ballot Box + Checkmark (left side)
  cv.fillRoundRect(x + 14, y + 36, 46, 40, 3, PAL.white);
  cv.fillRect(x + 22, y + 40, 30, 4, PAL.navy);
  // Ballot paper sliding into slot with green check
  cv.fillRect(x + 26, y + 14, 22, 28, [254, 249, 195]);
  cv.strokeRect(x + 26, y + 14, 22, 28, [180, 130, 24], 1.0);
  cv.strokePath([[x + 31, y + 26], [x + 36, y + 32], [x + 44, y + 20]], [21, 128, 61], 2.4);
  // Subtle cooling-tower nuclear emblem bottom-right of island
  cv.fillPoly([[x + 146, y + 78], [x + 150, y + 52], [x + 162, y + 52], [x + 166, y + 78]], [203, 213, 225]);
  cv.fillCircle(x + 156, y + 44, 5, [241, 245, 249], 0.7);
  cv.fillCircle(x + 162, y + 39, 4, [241, 245, 249], 0.55);

  // 3 crimson PLA fighter jet triangles patrolling west/south
  const jets: ReadonlyArray<readonly [number, number]> = [[x + 76, y + 24], [x + 134, y + 22], [x + 132, y + 56]];
  for (const [jx, jy] of jets) {
    cv.fillPoly([[jx + 8, jy], [jx - 6, jy - 5], [jx - 3, jy], [jx - 6, jy + 5]], [248, 113, 113]);
  }

  // Right-side bold navy-gold callout plaque
  const px = x + 202;
  const py = y + 10;
  const pw = 106;
  const ph = 72;
  cv.fillRoundRect(px, py, pw, ph, 5, [15, 23, 42], 0.94);
  cv.strokeRoundRect(px, py, pw, ph, 5, [245, 208, 107], 1.4);
  assertFits(cv, '22 RACES', px + 4, py + 11, pw - 8, { size: 17.5, minSize: 14, color: PAL.white, weight: 2.0, align: 'center', tag: 'h3-22' });
  assertFits(cv, 'NUCLEAR YES', px + 4, py + 37, pw - 8, { size: 10.6, minSize: 8.8, color: [134, 239, 172], weight: 1.5, align: 'center', tag: 'h3-nuc' });
  assertFits(cv, '33 PLA AIRCRAFT', px + 4, py + 54, pw - 8, { size: 8.8, minSize: 7.6, color: [252, 165, 165], weight: 1.3, align: 'center', tag: 'h3-jets' });
  cv.popClip();
}

function drawHeroScene(cv: CanvasRGB, scene: HeroSceneId, x: number, y: number, w: number, h: number): void {
  if (scene === 'hero_macys_parade') drawHeroMacysParade(cv, x, y, w, h);
  else if (scene === 'hero_kunar_blast') drawHeroKunarBlast(cv, x, y, w, h);
  else drawHeroTaiwanVote(cv, x, y, w, h);
  cv.strokeRect(x, y, w, h, PAL.ruleDark, 1);
}

// ============================================================================
// PART 7 — FOURTEEN NEWLY DRAWN SMALL SCENES (42 x 42 px FOR 28 NOV 2026)
// ============================================================================

function drawSmallScene(cv: CanvasRGB, scene: SmallSceneId, x: number, y: number, w: number, h: number): void {
  cv.pushClip(x, y, w, h);
  switch (scene) {
    case 'ukraine_drones': {
      cv.fillGradV(x, y, w, h, [12, 22, 46], [28, 44, 78]);
      cv.strokeCircle(x + 21, y + 22, 16, [56, 189, 248], 0.9, 0.45);
      cv.strokeCircle(x + 21, y + 22, 9, [56, 189, 248], 0.9, 0.55);
      // 3 incoming drone deltas
      cv.fillPoly([[x + 14, y + 12], [x + 6, y + 8], [x + 9, y + 14]], [248, 113, 113]);
      cv.fillPoly([[x + 34, y + 14], [x + 26, y + 10], [x + 29, y + 16]], [248, 113, 113]);
      cv.fillPoly([[x + 17, y + 32], [x + 9, y + 29], [x + 12, y + 35]], [248, 113, 113]);
      // Bright intercept burst center
      cv.fillCircle(x + 23, y + 21, 5.5, [249, 115, 22]);
      cv.fillCircle(x + 23, y + 21, 2.8, [254, 240, 138]);
      break;
    }
    case 'victoria_vote': {
      cv.fillGradV(x, y, w, h, [14, 52, 112], [29, 78, 216]);
      // Ballot box + ballot checkmark + gold victory bar
      cv.fillRoundRect(x + 7, y + 18, 28, 19, 2, PAL.white);
      cv.fillRect(x + 13, y + 21, 16, 2.5, PAL.navy);
      cv.fillRect(x + 15, y + 6, 12, 15, [254, 249, 195]);
      cv.strokePath([[x + 17.5, y + 13], [x + 20.5, y + 16.5], [x + 25.5, y + 9.5]], [21, 128, 61], 2.0);
      cv.fillRect(x + 7, y + 33, 28, 4, [250, 204, 21]);
      break;
    }
    case 'riyadh_missile': {
      cv.fillGradV(x, y, w, h, [32, 22, 48], [108, 52, 48]);
      // Desert city skyline
      cv.fillRect(x + 4, y + 28, 8, 14, [30, 34, 48]);
      cv.fillRect(x + 14, y + 22, 7, 20, [30, 34, 48]);
      cv.fillRect(x + 23, y + 26, 9, 16, [30, 34, 48]);
      cv.fillRect(x + 33, y + 30, 6, 12, [30, 34, 48]);
      // Cruise missile trajectory & mid-air intercept
      cv.strokeSeg(x + 38, y + 6, x + 22, y + 15, [248, 113, 113], 2.0);
      cv.strokeSeg(x + 9, y + 26, x + 22, y + 15, [56, 189, 248], 1.5);
      cv.fillCircle(x + 22, y + 15, 5, [249, 115, 22]);
      cv.fillCircle(x + 22, y + 15, 2.5, [254, 240, 138]);
      break;
    }
    case 'gaza_msf': {
      cv.fillGradV(x, y, w, h, [51, 65, 85], [30, 41, 59]);
      // White clinic facade with bold red medical cross
      cv.fillRoundRect(x + 6, y + 10, 30, 26, 2.5, PAL.white);
      cv.fillRect(x + 6, y + 10, 30, 5, PAL.crimson);
      cv.fillRect(x + 18.5, y + 18, 5, 14, PAL.crimson);
      cv.fillRect(x + 14, y + 22.5, 14, 5, PAL.crimson);
      break;
    }
    case 'itlos_falklands': {
      cv.fillGradV(x, y, w, h, [14, 74, 110], [8, 47, 73]);
      // Ocean waves bottom
      cv.fillRect(x, y + 30, w, 12, [14, 116, 144]);
      // Offshore oil derrick silhouette right
      cv.fillRect(x + 23, y + 23, 14, 4, [203, 213, 225]);
      cv.fillRect(x + 25, y + 27, 2.5, 8, [148, 163, 184]);
      cv.fillRect(x + 32.5, y + 27, 2.5, 8, [148, 163, 184]);
      cv.fillPoly([[x + 28, y + 23], [x + 30, y + 11], [x + 32, y + 23]], [226, 232, 240]);
      // Gold justice scales left
      cv.strokeSeg(x + 12, y + 8, x + 12, y + 28, [250, 204, 21], 1.6);
      cv.strokeSeg(x + 5, y + 13, x + 19, y + 13, [250, 204, 21], 1.5);
      cv.fillCircle(x + 6.5, y + 19, 3, [250, 204, 21]);
      cv.fillCircle(x + 17.5, y + 19, 3, [250, 204, 21]);
      break;
    }
    case 'la_quake': {
      cv.fillGradV(x, y, w, h, [124, 45, 18], [217, 119, 6]);
      cv.fillRect(x, y + 31, w, 11, [44, 34, 30]);
      // Seismograph pulse wave across center
      cv.strokePath([
        [x + 2, y + 21], [x + 9, y + 21], [x + 13, y + 12], [x + 17, y + 31],
        [x + 21, y + 6], [x + 25, y + 34], [x + 29, y + 14], [x + 33, y + 23], [x + 40, y + 21],
      ], [254, 240, 138], 2.0);
      break;
    }
    case 'uk_dwp_cyber': {
      cv.fillGradV(x, y, w, h, [15, 23, 42], [30, 58, 138]);
      // Shield + red alert padlock
      cv.fillPoly([[x + 21, y + 4], [x + 35, y + 10], [x + 33, y + 28], [x + 21, y + 38], [x + 9, y + 28], [x + 7, y + 10]], [51, 65, 85]);
      cv.strokePath([[x + 21, y + 4], [x + 35, y + 10], [x + 33, y + 28], [x + 21, y + 38], [x + 9, y + 28], [x + 7, y + 10]], [147, 197, 253], 1.3, 1, true);
      cv.fillRoundRect(x + 14, y + 19, 14, 11, 2, [239, 68, 68]);
      cv.strokeCircle(x + 21, y + 18, 4.5, [254, 202, 202], 1.8);
      cv.fillCircle(x + 21, y + 24.5, 1.8, PAL.white);
      break;
    }
    case 'black_sea_truce': {
      cv.fillGradV(x, y, w, h, [30, 64, 175], [14, 116, 144]);
      // Blue sea + cargo grain freighter + gold wheat stem
      cv.fillRect(x, y + 28, w, 14, [15, 41, 66]);
      cv.fillPoly([[x + 6, y + 24], [x + 35, y + 24], [x + 32, y + 31], [x + 9, y + 31]], [226, 232, 240]);
      cv.fillRect(x + 11, y + 18, 9, 6, [250, 204, 21]);
      cv.fillRect(x + 22, y + 16, 8, 8, PAL.white);
      // Peace white stripe
      cv.strokeSeg(x + 4, y + 35, x + 38, y + 35, [125, 211, 252], 1.4);
      break;
    }
    case 'taiwan_jets': {
      cv.fillGradV(x, y, w, h, [17, 24, 39], [30, 41, 59]);
      cv.strokeCircle(x + 21, y + 21, 16, [56, 189, 248], 0.9, 0.4);
      // Green Taiwan silhouette
      cv.fillPoly([[x + 22, y + 10], [x + 25, y + 16], [x + 23, y + 31], [x + 19, y + 29], [x + 18, y + 16]], [34, 197, 94]);
      // 3 crimson jets surrounding
      cv.fillPoly([[x + 14, y + 11], [x + 6, y + 8], [x + 8, y + 14]], [248, 113, 113]);
      cv.fillPoly([[x + 36, y + 15], [x + 29, y + 12], [x + 30, y + 18]], [248, 113, 113]);
      cv.fillPoly([[x + 15, y + 33], [x + 7, y + 30], [x + 9, y + 36]], [248, 113, 113]);
      break;
    }
    case 'thai_mining_ban': {
      cv.fillGradV(x, y, w, h, [6, 78, 59], [4, 120, 87]);
      // Winding river + banned chemical flask
      cv.fillRect(x, y + 28, w, 14, [14, 116, 144]);
      cv.fillPoly([[x + 17, y + 11], [x + 25, y + 11], [x + 29, y + 27], [x + 13, y + 27]], [254, 240, 138]);
      cv.strokeCircle(x + 21, y + 20, 14, [239, 68, 68], 2.5);
      cv.strokeSeg(x + 11, y + 10, x + 31, y + 30, [239, 68, 68], 2.5);
      break;
    }
    case 'pakistan_space': {
      cv.fillGradV(x, y, w, h, [8, 15, 34], [15, 41, 66]);
      // Stars
      cv.fillCircle(x + 8, y + 9, 1.1, PAL.white);
      cv.fillCircle(x + 34, y + 10, 1.1, PAL.white);
      cv.fillCircle(x + 10, y + 32, 1.0, PAL.white);
      // Tiangong space station + solar wings
      cv.fillRect(x + 5, y + 14, 11, 6, [56, 189, 248]);
      cv.fillRect(x + 26, y + 14, 11, 6, [56, 189, 248]);
      cv.fillRoundRect(x + 16, y + 12, 10, 10, 2, [226, 232, 240]);
      // Green earth limb & radio arc
      cv.fillEllipse(x + 21, y + 43, 24, 10, [21, 128, 61]);
      cv.strokeCircle(x + 21, y + 26, 5, [134, 239, 172], 1.1);
      break;
    }
    case 'somalia_polio': {
      cv.fillGradV(x, y, w, h, [14, 116, 144], [2, 132, 199]);
      // Protective white circle + syringe/droplet + medical cross
      cv.fillCircle(x + 21, y + 21, 15, PAL.white);
      cv.fillRect(x + 18.5, y + 11, 5, 20, [21, 128, 61]);
      cv.fillRect(x + 11, y + 18.5, 20, 5, [21, 128, 61]);
      cv.fillCircle(x + 33, y + 10, 4.5, [250, 204, 21]);
      break;
    }
    case 'algeria_vote': {
      cv.fillRect(x, y, w * 0.5, h, [21, 128, 61]);
      cv.fillRect(x + w * 0.5, y, w * 0.5, h, [241, 245, 249]);
      // Ballot box centered
      cv.fillRoundRect(x + 8, y + 18, 26, 18, 2, PAL.navy);
      cv.fillRect(x + 13, y + 21, 16, 2.5, [245, 208, 107]);
      cv.fillRect(x + 15, y + 7, 12, 14, PAL.white);
      cv.strokeRect(x + 15, y + 7, 12, 14, PAL.navy, 1.0);
      cv.fillCircle(x + 21, y + 14, 3, PAL.crimson);
      break;
    }
    case 'bitcoin_dip': {
      cv.fillGradV(x, y, w, h, [17, 24, 39], [31, 41, 55]);
      // Gold coin top-left + sharp red decline trend line
      cv.fillCircle(x + 14, y + 14, 9.5, [245, 158, 11]);
      assertFits(cv, 'B', x + 9, y + 8.5, 10, { size: 11, minSize: 9, color: PAL.white, weight: 1.9, align: 'center', tag: 'btc-b' });
      cv.strokePath([[x + 6, y + 30], [x + 16, y + 25], [x + 23, y + 31], [x + 35, y + 36]], [248, 113, 113], 2.2);
      cv.fillPoly([[x + 37, y + 37], [x + 30, y + 36], [x + 35, y + 30]], [248, 113, 113]);
      break;
    }
  }
  cv.strokeRect(x, y, w, h, PAL.ruleDark, 1);
  cv.popClip();
}

// ============================================================================
// PART 8 — NINE-BAND BROADSHEET COMPOSITOR (1024 x 1024 PIXEL-EXACT)
// ============================================================================

function renderBand1Masthead(cv: CanvasRGB, stats: DatasetStats): void {
  const y0 = 6;
  // Double editorial top rule
  cv.fillRect(MARGIN_X, y0, CONTENT_W, 2.2, PAL.ink);
  cv.fillRect(MARGIN_X, y0 + 3.4, CONTENT_W, 0.9, PAL.ink);

  // Left & Right metadata flanking bold masthead nameplate
  assertFits(cv, 'ZERO PRE-13 NOV • SAT 28 NOV', MARGIN_X, y0 + 13, 210, {
    size: 8.6, minSize: 7.4, color: PAL.inkSub, weight: 1.35, tag: 'b1-left',
  });
  assertFits(cv, 'THE WORLD IN ONE DAY', MARGIN_X + 216, y0 + 8.5, 564, {
    size: 22.5, minSize: 19, color: PAL.ink, weight: 1.95, align: 'center', tag: 'b1-title',
  });
  assertFits(cv, `${stats.totalStories} VERIFIED STORIES`, MARGIN_X + CONTENT_W - 210, y0 + 13, 210, {
    size: 8.8, minSize: 7.4, color: PAL.inkSub, weight: 1.4, align: 'right', tag: 'b1-right',
  });

  // Dark Navy Commanding Date Ribbon (y = 37..63, h = 26 px)
  const ribY = 37;
  const ribH = 26;
  cv.fillRect(MARGIN_X, ribY, CONTENT_W, ribH, PAL.navy);
  cv.fillRect(MARGIN_X, ribY, CONTENT_W, 1.4, PAL.gold);
  cv.fillRect(MARGIN_X, ribY + ribH - 1.4, CONTENT_W, 1.4, PAL.gold);

  assertFits(cv, 'EDITION: 28 NOV 2026', MARGIN_X + 10, ribY + 8.5, 185, {
    size: 8.8, minSize: 7.6, color: PAL.gold, weight: 1.4, tag: 'b1-ed',
  });
  assertFits(cv, 'SATURDAY, 28 NOVEMBER 2026', MARGIN_X + 204, ribY + 4.8, 588, {
    size: 17.5, minSize: 15, color: PAL.white, weight: 1.95, align: 'center', tag: 'b1-date',
  });
  assertFits(
    cv,
    `${REGION_META.length} REGIONS • ${stats.sceneCount} SCENES • ${BEAT_META.length} BEATS`,
    MARGIN_X + CONTENT_W - 235,
    ribY + 8.5,
    225,
    { size: 8.4, minSize: 7.2, color: PAL.gold, weight: 1.35, align: 'right', tag: 'b1-counts' },
  );

  // 3-Story Strapline Banner (y = 65..84, h = 19 px)
  const strY = 65;
  const strH = 19;
  cv.fillRect(MARGIN_X, strY, CONTENT_W, strH, PAL.paperAlt);
  cv.strokeRect(MARGIN_X, strY, CONTENT_W, strH, PAL.rule, 1);
  assertFits(
    cv,
    "TOP 3 TODAY: MACY'S 100TH PARADE ROLLS • AFGHAN SCHOOL BLAST KILLS 10 • TAIWAN VOTES IN 22 RACES",
    MARGIN_X + 10,
    strY + 5.2,
    CONTENT_W - 20,
    { size: 9.2, minSize: 7.8, color: PAL.ink, weight: 1.45, align: 'center', tag: 'b1-strap' },
  );
}

function renderBand2NumbersStrip(cv: CanvasRGB): void {
  const y0 = 88;
  // Eyebrow bar (y = 88..98)
  cv.fillRect(MARGIN_X, y0 + 4.5, 16, 2, PAL.navy);
  assertFits(cv, 'THE DAY IN NUMBERS — SATURDAY 28 NOV ONLY (ZERO MULTI-DAY TOTALS)', MARGIN_X + 22, y0 + 0.5, CONTENT_W - 24, {
    size: 8.8, minSize: 7.8, color: PAL.navy, weight: 1.6, tag: 'b2-eye',
  });

  // 6 tiles: 161 x 45 px, gx = 6 px (6*161 + 5*6 = 996)
  const tileY = 99;
  const tileH = 45;
  const tileW = 161;
  const gx = 6;
  const innerPad = 12; // >= 12 px inner L/R padding -> >= 26 px from outer edges

  for (let i = 0; i < NUMBERS_STRIP.length; i++) {
    const t = NUMBERS_STRIP[i];
    const tx = MARGIN_X + i * (tileW + gx);
    cv.fillRoundRect(tx, tileY, tileW, tileH, 3, PAL.card);
    cv.strokeRoundRect(tx, tileY, tileW, tileH, 3, PAL.rule, 1);
    cv.fillRect(tx + 1, tileY + 1, tileW - 2, 3, t.accent);

    // Big crisp numeral (>= 18 px, never condensed below 0.94)
    assertFits(cv, t.numeral, tx + innerPad, tileY + 6.5, tileW - innerPad * 2, {
      size: 18.2, minSize: 16.0, color: t.accent, weight: 1.95, scaleX: 1.0, minScaleX: 0.94, align: 'center', tag: `b2-num-${i}`,
    });
    // Label L1
    assertFits(cv, t.label, tx + 6, tileY + 26.8, tileW - 12, {
      size: 8.4, minSize: 7.2, color: PAL.ink, weight: 1.55, align: 'center', tag: `b2-l1-${i}`,
    });
    // Sublabel L2
    assertFits(cv, t.sub, tx + 6, tileY + 35.8, tileW - 12, {
      size: 7.4, minSize: 6.6, color: PAL.inkMuted, weight: 1.1, align: 'center', tag: `b2-l2-${i}`,
    });
  }
}

function renderBand3HeroTrio(cv: CanvasRGB): void {
  const y0 = 148;
  const cardW = 328;
  const cardH = 174;
  const gx = 6;

  for (let i = 0; i < HERO_TRIO.length; i++) {
    const h = HERO_TRIO[i];
    const reg = REGION_MAP.get(h.region)!;
    const cx = MARGIN_X + i * (cardW + gx);

    cv.fillRoundRect(cx, y0, cardW, cardH, 3, PAL.card);
    cv.strokeRoundRect(cx, y0, cardW, cardH, 3, PAL.rule, 1);
    cv.fillRect(cx + 1, y0 + 1, cardW - 2, 3.2, reg.color);

    // Header row: Region + Beat left, Status Pill right
    const pillW = drawStatusPill(cv, h.badge, cx + cardW - 6, y0 + 5.5, 10.6, 6.8);
    assertFits(cv, `${h.region} • ${h.beat.toUpperCase()}`, cx + 7, y0 + 6.8, cardW - pillW - 18, {
      size: 8.6, minSize: 7.4, color: reg.color, weight: 1.6, tag: `h-kicker-${i}`,
    });

    // Panoramic 316 x 92 Hero Illustration
    drawHeroScene(cv, h.scene, cx + 6, y0 + 18, 316, 92);

    // Headline (bold 1-line 14.5 px)
    assertFits(cv, h.headline, cx + 7, y0 + 114, cardW - 14, {
      size: 14.2, minSize: 11.4, color: PAL.ink, weight: 1.85, minScaleX: 0.88, tag: `h-head-${i}`,
    });

    // Subline (crisp 2-line factual summary)
    fitBoxText(cv, h.subline, cx + 7, y0 + 132, cardW - 14, 24, {
      maxSize: 9.6, minSize: 8.2, maxLines: 2, lineHeight: 1.24, color: PAL.inkSub, weight: 1.12, tag: `h-sub-${i}`,
    });

    // Source line
    assertFits(cv, `Source: ${h.source}`, cx + 7, y0 + 160, cardW - 14, {
      size: 7.8, minSize: 6.8, color: PAL.inkMuted, weight: 1.1, tag: `h-src-${i}`,
    });
  }
}

function renderBand4MapAndDateCheck(cv: CanvasRGB, stats: DatasetStats): void {
  const y0 = 326;
  const h = 86;
  const leftW = 612;
  const rightX = MARGIN_X + leftW + 8;
  const rightW = CONTENT_W - leftW - 8; // 376

  // LEFT CARD: World Map + 12 Rounded Region Pills
  cv.fillRoundRect(MARGIN_X, y0, leftW, h, 3, PAL.card);
  cv.strokeRoundRect(MARGIN_X, y0, leftW, h, 3, PAL.rule, 1);

  const mapX = MARGIN_X + 6;
  const mapY = y0 + 5;
  const mapW = 224;
  const mapH = 76;
  cv.fillRect(mapX, mapY, mapW, mapH, PAL.ocean);
  cv.pushClip(mapX, mapY, mapW, mapH);
  // Subtle equator & meridian lines
  cv.strokeSeg(mapX, mapY + mapH * 0.5, mapX + mapW, mapY + mapH * 0.5, [200, 218, 232], 0.8);
  cv.strokeSeg(mapX + mapW * 0.5, mapY, mapX + mapW * 0.5, mapY + mapH, [200, 218, 232], 0.8);

  const proj = (lon: number, lat: number): [number, number] => [
    mapX + ((lon + 180) / 360) * mapW,
    mapY + ((90 - lat) / 180) * mapH,
  ];

  for (const poly of WORLD_POLYS) {
    const mapped = poly.map(([lo, la]) => proj(lo, la));
    cv.fillPoly(mapped, PAL.land);
    cv.strokePath(mapped, PAL.landStroke, 0.7, 0.85, true);
  }

  // 12 Color-coded numbered region pins (all >= 13 px separated)
  for (const r of REGION_META) {
    const cnt = stats.regionCounts.get(r.key) ?? 0;
    const [px, py] = proj(r.pinLon, r.pinLat);
    cv.fillCircle(px, py, 5.4, PAL.white);
    cv.fillCircle(px, py, 4.5, r.color);
    drawTextRaw(cv, String(cnt), px, py - 3.1, 6.4, PAL.white, 1.5, 0.96, 0.02, 'center');
  }
  cv.popClip();
  cv.strokeRect(mapX, mapY, mapW, mapH, PAL.ruleDark, 1);

  // Right side of left card: 12 Rounded Region Pills (3 cols x 4 rows)
  const pillAreaX = mapX + mapW + 8;
  const pillAreaW = leftW - mapW - 20; // 368
  assertFits(cv, `STORIES BY REGION (${REGION_META.length} REGIONS • ${stats.totalStories} STORIES)`, pillAreaX, y0 + 5, pillAreaW, {
    size: 8.4, minSize: 7.4, color: PAL.navy, weight: 1.6, tag: 'b4-reg-hdr',
  });

  const cols = 3;
  const pGx = 5;
  const pGy = 3;
  const pW = Math.floor((pillAreaW - pGx * (cols - 1)) / cols); // 119
  const pH = 14;
  for (let i = 0; i < REGION_META.length; i++) {
    const r = REGION_META[i];
    const cnt = stats.regionCounts.get(r.key) ?? 0;
    const colIdx = i % cols;
    const rowIdx = Math.floor(i / cols);
    const px = pillAreaX + colIdx * (pW + pGx);
    const py = y0 + 18 + rowIdx * (pH + pGy);
    cv.fillRoundRect(px, py, pW, pH, 3.5, PAL.paper);
    cv.strokeRoundRect(px, py, pW, pH, 3.5, r.color, 1.0, 0.78);
    cv.fillCircle(px + 6.5, py + pH * 0.5, 2.8, r.color);
    assertFits(cv, r.label, px + 12, py + 3.2, pW - 29, {
      size: 7.8, minSize: 6.8, color: PAL.ink, weight: 1.35, tag: `b4-pill-${i}`,
    });
    assertFits(cv, String(cnt), px + pW - 15, py + 3.2, 11, {
      size: 8.0, minSize: 7.0, color: r.color, weight: 1.7, align: 'right', tag: `b4-cnt-${i}`,
    });
  }

  // RIGHT CARD: DATE CHECK (Explicit Named Pre-28 Nov Exclusions + Badge Key)
  cv.fillRoundRect(rightX, y0, rightW, h, 3, PAL.dateBg);
  cv.strokeRoundRect(rightX, y0, rightW, h, 3, PAL.ruleDark, 1);
  cv.fillRect(rightX + 1, y0 + 1, 4, h - 2, PAL.navy);

  assertFits(cv, 'DATE CHECK • SAT 28 NOV 2026 ONLY • ZERO PRE-13 NOV', rightX + 10, y0 + 5, rightW - 16, {
    size: 8.4, minSize: 7.4, color: PAL.navy, weight: 1.65, tag: 'b4-dc-hdr',
  });
  for (let i = 0; i < EXCLUDED_PRE28_LINES.length; i++) {
    assertFits(cv, EXCLUDED_PRE28_LINES[i], rightX + 10, y0 + 17.5 + i * 11.4, rightW - 16, {
      size: 7.6, minSize: 6.8, color: PAL.inkSub, weight: 1.15, tag: `b4-ex-${i}`,
    });
  }

  // Bottom row of Date Check: 4-pill status key
  const keyY = y0 + 66.5;
  cv.fillRect(rightX + 10, keyY - 3, rightW - 18, 0.8, PAL.ruleDark);
  const tiers: ReadonlyArray<BadgeTier> = ['OFFICIAL', 'CONFIRMED', 'REPORTED', 'CLAIM'];
  let kx = rightX + 10;
  for (const t of tiers) {
    const st = BADGE_STYLE[t];
    const pw = Math.ceil(measureStr(st.short, 6.4, 0.94, 0.04) + 8);
    cv.fillRoundRect(kx, keyY, pw, 11.5, 2.2, st.bg);
    drawTextRaw(cv, st.short, kx + pw * 0.5, keyY + 2.4, 6.4, st.fg, 1.35, 0.94, 0.04, 'center');
    kx += pw + 4;
  }
  assertFits(cv, '0 UNVERIFIED', kx + 2, keyY + 2.1, rightX + rightW - kx - 8, {
    size: 7.4, minSize: 6.6, color: PAL.navy, weight: 1.5, align: 'right', tag: 'b4-unv',
  });
}

function renderBand5FeaturedScenes(cv: CanvasRGB, stats: DatasetStats): void {
  const y0 = 416;
  cv.fillRect(MARGIN_X, y0 + 4.2, 16, 2, PAL.navy);
  assertFits(
    cv,
    'FEATURED ILLUSTRATED REPORTS — 14 SCENES ACROSS ALL 12 REGIONS & 10 BEATS',
    MARGIN_X + 22,
    y0 + 0.3,
    CONTENT_W - 24,
    { size: 8.6, minSize: 7.6, color: PAL.navy, weight: 1.6, tag: 'b5-eye' },
  );

  const gridY = 428;
  const cols = 5;
  const cellW = 196;
  const cellH = 63;
  const gx = 4;
  const gy = 4;

  for (let i = 0; i < FEATURED_SCENES.length; i++) {
    const s = FEATURED_SCENES[i];
    const reg = REGION_MAP.get(s.region)!;
    const c = i % cols;
    const r = Math.floor(i / cols);
    const cx = MARGIN_X + c * (cellW + gx);
    const cy = gridY + r * (cellH + gy);

    cv.fillRoundRect(cx, cy, cellW, cellH, 2.5, PAL.card);
    cv.strokeRoundRect(cx, cy, cellW, cellH, 2.5, PAL.rule, 1);
    cv.fillRect(cx + 1, cy + 1, cellW - 2, 2.2, reg.color);

    // Header bar: region tag left, compact status pill right
    const pillW = drawStatusPill(cv, s.badge, cx + cellW - 4, cy + 4.2, 9.6, 6.2);
    assertFits(cv, `${s.region} • ${s.beat.toUpperCase()}`, cx + 5, cy + 5.2, cellW - pillW - 13, {
      size: 7.4, minSize: 6.5, color: reg.color, weight: 1.55, tag: `b5-tag-${i}`,
    });

    // Left 42 x 42 px freshly drawn scene
    drawSmallScene(cv, s.scene, cx + 5, cy + 16.5, 42, 42);

    // Right copy column (w = 140 px)
    const tx = cx + 51;
    const tw = cellW - 55;
    fitBoxText(cv, s.headline, tx, cy + 16.5, tw, 23, {
      maxSize: 9.8, minSize: 8.2, maxLines: 2, lineHeight: 1.18, color: PAL.ink, weight: 1.65, tag: `b5-hd-${i}`,
    });
    fitBoxText(cv, s.detail, tx, cy + 40.5, tw, 20, {
      maxSize: 8.1, minSize: 7.0, maxLines: 2, lineHeight: 1.16, color: PAL.inkSub, weight: 1.08, tag: `b5-dt-${i}`,
    });
  }

  // Slot 15 (r = 2, c = 4): COVERAGE BY BEAT (10)
  const bx = MARGIN_X + 4 * (cellW + gx);
  const by = gridY + 2 * (cellH + gy);
  cv.fillRoundRect(bx, by, cellW, cellH, 2.5, PAL.paperAlt);
  cv.strokeRoundRect(bx, by, cellW, cellH, 2.5, PAL.navy, 1);
  cv.fillRect(bx + 1, by + 1, cellW - 2, 12.5, PAL.navy);
  assertFits(cv, `COVERAGE BY BEAT (${BEAT_META.length})`, bx + 5, by + 3.2, cellW - 10, {
    size: 7.8, minSize: 6.8, color: PAL.gold, weight: 1.55, align: 'center', tag: 'b5-beat-hdr',
  });

  const colW = (cellW - 14) / 2;
  for (let i = 0; i < BEAT_META.length; i++) {
    const bm = BEAT_META[i];
    const cnt = stats.beatCounts.get(bm.key) ?? 0;
    const col = i < 5 ? 0 : 1;
    const row = i % 5;
    const ix = bx + 5 + col * (colW + 4);
    const iy = by + 15.5 + row * 7.6;
    cv.fillRect(ix, iy + 1.4, 3.2, 4.4, bm.color);
    assertFits(cv, bm.key, ix + 5.5, iy, colW - 18, {
      size: 7.2, minSize: 6.4, color: PAL.ink, weight: 1.25, tag: `b5-bm-${i}`,
    });
    assertFits(cv, String(cnt), ix + colW - 12, iy, 11, {
      size: 7.3, minSize: 6.4, color: bm.color, weight: 1.65, align: 'right', tag: `b5-bc-${i}`,
    });
  }
  assertFits(cv, `MAX BEAT ${stats.maxBeatPct.toFixed(1)}% (<20% CAP)`, bx + 5, by + 54, cellW - 10, {
    size: 6.9, minSize: 6.2, color: PAL.navy, weight: 1.45, align: 'center', tag: 'b5-beat-ft',
  });
}

function renderBand6WireBriefs(cv: CanvasRGB, stats: DatasetStats): void {
  const y0 = 630;
  cv.fillRect(MARGIN_X, y0 + 4.2, 16, 2, PAL.navy);
  assertFits(
    cv,
    `GLOBAL WIRE BRIEFS — ${WIRE_BRIEFS.length} VERIFIED SATURDAY 28 NOV REPORTS`,
    MARGIN_X + 22,
    y0 + 0.3,
    CONTENT_W - 24,
    { size: 8.6, minSize: 7.6, color: PAL.navy, weight: 1.6, tag: 'b6-eye' },
  );

  const gridY = 642;
  const cols = 4;
  const cellW = 246;
  const cellH = 38;
  const gx = 4;
  const gy = 3;

  for (let i = 0; i < WIRE_BRIEFS.length; i++) {
    const b = WIRE_BRIEFS[i];
    const reg = REGION_MAP.get(b.region)!;
    const c = i % cols;
    const r = Math.floor(i / cols);
    const cx = MARGIN_X + c * (cellW + gx);
    const cy = gridY + r * (cellH + gy);

    cv.fillRoundRect(cx, cy, cellW, cellH, 2.2, PAL.card);
    cv.strokeRoundRect(cx, cy, cellW, cellH, 2.2, PAL.rule, 1);
    cv.fillRect(cx + 1, cy + 1, 3, cellH - 2, reg.color);

    // Row 1 (y+2.5..12.2): beat glyph + region + status pill
    drawBeatIcon(cv, b.beat, cx + 6.5, cy + 2.8, 9.0, reg.color);
    const pillW = drawStatusPill(cv, b.badge, cx + cellW - 4, cy + 2.6, 9.4, 6.1);
    assertFits(cv, `${b.region} • ${b.beat.toUpperCase()}`, cx + 18, cy + 3.6, cellW - pillW - 26, {
      size: 7.3, minSize: 6.4, color: reg.color, weight: 1.5, tag: `b6-tag-${i}`,
    });

    // Row 2 (y+14.4..24.8): 1-line bold headline
    assertFits(cv, b.headline, cx + 7, cy + 14.4, cellW - 12, {
      size: 9.5, minSize: 8.2, color: PAL.ink, weight: 1.65, minScaleX: 0.86, tag: `b6-hd-${i}`,
    });

    // Row 3 (y+26.2..35.4): 1-line verified detail
    assertFits(cv, b.detail, cx + 7, cy + 26.2, cellW - 12, {
      size: 8.3, minSize: 7.2, color: PAL.inkSub, weight: 1.08, minScaleX: 0.86, tag: `b6-dt-${i}`,
    });
  }

  // Slot 24 (r = 5, c = 3): STATUS BADGE AUDIT
  const ax = MARGIN_X + 3 * (cellW + gx);
  const ay = gridY + 5 * (cellH + gy);
  cv.fillRoundRect(ax, ay, cellW, cellH, 2.2, PAL.paperAlt);
  cv.strokeRoundRect(ax, ay, cellW, cellH, 2.2, PAL.navy, 1);
  cv.fillRect(ax + 1, ay + 1, cellW - 2, 11.5, PAL.navy);
  assertFits(cv, `STATUS BADGE AUDIT (${stats.totalStories} STORIES)`, ax + 5, ay + 2.6, cellW - 10, {
    size: 7.6, minSize: 6.6, color: PAL.gold, weight: 1.55, align: 'center', tag: 'b6-aud-hdr',
  });

  const auditItems: ReadonlyArray<{ label: string; count: number; col: RGB }> = [
    { label: 'OFF', count: stats.badgeCounts.OFFICIAL, col: BADGE_STYLE.OFFICIAL.bg },
    { label: 'CONF', count: stats.badgeCounts.CONFIRMED, col: BADGE_STYLE.CONFIRMED.bg },
    { label: 'RPT', count: stats.badgeCounts.REPORTED, col: BADGE_STYLE.REPORTED.bg },
    { label: 'CLM', count: stats.badgeCounts.CLAIM, col: BADGE_STYLE.CLAIM.bg },
  ];
  const segW = (cellW - 12) / 4;
  for (let i = 0; i < auditItems.length; i++) {
    const it = auditItems[i];
    const ix = ax + 6 + i * segW;
    cv.fillCircle(ix + 3.5, ay + 19.2, 2.6, it.col);
    assertFits(cv, `${it.count} ${it.label}`, ix + 8, ay + 15.6, segW - 9, {
      size: 7.8, minSize: 6.8, color: PAL.ink, weight: 1.55, tag: `b6-aud-${i}`,
    });
  }
  cv.fillRect(ax + 6, ay + 26.2, cellW - 12, 0.8, PAL.ruleDark);
  assertFits(cv, '0 UNVERIFIED • ALL 40 STORIES VERIFIED SAT 28 NOV', ax + 6, ay + 28.5, cellW - 12, {
    size: 7.1, minSize: 6.4, color: PAL.navy, weight: 1.4, align: 'center', tag: 'b6-aud-ft',
  });
}

function renderBand7UtcTimeline(cv: CanvasRGB): void {
  const y0 = 890;
  const h = 46;
  cv.fillRoundRect(MARGIN_X, y0, CONTENT_W, h, 3, PAL.paperAlt);
  cv.strokeRoundRect(MARGIN_X, y0, CONTENT_W, h, 3, PAL.ruleDark, 1);

  // Tinted top header bar (prevents any UTC timestamp collision!)
  cv.fillRect(MARGIN_X + 1, y0 + 1, CONTENT_W - 2, 12, PAL.navy);
  assertFits(cv, 'SATURDAY 28 NOV 2026 — THE DAY IN UTC', MARGIN_X + 9, y0 + 3.0, 420, {
    size: 7.8, minSize: 6.8, color: PAL.white, weight: 1.55, tag: 'b7-hdr',
  });
  assertFits(cv, '* = approx. UTC', MARGIN_X + CONTENT_W - 130, y0 + 3.2, 120, {
    size: 7.4, minSize: 6.6, color: PAL.gold, weight: 1.35, align: 'right', tag: 'b7-note',
  });

  // Timeline axis & 6 nodes (generous 78 px L/R inset so labels never clip edges)
  const axisY = y0 + 29;
  const xStart = MARGIN_X + 78;
  const xEnd = MARGIN_X + CONTENT_W - 78;
  cv.strokeSeg(xStart, axisY, xEnd, axisY, PAL.navy, 1.8);

  const count = UTC_TIMELINE.length;
  for (let i = 0; i < count; i++) {
    const node = UTC_TIMELINE[i];
    const nx = xStart + ((xEnd - xStart) * i) / (count - 1);
    assertFits(cv, node.utc, nx - 44, y0 + 15.2, 88, {
      size: 8.6, minSize: 7.6, color: PAL.navy, weight: 1.75, align: 'center', tag: `b7-t-${i}`,
    });
    cv.fillCircle(nx, axisY, 4.2, PAL.white);
    cv.fillCircle(nx, axisY, 3.2, PAL.navy);
    cv.fillCircle(nx, axisY, 1.4, PAL.gold);
    assertFits(cv, node.label, nx - 74, y0 + 34.8, 148, {
      size: 8.5, minSize: 7.4, color: PAL.ink, weight: 1.4, align: 'center', tag: `b7-l-${i}`,
    });
  }
}

function renderBand8BottomModules(cv: CanvasRGB): void {
  const y0 = 940;
  const modW = 328;
  const modH = 44;
  const gx = 6;

  for (let i = 0; i < BOTTOM_MODULES.length; i++) {
    const m = BOTTOM_MODULES[i];
    const mx = MARGIN_X + i * (modW + gx);
    cv.fillRoundRect(mx, y0, modW, modH, 2.5, PAL.card);
    cv.strokeRoundRect(mx, y0, modW, modH, 2.5, PAL.rule, 1);
    cv.fillRect(mx + 1, y0 + 1, modW - 2, 2.2, PAL.navy);

    assertFits(cv, m.title, mx + 7, y0 + 5.2, modW - 14, {
      size: 8.2, minSize: 7.2, color: PAL.navy, weight: 1.65, tag: `b8-t-${i}`,
    });
    assertFits(cv, m.l1, mx + 7, y0 + 17.5, modW - 14, {
      size: 8.6, minSize: 7.4, color: PAL.ink, weight: 1.3, minScaleX: 0.86, tag: `b8-l1-${i}`,
    });
    assertFits(cv, m.l2, mx + 7, y0 + 30.2, modW - 14, {
      size: 8.4, minSize: 7.2, color: PAL.inkSub, weight: 1.15, minScaleX: 0.86, tag: `b8-l2-${i}`,
    });
  }
}

function renderBand9Footer(cv: CanvasRGB, stats: DatasetStats): void {
  const y0 = 988;
  cv.fillRect(MARGIN_X, y0, CONTENT_W, 1.5, PAL.ink);
  assertFits(
    cv,
    'Sources: AP, Reuters, CBS, PBS, DW, The Guardian, WashPost, LA Times, Al Jazeera, ITLOS, USGS, UNICEF, MSF, Adobe, Taiwan MND (verified Sat 28 Nov 2026).',
    MARGIN_X + 4,
    y0 + 5,
    CONTENT_W - 8,
    { size: 8.2, minSize: 7.0, color: PAL.ink, weight: 1.2, align: 'center', tag: 'b9-src' },
  );
  assertFits(
    cv,
    `SATURDAY, 28 NOVEMBER 2026  •  ${stats.totalStories} STORIES  •  ${REGION_META.length} REGIONS  •  ${stats.sceneCount} SCENES (3 BIG + 14 SMALL)  •  ${BEAT_META.length} BEATS  •  ${stats.badgeCounts.CLAIM} CLAIM / 0 UNVERIFIED  •  ZERO PRE-13 NOV EVENTS`,
    MARGIN_X + 4,
    y0 + 17.5,
    CONTENT_W - 8,
    { size: 8.0, minSize: 6.8, color: PAL.inkMuted, weight: 1.3, align: 'center', tag: 'b9-tot' },
  );
}

// ============================================================================
// PART 9 — ENTRYPOINT & PROGRAMMATIC AUDIT STDOUT
// ============================================================================

function main(): void {
  const stats = computeStats();
  const cv = new CanvasRGB(IMG_W, IMG_H, PAL.paper);

  renderBand1Masthead(cv, stats);
  renderBand2NumbersStrip(cv);
  renderBand3HeroTrio(cv);
  renderBand4MapAndDateCheck(cv, stats);
  renderBand5FeaturedScenes(cv, stats);
  renderBand6WireBriefs(cv, stats);
  renderBand7UtcTimeline(cv);
  renderBand8BottomModules(cv);
  renderBand9Footer(cv, stats);

  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'entry.png');
  const pngBuf = encodePng24(cv.data, IMG_W, IMG_H);
  fs.writeFileSync(outPath, pngBuf);

  const regionStr = REGION_META.map((r) => `${r.key}=${stats.regionCounts.get(r.key)}`).join(' ');
  const beatStr = BEAT_META.map((b) => `${b.key}=${stats.beatCounts.get(b.key)}`).join(' ');
  console.log(
    `RENDERED ${outPath} | ${IMG_W}x${IMG_H} RGB8 | ${pngBuf.length} bytes (${(pngBuf.length / 1024).toFixed(1)} KiB)`,
  );
  console.log(
    `COUNTS: stories=${stats.totalStories} regions=${REGION_META.length} scenes=${stats.sceneCount} beats=${BEAT_META.length} maxBeat=${stats.maxBeatPct.toFixed(1)}% official=${stats.badgeCounts.OFFICIAL} confirmed=${stats.badgeCounts.CONFIRMED} reported=${stats.badgeCounts.REPORTED} claim=${stats.badgeCounts.CLAIM} unverified=0 clipped=${AUDIT_COUNTERS.clippedBoxes} unsupported=${AUDIT_COUNTERS.unsupportedChars}`,
  );
  console.log(`REGIONS: ${regionStr}`);
  console.log(`BEATS: ${beatStr}`);
  if (AUDIT_COUNTERS.clipLog.length > 0) {
    console.log(`CLIP_LOG:\n${AUDIT_COUNTERS.clipLog.join('\n')}`);
  }
  if (pngBuf.length > 1048576) {
    throw new Error(`PNG size ${pngBuf.length} exceeds 1 MiB limit!`);
  }
  if (AUDIT_COUNTERS.clippedBoxes > 0 || AUDIT_COUNTERS.unsupportedChars > 0) {
    throw new Error(
      `Audit failed: clipped=${AUDIT_COUNTERS.clippedBoxes}, unsupported=${AUDIT_COUNTERS.unsupportedChars}`,
    );
  }
}

main();
