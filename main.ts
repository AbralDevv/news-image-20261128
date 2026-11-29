import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// ============================================================================
// THE WORLD IN ONE DAY — Saturday, 28 November 2026 (REV4)
// Standalone Node 22+ (stdlib-only) deterministic 1024x1024 archival broadsheet
// ============================================================================

type RgbTuple = readonly [number, number, number];
type Vec2 = readonly [number, number];

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function makeRect(x: number, y: number, w: number, h: number): Rect {
  return { x, y, w, h };
}

function insetRect(r: Rect, dx: number, dy = dx): Rect {
  return { x: r.x + dx, y: r.y + dy, w: Math.max(0, r.w - dx * 2), h: Math.max(0, r.h - dy * 2) };
}

function splitColumns(r: Rect, count: number, gap: number): Rect[] {
  const cw = (r.w - gap * (count - 1)) / count;
  const out: Rect[] = [];
  for (let i = 0; i < count; i++) {
    out.push(makeRect(r.x + i * (cw + gap), r.y, cw, r.h));
  }
  return out;
}

function gridCell(origin: Rect, col: number, row: number, cols: number, rows: number, gx: number, gy: number): Rect {
  const cw = (origin.w - gx * (cols - 1)) / cols;
  const ch = (origin.h - gy * (rows - 1)) / rows;
  return makeRect(origin.x + col * (cw + gx), origin.y + row * (ch + gy), cw, ch);
}

// ============================================================================
// 1. PALETTE & EPISTEMIC TIER STYLES
// ============================================================================

const COLORS = {
  paper: [247, 243, 234] as RgbTuple,
  card: [255, 253, 249] as RgbTuple,
  cardTint: [250, 247, 240] as RgbTuple,
  ink: [13, 18, 30] as RgbTuple,
  body: [44, 54, 72] as RgbTuple,
  muted: [92, 102, 118] as RgbTuple,
  srcInk: [26, 58, 108] as RgbTuple,
  navy: [18, 33, 58] as RgbTuple,
  navyMid: [30, 52, 86] as RgbTuple,
  gold: [218, 172, 48] as RgbTuple,
  goldLight: [250, 236, 188] as RgbTuple,
  goldDark: [148, 104, 16] as RgbTuple,
  crimson: [176, 28, 38] as RgbTuple,
  crimsonSoft: [253, 241, 241] as RgbTuple,
  rule: [204, 196, 182] as RgbTuple,
  ruleStrong: [132, 124, 110] as RgbTuple,
  white: [255, 255, 255] as RgbTuple,
  ocean: [216, 232, 244] as RgbTuple,
  land: [194, 206, 186] as RgbTuple,
  landStroke: [134, 148, 128] as RgbTuple,
} as const;

type TierKey = 'OFFICIAL' | 'CONFIRMED' | 'REPORTED' | 'CLAIM';

interface TierStyle {
  readonly tag: string;
  readonly short: string;
  readonly bg: RgbTuple;
  readonly fg: RgbTuple;
}

const TIERS: Readonly<Record<TierKey, TierStyle>> = {
  OFFICIAL: { tag: 'OFFICIAL', short: 'OFF', bg: [22, 62, 122], fg: [255, 255, 255] },
  CONFIRMED: { tag: 'CONFIRMED', short: 'CONF', bg: [18, 106, 62], fg: [255, 255, 255] },
  REPORTED: { tag: 'REPORTED', short: 'RPT', bg: [176, 92, 14], fg: [255, 255, 255] },
  CLAIM: { tag: 'CLAIM', short: 'CLM', bg: [166, 28, 36], fg: [255, 255, 255] },
};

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

const REGION_ORDER: ReadonlyArray<RegionKey> = [
  'N. AMER',
  'W. EUR',
  'E. EUR',
  'M. EAST',
  'E. ASIA',
  'SE ASIA',
  'S. ASIA',
  'S.S. AFR',
  'N. AFR',
  'LATAM',
  'OCEANIA',
  'GLOBAL',
];

type BeatKey =
  | 'Politics'
  | 'Culture'
  | 'Disaster'
  | 'Tech'
  | 'Conflict'
  | 'Diplomacy'
  | 'Economy'
  | 'Trade'
  | 'Climate'
  | 'Health';

const BEAT_ORDER: ReadonlyArray<BeatKey> = [
  'Politics',
  'Culture',
  'Disaster',
  'Tech',
  'Conflict',
  'Diplomacy',
  'Economy',
  'Trade',
  'Climate',
  'Health',
];

const BEAT_COLORS: Readonly<Record<BeatKey, RgbTuple>> = {
  Politics: [30, 64, 138],
  Culture: [124, 58, 152],
  Disaster: [185, 68, 22],
  Tech: [14, 116, 144],
  Conflict: [176, 28, 38],
  Diplomacy: [42, 88, 132],
  Economy: [166, 114, 16],
  Trade: [22, 108, 100],
  Climate: [24, 118, 66],
  Health: [164, 46, 86],
};

// ============================================================================
// 2. ACTIVE-SPAN 2D RGB RASTERIZER
// ============================================================================

class PixelBoard {
  readonly w: number;
  readonly h: number;
  readonly buf: Uint8Array;
  private scissors: Array<{ x0: number; y0: number; x1: number; y1: number }>;

  constructor(w: number, h: number, base: RgbTuple) {
    this.w = w;
    this.h = h;
    this.buf = new Uint8Array(w * h * 3);
    this.scissors = [{ x0: 0, y0: 0, x1: w, y1: h }];
    const [r, g, b] = base;
    for (let p = 0; p < this.buf.length; p += 3) {
      this.buf[p] = r;
      this.buf[p + 1] = g;
      this.buf[p + 2] = b;
    }
  }

  withClip(box: Rect, fn: () => void): void {
    const cur = this.scissors[this.scissors.length - 1];
    const x0 = Math.max(cur.x0, Math.floor(box.x));
    const y0 = Math.max(cur.y0, Math.floor(box.y));
    const x1 = Math.min(cur.x1, Math.ceil(box.x + box.w));
    const y1 = Math.min(cur.y1, Math.ceil(box.y + box.h));
    this.scissors.push({ x0, y0, x1: Math.max(x0, x1), y1: Math.max(y0, y1) });
    try {
      fn();
    } finally {
      this.scissors.pop();
    }
  }

  private clipBounds(minX: number, minY: number, maxX: number, maxY: number): [number, number, number, number] {
    const sc = this.scissors[this.scissors.length - 1];
    return [
      Math.max(sc.x0, Math.floor(minX)),
      Math.max(sc.y0, Math.floor(minY)),
      Math.min(sc.x1, Math.ceil(maxX)),
      Math.min(sc.y1, Math.ceil(maxY)),
    ];
  }

  private blendAt(px: number, py: number, rgb: RgbTuple, cov: number): void {
    if (cov <= 0.002) return;
    const sc = this.scissors[this.scissors.length - 1];
    if (px < sc.x0 || px >= sc.x1 || py < sc.y0 || py >= sc.y1) return;
    const o = (py * this.w + px) * 3;
    if (cov >= 0.998) {
      this.buf[o] = rgb[0];
      this.buf[o + 1] = rgb[1];
      this.buf[o + 2] = rgb[2];
      return;
    }
    const keep = 1 - cov;
    this.buf[o] = Math.round(this.buf[o] * keep + rgb[0] * cov);
    this.buf[o + 1] = Math.round(this.buf[o + 1] * keep + rgb[1] * cov);
    this.buf[o + 2] = Math.round(this.buf[o + 2] * keep + rgb[2] * cov);
  }

  fillBox(r: Rect, rgb: RgbTuple, alpha = 1): void {
    if (r.w <= 0 || r.h <= 0 || alpha <= 0) return;
    const [x0, y0, x1, y1] = this.clipBounds(r.x, r.y, r.x + r.w, r.y + r.h);
    const rx1 = r.x + r.w;
    const ry1 = r.y + r.h;
    for (let y = y0; y < y1; y++) {
      const fy = Math.min(y + 1, ry1) - Math.max(y, r.y);
      if (fy <= 0) continue;
      for (let x = x0; x < x1; x++) {
        const fx = Math.min(x + 1, rx1) - Math.max(x, r.x);
        if (fx > 0) this.blendAt(x, y, rgb, alpha * fx * fy);
      }
    }
  }

  frameBox(r: Rect, rgb: RgbTuple, thickness = 1, alpha = 1): void {
    this.fillBox(makeRect(r.x, r.y, r.w, thickness), rgb, alpha);
    this.fillBox(makeRect(r.x, r.y + r.h - thickness, r.w, thickness), rgb, alpha);
    const innerH = Math.max(0, r.h - thickness * 2);
    this.fillBox(makeRect(r.x, r.y + thickness, thickness, innerH), rgb, alpha);
    this.fillBox(makeRect(r.x + r.w - thickness, r.y + thickness, thickness, innerH), rgb, alpha);
  }

  fillGradBox(r: Rect, cTop: RgbTuple, cBot: RgbTuple, alpha = 1): void {
    if (r.w <= 0 || r.h <= 0 || alpha <= 0) return;
    const [x0, y0, x1, y1] = this.clipBounds(r.x, r.y, r.x + r.w, r.y + r.h);
    const rx1 = r.x + r.w;
    const ry1 = r.y + r.h;
    for (let y = y0; y < y1; y++) {
      const u = Math.max(0, Math.min(1, (y + 0.5 - r.y) / r.h));
      const rowCol: RgbTuple = [
        Math.round(cTop[0] + (cBot[0] - cTop[0]) * u),
        Math.round(cTop[1] + (cBot[1] - cTop[1]) * u),
        Math.round(cTop[2] + (cBot[2] - cTop[2]) * u),
      ];
      const fy = Math.min(y + 1, ry1) - Math.max(y, r.y);
      for (let x = x0; x < x1; x++) {
        const fx = Math.min(x + 1, rx1) - Math.max(x, r.x);
        if (fx > 0 && fy > 0) this.blendAt(x, y, rowCol, alpha * fx * fy);
      }
    }
  }

  private roundBoxDist(px: number, py: number, r: Rect, rad: number): number {
    const hw = r.w * 0.5;
    const hh = r.h * 0.5;
    const dx = Math.abs(px - (r.x + hw)) - (hw - rad);
    const dy = Math.abs(py - (r.y + hh)) - (hh - rad);
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - rad;
  }

  fillPill(r: Rect, radius: number, rgb: RgbTuple, alpha = 1): void {
    const rad = Math.min(radius, r.w * 0.5, r.h * 0.5);
    const [x0, y0, x1, y1] = this.clipBounds(r.x - 1, r.y - 1, r.x + r.w + 1, r.y + r.h + 1);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const cov = Math.max(0, Math.min(1, 0.5 - this.roundBoxDist(x + 0.5, y + 0.5, r, rad)));
        if (cov > 0) this.blendAt(x, y, rgb, alpha * cov);
      }
    }
  }

  strokePill(r: Rect, radius: number, rgb: RgbTuple, width = 1, alpha = 1): void {
    const rad = Math.min(radius, r.w * 0.5, r.h * 0.5);
    const half = width * 0.5;
    const [x0, y0, x1, y1] = this.clipBounds(r.x - width - 1, r.y - width - 1, r.x + r.w + width + 1, r.y + r.h + width + 1);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const d = Math.abs(this.roundBoxDist(x + 0.5, y + 0.5, r, rad)) - half;
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        if (cov > 0) this.blendAt(x, y, rgb, alpha * cov);
      }
    }
  }

  fillDisc(cx: number, cy: number, radius: number, rgb: RgbTuple, alpha = 1): void {
    const [x0, y0, x1, y1] = this.clipBounds(cx - radius - 1, cy - radius - 1, cx + radius + 1, cy + radius + 1);
    for (let y = y0; y < y1; y++) {
      const dy = y + 0.5 - cy;
      for (let x = x0; x < x1; x++) {
        const cov = Math.max(0, Math.min(1, 0.5 - (Math.hypot(x + 0.5 - cx, dy) - radius)));
        if (cov > 0) this.blendAt(x, y, rgb, alpha * cov);
      }
    }
  }

  strokeRing(cx: number, cy: number, radius: number, rgb: RgbTuple, width = 1.2, alpha = 1): void {
    const half = width * 0.5;
    const [x0, y0, x1, y1] = this.clipBounds(cx - radius - width - 1, cy - radius - width - 1, cx + radius + width + 1, cy + radius + width + 1);
    for (let y = y0; y < y1; y++) {
      const dy = y + 0.5 - cy;
      for (let x = x0; x < x1; x++) {
        const d = Math.abs(Math.hypot(x + 0.5 - cx, dy) - radius) - half;
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        if (cov > 0) this.blendAt(x, y, rgb, alpha * cov);
      }
    }
  }

  fillOval(cx: number, cy: number, rx: number, ry: number, rgb: RgbTuple, alpha = 1): void {
    if (rx <= 0 || ry <= 0) return;
    const [x0, y0, x1, y1] = this.clipBounds(cx - rx - 1, cy - ry - 1, cx + rx + 1, cy + ry + 1);
    const scale = Math.min(rx, ry);
    for (let y = y0; y < y1; y++) {
      const ny = (y + 0.5 - cy) / ry;
      for (let x = x0; x < x1; x++) {
        const nx = (x + 0.5 - cx) / rx;
        const cov = Math.max(0, Math.min(1, 0.5 - (Math.hypot(nx, ny) - 1) * scale));
        if (cov > 0) this.blendAt(x, y, rgb, alpha * cov);
      }
    }
  }

  fillPolygon(pts: ReadonlyArray<Vec2>, rgb: RgbTuple, alpha = 1): void {
    const n = pts.length;
    if (n < 3 || alpha <= 0) return;
    let loX = Infinity;
    let hiX = -Infinity;
    let loY = Infinity;
    let hiY = -Infinity;
    for (const [vx, vy] of pts) {
      if (vx < loX) loX = vx;
      if (vx > hiX) hiX = vx;
      if (vy < loY) loY = vy;
      if (vy > hiY) hiY = vy;
    }
    const [x0, y0, x1, y1] = this.clipBounds(loX, loY, hiX, hiY);
    if (x0 >= x1 || y0 >= y1) return;

    const spanW = x1 - x0;
    const rowAcc = new Float32Array(spanW);
    const nodes: number[] = [];
    const subRows = 4;
    const subWeight = 1 / subRows;

    for (let y = y0; y < y1; y++) {
      rowAcc.fill(0);
      for (let sr = 0; sr < subRows; sr++) {
        const sy = y + (sr + 0.5) * subWeight;
        nodes.length = 0;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const [ax, ay] = pts[i];
          const [bx, by] = pts[j];
          if ((ay > sy) !== (by > sy)) {
            nodes.push(ax + ((sy - ay) * (bx - ax)) / (by - ay));
          }
        }
        if (nodes.length < 2) continue;
        nodes.sort((a, b) => a - b);
        for (let k = 0; k + 1 < nodes.length; k += 2) {
          const left = nodes[k];
          const right = nodes[k + 1];
          const px0 = Math.max(x0, Math.floor(left));
          const px1 = Math.min(x1, Math.ceil(right));
          for (let x = px0; x < px1; x++) {
            const overlap = Math.min(x + 1, right) - Math.max(x, left);
            if (overlap > 0) rowAcc[x - x0] += overlap * subWeight;
          }
        }
      }
      for (let x = x0; x < x1; x++) {
        const cov = rowAcc[x - x0];
        if (cov > 0.002) this.blendAt(x, y, rgb, alpha * cov);
      }
    }
  }

  strokeChain(pts: ReadonlyArray<Vec2>, rgb: RgbTuple, width = 1.2, alpha = 1, closed = false): void {
    const count = pts.length;
    if (count < 2 || alpha <= 0) return;
    let loX = Infinity;
    let hiX = -Infinity;
    let loY = Infinity;
    let hiY = -Infinity;
    for (const [vx, vy] of pts) {
      if (vx < loX) loX = vx;
      if (vx > hiX) hiX = vx;
      if (vy < loY) loY = vy;
      if (vy > hiY) hiY = vy;
    }
    const half = width * 0.5;
    const pad = Math.ceil(half + 1.5);
    const [x0, y0, x1, y1] = this.clipBounds(loX - pad, loY - pad, hiX + pad, hiY + pad);
    const segs = closed ? count : count - 1;

    const axArr = new Float64Array(segs);
    const ayArr = new Float64Array(segs);
    const dxArr = new Float64Array(segs);
    const dyArr = new Float64Array(segs);
    const invLenSq = new Float64Array(segs);
    for (let s = 0; s < segs; s++) {
      const [ax, ay] = pts[s];
      const [bx, by] = pts[(s + 1) % count];
      const dx = bx - ax;
      const dy = by - ay;
      const lsq = dx * dx + dy * dy;
      axArr[s] = ax;
      ayArr[s] = ay;
      dxArr[s] = dx;
      dyArr[s] = dy;
      invLenSq[s] = lsq > 1e-8 ? 1 / lsq : 0;
    }

    for (let y = y0; y < y1; y++) {
      const cy = y + 0.5;
      for (let x = x0; x < x1; x++) {
        const cx = x + 0.5;
        let minSq = Infinity;
        for (let s = 0; s < segs; s++) {
          const rx = cx - axArr[s];
          const ry = cy - ayArr[s];
          const il = invLenSq[s];
          let t = il > 0 ? (rx * dxArr[s] + ry * dyArr[s]) * il : 0;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const ex = rx - t * dxArr[s];
          const ey = ry - t * dyArr[s];
          const d2 = ex * ex + ey * ey;
          if (d2 < minSq) minSq = d2;
        }
        const cov = Math.max(0, Math.min(1, 0.5 - (Math.sqrt(minSq) - half)));
        if (cov > 0) this.blendAt(x, y, rgb, alpha * cov);
      }
    }
  }
}

