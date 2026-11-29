import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// ============================================================================
// THE WORLD IN ONE DAY — Saturday, 28 November 2026 (REV5)
// Standalone Node 22+ (stdlib-only) deterministic 1024x1024 archival broadsheet
// 40 Saturday stories • 12 regions • 15 vector scenes (3 hero + 12 featured)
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
// 1. ARCHIVAL PALETTE, TIERS, REGIONS & BEATS
// ============================================================================

const COLORS = {
  paper: [246, 242, 232] as RgbTuple,
  card: [255, 253, 249] as RgbTuple,
  cardTint: [250, 246, 238] as RgbTuple,
  whyBg: [252, 244, 218] as RgbTuple,
  whyInk: [78, 52, 8] as RgbTuple,
  ink: [11, 16, 28] as RgbTuple,
  body: [42, 52, 70] as RgbTuple,
  muted: [88, 98, 116] as RgbTuple,
  srcInk: [24, 56, 108] as RgbTuple,
  navy: [16, 30, 54] as RgbTuple,
  navyMid: [28, 49, 82] as RgbTuple,
  gold: [220, 174, 48] as RgbTuple,
  goldLight: [250, 236, 188] as RgbTuple,
  goldDark: [148, 104, 16] as RgbTuple,
  crimson: [176, 28, 38] as RgbTuple,
  crimsonSoft: [252, 238, 238] as RgbTuple,
  rule: [204, 196, 180] as RgbTuple,
  ruleStrong: [130, 122, 108] as RgbTuple,
  white: [255, 255, 255] as RgbTuple,
  ocean: [214, 230, 242] as RgbTuple,
  land: [192, 206, 184] as RgbTuple,
  landStroke: [132, 146, 126] as RgbTuple,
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

const TIER_ORDER: ReadonlyArray<TierKey> = ['OFFICIAL', 'CONFIRMED', 'REPORTED', 'CLAIM'];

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
  forceTwoLines?: boolean;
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
  const force2 = st.forceTwoLines ?? false;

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
        rows = !force2 && singleW <= box.w + 0.4 ? [str] : breakTwoLinesBalanced(str, sz, curSx, track);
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
    minSize: opts.minSize ?? Math.max(5.5, opts.size - 1.6),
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
// 4. REV5 EDITORIAL DECK — 40 SATURDAY 28 NOV 2026 STORIES (FRESH FROM SPEC)
//    3 Heroes + 12 Featured (4x3 airy grid, huge 300px font) + 25 Wires (5x5)
// ============================================================================

type HeroArtId = 'drones_hero' | 'kunar_hero' | 'taiwan_hero';

type SmallArtId =
  | 'macys_sm'
  | 'myanmar_sm'
  | 'victoria_sm'
  | 'riyadh_sm'
  | 'nhs_sm'
  | 'itlos_sm'
  | 'laquake_sm'
  | 'blacksea_sm'
  | 'thaimine_sm'
  | 'somalia_sm'
  | 'algeria_sm'
  | 'bitcoin_sm';

interface HeroCard {
  readonly id: string;
  readonly region: RegionKey;
  readonly beat: BeatKey;
  readonly tier: TierKey;
  readonly art: HeroArtId;
  readonly hed: string;
  readonly dek: string;
  readonly why: string;
  readonly src: string;
  readonly also: string;
}

interface FeaturedCard {
  readonly id: string;
  readonly region: RegionKey;
  readonly beat: BeatKey;
  readonly tier: TierKey;
  readonly art: SmallArtId;
  readonly hed: string;
  readonly sub: string;
  readonly src: string;
}

interface WireCard {
  readonly id: string;
  readonly region: RegionKey;
  readonly beat: BeatKey;
  readonly tier: TierKey;
  readonly hed: string;
  readonly sub: string;
  readonly src: string;
}

const HERO_DECK: ReadonlyArray<HeroCard> = [
  {
    id: 'H1',
    region: 'E. EUR',
    beat: 'Conflict',
    tier: 'CLAIM',
    art: 'drones_hero',
    hed: 'RUSSIA CLAIMS 1,246 DRONES DOWNED',
    dek: '123 near Moscow; Moscow calls it a record. Strikes also hit Ukraine',
    why: 'Record drone wave signals a new scale of air war',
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
    dek: 'Officials say mining explosives depot erupted beside school in Asadabad; 110 hurt, mostly kids',
    why: 'Deadliest school blast in the region this year',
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
    why: "Vote tests the island's course before 2028",
    src: 'PBS • DW',
    also: 'Also cited: Focus Taiwan • Taipei Times (Sat 28 Nov)',
  },
];

// 12 Featured Cards (4x3 airy grid) — S5 replaced with pure Sat 28 Nov Health story;
// S8 (DWP) & S11 (Pakistan astronaut) moved intact to Wire W24 & W25 so all 12 regions
// retain scene coverage and every Featured card gets 240.5px width for 300px comfort.
const FEATURE_DECK: ReadonlyArray<FeaturedCard> = [
  {
    id: 'S1',
    region: 'N. AMER',
    beat: 'Culture',
    tier: 'CONFIRMED',
    art: 'macys_sm',
    hed: "MACY'S 100TH PARADE",
    sub: 'First storm delay; NYC 2.5-mi route rolls Sat',
    src: 'AP • CBS',
  },
  {
    id: 'S2',
    region: 'SE ASIA',
    beat: 'Conflict',
    tier: 'REPORTED',
    art: 'myanmar_sm',
    hed: 'MYANMAR WEDDING STRIKE',
    sub: 'Airstrike kills ~20 at Moe Bye; 40+ hurt',
    src: 'The Guardian',
  },
  {
    id: 'S3',
    region: 'OCEANIA',
    beat: 'Politics',
    tier: 'CONFIRMED',
    art: 'victoria_sm',
    hed: 'LIBERALS WIN VICTORIA',
    sub: 'End 12-yr Labor rule; Wilson wins — why: 1st shift in a decade',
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
    region: 'W. EUR',
    beat: 'Health',
    tier: 'REPORTED',
    art: 'nhs_sm',
    hed: 'UK PATIENTS SHUN CARE',
    sub: 'Refuse NHS care over shared therapy notes',
    src: 'The Guardian',
  },
  {
    id: 'S6',
    region: 'LATAM',
    beat: 'Diplomacy',
    tier: 'OFFICIAL',
    art: 'itlos_sm',
    hed: 'UN COURT DENIES OIL HALT',
    sub: '18-3 rejects Falklands oil halt — why: clears way to drill',
    src: 'ITLOS',
  },
  {
    id: 'S7',
    region: 'N. AMER',
    beat: 'Disaster',
    tier: 'OFFICIAL',
    art: 'laquake_sm',
    hed: 'M5.0 QUAKE HITS L.A.',
    sub: 'Manhattan Beach 17:30 UTC; LAX check',
    src: 'USGS',
  },
  {
    id: 'S9',
    region: 'E. EUR',
    beat: 'Trade',
    tier: 'CONFIRMED',
    art: 'blacksea_sm',
    hed: 'KYIV BLACK SEA TRUCE BID',
    sub: 'FM Sybiha grain-ship truce — why: corridor feeds millions',
    src: 'Al Jazeera • RFE/RL',
  },
  {
    id: 'S10',
    region: 'SE ASIA',
    beat: 'Climate',
    tier: 'CONFIRMED',
    art: 'thaimine_sm',
    hed: 'THAI MINING CHEMICAL BAN',
    sub: 'Curbs Myanmar arsenic Sat — why: poison crossed border',
    src: 'Bangkok Post • Nation Thailand',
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
    hed: '24M VOTE IN ALGERIA',
    sub: '1,541 communes; 8pm ext. — why: biggest local vote in 10 yrs',
    src: 'Africanews • APS',
  },
  {
    id: 'S14',
    region: 'GLOBAL',
    beat: 'Economy',
    tier: 'CONFIRMED',
    art: 'bitcoin_sm',
    hed: 'BITCOIN SLIPS UNDER $60K',
    sub: 'Trades ~$59.5K Sat amid liquidations',
    src: 'Eurasia Biz • Opening Bell',
  },
];

// 25 Wire Briefs (clean 5x5 grid) — W2 & W5 downgraded to REPORTED; W6 verified AP • AFP;
// W24 (ex-S8 UK DWP) & W25 (ex-S11 Pakistan PM astronaut call) preserve all 40 stories.
const WIRE_DECK: ReadonlyArray<WireCard> = [
  {
    id: 'W1',
    region: 'N. AMER',
    beat: 'Culture',
    tier: 'CONFIRMED',
    hed: 'Canada beats Panama 4-0; books World Cup',
    sub: 'Viens scores 2; clinches LA28 Olympics',
    src: 'Concacaf • AP',
  },
  {
    id: 'W2',
    region: 'W. EUR',
    beat: 'Economy',
    tier: 'REPORTED',
    hed: 'Saab wins €450M Ukraine radar contract',
    sub: 'Giraffe 1X 3D radars due 2027',
    src: 'Saab',
  },
  {
    id: 'W3',
    region: 'E. ASIA',
    beat: 'Tech',
    tier: 'CONFIRMED',
    hed: 'S. Korea breaks ground on 2.4GW AI hub',
    sub: 'Pres. Lee launches Donghae data site',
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
    tier: 'REPORTED',
    hed: 'Thousands march in Paris against femicide',
    sub: 'Twin routes demand violence law',
    src: 'AFP',
  },
  {
    id: 'W6',
    region: 'W. EUR',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    hed: '1,200+ migrants reach Crete & Gavdos; 2 dead',
    sub: 'Surge from Libya; Frontex rescues',
    src: 'AP • AFP',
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
    sub: 'Offers rival 1st term in unity bid',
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
    sub: 'Prabowo opens Jakarta cardiac tower',
    src: 'Kompas • Antara',
  },
  {
    id: 'W13',
    region: 'SE ASIA',
    beat: 'Climate',
    tier: 'CONFIRMED',
    hed: 'KL flash floods; Thai alert for 14 provinces',
    sub: 'Klang deluge; 3m Gulf waves',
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
    sub: "Calls BJP plan 'murder of democracy'",
    src: 'The Hindu • Indian Express',
  },
  {
    id: 'W16',
    region: 'S.S. AFR',
    beat: 'Culture',
    tier: 'OFFICIAL',
    hed: 'South Africa holds Mlambo-Ngcuka funeral',
    sub: 'Ramaphosa eulogy in Eastern Cape',
    src: 'The Presidency SA',
  },
  {
    id: 'W17',
    region: 'N. AFR',
    beat: 'Diplomacy',
    tier: 'CLAIM',
    hed: 'Sudan army chief accuses 4 neighbors on RSF',
    sub: 'Ethiopia, Chad, Libya, S. Sudan',
    src: 'Sudan Tribune',
  },
  {
    id: 'W18',
    region: 'LATAM',
    beat: 'Culture',
    tier: 'CONFIRMED',
    hed: 'Palmeiras beats Estudiantes 1-0 for Copa',
    sub: "Sosa 52' winner in Montevideo; 4th",
    src: 'CONMEBOL • FIFA',
  },
  {
    id: 'W19',
    region: 'LATAM',
    beat: 'Diplomacy',
    tier: 'CONFIRMED',
    hed: 'UN rapporteur Albanese leaves Costa Rica',
    sub: 'After 50h entry bar; flies to Mexico',
    src: 'AP • Al-Monitor',
  },
  {
    id: 'W20',
    region: 'OCEANIA',
    beat: 'Climate',
    tier: 'CONFIRMED',
    hed: 'Flinders Island bushfire burns 15,000+ ha',
    sub: '10% of isle hit; 60 km/h winds',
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
    sub: 'Both reject baselines; Q1 freeze',
    src: 'Reuters',
  },
  {
    id: 'W23',
    region: 'GLOBAL',
    beat: 'Tech',
    tier: 'REPORTED',
    hed: 'Experts warn AI labs hold crypto breakthroughs',
    sub: 'Aaronson warns on encryption',
    src: 'The Guardian',
  },
  {
    id: 'W24',
    region: 'W. EUR',
    beat: 'Tech',
    tier: 'OFFICIAL',
    hed: 'UK DWP confirms cyberattack on portals',
    sub: 'Work & Pensions shut; pay intact',
    src: 'UK DWP',
  },
  {
    id: 'W25',
    region: 'S. ASIA',
    beat: 'Tech',
    tier: 'CONFIRMED',
    hed: 'Pakistan PM calls astronaut on China station',
    sub: 'Live link to Zeeshan Ali on Tiangong',
    src: 'AP • PID Pakistan',
  },
];

interface NumberTile {
  readonly big: string;
  readonly line1: string;
  readonly line2: string;
  readonly accent: RgbTuple;
}

const NUMBERS_STRIP: ReadonlyArray<NumberTile> = [
  { big: '1,246', line1: 'DRONES CLAIMED', line2: 'Russia claim (H1)', accent: COLORS.crimson },
  { big: '33 PLA', line1: 'AIRCRAFT NEAR TAIWAN', line2: 'Taiwan vote day (H3)', accent: COLORS.navy },
  { big: '$59.5K', line1: 'BITCOIN SAT TRADE', line2: 'Slips under $60K (S14)', accent: [166, 114, 16] },
  { big: '24M', line1: 'ALGERIA VOTERS', line2: 'Local elections (S13)', accent: [18, 106, 62] },
  { big: '1,541', line1: 'ALGERIA COMMUNES', line2: 'Polls extended 8pm (S13)', accent: [22, 62, 122] },
  { big: '15,000+ HA', line1: 'FLINDERS BUSHFIRE', line2: '10% of isle hit (W20)', accent: [185, 68, 22] },
];

const PRE28_EXCLUSIONS: ReadonlyArray<string> = [
  'PRE-28 NOV OUT: Kuwait 2 Italians (26) • Gaza 10 dead (26) • EU budget (26)',
  "US storm & Macy's delay (25-26) • Argentina bank ban (26) • Germany €556B (27)",
  'Pacific Archer (26-27) • Kenya Mackenzie cult verdict (27 Nov)',
];

const SUN29_EXCLUSION =
  'SUN 29 NOV — NOT IN: SpaceX USSF-380 (04:39 UTC) • Spain general election • Davis Cup final';

const BADGE_LEGEND_LINES: ReadonlyArray<string> = [
  'OFFICIAL: govt/court/agency  •  CONFIRMED: 2+ indep. sources',
  'REPORTED: single source/witness  •  CLAIM: 1-side unconfirmed',
];

const UTC_TIMELINE: ReadonlyArray<readonly [string, string]> = [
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
  const all = [...HERO_DECK, ...FEATURE_DECK, ...WIRE_DECK];
  const tiers: Record<TierKey, number> = { OFFICIAL: 0, CONFIRMED: 0, REPORTED: 0, CLAIM: 0 };
  const byRegion = Object.fromEntries(REGION_ORDER.map((r) => [r, 0])) as Record<RegionKey, number>;
  const byBeat = Object.fromEntries(BEAT_ORDER.map((b) => [b, 0])) as Record<BeatKey, number>;
  let sourced = 0;

  for (const item of all) {
    tiers[item.tier]++;
    byRegion[item.region]++;
    byBeat[item.beat]++;
    if (item.src.trim().length > 0) sourced++;
  }

  const regions = REGION_ORDER.filter((r) => byRegion[r] > 0).length;
  const beats = BEAT_ORDER.filter((b) => byBeat[b] > 0).length;
  const maxBeatCount = Math.max(...BEAT_ORDER.map((b) => byBeat[b]));
  const maxBeatPct = all.length > 0 ? (maxBeatCount / all.length) * 100 : 0;

  return {
    stories: all.length,
    regions,
    scenes: HERO_DECK.length + FEATURE_DECK.length,
    beats,
    sourced,
    maxBeatPct,
    tiers,
    byRegion,
    byBeat,
  };
}

function formatTierShortLine(t: EditionTally): string {
  return TIER_ORDER.map((k) => `${t.tiers[k]} ${TIERS[k].short}`).join(' • ');
}

// ============================================================================
// 5. NORMALIZED SCENE ARTWORK ENGINE (3 HEROES + 12 ILLUSTRATED SCENES)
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

function drawStatusTag(board: PixelBoard, tier: TierKey, rightX: number, y: number, h = 9.2, sz = 5.6): number {
  const st = TIERS[tier];
  const pw = Math.ceil(measureRun(st.tag, sz, 0.94, 0.04) + 6.8);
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
        size: 17.5,
        minSize: 15.0,
        color: COLORS.white,
        weight: 1.9,
        align: 'center',
        tag: 'h1-p1',
      });
      drawLineFit(board, 'DRONES CLAIM', plaque.x + 4, plaque.y + 25.0, plaque.w - 8, {
        size: 8.8,
        minSize: 7.6,
        color: [254, 240, 138],
        weight: 1.5,
        align: 'center',
        tag: 'h1-p2',
      });
      drawLineFit(board, 'MOSCOW [CLAIM]', plaque.x + 4, plaque.y + 37.2, plaque.w - 8, {
        size: 7.4,
        minSize: 6.6,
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
      drawLineFit(board, '10 DEAD', plaque.x + 4, plaque.y + 4.5, plaque.w - 8, {
        size: 16.4,
        minSize: 14.0,
        color: COLORS.white,
        weight: 1.9,
        align: 'center',
        tag: 'h2-p1',
      });
      drawLineFit(board, '110 INJURED', plaque.x + 4, plaque.y + 25.0, plaque.w - 8, {
        size: 9.4,
        minSize: 8.2,
        color: [254, 240, 138],
        weight: 1.5,
        align: 'center',
        tag: 'h2-p2',
      });
      drawLineFit(board, 'KUNAR • SCHOOL', plaque.x + 4, plaque.y + 37.2, plaque.w - 8, {
        size: 7.4,
        minSize: 6.6,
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
      drawLineFit(board, '22 RACES', plaque.x + 4, plaque.y + 4.5, plaque.w - 8, {
        size: 15.6,
        minSize: 13.5,
        color: COLORS.white,
        weight: 1.9,
        align: 'center',
        tag: 'h3-p1',
      });
      drawLineFit(board, 'NUCLEAR YES', plaque.x + 4, plaque.y + 25.0, plaque.w - 8, {
        size: 9.2,
        minSize: 8.0,
        color: [134, 239, 172],
        weight: 1.5,
        align: 'center',
        tag: 'h3-p2',
      });
      drawLineFit(board, '33 PLA AIRCRAFT', plaque.x + 4, plaque.y + 37.2, plaque.w - 8, {
        size: 7.6,
        minSize: 6.8,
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
      case 'nhs_sm': {
        // Brand-new rev5 Health illustration: NHS blue backdrop, white clinical chart
        // with medical cross + amber/red unlocked privacy warning badge
        board.fillGradBox(rect, [0, 72, 146], [14, 114, 184]);
        board.fillPill(f.box(0.11, 0.14, 0.52, 0.74), 2.2, COLORS.white);
        board.fillBox(f.box(0.24, 0.08, 0.26, 0.11), [186, 214, 242]);
        // Clinical blue cross on chart
        board.fillBox(f.box(0.33, 0.26, 0.08, 0.26), [0, 94, 184]);
        board.fillBox(f.box(0.24, 0.35, 0.26, 0.08), [0, 94, 184]);
        // Text lines on patient note
        board.fillBox(f.box(0.19, 0.61, 0.36, 0.05), [148, 163, 184]);
        board.fillBox(f.box(0.19, 0.72, 0.28, 0.05), [148, 163, 184]);
        // Open red privacy-alert lock on right
        board.fillDisc(f.ux(0.75), f.vy(0.62), 9.6 * s, [185, 28, 28]);
        board.strokeRing(f.ux(0.75), f.vy(0.45), 4.2 * s, [254, 226, 226], 1.5);
        board.fillPill(f.box(0.63, 0.52, 0.24, 0.22), 1.8, [254, 240, 138]);
        board.fillDisc(f.ux(0.75), f.vy(0.63), 1.8 * s, [127, 29, 29]);
        break;
      }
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
        board.fillDisc(f.ux(0.32), f.vy(0.36), 8.4 * s, [245, 158, 11]);
        paintRun(board, 'B', f.ux(0.32), f.vy(0.36) - 4.4 * s, 8.8 * s, COLORS.white, 1.85, 0.96, 0.02, 'center');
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
// 6. WORLD MAP GEOMETRY & 12 REGION PINS
// ============================================================================

const WORLD_LANDMASSES: ReadonlyArray<ReadonlyArray<Vec2>> = [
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
  [
    [0.3, 0.06],
    [0.37, 0.06],
    [0.38, 0.15],
    [0.32, 0.18],
  ],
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
  [
    [0.76, 0.53],
    [0.82, 0.54],
    [0.86, 0.61],
    [0.78, 0.62],
    [0.74, 0.58],
  ],
  [
    [0.79, 0.69],
    [0.89, 0.68],
    [0.92, 0.77],
    [0.89, 0.86],
    [0.81, 0.84],
    [0.78, 0.76],
  ],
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
// 7. FRESH REV5 8-BAND ARCHIVAL BROADSHEET LAYOUT (1024x1024, 16px MARGINS)
// ============================================================================

function drawSectionEyebrow(board: PixelBoard, leftText: string, rightText: string, x: number, y: number, w: number): void {
  board.fillBox(makeRect(x, y + 0.5, 3, 7.5), COLORS.gold);
  const lw = paintRun(board, leftText, x + 6, y + 0.5, 7.4, COLORS.navy, 1.55, 0.96, 0.06, 'left');
  if (rightText.length > 0) {
    const rw = paintRun(board, rightText, x + w, y + 0.8, 6.8, COLORS.muted, 1.2, 0.95, 0.04, 'right');
    const ruleStart = x + 6 + lw + 8;
    const ruleEnd = x + w - rw - 8;
    if (ruleEnd > ruleStart + 8) {
      board.fillBox(makeRect(ruleStart, y + 4.2, ruleEnd - ruleStart, 1), COLORS.rule);
    }
  } else {
    const ruleStart = x + 6 + lw + 8;
    if (x + w > ruleStart + 8) {
      board.fillBox(makeRect(ruleStart, y + 4.2, x + w - ruleStart, 1), COLORS.rule);
    }
  }
}

function drawBand1Masthead(board: PixelBoard, box: Rect, tally: EditionTally): void {
  const topBar = makeRect(box.x, box.y, box.w, 23);
  const goldBanner = makeRect(box.x, box.y + 24, box.w, box.h - 24);

  board.fillGradBox(topBar, COLORS.navy, COLORS.navyMid);
  drawLineFit(board, 'THE WORLD IN ONE DAY', topBar.x + 10, topBar.y + 4.5, 340, {
    size: 13.8,
    minSize: 12.0,
    color: COLORS.white,
    weight: 1.75,
    sx: 1.0,
    track: 0.09,
    tag: 'mast-title',
  });

  // Zero Pre-13 Nov date-gate pill centered in top bar
  const pillRect = makeRect(topBar.x + topBar.w * 0.43, topBar.y + 4, 134, 15);
  board.fillPill(pillRect, 3, [26, 46, 78]);
  board.strokePill(pillRect, 3, COLORS.gold, 1.1);
  drawLineFit(board, 'ZERO PRE-13 NOV', pillRect.x + 4, pillRect.y + 3.6, pillRect.w - 8, {
    size: 7.8,
    minSize: 7.0,
    color: COLORS.goldLight,
    weight: 1.55,
    align: 'center',
    track: 0.07,
    tag: 'mast-gate',
  });

  // Right: programmatic 4-tier summary (never hardcoded, never "0 UNV")
  drawLineFit(board, formatTierShortLine(tally), topBar.x + topBar.w - 300, topBar.y + 6.5, 290, {
    size: 8.6,
    minSize: 7.5,
    color: COLORS.goldLight,
    weight: 1.45,
    align: 'right',
    track: 0.05,
    tag: 'mast-tiers',
  });

  // Dominant archival gold date ribbon (legible even at 300px)
  board.fillGradBox(goldBanner, [232, 188, 62], [208, 158, 36]);
  board.frameBox(goldBanner, COLORS.navy, 1.4);
  board.fillBox(makeRect(goldBanner.x + 4, goldBanner.y + 3, goldBanner.w - 8, 1), [250, 232, 166], 0.7);
  drawLineFit(board, 'SATURDAY, 28 NOVEMBER 2026', goldBanner.x + 12, goldBanner.y + 5.2, goldBanner.w - 24, {
    size: 25.2,
    minSize: 22.0,
    color: COLORS.ink,
    weight: 1.85,
    sx: 1.0,
    minSx: 0.96,
    track: 0.09,
    align: 'center',
    tag: 'mast-date',
  });
}

function drawBand2Numbers(board: PixelBoard, box: Rect): void {
  drawSectionEyebrow(board, 'THE DAY IN NUMBERS — SATURDAY 28 NOV ONLY', '6 KEY SATURDAY FIGURES', box.x, box.y, box.w);
  const stripRect = makeRect(box.x, box.y + 10, box.w, box.h - 10);
  const cols = splitColumns(stripRect, NUMBERS_STRIP.length, 8);

  for (let i = 0; i < NUMBERS_STRIP.length; i++) {
    const t = NUMBERS_STRIP[i];
    const r = cols[i];
    board.fillBox(r, COLORS.card);
    board.frameBox(r, COLORS.rule, 1);
    board.fillBox(makeRect(r.x, r.y, 3.2, r.h), t.accent);

    drawLineFit(board, t.big, r.x + 7, r.y + 2.4, r.w - 11, {
      size: 13.0,
      minSize: 10.8,
      color: t.accent,
      weight: 1.8,
      sx: 0.98,
      track: 0.05,
      align: 'center',
      tag: `num-big-${i}`,
    });
    drawLineFit(board, t.line1, r.x + 6, r.y + 20.6, r.w - 9, {
      size: 6.9,
      minSize: 5.9,
      color: COLORS.ink,
      weight: 1.45,
      sx: 0.96,
      track: 0.04,
      align: 'center',
      tag: `num-l1-${i}`,
    });
    drawLineFit(board, t.line2, r.x + 6, r.y + 29.8, r.w - 9, {
      size: 6.1,
      minSize: 5.5,
      color: COLORS.muted,
      weight: 1.15,
      sx: 0.95,
      track: 0.03,
      align: 'center',
      tag: `num-l2-${i}`,
    });
  }
}

function drawBand3Heroes(board: PixelBoard, box: Rect): void {
  const cols = splitColumns(box, HERO_DECK.length, 10);
  for (let i = 0; i < HERO_DECK.length; i++) {
    const h = HERO_DECK[i];
    const card = cols[i];
    board.fillBox(card, COLORS.card);
    board.frameBox(card, COLORS.ruleStrong, 1.1);
    board.fillBox(makeRect(card.x, card.y, card.w, 2.8), BEAT_COLORS[h.beat]);

    // Row 1: Region • Beat | Primary Source | Tier pill
    const pillW = drawStatusTag(board, h.tier, card.x + card.w - 6, card.y + 4.4, 9.6, 5.7);
    const metaW = card.w - pillW - 16;
    drawLineFit(board, `${h.region} • ${h.beat.toUpperCase()}  —  ${h.src}`, card.x + 6, card.y + 5.6, metaW, {
      size: 6.8,
      minSize: 6.0,
      color: COLORS.srcInk,
      weight: 1.4,
      sx: 0.96,
      track: 0.04,
      tag: `hero-meta-${h.id}`,
    });

    // Panoramic scene art
    const artRect = makeRect(card.x + 6, card.y + 15.8, card.w - 12, 57);
    drawHeroArt(board, h.art, artRect);

    // Bold uncondensed 2-line ALL CAPS headline with clean inter-line air gap
    const hedRect = makeRect(card.x + 6, card.y + 76.2, card.w - 12, 42.5);
    drawTextBox(board, h.hed, hedRect, {
      maxSize: 17.8,
      minSize: 15.0,
      maxLines: 2,
      leading: 1.32,
      color: COLORS.ink,
      weight: 1.56,
      sx: 1.0,
      minSx: 0.94,
      track: 0.08,
      vAlign: 'middle',
      balanceTwoLines: true,
      forceTwoLines: true,
      tag: `hero-hed-${h.id}`,
    });

    // Dek (2 compact lines, cleanly below headline)
    const dekRect = makeRect(card.x + 6, card.y + 122.2, card.w - 12, 18.5);
    drawTextBox(board, h.dek, dekRect, {
      maxSize: 7.5,
      minSize: 6.3,
      maxLines: 2,
      leading: 1.22,
      color: COLORS.body,
      weight: 1.12,
      sx: 0.96,
      minSx: 0.86,
      track: 0.03,
      tag: `hero-dek-${h.id}`,
    });

    // Dedicated "WHY IT MATTERS" highlight bar
    const whyBar = makeRect(card.x + 6, card.y + 142.2, card.w - 12, 12.2);
    board.fillBox(whyBar, COLORS.whyBg);
    board.fillBox(makeRect(whyBar.x, whyBar.y, 2.5, whyBar.h), COLORS.goldDark);
    drawLineFit(board, `WHY: ${h.why}`, whyBar.x + 5.5, whyBar.y + 2.5, whyBar.w - 8, {
      size: 7.0,
      minSize: 6.0,
      color: COLORS.whyInk,
      weight: 1.4,
      sx: 0.96,
      minSx: 0.86,
      track: 0.03,
      tag: `hero-why-${h.id}`,
    });

    // Corroborating outlets line
    drawLineFit(board, h.also, card.x + 6, card.y + 156.5, card.w - 12, {
      size: 6.1,
      minSize: 5.4,
      color: COLORS.muted,
      weight: 1.1,
      sx: 0.95,
      track: 0.03,
      tag: `hero-also-${h.id}`,
    });
  }
}

function drawBand4DateCheckAndMap(board: PixelBoard, box: Rect, tally: EditionTally): void {
  const leftW = 472;
  const gap = 10;
  const dcBox = makeRect(box.x, box.y, leftW, box.h);
  const mapBox = makeRect(box.x + leftW + gap, box.y, box.w - leftW - gap, box.h);

  // --- LEFT: DATE CHECK + 11 EXCLUSIONS + 4-TIER BADGE LEGEND ---
  board.fillBox(dcBox, COLORS.cardTint);
  board.frameBox(dcBox, COLORS.ruleStrong, 1);
  board.fillBox(makeRect(dcBox.x, dcBox.y, 3.5, dcBox.h), COLORS.navy);

  drawLineFit(board, 'DATE CHECK — SATURDAY 28 NOV 2026 ONLY', dcBox.x + 8, dcBox.y + 4, 290, {
    size: 7.6,
    minSize: 6.8,
    color: COLORS.navy,
    weight: 1.65,
    track: 0.05,
    tag: 'dc-head',
  });
  const exclPill = makeRect(dcBox.x + dcBox.w - 140, dcBox.y + 3, 134, 10.5);
  board.fillPill(exclPill, 2.2, COLORS.navy);
  drawLineFit(board, '11 NON-SATURDAY EXCLUDED', exclPill.x + 4, exclPill.y + 2.2, exclPill.w - 8, {
    size: 6.1,
    minSize: 5.5,
    color: COLORS.goldLight,
    weight: 1.4,
    align: 'center',
    track: 0.04,
    tag: 'dc-excl-pill',
  });

  for (let i = 0; i < PRE28_EXCLUSIONS.length; i++) {
    drawLineFit(board, PRE28_EXCLUSIONS[i], dcBox.x + 8, dcBox.y + 15.8 + i * 9.5, dcBox.w - 14, {
      size: 6.4,
      minSize: 5.6,
      color: COLORS.body,
      weight: 1.15,
      sx: 0.95,
      minSx: 0.84,
      track: 0.025,
      tag: `dc-pre-${i}`,
    });
  }

  // Sun 29 Nov exclusion highlight strip
  const sunStrip = makeRect(dcBox.x + 7, dcBox.y + 44.5, dcBox.w - 13, 11.2);
  board.fillBox(sunStrip, COLORS.crimsonSoft);
  board.fillBox(makeRect(sunStrip.x, sunStrip.y, 2.2, sunStrip.h), COLORS.crimson);
  drawLineFit(board, SUN29_EXCLUSION, sunStrip.x + 5, sunStrip.y + 2.2, sunStrip.w - 8, {
    size: 6.4,
    minSize: 5.6,
    color: COLORS.crimson,
    weight: 1.38,
    sx: 0.95,
    minSx: 0.84,
    track: 0.025,
    tag: 'dc-sun29',
  });

  // Divider + 4-Tier Badge Legend
  board.fillBox(makeRect(dcBox.x + 8, dcBox.y + 58.2, dcBox.w - 16, 1), COLORS.rule);
  paintRun(board, 'BADGE LEGEND:', dcBox.x + 8, dcBox.y + 62.2, 6.5, COLORS.navy, 1.55, 0.96, 0.05);

  let px = dcBox.x + 92;
  for (const tk of TIER_ORDER) {
    const st = TIERS[tk];
    const pw = Math.ceil(measureRun(st.tag, 5.8, 0.94, 0.04) + 8);
    const pr = makeRect(px, dcBox.y + 60.8, pw, 9.5);
    board.fillPill(pr, 2.2, st.bg);
    paintRun(board, st.tag, pr.x + pw * 0.5, pr.y + 1.8, 5.8, st.fg, 1.35, 0.94, 0.04, 'center');
    px += pw + 6;
  }

  for (let i = 0; i < BADGE_LEGEND_LINES.length; i++) {
    drawLineFit(board, BADGE_LEGEND_LINES[i], dcBox.x + 8, dcBox.y + 73.5 + i * 11.0, dcBox.w - 14, {
      size: 6.9,
      minSize: 6.0,
      color: COLORS.ink,
      weight: 1.25,
      sx: 0.96,
      minSx: 0.86,
      track: 0.03,
      tag: `dc-leg-${i}`,
    });
  }

  // --- RIGHT: WORLD MAP + 12 NUMBERED PINS + 12 REGION PILLS ---
  board.fillBox(mapBox, COLORS.card);
  board.frameBox(mapBox, COLORS.ruleStrong, 1);

  const mapView = makeRect(mapBox.x + 5, mapBox.y + 5, 276, mapBox.h - 10);
  board.fillGradBox(mapView, [218, 234, 246], [198, 220, 238]);
  board.withClip(mapView, () => {
    // Subtle graticule lines
    for (const v of [0.25, 0.5, 0.75]) {
      board.fillBox(makeRect(mapView.x, mapView.y + mapView.h * v, mapView.w, 0.6), [176, 202, 224], 0.55);
    }
    for (const u of [0.2, 0.4, 0.6, 0.8]) {
      board.fillBox(makeRect(mapView.x + mapView.w * u, mapView.y, 0.6, mapView.h), [176, 202, 224], 0.55);
    }
    const f = new ArtFrame(board, mapView);
    for (const poly of WORLD_LANDMASSES) {
      f.poly(poly, COLORS.land);
      f.chain(poly, COLORS.landStroke, 0.8, 0.9, true);
    }
    for (const rk of REGION_ORDER) {
      const [num, u, v] = REGION_PINS[rk];
      const cx = f.ux(u);
      const cy = f.vy(v);
      board.fillDisc(cx, cy, 5.4, COLORS.navy);
      board.strokeRing(cx, cy, 5.4, COLORS.gold, 0.9);
      paintRun(board, String(num), cx, cy - 2.9, 5.6, COLORS.white, 1.55, 0.92, 0.02, 'center');
    }
  });
  board.frameBox(mapView, COLORS.rule, 1);

  // 12 Region Pills beside the map (2 columns x 6 rows)
  const pillArea = makeRect(mapView.x + mapView.w + 7, mapBox.y + 4, mapBox.w - mapView.w - 17, mapBox.h - 8);
  drawLineFit(board, `${tally.regions} REGIONS • ${tally.stories} STORIES`, pillArea.x, pillArea.y + 0.5, pillArea.w, {
    size: 7.2,
    minSize: 6.4,
    color: COLORS.navy,
    weight: 1.6,
    track: 0.05,
    tag: 'map-head',
  });

  const gridArea = makeRect(pillArea.x, pillArea.y + 11.5, pillArea.w, pillArea.h - 11.5);
  for (let i = 0; i < REGION_ORDER.length; i++) {
    const rk = REGION_ORDER[i];
    const [num] = REGION_PINS[rk];
    const col = Math.floor(i / 6);
    const row = i % 6;
    const cell = gridCell(gridArea, col, row, 2, 6, 5, 2.2);
    board.fillPill(cell, 2.5, COLORS.cardTint);
    board.strokePill(cell, 2.5, COLORS.rule, 0.8);

    // Number badge on left of pill
    const badgeW = 13.5;
    board.fillPill(makeRect(cell.x + 1, cell.y + 1, badgeW, cell.h - 2), 2, COLORS.navy);
    paintRun(board, String(num), cell.x + 1 + badgeW * 0.5, cell.y + (cell.h - 5.4) * 0.5, 5.4, COLORS.goldLight, 1.45, 0.9, 0.02, 'center');

    // Region name + programmatic count
    drawLineFit(board, rk, cell.x + badgeW + 4, cell.y + (cell.h - 6.0) * 0.5, cell.w - badgeW - 22, {
      size: 6.0,
      minSize: 5.3,
      color: COLORS.ink,
      weight: 1.35,
      sx: 0.94,
      track: 0.03,
      tag: `reg-lbl-${i}`,
    });
    paintRun(board, String(tally.byRegion[rk]), cell.x + cell.w - 4, cell.y + (cell.h - 6.3) * 0.5, 6.3, COLORS.srcInk, 1.65, 0.96, 0.02, 'right');
  }
}

function drawBand5Featured(board: PixelBoard, box: Rect, tally: EditionTally): void {
  drawSectionEyebrow(
    board,
    `WORLD DISPATCHES — ${FEATURE_DECK.length} ILLUSTRATED SCENES (${tally.scenes} TOTAL WITH HEROES)`,
    '12 REGIONS COVERED • KEY STORIES INCLUDE WHY-IT-MATTERS CONTEXT',
    box.x,
    box.y,
    box.w,
  );

  const gridBox = makeRect(box.x, box.y + 11, box.w, box.h - 11);
  const cols = 4;
  const rows = 3;
  const gx = 10;
  const gy = 10;

  for (let i = 0; i < FEATURE_DECK.length; i++) {
    const item = FEATURE_DECK[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const card = gridCell(gridBox, col, row, cols, rows, gx, gy);

    board.fillBox(card, COLORS.card);
    board.frameBox(card, COLORS.ruleStrong, 1);
    board.fillBox(makeRect(card.x, card.y, card.w, 2.4), BEAT_COLORS[item.beat]);

    // Top meta row: Region • Beat + Tier pill
    const pillW = drawStatusTag(board, item.tier, card.x + card.w - 5, card.y + 4.0, 9.2, 5.5);
    drawLineFit(board, `${item.region} • ${item.beat.toUpperCase()}`, card.x + 6, card.y + 5.2, card.w - pillW - 15, {
      size: 6.4,
      minSize: 5.6,
      color: COLORS.muted,
      weight: 1.45,
      sx: 0.96,
      track: 0.04,
      tag: `feat-meta-${item.id}`,
    });

    // HUGE uncondensed 2-line ALL CAPS headline with generous inter-line & bottom clearance
    const hedBox = makeRect(card.x + 6, card.y + 15.2, card.w - 12, 40.5);
    drawTextBox(board, item.hed, hedBox, {
      maxSize: 16.8,
      minSize: 14.4,
      maxLines: 2,
      leading: 1.34,
      color: COLORS.ink,
      weight: 1.54,
      sx: 1.02,
      minSx: 0.94,
      track: 0.09,
      vAlign: 'middle',
      balanceTwoLines: true,
      forceTwoLines: true,
      tag: `feat-hed-${item.id}`,
    });

    // Bottom zone: Illustrated scene left + Subline (incl. why: context) + Source right
    const artRect = makeRect(card.x + 6, card.y + 60.5, 42, 30.5);
    drawSmallArt(board, item.art, artRect);

    const textX = artRect.x + artRect.w + 6;
    const textW = card.x + card.w - 6 - textX;

    drawTextBox(board, item.sub, makeRect(textX, card.y + 60.2, textW, 20.5), {
      maxSize: 7.4,
      minSize: 6.1,
      maxLines: 2,
      leading: 1.2,
      color: COLORS.body,
      weight: 1.12,
      sx: 0.96,
      minSx: 0.84,
      track: 0.025,
      tag: `feat-sub-${item.id}`,
    });

    drawLineFit(board, `— ${item.src}`, textX, card.y + 82.8, textW, {
      size: 6.9,
      minSize: 5.8,
      color: COLORS.srcInk,
      weight: 1.42,
      sx: 0.95,
      minSx: 0.84,
      track: 0.03,
      tag: `feat-src-${item.id}`,
    });
  }
}

function drawBand6Wire(board: PixelBoard, box: Rect): void {
  drawSectionEyebrow(
    board,
    `GLOBAL WIRE BRIEFS — ${WIRE_DECK.length} STORIES`,
    'WORLD NEWS IN BRIEF • ATTRIBUTED & TIER-BADGED',
    box.x,
    box.y,
    box.w,
  );

  const gridBox = makeRect(box.x, box.y + 10, box.w, box.h - 10);
  const cols = 5;
  const rows = 5;
  const gx = 6;
  const gy = 3.5;

  for (let i = 0; i < WIRE_DECK.length; i++) {
    const w = WIRE_DECK[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const card = gridCell(gridBox, col, row, cols, rows, gx, gy);

    board.fillBox(card, COLORS.card);
    board.frameBox(card, COLORS.rule, 0.9);
    board.fillBox(makeRect(card.x, card.y, 2.2, card.h), BEAT_COLORS[w.beat]);

    // Row 1: Region — Source(s) | Full tier pill
    const pillW = drawStatusTag(board, w.tier, card.x + card.w - 3.5, card.y + 2.0, 8.0, 4.9);
    drawLineFit(board, `${w.region} — ${w.src}`, card.x + 5, card.y + 3.0, card.w - pillW - 11, {
      size: 5.9,
      minSize: 5.0,
      color: COLORS.srcInk,
      weight: 1.35,
      sx: 0.94,
      minSx: 0.8,
      track: 0.025,
      tag: `wire-src-${w.id}`,
    });

    // Row 2: Wire headline
    drawLineFit(board, w.hed, card.x + 5, card.y + 11.8, card.w - 9, {
      size: 6.7,
      minSize: 5.6,
      color: COLORS.ink,
      weight: 1.45,
      sx: 0.94,
      minSx: 0.8,
      track: 0.025,
      tag: `wire-hed-${w.id}`,
    });

    // Row 3: Wire subline
    drawLineFit(board, w.sub, card.x + 5, card.y + 22.0, card.w - 9, {
      size: 6.1,
      minSize: 5.2,
      color: COLORS.body,
      weight: 1.08,
      sx: 0.94,
      minSx: 0.82,
      track: 0.02,
      tag: `wire-sub-${w.id}`,
    });
  }
}

function drawBand7CoverageAndAudit(board: PixelBoard, box: Rect, tally: EditionTally): void {
  const auditW = 348;
  const gap = 8;
  const beatBox = makeRect(box.x, box.y, box.w - auditW - gap, box.h);
  const auditBox = makeRect(box.x + beatBox.w + gap, box.y, auditW, box.h);

  // --- LEFT: COVERAGE BY BEAT (10 BEATS, 2x5 GRID, ZERO OVERLAP) ---
  board.fillBox(beatBox, COLORS.cardTint);
  board.frameBox(beatBox, COLORS.ruleStrong, 1);
  board.fillBox(makeRect(beatBox.x, beatBox.y, 3, beatBox.h), COLORS.navy);

  drawLineFit(
    board,
    `COVERAGE BY BEAT (${tally.beats} BEATS • MAX ${tally.maxBeatPct.toFixed(1)}%)`,
    beatBox.x + 8,
    beatBox.y + 3.2,
    beatBox.w - 16,
    {
      size: 7.2,
      minSize: 6.4,
      color: COLORS.navy,
      weight: 1.6,
      track: 0.05,
      tag: 'beat-head',
    },
  );

  const beatGrid = makeRect(beatBox.x + 8, beatBox.y + 13.5, beatBox.w - 16, beatBox.h - 16.5);
  const maxBeatCount = Math.max(1, ...BEAT_ORDER.map((b) => tally.byBeat[b]));
  for (let i = 0; i < BEAT_ORDER.length; i++) {
    const bk = BEAT_ORDER[i];
    const cnt = tally.byBeat[bk];
    const col = i % 5;
    const row = Math.floor(i / 5);
    const cell = gridCell(beatGrid, col, row, 5, 2, 12, 3.5);
    const bc = BEAT_COLORS[bk];

    board.fillDisc(cell.x + 3.0, cell.y + cell.h * 0.5, 2.5, bc);
    drawLineFit(board, bk, cell.x + 7.5, cell.y + 1.8, 48, {
      size: 6.4,
      minSize: 5.5,
      color: COLORS.ink,
      weight: 1.3,
      sx: 0.94,
      track: 0.02,
      tag: `beat-nm-${bk}`,
    });

    const barX = cell.x + 56;
    const barW = Math.max(18, cell.w - 71);
    const barY = cell.y + cell.h * 0.5 - 2.3;
    board.fillPill(makeRect(barX, barY, barW, 4.6), 1.8, [224, 218, 206]);
    board.fillPill(makeRect(barX, barY, Math.max(4, (cnt / maxBeatCount) * barW), 4.6), 1.8, bc);

    paintRun(board, String(cnt), cell.x + cell.w - 1, cell.y + 1.6, 6.7, COLORS.navy, 1.6, 0.95, 0.02, 'right');
  }

  // --- RIGHT: STATUS BADGE AUDIT (4 TIERS COMPUTED FROM DATA; ZERO "0 UNVERIFIED") ---
  board.fillBox(auditBox, COLORS.cardTint);
  board.frameBox(auditBox, COLORS.ruleStrong, 1);
  board.fillBox(makeRect(auditBox.x, auditBox.y, 3, auditBox.h), COLORS.goldDark);

  drawLineFit(
    board,
    `STATUS BADGE AUDIT • ${tally.sourced}/${tally.stories} SOURCED`,
    auditBox.x + 8,
    auditBox.y + 3.2,
    auditBox.w - 14,
    {
      size: 7.2,
      minSize: 6.4,
      color: COLORS.navy,
      weight: 1.6,
      track: 0.05,
      tag: 'audit-head',
    },
  );

  const chipRow = makeRect(auditBox.x + 8, auditBox.y + 13.5, auditBox.w - 14, auditBox.h - 17);
  const chipCols = splitColumns(chipRow, TIER_ORDER.length, 5);
  for (let i = 0; i < TIER_ORDER.length; i++) {
    const tk = TIER_ORDER[i];
    const st = TIERS[tk];
    const c = chipCols[i];
    board.fillPill(c, 3, st.bg);
    drawLineFit(board, String(tally.tiers[tk]), c.x + 3, c.y + 2.2, c.w - 6, {
      size: 10.2,
      minSize: 9.0,
      color: st.fg,
      weight: 1.85,
      align: 'center',
      tag: `audit-cnt-${tk}`,
    });
    drawLineFit(board, st.tag, c.x + 3, c.y + 16.5, c.w - 6, {
      size: 5.5,
      minSize: 4.9,
      color: st.fg,
      weight: 1.35,
      align: 'center',
      track: 0.04,
      tag: `audit-tag-${tk}`,
    });
  }
}

function drawBand8TimelineAndFooter(board: PixelBoard, box: Rect, tally: EditionTally): void {
  // --- UTC TIMELINE (6 NODES) ---
  const tlBox = makeRect(box.x, box.y, box.w, 23);
  board.fillBox(tlBox, COLORS.card);
  board.frameBox(tlBox, COLORS.rule, 1);

  const labelBox = makeRect(tlBox.x, tlBox.y, 76, tlBox.h);
  board.fillBox(labelBox, COLORS.navy);
  drawLineFit(board, 'UTC TIMELINE', labelBox.x + 4, labelBox.y + 4.0, labelBox.w - 8, {
    size: 6.6,
    minSize: 5.8,
    color: COLORS.goldLight,
    weight: 1.6,
    align: 'center',
    track: 0.04,
    tag: 'tl-head1',
  });
  drawLineFit(board, 'SAT 28 NOV', labelBox.x + 4, labelBox.y + 13.0, labelBox.w - 8, {
    size: 5.8,
    minSize: 5.2,
    color: COLORS.white,
    weight: 1.3,
    align: 'center',
    track: 0.04,
    tag: 'tl-head2',
  });

  const trackArea = makeRect(labelBox.x + labelBox.w + 10, tlBox.y, tlBox.w - labelBox.w - 20, tlBox.h);
  const axisY = tlBox.y + 9.2;
  board.fillBox(makeRect(trackArea.x + 24, axisY - 0.7, trackArea.w - 48, 1.4), COLORS.gold);

  const slotW = trackArea.w / UTC_TIMELINE.length;
  for (let i = 0; i < UTC_TIMELINE.length; i++) {
    const [utc, label] = UTC_TIMELINE[i];
    const cx = trackArea.x + slotW * (i + 0.5);
    const pillW = 34;
    board.fillPill(makeRect(cx - pillW * 0.5, tlBox.y + 2.4, pillW, 9.6), 3, COLORS.navy);
    paintRun(board, utc, cx, tlBox.y + 4.3, 6.0, COLORS.goldLight, 1.5, 0.94, 0.04, 'center');

    drawLineFit(board, label, cx - slotW * 0.48, tlBox.y + 13.6, slotW * 0.96, {
      size: 6.2,
      minSize: 5.4,
      color: COLORS.ink,
      weight: 1.25,
      sx: 0.95,
      align: 'center',
      track: 0.025,
      tag: `tl-lbl-${i}`,
    });
  }

  // --- BROADSHEET FOOTER (100% PROGRAMMATIC, ZERO "0 UNV" / "0 UNVERIFIED") ---
  const footY = box.y + 25.5;
  board.fillBox(makeRect(box.x, footY - 1, box.w, 1), COLORS.navy);

  drawLineFit(board, 'THE WORLD IN ONE DAY — SATURDAY, 28 NOVEMBER 2026', box.x, footY + 2.2, 340, {
    size: 6.8,
    minSize: 6.0,
    color: COLORS.navy,
    weight: 1.55,
    track: 0.05,
    tag: 'foot-l',
  });
  drawLineFit(
    board,
    `${tally.stories} STORIES • ${tally.regions} REGIONS • ${tally.scenes} SCENES • ${tally.beats} BEATS`,
    box.x + 340,
    footY + 2.2,
    330,
    {
      size: 6.8,
      minSize: 6.0,
      color: COLORS.body,
      weight: 1.4,
      align: 'center',
      track: 0.05,
      tag: 'foot-c',
    },
  );
  drawLineFit(board, formatTierShortLine(tally), box.x + box.w - 310, footY + 2.2, 310, {
    size: 6.8,
    minSize: 6.0,
    color: COLORS.srcInk,
    weight: 1.55,
    align: 'right',
    track: 0.05,
    tag: 'foot-r',
  });
}

function paintBroadsheet(board: PixelBoard, tally: EditionTally): void {
  const m = 16;
  const w = board.w - m * 2; // 992px

  // Exact 1024px vertical layout with generous 16px archival margins & breathing gaps
  drawBand1Masthead(board, makeRect(m, 16, w, 60), tally);            // 16..76
  drawBand2Numbers(board, makeRect(m, 81, w, 50));                    // 81..131
  drawBand3Heroes(board, makeRect(m, 137, w, 166));                   // 137..303
  drawBand4DateCheckAndMap(board, makeRect(m, 309, w, 97), tally);    // 309..406
  drawBand5Featured(board, makeRect(m, 413, w, 316), tally);          // 413..729
  drawBand6Wire(board, makeRect(m, 736, w, 182));                     // 736..918
  drawBand7CoverageAndAudit(board, makeRect(m, 923, w, 43), tally);   // 923..966
  drawBand8TimelineAndFooter(board, makeRect(m, 971, w, 37), tally);  // 971..1008
}

function buildAlphabetStripPng(): Buffer {
  const board = new PixelBoard(960, 260, COLORS.card);
  board.frameBox(makeRect(4, 4, 952, 252), COLORS.navy, 2);
  paintRun(board, 'REV5 BEZIER GLYPH VERIFICATION STRIP (h/m/n/r/& UPWARD ARCHES)', 20, 16, 14, COLORS.navy, 1.6, 1.0, 0.06);
  paintRun(board, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 20, 50, 24, COLORS.ink, 1.65, 1.0, 0.08);
  paintRun(board, 'abcdefghijklmnopqrstuvwxyz', 20, 94, 24, COLORS.ink, 1.5, 1.0, 0.08);
  paintRun(board, '0123456789  $€£%&  .,:;!?  \'"-—–•+=/()[]<>~*°_', 20, 142, 20, COLORS.srcInk, 1.5, 1.0, 0.06);
  paintRun(board, 'hummer rhythm morning & handyman: hundred miners run in harm', 20, 192, 18, COLORS.crimson, 1.45, 1.0, 0.06);
  paintRun(board, 'SAT 28 NOV 2026 — UK PATIENTS SHUN CARE — KYIV BLACK SEA TRUCE BID', 20, 226, 14, COLORS.body, 1.5, 1.0, 0.06);
  return encodePngRgb(board.buf, board.w, board.h);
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
