import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// ============================================================================
// THE SATURDAY WORLD — Saturday, 28 November 2026 (Rev10)
// Standalone Node 22 stdlib-only deterministic 1024x1024 RGB8 broadsheet engine
// ============================================================================

const CANVAS_W = 1024;
const CANVAS_H = 1024;

type RGB = readonly [number, number, number];
type Pt = readonly [number, number];
type Poly = readonly Pt[];
type Rect = { x: number; y: number; w: number; h: number };
type Tier = 'OFFICIAL' | 'CONFIRMED' | 'REPORTED' | 'CLAIM';
type FontStyle = 'serifBold' | 'sansBold' | 'sansReg';

// Editorial print-broadsheet color system (warm newsprint, rich press ink, brick red, steel blue, forest sage)
const PAL = {
  paper: [248, 244, 236] as RGB,
  cardBg: [253, 251, 246] as RGB,
  tintWarm: [238, 231, 217] as RGB,
  tintSoft: [243, 238, 228] as RGB,
  ink: [20, 18, 16] as RGB,
  inkSub: [54, 50, 46] as RGB,
  inkMuted: [104, 98, 90] as RGB,
  ruleDark: [34, 30, 27] as RGB,
  ruleMid: [176, 168, 155] as RGB,
  ruleLight: [214, 206, 193] as RGB,
  brick: [166, 43, 34] as RGB,
  brickDark: [128, 30, 24] as RGB,
  steel: [42, 82, 118] as RGB,
  olive: [48, 108, 68] as RGB,
  amber: [168, 108, 28] as RGB,
  white: [255, 255, 255] as RGB,
  mapSea: [222, 232, 239] as RGB,
  mapLand: [212, 203, 186] as RGB,
  mapCoast: [158, 148, 132] as RGB,
  colophonBg: [30, 28, 26] as RGB,
  colophonFg: [238, 232, 220] as RGB,
};

const TIER_COLORS: Record<Tier, { bg: RGB; fg: RGB }> = {
  OFFICIAL: { bg: PAL.steel, fg: PAL.white },
  CONFIRMED: { bg: PAL.olive, fg: PAL.white },
  REPORTED: { bg: PAL.amber, fg: PAL.white },
  CLAIM: { bg: PAL.brick, fg: PAL.white },
};

// ============================================================================
// DETERMINISTIC SEEDED PRNG
// ============================================================================
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================================
// RECT ALGEBRA HELPERS
// ============================================================================
function mkRect(x: number, y: number, w: number, h: number): Rect {
  return { x, y, w, h };
}

function insetRect(r: Rect, px: number, py = px): Rect {
  return { x: r.x + px, y: r.y + py, w: r.w - px * 2, h: r.h - py * 2 };
}

function splitCols(r: Rect, count: number, gap: number): Rect[] {
  const cellW = (r.w - gap * (count - 1)) / count;
  const out: Rect[] = [];
  for (let i = 0; i < count; i++) {
    out.push({ x: r.x + i * (cellW + gap), y: r.y, w: cellW, h: r.h });
  }
  return out;
}

function splitGrid(r: Rect, cols: number, rows: number, gapX: number, gapY: number): Rect[] {
  const cellW = (r.w - gapX * (cols - 1)) / cols;
  const cellH = (r.h - gapY * (rows - 1)) / rows;
  const out: Rect[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      out.push({
        x: r.x + col * (cellW + gapX),
        y: r.y + row * (cellH + gapY),
        w: cellW,
        h: cellH,
      });
    }
  }
  return out;
}

// ============================================================================
// 2D RGB8 RASTER CANVAS (Exact scanline AA + deterministic hand-ink helpers)
// ============================================================================
class RasterCanvas {
  readonly w: number;
  readonly h: number;
  readonly buf: Uint8Array;
  private clip: Rect | null = null;

  constructor(w: number, h: number, bg: RGB) {
    this.w = w;
    this.h = h;
    this.buf = new Uint8Array(w * h * 3);
    this.clear(bg);
  }

  clear(c: RGB): void {
    const b = this.buf;
    const r = c[0], g = c[1], bl = c[2];
    for (let i = 0; i < b.length; i += 3) {
      b[i] = r;
      b[i + 1] = g;
      b[i + 2] = bl;
    }
  }

  setClip(r: Rect | null): void {
    this.clip = r ? { ...r } : null;
  }

  private bounds(): { x0: number; y0: number; x1: number; y1: number } {
    if (!this.clip) return { x0: 0, y0: 0, x1: this.w, y1: this.h };
    return {
      x0: Math.max(0, Math.floor(this.clip.x)),
      y0: Math.max(0, Math.floor(this.clip.y)),
      x1: Math.min(this.w, Math.ceil(this.clip.x + this.clip.w)),
      y1: Math.min(this.h, Math.ceil(this.clip.y + this.clip.h)),
    };
  }

  blendPx(x: number, y: number, c: RGB, alpha: number): void {
    if (alpha <= 0.004) return;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    if (this.clip) {
      if (x < this.clip.x || x >= this.clip.x + this.clip.w || y < this.clip.y || y >= this.clip.y + this.clip.h) {
        return;
      }
    }
    const idx = (y * this.w + x) * 3;
    const b = this.buf;
    if (alpha >= 0.996) {
      b[idx] = c[0];
      b[idx + 1] = c[1];
      b[idx + 2] = c[2];
    } else {
      // Quantize alpha to 6 steps for crisp anti-aliasing & compact lossless PNG size
      const qa = Math.round(alpha * 6) / 6;
      const inv = 1 - qa;
      b[idx] = Math.round(b[idx] * inv + c[0] * qa);
      b[idx + 1] = Math.round(b[idx + 1] * inv + c[1] * qa);
      b[idx + 2] = Math.round(b[idx + 2] * inv + c[2] * qa);
    }
  }

  fillRect(x: number, y: number, w: number, h: number, c: RGB, alpha = 1): void {
    if (w <= 0 || h <= 0 || alpha <= 0) return;
    const bnd = this.bounds();
    const x0 = Math.max(bnd.x0, Math.floor(x));
    const y0 = Math.max(bnd.y0, Math.floor(y));
    const x1 = Math.min(bnd.x1, Math.ceil(x + w));
    const y1 = Math.min(bnd.y1, Math.ceil(y + h));
    for (let py = y0; py < y1; py++) {
      const cy = Math.min(py + 1, y + h) - Math.max(py, y);
      if (cy <= 0) continue;
      for (let px = x0; px < x1; px++) {
        const cx = Math.min(px + 1, x + w) - Math.max(px, x);
        if (cx <= 0) continue;
        this.blendPx(px, py, c, alpha * cx * cy);
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, c: RGB, t = 1): void {
    this.fillRect(x, y, w, t, c);
    this.fillRect(x, y + h - t, w, t, c);
    this.fillRect(x, y + t, t, Math.max(0, h - t * 2), c);
    this.fillRect(x + w - t, y + t, t, Math.max(0, h - t * 2), c);
  }

  fillRoundRect(x: number, y: number, w: number, h: number, rad: number, c: RGB, alpha = 1): void {
    const r = Math.max(0, Math.min(rad, w / 2, h / 2));
    if (r < 0.5) {
      this.fillRect(x, y, w, h, c, alpha);
      return;
    }
    const pts: Pt[] = [];
    const seg = 5;
    const corners: [number, number, number, number][] = [
      [x + w - r, y + r, -Math.PI / 2, 0],
      [x + w - r, y + h - r, 0, Math.PI / 2],
      [x + r, y + h - r, Math.PI / 2, Math.PI],
      [x + r, y + r, Math.PI, Math.PI * 1.5],
    ];
    for (const [cx, cy, a0, a1] of corners) {
      for (let i = 0; i <= seg; i++) {
        const a = a0 + ((a1 - a0) * i) / seg;
        pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      }
    }
    this.fillPoly(pts, c, alpha);
  }

  fillCircle(cx: number, cy: number, r: number, c: RGB, alpha = 1): void {
    this.fillEllipse(cx, cy, r, r, c, alpha);
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB, alpha = 1): void {
    if (rx <= 0 || ry <= 0) return;
    const n = Math.max(14, Math.min(40, Math.round(Math.max(rx, ry) * 2.2)));
    const pts: Pt[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
    this.fillPoly(pts, c, alpha);
  }

  drawLine(x0: number, y0: number, x1: number, y1: number, width: number, c: RGB, alpha = 1): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 0.001) {
      this.fillCircle(x0, y0, width * 0.5, c, alpha);
      return;
    }
    const nx = (-dy / len) * (width * 0.5);
    const ny = (dx / len) * (width * 0.5);
    this.fillPoly(
      [
        [x0 + nx, y0 + ny],
        [x1 + nx, y1 + ny],
        [x1 - nx, y1 - ny],
        [x0 - nx, y0 - ny],
      ],
      c,
      alpha
    );
  }

  strokePolyline(pts: Poly, width: number, c: RGB, closed = false, alpha = 1): void {
    if (pts.length < 2) return;
    for (let i = 0; i < pts.length - 1; i++) {
      this.drawLine(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], width, c, alpha);
    }
    if (closed && pts.length > 2) {
      const last = pts[pts.length - 1];
      this.drawLine(last[0], last[1], pts[0][0], pts[0][1], width, c, alpha);
    }
  }

  // Exact analytical horizontal span coverage with 4x vertical supersampling
  fillPoly(pts: Poly, c: RGB, alpha = 1): void {
    if (pts.length < 3 || alpha <= 0) return;
    let minY = Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    }
    const bnd = this.bounds();
    const yStart = Math.max(bnd.y0, Math.floor(minY));
    const yEnd = Math.min(bnd.y1 - 1, Math.floor(maxY));
    if (yStart > yEnd) return;

    const ss = 4;
    const invSS = 1 / ss;
    const rowCov = new Float32Array(bnd.x1 - bnd.x0);
    const xs: number[] = [];

    for (let py = yStart; py <= yEnd; py++) {
      rowCov.fill(0);
      let touchedMin = bnd.x1;
      let touchedMax = bnd.x0;
      for (let s = 0; s < ss; s++) {
        const sy = py + (s + 0.5) * invSS;
        xs.length = 0;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const y1 = pts[j][1], y2 = pts[i][1];
          if ((y1 <= sy && y2 > sy) || (y2 <= sy && y1 > sy)) {
            const x1 = pts[j][0], x2 = pts[i][0];
            xs.push(x1 + ((sy - y1) * (x2 - x1)) / (y2 - y1));
          }
        }
        if (xs.length < 2) continue;
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const lx = Math.max(bnd.x0, xs[k]);
          const rx = Math.min(bnd.x1, xs[k + 1]);
          if (rx <= lx) continue;
          const ix0 = Math.floor(lx);
          const ix1 = Math.min(bnd.x1 - 1, Math.floor(rx));
          if (ix0 < touchedMin) touchedMin = ix0;
          if (ix1 + 1 > touchedMax) touchedMax = ix1 + 1;
          for (let px = ix0; px <= ix1; px++) {
            const cov = Math.min(px + 1, rx) - Math.max(px, lx);
            rowCov[px - bnd.x0] += cov * invSS;
          }
        }
      }
      for (let px = touchedMin; px < touchedMax; px++) {
        const cov = rowCov[px - bnd.x0];
        if (cov > 0.01) this.blendPx(px, py, c, cov * alpha);
      }
    }
  }

  // Multi-polygon boolean rasterizer: (UNION(solids) \ UNION(holes)) UNION afterSolids
  fillCompound(solids: Poly[], holes: Poly[], afterSolids: Poly[], c: RGB, alpha = 1): void {
    if (solids.length === 0 && afterSolids.length === 0) return;
    let minY = Infinity, maxY = -Infinity;
    for (const group of [solids, afterSolids]) {
      for (const poly of group) {
        for (const p of poly) {
          if (p[1] < minY) minY = p[1];
          if (p[1] > maxY) maxY = p[1];
        }
      }
    }
    const bnd = this.bounds();
    const yStart = Math.max(bnd.y0, Math.floor(minY));
    const yEnd = Math.min(bnd.y1 - 1, Math.floor(maxY));
    if (yStart > yEnd) return;

    const ss = 4;
    const invSS = 1 / ss;
    const rowCov = new Float32Array(bnd.x1 - bnd.x0);

    const scanSpans = (polys: Poly[], sy: number): [number, number][] => {
      const spans: [number, number][] = [];
      for (const pts of polys) {
        if (pts.length < 3) continue;
        const xs: number[] = [];
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const y1 = pts[j][1], y2 = pts[i][1];
          if ((y1 <= sy && y2 > sy) || (y2 <= sy && y1 > sy)) {
            const x1 = pts[j][0], x2 = pts[i][0];
            xs.push(x1 + ((sy - y1) * (x2 - x1)) / (y2 - y1));
          }
        }
        if (xs.length < 2) continue;
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          if (xs[k + 1] > xs[k]) spans.push([xs[k], xs[k + 1]]);
        }
      }
      if (spans.length <= 1) return spans;
      spans.sort((a, b) => a[0] - b[0]);
      const merged: [number, number][] = [spans[0]];
      for (let i = 1; i < spans.length; i++) {
        const prev = merged[merged.length - 1];
        if (spans[i][0] <= prev[1]) {
          if (spans[i][1] > prev[1]) prev[1] = spans[i][1];
        } else {
          merged.push(spans[i]);
        }
      }
      return merged;
    };

    const subtractSpans = (base: [number, number][], cut: [number, number][]): [number, number][] => {
      if (cut.length === 0 || base.length === 0) return base;
      let cur = base;
      for (const [cx0, cx1] of cut) {
        const next: [number, number][] = [];
        for (const [bx0, bx1] of cur) {
          if (cx1 <= bx0 || cx0 >= bx1) {
            next.push([bx0, bx1]);
          } else {
            if (cx0 > bx0) next.push([bx0, cx0]);
            if (cx1 < bx1) next.push([cx1, bx1]);
          }
        }
        cur = next;
        if (cur.length === 0) break;
      }
      return cur;
    };

    const unionSpans = (a: [number, number][], b: [number, number][]): [number, number][] => {
      if (b.length === 0) return a;
      if (a.length === 0) return b;
      const all = [...a, ...b].sort((u, v) => u[0] - v[0]);
      const merged: [number, number][] = [all[0]];
      for (let i = 1; i < all.length; i++) {
        const prev = merged[merged.length - 1];
        if (all[i][0] <= prev[1]) {
          if (all[i][1] > prev[1]) prev[1] = all[i][1];
        } else {
          merged.push(all[i]);
        }
      }
      return merged;
    };

    for (let py = yStart; py <= yEnd; py++) {
      rowCov.fill(0);
      let touchedMin = bnd.x1;
      let touchedMax = bnd.x0;
      for (let s = 0; s < ss; s++) {
        const sy = py + (s + 0.5) * invSS;
        let spans = scanSpans(solids, sy);
        if (holes.length > 0 && spans.length > 0) {
          const holeSpans = scanSpans(holes, sy);
          if (holeSpans.length > 0) spans = subtractSpans(spans, holeSpans);
        }
        if (afterSolids.length > 0) {
          const afterSpans = scanSpans(afterSolids, sy);
          if (afterSpans.length > 0) spans = unionSpans(spans, afterSpans);
        }
        for (const [sx0, sx1] of spans) {
          const lx = Math.max(bnd.x0, sx0);
          const rx = Math.min(bnd.x1, sx1);
          if (rx <= lx) continue;
          const ix0 = Math.floor(lx);
          const ix1 = Math.min(bnd.x1 - 1, Math.floor(rx));
          if (ix0 < touchedMin) touchedMin = ix0;
          if (ix1 + 1 > touchedMax) touchedMax = ix1 + 1;
          for (let px = ix0; px <= ix1; px++) {
            const cov = Math.min(px + 1, rx) - Math.max(px, lx);
            rowCov[px - bnd.x0] += cov * invSS;
          }
        }
      }
      for (let px = touchedMin; px < touchedMax; px++) {
        const cov = rowCov[px - bnd.x0];
        if (cov > 0.01) this.blendPx(px, py, c, cov * alpha);
      }
    }
  }
}

// ============================================================================
// LOSSLESS PNG-24 (COLOR TYPE 2 TRUECOLOR RGB8) ENCODER
// ============================================================================
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.allocUnsafe(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, 'ascii');
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

function paethPred(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function encodePngRgb(w: number, h: number, rgb: Uint8Array): Buffer {
  const stride = w * 3;
  const buildFiltered = (mode: 'adaptive' | 'sub' | 'paeth'): Buffer => {
    const raw = Buffer.allocUnsafe(h * (stride + 1));
    const cand = [
      new Uint8Array(stride),
      new Uint8Array(stride),
      new Uint8Array(stride),
      new Uint8Array(stride),
      new Uint8Array(stride),
    ];
    for (let y = 0; y < h; y++) {
      const rowOff = y * stride;
      const prevOff = (y - 1) * stride;
      const outOff = y * (stride + 1);
      if (mode === 'sub') {
        raw[outOff] = 1;
        for (let i = 0; i < stride; i++) {
          const cur = rgb[rowOff + i];
          const a = i >= 3 ? rgb[rowOff + i - 3] : 0;
          raw[outOff + 1 + i] = (cur - a) & 0xff;
        }
      } else if (mode === 'paeth') {
        raw[outOff] = 4;
        for (let i = 0; i < stride; i++) {
          const cur = rgb[rowOff + i];
          const a = i >= 3 ? rgb[rowOff + i - 3] : 0;
          const b = y > 0 ? rgb[prevOff + i] : 0;
          const c = y > 0 && i >= 3 ? rgb[prevOff + i - 3] : 0;
          raw[outOff + 1 + i] = (cur - paethPred(a, b, c)) & 0xff;
        }
      } else {
        let bestF = 0;
        let bestScore = Infinity;
        const scores = [0, 0, 0, 0, 0];
        for (let i = 0; i < stride; i++) {
          const cur = rgb[rowOff + i];
          const a = i >= 3 ? rgb[rowOff + i - 3] : 0;
          const b = y > 0 ? rgb[prevOff + i] : 0;
          const c = y > 0 && i >= 3 ? rgb[prevOff + i - 3] : 0;
          const v0 = cur;
          const v1 = (cur - a) & 0xff;
          const v2 = (cur - b) & 0xff;
          const v3 = (cur - ((a + b) >> 1)) & 0xff;
          const v4 = (cur - paethPred(a, b, c)) & 0xff;
          cand[0][i] = v0;
          cand[1][i] = v1;
          cand[2][i] = v2;
          cand[3][i] = v3;
          cand[4][i] = v4;
          scores[0] += v0 < 128 ? v0 : 256 - v0;
          scores[1] += v1 < 128 ? v1 : 256 - v1;
          scores[2] += v2 < 128 ? v2 : 256 - v2;
          scores[3] += v3 < 128 ? v3 : 256 - v3;
          scores[4] += v4 < 128 ? v4 : 256 - v4;
        }
        for (let f = 0; f < 5; f++) {
          if (scores[f] < bestScore) {
            bestScore = scores[f];
            bestF = f;
          }
        }
        raw[outOff] = bestF;
        raw.set(cand[bestF], outOff + 1);
      }
    }
    return zlib.deflateSync(raw, { level: 9 });
  };

  const zAdapt = buildFiltered('adaptive');
  const zPaeth = buildFiltered('paeth');
  const zSub = buildFiltered('sub');
  let best = zAdapt;
  if (zPaeth.length < best.length) best = zPaeth;
  if (zSub.length < best.length) best = zSub;

  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 2; // Truecolor RGB8 (NOT indexed)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', best),
    pngChunk('IEND', new Uint8Array(0)),
  ]);
}

// ============================================================================
// CLOSED-CONTOUR FILLED TYPOGRAPHY ENGINE
// Three optical faces: Broadsheet Serif Bold, Open Sans Bold, Clean Sans Regular
// Coordinates: y=0 cap-top, y=0.30 x-height, y=1.00 baseline, y=1.24 descender
// ============================================================================
interface GlyphGeom {
  adv: number;
  solids: Poly[];
  holes: Poly[];
  afterSolids: Poly[];
}

function gRect(x: number, y: number, w: number, h: number): Poly {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}

function gEllipse(cx: number, cy: number, rx: number, ry: number, steps = 24): Poly {
  const pts: Pt[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
}

function gThickRibbon(pts: Poly, width: number): Poly {
  if (pts.length < 2) return [];
  const half = width * 0.5;
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const pPrev = pts[Math.max(0, i - 1)];
    const pNext = pts[Math.min(pts.length - 1, i + 1)];
    const dx = pNext[0] - pPrev[0];
    const dy = pNext[1] - pPrev[1];
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * half;
    const ny = (dx / len) * half;
    left.push([pts[i][0] + nx, pts[i][1] + ny]);
    right.push([pts[i][0] - nx, pts[i][1] - ny]);
  }
  return [...left, ...right.reverse()];
}

function gArcPts(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, steps = 16): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return out;
}