// ============================================================================
// 3. QUADRATIC BEZIER MICRO-DSL LATIN VECTOR FONT & BALANCED BOX-FIT ENGINE
// ============================================================================

interface CompiledGlyph {
  readonly adv: number;
  readonly chains: ReadonlyArray<ReadonlyArray<Vec2>>;
}

function compileGlyphSpec(advPct: number, dsl: string): CompiledGlyph {
  const chains: Array<Array<Vec2>> = [];
  if (dsl.trim().length === 0) return { adv: advPct / 100, chains };

  for (const part of dsl.split('|')) {
    const tok = part.trim().split(/\s+/);
    if (tok.length === 0 || tok[0] === '') continue;
    let cur: Array<Vec2> = [];
    let cx = 0;
    let cy = 0;
    let i = 0;
    while (i < tok.length) {
      const cmd = tok[i++];
      if (cmd === 'M') {
        if (cur.length >= 2) chains.push(cur);
        cx = Number(tok[i++]) / 100;
        cy = Number(tok[i++]) / 100;
        cur = [[cx, cy]];
      } else if (cmd === 'L') {
        cx = Number(tok[i++]) / 100;
        cy = Number(tok[i++]) / 100;
        cur.push([cx, cy]);
      } else if (cmd === 'H') {
        cx = Number(tok[i++]) / 100;
        cur.push([cx, cy]);
      } else if (cmd === 'V') {
        cy = Number(tok[i++]) / 100;
        cur.push([cx, cy]);
      } else if (cmd === 'Q') {
        const qx = Number(tok[i++]) / 100;
        const qy = Number(tok[i++]) / 100;
        const ex = Number(tok[i++]) / 100;
        const ey = Number(tok[i++]) / 100;
        const steps = 7;
        for (let k = 1; k <= steps; k++) {
          const t = k / steps;
          const mt = 1 - t;
          cur.push([
            mt * mt * cx + 2 * mt * t * qx + t * t * ex,
            mt * mt * cy + 2 * mt * t * qy + t * t * ey,
          ]);
        }
        cx = ex;
        cy = ey;
      } else if (cmd === 'O') {
        if (cur.length >= 2) chains.push(cur);
        const ox = Number(tok[i++]) / 100;
        const oy = Number(tok[i++]) / 100;
        const rx = Number(tok[i++]) / 100;
        const ry = Number(tok[i++]) / 100;
        const oval: Array<Vec2> = [];
        const segs = 16;
        for (let k = 0; k <= segs; k++) {
          const a = (k / segs) * Math.PI * 2;
          oval.push([ox + Math.cos(a) * rx, oy + Math.sin(a) * ry]);
        }
        chains.push(oval);
        cur = [];
      }
    }
    if (cur.length >= 2) chains.push(cur);
  }
  return { adv: advPct / 100, chains };
}

const RAW_GLYPH_SPECS: Readonly<Record<string, readonly [number, string]>> = {
  ' ': [34, ''],
  A: [68, 'M 6 100 L 34 0 L 62 100 | M 16 68 H 52'],
  B: [66, 'M 9 0 V 100 | M 9 0 H 38 Q 58 0 58 24 Q 58 48 38 48 H 9 | M 9 48 H 40 Q 61 48 61 74 Q 61 100 40 100 H 9'],
  C: [66, 'M 60 18 Q 52 0 36 0 Q 9 0 9 50 Q 9 100 36 100 Q 52 100 60 82'],
  D: [68, 'M 9 0 V 100 H 31 Q 61 100 61 50 Q 61 0 31 0 H 9'],
  E: [60, 'M 53 0 H 9 V 100 H 54 | M 9 49 H 46'],
  F: [56, 'M 50 0 H 9 V 100 | M 9 49 H 44'],
  G: [70, 'M 62 18 Q 54 0 37 0 Q 9 0 9 50 Q 9 100 37 100 Q 59 100 64 76 V 52 H 39'],
  H: [68, 'M 10 0 V 100 | M 58 0 V 100 | M 10 49 H 58'],
  I: [34, 'M 17 0 V 100 | M 7 0 H 27 | M 7 100 H 27'],
  J: [52, 'M 42 0 V 72 Q 42 100 24 100 Q 6 100 6 74'],
  K: [64, 'M 10 0 V 100 | M 56 0 L 10 54 | M 24 40 L 58 100'],
  L: [54, 'M 10 0 V 100 H 50'],
  M: [80, 'M 9 100 V 0 L 40 62 L 71 0 V 100'],
  N: [70, 'M 10 100 V 0 L 60 100 V 0'],
  O: [72, 'O 36 50 28 50'],
  P: [62, 'M 10 100 V 0 H 36 Q 57 0 57 27 Q 57 54 36 54 H 10'],
  Q: [72, 'O 36 50 28 50 | M 44 76 L 66 106'],
  R: [66, 'M 10 100 V 0 H 36 Q 57 0 57 27 Q 57 54 36 54 H 10 | M 34 54 L 58 100'],
  S: [62, 'M 53 16 Q 46 0 31 0 Q 9 0 9 25 Q 9 46 31 50 Q 55 54 55 75 Q 55 100 31 100 Q 13 100 8 84'],
  T: [60, 'M 5 0 H 55 | M 30 0 V 100'],
  U: [68, 'M 10 0 V 68 Q 10 100 34 100 Q 58 100 58 68 V 0'],
  V: [66, 'M 6 0 L 33 100 L 60 0'],
  W: [86, 'M 6 0 L 22 100 L 43 32 L 64 100 L 80 0'],
  X: [64, 'M 8 0 L 56 100 | M 56 0 L 8 100'],
  Y: [64, 'M 7 0 L 32 50 L 57 0 | M 32 50 V 100'],
  Z: [60, 'M 7 0 H 53 L 7 100 H 53'],
  // Lowercase a-z (100% explicit upward Bezier arches on h, m, n, r; clean downward bowls on u, g, j)
  a: [56, 'M 12 46 Q 22 35 35 36 Q 46 38 46 52 V 100 | M 46 66 Q 46 58 27 58 Q 8 58 8 79 Q 8 100 27 100 Q 46 100 46 86'],
  b: [58, 'M 10 0 V 100 | O 30 68 20 32'],
  c: [52, 'M 46 47 Q 40 36 28 36 Q 8 36 8 68 Q 8 100 28 100 Q 40 100 46 89'],
  d: [58, 'M 48 0 V 100 | O 28 68 20 32'],
  e: [55, 'M 8 68 H 48 Q 48 36 28 36 Q 8 36 8 68 Q 8 100 28 100 Q 41 100 46 90'],
  f: [38, 'M 36 6 Q 28 0 22 0 Q 16 0 16 18 V 100 | M 6 38 H 34'],
  g: [58, 'O 28 66 20 30 | M 48 36 V 102 Q 48 122 28 122 Q 14 122 10 112'],
  h: [56, 'M 10 0 V 100 | M 10 56 Q 10 36 28 36 Q 46 36 46 56 V 100'],
  i: [26, 'M 13 36 V 100 | M 13 11 V 16'],
  j: [30, 'M 18 36 V 104 Q 18 122 8 122 Q 2 122 0 114 | M 18 11 V 16'],
  k: [52, 'M 10 0 V 100 | M 46 36 L 10 72 | M 22 62 L 47 100'],
  l: [26, 'M 13 0 V 94 L 20 100'],
  m: [82, 'M 9 36 V 100 | M 9 55 Q 9 36 25 36 Q 41 36 41 55 V 100 | M 41 55 Q 41 36 57 36 Q 73 36 73 55 V 100'],
  n: [56, 'M 10 36 V 100 | M 10 56 Q 10 36 28 36 Q 46 36 46 56 V 100'],
  o: [58, 'O 29 68 21 32'],
  p: [58, 'M 10 36 V 120 | O 30 68 20 32'],
  q: [58, 'M 48 36 V 120 | O 28 68 20 32'],
  r: [40, 'M 10 36 V 100 | M 10 56 Q 10 36 26 36 Q 36 36 38 44'],
  s: [50, 'M 41 44 Q 36 36 25 36 Q 10 36 10 51 Q 10 64 25 68 Q 42 72 42 84 Q 42 100 25 100 Q 12 100 8 90'],
  t: [38, 'M 18 12 V 88 L 24 100 H 33 | M 6 36 H 32'],
  u: [56, 'M 10 36 V 80 Q 10 100 28 100 Q 46 100 46 80 | M 46 36 V 100'],
  v: [52, 'M 6 36 L 26 100 L 46 36'],
  w: [76, 'M 6 36 L 20 100 L 38 50 L 56 100 L 70 36'],
  x: [52, 'M 8 36 L 44 100 | M 44 36 L 8 100'],
  y: [54, 'M 6 36 L 27 98 | M 48 36 L 20 118 L 8 120'],
  z: [50, 'M 8 36 H 42 L 8 100 H 42'],
  '0': [62, 'O 31 50 23 50'],
  '1': [50, 'M 13 19 L 28 0 V 100 | M 11 100 H 44'],
  '2': [60, 'M 10 22 Q 14 1 30 1 Q 52 1 52 24 Q 52 40 36 58 L 8 100 H 53'],
  '3': [60, 'M 12 14 Q 18 1 30 1 Q 50 1 50 24 Q 50 48 26 49 Q 52 50 52 75 Q 52 100 30 100 Q 15 100 9 88'],
  '4': [62, 'M 43 100 V 0 L 6 68 H 55'],
  '5': [60, 'M 50 1 H 13 L 11 46 Q 20 40 31 40 Q 52 40 52 70 Q 52 100 29 100 Q 14 100 9 88'],
  '6': [62, 'M 49 12 Q 42 1 31 1 Q 9 1 9 54 V 70 | O 31 70 22 30'],
  '7': [58, 'M 7 1 H 52 L 22 100'],
  '8': [62, 'O 31 24 20 24 | O 31 74 23 26'],
  '9': [62, 'O 31 30 22 30 | M 53 30 V 50 Q 53 100 30 100 Q 18 100 12 88'],
  '$': [66, 'M 33 -6 V 106 | M 52 16 Q 46 3 33 3 Q 11 3 11 25 Q 11 45 33 50 Q 56 55 56 75 Q 56 97 33 97 Q 15 97 9 82'],
  '€': [66, 'M 58 18 Q 50 2 37 2 Q 14 2 14 50 Q 14 98 37 98 Q 50 98 58 82 | M 6 38 H 46 | M 6 62 H 44'],
  '£': [64, 'M 53 12 Q 45 1 34 1 Q 19 1 19 24 V 100 H 55 | M 8 52 H 46'],
  '%': [76, 'M 14 96 L 62 4 | O 20 22 12 16 | O 56 78 12 16'],
  '&': [70, 'M 60 98 L 16 32 Q 11 20 18 10 Q 28 2 38 10 Q 45 18 38 30 L 14 66 Q 8 78 14 90 Q 24 100 38 96 Q 48 92 58 58'],
  '.': [24, 'M 12 94 V 99'],
  ',': [26, 'M 14 92 L 10 114'],
  ':': [26, 'M 13 36 V 42 | M 13 92 V 98'],
  ';': [28, 'M 14 36 V 42 | M 14 92 L 10 114'],
  '!': [28, 'M 14 0 V 70 | M 14 93 V 99'],
  '?': [54, 'M 10 20 Q 14 1 28 1 Q 45 1 45 22 Q 45 36 27 48 V 72 | M 27 93 V 99'],
  '\'': [22, 'M 11 0 L 9 24'],
  '"': [36, 'M 11 0 V 24 | M 25 0 V 24'],
  '-': [38, 'M 7 54 H 31'],
  '—': [74, 'M 6 52 H 68'],
  '–': [52, 'M 6 52 H 46'],
  '•': [42, 'O 21 52 8 8'],
  '+': [54, 'M 8 52 H 46 | M 27 24 V 80'],
  '=': [54, 'M 8 38 H 46 | M 8 66 H 46'],
  '/': [44, 'M 8 102 L 36 -2'],
  '(': [34, 'M 26 0 Q 8 50 26 100'],
  ')': [34, 'M 8 0 Q 26 50 8 100'],
  '[': [34, 'M 26 -2 H 10 V 104 H 26'],
  ']': [34, 'M 8 -2 H 24 V 104 H 8'],
  '<': [54, 'M 44 22 L 10 52 L 44 82'],
  '>': [54, 'M 10 22 L 44 52 L 10 82'],
  '~': [56, 'M 6 56 L 18 42 L 38 62 L 50 48'],
  '*': [46, 'M 23 6 V 42 | M 9 14 L 37 34 | M 37 14 L 9 34'],
  '°': [34, 'O 17 16 10 12'],
  '_': [52, 'M 4 102 H 48'],
};

const FONT_TABLE: Record<string, CompiledGlyph> = {};
for (const [ch, [adv, dsl]] of Object.entries(RAW_GLYPH_SPECS)) {
  FONT_TABLE[ch] = compileGlyphSpec(adv, dsl);
}

const AUDIT = {
  clipped: 0,
  unsupported: 0,
  clipNotes: [] as string[],
};

function getGlyph(ch: string): CompiledGlyph {
  const g = FONT_TABLE[ch];
  if (g) return g;
  AUDIT.unsupported++;
  return FONT_TABLE['?'];
}

function measureRun(str: string, size: number, sx = 1, track = 0.04): number {
  let acc = 0;
  for (let i = 0; i < str.length; i++) {
    acc += getGlyph(str[i]).adv * size * sx;
    if (i + 1 < str.length) acc += track * size * sx;
  }
  return acc;
}

