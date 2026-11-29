import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// ============================================================================
// THE SATURDAY WORLD — Saturday, 28 November 2026 (Rev13 Clean-Room Renderer)
// Standalone Node 22+ stdlib-only deterministic 1024x1024 RGB8 PNG broadsheet.
// ============================================================================

const CANVAS_W = 1024;
const CANVAS_H = 1024;
const MARGIN_X = 14;
const CONTENT_W = CANVAS_W - MARGIN_X * 2; // 996 px

type RGB = readonly [number, number, number];

const PAL = {
  paper: [247, 243, 234] as RGB,
  paperWarm: [239, 234, 224] as RGB,
  paperSoft: [242, 237, 228] as RGB,
  white: [255, 255, 255] as RGB,
  ink: [22, 23, 27] as RGB,
  inkDark: [14, 15, 19] as RGB,
  inkSoft: [54, 57, 65] as RGB,
  slate: [100, 104, 114] as RGB,
  slateLight: [142, 146, 156] as RGB,
  ruleDark: [44, 42, 39] as RGB,
  ruleMid: [182, 174, 160] as RGB,
  ruleSoft: [212, 205, 192] as RGB,
  ruleHair: [228, 222, 211] as RGB,
  crimson: [168, 34, 34] as RGB,
  crimsonDark: [134, 22, 24] as RGB,
  crimsonSoft: [198, 56, 48] as RGB,
  navy: [26, 62, 108] as RGB,
  navyDark: [18, 42, 76] as RGB,
  green: [34, 104, 68] as RGB,
  greenDark: [24, 80, 52] as RGB,
  amber: [168, 102, 22] as RGB,
  amberDark: [134, 78, 14] as RGB,
  gold: [214, 164, 48] as RGB,
  ocean: [219, 231, 238] as RGB,
  land: [217, 208, 192] as RGB,
  landBorder: [176, 166, 148] as RGB,
  regionTag: [38, 48, 64] as RGB,
  captionBar: [26, 32, 42] as RGB,
};

