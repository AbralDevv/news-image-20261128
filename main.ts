/**
 * news-image-20261128 (rev3) — "THE WORLD IN ONE DAY" (Saturday, 28 November 2026)
 * Clean-room standalone Node 22+ TypeScript broadsheet renderer (stdlib-only).
 * Architecture: Rect-algebra layout + Quadratic-Bezier micro-DSL Latin typography +
 * active-span 2D RGB rasterizer + deterministic adaptive lossless PNG-24 writer.
 *
 * Rev3 focus (C1/C3/C4/C5 upgrades):
 * - Dominant full-width gold date banner ("SATURDAY, 28 NOVEMBER 2026")
 * - Per-card source attribution on all 40 stories (3 heroes + 14 featured + 23 wires)
 * - Honest programmatic 4-tier badge counts everywhere (16 OFF / 16 CONF / 5 RPT / 3 CLM / 0 UNV)
 * - Explicit 4-tier badge legend + Sun 29 Nov exclusions inside DATE CHECK
 * - Removed absolute claims ("ALL 40 VERIFIED", "ZERO MULTI-DAY TOTALS")
 * - De-cluttered calm broadsheet spacing (no wire beat icons, no redundant digest boxes)
 * - Saudi S4 normalized to ALL CAPS 2-line bold headline; Kamchatka moved to E. ASIA;
 *   W1 replaced with Canada 4-0 Panama (Concacaf W); W21 pure rugby subline.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';

// ============================================================================
// 1. GEOMETRY PRIMITIVES & RECTANGLE LAYOUT ALGEBRA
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
  const cellW = (r.w - gap * (count - 1)) / count;
  const out: Rect[] = [];
  for (let i = 0; i < count; i++) {
    out.push({ x: r.x + i * (cellW + gap), y: r.y, w: cellW, h: r.h });
  }
  return out;
}

function gridCell(origin: Rect, col: number, row: number, cols: number, rows: number, gx: number, gy: number): Rect {
  const cellW = (origin.w - gx * (cols - 1)) / cols;
  const cellH = (origin.h - gy * (rows - 1)) / rows;
  return {
    x: origin.x + col * (cellW + gx),
    y: origin.y + row * (cellH + gy),
    w: cellW,
    h: cellH,
  };
}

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

  // Exact horizontal-span coverage with 4-subrow vertical supersampling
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

  // Distance-field capsule chain stroker (prevents vertex opacity buildup)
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
// 3. QUADRATIC BEZIER MICRO-DSL LATIN VECTOR FONT & BOX-FIT ENGINE (PRESERVED)
// ============================================================================

interface CompiledGlyph {
  readonly adv: number;
  readonly chains: ReadonlyArray<ReadonlyArray<Vec2>>;
}

// Micro-DSL grammar in 0..100 em-box (y=0 cap top, y=36 x-height, y=100 baseline):
//   M x y          move | L x y line | H x horiz | V y vert
//   Q cx cy x y    quadratic Bezier (7 smooth segments)
//   O cx cy rx ry  closed 16-segment oval
//   |              separate stroke chain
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
  // Uppercase A-Z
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
  // Digits 0-9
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
  // Currency & Editorial Symbols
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

  let pickedSz = st.minSize;
  let pickedSx = minSx;
  let pickedRows: string[] = [str];
  let fits = false;

  for (let s = st.maxSize; s >= st.minSize - 0.01; s -= 0.25) {
    const sz = Math.max(st.minSize, s);
    for (let sx = sx0; sx >= minSx - 0.005; sx -= 0.025) {
      const curSx = Math.max(minSx, sx);
      const rows = maxLines === 1 ? [str] : breakWords(str, sz, box.w, curSx, track);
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
    pickedRows = maxLines === 1 ? [str] : breakWords(str, st.minSize, box.w, minSx, track).slice(0, maxLines);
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
    minSize: opts.minSize ?? Math.max(6.4, opts.size - 1.5),
    maxLines: 1,
    color: opts.color,
    weight: opts.weight,
    sx: opts.sx,
    minSx: opts.minSx ?? 0.85,
    track: opts.track,
    align: opts.align,
    alpha: opts.alpha,
    tag: opts.tag,
  });
}

// ============================================================================
// 4. VERIFIED EDITION DATASET — SATURDAY, 28 NOVEMBER 2026 (40 SOURCED STORIES)
// ============================================================================

type TierKey = 'OFFICIAL' | 'CONFIRMED' | 'REPORTED' | 'CLAIM';
type RegionId =
  | 'N. AMER' | 'W. EUR' | 'E. EUR' | 'M. EAST'
  | 'E. ASIA' | 'SE ASIA' | 'S. ASIA' | 'S.S. AFR'
  | 'N. AFR' | 'LATAM' | 'OCEANIA' | 'GLOBAL';
type BeatId =
  | 'Politics' | 'Culture' | 'Conflict' | 'Disaster' | 'Tech'
  | 'Diplomacy' | 'Economy' | 'Trade' | 'Climate' | 'Health';

type HeroArtId = 'drones_hero' | 'kunar_hero' | 'taiwan_hero';
type SmallArtId =
  | 'macys_sm' | 'myanmar_sm' | 'victoria_sm' | 'riyadh_sm'
  | 'gaza_sm' | 'itlos_sm' | 'laquake_sm' | 'dwp_sm'
  | 'blacksea_sm' | 'thaimine_sm' | 'tiangong_sm' | 'somalia_sm'
  | 'algeria_sm' | 'bitcoin_sm';

const COLORS = {
  ground: [247, 244, 238] as RgbTuple,
  panel: [239, 235, 226] as RgbTuple,
  card: [255, 255, 255] as RgbTuple,
  rule: [215, 211, 202] as RgbTuple,
  ruleStrong: [152, 158, 170] as RgbTuple,
  ink: [11, 17, 32] as RgbTuple,
  body: [44, 56, 74] as RgbTuple,
  muted: [92, 104, 120] as RgbTuple,
  navy: [15, 41, 66] as RgbTuple,
  gold: [245, 210, 106] as RgbTuple,
  goldDeep: [178, 134, 34] as RgbTuple,
  dateBg: [236, 243, 247] as RgbTuple,
  ocean: [229, 240, 248] as RgbTuple,
  land: [212, 207, 194] as RgbTuple,
  coast: [164, 160, 148] as RgbTuple,
  white: [255, 255, 255] as RgbTuple,
  crimson: [185, 28, 28] as RgbTuple,
  emerald: [21, 128, 61] as RgbTuple,
  royal: [29, 78, 216] as RgbTuple,
} as const;

const TIERS: Record<TierKey, { bg: RgbTuple; fg: RgbTuple; tag: string }> = {
  OFFICIAL: { bg: [15, 41, 66], fg: [255, 255, 255], tag: 'OFFICIAL' },
  CONFIRMED: { bg: [21, 128, 61], fg: [255, 255, 255], tag: 'CONFIRMED' },
  REPORTED: { bg: [29, 78, 216], fg: [255, 255, 255], tag: 'REPORTED' },
  CLAIM: { bg: [185, 28, 28], fg: [255, 255, 255], tag: 'CLAIM' },
};

const REGIONS: ReadonlyArray<{ id: RegionId; name: string; color: RgbTuple; lon: number; lat: number }> = [
  { id: 'N. AMER', name: 'N. America', color: [29, 78, 216], lon: -102, lat: 42 },
  { id: 'W. EUR', name: 'W. Europe', color: [15, 118, 110], lon: -2, lat: 53 },
  { id: 'E. EUR', name: 'E. Europe', color: [67, 56, 202], lon: 32, lat: 52 },
  { id: 'M. EAST', name: 'Middle East', color: [185, 28, 28], lon: 46, lat: 26 },
  { id: 'E. ASIA', name: 'East Asia', color: [147, 51, 234], lon: 118, lat: 36 },
  { id: 'SE ASIA', name: 'SE Asia', color: [4, 120, 87], lon: 108, lat: 5 },
  { id: 'S. ASIA', name: 'South Asia', color: [194, 65, 12], lon: 77, lat: 25 },
  { id: 'S.S. AFR', name: 'Sub-Sah. Afr.', color: [180, 83, 9], lon: 24, lat: -8 },
  { id: 'N. AFR', name: 'N. Africa', color: [161, 98, 7], lon: 4, lat: 22 },
  { id: 'LATAM', name: 'Lat. America', color: [14, 116, 144], lon: -62, lat: -16 },
  { id: 'OCEANIA', name: 'Oceania', color: [3, 105, 161], lon: 142, lat: -30 },
  { id: 'GLOBAL', name: 'Global', color: [55, 65, 81], lon: -152, lat: -36 },
];

const REGION_BY_ID = new Map(REGIONS.map((r) => [r.id, r]));

const BEATS: ReadonlyArray<{ id: BeatId; color: RgbTuple }> = [
  { id: 'Politics', color: [67, 56, 202] },
  { id: 'Culture', color: [147, 51, 234] },
  { id: 'Conflict', color: [185, 28, 28] },
  { id: 'Disaster', color: [194, 65, 12] },
  { id: 'Tech', color: [29, 78, 216] },
  { id: 'Diplomacy', color: [14, 116, 144] },
  { id: 'Economy', color: [4, 120, 87] },
  { id: 'Trade', color: [15, 118, 110] },
  { id: 'Climate', color: [21, 128, 61] },
  { id: 'Health', color: [180, 83, 9] },
];

const NUMBER_CARDS: ReadonlyArray<{ figure: string; title: string; note: string; hue: RgbTuple }> = [
  { figure: '1,246', title: 'DRONES CLAIM', note: 'Russia MoD [CLAIM]', hue: [185, 28, 28] },
  { figure: '10', title: 'KUNAR DEAD', note: '110 hurt near school', hue: [194, 65, 12] },
  { figure: '100TH', title: "MACY'S PARADE", note: 'NYC Sat reschedule', hue: [29, 78, 216] },
  { figure: '33', title: 'PLA AIRCRAFT', note: 'Taiwan 22-race vote', hue: [147, 51, 234] },
  { figure: '18-3', title: 'ITLOS RULING', note: 'Falklands oil vote', hue: [14, 116, 144] },
  { figure: '$59.5K', title: 'BITCOIN DIPS', note: 'Under $60K Sat trade', hue: [4, 120, 87] },
];

const HERO_DECK: ReadonlyArray<{
  region: RegionId; beat: BeatId; tier: TierKey; art: HeroArtId;
  hed: string; dek: string; src: string; also: string;
}> = [
  {
    region: 'E. EUR', beat: 'Conflict', tier: 'CLAIM', art: 'drones_hero',
    hed: 'RUSSIA CLAIMS 1,246 DRONES DOWNED',
    dek: '123 near Moscow; Moscow calls it a record. Strikes also hit Ukraine',
    src: 'CBS News',
    also: 'Also cited: CNA • RFE/RL (Sat 28 Nov)',
  },
  {
    region: 'S. ASIA', beat: 'Disaster', tier: 'OFFICIAL', art: 'kunar_hero',
    hed: 'AFGHAN SCHOOL BLAST KILLS 10',
    dek: 'Mining explosives depot erupts beside school in Asadabad; 110 hurt, mostly kids',
    src: 'AP',
    also: 'Also cited: SCMP • Anadolu • UNICEF (Sat 28 Nov)',
  },
  {
    region: 'E. ASIA', beat: 'Politics', tier: 'OFFICIAL', art: 'taiwan_hero',
    hed: 'TAIWAN VOTES IN 22 RACES',
    dek: 'DPP wins 9, KMT keeps Taipei; Prop. 22 nuclear yes; 33 PLA aircraft',
    src: 'PBS',
    also: 'Also cited: DW • Focus Taiwan • MND (Sat 28 Nov)',
  },
];

const FEATURE_DECK: ReadonlyArray<{
  region: RegionId; beat: BeatId; tier: TierKey; art: SmallArtId;
  hed: string; sub: string; src: string;
}> = [
  { region: 'N. AMER', beat: 'Culture', tier: 'CONFIRMED', art: 'macys_sm', hed: "MACY'S 100TH PARADE ROLLS", sub: 'First storm delay; NYC 2.5-mi route', src: 'AP' },
  { region: 'SE ASIA', beat: 'Conflict', tier: 'REPORTED', art: 'myanmar_sm', hed: 'MYANMAR STRIKE HITS WEDDING', sub: '~20 dead at Moe Bye; 40+ hurt', src: 'The Guardian' },
  { region: 'OCEANIA', beat: 'Politics', tier: 'OFFICIAL', art: 'victoria_sm', hed: 'LIBERALS WIN VICTORIA POLL', sub: 'End 12-yr Labor rule; Wilson wins', src: 'The Guardian' },
  { region: 'M. EAST', beat: 'Conflict', tier: 'CLAIM', art: 'riyadh_sm', hed: 'SAUDI DOWNS HOUTHI RIYADH MISSILE', sub: 'Strikes hit Sanaa (13+ hurt) & Mokha plant', src: 'Xinhua' },
  { region: 'M. EAST', beat: 'Health', tier: 'REPORTED', art: 'gaza_sm', hed: 'MSF CONDEMNS GAZA STRIKE', sub: 'Sat outrage; 17 MSF dead total as of Sat', src: 'MSF' },
  { region: 'LATAM', beat: 'Diplomacy', tier: 'OFFICIAL', art: 'itlos_sm', hed: 'UN COURT REJECTS OIL HALT', sub: '18-3 dismisses Argentina Sea Lion bid', src: 'ITLOS' },
  { region: 'N. AMER', beat: 'Disaster', tier: 'OFFICIAL', art: 'laquake_sm', hed: 'M5.0 QUAKE HITS LOS ANGELES', sub: 'Manhattan Beach 17:30 UTC; LAX check', src: 'USGS' },
  { region: 'W. EUR', beat: 'Tech', tier: 'OFFICIAL', art: 'dwp_sm', hed: 'UK DWP CONFIRMS CYBERATTACK', sub: 'Welfare portals shut; pay intact', src: 'LA Times' },
  { region: 'E. EUR', beat: 'Trade', tier: 'OFFICIAL', art: 'blacksea_sm', hed: 'KYIV PROPOSES BLACK SEA TRUCE', sub: 'FM Sybiha submits grain-ship truce', src: 'Al Jazeera' },
  { region: 'SE ASIA', beat: 'Climate', tier: 'OFFICIAL', art: 'thaimine_sm', hed: 'THAI MINING CHEMICAL BAN', sub: 'Curbs Myanmar river arsenic Sat', src: 'Bangkok Post' },
  { region: 'S. ASIA', beat: 'Tech', tier: 'OFFICIAL', art: 'tiangong_sm', hed: 'PAKISTAN PM CALLS ASTRONAUT', sub: 'Live link to Zeeshan Ali on Tiangong', src: 'AP' },
  { region: 'S.S. AFR', beat: 'Health', tier: 'OFFICIAL', art: 'somalia_sm', hed: 'SOMALIA 1.4M POLIO DRIVE', sub: 'Targets kids under 5 in 30 districts', src: 'Somalia MoH' },
  { region: 'N. AFR', beat: 'Politics', tier: 'OFFICIAL', art: 'algeria_sm', hed: '24M ALGERIANS LOCAL POLLS', sub: '1,541 communes; polls extended 8pm', src: 'Africanews' },
  { region: 'GLOBAL', beat: 'Economy', tier: 'CONFIRMED', art: 'bitcoin_sm', hed: 'BITCOIN SLIPS UNDER $60K', sub: 'Trades ~$59.5K Sat', src: 'Eurasia Business News' },
];

const WIRE_DECK: ReadonlyArray<{
  region: RegionId; beat: BeatId; tier: TierKey; hed: string; sub: string; src: string;
}> = [
  { region: 'N. AMER', beat: 'Culture', tier: 'CONFIRMED', hed: 'Canada beats Panama 4-0; books World Cup', sub: 'Viens scores 2; clinches LA28', src: 'Concacaf' },
  { region: 'W. EUR', beat: 'Economy', tier: 'CONFIRMED', hed: 'Saab wins €450M Ukraine radar contract', sub: 'Giraffe 1X 3D radars due 2027', src: 'Saab' },
  { region: 'E. ASIA', beat: 'Tech', tier: 'OFFICIAL', hed: 'S. Korea breaks ground on 2.4GW AI hub', sub: 'Pres. Lee launches Donghae site', src: 'Korea Herald' },
  { region: 'W. EUR', beat: 'Culture', tier: 'CONFIRMED', hed: 'Brentford routs Man Utd 4-0 at Old Trafford', sub: 'Pochettino loses 1st home match', src: 'NBC Sports' },
  { region: 'W. EUR', beat: 'Politics', tier: 'CONFIRMED', hed: 'Thousands march in Paris against femicide', sub: 'Twin routes demand violence law', src: 'AFP' },
  { region: 'W. EUR', beat: 'Disaster', tier: 'CONFIRMED', hed: '1,200+ migrants reach Crete & Gavdos; 2 dead', sub: 'Surge from Libya; Frontex rescues', src: 'AP' },
  { region: 'E. EUR', beat: 'Politics', tier: 'CONFIRMED', hed: 'Tirana protests turn violent; ~30 injured', sub: 'Tear gas on Independence Day', src: 'Washington Post' },
  { region: 'E. ASIA', beat: 'Disaster', tier: 'OFFICIAL', hed: "Deep M6.7 quake strikes Russia's Kamchatka", sub: '13:15 UTC, 188 km deep; no tsunami', src: 'USGS' },
  { region: 'M. EAST', beat: 'Politics', tier: 'REPORTED', hed: 'Netanyahu offers Eisenkot rotating PM deal', sub: 'Offers rival 1st term in unity bid', src: 'The Guardian' },
  { region: 'M. EAST', beat: 'Economy', tier: 'CONFIRMED', hed: 'Iranian rial plunges to record ~2.99M/$1', sub: 'Nears 3M under sanctions & war', src: 'Reuters' },
  { region: 'M. EAST', beat: 'Culture', tier: 'CONFIRMED', hed: 'F1 Qatar GP: Russell edges Antonelli for pole', sub: 'Mercedes locks front row Sat', src: 'Formula1.com' },
  { region: 'SE ASIA', beat: 'Health', tier: 'OFFICIAL', hed: 'Indonesia opens 23-story robotic heart center', sub: 'Prabowo opens Jakarta cardiac tower', src: 'Kompas' },
  { region: 'SE ASIA', beat: 'Climate', tier: 'CONFIRMED', hed: 'KL flash floods; Thai alert for 14 provinces', sub: 'Klang deluge; 3m Gulf waves', src: 'Malay Mail' },
  { region: 'SE ASIA', beat: 'Trade', tier: 'OFFICIAL', hed: 'Vietnam hosts 12th CLMV & 11th ACMECS', sub: 'Hanoi summits back Smart Dry Port', src: 'VNA' },
  { region: 'S. ASIA', beat: 'Politics', tier: 'CONFIRMED', hed: 'Rahul Gandhi slams 850-seat delimitation bill', sub: "Calls BJP plan 'murder of democracy'", src: 'The Hindu' },
  { region: 'S.S. AFR', beat: 'Culture', tier: 'OFFICIAL', hed: 'South Africa holds Mlambo-Ngcuka funeral', sub: 'Ramaphosa eulogy in E. Cape', src: 'The Presidency SA' },
  { region: 'N. AFR', beat: 'Diplomacy', tier: 'CLAIM', hed: 'Sudan army chief accuses 4 neighbors on RSF', sub: 'Ethiopia, Chad, Libya, S. Sudan', src: 'Sudan Tribune' },
  { region: 'LATAM', beat: 'Culture', tier: 'CONFIRMED', hed: 'Palmeiras beats Estudiantes 1-0 for Copa', sub: "Sosa 52' winner in Montevideo; 4th", src: 'CONMEBOL' },
  { region: 'LATAM', beat: 'Diplomacy', tier: 'CONFIRMED', hed: 'UN envoy Albanese leaves Costa Rica after 50h', sub: 'Flies to Mexico; rights chief warns', src: 'AP' },
  { region: 'OCEANIA', beat: 'Climate', tier: 'CONFIRMED', hed: 'Flinders Island bushfire burns 15,000+ ha', sub: '10% of isle hit; 60 km/h winds', src: 'The Guardian' },
  { region: 'OCEANIA', beat: 'Culture', tier: 'CONFIRMED', hed: 'All Blacks beat England 26-8 at Twickenham', sub: 'NZ takes 3rd in Nations Rugby', src: 'The Guardian' },
  { region: 'GLOBAL', beat: 'Trade', tier: 'REPORTED', hed: 'Iraq, Kazakhstan dispute OPEC+ oil audits', sub: 'Both reject baselines; Q1 freeze', src: 'Reuters' },
  { region: 'GLOBAL', beat: 'Tech', tier: 'REPORTED', hed: 'Experts warn AI labs hold crypto breakthroughs', sub: 'Aaronson warns on encryption', src: 'The Guardian' },
];

const CLOCK_NODES: ReadonlyArray<readonly [string, string]> = [
  ['05:30*', 'Kunar school blast'],
  ['08:00', 'Taiwan polls close'],
  ['13:15', 'Kamchatka M6.7 quake'],
  ['13:30', "Macy's 100th rolls"],
  ['17:30', 'LA M5.0 earthquake'],
  ['20:00', 'Palmeiras wins 1-0'],
];

const EXCLUDED_PRE28: ReadonlyArray<string> = [
  'PRE-28 NOV OUT: Kuwait 2 Italians (26) • Gaza 10 dead (26) • EU budget (26)',
  "US storm & Macy's delay (25-26) • Argentina bank ban (26) • Germany €556B (27)",
  'Pacific Archer (26-27) • Kenya Mackenzie cult verdict (27 Nov)',
];

const EXCLUDED_SUN29 = 'SUN 29 NOV — NOT IN: SpaceX USSF-380 (04:39 UTC) • Spain general election • Davis Cup final';

const BADGE_LEGEND_LINES: ReadonlyArray<string> = [
  'OFFICIAL: govt/court/agency  •  CONFIRMED: 2+ indep. sources',
  'REPORTED: single source/witness  •  CLAIM: 1-side unconfirmed',
];

// Simplified equirectangular continent outlines parsed from compact lon/lat coordinate strings
const CONTINENT_STRINGS: ReadonlyArray<string> = [
  '-166,65 -140,70 -112,70 -82,63 -64,58 -55,48 -67,44 -75,35 -81,25 -88,29 -97,26 -96,19 -88,15 -82,9 -85,11 -93,15 -105,20 -115,31 -124,41 -125,49 -138,59 -156,57 -164,60',
  '-46,60 -22,70 -20,81 -52,82 -66,75 -52,64',
  '-79,9 -72,11 -61,10 -50,1 -35,-6 -38,-16 -48,-26 -56,-35 -66,-45 -70,-54 -74,-46 -72,-32 -71,-18 -81,-5 -78,2',
  '-9,37 -9,43 -2,43 -5,48 2,51 8,54 10,58 5,61 15,68 28,70 42,67 58,69 58,52 44,45 38,45 29,41 23,37 16,40 12,44 5,43 -2,36',
  '-6,50 -2,50 1,52 -2,58 -6,57 -8,53',
  '-17,15 -15,28 -6,35 10,37 12,33 25,32 33,31 42,12 51,11 41,-2 40,-15 33,-26 26,-33 18,-34 14,-22 11,-5 8,4 -5,5 -14,10',
  '44,-25 47,-25 50,-13 47,-14',
  '36,42 45,42 58,52 60,68 84,73 112,74 140,71 170,66 162,56 142,53 134,43 128,35 122,38 121,31 116,22 108,20 109,12 103,2 99,8 96,17 89,22 80,14 77,8 72,21 66,25 56,26 50,29 59,22 52,16 44,13 35,29 35,37',
  '130,31 136,34 141,36 144,43 140,42 136,36 131,33',
  '96,5 105,-6 115,-8 116,-2 104,1',
  '120,18 126,12 124,6 120,12',
  '114,-22 122,-16 131,-12 137,-15 143,-11 151,-23 153,-29 148,-38 138,-36 128,-32 115,-34',
  '167,-46 173,-41 178,-37 174,-35 170,-42',
];

const LAND_OUTLINES: ReadonlyArray<ReadonlyArray<Vec2>> = CONTINENT_STRINGS.map((line) =>
  line.split(' ').map((pair) => {
    const [lo, la] = pair.split(',');
    return [Number(lo), Number(la)] as const;
  }),
);

interface EditionTally {
  stories: number;
  scenes: number;
  sourced: number;
  maxBeatPct: number;
  byRegion: Map<RegionId, number>;
  byBeat: Map<BeatId, number>;
  byTier: Record<TierKey, number>;
}

function tallyEdition(): EditionTally {
  const byRegion = new Map<RegionId, number>(REGIONS.map((r) => [r.id, 0]));
  const byBeat = new Map<BeatId, number>(BEATS.map((b) => [b.id, 0]));
  const byTier: Record<TierKey, number> = { OFFICIAL: 0, CONFIRMED: 0, REPORTED: 0, CLAIM: 0 };
  const rows = [...HERO_DECK, ...FEATURE_DECK, ...WIRE_DECK];
  let sourced = 0;
  for (const row of rows) {
    byRegion.set(row.region, (byRegion.get(row.region) ?? 0) + 1);
    byBeat.set(row.beat, (byBeat.get(row.beat) ?? 0) + 1);
    byTier[row.tier]++;
    if (row.src.trim().length > 0) sourced++;
  }
  let peak = 0;
  for (const v of byBeat.values()) if (v > peak) peak = v;
  return {
    stories: rows.length,
    scenes: HERO_DECK.length + FEATURE_DECK.length,
    sourced,
    maxBeatPct: (peak / rows.length) * 100,
    byRegion,
    byBeat,
    byTier,
  };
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
  ux(u: number): number { return this.r.x + u * this.r.w; }
  vy(v: number): number { return this.r.y + v * this.r.h; }
  box(u: number, v: number, uw: number, vh: number): Rect {
    return makeRect(this.ux(u), this.vy(v), uw * this.r.w, vh * this.r.h);
  }
  poly(uvs: ReadonlyArray<Vec2>, col: RgbTuple, alpha = 1): void {
    this.b.fillPolygon(uvs.map(([u, v]) => [this.ux(u), this.vy(v)] as const), col, alpha);
  }
  chain(uvs: ReadonlyArray<Vec2>, col: RgbTuple, lw = 1.4, alpha = 1, closed = false): void {
    this.b.strokeChain(uvs.map(([u, v]) => [this.ux(u), this.vy(v)] as const), col, lw, alpha, closed);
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

function drawStatusTag(board: PixelBoard, tier: TierKey, rightX: number, y: number, h = 9.4, sz = 6.1): number {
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
      for (const [rad, al] of [[48, 0.25], [32, 0.35], [16, 0.45]] as const) {
        board.strokeRing(rcx, rcy, rad, [56, 189, 248], 0.95, al);
      }
      f.chain([[0.13, 0.62], [0.49, 0.62]], [56, 189, 248], 0.7, 0.22);
      f.chain([[0.31, 0.08], [0.31, 0.92]], [56, 189, 248], 0.7, 0.22);

      // Skyline base
      const darkSky: RgbTuple = [12, 20, 34];
      board.fillBox(f.box(0, 0.84, 1, 0.16), darkSky);
      const blds: ReadonlyArray<readonly [number, number, number]> = [
        [0.02, 0.70, 0.055], [0.085, 0.61, 0.05], [0.145, 0.74, 0.06], [0.22, 0.56, 0.045],
        [0.28, 0.68, 0.065], [0.36, 0.54, 0.05], [0.425, 0.66, 0.06], [0.50, 0.59, 0.055], [0.57, 0.72, 0.055],
      ];
      for (const [u, topV, uw] of blds) {
        board.fillBox(f.box(u, topV, uw, 0.86 - topV), darkSky);
        board.fillBox(makeRect(f.ux(u) + 3, f.vy(topV) + 4, 2.4, 2.4), [254, 240, 138], 0.5);
      }

      // Ground-to-air tracer beams
      f.chain([[0.13, 0.84], [0.24, 0.38]], [253, 224, 71], 1.3, 0.78);
      f.chain([[0.47, 0.84], [0.39, 0.29]], [56, 189, 248], 1.4, 0.82);
      f.chain([[0.30, 0.84], [0.51, 0.45]], [253, 224, 71], 1.1, 0.66);

      // Incoming crimson drone wedges
      for (const [u, v, s] of [[0.08, 0.25, 1.0], [0.20, 0.18, 0.9], [0.49, 0.20, 1.0], [0.56, 0.41, 0.85], [0.11, 0.48, 0.85]] as const) {
        const dx = f.ux(u);
        const dy = f.vy(v);
        board.fillPolygon([[dx + 10 * s, dy], [dx - 7 * s, dy - 5.5 * s], [dx - 3 * s, dy], [dx - 7 * s, dy + 5.5 * s]], [248, 113, 113]);
      }

      // Mid-air intercept bursts
      for (const [u, v, r] of [[0.39, 0.29, 13.0], [0.24, 0.38, 9.0]] as const) {
        board.fillDisc(f.ux(u), f.vy(v), r + 3.2, [239, 68, 68], 0.35);
        f.star(u, v, 6, r, r * 0.45, [249, 115, 22], 0);
        board.fillDisc(f.ux(u), f.vy(v), r * 0.4, [254, 249, 195]);
      }

      const plaque = makeRect(rect.x + rect.w - 116, rect.y + 7, 108, rect.h - 14);
      board.fillPill(plaque, 5, [127, 29, 29], 0.95);
      board.strokePill(plaque, 5, [252, 165, 165], 1.3);
      drawLineFit(board, '1,246', plaque.x + 4, plaque.y + 8, plaque.w - 8, { size: 21.5, minSize: 17.5, color: COLORS.white, weight: 2.0, align: 'center', tag: 'h1-p1' });
      drawLineFit(board, 'DRONES CLAIM', plaque.x + 4, plaque.y + 36, plaque.w - 8, { size: 9.6, minSize: 8.2, color: [254, 240, 138], weight: 1.6, align: 'center', tag: 'h1-p2' });
      drawLineFit(board, 'MOSCOW [CLAIM]', plaque.x + 4, plaque.y + 52, plaque.w - 8, { size: 8.1, minSize: 7.1, color: [254, 226, 226], weight: 1.25, align: 'center', tag: 'h1-p3' });
    } else if (art === 'kunar_hero') {
      board.fillGradBox(rect, [58, 34, 34], [148, 86, 62]);
      f.poly([[0, 0.70], [0.10, 0.38], [0.22, 0.55], [0.34, 0.27], [0.47, 0.50], [0.62, 0.32], [0.73, 0.57], [1, 0.43], [1, 1], [0, 1]], [72, 46, 38]);
      board.fillBox(f.box(0, 0.82, 1, 0.18), [56, 38, 30]);

      // School building
      board.fillBox(f.box(0.05, 0.48, 0.19, 0.34), [214, 198, 174]);
      f.poly([[0.04, 0.48], [0.145, 0.32], [0.25, 0.48]], [120, 62, 44]);
      for (const u of [0.07, 0.115, 0.16, 0.20]) board.fillBox(f.box(u, 0.57, 0.025, 0.10), [44, 34, 30]);

      // Adjacent depot blast
      const ex = f.ux(0.33);
      const ey = f.vy(0.57);
      board.strokeRing(ex, ey, 26, [254, 215, 170], 1.4, 0.55);
      board.strokeRing(ex, ey, 17, [251, 146, 60], 1.8, 0.75);
      board.fillDisc(ex + 4, ey - 21, 14.0, [55, 50, 52], 0.82);
      board.fillDisc(ex - 9, ey - 13, 11.0, [75, 68, 70], 0.78);
      board.fillDisc(ex + 14, ey - 11, 10.0, [65, 60, 62], 0.78);
      f.star(0.33, 0.57, 8, 17.0, 8.0, [234, 88, 12], 0);
      board.fillDisc(ex, ey, 7.0, [254, 240, 138]);

      // Emergency ambulance
      board.fillPill(f.box(0.44, 0.66, 0.14, 0.19), 2, COLORS.white);
      board.fillBox(f.box(0.545, 0.69, 0.032, 0.075), [147, 197, 253]);
      board.fillBox(makeRect(f.ux(0.475), f.vy(0.715), 10, 3), COLORS.crimson);
      board.fillBox(makeRect(f.ux(0.475) + 3.5, f.vy(0.715) - 3.5, 3, 10), COLORS.crimson);
      board.fillDisc(f.ux(0.47), f.vy(0.86), 3.6, COLORS.ink);
      board.fillDisc(f.ux(0.555), f.vy(0.86), 3.6, COLORS.ink);

      const plaque = makeRect(rect.x + rect.w - 112, rect.y + 7, 104, rect.h - 14);
      board.fillPill(plaque, 5, [127, 29, 29], 0.95);
      board.strokePill(plaque, 5, [252, 165, 165], 1.3);
      drawLineFit(board, '10 DEAD', plaque.x + 4, plaque.y + 9, plaque.w - 8, { size: 18.5, minSize: 15, color: COLORS.white, weight: 2.0, align: 'center', tag: 'h2-p1' });
      drawLineFit(board, '110 INJURED', plaque.x + 4, plaque.y + 35, plaque.w - 8, { size: 11.0, minSize: 9.0, color: [254, 240, 138], weight: 1.6, align: 'center', tag: 'h2-p2' });
      drawLineFit(board, 'KUNAR • SCHOOL', plaque.x + 4, plaque.y + 52, plaque.w - 8, { size: 8.1, minSize: 7.1, color: [254, 226, 226], weight: 1.25, align: 'center', tag: 'h2-p3' });
    } else {
      board.fillGradBox(rect, [14, 36, 66], [24, 68, 104]);
      const rcx = f.ux(0.32);
      const rcy = f.vy(0.52);
      board.strokeRing(rcx, rcy, 35, [56, 189, 248], 1.0, 0.35);
      board.strokeRing(rcx, rcy, 22, [56, 189, 248], 1.0, 0.45);
      f.chain([[0.19, 0.52], [0.45, 0.52]], [56, 189, 248], 0.8, 0.25);
      f.chain([[0.32, 0.08], [0.32, 0.94]], [56, 189, 248], 0.8, 0.25);

      const isle: ReadonlyArray<Vec2> = [[0.33, 0.15], [0.36, 0.22], [0.36, 0.39], [0.34, 0.63], [0.32, 0.83], [0.305, 0.78], [0.295, 0.57], [0.305, 0.32]];
      f.poly(isle, [34, 197, 94]);
      f.chain(isle, [187, 247, 208], 1.0, 0.9, true);

      // Ballot box + check
      board.fillPill(f.box(0.045, 0.39, 0.145, 0.43), 3, COLORS.white);
      board.fillBox(f.box(0.07, 0.43, 0.095, 0.045), COLORS.navy);
      const slip = f.box(0.082, 0.15, 0.07, 0.31);
      board.fillBox(slip, [254, 249, 195]);
      board.frameBox(slip, [180, 130, 24], 1.0);
      f.chain([[0.098, 0.28], [0.114, 0.35], [0.140, 0.22]], [21, 128, 61], 2.4);

      // Nuclear cooling tower
      f.poly([[0.46, 0.85], [0.475, 0.57], [0.513, 0.57], [0.525, 0.85]], [203, 213, 225]);
      board.fillDisc(f.ux(0.494), f.vy(0.48), 4.4, [241, 245, 249], 0.72);
      board.fillDisc(f.ux(0.513), f.vy(0.42), 3.4, [241, 245, 249], 0.55);

      // 3 PLA aircraft wedges
      for (const [u, v] of [[0.24, 0.26], [0.425, 0.24], [0.418, 0.61]] as const) {
        const jx = f.ux(u);
        const jy = f.vy(v);
        board.fillPolygon([[jx + 8, jy], [jx - 6, jy - 5], [jx - 3, jy], [jx - 6, jy + 5]], [248, 113, 113]);
      }

      const plaque = makeRect(rect.x + rect.w - 114, rect.y + 7, 106, rect.h - 14);
      board.fillPill(plaque, 5, [15, 23, 42], 0.94);
      board.strokePill(plaque, 5, COLORS.gold, 1.3);
      drawLineFit(board, '22 RACES', plaque.x + 4, plaque.y + 9, plaque.w - 8, { size: 17.2, minSize: 14, color: COLORS.white, weight: 2.0, align: 'center', tag: 'h3-p1' });
      drawLineFit(board, 'NUCLEAR YES', plaque.x + 4, plaque.y + 35, plaque.w - 8, { size: 10.4, minSize: 8.6, color: [134, 239, 172], weight: 1.55, align: 'center', tag: 'h3-p2' });
      drawLineFit(board, '33 PLA AIRCRAFT', plaque.x + 4, plaque.y + 52, plaque.w - 8, { size: 8.5, minSize: 7.4, color: [252, 165, 165], weight: 1.35, align: 'center', tag: 'h3-p3' });
    }
  });
  board.frameBox(rect, COLORS.ruleStrong, 1);
}

function drawSmallArt(board: PixelBoard, art: SmallArtId, rect: Rect): void {
  board.withClip(rect, () => {
    const f = new ArtFrame(board, rect);
    switch (art) {
      case 'macys_sm':
        board.fillGradBox(rect, [32, 95, 168], [134, 192, 240]);
        for (const [u, tv, uw] of [[0.07, 0.62, 0.17], [0.30, 0.52, 0.18], [0.52, 0.57, 0.20], [0.77, 0.67, 0.15]] as const) {
          board.fillBox(f.box(u, tv, uw, 1 - tv), [26, 46, 74]);
        }
        f.chain([[0.35, 0.55], [0.30, 0.95]], COLORS.white, 0.9, 0.85);
        f.chain([[0.65, 0.55], [0.70, 0.95]], COLORS.white, 0.9, 0.85);
        board.fillOval(f.ux(0.50), f.vy(0.35), 14.0, 9.2, [196, 26, 36]);
        board.fillOval(f.ux(0.40), f.vy(0.28), 6.2, 3.0, [248, 113, 113], 0.55);
        f.star(0.50, 0.35, 5, 5.8, 2.4, [250, 204, 21]);
        board.fillBox(f.box(0, 0.88, 1, 0.12), [30, 41, 59]);
        break;
      case 'myanmar_sm':
        board.fillGradBox(rect, [71, 85, 105], [148, 163, 184]);
        f.poly([[0, 0.65], [0.30, 0.42], [0.62, 0.55], [1, 0.40], [1, 1], [0, 1]], [63, 98, 65]);
        board.fillBox(f.box(0.12, 0.62, 0.45, 0.30), COLORS.white);
        f.poly([[0.07, 0.62], [0.35, 0.42], [0.62, 0.62]], [226, 232, 240]);
        f.poly([[0.15, 0.62], [0.22, 0.72], [0.30, 0.62]], COLORS.crimson);
        f.poly([[0.30, 0.62], [0.38, 0.72], [0.45, 0.62]], [250, 204, 21]);
        f.poly([[0.45, 0.62], [0.52, 0.72], [0.58, 0.62]], COLORS.crimson);
        f.poly([[0.90, 0.20], [0.55, 0.12], [0.63, 0.20], [0.55, 0.28]], [15, 23, 42]);
        board.strokeRing(f.ux(0.70), f.vy(0.65), 8.5, [254, 215, 170], 1.2, 0.7);
        board.fillDisc(f.ux(0.70), f.vy(0.65), 5.8, [234, 88, 12]);
        board.fillDisc(f.ux(0.70), f.vy(0.65), 2.8, [254, 240, 138]);
        break;
      case 'victoria_sm':
        board.fillGradBox(rect, [14, 52, 112], [29, 78, 216]);
        board.fillPill(f.box(0.15, 0.43, 0.70, 0.45), 2, COLORS.white);
        board.fillBox(f.box(0.30, 0.50, 0.40, 0.06), COLORS.navy);
        board.fillBox(f.box(0.35, 0.13, 0.30, 0.37), [254, 249, 195]);
        f.chain([[0.41, 0.30], [0.49, 0.39], [0.61, 0.21]], [21, 128, 61], 2.0);
        board.fillBox(f.box(0.15, 0.80, 0.70, 0.09), [250, 204, 21]);
        break;
      case 'riyadh_sm':
        board.fillGradBox(rect, [32, 22, 48], [108, 52, 48]);
        for (const [u, tv, uw] of [[0.08, 0.68, 0.20], [0.32, 0.53, 0.18], [0.55, 0.62, 0.20], [0.80, 0.72, 0.15]] as const) {
          board.fillBox(f.box(u, tv, uw, 1 - tv), [30, 34, 48]);
        }
        f.chain([[0.90, 0.13], [0.52, 0.35]], [248, 113, 113], 2.0);
        f.chain([[0.20, 0.63], [0.52, 0.35]], [56, 189, 248], 1.5);
        board.fillDisc(f.ux(0.52), f.vy(0.35), 4.6, [249, 115, 22]);
        board.fillDisc(f.ux(0.52), f.vy(0.35), 2.2, [254, 240, 138]);
        break;
      case 'gaza_sm':
        board.fillGradBox(rect, [51, 65, 85], [30, 41, 59]);
        board.fillPill(f.box(0.13, 0.22, 0.74, 0.63), 2.5, COLORS.white);
        board.fillBox(f.box(0.13, 0.22, 0.74, 0.13), COLORS.crimson);
        board.fillBox(f.box(0.44, 0.42, 0.125, 0.33), COLORS.crimson);
        board.fillBox(f.box(0.34, 0.52, 0.32, 0.125), COLORS.crimson);
        break;
      case 'itlos_sm':
        board.fillGradBox(rect, [14, 74, 110], [8, 47, 73]);
        board.fillBox(f.box(0, 0.72, 1, 0.28), [14, 116, 144]);
        board.fillBox(f.box(0.55, 0.55, 0.33, 0.10), [203, 213, 225]);
        board.fillBox(f.box(0.60, 0.65, 0.06, 0.19), [148, 163, 184]);
        board.fillBox(f.box(0.78, 0.65, 0.06, 0.19), [148, 163, 184]);
        f.poly([[0.66, 0.55], [0.71, 0.25], [0.76, 0.55]], [226, 232, 240]);
        f.chain([[0.29, 0.18], [0.29, 0.68]], [250, 204, 21], 1.6);
        f.chain([[0.12, 0.30], [0.46, 0.30]], [250, 204, 21], 1.5);
        board.fillDisc(f.ux(0.15), f.vy(0.45), 2.7, [250, 204, 21]);
        board.fillDisc(f.ux(0.43), f.vy(0.45), 2.7, [250, 204, 21]);
        break;
      case 'laquake_sm':
        board.fillGradBox(rect, [124, 45, 18], [217, 119, 6]);
        board.fillBox(f.box(0, 0.73, 1, 0.27), [44, 34, 30]);
        f.chain([[0.05, 0.50], [0.20, 0.50], [0.30, 0.28], [0.40, 0.73], [0.50, 0.15], [0.60, 0.80], [0.70, 0.32], [0.80, 0.55], [0.95, 0.50]], [254, 240, 138], 2.0);
        break;
      case 'dwp_sm': {
        board.fillGradBox(rect, [15, 23, 42], [30, 58, 138]);
        const sh: ReadonlyArray<Vec2> = [[0.50, 0.10], [0.82, 0.25], [0.77, 0.68], [0.50, 0.90], [0.23, 0.68], [0.18, 0.25]];
        f.poly(sh, [51, 65, 85]);
        f.chain(sh, [147, 197, 253], 1.2, 1, true);
        board.fillPill(f.box(0.32, 0.45, 0.36, 0.27), 2, [239, 68, 68]);
        board.strokeRing(f.ux(0.50), f.vy(0.43), 4.0, [254, 202, 202], 1.7);
        board.fillDisc(f.ux(0.50), f.vy(0.58), 1.6, COLORS.white);
        break;
      }
      case 'blacksea_sm':
        board.fillGradBox(rect, [30, 64, 175], [14, 116, 144]);
        board.fillBox(f.box(0, 0.68, 1, 0.32), COLORS.navy);
        f.poly([[0.13, 0.58], [0.85, 0.58], [0.78, 0.75], [0.20, 0.75]], [226, 232, 240]);
        board.fillBox(f.box(0.25, 0.43, 0.23, 0.15), [250, 204, 21]);
        board.fillBox(f.box(0.52, 0.38, 0.20, 0.20), COLORS.white);
        f.chain([[0.10, 0.85], [0.90, 0.85]], [125, 211, 252], 1.3);
        break;
      case 'thaimine_sm':
        board.fillGradBox(rect, [6, 78, 59], [4, 120, 87]);
        board.fillBox(f.box(0, 0.68, 1, 0.32), [14, 116, 144]);
        f.poly([[0.40, 0.25], [0.60, 0.25], [0.70, 0.65], [0.30, 0.65]], [254, 240, 138]);
        board.strokeRing(f.ux(0.50), f.vy(0.48), 13.2, [239, 68, 68], 2.3);
        f.chain([[0.26, 0.24], [0.74, 0.72]], [239, 68, 68], 2.3);
        break;
      case 'tiangong_sm':
        board.fillGradBox(rect, [8, 15, 34], COLORS.navy);
        for (const [u, v] of [[0.18, 0.20], [0.82, 0.23], [0.23, 0.75]] as const) board.fillDisc(f.ux(u), f.vy(v), 1.0, COLORS.white);
        board.fillBox(f.box(0.10, 0.33, 0.28, 0.14), [56, 189, 248]);
        board.fillBox(f.box(0.62, 0.33, 0.28, 0.14), [56, 189, 248]);
        board.fillPill(f.box(0.38, 0.28, 0.24, 0.24), 2, [226, 232, 240]);
        board.fillOval(f.ux(0.50), f.vy(1.02), 22, 9.2, [21, 128, 61]);
        board.strokeRing(f.ux(0.50), f.vy(0.62), 4.6, [134, 239, 172], 1.1);
        break;
      case 'somalia_sm':
        board.fillGradBox(rect, [14, 116, 144], [2, 132, 199]);
        board.fillDisc(f.ux(0.50), f.vy(0.50), 13.6, COLORS.white);
        board.fillBox(f.box(0.44, 0.26, 0.125, 0.48), [21, 128, 61]);
        board.fillBox(f.box(0.26, 0.44, 0.48, 0.125), [21, 128, 61]);
        board.fillDisc(f.ux(0.79), f.vy(0.24), 4.0, [250, 204, 21]);
        break;
      case 'algeria_sm':
        board.fillBox(f.box(0, 0, 0.5, 1), [21, 128, 61]);
        board.fillBox(f.box(0.5, 0, 0.5, 1), [241, 245, 249]);
        board.fillPill(f.box(0.18, 0.42, 0.64, 0.43), 2, COLORS.navy);
        board.fillBox(f.box(0.30, 0.50, 0.40, 0.06), COLORS.gold);
        const slip = f.box(0.35, 0.16, 0.30, 0.34);
        board.fillBox(slip, COLORS.white);
        board.frameBox(slip, COLORS.navy, 1.0);
        board.fillDisc(f.ux(0.50), f.vy(0.33), 2.7, COLORS.crimson);
        break;
      case 'bitcoin_sm':
        board.fillGradBox(rect, [17, 24, 39], [31, 41, 55]);
        board.fillDisc(f.ux(0.34), f.vy(0.34), 8.8, [245, 158, 11]);
        drawLineFit(board, 'B', f.ux(0.21), f.vy(0.20), 10, { size: 10.4, minSize: 8.6, color: COLORS.white, weight: 1.85, align: 'center', tag: 'btc' });
        f.chain([[0.13, 0.70], [0.38, 0.60], [0.55, 0.74], [0.84, 0.85]], [248, 113, 113], 2.2);
        f.poly([[0.89, 0.88], [0.71, 0.85], [0.84, 0.71]], [248, 113, 113]);
        break;
    }
  });
  board.frameBox(rect, COLORS.ruleStrong, 1);
}

// ============================================================================
// 6. EIGHT-BAND CALM BROADSHEET COMPOSITOR (EXACT 1024 x 1024 PIXEL BUDGET)
// ============================================================================

const CANVAS_W = 1024;
const CANVAS_H = 1024;
const PAGE_MARGIN = 16;
const BODY_W = CANVAS_W - PAGE_MARGIN * 2; // 992

function paintBroadsheet(board: PixelBoard, tally: EditionTally): void {
  const tierSummaryDot = `${tally.byTier.OFFICIAL} OFF • ${tally.byTier.CONFIRMED} CONF • ${tally.byTier.REPORTED} RPT • ${tally.byTier.CLAIM} CLM`;
  const tierSummarySlash = `${tally.byTier.OFFICIAL} OFF / ${tally.byTier.CONFIRMED} CONF / ${tally.byTier.REPORTED} RPT / ${tally.byTier.CLAIM} CLM / 0 UNV`;

  // --------------------------------------------------------------------------
  // Band 1: Masthead + Dominant Gold Date Banner + Strapline (y = 8..80)
  // --------------------------------------------------------------------------
  const topBar = makeRect(PAGE_MARGIN, 8, BODY_W, 17);
  board.fillBox(topBar, COLORS.navy);
  drawLineFit(board, 'THE WORLD IN ONE DAY', topBar.x + 9, topBar.y + 3.4, 210, {
    size: 10.0, minSize: 8.8, color: COLORS.white, weight: 1.85, tag: 'm-t',
  });
  drawLineFit(
    board,
    `ZERO PRE-13 NOV • ${REGIONS.length} REGIONS • ${tally.scenes} SCENES • ${BEATS.length} BEATS`,
    topBar.x + 224,
    topBar.y + 4.4,
    385,
    { size: 7.9, minSize: 7.0, color: COLORS.gold, weight: 1.4, align: 'center', tag: 'm-c' },
  );
  drawLineFit(
    board,
    `${tally.stories} STORIES: ${tierSummaryDot}`,
    topBar.x + BODY_W - 365,
    topBar.y + 4.4,
    356,
    { size: 8.0, minSize: 7.0, color: COLORS.white, weight: 1.45, align: 'right', tag: 'm-r' },
  );

  // Full-width dominant gold date banner (high contrast ink on warm archival gold)
  const dateBanner = makeRect(PAGE_MARGIN, 26, BODY_W, 35);
  board.fillBox(dateBanner, COLORS.gold);
  board.fillBox(makeRect(dateBanner.x, dateBanner.y, dateBanner.w, 1.8), COLORS.navy);
  board.fillBox(makeRect(dateBanner.x, dateBanner.y + dateBanner.h - 1.8, dateBanner.w, 1.8), COLORS.navy);
  // Subtle broadsheet flanking rules framing the centered date
  board.fillBox(makeRect(dateBanner.x + 14, dateBanner.y + 16.5, 172, 1.2), COLORS.navy, 0.55);
  board.fillBox(makeRect(dateBanner.x + 14, dateBanner.y + 19.2, 172, 0.7), COLORS.navy, 0.35);
  board.fillBox(makeRect(dateBanner.x + dateBanner.w - 186, dateBanner.y + 16.5, 172, 1.2), COLORS.navy, 0.55);
  board.fillBox(makeRect(dateBanner.x + dateBanner.w - 186, dateBanner.y + 19.2, 172, 0.7), COLORS.navy, 0.35);
  drawLineFit(board, 'SATURDAY, 28 NOVEMBER 2026', dateBanner.x + 195, dateBanner.y + 5.2, dateBanner.w - 390, {
    size: 25.0, minSize: 21.0, color: COLORS.ink, weight: 2.05, sx: 1.06, minSx: 0.94, track: 0.055, align: 'center', tag: 'r-date',
  });

  const strap = makeRect(PAGE_MARGIN, 63, BODY_W, 17);
  board.fillBox(strap, COLORS.panel);
  board.frameBox(strap, COLORS.rule, 1);
  drawLineFit(
    board,
    'TOP 3 TODAY: RUSSIA CLAIMS 1,246 DRONES DOWNED • AFGHAN SCHOOL BLAST KILLS 10 • TAIWAN VOTES IN 22 RACES',
    strap.x + 10,
    strap.y + 4.2,
    strap.w - 20,
    { size: 8.9, minSize: 7.5, color: COLORS.ink, weight: 1.5, align: 'center', tag: 'm-s' },
  );

  // --------------------------------------------------------------------------
  // Band 2: The Day in Numbers — Sat 28 Nov Only (y = 88..150)
  // --------------------------------------------------------------------------
  const b2Y = 88;
  board.fillBox(makeRect(PAGE_MARGIN, b2Y + 3.8, 16, 2), COLORS.navy);
  drawLineFit(board, 'THE DAY IN NUMBERS — SATURDAY 28 NOV ONLY', PAGE_MARGIN + 22, b2Y, BODY_W - 24, {
    size: 8.5, minSize: 7.5, color: COLORS.navy, weight: 1.65, tag: 'n-eye',
  });

  const numTiles = splitColumns(makeRect(PAGE_MARGIN, b2Y + 11, BODY_W, 51), 6, 8);
  for (let i = 0; i < NUMBER_CARDS.length; i++) {
    const item = NUMBER_CARDS[i];
    const r = numTiles[i];
    board.fillPill(r, 3, COLORS.card);
    board.strokePill(r, 3, COLORS.rule, 1);
    board.fillBox(makeRect(r.x + 1, r.y + 1, r.w - 2, 2.8), item.hue);
    drawLineFit(board, item.figure, r.x + 10, r.y + 5.2, r.w - 20, {
      size: 16.0, minSize: 14.2, color: item.hue, weight: 1.85, sx: 1.0, minSx: 0.94, align: 'center', tag: `n-f-${i}`,
    });
    drawLineFit(board, item.title, r.x + 6, r.y + 28.4, r.w - 12, {
      size: 8.2, minSize: 7.2, color: COLORS.ink, weight: 1.55, align: 'center', tag: `n-t-${i}`,
    });
    drawLineFit(board, item.note, r.x + 6, r.y + 39.8, r.w - 12, {
      size: 7.2, minSize: 6.4, color: COLORS.muted, weight: 1.15, align: 'center', tag: `n-s-${i}`,
    });
  }

  // --------------------------------------------------------------------------
  // Band 3: Hard-News Hero Triptych (y = 159..323)
  // --------------------------------------------------------------------------
  const heroCols = splitColumns(makeRect(PAGE_MARGIN, 159, BODY_W, 164), 3, 8);
  for (let i = 0; i < HERO_DECK.length; i++) {
    const h = HERO_DECK[i];
    const reg = REGION_BY_ID.get(h.region)!;
    const r = heroCols[i];
    board.fillPill(r, 3, COLORS.card);
    board.strokePill(r, 3, COLORS.rule, 1);
    board.fillBox(makeRect(r.x + 1, r.y + 1, r.w - 2, 3.0), reg.color);

    const pw = drawStatusTag(board, h.tier, r.x + r.w - 6, r.y + 5.0, 10.0, 6.5);
    drawLineFit(board, `${h.region} • ${h.beat.toUpperCase()}`, r.x + 7, r.y + 6.0, r.w - pw - 18, {
      size: 8.3, minSize: 7.3, color: reg.color, weight: 1.6, tag: `h-k-${i}`,
    });
    drawHeroArt(board, h.art, makeRect(r.x + 6, r.y + 17.0, r.w - 12, 84));
    drawLineFit(board, h.hed, r.x + 7, r.y + 105.5, r.w - 14, {
      size: 15.2, minSize: 12.2, color: COLORS.ink, weight: 1.88, minSx: 0.85, tag: `h-h-${i}`,
    });
    drawTextBox(board, `${h.dek} — ${h.src}`, makeRect(r.x + 7, r.y + 124.2, r.w - 14, 23.5), {
      maxSize: 9.2, minSize: 7.8, maxLines: 2, leading: 1.24, color: COLORS.body, weight: 1.15, minSx: 0.86, tag: `h-d-${i}`,
    });
    drawLineFit(board, h.also, r.x + 7, r.y + 150.8, r.w - 14, {
      size: 7.4, minSize: 6.5, color: COLORS.muted, weight: 1.1, tag: `h-c-${i}`,
    });
  }

  // --------------------------------------------------------------------------
  // Band 4: World Map + 12 Region Pills + DATE CHECK & Badge Legend (y = 333..427)
  // --------------------------------------------------------------------------
  const b4Left = makeRect(PAGE_MARGIN, 333, 590, 94);
  const b4Right = makeRect(PAGE_MARGIN + 600, 333, BODY_W - 600, 94);

  board.fillPill(b4Left, 3, COLORS.card);
  board.strokePill(b4Left, 3, COLORS.rule, 1);

  const mapRect = makeRect(b4Left.x + 6, b4Left.y + 6, 216, 82);
  board.fillBox(mapRect, COLORS.ocean);
  board.withClip(mapRect, () => {
    board.strokeChain([[mapRect.x, mapRect.y + mapRect.h * 0.5], [mapRect.x + mapRect.w, mapRect.y + mapRect.h * 0.5]], [200, 218, 232], 0.8);
    board.strokeChain([[mapRect.x + mapRect.w * 0.5, mapRect.y], [mapRect.x + mapRect.w * 0.5, mapRect.y + mapRect.h]], [200, 218, 232], 0.8);
    const toMap = (lo: number, la: number): Vec2 => [
      mapRect.x + ((lo + 180) / 360) * mapRect.w,
      mapRect.y + ((90 - la) / 180) * mapRect.h,
    ];
    for (const shape of LAND_OUTLINES) {
      const pts = shape.map(([lo, la]) => toMap(lo, la));
      board.fillPolygon(pts, COLORS.land);
      board.strokeChain(pts, COLORS.coast, 0.7, 0.85, true);
    }
    for (const reg of REGIONS) {
      const [px, py] = toMap(reg.lon, reg.lat);
      board.fillDisc(px, py, 5.4, COLORS.white);
      board.fillDisc(px, py, 4.4, reg.color);
      paintRun(board, String(tally.byRegion.get(reg.id) ?? 0), px, py - 3.0, 6.2, COLORS.white, 1.5, 0.96, 0.02, 'center');
    }
  });
  board.frameBox(mapRect, COLORS.ruleStrong, 1);

  const pillsArea = makeRect(mapRect.x + mapRect.w + 9, b4Left.y + 18.5, b4Left.w - mapRect.w - 22, 69);
  drawLineFit(board, `STORIES BY REGION (${REGIONS.length} REGIONS • ${tally.stories} STORIES)`, pillsArea.x, b4Left.y + 5.5, pillsArea.w, {
    size: 8.2, minSize: 7.2, color: COLORS.navy, weight: 1.6, tag: 'reg-h',
  });
  for (let i = 0; i < REGIONS.length; i++) {
    const reg = REGIONS[i];
    const cell = gridCell(pillsArea, i % 3, Math.floor(i / 3), 3, 4, 6, 3.5);
    board.fillPill(cell, 3.2, COLORS.ground);
    board.strokePill(cell, 3.2, reg.color, 0.95, 0.75);
    board.fillDisc(cell.x + 6.5, cell.y + cell.h * 0.5, 2.5, reg.color);
    drawLineFit(board, reg.name, cell.x + 12, cell.y + 3.4, cell.w - 28, {
      size: 7.6, minSize: 6.6, color: COLORS.ink, weight: 1.35, tag: `rp-${i}`,
    });
    drawLineFit(board, String(tally.byRegion.get(reg.id) ?? 0), cell.x + cell.w - 15, cell.y + 3.4, 11, {
      size: 7.8, minSize: 6.8, color: reg.color, weight: 1.7, align: 'right', tag: `rc-${i}`,
    });
  }

  // Right panel: DATE CHECK (Pre-28 + Sun 29 exclusions) + 4-Tier Badge Legend
  board.fillPill(b4Right, 3, COLORS.dateBg);
  board.strokePill(b4Right, 3, COLORS.ruleStrong, 1);
  board.fillBox(makeRect(b4Right.x + 1, b4Right.y + 1, 4, b4Right.h - 2), COLORS.navy);

  drawLineFit(board, 'DATE CHECK • SAT 28 NOV 2026 ONLY • ZERO PRE-13 NOV', b4Right.x + 10, b4Right.y + 4.2, b4Right.w - 16, {
    size: 8.0, minSize: 7.0, color: COLORS.navy, weight: 1.65, tag: 'dc-h',
  });
  for (let i = 0; i < EXCLUDED_PRE28.length; i++) {
    drawLineFit(board, EXCLUDED_PRE28[i], b4Right.x + 10, b4Right.y + 16.0 + i * 9.5, b4Right.w - 16, {
      size: 7.1, minSize: 6.3, color: COLORS.body, weight: 1.12, minSx: 0.85, tag: `dc-p-${i}`,
    });
  }
  drawLineFit(board, EXCLUDED_SUN29, b4Right.x + 10, b4Right.y + 45.2, b4Right.w - 16, {
    size: 7.1, minSize: 6.3, color: COLORS.navy, weight: 1.45, minSx: 0.84, tag: 'dc-sun29',
  });

  const keyY = b4Right.y + 58.6;
  board.fillBox(makeRect(b4Right.x + 10, keyY - 3.0, b4Right.w - 18, 0.8), COLORS.ruleStrong);
  let kx = b4Right.x + 10;
  for (const tk of ['OFFICIAL', 'CONFIRMED', 'REPORTED', 'CLAIM'] as const) {
    const st = TIERS[tk];
    const pw = Math.ceil(measureRun(st.tag, 6.1, 0.94, 0.04) + 7.2);
    board.fillPill(makeRect(kx, keyY, pw, 10.4), 2.2, st.bg);
    paintRun(board, st.tag, kx + pw * 0.5, keyY + 2.1, 6.1, st.fg, 1.35, 0.94, 0.04, 'center');
    kx += pw + 4;
  }
  drawLineFit(board, '0 UNVERIFIED', kx + 2, keyY + 1.8, b4Right.x + b4Right.w - kx - 8, {
    size: 7.2, minSize: 6.4, color: COLORS.navy, weight: 1.5, align: 'right', tag: 'dc-u',
  });
  for (let i = 0; i < BADGE_LEGEND_LINES.length; i++) {
    drawLineFit(board, BADGE_LEGEND_LINES[i], b4Right.x + 10, b4Right.y + 72.0 + i * 9.5, b4Right.w - 16, {
      size: 6.9, minSize: 6.2, color: COLORS.body, weight: 1.18, minSx: 0.86, tag: `dc-leg-${i}`,
    });
  }

  // --------------------------------------------------------------------------
  // Band 5: 14 Illustrated Reports (300px-readable ALL CAPS headlines + sources) + Coverage by Beat (y = 437..689)
  // --------------------------------------------------------------------------
  const b5Y = 437;
  board.fillBox(makeRect(PAGE_MARGIN, b5Y + 3.8, 16, 2), COLORS.navy);
  drawLineFit(board, 'FEATURED ILLUSTRATED REPORTS — 14 SCENES ACROSS ALL 12 REGIONS & 10 BEATS', PAGE_MARGIN + 22, b5Y, BODY_W - 24, {
    size: 8.5, minSize: 7.5, color: COLORS.navy, weight: 1.65, tag: 's-eye',
  });

  const sceneGrid = makeRect(PAGE_MARGIN, b5Y + 12, BODY_W, 240); // 3 x 76 + 2 x 6 = 240
  for (let i = 0; i < FEATURE_DECK.length; i++) {
    const s = FEATURE_DECK[i];
    const reg = REGION_BY_ID.get(s.region)!;
    const cell = gridCell(sceneGrid, i % 5, Math.floor(i / 5), 5, 3, 6, 6);
    board.fillPill(cell, 2.8, COLORS.card);
    board.strokePill(cell, 2.8, COLORS.rule, 1);
    board.fillBox(makeRect(cell.x + 1, cell.y + 1, cell.w - 2, 2.2), reg.color);

    const pw = drawStatusTag(board, s.tier, cell.x + cell.w - 4.5, cell.y + 3.8, 9.2, 6.0);
    drawLineFit(board, `${s.region} • ${s.beat.toUpperCase()}`, cell.x + 5.5, cell.y + 4.8, cell.w - pw - 13, {
      size: 7.1, minSize: 6.3, color: reg.color, weight: 1.55, tag: `st-${i}`,
    });

    drawSmallArt(board, s.art, makeRect(cell.x + 5.5, cell.y + 15.0, 39, 39));
    drawTextBox(board, s.hed, makeRect(cell.x + 48.5, cell.y + 14.0, cell.w - 53.5, 41.0), {
      maxSize: 13.6,
      minSize: 10.4,
      maxLines: 2,
      leading: 1.28,
      color: COLORS.ink,
      weight: 1.74,
      sx: 0.96,
      minSx: 0.85,
      track: 0.052,
      vAlign: 'middle',
      tag: `sh-${i}`,
    });

    board.fillBox(makeRect(cell.x + 5.5, cell.y + 57.5, cell.w - 11, 0.7), COLORS.panel);
    drawLineFit(board, `${s.sub} — ${s.src}`, cell.x + 5.5, cell.y + 60.6, cell.w - 11, {
      size: 7.9, minSize: 6.6, color: COLORS.body, weight: 1.12, minSx: 0.84, tag: `sd-${i}`,
    });
  }

  // Slot 15: Coverage by Beat (10 beats, spacious 9.5px pitch -> zero overlap)
  const beatBox = gridCell(sceneGrid, 4, 2, 5, 3, 6, 6);
  board.fillPill(beatBox, 2.8, COLORS.panel);
  board.strokePill(beatBox, 2.8, COLORS.navy, 1);
  board.fillBox(makeRect(beatBox.x + 1, beatBox.y + 1, beatBox.w - 2, 12.2), COLORS.navy);
  drawLineFit(board, `COVERAGE BY BEAT (${BEATS.length})`, beatBox.x + 5, beatBox.y + 3.0, beatBox.w - 10, {
    size: 7.7, minSize: 6.8, color: COLORS.gold, weight: 1.55, align: 'center', tag: 'bt-h',
  });

  const bColW = (beatBox.w - 16) / 2;
  for (let i = 0; i < BEATS.length; i++) {
    const bm = BEATS[i];
    const col = i < 5 ? 0 : 1;
    const row = i % 5;
    const ix = beatBox.x + 6 + col * (bColW + 4);
    const iy = beatBox.y + 15.8 + row * 9.5;
    board.fillBox(makeRect(ix, iy + 1.3, 3.2, 4.4), bm.color);
    drawLineFit(board, bm.id, ix + 5.5, iy, bColW - 18, {
      size: 6.9, minSize: 6.2, color: COLORS.ink, weight: 1.3, tag: `bm-${i}`,
    });
    drawLineFit(board, String(tally.byBeat.get(bm.id) ?? 0), ix + bColW - 12, iy, 11, {
      size: 7.1, minSize: 6.3, color: bm.color, weight: 1.7, align: 'right', tag: `bc-${i}`,
    });
  }
  board.fillBox(makeRect(beatBox.x + 6, beatBox.y + 64.0, beatBox.w - 12, 0.7), COLORS.ruleStrong);
  drawLineFit(board, `MAX BEAT ${tally.maxBeatPct.toFixed(1)}% (<20% CAP)`, beatBox.x + 5, beatBox.y + 66.2, beatBox.w - 10, {
    size: 6.8, minSize: 6.1, color: COLORS.navy, weight: 1.45, align: 'center', tag: 'bt-f',
  });

  // --------------------------------------------------------------------------
  // Band 6: 23 Wire Dispatches (de-cluttered: no beat emblems, generous gaps, all sourced) + Honest Audit Box (y = 699..941)
  // --------------------------------------------------------------------------
  const b6Y = 699;
  board.fillBox(makeRect(PAGE_MARGIN, b6Y + 3.8, 16, 2), COLORS.navy);
  drawLineFit(
    board,
    `GLOBAL WIRE BRIEFS — ${WIRE_DECK.length} SATURDAY 28 NOV DISPATCHES (EVERY ITEM SOURCED)`,
    PAGE_MARGIN + 22,
    b6Y,
    BODY_W - 24,
    { size: 8.5, minSize: 7.5, color: COLORS.navy, weight: 1.65, tag: 'w-eye' },
  );

  const wireGrid = makeRect(PAGE_MARGIN, b6Y + 12, BODY_W, 230); // 6 x 35 + 5 x 4 = 230
  for (let i = 0; i < WIRE_DECK.length; i++) {
    const w = WIRE_DECK[i];
    const reg = REGION_BY_ID.get(w.region)!;
    const cell = gridCell(wireGrid, i % 4, Math.floor(i / 4), 4, 6, 7, 4);
    board.fillPill(cell, 2.4, COLORS.card);
    board.strokePill(cell, 2.4, COLORS.rule, 0.95);
    board.fillBox(makeRect(cell.x + 1, cell.y + 1, 2.6, cell.h - 2), reg.color);

    const pw = drawStatusTag(board, w.tier, cell.x + cell.w - 4.5, cell.y + 2.3, 8.6, 5.7);
    drawLineFit(board, `${w.region} • ${w.beat.toUpperCase()}`, cell.x + 7.5, cell.y + 3.1, cell.w - pw - 16, {
      size: 6.9, minSize: 6.2, color: reg.color, weight: 1.5, tag: `wt-${i}`,
    });
    drawLineFit(board, w.hed, cell.x + 7.5, cell.y + 12.8, cell.w - 13, {
      size: 8.9, minSize: 7.7, color: COLORS.ink, weight: 1.62, minSx: 0.85, tag: `wh-${i}`,
    });
    drawLineFit(board, `${w.sub} — ${w.src}`, cell.x + 7.5, cell.y + 23.8, cell.w - 13, {
      size: 7.7, minSize: 6.7, color: COLORS.body, weight: 1.08, minSx: 0.85, tag: `wd-${i}`,
    });
  }

  // Slot 24: Honest Status Badge Audit (computed strictly from tally)
  const audBox = gridCell(wireGrid, 3, 5, 4, 6, 7, 4);
  board.fillPill(audBox, 2.4, COLORS.panel);
  board.strokePill(audBox, 2.4, COLORS.navy, 1);
  board.fillBox(makeRect(audBox.x + 1, audBox.y + 1, audBox.w - 2, 10.6), COLORS.navy);
  drawLineFit(board, `STATUS BADGE AUDIT (${tally.stories} STORIES)`, audBox.x + 5, audBox.y + 2.2, audBox.w - 10, {
    size: 7.3, minSize: 6.4, color: COLORS.gold, weight: 1.55, align: 'center', tag: 'au-h',
  });

  const audTiers: ReadonlyArray<readonly [string, number, RgbTuple]> = [
    ['OFF', tally.byTier.OFFICIAL, TIERS.OFFICIAL.bg],
    ['CONF', tally.byTier.CONFIRMED, TIERS.CONFIRMED.bg],
    ['RPT', tally.byTier.REPORTED, TIERS.REPORTED.bg],
    ['CLM', tally.byTier.CLAIM, TIERS.CLAIM.bg],
  ];
  const aSegW = (audBox.w - 12) / 4;
  for (let i = 0; i < audTiers.length; i++) {
    const [lbl, cnt, col] = audTiers[i];
    const ix = audBox.x + 6 + i * aSegW;
    board.fillDisc(ix + 3.5, audBox.y + 16.8, 2.4, col);
    drawLineFit(board, `${cnt} ${lbl}`, ix + 8, audBox.y + 13.4, aSegW - 9, {
      size: 7.4, minSize: 6.6, color: COLORS.ink, weight: 1.55, tag: `au-${i}`,
    });
  }
  board.fillBox(makeRect(audBox.x + 6, audBox.y + 23.0, audBox.w - 12, 0.7), COLORS.ruleStrong);
  drawLineFit(board, `0 UNVERIFIED • ${tally.sourced}/${tally.stories} BADGED & SOURCED`, audBox.x + 6, audBox.y + 25.0, audBox.w - 12, {
    size: 6.9, minSize: 6.2, color: COLORS.navy, weight: 1.4, align: 'center', tag: 'au-f',
  });

  // --------------------------------------------------------------------------
  // Band 7: Saturday 28 Nov UTC Timeline (y = 949..990)
  // --------------------------------------------------------------------------
  const b7 = makeRect(PAGE_MARGIN, 949, BODY_W, 41);
  board.fillPill(b7, 3, COLORS.panel);
  board.strokePill(b7, 3, COLORS.ruleStrong, 1);
  board.fillBox(makeRect(b7.x + 1, b7.y + 1, b7.w - 2, 10.0), COLORS.navy);
  drawLineFit(board, 'SATURDAY 28 NOV 2026 — THE DAY IN UTC', b7.x + 9, b7.y + 2.2, 420, {
    size: 7.3, minSize: 6.5, color: COLORS.white, weight: 1.55, tag: 'tl-h',
  });
  drawLineFit(board, '* = approx. UTC', b7.x + b7.w - 130, b7.y + 2.3, 120, {
    size: 7.0, minSize: 6.3, color: COLORS.gold, weight: 1.35, align: 'right', tag: 'tl-n',
  });

  const axisY = b7.y + 26.0;
  const x0 = b7.x + 78;
  const x1 = b7.x + b7.w - 78;
  board.strokeChain([[x0, axisY], [x1, axisY]], COLORS.navy, 1.7);
  for (let i = 0; i < CLOCK_NODES.length; i++) {
    const [utc, lbl] = CLOCK_NODES[i];
    const nx = x0 + ((x1 - x0) * i) / (CLOCK_NODES.length - 1);
    drawLineFit(board, utc, nx - 44, b7.y + 13.6, 88, {
      size: 7.9, minSize: 7.0, color: COLORS.navy, weight: 1.75, align: 'center', tag: `tl-t-${i}`,
    });
    board.fillDisc(nx, axisY, 3.8, COLORS.white);
    board.fillDisc(nx, axisY, 2.8, COLORS.navy);
    board.fillDisc(nx, axisY, 1.2, COLORS.gold);
    drawLineFit(board, lbl, nx - 74, b7.y + 31.2, 148, {
      size: 7.9, minSize: 7.0, color: COLORS.ink, weight: 1.4, align: 'center', tag: `tl-l-${i}`,
    });
  }

  // --------------------------------------------------------------------------
  // Band 8: Sources & Honest Programmatic Audit Footer (y = 996..1020)
  // --------------------------------------------------------------------------
  const b8Y = 996;
  board.fillBox(makeRect(PAGE_MARGIN, b8Y, BODY_W, 1.4), COLORS.ink);
  drawLineFit(
    board,
    'Sources (40/40 cards attributed): AP, Reuters, AFP, CBS News, PBS, The Guardian, Xinhua, WashPost, LA Times, Al Jazeera, ITLOS, USGS, MSF, Concacaf, CONMEBOL, Saab, Korea Herald, Kompas & agencies.',
    PAGE_MARGIN + 2,
    b8Y + 4.4,
    BODY_W - 4,
    { size: 7.6, minSize: 6.6, color: COLORS.ink, weight: 1.18, minSx: 0.86, align: 'center', tag: 'ft-src' },
  );
  drawLineFit(
    board,
    `SATURDAY, 28 NOVEMBER 2026 • ${tally.stories} STORIES • ${REGIONS.length} REGIONS • ${tally.scenes} SCENES (3+14) • ${BEATS.length} BEATS • ${tierSummarySlash}`,
    PAGE_MARGIN + 2,
    b8Y + 15.2,
    BODY_W - 4,
    { size: 7.6, minSize: 6.6, color: COLORS.muted, weight: 1.35, align: 'center', tag: 'ft-tot' },
  );
}

function buildAlphabetStripPng(): Buffer {
  const sw = 1024;
  const sh = 520;
  const b = new PixelBoard(sw, sh, COLORS.card);
  b.fillBox(makeRect(0, 0, sw, 42), COLORS.navy);
  paintRun(b, 'BEZIER LATIN GLYPH AUDIT STRIP — REV3 (ZERO CYRILLIC INVERSIONS)', 24, 12, 17, COLORS.white, 1.7);

  paintRun(b, 'UPPERCASE (28px):', 24, 58, 12, COLORS.navy, 1.5);
  paintRun(b, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 24, 78, 28, COLORS.ink, 1.5, 1.0, 0.07);

  paintRun(b, 'LOWERCASE (28px) — AUDITED BEZIER ARCHES h m n r & u f g j:', 24, 128, 12, COLORS.navy, 1.5);
  paintRun(b, 'abcdefghijklmnopqrstuvwxyz', 24, 148, 28, COLORS.ink, 1.5, 1.0, 0.08);

  paintRun(b, 'DIGITS & SYMBOLS (26px):', 24, 200, 12, COLORS.navy, 1.5);
  paintRun(b, '0123456789  $ € £ % & ( ) [ ] ! ? : ; , . - — • / + = ~ *', 24, 220, 26, COLORS.ink, 1.5, 1.0, 0.06);

  b.fillBox(makeRect(24, 268, sw - 48, 1.5), COLORS.ruleStrong);
  paintRun(b, 'CRITICAL ARCH TEST WORDS (21px):', 24, 280, 12, COLORS.crimson, 1.6);
  paintRun(b, 'humanitarian  morning  northern  number  Myanmar  harmonium  running', 24, 302, 21, COLORS.ink, 1.5, 1.0, 0.05);
  paintRun(b, 'SAUDI DOWNS HOUTHI RIYADH MISSILE  •  Canada beats Panama 4-0 — Concacaf', 24, 340, 18, COLORS.body, 1.35, 1.0, 0.045);

  b.fillBox(makeRect(24, 378, sw - 48, 1.5), COLORS.ruleStrong);
  paintRun(b, 'BROADSHEET SIZES (14px / 11px / 9px):', 24, 390, 12, COLORS.navy, 1.5);
  paintRun(b, '14px: The quick brown fox jumps over 1,246 humming drones & marching men in Myanmar.', 24, 412, 14, COLORS.ink, 1.5, 1.0, 0.045);
  paintRun(b, '11px: Strikes hit Sanaa (13+ hurt) & Mokha plant — Xinhua • Sat outrage; 17 MSF dead total — MSF.', 24, 440, 11, COLORS.ink, 1.45, 1.0, 0.04);
  paintRun(b, ' 9px: abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789 $59.5K €450M Iraq & Kazakhstan', 24, 468, 9, COLORS.body, 1.2, 1.0, 0.04);

  b.frameBox(insetRect(makeRect(0, 0, sw, sh), 4), COLORS.navy, 2);
  return encodePngRgb(b.buf, sw, sh);
}

// ============================================================================
// 7. DETERMINISTIC ADAPTIVE LOSSLESS PNG-24 WRITER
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
// 8. CLI ENTRYPOINT & DETERMINISTIC AUDIT OUTPUT
// ============================================================================

function execute(): void {
  if (process.env.ALPHABET_STRIP === '1') {
    const dir = process.env.MAKEFUN_OUTPUT_DIR || '/home/hatch/workspace/makefun/work/news-image-20261128-rev3';
    fs.mkdirSync(dir, { recursive: true });
    const outFile = path.join(dir, 'alphabet-strip.png');
    const buf = buildAlphabetStripPng();
    fs.writeFileSync(outFile, buf);
    console.log(`ALPHABET_STRIP ${outFile} | ${buf.length} bytes | unsupported=${AUDIT.unsupported}`);
    if (AUDIT.unsupported > 0) throw new Error(`Unsupported glyphs in strip: ${AUDIT.unsupported}`);
    return;
  }

  const tally = tallyEdition();
  const board = new PixelBoard(CANVAS_W, CANVAS_H, COLORS.ground);
  paintBroadsheet(board, tally);

  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'entry.png');
  const png = encodePngRgb(board.buf, CANVAS_W, CANVAS_H);
  fs.writeFileSync(outFile, png);

  const regLog = REGIONS.map((r) => `${r.id}=${tally.byRegion.get(r.id)}`).join(' ');
  const beatLog = BEATS.map((b) => `${b.id}=${tally.byBeat.get(b.id)}`).join(' ');
  console.log(`RENDERED ${outFile} | ${CANVAS_W}x${CANVAS_H} RGB8 | ${png.length} bytes (${(png.length / 1024).toFixed(1)} KiB)`);
  console.log(
    `COUNTS: stories=${tally.stories} regions=${REGIONS.length} scenes=${tally.scenes} beats=${BEATS.length} sourced=${tally.sourced} maxBeat=${tally.maxBeatPct.toFixed(1)}% official=${tally.byTier.OFFICIAL} confirmed=${tally.byTier.CONFIRMED} reported=${tally.byTier.REPORTED} claim=${tally.byTier.CLAIM} unverified=0 clipped=${AUDIT.clipped} unsupported=${AUDIT.unsupported}`,
  );
  console.log(`REGIONS: ${regLog}`);
  console.log(`BEATS: ${beatLog}`);
  if (AUDIT.clipNotes.length > 0) console.log(`CLIP_LOG:\n${AUDIT.clipNotes.join('\n')}`);
  if (png.length > 1048576) throw new Error(`PNG ${png.length} bytes exceeds 1 MiB ceiling`);
  if (AUDIT.clipped > 0 || AUDIT.unsupported > 0) throw new Error(`Audit failed: clipped=${AUDIT.clipped}, unsupported=${AUDIT.unsupported}`);
}

execute();