function paintRun(
  board: PixelBoard,
  str: string,
  x: number,
  y: number,
  size: number,
  rgb: RgbTuple,
  weight = 1.0,
  sx = 1.0,
  track = 0.04,
  align: 'left' | 'center' | 'right' = 'left',
  alpha = 1,
): number {
  const w = measureRun(str, size, sx, track);
  let penX = align === 'center' ? x - w * 0.5 : align === 'right' ? x - w : x;
  const baseLw = Math.max(0.95, size * 0.106 * weight);
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const g = getGlyph(ch);
    const lw = ch === '$' && size >= 15 ? baseLw * 1.08 : baseLw;
    for (const chain of g.chains) {
      const pts: Array<Vec2> = new Array(chain.length);
      for (let k = 0; k < chain.length; k++) {
        pts[k] = [penX + chain[k][0] * size * sx, y + chain[k][1] * size];
      }
      board.strokeChain(pts, rgb, lw, alpha);
    }
    penX += (g.adv + track) * size * sx;
  }
  return w;
}

interface TextBoxStyle {
  maxSize: number;
  minSize: number;
  maxLines?: number;
  leading?: number;
  color: RgbTuple;
  weight?: number;
  sx?: number;
  minSx?: number;
  track?: number;
  align?: 'left' | 'center' | 'right';
  vAlign?: 'top' | 'middle';
  alpha?: number;
  balanceTwoLines?: boolean;
  tag?: string;
}

function breakWords(str: string, size: number, maxW: number, sx: number, track: number): string[] {
  const words = str.trim().split(/\s+/);
  if (words.length === 0) return [];
  const rows: string[] = [];
  let cur = words[0];
  for (let i = 1; i < words.length; i++) {
    const next = `${cur} ${words[i]}`;
    if (measureRun(next, size, sx, track) <= maxW + 0.3) cur = next;
    else {
      rows.push(cur);
      cur = words[i];
    }
  }
  rows.push(cur);
  return rows;
}

function breakTwoLinesBalanced(str: string, size: number, sx: number, track: number): string[] {
  const words = str.trim().split(/\s+/);
  if (words.length <= 1) return words;
  let bestRows = [str];
  let bestMaxW = Infinity;
  for (let split = 1; split < words.length; split++) {
    const left = words.slice(0, split).join(' ');
    const right = words.slice(split).join(' ');
    const maxW = Math.max(measureRun(left, size, sx, track), measureRun(right, size, sx, track));
    if (maxW < bestMaxW) {
      bestMaxW = maxW;
      bestRows = [left, right];
    }
  }
  return bestRows;
}

function drawTextBox(board: PixelBoard, str: string, box: Rect, st: TextBoxStyle): void {
  const maxLines = st.maxLines ?? 1;
  const leading = st.leading ?? 1.24;
  const weight = st.weight ?? 1.0;
  const sx0 = st.sx ?? 1.0;
  const minSx = st.minSx ?? Math.min(sx0, 0.85);
  const track = st.track ?? 0.04;
  const align = st.align ?? 'left';
  const vAlign = st.vAlign ?? 'top';
  const alpha = st.alpha ?? 1;
  const balance2 = st.balanceTwoLines ?? false;

  let pickedSz = st.minSize;
  let pickedSx = minSx;
  let pickedRows: string[] = [str];
  let fits = false;

  for (let s = st.maxSize; s >= st.minSize - 0.01; s -= 0.25) {
    const sz = Math.max(st.minSize, s);
    for (let sx = sx0; sx >= minSx - 0.005; sx -= 0.02) {
      const curSx = Math.max(minSx, sx);
      let rows: string[];
      if (maxLines === 1) {
        rows = [str];
      } else if (balance2 && maxLines === 2) {
        const singleW = measureRun(str, sz, curSx, track);
        rows = singleW <= box.w + 0.4 ? [str] : breakTwoLinesBalanced(str, sz, curSx, track);
      } else {
        rows = breakWords(str, sz, box.w, curSx, track);
      }
      if (rows.length > maxLines) continue;
      let maxRowW = 0;
      for (const r of rows) {
        const rw = measureRun(r, sz, curSx, track);
        if (rw > maxRowW) maxRowW = rw;
      }
      const totalH = sz + (rows.length - 1) * sz * leading;
      if (maxRowW <= box.w + 0.4 && totalH <= box.h + 0.6) {
        pickedSz = sz;
        pickedSx = curSx;
        pickedRows = rows;
        fits = true;
        break;
      }
    }
    if (fits) break;
  }

  if (!fits) {
    AUDIT.clipped++;
    AUDIT.clipNotes.push(`[CLIP ${st.tag ?? '?'}] "${str}" in ${box.w.toFixed(1)}x${box.h.toFixed(1)}`);
    pickedRows =
      maxLines === 1
        ? [str]
        : balance2 && maxLines === 2
          ? breakTwoLinesBalanced(str, st.minSize, minSx, track)
          : breakWords(str, st.minSize, box.w, minSx, track).slice(0, maxLines);
  }

  const blockH = pickedSz + (pickedRows.length - 1) * pickedSz * leading;
  const topY = vAlign === 'middle' ? box.y + (box.h - blockH) * 0.5 : box.y;
  const anchorX = align === 'center' ? box.x + box.w * 0.5 : align === 'right' ? box.x + box.w : box.x;

  for (let i = 0; i < pickedRows.length; i++) {
    paintRun(board, pickedRows[i], anchorX, topY + i * pickedSz * leading, pickedSz, st.color, weight, pickedSx, track, align, alpha);
  }
}

function drawLineFit(
  board: PixelBoard,
  str: string,
  x: number,
  y: number,
  maxW: number,
  opts: {
    size: number;
    minSize?: number;
    color: RgbTuple;
    weight?: number;
    sx?: number;
    minSx?: number;
    track?: number;
    align?: 'left' | 'center' | 'right';
    alpha?: number;
    tag?: string;
  },
): void {
  drawTextBox(board, str, makeRect(x, y, maxW, opts.size * 1.35), {
    maxSize: opts.size,
    minSize: opts.minSize ?? Math.max(6.2, opts.size - 1.6),
    maxLines: 1,
    color: opts.color,
    weight: opts.weight,
    sx: opts.sx,
    minSx: opts.minSx ?? 0.84,
    track: opts.track,
    align: opts.align,
    alpha: opts.alpha,
    tag: opts.tag,
  });
}

// ============================================================================
// 4. REV4 EDITION DECK (40 STORIES / 12 REGIONS / 17 SCENES / 10 BEATS)
//    Honest Tiers: OFFICIAL 6 / CONFIRMED 26 / REPORTED 5 / CLAIM 3
// ============================================================================

type HeroArtId = 'drones_hero' | 'kunar_hero' | 'taiwan_hero';

type SmallArtId =
  | 'macys_sm'
  | 'myanmar_sm'
  | 'victoria_sm'
  | 'riyadh_sm'
  | 'gaza_sm'
  | 'itlos_sm'
  | 'laquake_sm'
  | 'dwp_sm'
  | 'blacksea_sm'
  | 'thaimine_sm'
  | 'tiangong_sm'
  | 'somalia_sm'
  | 'algeria_sm'
  | 'bitcoin_sm';

interface HeroItem {
  readonly id: string;
  readonly region: RegionKey;
  readonly beat: BeatKey;
  readonly tier: TierKey;
  readonly art: HeroArtId;
  readonly hed: string;
  readonly dek: string;
  readonly src: string;
  readonly also: string;
}

interface FeaturedItem {
  readonly id: string;
  readonly region: RegionKey;
  readonly beat: BeatKey;
  readonly tier: TierKey;
  readonly art: SmallArtId;
  readonly hed: string;
  readonly sub: string;
  readonly src: string;
}

interface WireItem {
  readonly id: string;
  readonly region: RegionKey;
  readonly beat: BeatKey;
  readonly tier: TierKey;
  readonly hed: string;
  readonly sub: string;
  readonly src: string;
}

const HERO_DECK: ReadonlyArray<HeroItem> = [
  {
    id: 'H1',
    region: 'E. EUR',
    beat: 'Conflict',
    tier: 'CLAIM',
    art: 'drones_hero',
    hed: 'RUSSIA CLAIMS 1,246 DRONES DOWNED',
    dek: '123 near Moscow; Moscow calls it a record. Strikes also hit Ukraine',
    src: 'CBS News',
    also: 'Also cited: CNA • RFE/RL (Sat 28 Nov)',
  },
  {
    id: 'H2',
    region: 'S. ASIA',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    art: 'kunar_hero',
    hed: 'AFGHAN SCHOOL BLAST KILLS 10',
    dek: 'Mining explosives depot erupts beside school in Asadabad; 110 hurt, mostly kids',
    src: 'AP • SCMP',
    also: 'Also cited: Anadolu • Xinhua • UNICEF (Sat 28 Nov)',
  },
  {
    id: 'H3',
    region: 'E. ASIA',
    beat: 'Politics',
    tier: 'CONFIRMED',
    art: 'taiwan_hero',
    hed: 'TAIWAN VOTES IN 22 RACES',
    dek: 'DPP wins 9, KMT keeps Taipei; Prop. 22 nuclear yes; 33 PLA aircraft',
    src: 'PBS • DW',
    also: 'Also cited: Focus Taiwan • Taipei Times (Sat 28 Nov)',
  },
];

const FEATURE_DECK: ReadonlyArray<FeaturedItem> = [
  {
    id: 'S1',
    region: 'N. AMER',
    beat: 'Culture',
    tier: 'CONFIRMED',
    art: 'macys_sm',
    hed: "MACY'S 100TH PARADE ROLLS",
    sub: 'First storm delay; NYC 2.5-mi route',
    src: 'AP • CBS',
  },
  {
    id: 'S2',
    region: 'SE ASIA',
    beat: 'Conflict',
    tier: 'REPORTED',
    art: 'myanmar_sm',
    hed: 'MYANMAR STRIKE HITS WEDDING',
    sub: '~20 dead at Moe Bye; 40+ hurt',
    src: 'The Guardian',
  },
  {
    id: 'S3',
    region: 'OCEANIA',
    beat: 'Politics',
    tier: 'CONFIRMED',
    art: 'victoria_sm',
    hed: 'LIBERALS WIN VICTORIA POLL',
    sub: 'Australia state: Wilson ends 12-yr Labor rule',
    src: 'The Guardian • ABC',
  },
  {
    id: 'S4',
    region: 'M. EAST',
    beat: 'Conflict',
    tier: 'CLAIM',
    art: 'riyadh_sm',
    hed: 'SAUDI SAYS MISSILE DOWNED',
    sub: 'Riyadh intercept; retaliation hits Sanaa & Mokha',
    src: 'Xinhua',
  },
  {
    id: 'S5',
    region: 'M. EAST',
    beat: 'Health',
    tier: 'REPORTED',
    art: 'gaza_sm',
    hed: 'MSF CONDEMNS GAZA CLINIC STRIKE',
    sub: 'Outrage over Fri-night clinic strike; 17 dead',
    src: 'MSF',
  },
  {
    id: 'S6',
    region: 'LATAM',
    beat: 'Diplomacy',
    tier: 'OFFICIAL',
    art: 'itlos_sm',
    hed: 'UN COURT REJECTS OIL HALT',
    sub: '18-3 rejects bid to halt Falklands oil',
    src: 'ITLOS',
  },
  {
    id: 'S7',
    region: 'N. AMER',
    beat: 'Disaster',
    tier: 'OFFICIAL',
    art: 'laquake_sm',
    hed: 'M5.0 QUAKE HITS LOS ANGELES',
    sub: 'Manhattan Beach 17:30 UTC; LAX check',
    src: 'USGS',
  },
  {
    id: 'S8',
    region: 'W. EUR',
    beat: 'Tech',
    tier: 'OFFICIAL',
    art: 'dwp_sm',
    hed: 'DWP CONFIRMS CYBERATTACK',
    sub: 'UK Work & Pensions portals shut; pay intact',
    src: 'UK DWP',
  },
  {
    id: 'S9',
    region: 'E. EUR',
    beat: 'Trade',
    tier: 'CONFIRMED',
    art: 'blacksea_sm',
    hed: 'KYIV SEEKS BLACK SEA TRUCE',
    sub: 'Minister Sybiha submits grain-ship truce',
    src: 'Al Jazeera • RFE/RL',
  },
  {
    id: 'S10',
    region: 'SE ASIA',
    beat: 'Climate',
    tier: 'CONFIRMED',
    art: 'thaimine_sm',
    hed: 'THAI MINING CHEMICAL BAN',
    sub: 'Curbs Myanmar river arsenic Sat',
    src: 'Bangkok Post • Nation Thailand',
  },
  {
    id: 'S11',
    region: 'S. ASIA',
    beat: 'Tech',
    tier: 'CONFIRMED',
    art: 'tiangong_sm',
    hed: 'PAKISTAN PM CALLS ASTRONAUT',
    sub: 'Live link to Zeeshan Ali on China station',
    src: 'AP • PID Pakistan',
  },
  {
    id: 'S12',
    region: 'S.S. AFR',
    beat: 'Health',
    tier: 'OFFICIAL',
    art: 'somalia_sm',
    hed: 'SOMALIA 1.4M POLIO DRIVE',
    sub: 'Targets kids under 5 in 30 districts',
    src: 'Somalia MoH',
  },
  {
    id: 'S13',
    region: 'N. AFR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    art: 'algeria_sm',
    hed: '24M VOTE IN ALGERIA POLLS',
    sub: '1,541 communes; polls extended 8pm',
    src: 'Africanews • APS',
  },
  {
    id: 'S14',
    region: 'GLOBAL',
    beat: 'Economy',
    tier: 'CONFIRMED',
    art: 'bitcoin_sm',
    hed: 'BITCOIN SLIPS UNDER $60K',
    sub: 'Trades ~$59.5K Sat',
    src: 'Eurasia Biz • Opening Bell',
  },
];