// ============================================================================
// PART 1 — DETERMINISTIC LOSS-LESS TRUECOLOR RGB8 PNG ENCODER (Color Type 2)
// ============================================================================

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(tag: string, payload: Uint8Array): Buffer {
  const len = payload.length;
  const out = Buffer.allocUnsafe(12 + len);
  out.writeUInt32BE(len, 0);
  out.write(tag, 4, 4, 'ascii');
  out.set(payload, 8);
  const crc = crc32(out.subarray(4, 8 + len));
  out.writeUInt32BE(crc, 8 + len);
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

function filterScanlines(rgb: Uint8Array, w: number, h: number, mode: 'none' | 'sub' | 'up' | 'paeth' | 'adaptive'): Buffer {
  const stride = w * 3;
  const raw = Buffer.allocUnsafe(h * (1 + stride));
  const cand = [
    new Uint8Array(stride),
    new Uint8Array(stride),
    new Uint8Array(stride),
    new Uint8Array(stride),
    new Uint8Array(stride),
  ];

  for (let y = 0; y < h; y++) {
    const rowStart = y * stride;
    const prevStart = (y - 1) * stride;
    const outOff = y * (1 + stride);

    if (mode !== 'adaptive') {
      const f = mode === 'none' ? 0 : mode === 'sub' ? 1 : mode === 'up' ? 2 : 4;
      raw[outOff] = f;
      for (let x = 0; x < stride; x++) {
        const cur = rgb[rowStart + x];
        const left = x >= 3 ? rgb[rowStart + x - 3] : 0;
        const up = y > 0 ? rgb[prevStart + x] : 0;
        const upLeft = y > 0 && x >= 3 ? rgb[prevStart + x - 3] : 0;
        if (f === 0) raw[outOff + 1 + x] = cur;
        else if (f === 1) raw[outOff + 1 + x] = (cur - left) & 0xff;
        else if (f === 2) raw[outOff + 1 + x] = (cur - up) & 0xff;
        else raw[outOff + 1 + x] = (cur - paethPredictor(left, up, upLeft)) & 0xff;
      }
      continue;
    }

    const sums = [0, 0, 0, 0, 0];
    for (let x = 0; x < stride; x++) {
      const cur = rgb[rowStart + x];
      const left = x >= 3 ? rgb[rowStart + x - 3] : 0;
      const up = y > 0 ? rgb[prevStart + x] : 0;
      const upLeft = y > 0 && x >= 3 ? rgb[prevStart + x - 3] : 0;
      const v0 = cur;
      const v1 = (cur - left) & 0xff;
      const v2 = (cur - up) & 0xff;
      const v3 = (cur - ((left + up) >> 1)) & 0xff;
      const v4 = (cur - paethPredictor(left, up, upLeft)) & 0xff;
      cand[0][x] = v0;
      cand[1][x] = v1;
      cand[2][x] = v2;
      cand[3][x] = v3;
      cand[4][x] = v4;
      sums[0] += v0 < 128 ? v0 : 256 - v0;
      sums[1] += v1 < 128 ? v1 : 256 - v1;
      sums[2] += v2 < 128 ? v2 : 256 - v2;
      sums[3] += v3 < 128 ? v3 : 256 - v3;
      sums[4] += v4 < 128 ? v4 : 256 - v4;
    }
    let bestF = 0;
    let bestS = sums[0];
    for (let f = 1; f < 5; f++) {
      if (sums[f] < bestS) {
        bestS = sums[f];
        bestF = f;
      }
    }
    raw[outOff] = bestF;
    raw.set(cand[bestF], outOff + 1);
  }
  return raw;
}

function encodeRgb8Png(rgb: Uint8Array, w: number, h: number): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 2; // Truecolor RGB (NOT indexed)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const modes: Array<'adaptive' | 'paeth' | 'sub' | 'up'> = ['adaptive', 'paeth', 'sub', 'up'];
  let bestIdat: Buffer | null = null;
  for (const m of modes) {
    const filtered = filterScanlines(rgb, w, h, m);
    const zDefault = zlib.deflateSync(filtered, { level: 9, memLevel: 9 });
    if (!bestIdat || zDefault.length < bestIdat.length) bestIdat = zDefault;
    if (m === 'adaptive' || m === 'paeth') {
      const zFiltered = zlib.deflateSync(filtered, {
        level: 9,
        memLevel: 9,
        strategy: zlib.constants.Z_FILTERED,
      });
      if (zFiltered.length < bestIdat.length) bestIdat = zFiltered;
    }
  }

  return Buffer.concat([
    sig,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', bestIdat!),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ============================================================================
// PART 2 — ANTI-ALIASED 2D RGB RASTERIZER WITH QUANTIZED COVERAGE & CLIP STACK
// ============================================================================

interface ClipBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type Pt = readonly [number, number];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerpColor(a: RGB, b: RGB, t: number): RGB {
  const u = clamp(t, 0, 1);
  return [
    Math.round(a[0] + (b[0] - a[0]) * u),
    Math.round(a[1] + (b[1] - a[1]) * u),
    Math.round(a[2] + (b[2] - a[2]) * u),
  ];
}

// Smooth anti-aliasing coverage (10 levels) for silky curved typography &
// layered editorial illustration edges while keeping truecolor RGB8 in 210-265 KB.
const AA_LEVELS = 10;
function quantizeAlpha(a: number): number {
  if (a <= 0.015) return 0;
  if (a >= 0.985) return 1;
  return Math.round(a * AA_LEVELS) / AA_LEVELS;
}

class Surface {
  readonly w: number;
  readonly h: number;
  readonly buf: Uint8Array;
  private clips: ClipBox[];

  constructor(w: number, h: number, bg: RGB) {
    this.w = w;
    this.h = h;
    this.buf = new Uint8Array(w * h * 3);
    this.clips = [{ x0: 0, y0: 0, x1: w, y1: h }];
    for (let i = 0; i < w * h; i++) {
      this.buf[i * 3] = bg[0];
      this.buf[i * 3 + 1] = bg[1];
      this.buf[i * 3 + 2] = bg[2];
    }
  }

  get clip(): ClipBox {
    return this.clips[this.clips.length - 1];
  }

  pushClip(x: number, y: number, w: number, h: number): void {
    const cur = this.clip;
    const x0 = Math.max(cur.x0, Math.floor(x));
    const y0 = Math.max(cur.y0, Math.floor(y));
    const x1 = Math.min(cur.x1, Math.ceil(x + w));
    const y1 = Math.min(cur.y1, Math.ceil(y + h));
    this.clips.push({ x0, y0, x1: Math.max(x0, x1), y1: Math.max(y0, y1) });
  }

  popClip(): void {
    if (this.clips.length > 1) this.clips.pop();
  }

  blendPixel(x: number, y: number, col: RGB, alpha: number): void {
    const c = this.clip;
    if (x < c.x0 || x >= c.x1 || y < c.y0 || y >= c.y1) return;
    const a = quantizeAlpha(alpha);
    if (a <= 0) return;
    const idx = (y * this.w + x) * 3;
    if (a >= 1) {
      this.buf[idx] = col[0];
      this.buf[idx + 1] = col[1];
      this.buf[idx + 2] = col[2];
    } else {
      const inv = 1 - a;
      this.buf[idx] = Math.round(this.buf[idx] * inv + col[0] * a);
      this.buf[idx + 1] = Math.round(this.buf[idx + 1] * inv + col[1] * a);
      this.buf[idx + 2] = Math.round(this.buf[idx + 2] * inv + col[2] * a);
    }
  }

  fillRect(x: number, y: number, w: number, h: number, col: RGB, alpha = 1): void {
    if (w <= 0 || h <= 0 || alpha <= 0) return;
    const c = this.clip;
    const x0 = Math.max(c.x0, Math.floor(x));
    const y0 = Math.max(c.y0, Math.floor(y));
    const x1 = Math.min(c.x1, Math.ceil(x + w));
    const y1 = Math.min(c.y1, Math.ceil(y + h));
    for (let py = y0; py < y1; py++) {
      const cy = Math.min(py + 1, y + h) - Math.max(py, y);
      if (cy <= 0) continue;
      for (let px = x0; px < x1; px++) {
        const cx = Math.min(px + 1, x + w) - Math.max(px, x);
        if (cx <= 0) continue;
        this.blendPixel(px, py, col, cx * cy * alpha);
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, col: RGB, t = 1, alpha = 1): void {
    this.fillRect(x, y, w, t, col, alpha);
    this.fillRect(x, y + h - t, w, t, col, alpha);
    this.fillRect(x, y + t, t, Math.max(0, h - t * 2), col, alpha);
    this.fillRect(x + w - t, y + t, t, Math.max(0, h - t * 2), col, alpha);
  }

  fillVertGradient(x: number, y: number, w: number, h: number, topCol: RGB, botCol: RGB, bands = 0): void {
    const steps = bands > 0 ? Math.max(2, Math.min(bands, Math.ceil(h))) : Math.max(2, Math.ceil(h));
    const bh = h / steps;
    for (let i = 0; i < steps; i++) {
      const t = steps === 1 ? 0 : i / (steps - 1);
      const col = lerpColor(topCol, botCol, t);
      this.fillRect(x, y + i * bh, w, bh + 0.6, col, 1);
    }
  }

  fillRoundRect(x: number, y: number, w: number, h: number, r: number, col: RGB, alpha = 1): void {
    if (w <= 0 || h <= 0 || alpha <= 0) return;
    const rad = Math.min(r, w * 0.5, h * 0.5);
    const c = this.clip;
    const x0 = Math.max(c.x0, Math.floor(x - 1));
    const y0 = Math.max(c.y0, Math.floor(y - 1));
    const x1 = Math.min(c.x1, Math.ceil(x + w + 1));
    const y1 = Math.min(c.y1, Math.ceil(y + h + 1));
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const hx = w * 0.5 - rad;
    const hy = h * 0.5 - rad;
    for (let py = y0; py < y1; py++) {
      const dy = Math.abs(py + 0.5 - cy) - hy;
      for (let px = x0; px < x1; px++) {
        const dx = Math.abs(px + 0.5 - cx) - hx;
        const ox = dx > 0 ? dx : 0;
        const oy = dy > 0 ? dy : 0;
        const dist = Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - rad;
        const cov = clamp(0.5 - dist, 0, 1);
        if (cov > 0) this.blendPixel(px, py, col, cov * alpha);
      }
    }
  }

  strokeRoundRect(x: number, y: number, w: number, h: number, r: number, col: RGB, t = 1, alpha = 1): void {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    const c = this.clip;
    const x0 = Math.max(c.x0, Math.floor(x - 1));
    const y0 = Math.max(c.y0, Math.floor(y - 1));
    const x1 = Math.min(c.x1, Math.ceil(x + w + 1));
    const y1 = Math.min(c.y1, Math.ceil(y + h + 1));
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const hx = w * 0.5 - rad;
    const hy = h * 0.5 - rad;
    const halfT = t * 0.5;
    for (let py = y0; py < y1; py++) {
      const dy = Math.abs(py + 0.5 - cy) - hy;
      for (let px = x0; px < x1; px++) {
        const dx = Math.abs(px + 0.5 - cx) - hx;
        const ox = dx > 0 ? dx : 0;
        const oy = dy > 0 ? dy : 0;
        const dist = Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - rad;
        const edge = Math.abs(dist + halfT) - halfT;
        const cov = clamp(0.5 - edge, 0, 1);
        if (cov > 0) this.blendPixel(px, py, col, cov * alpha);
      }
    }
  }

  fillCircle(cx: number, cy: number, r: number, col: RGB, alpha = 1): void {
    if (r <= 0 || alpha <= 0) return;
    const c = this.clip;
    const x0 = Math.max(c.x0, Math.floor(cx - r - 1));
    const y0 = Math.max(c.y0, Math.floor(cy - r - 1));
    const x1 = Math.min(c.x1, Math.ceil(cx + r + 1));
    const y1 = Math.min(c.y1, Math.ceil(cy + r + 1));
    for (let py = y0; py < y1; py++) {
      const dy = py + 0.5 - cy;
      for (let px = x0; px < x1; px++) {
        const dx = px + 0.5 - cx;
        const d = Math.hypot(dx, dy) - r;
        const cov = clamp(0.5 - d, 0, 1);
        if (cov > 0) this.blendPixel(px, py, col, cov * alpha);
      }
    }
  }

  strokeCircle(cx: number, cy: number, r: number, col: RGB, t = 1, alpha = 1): void {
    if (r <= 0 || alpha <= 0) return;
    const c = this.clip;
    const outer = r + t * 0.5 + 1;
    const x0 = Math.max(c.x0, Math.floor(cx - outer));
    const y0 = Math.max(c.y0, Math.floor(cy - outer));
    const x1 = Math.min(c.x1, Math.ceil(cx + outer));
    const y1 = Math.min(c.y1, Math.ceil(cy + outer));
    const halfT = t * 0.5;
    for (let py = y0; py < y1; py++) {
      const dy = py + 0.5 - cy;
      for (let px = x0; px < x1; px++) {
        const dx = px + 0.5 - cx;
        const d = Math.abs(Math.hypot(dx, dy) - r) - halfT;
        const cov = clamp(0.5 - d, 0, 1);
        if (cov > 0) this.blendPixel(px, py, col, cov * alpha);
      }
    }
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, col: RGB, alpha = 1): void {
    if (rx <= 0 || ry <= 0 || alpha <= 0) return;
    const c = this.clip;
    const x0 = Math.max(c.x0, Math.floor(cx - rx - 1));
    const y0 = Math.max(c.y0, Math.floor(cy - ry - 1));
    const x1 = Math.min(c.x1, Math.ceil(cx + rx + 1));
    const y1 = Math.min(c.y1, Math.ceil(cy + ry + 1));
    const minR = Math.min(rx, ry);
    for (let py = y0; py < y1; py++) {
      const ny = (py + 0.5 - cy) / ry;
      for (let px = x0; px < x1; px++) {
        const nx = (px + 0.5 - cx) / rx;
        const d = (Math.hypot(nx, ny) - 1) * minR;
        const cov = clamp(0.5 - d, 0, 1);
        if (cov > 0) this.blendPixel(px, py, col, cov * alpha);
      }
    }
  }

  drawLine(x0: number, y0: number, x1: number, y1: number, col: RGB, t = 1.2, alpha = 1): void {
    const c = this.clip;
    const pad = t * 0.5 + 1.5;
    const minX = Math.max(c.x0, Math.floor(Math.min(x0, x1) - pad));
    const maxX = Math.min(c.x1, Math.ceil(Math.max(x0, x1) + pad));
    const minY = Math.max(c.y0, Math.floor(Math.min(y0, y1) - pad));
    const maxY = Math.min(c.y1, Math.ceil(Math.max(y0, y1) + pad));
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy;
    const halfT = t * 0.5;
    for (let py = minY; py < maxY; py++) {
      const sy = py + 0.5 - y0;
      for (let px = minX; px < maxX; px++) {
        const sx = px + 0.5 - x0;
        const proj = len2 > 1e-6 ? clamp((sx * dx + sy * dy) / len2, 0, 1) : 0;
        const dist = Math.hypot(sx - proj * dx, sy - proj * dy) - halfT;
        const cov = clamp(0.5 - dist, 0, 1);
        if (cov > 0) this.blendPixel(px, py, col, cov * alpha);
      }
    }
  }

  drawPolyline(pts: readonly Pt[], col: RGB, t = 1.2, alpha = 1, closed = false): void {
    if (pts.length < 2) return;
    for (let i = 0; i < pts.length - 1; i++) {
      this.drawLine(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], col, t, alpha);
    }
    if (closed && pts.length > 2) {
      const last = pts[pts.length - 1];
      this.drawLine(last[0], last[1], pts[0][0], pts[0][1], col, t, alpha);
    }
  }

  fillPolygon(pts: readonly Pt[], col: RGB, alpha = 1): void {
    if (pts.length < 3 || alpha <= 0) return;
    const c = this.clip;
    let minY = Infinity;
    let maxY = -Infinity;
    let minX = Infinity;
    let maxX = -Infinity;
    for (const [px, py] of pts) {
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const y0 = Math.max(c.y0, Math.floor(minY));
    const y1 = Math.min(c.y1, Math.ceil(maxY));
    const x0 = Math.max(c.x0, Math.floor(minX));
    const x1 = Math.min(c.x1, Math.ceil(maxX));
    if (x0 >= x1 || y0 >= y1) return;

    const SUB = 4;
    const rowCov = new Float32Array(x1 - x0);
    const xs: number[] = [];

    for (let py = y0; py < y1; py++) {
      rowCov.fill(0);
      for (let s = 0; s < SUB; s++) {
        const sy = py + (s + 0.5) / SUB;
        xs.length = 0;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [xi, yi] = pts[i];
          const [xj, yj] = pts[j];
          if ((yi <= sy && yj > sy) || (yj <= sy && yi > sy)) {
            xs.push(xi + ((sy - yi) * (xj - xi)) / (yj - yi));
          }
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const a = Math.max(x0, xs[k]);
          const b = Math.min(x1, xs[k + 1]);
          if (b <= a) continue;
          const ia = Math.floor(a);
          const ib = Math.floor(b);
          if (ia === ib) {
            if (ia >= x0 && ia < x1) rowCov[ia - x0] += (b - a) / SUB;
          } else {
            if (ia >= x0 && ia < x1) rowCov[ia - x0] += (ia + 1 - a) / SUB;
            for (let px = Math.max(x0, ia + 1); px < Math.min(x1, ib); px++) {
              rowCov[px - x0] += 1 / SUB;
            }
            if (ib >= x0 && ib < x1) rowCov[ib - x0] += (b - ib) / SUB;
          }
        }
      }
      for (let px = x0; px < x1; px++) {
        const cov = rowCov[px - x0];
        if (cov > 0) this.blendPixel(px, py, col, cov * alpha);
      }
    }
  }

  drawDiagonalHatch(x: number, y: number, w: number, h: number, spacing: number, col: RGB, alpha = 0.14): void {
    this.pushClip(x, y, w, h);
    for (let d = -h; d < w + h; d += spacing) {
      this.drawLine(x + d, y + h, x + d + h * 0.72, y, col, 0.85, alpha);
    }
    this.popClip();
  }
}

// ============================================================================
// PART 3 — CLEAN-ROOM ANALYTICAL FILLED-CONTOUR TYPOGRAPHY ENGINE
// Three true editorial faces:
//   - 'serif' : Broadsheet heavy display serif (nameplate, date, hero headline)
//   - 'bold'  : Wide open mixed-case editorial bold sans (headlines, leads, stats)
//   - 'body'  : Calmer, uncondensed humanist editorial sans (summaries, digest, footer)
// Every arch uses explicit half-ellipse vertical bounds (yMin/yMax) so upward
// arches on h/m/n/r/& can NEVER invert into Cyrillic shapes.
// ============================================================================

type FontFace = 'serif' | 'bold' | 'body';

type GlyphPrim =
  | { kind: 'rect'; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'quad'; pts: readonly [Pt, Pt, Pt, Pt] }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number; yMin?: number; yMax?: number; xMin?: number; xMax?: number };

interface GlyphModel {
  adv: number;
  add: GlyphPrim[];
  cut: GlyphPrim[];
  postAdd: GlyphPrim[];
}

interface FaceMetrics {
  stem: number;
  bar: number;
  serif: number;
  xTop: number;
  capTop: number;
  base: number;
  desc: number;
  widthScale: number;
}

const FACE_METRICS: Record<FontFace, FaceMetrics> = {
  serif: { stem: 0.148, bar: 0.068, serif: 0.056, xTop: 0.27, capTop: 0.05, base: 0.78, desc: 0.96, widthScale: 1.02 },
  bold:  { stem: 0.140, bar: 0.106, serif: 0.000, xTop: 0.25, capTop: 0.05, base: 0.78, desc: 0.96, widthScale: 1.00 },
  body:  { stem: 0.090, bar: 0.076, serif: 0.000, xTop: 0.25, capTop: 0.05, base: 0.78, desc: 0.96, widthScale: 0.98 },
};

function rect(x0: number, y0: number, x1: number, y1: number): GlyphPrim {
  return { kind: 'rect', x0, y0, x1, y1 };
}

function quad(p0: Pt, p1: Pt, p2: Pt, p3: Pt): GlyphPrim {
  return { kind: 'quad', pts: [p0, p1, p2, p3] };
}

function ell(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  bounds?: { yMin?: number; yMax?: number; xMin?: number; xMax?: number },
): GlyphPrim {
  return { kind: 'ellipse', cx, cy, rx, ry, ...bounds };
}

function diagBar(x0: number, y0: number, x1: number, y1: number, w: number): GlyphPrim {
  const half = w * 0.5;
  return quad([x0 - half, y0], [x0 + half, y0], [x1 + half, y1], [x1 - half, y1]);
}

function diagPerp(x0: number, y0: number, x1: number, y1: number, t: number): GlyphPrim {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * (t * 0.5);
  const ny = (dx / len) * (t * 0.5);
  return quad(
    [x0 + nx, y0 + ny],
    [x0 - nx, y0 - ny],
    [x1 - nx, y1 - ny],
    [x1 + nx, y1 + ny],
  );
}

// Helper for crisp foot/head serifs on vertical stems
function addSerifFoot(add: GlyphPrim[], cx: number, baseY: number, m: FaceMetrics, mult = 1): void {
  if (m.serif <= 0) return;
  const halfW = m.stem * 0.5 + m.serif * mult;
  add.push(rect(cx - halfW, baseY - m.bar * 0.85, cx + halfW, baseY));
}

function addSerifHead(add: GlyphPrim[], cx: number, topY: number, m: FaceMetrics, leftOnly = false, mult = 1): void {
  if (m.serif <= 0) return;
  const leftW = m.stem * 0.5 + m.serif * mult;
  const rightW = leftOnly ? m.stem * 0.5 : m.stem * 0.5 + m.serif * mult;
  add.push(rect(cx - leftW, topY, cx + rightW, topY + m.bar * 0.85));
}

// Helper: clean closed ring/bowl (outer ellipse minus inner ellipse)
function addRing(
  add: GlyphPrim[],
  cut: GlyphPrim[],
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  sx: number,
  sy: number,
  bounds?: { yMin?: number; yMax?: number; xMin?: number; xMax?: number },
): void {
  add.push(ell(cx, cy, rx, ry, bounds));
  if (rx - sx > 0.01 && ry - sy > 0.01) {
    cut.push(ell(cx, cy, rx - sx, ry - sy, bounds));
  }
}

const GLYPH_CACHE = new Map<string, GlyphModel>();
let UNSUPPORTED_CHARS = 0;
let CLIPPED_BOXES = 0;

function normalizeChar(ch: string): string {
  if (ch === '’' || ch === '‘') return "'";
  if (ch === '“' || ch === '”') return '"';
  if (ch === '–' || ch === '—') return '—';
  if (ch === '·') return '•';
  if (ch === '≈') return '~';
  return ch;
}

function buildGlyph(rawCh: string, face: FontFace): GlyphModel {
  const ch = normalizeChar(rawCh);
  const key = `${face}:${ch}`;
  const cached = GLYPH_CACHE.get(key);
  if (cached) return cached;

  const m = FACE_METRICS[face];
  const s = m.stem;
  const b = m.bar;
  const ct = m.capTop;
  const xt = m.xTop;
  const bs = m.base;
  const ds = m.desc;
  const chH = bs - ct;
  const xH = bs - xt;
  const midC = ct + chH * 0.48;
  const add: GlyphPrim[] = [];
  const cut: GlyphPrim[] = [];
  const postAdd: GlyphPrim[] = [];
  let adv = 0.58;

  switch (ch) {
    case ' ':
      adv = face === 'body' ? 0.27 : 0.28;
      break;

    // ---------------------- UPPERCASE A-Z ----------------------
    case 'A': {
      adv = 0.72;
      const lx = 0.05;
      const rx = adv - 0.05;
      const mx = adv * 0.5;
      add.push(diagBar(mx - s * 0.14, ct, lx + s * 0.48, bs, s * 0.92));
      add.push(diagBar(mx + s * 0.14, ct, rx - s * 0.48, bs, s * 0.96));
      add.push(rect(lx + 0.12, ct + chH * 0.62, rx - 0.12, ct + chH * 0.62 + b));
      addSerifFoot(add, lx + s * 0.48, bs, m);
      addSerifFoot(add, rx - s * 0.48, bs, m);
      break;
    }
    case 'B': {
      adv = 0.68;
      const lx = 0.07;
      add.push(rect(lx, ct, lx + s, bs));
      addSerifHead(add, lx + s * 0.5, ct, m, true);
      addSerifFoot(add, lx + s * 0.5, bs, m);
      const midY = ct + chH * 0.48;
      const topR = (midY - ct) * 0.52;
      const botR = (bs - midY) * 0.52;
      add.push(rect(lx + s * 0.5, ct, 0.40, ct + b));
      add.push(rect(lx + s * 0.5, midY - b * 0.5, 0.42, midY + b * 0.5));
      add.push(rect(lx + s * 0.5, bs - b, 0.42, bs));
      addRing(add, cut, 0.39, ct + topR, 0.21, topR, s * 0.92, b, { xMin: 0.37 });
      addRing(add, cut, 0.41, bs - botR, 0.22, botR, s * 0.94, b, { xMin: 0.39 });
      postAdd.push(rect(lx, ct, lx + s, bs));
      postAdd.push(rect(lx + s * 0.5, midY - b * 0.5, 0.42, midY + b * 0.5));
      break;
    }
    case 'C': {
      adv = 0.68;
      const cx = adv * 0.52;
      const cy = (ct + bs) * 0.5;
      addRing(add, cut, cx, cy, 0.31, chH * 0.51, s, b * 1.08);
      cut.push(rect(cx + 0.12, cy - chH * 0.22, adv + 0.05, cy + chH * 0.22));
      break;
    }
    case 'D': {
      adv = 0.72;
      const lx = 0.07;
      const cy = (ct + bs) * 0.5;
      add.push(rect(lx, ct, lx + s, bs));
      add.push(rect(lx, ct, 0.36, ct + b));
      add.push(rect(lx, bs - b, 0.36, bs));
      addRing(add, cut, 0.35, cy, 0.31, chH * 0.5, s, b * 1.05, { xMin: 0.33 });
      postAdd.push(rect(lx, ct, lx + s, bs));
      addSerifHead(add, lx + s * 0.5, ct, m, true);
      addSerifFoot(add, lx + s * 0.5, bs, m);
      break;
    }
    case 'E': {
      adv = 0.62;
      const lx = 0.07;
      add.push(rect(lx, ct, lx + s, bs));
      add.push(rect(lx, ct, adv - 0.05, ct + b));
      add.push(rect(lx, midC - b * 0.48, adv - 0.11, midC + b * 0.52));
      add.push(rect(lx, bs - b, adv - 0.04, bs));
      addSerifHead(add, lx + s * 0.5, ct, m, true);
      addSerifFoot(add, lx + s * 0.5, bs, m);
      break;
    }
    case 'F': {
      adv = 0.58;
      const lx = 0.07;
      add.push(rect(lx, ct, lx + s, bs));
      add.push(rect(lx, ct, adv - 0.04, ct + b));
      add.push(rect(lx, midC - b * 0.45, adv - 0.10, midC + b * 0.55));
      addSerifHead(add, lx + s * 0.5, ct, m, true);
      addSerifFoot(add, lx + s * 0.5, bs, m);
      break;
    }
    case 'G': {
      adv = 0.72;
      const cx = adv * 0.50;
      const cy = (ct + bs) * 0.5;
      addRing(add, cut, cx, cy, 0.31, chH * 0.51, s, b * 1.08);
      cut.push(rect(cx + 0.10, cy - chH * 0.25, adv + 0.05, cy + chH * 0.02));
      postAdd.push(rect(cx + 0.03, cy + 0.01, adv - 0.05, cy + 0.01 + b));
      postAdd.push(rect(adv - 0.05 - s * 0.92, cy + 0.01, adv - 0.05, bs));
      break;
    }
    case 'H': {
      adv = 0.72;
      const lx = 0.07;
      const rx = adv - 0.07 - s;
      add.push(rect(lx, ct, lx + s, bs));
      add.push(rect(rx, ct, rx + s, bs));
      add.push(rect(lx, midC - b * 0.5, rx + s, midC + b * 0.5));
      addSerifHead(add, lx + s * 0.5, ct, m);
      addSerifHead(add, rx + s * 0.5, ct, m);
      addSerifFoot(add, lx + s * 0.5, bs, m);
      addSerifFoot(add, rx + s * 0.5, bs, m);
      break;
    }
    case 'I': {
      adv = face === 'serif' ? 0.36 : 0.30;
      const mx = adv * 0.5;
      add.push(rect(mx - s * 0.5, ct, mx + s * 0.5, bs));
      if (m.serif > 0) {
        addSerifHead(add, mx, ct, m, false, 1.15);
        addSerifFoot(add, mx, bs, m, 1.15);
      }
      break;
    }
    case 'J': {
      adv = 0.52;
      const rx = adv - 0.08 - s;
      add.push(rect(rx, ct, rx + s, bs - 0.18));
      addRing(add, cut, rx + s - 0.19, bs - 0.19, 0.19, 0.19, s * 0.92, b * 1.05, { yMin: bs - 0.19 });
      addSerifHead(add, rx + s * 0.5, ct, m);
      break;
    }
    case 'K': {
      adv = 0.68;
      const lx = 0.07;
      add.push(rect(lx, ct, lx + s, bs));
      add.push(diagBar(adv - 0.07 - s * 0.45, ct, lx + s * 0.75, midC + 0.05, s * 0.88));
      add.push(diagBar(lx + s + 0.08, midC - 0.04, adv - 0.06 - s * 0.45, bs, s * 0.96));
      addSerifHead(add, lx + s * 0.5, ct, m);
      addSerifFoot(add, lx + s * 0.5, bs, m);
      addSerifFoot(add, adv - 0.06 - s * 0.45, bs, m);
      break;
    }
    case 'L': {
      adv = 0.58;
      const lx = 0.07;
      add.push(rect(lx, ct, lx + s, bs));
      add.push(rect(lx, bs - b, adv - 0.04, bs));
      addSerifHead(add, lx + s * 0.5, ct, m);
      addSerifFoot(add, lx + s * 0.5, bs, m);
      break;
    }
    case 'M': {
      adv = 0.86;
      const lx = 0.06;
      const rx = adv - 0.06 - s;
      const mx = adv * 0.5;
      add.push(rect(lx, ct, lx + s * 0.92, bs));
      add.push(rect(rx, ct, rx + s * 0.96, bs));
      add.push(diagBar(lx + s * 0.55, ct, mx, bs - 0.05, s * 0.86));
      add.push(diagBar(rx + s * 0.42, ct, mx, bs - 0.05, s * 0.82));
      addSerifHead(add, lx + s * 0.45, ct, m, true);
      addSerifFoot(add, lx + s * 0.45, bs, m);
      addSerifFoot(add, rx + s * 0.5, bs, m);
      break;
    }
    case 'N': {
      adv = 0.74;
      const lx = 0.07;
      const rx = adv - 0.07 - s;
      add.push(rect(lx, ct, lx + s * 0.92, bs));
      add.push(rect(rx, ct, rx + s * 0.92, bs));
      add.push(diagBar(lx + s * 0.52, ct, rx + s * 0.45, bs, s * 0.92));
      addSerifHead(add, lx + s * 0.45, ct, m, true);
      addSerifHead(add, rx + s * 0.45, ct, m);
      addSerifFoot(add, lx + s * 0.45, bs, m);
      break;
    }
    case 'O': {
      adv = 0.74;
      const cx = adv * 0.5;
      const cy = (ct + bs) * 0.5;
      addRing(add, cut, cx, cy, 0.32, chH * 0.51, s, b * 1.08);
      break;
    }
    case 'P': {
      adv = 0.64;
      const lx = 0.07;
      const bowlBot = ct + chH * 0.55;
      const r = (bowlBot - ct) * 0.5;
      add.push(rect(lx, ct, lx + s, bs));
      add.push(rect(lx, ct, 0.37, ct + b));
      add.push(rect(lx, bowlBot - b, 0.37, bowlBot));
      addRing(add, cut, 0.36, ct + r, 0.22, r, s * 0.94, b, { xMin: 0.34 });
      postAdd.push(rect(lx, ct, lx + s, bs));
      addSerifHead(add, lx + s * 0.5, ct, m, true);
      addSerifFoot(add, lx + s * 0.5, bs, m);
      break;
    }
    case 'Q': {
      adv = 0.74;
      const cx = adv * 0.5;
      const cy = (ct + bs) * 0.5;
      addRing(add, cut, cx, cy, 0.32, chH * 0.51, s, b * 1.08);
      postAdd.push(diagPerp(cx + 0.06, cy + 0.14, adv - 0.04, bs + 0.07, b * 1.05));
      break;
    }
    case 'R': {
      adv = 0.68;
      const lx = 0.07;
      const bowlBot = ct + chH * 0.53;
      const r = (bowlBot - ct) * 0.5;
      add.push(rect(lx, ct, lx + s, bs));
      add.push(rect(lx, ct, 0.38, ct + b));
      add.push(rect(lx, bowlBot - b, 0.38, bowlBot));
      addRing(add, cut, 0.37, ct + r, 0.22, r, s * 0.94, b, { xMin: 0.35 });
      postAdd.push(rect(lx, ct, lx + s, bs));
      postAdd.push(diagBar(0.36, bowlBot - b * 0.4, adv - 0.07 - s * 0.45, bs, s * 0.95));
      addSerifHead(add, lx + s * 0.5, ct, m, true);
      addSerifFoot(add, lx + s * 0.5, bs, m);
      addSerifFoot(add, adv - 0.07 - s * 0.45, bs, m);
      break;
    }
    case 'S': {
      adv = 0.64;
      const cx = adv * 0.5;
      const topR = chH * 0.275;
      const botR = chH * 0.295;
      const topCy = ct + topR;
      const botCy = bs - botR;
      const rTopX = 0.245;
      const rBotX = 0.265;
      // Top-left semicircle (smooth top crown down to spine) + upper-right hook
      addRing(add, cut, cx, topCy, rTopX, topR, s * 0.88, b * 1.02, { xMax: cx + 0.01 });
      addRing(add, cut, cx, topCy, rTopX, topR, s * 0.88, b * 1.02, { xMin: cx - 0.01, yMax: topCy + 0.01 });
      // Bottom-right semicircle (smooth spine down to base) + lower-left hook
      addRing(add, cut, cx, botCy, rBotX, botR, s * 0.92, b * 1.02, { xMin: cx - 0.01 });
      addRing(add, cut, cx, botCy, rBotX, botR, s * 0.92, b * 1.02, { xMax: cx + 0.01, yMin: botCy - 0.01 });
      // Crisp central spine connecting upper-left lobe smoothly into lower-right lobe
      postAdd.push(diagPerp(cx - 0.14, topCy + topR - b * 0.52, cx + 0.16, botCy - botR + b * 0.52, b * 1.15));
      break;
    }
    case 'T': {
      adv = 0.64;
      const mx = adv * 0.5;
      add.push(rect(0.03, ct, adv - 0.03, ct + b));
      add.push(rect(mx - s * 0.5, ct, mx + s * 0.5, bs));
      addSerifFoot(add, mx, bs, m, 1.15);
      break;
    }
    case 'U': {
      adv = 0.72;
      const lx = 0.07;
      const rx = adv - 0.07 - s;
      const cx = adv * 0.5;
      const r = (rx + s - lx) * 0.5;
      const cy = bs - r * 0.86;
      add.push(rect(lx, ct, lx + s, cy + 0.01));
      add.push(rect(rx, ct, rx + s, cy + 0.01));
      addRing(add, cut, cx, cy, r, r * 0.86, s, b * 1.05, { yMin: cy });
      addSerifHead(add, lx + s * 0.5, ct, m);
      addSerifHead(add, rx + s * 0.5, ct, m);
      break;
    }
    case 'V': {
      adv = 0.68;
      const mx = adv * 0.5;
      add.push(diagBar(0.06 + s * 0.48, ct, mx - s * 0.12, bs, s * 0.94));
      add.push(diagBar(adv - 0.06 - s * 0.48, ct, mx + s * 0.12, bs, s * 0.90));
      addSerifHead(add, 0.06 + s * 0.48, ct, m);
      addSerifHead(add, adv - 0.06 - s * 0.48, ct, m);
      break;
    }
    case 'W': {
      adv = 0.94;
      const p1 = 0.06 + s * 0.45;
      const p2 = 0.28;
      const p3 = adv * 0.5;
      const p4 = adv - 0.28;
      const p5 = adv - 0.06 - s * 0.45;
      add.push(diagBar(p1, ct, p2, bs, s * 0.88));
      add.push(diagBar(p3, ct + 0.04, p2, bs, s * 0.82));
      add.push(diagBar(p3, ct + 0.04, p4, bs, s * 0.86));
      add.push(diagBar(p5, ct, p4, bs, s * 0.84));
      addSerifHead(add, p1, ct, m);
      addSerifHead(add, p5, ct, m);
      break;
    }
    case 'X': {
      adv = 0.68;
      add.push(diagBar(0.07 + s * 0.45, ct, adv - 0.07 - s * 0.45, bs, s * 0.94));
      add.push(diagBar(adv - 0.07 - s * 0.45, ct, 0.07 + s * 0.45, bs, s * 0.90));
      break;
    }
    case 'Y': {
      adv = 0.66;
      const mx = adv * 0.5;
      const joinY = ct + chH * 0.52;
      add.push(diagBar(0.06 + s * 0.45, ct, mx, joinY, s * 0.92));
      add.push(diagBar(adv - 0.06 - s * 0.45, ct, mx, joinY, s * 0.88));
      add.push(rect(mx - s * 0.5, joinY - 0.03, mx + s * 0.5, bs));
      addSerifFoot(add, mx, bs, m);
      break;
    }
    case 'Z': {
      adv = 0.64;
      add.push(rect(0.05, ct, adv - 0.05, ct + b));
      add.push(rect(0.05, bs - b, adv - 0.05, bs));
      add.push(diagBar(adv - 0.08 - s * 0.42, ct + b * 0.4, 0.08 + s * 0.42, bs - b * 0.4, s * 0.96));
      break;
    }

    // ---------------------- LOWERCASE a-z (OPEN HUMANIST PROPORTIONS) ----------------------
    case 'a': {
      adv = 0.56;
      const rx = adv - 0.06 - s * 0.90;
      const archCy = xt + 0.17;
      // Top right-sweeping upward arch
      addRing(add, cut, adv * 0.47, archCy, 0.22, 0.17, s * 0.86, b * 0.95, { yMax: archCy });
      cut.push(rect(0, xt + 0.10, 0.11, archCy + 0.02));
      // Right vertical stem
      postAdd.push(rect(rx, archCy - 0.02, rx + s * 0.90, bs));
      // Lower left closed bowl
      const bCy = xt + xH * 0.72;
      const bRy = xH * 0.29;
      addRing(add, cut, 0.25, bCy, 0.20, bRy, s * 0.84, b * 0.92);
      postAdd.push(rect(rx, archCy - 0.02, rx + s * 0.90, bs));
      postAdd.push(rect(0.24, bCy - bRy, rx + s * 0.5, bCy - bRy + b * 0.88));
      break;
    }
    case 'b': {
      adv = 0.58;
      const lx = 0.06;
      const cy = (xt + bs) * 0.5;
      addRing(add, cut, 0.31, cy, 0.22, xH * 0.51, s * 0.90, b * 0.96);
      postAdd.push(rect(lx, ct, lx + s * 0.92, bs));
      addSerifHead(add, lx + s * 0.46, ct, m, true, 0.8);
      break;
    }
    case 'c': {
      adv = 0.52;
      const cx = adv * 0.53;
      const cy = (xt + bs) * 0.5;
      addRing(add, cut, cx, cy, 0.23, xH * 0.51, s * 0.90, b * 0.98);
      cut.push(rect(cx + 0.06, cy - xH * 0.21, adv + 0.05, cy + xH * 0.21));
      break;
    }
    case 'd': {
      adv = 0.58;
      const rx = adv - 0.06 - s * 0.92;
      const cy = (xt + bs) * 0.5;
      addRing(add, cut, 0.27, cy, 0.22, xH * 0.51, s * 0.90, b * 0.96);
      postAdd.push(rect(rx, ct, rx + s * 0.92, bs));
      addSerifHead(add, rx + s * 0.46, ct, m, true, 0.8);
      break;
    }
    case 'e': {
      adv = 0.55;
      const cx = adv * 0.50;
      const cy = (xt + bs) * 0.5;
      addRing(add, cut, cx, cy, 0.235, xH * 0.51, s * 0.88, b * 0.95);
      cut.push(rect(cx + 0.03, cy + 0.02, adv + 0.05, cy + xH * 0.22));
      postAdd.push(rect(cx - 0.20, cy - b * 0.45, cx + 0.23, cy + b * 0.45));
      break;
    }
    case 'f': {
      adv = 0.38;
      const stemX = 0.12;
      const archCy = ct + 0.14;
      add.push(rect(stemX, archCy - 0.01, stemX + s * 0.90, bs));
      // Upward-right top hook
      addRing(add, cut, stemX + 0.15, archCy, 0.15, 0.14, s * 0.88, b * 0.95, { yMax: archCy });
      cut.push(rect(stemX + 0.18, ct + 0.09, adv + 0.05, archCy + 0.02));
      postAdd.push(rect(0.03, xt + 0.01, adv - 0.03, xt + 0.01 + b * 0.95));
      addSerifFoot(add, stemX + s * 0.45, bs, m, 0.85);
      break;
    }
    case 'g': {
      adv = 0.58;
      const rx = adv - 0.06 - s * 0.90;
      const cy = (xt + bs) * 0.5;
      addRing(add, cut, 0.27, cy, 0.215, xH * 0.50, s * 0.88, b * 0.95);
      postAdd.push(rect(rx, xt, rx + s * 0.90, ds - 0.12));
      // Lower descender hook sweeps DOWNWARD (yMin: ds - 0.15)
      addRing(add, cut, rx + s * 0.90 - 0.21, ds - 0.14, 0.21, 0.14, s * 0.86, b * 0.95, { yMin: ds - 0.14 });
      cut.push(rect(0.0, ds - 0.16, 0.11, ds - 0.06));
      break;
    }
    case 'h': {
      adv = 0.58;
      const lx = 0.07;
      const rx = adv - 0.07 - s * 0.90;
      const archCy = xt + 0.19;
      add.push(rect(lx, ct, lx + s * 0.92, bs));
      add.push(rect(rx, archCy - 0.01, rx + s * 0.90, bs));
      // STRICT UPWARD ARCH (yMax: archCy -> fills ONLY top half!)
      addRing(add, cut, (lx + rx + s * 0.90) * 0.5, archCy, (rx + s * 0.90 - lx) * 0.5, 0.19, s * 0.88, b * 0.98, { yMax: archCy });
      postAdd.push(rect(lx, ct, lx + s * 0.92, bs));
      postAdd.push(rect(rx, archCy - 0.01, rx + s * 0.90, bs));
      addSerifFoot(add, lx + s * 0.46, bs, m, 0.8);
      addSerifFoot(add, rx + s * 0.45, bs, m, 0.8);
      break;
    }
    case 'i': {
      adv = 0.28;
      const mx = adv * 0.5;
      add.push(rect(mx - s * 0.46, xt, mx + s * 0.46, bs));
      add.push(ell(mx, ct + 0.075, s * 0.54, s * 0.52));
      addSerifFoot(add, mx, bs, m, 0.85);
      break;
    }
    case 'j': {
      adv = 0.30;
      const mx = adv * 0.56;
      add.push(rect(mx - s * 0.46, xt, mx + s * 0.46, ds - 0.12));
      add.push(ell(mx, ct + 0.075, s * 0.54, s * 0.52));
      // Downward descender hook
      addRing(add, cut, mx + s * 0.46 - 0.14, ds - 0.13, 0.14, 0.13, s * 0.86, b * 0.94, { yMin: ds - 0.13 });
      break;
    }
    case 'k': {
      adv = 0.54;
      const lx = 0.07;
      add.push(rect(lx, ct, lx + s * 0.92, bs));
      add.push(diagBar(adv - 0.06 - s * 0.42, xt, lx + s * 0.82, xt + xH * 0.54, s * 0.82));
      add.push(diagBar(lx + s + 0.05, xt + xH * 0.42, adv - 0.05 - s * 0.42, bs, s * 0.90));
      break;
    }
    case 'l': {
      adv = 0.28;
      const mx = adv * 0.5;
      add.push(rect(mx - s * 0.46, ct, mx + s * 0.46, bs));
      addSerifFoot(add, mx, bs, m, 0.85);
      break;
    }
    case 'm': {
      adv = 0.86;
      const x1 = 0.06;
      const x2 = adv * 0.5 - s * 0.44;
      const x3 = adv - 0.06 - s * 0.88;
      const archCy = xt + 0.18;
      add.push(rect(x1, xt, x1 + s * 0.88, bs));
      add.push(rect(x2, archCy - 0.01, x2 + s * 0.88, bs));
      add.push(rect(x3, archCy - 0.01, x3 + s * 0.88, bs));
      // Two STRICT UPWARD ARCHES (yMax: archCy)
      addRing(add, cut, (x1 + x2 + s * 0.88) * 0.5, archCy, (x2 + s * 0.88 - x1) * 0.5, 0.18, s * 0.84, b * 0.95, { yMax: archCy });
      addRing(add, cut, (x2 + x3 + s * 0.88) * 0.5, archCy, (x3 + s * 0.88 - x2) * 0.5, 0.18, s * 0.84, b * 0.95, { yMax: archCy });
      postAdd.push(rect(x1, xt, x1 + s * 0.88, bs));
      postAdd.push(rect(x2, archCy - 0.01, x2 + s * 0.88, bs));
      postAdd.push(rect(x3, archCy - 0.01, x3 + s * 0.88, bs));
      break;
    }
    case 'n': {
      adv = 0.58;
      const lx = 0.07;
      const rx = adv - 0.07 - s * 0.90;
      const archCy = xt + 0.19;
      add.push(rect(lx, xt, lx + s * 0.90, bs));
      add.push(rect(rx, archCy - 0.01, rx + s * 0.90, bs));
      // STRICT UPWARD ARCH (yMax: archCy)
      addRing(add, cut, (lx + rx + s * 0.90) * 0.5, archCy, (rx + s * 0.90 - lx) * 0.5, 0.19, s * 0.88, b * 0.98, { yMax: archCy });
      postAdd.push(rect(lx, xt, lx + s * 0.90, bs));
      postAdd.push(rect(rx, archCy - 0.01, rx + s * 0.90, bs));
      addSerifFoot(add, lx + s * 0.45, bs, m, 0.8);
      addSerifFoot(add, rx + s * 0.45, bs, m, 0.8);
      break;
    }
    case 'o': {
      adv = 0.58;
      const cx = adv * 0.5;
      const cy = (xt + bs) * 0.5;
      addRing(add, cut, cx, cy, 0.24, xH * 0.51, s * 0.90, b * 0.98);
      break;
    }
    case 'p': {
      adv = 0.58;
      const lx = 0.06;
      const cy = (xt + bs) * 0.5;
      addRing(add, cut, 0.31, cy, 0.22, xH * 0.51, s * 0.90, b * 0.96);
      postAdd.push(rect(lx, xt, lx + s * 0.92, ds));
      break;
    }
    case 'q': {
      adv = 0.58;
      const rx = adv - 0.06 - s * 0.92;
      const cy = (xt + bs) * 0.5;
      addRing(add, cut, 0.27, cy, 0.22, xH * 0.51, s * 0.90, b * 0.96);
      postAdd.push(rect(rx, xt, rx + s * 0.92, ds));
      break;
    }
    case 'r': {
      adv = 0.39;
      const lx = 0.07;
      const archCy = xt + 0.18;
      add.push(rect(lx, xt, lx + s * 0.90, bs));
      // STRICT UPWARD SHOULDER ARCH (yMax: archCy, trimmed cleanly on right)
      addRing(add, cut, lx + 0.17, archCy, 0.17, 0.18, s * 0.88, b * 0.98, { yMax: archCy });
      cut.push(rect(lx + 0.26, xt + 0.08, adv + 0.05, archCy + 0.03));
      postAdd.push(rect(lx, xt, lx + s * 0.90, bs));
      addSerifFoot(add, lx + s * 0.45, bs, m, 0.85);
      break;
    }
    case 's': {
      adv = 0.50;
      const cx = adv * 0.5;
      const topR = xH * 0.285;
      const botR = xH * 0.295;
      const topCy = xt + topR;
      const botCy = bs - botR;
      const rTopX = 0.19;
      const rBotX = 0.205;
      addRing(add, cut, cx, topCy, rTopX, topR, s * 0.82, b * 0.96, { xMax: cx + 0.01 });
      addRing(add, cut, cx, topCy, rTopX, topR, s * 0.82, b * 0.96, { xMin: cx - 0.01, yMax: topCy + 0.01 });
      addRing(add, cut, cx, botCy, rBotX, botR, s * 0.86, b * 0.96, { xMin: cx - 0.01 });
      addRing(add, cut, cx, botCy, rBotX, botR, s * 0.86, b * 0.96, { xMax: cx + 0.01, yMin: botCy - 0.01 });
      postAdd.push(diagPerp(cx - 0.10, topCy + topR - b * 0.48, cx + 0.12, botCy - botR + b * 0.48, b * 1.08));
      break;
    }
    case 't': {
      adv = 0.39;
      const stemX = 0.13;
      add.push(rect(stemX, ct + 0.08, stemX + s * 0.88, bs - 0.12));
      // Downward bottom right curl
      addRing(add, cut, stemX + 0.13, bs - 0.12, 0.13, 0.12, s * 0.86, b * 0.95, { yMin: bs - 0.12 });
      cut.push(rect(stemX + 0.18, bs - 0.14, adv + 0.05, bs - 0.04));
      postAdd.push(rect(0.04, xt + 0.01, adv - 0.04, xt + 0.01 + b * 0.95));
      break;
    }
    case 'u': {
      adv = 0.58;
      const lx = 0.07;
      const rx = adv - 0.07 - s * 0.90;
      const bowlCy = bs - 0.19;
      add.push(rect(lx, xt, lx + s * 0.90, bowlCy + 0.01));
      add.push(rect(rx, xt, rx + s * 0.90, bs));
      // STRICT DOWNWARD BOWL (yMin: bowlCy)
      addRing(add, cut, (lx + rx + s * 0.90) * 0.5, bowlCy, (rx + s * 0.90 - lx) * 0.5, 0.19, s * 0.88, b * 0.98, { yMin: bowlCy });
      postAdd.push(rect(rx, xt, rx + s * 0.90, bs));
      break;
    }
    case 'v': {
      adv = 0.54;
      const mx = adv * 0.5;
      add.push(diagBar(0.05 + s * 0.42, xt, mx - s * 0.10, bs, s * 0.88));
      add.push(diagBar(adv - 0.05 - s * 0.42, xt, mx + s * 0.10, bs, s * 0.84));
      break;
    }
    case 'w': {
      adv = 0.78;
      const p1 = 0.05 + s * 0.42;
      const p2 = 0.23;
      const p3 = adv * 0.5;
      const p4 = adv - 0.23;
      const p5 = adv - 0.05 - s * 0.42;
      add.push(diagBar(p1, xt, p2, bs, s * 0.82));
      add.push(diagBar(p3, xt + 0.03, p2, bs, s * 0.78));
      add.push(diagBar(p3, xt + 0.03, p4, bs, s * 0.82));
      add.push(diagBar(p5, xt, p4, bs, s * 0.80));
      break;
    }
    case 'x': {
      adv = 0.54;
      add.push(diagBar(0.06 + s * 0.42, xt, adv - 0.06 - s * 0.42, bs, s * 0.88));
      add.push(diagBar(adv - 0.06 - s * 0.42, xt, 0.06 + s * 0.42, bs, s * 0.84));
      break;
    }
    case 'y': {
      adv = 0.54;
      const mx = adv * 0.5;
      add.push(diagBar(0.05 + s * 0.42, xt, mx - s * 0.08, bs, s * 0.86));
      add.push(diagBar(adv - 0.05 - s * 0.42, xt, 0.16, ds, s * 0.86));
      break;
    }
    case 'z': {
      adv = 0.50;
      add.push(rect(0.05, xt, adv - 0.05, xt + b * 0.96));
      add.push(rect(0.05, bs - b * 0.96, adv - 0.05, bs));
      add.push(diagBar(adv - 0.07 - s * 0.40, xt + b * 0.35, 0.07 + s * 0.40, bs - b * 0.35, s * 0.90));
      break;
    }

    // ---------------------- DIGITS 0-9 ----------------------
    case '0': {
      adv = 0.60;
      const cx = adv * 0.5;
      const cy = (ct + bs) * 0.5;
      addRing(add, cut, cx, cy, 0.25, chH * 0.51, s * 0.92, b * 1.02);
      break;
    }
    case '1': {
      adv = 0.54;
      const mx = adv * 0.54;
      add.push(rect(mx - s * 0.48, ct, mx + s * 0.48, bs));
      add.push(diagPerp(mx - 0.02, ct + 0.03, 0.10, ct + 0.17, b * 0.95));
      add.push(rect(0.10, bs - b, adv - 0.08, bs));
      break;
    }
    case '2': {
      adv = 0.58;
      const topR = chH * 0.27;
      const topCy = ct + topR;
      addRing(add, cut, adv * 0.5, topCy, 0.23, topR, s * 0.90, b * 1.02, { yMax: topCy + 0.04 });
      cut.push(rect(0, topCy + 0.01, adv * 0.45, topCy + topR + 0.04));
      postAdd.push(diagBar(adv - 0.07 - s * 0.42, topCy + 0.02, 0.08 + s * 0.45, bs - b * 0.5, s * 0.94));
      postAdd.push(rect(0.06, bs - b, adv - 0.06, bs));
      break;
    }
    case '3': {
      adv = 0.58;
      const cx = adv * 0.48;
      const topR = chH * 0.26;
      const botR = chH * 0.28;
      addRing(add, cut, cx, ct + topR, 0.23, topR, s * 0.90, b * 1.0);
      addRing(add, cut, cx, bs - botR, 0.24, botR, s * 0.92, b * 1.0);
      cut.push(rect(-0.04, ct + 0.13, cx - 0.03, bs - 0.13));
      postAdd.push(rect(cx - 0.04, midC - b * 0.48, cx + 0.16, midC + b * 0.48));
      break;
    }
    case '4': {
      adv = 0.62;
      const rx = adv - 0.14 - s * 0.45;
      const barY = ct + chH * 0.64;
      add.push(rect(rx - s * 0.48, ct, rx + s * 0.48, bs));
      add.push(diagBar(rx - s * 0.20, ct + 0.01, 0.06 + s * 0.45, barY, s * 0.90));
      add.push(rect(0.05, barY - b * 0.45, adv - 0.04, barY + b * 0.55));
      break;
    }
    case '5': {
      adv = 0.58;
      const botR = chH * 0.305;
      const botCy = bs - botR;
      add.push(rect(0.09, ct, adv - 0.07, ct + b));
      add.push(rect(0.09, ct, 0.09 + s * 0.92, botCy - botR + b * 1.15));
      addRing(add, cut, adv * 0.50, botCy, 0.24, botR, s * 0.92, b * 1.02, { xMin: adv * 0.44 });
      addRing(add, cut, adv * 0.50, botCy, 0.24, botR, s * 0.92, b * 1.02, { xMax: adv * 0.48, yMin: botCy + 0.02 });
      postAdd.push(rect(0.09, botCy - botR, adv * 0.52, botCy - botR + b));
      break;
    }
    case '6': {
      adv = 0.60;
      const cx = adv * 0.50;
      const midY = (ct + bs) * 0.5;
      const botR = chH * 0.295;
      const botCy = bs - botR;
      const bowlTop = botCy - botR;
      const sw = s * 0.90;
      // Upper left spine (stops cleanly at bowl top so its inner cut never slices the bowl roof) + crown hook
      addRing(add, cut, cx, midY, 0.245, chH * 0.50, sw, b * 1.02, { xMax: cx + 0.02, yMax: bowlTop + 0.005 });
      addRing(add, cut, cx, midY, 0.245, chH * 0.50, sw, b * 1.02, { xMin: cx - 0.02, yMax: ct + chH * 0.24 });
      // Smooth left stem linking upper spine seamlessly into the bottom bowl outer wall
      const dyTop = (bowlTop - midY) / (chH * 0.50);
      const xOuterTop = cx - 0.245 * Math.sqrt(Math.max(0, 1 - dyTop * dyTop));
      add.push(quad([xOuterTop, bowlTop - 0.006], [xOuterTop + sw, bowlTop - 0.006], [cx - 0.245 + sw, botCy + 0.006], [cx - 0.245, botCy + 0.006]));
      // Crisp hollow bottom counter bowl (outer in add, inner in cut, roof completely uncut)
      addRing(add, cut, cx, botCy, 0.245, botR, sw, b * 1.02);
      break;
    }
    case '7': {
      adv = 0.56;
      add.push(rect(0.05, ct, adv - 0.05, ct + b));
      add.push(diagBar(adv - 0.07 - s * 0.42, ct + b * 0.4, 0.16, bs, s * 0.95));
      break;
    }
    case '8': {
      adv = 0.60;
      const cx = adv * 0.50;
      const topR = chH * 0.255;
      const botR = chH * 0.285;
      addRing(add, cut, cx, ct + topR, 0.215, topR, s * 0.88, b * 0.98);
      addRing(add, cut, cx, bs - botR, 0.24, botR, s * 0.90, b * 0.98);
      break;
    }
    case '9': {
      adv = 0.60;
      const cx = adv * 0.50;
      const midY = (ct + bs) * 0.5;
      const topR = chH * 0.295;
      const topCy = ct + topR;
      const bowlBot = topCy + topR;
      const sw = s * 0.90;
      // Lower right spine (starts cleanly at bowl bottom so its inner cut never slices the bowl floor) + lower hook
      addRing(add, cut, cx, midY, 0.245, chH * 0.50, sw, b * 1.02, { xMin: cx - 0.02, yMin: bowlBot - 0.005 });
      addRing(add, cut, cx, midY, 0.245, chH * 0.50, sw, b * 1.02, { xMax: cx + 0.02, yMin: bs - chH * 0.24 });
      // Smooth right stem linking top bowl outer wall seamlessly into lower spine
      const dyBot = (bowlBot - midY) / (chH * 0.50);
      const xOuterBot = cx + 0.245 * Math.sqrt(Math.max(0, 1 - dyBot * dyBot));
      add.push(quad([cx + 0.245 - sw, topCy - 0.006], [cx + 0.245, topCy - 0.006], [xOuterBot, bowlBot + 0.006], [xOuterBot - sw, bowlBot + 0.006]));
      // Crisp hollow top counter bowl (outer in add, inner in cut, floor completely uncut)
      addRing(add, cut, cx, topCy, 0.245, topR, sw, b * 1.02);
      break;
    }

    // ---------------------- PUNCTUATION & SYMBOLS ----------------------
    case '.':
      adv = 0.24;
      add.push(ell(adv * 0.5, bs - b * 0.62, b * 0.68, b * 0.68));
      break;
    case ',':
      adv = 0.24;
      add.push(ell(adv * 0.52, bs - b * 0.58, b * 0.65, b * 0.65));
      add.push(diagPerp(adv * 0.55, bs - b * 0.4, adv * 0.34, bs + 0.14, b * 0.72));
      break;
    case ':':
      adv = 0.25;
      add.push(ell(adv * 0.5, xt + xH * 0.26, b * 0.65, b * 0.65));
      add.push(ell(adv * 0.5, bs - b * 0.62, b * 0.65, b * 0.65));
      break;
    case ';':
      adv = 0.25;
      add.push(ell(adv * 0.52, xt + xH * 0.26, b * 0.65, b * 0.65));
      add.push(ell(adv * 0.52, bs - b * 0.58, b * 0.65, b * 0.65));
      add.push(diagPerp(adv * 0.55, bs - b * 0.4, adv * 0.34, bs + 0.14, b * 0.72));
      break;
    case '!':
      adv = 0.26;
      add.push(rect(adv * 0.5 - s * 0.44, ct, adv * 0.5 + s * 0.44, bs - 0.20));
      add.push(ell(adv * 0.5, bs - b * 0.62, b * 0.66, b * 0.66));
      break;
    case '?': {
      adv = 0.52;
      const cx = adv * 0.48;
      const topR = chH * 0.24;
      addRing(add, cut, cx, ct + topR, 0.20, topR, s * 0.85, b * 0.98);
      cut.push(rect(-0.04, ct + topR, cx + 0.01, ct + topR * 2 + 0.05));
      postAdd.push(rect(cx - s * 0.42, ct + topR * 1.8, cx + s * 0.42, bs - 0.20));
      postAdd.push(ell(cx, bs - b * 0.62, b * 0.66, b * 0.66));
      break;
    }
    case "'":
      adv = 0.20;
      add.push(rect(adv * 0.5 - s * 0.38, ct, adv * 0.5 + s * 0.38, ct + 0.21));
      break;
    case '"':
      adv = 0.36;
      add.push(rect(0.06, ct, 0.06 + s * 0.68, ct + 0.21));
      add.push(rect(adv - 0.06 - s * 0.68, ct, adv - 0.06, ct + 0.21));
      break;
    case '-':
      adv = 0.34;
      add.push(rect(0.05, midC + 0.01, adv - 0.05, midC + 0.01 + b * 0.92));
      break;
    case '—':
      adv = 0.62;
      add.push(rect(0.04, midC + 0.01, adv - 0.04, midC + 0.01 + b * 0.88));
      break;
    case '•':
      adv = 0.32;
      add.push(ell(adv * 0.5, midC + 0.03, b * 0.88, b * 0.88));
      break;
    case '/':
      adv = 0.38;
      add.push(diagBar(adv - 0.08, ct, 0.08, bs + 0.04, s * 0.78));
      break;
    case '(':
      adv = 0.32;
      addRing(add, cut, 0.32, (ct + bs + 0.06) * 0.5, 0.25, chH * 0.58, s * 0.82, b * 0.95, { xMax: 0.26 });
      break;
    case ')':
      adv = 0.32;
      addRing(add, cut, 0.0, (ct + bs + 0.06) * 0.5, 0.25, chH * 0.58, s * 0.82, b * 0.95, { xMin: 0.06 });
      break;
    case '+': {
      adv = 0.54;
      const cx = adv * 0.5;
      const cy = midC + 0.03;
      add.push(rect(0.06, cy - b * 0.45, adv - 0.06, cy + b * 0.45));
      add.push(rect(cx - s * 0.44, cy - 0.21, cx + s * 0.44, cy + 0.21));
      break;
    }
    case '<': {
      adv = 0.52;
      const cy = midC + 0.03;
      add.push(diagPerp(adv - 0.08, cy - 0.19, 0.09, cy, b * 0.92));
      add.push(diagPerp(0.09, cy, adv - 0.08, cy + 0.19, b * 0.92));
      break;
    }
    case '>': {
      adv = 0.52;
      const cy = midC + 0.03;
      add.push(diagPerp(0.08, cy - 0.19, adv - 0.09, cy, b * 0.92));
      add.push(diagPerp(adv - 0.09, cy, 0.08, cy + 0.19, b * 0.92));
      break;
    }
    case '~': {
      adv = 0.56;
      const cy = midC + 0.03;
      addRing(add, cut, 0.175, cy + 0.015, 0.115, 0.095, b * 1.05, b * 1.05, { yMax: cy + 0.015 });
      addRing(add, cut, 0.385, cy - 0.015, 0.115, 0.095, b * 1.05, b * 1.05, { yMin: cy - 0.015 });
      break;
    }
    case '%': {
      adv = 0.78;
      addRing(add, cut, 0.19, ct + 0.16, 0.13, 0.13, s * 0.68, b * 0.78);
      addRing(add, cut, adv - 0.19, bs - 0.15, 0.13, 0.13, s * 0.68, b * 0.78);
      postAdd.push(diagBar(adv - 0.14, ct, 0.14, bs, s * 0.78));
      break;
    }
    case '$': {
      adv = 0.64;
      const cx = adv * 0.5;
      const sTop = ct + 0.05;
      const sBot = bs - 0.04;
      const sH = sBot - sTop;
      const topR = sH * 0.275;
      const botR = sH * 0.295;
      const topCy = sTop + topR;
      const botCy = sBot - botR;
      addRing(add, cut, cx, topCy, 0.23, topR, s * 0.84, b * 0.96, { xMax: cx + 0.01 });
      addRing(add, cut, cx, topCy, 0.23, topR, s * 0.84, b * 0.96, { xMin: cx - 0.01, yMax: topCy + 0.01 });
      addRing(add, cut, cx, botCy, 0.24, botR, s * 0.88, b * 0.96, { xMin: cx - 0.01 });
      addRing(add, cut, cx, botCy, 0.24, botR, s * 0.88, b * 0.96, { xMax: cx + 0.01, yMin: botCy - 0.01 });
      postAdd.push(diagPerp(cx - 0.12, topCy + topR - b * 0.45, cx + 0.13, botCy - botR + b * 0.45, b * 1.05));
      postAdd.push(rect(cx - s * 0.36, ct - 0.02, cx + s * 0.36, bs + 0.05));
      break;
    }
    case '&': {
      adv = 0.70;
      const topCy = ct + 0.17;
      const botCy = bs - 0.20;
      addRing(add, cut, 0.28, topCy, 0.15, 0.16, s * 0.78, b * 0.92);
      addRing(add, cut, 0.27, botCy, 0.21, 0.20, s * 0.84, b * 0.96);
      cut.push(rect(0.37, botCy - 0.14, adv + 0.04, botCy + 0.06));
      postAdd.push(diagBar(0.20, topCy + 0.11, adv - 0.10, bs, s * 0.86));
      postAdd.push(diagPerp(adv - 0.11, botCy - 0.09, 0.34, bs - 0.05, b * 0.92));
      break;
    }
    case '€': {
      adv = 0.64;
      const cx = adv * 0.55;
      const cy = (ct + bs) * 0.5;
      addRing(add, cut, cx, cy, 0.28, chH * 0.50, s * 0.90, b * 1.0);
      cut.push(rect(cx + 0.09, cy - chH * 0.22, adv + 0.05, cy + chH * 0.22));
      postAdd.push(rect(0.05, cy - 0.11, cx + 0.08, cy - 0.11 + b * 0.86));
      postAdd.push(rect(0.05, cy + 0.05, cx + 0.04, cy + 0.05 + b * 0.86));
      break;
    }
    default:
      UNSUPPORTED_CHARS++;
      adv = 0.52;
      add.push(rect(0.08, ct + 0.10, 0.44, bs - 0.10));
      cut.push(rect(0.15, ct + 0.17, 0.37, bs - 0.17));
      break;
  }

  const model: GlyphModel = { adv: adv * m.widthScale, add, cut, postAdd };
  GLYPH_CACHE.set(key, model);
  return model;
}

type Span = [number, number];

function primitiveSpansAtY(p: GlyphPrim, y: number): Span | null {
  if (p.kind === 'rect') {
    if (y >= p.y0 && y <= p.y1) return [p.x0, p.x1];
    return null;
  }
  if (p.kind === 'ellipse') {
    if (p.yMin !== undefined && y < p.yMin) return null;
    if (p.yMax !== undefined && y > p.yMax) return null;
    const ny = (y - p.cy) / p.ry;
    if (ny * ny >= 1) return null;
    const dx = p.rx * Math.sqrt(1 - ny * ny);
    let x0 = p.cx - dx;
    let x1 = p.cx + dx;
    if (p.xMin !== undefined) x0 = Math.max(x0, p.xMin);
    if (p.xMax !== undefined) x1 = Math.min(x1, p.xMax);
    return x1 > x0 ? [x0, x1] : null;
  }
  // Quad intersection with horizontal scanline y
  const pts = p.pts;
  let minX = Infinity;
  let maxX = -Infinity;
  let hits = 0;
  for (let i = 0; i < 4; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) & 3];
    if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
      const x = x0 + ((y - y0) * (x1 - x0)) / (y1 - y0);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      hits++;
    }
  }
  return hits >= 2 && maxX > minX ? [minX, maxX] : null;
}