function gAnnulusArc(
  cx: number,
  cy: number,
  rxOut: number,
  ryOut: number,
  rxIn: number,
  ryIn: number,
  a0: number,
  a1: number,
  steps = 18
): Poly {
  const outer = gArcPts(cx, cy, rxOut, ryOut, a0, a1, steps);
  const inner = gArcPts(cx, cy, rxIn, ryIn, a1, a0, steps);
  return [...outer, ...inner];
}

function gDiag(x0: number, y0: number, x1: number, y1: number, horizW: number): Poly {
  const hw = horizW * 0.5;
  return [
    [x0 - hw, y0],
    [x0 + hw, y0],
    [x1 + hw, y1],
    [x1 - hw, y1],
  ];
}

function gQuadPts(p0: Pt, p1: Pt, p2: Pt, steps = 14): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push([
      u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
      u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
    ]);
  }
  return out;
}

function addSerifFoot(solids: Poly[], cx: number, y: number, stemW: number, ext: number, h: number, dir: 1 | -1): void {
  const w = stemW + ext * 2;
  const y0 = dir === 1 ? y : y - h;
  solids.push(gRect(cx - w / 2, y0, w, h));
}

function buildGlyph(ch: string, style: FontStyle): GlyphGeom {
  const isSerif = style === 'serifBold';
  const isBold = style === 'serifBold' || style === 'sansBold';
  const st = isSerif ? 0.165 : isBold ? 0.175 : 0.128; // vertical stem width
  const hb = isSerif ? 0.088 : isBold ? 0.145 : 0.108; // horizontal bar thickness
  const srExt = isSerif ? 0.068 : 0;
  const srH = isSerif ? 0.062 : 0;
  const xh = 0.30; // lowercase x-height top

  const solids: Poly[] = [];
  const holes: Poly[] = [];
  const afterSolids: Poly[] = [];

  const capFoot = (cx: number, y: number, dir: 1 | -1, mult = 1) => {
    if (isSerif) addSerifFoot(solids, cx, y, st, srExt * mult, srH, dir);
  };

  // Helper: clean right-facing semicircular D/B/P/R bowl (NEVER protrudes left of xStem)
  const addRightBowl = (xStem: number, y0: number, y1: number, xMax: number) => {
    const cy = (y0 + y1) / 2;
    const ry = (y1 - y0) / 2;
    const availW = xMax - xStem;
    const rx = Math.min(ry * 0.96, Math.max(st + 0.08, availW * 0.62));
    const cx = xMax - rx;
    // Outer silhouette: flat left at xStem, straight top/bottom to cx, semicircular arc -PI/2 -> +PI/2 on right
    const outerArc = gArcPts(cx, cy, rx, ry, -Math.PI / 2, Math.PI / 2, 16);
    solids.push([[xStem, y0], ...outerArc, [xStem, y1]]);
    // Inner counter hole: strictly starts at xStem + st (never bites into vertical stem!)
    const inX0 = xStem + st;
    const inRy = Math.max(0.035, ry - hb);
    const inRx = Math.max(0.035, rx - st);
    const inCx = Math.max(inX0, xMax - st - inRx);
    if (inCx + inRx > inX0 + 0.02) {
      const innerArc = gArcPts(inCx, cy, inRx, inRy, -Math.PI / 2, Math.PI / 2, 14);
      holes.push([[inX0, cy - inRy], ...innerArc, [inX0, cy + inRy]]);
    }
  };

  switch (ch) {
    case ' ':
      return { adv: 0.34, solids, holes, afterSolids };

    // ==================== UPPERCASE A-Z ====================
    case 'A': {
      const w = 0.74;
      solids.push(gDiag(w / 2, 0, st * 0.58, 1, st * 0.96));
      solids.push(gDiag(w / 2, 0, w - st * 0.58, 1, st * 0.96));
      afterSolids.push(gRect(0.17, 0.62, w - 0.34, hb));
      capFoot(st * 0.58, 1, -1, 0.9);
      capFoot(w - st * 0.58, 1, -1, 0.9);
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case 'B': {
      const w = 0.68;
      solids.push(gRect(0.04, 0, st, 1));
      addRightBowl(0.04, 0, 0.52, w - 0.04);
      addRightBowl(0.04, 0.45, 1.0, w);
      afterSolids.push(gRect(0.04, 0, st, 1));
      afterSolids.push(gRect(0.04, 0.45, w - 0.16, hb * 0.92));
      capFoot(0.04 + st / 2, 0, 1, 0.7);
      capFoot(0.04 + st / 2, 1, -1, 0.7);
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case 'C': {
      const w = 0.70;
      const cx = w * 0.52, cy = 0.5, rx = w * 0.47, ry = 0.51;
      solids.push(gAnnulusArc(cx, cy, rx, ry, rx - st, ry - hb, 0.42, Math.PI * 2 - 0.42, 26));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'D': {
      const w = 0.72;
      solids.push(gRect(0.04, 0, st, 1));
      addRightBowl(0.04, 0, 1.0, w);
      afterSolids.push(gRect(0.04, 0, st, 1));
      capFoot(0.04 + st / 2, 0, 1, 0.7);
      capFoot(0.04 + st / 2, 1, -1, 0.7);
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case 'E': {
      const w = 0.62;
      solids.push(gRect(0.04, 0, st, 1));
      solids.push(gRect(0.04, 0, w - 0.04, hb));
      solids.push(gRect(0.04, 0.45, w - 0.11, hb));
      solids.push(gRect(0.04, 1 - hb, w - 0.02, hb));
      capFoot(0.04 + st / 2, 0, 1, 0.7);
      capFoot(0.04 + st / 2, 1, -1, 0.7);
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case 'F': {
      const w = 0.59;
      solids.push(gRect(0.04, 0, st, 1));
      solids.push(gRect(0.04, 0, w - 0.04, hb));
      solids.push(gRect(0.04, 0.46, w - 0.12, hb));
      capFoot(0.04 + st / 2, 0, 1, 0.7);
      capFoot(0.04 + st / 2, 1, -1, 1.0);
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'G': {
      const w = 0.74;
      const cx = w * 0.50, cy = 0.5, rx = w * 0.46, ry = 0.51;
      solids.push(gAnnulusArc(cx, cy, rx, ry, rx - st, ry - hb, 0.22, Math.PI * 2 - 0.44, 26));
      afterSolids.push(gRect(cx + 0.01, 0.48, w - cx - 0.04, hb));
      afterSolids.push(gRect(w - st - 0.03, 0.48, st, 0.52));
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case 'H': {
      const w = 0.72;
      solids.push(gRect(0.04, 0, st, 1));
      solids.push(gRect(w - st - 0.04, 0, st, 1));
      afterSolids.push(gRect(0.04, 0.44, w - 0.08, hb));
      capFoot(0.04 + st / 2, 0, 1);
      capFoot(0.04 + st / 2, 1, -1);
      capFoot(w - 0.04 - st / 2, 0, 1);
      capFoot(w - 0.04 - st / 2, 1, -1);
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case 'I': {
      const w = isSerif ? 0.36 : 0.28;
      const cx = w / 2;
      solids.push(gRect(cx - st / 2, 0, st, 1));
      if (isSerif) {
        solids.push(gRect(0.04, 0, w - 0.08, srH));
        solids.push(gRect(0.04, 1 - srH, w - 0.08, srH));
      }
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'J': {
      const w = 0.54;
      const xR = w - st - 0.04;
      solids.push(gRect(xR, 0, st, 0.74));
      // Downward U-hook: theta 0 -> PI (sin > 0 = bottom!)
      const hookRx = (xR + st - 0.05) / 2;
      const hookCx = 0.05 + hookRx;
      solids.push(gAnnulusArc(hookCx, 0.74, hookRx, 0.27, Math.max(0.04, hookRx - st), Math.max(0.04, 0.27 - hb), 0, Math.PI * 0.92, 16));
      capFoot(xR + st / 2, 0, 1);
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'K': {
      const w = 0.68;
      solids.push(gRect(0.04, 0, st, 1));
      solids.push(gDiag(w - 0.08, 0, 0.04 + st * 0.85, 0.56, st * 0.96));
      solids.push(gDiag(0.24, 0.43, w - 0.07, 1.0, st * 1.0));
      capFoot(0.04 + st / 2, 0, 1);
      capFoot(0.04 + st / 2, 1, -1);
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'L': {
      const w = 0.58;
      solids.push(gRect(0.04, 0, st, 1));
      solids.push(gRect(0.04, 1 - hb, w - 0.04, hb));
      capFoot(0.04 + st / 2, 0, 1);
      capFoot(0.04 + st / 2, 1, -1, 0.7);
      return { adv: w + 0.04, solids, holes, afterSolids };
    }
    case 'M': {
      const w = 0.86;
      solids.push(gRect(0.04, 0, st * 0.95, 1));
      solids.push(gRect(w - st * 0.95 - 0.04, 0, st * 0.95, 1));
      solids.push(gDiag(0.04 + st * 0.55, 0, w / 2, 0.74, st * 0.9));
      solids.push(gDiag(w - 0.04 - st * 0.55, 0, w / 2, 0.74, st * 0.9));
      capFoot(0.04 + st * 0.47, 0, 1, 0.8);
      capFoot(0.04 + st * 0.47, 1, -1, 0.8);
      capFoot(w - 0.04 - st * 0.47, 0, 1, 0.8);
      capFoot(w - 0.04 - st * 0.47, 1, -1, 0.8);
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case 'N': {
      const w = 0.72;
      solids.push(gRect(0.04, 0, st * 0.95, 1));
      solids.push(gRect(w - st * 0.95 - 0.04, 0, st * 0.95, 1));
      solids.push(gDiag(0.04 + st * 0.55, 0, w - 0.04 - st * 0.55, 1, st * 0.95));
      capFoot(0.04 + st * 0.47, 0, 1, 0.8);
      capFoot(0.04 + st * 0.47, 1, -1, 0.8);
      capFoot(w - 0.04 - st * 0.47, 0, 1, 0.8);
      capFoot(w - 0.04 - st * 0.47, 1, -1, 0.8);
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case 'O': {
      const w = 0.76;
      const cx = w / 2, cy = 0.5, rx = w * 0.46, ry = 0.51;
      solids.push(gEllipse(cx, cy, rx, ry, 26));
      holes.push(gEllipse(cx, cy, rx - st, ry - hb, 22));
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case 'P': {
      const w = 0.65;
      solids.push(gRect(0.04, 0, st, 1));
      addRightBowl(0.04, 0, 0.57, w);
      afterSolids.push(gRect(0.04, 0, st, 1));
      capFoot(0.04 + st / 2, 0, 1, 0.7);
      capFoot(0.04 + st / 2, 1, -1, 1.0);
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'Q': {
      const w = 0.76;
      const cx = w / 2, cy = 0.5, rx = w * 0.46, ry = 0.51;
      solids.push(gEllipse(cx, cy, rx, ry, 26));
      holes.push(gEllipse(cx, cy, rx - st, ry - hb, 22));
      afterSolids.push(gDiag(cx + 0.05, 0.72, w - 0.01, 1.12, st * 0.86));
      return { adv: w + 0.07, solids, holes, afterSolids };
    }
    case 'R': {
      const w = 0.68;
      solids.push(gRect(0.04, 0, st, 1));
      addRightBowl(0.04, 0, 0.55, w - 0.03);
      afterSolids.push(gRect(0.04, 0, st, 1));
      afterSolids.push(gDiag(0.36, 0.50, w - 0.05, 1.0, st * 1.0));
      capFoot(0.04 + st / 2, 0, 1, 0.7);
      capFoot(0.04 + st / 2, 1, -1, 1.0);
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'S': {
      const w = 0.64;
      const cx = w / 2;
      const pts: Pt[] = [
        ...gArcPts(cx, 0.27, w * 0.38, 0.21, -0.35, -Math.PI * 1.48, 12),
        ...gArcPts(cx, 0.73, w * 0.40, 0.21, -Math.PI * 0.48, Math.PI * 0.92, 14),
      ];
      solids.push(gThickRibbon(pts, st * 0.94));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'T': {
      const w = 0.66;
      solids.push(gRect(0.02, 0, w - 0.04, hb * 1.04));
      solids.push(gRect(w / 2 - st / 2, 0, st, 1));
      capFoot(w / 2, 1, -1, 1.1);
      return { adv: w + 0.04, solids, holes, afterSolids };
    }
    case 'U': {
      const w = 0.72;
      const xL = 0.04;
      const xR = w - st - 0.04;
      solids.push(gRect(xL, 0, st, 0.68));
      solids.push(gRect(xR, 0, st, 0.68));
      // Downward bowl: theta 0 -> PI
      const rx = (w - 0.08) / 2;
      solids.push(gAnnulusArc(w / 2, 0.68, rx, 0.33, rx - st, 0.33 - hb, 0, Math.PI, 18));
      capFoot(xL + st / 2, 0, 1);
      capFoot(xR + st / 2, 0, 1);
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case 'V': {
      const w = 0.70;
      solids.push(gDiag(st * 0.58, 0, w / 2, 1, st * 0.96));
      solids.push(gDiag(w - st * 0.58, 0, w / 2, 1, st * 0.96));
      capFoot(st * 0.58, 0, 1, 0.8);
      capFoot(w - st * 0.58, 0, 1, 0.8);
      return { adv: w + 0.04, solids, holes, afterSolids };
    }
    case 'W': {
      const w = 0.96;
      solids.push(gDiag(st * 0.55, 0, w * 0.27, 1, st * 0.92));
      solids.push(gDiag(w * 0.27, 1, w * 0.50, 0.16, st * 0.86));
      solids.push(gDiag(w * 0.50, 0.16, w * 0.73, 1, st * 0.86));
      solids.push(gDiag(w * 0.73, 1, w - st * 0.55, 0, st * 0.92));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'X': {
      const w = 0.68;
      solids.push(gDiag(st * 0.65, 0, w - st * 0.65, 1, st * 0.96));
      solids.push(gDiag(w - st * 0.65, 0, st * 0.65, 1, st * 0.96));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'Y': {
      const w = 0.68;
      solids.push(gDiag(st * 0.6, 0, w / 2, 0.52, st * 0.96));
      solids.push(gDiag(w - st * 0.6, 0, w / 2, 0.52, st * 0.96));
      solids.push(gRect(w / 2 - st / 2, 0.48, st, 0.52));
      capFoot(w / 2, 1, -1);
      return { adv: w + 0.04, solids, holes, afterSolids };
    }
    case 'Z': {
      const w = 0.64;
      solids.push(gRect(0.03, 0, w - 0.06, hb * 1.05));
      solids.push(gRect(0.03, 1 - hb * 1.05, w - 0.06, hb * 1.05));
      solids.push(gDiag(w - st * 0.65, hb * 0.6, st * 0.65, 1 - hb * 0.6, st * 1.0));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }

    // ==================== LOWERCASE a-z ====================
    case 'a': {
      const w = 0.56;
      const xR = w - st - 0.03;
      // Top upward arch from left to right stem (theta PI -> 2*PI = UPWARD!)
      const archRx = (xR + st - 0.06) / 2;
      solids.push(gAnnulusArc(0.06 + archRx, 0.46, archRx, 0.17, Math.max(0.04, archRx - st), Math.max(0.03, 0.17 - hb * 0.85), Math.PI * 1.08, Math.PI * 2, 16));
      solids.push(gRect(xR, 0.44, st, 0.56));
      // Lower bowl
      const bCy = 0.79, bRy = 0.22, bCx = (0.04 + xR + st * 0.4) / 2, bRx = bCx - 0.03;
      solids.push(gEllipse(bCx, bCy, bRx, bRy, 18));
      holes.push(gEllipse(bCx + 0.01, bCy, Math.max(0.03, bRx - st * 0.88), Math.max(0.03, bRy - hb * 0.82), 16));
      afterSolids.push(gRect(xR, 0.56, st, 0.44));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'b': {
      const w = 0.58;
      solids.push(gRect(0.04, -0.02, st, 1.02));
      const bCx = 0.04 + (w - 0.04) * 0.54, bCy = 0.65, bRx = (w - 0.04) * 0.46, bRy = 0.36;
      solids.push(gEllipse(bCx, bCy, bRx, bRy, 20));
      holes.push(gEllipse(bCx, bCy, Math.max(0.04, bRx - st * 0.9), Math.max(0.04, bRy - hb * 0.88), 18));
      afterSolids.push(gRect(0.04, -0.02, st, 1.02));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'c': {
      const w = 0.52;
      const cx = w * 0.52, cy = 0.65, rx = w * 0.46, ry = 0.36;
      solids.push(gAnnulusArc(cx, cy, rx, ry, rx - st * 0.92, ry - hb * 0.88, 0.48, Math.PI * 2 - 0.48, 22));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'd': {
      const w = 0.58;
      const xR = w - st - 0.04;
      const bCx = w * 0.46, bCy = 0.65, bRx = w * 0.42, bRy = 0.36;
      solids.push(gEllipse(bCx, bCy, bRx, bRy, 20));
      holes.push(gEllipse(bCx, bCy, Math.max(0.04, bRx - st * 0.9), Math.max(0.04, bRy - hb * 0.88), 18));
      afterSolids.push(gRect(xR, -0.02, st, 1.02));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'e': {
      const w = 0.55;
      const cx = w * 0.50, cy = 0.65, rx = w * 0.46, ry = 0.36;
      solids.push(gAnnulusArc(cx, cy, rx, ry, rx - st * 0.92, ry - hb * 0.86, 0.52, Math.PI * 2 + 0.02, 24));
      afterSolids.push(gRect(cx - rx + 0.02, 0.59, rx * 2 - 0.03, hb * 0.88));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'f': {
      const w = 0.38;
      const xS = 0.11;
      solids.push(gRect(xS, 0.16, st * 0.94, 0.84));
      // Top-right hook curving UPWARD (theta PI -> 1.78*PI = UPWARD!)
      const hRx = (w - xS - 0.02) / 2;
      solids.push(gAnnulusArc(xS + hRx, 0.18, hRx, 0.19, Math.max(0.02, hRx - st * 0.88), Math.max(0.02, 0.19 - hb * 0.85), Math.PI, Math.PI * 1.82, 14));
      afterSolids.push(gRect(0.02, xh + 0.02, w - 0.05, hb * 0.88));
      return { adv: w + 0.03, solids, holes, afterSolids };
    }
    case 'g': {
      const w = 0.58;
      const xR = w - st - 0.04;
      const bCx = w * 0.46, bCy = 0.64, bRx = w * 0.42, bRy = 0.35;
      solids.push(gEllipse(bCx, bCy, bRx, bRy, 20));
      holes.push(gEllipse(bCx, bCy, Math.max(0.04, bRx - st * 0.9), Math.max(0.04, bRy - hb * 0.85), 18));
      afterSolids.push(gRect(xR, xh, st, 0.74));
      // Descender hook curving DOWNWARD (theta 0 -> 0.88*PI = DOWNWARD!)
      const dRx = (xR + st - 0.07) / 2;
      afterSolids.push(gAnnulusArc(0.07 + dRx, 1.02, dRx, 0.22, Math.max(0.03, dRx - st * 0.92), Math.max(0.03, 0.22 - hb * 0.85), 0, Math.PI * 0.88, 16));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'h': {
      const w = 0.58;
      const xL = 0.04;
      const xR = w - st - 0.04;
      solids.push(gRect(xL, -0.02, st, 1.02));
      solids.push(gRect(xR, 0.52, st, 0.48));
      // UPWARD ARCH: theta PI -> 2*PI (sin < 0 = UP toward y=0.30!)
      const aRx = (xR + st - xL) / 2;
      solids.push(gAnnulusArc(xL + aRx, 0.53, aRx, 0.24, Math.max(0.04, aRx - st), Math.max(0.03, 0.24 - hb * 0.9), Math.PI, Math.PI * 2, 18));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'i': {
      const w = 0.25;
      const cx = w / 2;
      solids.push(gRect(cx - st * 0.48, xh + 0.02, st * 0.96, 1 - xh - 0.02));
      solids.push(gEllipse(cx, 0.14, st * 0.58, st * 0.56, 14));
      return { adv: w + 0.04, solids, holes, afterSolids };
    }
    case 'j': {
      const w = 0.28;
      const xR = w - st * 0.94 - 0.03;
      solids.push(gRect(xR, xh + 0.02, st * 0.94, 0.72));
      solids.push(gEllipse(xR + st * 0.47, 0.14, st * 0.58, st * 0.56, 14));
      // Downward descender hook (theta 0 -> 0.82*PI)
      const dRx = (xR + st * 0.94 + 0.03) / 2;
      solids.push(gAnnulusArc(xR + st * 0.94 - dRx, 1.03, dRx, 0.21, Math.max(0.02, dRx - st * 0.9), Math.max(0.02, 0.21 - hb * 0.85), 0, Math.PI * 0.84, 14));
      return { adv: w + 0.04, solids, holes, afterSolids };
    }
    case 'k': {
      const w = 0.54;
      solids.push(gRect(0.04, -0.02, st, 1.02));
      solids.push(gDiag(w - 0.07, xh, 0.04 + st * 0.85, 0.70, st * 0.88));
      solids.push(gDiag(0.22, 0.58, w - 0.06, 1.0, st * 0.92));
      return { adv: w + 0.04, solids, holes, afterSolids };
    }
    case 'l': {
      const w = 0.25;
      solids.push(gRect(w / 2 - st * 0.48, -0.02, st * 0.96, 1.02));
      return { adv: w + 0.04, solids, holes, afterSolids };
    }
    case 'm': {
      const w = 0.88;
      const mSt = st * 0.92;
      const x0 = 0.04;
      const x2 = w - mSt - 0.04;
      const x1 = (x0 + x2) / 2;
      solids.push(gRect(x0, xh, mSt, 1 - xh));
      solids.push(gRect(x1, 0.50, mSt, 0.50));
      solids.push(gRect(x2, 0.50, mSt, 0.50));
      // TWO UPWARD ARCHES: theta PI -> 2*PI!
      const rx1 = (x1 + mSt - x0) / 2;
      const rx2 = (x2 + mSt - x1) / 2;
      solids.push(gAnnulusArc(x0 + rx1, 0.51, rx1, 0.22, Math.max(0.03, rx1 - mSt), Math.max(0.03, 0.22 - hb * 0.88), Math.PI, Math.PI * 2, 16));
      solids.push(gAnnulusArc(x1 + rx2, 0.51, rx2, 0.22, Math.max(0.03, rx2 - mSt), Math.max(0.03, 0.22 - hb * 0.88), Math.PI, Math.PI * 2, 16));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'n': {
      const w = 0.58;
      const xL = 0.04;
      const xR = w - st - 0.04;
      solids.push(gRect(xL, xh, st, 1 - xh));
      solids.push(gRect(xR, 0.52, st, 0.48));
      // UPWARD ARCH: theta PI -> 2*PI!
      const aRx = (xR + st - xL) / 2;
      solids.push(gAnnulusArc(xL + aRx, 0.53, aRx, 0.24, Math.max(0.04, aRx - st), Math.max(0.03, 0.24 - hb * 0.9), Math.PI, Math.PI * 2, 18));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'o': {
      const w = 0.57;
      const cx = w / 2, cy = 0.65, rx = w * 0.46, ry = 0.36;
      solids.push(gEllipse(cx, cy, rx, ry, 22));
      holes.push(gEllipse(cx, cy, rx - st * 0.92, ry - hb * 0.88, 18));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'p': {
      const w = 0.58;
      const bCx = 0.04 + (w - 0.04) * 0.54, bCy = 0.65, bRx = (w - 0.04) * 0.46, bRy = 0.36;
      solids.push(gEllipse(bCx, bCy, bRx, bRy, 20));
      holes.push(gEllipse(bCx, bCy, Math.max(0.04, bRx - st * 0.9), Math.max(0.04, bRy - hb * 0.88), 18));
      afterSolids.push(gRect(0.04, xh, st, 0.94));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'q': {
      const w = 0.58;
      const xR = w - st - 0.04;
      const bCx = w * 0.46, bCy = 0.65, bRx = w * 0.42, bRy = 0.36;
      solids.push(gEllipse(bCx, bCy, bRx, bRy, 20));
      holes.push(gEllipse(bCx, bCy, Math.max(0.04, bRx - st * 0.9), Math.max(0.04, bRy - hb * 0.88), 18));
      afterSolids.push(gRect(xR, xh, st, 0.94));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'r': {
      const w = 0.39;
      const xL = 0.04;
      solids.push(gRect(xL, xh, st, 1 - xh));
      // UPWARD shoulder arch: theta PI -> 1.72*PI!
      const rRx = w - xL - 0.02;
      solids.push(gAnnulusArc(xL + rRx * 0.55, 0.53, rRx * 0.55, 0.24, Math.max(0.02, rRx * 0.55 - st * 0.9), Math.max(0.02, 0.24 - hb * 0.9), Math.PI, Math.PI * 1.74, 14));
      return { adv: w + 0.03, solids, holes, afterSolids };
    }
    case 's': {
      const w = 0.49;
      const cx = w / 2;
      const pts: Pt[] = [
        ...gArcPts(cx, 0.48, w * 0.38, 0.145, -0.35, -Math.PI * 1.48, 10),
        ...gArcPts(cx, 0.81, w * 0.40, 0.145, -Math.PI * 0.48, Math.PI * 0.90, 12),
      ];
      solids.push(gThickRibbon(pts, st * 0.84));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 't': {
      const w = 0.39;
      const xS = 0.12;
      solids.push(gRect(xS, 0.11, st * 0.94, 0.72));
      solids.push(gRect(0.03, xh + 0.02, w - 0.06, hb * 0.88));
      // Bottom-right curve turning UP slightly (theta 0.45*PI -> PI = bottom curve!)
      const bRx = w - xS - 0.02;
      solids.push(gAnnulusArc(xS + bRx * 0.6, 0.81, bRx * 0.6, 0.20, Math.max(0.02, bRx * 0.6 - st * 0.9), Math.max(0.02, 0.20 - hb * 0.85), Math.PI * 0.35, Math.PI, 12));
      return { adv: w + 0.03, solids, holes, afterSolids };
    }
    case 'u': {
      const w = 0.58;
      const xL = 0.04;
      const xR = w - st - 0.04;
      solids.push(gRect(xL, xh, st, 0.47));
      solids.push(gRect(xR, xh, st, 1 - xh));
      // DOWNWARD bowl: theta 0 -> PI!
      const uRx = (xR + st - xL) / 2;
      solids.push(gAnnulusArc(xL + uRx, 0.76, uRx, 0.25, Math.max(0.04, uRx - st), Math.max(0.03, 0.25 - hb * 0.9), 0, Math.PI, 18));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case 'v': {
      const w = 0.54;
      solids.push(gDiag(st * 0.56, xh, w / 2, 1, st * 0.9));
      solids.push(gDiag(w - st * 0.56, xh, w / 2, 1, st * 0.9));
      return { adv: w + 0.04, solids, holes, afterSolids };
    }
    case 'w': {
      const w = 0.80;
      solids.push(gDiag(st * 0.54, xh, w * 0.27, 1, st * 0.86));
      solids.push(gDiag(w * 0.27, 1, w * 0.50, xh + 0.10, st * 0.82));
      solids.push(gDiag(w * 0.50, xh + 0.10, w * 0.73, 1, st * 0.82));
      solids.push(gDiag(w * 0.73, 1, w - st * 0.54, xh, st * 0.86));
      return { adv: w + 0.04, solids, holes, afterSolids };
    }
    case 'x': {
      const w = 0.54;
      solids.push(gDiag(st * 0.62, xh, w - st * 0.62, 1, st * 0.92));
      solids.push(gDiag(w - st * 0.62, xh, st * 0.62, 1, st * 0.92));
      return { adv: w + 0.04, solids, holes, afterSolids };
    }
    case 'y': {
      const w = 0.55;
      solids.push(gDiag(st * 0.58, xh, w * 0.48, 0.96, st * 0.90));
      solids.push(gDiag(w - st * 0.58, xh, w * 0.34, 1.24, st * 0.90));
      return { adv: w + 0.04, solids, holes, afterSolids };
    }
    case 'z': {
      const w = 0.50;
      solids.push(gRect(0.03, xh, w - 0.06, hb * 0.95));
      solids.push(gRect(0.03, 1 - hb * 0.95, w - 0.06, hb * 0.95));
      solids.push(gDiag(w - st * 0.6, xh + hb * 0.5, st * 0.6, 1 - hb * 0.5, st * 0.94));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }

    // ==================== DIGITS 0-9 ====================
    case '0': {
      const w = 0.64;
      const cx = w / 2, cy = 0.5, rx = w * 0.45, ry = 0.51;
      solids.push(gEllipse(cx, cy, rx, ry, 24));
      holes.push(gEllipse(cx, cy, rx - st * 0.96, ry - hb * 0.95, 20));
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case '1': {
      const w = 0.54;
      const cx = w * 0.54;
      solids.push(gRect(cx - st / 2, 0, st, 1));
      solids.push(gDiag(cx - 0.02, 0.02, 0.11, 0.22, st * 0.85));
      solids.push(gRect(0.08, 1 - hb, w - 0.14, hb));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case '2': {
      const w = 0.62;
      const cx = w / 2;
      // Top upward arch + diagonal + flat base
      solids.push(gAnnulusArc(cx, 0.29, w * 0.43, 0.30, w * 0.43 - st * 0.94, 0.30 - hb * 0.95, Math.PI * 1.05, Math.PI * 2.15, 18));
      solids.push(gDiag(cx + w * 0.36, 0.38, 0.10, 0.93, st * 0.95));
      solids.push(gRect(0.04, 1 - hb * 1.05, w - 0.08, hb * 1.05));
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case '3': {
      const w = 0.62;
      const cx = w * 0.47;
      solids.push(gAnnulusArc(cx, 0.26, w * 0.42, 0.27, w * 0.42 - st * 0.92, 0.27 - hb * 0.92, -Math.PI * 0.88, Math.PI * 0.46, 18));
      solids.push(gAnnulusArc(cx, 0.74, w * 0.44, 0.27, w * 0.44 - st * 0.92, 0.27 - hb * 0.92, -Math.PI * 0.46, Math.PI * 0.90, 18));
      afterSolids.push(gRect(cx - 0.08, 0.44, 0.24, hb * 0.95));
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case '4': {
      const w = 0.66;
      const xBar = w - st - 0.12;
      solids.push(gRect(xBar, 0, st, 1));
      solids.push(gDiag(xBar + 0.02, 0.02, 0.08, 0.68, st * 0.92));
      afterSolids.push(gRect(0.03, 0.63, w - 0.06, hb * 1.02));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case '5': {
      const w = 0.62;
      solids.push(gRect(0.08, 0, w - 0.14, hb * 1.04));
      solids.push(gRect(0.08, 0, st * 0.94, 0.50));
      const cx = w * 0.48;
      solids.push(gAnnulusArc(cx, 0.69, w * 0.44, 0.32, w * 0.44 - st * 0.94, 0.32 - hb * 0.94, -Math.PI * 0.62, Math.PI * 0.88, 20));
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case '6': {
      const w = 0.64;
      const cx = w / 2;
      // Outer C-like spine curving up to top-right
      solids.push(gAnnulusArc(cx + 0.02, 0.50, w * 0.44, 0.51, w * 0.44 - st * 0.94, 0.51 - hb * 0.92, Math.PI * 0.68, Math.PI * 1.84, 20));
      // Closed lower bowl
      solids.push(gEllipse(cx, 0.68, w * 0.44, 0.33, 22));
      holes.push(gEllipse(cx, 0.68, w * 0.44 - st * 0.94, 0.33 - hb * 0.92, 18));
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case '7': {
      const w = 0.62;
      solids.push(gRect(0.04, 0, w - 0.08, hb * 1.05));
      solids.push(gDiag(w - st * 0.62, hb * 0.5, w * 0.33, 1.0, st * 0.98));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case '8': {
      const w = 0.64;
      const cx = w / 2;
      solids.push(gEllipse(cx, 0.26, w * 0.40, 0.27, 20));
      solids.push(gEllipse(cx, 0.73, w * 0.45, 0.28, 22));
      holes.push(gEllipse(cx, 0.26, w * 0.40 - st * 0.90, 0.27 - hb * 0.88, 16));
      holes.push(gEllipse(cx, 0.73, w * 0.45 - st * 0.92, 0.28 - hb * 0.88, 18));
      return { adv: w + 0.06, solids, holes, afterSolids };
    }
    case '9': {
      const w = 0.64;
      const cx = w / 2;
      solids.push(gAnnulusArc(cx - 0.02, 0.50, w * 0.44, 0.51, w * 0.44 - st * 0.94, 0.51 - hb * 0.92, -Math.PI * 0.32, Math.PI * 0.84, 20));
      solids.push(gEllipse(cx, 0.32, w * 0.44, 0.33, 22));
      holes.push(gEllipse(cx, 0.32, w * 0.44 - st * 0.94, 0.33 - hb * 0.92, 18));
      return { adv: w + 0.06, solids, holes, afterSolids };
    }

    // ==================== PUNCTUATION & SYMBOLS ====================
    case '.': {
      const r = st * 0.62;
      solids.push(gEllipse(0.14, 1 - r, r, r, 12));
      return { adv: 0.28, solids, holes, afterSolids };
    }
    case ',': {
      const r = st * 0.60;
      solids.push(gEllipse(0.15, 1 - r, r, r, 12));
      solids.push(gDiag(0.17, 0.94, 0.08, 1.18, st * 0.68));
      return { adv: 0.28, solids, holes, afterSolids };
    }
    case ':': {
      const r = st * 0.58;
      solids.push(gEllipse(0.14, 0.40, r, r, 12));
      solids.push(gEllipse(0.14, 1 - r, r, r, 12));
      return { adv: 0.28, solids, holes, afterSolids };
    }
    case ';': {
      const r = st * 0.58;
      solids.push(gEllipse(0.15, 0.40, r, r, 12));
      solids.push(gEllipse(0.15, 1 - r, r, r, 12));
      solids.push(gDiag(0.17, 0.94, 0.08, 1.18, st * 0.66));
      return { adv: 0.28, solids, holes, afterSolids };
    }
    case '!': {
      const w = 0.28;
      solids.push(gRect(w / 2 - st * 0.46, 0, st * 0.92, 0.70));
      solids.push(gEllipse(w / 2, 0.92, st * 0.56, st * 0.56, 12));
      return { adv: w + 0.04, solids, holes, afterSolids };
    }
    case '?': {
      const w = 0.54;
      const cx = w / 2;
      solids.push(gAnnulusArc(cx, 0.25, w * 0.40, 0.26, w * 0.40 - st * 0.88, 0.26 - hb * 0.9, Math.PI * 1.05, Math.PI * 2.38, 16));
      solids.push(gRect(cx - st * 0.45, 0.48, st * 0.90, 0.24));
      solids.push(gEllipse(cx, 0.92, st * 0.56, st * 0.56, 12));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case "'":
    case '’': {
      solids.push(gRect(0.07, 0.0, st * 0.74, 0.26));
      solids.push(gDiag(0.12, 0.22, 0.06, 0.36, st * 0.56));
      return { adv: 0.24, solids, holes, afterSolids };
    }
    case '"': {
      solids.push(gRect(0.06, 0.0, st * 0.70, 0.28));
      solids.push(gRect(0.24, 0.0, st * 0.70, 0.28));
      return { adv: 0.42, solids, holes, afterSolids };
    }
    case '-':
    case '–': {
      const w = ch === '–' ? 0.46 : 0.36;
      solids.push(gRect(0.04, 0.53, w - 0.08, hb * 0.94));
      return { adv: w, solids, holes, afterSolids };
    }
    case '—': {
      const w = 0.70;
      solids.push(gRect(0.04, 0.53, w - 0.08, hb * 0.90));
      return { adv: w, solids, holes, afterSolids };
    }
    case '•':
    case '·': {
      const r = ch === '•' ? 0.115 : 0.085;
      solids.push(gEllipse(0.19, 0.56, r, r, 14));
      return { adv: 0.38, solids, holes, afterSolids };
    }
    case '/': {
      const w = 0.44;
      solids.push(gDiag(w - 0.07, -0.02, 0.07, 1.06, st * 0.84));
      return { adv: w, solids, holes, afterSolids };
    }
    case '(': {
      const w = 0.34;
      solids.push(gAnnulusArc(0.36, 0.52, 0.28, 0.62, 0.28 - st * 0.82, 0.62 - hb * 0.8, Math.PI * 0.68, Math.PI * 1.32, 16));
      return { adv: w, solids, holes, afterSolids };
    }
    case ')': {
      const w = 0.34;
      solids.push(gAnnulusArc(-0.02, 0.52, 0.28, 0.62, 0.28 - st * 0.82, 0.62 - hb * 0.8, -Math.PI * 0.32, Math.PI * 0.32, 16));
      return { adv: w, solids, holes, afterSolids };
    }
    case '+': {
      const w = 0.58;
      solids.push(gRect(0.05, 0.50 - hb * 0.46, w - 0.10, hb * 0.92));
      solids.push(gRect(w / 2 - st * 0.45, 0.22, st * 0.90, 0.56));
      return { adv: w, solids, holes, afterSolids };
    }
    case '~': {
      const w = 0.58;
      const pts = [
        ...gQuadPts([0.05, 0.58], [0.18, 0.36], [0.29, 0.54], 8),
        ...gQuadPts([0.29, 0.54], [0.40, 0.72], [0.53, 0.48], 8),
      ];
      solids.push(gThickRibbon(pts, hb * 0.96));
      return { adv: w, solids, holes, afterSolids };
    }
    case '≈': {
      const w = 0.60;
      const topPts = [
        ...gQuadPts([0.05, 0.44], [0.18, 0.25], [0.30, 0.40], 8),
        ...gQuadPts([0.30, 0.40], [0.42, 0.55], [0.55, 0.35], 8),
      ];
      const botPts = [
        ...gQuadPts([0.05, 0.72], [0.18, 0.53], [0.30, 0.68], 8),
        ...gQuadPts([0.30, 0.68], [0.42, 0.83], [0.55, 0.63], 8),
      ];
      solids.push(gThickRibbon(topPts, hb * 0.84));
      solids.push(gThickRibbon(botPts, hb * 0.84));
      return { adv: w, solids, holes, afterSolids };
    }
    case '%': {
      const w = 0.78;
      solids.push(gEllipse(0.20, 0.23, 0.17, 0.21, 16));
      holes.push(gEllipse(0.20, 0.23, 0.08, 0.11, 14));
      solids.push(gEllipse(0.58, 0.77, 0.17, 0.21, 16));
      holes.push(gEllipse(0.58, 0.77, 0.08, 0.11, 14));
      afterSolids.push(gDiag(0.64, 0.02, 0.14, 0.98, st * 0.78));
      return { adv: w + 0.04, solids, holes, afterSolids };
    }
    case '$': {
      const w = 0.64;
      const cx = w / 2;
      const pts: Pt[] = [
        ...gArcPts(cx, 0.28, w * 0.36, 0.19, -0.35, -Math.PI * 1.48, 12),
        ...gArcPts(cx, 0.72, w * 0.38, 0.19, -Math.PI * 0.48, Math.PI * 0.92, 14),
      ];
      solids.push(gThickRibbon(pts, st * 0.88));
      afterSolids.push(gRect(cx - st * 0.38, -0.09, st * 0.76, 1.18));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case '€': {
      const w = 0.68;
      const cx = w * 0.56, cy = 0.5, rx = w * 0.43, ry = 0.50;
      solids.push(gAnnulusArc(cx, cy, rx, ry, rx - st * 0.92, ry - hb * 0.9, 0.46, Math.PI * 2 - 0.46, 22));
      afterSolids.push(gRect(0.04, 0.34, w * 0.56, hb * 0.84));
      afterSolids.push(gRect(0.04, 0.56, w * 0.52, hb * 0.84));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case '&': {
      const w = 0.72;
      // Top loop + bottom bowl + clean diagonal leg via afterSolids
      solids.push(gEllipse(0.32, 0.24, 0.20, 0.23, 18));
      holes.push(gEllipse(0.32, 0.24, 0.09, 0.12, 14));
      solids.push(gEllipse(0.31, 0.72, 0.27, 0.28, 20));
      holes.push(gEllipse(0.31, 0.72, 0.14, 0.16, 16));
      afterSolids.push(gDiag(0.24, 0.36, 0.62, 1.0, st * 0.92));
      afterSolids.push(gDiag(0.62, 0.54, 0.42, 0.98, st * 0.82));
      return { adv: w + 0.05, solids, holes, afterSolids };
    }
    case '#': {
      const w = 0.64;
      solids.push(gDiag(0.26, 0.06, 0.18, 0.96, st * 0.74));
      solids.push(gDiag(0.48, 0.06, 0.40, 0.96, st * 0.74));
      afterSolids.push(gRect(0.06, 0.30, 0.52, hb * 0.85));
      afterSolids.push(gRect(0.04, 0.62, 0.52, hb * 0.85));
      return { adv: w + 0.04, solids, holes, afterSolids };
    }
    default:
      return { adv: -1, solids, holes, afterSolids };
  }
}

const GLYPH_CACHE = new Map<string, GlyphGeom>();
let UNSUPPORTED_COUNT = 0;
let CLIPPED_COUNT = 0;

function getGlyph(ch: string, style: FontStyle): GlyphGeom {
  const key = `${style}:${ch}`;
  const hit = GLYPH_CACHE.get(key);
  if (hit) return hit;
  const g = buildGlyph(ch, style);
  if (g.adv < 0) {
    UNSUPPORTED_COUNT++;
    const fallback = buildGlyph('?', style);
    GLYPH_CACHE.set(key, fallback);
    return fallback;
  }
  GLYPH_CACHE.set(key, g);
  return g;
}

interface TextOpts {
  style: FontStyle;
  size: number;
  color: RGB;
  sx?: number;
  tracking?: number;
  align?: 'left' | 'center' | 'right';
  maxWidth?: number;
}

function measureText(text: string, style: FontStyle, size: number, sx = 1.0, tracking = 0.03): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const g = getGlyph(text[i], style);
    w += g.adv * size * sx;
    if (i + 1 < text.length) w += tracking * size;
  }
  return w;
}

function drawText(canvas: RasterCanvas, text: string, x: number, y: number, opts: TextOpts): number {
  const sx = opts.sx ?? 1.0;
  const tracking = opts.tracking ?? 0.03;
  let drawSx = sx;
  let w = measureText(text, opts.style, opts.size, drawSx, tracking);
  if (opts.maxWidth && w > opts.maxWidth) {
    // Allow very slight optical fit (never condensed below 0.90); if still overflows, log clipped
    const ratio = opts.maxWidth / w;
    if (ratio >= 0.90) {
      drawSx = sx * ratio;
      w = measureText(text, opts.style, opts.size, drawSx, tracking);
    } else {
      CLIPPED_COUNT++;
      if (process.env.DEBUG_CLIP === '1') {
        console.error(`CLIP ratio=${ratio.toFixed(3)} maxW=${opts.maxWidth.toFixed(1)} w=${w.toFixed(1)} sz=${opts.size} text=${JSON.stringify(text)}`);
      }
      drawSx = sx * ratio;
      w = opts.maxWidth;
    }
  }
  let curX = x;
  if (opts.align === 'center') curX = x - w / 2;
  else if (opts.align === 'right') curX = x - w;

  const transformPolys = (polys: Poly[], ox: number): Poly[] =>
    polys.map((poly) => poly.map((p) => [ox + p[0] * opts.size * drawSx, y + p[1] * opts.size] as Pt));

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const g = getGlyph(ch, opts.style);
    if (ch !== ' ') {
      canvas.fillCompound(
        transformPolys(g.solids, curX),
        transformPolys(g.holes, curX),
        transformPolys(g.afterSolids, curX),
        opts.color
      );
    }
    curX += g.adv * opts.size * drawSx + tracking * opts.size;
  }
  return w;
}

function wrapText(text: string, style: FontStyle, size: number, maxWidth: number, sx = 1.0, tracking = 0.03): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const cand = cur ? `${cur} ${word}` : word;
    if (!cur || measureText(cand, style, size, sx, tracking) <= maxWidth) {
      cur = cand;
    } else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

// ============================================================================
// EDITORIAL DATA MODEL (40 PURE-SATURDAY 28 NOV 2026 VERIFIED STORIES)
// ============================================================================
type SceneId =
  | 'taiwan'
  | 'kunar'
  | 'victoria'
  | 'myanmar'
  | 'russia'
  | 'saudi'
  | 'itlos'
  | 'la'
  | 'tbilisi'
  | 'algeria'
  | 'crete'
  | 'copa'
  | 'netanyahu'
  | 'sa_funeral'
  | 'macys'
  | 'tiangong';

interface SceneStory {
  id: SceneId;
  pin: number; // 1..15 land pins, 16 = orbit (not mapped)
  region: string;
  beat: string;
  tier: Tier;
  sources: string;
  timeStamp: string;
  hl1: string;
  hl2: string;
  dek: string;
  why: string;
}

interface DigestStory {
  id: string;
  region: string;
  beat: string;
  lead: string;
  text: string;
  detail?: string;
  sources: string;
  timeStamp: string;
}

const HERO_STORY: SceneStory = {
  id: 'taiwan',
  pin: 1,
  region: 'E. ASIA',
  beat: 'Politics',
  tier: 'CONFIRMED',
  sources: 'Focus Taiwan/CNA • AP',
  timeStamp: '08:00 UTC (polls close)',
  hl1: 'KMT KEEPS TAIPEI',
  hl2: 'AS TAIWAN VOTES',
  dek: '22 races: KMT 11, DPP 10, Indep. 1; Chiang holds Taipei (53.7%); Prop. 22 nuclear passes (~62%); Taipei says 33 PLA aircraft & 8 ships.',
  why: 'DPP doubles its 2022 tally & flips Taichung; Prop. 22 ends nuclear-free policy amid AI power demand.',
};

const GRID_SCENES: SceneStory[] = [
  {
    id: 'kunar',
    pin: 2,
    region: 'S. ASIA',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    sources: 'AP • SCMP',
    timeStamp: '≈05:30 UTC',
    hl1: 'AFGHAN SCHOOL',
    hl2: 'BLAST KILLS 10',
    dek: 'Officials say mining explosives depot erupted by school; 110 hurt, mostly kids.',
    why: 'Asadabad classrooms collapsed; officials blame depot neglect, open probe.',
  },
  {
    id: 'victoria',
    pin: 3,
    region: 'OCEANIA',
    beat: 'Politics',
    tier: 'CONFIRMED',
    sources: 'The Guardian • ABC',
    timeStamp: '09:30 UTC',
    hl1: 'LIBERALS WIN',
    hl2: 'VICTORIA',
    dek: 'Coalition ends 12-yr Labor rule; Jess Wilson set to lead state.',
    why: '1st elected woman premier; Labor leader Ben Carroll loses Niddrie.',
  },
  {
    id: 'myanmar',
    pin: 4,
    region: 'SE ASIA',
    beat: 'Conflict',
    tier: 'REPORTED',
    sources: 'The Guardian',
    timeStamp: 'SAT 28 NOV',
    hl1: 'MYANMAR WEDDING',
    hl2: 'STRIKE KILLS ~20',
    dek: 'Group says airstrike kills ~20 at Moe Bye; 40+ hurt.',
    why: 'Witnesses say displaced families hit & a 2nd bomb struck rescuers.',
  },
  {
    id: 'russia',
    pin: 5,
    region: 'E. EUR',
    beat: 'Conflict',
    tier: 'CLAIM',
    sources: 'CBS News',
    timeStamp: 'SAT 28 NOV',
    hl1: 'RUSSIA: 1,246',
    hl2: 'DRONES DOWNED',
    dek: '123 near Moscow; Moscow calls it a record; strikes also hit Ukraine.',
    why: 'Kyiv has not confirmed count; Ukraine says strikes hit Russian oil sites.',
  },
  {
    id: 'saudi',
    pin: 6,
    region: 'M. EAST',
    beat: 'Conflict',
    tier: 'CLAIM',
    sources: 'Xinhua',
    timeStamp: 'SAT 28 NOV',
    hl1: 'SAUDI SAYS',
    hl2: 'MISSILE DOWNED',
    dek: 'Riyadh intercept; Xinhua: retaliation hits Sanaa & Mokha.',
    why: 'Houthi media cite 15 hurt in Sanaa & fire at Mokha power plant.',
  },
  {
    id: 'itlos',
    pin: 7,
    region: 'LATAM',
    beat: 'Diplomacy',
    tier: 'OFFICIAL',
    sources: 'ITLOS',
    timeStamp: 'SAT 28 NOV',
    hl1: 'SEA COURT DENIES',
    hl2: 'OIL HALT',
    dek: '18-3 order rejects Argentina bid to halt Falklands oil.',
    why: 'Tribunal cites UNCLOS sovereignty limit; Sea Lion drilling proceeds.',
  },
  {
    id: 'la',
    pin: 8,
    region: 'N. AMER',
    beat: 'Disaster',
    tier: 'OFFICIAL',
    sources: 'USGS',
    timeStamp: '17:30 UTC',
    hl1: 'M5.0 QUAKE',
    hl2: 'HITS L.A.',
    dek: 'Manhattan Beach 17:30 UTC; brief LAX checks.',
    why: 'M4.5 & dozens of aftershocks; ShakeAlert fired; no tsunami threat.',
  },
  {
    id: 'tbilisi',
    pin: 9,
    region: 'E. EUR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    sources: 'AFP • Arab News',
    timeStamp: 'SAT 28 NOV',
    hl1: 'TBILISI RALLY',
    hl2: 'DRAWS THOUSANDS',
    dek: 'Pro-EU rally marks 2 yrs since accession talks shelved.',
    why: 'Opposition faces court ban bid; Zourabichvili backed rally.',
  },
  {
    id: 'algeria',
    pin: 10,
    region: 'N. AFR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    sources: 'Africanews • APS',
    timeStamp: 'SAT 28 NOV',
    hl1: '24M VOTE',
    hl2: 'IN ALGERIA',
    dek: 'Local polls in 1,541 communes; voting extended to 8pm.',
    why: 'ANIE cites 34.52% municipal & 32.96% provincial turnout across polls.',
  },
  {
    id: 'crete',
    pin: 11,
    region: 'W. EUR',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    sources: 'AP • AFP',
    timeStamp: 'SAT 28 NOV',
    hl1: '1,200+ MIGRANTS',
    hl2: 'REACH CRETE',
    dek: '1,200+ reach Crete & Gavdos; 2 dead.',
    why: 'Libya crossings surge; Frontex & Greek coast guard rescue boats.',
  },
  {
    id: 'copa',
    pin: 12,
    region: 'LATAM',
    beat: 'Culture',
    tier: 'CONFIRMED',
    sources: 'CONMEBOL • FIFA',
    timeStamp: '20:00 UTC',
    hl1: 'PALMEIRAS LIFT',
    hl2: 'COPA LIBERTADORES',
    dek: "Sosa 52' winner in Montevideo beats Estudiantes 1-0; 4th title.",
    why: 'Breaks 25-25 title tie with Argentina; Brazil leads 26-25.',
  },
  {
    id: 'netanyahu',
    pin: 13,
    region: 'M. EAST',
    beat: 'Politics',
    tier: 'REPORTED',
    sources: 'The Guardian',
    timeStamp: 'SAT 28 NOV',
    hl1: 'NETANYAHU OFFERS',
    hl2: 'UNITY DEAL',
    dek: 'Offers rival Eisenkot 1st term in unity bid.',
    why: 'Eisenkot would serve first in rotation; 24h seriousness test.',
  },
  {
    id: 'sa_funeral',
    pin: 14,
    region: 'S.S. AFR',
    beat: 'Culture',
    tier: 'OFFICIAL',
    sources: 'The Presidency SA',
    timeStamp: 'SAT 28 NOV',
    hl1: 'S. AFRICA HOLDS',
    hl2: 'STATE FUNERAL',
    dek: 'Mlambo-Ngcuka funeral; Ramaphosa eulogy.',
    why: 'Ex-deputy president & ex-UN Women chief honoured in Eastern Cape.',
  },
  {
    id: 'macys',
    pin: 15,
    region: 'N. AMER',
    beat: 'Culture',
    tier: 'CONFIRMED',
    sources: 'AP • CBS',
    timeStamp: '13:30 UTC',
    hl1: "MACY'S 100TH",
    hl2: 'PARADE',
    dek: 'First storm delay; NYC 2.5-mi route rolls Sat.',
    why: '100th edition: 28 floats, 100 balloons; Gaynor & LL Cool J on route.',
  },
  {
    id: 'tiangong',
    pin: 16,
    region: 'S. ASIA',
    beat: 'Tech',
    tier: 'REPORTED',
    sources: 'AP',
    timeStamp: 'SAT 28 NOV',
    hl1: 'LIVE LINK',
    hl2: 'FROM ORBIT',
    dek: 'Pakistan PM calls astronaut Zeeshan Ali aboard Tiangong.',
    why: "First Pakistani astronaut on China's station; call from Islamabad.",
  },
];

const DIGEST_STORIES: DigestStory[] = [
  // Col 1 (W1-W8)
  { id: 'W1', region: 'SE ASIA', beat: 'Health', lead: 'Jakarta', text: 'Robot heart centre opens', detail: '23-storey hub', sources: 'Kompas • Antara', timeStamp: 'Sat' },
  { id: 'W2', region: 'SE ASIA', beat: 'Climate', lead: 'Thailand', text: 'Mining chemical ban', detail: 'Curbs arsenic', sources: 'Bkk Post • Nation', timeStamp: 'Sat' },
  { id: 'W3', region: 'S.S. AFR', beat: 'Health', lead: 'Somalia', text: '1.4M kids polio drive', detail: '30 districts', sources: 'Somalia MoH', timeStamp: 'Sat' },
  { id: 'W4', region: 'N. AMER', beat: 'Culture', lead: 'Football', text: 'Canada beats Panama 4-0', detail: 'WC & LA28', sources: 'Concacaf • AP', timeStamp: 'Sat' },
  { id: 'W5', region: 'W. EUR', beat: 'Trade', lead: 'EU Trade', text: 'Delays hybrid CO2 rule', detail: 'Delayed to 2030', sources: 'Reuters', timeStamp: 'Sat' },
  { id: 'W6', region: 'E. ASIA', beat: 'Tech', lead: 'S. Korea', text: '2.4GW AI hub breaks ground', detail: 'Donghae', sources: 'Korea Herald • Chosun', timeStamp: 'Sat' },
  { id: 'W7', region: 'W. EUR', beat: 'Culture', lead: 'England', text: 'Brentford routs Man Utd 4-0', detail: 'Old Trafford', sources: 'NBC • Al Jazeera', timeStamp: 'Sat' },
  { id: 'W8', region: 'W. EUR', beat: 'Politics', lead: 'Paris', text: 'Thousands march vs femicide', detail: 'French rallies', sources: 'AFP', timeStamp: 'Sat' },
  // Col 2 (W9-W16)
  { id: 'W9', region: 'GLOBAL', beat: 'Economy', lead: 'Bitcoin', text: 'Slips under $60K (~$59.5K)', detail: 'Liquidations', sources: 'Eurasia • Open. Bell', timeStamp: 'Sat' },
  { id: 'W10', region: 'E. EUR', beat: 'Politics', lead: 'Tirana', text: 'Protests violent; 30+ hurt', detail: 'Clashes', sources: 'Wash. Post • LA Times', timeStamp: 'Sat' },
  { id: 'W11', region: 'E. ASIA', beat: 'Disaster', lead: 'Kamchatka', text: 'Deep M6.7 quake in Russia', detail: 'No tsunami', sources: 'USGS', timeStamp: '13:15 UTC' },
  { id: 'W12', region: 'M. EAST', beat: 'Economy', lead: 'Iran', text: 'Rial plunges to ~2.99M/$1', detail: 'Record low', sources: 'Reuters • Arab News', timeStamp: 'Sat' },
  { id: 'W13', region: 'M. EAST', beat: 'Culture', lead: 'Qatar GP', text: 'Russell takes F1 pole', detail: 'Lusail', sources: 'F1.com • Motorsport', timeStamp: 'Sat' },
  { id: 'W14', region: 'S. ASIA', beat: 'Health', lead: 'WHO', text: 'Urges measles action', detail: 'S. & SE Asia', sources: 'WHO', timeStamp: 'Sat' },
  { id: 'W15', region: 'SE ASIA', beat: 'Climate', lead: 'SE Asia', text: 'KL floods; Thai 14-prov. alert', detail: 'Monsoon', sources: 'Malay Mail • The Star', timeStamp: 'Sat' },
  { id: 'W16', region: 'SE ASIA', beat: 'Trade', lead: 'Vietnam', text: 'Mekong summits: Dry Port', detail: 'CLMV/ACMECS', sources: 'VNA • VietnamNet', timeStamp: 'Sat' },
  // Col 3 (W17-W24)
  { id: 'W17', region: 'S. ASIA', beat: 'Politics', lead: 'India', text: 'Gandhi slams BJP bill', detail: 'Delimitation', sources: 'The Hindu • Ind. Exp.', timeStamp: 'Sat' },
  { id: 'W18', region: 'N. AFR', beat: 'Diplomacy', lead: 'Sudan', text: 'Army chief accuses 4 states', detail: 'Alleges RSF aid', sources: 'Sudan Tribune', timeStamp: 'Sat' },
  { id: 'W19', region: 'LATAM', beat: 'Diplomacy', lead: 'Costa Rica', text: 'Albanese leaves after 50h bar', detail: 'Flies to Mexico', sources: 'AP • Al-Monitor', timeStamp: 'Sat' },
  { id: 'W20', region: 'OCEANIA', beat: 'Climate', lead: 'Flinders', text: 'Fire burns Sat (16,134 ha)', detail: 'Rain slows', sources: 'AAP • The Guardian', timeStamp: 'Sat' },
  { id: 'W21', region: 'OCEANIA', beat: 'Culture', lead: 'Rugby', text: 'All Blacks beat England 26-8', detail: 'Twickenham', sources: 'Guardian • CNA', timeStamp: '16:40 UTC' },
  { id: 'W22', region: 'N. AMER', beat: 'Economy', lead: 'US Retail', text: 'Small Business Saturday', detail: '88% shop small', sources: 'Amex • SBA', timeStamp: 'Sat' },
  { id: 'W23', region: 'GLOBAL', beat: 'Culture', lead: 'Chess', text: 'Gukesh vs Sindarov level 2-2', detail: 'Geneva G4', sources: 'The Guardian', timeStamp: 'Sat' },
  { id: 'W24', region: 'W. EUR', beat: 'Tech', lead: 'UK DWP', text: 'Confirms cyberattack Sat', detail: 'Pay intact', sources: 'UK DWP • The Times', timeStamp: 'Sat' },
];

interface MapPin {
  pin: number;
  label: string;
  lat: number;
  lon: number;
}

const MAP_PINS: MapPin[] = [
  { pin: 1, label: 'Taipei', lat: 25.03, lon: 121.56 },
  { pin: 2, label: 'Kunar', lat: 34.87, lon: 71.15 },
  { pin: 3, label: 'Melbourne', lat: -37.81, lon: 144.96 },
  { pin: 4, label: 'Moe Bye', lat: 19.90, lon: 97.10 },
  { pin: 5, label: 'Moscow', lat: 55.76, lon: 37.62 },
  { pin: 6, label: 'Riyadh', lat: 24.71, lon: 46.68 },
  { pin: 7, label: 'Falklands', lat: -51.70, lon: -57.85 },
  { pin: 8, label: 'L.A.', lat: 33.88, lon: -118.41 },
  { pin: 9, label: 'Tbilisi', lat: 41.72, lon: 44.79 },
  { pin: 10, label: 'Algiers', lat: 36.77, lon: 3.06 },
  { pin: 11, label: 'Crete', lat: 35.24, lon: 24.81 },
  { pin: 12, label: 'Montevideo', lat: -34.90, lon: -56.16 },
  { pin: 13, label: 'Jerusalem', lat: 31.77, lon: 35.21 },
  { pin: 14, label: 'E. Cape', lat: -32.50, lon: 27.50 },
  { pin: 15, label: 'New York', lat: 40.76, lon: -73.98 },
];

function tallyEdition() {
  const scenes: SceneStory[] = [HERO_STORY, ...GRID_SCENES];
  const regions = new Map<string, number>();
  const beats = new Map<string, number>();
  let official = 0, confirmed = 0, reported = 0, claim = 0;
  let sourced = 0;

  for (const s of scenes) {
    regions.set(s.region, (regions.get(s.region) ?? 0) + 1);
    beats.set(s.beat, (beats.get(s.beat) ?? 0) + 1);
    if (s.sources.trim().length > 0) sourced++;
    if (s.tier === 'OFFICIAL') official++;
    else if (s.tier === 'CONFIRMED') confirmed++;
    else if (s.tier === 'REPORTED') reported++;
    else if (s.tier === 'CLAIM') claim++;
  }
  for (const d of DIGEST_STORIES) {
    regions.set(d.region, (regions.get(d.region) ?? 0) + 1);
    beats.set(d.beat, (beats.get(d.beat) ?? 0) + 1);
    if (d.sources.trim().length > 0) sourced++;
  }

  const stories = scenes.length + DIGEST_STORIES.length;
  let maxBeatCount = 0;
  for (const v of beats.values()) if (v > maxBeatCount) maxBeatCount = v;

  return {
    stories,
    regionCount: regions.size,
    beatCount: beats.size,
    scenes: scenes.length,
    sourced,
    official,
    confirmed,
    reported,
    claim,
    maxBeatPct: (maxBeatCount / stories) * 100,
    regions,
    beats,
  };
}

// ============================================================================
// EDITORIAL ILLUSTRATION HELPERS (Normalized 0..1 frame + seeded hand-ink)
// ============================================================================
class ArtPen {
  readonly c: RasterCanvas;
  readonly r: Rect;
  readonly rng: () => number;

  constructor(c: RasterCanvas, r: Rect, seed: number) {
    this.c = c;
    this.r = r;
    this.rng = makeRng(seed);
  }

  px(nx: number): number {
    return this.r.x + nx * this.r.w;
  }

  py(ny: number): number {
    return this.r.y + ny * this.r.h;
  }

  pw(nw: number): number {
    return nw * this.r.w;
  }

  ph(nh: number): number {
    return nh * this.r.h;
  }

  rect(nx: number, ny: number, nw: number, nh: number, col: RGB, alpha = 1): void {
    this.c.fillRect(this.px(nx), this.py(ny), this.pw(nw), this.ph(nh), col, alpha);
  }

  poly(npts: Poly, col: RGB, jitter = 0, alpha = 1): void {
    const pts: Pt[] = npts.map(([nx, ny]) => [
      this.px(nx) + (jitter ? (this.rng() - 0.5) * jitter : 0),
      this.py(ny) + (jitter ? (this.rng() - 0.5) * jitter : 0),
    ]);
    this.c.fillPoly(pts, col, alpha);
  }

  stroke(npts: Poly, width: number, col: RGB, closed = false, alpha = 1): void {
    const pts: Pt[] = npts.map(([nx, ny]) => [this.px(nx), this.py(ny)]);
    this.c.strokePolyline(pts, width, col, closed, alpha);
  }

  circle(nx: number, ny: number, nrH: number, col: RGB, alpha = 1): void {
    const rad = nrH * this.r.h;
    this.c.fillCircle(this.px(nx), this.py(ny), rad, col, alpha);
  }

  ellipse(nx: number, ny: number, rxN: number, ryN: number, col: RGB, alpha = 1): void {
    this.c.fillEllipse(this.px(nx), this.py(ny), this.pw(rxN), this.ph(ryN), col, alpha);
  }

  // Deterministic editorial pen-hatching inside normalized rect
  hatch(nx: number, ny: number, nw: number, nh: number, stepPx: number, col: RGB, alpha = 0.22): void {
    const x0 = this.px(nx), y0 = this.py(ny), w = this.pw(nw), h = this.ph(nh);
    for (let d = -h; d < w; d += stepPx) {
      const lx0 = x0 + Math.max(0, d);
      const ly0 = y0 + Math.max(0, -d);
      const lx1 = x0 + Math.min(w, d + h);
      const ly1 = y0 + Math.min(h, w - d);
      if (lx1 > lx0) this.c.drawLine(lx0, ly0, lx1, ly1, 0.85, col, alpha);
    }
  }

  // Tailored human silhouette (expressive shoulders, coat, head — NEVER stick figure or clone pawn)
  person(
    nx: number,
    baseNy: number,
    heightN: number,
    coatCol: RGB,
    headCol: RGB,
    opts?: { armRaise?: 'left' | 'right' | 'both' | 'none'; lean?: number; widthScale?: number }
  ): void {
    const h = heightN * this.r.h;
    const ws = opts?.widthScale ?? 1.0;
    const lean = (opts?.lean ?? 0) * h;
    const cx = this.px(nx);
    const by = this.py(baseNy);
    const headR = h * 0.14;
    const shY = by - h * 0.68;
    const shW = h * 0.25 * ws;
    const hemW = h * 0.31 * ws;
    // Coat torso polygon
    this.c.fillPoly(
      [
        [cx - shW + lean * 0.6, shY],
        [cx + shW + lean * 0.6, shY],
        [cx + hemW, by],
        [cx - hemW, by],
      ],
      coatCol
    );
    // Head
    this.c.fillCircle(cx + lean, shY - headR * 1.08, headR, headCol);
    // Optional raised arm
    if (opts?.armRaise === 'left' || opts?.armRaise === 'both') {
      this.c.drawLine(cx - shW * 0.8 + lean * 0.5, shY + h * 0.06, cx - shW * 1.45, shY - h * 0.34, h * 0.11, coatCol);
    }
    if (opts?.armRaise === 'right' || opts?.armRaise === 'both') {
      this.c.drawLine(cx + shW * 0.8 + lean * 0.5, shY + h * 0.06, cx + shW * 1.45, shY - h * 0.34, h * 0.11, coatCol);
    }
  }
}

// ============================================================================
// 16 PAIRWISE-DISTINCT EDITORIAL SCENE PAINTERS
// ============================================================================
function drawSceneArt(c: RasterCanvas, r: Rect, id: SceneId): void {
  c.setClip(r);
  const p = new ArtPen(c, r, 1009 + id.length * 71 + id.charCodeAt(0) * 13);

  switch (id) {
    case 'taiwan': {
      // Hero 546x136: Taipei 101, misty Yangmingshan hills, foreground hand dropping ballot into VOTE box, subtle PLA silhouettes
      p.rect(0, 0, 1, 0.62, [214, 227, 234]); // misty morning sky
      p.rect(0, 0.58, 1, 0.42, [196, 206, 208]); // city mist
      // Layered mountain ridges
      p.poly([[0, 0.66], [0.16, 0.42], [0.34, 0.54], [0.54, 0.36], [0.76, 0.48], [0.92, 0.40], [1, 0.52], [1, 0.82], [0, 0.82]], [148, 168, 174], 0.8);
      p.poly([[0, 0.72], [0.22, 0.52], [0.44, 0.62], [0.68, 0.48], [0.88, 0.58], [1, 0.54], [1, 0.86], [0, 0.86]], [114, 138, 146], 0.6);
      // Distant Taipei skyline blocks
      const bldgs: [number, number, number][] = [
        [0.04, 0.64, 0.06], [0.11, 0.59, 0.05], [0.28, 0.62, 0.05], [0.36, 0.56, 0.06],
        [0.44, 0.60, 0.05], [0.64, 0.58, 0.06], [0.72, 0.62, 0.05], [0.80, 0.57, 0.07], [0.90, 0.63, 0.06],
      ];
      for (const [bx, by, bw] of bldgs) p.rect(bx, by, bw, 0.86 - by, [92, 114, 126]);
      // Iconic Taipei 101 centered-right (x=0.55)
      const tx = 0.55;
      p.rect(tx - 0.026, 0.68, 0.052, 0.20, [52, 84, 104]); // broad base
      for (let tier = 0; tier < 6; tier++) {
        const ty = 0.24 + tier * 0.074;
        p.poly(
          [
            [tx - 0.025, ty],
            [tx + 0.025, ty],
            [tx + 0.020, ty + 0.066],
            [tx - 0.020, ty + 0.066],
          ],
          tier % 2 === 0 ? [44, 78, 98] : [58, 94, 114]
        );
        p.rect(tx - 0.025, ty, 0.050, 0.011, [168, 200, 212]);
        p.rect(tx - 0.014, ty + 0.032, 0.028, 0.010, [218, 232, 236], 0.55);
      }
      p.rect(tx - 0.012, 0.16, 0.024, 0.085, [44, 78, 98]);
      p.rect(tx - 0.003, 0.06, 0.006, 0.105, [36, 62, 78]); // spire
      // Subtle distant PLA aircraft silhouettes top-right + tiny naval silhouettes on far right water
      const jets: [number, number][] = [[0.78, 0.14], [0.84, 0.19], [0.90, 0.13]];
      for (const [jx, jy] of jets) {
        p.poly([[jx - 0.018, jy], [jx + 0.014, jy - 0.012], [jx + 0.006, jy + 0.014]], [72, 86, 98]);
      }
      p.rect(0.70, 0.78, 0.30, 0.10, [78, 108, 128]); // strait strip
      p.poly([[0.77, 0.79], [0.84, 0.79], [0.83, 0.82], [0.78, 0.82]], [46, 58, 68]);
      p.rect(0.80, 0.76, 0.012, 0.03, [46, 58, 68]);
      p.poly([[0.89, 0.80], [0.95, 0.80], [0.94, 0.825], [0.90, 0.825]], [46, 58, 68]);
      // Voters queuing on midground right-center (varied heights/colors)
      p.person(0.41, 0.88, 0.25, [54, 68, 86], [218, 182, 152], { widthScale: 0.9 });
      p.person(0.46, 0.88, 0.22, [132, 62, 54], [212, 174, 144], { widthScale: 0.95 });
      p.person(0.64, 0.88, 0.26, [44, 92, 68], [220, 186, 156], { widthScale: 0.92 });
      p.person(0.70, 0.88, 0.23, [76, 72, 68], [208, 170, 140], { widthScale: 0.88 });
      // Prominent foreground ballot box (left) + dramatic sleeve/hand inserting paper ballot
      p.rect(0.08, 0.58, 0.24, 0.31, [34, 62, 90]); // ballot box front
      p.poly([[0.08, 0.58], [0.13, 0.51], [0.35, 0.51], [0.32, 0.58]], [56, 88, 118]); // box lid
      p.poly([[0.32, 0.58], [0.35, 0.51], [0.35, 0.84], [0.32, 0.89]], [24, 46, 68]); // box side
      p.rect(0.165, 0.535, 0.095, 0.018, [16, 22, 30]); // ballot slot
      p.rect(0.125, 0.66, 0.15, 0.115, PAL.white); // VOTE plaque
      drawText(c, 'VOTE', p.px(0.20), p.py(0.688), { style: 'sansBold', size: 11.5, color: [34, 62, 90], align: 'center', sx: 1.04 });
      // White paper ballot with red stamp being inserted
      p.poly([[0.175, 0.545], [0.195, 0.33], [0.275, 0.35], [0.252, 0.545]], PAL.white);
      p.circle(0.228, 0.435, 0.038, PAL.brick);
      // Forearm/sleeve + hand holding ballot from top-left
      p.poly([[0.0, 0.24], [0.14, 0.34], [0.195, 0.38], [0.165, 0.46], [0.0, 0.38]], [46, 52, 64]);
      p.ellipse(0.188, 0.40, 0.032, 0.065, [224, 186, 152]);
      p.hatch(0.08, 0.58, 0.24, 0.30, 6, PAL.ink, 0.14);
      // Clean dark bottom caption bar
      p.rect(0, 0.86, 1, 0.14, [24, 30, 38]);
      drawText(c, 'Taipei 101 & local polls  •  Taipei says 33 PLA aircraft & 8 ships near island', r.x + 8, r.y + r.h - 14.5, {
        style: 'sansReg',
        size: 8.6,
        color: [236, 232, 224],
        sx: 1.0,
      });
      break;
    }

    case 'kunar': {
      // Afghan school building + multi-lobe dark smoke plume + Hindu Kush mountains + ambulance
      p.rect(0, 0, 1, 1, [232, 218, 194]); // dusty ochre sky
      p.poly([[0, 0.62], [0.18, 0.32], [0.38, 0.50], [0.58, 0.26], [0.80, 0.46], [1, 0.30], [1, 0.78], [0, 0.78]], [184, 158, 126], 0.6);
      p.rect(0, 0.74, 1, 0.26, [164, 138, 106]); // arid ground
      // Multi-lobe billowing blast smoke rising right-up from behind school
      const lobes: [number, number, number, RGB][] = [
        [0.44, 0.54, 0.22, [74, 66, 62]],
        [0.54, 0.38, 0.24, [62, 56, 52]],
        [0.65, 0.24, 0.25, [82, 76, 72]],
        [0.76, 0.16, 0.22, [104, 98, 92]],
        [0.48, 0.62, 0.18, [166, 74, 38]],
      ];
      for (const [lx, ly, lr, col] of lobes) p.circle(lx, ly, lr, col);
      // School building on left with collapsed right corner
      p.rect(0.08, 0.44, 0.34, 0.34, [218, 196, 164]);
      p.poly([[0.06, 0.45], [0.25, 0.31], [0.43, 0.45]], [136, 76, 54]);
      // Windows
      for (let i = 0; i < 3; i++) p.rect(0.11 + i * 0.085, 0.52, 0.055, 0.12, [58, 52, 48]);
      p.poly([[0.36, 0.52], [0.45, 0.64], [0.49, 0.78], [0.34, 0.78]], [142, 122, 98]); // rubble pile
      // White ambulance with crisp red cross in foreground right
      p.rect(0.62, 0.62, 0.26, 0.18, PAL.white);
      p.poly([[0.88, 0.67], [0.94, 0.72], [0.94, 0.80], [0.88, 0.80]], PAL.white);
      p.rect(0.885, 0.69, 0.04, 0.06, [92, 134, 158]);
      p.rect(0.71, 0.66, 0.075, 0.028, PAL.brick);
      p.rect(0.734, 0.635, 0.028, 0.08, PAL.brick);
      p.circle(0.68, 0.81, 0.068, PAL.ink);
      p.circle(0.88, 0.81, 0.068, PAL.ink);
      p.hatch(0.08, 0.44, 0.34, 0.34, 5, PAL.ink, 0.12);
      break;
    }

    case 'victoria': {
      // Melbourne skyline (Eureka + Arts Centre spire) + Yarra + Southern Cross ballot box + voters
      p.rect(0, 0, 1, 0.68, [198, 224, 240]); // bright Australian sky
      // Melbourne CBD towers
      p.rect(0.06, 0.34, 0.09, 0.38, [88, 114, 138]);
      p.rect(0.17, 0.22, 0.08, 0.50, [62, 92, 122]);
      // Eureka Tower with gold crown
      p.rect(0.28, 0.12, 0.075, 0.60, [48, 76, 108]);
      p.rect(0.28, 0.12, 0.075, 0.08, [212, 168, 56]);
      // Arts Centre Melbourne white lattice spire
      p.poly([[0.46, 0.08], [0.51, 0.56], [0.41, 0.56]], [242, 244, 248]);
      p.rect(0.39, 0.56, 0.14, 0.16, [120, 136, 150]);
      p.rect(0.57, 0.32, 0.09, 0.40, [74, 100, 126]);
      // Calm teal Yarra River
      p.rect(0, 0.68, 1, 0.14, [72, 134, 156]);
      p.rect(0, 0.80, 1, 0.20, [216, 206, 188]);
      // Prominent Southern Cross ballot box right-center
      p.rect(0.65, 0.46, 0.23, 0.42, [28, 58, 102]);
      p.rect(0.69, 0.49, 0.14, 0.03, [14, 20, 30]);
      p.poly([[0.72, 0.49], [0.74, 0.26], [0.83, 0.28], [0.80, 0.49]], PAL.white); // ballot card
      // 4 crisp Southern Cross stars
      for (const [sx, sy] of [[0.76, 0.60], [0.71, 0.70], [0.81, 0.68], [0.76, 0.79]]) p.circle(sx, sy, 0.032, PAL.white);
      // Two varied voters on left foreground
      p.person(0.16, 0.96, 0.46, [48, 86, 128], [218, 182, 152]);
      p.person(0.28, 0.96, 0.40, [142, 68, 62], [208, 170, 142], { lean: 0.08 });
      break;
    }

    case 'myanmar': {
      // Wooden wedding pavilion + festive triangular bunting + glowing candles + lone jet high right
      p.rect(0, 0, 1, 0.62, [232, 188, 142]); // warm golden dusk
      p.poly([[0, 0.66], [0.24, 0.44], [0.56, 0.56], [0.84, 0.42], [1, 0.54], [1, 0.84], [0, 0.84]], [96, 114, 78]); // Shan hills
      p.rect(0, 0.78, 1, 0.22, [82, 74, 58]);
      // Carved wooden wedding pavilion with tiered Shan roof
      p.rect(0.22, 0.48, 0.48, 0.36, [126, 76, 46]);
      p.rect(0.27, 0.53, 0.38, 0.28, [238, 198, 134]); // warm lit interior
      p.poly([[0.16, 0.50], [0.46, 0.30], [0.76, 0.50]], [114, 46, 36]);
      p.poly([[0.28, 0.36], [0.46, 0.22], [0.64, 0.36]], [142, 58, 42]);
      // Festive colorful bunting garlands strung from roof eaves
      p.stroke([[0.04, 0.38], [0.20, 0.49], [0.46, 0.44], [0.74, 0.49], [0.96, 0.38]], 1.1, PAL.ink);
      const flags: [number, number, RGB][] = [
        [0.10, 0.43, PAL.brick], [0.17, 0.47, [224, 174, 48]], [0.30, 0.46, [44, 128, 116]],
        [0.42, 0.44, PAL.brick], [0.54, 0.45, [224, 174, 48]], [0.66, 0.47, [44, 128, 116]], [0.84, 0.44, PAL.brick],
      ];
      for (const [fx, fy, fcol] of flags) p.poly([[fx - 0.028, fy], [fx + 0.028, fy], [fx, fy + 0.11]], fcol);
      // Glowing ceremonial candles in foreground
      for (const cx of [0.16, 0.34, 0.58, 0.76]) {
        p.rect(cx - 0.014, 0.78, 0.028, 0.16, [246, 238, 218]);
        p.circle(cx, 0.74, 0.045, [244, 178, 42]);
      }
      // Stark dark military jet silhouette high upper-right
      p.poly([[0.82, 0.17], [0.94, 0.11], [0.89, 0.23], [0.86, 0.18]], [36, 38, 44]);
      break;
    }

    case 'russia': {
      // Midnight navy sky + colorful St. Basil's onion domes + green radar sweep + delta drones (100% distinct from Saudi)
      p.rect(0, 0, 1, 1, [20, 30, 52]); // deep midnight navy
      // Luminous emerald radar rings + sweep wedge on right
      const rx = 0.74, ry = 0.56;
      for (const rad of [0.24, 0.40, 0.56]) {
        const ring = gArcPts(p.px(rx), p.py(ry), rad * r.h, rad * r.h, Math.PI * 0.9, Math.PI * 2.1, 22);
        c.strokePolyline(ring, 1.0, [56, 172, 108], false, 0.65);
      }
      p.poly([[rx, ry], [rx - 0.14, 0.12], [rx + 0.06, 0.08]], [58, 190, 118], 0, 0.25);
      // 3 crisp delta-wing drones + crimson target blips
      for (const [dx, dy] of [[0.58, 0.24], [0.76, 0.18], [0.88, 0.36]]) {
        p.poly([[dx - 0.055, dy + 0.04], [dx + 0.035, dy - 0.03], [dx + 0.015, dy + 0.09]], [198, 216, 232]);
        p.circle(dx, dy + 0.02, 0.032, [224, 66, 56]);
      }
      // Kremlin wall + St. Basil's colorful onion domes on left (shifted clear of pin 5)
      p.rect(0, 0.78, 0.58, 0.22, [118, 42, 38]);
      // Central tented spire
      p.poly([[0.25, 0.14], [0.31, 0.56], [0.19, 0.56]], [222, 212, 192]);
      p.rect(0.19, 0.56, 0.12, 0.24, [156, 52, 44]);
      p.circle(0.25, 0.14, 0.055, [228, 184, 58]);
      // Colorful onion domes
      const domes: [number, number, number, RGB][] = [
        [0.12, 0.54, 0.105, [196, 54, 46]],
        [0.19, 0.45, 0.10, [48, 146, 92]],
        [0.33, 0.45, 0.105, [54, 108, 178]],
        [0.42, 0.54, 0.10, [224, 172, 48]],
      ];
      for (const [dx, dy, dr, col] of domes) {
        p.rect(dx - 0.032, dy + 0.06, 0.064, 0.78 - dy, [218, 206, 186]);
        p.circle(dx, dy, dr, col);
        p.poly([[dx - 0.025, dy - 0.05], [dx, dy - 0.15], [dx + 0.025, dy - 0.05]], col);
      }
      break;
    }

    case 'saudi': {
      // Warm Arabian apricot desert sunset + golden sand dunes + Riyadh Kingdom Centre parabolic tower + high intercept arc
      p.rect(0, 0, 1, 0.68, [242, 198, 152]); // warm apricot sky
      p.rect(0, 0.38, 1, 0.30, [246, 216, 176]);
      // Sweeping golden dunes
      p.poly([[0, 0.72], [0.25, 0.58], [0.55, 0.70], [0.85, 0.62], [1, 0.68], [1, 1], [0, 1]], [212, 166, 98]);
      p.poly([[0, 0.84], [0.35, 0.72], [0.72, 0.86], [1, 0.76], [1, 1], [0, 1]], [186, 138, 76]);
      // Riyadh skyline right: iconic Kingdom Centre tower (inverted parabolic arch cutout!) + Faisaliyah pyramid
      p.rect(0.70, 0.16, 0.11, 0.58, [104, 118, 134]);
      p.ellipse(0.755, 0.24, 0.036, 0.11, [242, 198, 152]); // signature parabolic arch hole
      p.rect(0.72, 0.16, 0.07, 0.03, [104, 118, 134]); // skybridge top
      p.poly([[0.84, 0.74], [0.89, 0.28], [0.94, 0.74]], [126, 136, 148]); // Al Faisaliyah
      p.circle(0.89, 0.42, 0.045, [224, 186, 92]);
      p.rect(0.60, 0.46, 0.07, 0.28, [138, 144, 152]);
      // Crisp parabolic missile trail from lower-left + interceptor streak from Riyadh meeting in bright burst
      const incoming = gQuadPts([p.px(0.06), p.py(0.74)], [p.px(0.22), p.py(0.32)], [p.px(0.38), p.py(0.24)], 14);
      c.strokePolyline(incoming, 1.8, PAL.white, false, 0.92);
      const intercept = gQuadPts([p.px(0.66), p.py(0.62)], [p.px(0.52), p.py(0.34)], [p.px(0.38), p.py(0.24)], 12);
      c.strokePolyline(intercept, 1.6, PAL.brick, false, 0.92);
      // Starburst flash at intercept point
      p.circle(0.38, 0.24, 0.11, [246, 138, 42]);
      p.circle(0.38, 0.24, 0.06, PAL.white);
      break;
    }

    case 'itlos': {
      // Courthouse portico + mahogany wooden gavel (ZERO scales!) + South Atlantic waves + Sea Lion rig
      p.rect(0, 0, 1, 0.62, [212, 224, 234]); // crisp maritime sky
      // Neoclassical Hamburg ITLOS courthouse portico on left
      p.poly([[0.03, 0.26], [0.22, 0.10], [0.41, 0.26]], [226, 218, 204]);
      p.rect(0.05, 0.26, 0.34, 0.05, [196, 188, 172]);
      for (const cx of [0.08, 0.16, 0.24, 0.32]) p.rect(cx, 0.31, 0.042, 0.38, [238, 232, 222]);
      // Offshore Sea Lion oil drilling derrick silhouetted on right horizon
      p.rect(0.76, 0.48, 0.14, 0.10, [64, 78, 92]);
      p.poly([[0.80, 0.48], [0.83, 0.20], [0.86, 0.48]], [48, 60, 74]);
      p.rect(0.78, 0.58, 0.02, 0.12, [48, 60, 74]);
      p.rect(0.86, 0.58, 0.02, 0.12, [48, 60, 74]);
      // Deep Atlantic waves across bottom
      p.rect(0, 0.64, 1, 0.36, [44, 92, 126]);
      p.poly([[0, 0.72], [0.14, 0.64], [0.28, 0.74], [0.44, 0.62], [0.60, 0.74], [0.76, 0.64], [0.92, 0.74], [1, 0.68], [1, 1], [0, 1]], [32, 74, 108]);
      p.stroke([[0, 0.72], [0.14, 0.64], [0.28, 0.74], [0.44, 0.62], [0.60, 0.74], [0.76, 0.64], [0.92, 0.74]], 1.4, PAL.white, false, 0.8);
      // Prominent wooden judge's gavel & soundblock center-foreground
      p.rect(0.36, 0.80, 0.22, 0.11, [118, 68, 36]); // soundblock
      p.poly([[0.40, 0.48], [0.54, 0.36], [0.60, 0.49], [0.46, 0.61]], [136, 76, 38]); // gavel head
      p.stroke([[0.50, 0.48], [0.70, 0.78]], 4.0, [104, 56, 28]); // handle
      break;
    }

    case 'la': {
      // California palms + Manhattan Beach pier + bold red seismograph spike
      p.rect(0, 0, 1, 0.60, [242, 224, 196]); // golden SoCal sky
      p.rect(0, 0.58, 1, 0.24, [78, 146, 174]); // Pacific Ocean
      p.rect(0, 0.78, 1, 0.22, [224, 198, 152]); // sandy beach
      // Manhattan Beach wooden pier & roundhouse right
      p.rect(0.42, 0.61, 0.52, 0.05, [114, 86, 62]);
      for (const px of [0.48, 0.58, 0.68, 0.78, 0.88]) p.rect(px, 0.66, 0.022, 0.18, [96, 72, 52]);
      p.rect(0.84, 0.48, 0.10, 0.13, [222, 212, 194]);
      p.poly([[0.82, 0.48], [0.89, 0.38], [0.96, 0.48]], [162, 68, 52]);
      // Two curved California palm trees on left
      for (const [bx, tx, ty] of [[0.14, 0.19, 0.24], [0.27, 0.23, 0.34]]) {
        const trunk = gQuadPts([p.px(bx), p.py(0.84)], [p.px((bx + tx) / 2 - 0.02), p.py(0.54)], [p.px(tx), p.py(ty)], 10);
        c.strokePolyline(trunk, 3.0, [108, 82, 58]);
        for (const [fx, fy] of [[-0.10, -0.04], [-0.08, 0.08], [0.0, -0.11], [0.09, -0.05], [0.10, 0.07]]) {
          p.stroke([[tx, ty], [tx + fx * 0.6, ty + fy * 0.4 - 0.03], [tx + fx, ty + fy]], 2.2, [54, 118, 66]);
        }
      }
      // Bold brick-red M5.0 seismograph waveform across foreground
      p.stroke(
        [
          [0.02, 0.50], [0.26, 0.50], [0.33, 0.44], [0.38, 0.58], [0.43, 0.20],
          [0.48, 0.82], [0.53, 0.16], [0.58, 0.74], [0.63, 0.34], [0.68, 0.60],
          [0.74, 0.46], [0.80, 0.52], [0.98, 0.50],
        ],
        2.1,
        PAL.brick
      );
      break;
    }

    case 'tbilisi': {
      // Freedom Square + COMPLETE 5-CROSS GEORGIAN FLAG (1 central cross + 4 small Bolnisi crosses!) + EU flag + varied crowd
      p.rect(0, 0, 1, 0.68, [46, 56, 88]); // twilight indigo sky
      // Classical Tbilisi facades & Freedom Square monument
      p.rect(0.02, 0.38, 0.32, 0.36, [186, 152, 116]);
      p.rect(0.66, 0.40, 0.32, 0.34, [174, 140, 108]);
      p.rect(0.485, 0.16, 0.03, 0.58, [224, 214, 194]); // Freedom column
      p.circle(0.50, 0.13, 0.055, [226, 186, 62]); // golden St. George statue
      p.rect(0, 0.72, 1, 0.28, [68, 66, 72]);
      // COMPLETE 5-CROSS GEORGIAN FLAG (left-center, shifted clear of pin 9!)
      const fx = 0.16, fy = 0.12, fw = 0.29, fh = 0.42;
      p.rect(fx - 0.012, fy, 0.012, 0.68, [212, 206, 196]); // flagpole
      p.rect(fx, fy, fw, fh, PAL.white);
      // 1) Central large red St. George cross
      p.rect(fx, fy + fh * 0.40, fw, fh * 0.20, [198, 34, 34]);
      p.rect(fx + fw * 0.43, fy, fw * 0.14, fh, [198, 34, 34]);
      // 2-5) FOUR distinct red Bolnisi crosses in ALL FOUR white quadrants!
      const quads: [number, number][] = [
        [fx + fw * 0.21, fy + fh * 0.20],
        [fx + fw * 0.79, fy + fh * 0.20],
        [fx + fw * 0.21, fy + fh * 0.80],
        [fx + fw * 0.79, fy + fh * 0.80],
      ];
      for (const [qx, qy] of quads) {
        p.rect(qx - 0.024, qy - 0.022, 0.048, 0.044, [198, 34, 34]);
        p.rect(qx - 0.010, qy - 0.056, 0.020, 0.112, [198, 34, 34]);
      }
      // EU Flag (right-center) with gold star ring
      const ex = 0.58, ey = 0.12, ew = 0.27, eh = 0.38;
      p.rect(ex - 0.012, ey, 0.012, 0.66, [212, 206, 196]);
      p.rect(ex, ey, ew, eh, [28, 62, 146]);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        p.circle(ex + ew / 2 + Math.cos(a) * 0.065, ey + eh / 2 + Math.sin(a) * 0.11, 0.024, [242, 204, 52]);
      }
      // Varied pro-EU crowd silhouettes (different heights, coats, raised arms — zero clones!)
      const crowd: [number, number, RGB, 'left' | 'right' | 'both' | 'none'][] = [
        [0.10, 0.44, [42, 54, 74], 'right'],
        [0.21, 0.38, [142, 58, 48], 'none'],
        [0.33, 0.47, [58, 76, 62], 'left'],
        [0.45, 0.41, [82, 68, 56], 'both'],
        [0.57, 0.46, [44, 62, 92], 'right'],
        [0.69, 0.39, [128, 72, 46], 'none'],
        [0.82, 0.45, [54, 52, 64], 'left'],
        [0.92, 0.40, [68, 86, 72], 'none'],
      ];
      for (const [cx, ch, col, arm] of crowd) p.person(cx, 0.99, ch, col, [218, 184, 156], { armRaise: arm });
      break;
    }

    case 'algeria': {
      // Whitewashed Algiers Casbah arches/dome/minaret + green/white Algerian ballot box + voters
      p.rect(0, 0, 1, 0.66, [176, 214, 236]); // bright Mediterranean sky
      p.rect(0, 0.66, 1, 0.14, [46, 114, 162]); // sea strip
      p.rect(0, 0.78, 1, 0.22, [218, 206, 184]);
      // Stepped whitewashed Casbah hillside houses on left
      p.rect(0.04, 0.28, 0.24, 0.50, [242, 238, 228]);
      p.rect(0.18, 0.42, 0.26, 0.36, [232, 226, 214]);
      p.rect(0.32, 0.52, 0.20, 0.26, [244, 240, 232]);
      // Mosque dome & slender minaret
      p.circle(0.16, 0.28, 0.13, [246, 244, 238]);
      p.rect(0.30, 0.12, 0.045, 0.34, [240, 236, 226]);
      p.circle(0.322, 0.12, 0.045, [48, 122, 74]);
      // Horseshoe arches
      for (const [ax, ay] of [[0.10, 0.52], [0.24, 0.56], [0.38, 0.62]]) {
        p.rect(ax, ay, 0.05, 0.16, [68, 96, 122]);
        p.circle(ax + 0.025, ay, 0.05, [68, 96, 122]);
      }
      // Foreground Algerian green-and-white ballot box with red crescent
      p.rect(0.58, 0.44, 0.13, 0.44, [34, 118, 66]);
      p.rect(0.71, 0.44, 0.13, 0.44, PAL.white);
      p.circle(0.71, 0.68, 0.085, PAL.brick);
      p.circle(0.728, 0.68, 0.065, PAL.white);
      p.rect(0.65, 0.46, 0.12, 0.03, PAL.ink);
      p.poly([[0.67, 0.46], [0.69, 0.24], [0.77, 0.26], [0.75, 0.46]], [244, 240, 228]);
      // Voters on right
      p.person(0.90, 0.96, 0.46, [52, 82, 74], [198, 158, 126]);
      p.person(0.51, 0.96, 0.40, [118, 96, 72], [204, 164, 132]);
      break;
    }

    case 'crete': {
      // Aegean cliffs + dark raft + rescue boat + bold rescue-orange lifebuoy in foreground
      p.rect(0, 0, 1, 0.48, [186, 218, 238]);
      // Rugged limestone Crete cliffs on left
      p.poly([[0, 0.18], [0.24, 0.24], [0.34, 0.48], [0, 0.52]], [204, 188, 162]);
      p.poly([[0, 0.30], [0.18, 0.36], [0.26, 0.50], [0, 0.52]], [168, 152, 128]);
      // Deep Mediterranean waves
      p.rect(0, 0.46, 1, 0.54, [38, 94, 142]);
      p.poly([[0, 0.64], [0.20, 0.56], [0.42, 0.66], [0.66, 0.56], [0.88, 0.66], [1, 0.60], [1, 1], [0, 1]], [28, 76, 122]);
      // Inflatable migrant raft midground center-left
      p.ellipse(0.46, 0.56, 0.13, 0.08, [46, 52, 58]);
      p.ellipse(0.46, 0.54, 0.09, 0.045, [72, 80, 88]);
      for (const mx of [0.40, 0.44, 0.48, 0.52]) p.circle(mx, 0.49, 0.036, [214, 142, 62]); // orange life vests
      // White-and-blue Coast Guard rescue vessel bow entering right
      p.poly([[0.68, 0.58], [0.76, 0.46], [0.98, 0.46], [0.98, 0.64], [0.72, 0.64]], PAL.white);
      p.rect(0.75, 0.52, 0.23, 0.05, [34, 86, 152]);
      p.poly([[0.77, 0.46], [0.80, 0.46], [0.76, 0.64], [0.73, 0.64]], PAL.brick); // rescue racing stripe
      p.rect(0.84, 0.34, 0.12, 0.12, PAL.white);
      p.rect(0.86, 0.37, 0.07, 0.05, [46, 86, 126]); // bridge window
      // Prominent rescue-orange ring lifebuoy in foreground left-center
      p.circle(0.24, 0.72, 0.22, [226, 92, 34]);
      p.circle(0.24, 0.72, 0.11, [28, 76, 122]);
      // White reflective stripes on lifebuoy
      p.rect(0.225, 0.50, 0.03, 0.11, PAL.white);
      p.rect(0.225, 0.83, 0.03, 0.11, PAL.white);
      p.rect(0.145, 0.695, 0.045, 0.05, PAL.white);
      p.rect(0.290, 0.695, 0.045, 0.05, PAL.white);
      break;
    }

    case 'copa': {
      // Floodlit Centenario stadium + emerald pitch + golden Copa Libertadores trophy + green/gold confetti
      p.rect(0, 0, 1, 0.64, [20, 32, 54]); // night match sky
      // Diagonal stadium floodlight beams
      p.poly([[0.06, 0.06], [0.14, 0.06], [0.46, 0.68], [0.22, 0.68]], [244, 236, 198], 0, 0.20);
      p.poly([[0.86, 0.06], [0.94, 0.06], [0.78, 0.68], [0.54, 0.68]], [244, 236, 198], 0, 0.20);
      // Estadio Centenario curved stand + iconic Tower of Homage
      p.poly([[0.04, 0.64], [0.12, 0.42], [0.88, 0.42], [0.96, 0.64]], [136, 140, 146]);
      p.rect(0.16, 0.18, 0.06, 0.26, [176, 174, 166]); // Centenario tower
      // Lush emerald pitch + crisp white penalty box line
      p.rect(0, 0.64, 1, 0.36, [34, 118, 66]);
      p.stroke([[0.08, 0.78], [0.92, 0.78]], 1.2, PAL.white, false, 0.75);
      // Gleaming golden Copa Libertadores trophy centered heroically
      p.rect(0.42, 0.76, 0.16, 0.18, [122, 74, 40]); // wood tiered base
      p.rect(0.44, 0.66, 0.12, 0.11, [202, 166, 58]); // stem
      p.poly([[0.39, 0.34], [0.61, 0.34], [0.56, 0.66], [0.44, 0.66]], [232, 194, 68]); // chalice
      p.circle(0.50, 0.27, 0.11, [242, 212, 92]); // globe topper
      p.circle(0.50, 0.14, 0.045, [218, 178, 56]); // footballer finial
      // Festive Palmeiras emerald, gold & white confetti
      const conf: [number, number, RGB][] = [
        [0.14, 0.26, [52, 186, 98]], [0.26, 0.20, [244, 206, 62]], [0.33, 0.34, PAL.white],
        [0.68, 0.22, [52, 186, 98]], [0.78, 0.30, [244, 206, 62]], [0.86, 0.20, PAL.white],
        [0.24, 0.50, [244, 206, 62]], [0.74, 0.48, [52, 186, 98]],
      ];
      for (const [cx, cy, col] of conf) p.rect(cx, cy, 0.026, 0.055, col);
      break;
    }

    case 'netanyahu': {
      // Jerusalem Knesset stone colonnade + two distinct suited leaders shaking hands
      p.rect(0, 0, 1, 0.56, [216, 224, 232]); // pale Jerusalem sky
      // Knesset iconic horizontal limestone colonnade
      p.rect(0.08, 0.16, 0.84, 0.12, [224, 212, 188]); // roof lintel
      p.rect(0.08, 0.28, 0.84, 0.38, [164, 152, 134]); // recessed facade
      for (let i = 0; i < 8; i++) p.rect(0.11 + i * 0.105, 0.28, 0.045, 0.38, [232, 222, 202]); // tall stone pillars
      p.rect(0, 0.64, 1, 0.36, [198, 186, 166]); // stone plaza
      // Tiny Israeli blue/white roof flag accent
      p.rect(0.47, 0.04, 0.08, 0.10, PAL.white);
      p.rect(0.47, 0.055, 0.08, 0.02, [34, 88, 166]);
      p.rect(0.47, 0.105, 0.08, 0.02, [34, 88, 166]);
      // Left suited leader (dark navy suit + crisp white shirt + crimson tie)
      p.poly([[0.22, 0.52], [0.39, 0.52], [0.41, 0.99], [0.19, 0.99]], [30, 44, 68]);
      p.poly([[0.26, 0.52], [0.34, 0.52], [0.30, 0.68]], PAL.white);
      p.circle(0.30, 0.38, 0.12, [224, 188, 158]);
      p.circle(0.30, 0.32, 0.09, [212, 214, 218]); // silver hair
      p.poly([[0.285, 0.52], [0.315, 0.52], [0.30, 0.72]], PAL.brick); // tie
      // Right suited leader (slate-charcoal suit + crisp white shirt + blue tie)
      p.poly([[0.61, 0.52], [0.78, 0.52], [0.81, 0.99], [0.59, 0.99]], [58, 66, 78]);
      p.poly([[0.66, 0.52], [0.74, 0.52], [0.70, 0.68]], PAL.white);
      p.circle(0.70, 0.38, 0.12, [218, 180, 150]);
      p.circle(0.70, 0.32, 0.085, [154, 156, 160]);
      p.poly([[0.685, 0.52], [0.715, 0.52], [0.70, 0.72]], [42, 92, 156]); // tie
      // Clear center handshake bridging the two figures
      p.stroke([[0.38, 0.64], [0.49, 0.72]], 6.0, [30, 44, 68]);
      p.stroke([[0.62, 0.64], [0.51, 0.72]], 6.0, [58, 66, 78]);
      p.ellipse(0.50, 0.72, 0.055, 0.08, [222, 184, 154]); // clasped hands
      break;
    }

    case 'sa_funeral': {
      // Eastern Cape green hills + accurate 6-color South African flag at HALF-MAST + wreath + bowed mourners
      p.rect(0, 0, 1, 0.58, [206, 216, 222]); // solemn dawn sky
      // Rolling Eastern Cape hills
      p.poly([[0, 0.58], [0.28, 0.42], [0.60, 0.54], [0.88, 0.38], [1, 0.48], [1, 0.84], [0, 0.84]], [96, 132, 86]);
      p.poly([[0, 0.72], [0.36, 0.58], [0.74, 0.68], [1, 0.60], [1, 1], [0, 1]], [72, 108, 68]);
      // Flagpole + 6-COLOR SOUTH AFRICAN FLAG AT HALF-MAST (lowered cleanly below finial!)
      p.rect(0.14, 0.06, 0.015, 0.88, [72, 74, 78]);
      p.circle(0.147, 0.06, 0.032, [218, 182, 62]);
      const fx = 0.155, fy = 0.28, fw = 0.34, fh = 0.40; // clearly at half-mast
      p.rect(fx, fy, fw, fh * 0.50, [198, 42, 38]); // red top
      p.rect(fx, fy + fh * 0.50, fw, fh * 0.50, [26, 56, 138]); // blue bottom
      // White fimbriation + green horizontal Y-band
      p.poly([[fx, fy], [fx + fw * 0.44, fy + fh * 0.36], [fx + fw, fy + fh * 0.36], [fx + fw, fy + fh * 0.64], [fx + fw * 0.44, fy + fh * 0.64], [fx, fy + fh]], PAL.white);
      p.poly([[fx, fy + fh * 0.08], [fx + fw * 0.42, fy + fh * 0.42], [fx + fw, fy + fh * 0.42], [fx + fw, fy + fh * 0.58], [fx + fw * 0.42, fy + fh * 0.58], [fx, fy + fh * 0.92]], [28, 126, 68]);
      // Gold chevron + black hoist triangle
      p.poly([[fx, fy + fh * 0.18], [fx + fw * 0.27, fy + fh * 0.50], [fx, fy + fh * 0.82]], [236, 186, 42]);
      p.poly([[fx, fy + fh * 0.27], [fx + fw * 0.20, fy + fh * 0.50], [fx, fy + fh * 0.73]], PAL.ink);
      // Ceremonial floral wreath + solemn bowed mourners on right
      p.circle(0.60, 0.82, 0.11, [48, 114, 62]);
      p.circle(0.60, 0.82, 0.055, [72, 108, 68]);
      for (const [wx, wy] of [[0.57, 0.77], [0.63, 0.78], [0.60, 0.87]]) p.circle(wx, wy, 0.025, [242, 234, 212]);
      p.person(0.76, 0.98, 0.46, [32, 34, 40], [116, 82, 58], { lean: -0.08 });
      p.person(0.88, 0.98, 0.42, [44, 44, 52], [108, 76, 54], { lean: -0.06 });
      break;
    }

    case 'macys': {
      // Bright NYC sky + Art Deco Chrysler/Empire spires + 3 giant floating balloons ("100" red, teal, gold) + confetti (NO crowd like Tbilisi!)
      p.rect(0, 0, 1, 1, [168, 212, 240]); // bright NYC blue sky
      // Art Deco Manhattan skyline along bottom-third
      p.rect(0.04, 0.58, 0.12, 0.42, [118, 130, 144]);
      // Chrysler Building terraced Art Deco crown
      p.rect(0.18, 0.46, 0.10, 0.54, [136, 148, 162]);
      p.poly([[0.19, 0.46], [0.23, 0.26], [0.27, 0.46]], [176, 188, 200]);
      p.rect(0.226, 0.14, 0.008, 0.14, [196, 206, 216]);
      p.rect(0.32, 0.64, 0.14, 0.36, [104, 116, 130]);
      p.rect(0.56, 0.62, 0.14, 0.38, [112, 124, 138]);
      // Empire State Building spire right
      p.rect(0.74, 0.40, 0.11, 0.60, [126, 138, 152]);
      p.rect(0.77, 0.28, 0.05, 0.12, [154, 166, 178]);
      p.rect(0.791, 0.12, 0.008, 0.16, [186, 196, 208]);
      p.rect(0.88, 0.56, 0.10, 0.44, [96, 108, 122]);
      // Tether lines down to street
      p.stroke([[0.28, 0.56], [0.34, 0.96]], 0.9, PAL.inkSub, false, 0.6);
      p.stroke([[0.50, 0.52], [0.50, 0.96]], 0.9, PAL.inkSub, false, 0.6);
      p.stroke([[0.76, 0.58], [0.72, 0.96]], 0.9, PAL.inkSub, false, 0.6);
      // Giant floating balloons: Teal left (with gold star), Hero Crimson "100" center, Golden-yellow right
      p.ellipse(0.26, 0.44, 0.11, 0.22, [42, 148, 156]);
      p.poly([[0.26, 0.33], [0.28, 0.44], [0.26, 0.55], [0.24, 0.44]], [244, 214, 96]);
      p.poly([[0.21, 0.44], [0.26, 0.41], [0.31, 0.44], [0.26, 0.47]], [244, 214, 96]);
      p.ellipse(0.75, 0.46, 0.10, 0.20, [234, 178, 44]);
      p.ellipse(0.50, 0.34, 0.16, 0.27, PAL.brick);
      drawText(c, '100', p.px(0.50), p.py(0.24), { style: 'sansBold', size: 11.5, color: PAL.white, align: 'center', sx: 1.0 });
      // Floating festive confetti dots
      for (const [cx, cy, col] of [[0.10, 0.24, PAL.brick], [0.38, 0.18, [234, 178, 44]], [0.64, 0.20, [42, 148, 156]], [0.88, 0.28, PAL.brick], [0.42, 0.64, PAL.white]] as [number, number, RGB][]) {
        p.circle(cx, cy, 0.028, col);
      }
      break;
    }

    case 'tiangong': {
      // Deep orbital starfield + luminous curved blue Earth + gold-winged Tiangong station + astronaut + radio beam
      p.rect(0, 0, 1, 1, [14, 22, 40]); // deep space
      // Crisp starfield
      for (const [sx, sy] of [[0.08, 0.16], [0.18, 0.34], [0.28, 0.12], [0.46, 0.10], [0.62, 0.20], [0.78, 0.12], [0.90, 0.28], [0.12, 0.58], [0.88, 0.56]]) {
        p.circle(sx, sy, 0.018, PAL.white);
      }
      // Luminous curved blue Earth limb along bottom
      p.ellipse(0.50, 1.38, 0.72, 0.66, [38, 108, 174]);
      p.ellipse(0.50, 1.42, 0.70, 0.64, [28, 86, 148]);
      // Atmosphere cyan glow arc + white cloud wisps
      const limb = gArcPts(p.px(0.50), p.py(1.38), p.pw(0.72), p.ph(0.66), Math.PI * 1.15, Math.PI * 1.85, 24);
      c.strokePolyline(limb, 1.6, [132, 206, 244], false, 0.85);
      p.ellipse(0.36, 0.88, 0.11, 0.04, PAL.white, 0.75);
      p.ellipse(0.66, 0.90, 0.09, 0.035, PAL.white, 0.7);
      // T-shaped Tiangong space station (white core modules + gleaming gold solar arrays)
      p.rect(0.24, 0.38, 0.34, 0.10, [232, 236, 242]); // Tianhe core
      p.rect(0.37, 0.24, 0.07, 0.34, [216, 222, 232]); // Wentian/Mengtian cross node
      // Four gold photovoltaic solar wings
      p.rect(0.08, 0.26, 0.15, 0.09, [218, 172, 48]);
      p.rect(0.08, 0.49, 0.15, 0.09, [218, 172, 48]);
      p.rect(0.46, 0.16, 0.15, 0.09, [218, 172, 48]);
      p.rect(0.46, 0.55, 0.15, 0.09, [218, 172, 48]);
      // White-suited astronaut floating right with gold visor + tether
      p.stroke([[0.58, 0.44], [0.68, 0.50], [0.74, 0.42]], 1.1, [196, 210, 224]);
      p.circle(0.78, 0.34, 0.09, PAL.white); // helmet
      p.ellipse(0.77, 0.34, 0.025, 0.055, [224, 172, 42]); // gold visor
      p.rect(0.74, 0.42, 0.08, 0.18, [234, 238, 244]); // spacesuit torso
      // Cyan live video-call radio signal waves beaming toward Earth
      for (const rad of [0.10, 0.18, 0.26]) {
        const wave = gArcPts(p.px(0.41), p.py(0.54), rad * r.h, rad * r.h, Math.PI * 0.25, Math.PI * 0.75, 12);
        c.strokePolyline(wave, 1.2, [96, 220, 236], false, 0.85);
      }
      break;
    }
  }

  // Subtle crisp 1px interior frame border
  c.setClip(null);
  c.strokeRect(r.x, r.y, r.w, r.h, PAL.ruleMid, 0.8);
}

// ============================================================================
// EQUIRECTANGULAR WORLD MAP (Shared projectLatLon for coastlines & 15 pins)
// ============================================================================
const MAP_LON_MIN = -135;
const MAP_LON_MAX = 178;
const MAP_LAT_MIN = -58;
const MAP_LAT_MAX = 74;

function projectLatLon(lat: number, lon: number, r: Rect): Pt {
  const x = r.x + ((lon - MAP_LON_MIN) / (MAP_LON_MAX - MAP_LON_MIN)) * r.w;
  const y = r.y + ((MAP_LAT_MAX - lat) / (MAP_LAT_MAX - MAP_LAT_MIN)) * r.h;
  return [x, y];
}

// Accurate simplified world landmass polygons ([lat, lon] pairs)
const WORLD_POLYS: readonly (readonly [number, number][])[] = [
  // North America
  [[69, -135], [70, -95], [60, -78], [52, -56], [44, -64], [41, -70], [35, -75], [25, -80], [29, -85], [29, -95], [21, -97], [16, -88], [9, -79], [8, -83], [16, -98], [23, -106], [32, -117], [38, -123], [49, -125], [58, -135]],
  // Greenland
  [[74, -55], [74, -20], [66, -34], [60, -44], [68, -53]],
  // South America
  [[11, -75], [10, -62], [5, -52], [0, -50], [-6, -35], [-15, -39], [-23, -43], [-34, -53], [-42, -64], [-54, -68], [-52, -74], [-40, -73], [-18, -71], [-5, -81], [5, -77]],
  // Falklands
  [[-51.2, -61.2], [-51.2, -57.5], [-52.4, -57.5], [-52.4, -61.2]],
  // Europe & UK/Scandinavia
  [[36, -9], [43, -9], [44, -2], [48, -5], [51, 2], [54, 8], [57, 10], [60, 5], [70, 20], [68, 32], [60, 30], [54, 20], [50, 24], [45, 30], [42, 28], [38, 24], [40, 18], [45, 13], [44, 8], [41, 1], [36, -5]],
  // Britain
  [[50, -5], [51, 1], [55, -1], [58, -3], [57, -6], [53, -4]],
  // Crete
  [[35.6, 23.5], [35.4, 26.3], [34.9, 26.0], [35.1, 23.6]],
  // Africa
  [[36, -6], [37, 10], [33, 12], [31, 32], [22, 37], [12, 44], [11, 51], [2, 45], [-10, 40], [-26, 33], [-34, 26], [-34, 18], [-18, 12], [-5, 12], [4, 9], [5, -8], [15, -17], [28, -13]],
  // Madagascar
  [[-12, 49], [-16, 50], [-25, 47], [-25, 44], [-16, 45]],
  // Eurasia (Russia, Middle East, India, East & SE Asia)
  [[68, 32], [72, 70], [73, 120], [68, 165], [60, 166], [52, 157], [56, 140], [44, 135], [38, 128], [35, 129], [38, 122], [31, 122], [22, 114], [20, 106], [10, 105], [14, 100], [6, 101], [2, 104], [8, 98], [16, 97], [22, 91], [21, 87], [8, 77], [22, 69], [25, 62], [27, 56], [29, 48], [24, 59], [16, 52], [13, 44], [28, 35], [36, 36], [41, 29], [42, 41], [47, 39], [45, 30]],
  // Taiwan
  [[25.3, 121.0], [25.2, 122.0], [22.0, 121.0], [22.4, 120.2]],
  // Japan
  [[44, 145], [40, 142], [35, 140], [31, 131], [34, 131], [38, 139], [43, 141]],
  // Sumatra / Java / Borneo
  [[5, 95], [-6, 105], [-7, 104], [4, 97]],
  [[-6, 106], [-8, 114], [-8.5, 112], [-6.8, 106]],
  [[6, 117], [1, 119], [-3, 115], [-2, 110], [2, 109]],
  // Australia
  [[-12, 131], [-12, 136], [-15, 141], [-11, 142], [-20, 149], [-28, 153], [-37, 150], [-38, 141], [-35, 136], [-32, 132], [-34, 115], [-22, 114], [-16, 123]],
  // Tasmania
  [[-40.7, 144.6], [-40.8, 148.3], [-43.5, 147.2], [-42.8, 145.2]],
  // New Zealand
  [[-35, 173], [-38, 178], [-41, 175], [-46, 168], [-44, 167], [-39, 174]],
];

function drawWorldMap(c: RasterCanvas, r: Rect): void {
  c.fillRect(r.x, r.y, r.w, r.h, PAL.mapSea);
  c.setClip(r);
  // Subtle graticule lines (Equator + Tropics + Prime Meridian)
  for (const lat of [-30, 0, 30, 60]) {
    const [, y] = projectLatLon(lat, 0, r);
    c.fillRect(r.x, y, r.w, 0.6, [202, 214, 224]);
  }
  for (const lon of [-120, -60, 0, 60, 120]) {
    const [x] = projectLatLon(0, lon, r);
    c.fillRect(x, r.y, 0.6, r.h, [202, 214, 224]);
  }
  // Landmasses
  for (const poly of WORLD_POLYS) {
    const pts: Pt[] = poly.map(([lat, lon]) => projectLatLon(lat, lon, r));
    c.fillPoly(pts, PAL.mapLand);
    c.strokePolyline(pts, 0.7, PAL.mapCoast, true, 0.85);
  }
  // 15 Land Pins
  for (const mp of MAP_PINS) {
    const [px, py] = projectLatLon(mp.lat, mp.lon, r);
    c.fillCircle(px, py, 5.4, PAL.white);
    c.fillCircle(px, py, 4.5, PAL.brick);
    const label = String(mp.pin);
    drawText(c, label, px, py - 2.9, {
      style: 'sansBold',
      size: label.length > 1 ? 5.9 : 6.4,
      color: PAL.white,
      align: 'center',
      sx: 0.98,
      tracking: 0.01,
    });
  }
  c.setClip(null);
  c.strokeRect(r.x, r.y, r.w, r.h, PAL.ruleMid, 0.9);
}

// ============================================================================
// UI CHROME COMPONENTS (Tier Pill, Pin Badge)
// ============================================================================
function drawTierPill(c: RasterCanvas, tier: Tier, xRight: number, y: number, h = 11.2): number {
  const col = TIER_COLORS[tier];
  const fontSize = 6.7;
  const tw = measureText(tier, 'sansBold', fontSize, 1.0, 0.04);
  const w = Math.ceil(tw + 7.5);
  const x = xRight - w;
  c.fillRoundRect(x, y, w, h, 2.2, col.bg);
  drawText(c, tier, x + w / 2, y + (h - fontSize) * 0.5 + 0.1, {
    style: 'sansBold',
    size: fontSize,
    color: col.fg,
    align: 'center',
    sx: 1.0,
    tracking: 0.04,
  });
  return w;
}

function drawPinCircle(c: RasterCanvas, pin: number, cx: number, cy: number, rad = 6.2): void {
  c.fillCircle(cx, cy, rad + 0.9, PAL.white);
  c.fillCircle(cx, cy, rad, PAL.brick);
  const s = String(pin);
  drawText(c, s, cx, cy - 3.6, {
    style: 'sansBold',
    size: s.length > 1 ? 6.8 : 7.4,
    color: PAL.white,
    align: 'center',
    sx: 0.98,
    tracking: 0.01,
  });
}

// ============================================================================
// ALPHABET STRIP PROOF MODE (`ALPHABET_STRIP=1`)
// ============================================================================
function renderAlphabetStrip(outDir: string): void {
  const W = 1024, H = 360;
  const c = new RasterCanvas(W, H, PAL.paper);
  drawText(c, 'THE SATURDAY WORLD — FILLED GLYPH PROOF (SERIF BOLD / SANS BOLD / SANS REG)', 18, 14, {
    style: 'sansBold',
    size: 13,
    color: PAL.brick,
  });
  const rows: [FontStyle, string, number][] = [
    ['serifBold', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 22],
    ['serifBold', 'abcdefghijklmnopqrstuvwxyz 0123456789', 20],
    ['sansBold', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 20],
    ['sansBold', 'abcdefghijklmnopqrstuvwxyz 0123456789', 19],
    ['sansReg', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz', 15],
    ['sansReg', '0123456789  .,:;!?\'"()-–—/•&%$€+~≈#  h m n r u U J f g j & $ €', 16],
    ['sansBold', 'COPA LIBERTADORES  •  TBILISI RALLY  •  MYANMAR WEDDING  •  1,246 DRONES', 14.5],
  ];
  let y = 46;
  for (const [style, txt, sz] of rows) {
    drawText(c, style, 18, y + 3, { style: 'sansBold', size: 9, color: PAL.inkMuted });
    drawText(c, txt, 96, y, { style, size: sz, color: PAL.ink, sx: 1.02, tracking: 0.035 });
    y += sz + 22;
  }
  const png = encodePngRgb(W, H, c.buf);
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'alphabet-strip.png');
  fs.writeFileSync(outPath, png);
  console.log(`ALPHABET_STRIP: path=${outPath} bytes=${png.length} unsupported=${UNSUPPORTED_COUNT} clipped=${CLIPPED_COUNT}`);
}

// ============================================================================
// MAIN BROADSHEET RENDERER (7-BAND SINGLE-HIERARCHY REV10)
// ============================================================================
function renderFrontPage(): { png: Buffer; stats: ReturnType<typeof tallyEdition> } {
  const c = new RasterCanvas(CANVAS_W, CANVAS_H, PAL.paper);
  const stats = tallyEdition();

  const M = 15;
  const W = CANVAS_W - M * 2; // 994 px exact

  // --------------------------------------------------------------------------
  // BAND 1: NAMEPLATE (1 row, y = 10..42)
  // --------------------------------------------------------------------------
  c.fillRect(M, 10, W, 2.6, PAL.ink);
  c.fillRect(M, 14.4, W, 0.9, PAL.ink);
  drawText(c, 'THE SATURDAY WORLD', M, 18.5, {
    style: 'serifBold',
    size: 21.5,
    color: PAL.ink,
    sx: 1.03,
    tracking: 0.04,
  });
  const editionMeta = `${stats.stories} STORIES  •  ${stats.regionCount} REGIONS  •  ${stats.scenes} SCENES`;
  drawText(c, editionMeta, M + W, 25.5, {
    style: 'sansBold',
    size: 9.6,
    color: PAL.inkSub,
    align: 'right',
    sx: 1.01,
    tracking: 0.04,
  });
  c.fillRect(M, 43.5, W, 0.9, PAL.ruleDark);

  // --------------------------------------------------------------------------
  // BAND 2: GIANT CENTERED DATE (1 row, y = 45..80)
  // --------------------------------------------------------------------------
  drawText(c, 'SATURDAY 28 NOVEMBER 2026', CANVAS_W / 2, 47.5, {
    style: 'serifBold',
    size: 30.0,
    color: PAL.ink,
    align: 'center',
    sx: 1.04,
    tracking: 0.045,
  });
  c.fillRect(M, 81.0, W, 1.8, PAL.ink);
  c.fillRect(M, 84.0, W, 0.7, PAL.ruleMid);

  // --------------------------------------------------------------------------
  // BAND 3: ORIGINAL 1-LINE DECK + SLIM 6-NODE UTC STRIP (y = 85..113)
  // --------------------------------------------------------------------------
  const deckLine =
    "Taiwan's KMT keeps Taipei as nuclear revival passes  •  Blast beside Afghan school kills 10  •  Liberals end 12-year Labor rule in Victoria";
  drawText(c, deckLine, CANVAS_W / 2, 87.2, {
    style: 'sansReg',
    size: 9.2,
    color: PAL.brickDark,
    align: 'center',
    sx: 1.0,
    tracking: 0.025,
    maxWidth: W,
  });

  // Slim UTC timeline bar
  const utcBar = mkRect(M, 99.5, W, 14.5);
  c.fillRect(utcBar.x, utcBar.y, utcBar.w, utcBar.h, PAL.tintWarm);
  c.fillRect(utcBar.x, utcBar.y, 76, utcBar.h, PAL.brick);
  drawText(c, 'SATURDAY UTC', utcBar.x + 38, utcBar.y + 3.4, {
    style: 'sansBold',
    size: 7.7,
    color: PAL.white,
    align: 'center',
    sx: 1.0,
    tracking: 0.04,
  });

  const utcNodes: [string, string][] = [
    ['≈05:30', 'Kunar blast'],
    ['08:00', 'Taiwan polls close'],
    ['09:30', 'Victoria concession'],
    ['13:30', "Macy's parade"],
    ['17:30', 'LA quake'],
    ['20:00', 'Libertadores kick-off'],
  ];
  // Measure total UTC node width to center cleanly in remaining bar space
  const nodeGap = 11.0;
  let totalUtcW = 0;
  for (let i = 0; i < utcNodes.length; i++) {
    const [tm, lbl] = utcNodes[i];
    totalUtcW += measureText(tm, 'sansBold', 8.3, 1.0, 0.02) + 4.5 + measureText(lbl, 'sansReg', 8.3, 1.0, 0.02);
    if (i < utcNodes.length - 1) totalUtcW += nodeGap * 2 + measureText('•', 'sansBold', 8.3, 1.0, 0.03);
  }
  const remBarW = utcBar.w - 76;
  let ux = utcBar.x + 76 + Math.max(10, (remBarW - totalUtcW) / 2);
  const uy = utcBar.y + 3.2;
  for (let i = 0; i < utcNodes.length; i++) {
    const [tm, lbl] = utcNodes[i];
    const wTm = drawText(c, tm, ux, uy, { style: 'sansBold', size: 8.3, color: PAL.brickDark, sx: 1.0, tracking: 0.02 });
    ux += wTm + 4.5;
    const wLbl = drawText(c, lbl, ux, uy, { style: 'sansReg', size: 8.3, color: PAL.ink, sx: 1.0, tracking: 0.02 });
    ux += wLbl + nodeGap;
    if (i < utcNodes.length - 1) {
      const wDot = drawText(c, '•', ux, uy, { style: 'sansBold', size: 8.3, color: PAL.ruleMid });
      ux += wDot + nodeGap;
    }
  }

  // --------------------------------------------------------------------------
  // BAND 4: FULL-WIDTH DOMINANT TAIWAN HERO (y = 119..261, h = 142)
  // --------------------------------------------------------------------------
  const heroRect = mkRect(M, 119, W, 142);
  c.fillRect(heroRect.x, heroRect.y, heroRect.w, heroRect.h, PAL.cardBg);
  c.strokeRect(heroRect.x, heroRect.y, heroRect.w, heroRect.h, PAL.ruleMid, 0.9);
  c.fillRect(heroRect.x, heroRect.y, heroRect.w, 2.2, PAL.brick);

  const heroArtRect = mkRect(heroRect.x + 3, heroRect.y + 4, 544, heroRect.h - 7);
  drawSceneArt(c, heroArtRect, 'taiwan');
  drawPinCircle(c, HERO_STORY.pin, heroArtRect.x + 12, heroArtRect.y + 12, 7.2);

  // Right editorial column (~45%, x = 569..1002, w = 433)
  const hx = heroArtRect.x + heroArtRect.w + 11;
  const hw = heroRect.x + heroRect.w - hx - 9;

  // Top kicker + timestamp + CONFIRMED pill (dynamically measured spacing)
  const kickerText = `${HERO_STORY.region}  •  ${HERO_STORY.beat.toUpperCase()}`;
  const wKick = drawText(c, kickerText, hx, heroRect.y + 8.5, {
    style: 'sansBold',
    size: 8.2,
    color: PAL.brick,
    sx: 1.0,
    tracking: 0.04,
  });
  drawText(c, `  •  ${HERO_STORY.timeStamp}`, hx + wKick + 2, heroRect.y + 8.5, {
    style: 'sansReg',
    size: 8.2,
    color: PAL.inkSub,
    sx: 1.0,
  });
  drawTierPill(c, HERO_STORY.tier, hx + hw, heroRect.y + 7.0, 12.2);

  // Giant 2-line hero headline (Broadsheet Serif Bold)
  drawText(c, HERO_STORY.hl1, hx, heroRect.y + 23.0, {
    style: 'serifBold',
    size: 21.5,
    color: PAL.ink,
    sx: 1.03,
    tracking: 0.035,
    maxWidth: hw,
  });
  drawText(c, HERO_STORY.hl2, hx, heroRect.y + 46.5, {
    style: 'serifBold',
    size: 21.5,
    color: PAL.ink,
    sx: 1.03,
    tracking: 0.035,
    maxWidth: hw,
  });

  // 22-seat bar labeled UNOFFICIAL COUNT
  const barTop = heroRect.y + 72.5;
  drawText(c, '22 RACES  •  UNOFFICIAL COUNT', hx, barTop, {
    style: 'sansBold',
    size: 7.9,
    color: PAL.ink,
    sx: 1.0,
    tracking: 0.035,
  });
  drawText(c, 'KMT 11  •  Indep. 1  •  DPP 10', hx + hw, barTop, {
    style: 'sansBold',
    size: 7.9,
    color: PAL.inkSub,
    align: 'right',
    sx: 1.0,
  });
  const segY = barTop + 10.5;
  const segGap = 2.0;
  const segW = (hw - segGap * 21) / 22;
  for (let i = 0; i < 22; i++) {
    const col: RGB = i < 11 ? PAL.steel : i === 11 ? PAL.inkMuted : PAL.olive;
    c.fillRect(hx + i * (segW + segGap), segY, segW, 7.2, col);
  }

  // Hero dek (2 crisp lines)
  const heroDekLines = [
    'Chiang holds Taipei (53.7%); Prop. 22 nuclear passes (~62%);',
    `Taipei says 33 PLA aircraft & 8 ships.  — ${HERO_STORY.sources}`,
  ];
  drawText(c, heroDekLines[0], hx, heroRect.y + 93.5, {
    style: 'sansReg',
    size: 8.6,
    color: PAL.ink,
    sx: 1.0,
    maxWidth: hw,
  });
  drawText(c, heroDekLines[1], hx, heroRect.y + 104.2, {
    style: 'sansReg',
    size: 8.5,
    color: PAL.inkSub,
    sx: 1.0,
    maxWidth: hw,
  });

  // Hero WHY (generous >= 5.2px clearance below dek, wraps cleanly across 2 lines, verified zero truncation!)
  const heroWhyY = heroRect.y + 118.0;
  c.fillRect(hx, heroWhyY - 3.0, hw, 0.7, PAL.ruleLight);
  const heroWhyAll = wrapText('WHY: ' + HERO_STORY.why, 'sansReg', 8.2, hw, 1.0, 0.025);
  if (heroWhyAll.length > 2) CLIPPED_COUNT++;
  const heroWhyWrapped = heroWhyAll.slice(0, 2);
  for (let li = 0; li < heroWhyWrapped.length; li++) {
    const ly = heroWhyY + li * 10.4;
    if (li === 0 && heroWhyWrapped[0].startsWith('WHY: ')) {
      const pw = drawText(c, 'WHY:', hx, ly, { style: 'sansBold', size: 8.2, color: PAL.brick, sx: 1.0 });
      drawText(c, heroWhyWrapped[0].slice(4), hx + pw + 3, ly, {
        style: 'sansReg',
        size: 8.2,
        color: PAL.ink,
        sx: 1.0,
        tracking: 0.025,
        maxWidth: hw - pw - 3,
      });
    } else {
      drawText(c, heroWhyWrapped[li], hx, ly, {
        style: 'sansReg',
        size: 8.2,
        color: PAL.ink,
        sx: 1.0,
        tracking: 0.025,
        maxWidth: hw,
      });
    }
  }

  // --------------------------------------------------------------------------
  // BAND 5: UNIFORM 5x3 GRID = 15 PICTURE STORIES (y = 266..752)
  // --------------------------------------------------------------------------
  const gridHeaderY = 266;
  drawText(c, 'WORLD PICTURE DESK  —  15 SCENES', M, gridHeaderY, {
    style: 'sansBold',
    size: 8.4,
    color: PAL.brick,
    sx: 1.02,
    tracking: 0.04,
  });
  const slugW = measureText('WORLD PICTURE DESK  —  15 SCENES', 'sansBold', 8.4, 1.02, 0.04);
  c.fillRect(M + slugW + 8, gridHeaderY + 4.2, W - slugW - 8, 1.0, PAL.ruleDark);

  const gridArea = mkRect(M, 278, W, 474); // 3 rows x 154px + 2 x 6px gaps = 474px
  const cardRects = splitGrid(gridArea, 5, 3, 6, 6); // Each card: 194 x 154 px

  for (let i = 0; i < GRID_SCENES.length; i++) {
    const s = GRID_SCENES[i];
    const cr = cardRects[i];
    c.fillRect(cr.x, cr.y, cr.w, cr.h, PAL.cardBg);
    c.strokeRect(cr.x, cr.y, cr.w, cr.h, PAL.ruleLight, 0.9);

    // 1) Top editorial illustration (192 x 57 px)
    const artR = mkRect(cr.x + 1, cr.y + 1, cr.w - 2, 57);
    drawSceneArt(c, artR, s.id);
    drawPinCircle(c, s.pin, artR.x + 9.5, artR.y + 9.5, 6.0);
    // Subtle dark region tag top-right of art
    const regW = measureText(s.region, 'sansBold', 6.8, 1.0, 0.04) + 7;
    c.fillRect(artR.x + artR.w - regW - 3, artR.y + 3, regW, 10.5, [22, 20, 18], 0.78);
    drawText(c, s.region, artR.x + artR.w - regW / 2 - 3, artR.y + 4.9, {
      style: 'sansBold',
      size: 6.8,
      color: PAL.white,
      align: 'center',
      sx: 1.0,
      tracking: 0.04,
    });

    const pad = 5.5;
    const tx = cr.x + pad;
    const tw = cr.w - pad * 2; // 183 px

    // 2) 2-LINE OPEN BOLD SANS HEADLINE (designed first for 300px!)
    const hlSize = 13.7;
    drawText(c, s.hl1, tx, cr.y + 61.5, {
      style: 'sansBold',
      size: hlSize,
      color: PAL.ink,
      sx: 1.02,
      tracking: 0.032,
      maxWidth: tw,
    });
    drawText(c, s.hl2, tx, cr.y + 77.2, {
      style: 'sansBold',
      size: hlSize,
      color: PAL.ink,
      sx: 1.02,
      tracking: 0.032,
      maxWidth: tw,
    });

    // 3) Dek (up to 2 crisp uncondensed lines at 8.0px — zero dropped words!)
    const dekSize = 8.0;
    const dekAll = wrapText(s.dek, 'sansReg', dekSize, tw, 1.0, 0.022);
    if (dekAll.length > 2) {
      CLIPPED_COUNT++;
      if (process.env.DEBUG_CLIP === '1') console.error(`DEK_OVERFLOW id=${s.id} lines=${dekAll.length} text=${JSON.stringify(s.dek)}`);
    }
    const dekLines = dekAll.slice(0, 2);
    let dekBottom = cr.y + 93.8;
    for (let li = 0; li < dekLines.length; li++) {
      const ly = cr.y + 93.8 + li * 9.5;
      drawText(c, dekLines[li], tx, ly, {
        style: 'sansReg',
        size: dekSize,
        color: PAL.ink,
        sx: 1.0,
        tracking: 0.022,
        maxWidth: tw,
      });
      dekBottom = ly + dekSize;
    }

    // 4) WHY line (generous >= 4.6px clear vertical gap below dek descenders; leading = 1.36; zero dropped words!)
    const whyY = Math.max(dekBottom + 5.2, cr.y + 116.5);
    const whySize = 7.8;
    const whyPrefix = 'Why: ';
    const whyAll = wrapText(whyPrefix + s.why, 'sansReg', whySize, tw, 1.0, 0.022);
    if (whyAll.length > 2) {
      CLIPPED_COUNT++;
      if (process.env.DEBUG_CLIP === '1') console.error(`WHY_OVERFLOW id=${s.id} lines=${whyAll.length} text=${JSON.stringify(s.why)}`);
    }
    const whyWrapped = whyAll.slice(0, 2);
    for (let li = 0; li < whyWrapped.length; li++) {
      const ly = whyY + li * 10.6; // 10.6 / 7.8 = 1.36 leading!
      if (li === 0 && whyWrapped[0].startsWith(whyPrefix)) {
        const pw = drawText(c, 'Why:', tx, ly, { style: 'sansBold', size: whySize, color: PAL.brick, sx: 1.0, tracking: 0.022 });
        drawText(c, whyWrapped[0].slice(4), tx + pw + 2.5, ly, {
          style: 'sansReg',
          size: whySize,
          color: PAL.inkSub,
          sx: 1.0,
          tracking: 0.022,
          maxWidth: tw - pw - 2.5,
        });
      } else {
        drawText(c, whyWrapped[li], tx, ly, {
          style: 'sansReg',
          size: whySize,
          color: PAL.inkSub,
          sx: 1.0,
          tracking: 0.022,
          maxWidth: tw,
        });
      }
    }

    // 5) Bottom Meta Row: Timestamp + Source + Small Tier Pill
    const metaY = cr.y + cr.h - 14.2;
    c.fillRect(tx, metaY - 2.5, tw, 0.6, PAL.ruleLight);
    const pillW = drawTierPill(c, s.tier, tx + tw, metaY - 0.5, 11.0);
    const availMetaW = tw - pillW - 4;
    const isUtc = s.timeStamp.includes('UTC');
    const wTm = drawText(c, s.timeStamp, tx, metaY + 1.2, {
      style: 'sansBold',
      size: 7.4,
      color: isUtc ? PAL.brickDark : PAL.inkSub,
      sx: 1.0,
      tracking: 0.02,
    });
    const srcText = ` • ${s.sources}`;
    drawText(c, srcText, tx + wTm, metaY + 1.2, {
      style: 'sansReg',
      size: 7.4,
      color: PAL.inkMuted,
      sx: 1.0,
      tracking: 0.02,
      maxWidth: availMetaW - wTm,
    });
  }

  // --------------------------------------------------------------------------
  // BAND 6: 3-COLUMN PLAIN DIGEST (24 STORIES, NO BADGES, >=9px) + WORLD MAP (y = 758..950)
  // --------------------------------------------------------------------------
  const b6Y = 758;
  const digestW = 670;
  const mapGap = 12;
  const mapPanelX = M + digestW + mapGap;
  const mapPanelW = W - digestW - mapGap; // 312 px

  // Band 6 Headers
  drawText(c, 'ALSO ON SATURDAY  —  24 MORE STORIES', M, b6Y, {
    style: 'sansBold',
    size: 8.6,
    color: PAL.brick,
    sx: 1.02,
    tracking: 0.04,
  });
  const dSlugW = measureText('ALSO ON SATURDAY  —  24 MORE STORIES', 'sansBold', 8.6, 1.02, 0.04);
  c.fillRect(M + dSlugW + 8, b6Y + 4.3, digestW - dSlugW - 8, 1.0, PAL.ruleDark);

  drawText(c, 'WHERE IT HAPPENED', mapPanelX, b6Y, {
    style: 'sansBold',
    size: 8.6,
    color: PAL.brick,
    sx: 1.02,
    tracking: 0.04,
  });
  const mSlugW = measureText('WHERE IT HAPPENED', 'sansBold', 8.6, 1.02, 0.04);
  c.fillRect(mapPanelX + mSlugW + 8, b6Y + 4.3, mapPanelW - mSlugW - 8, 1.0, PAL.ruleDark);

  // 3 Plain Digest Columns (8 rows each, ZERO badge pills, >=9.0px font!)
  const digestArea = mkRect(M, b6Y + 12, digestW, 178);
  const dCols = splitCols(digestArea, 3, 11); // Each col = 216 px wide

  // Vertical hairline dividers between digest columns
  c.fillRect(dCols[0].x + dCols[0].w + 5.5, digestArea.y + 2, 0.7, digestArea.h - 4, PAL.ruleMid);
  c.fillRect(dCols[1].x + dCols[1].w + 5.5, digestArea.y + 2, 0.7, digestArea.h - 4, PAL.ruleMid);

  const rowH = digestArea.h / 8; // 22.25 px per story
  for (let colIdx = 0; colIdx < 3; colIdx++) {
    const colR = dCols[colIdx];
    for (let rIdx = 0; rIdx < 8; rIdx++) {
      const d = DIGEST_STORIES[colIdx * 8 + rIdx];
      const ry = colR.y + rIdx * rowH;

      // Line 1: Bold lead + clean headline (9.0px!)
      const l1Size = 9.0;
      const wLead = drawText(c, d.lead, colR.x, ry + 1.2, {
        style: 'sansBold',
        size: l1Size,
        color: PAL.ink,
        sx: 1.0,
        tracking: 0.018,
      });
      drawText(c, d.text, colR.x + wLead + 4.0, ry + 1.2, {
        style: 'sansReg',
        size: l1Size,
        color: PAL.ink,
        sx: 1.0,
        tracking: 0.018,
        maxWidth: colR.w - wLead - 4.0,
      });

      // Line 2: Detail + Source + Timestamp right-aligned (9.0px, NO badges!)
      const l2Size = 9.0;
      const isUtc = d.timeStamp.includes('UTC');
      const wStamp = measureText(d.timeStamp, isUtc ? 'sansBold' : 'sansReg', l2Size, 1.0, 0.018);
      drawText(c, d.timeStamp, colR.x + colR.w, ry + 11.6, {
        style: isUtc ? 'sansBold' : 'sansReg',
        size: l2Size,
        color: isUtc ? PAL.brickDark : PAL.inkMuted,
        align: 'right',
        sx: 1.0,
        tracking: 0.018,
      });
      const leftInfo = d.detail ? `${d.detail} • ${d.sources}` : d.sources;
      drawText(c, leftInfo, colR.x, ry + 11.6, {
        style: 'sansReg',
        size: l2Size,
        color: PAL.inkMuted,
        sx: 1.0,
        tracking: 0.016,
        maxWidth: colR.w - wStamp - 5,
      });

      if (rIdx < 7) {
        c.fillRect(colR.x, ry + rowH - 0.7, colR.w, 0.6, PAL.ruleLight);
      }
    }
  }

  // Right Panel: Equirectangular World Map + Flowing Location Key + Orbital Note
  const mapRect = mkRect(mapPanelX, b6Y + 12, mapPanelW, 130);
  drawWorldMap(c, mapRect);

  const keyLines = [
    '1 Taipei • 2 Kunar • 3 Melbourne • 4 Moe Bye • 5 Moscow',
    '6 Riyadh • 7 Falklands • 8 L.A. • 9 Tbilisi • 10 Algiers',
    '11 Crete • 12 Montevideo • 13 Jerusalem • 14 E. Cape • 15 NYC',
    '16 Tiangong: in orbit (not mapped)',
  ];
  for (let i = 0; i < keyLines.length; i++) {
    const ky = mapRect.y + mapRect.h + 4.5 + i * 11.0;
    drawText(c, keyLines[i], mapPanelX, ky, {
      style: i === 3 ? 'sansBold' : 'sansReg',
      size: 8.5,
      color: i === 3 ? PAL.steel : PAL.inkSub,
      sx: 1.0,
      tracking: 0.018,
      maxWidth: mapPanelW,
    });
  }

  // --------------------------------------------------------------------------
  // BAND 7: CLEAN FOOTER — DATE CHECK + COLOPHON + SMALL BADGE LEGEND (y = 951..1015)
  // --------------------------------------------------------------------------
  const fY = 951;
  c.fillRect(M, fY, W, 1.2, PAL.ruleDark);

  // Part 1: DATE CHECK (14 non-Saturday exclusions flowing across 3 crisp uncondensed >=8.5px lines!)
  const dcY = fY + 4.0;
  c.fillRoundRect(M, dcY, 64, 11.6, 2.0, PAL.brick);
  drawText(c, 'DATE CHECK', M + 32, dcY + 2.0, {
    style: 'sansBold',
    size: 7.6,
    color: PAL.white,
    align: 'center',
    sx: 1.0,
    tracking: 0.035,
  });

  const dcLine1 =
    '14 non-Sat excluded — Pre-28: Pacific Archer strike (Thu 26) • Germany budget (Fri 27) • Peru Mi-17 crash (Fri 27) • Kenya cult verdict (Fri 27) • Uganda Ebola trial (Fri 27)';
  const dcLine2 =
    'Kuwait strike (Thu 26) • Gaza strikes (Thu 26) • EU budget collapse (Thu 26) • Kyiv truce bid (Fri 27) • OPEC+ audit row (25–27 Nov) • Aaronson encryption blog (24–25 Nov)';
  const dcLine3 =
    'Later: SpaceX USSF-380 (02:26 UTC Mon 30) • Spain general election (Sun 29) • Davis Cup final (Sun 29).  Edition cutoff: end of Sat 28 Nov 2026, UTC.';

  drawText(c, dcLine1, M + 70, dcY + 1.5, {
    style: 'sansReg',
    size: 8.6,
    color: PAL.ink,
    sx: 1.0,
    tracking: 0.02,
    maxWidth: W - 70,
  });
  drawText(c, dcLine2, M, dcY + 13.8, {
    style: 'sansReg',
    size: 8.6,
    color: PAL.inkSub,
    sx: 1.0,
    tracking: 0.02,
    maxWidth: W,
  });
  drawText(c, dcLine3, M, dcY + 26.1, {
    style: 'sansReg',
    size: 8.6,
    color: PAL.ink,
    sx: 1.0,
    tracking: 0.02,
    maxWidth: W,
  });

  // Part 2: Colophon 1 line + Small Badge Legend (y = 996..1015)
  const colY = 996;
  c.fillRect(M, colY, W, 19.0, PAL.colophonBg);

  const colophonLeft = `${stats.stories} stories • ${stats.regionCount} regions • ${stats.beatCount} beats • ${stats.scenes} scenes • All art drawn for this edition`;
  drawText(c, colophonLeft, M + 8, colY + 5.2, {
    style: 'sansReg',
    size: 8.6,
    color: PAL.colophonFg,
    sx: 1.0,
    tracking: 0.025,
  });

  // Small badge legend right-aligned inside colophon bar
  const legendItems: [Tier, string][] = [
    ['OFFICIAL', 'govt/court'],
    ['CONFIRMED', '2 sources'],
    ['REPORTED', '1 source'],
    ['CLAIM', 'hedged'],
  ];
  let lx = M + W - 8;
  for (let i = legendItems.length - 1; i >= 0; i--) {
    const [tier, desc] = legendItems[i];
    const dw = measureText(desc, 'sansReg', 8.5, 1.0, 0.02);
    drawText(c, desc, lx, colY + 5.3, {
      style: 'sansReg',
      size: 8.5,
      color: PAL.colophonFg,
      align: 'right',
      sx: 1.0,
      tracking: 0.02,
    });
    lx -= dw + 4;
    const pw = drawTierPill(c, tier, lx, colY + 3.9, 11.2);
    lx -= pw + 9;
  }

  return { png: encodePngRgb(CANVAS_W, CANVAS_H, c.buf), stats };
}

// ============================================================================
// ENTRYPOINT
// ============================================================================
function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  fs.mkdirSync(outDir, { recursive: true });

  if (process.env.ALPHABET_STRIP === '1') {
    renderAlphabetStrip(outDir);
    return;
  }

  const { png, stats } = renderFrontPage();
  const outPath = path.join(outDir, 'entry.png');
  fs.writeFileSync(outPath, png);

  const regionLine = [...stats.regions.entries()].map(([k, v]) => `${k}=${v}`).join(' ');
  const beatLine = [...stats.beats.entries()].map(([k, v]) => `${k}=${v}`).join(' ');
  console.log(
    `COUNTS: stories=${stats.stories} regions=${stats.regionCount} scenes=${stats.scenes} sourced=${stats.sourced} official=${stats.official} confirmed=${stats.confirmed} reported=${stats.reported} claim=${stats.claim} clipped=${CLIPPED_COUNT} unsupported=${UNSUPPORTED_COUNT}`
  );
  console.log(`MATRIX: beats=${stats.beatCount} maxBeat=${stats.maxBeatPct.toFixed(1)}% bytes=${png.length}`);
  console.log(`REGIONS: ${regionLine}`);
  console.log(`BEATS: ${beatLine}`);
}

main();