const WIRE_DECK: ReadonlyArray<WireItem> = [
  {
    id: 'W1',
    region: 'N. AMER',
    beat: 'Culture',
    tier: 'CONFIRMED',
    hed: 'Canada beats Panama 4-0; books World Cup',
    sub: 'Viens scores 2; clinches 2028 Olympics',
    src: 'Concacaf • AP',
  },
  {
    id: 'W2',
    region: 'W. EUR',
    beat: 'Economy',
    tier: 'CONFIRMED',
    hed: 'Saab wins €450M Ukraine radar contract',
    sub: 'Giraffe 1X 3D radars due 2027',
    src: 'Saab • Euronext',
  },
  {
    id: 'W3',
    region: 'E. ASIA',
    beat: 'Tech',
    tier: 'CONFIRMED',
    hed: 'S. Korea breaks ground on 2.4GW AI hub',
    sub: 'Pres. Lee launches Donghae site',
    src: 'Korea Herald • Chosun Ilbo',
  },
  {
    id: 'W4',
    region: 'W. EUR',
    beat: 'Culture',
    tier: 'CONFIRMED',
    hed: 'Brentford routs Man Utd 4-0 at Old Trafford',
    sub: 'Pochettino loses 1st home match',
    src: 'NBC Sports • Al Jazeera',
  },
  {
    id: 'W5',
    region: 'W. EUR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    hed: 'Thousands march in Paris against femicide',
    sub: 'Twin routes demand violence law',
    src: 'AFP • Ground News',
  },
  {
    id: 'W6',
    region: 'W. EUR',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    hed: '1,200+ migrants reach Crete & Gavdos; 2 dead',
    sub: 'Surge from Libya; EU Frontex rescues',
    src: 'AP • News4Jax',
  },
  {
    id: 'W7',
    region: 'E. EUR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    hed: 'Tirana protests turn violent; ~30 injured',
    sub: 'Tear gas on Albania Independence Day',
    src: 'Washington Post • LA Times',
  },
  {
    id: 'W8',
    region: 'E. ASIA',
    beat: 'Disaster',
    tier: 'OFFICIAL',
    hed: "Deep M6.7 quake strikes Russia's Kamchatka",
    sub: '13:15 UTC, 188 km deep; no tsunami',
    src: 'USGS',
  },
  {
    id: 'W9',
    region: 'M. EAST',
    beat: 'Politics',
    tier: 'REPORTED',
    hed: 'Netanyahu offers Eisenkot rotating PM deal',
    sub: 'Israel: offers rival 1st term in unity bid',
    src: 'The Guardian',
  },
  {
    id: 'W10',
    region: 'M. EAST',
    beat: 'Economy',
    tier: 'CONFIRMED',
    hed: 'Iranian rial plunges to record ~2.99M/$1',
    sub: 'Nears 3M under sanctions & war',
    src: 'Reuters • Arab News',
  },
  {
    id: 'W11',
    region: 'M. EAST',
    beat: 'Culture',
    tier: 'CONFIRMED',
    hed: 'F1 Qatar GP: Russell edges Antonelli for pole',
    sub: 'Mercedes locks front row Sat',
    src: 'Formula1.com • Motorsport.com',
  },
  {
    id: 'W12',
    region: 'SE ASIA',
    beat: 'Health',
    tier: 'CONFIRMED',
    hed: 'Indonesia opens 23-story robotic heart center',
    sub: 'Pres. Prabowo opens Jakarta cardiac tower',
    src: 'Kompas • Antara',
  },
  {
    id: 'W13',
    region: 'SE ASIA',
    beat: 'Climate',
    tier: 'CONFIRMED',
    hed: 'Kuala Lumpur floods; Thai 14-province alert',
    sub: 'Malaysia Klang deluge; 3m Gulf waves',
    src: 'Malay Mail • The Star',
  },
  {
    id: 'W14',
    region: 'SE ASIA',
    beat: 'Trade',
    tier: 'CONFIRMED',
    hed: 'Vietnam hosts Mekong summits',
    sub: 'CLMV & ACMECS back Smart Dry Port',
    src: 'VNA • VietnamNet',
  },
  {
    id: 'W15',
    region: 'S. ASIA',
    beat: 'Politics',
    tier: 'CONFIRMED',
    hed: 'Rahul Gandhi slams 850-seat delimitation bill',
    sub: "Calls India BJP plan 'murder of democracy'",
    src: 'The Hindu • Indian Express',
  },
  {
    id: 'W16',
    region: 'S.S. AFR',
    beat: 'Culture',
    tier: 'OFFICIAL',
    hed: 'South Africa holds Mlambo-Ngcuka funeral',
    sub: 'Ex-VP funeral; Pres. Ramaphosa eulogy',
    src: 'The Presidency SA',
  },
  {
    id: 'W17',
    region: 'N. AFR',
    beat: 'Diplomacy',
    tier: 'CLAIM',
    hed: 'Sudan army chief accuses 4 neighbors on RSF',
    sub: 'Ethiopia, Chad, Libya, S. Sudan aid militia',
    src: 'Sudan Tribune',
  },
  {
    id: 'W18',
    region: 'LATAM',
    beat: 'Culture',
    tier: 'CONFIRMED',
    hed: 'Palmeiras beats Estudiantes 1-0 for Copa',
    sub: "Copa Libertadores: Sosa 52' winner; 4th",
    src: 'CONMEBOL • FIFA',
  },
  {
    id: 'W19',
    region: 'LATAM',
    beat: 'Diplomacy',
    tier: 'CONFIRMED',
    hed: 'UN rapporteur Albanese leaves Costa Rica',
    sub: 'After 50h airport entry bar; flies to Mexico',
    src: 'AP • Al-Monitor',
  },
  {
    id: 'W20',
    region: 'OCEANIA',
    beat: 'Climate',
    tier: 'CONFIRMED',
    hed: 'Flinders Island bushfire burns 15,000+ ha',
    sub: 'Tasmania: 10% of isle hit; 60 km/h winds',
    src: 'The Guardian • Wildfire Today',
  },
  {
    id: 'W21',
    region: 'OCEANIA',
    beat: 'Culture',
    tier: 'CONFIRMED',
    hed: 'All Blacks beat England 26-8 at Twickenham',
    sub: 'NZ takes 3rd in Nations Rugby',
    src: 'The Guardian • CNA',
  },
  {
    id: 'W22',
    region: 'GLOBAL',
    beat: 'Trade',
    tier: 'REPORTED',
    hed: 'Iraq, Kazakhstan dispute OPEC+ oil audits',
    sub: 'Both reject baselines; Q1 output freeze',
    src: 'Reuters',
  },
  {
    id: 'W23',
    region: 'GLOBAL',
    beat: 'Tech',
    tier: 'REPORTED',
    hed: 'Experts warn AI labs hold crypto breakthroughs',
    sub: 'Aaronson warns on encryption risk',
    src: 'The Guardian',
  },
];

interface NumberTile {
  readonly figure: string;
  readonly label: string;
  readonly sub: string;
  readonly accent: RgbTuple;
}

const DAY_NUMBERS: ReadonlyArray<NumberTile> = [
  { figure: '1,246', label: 'DRONES CLAIMED', sub: 'Russia MoD claim (H1)', accent: COLORS.crimson },
  { figure: '10 DEAD', label: 'KUNAR SCHOOL BLAST', sub: '110 hurt, Asadabad (H2)', accent: [185, 68, 22] },
  { figure: '33 PLA', label: 'AIRCRAFT DETECTED', sub: 'Taiwan 22-race vote (H3)', accent: [30, 64, 138] },
  { figure: '24M', label: 'ALGERIA VOTERS', sub: '1,541 communes Sat (S13)', accent: [18, 106, 62] },
  { figure: '$59.5K', label: 'BITCOIN SLIPS', sub: 'Under $60K Sat trade (S14)', accent: [166, 114, 16] },
  { figure: '15,000+ HA', label: 'FLINDERS BUSHFIRE', sub: '10% of Tasmania isle (W20)', accent: [176, 92, 14] },
];

const UTC_EVENTS: ReadonlyArray<readonly [string, string]> = [
  ['05:30', 'Kunar school blast'],
  ['08:00', 'Taiwan polls close'],
  ['13:15', 'Kamchatka M6.7 quake'],
  ['13:30', "Macy's 100th rolls"],
  ['17:30', 'LA M5.0 earthquake'],
  ['20:00', 'Palmeiras wins 1-0'],
];

interface EditionTally {
  readonly stories: number;
  readonly regions: number;
  readonly scenes: number;
  readonly beats: number;
  readonly sourced: number;
  readonly maxBeatPct: number;
  readonly tiers: Record<TierKey, number>;
  readonly byRegion: Record<RegionKey, number>;
  readonly byBeat: Record<BeatKey, number>;
}

function computeEditionTally(): EditionTally {
  const tiers: Record<TierKey, number> = { OFFICIAL: 0, CONFIRMED: 0, REPORTED: 0, CLAIM: 0 };
  const byRegion = {} as Record<RegionKey, number>;
  for (const r of REGION_ORDER) byRegion[r] = 0;
  const byBeat = {} as Record<BeatKey, number>;
  for (const b of BEAT_ORDER) byBeat[b] = 0;

  let sourced = 0;
  const all: ReadonlyArray<{ region: RegionKey; beat: BeatKey; tier: TierKey; src: string }> = [
    ...HERO_DECK,
    ...FEATURE_DECK,
    ...WIRE_DECK,
  ];
  for (const item of all) {
    tiers[item.tier]++;
    byRegion[item.region]++;
    byBeat[item.beat]++;
    if (item.src.trim().length > 0) sourced++;
  }

  let maxBeat = 0;
  let activeBeats = 0;
  for (const b of BEAT_ORDER) {
    if (byBeat[b] > 0) activeBeats++;
    if (byBeat[b] > maxBeat) maxBeat = byBeat[b];
  }
  let activeRegions = 0;
  for (const r of REGION_ORDER) {
    if (byRegion[r] > 0) activeRegions++;
  }

  return {
    stories: all.length,
    regions: activeRegions,
    scenes: HERO_DECK.length + FEATURE_DECK.length,
    beats: activeBeats,
    sourced,
    maxBeatPct: (maxBeat / all.length) * 100,
    tiers,
    byRegion,
    byBeat,
  };
}

function formatTierSummary(t: EditionTally): string {
  return `${t.tiers.OFFICIAL} OFF • ${t.tiers.CONFIRMED} CONF • ${t.tiers.REPORTED} RPT • ${t.tiers.CLAIM} CLM`;
}

// ============================================================================
// 5. NORMALIZED SCENE ARTWORK ENGINE (3 HEROES + 14 ILLUSTRATED SCENES)
// ============================================================================

class ArtFrame {
  readonly b: PixelBoard;
  readonly r: Rect;
  constructor(b: PixelBoard, r: Rect) {
    this.b = b;
    this.r = r;
  }
  ux(u: number): number {
    return this.r.x + u * this.r.w;
  }
  vy(v: number): number {
    return this.r.y + v * this.r.h;
  }
  box(u: number, v: number, uw: number, vh: number): Rect {
    return makeRect(this.ux(u), this.vy(v), uw * this.r.w, vh * this.r.h);
  }
  poly(uvs: ReadonlyArray<Vec2>, col: RgbTuple, alpha = 1): void {
    this.b.fillPolygon(
      uvs.map(([u, v]) => [this.ux(u), this.vy(v)] as const),
      col,
      alpha,
    );
  }
  chain(uvs: ReadonlyArray<Vec2>, col: RgbTuple, lw = 1.4, alpha = 1, closed = false): void {
    this.b.strokeChain(
      uvs.map(([u, v]) => [this.ux(u), this.vy(v)] as const),
      col,
      lw,
      alpha,
      closed,
    );
  }
  star(uc: number, vc: number, spikes: number, rOut: number, rIn: number, col: RgbTuple, rot = -Math.PI / 2): void {
    const cx = this.ux(uc);
    const cy = this.vy(vc);
    const pts: Array<Vec2> = [];
    for (let i = 0; i < spikes * 2; i++) {
      const a = rot + (i * Math.PI) / spikes;
      const rad = i % 2 === 0 ? rOut : rIn;
      pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
    }
    this.b.fillPolygon(pts, col);
  }
}

function drawStatusTag(board: PixelBoard, tier: TierKey, rightX: number, y: number, h = 9.4, sz = 5.9): number {
  const st = TIERS[tier];
  const pw = Math.ceil(measureRun(st.tag, sz, 0.94, 0.04) + 7.2);
  const pill = makeRect(rightX - pw, y, pw, h);
  board.fillPill(pill, 2.2, st.bg);
  paintRun(board, st.tag, pill.x + pw * 0.5, y + (h - sz) * 0.5 - 0.1, sz, st.fg, 1.35, 0.94, 0.04, 'center');
  return pw;
}