function unionSpans(spans: Span[]): Span[] {
  if (spans.length <= 1) return spans;
  spans.sort((a, b) => a[0] - b[0]);
  const out: Span[] = [spans[0]];
  for (let i = 1; i < spans.length; i++) {
    const cur = spans[i];
    const prev = out[out.length - 1];
    if (cur[0] <= prev[1] + 1e-6) {
      if (cur[1] > prev[1]) prev[1] = cur[1];
    } else {
      out.push(cur);
    }
  }
  return out;
}

function subtractSpans(base: Span[], cuts: Span[]): Span[] {
  if (base.length === 0 || cuts.length === 0) return base;
  let res = base;
  for (const [c0, c1] of cuts) {
    const next: Span[] = [];
    for (const [b0, b1] of res) {
      if (c1 <= b0 || c0 >= b1) {
        next.push([b0, b1]);
      } else {
        if (c0 > b0) next.push([b0, c0]);
        if (c1 < b1) next.push([c1, b1]);
      }
    }
    res = next;
    if (res.length === 0) break;
  }
  return res;
}

function kernAdjust(a: string, b: string): number {
  const pair = a + b;
  if (pair === 'To' || pair === 'Ta' || pair === 'Tr' || pair === 'Ty' || pair === 'Va' || pair === 'Vo' || pair === 'Wa' || pair === 'We' || pair === 'Wo') return -0.055;
  if (pair === 'Av' || pair === 'Aw' || pair === 'Ay' || pair === 'LT' || pair === 'LV' || pair === 'LY' || pair === 'PA' || pair === 'TA' || pair === 'VA') return -0.05;
  if (pair === 'Fa' || pair === 'Fe' || pair === 'Fo' || pair === 'Pa' || pair === 'Pe' || pair === 'Po' || pair === 'Ve' || pair === 'Ya' || pair === 'Yo') return -0.035;
  if (pair === "y'" || pair === "'s" || pair === 'r.' || pair === 'r,' || pair === 'v.' || pair === 'w.' || pair === 'y.') return -0.04;
  return 0;
}