function drawHeroArt(board: PixelBoard, art: HeroArtId, rect: Rect): void {
  board.withClip(rect, () => {
    const f = new ArtFrame(board, rect);
    if (art === 'drones_hero') {
      board.fillGradBox(rect, [9, 17, 36], [24, 42, 74]);
      const rcx = f.ux(0.31);
      const rcy = f.vy(0.62);
      for (const [rad, al] of [
        [44, 0.25],
        [29, 0.35],
        [15, 0.45],
      ] as const) {
        board.strokeRing(rcx, rcy, rad, [56, 189, 248], 0.95, al);
      }
      f.chain(
        [
          [0.13, 0.62],
          [0.49, 0.62],
        ],
        [56, 189, 248],
        0.7,
        0.22,
      );
      f.chain(
        [
          [0.31, 0.08],
          [0.31, 0.92],
        ],
        [56, 189, 248],
        0.7,
        0.22,
      );

      const darkSky: RgbTuple = [12, 20, 34];
      board.fillBox(f.box(0, 0.84, 1, 0.16), darkSky);
      const blds: ReadonlyArray<readonly [number, number, number]> = [
        [0.02, 0.7, 0.055],
        [0.085, 0.61, 0.05],
        [0.145, 0.74, 0.06],
        [0.22, 0.56, 0.045],
        [0.28, 0.68, 0.065],
        [0.36, 0.54, 0.05],
        [0.425, 0.66, 0.06],
        [0.5, 0.59, 0.055],
        [0.57, 0.72, 0.055],
      ];
      for (const [u, topV, uw] of blds) {
        board.fillBox(f.box(u, topV, uw, 0.86 - topV), darkSky);
        board.fillBox(makeRect(f.ux(u) + 3, f.vy(topV) + 3.5, 2.4, 2.4), [254, 240, 138], 0.5);
      }

      f.chain(
        [
          [0.13, 0.84],
          [0.24, 0.38],
        ],
        [253, 224, 71],
        1.3,
        0.78,
      );
      f.chain(
        [
          [0.47, 0.84],
          [0.39, 0.29],
        ],
        [56, 189, 248],
        1.4,
        0.82,
      );
      f.chain(
        [
          [0.3, 0.84],
          [0.51, 0.45],
        ],
        [253, 224, 71],
        1.1,
        0.66,
      );

      for (const [u, v, s] of [
        [0.08, 0.25, 1.0],
        [0.2, 0.18, 0.9],
        [0.49, 0.2, 1.0],
        [0.56, 0.41, 0.85],
        [0.11, 0.48, 0.85],
      ] as const) {
        const dx = f.ux(u);
        const dy = f.vy(v);
        board.fillPolygon(
          [
            [dx + 10 * s, dy],
            [dx - 7 * s, dy - 5.5 * s],
            [dx - 3 * s, dy],
            [dx - 7 * s, dy + 5.5 * s],
          ],
          [248, 113, 113],
        );
      }

      for (const [u, v, r] of [
        [0.39, 0.29, 12.0],
        [0.24, 0.38, 8.5],
      ] as const) {
        board.fillDisc(f.ux(u), f.vy(v), r + 3.0, [239, 68, 68], 0.35);
        f.star(u, v, 6, r, r * 0.45, [249, 115, 22], 0);
        board.fillDisc(f.ux(u), f.vy(v), r * 0.4, [254, 249, 195]);
      }

      const plaque = makeRect(rect.x + rect.w - 114, rect.y + 4, 108, rect.h - 8);
      board.fillPill(plaque, 4.5, [127, 29, 29], 0.95);
      board.strokePill(plaque, 4.5, [252, 165, 165], 1.25);
      drawLineFit(board, '1,246', plaque.x + 4, plaque.y + 4.5, plaque.w - 8, {
        size: 18.2,
        minSize: 15.5,
        color: COLORS.white,
        weight: 1.95,
        align: 'center',
        tag: 'h1-p1',
      });
      drawLineFit(board, 'DRONES CLAIM', plaque.x + 4, plaque.y + 26.2, plaque.w - 8, {
        size: 9.0,
        minSize: 7.8,
        color: [254, 240, 138],
        weight: 1.55,
        align: 'center',
        tag: 'h1-p2',
      });
      drawLineFit(board, 'MOSCOW [CLAIM]', plaque.x + 4, plaque.y + 38.5, plaque.w - 8, {
        size: 7.6,
        minSize: 6.8,
        color: [254, 226, 226],
        weight: 1.25,
        align: 'center',
        tag: 'h1-p3',
      });
    } else if (art === 'kunar_hero') {
      board.fillGradBox(rect, [58, 34, 34], [148, 86, 62]);
      f.poly(
        [
          [0, 0.7],
          [0.1, 0.38],
          [0.22, 0.55],
          [0.34, 0.27],
          [0.47, 0.5],
          [0.62, 0.32],
          [0.73, 0.57],
          [1, 0.43],
          [1, 1],
          [0, 1],
        ],
        [72, 46, 38],
      );
      board.fillBox(f.box(0, 0.82, 1, 0.18), [56, 38, 30]);

      board.fillBox(f.box(0.05, 0.48, 0.19, 0.34), [214, 198, 174]);
      f.poly(
        [
          [0.04, 0.48],
          [0.145, 0.32],
          [0.25, 0.48],
        ],
        [120, 62, 44],
      );
      for (const u of [0.07, 0.115, 0.16, 0.2]) board.fillBox(f.box(u, 0.57, 0.025, 0.1), [44, 34, 30]);

      const ex = f.ux(0.33);
      const ey = f.vy(0.57);
      board.strokeRing(ex, ey, 23, [254, 215, 170], 1.3, 0.55);
      board.strokeRing(ex, ey, 15, [251, 146, 60], 1.7, 0.75);
      board.fillDisc(ex + 4, ey - 18, 12.5, [55, 50, 52], 0.82);
      board.fillDisc(ex - 8, ey - 11, 10.0, [75, 68, 70], 0.78);
      board.fillDisc(ex + 12, ey - 10, 9.0, [65, 60, 62], 0.78);
      f.star(0.33, 0.57, 8, 15.0, 7.2, [234, 88, 12], 0);
      board.fillDisc(ex, ey, 6.2, [254, 240, 138]);

      board.fillPill(f.box(0.44, 0.66, 0.14, 0.19), 2, COLORS.white);
      board.fillBox(f.box(0.545, 0.69, 0.032, 0.075), [147, 197, 253]);
      board.fillBox(makeRect(f.ux(0.475), f.vy(0.715), 9, 2.8), COLORS.crimson);
      board.fillBox(makeRect(f.ux(0.475) + 3.1, f.vy(0.715) - 3.1, 2.8, 9), COLORS.crimson);
      board.fillDisc(f.ux(0.47), f.vy(0.86), 3.3, COLORS.ink);
      board.fillDisc(f.ux(0.555), f.vy(0.86), 3.3, COLORS.ink);

      const plaque = makeRect(rect.x + rect.w - 110, rect.y + 4, 104, rect.h - 8);
      board.fillPill(plaque, 4.5, [127, 29, 29], 0.95);
      board.strokePill(plaque, 4.5, [252, 165, 165], 1.25);
      drawLineFit(board, '10 DEAD', plaque.x + 4, plaque.y + 5.0, plaque.w - 8, {
        size: 16.8,
        minSize: 14.2,
        color: COLORS.white,
        weight: 1.95,
        align: 'center',
        tag: 'h2-p1',
      });
      drawLineFit(board, '110 INJURED', plaque.x + 4, plaque.y + 26.0, plaque.w - 8, {
        size: 9.8,
        minSize: 8.4,
        color: [254, 240, 138],
        weight: 1.55,
        align: 'center',
        tag: 'h2-p2',
      });
      drawLineFit(board, 'KUNAR • SCHOOL', plaque.x + 4, plaque.y + 38.5, plaque.w - 8, {
        size: 7.6,
        minSize: 6.8,
        color: [254, 226, 226],
        weight: 1.25,
        align: 'center',
        tag: 'h2-p3',
      });
    } else {
      board.fillGradBox(rect, [14, 36, 66], [24, 68, 104]);
      const rcx = f.ux(0.32);
      const rcy = f.vy(0.52);
      board.strokeRing(rcx, rcy, 31, [56, 189, 248], 1.0, 0.35);
      board.strokeRing(rcx, rcy, 19, [56, 189, 248], 1.0, 0.45);
      f.chain(
        [
          [0.19, 0.52],
          [0.45, 0.52],
        ],
        [56, 189, 248],
        0.8,
        0.25,
      );
      f.chain(
        [
          [0.32, 0.08],
          [0.32, 0.94],
        ],
        [56, 189, 248],
        0.8,
        0.25,
      );

      const isle: ReadonlyArray<Vec2> = [
        [0.33, 0.15],
        [0.36, 0.22],
        [0.36, 0.39],
        [0.34, 0.63],
        [0.32, 0.83],
        [0.305, 0.78],
        [0.295, 0.57],
        [0.305, 0.32],
      ];
      f.poly(isle, [34, 197, 94]);
      f.chain(isle, [187, 247, 208], 1.0, 0.9, true);

      board.fillPill(f.box(0.045, 0.39, 0.145, 0.43), 3, COLORS.white);
      board.fillBox(f.box(0.07, 0.43, 0.095, 0.045), COLORS.navy);
      const slip = f.box(0.082, 0.15, 0.07, 0.31);
      board.fillBox(slip, [254, 249, 195]);
      board.frameBox(slip, [180, 130, 24], 1.0);
      f.chain(
        [
          [0.098, 0.28],
          [0.114, 0.35],
          [0.14, 0.22],
        ],
        [21, 128, 61],
        2.3,
      );

      f.poly(
        [
          [0.46, 0.85],
          [0.475, 0.57],
          [0.513, 0.57],
          [0.525, 0.85],
        ],
        [203, 213, 225],
      );
      board.fillDisc(f.ux(0.494), f.vy(0.48), 4.0, [241, 245, 249], 0.72);
      board.fillDisc(f.ux(0.513), f.vy(0.42), 3.1, [241, 245, 249], 0.55);

      for (const [u, v] of [
        [0.24, 0.26],
        [0.425, 0.24],
        [0.418, 0.61],
      ] as const) {
        const jx = f.ux(u);
        const jy = f.vy(v);
        board.fillPolygon(
          [
            [jx + 8, jy],
            [jx - 6, jy - 4.8],
            [jx - 3, jy],
            [jx - 6, jy + 4.8],
          ],
          [248, 113, 113],
        );
      }

      const plaque = makeRect(rect.x + rect.w - 112, rect.y + 4, 106, rect.h - 8);
      board.fillPill(plaque, 4.5, [15, 23, 42], 0.94);
      board.strokePill(plaque, 4.5, COLORS.gold, 1.25);
      drawLineFit(board, '22 RACES', plaque.x + 4, plaque.y + 5.0, plaque.w - 8, {
        size: 16.0,
        minSize: 13.5,
        color: COLORS.white,
        weight: 1.95,
        align: 'center',
        tag: 'h3-p1',
      });
      drawLineFit(board, 'NUCLEAR YES', plaque.x + 4, plaque.y + 26.0, plaque.w - 8, {
        size: 9.5,
        minSize: 8.2,
        color: [134, 239, 172],
        weight: 1.55,
        align: 'center',
        tag: 'h3-p2',
      });
      drawLineFit(board, '33 PLA AIRCRAFT', plaque.x + 4, plaque.y + 38.5, plaque.w - 8, {
        size: 7.9,
        minSize: 7.0,
        color: [252, 165, 165],
        weight: 1.35,
        align: 'center',
        tag: 'h3-p3',
      });
    }
  });
  board.frameBox(rect, COLORS.ruleStrong, 1);
}

function drawSmallArt(board: PixelBoard, art: SmallArtId, rect: Rect): void {
  board.withClip(rect, () => {
    const f = new ArtFrame(board, rect);
    const s = Math.min(rect.w, rect.h) / 40;
    switch (art) {
      case 'macys_sm':
        board.fillGradBox(rect, [32, 95, 168], [134, 192, 240]);
        for (const [u, tv, uw] of [
          [0.07, 0.62, 0.17],
          [0.3, 0.52, 0.18],
          [0.52, 0.57, 0.2],
          [0.77, 0.67, 0.15],
        ] as const) {
          board.fillBox(f.box(u, tv, uw, 1 - tv), [26, 46, 74]);
        }
        f.chain(
          [
            [0.35, 0.55],
            [0.3, 0.95],
          ],
          COLORS.white,
          0.9,
          0.85,
        );
        f.chain(
          [
            [0.65, 0.55],
            [0.7, 0.95],
          ],
          COLORS.white,
          0.9,
          0.85,
        );
        board.fillOval(f.ux(0.5), f.vy(0.35), 14.0 * s, 9.2 * s, [196, 26, 36]);
        board.fillOval(f.ux(0.4), f.vy(0.28), 6.2 * s, 3.0 * s, [248, 113, 113], 0.55);
        f.star(0.5, 0.35, 5, 5.8 * s, 2.4 * s, [250, 204, 21]);
        board.fillBox(f.box(0, 0.88, 1, 0.12), [30, 41, 59]);
        break;
      case 'myanmar_sm':
        board.fillGradBox(rect, [71, 85, 105], [148, 163, 184]);
        f.poly(
          [
            [0, 0.65],
            [0.3, 0.42],
            [0.62, 0.55],
            [1, 0.4],
            [1, 1],
            [0, 1],
          ],
          [63, 98, 65],
        );
        board.fillBox(f.box(0.12, 0.62, 0.45, 0.3), COLORS.white);
        f.poly(
          [
            [0.07, 0.62],
            [0.35, 0.42],
            [0.62, 0.62],
          ],
          [226, 232, 240],
        );
        f.poly(
          [
            [0.15, 0.62],
            [0.22, 0.72],
            [0.3, 0.62],
          ],
          COLORS.crimson,
        );
        f.poly(
          [
            [0.3, 0.62],
            [0.38, 0.72],
            [0.45, 0.62],
          ],
          [250, 204, 21],
        );
        f.poly(
          [
            [0.45, 0.62],
            [0.52, 0.72],
            [0.58, 0.62],
          ],
          COLORS.crimson,
        );
        f.poly(
          [
            [0.9, 0.2],
            [0.55, 0.12],
            [0.63, 0.2],
            [0.55, 0.28],
          ],
          [15, 23, 42],
        );
        board.strokeRing(f.ux(0.7), f.vy(0.65), 8.2 * s, [254, 215, 170], 1.2, 0.7);
        board.fillDisc(f.ux(0.7), f.vy(0.65), 5.6 * s, [234, 88, 12]);
        board.fillDisc(f.ux(0.7), f.vy(0.65), 2.7 * s, [254, 240, 138]);
        break;
      case 'victoria_sm':
        board.fillGradBox(rect, [14, 52, 112], [29, 78, 216]);
        board.fillPill(f.box(0.18, 0.43, 0.64, 0.45), 2, COLORS.white);
        board.fillBox(f.box(0.32, 0.5, 0.36, 0.06), COLORS.navy);
        board.fillBox(f.box(0.37, 0.13, 0.26, 0.37), [254, 249, 195]);
        f.chain(
          [
            [0.42, 0.3],
            [0.49, 0.39],
            [0.6, 0.21],
          ],
          [21, 128, 61],
          2.0,
        );
        board.fillBox(f.box(0.18, 0.8, 0.64, 0.09), [250, 204, 21]);
        break;
      case 'riyadh_sm':
        board.fillGradBox(rect, [32, 22, 48], [108, 52, 48]);
        for (const [u, tv, uw] of [
          [0.08, 0.68, 0.2],
          [0.32, 0.53, 0.18],
          [0.55, 0.62, 0.2],
          [0.8, 0.72, 0.15],
        ] as const) {
          board.fillBox(f.box(u, tv, uw, 1 - tv), [30, 34, 48]);
        }
        f.chain(
          [
            [0.9, 0.13],
            [0.52, 0.35],
          ],
          [248, 113, 113],
          1.9,
        );
        f.chain(
          [
            [0.2, 0.63],
            [0.52, 0.35],
          ],
          [56, 189, 248],
          1.5,
        );
        board.fillDisc(f.ux(0.52), f.vy(0.35), 4.5 * s, [249, 115, 22]);
        board.fillDisc(f.ux(0.52), f.vy(0.35), 2.2 * s, [254, 240, 138]);
        break;
      case 'gaza_sm':
        board.fillGradBox(rect, [51, 65, 85], [30, 41, 59]);
        board.fillPill(f.box(0.16, 0.2, 0.68, 0.66), 2.5, COLORS.white);
        board.fillBox(f.box(0.16, 0.2, 0.68, 0.13), COLORS.crimson);
        board.fillBox(f.box(0.445, 0.41, 0.11, 0.34), COLORS.crimson);
        board.fillBox(f.box(0.35, 0.52, 0.3, 0.125), COLORS.crimson);
        break;
      case 'itlos_sm':
        board.fillGradBox(rect, [14, 74, 110], [8, 47, 73]);
        board.fillBox(f.box(0, 0.72, 1, 0.28), [14, 116, 144]);
        board.fillBox(f.box(0.55, 0.55, 0.33, 0.1), [203, 213, 225]);
        board.fillBox(f.box(0.6, 0.65, 0.06, 0.19), [148, 163, 184]);
        board.fillBox(f.box(0.78, 0.65, 0.06, 0.19), [148, 163, 184]);
        f.poly(
          [
            [0.66, 0.55],
            [0.71, 0.25],
            [0.76, 0.55],
          ],
          [226, 232, 240],
        );
        f.chain(
          [
            [0.29, 0.18],
            [0.29, 0.68],
          ],
          [250, 204, 21],
          1.5,
        );
        f.chain(
          [
            [0.12, 0.3],
            [0.46, 0.3],
          ],
          [250, 204, 21],
          1.4,
        );
        board.fillDisc(f.ux(0.15), f.vy(0.45), 2.6 * s, [250, 204, 21]);
        board.fillDisc(f.ux(0.43), f.vy(0.45), 2.6 * s, [250, 204, 21]);
        break;
      case 'laquake_sm':
        board.fillGradBox(rect, [124, 45, 18], [217, 119, 6]);
        board.fillBox(f.box(0, 0.73, 1, 0.27), [44, 34, 30]);
        f.chain(
          [
            [0.05, 0.5],
            [0.2, 0.5],
            [0.3, 0.28],
            [0.4, 0.73],
            [0.5, 0.15],
            [0.6, 0.8],
            [0.7, 0.32],
            [0.8, 0.55],
            [0.95, 0.5],
          ],
          [254, 240, 138],
          1.9,
        );
        break;
      case 'dwp_sm': {
        board.fillGradBox(rect, [15, 23, 42], [30, 58, 138]);
        const sh: ReadonlyArray<Vec2> = [
          [0.5, 0.1],
          [0.78, 0.25],
          [0.74, 0.68],
          [0.5, 0.9],
          [0.26, 0.68],
          [0.22, 0.25],
        ];
        f.poly(sh, [51, 65, 85]);
        f.chain(sh, [147, 197, 253], 1.2, 1, true);
        board.fillPill(f.box(0.34, 0.45, 0.32, 0.27), 2, [239, 68, 68]);
        board.strokeRing(f.ux(0.5), f.vy(0.43), 3.8 * s, [254, 202, 202], 1.6);
        board.fillDisc(f.ux(0.5), f.vy(0.58), 1.5 * s, COLORS.white);
        break;
      }
      case 'blacksea_sm':
        board.fillGradBox(rect, [30, 64, 175], [14, 116, 144]);
        board.fillBox(f.box(0, 0.68, 1, 0.32), COLORS.navy);
        f.poly(
          [
            [0.13, 0.58],
            [0.85, 0.58],
            [0.78, 0.75],
            [0.2, 0.75],
          ],
          [226, 232, 240],
        );
        board.fillBox(f.box(0.25, 0.43, 0.23, 0.15), [250, 204, 21]);
        board.fillBox(f.box(0.52, 0.38, 0.2, 0.2), COLORS.white);
        f.chain(
          [
            [0.1, 0.85],
            [0.9, 0.85],
          ],
          [125, 211, 252],
          1.3,
        );
        break;
      case 'thaimine_sm':
        board.fillGradBox(rect, [6, 78, 59], [4, 120, 87]);
        board.fillBox(f.box(0, 0.68, 1, 0.32), [14, 116, 144]);
        f.poly(
          [
            [0.4, 0.25],
            [0.6, 0.25],
            [0.68, 0.65],
            [0.32, 0.65],
          ],
          [254, 240, 138],
        );
        board.strokeRing(f.ux(0.5), f.vy(0.48), 12.6 * s, [239, 68, 68], 2.2);
        f.chain(
          [
            [0.28, 0.24],
            [0.72, 0.72],
          ],
          [239, 68, 68],
          2.2,
        );
        break;
      case 'tiangong_sm':
        board.fillGradBox(rect, [8, 15, 34], COLORS.navy);
        for (const [u, v] of [
          [0.18, 0.2],
          [0.82, 0.23],
          [0.23, 0.75],
        ] as const) {
          board.fillDisc(f.ux(u), f.vy(v), 1.0, COLORS.white);
        }
        board.fillBox(f.box(0.1, 0.33, 0.28, 0.14), [56, 189, 248]);
        board.fillBox(f.box(0.62, 0.33, 0.28, 0.14), [56, 189, 248]);
        board.fillPill(f.box(0.38, 0.28, 0.24, 0.24), 2, [226, 232, 240]);
        board.fillOval(f.ux(0.5), f.vy(1.02), 21 * s, 8.8 * s, [21, 128, 61]);
        board.strokeRing(f.ux(0.5), f.vy(0.62), 4.4 * s, [134, 239, 172], 1.1);
        break;
      case 'somalia_sm':
        board.fillGradBox(rect, [14, 116, 144], [2, 132, 199]);
        board.fillDisc(f.ux(0.5), f.vy(0.5), 13.0 * s, COLORS.white);
        board.fillBox(f.box(0.45, 0.24, 0.1, 0.52), [21, 128, 61]);
        board.fillBox(f.box(0.3, 0.44, 0.4, 0.12), [21, 128, 61]);
        board.fillDisc(f.ux(0.8), f.vy(0.24), 3.8 * s, [250, 204, 21]);
        break;
      case 'algeria_sm': {
        board.fillBox(f.box(0, 0, 0.5, 1), [21, 128, 61]);
        board.fillBox(f.box(0.5, 0, 0.5, 1), [241, 245, 249]);
        board.fillPill(f.box(0.2, 0.42, 0.6, 0.43), 2, COLORS.navy);
        board.fillBox(f.box(0.32, 0.5, 0.36, 0.06), COLORS.gold);
        const slip = f.box(0.37, 0.16, 0.26, 0.34);
        board.fillBox(slip, COLORS.white);
        board.frameBox(slip, COLORS.navy, 1.0);
        board.fillDisc(f.ux(0.5), f.vy(0.33), 2.5 * s, COLORS.crimson);
        break;
      }
      case 'bitcoin_sm':
        board.fillGradBox(rect, [17, 24, 39], [31, 41, 55]);
        board.fillDisc(f.ux(0.32), f.vy(0.34), 8.2 * s, [245, 158, 11]);
        drawLineFit(board, 'B', f.ux(0.22), f.vy(0.2), 10, {
          size: 9.8,
          minSize: 8.2,
          color: COLORS.white,
          weight: 1.85,
          align: 'center',
          tag: 'btc',
        });
        f.chain(
          [
            [0.13, 0.72],
            [0.38, 0.6],
            [0.55, 0.74],
            [0.84, 0.85],
          ],
          [248, 113, 113],
          2.1,
        );
        f.poly(
          [
            [0.89, 0.88],
            [0.72, 0.85],
            [0.84, 0.72],
          ],
          [248, 113, 113],
        );
        break;
    }
  });
  board.frameBox(rect, COLORS.ruleStrong, 1);
}

// ============================================================================
// 6. WORLD MAP GEOMETRY & 12 REGION PINS (FRESH REV4)
// ============================================================================

const WORLD_LANDMASSES: ReadonlyArray<ReadonlyArray<Vec2>> = [
  // North America
  [
    [0.05, 0.16],
    [0.14, 0.11],
    [0.24, 0.13],
    [0.29, 0.22],
    [0.26, 0.34],
    [0.21, 0.44],
    [0.18, 0.51],
    [0.15, 0.49],
    [0.12, 0.38],
    [0.08, 0.28],
  ],
  // Greenland
  [
    [0.3, 0.06],
    [0.37, 0.06],
    [0.38, 0.15],
    [0.32, 0.18],
  ],
  // South America
  [
    [0.22, 0.52],
    [0.28, 0.53],
    [0.34, 0.63],
    [0.32, 0.75],
    [0.27, 0.9],
    [0.23, 0.88],
    [0.22, 0.69],
    [0.2, 0.59],
  ],
  // Europe (West + East)
  [
    [0.44, 0.15],
    [0.52, 0.12],
    [0.59, 0.14],
    [0.59, 0.29],
    [0.54, 0.34],
    [0.47, 0.34],
    [0.43, 0.28],
    [0.43, 0.21],
  ],
  // Africa
  [
    [0.43, 0.38],
    [0.53, 0.37],
    [0.58, 0.45],
    [0.6, 0.55],
    [0.57, 0.72],
    [0.53, 0.82],
    [0.49, 0.81],
    [0.47, 0.65],
    [0.42, 0.53],
    [0.41, 0.44],
  ],
  // Asia + Middle East + South Asia + East Asia
  [
    [0.58, 0.14],
    [0.74, 0.12],
    [0.88, 0.16],
    [0.92, 0.25],
    [0.85, 0.37],
    [0.82, 0.46],
    [0.76, 0.49],
    [0.71, 0.54],
    [0.67, 0.45],
    [0.62, 0.47],
    [0.57, 0.41],
    [0.57, 0.28],
  ],
  // SE Asia archipelago
  [
    [0.76, 0.53],
    [0.82, 0.54],
    [0.86, 0.61],
    [0.78, 0.62],
    [0.74, 0.58],
  ],
  // Australia
  [
    [0.79, 0.69],
    [0.89, 0.68],
    [0.92, 0.77],
    [0.89, 0.86],
    [0.81, 0.84],
    [0.78, 0.76],
  ],
  // New Zealand
  [
    [0.93, 0.84],
    [0.96, 0.82],
    [0.96, 0.9],
    [0.93, 0.9],
  ],
];

const REGION_PINS: Readonly<Record<RegionKey, readonly [number, number, number]>> = {
  'N. AMER': [1, 0.18, 0.28],
  'W. EUR': [2, 0.47, 0.25],
  'E. EUR': [3, 0.55, 0.24],
  'M. EAST': [4, 0.59, 0.39],
  'E. ASIA': [5, 0.83, 0.3],
  'SE ASIA': [6, 0.78, 0.54],
  'S. ASIA': [7, 0.7, 0.42],
  'S.S. AFR': [8, 0.53, 0.67],
  'N. AFR': [9, 0.48, 0.43],
  LATAM: [10, 0.27, 0.66],
  OCEANIA: [11, 0.86, 0.77],
  GLOBAL: [12, 0.38, 0.65],
};

// ============================================================================
// 7. FRESH REV4 8-BAND BROADSHEET COMPOSITOR (1024x1024)
// ============================================================================

function drawMastheadBand(board: PixelBoard, box: Rect, tally: EditionTally): void {
  // Top slim midnight utility bar
  const utilBar = makeRect(box.x, box.y, box.w, 14);
  board.fillBox(utilBar, COLORS.navy);
  drawLineFit(board, 'ARCHIVAL FRONT PAGE  •  ZERO PRE-13 NOV', utilBar.x + 8, utilBar.y + 3.2, 420, {
    size: 7.4,
    minSize: 6.4,
    color: [224, 232, 245],
    weight: 1.25,
    track: 0.06,
    tag: 'mh-util-l',
  });
  drawLineFit(board, formatTierSummary(tally), utilBar.x + utilBar.w - 438, utilBar.y + 3.2, 430, {
    size: 7.4,
    minSize: 6.4,
    color: COLORS.goldLight,
    weight: 1.35,
    track: 0.05,
    align: 'right',
    tag: 'mh-util-r',
  });

  // Main masthead nameplate
  const nameBar = makeRect(box.x, box.y + 14, box.w, 27);
  board.fillBox(nameBar, COLORS.card);
  board.fillBox(makeRect(nameBar.x, nameBar.y, nameBar.w, 1), COLORS.navy);

  drawLineFit(board, `${tally.stories} STORIES • ${tally.regions} REGIONS`, nameBar.x + 8, nameBar.y + 9.5, 220, {
    size: 8.2,
    minSize: 7.0,
    color: COLORS.navyMid,
    weight: 1.4,
    track: 0.05,
    tag: 'mh-meta-l',
  });
  drawLineFit(board, 'THE WORLD IN ONE DAY', nameBar.x + 230, nameBar.y + 4.4, nameBar.w - 460, {
    size: 18.0,
    minSize: 15.5,
    color: COLORS.ink,
    weight: 1.85,
    sx: 1.05,
    minSx: 0.96,
    track: 0.08,
    align: 'center',
    tag: 'mh-title',
  });
  drawLineFit(board, `${tally.scenes} SCENES • ${tally.beats} BEATS`, nameBar.x + nameBar.w - 228, nameBar.y + 9.5, 220, {
    size: 8.2,
    minSize: 7.0,
    color: COLORS.navyMid,
    weight: 1.4,
    track: 0.05,
    align: 'right',
    tag: 'mh-meta-r',
  });

  // Dominant full-width archival gold date banner (legible at 300px)
  const goldBar = makeRect(box.x, box.y + 41, box.w, box.h - 41);
  board.fillGradBox(goldBar, [228, 184, 58], [204, 156, 36]);
  board.frameBox(goldBar, COLORS.navy, 1.4);
  drawLineFit(board, 'SATURDAY, 28 NOVEMBER 2026', goldBar.x + 12, goldBar.y + 4.8, goldBar.w - 24, {
    size: 18.6,
    minSize: 16.0,
    color: COLORS.ink,
    weight: 1.85,
    sx: 1.05,
    minSx: 0.96,
    track: 0.09,
    align: 'center',
    tag: 'mh-date',
  });
}

function drawNumbersBand(board: PixelBoard, box: Rect): void {
  drawLineFit(board, 'THE DAY IN NUMBERS — SATURDAY 28 NOV ONLY', box.x, box.y, box.w, {
    size: 7.4,
    minSize: 6.4,
    color: COLORS.navy,
    weight: 1.55,
    track: 0.06,
    tag: 'num-eyebrow',
  });
  const tilesArea = makeRect(box.x, box.y + 10, box.w, box.h - 10);
  const cols = splitColumns(tilesArea, DAY_NUMBERS.length, 6);
  for (let i = 0; i < DAY_NUMBERS.length; i++) {
    const t = DAY_NUMBERS[i];
    const c = cols[i];
    board.fillBox(c, COLORS.card);
    board.fillBox(makeRect(c.x, c.y, c.w, 2.4), t.accent);
    board.frameBox(c, COLORS.rule, 0.9);
    drawLineFit(board, t.figure, c.x + 5, c.y + 4.2, c.w - 10, {
      size: 14.2,
      minSize: 11.8,
      color: COLORS.ink,
      weight: 1.8,
      sx: 1.0,
      minSx: 0.92,
      track: 0.05,
      align: 'center',
      tag: `num-fig-${i}`,
    });
    drawLineFit(board, t.label, c.x + 4, c.y + 23.0, c.w - 8, {
      size: 6.9,
      minSize: 6.0,
      color: t.accent,
      weight: 1.5,
      sx: 0.98,
      minSx: 0.88,
      track: 0.04,
      align: 'center',
      tag: `num-lbl-${i}`,
    });
    drawLineFit(board, t.sub, c.x + 4, c.y + 33.2, c.w - 8, {
      size: 6.3,
      minSize: 5.6,
      color: COLORS.muted,
      weight: 1.05,
      sx: 0.96,
      minSx: 0.85,
      track: 0.03,
      align: 'center',
      tag: `num-sub-${i}`,
    });
  }
}

function drawHeroBand(board: PixelBoard, box: Rect): void {
  const cols = splitColumns(box, HERO_DECK.length, 8);
  for (let i = 0; i < HERO_DECK.length; i++) {
    const item = HERO_DECK[i];
    const c = cols[i];
    board.fillBox(c, COLORS.card);
    board.fillBox(makeRect(c.x, c.y, c.w, 2.5), TIERS[item.tier].bg);
    board.frameBox(c, COLORS.ruleStrong, 1.0);

    const pad = 6;
    const innerW = c.w - pad * 2;
    const topY = c.y + 4.5;

    // Region + beat eyebrow & Tier pill
    const pillW = drawStatusTag(board, item.tier, c.x + c.w - pad, topY, 9.6, 5.9);
    drawLineFit(board, `${item.region}  •  ${item.beat.toUpperCase()}`, c.x + pad, topY + 1.5, innerW - pillW - 6, {
      size: 7.0,
      minSize: 6.0,
      color: COLORS.navyMid,
      weight: 1.45,
      track: 0.05,
      tag: `${item.id}-meta`,
    });

    // Panoramic Hero Art
    const artRect = makeRect(c.x + pad, c.y + 16.0, innerW, 59.5);
    drawHeroArt(board, item.art, artRect);

    // Large, uncondensed, balanced Hero Headline (300px centerpiece!)
    const hedRect = makeRect(c.x + pad, c.y + 78.5, innerW, 34.5);
    drawTextBox(board, item.hed, hedRect, {
      maxSize: 16.2,
      minSize: 13.5,
      maxLines: 2,
      leading: 1.24,
      color: COLORS.ink,
      weight: 1.52,
      sx: 1.02,
      minSx: 0.96,
      track: 0.075,
      vAlign: 'middle',
      balanceTwoLines: true,
      tag: `${item.id}-hed`,
    });

    // Dek + Primary Source (with clean vertical clearance above corroborating line)
    const dekRect = makeRect(c.x + pad, c.y + 116.5, innerW, 18.0);
    drawTextBox(board, `${item.dek} — ${item.src}`, dekRect, {
      maxSize: 7.3,
      minSize: 6.3,
      maxLines: 2,
      leading: 1.22,
      color: COLORS.body,
      weight: 1.05,
      sx: 0.97,
      minSx: 0.88,
      track: 0.03,
      tag: `${item.id}-dek`,
    });

    // Corroborating outlets line
    drawLineFit(board, item.also, c.x + pad, c.y + 137.8, innerW, {
      size: 6.5,
      minSize: 5.8,
      color: COLORS.srcInk,
      weight: 1.2,
      sx: 0.96,
      minSx: 0.86,
      track: 0.03,
      tag: `${item.id}-also`,
    });
  }
}