interface TextOpts {
  face: FontFace;
  size: number;
  sx?: number;
  tracking?: number;
  color: RGB;
  alpha?: number;
}

function measureText(text: string, face: FontFace, size: number, sx = 1.0, tracking = 0.035): number {
  let w = 0;
  let prev = '';
  for (let i = 0; i < text.length; i++) {
    const ch = normalizeChar(text[i]);
    const g = buildGlyph(ch, face);
    if (i > 0) w += (tracking + kernAdjust(prev, ch)) * size * sx;
    w += g.adv * size * sx;
    prev = ch;
  }
  return w;
}

function drawGlyph(
  surf: Surface,
  ch: string,
  ox: number,
  oy: number,
  face: FontFace,
  size: number,
  sx: number,
  col: RGB,
  alpha: number,
): void {
  const g = buildGlyph(ch, face);
  if (g.add.length === 0 && g.postAdd.length === 0) return;

  const scaleX = size * sx;
  const xMinPx = Math.max(surf.clip.x0, Math.floor(ox - 1));
  const xMaxPx = Math.min(surf.clip.x1, Math.ceil(ox + g.adv * scaleX + 2));
  const yMinPx = Math.max(surf.clip.y0, Math.floor(oy - size * 0.06));
  const yMaxPx = Math.min(surf.clip.y1, Math.ceil(oy + size * 1.04));
  if (xMinPx >= xMaxPx || yMinPx >= yMaxPx) return;

  const SUB = 4;
  const rowCov = new Float32Array(xMaxPx - xMinPx);

  for (let py = yMinPx; py < yMaxPx; py++) {
    rowCov.fill(0);
    for (let sub = 0; sub < SUB; sub++) {
      const ny = (py + (sub + 0.5) / SUB - oy) / size;
      if (ny < -0.06 || ny > 1.04) continue;
      const adds: Span[] = [];
      for (const p of g.add) {
        const sp = primitiveSpansAtY(p, ny);
        if (sp) adds.push(sp);
      }
      let merged = unionSpans(adds);
      if (g.cut.length > 0 && merged.length > 0) {
        const cuts: Span[] = [];
        for (const p of g.cut) {
          const sp = primitiveSpansAtY(p, ny);
          if (sp) cuts.push(sp);
        }
        if (cuts.length > 0) merged = subtractSpans(merged, unionSpans(cuts));
      }
      if (g.postAdd.length > 0) {
        for (const p of g.postAdd) {
          const sp = primitiveSpansAtY(p, ny);
          if (sp) merged.push(sp);
        }
        merged = unionSpans(merged);
      }
      for (const [u0, u1] of merged) {
        const ax = Math.max(xMinPx, ox + u0 * scaleX);
        const bx = Math.min(xMaxPx, ox + u1 * scaleX);
        if (bx <= ax) continue;
        const ia = Math.floor(ax);
        const ib = Math.floor(bx);
        if (ia === ib) {
          if (ia >= xMinPx && ia < xMaxPx) rowCov[ia - xMinPx] += (bx - ax) / SUB;
        } else {
          if (ia >= xMinPx && ia < xMaxPx) rowCov[ia - xMinPx] += (ia + 1 - ax) / SUB;
          for (let px = Math.max(xMinPx, ia + 1); px < Math.min(xMaxPx, ib); px++) {
            rowCov[px - xMinPx] += 1 / SUB;
          }
          if (ib >= xMinPx && ib < xMaxPx) rowCov[ib - xMinPx] += (bx - ib) / SUB;
        }
      }
    }
    for (let px = xMinPx; px < xMaxPx; px++) {
      const cov = rowCov[px - xMinPx];
      if (cov > 0) surf.blendPixel(px, py, col, cov * alpha);
    }
  }
}

function drawText(
  surf: Surface,
  text: string,
  x: number,
  y: number,
  opts: TextOpts,
  maxWidth?: number,
  align: 'left' | 'center' | 'right' = 'left',
): number {
  const baseSx = opts.sx ?? 1.0;
  const tracking = opts.tracking ?? (opts.face === 'body' ? 0.042 : 0.036);
  const alpha = opts.alpha ?? 1;
  let sx = baseSx;
  let w = measureText(text, opts.face, opts.size, sx, tracking);
  if (maxWidth !== undefined && w > maxWidth) {
    const ratio = maxWidth / w;
    if (ratio < 0.84) {
      CLIPPED_BOXES++;
    }
    sx = baseSx * ratio;
    w = measureText(text, opts.face, opts.size, sx, tracking);
  }
  let curX = align === 'center' ? x - w * 0.5 : align === 'right' ? x - w : x;
  let prev = '';
  for (let i = 0; i < text.length; i++) {
    const ch = normalizeChar(text[i]);
    const g = buildGlyph(ch, opts.face);
    if (i > 0) curX += (tracking + kernAdjust(prev, ch)) * opts.size * sx;
    drawGlyph(surf, ch, curX, y, opts.face, opts.size, sx, opts.color, alpha);
    curX += g.adv * opts.size * sx;
    prev = ch;
  }
  return w;
}

interface TextRun {
  text: string;
  face: FontFace;
  color: RGB;
  sx?: number;
  tracking?: number;
}

function measureRuns(runs: readonly TextRun[], size: number): number {
  let total = 0;
  for (const r of runs) {
    total += measureText(r.text, r.face, size, r.sx ?? 1.0, r.tracking ?? (r.face === 'body' ? 0.042 : 0.036));
  }
  return total;
}

function drawRuns(surf: Surface, runs: readonly TextRun[], x: number, y: number, size: number, maxWidth?: number): number {
  let scale = 1.0;
  let total = measureRuns(runs, size);
  if (maxWidth !== undefined && total > maxWidth) {
    scale = maxWidth / total;
    if (scale < 0.86) CLIPPED_BOXES++;
    total = maxWidth;
  }
  let curX = x;
  for (const r of runs) {
    const sx = (r.sx ?? 1.0) * scale;
    const tr = r.tracking ?? (r.face === 'body' ? 0.042 : 0.036);
    curX += drawText(surf, r.text, curX, y, { face: r.face, size, sx, tracking: tr, color: r.color });
  }
  return total;
}