function drawDateCheckAndMapBand(board: PixelBoard, box: Rect, tally: EditionTally): void {
  const gap = 8;
  const leftW = 488;
  const leftBox = makeRect(box.x, box.y, leftW, box.h);
  const rightBox = makeRect(box.x + leftW + gap, box.y, box.w - leftW - gap, box.h);

  // LEFT PANEL: DATE CHECK + BADGE LEGEND
  board.fillBox(leftBox, COLORS.card);
  board.frameBox(leftBox, COLORS.ruleStrong, 1.0);
  const headerBar = makeRect(leftBox.x, leftBox.y, leftBox.w, 14);
  board.fillBox(headerBar, COLORS.navy);
  drawLineFit(board, 'DATE CHECK  •  11 NON-SATURDAY EXCLUSIONS & 4-TIER LEGEND', headerBar.x + 7, headerBar.y + 3.2, headerBar.w - 14, {
    size: 7.2,
    minSize: 6.2,
    color: COLORS.goldLight,
    weight: 1.4,
    track: 0.05,
    tag: 'dc-hdr',
  });

  const dcPad = 7;
  const dcW = leftBox.w - dcPad * 2;
  const pre28Lines = [
    'PRE-28 NOV OUT: Kuwait 2 Italians (26) • Gaza 10 dead (26) • EU budget (26)',
    "US storm & Macy's delay (25-26) • Argentina bank ban (26) • Germany €556B (27)",
    'Pacific Archer (26-27) • Kenya Mackenzie cult verdict (27 Nov)',
  ];
  for (let i = 0; i < pre28Lines.length; i++) {
    drawLineFit(board, pre28Lines[i], leftBox.x + dcPad, leftBox.y + 17.5 + i * 10.6, dcW, {
      size: 7.2,
      minSize: 6.2,
      color: COLORS.body,
      weight: i === 0 ? 1.15 : 1.05,
      sx: 0.96,
      minSx: 0.86,
      track: 0.03,
      tag: `dc-pre-${i}`,
    });
  }

  // Highlighted Sun 29 Nov exclusion strip
  const sunStrip = makeRect(leftBox.x + 5, leftBox.y + 50, leftBox.w - 10, 13.5);
  board.fillBox(sunStrip, COLORS.crimsonSoft);
  board.frameBox(sunStrip, [226, 178, 178], 0.8);
  drawLineFit(board, 'SUN 29 NOV — NOT IN: SpaceX USSF-380 (04:39 UTC) • Spain general election • Davis Cup final', sunStrip.x + 5, sunStrip.y + 3.1, sunStrip.w - 10, {
    size: 7.1,
    minSize: 6.0,
    color: COLORS.crimson,
    weight: 1.35,
    sx: 0.96,
    minSx: 0.84,
    track: 0.025,
    tag: 'dc-sun29',
  });

  // Divider + 4-Tier Badge Legend (computed counts + exact definitions)
  board.fillBox(makeRect(leftBox.x + 6, leftBox.y + 66.5, leftBox.w - 12, 0.9), COLORS.rule);

  const tierOrder: ReadonlyArray<TierKey> = ['OFFICIAL', 'CONFIRMED', 'REPORTED', 'CLAIM'];
  let px = leftBox.x + dcPad;
  const pillY = leftBox.y + 70;
  for (const tk of tierOrder) {
    const st = TIERS[tk];
    const lbl = `${st.tag} ${tally.tiers[tk]}`;
    const pw = Math.ceil(measureRun(lbl, 6.2, 0.96, 0.04) + 9);
    const pill = makeRect(px, pillY, pw, 10.5);
    board.fillPill(pill, 2.5, st.bg);
    paintRun(board, lbl, pill.x + pw * 0.5, pillY + 2.1, 6.2, st.fg, 1.35, 0.96, 0.04, 'center');
    px += pw + 6;
  }
  drawLineFit(board, `TOTAL: ${tally.stories} STORIES`, leftBox.x + dcPad, pillY + 1.8, dcW, {
    size: 6.8,
    minSize: 6.0,
    color: COLORS.navy,
    weight: 1.45,
    align: 'right',
    tag: 'dc-tot',
  });

  drawLineFit(board, 'OFFICIAL: govt/court/agency  •  CONFIRMED: 2+ indep. sources', leftBox.x + dcPad, leftBox.y + 84.5, dcW, {
    size: 7.3,
    minSize: 6.3,
    color: COLORS.ink,
    weight: 1.2,
    sx: 0.98,
    minSx: 0.88,
    track: 0.03,
    tag: 'dc-leg1',
  });
  drawLineFit(board, 'REPORTED: single source/witness  •  CLAIM: 1-side unconfirmed', leftBox.x + dcPad, leftBox.y + 95.5, dcW, {
    size: 7.3,
    minSize: 6.3,
    color: COLORS.ink,
    weight: 1.2,
    sx: 0.98,
    minSx: 0.88,
    track: 0.03,
    tag: 'dc-leg2',
  });

  // RIGHT PANEL: WORLD MAP + 12 PINS + 12 REGION PILLS
  board.fillBox(rightBox, COLORS.card);
  board.frameBox(rightBox, COLORS.ruleStrong, 1.0);
  const mapRect = makeRect(rightBox.x + 5, rightBox.y + 4, rightBox.w - 10, 68);
  board.fillGradBox(mapRect, [224, 237, 248], [202, 222, 238]);
  board.frameBox(mapRect, COLORS.rule, 0.8);

  // Subtle lat/lon graticule
  for (const fv of [0.25, 0.5, 0.75]) {
    const gy = mapRect.y + mapRect.h * fv;
    board.fillBox(makeRect(mapRect.x, gy, mapRect.w, 0.6), [182, 204, 222], 0.6);
  }
  for (const fu of [0.2, 0.4, 0.6, 0.8]) {
    const gx = mapRect.x + mapRect.w * fu;
    board.fillBox(makeRect(gx, mapRect.y, 0.6, mapRect.h), [182, 204, 222], 0.6);
  }

  // Continents
  const mf = new ArtFrame(board, mapRect);
  for (const poly of WORLD_LANDMASSES) {
    mf.poly(poly, COLORS.land);
    mf.chain(poly, COLORS.landStroke, 0.8, 0.9, true);
  }

  // Map corner label placed in open South Pacific ocean (zero landmass overlap)
  const mapTag = makeRect(mapRect.x + 4, mapRect.y + mapRect.h - 13, 102, 10);
  board.fillPill(mapTag, 2, COLORS.white, 0.82);
  drawLineFit(board, 'WORLD MAP • 12 REGIONS', mapTag.x + 4, mapTag.y + 2.0, mapTag.w - 8, {
    size: 6.0,
    minSize: 5.4,
    color: COLORS.navy,
    weight: 1.45,
    track: 0.03,
    tag: 'map-lbl',
  });

  // 12 numbered region pins
  for (const reg of REGION_ORDER) {
    const [num, u, v] = REGION_PINS[reg];
    const cx = mf.ux(u);
    const cy = mf.vy(v);
    const pinCol = reg === 'GLOBAL' ? COLORS.navyMid : COLORS.crimson;
    board.fillDisc(cx, cy, 5.6, COLORS.white, 0.96);
    board.fillDisc(cx, cy, 4.7, pinCol);
    paintRun(board, String(num), cx, cy - 2.7, 5.5, COLORS.white, 1.5, 0.95, 0.02, 'center');
  }

  // 12 Region Pills (2 rows x 6 columns)
  const pillsBox = makeRect(rightBox.x + 5, rightBox.y + 75, rightBox.w - 10, 29);
  for (let i = 0; i < REGION_ORDER.length; i++) {
    const reg = REGION_ORDER[i];
    const col = i % 6;
    const row = Math.floor(i / 6);
    const cell = gridCell(pillsBox, col, row, 6, 2, 4, 3.5);
    const [num] = REGION_PINS[reg];
    board.fillPill(cell, 2.2, COLORS.cardTint);
    board.strokePill(cell, 2.2, COLORS.rule, 0.8);
    // Number badge on left
    const nb = makeRect(cell.x + 1.5, cell.y + 1.5, 11.5, cell.h - 3);
    board.fillPill(nb, 1.8, reg === 'GLOBAL' ? COLORS.navyMid : COLORS.crimson);
    paintRun(board, String(num), nb.x + nb.w * 0.5, nb.y + 2.0, 5.5, COLORS.white, 1.45, 0.92, 0.02, 'center');
    // Region name + programmatic count
    const txt = `${reg} ${tally.byRegion[reg]}`;
    drawLineFit(board, txt, cell.x + 14.5, cell.y + 3.2, cell.w - 16.5, {
      size: 6.2,
      minSize: 5.4,
      color: COLORS.ink,
      weight: 1.3,
      sx: 0.95,
      minSx: 0.82,
      track: 0.025,
      tag: `reg-pill-${i}`,
    });
  }
}

function drawFeaturedBand(board: PixelBoard, box: Rect, tally: EditionTally): void {
  drawLineFit(board, 'ILLUSTRATED DISPATCHES — 14 FEATURED GLOBAL SCENES & BEAT COVERAGE', box.x, box.y, box.w, {
    size: 7.4,
    minSize: 6.4,
    color: COLORS.navy,
    weight: 1.55,
    track: 0.06,
    tag: 'feat-eyebrow',
  });

  const gridBox = makeRect(box.x, box.y + 12, box.w, box.h - 12);

  // 14 Featured Scene Cards in cells 0..13 (5x3 grid, 6x6 gaps)
  for (let i = 0; i < FEATURE_DECK.length; i++) {
    const item = FEATURE_DECK[i];
    const col = i % 5;
    const row = Math.floor(i / 5);
    const card = gridCell(gridBox, col, row, 5, 3, 6, 6);

    board.fillBox(card, COLORS.card);
    board.fillBox(makeRect(card.x, card.y, card.w, 2.2), TIERS[item.tier].bg);
    board.frameBox(card, COLORS.rule, 0.9);

    const pad = 4.5;
    const innerW = card.w - pad * 2;
    const topY = card.y + 4.0;

    // Row 1: Region tag (left) + Status Tier Pill (right)
    const pillW = drawStatusTag(board, item.tier, card.x + card.w - pad, topY, 9.2, 5.7);
    drawLineFit(board, item.region, card.x + pad, topY + 1.4, innerW - pillW - 5, {
      size: 6.5,
      minSize: 5.8,
      color: COLORS.navyMid,
      weight: 1.45,
      track: 0.04,
      tag: `${item.id}-reg`,
    });

    // Row 2: FULL-WIDTH DECONDENSED 2-LINE BOLD HEADLINE (Engineered for 300px clarity!)
    const hedBox = makeRect(card.x + pad, card.y + 14.5, innerW, 37.0);
    drawTextBox(board, item.hed, hedBox, {
      maxSize: 14.8,
      minSize: 12.6,
      maxLines: 2,
      leading: 1.28,
      color: COLORS.ink,
      weight: 1.5,
      sx: 1.0,
      minSx: 0.95,
      track: 0.075,
      vAlign: 'middle',
      balanceTwoLines: true,
      tag: `${item.id}-hed`,
    });

    // Subtle divider between headline and lower art+sub+source row
    board.fillBox(makeRect(card.x + pad, card.y + 52.5, innerW, 0.7), [228, 222, 212]);

    // Row 3: Left Illustrated Scene (44x34) + Right Subline & Source (137x35)
    const artRect = makeRect(card.x + pad, card.y + 55.0, 44, 33.5);
    drawSmallArt(board, item.art, artRect);

    const textX = artRect.x + artRect.w + 5;
    const textW = card.x + card.w - pad - textX;

    // 2-line factual subline
    const subRect = makeRect(textX, card.y + 54.6, textW, 22.5);
    drawTextBox(board, item.sub, subRect, {
      maxSize: 7.4,
      minSize: 6.2,
      maxLines: 2,
      leading: 1.2,
      color: COLORS.body,
      weight: 1.05,
      sx: 0.97,
      minSx: 0.86,
      track: 0.025,
      tag: `${item.id}-sub`,
    });

    // Dedicated crisp attribution line (shows 2 sources for CONFIRMED, agency for OFFICIAL, 1 source for REPORTED/CLAIM)
    drawLineFit(board, `— ${item.src}`, textX, card.y + 79.2, textW, {
      size: 6.9,
      minSize: 5.8,
      color: COLORS.srcInk,
      weight: 1.3,
      sx: 0.96,
      minSx: 0.82,
      track: 0.025,
      tag: `${item.id}-src`,
    });
  }

  // Cell #15 (row 2, col 4): COVERAGE BY BEAT (10 beats computed from data, max 17.5%)
  const beatCell = gridCell(gridBox, 4, 2, 5, 3, 6, 6);
  board.fillBox(beatCell, COLORS.cardTint);
  board.fillBox(makeRect(beatCell.x, beatCell.y, beatCell.w, 12.0), COLORS.navy);
  board.frameBox(beatCell, COLORS.ruleStrong, 1.0);
  drawLineFit(
    board,
    `COVERAGE BY BEAT • MAX ${tally.maxBeatPct.toFixed(1)}%`,
    beatCell.x + 5,
    beatCell.y + 2.6,
    beatCell.w - 10,
    {
      size: 6.4,
      minSize: 5.6,
      color: COLORS.goldLight,
      weight: 1.4,
      track: 0.04,
      tag: 'beat-hdr',
    },
  );

  const sortedBeats = [...BEAT_ORDER].sort((a, b) => tally.byBeat[b] - tally.byBeat[a]);
  const maxBeatCount = Math.max(...sortedBeats.map((b) => tally.byBeat[b]));
  const rowPitch = 7.75;
  const startY = beatCell.y + 13.8;
  for (let i = 0; i < sortedBeats.length; i++) {
    const b = sortedBeats[i];
    const cnt = tally.byBeat[b];
    const ry = startY + i * rowPitch;
    drawLineFit(board, b, beatCell.x + 5, ry, 52, {
      size: 5.8,
      minSize: 5.2,
      color: COLORS.ink,
      weight: 1.2,
      sx: 0.96,
      minSx: 0.86,
      track: 0.025,
      tag: `beat-lbl-${i}`,
    });
    const barX = beatCell.x + 59;
    const barMaxW = beatCell.w - 86;
    const barW = Math.max(4, (cnt / maxBeatCount) * barMaxW);
    board.fillPill(makeRect(barX, ry + 0.8, barMaxW, 4.2), 1.5, [230, 224, 212]);
    board.fillPill(makeRect(barX, ry + 0.8, barW, 4.2), 1.5, BEAT_COLORS[b]);
    drawLineFit(board, `${cnt}`, beatCell.x + beatCell.w - 24, ry, 19, {
      size: 5.8,
      minSize: 5.2,
      color: COLORS.navy,
      weight: 1.4,
      align: 'right',
      tag: `beat-cnt-${i}`,
    });
  }
}