function wrapTextLines(
  text: string,
  maxWidth: number,
  face: FontFace,
  size: number,
  sx = 1.0,
  tracking = 0.042,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (measureText(next, face, size, sx, tracking) <= maxWidth || !cur) {
      cur = next;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

// Wrap a crimson bold prefix + calm regular body across up to maxLines
function drawStatCallout(
  surf: Surface,
  prefix: string,
  body: string,
  x: number,
  y: number,
  maxWidth: number,
  size: number,
  pitch: number,
  maxLines = 2,
  sx = 0.96,
): number {
  const tracking = 0.042;
  const pText = `${prefix} `;
  const pW = measureText(pText, 'bold', size, sx, 0.038);
  const words = body.split(/\s+/).filter(Boolean);
  let line1Body = '';
  let idx = 0;
  while (idx < words.length) {
    const cand = line1Body ? `${line1Body} ${words[idx]}` : words[idx];
    if (pW + measureText(cand, 'body', size, sx, tracking) <= maxWidth) {
      line1Body = cand;
      idx++;
    } else {
      break;
    }
  }
  drawText(surf, pText, x, y, { face: 'bold', size, sx, tracking: 0.038, color: PAL.crimson });
  if (line1Body) {
    drawText(surf, line1Body, x + pW, y, { face: 'body', size, sx, tracking, color: PAL.inkSoft });
  }
  let linesUsed = 1;
  let rem = words.slice(idx).join(' ');
  while (rem && linesUsed < maxLines) {
    const ly = y + linesUsed * pitch;
    if (linesUsed === maxLines - 1) {
      drawText(surf, rem, x, ly, { face: 'body', size, sx, tracking, color: PAL.inkSoft }, maxWidth);
      linesUsed++;
      rem = '';
    } else {
      const wrapped = wrapTextLines(rem, maxWidth, 'body', size, sx, tracking);
      drawText(surf, wrapped[0], x, ly, { face: 'body', size, sx, tracking, color: PAL.inkSoft }, maxWidth);
      rem = wrapped.slice(1).join(' ');
      linesUsed++;
    }
  }
  return linesUsed;
}

// ============================================================================
// PART 4 — VERIFIED SATURDAY 28 NOVEMBER 2026 DATASET (40 STORIES, 12 REGIONS)
// ============================================================================

type Tier = 'OFFICIAL' | 'CONFIRMED' | 'REPORTED' | 'CLAIM';

interface GridStory {
  id: number;
  region: string;
  beat: string;
  tier: Tier;
  artKey: string;
  headline: readonly [string, string];
  summary: string;
  statPrefix: string;
  statBody: string;
  timeStamp: string;
  timeIsUtc: boolean;
  source: string;
}

interface DigestStory {
  id: number;
  region: string;
  beat: string;
  lead: string;
  text: string;
  source: string;
  utc?: string;
}

interface MapPinSpec {
  id: number;
  label: string;
  lat: number;
  lon: number;
  dx: number;
  dy: number;
}

const UTC_STRIP_NODES: ReadonlyArray<{ time: string; label: string }> = [
  { time: '≈05:30', label: 'Kunar blast' },
  { time: '08:00', label: 'Taiwan polls close' },
  { time: '09:30', label: 'Victoria concession' },
  { time: '13:30', label: "Macy's parade" },
  { time: '17:30', label: 'LA quake' },
  { time: '20:00', label: 'Libertadores kick-off' },
];

const HERO_STORY = {
  id: 1,
  region: 'E. ASIA',
  beat: 'Politics',
  tier: 'CONFIRMED' as Tier,
  kicker: 'E. ASIA • POLITICS',
  timeNote: '08:00 UTC (polls close)',
  headline: ['KMT keeps Taipei', 'as Taiwan votes'] as readonly [string, string],
  seatLabel: '22 RACES • UNOFFICIAL COUNT',
  seatTally: 'KMT 11 • Indep. 1 • DPP 10',
  voteLeft: 'Chiang (KMT) 53.7%',
  voteRight: 'Shen (DPP) 45.7%',
  dek: 'Prop. 22 nuclear revival passes (~62%); Taipei says 33 PLA aircraft & 8 ships near island.',
  statPrefix: 'DPP doubles 2022 tally:',
  statBody: 'Flips Taichung; nuclear-free policy ends amid AI power demand.',
  source: 'Focus Taiwan/CNA • AP',
  caption: 'Taipei 101 & local polls • Taipei says 33 PLA aircraft & 8 ships',
};

const GRID_STORIES: readonly GridStory[] = [
  {
    id: 2,
    region: 'S. ASIA',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    artKey: 'kunar',
    headline: ['Afghan school blast', 'kills 10 in Kunar'],
    summary: 'Officials say explosives depot blew beside Asadabad school; mostly kids hit.',
    statPrefix: '10 dead, 110 hurt:',
    statBody: 'Classrooms fell; officials blame depot neglect & open probe.',
    timeStamp: '≈05:30 UTC',
    timeIsUtc: true,
    source: 'AP • SCMP',
  },
  {
    id: 3,
    region: 'OCEANIA',
    beat: 'Politics',
    tier: 'CONFIRMED',
    artKey: 'victoria',
    headline: ['Victoria Liberals end', '12-yr Labor rule'],
    summary: 'Coalition wins landslide; Jess Wilson set to lead as first elected woman premier.',
    statPrefix: '12-yr Labor end:',
    statBody: 'Deputy Premier Ben Carroll loses Niddrie in state swing.',
    timeStamp: '09:30 UTC',
    timeIsUtc: true,
    source: 'The Guardian • ABC',
  },
  {
    id: 4,
    region: 'SE ASIA',
    beat: 'Conflict',
    tier: 'REPORTED',
    artKey: 'myanmar',
    headline: ['Myanmar wedding', 'strike kills ~20'],
    summary: "Group says airstrike hits displaced families' wedding at Moe Bye; 40+ hurt.",
    statPrefix: '40+ wounded:',
    statBody: 'Witnesses say displaced civilians & kids hit in southern Shan.',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    source: 'The Guardian',
  },
  {
    id: 5,
    region: 'E. EUR',
    beat: 'Conflict',
    tier: 'CLAIM',
    artKey: 'russia',
    headline: ['Russia claims 1,246', 'drones downed'],
    summary: '123 near Moscow; Moscow calls it a record. Strikes also hit Ukraine.',
    statPrefix: '1,246 drones:',
    statBody: 'Kyiv has not confirmed count; reports hits on Russian oil sites.',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    source: 'CBS News',
  },
  {
    id: 6,
    region: 'M. EAST',
    beat: 'Conflict',
    tier: 'CLAIM',
    artKey: 'saudi',
    headline: ['Saudi says Houthi', 'missile downed'],
    summary: 'Riyadh intercept; Xinhua reports retaliation hits Sanaa & Mokha plant.',
    statPrefix: '15 hurt in Sanaa:',
    statBody: 'Houthi media cite capital casualties & Mokha power plant fire.',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    source: 'Xinhua',
  },
  {
    id: 7,
    region: 'LATAM',
    beat: 'Diplomacy',
    tier: 'OFFICIAL',
    artKey: 'itlos',
    headline: ['Sea court rejects', 'Falklands oil halt'],
    summary: 'Tribunal rejects Argentina bid to suspend UK Sea Lion offshore oil project.',
    statPrefix: '18-3 ruling:',
    statBody: 'Cites UNCLOS sovereignty limit; Sea Lion drilling proceeds.',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    source: 'ITLOS',
  },
  {
    id: 8,
    region: 'N. AMER',
    beat: 'Disaster',
    tier: 'OFFICIAL',
    artKey: 'la_quake',
    headline: ['M5.0 quake shakes', 'Los Angeles'],
    summary: 'Offshore Manhattan Beach at 17:30 UTC; brief LAX checks, no tsunami.',
    statPrefix: 'M4.5 aftershock:',
    statBody: 'Dozens followed ShakeAlert; strongest L.A. quake in 12 yrs.',
    timeStamp: '17:30 UTC',
    timeIsUtc: true,
    source: 'USGS',
  },
  {
    id: 9,
    region: 'E. EUR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    artKey: 'tbilisi',
    headline: ['Tbilisi rally draws', 'tens of thousands'],
    summary: 'Pro-EU march marks 2 yrs since Georgia shelved EU accession talks.',
    statPrefix: '3 march columns:',
    statBody: 'Opposition faces court ban bid; Zourabichvili backed rally.',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    source: 'AFP • Arab News',
  },
  {
    id: 10,
    region: 'W. EUR',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    artKey: 'crete',
    headline: ['1,200+ migrants', 'arrive on Crete'],
    summary: 'Arrivals from Libya land on Crete & Gavdos; 2 dead in sea crossings.',
    statPrefix: '41 rescued off Gavdos:',
    statBody: 'Frontex & Greek crews aided boats; island shelters strained.',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    source: 'AP • AFP',
  },
  {
    id: 11,
    region: 'LATAM',
    beat: 'Culture',
    tier: 'CONFIRMED',
    artKey: 'copa',
    headline: ['Palmeiras win 4th', 'Libertadores title'],
    summary: "Sosa 52' winner beats Estudiantes 1-0 in Montevideo final.",
    statPrefix: 'Brazil leads 26-25:',
    statBody: 'Breaks 25-25 all-time national title tie with Argentina.',
    timeStamp: '20:00 UTC',
    timeIsUtc: true,
    source: 'CONMEBOL • FIFA',
  },
  {
    id: 12,
    region: 'S.S. AFR',
    beat: 'Culture',
    tier: 'OFFICIAL',
    artKey: 'sa_funeral',
    headline: ['South Africa holds', 'state funeral'],
    summary: 'Mlambo-Ngcuka honoured in Eastern Cape; Ramaphosa gives eulogy.',
    statPrefix: 'Aged 71, 1st woman DP:',
    statBody: 'Ex-UN Women chief buried with Category 2 state rites.',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    source: 'The Presidency SA',
  },
  {
    id: 13,
    region: 'N. AMER',
    beat: 'Culture',
    tier: 'CONFIRMED',
    artKey: 'macys',
    headline: ["Macy's 100th", 'parade marches Sat'],
    summary: 'First storm delay in 100 yrs; NYC 2.5-mile centennial route rolls Sat.',
    statPrefix: '28 floats, 100 balloons:',
    statBody: 'Clear skies after delay; Gaynor & LL Cool J on route.',
    timeStamp: '13:30 UTC',
    timeIsUtc: true,
    source: 'AP • CBS',
  },
];

const DIGEST_STORIES: readonly DigestStory[] = [
  // Column 1 (14..22)
  { id: 14, region: 'N. AFR',   beat: 'Politics',  lead: 'Algeria',            text: '24M vote in 1,541 communes; 34.5%',         source: 'Africanews • APS' },
  { id: 15, region: 'M. EAST',  beat: 'Politics',  lead: 'Israel',             text: 'Netanyahu offers Eisenkot 1st PM term',      source: 'The Guardian' },
  { id: 16, region: 'S. ASIA',  beat: 'Tech',      lead: 'Tiangong',           text: 'Pakistan PM calls Zeeshan Ali in orbit',     source: 'AP' },
  { id: 17, region: 'SE ASIA',  beat: 'Health',    lead: 'Jakarta',            text: 'Prabowo opens robotic cardiac tower',        source: 'Kompas • Antara' },
  { id: 18, region: 'SE ASIA',  beat: 'Climate',   lead: 'Thailand',           text: 'PM plans Mon mining chemical ban',           source: 'Bangkok Post • The Nation' },
  { id: 19, region: 'S.S. AFR', beat: 'Health',    lead: 'Somalia',            text: '1.4M kids polio drive in 30 districts',      source: 'Somalia MoH' },
  { id: 20, region: 'N. AMER',  beat: 'Culture',   lead: 'Football',           text: 'Canada beats Panama 4-0, WC & LA28',         source: 'Concacaf • AP' },
  { id: 21, region: 'W. EUR',   beat: 'Trade',     lead: 'EU Trade',           text: 'Proposes hybrid CO2 rule delay to 2030',     source: 'Reuters' },
  { id: 22, region: 'E. ASIA',  beat: 'Tech',      lead: 'S. Korea',           text: 'Starts 2.4GW AI data hub',                   source: 'Korea Herald • Chosun Ilbo' },
  // Column 2 (23..31)
  { id: 23, region: 'W. EUR',   beat: 'Culture',   lead: 'Brentford',          text: 'Routs Man Utd 4-0 at Old Trafford',          source: 'NBC Sports • Al Jazeera' },
  { id: 24, region: 'W. EUR',   beat: 'Politics',  lead: 'Paris',              text: 'Thousands march against femicide',           source: 'AFP' },
  { id: 25, region: 'GLOBAL',   beat: 'Economy',   lead: 'Bitcoin',            text: 'Hovers near $59.5K (<$60K) Sat',             source: 'Eurasia Biz • Opening Bell' },
  { id: 26, region: 'E. EUR',   beat: 'Politics',  lead: 'Tirana',             text: 'Protests turn violent; 30+ hurt',            source: 'Washington Post • LA Times' },
  { id: 27, region: 'E. ASIA',  beat: 'Disaster',  lead: 'Kamchatka',          text: 'Deep M6.7 quake hits Russia',                source: 'USGS', utc: '13:15 UTC' },
  { id: 28, region: 'M. EAST',  beat: 'Economy',   lead: 'Iran',               text: 'Rial hits record low ~2.99M/$1',             source: 'Reuters • Arab News' },
  { id: 29, region: 'M. EAST',  beat: 'Culture',   lead: 'Qatar GP',           text: 'Russell takes Lusail pole',                  source: 'Formula 1 • Motorsport.com' },
  { id: 30, region: 'S. ASIA',  beat: 'Health',    lead: 'WHO',                text: 'Urges measles action in S. & SE Asia',       source: 'WHO' },
  { id: 31, region: 'SE ASIA',  beat: 'Climate',   lead: 'SE Asia',            text: 'KL floods; Thai 14-province alert',          source: 'Malay Mail • The Star' },
  // Column 3 (32..40)
  { id: 32, region: 'SE ASIA',  beat: 'Trade',     lead: 'Vietnam',            text: 'Mekong summits back Smart Dry Port',         source: 'VNA • VietnamNet' },
  { id: 33, region: 'S. ASIA',  beat: 'Politics',  lead: 'India',              text: 'Gandhi slams delimitation bill',             source: 'The Hindu • Indian Express' },
  { id: 34, region: 'N. AFR',   beat: 'Diplomacy', lead: 'Sudan',              text: 'Army chief accuses 4 states on RSF',         source: 'Sudan Tribune' },
  { id: 35, region: 'LATAM',    beat: 'Diplomacy', lead: 'Albanese',           text: 'UN envoy leaves Costa Rica (50h bar)',       source: 'AP • Al-Monitor' },
  { id: 36, region: 'OCEANIA',  beat: 'Climate',   lead: 'Flinders',           text: 'Fire burns Sat: 16,134 ha; rain hits',       source: 'AAP • The Guardian' },
  { id: 37, region: 'OCEANIA',  beat: 'Culture',   lead: 'All Blacks',         text: 'Beat England 26-8, Twickenham',              source: 'The Guardian • CNA', utc: '16:40 UTC' },
  { id: 38, region: 'N. AMER',  beat: 'Economy',   lead: 'Small Business Sat', text: '88% US poll plan to shop small',             source: 'Amex • SBA' },
  { id: 39, region: 'GLOBAL',   beat: 'Culture',   lead: 'Chess',              text: 'Gukesh & Sindarov level 2-2, Geneva',        source: 'The Guardian' },
  { id: 40, region: 'W. EUR',   beat: 'Tech',      lead: 'UK DWP',             text: 'Confirms cyberattack Sat; pay intact',       source: 'UK DWP • The Times' },
];

const MAP_PINS: readonly MapPinSpec[] = [
  { id: 1,  label: 'Taipei',     lat:  25.03, lon:  121.56, dx:  19, dy:  -3 },
  { id: 2,  label: 'Kunar',      lat:  34.87, lon:   71.15, dx:  11, dy: -16 },
  { id: 3,  label: 'Melbourne',  lat: -37.81, lon:  144.96, dx:  13, dy:   6 },
  { id: 4,  label: 'Moe Bye',    lat:  19.78, lon:   97.07, dx:  -7, dy:  15 },
  { id: 5,  label: 'Moscow',     lat:  55.75, lon:   37.62, dx: -17, dy:  -1 },
  { id: 6,  label: 'Riyadh',     lat:  24.71, lon:   46.67, dx:   9, dy:  12 },
  { id: 7,  label: 'Falklands',  lat: -51.70, lon:  -57.85, dx: -15, dy:  -2 },
  { id: 8,  label: 'L.A.',       lat:  33.88, lon: -118.41, dx:  -2, dy:  18 },
  { id: 9,  label: 'Tbilisi',    lat:  41.72, lon:   44.78, dx:  14, dy: -13 },
  { id: 10, label: 'Crete',      lat:  35.24, lon:   24.90, dx: -17, dy:   6 },
  { id: 11, label: 'Montevideo', lat: -34.90, lon:  -56.16, dx: -16, dy:  -9 },
  { id: 12, label: 'E. Cape',    lat: -32.30, lon:   26.42, dx:  -2, dy:  12 },
  { id: 13, label: 'New York',   lat:  40.76, lon:  -73.98, dx:  14, dy: -11 },
];

// Clean equirectangular world land polygons [lat, lon]
const WORLD_POLYGONS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  // North America
  [[68,-165],[70,-140],[69,-115],[63,-93],[58,-78],[52,-56],[45,-62],[41,-71],[35,-76],[25,-80],[30,-88],[26,-97],[18,-95],[15,-87],[9,-80],[8,-77],[15,-92],[23,-106],[32,-117],[40,-124],[49,-125],[58,-137],[61,-150],[60,-164]],
  // Greenland
  [[72,-54],[72,-22],[66,-36],[60,-44],[65,-53]],
  // Cuba / Caribbean
  [[23,-84],[22,-79],[20,-75],[21,-81]],
  // South America
  [[11,-75],[10,-62],[5,-52],[-5,-35],[-16,-39],[-23,-43],[-35,-56],[-42,-64],[-54,-68],[-54,-73],[-41,-74],[-18,-71],[-5,-81],[5,-77]],
  // Falklands
  [[-51.2,-61.0],[-51.2,-57.5],[-52.4,-57.8],[-52.3,-60.8]],
  // UK & Ireland
  [[58,-6],[58,-2],[51,1],[50,-5],[54,-5]],
  // Europe + Eurasia + Asia
  [[36,-9],[43,-9],[44,-2],[48,-5],[51,2],[55,8],[58,5],[64,10],[70,22],[69,36],[67,44],[68,68],[72,95],[71,135],[66,170],[60,164],[52,157],[55,137],[43,132],[39,128],[35,129],[35,126],[40,124],[38,118],[31,122],[22,114],[20,106],[11,109],[10,104],[14,100],[7,100],[1,104],[7,98],[16,97],[22,90],[16,81],[8,77],[22,69],[25,62],[26,56],[22,59],[13,44],[28,34],[31,34],[36,36],[37,27],[41,28],[40,23],[37,22],[41,19],[45,13],[44,8],[40,0],[36,-5]],
  // Crete
  [[35.5,23.5],[35.4,26.3],[34.9,26.1],[35.0,23.6]],
  // Africa
  [[36,-6],[37,10],[32,15],[31,32],[21,37],[12,44],[11,51],[2,45],[-11,40],[-26,33],[-34,25],[-34,18],[-22,14],[-6,12],[4,9],[5,-4],[10,-15],[15,-17],[21,-17],[28,-13],[34,-7]],
  // Madagascar
  [[-12,49],[-16,50],[-25,47],[-25,44],[-17,44]],
  // Sri Lanka
  [[9.8,80.0],[7.5,81.8],[6.0,80.5],[8.0,79.8]],
  // Japan
  [[44,144],[41,141],[35,140],[31,131],[34,131],[38,139]],
  // Taiwan
  [[25.3,121.6],[24.0,121.7],[21.9,120.8],[23.5,120.1]],
  // Philippines
  [[18,121],[13,124],[7,126],[7,122],[14,120]],
  // Sumatra & Java & Borneo
  [[5,95],[-5,105],[-6,104],[1,98]],
  [[-6,106],[-8,114],[-8.5,111],[-6.5,106]],
  [[6,117],[1,119],[-3,116],[-2,110],[3,113]],
  // New Guinea
  [[-1,132],[-5,141],[-10,150],[-9,143],[-4,134]],
  // Australia
  [[-12,131],[-12,136],[-16,136],[-11,142],[-19,147],[-28,153],[-38,149],[-38,141],[-35,135],[-32,126],[-34,115],[-22,114],[-17,122]],
  // Tasmania
  [[-40.7,144.8],[-41.0,148.3],[-43.5,147.0],[-43.0,145.3]],
  // New Zealand
  [[-35,173],[-38,178],[-41,175],[-46,167],[-42,171]],
];

const DATE_CHECK_LINE1 = '14 non-Sat excluded — Pre-28: Pacific Archer strike (Thu 26) • Germany budget (Fri 27) • Peru Mi-17 crash (Fri 27) • Kenya cult verdict (Fri 27) • Uganda Ebola trial (Fri 27) • Kuwait strike (Thu 26) • Gaza strikes (Thu 26)';
const DATE_CHECK_LINE2 = 'EU budget collapse (Thu 26) • Kyiv truce bid (Fri 27) • OPEC+ audit row (25-27 Nov) • Aaronson encryption blog (24-25 Nov) • Later: SpaceX USSF-380 (02:26 UTC Mon 30) • Spain general election (Sun 29) • Davis Cup final (Sun 29). Cutoff: end Sat 28 Nov UTC.';

interface EditionStats {
  totalStories: number;
  sceneCount: number;
  digestCount: number;
  regionCounts: Record<string, number>;
  beatCounts: Record<string, number>;
  tierCounts: Record<Tier, number>;
  maxBeatPct: number;
}

function computeEditionStats(): EditionStats {
  const regionCounts: Record<string, number> = {};
  const beatCounts: Record<string, number> = {};
  const tierCounts: Record<Tier, number> = { OFFICIAL: 0, CONFIRMED: 0, REPORTED: 0, CLAIM: 0 };

  const addRB = (r: string, b: string) => {
    regionCounts[r] = (regionCounts[r] ?? 0) + 1;
    beatCounts[b] = (beatCounts[b] ?? 0) + 1;
  };
  addRB(HERO_STORY.region, HERO_STORY.beat);
  tierCounts[HERO_STORY.tier]++;
  for (const s of GRID_STORIES) {
    addRB(s.region, s.beat);
    tierCounts[s.tier]++;
  }
  for (const d of DIGEST_STORIES) {
    addRB(d.region, d.beat);
  }
  const totalStories = 1 + GRID_STORIES.length + DIGEST_STORIES.length;
  const maxBeat = Math.max(...Object.values(beatCounts));
  return {
    totalStories,
    sceneCount: 1 + GRID_STORIES.length,
    digestCount: DIGEST_STORIES.length,
    regionCounts,
    beatCounts,
    tierCounts,
    maxBeatPct: Math.round((maxBeat / totalStories) * 1000) / 10,
  };
}

// ============================================================================
// PART 5 — 13 BESPOKE LAYERED EDITORIAL SCENE ILLUSTRATORS
// Clean silhouettes, zero stick figures, zero clone pawns, distinct palettes.
// Rev13 art upgrades:
//   - Kunar #2: jagged multi-tongue flame/blast flare replacing flat orange disc
//   - Victoria #3: Victorian Parliament colonnade + Southern Cross ballot box
// ============================================================================

function drawTailoredFigure(
  surf: Surface,
  cx: number,
  footY: number,
  h: number,
  coatCol: RGB,
  skinCol: RGB = [214, 174, 146],
  hairCol: RGB = [38, 34, 34],
  lean = 0,
): void {
  const headR = h * 0.135;
  const headY = footY - h + headR;
  const shY = headY + headR * 1.15;
  const hipY = footY - h * 0.36;
  const sw = h * 0.22;
  const hw = h * 0.17;
  // Ground shadow
  surf.fillEllipse(cx, footY + 0.5, sw * 1.1, Math.max(1.2, h * 0.05), [40, 42, 48], 0.28);
  // Legs
  surf.fillPolygon([[cx - hw * 0.8, hipY], [cx - hw * 0.1, hipY], [cx - hw * 0.25, footY], [cx - hw * 0.9, footY]], [36, 40, 48]);
  surf.fillPolygon([[cx + hw * 0.1, hipY], [cx + hw * 0.8, hipY], [cx + hw * 0.9, footY], [cx + hw * 0.25, footY]], [30, 34, 42]);
  // Tailored torso/coat
  surf.fillPolygon([
    [cx - sw + lean, shY],
    [cx + sw + lean, shY],
    [cx + hw * 1.1, hipY + 1],
    [cx - hw * 1.1, hipY + 1],
  ], coatCol);
  // Head + hair cap
  surf.fillCircle(cx + lean, headY, headR, skinCol);
  surf.fillEllipse(cx + lean, headY - headR * 0.32, headR * 1.02, headR * 0.65, hairCol);
}

function drawHeroTaiwanScene(surf: Surface, x: number, y: number, w: number, h: number): void {
  surf.pushClip(x, y, w, h);
  const capH = 14;
  const artH = h - capH;
  // Crisp Taiwanese sky gradient (smooth continuous)
  surf.fillVertGradient(x, y, w, artH, [178, 204, 224], [236, 241, 245], 0);
  // Distant misty Yangmingshan ridge
  surf.fillPolygon([
    [x, y + artH],
    [x, y + artH * 0.62],
    [x + w * 0.18, y + artH * 0.46],
    [x + w * 0.38, y + artH * 0.56],
    [x + w * 0.60, y + artH * 0.48],
    [x + w * 0.82, y + artH * 0.54],
    [x + w, y + artH * 0.48],
    [x + w, y + artH],
  ], [156, 174, 188]);
  // Closer slate mountain layer
  surf.fillPolygon([
    [x, y + artH],
    [x, y + artH * 0.72],
    [x + w * 0.24, y + artH * 0.63],
    [x + w * 0.50, y + artH * 0.68],
    [x + w * 0.78, y + artH * 0.61],
    [x + w, y + artH * 0.66],
    [x + w, y + artH],
  ], [126, 146, 162]);

  // Subtle Taiwan Strait horizon + 2 distant PLA naval vessels on right
  surf.fillRect(x + w * 0.58, y + artH * 0.76, w * 0.42, artH * 0.24, [132, 158, 176]);
  for (const sx of [x + w * 0.74, x + w * 0.88]) {
    const sy = y + artH * 0.77;
    surf.fillPolygon([[sx - 10, sy], [sx + 11, sy], [sx + 8, sy + 3.5], [sx - 8, sy + 3.5]], [64, 74, 86]);
    surf.fillRect(sx - 3, sy - 4, 5, 4, [72, 82, 94]);
    surf.drawLine(sx, sy - 4, sx, sy - 7, [72, 82, 94], 1);
  }
  // Distant PLA aircraft silhouettes upper-right sky
  for (const [jx, jy, sc] of [[x + w * 0.77, y + 25, 1.0], [x + w * 0.87, y + 36, 0.85], [x + w * 0.70, y + 42, 0.72]] as const) {
    surf.fillPolygon([
      [jx + 9 * sc, jy],
      [jx - 5 * sc, jy - 4 * sc],
      [jx - 2 * sc, jy],
      [jx - 5 * sc, jy + 4 * sc],
    ], [78, 92, 108]);
  }

  // Taipei skyline silhouettes
  const baseLine = y + artH - 2;
  const bldgs: ReadonlyArray<[number, number, number, RGB]> = [
    [x + 128, 18, 44, [110, 128, 144]],
    [x + 148, 22, 54, [96, 114, 132]],
    [x + 194, 24, 48, [104, 122, 140]],
    [x + 220, 20, 38, [116, 134, 150]],
    [x + 244, 18, 32, [122, 138, 154]],
  ];
  for (const [bx, bw, bh, bc] of bldgs) {
    surf.fillRect(bx, baseLine - bh, bw, bh, bc);
  }

  // Iconic Taipei 101 Bamboo-Segmented Tower (center-right at x + 178)
  const tx = x + 179;
  const towerBaseY = baseLine;
  // Spire
  surf.fillPolygon([[tx - 1.2, y + 5], [tx + 1.2, y + 5], [tx + 3, y + 23], [tx - 3, y + 23]], [62, 96, 118]);
  // Crown tiers
  surf.fillRect(tx - 6, y + 23, 12, 8, [70, 106, 128]);
  // 8 flared pagoda segments
  for (let seg = 0; seg < 8; seg++) {
    const sy0 = y + 31 + seg * 10.5;
    const sy1 = sy0 + 10.2;
    const topW = 9.5 + seg * 0.45;
    const botW = 7.4 + seg * 0.45;
    const col: RGB = seg % 2 === 0 ? [60, 102, 124] : [50, 90, 112];
    surf.fillPolygon([
      [tx - topW, sy0],
      [tx + topW, sy0],
      [tx + botW, sy1],
      [tx - botW, sy1],
    ], col);
    surf.drawLine(tx - topW, sy0, tx + topW, sy0, [142, 178, 196], 0.9);
  }
  // Tapered base pedestal
  surf.fillPolygon([
    [tx - 13, y + 115],
    [tx + 13, y + 115],
    [tx + 17, towerBaseY],
    [tx - 17, towerBaseY],
  ], [46, 78, 98]);

  // Foreground voting plaza & tailored voters on right
  surf.fillRect(x, baseLine - 18, w, 20, [218, 212, 200]);
  surf.drawLine(x, baseLine - 18, x + w, baseLine - 18, [166, 158, 144], 1);
  drawTailoredFigure(surf, x + 146, baseLine - 2, 28, [54, 72, 96]);
  drawTailoredFigure(surf, x + 162, baseLine - 1, 25, [146, 62, 54]);
  drawTailoredFigure(surf, x + 216, baseLine - 2, 26, [44, 96, 72]);
  drawTailoredFigure(surf, x + 232, baseLine - 1, 24, [66, 78, 94]);

  // Dominant Foreground Ballot Box + Hand Casting Vote (left third)
  const bx = x + 18;
  const by = y + 72;
  const bw = 108;
  const bh = 68;
  // Side perspective panel
  surf.fillPolygon([[bx + bw, by], [bx + bw + 12, by + 8], [bx + bw + 12, by + bh], [bx + bw, by + bh]], [28, 46, 72]);
  // Top perspective lid
  surf.fillPolygon([[bx, by], [bx + 12, by - 10], [bx + bw + 12, by - 10], [bx + bw, by]], [70, 96, 128]);
  // Ballot slot on top lid
  surf.fillRect(bx + 26, by - 6, 56, 4.5, [16, 22, 32]);
  // Front face
  surf.fillRect(bx, by, bw, bh, [42, 68, 102]);
  surf.strokeRect(bx, by, bw, bh, [26, 44, 70], 1.2);
  // Crisp white VOTE plaque on box front
  surf.fillRoundRect(bx + 22, by + 22, 64, 24, 3, PAL.white);
  drawText(surf, 'VOTE', bx + 54, by + 26.5, { face: 'bold', size: 15.5, sx: 1.0, tracking: 0.08, color: PAL.navyDark }, 58, 'center');

  // Ballot paper sliding into slot
  surf.fillPolygon([
    [bx + 42, by - 36],
    [bx + 76, by - 30],
    [bx + 70, by - 4],
    [bx + 36, by - 5],
  ], PAL.white);
  surf.strokeRect(bx + 41, by - 33, 28, 25, [168, 174, 184], 0.8, 0.5);
  // Crimson stamp / check mark on ballot
  surf.drawLine(bx + 48, by - 20, bx + 54, by - 14, PAL.crimson, 2.2);
  surf.drawLine(bx + 54, by - 14, bx + 64, by - 27, PAL.crimson, 2.2);

  // Foreground arm + hand holding the ballot from left edge
  surf.fillPolygon([
    [x, y + 36],
    [bx + 34, y + 40],
    [bx + 30, y + 54],
    [x, y + 55],
  ], [46, 58, 76]);
  // White cuff
  surf.fillPolygon([
    [bx + 26, y + 39],
    [bx + 36, y + 40],
    [bx + 33, y + 54],
    [bx + 23, y + 53],
  ], PAL.white);
  // Hand + fingers pinching ballot top
  surf.fillPolygon([
    [bx + 34, y + 40],
    [bx + 54, y + 36],
    [bx + 62, y + 43],
    [bx + 52, y + 52],
    [bx + 32, y + 53],
  ], [224, 180, 146]);
  surf.drawLine(bx + 44, y + 43, bx + 57, y + 41, [176, 134, 106], 1.1);

  // Subtle diagonal engraving hatch in upper left sky
  surf.drawDiagonalHatch(x, y, 80, 34, 6, [120, 146, 168], 0.14);

  // Dark bottom caption strip
  surf.fillRect(x, y + artH, w, capH, PAL.captionBar);
  drawText(surf, HERO_STORY.caption, x + 7, y + artH + 2.5, { face: 'body', size: 8.6, sx: 0.96, tracking: 0.036, color: [236, 234, 228] }, w - 14);

  // Top-left crimson badge "1"
  surf.fillCircle(x + 11, y + 11, 7.2, PAL.white);
  surf.fillCircle(x + 11, y + 11, 6.2, PAL.crimson);
  drawText(surf, '1', x + 11, y + 6.2, { face: 'bold', size: 9.8, color: PAL.white }, 10, 'center');

  surf.popClip();
}

function drawGridArt(surf: Surface, key: string, x: number, y: number, w: number, h: number): void {
  surf.pushClip(x, y, w, h);

  switch (key) {
    case 'kunar': {
      // REV13 FIX #3: Crisp jagged blast/flare silhouette + dark smoke plume + rubble — ZERO flat orange oval!
      surf.fillVertGradient(x, y, w, h, [192, 180, 162], [228, 214, 194], 0);
      // Hindu Kush eastern Afghan mountain ridges
      surf.fillPolygon([
        [x, y + h], [x, y + 20], [x + 36, y + 8], [x + 76, y + 19],
        [x + 118, y + 6], [x + 166, y + 18], [x + 208, y + 9], [x + w, y + 18], [x + w, y + h],
      ], [156, 140, 120]);
      surf.fillPolygon([
        [x, y + h], [x, y + 27], [x + 48, y + 19], [x + 102, y + 25],
        [x + 158, y + 18], [x + w, y + 26], [x + w, y + h],
      ], [130, 114, 96]);
      // Dusty schoolyard ground
      surf.fillRect(x, y + h - 10, w, 10, [186, 166, 138]);
      // Layered dark-slate billowing smoke plume rising from depot/school right-center
      const bx = x + 102;
      const by = y + 25;
      surf.fillPolygon([
        [bx - 28, by + 8], [bx - 36, by - 4], [bx - 26, by - 17], [bx - 8, by - 23],
        [bx + 14, by - 25], [bx + 36, by - 18], [bx + 44, by - 5], [bx + 35, by + 6], [bx + 18, by + 10],
      ], [86, 84, 82], 0.92);
      surf.fillPolygon([
        [bx - 20, by + 6], [bx - 26, by - 6], [bx - 12, by - 17], [bx + 7, by - 20],
        [bx + 26, by - 13], [bx + 30, by - 1], [bx + 16, by + 8],
      ], [116, 112, 108], 0.86);
      // CRISP JAGGED BLAST / FLARE SILHOUETTE (deep crimson outer spikes + fiery orange mid + bright gold core)
      surf.fillPolygon([
        [bx - 19, by + 7], [bx - 25, by - 3], [bx - 14, by + 0], [bx - 17, by - 13],
        [bx - 6, by - 5], [bx + 0, by - 20], [bx + 7, by - 6], [bx + 18, by - 15],
        [bx + 13, by - 2], [bx + 25, by - 4], [bx + 15, by + 7],
      ], [196, 48, 24]);
      surf.fillPolygon([
        [bx - 12, by + 7], [bx - 15, by - 2], [bx - 7, by + 1], [bx - 8, by - 10],
        [bx + 0, by - 3], [bx + 2, by - 14], [bx + 6, by - 4], [bx + 12, by - 9],
        [bx + 9, by + 0], [bx + 15, by + 2], [bx + 7, by + 7],
      ], [248, 178, 42]);
      surf.fillPolygon([
        [bx - 5, by + 7], [bx - 4, by - 4], [bx + 1, by - 7], [bx + 6, by - 2], [bx + 5, by + 7],
      ], [255, 240, 168]);
      // Flying debris shards + rubble beside collapsed roof
      surf.fillPolygon([[bx - 30, by - 11], [bx - 24, by - 14], [bx - 26, by - 8]], [62, 54, 48]);
      surf.fillPolygon([[bx + 26, by - 14], [bx + 32, by - 16], [bx + 30, by - 11]], [62, 54, 48]);
      surf.fillPolygon([[bx + 17, by - 20], [bx + 22, by - 22], [bx + 20, by - 17]], [72, 62, 54]);
      // Damaged schoolhouse facade (left) with cracked roof & rubble
      surf.fillRect(x + 18, y + 20, 62, 16, [212, 198, 174]);
      surf.fillPolygon([[x + 64, y + 20], [x + 82, y + 20], [x + 76, y + 29], [x + 68, y + 26]], [116, 104, 88]);
      surf.fillPolygon([[x + 72, y + 36], [x + 80, y + 30], [x + 92, y + 36]], [124, 110, 92]);
      for (const wx of [x + 24, x + 36, x + 48]) {
        surf.fillRect(wx, y + 24, 7, 7, [70, 66, 62]);
      }
      // White ambulance with crimson cross on right foreground
      const ax = x + 152;
      const ay = y + 22;
      surf.fillRoundRect(ax, ay, 40, 14, 2, PAL.white);
      surf.fillRect(ax + 31, ay + 2, 7, 6, [154, 184, 204]);
      surf.fillRect(ax + 12, ay + 4, 8, 2.6, PAL.crimson);
      surf.fillRect(ax + 14.7, ay + 1.3, 2.6, 8, PAL.crimson);
      surf.fillRect(ax + 1, ay + 9.5, 38, 1.8, PAL.crimson);
      surf.fillCircle(ax + 9, ay + 15, 3.6, [34, 36, 40]);
      surf.fillCircle(ax + 31, ay + 15, 3.6, [34, 36, 40]);
      break;
    }

    case 'victoria': {
      // REV13 FIX #3: Recognizable Victorian Parliament House colonnade + Melbourne Eureka/Arts Centre + bold Southern Cross ballot!
      surf.fillVertGradient(x, y, w, h, [160, 196, 224], [226, 238, 246], 0);
      // Background Melbourne skyline (Arts Centre spire + Eureka Tower gold top)
      surf.fillRect(x + 15, y + 12, 12, 24, [118, 138, 158]);
      surf.fillRect(x + 29, y + 8, 11, 28, [86, 112, 138]);
      surf.fillRect(x + 29, y + 8, 11, 4, [218, 178, 62]); // Eureka gold crown
      // Arts Centre lattice spire
      surf.drawLine(x + 53, y + 4, x + 47, y + 25, [106, 124, 144], 1.1);
      surf.drawLine(x + 53, y + 4, x + 59, y + 25, [106, 124, 144], 1.1);
      surf.fillRect(x + 44, y + 25, 18, 11, [124, 140, 156]);
      // Spring Street forecourt
      surf.fillRect(x, y + h - 7, w, 7, [152, 164, 150]);
      // Prominent Victorian Parliament House (neoclassical sandstone colonnade + balustrade + pediment + grand steps)
      const px = x + 66;
      const pw = 98;
      // Grand steps
      surf.fillRect(px - 4, y + 32, pw + 8, 4, [196, 186, 168]);
      surf.fillRect(px - 1, y + 29, pw + 2, 3, [214, 204, 186]);
      // Main sandstone facade
      surf.fillRect(px, y + 13, pw, 16, [226, 214, 190]);
      // Cornice & balustrade
      surf.fillRect(px - 3, y + 10.5, pw + 6, 3, [192, 178, 152]);
      surf.fillPolygon([[px + 12, y + 10.5], [px + pw * 0.5, y + 3.5], [px + pw - 12, y + 10.5]], [212, 200, 174]);
      surf.drawLine(px + 12, y + 10.5, px + pw * 0.5, y + 3.5, [164, 150, 126], 0.9);
      surf.drawLine(px + pw * 0.5, y + 3.5, px + pw - 12, y + 10.5, [164, 150, 126], 0.9);
      // Deep portico shadow behind columns
      surf.fillRect(px + 11, y + 14, pw - 22, 15, [108, 102, 92]);
      // 7 crisp classical white columns
      for (let i = 0; i < 7; i++) {
        const cx = px + 13 + i * 11.4;
        surf.fillRect(cx, y + 14, 4.2, 15, [244, 238, 226]);
      }
      // Side wing arches
      surf.fillRect(px + 3, y + 18, 5, 8, [132, 124, 112]);
      surf.fillRect(px + pw - 8, y + 18, 5, 8, [132, 124, 112]);
      // Flagpole on roof
      surf.drawLine(px + pw * 0.5, y + 3.5, px + pw * 0.5, y + 0.5, [68, 72, 78], 1);
      surf.fillRect(px + pw * 0.5, y + 0.5, 9, 4, PAL.navy);
      // Bold Foreground Ballot Box + Southern Cross Checkmark Card (right side)
      const bx = x + 174;
      const by = y + 16;
      surf.fillRoundRect(bx, by, 48, 22, 2, PAL.navy);
      surf.fillRect(bx + 8, by + 2, 32, 3, [14, 26, 46]);
      // Ballot slip sticking into top slot with crimson tick
      surf.fillRect(bx + 15, by - 9, 18, 12, PAL.white);
      surf.strokeRect(bx + 15, by - 9, 18, 12, [156, 162, 172], 0.8);
      surf.drawLine(bx + 19, by - 3, bx + 23, by + 0, PAL.crimson, 1.8);
      surf.drawLine(bx + 23, by + 0, bx + 29, by - 7, PAL.crimson, 1.8);
      // White Southern Cross 5-star motif on navy ballot box front
      for (const [sx, sy] of [[bx + 24, by + 9], [bx + 24, by + 18], [bx + 18, by + 13], [bx + 30, by + 13], [bx + 27, by + 15.5]] as const) {
        surf.fillCircle(sx, sy, 1.35, PAL.white);
      }
      break;
    }

    case 'myanmar': {
      // Warm evening lanterns + wooden wedding pavilion in Moe Bye + distant jet
      surf.fillVertGradient(x, y, w, h, [72, 62, 74], [176, 122, 92], 10);
      // Distant Shan hills
      surf.fillPolygon([[x, y + h], [x, y + 26], [x + 65, y + 17], [x + 150, y + 22], [x + w, y + 15], [x + w, y + h]], [86, 72, 68]);
      surf.fillRect(x, y + h - 8, w, 8, [118, 96, 74]);
      // Wooden wedding pavilion (center) with pitched roof + crimson bunting
      const px = x + 52;
      surf.fillPolygon([[px - 8, y + 18], [px + 68, y + 8], [px + 144, y + 18]], [136, 62, 40]);
      surf.fillRect(px + 2, y + 18, 132, 2.5, [92, 48, 32]);
      for (const colX of [px + 8, px + 44, px + 92, px + 128]) {
        surf.fillRect(colX, y + 19, 4.5, 18, [104, 68, 46]);
      }
      // Warm glowing paper lanterns hanging under eaves
      for (let i = 0; i < 6; i++) {
        const lx = px + 18 + i * 20;
        surf.fillCircle(lx, y + 23, 3.2, [248, 204, 96], 0.92);
        surf.fillCircle(lx, y + 23, 1.6, [255, 242, 186]);
      }
      // Subtle jet silhouette upper-left sky with contrail
      surf.drawLine(x + 16, y + 10, x + 54, y + 12, [226, 204, 184], 1.1, 0.65);
      surf.fillPolygon([[x + 60, y + 12], [x + 48, y + 8], [x + 51, y + 12], [x + 48, y + 16]], [38, 34, 42]);
      break;
    }

    case 'russia': {
      // Midnight navy sky + green radar arcs + St. Basil's colorful onion domes + delta drones
      surf.fillVertGradient(x, y, w, h, [14, 24, 44], [28, 44, 72], 10);
      // Green radar sweep arcs on right half
      const rcx = x + 178;
      const rcy = y + h + 4;
      for (const rad of [18, 30, 42]) {
        surf.strokeCircle(rcx, rcy, rad, [64, 198, 122], 1.0, 0.55);
      }
      surf.drawLine(rcx, rcy, rcx - 32, rcy - 32, [96, 232, 152], 1.3, 0.8);
      // Delta drone silhouettes tracked by radar
      for (const [dx, dy] of [[x + 148, y + 13], [x + 168, y + 21], [x + 194, y + 12], [x + 128, y + 17]] as const) {
        surf.fillPolygon([[dx + 6, dy], [dx - 5, dy - 3.5], [dx - 2, dy], [dx - 5, dy + 3.5]], [238, 242, 248]);
        surf.strokeCircle(dx, dy, 5.5, [224, 68, 56], 0.9, 0.7);
      }
      // St. Basil's Cathedral colorful onion domes on left
      surf.fillRect(x + 20, y + 24, 84, 18, [146, 56, 48]);
      const domes: ReadonlyArray<[number, number, number, RGB]> = [
        [x + 34, y + 21, 7.5, [212, 168, 48]],
        [x + 52, y + 15, 9.0, [196, 48, 42]],
        [x + 71, y + 18, 8.2, [48, 136, 92]],
        [x + 89, y + 22, 7.0, [52, 110, 178]],
      ];
      for (const [cx, cy, r, col] of domes) {
        surf.fillRect(cx - 4.5, cy + r * 0.4, 9, h - (cy - y), [214, 198, 178]);
        surf.fillCircle(cx, cy, r, col);
        surf.fillPolygon([[cx - 2.5, cy - r * 0.7], [cx, cy - r * 1.45], [cx + 2.5, cy - r * 0.7]], [238, 202, 86]);
      }
      break;
    }

    case 'saudi': {
      // Warm Arabian apricot sunset + golden dunes + Riyadh Kingdom Centre parabolic tower + high intercept flare
      surf.fillVertGradient(x, y, w, h, [222, 132, 76], [248, 208, 146], 10);
      // Warm desert dunes
      surf.fillPolygon([[x, y + h], [x, y + 30], [x + 62, y + 25], [x + 140, y + 32], [x + w, y + 27], [x + w, y + h]], [204, 152, 88]);
      surf.fillPolygon([[x, y + h], [x, y + 34], [x + 92, y + 29], [x + 178, y + 34], [x + w, y + 31], [x + w, y + h]], [184, 128, 68]);
      // Riyadh skyline + iconic Kingdom Centre parabolic arch tower
      surf.fillRect(x + 138, y + 21, 12, 20, [74, 72, 82]);
      surf.fillRect(x + 154, y + 16, 13, 25, [58, 60, 72]);
      // Kingdom Centre tower with parabolic skybridge cutout
      const kx = x + 174;
      surf.fillPolygon([[kx - 10, y + 41], [kx - 7, y + 7], [kx + 7, y + 7], [kx + 10, y + 41]], [52, 62, 80]);
      surf.fillEllipse(kx, y + 13, 4.2, 6.2, [238, 176, 118]);
      surf.fillRect(kx - 7, y + 7, 14, 2.2, [68, 78, 96]);
      surf.fillRect(x + 190, y + 22, 11, 19, [82, 76, 84]);
      // Incoming trajectory + high intercept burst in upper-left sky
      surf.drawLine(x + 28, y + 30, x + 94, y + 12, [255, 244, 214], 1.5, 0.85);
      surf.drawLine(x + 150, y + 32, x + 94, y + 12, [255, 255, 255], 1.3, 0.85);
      // Starburst intercept flash
      const ix = x + 94;
      const iy = y + 12;
      surf.fillPolygon([
        [ix, iy - 8], [ix + 2.5, iy - 2.5], [ix + 8, iy - 1], [ix + 3, iy + 2.5],
        [ix + 5, iy + 8], [ix, iy + 4], [ix - 5, iy + 8], [ix - 3, iy + 2.5],
        [ix - 8, iy - 1], [ix - 2.5, iy - 2.5],
      ], [255, 232, 126]);
      surf.fillCircle(ix, iy, 3.2, PAL.white);
      break;
    }

    case 'itlos': {
      // Split: neoclassical tribunal portico & wooden gavel (left) + South Atlantic waves & Sea Lion rig (right)
      surf.fillVertGradient(x, y, w, h, [196, 214, 228], [228, 236, 242], 10);
      // Ocean right & bottom
      surf.fillRect(x, y + 28, w, h - 28, [56, 102, 138]);
      // Sea waves highlight lines
      for (let wy = y + 32; wy < y + h; wy += 4) {
        surf.drawLine(x + 110, wy, x + w - 12, wy, [132, 174, 204], 0.9, 0.55);
      }
      // Left: Neoclassical courthouse portico + crisp wooden gavel
      surf.fillRect(x + 14, y + 12, 78, 22, [236, 228, 212]);
      surf.fillPolygon([[x + 10, y + 12], [x + 53, y + 4], [x + 96, y + 12]], [212, 200, 178]);
      surf.fillRect(x + 20, y + 14, 66, 18, [122, 116, 106]);
      for (let i = 0; i < 5; i++) {
        surf.fillRect(x + 23 + i * 14, y + 14, 4.5, 18, [244, 238, 226]);
      }
      // Wooden gavel crossing front-center
      surf.drawLine(x + 82, y + 29, x + 114, y + 19, [118, 66, 32], 3.0);
      surf.fillPolygon([[x + 76, y + 15], [x + 90, y + 11], [x + 95, y + 21], [x + 81, y + 25]], [96, 52, 24]);
      // Right: Offshore Sea Lion oil platform + derrick + flare
      const rx = x + 170;
      surf.fillRect(rx - 18, y + 22, 42, 6, [66, 76, 88]);
      surf.fillRect(rx - 14, y + 28, 4, 14, [48, 56, 68]);
      surf.fillRect(rx + 14, y + 28, 4, 14, [48, 56, 68]);
      surf.fillPolygon([[rx - 4, y + 22], [rx + 3, y + 6], [rx + 10, y + 22]], [82, 92, 106]);
      surf.drawLine(rx + 18, y + 22, rx + 28, y + 12, [74, 82, 94], 1.2);
      surf.fillPolygon([[rx + 26, y + 12], [rx + 31, y + 6], [rx + 34, y + 12]], [242, 134, 42]);
      break;
    }

    case 'la_quake': {
      // California coastal sunset + palms + Manhattan Beach pier + bold crimson seismograph spike
      surf.fillVertGradient(x, y, w, h, [238, 198, 148], [248, 228, 196], 10);
      // Pacific Ocean
      surf.fillRect(x, y + 26, w, h - 26, [66, 118, 152]);
      // Manhattan Beach Pier silhouettes right
      surf.fillRect(x + 126, y + 22, 96, 3, [64, 58, 56]);
      for (let px = x + 132; px < x + 216; px += 14) {
        surf.fillRect(px, y + 25, 2.5, 16, [54, 48, 48]);
      }
      // Roundhouse pavilion at pier end
      surf.fillRect(x + 194, y + 15, 18, 8, [224, 212, 192]);
      surf.fillPolygon([[x + 191, y + 15], [x + 203, y + 9], [x + 215, y + 15]], [168, 72, 52]);
      // Two California palm trees on left shore
      surf.fillPolygon([[x, y + h], [x, y + 28], [x + 76, y + 32], [x + 56, y + h]], [212, 184, 138]);
      for (const [px, py, ph] of [[x + 28, y + 14, 22], [x + 52, y + 18, 19]] as const) {
        surf.drawLine(px, py + ph, px + 3, py, [84, 62, 46], 2.4);
        for (const [dx, dy] of [[-12, -2], [-9, -7], [0, -8], [10, -6], [12, 0]] as const) {
          surf.drawLine(px + 3, py, px + 3 + dx, py + dy, [46, 98, 62], 1.8);
        }
      }
      // Crisp white seismograph card strip overlaid cleanly in upper-center
      surf.fillRect(x + 72, y + 5, 108, 16, PAL.white, 0.92);
      surf.strokeRect(x + 72, y + 5, 108, 16, [186, 180, 170], 0.8);
      const smY = y + 13;
      surf.drawPolyline([
        [x + 76, smY], [x + 92, smY], [x + 98, smY - 2], [x + 104, smY + 3],
        [x + 109, smY - 6], [x + 114, smY + 7], [x + 119, smY - 7], [x + 124, smY + 6],
        [x + 130, smY - 4], [x + 136, smY + 3], [x + 143, smY - 1.5], [x + 152, smY], [x + 176, smY],
      ], PAL.crimson, 1.5);
      break;
    }

    case 'tbilisi': {
      // Freedom Square neoclassical backdrop + LARGE UNCLIPPED 5-CROSS GEORGIAN FLAG + EU STAR FLAG + varied crowd
      surf.fillVertGradient(x, y, w, h, [168, 194, 218], [216, 226, 236], 10);
      // Warm Tbilisi Freedom Square neoclassical facade
      surf.fillRect(x, y + 18, w, h - 18, [202, 186, 162]);
      for (let wx = x + 12; wx < x + w - 12; wx += 18) {
        surf.fillRect(wx, y + 22, 8, 10, [118, 104, 92]);
      }
      // Large crisp 5-Cross Georgian Flag (left-center, completely unclipped!)
      const gx = x + 28;
      const gy = y + 4;
      const gw = 58;
      const gh = 30;
      surf.drawLine(gx, gy, gx, y + h, [68, 66, 62], 1.6);
      surf.fillRect(gx + 1, gy, gw, gh, PAL.white);
      surf.strokeRect(gx + 1, gy, gw, gh, [168, 164, 156], 0.8);
      // Main St. George cross
      surf.fillRect(gx + 1 + gw * 0.5 - 3.5, gy, 7, gh, PAL.crimson);
      surf.fillRect(gx + 1, gy + gh * 0.5 - 3.5, gw, 7, PAL.crimson);
      // 4 Bolnisi corner crosses
      for (const [cx, cy] of [
        [gx + 1 + gw * 0.23, gy + gh * 0.24],
        [gx + 1 + gw * 0.77, gy + gh * 0.24],
        [gx + 1 + gw * 0.23, gy + gh * 0.76],
        [gx + 1 + gw * 0.77, gy + gh * 0.76],
      ] as const) {
        surf.fillRect(cx - 4.2, cy - 1.4, 8.4, 2.8, PAL.crimson);
        surf.fillRect(cx - 1.4, cy - 4.2, 2.8, 8.4, PAL.crimson);
      }
      // Large EU Flag (right-center) with 12-star gold ring
      const ex = x + 114;
      const ey = y + 5;
      const ew = 52;
      const eh = 28;
      surf.drawLine(ex, ey, ex, y + h, [68, 66, 62], 1.6);
      surf.fillRect(ex + 1, ey, ew, eh, [26, 66, 152]);
      const scx = ex + 1 + ew * 0.5;
      const scy = ey + eh * 0.5;
      for (let k = 0; k < 12; k++) {
        const ang = (k / 12) * Math.PI * 2;
        surf.fillCircle(scx + Math.cos(ang) * 8.5, scy + Math.sin(ang) * 8.5, 1.35, [248, 212, 62]);
      }
      // Varied tailored crowd silhouettes along bottom foreground
      const crowd: ReadonlyArray<[number, number, RGB]> = [
        [x + 18, 15, [54, 62, 78]], [x + 42, 16, [136, 48, 46]], [x + 68, 14, [44, 78, 92]],
        [x + 96, 17, [72, 66, 58]], [x + 132, 15, [48, 56, 74]], [x + 162, 16, [122, 82, 48]],
        [x + 190, 14, [58, 74, 64]], [x + 214, 15, [46, 54, 68]],
      ];
      for (const [cx, ch, cc] of crowd) {
        drawTailoredFigure(surf, cx, y + h + 2, ch, cc);
      }
      break;
    }

    case 'crete': {
      // Aegean Sea + rocky Crete cliffs + Coast Guard bow + migrant raft + bright rescue-orange lifebuoy
      surf.fillVertGradient(x, y, w, h, [172, 208, 232], [220, 236, 246], 10);
      // Rocky Crete limestone cliffs left
      surf.fillPolygon([[x, y + 26], [x, y + 10], [x + 34, y + 12], [x + 62, y + 20], [x + 78, y + 26]], [198, 178, 148]);
      // Deep Mediterranean sea
      surf.fillRect(x, y + 24, w, h - 24, [38, 94, 138]);
      for (let wy = y + 27; wy < y + h; wy += 5) {
        surf.drawLine(x + 8, wy, x + w - 8, wy, [118, 168, 204], 1.0, 0.5);
      }
      // Greek Coast Guard / Frontex patrol bow (right)
      surf.fillPolygon([[x + 142, y + 29], [x + 226, y + 29], [x + 226, y + 19], [x + 156, y + 19]], PAL.white);
      surf.fillRect(x + 168, y + 12, 34, 8, PAL.white);
      surf.fillRect(x + 174, y + 14, 20, 3.5, [42, 82, 128]);
      surf.drawLine(x + 150, y + 24, x + 222, y + 24, [26, 92, 166], 2.2);
      // Dark inflatable raft (left-center)
      surf.fillRoundRect(x + 76, y + 26, 48, 8, 4, [52, 56, 62]);
      // Bright rescue-orange lifebuoy ring prominent in foreground
      const lx = x + 64;
      const ly = y + 29;
      surf.strokeCircle(lx, ly, 7.5, [238, 102, 34], 3.8);
      surf.fillRect(lx - 8, ly - 1.2, 3, 2.4, PAL.white);
      surf.fillRect(lx + 5, ly - 1.2, 3, 2.4, PAL.white);
      surf.fillRect(lx - 1.2, ly - 8, 2.4, 3, PAL.white);
      surf.fillRect(lx - 1.2, ly + 5, 2.4, 3, PAL.white);
      break;
    }

    case 'copa': {
      // Floodlit Estadio Centenario night match + gleaming gold Copa Libertadores trophy + emerald/gold confetti
      surf.fillVertGradient(x, y, w, h, [16, 30, 56], [30, 58, 92], 10);
      // Stadium bowl + pitch
      surf.fillRect(x, y + 29, w, h - 29, [38, 118, 68]);
      surf.fillRect(x, y + 22, w, 8, [46, 56, 74]);
      // Stadium floodlight towers left & right with subtle light beams
      for (const fx of [x + 26, x + w - 26]) {
        surf.fillRect(fx - 2, y + 7, 4, 18, [132, 144, 162]);
        surf.fillRect(fx - 8, y + 5, 16, 4, [248, 246, 224]);
      }
      // Gleaming Gold Copa Libertadores Trophy (center)
      const cx = x + w * 0.5;
      // Wood base pedestal
      surf.fillRect(cx - 13, y + 27, 26, 13, [118, 72, 38]);
      surf.fillRect(cx - 11, y + 29, 22, 3, [212, 178, 76]);
      surf.fillRect(cx - 11, y + 34, 22, 3, [212, 178, 76]);
      // Silver/gold stem & cup + iconic globe top
      surf.fillPolygon([[cx - 4, y + 27], [cx + 4, y + 27], [cx + 8, y + 18], [cx - 8, y + 18]], [226, 194, 88]);
      surf.fillCircle(cx, y + 13, 8.5, [238, 204, 84]);
      surf.strokeCircle(cx, y + 13, 8.5, [186, 146, 42], 1.1);
      // Trophy handles
      surf.strokeCircle(cx - 10, y + 18, 4.2, [226, 194, 88], 1.6);
      surf.strokeCircle(cx + 10, y + 18, 4.2, [226, 194, 88], 1.6);
      // Palmeiras emerald green & gold confetti burst
      const confetti: ReadonlyArray<[number, number, RGB]> = [
        [x + 56, y + 10, [48, 188, 102]], [x + 74, y + 16, [246, 210, 74]], [x + 88, y + 9, [255, 255, 255]],
        [x + 150, y + 11, [48, 188, 102]], [x + 168, y + 17, [246, 210, 74]], [x + 182, y + 10, [255, 255, 255]],
        [x + 64, y + 24, [48, 188, 102]], [x + 172, y + 25, [48, 188, 102]],
      ];
      for (const [px, py, pc] of confetti) {
        surf.fillRect(px, py, 3.6, 2.2, pc);
      }
      break;
    }

    case 'sa_funeral': {
      // Eastern Cape rolling hills + FULL 6-COLOR SOUTH AFRICAN FLAG AT HALF-MAST + wreath & mourners
      surf.fillVertGradient(x, y, w, h, [188, 206, 222], [228, 234, 240], 10);
      // Rolling Eastern Cape green hills
      surf.fillPolygon([[x, y + h], [x, y + 26], [x + 58, y + 18], [x + 138, y + 24], [x + 196, y + 17], [x + w, y + 23], [x + w, y + h]], [116, 146, 102]);
      surf.fillPolygon([[x, y + h], [x, y + 32], [x + 82, y + 26], [x + 166, y + 31], [x + w, y + 27], [x + w, y + h]], [86, 118, 76]);
      // Flagpole + FULL 6-COLOR SOUTH AFRICAN FLAG AT HALF-MAST (center-left)
      const fx = x + 68;
      const fy = y + 11; // half-mast below pole tip y+3
      const fw = 46;
      const fh = 24;
      surf.drawLine(fx, y + 3, fx, y + h, [62, 66, 72], 1.8);
      surf.fillCircle(fx, y + 3, 1.8, [196, 162, 54]);
      // Top red band, bottom blue band
      surf.fillRect(fx + 1, fy, fw, fh * 0.5, [212, 46, 44]);
      surf.fillRect(fx + 1, fy + fh * 0.5, fw, fh * 0.5, [28, 62, 144]);
      // White fimbriation Y
      surf.fillPolygon([
        [fx + 1, fy], [fx + 10, fy], [fx + 22, fy + fh * 0.34], [fx + 1 + fw, fy + fh * 0.34],
        [fx + 1 + fw, fy + fh * 0.66], [fx + 22, fy + fh * 0.66], [fx + 10, fy + fh], [fx + 1, fy + fh],
      ], PAL.white);
      // Green central Y
      surf.fillPolygon([
        [fx + 1, fy + 2], [fx + 8, fy + 2], [fx + 20, fy + fh * 0.40], [fx + 1 + fw, fy + fh * 0.40],
        [fx + 1 + fw, fy + fh * 0.60], [fx + 20, fy + fh * 0.60], [fx + 8, fy + fh - 2], [fx + 1, fy + fh - 2],
      ], [24, 128, 72]);
      // Gold triangle fimbriation + Black hoist triangle
      surf.fillPolygon([[fx + 1, fy + 4], [fx + 14, fy + fh * 0.5], [fx + 1, fy + fh - 4]], [244, 192, 34]);
      surf.fillPolygon([[fx + 1, fy + 6.5], [fx + 10.5, fy + fh * 0.5], [fx + 1, fy + fh - 6.5]], [24, 24, 26]);
      // Floral wreath & solemn mourners on right
      surf.strokeCircle(x + 148, y + 32, 6.5, [54, 114, 66], 2.8);
      for (const [wx, wy] of [[x + 148, y + 25.5], [x + 154, y + 32], [x + 148, y + 38.5], [x + 142, y + 32]] as const) {
        surf.fillCircle(wx, wy, 1.5, PAL.white);
      }
      drawTailoredFigure(surf, x + 178, y + h, 19, [36, 38, 44]);
      drawTailoredFigure(surf, x + 194, y + h, 18, [44, 46, 54]);
      drawTailoredFigure(surf, x + 210, y + h, 19, [32, 34, 40]);
      break;
    }

    case 'macys': {
      // Bright clear NYC Saturday sky + Art Deco Manhattan spires + GIANT BOLD CRIMSON "100" BALLOON + colorful balloons & confetti (zero crowd pawns)
      surf.fillVertGradient(x, y, w, h, [142, 192, 232], [208, 232, 248], 10);
      // Art Deco Midtown Manhattan skyline (Chrysler + Empire silhouettes)
      const towers: ReadonlyArray<[number, number, number, RGB]> = [
        [x + 8, 18, 22, [128, 146, 166]],
        [x + 28, 20, 30, [104, 124, 146]],
        [x + 50, 16, 25, [118, 138, 158]],
        [x + 154, 18, 26, [112, 132, 154]],
        [x + 176, 22, 33, [94, 114, 136]],
        [x + 202, 20, 24, [118, 136, 156]],
      ];
      for (const [bx, bw, bh, bc] of towers) {
        surf.fillRect(bx, y + h - bh, bw, bh, bc);
      }
      // Empire spire
      surf.fillRect(x + 184, y + 4, 6, 8, [94, 114, 136]);
      surf.drawLine(x + 187, y + 1, x + 187, y + 6, [74, 92, 112], 1.2);
      // Companion teal & gold parade balloons
      surf.drawLine(x + 76, y + 26, x + 76, y + h, [126, 136, 148], 0.9);
      surf.fillEllipse(x + 76, y + 21, 11, 9, [42, 156, 148]);
      surf.drawLine(x + 162, y + 24, x + 162, y + h, [126, 136, 148], 0.9);
      surf.fillEllipse(x + 162, y + 19, 10, 8.5, [238, 184, 46]);
      // Giant Center Crimson "100" Centennial Balloon
      const cx = x + 118;
      const cy = y + 19;
      surf.drawLine(cx - 8, cy + 12, cx - 12, y + h, [102, 112, 124], 1.0);
      surf.drawLine(cx + 8, cy + 12, cx + 12, y + h, [102, 112, 124], 1.0);
      surf.fillEllipse(cx, cy, 28, 15, PAL.crimson);
      surf.fillEllipse(cx - 7, cy - 5, 11, 4.5, [212, 74, 68], 0.55);
      drawText(surf, '100', cx, cy - 7.5, { face: 'bold', size: 15.8, sx: 1.0, tracking: 0.04, color: PAL.white }, 48, 'center');
      // Crisp floating festive confetti
      for (const [px, py, pc] of [
        [x + 56, y + 8, [238, 184, 46]], [x + 92, y + 6, [255, 255, 255]],
        [x + 148, y + 8, [238, 86, 62]], [x + 178, y + 13, [255, 255, 255]],
        [x + 102, y + 36, [238, 184, 46]], [x + 136, y + 35, [42, 156, 148]],
      ] as ReadonlyArray<[number, number, RGB]>) {
        surf.fillRect(px, py, 3.2, 2.2, pc);
      }
      break;
    }
  }

  surf.popClip();
}

// ============================================================================
// PART 6 — EQUIRECTANGULAR WORLD MAP & LEADER-LINE PIN RENDERER
// ============================================================================

const MAP_LON_MIN = -132;
const MAP_LON_MAX = 176;
const MAP_LAT_MIN = -64;
const MAP_LAT_MAX = 72;

interface MapAudit {
  pins: number;
  minDist: number;
  minEdge: number;
  collisions: number;
  clipped: number;
}

function renderWorldMap(surf: Surface, x: number, y: number, w: number, h: number): MapAudit {
  surf.pushClip(x, y, w, h);
  surf.fillRect(x, y, w, h, PAL.ocean);

  const project = (lat: number, lon: number): [number, number] => {
    const px = x + ((lon - MAP_LON_MIN) / (MAP_LON_MAX - MAP_LON_MIN)) * w;
    const py = y + ((MAP_LAT_MAX - lat) / (MAP_LAT_MAX - MAP_LAT_MIN)) * h;
    return [px, py];
  };

  // Subtle equirectangular graticule lines
  for (const lat of [-30, 0, 30, 60]) {
    const [, py] = project(lat, 0);
    surf.drawLine(x, py, x + w, py, [196, 212, 222], 0.7, 0.7);
  }
  for (const lon of [-90, -30, 30, 90, 150]) {
    const [px] = project(0, lon);
    surf.drawLine(px, y, px, y + h, [196, 212, 222], 0.7, 0.7);
  }

  // World landmass polygons
  for (const poly of WORLD_POLYGONS) {
    const pts: Pt[] = poly.map(([lat, lon]) => project(lat, lon));
    surf.fillPolygon(pts, PAL.land);
    surf.drawPolyline(pts, PAL.landBorder, 0.7, 0.75, true);
  }

  // Compute pin badge positions from exact lat/lon + clean leader offsets
  const badgeR = 5.4;
  const edgePad = badgeR + 4.0;
  const placed: Array<{ id: number; gx: number; gy: number; bx: number; by: number }> = [];

  for (const pin of MAP_PINS) {
    const [gx, gy] = project(pin.lat, pin.lon);
    const bx = clamp(gx + pin.dx, x + edgePad, x + w - edgePad);
    const by = clamp(gy + pin.dy, y + edgePad, y + h - edgePad);
    placed.push({ id: pin.id, gx, gy, bx, by });
  }

  // Draw crisp leader lines & exact geographic dots first
  for (const p of placed) {
    surf.drawLine(p.gx, p.gy, p.bx, p.by, [74, 62, 58], 0.95, 0.88);
    surf.fillCircle(p.gx, p.gy, 2.0, PAL.inkDark);
  }

  // Draw numbered crimson circular badges with crisp white halos
  for (const p of placed) {
    surf.fillCircle(p.bx, p.by, badgeR + 1.0, PAL.white);
    surf.fillCircle(p.bx, p.by, badgeR, PAL.crimson);
    const label = String(p.id);
    const sz = p.id >= 10 ? 7.4 : 8.2;
    drawText(surf, label, p.bx, p.by - sz * 0.44, { face: 'bold', size: sz, sx: 0.96, tracking: 0.01, color: PAL.white }, 10, 'center');
  }

  surf.popClip();
  surf.strokeRect(x, y, w, h, PAL.ruleMid, 1);

  // Programmatic pin separation & border clearance audit
  let minDist = Infinity;
  let collisions = 0;
  let minEdge = Infinity;
  let clipped = 0;
  for (let i = 0; i < placed.length; i++) {
    const a = placed[i];
    const edge = Math.min(a.bx - x, x + w - a.bx, a.by - y, y + h - a.by) - (badgeR + 1.0);
    if (edge < minEdge) minEdge = edge;
    if (edge < 0) clipped++;
    for (let j = i + 1; j < placed.length; j++) {
      const b = placed[j];
      const d = Math.hypot(a.bx - b.bx, a.by - b.by);
      if (d < minDist) minDist = d;
      if (d < (badgeR + 1.0) * 2) collisions++;
    }
  }

  return {
    pins: placed.length,
    minDist: Math.round(minDist * 10) / 10,
    minEdge: Math.round(minEdge * 10) / 10,
    collisions,
    clipped,
  };
}

// ============================================================================
// PART 7 — TIER BADGES & 7-BAND BROADSHEET PAGE COMPOSITOR
// ============================================================================

function tierStyle(tier: Tier): { bg: RGB; fg: RGB } {
  switch (tier) {
    case 'OFFICIAL':  return { bg: PAL.navy, fg: PAL.white };
    case 'CONFIRMED': return { bg: PAL.green, fg: PAL.white };
    case 'REPORTED':  return { bg: PAL.amber, fg: PAL.white };
    case 'CLAIM':     return { bg: PAL.crimson, fg: PAL.white };
  }
}

function drawTierBadge(surf: Surface, tier: Tier, rightX: number, y: number, h = 11.5, alignLeft = false): number {
  const st = tierStyle(tier);
  const sz = 7.4;
  const tw = measureText(tier, 'bold', sz, 0.96, 0.045);
  const padX = 5.0;
  const bw = Math.ceil(tw + padX * 2);
  const bx = alignLeft ? rightX : rightX - bw;
  surf.fillRoundRect(bx, y, bw, h, 2.0, st.bg);
  drawText(surf, tier, bx + bw * 0.5, y + (h - sz * 0.82) * 0.5, { face: 'bold', size: sz, sx: 0.96, tracking: 0.045, color: st.fg }, bw - 2, 'center');
  return bw;
}

function renderBroadsheet(surf: Surface, stats: EditionStats): {
  mapAudit: MapAudit;
  headlineAudit: string[];
  digestMinSx: number;
  digestMaxX: number;
} {
  // ---------------- BAND 1: CLASSIC BROADSHEET NAMEPLATE (y=8..40) ----------------
  drawText(surf, 'THE SATURDAY WORLD', MARGIN_X, 9, {
    face: 'serif',
    size: 26.5,
    sx: 1.02,
    tracking: 0.04,
    color: PAL.inkDark,
  }, 600);

  const metaLine = `${stats.totalStories} STORIES  •  ${Object.keys(stats.regionCounts).length} REGIONS  •  ${stats.sceneCount} SCENES`;
  drawText(surf, metaLine, MARGIN_X + CONTENT_W, 19.5, {
    face: 'bold',
    size: 10.6,
    sx: 0.98,
    tracking: 0.045,
    color: PAL.inkSoft,
  }, 360, 'right');

  surf.fillRect(MARGIN_X, 37, CONTENT_W, 2.0, PAL.ruleDark);
  surf.fillRect(MARGIN_X, 40, CONTENT_W, 0.9, PAL.ruleMid);

  // ---------------- BAND 2: DOMINANT CENTERED SERIF DATE (y=41..73) ----------------
  const dateText = 'SATURDAY 28 NOVEMBER 2026';
  const dateSize = 29.0;
  const dateW = measureText(dateText, 'serif', dateSize, 1.02, 0.042);
  const dateCx = CANVAS_W * 0.5;
  drawText(surf, dateText, dateCx, 43.5, {
    face: 'serif',
    size: dateSize,
    sx: 1.02,
    tracking: 0.042,
    color: PAL.inkDark,
  }, CONTENT_W - 80, 'center');

  // Flanking horizontal double rules beside date
  const flankGap = 14;
  const leftFlankEnd = Math.floor(dateCx - dateW * 0.5 - flankGap);
  const rightFlankStart = Math.ceil(dateCx + dateW * 0.5 + flankGap);
  if (leftFlankEnd > MARGIN_X + 10) {
    surf.fillRect(MARGIN_X, 55, leftFlankEnd - MARGIN_X, 1.4, PAL.ruleDark);
    surf.fillRect(MARGIN_X, 59, leftFlankEnd - MARGIN_X, 0.9, PAL.ruleMid);
  }
  if (rightFlankStart < MARGIN_X + CONTENT_W - 10) {
    surf.fillRect(rightFlankStart, 55, MARGIN_X + CONTENT_W - rightFlankStart, 1.4, PAL.ruleDark);
    surf.fillRect(rightFlankStart, 59, MARGIN_X + CONTENT_W - rightFlankStart, 0.9, PAL.ruleMid);
  }
  surf.fillRect(MARGIN_X, 72.5, CONTENT_W, 1.0, PAL.ruleDark);

  // ---------------- BAND 3: SUMMARY DECK + 6-NODE UTC STRIP (y=74..108) ----------------
  const deckText = 'KMT retains Taipei as nuclear revival passes  •  Afghan school blast kills 10  •  Liberals end Labor rule in Victoria';
  drawText(surf, deckText, CANVAS_W * 0.5, 75.5, {
    face: 'bold',
    size: 10.6,
    sx: 0.98,
    tracking: 0.036,
    color: PAL.crimsonDark,
  }, CONTENT_W - 12, 'center');

  // Slim 6-node SATURDAY UTC strip
  const utcY = 90;
  const utcH = 18;
  surf.fillRect(MARGIN_X, utcY, CONTENT_W, utcH, PAL.paperWarm);
  surf.strokeRect(MARGIN_X, utcY, CONTENT_W, utcH, PAL.ruleSoft, 0.9);
  surf.fillRect(MARGIN_X, utcY, 88, utcH, PAL.crimson);
  drawText(surf, 'SATURDAY UTC', MARGIN_X + 44, utcY + 4.5, {
    face: 'bold',
    size: 9.0,
    sx: 0.96,
    tracking: 0.04,
    color: PAL.white,
  }, 82, 'center');

  const utcAreaX = MARGIN_X + 94;
  const utcAreaW = CONTENT_W - 102;
  const nodeRuns = UTC_STRIP_NODES.map((n) => [
    { text: `${n.time} `, face: 'bold' as FontFace, color: PAL.crimsonDark, sx: 0.97 },
    { text: n.label, face: 'body' as FontFace, color: PAL.ink, sx: 0.97 },
  ]);
  const nodeWidths = nodeRuns.map((r) => measureRuns(r, 9.4));
  const totalNodeW = nodeWidths.reduce((a, b) => a + b, 0);
  const gapBetween = (utcAreaW - totalNodeW) / (UTC_STRIP_NODES.length - 1);
  let nx = utcAreaX;
  for (let i = 0; i < UTC_STRIP_NODES.length; i++) {
    drawRuns(surf, nodeRuns[i], nx, utcY + 4.2, 9.4);
    if (i < UTC_STRIP_NODES.length - 1) {
      const dotX = nx + nodeWidths[i] + gapBetween * 0.5;
      surf.fillCircle(dotX, utcY + utcH * 0.5, 1.3, PAL.slateLight);
    }
    nx += nodeWidths[i] + gapBetween;
  }

  // ---------------- BAND 4: DOMINANT TAIWAN HERO + TALL WORLD MAP (y=113..281) ----------------
  const band4Y = 113;
  const band4H = 168;
  const heroW = 658;
  const mapPanelX = MARGIN_X + heroW + 8;
  const mapPanelW = CONTENT_W - heroW - 8; // 330 px

  // Hero outer white frame
  surf.fillRect(MARGIN_X, band4Y, heroW, band4H, PAL.white);
  surf.strokeRect(MARGIN_X, band4Y, heroW, band4H, PAL.ruleMid, 1);

  // Left Taiwan layered illustration (294 x 156 px)
  const heroArtX = MARGIN_X + 6;
  const heroArtY = band4Y + 6;
  const heroArtW = 294;
  const heroArtH = band4H - 12;
  drawHeroTaiwanScene(surf, heroArtX, heroArtY, heroArtW, heroArtH);

  // Center Taiwan election panel (REV13 FIX #2: De-cluttered, zero redundant "53.7% Chiang:", clean rule clearance!)
  const hcX = heroArtX + heroArtW + 10;
  const hcW = heroW - (heroArtW + 22); // 342 px

  // Kicker + time + CONFIRMED pill
  drawRuns(surf, [
    { text: HERO_STORY.kicker, face: 'bold', color: PAL.crimson, sx: 0.98 },
    { text: `  •  ${HERO_STORY.timeNote}`, face: 'body', color: PAL.slate, sx: 0.96 },
  ], hcX, band4Y + 7.5, 8.9, hcW - 72);
  drawTierBadge(surf, HERO_STORY.tier, hcX + hcW, band4Y + 6, 11.5);

  // Giant Mixed-Case Heavy Serif Headline (commanding ~76% fill for 300px punch)
  const heroHlSize = 26.8;
  const h1W1 = drawText(surf, HERO_STORY.headline[0], hcX, band4Y + 19, {
    face: 'serif',
    size: heroHlSize,
    sx: 1.05,
    tracking: 0.036,
    color: PAL.inkDark,
  }, hcW);
  const h1W2 = drawText(surf, HERO_STORY.headline[1], hcX, band4Y + 44.5, {
    face: 'serif',
    size: heroHlSize,
    sx: 1.05,
    tracking: 0.036,
    color: PAL.inkDark,
  }, hcW);

  const headlineAudit: string[] = [];
  headlineAudit.push(`#1:${Math.round((Math.max(h1W1, h1W2) / hcW) * 1000) / 10}%@${heroHlSize}px`);

  // 22-Seat Bar Header + 22 Segmented Blocks
  const seatHdrY = band4Y + 72.5;
  drawText(surf, HERO_STORY.seatLabel, hcX, seatHdrY, {
    face: 'bold',
    size: 8.6,
    sx: 0.97,
    tracking: 0.038,
    color: PAL.inkSoft,
  }, 178);
  const seatRuns: TextRun[] = [
    { text: 'KMT 11', face: 'bold', color: PAL.navy, sx: 0.97 },
    { text: ' • ', face: 'body', color: PAL.slateLight, sx: 0.96 },
    { text: 'Indep. 1', face: 'bold', color: PAL.slate, sx: 0.97 },
    { text: ' • ', face: 'body', color: PAL.slateLight, sx: 0.96 },
    { text: 'DPP 10', face: 'bold', color: PAL.green, sx: 0.97 },
  ];
  drawRuns(surf, seatRuns, hcX + hcW - measureRuns(seatRuns, 8.6), seatHdrY, 8.6);

  const segY = band4Y + 83;
  const segH = 7.5;
  const segGap = 2.0;
  const segW = (hcW - segGap * 21) / 22;
  for (let i = 0; i < 22; i++) {
    const col = i < 11 ? PAL.navy : i === 11 ? [136, 144, 154] as RGB : PAL.green;
    surf.fillRoundRect(hcX + i * (segW + segGap), segY, segW, segH, 1.2, col);
  }

  // Restored Two-Tone Vote Bar (Chiang KMT 53.7% vs Shen DPP 45.7%)
  const vBarY = band4Y + 94;
  const vBarH = 15.0;
  const leftFrac = 53.7 / (53.7 + 45.7);
  const leftW = Math.round(hcW * leftFrac) - 1;
  const rightW = hcW - leftW - 2;
  surf.fillRoundRect(hcX, vBarY, leftW, vBarH, 2.0, PAL.navy);
  surf.fillRoundRect(hcX + leftW + 2, vBarY, rightW, vBarH, 2.0, PAL.green);
  drawText(surf, HERO_STORY.voteLeft, hcX + 6, vBarY + 3.0, {
    face: 'bold',
    size: 9.2,
    sx: 0.97,
    tracking: 0.036,
    color: PAL.white,
  }, leftW - 10);
  drawText(surf, HERO_STORY.voteRight, hcX + hcW - 6, vBarY + 3.0, {
    face: 'bold',
    size: 9.2,
    sx: 0.97,
    tracking: 0.036,
    color: PAL.white,
  }, rightW - 10, 'right');

  // Calm, uncondensed, generously spaced Prop. 22 / PLA dek (2 lines)
  const dekLines = wrapTextLines(HERO_STORY.dek, hcW, 'body', 9.3, 0.96, 0.042);
  let curY = band4Y + 114;
  for (const line of dekLines.slice(0, 2)) {
    drawText(surf, line, hcX, curY, { face: 'body', size: 9.3, sx: 0.96, tracking: 0.042, color: PAL.ink }, hcW);
    curY += 12.0;
  }

  // Clean hairline divider well clear of line-2 descenders
  const divY = curY + 2.2;
  surf.fillRect(hcX, divY, hcW, 0.8, PAL.ruleHair);

  // Non-redundant crimson hard-fact stat callout (ZERO "53.7% Chiang:" repeat!)
  const statY = divY + 4.0;
  drawStatCallout(surf, HERO_STORY.statPrefix, HERO_STORY.statBody, hcX, statY, hcW, 9.1, 11.2, 2, 0.96);

  // Subtle source footer anchored cleanly at bottom-right of center panel
  drawText(surf, HERO_STORY.source, hcX + hcW, band4Y + band4H - 12.5, {
    face: 'body',
    size: 8.4,
    sx: 0.96,
    tracking: 0.038,
    color: PAL.slate,
  }, hcW, 'right');

  // Right Panel: WHERE IT HAPPENED Tall Equirectangular World Map
  surf.fillRect(mapPanelX, band4Y, mapPanelW, band4H, PAL.white);
  surf.strokeRect(mapPanelX, band4Y, mapPanelW, band4H, PAL.ruleMid, 1);
  drawText(surf, 'WHERE IT HAPPENED', mapPanelX + 7, band4Y + 6.5, {
    face: 'bold',
    size: 9.2,
    sx: 0.97,
    tracking: 0.04,
    color: PAL.crimson,
  }, 165);
  drawText(surf, '13 SCENES • COORD PINS', mapPanelX + mapPanelW - 7, band4Y + 7.0, {
    face: 'body',
    size: 8.2,
    sx: 0.96,
    tracking: 0.038,
    color: PAL.slate,
  }, 150, 'right');

  const mapAudit = renderWorldMap(surf, mapPanelX + 6, band4Y + 19, mapPanelW - 12, 108);

  // Clean 3-line uncondensed City Key beneath map
  const keyLines = [
    '1 Taipei • 2 Kunar • 3 Melbourne • 4 Moe Bye • 5 Moscow',
    '6 Riyadh • 7 Falklands • 8 L.A. • 9 Tbilisi • 10 Crete',
    '11 Montevideo • 12 E. Cape • 13 New York',
  ];
  for (let i = 0; i < keyLines.length; i++) {
    drawText(surf, keyLines[i], mapPanelX + 7, band4Y + 131 + i * 11.2, {
      face: 'body',
      size: 8.6,
      sx: 0.96,
      tracking: 0.038,
      color: PAL.inkSoft,
    }, mapPanelW - 14);
  }

  // ---------------- SECTION EYEBROW: WORLD PICTURE DESK (y=285..296) ----------------
  const deskLabel = 'WORLD PICTURE DESK';
  const deskW = drawText(surf, deskLabel, MARGIN_X, 285.5, {
    face: 'bold',
    size: 9.8,
    sx: 0.98,
    tracking: 0.048,
    color: PAL.crimson,
  });
  surf.fillRect(MARGIN_X + deskW + 8, 290.5, CONTENT_W - deskW - 8, 0.9, PAL.ruleMid);

  // ---------------- BAND 5: UNIFORM 4x3 PICTURE-STORY GRID (y=298..786) ----------------
  const gridY0 = 298;
  const cols = 4;
  const cardGapX = 8;
  const cardGapY = 7;
  const cardW = (CONTENT_W - cardGapX * (cols - 1)) / cols; // 243 px exact
  const cardH = 158;

  for (let idx = 0; idx < GRID_STORIES.length; idx++) {
    const st = GRID_STORIES[idx];
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx = MARGIN_X + col * (cardW + cardGapX);
    const cy = gridY0 + row * (cardH + cardGapY);

    // Clean white card with crisp 1px border
    surf.fillRect(cx, cy, cardW, cardH, PAL.white);
    surf.strokeRect(cx, cy, cardW, cardH, PAL.ruleMid, 1);

    // Top unobstructed layered illustration (241 x 42 px)
    const artX = cx + 1;
    const artY = cy + 1;
    const artW = cardW - 2;
    const artH = 42;
    drawGridArt(surf, st.artKey, artX, artY, artW, artH);
    surf.fillRect(artX, artY + artH, artW, 0.8, PAL.ruleSoft);

    // Crisp crimson circle pin badge top-left of art
    const pinCx = artX + 9.5;
    const pinCy = artY + 9.5;
    surf.fillCircle(pinCx, pinCy, 6.8, PAL.white);
    surf.fillCircle(pinCx, pinCy, 5.8, PAL.crimson);
    const numSz = st.id >= 10 ? 7.6 : 8.5;
    drawText(surf, String(st.id), pinCx, pinCy - numSz * 0.44, {
      face: 'bold',
      size: numSz,
      sx: 0.96,
      tracking: 0.01,
      color: PAL.white,
    }, 10, 'center');

    // Compact dark region pill top-right of art (ZERO verification badges on art!)
    const regSz = 7.4;
    const regTW = measureText(st.region, 'bold', regSz, 0.96, 0.042);
    const regW = Math.ceil(regTW + 8);
    surf.fillRoundRect(artX + artW - regW - 3, artY + 3, regW, 11.2, 2.0, PAL.regionTag, 0.90);
    drawText(surf, st.region, artX + artW - regW * 0.5 - 3, artY + 5.1, {
      face: 'bold',
      size: regSz,
      sx: 0.96,
      tracking: 0.042,
      color: PAL.white,
    }, regW - 2, 'center');

    // Inner text column
    const tx = cx + 7;
    const tw = cardW - 14; // 229 px

    // Wide open 2-line Mixed-Case Bold Headline — tuned cleanly to fill ~80-90% of tw for maximum 300px punch!
    const [hl1, hl2] = st.headline;
    let hlSize = 20.6;
    const hlSx = 1.05;
    const hlTrack = 0.034;
    const maxLineWAt = (sz: number) => Math.max(
      measureText(hl1, 'bold', sz, hlSx, hlTrack),
      measureText(hl2, 'bold', sz, hlSx, hlTrack),
    );
    while (hlSize > 16.8 && maxLineWAt(hlSize) > tw * 0.91) {
      hlSize = Math.round((hlSize - 0.2) * 10) / 10;
    }
    const maxHlW = maxLineWAt(hlSize);
    headlineAudit.push(`#${st.id}:${Math.round((maxHlW / tw) * 1000) / 10}%@${hlSize}px`);

    const hlY1 = cy + 45.0;
    const hlPitch = Math.max(18.2, hlSize * 0.98);
    drawText(surf, hl1, tx, hlY1, { face: 'bold', size: hlSize, sx: hlSx, tracking: hlTrack, color: PAL.inkDark }, tw);
    drawText(surf, hl2, tx, hlY1 + hlPitch, { face: 'bold', size: hlSize, sx: hlSx, tracking: hlTrack, color: PAL.inkDark }, tw);

    // Calm uncondensed 2-line Editorial Sans Summary (sx=0.96, generous breathing room!)
    const sumY0 = cy + 89.5;
    const sumSize = 9.2;
    const sumPitch = 11.4;
    const sumLines = wrapTextLines(st.summary, tw, 'body', sumSize, 0.96, 0.042);
    const drawnSumLines = Math.min(2, sumLines.length);
    for (let li = 0; li < drawnSumLines; li++) {
      const lineStr = li === 1 && sumLines.length > 2 ? sumLines.slice(1).join(' ') : sumLines[li];
      drawText(surf, lineStr, tx, sumY0 + li * sumPitch, {
        face: 'body',
        size: sumSize,
        sx: 0.96,
        tracking: 0.042,
        color: PAL.ink,
      }, tw);
    }

    // Dynamic 4.5px breathing gap below summary -> ZERO vertical holes (fixes #13 gap completely!)
    const statY0 = sumY0 + drawnSumLines * sumPitch + 4.2;
    drawStatCallout(surf, st.statPrefix, st.statBody, tx, statY0, tw, 9.0, 11.0, 2, 0.96);

    // Crisp bottom card footer (timestamp + source left, tier badge right)
    const footY = cy + cardH - 16.5;
    surf.fillRect(tx, footY - 2.5, tw, 0.7, PAL.ruleHair);
    const badgeW = drawTierBadge(surf, st.tier, tx + tw, footY + 1.0, 11.2);
    const metaMaxW = tw - badgeW - 5;
    drawRuns(surf, [
      { text: st.timeStamp, face: 'bold', color: st.timeIsUtc ? PAL.crimson : PAL.inkSoft, sx: 0.95 },
      { text: ' • ', face: 'body', color: PAL.slateLight, sx: 0.95 },
      { text: st.source, face: 'body', color: PAL.slate, sx: 0.95 },
    ], tx, footY + 2.2, 8.4, metaMaxW);
  }

  // ---------------- BAND 6: SPACIOUS NUMBERED 3-COLUMN DIGEST (y=791..945) ----------------
  const digHdrY = 791.5;
  const digTitle = 'ALSO ON SATURDAY — 27 MORE STORIES';
  const digTW = drawText(surf, digTitle, MARGIN_X, digHdrY, {
    face: 'bold',
    size: 9.8,
    sx: 0.98,
    tracking: 0.045,
    color: PAL.crimson,
  });
  surf.fillRect(MARGIN_X + digTW + 8, digHdrY + 5, CONTENT_W - digTW - 8, 0.9, PAL.ruleMid);

  const digY0 = 805.5;
  const digRowH = 15.4; // 1.66x leading for 9.3px calm uncondensed sans!
  const digGutter = 18;
  const digColW = (CONTENT_W - digGutter * 2) / 3; // 320 px exact
  const digTextW = digColW - 4; // Guaranteed >= 13px clear to gutter center rule!
  let digestMinSx = 1.0;
  let digestMaxX = 0;

  // Clean vertical hairline column rules centered in the 18px gutters
  for (let c = 1; c < 3; c++) {
    const rx = MARGIN_X + c * digColW + (c - 1) * digGutter + digGutter * 0.5;
    surf.fillRect(rx, digY0 + 1, 0.9, digRowH * 9 - 2, PAL.ruleSoft);
  }

  for (let i = 0; i < DIGEST_STORIES.length; i++) {
    const d = DIGEST_STORIES[i];
    const col = Math.floor(i / 9);
    const row = i % 9;
    const x0 = MARGIN_X + col * (digColW + digGutter);
    const y0 = digY0 + row * digRowH;

    if (row > 0) {
      surf.fillRect(x0, y0 - 1.5, digColW - 2, 0.6, PAL.ruleHair);
    }

    const rowSize = 9.2;
    const baseSx = 0.95;

    // Crimson item number 14..40 on left
    const numStr = String(d.id);
    drawText(surf, numStr, x0, y0 + 2.2, {
      face: 'bold',
      size: 8.9,
      sx: 0.95,
      tracking: 0.02,
      color: PAL.crimson,
    }, 16);

    const contentX = x0 + 16.5;
    let availW = digTextW - 16.5;

    // Optional right-aligned crimson UTC stamp (Kamchatka 13:15 UTC, All Blacks 16:40 UTC)
    if (d.utc) {
      const utcW = drawText(surf, d.utc, x0 + digTextW, y0 + 2.2, {
        face: 'bold',
        size: 8.6,
        sx: 0.95,
        tracking: 0.025,
        color: PAL.crimson,
      }, 64, 'right');
      availW -= utcW + 5;
    }

    const runs: TextRun[] = [
      { text: `${d.lead} `, face: 'bold', color: PAL.inkDark, sx: baseSx, tracking: 0.034 },
      { text: `${d.text} `, face: 'body', color: PAL.ink, sx: baseSx, tracking: 0.038 },
      { text: d.source, face: 'body', color: PAL.slate, sx: baseSx, tracking: 0.036 },
    ];
    const naturalW = measureRuns(runs, rowSize);
    const usedScale = naturalW > availW ? availW / naturalW : 1.0;
    const effSx = baseSx * usedScale;
    if (effSx < digestMinSx) digestMinSx = effSx;
    const drawnW = drawRuns(surf, runs, contentX, y0 + 2.0, rowSize, availW);
    const relEnd = (contentX - x0) + drawnW;
    if (relEnd > digestMaxX) digestMaxX = relEnd;
  }

  // ---------------- BAND 7: LIGHT 2-PART FOOTER (y=949..1016) ----------------
  surf.fillRect(MARGIN_X, 949, CONTENT_W, 1.0, PAL.ruleDark);

  // Part A: DATE CHECK soft cream box (2 crisp uncondensed lines)
  const dcY = 953;
  const dcH = 36;
  surf.fillRect(MARGIN_X, dcY, CONTENT_W, dcH, PAL.paperSoft);
  surf.strokeRect(MARGIN_X, dcY, CONTENT_W, dcH, PAL.ruleSoft, 0.9);

  // Crimson DATE CHECK badge on Line 1 left
  surf.fillRoundRect(MARGIN_X + 6, dcY + 4.5, 65, 11.8, 2.0, PAL.crimson);
  drawText(surf, 'DATE CHECK', MARGIN_X + 38.5, dcY + 6.4, {
    face: 'bold',
    size: 8.1,
    sx: 0.96,
    tracking: 0.04,
    color: PAL.white,
  }, 60, 'center');

  drawText(surf, DATE_CHECK_LINE1, MARGIN_X + 76, dcY + 5.8, {
    face: 'body',
    size: 8.8,
    sx: 0.95,
    tracking: 0.036,
    color: PAL.ink,
  }, CONTENT_W - 82);

  drawText(surf, DATE_CHECK_LINE2, MARGIN_X + 6, dcY + 20.8, {
    face: 'body',
    size: 8.8,
    sx: 0.95,
    tracking: 0.036,
    color: PAL.ink,
  }, CONTENT_W - 12);

  // Part B: Light Single-Line Colophon + Exact Programmatic 4-Tier Scene Badge Legend
  const colY = 995.5;
  const colophon = `${stats.totalStories} stories • ${Object.keys(stats.regionCounts).length} regions • ${Object.keys(stats.beatCounts).length} beats • ${stats.sceneCount} scenes • All art drawn for this edition`;
  drawText(surf, colophon, MARGIN_X, colY + 2.5, {
    face: 'body',
    size: 8.9,
    sx: 0.96,
    tracking: 0.038,
    color: PAL.inkSoft,
  }, 470);

  // Build legend items right-to-left dynamically from stats.tierCounts
  const legendItems: ReadonlyArray<{ tier: Tier; desc: string }> = [
    { tier: 'OFFICIAL',  desc: `${stats.tierCounts.OFFICIAL}: govt/court` },
    { tier: 'CONFIRMED', desc: `${stats.tierCounts.CONFIRMED}: 2 sources` },
    { tier: 'REPORTED',  desc: `${stats.tierCounts.REPORTED}: 1 source` },
    { tier: 'CLAIM',     desc: `${stats.tierCounts.CLAIM}: hedged` },
  ];

  // Measure total legend width to anchor cleanly right-aligned
  const legSz = 8.6;
  const itemMetrics = legendItems.map((it) => {
    const bw = Math.ceil(measureText(it.tier, 'bold', 7.4, 0.96, 0.045) + 10);
    const dw = measureText(` ${it.desc}`, 'body', legSz, 0.96, 0.036);
    return { ...it, bw, dw };
  });
  const itemGap = 11;
  const totalLegW = itemMetrics.reduce((acc, m) => acc + m.bw + m.dw, 0) + itemGap * (itemMetrics.length - 1);
  let lx = MARGIN_X + CONTENT_W - totalLegW;
  for (const m of itemMetrics) {
    drawTierBadge(surf, m.tier, lx, colY + 1.5, 11.4, true);
    drawText(surf, ` ${m.desc}`, lx + m.bw, colY + 2.6, {
      face: 'body',
      size: legSz,
      sx: 0.96,
      tracking: 0.036,
      color: PAL.inkSoft,
    });
    lx += m.bw + m.dw + itemGap;
  }

  return {
    mapAudit,
    headlineAudit,
    digestMinSx: Math.round(digestMinSx * 1000) / 1000,
    digestMaxX: Math.round(digestMaxX * 10) / 10,
  };
}

// Optional filled typography proof strip (ALPHABET_STRIP=1)
function renderAlphabetStrip(): Buffer {
  const w = 960;
  const h = 230;
  const s = new Surface(w, h, PAL.paper);
  const rows: ReadonlyArray<{ label: string; face: FontFace; text: string; size: number }> = [
    { label: 'SERIF U', face: 'serif', size: 22, text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789' },
    { label: 'SERIF L', face: 'serif', size: 22, text: 'abcdefghijklmnopqrstuvwxyz $€%&~•—:;!?()' },
    { label: 'BOLD U',  face: 'bold',  size: 20, text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789' },
    { label: 'BOLD L',  face: 'bold',  size: 20, text: 'abcdefghijklmnopqrstuvwxyz $€%&~•—:;!?()' },
    { label: 'BODY U',  face: 'body',  size: 18, text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789' },
    { label: 'BODY L',  face: 'body',  size: 18, text: 'abcdefghijklmnopqrstuvwxyz $€%&~•—:;!?()' },
  ];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const ry = 14 + i * 35;
    drawText(s, r.label, 12, ry + 4, { face: 'bold', size: 10.5, color: PAL.crimson });
    drawText(s, r.text, 92, ry, { face: r.face, size: r.size, sx: 1.0, tracking: 0.04, color: PAL.inkDark }, w - 104);
  }
  return encodeRgb8Png(s.buf, w, h);
}

// ============================================================================
// PART 8 — ENTRYPOINT & PROGRAMMATIC AUDIT STDOUT
// ============================================================================

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  fs.mkdirSync(outDir, { recursive: true });

  const stats = computeEditionStats();
  const surf = new Surface(CANVAS_W, CANVAS_H, PAL.paper);
  const audit = renderBroadsheet(surf, stats);
  const pngBytes = encodeRgb8Png(surf.buf, CANVAS_W, CANVAS_H);

  const outPath = path.join(outDir, 'entry.png');
  fs.writeFileSync(outPath, pngBytes);

  if (process.env.ALPHABET_STRIP === '1') {
    const stripPath = path.join(outDir, 'alphabet-strip.png');
    fs.writeFileSync(stripPath, renderAlphabetStrip());
  }

  const regionsStr = Object.entries(stats.regionCounts).map(([k, v]) => `${k}=${v}`).join(' ');
  const beatsStr = Object.entries(stats.beatCounts).map(([k, v]) => `${k}=${v}`).join(' ');

  console.log(
    `COUNTS: stories=${stats.totalStories} regions=${Object.keys(stats.regionCounts).length} scenes=${stats.sceneCount} sourced=${stats.totalStories} official=${stats.tierCounts.OFFICIAL} confirmed=${stats.tierCounts.CONFIRMED} reported=${stats.tierCounts.REPORTED} claim=${stats.tierCounts.CLAIM} clipped=${CLIPPED_BOXES} unsupported=${UNSUPPORTED_CHARS}`,
  );
  console.log(
    `MATRIX: beats=${Object.keys(stats.beatCounts).length} maxBeat=${stats.maxBeatPct}% bytes=${pngBytes.length}`,
  );
  console.log(`REGIONS: ${regionsStr}`);
  console.log(`BEATS: ${beatsStr}`);
  console.log(
    `TYPOGRAPHY: date=29.0px body=9.2px digest=9.2px(pitch=15.4px,minSx=${audit.digestMinSx},maxX=${audit.digestMaxX}/320) footer=8.8px headlines=[${audit.headlineAudit.join(' ')}]`,
  );
  console.log(
    `MAP_AUDIT: pins=${audit.mapAudit.pins} minDist=${audit.mapAudit.minDist}px minEdge=${audit.mapAudit.minEdge}px collisions=${audit.mapAudit.collisions} clipped=${audit.mapAudit.clipped}`,
  );
}

main();