function drawWireBand(board: PixelBoard, box: Rect, tally: EditionTally): void {
  drawLineFit(board, 'WORLD WIRE BRIEFS — 23 SOURCED SATURDAY DISPATCHES', box.x, box.y, box.w, {
    size: 7.4,
    minSize: 6.4,
    color: COLORS.navy,
    weight: 1.55,
    track: 0.06,
    tag: 'wire-eyebrow',
  });

  const gridBox = makeRect(box.x, box.y + 13, box.w, box.h - 13);

  // 23 Wire Briefs in cells 0..22 (4x6 grid, 7x4 gaps, NO small beat emblems)
  for (let i = 0; i < WIRE_DECK.length; i++) {
    const item = WIRE_DECK[i];
    const col = i % 4;
    const row = Math.floor(i / 4);
    const card = gridCell(gridBox, col, row, 4, 6, 7, 4);

    board.fillBox(card, COLORS.card);
    board.fillBox(makeRect(card.x, card.y, 2.4, card.h), TIERS[item.tier].bg);
    board.frameBox(card, COLORS.rule, 0.8);

    const padL = 6.0;
    const padR = 4.5;
    const innerW = card.w - padL - padR;

    // Row 1: Region tag + Source attribution (right next to tier pill!) + Tier pill
    const pillW = drawStatusTag(board, item.tier, card.x + card.w - padR, card.y + 2.4, 8.6, 5.4);
    const regW = Math.ceil(measureRun(item.region, 6.0, 0.96, 0.04));
    paintRun(board, item.region, card.x + padL, card.y + 3.6, 6.0, COLORS.crimson, 1.45, 0.96, 0.04, 'left');

    const srcX = card.x + padL + regW + 5;
    const srcW = card.x + card.w - padR - pillW - 5 - srcX;
    drawLineFit(board, `— ${item.src}`, srcX, card.y + 3.5, srcW, {
      size: 6.3,
      minSize: 5.5,
      color: COLORS.srcInk,
      weight: 1.25,
      sx: 0.96,
      minSx: 0.82,
      track: 0.025,
      tag: `${item.id}-src`,
    });

    // Row 2: Crisp bold headline
    drawLineFit(board, item.hed, card.x + padL, card.y + 13.0, innerW, {
      size: 8.3,
      minSize: 7.0,
      color: COLORS.ink,
      weight: 1.45,
      sx: 0.98,
      minSx: 0.86,
      track: 0.03,
      tag: `${item.id}-hed`,
    });

    // Row 3: Crisp factual subline
    drawLineFit(board, item.sub, card.x + padL, card.y + 24.4, innerW, {
      size: 7.4,
      minSize: 6.3,
      color: COLORS.body,
      weight: 1.0,
      sx: 0.97,
      minSx: 0.85,
      track: 0.025,
      tag: `${item.id}-sub`,
    });
  }

  // Cell #24 (row 5, col 3): STATUS BADGE AUDIT (4 tiers computed from data; ZERO "0 UNVERIFIED")
  const auditCell = gridCell(gridBox, 3, 5, 4, 6, 7, 4);
  board.fillBox(auditCell, COLORS.navy);
  board.frameBox(auditCell, COLORS.goldDark, 1.1);

  drawLineFit(
    board,
    `STATUS BADGE AUDIT  •  ${tally.sourced}/${tally.stories} SOURCED`,
    auditCell.x + 6,
    auditCell.y + 3.5,
    auditCell.w - 12,
    {
      size: 6.6,
      minSize: 5.8,
      color: COLORS.goldLight,
      weight: 1.45,
      track: 0.04,
      tag: 'aud-hdr',
    },
  );

  // Stacked 4-tier proportional bar
  const barRect = makeRect(auditCell.x + 6, auditCell.y + 13.5, auditCell.w - 12, 6.5);
  const tierOrder: ReadonlyArray<TierKey> = ['OFFICIAL', 'CONFIRMED', 'REPORTED', 'CLAIM'];
  let bx = barRect.x;
  for (let i = 0; i < tierOrder.length; i++) {
    const tk = tierOrder[i];
    const frac = tally.tiers[tk] / tally.stories;
    const segW = i === tierOrder.length - 1 ? barRect.x + barRect.w - bx : Math.round(barRect.w * frac);
    board.fillBox(makeRect(bx, barRect.y, Math.max(2, segW), barRect.h), TIERS[tk].bg);
    bx += segW;
  }
  board.frameBox(barRect, [180, 194, 214], 0.6);

  // 4-tier programmatic summary (NO "0 UNVERIFIED")
  drawLineFit(board, formatTierSummary(tally), auditCell.x + 6, auditCell.y + 23.8, auditCell.w - 12, {
    size: 7.4,
    minSize: 6.4,
    color: COLORS.white,
    weight: 1.45,
    track: 0.04,
    align: 'center',
    tag: 'aud-sum',
  });
}

function drawUtcTimelineBand(board: PixelBoard, box: Rect): void {
  board.fillBox(box, COLORS.card);
  board.frameBox(box, COLORS.ruleStrong, 1.0);

  // Left label badge
  const lblBox = makeRect(box.x, box.y, 110, box.h);
  board.fillBox(lblBox, COLORS.navy);
  drawLineFit(board, 'UTC TIMELINE', lblBox.x + 6, lblBox.y + 6.5, lblBox.w - 12, {
    size: 8.0,
    minSize: 7.0,
    color: COLORS.goldLight,
    weight: 1.55,
    align: 'center',
    track: 0.05,
    tag: 'utc-t1',
  });
  drawLineFit(board, 'SAT 28 NOV 2026', lblBox.x + 6, lblBox.y + 18.8, lblBox.w - 12, {
    size: 6.8,
    minSize: 6.0,
    color: [216, 226, 240],
    weight: 1.2,
    align: 'center',
    track: 0.04,
    tag: 'utc-t2',
  });

  // Track + 6 chronological nodes
  const trackArea = makeRect(box.x + 114, box.y, box.w - 118, box.h);
  const cols = splitColumns(trackArea, UTC_EVENTS.length, 4);
  const lineY = box.y + 15.2;
  const firstCx = cols[0].x + cols[0].w * 0.5;
  const lastCx = cols[cols.length - 1].x + cols[cols.length - 1].w * 0.5;
  board.fillBox(makeRect(firstCx, lineY - 0.8, lastCx - firstCx, 1.6), COLORS.goldDark);

  for (let i = 0; i < UTC_EVENTS.length; i++) {
    const [utc, label] = UTC_EVENTS[i];
    const c = cols[i];
    const cx = c.x + c.w * 0.5;
    // Time pill above node (clear white gap above circle)
    drawLineFit(board, `${utc} UTC`, c.x + 2, box.y + 2.6, c.w - 4, {
      size: 6.5,
      minSize: 5.8,
      color: COLORS.crimson,
      weight: 1.5,
      align: 'center',
      track: 0.04,
      tag: `utc-h-${i}`,
    });
    // Node circle
    board.fillDisc(cx, lineY, 3.2, COLORS.navy);
    board.fillDisc(cx, lineY, 1.8, COLORS.gold);
    // Event label below node (clear white gap below circle)
    drawLineFit(board, label, c.x + 2, box.y + 21.8, c.w - 4, {
      size: 7.0,
      minSize: 6.0,
      color: COLORS.ink,
      weight: 1.25,
      align: 'center',
      sx: 0.97,
      minSx: 0.84,
      track: 0.025,
      tag: `utc-e-${i}`,
    });
  }
}

function drawFooterBand(board: PixelBoard, box: Rect, tally: EditionTally): void {
  board.fillBox(box, COLORS.navy);
  const leftText = `THE WORLD IN ONE DAY  •  SATURDAY, 28 NOVEMBER 2026  •  ${tally.stories} STORIES / ${tally.regions} REGIONS / ${tally.scenes} SCENES / ${tally.beats} BEATS`;
  const rightText = `${formatTierSummary(tally)}  •  ${tally.sourced}/${tally.stories} SOURCED`;
  drawLineFit(board, leftText, box.x + 8, box.y + 3.8, 590, {
    size: 6.9,
    minSize: 6.0,
    color: [220, 228, 240],
    weight: 1.25,
    track: 0.04,
    tag: 'ft-left',
  });
  drawLineFit(board, rightText, box.x + box.w - 388, box.y + 3.8, 380, {
    size: 6.9,
    minSize: 6.0,
    color: COLORS.goldLight,
    weight: 1.35,
    track: 0.04,
    align: 'right',
    tag: 'ft-right',
  });
}

function paintBroadsheet(board: PixelBoard, tally: EditionTally): void {
  const mx = 16;
  const pageW = board.w - mx * 2; // 992px

  // Exact 1024px vertical 8-band stack (7+69+5+54+5+148+5+107+5+300+5+249+5+34+4+15+7 = 1024)
  drawMastheadBand(board, makeRect(mx, 7, pageW, 69), tally);
  drawNumbersBand(board, makeRect(mx, 81, pageW, 54));
  drawHeroBand(board, makeRect(mx, 140, pageW, 148));
  drawDateCheckAndMapBand(board, makeRect(mx, 293, pageW, 107), tally);
  drawFeaturedBand(board, makeRect(mx, 405, pageW, 300), tally);
  drawWireBand(board, makeRect(mx, 710, pageW, 249), tally);
  drawUtcTimelineBand(board, makeRect(mx, 964, pageW, 34));
  drawFooterBand(board, makeRect(mx, 1002, pageW, 15), tally);
}

function buildAlphabetStripPng(): Buffer {
  const w = 1024;
  const h = 360;
  const board = new PixelBoard(w, h, COLORS.paper);
  board.frameBox(makeRect(8, 8, w - 16, h - 16), COLORS.navy, 1.5);
  board.fillBox(makeRect(16, 16, w - 32, 26), COLORS.navy);
  paintRun(board, 'QUADRATIC BEZIER LATIN GLYPH VERIFICATION STRIP (REV4)', w * 0.5, 22, 13.5, COLORS.goldLight, 1.5, 1.0, 0.06, 'center');

  const lines: ReadonlyArray<readonly [string, number, number, RgbTuple]> = [
    ['ABCDEFGHIJKLMNOPQRSTUVWXYZ', 26, 1.45, COLORS.ink],
    ['abcdefghijklmnopqrstuvwxyz', 26, 1.35, COLORS.ink],
    ['0123456789  $€£%&.,:;!?\'"-—–•+=/()[]<>~*°_', 22, 1.3, COLORS.navyMid],
    ['Arch proof: h m n r &  •  hamster manner runner march horn', 22, 1.4, COLORS.crimson],
    ['Bowls & descenders: u g j p q y  •  judge gulf quip young', 22, 1.35, [18, 106, 62]],
    ['SAUDI SAYS MISSILE DOWNED  •  DWP CONFIRMS CYBERATTACK', 18, 1.5, COLORS.ink],
    ['24M VOTE IN ALGERIA POLLS  •  MSF CONDEMNS GAZA CLINIC STRIKE', 18, 1.5, COLORS.ink],
  ];

  let y = 58;
  for (const [text, sz, wt, col] of lines) {
    paintRun(board, text, 28, y, sz, col, wt, 1.0, 0.065, 'left');
    y += sz + 18;
  }
  return encodePngRgb(board.buf, w, h);
}

// ============================================================================
// 8. DETERMINISTIC ADAPTIVE LOSSLESS PNG-24 WRITER
// ============================================================================

const CRC32_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let bit = 0; bit < 8; bit++) {
    c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : (c >>> 1) >>> 0;
  }
  CRC32_TABLE[n] = c >>> 0;
}

function pngCrc(slice: Uint8Array): number {
  let acc = 0xffffffff;
  for (let i = 0; i < slice.length; i++) {
    acc = CRC32_TABLE[(acc ^ slice[i]) & 0xff] ^ (acc >>> 8);
  }
  return (acc ^ 0xffffffff) >>> 0;
}

function pngChunk(tag: string, body: Uint8Array): Buffer {
  const buf = Buffer.allocUnsafe(12 + body.length);
  buf.writeUInt32BE(body.length, 0);
  buf.write(tag, 4, 4, 'ascii');
  if (body.length > 0) buf.set(body, 8);
  buf.writeUInt32BE(pngCrc(buf.subarray(4, 8 + body.length)), 8 + body.length);
  return buf;
}

function paethByte(a: number, b: number, c: number): number {
  const p = a + b - c;
  const da = Math.abs(p - a);
  const db = Math.abs(p - b);
  const dc = Math.abs(p - c);
  return da <= db && da <= dc ? a : db <= dc ? b : c;
}

function applyRowFilter(rgb: Uint8Array, w: number, h: number, filterId: number): Uint8Array {
  const rowBytes = w * 3;
  const out = new Uint8Array(h * (rowBytes + 1));
  const scratch = filterId === -1 ? Array.from({ length: 5 }, () => new Uint8Array(rowBytes)) : null;

  for (let y = 0; y < h; y++) {
    const src = y * rowBytes;
    const up = (y - 1) * rowBytes;
    const dst = y * (rowBytes + 1);

    if (filterId >= 0) {
      out[dst] = filterId;
      for (let x = 0; x < rowBytes; x++) {
        const raw = rgb[src + x];
        const a = x >= 3 ? rgb[src + x - 3] : 0;
        const b = y > 0 ? rgb[up + x] : 0;
        const c = x >= 3 && y > 0 ? rgb[up + x - 3] : 0;
        const pred = filterId === 0 ? 0 : filterId === 1 ? a : filterId === 2 ? b : filterId === 3 ? (a + b) >> 1 : paethByte(a, b, c);
        out[dst + 1 + x] = (raw - pred) & 0xff;
      }
      continue;
    }

    const trials = scratch!;
    const cost = [0, 0, 0, 0, 0];
    for (let x = 0; x < rowBytes; x++) {
      const raw = rgb[src + x];
      const a = x >= 3 ? rgb[src + x - 3] : 0;
      const b = y > 0 ? rgb[up + x] : 0;
      const c = x >= 3 && y > 0 ? rgb[up + x - 3] : 0;
      const vals = [raw, (raw - a) & 0xff, (raw - b) & 0xff, (raw - ((a + b) >> 1)) & 0xff, (raw - paethByte(a, b, c)) & 0xff];
      for (let f = 0; f < 5; f++) {
        const v = vals[f];
        trials[f][x] = v;
        cost[f] += v < 128 ? v : 256 - v;
      }
    }
    let pick = 0;
    for (let f = 1; f < 5; f++) if (cost[f] < cost[pick]) pick = f;
    out[dst] = pick;
    out.set(trials[pick], dst + 1);
  }
  return out;
}

function encodePngRgb(rgb: Uint8Array, w: number, h: number): Buffer {
  const magic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const plans: ReadonlyArray<readonly [number, number, number]> = [
    [0, 8, zlib.constants.Z_DEFAULT_STRATEGY],
    [1, 9, zlib.constants.Z_DEFAULT_STRATEGY],
    [1, 9, zlib.constants.Z_RLE],
    [2, 9, zlib.constants.Z_DEFAULT_STRATEGY],
    [3, 9, zlib.constants.Z_FILTERED],
    [4, 9, zlib.constants.Z_FILTERED],
    [-1, 9, zlib.constants.Z_DEFAULT_STRATEGY],
    [-1, 8, zlib.constants.Z_FILTERED],
  ];

  const memo = new Map<number, Uint8Array>();
  let best: Buffer | null = null;
  for (const [fid, mem, strat] of plans) {
    let filtered = memo.get(fid);
    if (!filtered) {
      filtered = applyRowFilter(rgb, w, h, fid);
      memo.set(fid, filtered);
    }
    const zbuf = zlib.deflateSync(filtered, { level: 9, memLevel: mem, strategy: strat });
    if (best === null || zbuf.length < best.length) best = zbuf;
  }

  return Buffer.concat([magic, pngChunk('IHDR', ihdr), pngChunk('IDAT', best!), pngChunk('IEND', new Uint8Array(0))]);
}

// ============================================================================
// 9. ENTRYPOINT
// ============================================================================

function execute(): void {
  const outDir = path.resolve(process.env.MAKEFUN_OUTPUT_DIR || '.');
  fs.mkdirSync(outDir, { recursive: true });

  if (process.env.ALPHABET_STRIP === '1') {
    const stripBuf = buildAlphabetStripPng();
    const stripPath = path.join(outDir, 'alphabet-strip.png');
    fs.writeFileSync(stripPath, stripBuf);
    console.log(`ALPHABET_STRIP: ${stripPath} (${stripBuf.length} B, unsupported=${AUDIT.unsupported})`);
    return;
  }

  const tally = computeEditionTally();
  const board = new PixelBoard(1024, 1024, COLORS.paper);
  paintBroadsheet(board, tally);

  const png = encodePngRgb(board.buf, board.w, board.h);
  const outPath = path.join(outDir, 'entry.png');
  fs.writeFileSync(outPath, png);

  const regSummary = REGION_ORDER.map((r) => `${r}=${tally.byRegion[r]}`).join(' ');
  const beatSummary = BEAT_ORDER.map((b) => `${b}=${tally.byBeat[b]}`).join(' ');

  console.log(
    `COUNTS: stories=${tally.stories} regions=${tally.regions} scenes=${tally.scenes} sourced=${tally.sourced} official=${tally.tiers.OFFICIAL} confirmed=${tally.tiers.CONFIRMED} reported=${tally.tiers.REPORTED} claim=${tally.tiers.CLAIM} clipped=${AUDIT.clipped} unsupported=${AUDIT.unsupported}`,
  );
  console.log(`MATRIX: beats=${tally.beats} maxBeat=${tally.maxBeatPct.toFixed(1)}% bytes=${png.length}`);
  console.log(`REGIONS: ${regSummary}`);
  console.log(`BEATS: ${beatSummary}`);
  if (AUDIT.clipNotes.length > 0) {
    console.log(`CLIPS:\n${AUDIT.clipNotes.join('\n')}`);
  }
}

execute();
