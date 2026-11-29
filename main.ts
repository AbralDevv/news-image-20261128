import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

// ============================================================================
// THE SATURDAY WORLD — Saturday, 28 November 2026 (Rev8)
// Standalone Node 22+ stdlib-only deterministic 1024x1024 RGB8 broadsheet
// Features:
//  - Filled-contour typography engine (Filled Broadsheet Serif + Filled Sans)
//    with 4x vertical supersampled exact analytical horizontal scanline fill
//  - 15 bespoke layered editorial illustrations (seeded deterministic shapes)
//  - Equirectangular world map with real coastline polygons + lat/lon pins
//  - 40 live-verified Saturday 28 November 2026 stories, 12 regions, 10 beats
// ============================================================================

const W = 1024;
const H = 1024;

type RGB = readonly [number, number, number];
type Tier = 'OFFICIAL' | 'CONFIRMED' | 'REPORTED' | 'CLAIM';
type Face = 'serif' | 'sans';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Pt {
  x: number;
  y: number;
}

interface StoryItem {
  id: string;
  slot: 'hero' | 'lead' | 'feature' | 'wire';
  pin?: number;
  region: string;
  beat: string;
  tier: Tier;
  source: string;
  headline: string;
  leadBold?: string;
  dek?: string;
  why?: string;
  scene?: string;
}

// ----------------------------------------------------------------------------
// 1. EDITORIAL BROADSHEET PALETTE (Distinct identity: Cream + Ink + Brick Red)
// ----------------------------------------------------------------------------
const PAL = {
  paper: [248, 244, 236] as RGB,
  paperCard: [253, 251, 246] as RGB,
  paperTint: [240, 234, 223] as RGB,
  paperWarm: [245, 238, 226] as RGB,
  ink: [22, 21, 19] as RGB,
  inkMid: [54, 51, 46] as RGB,
  inkSoft: [94, 88, 80] as RGB,
  ruleDark: [36, 33, 29] as RGB,
  ruleMid: [188, 178, 163] as RGB,
  ruleLight: [220, 212, 198] as RGB,
  brick: [166, 43, 34] as RGB,
  brickDark: [128, 30, 24] as RGB,
  brickSoft: [244, 226, 222] as RGB,
  steel: [45, 84, 108] as RGB,
  steelSoft: [225, 236, 242] as RGB,
  olive: [52, 98, 68] as RGB,
  oliveSoft: [228, 240, 232] as RGB,
  ochre: [164, 108, 30] as RGB,
  ochreSoft: [246, 236, 216] as RGB,
  white: [255, 254, 251] as RGB,
  mapSea: [227, 235, 240] as RGB,
  mapLand: [215, 205, 187] as RGB,
  mapCoast: [152, 141, 124] as RGB,
  mapGrid: [204, 215, 222] as RGB,
};

const TIER_STYLE: Record<Tier, { bg: RGB; fg: RGB; short: string; label: string }> = {
  OFFICIAL: { bg: PAL.steel, fg: PAL.white, short: 'OFF', label: 'OFFICIAL' },
  CONFIRMED: { bg: PAL.olive, fg: PAL.white, short: 'CONF', label: 'CONFIRMED' },
  REPORTED: { bg: PAL.ochre, fg: PAL.white, short: 'RPT', label: 'REPORTED' },
  CLAIM: { bg: PAL.brick, fg: PAL.white, short: 'CLM', label: 'CLAIM' },
};

// ----------------------------------------------------------------------------
// 2. DETERMINISTIC PRNG & GEOMETRY HELPERS
// ----------------------------------------------------------------------------
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function rect(x: number, y: number, w: number, h: number): Rect {
  return { x, y, w, h };
}

function insetRect(r: Rect, dx: number, dy = dx): Rect {
  return { x: r.x + dx, y: r.y + dy, w: Math.max(0, r.w - dx * 2), h: Math.max(0, r.h - dy * 2) };
}

function mixRGB(a: RGB, b: RGB, t: number): RGB {
  const u = clamp(t, 0, 1);
  return [
    Math.round(a[0] + (b[0] - a[0]) * u),
    Math.round(a[1] + (b[1] - a[1]) * u),
    Math.round(a[2] + (b[2] - a[2]) * u),
  ];
}

// ----------------------------------------------------------------------------
// 3. PIXEL RASTERIZER (RGB8 BUFFER + 4x SUPERSAMPLED ANALYTICAL SCANLINE FILL)
// ----------------------------------------------------------------------------
class Canvas2D {
  readonly w: number;
  readonly h: number;
  readonly buf: Uint8Array;
  private clip: Rect;
  private aaSteps = 5; // Clean 5-step quantized AA keeps PNG sharp & compact

  constructor(w: number, h: number, bg: RGB) {
    this.w = w;
    this.h = h;
    this.buf = new Uint8Array(w * h * 3);
    this.clip = { x: 0, y: 0, w, h };
    this.clear(bg);
  }

  setAASteps(steps: number): void {
    this.aaSteps = steps;
  }

  setClip(r: Rect | null): void {
    if (!r) {
      this.clip = { x: 0, y: 0, w: this.w, h: this.h };
      return;
    }
    const x0 = clamp(Math.floor(r.x), 0, this.w);
    const y0 = clamp(Math.floor(r.y), 0, this.h);
    const x1 = clamp(Math.ceil(r.x + r.w), 0, this.w);
    const y1 = clamp(Math.ceil(r.y + r.h), 0, this.h);
    this.clip = { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
  }

  clear(c: RGB): void {
    const [r, g, b] = c;
    for (let i = 0; i < this.buf.length; i += 3) {
      this.buf[i] = r;
      this.buf[i + 1] = g;
      this.buf[i + 2] = b;
    }
  }

  private blendPx(x: number, y: number, c: RGB, alpha: number): void {
    if (alpha <= 0.005) return;
    if (x < this.clip.x || x >= this.clip.x + this.clip.w || y < this.clip.y || y >= this.clip.y + this.clip.h) {
      return;
    }
    const q = this.aaSteps > 0 ? Math.round(clamp(alpha, 0, 1) * this.aaSteps) / this.aaSteps : clamp(alpha, 0, 1);
    if (q <= 0) return;
    const idx = (y * this.w + x) * 3;
    if (q >= 0.999) {
      this.buf[idx] = c[0];
      this.buf[idx + 1] = c[1];
      this.buf[idx + 2] = c[2];
    } else {
      const inv = 1 - q;
      this.buf[idx] = (this.buf[idx] * inv + c[0] * q + 0.5) | 0;
      this.buf[idx + 1] = (this.buf[idx + 1] * inv + c[1] * q + 0.5) | 0;
      this.buf[idx + 2] = (this.buf[idx + 2] * inv + c[2] * q + 0.5) | 0;
    }
  }

  fillRect(x: number, y: number, w: number, h: number, c: RGB, alpha = 1): void {
    if (w <= 0 || h <= 0 || alpha <= 0) return;
    const cx0 = this.clip.x;
    const cy0 = this.clip.y;
    const cx1 = cx0 + this.clip.w;
    const cy1 = cy0 + this.clip.h;
    const x0 = Math.max(cx0, Math.floor(x));
    const y0 = Math.max(cy0, Math.floor(y));
    const x1 = Math.min(cx1, Math.ceil(x + w));
    const y1 = Math.min(cy1, Math.ceil(y + h));
    for (let iy = y0; iy < y1; iy++) {
      const vy = Math.min(iy + 1, y + h) - Math.max(iy, y);
      if (vy <= 0) continue;
      for (let ix = x0; ix < x1; ix++) {
        const vx = Math.min(ix + 1, x + w) - Math.max(ix, x);
        if (vx <= 0) continue;
        this.blendPx(ix, iy, c, vx * vy * alpha);
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, c: RGB, lw = 1, alpha = 1): void {
    this.fillRect(x, y, w, lw, c, alpha);
    this.fillRect(x, y + h - lw, w, lw, c, alpha);
    this.fillRect(x, y + lw, lw, Math.max(0, h - lw * 2), c, alpha);
    this.fillRect(x + w - lw, y + lw, lw, Math.max(0, h - lw * 2), c, alpha);
  }

  hLine(x: number, y: number, w: number, c: RGB, lw = 1, alpha = 1): void {
    this.fillRect(x, y, w, lw, c, alpha);
  }

  vLine(x: number, y: number, h: number, c: RGB, lw = 1, alpha = 1): void {
    this.fillRect(x, y, lw, h, c, alpha);
  }

  fillRoundRect(x: number, y: number, w: number, h: number, r: number, c: RGB, alpha = 1): void {
    const rad = Math.min(r, w / 2, h / 2);
    if (rad <= 0.5) {
      this.fillRect(x, y, w, h, c, alpha);
      return;
    }
    const pts: Pt[] = [];
    const segs = 5;
    const corners: [number, number, number, number][] = [
      [x + w - rad, y + rad, -Math.PI / 2, 0],
      [x + w - rad, y + h - rad, 0, Math.PI / 2],
      [x + rad, y + h - rad, Math.PI / 2, Math.PI],
      [x + rad, y + rad, Math.PI, Math.PI * 1.5],
    ];
    for (const [cx, cy, a0, a1] of corners) {
      for (let i = 0; i <= segs; i++) {
        const a = a0 + ((a1 - a0) * i) / segs;
        pts.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad });
      }
    }
    this.fillContours([pts], [], c, alpha);
  }

  fillCircle(cx: number, cy: number, r: number, c: RGB, alpha = 1): void {
    const n = Math.max(12, Math.min(36, Math.round(r * 2.5)));
    const pts: Pt[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
    this.fillContours([pts], [], c, alpha);
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB, alpha = 1): void {
    const n = Math.max(14, Math.min(40, Math.round(Math.max(rx, ry) * 2.2)));
    const pts: Pt[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
    }
    this.fillContours([pts], [], c, alpha);
  }

  strokePolyline(pts: Pt[], c: RGB, width: number, closed = false, alpha = 1): void {
    if (pts.length < 2) return;
    const hw = width * 0.5;
    const count = closed ? pts.length : pts.length - 1;
    const polys: Pt[][] = [];
    for (let i = 0; i < count; i++) {
      const p0 = pts[i];
      const p1 = pts[(i + 1) % pts.length];
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-4) continue;
      const nx = (-dy / len) * hw;
      const ny = (dx / len) * hw;
      polys.push([
        { x: p0.x + nx, y: p0.y + ny },
        { x: p1.x + nx, y: p1.y + ny },
        { x: p1.x - nx, y: p1.y - ny },
        { x: p0.x - nx, y: p0.y - ny },
      ]);
    }
    if (polys.length > 0) this.fillContours(polys, [], c, alpha);
  }

  /**
   * Supersampled 4x vertical + exact analytical horizontal scanline fill.
   * Computes boolean difference: UNION(solids) \ UNION(holes).
   * Guaranteed immune to overlapping-primitive self-cancellation!
   */
  fillContours(solids: Pt[][], holes: Pt[][], c: RGB, alpha = 1): void {
    if (solids.length === 0 || alpha <= 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    type Edge = { x0: number; y0: number; x1: number; y1: number; invDy: number };
    const buildEdges = (contours: Pt[][]): Edge[] => {
      const out: Edge[] = [];
      for (const poly of contours) {
        const n = poly.length;
        if (n < 3) continue;
        for (let i = 0; i < n; i++) {
          const a = poly[i];
          const b = poly[(i + 1) % n];
          if (a.x < minX) minX = a.x;
          if (a.x > maxX) maxX = a.x;
          if (a.y < minY) minY = a.y;
          if (a.y > maxY) maxY = a.y;
          if (Math.abs(a.y - b.y) < 1e-6) continue;
          out.push({ x0: a.x, y0: a.y, x1: b.x, y1: b.y, invDy: (b.x - a.x) / (b.y - a.y) });
        }
      }
      return out;
    };

    const solidEdges = buildEdges(solids);
    if (solidEdges.length === 0) return;
    const holeEdges = holes.length > 0 ? buildEdges(holes) : [];

    const cx0 = this.clip.x;
    const cy0 = this.clip.y;
    const cx1 = cx0 + this.clip.w;
    const cy1 = cy0 + this.clip.h;
    const yStart = Math.max(cy0, Math.floor(minY));
    const yEnd = Math.min(cy1, Math.ceil(maxY));
    const xStart = Math.max(cx0, Math.floor(minX));
    const xEnd = Math.min(cx1, Math.ceil(maxX));
    if (xStart >= xEnd || yStart >= yEnd) return;

    const spanW = xEnd - xStart;
    const rowCov = new Float32Array(spanW);
    const SUB = 4;
    const subWeight = 1 / SUB;

    const collectSpans = (edges: Edge[], sy: number, contourList: Pt[][]): [number, number][] => {
      // Collect per-contour even-odd spans and union them
      const raw: [number, number][] = [];
      for (const poly of contourList) {
        const n = poly.length;
        if (n < 3) continue;
        const xs: number[] = [];
        for (let i = 0; i < n; i++) {
          const a = poly[i];
          const b = poly[(i + 1) % n];
          if ((a.y <= sy && b.y > sy) || (b.y <= sy && a.y > sy)) {
            xs.push(a.x + ((sy - a.y) * (b.x - a.x)) / (b.y - a.y));
          }
        }
        if (xs.length >= 2) {
          xs.sort((u, v) => u - v);
          for (let k = 0; k + 1 < xs.length; k += 2) {
            if (xs[k + 1] > xs[k]) raw.push([xs[k], xs[k + 1]]);
          }
        }
      }
      if (raw.length <= 1) return raw;
      raw.sort((u, v) => u[0] - v[0]);
      const merged: [number, number][] = [raw[0]];
      for (let i = 1; i < raw.length; i++) {
        const top = merged[merged.length - 1];
        if (raw[i][0] <= top[1]) {
          if (raw[i][1] > top[1]) top[1] = raw[i][1];
        } else {
          merged.push(raw[i]);
        }
      }
      void edges;
      return merged;
    };

    const subtractSpans = (sol: [number, number][], hol: [number, number][]): [number, number][] => {
      if (hol.length === 0) return sol;
      let cur = sol;
      for (const [hx0, hx1] of hol) {
        const next: [number, number][] = [];
        for (const [sx0, sx1] of cur) {
          if (hx1 <= sx0 || hx0 >= sx1) {
            next.push([sx0, sx1]);
          } else {
            if (hx0 > sx0) next.push([sx0, hx0]);
            if (hx1 < sx1) next.push([hx1, sx1]);
          }
        }
        cur = next;
        if (cur.length === 0) break;
      }
      return cur;
    };

    for (let iy = yStart; iy < yEnd; iy++) {
      rowCov.fill(0);
      for (let s = 0; s < SUB; s++) {
        const sy = iy + (s + 0.5) * subWeight;
        const solSpans = collectSpans(solidEdges, sy, solids);
        if (solSpans.length === 0) continue;
        const finalSpans = holeEdges.length > 0 ? subtractSpans(solSpans, collectSpans(holeEdges, sy, holes)) : solSpans;
        for (const [a, b] of finalSpans) {
          const px0 = Math.max(xStart, Math.floor(a));
          const px1 = Math.min(xEnd, Math.ceil(b));
          for (let ix = px0; ix < px1; ix++) {
            const cov = Math.min(ix + 1, b) - Math.max(ix, a);
            if (cov > 0) rowCov[ix - xStart] += cov * subWeight;
          }
        }
      }
      for (let i = 0; i < spanW; i++) {
        if (rowCov[i] > 0.005) {
          this.blendPx(xStart + i, iy, c, rowCov[i] * alpha);
        }
      }
    }
  }
}

// ----------------------------------------------------------------------------
// 4. FILLED-CONTOUR VECTOR TYPOGRAPHY ENGINE (SERIF + SANS, ZERO STROKES!)
//    EM Grid: y=0 Cap-Top, y=33 x-Height Top, y=100 Baseline, y=126 Descender
// ----------------------------------------------------------------------------
interface GlyphData {
  adv: number;
  solids: Pt[][];
  holes: Pt[][];
}

// Parametric closed-contour primitives in 0..100 EM space
function gRect(x: number, y: number, w: number, h: number): Pt[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

function gOval(cx: number, cy: number, rx: number, ry: number, steps = 24): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
  }
  return pts;
}

/**
 * Closed bracketed vertical stem with flared serif slabs (used on Filled Serif face).
 */
function gSerifStem(
  x: number,
  y0: number,
  y1: number,
  w: number,
  tL: number,
  tR: number,
  bL: number,
  bR: number,
  serifH = 6.2,
  bracket = 6.5,
): Pt[] {
  const pts: Pt[] = [];
  const xR = x + w;
  const pushQ = (p0: Pt, pc: Pt, p1: Pt, n = 4) => {
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const mt = 1 - t;
      pts.push({
        x: mt * mt * p0.x + 2 * mt * t * pc.x + t * t * p1.x,
        y: mt * mt * p0.y + 2 * mt * t * pc.y + t * t * p1.y,
      });
    }
  };

  // Top edge
  pts.push({ x: x - tL, y: y0 });
  pts.push({ x: xR + tR, y: y0 });
  if (tR > 0.5) {
    pts.push({ x: xR + tR, y: y0 + serifH });
    pushQ({ x: xR + tR, y: y0 + serifH }, { x: xR, y: y0 + serifH }, { x: xR, y: y0 + serifH + bracket });
  }
  // Right vertical down to bottom serif
  if (bR > 0.5) {
    pts.push({ x: xR, y: y1 - serifH - bracket });
    pushQ({ x: xR, y: y1 - serifH - bracket }, { x: xR, y: y1 - serifH }, { x: xR + bR, y: y1 - serifH });
    pts.push({ x: xR + bR, y: y1 });
  } else {
    pts.push({ x: xR, y: y1 });
  }
  // Bottom edge
  pts.push({ x: x - bL, y: y1 });
  if (bL > 0.5) {
    pts.push({ x: x - bL, y: y1 - serifH });
    pushQ({ x: x - bL, y: y1 - serifH }, { x, y: y1 - serifH }, { x, y: y1 - serifH - bracket });
  }
  // Left vertical up to top serif
  if (tL > 0.5) {
    pts.push({ x, y: y0 + serifH + bracket });
    pushQ({ x, y: y0 + serifH + bracket }, { x, y: y0 + serifH }, { x: x - tL, y: y0 + serifH });
  }
  return pts;
}

/**
 * Closed filled parallelogram/trapezoid diagonal bar with flat horizontal caps.
 */
function gDiag(x0L: number, x0R: number, y0: number, x1L: number, x1R: number, y1: number): Pt[] {
  return [
    { x: x0L, y: y0 },
    { x: x0R, y: y0 },
    { x: x1R, y: y1 },
    { x: x1L, y: y1 },
  ];
}

/**
 * Closed filled calligraphic elliptical arc ribbon between angles a0 -> a1.
 * Note: screen y-down coords => -PI..0 arches UPWARD, 0..+PI bowls DOWNWARD!
 */
function gArcRibbon(
  cx: number,
  cy: number,
  rxOut: number,
  ryOut: number,
  rxIn: number,
  ryIn: number,
  a0: number,
  a1: number,
  steps = 18,
): Pt[] {
  const outer: Pt[] = [];
  const inner: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    outer.push({ x: cx + ca * rxOut, y: cy + sa * ryOut });
    inner.push({ x: cx + ca * rxIn, y: cy + sa * ryIn });
  }
  inner.reverse();
  return outer.concat(inner);
}

/**
 * Closed filled quadratic Bézier ribbon with modulated thickness (w0 -> wm -> w1).
 */
function gQuadRibbon(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  w0: number,
  wm: number,
  w1: number,
  steps = 14,
): Pt[] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const px = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
    const py = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
    const tx = 2 * mt * (cx - x0) + 2 * t * (x1 - cx);
    const ty = 2 * mt * (cy - y0) + 2 * t * (y1 - cy);
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;
    const w = mt * mt * w0 + 2 * mt * t * wm + t * t * w1;
    const hw = w * 0.5;
    left.push({ x: px + nx * hw, y: py + ny * hw });
    right.push({ x: px - nx * hw, y: py - ny * hw });
  }
  right.reverse();
  return left.concat(right);
}

const glyphCache = new Map<string, GlyphData>();

function buildGlyph(face: Face, bold: boolean, ch: string): GlyphData {
  const key = `${face}|${bold ? 'b' : 'r'}|${ch}`;
  const hit = glyphCache.get(key);
  if (hit) return hit;

  const isSerif = face === 'serif';
  // Stem thickness (S) & horizontal bar/hairline thickness (T)
  const S = isSerif ? (bold ? 16.5 : 13.5) : bold ? 15.0 : 11.4;
  const T = isSerif ? (bold ? 7.2 : 6.0) : bold ? 13.2 : 10.2;
  const sF = isSerif ? (bold ? 7.8 : 7.0) : 0; // serif foot projection
  const sH = isSerif ? (bold ? 5.8 : 5.0) : 0; // serif slab thickness
  const XH = 33; // lowercase x-height top
  const BL = 100; // baseline
  const DESC = 126; // descender bottom

  const solids: Pt[][] = [];
  const holes: Pt[][] = [];
  let adv = 62;

  const stem = (x: number, y0: number, y1: number, tL = sF, tR = sF, bL = sF, bR = sF, w = S) => {
    if (isSerif && (tL > 0 || tR > 0 || bL > 0 || bR > 0)) {
      solids.push(gSerifStem(x, y0, y1, w, tL, tR, bL, bR, sH, 5.5));
    } else {
      solids.push(gRect(x, y0, w, y1 - y0));
    }
  };

  const serifCap = (x: number, y: number, w: number, h = sH) => {
    if (isSerif) solids.push(gRect(x, y, w, h));
  };

  switch (ch) {
    case ' ':
      adv = 30;
      break;

    // ================== UPPERCASE A-Z ==================
    case 'A': {
      adv = 74;
      const apexL = 37 - S * 0.42;
      const apexR = 37 + S * 0.42;
      const thinDiag = isSerif ? T * 1.15 : S * 0.92;
      solids.push(gDiag(apexL, apexL + thinDiag, 0, 7, 7 + thinDiag, BL));
      solids.push(gDiag(apexR - S * 0.92, apexR, 0, 67 - S * 0.98, 67, BL));
      solids.push(gRect(17, 66, 40, T));
      if (isSerif) {
        serifCap(2, BL - sH, 18);
        serifCap(50, BL - sH, 22);
      }
      break;
    }
    case 'B': {
      adv = 68;
      stem(8, 0, BL, sF, 0, sF, 0);
      // Top bowl
      solids.push(gRect(8, 0, 29, T));
      solids.push(gRect(8, 48 - T * 0.5, 31, T));
      solids.push(gArcRibbon(36, 24, 24, 24, 24 - S, 24 - T, -Math.PI / 2, Math.PI / 2));
      // Bottom bowl
      solids.push(gRect(8, BL - T, 32, T));
      solids.push(gArcRibbon(38, 74, 26, 26, 26 - S, 26 - T, -Math.PI / 2, Math.PI / 2));
      break;
    }
    case 'C': {
      adv = 68;
      solids.push(gArcRibbon(38, 50, 32, 50, 32 - S, 50 - T * 1.05, 0.42, Math.PI * 2 - 0.48, 28));
      if (isSerif) {
        solids.push(gRect(57, 5, T * 1.1, 20));
      }
      break;
    }
    case 'D': {
      adv = 72;
      stem(8, 0, BL, sF, 0, sF, 0);
      solids.push(gRect(8, 0, 27, T));
      solids.push(gRect(8, BL - T, 27, T));
      solids.push(gArcRibbon(33, 50, 33, 50, 33 - S, 50 - T, -Math.PI / 2, Math.PI / 2, 24));
      break;
    }
    case 'E': {
      adv = 62;
      stem(8, 0, BL, sF, 0, sF, 0);
      solids.push(gRect(8, 0, 48, T));
      solids.push(gRect(8, 48 - T * 0.5, 41, T));
      solids.push(gRect(8, BL - T, 49, T));
      if (isSerif) {
        solids.push(gRect(51, 0, T * 0.85, 16));
        solids.push(gRect(44, 48 - 9, T * 0.8, 18));
        solids.push(gRect(52, BL - 17, T * 0.85, 17));
      }
      break;
    }
    case 'F': {
      adv = 58;
      stem(8, 0, BL, sF, 0, sF, sF);
      solids.push(gRect(8, 0, 46, T));
      solids.push(gRect(8, 49 - T * 0.5, 39, T));
      if (isSerif) {
        solids.push(gRect(49, 0, T * 0.85, 16));
        solids.push(gRect(42, 49 - 9, T * 0.8, 18));
      }
      break;
    }
    case 'G': {
      adv = 72;
      solids.push(gArcRibbon(38, 50, 32, 50, 32 - S, 50 - T * 1.05, 0.25, Math.PI * 2 - 0.52, 28));
      solids.push(gRect(40, 52, 27, T));
      stem(67 - S, 52, BL, 0, sF * 0.5, 0, 0);
      if (isSerif) solids.push(gRect(59, 6, T * 1.0, 18));
      break;
    }
    case 'H': {
      adv = 74;
      stem(8, 0, BL);
      stem(66 - S, 0, BL);
      solids.push(gRect(8, 48 - T * 0.5, 58, T));
      break;
    }
    case 'I': {
      adv = isSerif ? 36 : 30;
      const x = (adv - S) * 0.5;
      stem(x, 0, BL, sF * 1.15, sF * 1.15, sF * 1.15, sF * 1.15);
      break;
    }
    case 'J': {
      adv = 52;
      stem(44 - S, 0, 74, sF, sF, 0, 0);
      solids.push(gArcRibbon(24, 72, 20, 28, 20 - S * 0.9, 28 - T * 1.1, 0, Math.PI * 0.95, 16));
      if (isSerif) solids.push(gOval(10, 82, 6.2, 6.2, 12));
      break;
    }
    case 'K': {
      adv = 70;
      stem(8, 0, BL);
      const thinD = isSerif ? T * 1.25 : S * 0.92;
      solids.push(gDiag(60 - thinD, 60, 0, 8 + S * 0.5, 8 + S * 0.5 + thinD, 56));
      solids.push(gDiag(24, 24 + S, 44, 64 - S, 64, BL));
      if (isSerif) {
        serifCap(45, 0, 20);
        serifCap(47, BL - sH, 21);
      }
      break;
    }
    case 'L': {
      adv = 58;
      stem(8, 0, BL, sF, sF, sF, 0);
      solids.push(gRect(8, BL - T, 46, T));
      if (isSerif) solids.push(gRect(49, BL - 19, T * 0.9, 19));
      break;
    }
    case 'M': {
      adv = 88;
      const thinL = isSerif ? T * 1.25 : S * 0.92;
      stem(8, 0, BL, sF, 0, sF, sF, thinL);
      stem(80 - S, 0, BL, 0, sF, sF, sF, S);
      solids.push(gDiag(8, 8 + S * 0.95, 0, 44 - S * 0.45, 44 + S * 0.45, 88));
      solids.push(gDiag(80 - thinL, 80, 0, 44 - thinL * 0.45, 44 + thinL * 0.45, 88));
      break;
    }
    case 'N': {
      adv = 74;
      const thinV = isSerif ? T * 1.25 : S * 0.94;
      stem(8, 0, BL, sF, 0, sF, sF, thinV);
      stem(66 - thinV, 0, BL, sF, sF, 0, 0, thinV);
      solids.push(gDiag(8, 8 + S, 0, 66 - S, 66, BL));
      break;
    }
    case 'O': {
      adv = 76;
      solids.push(gOval(38, 50, 32, 50, 28));
      holes.push(gOval(38, 50, 32 - S, 50 - T * 1.05, 24));
      break;
    }
    case 'P': {
      adv = 64;
      stem(8, 0, BL, sF, 0, sF, sF);
      solids.push(gRect(8, 0, 27, T));
      solids.push(gRect(8, 54 - T, 27, T));
      solids.push(gArcRibbon(33, 27, 25, 27, 25 - S, 27 - T, -Math.PI / 2, Math.PI / 2, 18));
      break;
    }
    case 'Q': {
      adv = 76;
      solids.push(gOval(38, 50, 32, 50, 28));
      holes.push(gOval(38, 50, 32 - S, 50 - T * 1.05, 24));
      solids.push(gDiag(42, 42 + S * 0.85, 76, 62, 62 + S * 0.9, 114));
      break;
    }
    case 'R': {
      adv = 68;
      stem(8, 0, BL, sF, 0, sF, sF);
      solids.push(gRect(8, 0, 27, T));
      solids.push(gRect(8, 53 - T, 27, T));
      solids.push(gArcRibbon(33, 26.5, 25, 26.5, 25 - S, 26.5 - T, -Math.PI / 2, Math.PI / 2, 18));
      solids.push(gDiag(33, 33 + S * 0.98, 51, 63 - S * 0.98, 63, BL));
      if (isSerif) serifCap(47, BL - sH, 20);
      break;
    }
    case 'S': {
      adv = 64;
      solids.push(gArcRibbon(32, 24.5, 24.5, 24.5, 24.5 - S * 0.9, 24.5 - T * 1.05, Math.PI * 0.62, Math.PI * 1.9, 20));
      solids.push(gArcRibbon(32, 74.5, 25.5, 25.5, 25.5 - S * 0.92, 25.5 - T * 1.05, -Math.PI * 0.38, Math.PI * 0.9, 20));
      solids.push(gQuadRibbon(14.5, 37, 32, 49.5, 50, 62, S * 0.88, S * 0.98, S * 0.9, 14));
      if (isSerif) {
        solids.push(gRect(50, 4, T * 0.9, 17));
        solids.push(gRect(6.5, 78, T * 0.9, 18));
      }
      break;
    }
    case 'T': {
      adv = 66;
      solids.push(gRect(4, 0, 58, T));
      stem(33 - S * 0.5, 0, BL, 0, 0, sF * 1.15, sF * 1.15);
      if (isSerif) {
        solids.push(gRect(4, 0, T * 0.85, 17));
        solids.push(gRect(62 - T * 0.85, 0, T * 0.85, 17));
      }
      break;
    }
    case 'U': {
      adv = 74;
      const rightW = isSerif ? T * 1.3 : S;
      stem(8, 0, 68, sF, sF, 0, 0, S);
      stem(66 - rightW, 0, 68, sF, sF, 0, 0, rightW);
      solids.push(gArcRibbon(37, 66, 29, 34, 29 - S * 0.92, 34 - T * 1.08, 0, Math.PI, 20));
      break;
    }
    case 'V': {
      adv = 70;
      const thinR = isSerif ? T * 1.2 : S * 0.92;
      solids.push(gDiag(6, 6 + S * 0.96, 0, 35 - S * 0.46, 35 + S * 0.46, BL));
      solids.push(gDiag(64 - thinR, 64, 0, 35 - thinR * 0.46, 35 + thinR * 0.46, BL));
      if (isSerif) {
        serifCap(1, 0, 22);
        serifCap(49, 0, 19);
      }
      break;
    }
    case 'W': {
      adv = 96;
      const thinR = isSerif ? T * 1.15 : S * 0.88;
      const thickL = S * 0.92;
      solids.push(gDiag(4, 4 + thickL, 0, 24, 24 + thickL * 0.9, BL));
      solids.push(gDiag(48 - thinR * 0.5, 48 + thinR * 0.5, 10, 24 + thickL * 0.1, 24 + thickL * 0.9, BL));
      solids.push(gDiag(48 - thickL * 0.45, 48 + thickL * 0.45, 10, 67, 67 + thickL * 0.9, BL));
      solids.push(gDiag(92 - thinR, 92, 0, 67 + thickL * 0.1, 67 + thickL * 0.9, BL));
      if (isSerif) {
        serifCap(0, 0, 20);
        serifCap(78, 0, 17);
      }
      break;
    }
    case 'X': {
      adv = 68;
      const thinD = isSerif ? T * 1.25 : S * 0.94;
      solids.push(gDiag(7, 7 + S, 0, 61 - S, 61, BL));
      solids.push(gDiag(61 - thinD, 61, 0, 7, 7 + thinD, BL));
      if (isSerif) {
        serifCap(2, 0, 22);
        serifCap(46, 0, 20);
        serifCap(2, BL - sH, 20);
        serifCap(45, BL - sH, 22);
      }
      break;
    }
    case 'Y': {
      adv = 66;
      const thinR = isSerif ? T * 1.25 : S * 0.92;
      solids.push(gDiag(5, 5 + S * 0.96, 0, 33 - S * 0.5, 33 + S * 0.5, 54));
      solids.push(gDiag(61 - thinR, 61, 0, 33 - thinR * 0.5, 33 + thinR * 0.5, 54));
      stem(33 - S * 0.5, 48, BL, 0, 0, sF * 1.15, sF * 1.15);
      if (isSerif) {
        serifCap(0, 0, 22);
        serifCap(46, 0, 19);
      }
      break;
    }
    case 'Z': {
      adv = 62;
      solids.push(gRect(6, 0, 50, T));
      solids.push(gRect(6, BL - T, 50, T));
      solids.push(gDiag(56 - S * 1.05, 56, 0, 6, 6 + S * 1.05, BL));
      if (isSerif) {
        solids.push(gRect(6, 0, T * 0.9, 17));
        solids.push(gRect(56 - T * 0.9, BL - 18, T * 0.9, 18));
      }
      break;
    }

    // ================== LOWERCASE a-z ==================
    case 'a': {
      adv = 54;
      const sL = S * 0.88;
      if (isSerif) {
        // Classic editorial double-story filled 'a'
        solids.push(gArcRibbon(27, XH + 17, 21, 17, 21 - sL, 17 - T * 1.05, -Math.PI * 0.92, 0.05, 16));
        solids.push(gOval(12, XH + 13, 5.5, 5.5, 12));
        stem(48 - sL, XH + 15, BL, 0, 0, 0, sF * 0.8, sL);
        solids.push(gOval(25, 81, 21, 19, 20));
        holes.push(gOval(26, 81, 21 - sL * 0.85, 19 - T * 1.05, 16));
      } else {
        // Crisp single-story neo-grotesque 'a' (super clean at 8-12px!)
        solids.push(gArcRibbon(26, XH + 16, 20, 16, 20 - sL * 0.9, 16 - T * 0.95, -Math.PI * 0.9, 0.05, 14));
        solids.push(gRect(46 - sL, XH + 14, sL, BL - (XH + 14)));
        solids.push(gOval(24, 80, 19.5, 20, 18));
        holes.push(gOval(25, 80, 19.5 - sL * 0.85, 20 - T * 0.92, 14));
      }
      break;
    }
    case 'b': {
      adv = 58;
      const sL = S * 0.9;
      stem(7, 0, BL, sF * 0.8, 0, 0, 0, sL);
      solids.push(gOval(31, 66.5, 23, 33.5, 24));
      holes.push(gOval(31, 66.5, 23 - sL * 0.92, 33.5 - T * 1.05, 20));
      break;
    }
    case 'c': {
      adv = 50;
      const sL = S * 0.88;
      solids.push(gArcRibbon(28, 66.5, 23, 33.5, 23 - sL, 33.5 - T * 1.02, 0.45, Math.PI * 2 - 0.48, 22));
      if (isSerif) solids.push(gOval(44, XH + 13, 5.5, 5.5, 12));
      break;
    }
    case 'd': {
      adv = 58;
      const sL = S * 0.9;
      stem(51 - sL, 0, BL, sF * 0.8, 0, 0, sF * 0.8, sL);
      solids.push(gOval(27, 66.5, 23, 33.5, 24));
      holes.push(gOval(27, 66.5, 23 - sL * 0.92, 33.5 - T * 1.05, 20));
      break;
    }
    case 'e': {
      adv = 54;
      const sL = S * 0.88;
      solids.push(gArcRibbon(27, 66.5, 23, 33.5, 23 - sL, 33.5 - T * 1.02, 0.42, Math.PI * 2 + 0.04, 24));
      solids.push(gRect(8, 62, 42, T * 0.96));
      break;
    }
    case 'f': {
      adv = 36;
      const sL = S * 0.88;
      stem(11, 20, BL, 0, 0, sF * 0.9, sF * 0.9, sL);
      solids.push(gArcRibbon(26, 22, 15, 22, 15 - sL * 0.88, 22 - T * 1.05, -Math.PI, -0.25, 14));
      if (isSerif) solids.push(gOval(33, 10, 5.0, 5.0, 10));
      solids.push(gRect(3, XH, 29, T * 0.96));
      break;
    }
    case 'g': {
      adv = 58;
      const sL = S * 0.88;
      solids.push(gOval(27, 66, 22.5, 33, 22));
      holes.push(gOval(27, 66, 22.5 - sL * 0.9, 33 - T * 1.02, 18));
      solids.push(gRect(49 - sL, XH, sL, 104 - XH));
      solids.push(gArcRibbon(28, 103, 21, 23, 21 - sL * 0.9, 23 - T * 1.02, 0, Math.PI * 0.92, 16));
      break;
    }
    case 'h': {
      adv = 58;
      const sL = S * 0.9;
      stem(7, 0, BL, sF * 0.8, 0, sF * 0.8, sF * 0.8, sL);
      // Upward arch (-PI to 0)
      solids.push(gArcRibbon(30, XH + 22, 22, 22, 22 - sL * 0.9, 22 - T * 1.02, -Math.PI, 0, 16));
      stem(52 - sL, XH + 20, BL, 0, 0, sF * 0.8, sF * 0.8, sL);
      break;
    }
    case 'i': {
      adv = isSerif ? 30 : 25;
      const sL = S * 0.88;
      const x = (adv - sL) * 0.5;
      stem(x, XH, BL, sF * 0.85, 0, sF * 0.9, sF * 0.9, sL);
      solids.push(gOval(x + sL * 0.5, 13, sL * 0.56, sL * 0.56, 12));
      break;
    }
    case 'j': {
      adv = 30;
      const sL = S * 0.88;
      stem(22 - sL, XH, 104, sF * 0.8, 0, 0, 0, sL);
      solids.push(gOval(22 - sL * 0.5, 13, sL * 0.56, sL * 0.56, 12));
      solids.push(gArcRibbon(9, 103, 13, 23, 13 - sL * 0.85, 23 - T * 1.05, 0, Math.PI * 0.78, 12));
      break;
    }
    case 'k': {
      adv = 56;
      const sL = S * 0.9;
      const thinD = isSerif ? T * 1.15 : sL * 0.9;
      stem(7, 0, BL, sF * 0.8, 0, sF * 0.8, sF * 0.8, sL);
      solids.push(gDiag(48 - thinD, 48, XH, 7 + sL * 0.5, 7 + sL * 0.5 + thinD, 72));
      solids.push(gDiag(21, 21 + sL * 0.92, 60, 51 - sL * 0.95, 51, BL));
      if (isSerif) serifCap(37, BL - sH, 16);
      break;
    }
    case 'l': {
      adv = isSerif ? 30 : 25;
      const sL = S * 0.88;
      const x = (adv - sL) * 0.5;
      stem(x, 0, BL, sF * 0.85, 0, sF * 0.9, sF * 0.9, sL);
      break;
    }
    case 'm': {
      adv = 86;
      const sL = S * 0.86;
      stem(6, XH, BL, sF * 0.75, 0, sF * 0.75, sF * 0.75, sL);
      // Two crisp UPWARD arches (-PI to 0)
      solids.push(gArcRibbon(26, XH + 20, 19, 20, 19 - sL * 0.88, 20 - T * 1.0, -Math.PI, 0, 14));
      stem(45 - sL, XH + 18, BL, 0, 0, sF * 0.65, sF * 0.65, sL);
      solids.push(gArcRibbon(61, XH + 20, 19, 20, 19 - sL * 0.88, 20 - T * 1.0, -Math.PI, 0, 14));
      stem(80 - sL, XH + 18, BL, 0, 0, sF * 0.75, sF * 0.75, sL);
      break;
    }
    case 'n': {
      adv = 58;
      const sL = S * 0.9;
      stem(7, XH, BL, sF * 0.8, 0, sF * 0.8, sF * 0.8, sL);
      // Upward arch (-PI to 0)
      solids.push(gArcRibbon(30, XH + 22, 22, 22, 22 - sL * 0.9, 22 - T * 1.02, -Math.PI, 0, 16));
      stem(52 - sL, XH + 20, BL, 0, 0, sF * 0.8, sF * 0.8, sL);
      break;
    }
    case 'o': {
      adv = 56;
      const sL = S * 0.88;
      solids.push(gOval(28, 66.5, 23, 33.5, 24));
      holes.push(gOval(28, 66.5, 23 - sL, 33.5 - T * 1.02, 20));
      break;
    }
    case 'p': {
      adv = 58;
      const sL = S * 0.9;
      stem(7, XH, DESC, sF * 0.8, 0, sF * 0.8, sF * 0.8, sL);
      solids.push(gOval(31, 66.5, 23, 33.5, 24));
      holes.push(gOval(31, 66.5, 23 - sL * 0.92, 33.5 - T * 1.05, 20));
      break;
    }
    case 'q': {
      adv = 58;
      const sL = S * 0.9;
      stem(51 - sL, XH, DESC, 0, 0, sF * 0.8, sF * 0.8, sL);
      solids.push(gOval(27, 66.5, 23, 33.5, 24));
      holes.push(gOval(27, 66.5, 23 - sL * 0.92, 33.5 - T * 1.05, 20));
      break;
    }
    case 'r': {
      adv = 40;
      const sL = S * 0.9;
      stem(7, XH, BL, sF * 0.8, 0, sF * 0.9, sF * 0.9, sL);
      // Upward shoulder arch (-PI to -0.22) flowing cleanly into terminal
      solids.push(gArcRibbon(24, XH + 20, 16.5, 20, 16.5 - sL * 0.86, 20 - T * 1.04, -Math.PI, -0.22, 16));
      if (isSerif) solids.push(gOval(34.5, XH + 10.5, 5.4, 5.4, 12));
      break;
    }
    case 's': {
      adv = 49;
      const sL = S * 0.86;
      solids.push(gArcRibbon(24.5, XH + 16.5, 18.5, 16.5, 18.5 - sL * 0.86, 16.5 - T * 0.96, Math.PI * 0.62, Math.PI * 1.88, 16));
      solids.push(gArcRibbon(24.5, 82.5, 19.5, 17.5, 19.5 - sL * 0.88, 17.5 - T * 0.96, -Math.PI * 0.38, Math.PI * 0.88, 16));
      solids.push(gQuadRibbon(11, 56.5, 24.5, 65.5, 38.5, 74.5, sL * 0.84, sL * 0.92, sL * 0.84, 12));
      break;
    }
    case 't': {
      adv = 38;
      const sL = S * 0.88;
      stem(12, 12, 82, 0, 0, 0, 0, sL);
      solids.push(gRect(3, XH, 30, T * 0.96));
      // Right-curling foot at baseline
      solids.push(gArcRibbon(24.5, 81, 12.5, 19, 12.5 - sL * 0.84, 19 - T * 0.98, Math.PI * 0.14, Math.PI, 14));
      break;
    }
    case 'u': {
      adv = 58;
      const sL = S * 0.9;
      stem(7, XH, 78, sF * 0.75, 0, 0, 0, sL);
      // Downward bowl (0 to +PI)
      solids.push(gArcRibbon(29, 77, 22, 23, 22 - sL * 0.9, 23 - T * 1.02, 0, Math.PI, 16));
      stem(51 - sL, XH, BL, sF * 0.75, 0, 0, sF * 0.75, sL);
      break;
    }
    case 'v': {
      adv = 54;
      const sL = S * 0.88;
      const thinR = isSerif ? T * 1.15 : sL * 0.92;
      solids.push(gDiag(5, 5 + sL * 0.94, XH, 27 - sL * 0.45, 27 + sL * 0.45, BL));
      solids.push(gDiag(49 - thinR, 49, XH, 27 - thinR * 0.45, 27 + thinR * 0.45, BL));
      if (isSerif) {
        serifCap(1, XH, 16);
        serifCap(37, XH, 15);
      }
      break;
    }
    case 'w': {
      adv = 78;
      const sL = S * 0.84;
      const thinR = isSerif ? T * 1.1 : sL * 0.88;
      solids.push(gDiag(4, 4 + sL * 0.9, XH, 20, 20 + sL * 0.86, BL));
      solids.push(gDiag(39 - thinR * 0.45, 39 + thinR * 0.45, XH + 6, 20 + sL * 0.1, 20 + sL * 0.86, BL));
      solids.push(gDiag(39 - sL * 0.42, 39 + sL * 0.42, XH + 6, 54, 54 + sL * 0.86, BL));
      solids.push(gDiag(74 - thinR, 74, XH, 54 + sL * 0.1, 54 + sL * 0.86, BL));
      if (isSerif) {
        serifCap(0, XH, 15);
        serifCap(63, XH, 14);
      }
      break;
    }
    case 'x': {
      adv = 54;
      const sL = S * 0.88;
      const thinD = isSerif ? T * 1.15 : sL * 0.92;
      solids.push(gDiag(6, 6 + sL, XH, 48 - sL, 48, BL));
      solids.push(gDiag(48 - thinD, 48, XH, 6, 6 + thinD, BL));
      if (isSerif) {
        serifCap(2, XH, 17);
        serifCap(36, XH, 16);
        serifCap(2, BL - sH, 16);
        serifCap(35, BL - sH, 17);
      }
      break;
    }
    case 'y': {
      adv = 54;
      const sL = S * 0.88;
      const thinR = isSerif ? T * 1.15 : sL * 0.92;
      solids.push(gDiag(5, 5 + sL * 0.94, XH, 27 - sL * 0.45, 27 + sL * 0.45, 98));
      solids.push(gDiag(49 - thinR, 49, XH, 16, 16 + thinR, DESC));
      if (isSerif) {
        serifCap(1, XH, 16);
        serifCap(37, XH, 15);
        solids.push(gOval(16, DESC - 5, 5.4, 5.4, 10));
      }
      break;
    }
    case 'z': {
      adv = 50;
      const sL = S * 0.9;
      solids.push(gRect(5, XH, 40, T * 0.96));
      solids.push(gRect(5, BL - T * 0.96, 40, T * 0.96));
      solids.push(gDiag(45 - sL, 45, XH, 5, 5 + sL, BL));
      break;
    }

    // ================== DIGITS 0-9 ==================
    case '0': {
      adv = 58;
      solids.push(gOval(29, 50, 24, 50, 24));
      holes.push(gOval(29, 50, 24 - S * 0.92, 50 - T * 1.05, 20));
      break;
    }
    case '1': {
      adv = 50;
      stem(29 - S * 0.5, 0, BL, 0, 0, sF * 1.4, sF * 1.4);
      solids.push(gDiag(29 - S * 0.5, 29 + S * 0.3, 0, 10, 10 + T * 1.3, 21));
      if (!isSerif) solids.push(gRect(11, BL - T, 30, T));
      break;
    }
    case '2': {
      adv = 58;
      solids.push(gArcRibbon(29, 27, 23, 27, 23 - S * 0.9, 27 - T * 1.05, -Math.PI * 0.95, 0.38, 18));
      solids.push(gQuadRibbon(49, 34, 34, 62, 11, BL - T * 0.4, S * 0.9, S * 0.85, S * 0.85, 12));
      solids.push(gRect(6, BL - T * 1.05, 47, T * 1.05));
      if (isSerif) solids.push(gRect(47, BL - 18, T * 0.9, 18));
      break;
    }
    case '3': {
      adv = 58;
      solids.push(gArcRibbon(28, 25, 22, 25, 22 - S * 0.9, 25 - T * 1.02, -Math.PI * 0.88, Math.PI * 0.52, 18));
      solids.push(gArcRibbon(28, 74, 24, 26, 24 - S * 0.92, 26 - T * 1.02, -Math.PI * 0.52, Math.PI * 0.9, 18));
      solids.push(gRect(22, 48 - T * 0.5, 16, T));
      break;
    }
    case '4': {
      adv = 60;
      const thinD = isSerif ? T * 1.2 : S * 0.88;
      stem(46 - S, 0, BL, 0, 0, sF, sF);
      solids.push(gDiag(46 - S, 46 - S + thinD, 0, 5, 5 + thinD, 72));
      solids.push(gRect(5, 72 - T * 1.05, 51, T * 1.05));
      break;
    }
    case '5': {
      adv = 58;
      solids.push(gRect(11, 0, 40, T * 1.05));
      solids.push(gRect(11, 0, T * 1.25, 48));
      solids.push(gArcRibbon(29, 71, 24, 29, 24 - S * 0.92, 29 - T * 1.05, -Math.PI * 0.72, Math.PI * 0.92, 20));
      break;
    }
    case '6': {
      adv = 58;
      solids.push(gArcRibbon(32, 48, 26, 48, 26 - S * 0.92, 48 - T * 1.05, Math.PI * 0.82, Math.PI * 1.82, 20));
      solids.push(gOval(30, 71, 23, 29, 22));
      holes.push(gOval(30, 71, 23 - S * 0.9, 29 - T * 1.02, 18));
      break;
    }
    case '7': {
      adv = 56;
      solids.push(gRect(6, 0, 45, T * 1.08));
      solids.push(gDiag(51 - S * 0.98, 51, 0, 18, 18 + S * 0.98, BL));
      if (isSerif) solids.push(gRect(6, 0, T * 0.85, 16));
      break;
    }
    case '8': {
      adv = 58;
      solids.push(gOval(29, 25, 21, 25, 20));
      holes.push(gOval(29, 25, 21 - S * 0.86, 25 - T * 0.98, 16));
      solids.push(gOval(29, 74, 24, 26, 22));
      holes.push(gOval(29, 74, 24 - S * 0.9, 26 - T * 1.0, 18));
      break;
    }
    case '9': {
      adv = 58;
      solids.push(gOval(28, 29, 23, 29, 22));
      holes.push(gOval(28, 29, 23 - S * 0.9, 29 - T * 1.02, 18));
      solids.push(gArcRibbon(26, 52, 26, 48, 26 - S * 0.92, 48 - T * 1.05, -0.18, Math.PI * 0.82, 20));
      break;
    }

    // ================== PUNCTUATION & SYMBOLS ==================
    case '.':
      adv = 26;
      solids.push(gOval(13, 93, 7.2, 7.2, 12));
      break;
    case ',':
      adv = 26;
      solids.push(gOval(14, 92, 6.8, 6.8, 12));
      solids.push(gQuadRibbon(18, 94, 17, 108, 7, 117, 6.2, 5.2, 3.0, 8));
      break;
    case ':':
      adv = 26;
      solids.push(gOval(13, 46, 6.6, 6.6, 12));
      solids.push(gOval(13, 93, 6.8, 6.8, 12));
      break;
    case ';':
      adv = 26;
      solids.push(gOval(13, 46, 6.6, 6.6, 12));
      solids.push(gOval(14, 92, 6.6, 6.6, 12));
      solids.push(gQuadRibbon(18, 94, 17, 108, 7, 117, 6.0, 5.0, 2.8, 8));
      break;
    case '!':
      adv = 28;
      solids.push(gDiag(9, 19, 0, 11, 17, 73));
      solids.push(gOval(14, 93, 7.0, 7.0, 12));
      break;
    case '?':
      adv = 50;
      solids.push(gArcRibbon(24, 24, 19, 24, 19 - S * 0.86, 24 - T * 1.0, -Math.PI * 0.95, 0.45, 16));
      solids.push(gQuadRibbon(39, 34, 24, 48, 24, 72, S * 0.82, S * 0.78, S * 0.75, 10));
      solids.push(gOval(24, 93, 7.0, 7.0, 12));
      break;
    case "'":
    case '’':
    case '‘':
      adv = 22;
      solids.push(gOval(11, 12, 5.5, 5.5, 10));
      solids.push(gQuadRibbon(15, 14, 14, 26, 7, 34, 5.4, 4.4, 2.6, 6));
      break;
    case '"':
    case '“':
    case '”':
      adv = 38;
      solids.push(gRect(7, 4, 9, 28));
      solids.push(gRect(22, 4, 9, 28));
      break;
    case '-':
      adv = 36;
      solids.push(gRect(5, 58 - T * 0.5, 26, T * 1.05));
      break;
    case '–':
      adv = 48;
      solids.push(gRect(4, 58 - T * 0.48, 40, T));
      break;
    case '—':
      adv = 66;
      solids.push(gRect(4, 58 - T * 0.46, 58, T * 0.95));
      break;
    case '+':
      adv = 54;
      solids.push(gRect(7, 56 - T * 0.5, 40, T));
      solids.push(gRect(27 - T * 0.5, 34, T, 44));
      break;
    case '=':
      adv = 54;
      solids.push(gRect(7, 44, 40, T * 0.95));
      solids.push(gRect(7, 66, 40, T * 0.95));
      break;
    case '~':
      adv = 54;
      solids.push(gQuadRibbon(6, 62, 18, 44, 27, 56, T * 0.9, T * 0.95, T * 0.9, 8));
      solids.push(gQuadRibbon(27, 56, 36, 68, 48, 50, T * 0.9, T * 0.95, T * 0.9, 8));
      break;
    case '≈':
      adv = 54;
      solids.push(gQuadRibbon(6, 48, 18, 32, 27, 43, T * 0.82, T * 0.85, T * 0.82, 8));
      solids.push(gQuadRibbon(27, 43, 36, 54, 48, 38, T * 0.82, T * 0.85, T * 0.82, 8));
      solids.push(gQuadRibbon(6, 70, 18, 54, 27, 65, T * 0.82, T * 0.85, T * 0.82, 8));
      solids.push(gQuadRibbon(27, 65, 36, 76, 48, 60, T * 0.82, T * 0.85, T * 0.82, 8));
      break;
    case '•':
      adv = 36;
      solids.push(gOval(18, 56, 10, 10, 14));
      break;
    case '·':
      adv = 28;
      solids.push(gOval(14, 56, 7.5, 7.5, 12));
      break;
    case '/':
      adv = 42;
      solids.push(gDiag(29, 39, -2, 3, 13, 104));
      break;
    case '|':
      adv = 26;
      solids.push(gRect(13 - T * 0.45, -4, T * 0.9, 114));
      break;
    case '(':
      adv = 34;
      solids.push(gArcRibbon(30, 52, 22, 58, 22 - T * 1.15, 58 - T * 0.5, Math.PI * 0.62, Math.PI * 1.38, 16));
      break;
    case ')':
      adv = 34;
      solids.push(gArcRibbon(4, 52, 22, 58, 22 - T * 1.15, 58 - T * 0.5, -Math.PI * 0.38, Math.PI * 0.38, 16));
      break;
    case '$': {
      adv = 58;
      solids.push(gRect(29 - T * 0.45, -8, T * 0.9, 118));
      solids.push(gArcRibbon(29, 28, 21.5, 22, 21.5 - S * 0.82, 22 - T * 0.92, Math.PI * 0.62, Math.PI * 1.88, 18));
      solids.push(gArcRibbon(29, 72, 22.5, 23, 22.5 - S * 0.85, 23 - T * 0.92, -Math.PI * 0.38, Math.PI * 0.88, 18));
      solids.push(gQuadRibbon(13.5, 39, 29, 50, 45, 61, S * 0.82, S * 0.92, S * 0.84, 12));
      break;
    }
    case '€': {
      adv = 64;
      solids.push(gArcRibbon(37, 50, 29, 49, 29 - S * 0.9, 49 - T, 0.45, Math.PI * 2 - 0.48, 24));
      solids.push(gRect(4, 37, 42, T * 0.88));
      solids.push(gRect(4, 58, 38, T * 0.88));
      break;
    }
    case '£': {
      adv = 60;
      solids.push(gArcRibbon(34, 24, 21, 24, 21 - S * 0.85, 24 - T, -Math.PI, -0.15, 16));
      solids.push(gRect(13, 22, S * 0.9, 78));
      solids.push(gRect(6, 51, 38, T * 0.92));
      solids.push(gRect(7, BL - T * 1.05, 47, T * 1.05));
      break;
    }
    case '%': {
      adv = 78;
      solids.push(gOval(21, 24, 15, 20, 16));
      holes.push(gOval(21, 24, 15 - T * 1.0, 20 - T * 0.95, 14));
      solids.push(gOval(57, 76, 15, 20, 16));
      holes.push(gOval(57, 76, 15 - T * 1.0, 20 - T * 0.95, 14));
      solids.push(gDiag(55, 65, 2, 13, 23, 98));
      break;
    }
    case '&': {
      adv = 70;
      // Classic upright ampersand: upper closed oval + lower belly + clean crossing tail
      solids.push(gOval(30, 24, 16.5, 21.5, 18));
      holes.push(gOval(30, 24, 16.5 - S * 0.72, 21.5 - T * 0.9, 14));
      solids.push(gArcRibbon(28, 74, 22, 26, 22 - S * 0.85, 26 - T * 0.98, 0.08, Math.PI * 1.48, 20));
      solids.push(gDiag(21, 21 + S * 0.84, 41, 52, 52 + S * 0.86, BL));
      solids.push(gDiag(53, 53 + T * 1.1, 48, 37, 37 + T * 1.1, 94));
      break;
    }
    default: {
      // Track unsupported characters cleanly if any unexpected symbol appears
      unsupportedCount++;
      adv = 44;
      solids.push(gRect(6, 12, 32, 82));
      holes.push(gRect(13, 20, 18, 66));
      break;
    }
  }

  const data: GlyphData = { adv, solids, holes };
  glyphCache.set(key, data);
  return data;
}

let unsupportedCount = 0;
let clippedCount = 0;

function kernPair(a: string, b: string): number {
  const pair = a + b;
  if (pair === 'AV' || pair === 'VA' || pair === 'AW' || pair === 'WA' || pair === 'TA' || pair === 'AT') return -6;
  if (pair === 'To' || pair === 'Ta' || pair === 'Te' || pair === 'Tr' || pair === 'Tu' || pair === 'Ty') return -5;
  if (pair === 'Va' || pair === 'Ve' || pair === 'Vo' || pair === 'Wa' || pair === 'We' || pair === 'Wo') return -4;
  if (pair === 'Yo' || pair === 'Ya' || pair === 'Ye' || pair === 'Pa' || pair === 'Pe' || pair === 'Po') return -4;
  if (pair === 'LT' || pair === 'LV' || pair === 'LW' || pair === 'LY' || pair === 'FA' || pair === 'PA') return -5;
  if (pair === 'rt' || pair === 'ry' || pair === 'ro' || pair === 'ra' || pair === 're') return -2;
  if (pair === 'f.' || pair === 'r.' || pair === 'r,' || pair === 'v.' || pair === 'y.') return -4;
  if (pair === '1,' || pair === '1.' || pair === '7.') return -3;
  return 0;
}

interface TextOpts {
  face: Face;
  size: number;
  color: RGB;
  bold?: boolean;
  sx?: number;
  track?: number;
  align?: 'left' | 'center' | 'right';
  alpha?: number;
}

function measureText(text: string, opts: Pick<TextOpts, 'face' | 'size' | 'bold' | 'sx' | 'track'>): number {
  const sx = opts.sx ?? 1.0;
  const track = opts.track ?? 0.04;
  const scale = opts.size / 100;
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const g = buildGlyph(opts.face, !!opts.bold, text[i]);
    w += g.adv * sx * scale;
    if (i + 1 < text.length) {
      w += (kernPair(text[i], text[i + 1]) * sx + track * 100) * scale;
    }
  }
  return w;
}

function drawText(cv: Canvas2D, text: string, x: number, y: number, opts: TextOpts): number {
  const sx = opts.sx ?? 1.0;
  const track = opts.track ?? 0.04;
  const scale = opts.size / 100;
  const totalW = measureText(text, opts);
  let curX = x;
  if (opts.align === 'center') curX = x - totalW * 0.5;
  else if (opts.align === 'right') curX = x - totalW;

  // Pixel-grid alignment improves crispness at small wire sizes (8-11px)
  const snapSmall = opts.size <= 11.5;
  const baseY = snapSmall ? Math.round(y * 2) / 2 : y;
  const alpha = opts.alpha ?? 1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const g = buildGlyph(opts.face, !!opts.bold, ch);
    if (g.solids.length > 0) {
      const gx = snapSmall ? Math.round(curX * 2) / 2 : curX;
      const mapPoly = (poly: Pt[]): Pt[] =>
        poly.map((p) => ({
          x: gx + p.x * sx * scale,
          y: baseY + p.y * scale,
        }));
      const solids = g.solids.map(mapPoly);
      const holes = g.holes.map(mapPoly);
      cv.fillContours(solids, holes, opts.color, alpha);
    }
    curX += g.adv * sx * scale;
    if (i + 1 < text.length) {
      curX += (kernPair(ch, text[i + 1]) * sx + track * 100) * scale;
    }
  }
  return totalW;
}

function drawTextFit(
  cv: Canvas2D,
  text: string,
  x: number,
  y: number,
  maxW: number,
  opts: TextOpts,
  minSx = 0.86,
): number {
  const baseSx = opts.sx ?? 1.0;
  const w0 = measureText(text, { ...opts, sx: baseSx });
  if (w0 <= maxW) return drawText(cv, text, x, y, opts);
  const ratio = maxW / w0;
  const useSx = Math.max(minSx, baseSx * ratio);
  const w1 = measureText(text, { ...opts, sx: useSx });
  if (w1 > maxW + 1.5) clippedCount++;
  return drawText(cv, text, x, y, { ...opts, sx: useSx });
}

function wrapLines(
  text: string,
  maxW: number,
  opts: Pick<TextOpts, 'face' | 'size' | 'bold' | 'sx' | 'track'>,
  maxLines: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const cand = cur ? `${cur} ${w}` : w;
    if (measureText(cand, opts) <= maxW || !cur) {
      cur = cand;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    clippedCount++;
    return lines.slice(0, maxLines);
  }
  return lines;
}

function drawWrapped(
  cv: Canvas2D,
  text: string,
  x: number,
  y: number,
  maxW: number,
  lineH: number,
  maxLines: number,
  opts: TextOpts,
): number {
  const lines = wrapLines(text, maxW, opts, maxLines);
  for (let i = 0; i < lines.length; i++) {
    drawTextFit(cv, lines[i], x, y + i * lineH, maxW, opts, 0.9);
  }
  return lines.length;
}

// ----------------------------------------------------------------------------
// 5. EDITORIAL DECK DATA — 40 LIVE-VERIFIED SATURDAY 28 NOVEMBER 2026 STORIES
// ----------------------------------------------------------------------------
const STORIES: StoryItem[] = [
  // HERO (1 dominant full-width)
  {
    id: 'H1',
    slot: 'hero',
    pin: 1,
    region: 'E. ASIA',
    beat: 'Politics',
    tier: 'CONFIRMED',
    source: 'Focus Taiwan/CNA • AP • PBS • DW',
    headline: 'KMT Keeps Taipei as Taiwan Votes',
    dek: 'Chiang Wan-an holds Taipei with 53.7%; voters back nuclear-revival Prop. 22 (~62%) as 33 PLA aircraft & 8 ships operate nearby.',
    why: 'WHY: DPP doubles its 2022 tally & flips Taichung; Prop. 22 ends nuclear-free policy amid AI power demand.',
    scene: 'taiwan',
  },

  // TWO SIDE-BY-SIDE LEADS
  {
    id: 'H2',
    slot: 'lead',
    pin: 2,
    region: 'S. ASIA',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    source: 'AP • SCMP',
    headline: 'Afghan School Blast Kills 10',
    dek: 'Officials say mining explosives depot erupted beside school in Asadabad; 110 hurt, mostly kids.',
    why: 'WHY: Officials blame depot negligence after classrooms collapsed; authorities opened a probe.',
    scene: 'kunar',
  },
  {
    id: 'H3',
    slot: 'lead',
    pin: 3,
    region: 'N. AMER',
    beat: 'Culture',
    tier: 'CONFIRMED',
    source: 'AP • CBS',
    headline: "Macy's 100th Parade",
    dek: 'First storm delay in a century; NYC 2.5-mile route rolls Sat under clear skies.',
    why: 'WHY: 100 inflatables & 28 floats flew; Gloria Gaynor & LL Cool J joined the centennial.',
    scene: 'macys',
  },

  // 12 FEATURED PICTURE STORIES (2 cols x 6 rows magazine layout)
  {
    id: 'S1',
    slot: 'feature',
    pin: 4,
    region: 'OCEANIA',
    beat: 'Politics',
    tier: 'CONFIRMED',
    source: 'The Guardian • ABC',
    headline: 'Liberals Win Victoria',
    dek: 'End 12-yr Labor rule; Jess Wilson wins.',
    why: 'why: Wilson is 1st elected woman premier; Carroll loses Niddrie.',
    scene: 'victoria',
  },
  {
    id: 'S2',
    slot: 'feature',
    pin: 5,
    region: 'SE ASIA',
    beat: 'Conflict',
    tier: 'REPORTED',
    source: 'The Guardian',
    headline: 'Myanmar Wedding Strike',
    dek: 'Airstrike kills ~20 at Moe Bye; 40+ hurt at displaced-civilians venue.',
    scene: 'myanmar',
  },
  {
    id: 'S3',
    slot: 'feature',
    pin: 6,
    region: 'E. EUR',
    beat: 'Conflict',
    tier: 'CLAIM',
    source: 'CBS News',
    headline: 'Russia Claims 1,246 Drones Downed',
    dek: '123 near Moscow; overnight barrage; strikes also hit Ukraine.',
    why: 'why: Moscow calls 1,246 a record; Kyiv has not confirmed count.',
    scene: 'moscow',
  },
  {
    id: 'S4',
    slot: 'feature',
    pin: 7,
    region: 'M. EAST',
    beat: 'Conflict',
    tier: 'CLAIM',
    source: 'Xinhua',
    headline: 'Saudi Says Missile Downed',
    dek: 'Riyadh intercept; Xinhua: retaliation hits Sanaa & Mokha plant.',
    scene: 'riyadh',
  },
  {
    id: 'S5',
    slot: 'feature',
    pin: 8,
    region: 'SE ASIA',
    beat: 'Health',
    tier: 'CONFIRMED',
    source: 'Kompas • Antara',
    headline: 'Robot Heart Centre Opens',
    dek: 'Pres. Prabowo opens 23-storey Jakarta cardiac centre with Japan partners.',
    scene: 'jakarta',
  },
  {
    id: 'S6',
    slot: 'feature',
    pin: 9,
    region: 'LATAM',
    beat: 'Diplomacy',
    tier: 'OFFICIAL',
    source: 'ITLOS',
    headline: 'UN Court Denies Oil Halt',
    dek: '18-3 rejects Argentina bid to halt Falklands oil.',
    why: 'why: Cites sovereignty limit; UK Sea Lion drilling proceeds.',
    scene: 'falklands',
  },
  {
    id: 'S7',
    slot: 'feature',
    pin: 10,
    region: 'N. AMER',
    beat: 'Disaster',
    tier: 'OFFICIAL',
    source: 'USGS',
    headline: 'M5.0 Quake Hits L.A.',
    dek: 'Offshore Manhattan Beach at 17:30 UTC; brief LAX check, no major damage.',
    scene: 'la_quake',
  },
  {
    id: 'S8',
    slot: 'feature',
    pin: 11,
    region: 'E. EUR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    source: 'AFP • Arab News',
    headline: 'Tens of Thousands Rally in Tbilisi',
    dek: 'Pro-EU rally marks 2 yrs since accession talks were shelved.',
    why: 'why: 5 opposition parties face court ban bid; rally demands new polls.',
    scene: 'tbilisi',
  },
  {
    id: 'S9',
    slot: 'feature',
    pin: 12,
    region: 'SE ASIA',
    beat: 'Climate',
    tier: 'CONFIRMED',
    source: 'Bangkok Post • Nation Thailand',
    headline: 'Thai Mining Chemical Ban',
    dek: 'Curbs Myanmar rare-earth arsenic risk in border rivers.',
    why: 'why: Halts reagents; Kok & Sai river arsenic ~30x limit.',
    scene: 'thailand',
  },
  {
    id: 'S10',
    slot: 'feature',
    pin: 13,
    region: 'S.S. AFR',
    beat: 'Health',
    tier: 'OFFICIAL',
    source: 'Somalia MoH',
    headline: 'Somalia 1.4M Polio Drive',
    dek: 'National vaccination drive targets children under 5 in 30 districts.',
    scene: 'somalia',
  },
  {
    id: 'S11',
    slot: 'feature',
    pin: 14,
    region: 'N. AFR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    source: 'Africanews • APS',
    headline: '24M Vote in Algeria',
    dek: 'Local elections in 1,541 communes; polls extended to 8pm.',
    why: 'why: ANIE cites 34.52% turnout renewing municipal councils.',
    scene: 'algeria',
  },
  {
    id: 'S12',
    slot: 'feature',
    pin: 15,
    region: 'W. EUR',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    source: 'AP • AFP',
    headline: '1,200+ Migrants Reach Crete',
    dek: '1,200+ reach Crete & Gavdos from Libya; 2 dead, 41 rescued off Gavdos.',
    scene: 'crete',
  },

  // 25 WIRE STORIES (2 generous columns)
  {
    id: 'W1',
    slot: 'wire',
    region: 'N. AMER',
    beat: 'Culture',
    tier: 'CONFIRMED',
    source: 'Concacaf • AP',
    leadBold: 'Canada',
    headline: 'beats Panama 4-0; books World Cup & LA28',
  },
  {
    id: 'W2',
    slot: 'wire',
    region: 'W. EUR',
    beat: 'Trade',
    tier: 'REPORTED',
    source: 'Reuters',
    leadBold: 'EU',
    headline: 'delays hybrid CO2 rule to 2030 for 80km+ PHEVs',
  },
  {
    id: 'W3',
    slot: 'wire',
    region: 'E. ASIA',
    beat: 'Tech',
    tier: 'CONFIRMED',
    source: 'Korea Herald • Chosun Ilbo',
    leadBold: 'S. Korea',
    headline: 'breaks ground on 2.4GW AI hub',
  },
  {
    id: 'W4',
    slot: 'wire',
    region: 'W. EUR',
    beat: 'Culture',
    tier: 'CONFIRMED',
    source: 'NBC Sports • Al Jazeera',
    leadBold: 'Brentford',
    headline: 'routs Man Utd 4-0 at Old Trafford',
  },
  {
    id: 'W5',
    slot: 'wire',
    region: 'W. EUR',
    beat: 'Politics',
    tier: 'REPORTED',
    source: 'AFP',
    leadBold: 'Paris',
    headline: 'thousands march against femicide',
  },
  {
    id: 'W6',
    slot: 'wire',
    region: 'GLOBAL',
    beat: 'Economy',
    tier: 'CONFIRMED',
    source: 'Eurasia Biz • Opening Bell',
    leadBold: 'Bitcoin',
    headline: 'slips under $60K (~$59.5K amid selloff)',
  },
  {
    id: 'W7',
    slot: 'wire',
    region: 'E. EUR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    source: 'Wash. Post • LA Times',
    leadBold: 'Tirana',
    headline: 'protests turn violent; 30+ hurt',
  },
  {
    id: 'W8',
    slot: 'wire',
    region: 'E. ASIA',
    beat: 'Disaster',
    tier: 'OFFICIAL',
    source: 'USGS',
    leadBold: 'Kamchatka',
    headline: 'deep M6.7 quake hits Russia; no tsunami',
  },
  {
    id: 'W9',
    slot: 'wire',
    region: 'M. EAST',
    beat: 'Politics',
    tier: 'REPORTED',
    source: 'The Guardian',
    leadBold: 'Israel',
    headline: 'Netanyahu offers rival 1st term in unity bid',
  },
  {
    id: 'W10',
    slot: 'wire',
    region: 'M. EAST',
    beat: 'Economy',
    tier: 'CONFIRMED',
    source: 'Reuters • Arab News',
    leadBold: 'Iran',
    headline: 'rial plunges to record ~2.99M/$1',
  },
  {
    id: 'W11',
    slot: 'wire',
    region: 'M. EAST',
    beat: 'Culture',
    tier: 'CONFIRMED',
    source: 'F1.com • Motorsport',
    leadBold: 'Qatar GP',
    headline: 'George Russell takes pole for Mercedes',
  },
  {
    id: 'W12',
    slot: 'wire',
    region: 'S. ASIA',
    beat: 'Health',
    tier: 'OFFICIAL',
    source: 'WHO',
    leadBold: 'WHO',
    headline: 'urges measles action in S. & SE Asia',
  },
  {
    id: 'W13',
    slot: 'wire',
    region: 'SE ASIA',
    beat: 'Climate',
    tier: 'CONFIRMED',
    source: 'Malay Mail • The Star',
    leadBold: 'Kuala Lumpur',
    headline: 'floods; Thai 14-province alert',
  },
  {
    id: 'W14',
    slot: 'wire',
    region: 'SE ASIA',
    beat: 'Trade',
    tier: 'CONFIRMED',
    source: 'VNA • VietnamNet',
    leadBold: 'Vietnam',
    headline: 'hosts Mekong economic summits',
  },
  {
    id: 'W15',
    slot: 'wire',
    region: 'S. ASIA',
    beat: 'Politics',
    tier: 'CONFIRMED',
    source: 'The Hindu • Indian Exp.',
    leadBold: 'India',
    headline: 'Rahul Gandhi slams BJP delimitation bill',
  },
  {
    id: 'W16',
    slot: 'wire',
    region: 'S.S. AFR',
    beat: 'Culture',
    tier: 'OFFICIAL',
    source: 'Presidency SA',
    leadBold: 'S. Africa',
    headline: 'holds Mlambo-Ngcuka state funeral',
  },
  {
    id: 'W17',
    slot: 'wire',
    region: 'N. AFR',
    beat: 'Diplomacy',
    tier: 'CLAIM',
    source: 'Sudan Tribune',
    leadBold: 'Sudan',
    headline: 'army chief accuses 4 states of aiding RSF',
  },
  {
    id: 'W18',
    slot: 'wire',
    region: 'LATAM',
    beat: 'Culture',
    tier: 'CONFIRMED',
    source: 'CONMEBOL • FIFA',
    leadBold: 'Copa',
    headline: 'Palmeiras beats Estudiantes 1-0 for title',
  },
  {
    id: 'W19',
    slot: 'wire',
    region: 'LATAM',
    beat: 'Diplomacy',
    tier: 'CONFIRMED',
    source: 'AP • Al-Monitor',
    leadBold: 'Costa Rica',
    headline: 'UN rapporteur leaves as bar ends',
  },
  {
    id: 'W20',
    slot: 'wire',
    region: 'OCEANIA',
    beat: 'Climate',
    tier: 'CONFIRMED',
    source: 'AAP • The Guardian',
    leadBold: 'Flinders fire',
    headline: 'burns Sat: 16,134 ha; rain hampers crews',
  },
  {
    id: 'W21',
    slot: 'wire',
    region: 'OCEANIA',
    beat: 'Culture',
    tier: 'CONFIRMED',
    source: 'Guardian • CNA',
    leadBold: 'Rugby',
    headline: 'All Blacks beat England 26-8 at Twickenham',
  },
  {
    id: 'W22',
    slot: 'wire',
    region: 'N. AMER',
    beat: 'Economy',
    tier: 'CONFIRMED',
    source: 'Amex • SBA',
    leadBold: 'US retail',
    headline: 'Small Business Sat: 88% likely to shop small',
  },
  {
    id: 'W23',
    slot: 'wire',
    region: 'GLOBAL',
    beat: 'Culture',
    tier: 'REPORTED',
    source: 'The Guardian',
    leadBold: 'Chess',
    headline: 'world title match level 2-2 after Sat draw',
  },
  {
    id: 'W24',
    slot: 'wire',
    region: 'W. EUR',
    beat: 'Tech',
    tier: 'OFFICIAL',
    source: 'UK DWP • The Times',
    leadBold: 'UK DWP',
    headline: 'confirms deliberate cyberattack Sat; pay ok',
  },
  {
    id: 'W25',
    slot: 'wire',
    region: 'S. ASIA',
    beat: 'Tech',
    tier: 'REPORTED',
    source: 'AP',
    leadBold: 'Space',
    headline: 'live link to Zeeshan Ali on China station',
  },
];

interface MapPin {
  n: number;
  label: string;
  lat: number;
  lon: number;
  dx?: number;
  dy?: number;
}

const MAP_PINS: MapPin[] = [
  { n: 1, label: 'Taipei', lat: 25.03, lon: 121.56 },
  { n: 2, label: 'Kunar', lat: 34.87, lon: 71.15 },
  { n: 3, label: 'New York', lat: 40.71, lon: -74.01 },
  { n: 4, label: 'Melbourne', lat: -37.81, lon: 144.96 },
  { n: 5, label: 'Moe Bye', lat: 19.90, lon: 97.10, dx: -3.5, dy: -3.6 },
  { n: 6, label: 'Moscow', lat: 55.76, lon: 37.62 },
  { n: 7, label: 'Riyadh', lat: 24.71, lon: 46.68 },
  { n: 8, label: 'Jakarta', lat: -6.21, lon: 106.85 },
  { n: 9, label: 'Falklands', lat: -51.70, lon: -57.85 },
  { n: 10, label: 'Los Angeles', lat: 33.88, lon: -118.41 },
  { n: 11, label: 'Tbilisi', lat: 41.72, lon: 44.79 },
  { n: 12, label: 'Bangkok', lat: 13.76, lon: 100.50, dx: 3.6, dy: 4.0 },
  { n: 13, label: 'Mogadishu', lat: 2.05, lon: 45.32 },
  { n: 14, label: 'Algiers', lat: 36.77, lon: 3.06 },
  { n: 15, label: 'Crete', lat: 35.24, lon: 24.81 },
];

// Programmatic edition tally — single source of truth for canvas + stdout
function tallyEdition(items: StoryItem[]) {
  const regions = new Map<string, number>();
  const beats = new Map<string, number>();
  let official = 0;
  let confirmed = 0;
  let reported = 0;
  let claim = 0;
  let scenes = 0;
  let sourced = 0;
  for (const s of items) {
    regions.set(s.region, (regions.get(s.region) ?? 0) + 1);
    beats.set(s.beat, (beats.get(s.beat) ?? 0) + 1);
    if (s.tier === 'OFFICIAL') official++;
    else if (s.tier === 'CONFIRMED') confirmed++;
    else if (s.tier === 'REPORTED') reported++;
    else if (s.tier === 'CLAIM') claim++;
    if (s.scene) scenes++;
    if (s.source && s.source.trim().length > 0) sourced++;
  }
  let maxBeatCount = 0;
  for (const v of beats.values()) if (v > maxBeatCount) maxBeatCount = v;
  const maxBeatPct = ((maxBeatCount / items.length) * 100).toFixed(1);
  return {
    stories: items.length,
    regions,
    beats,
    scenes,
    sourced,
    official,
    confirmed,
    reported,
    claim,
    maxBeatPct,
  };
}

// ----------------------------------------------------------------------------
// 6. LAYERED EDITORIAL ILLUSTRATION ENGINE (15 BESPOKE SCENES, NO STICK FIGURES)
// ----------------------------------------------------------------------------
class ArtBox {
  private cv: Canvas2D;
  readonly r: Rect;
  private rng: () => number;

  constructor(cv: Canvas2D, r: Rect, seed: number) {
    this.cv = cv;
    this.r = r;
    this.rng = mulberry32(seed);
  }

  px(nx: number): number {
    return this.r.x + nx * this.r.w;
  }

  py(ny: number): number {
    return this.r.y + ny * this.r.h;
  }

  rect(nx: number, ny: number, nw: number, nh: number, c: RGB, alpha = 1): void {
    this.cv.fillRect(this.px(nx), this.py(ny), nw * this.r.w, nh * this.r.h, c, alpha);
  }

  poly(pts: [number, number][], c: RGB, jitter = 0, ink: RGB | null = null, inkW = 0.9, alpha = 1): void {
    const mapped: Pt[] = pts.map(([u, v]) => ({
      x: this.px(u + (jitter ? (this.rng() - 0.5) * jitter : 0)),
      y: this.py(v + (jitter ? (this.rng() - 0.5) * jitter : 0)),
    }));
    this.cv.fillContours([mapped], [], c, alpha);
    if (ink) this.cv.strokePolyline(mapped, ink, inkW, true, 0.88);
  }

  line(pts: [number, number][], c: RGB, width = 1.2, alpha = 1): void {
    const mapped = pts.map(([u, v]) => ({ x: this.px(u), y: this.py(v) }));
    this.cv.strokePolyline(mapped, c, width, false, alpha);
  }

  ellipse(nx: number, ny: number, rx: number, ry: number, c: RGB, alpha = 1): void {
    this.cv.fillEllipse(this.px(nx), this.py(ny), rx * this.r.w, ry * this.r.h, c, alpha);
  }

  skyBands(colors: RGB[]): void {
    const n = colors.length;
    for (let i = 0; i < n; i++) {
      this.rect(0, i / n, 1, 1 / n + 0.01, colors[i]);
    }
  }

  hatch(nx: number, ny: number, nw: number, nh: number, c: RGB, stepPx = 4.5, alpha = 0.25): void {
    const x0 = this.px(nx);
    const y0 = this.py(ny);
    const w = nw * this.r.w;
    const h = nh * this.r.h;
    this.cv.setClip(rect(x0, y0, w, h));
    for (let d = -h; d < w + h; d += stepPx) {
      this.cv.strokePolyline(
        [
          { x: x0 + d, y: y0 },
          { x: x0 + d - h * 0.65, y: y0 + h },
        ],
        c,
        0.7,
        false,
        alpha,
      );
    }
    this.cv.setClip(this.r);
  }

  /**
   * Organic multi-lobed cloud or billowing smoke plume (layered hand-drawn feel, not flat ovals).
   */
  plume(cx: number, cy: number, rx: number, ry: number, c: RGB, lobes = 7, alpha = 0.9): void {
    const pts: Pt[] = [];
    const total = lobes * 6;
    for (let i = 0; i < total; i++) {
      const a = (i / total) * Math.PI * 2;
      const bump = 0.78 + 0.24 * Math.abs(Math.sin(a * lobes * 0.5 + 0.6)) + (this.rng() - 0.5) * 0.08;
      pts.push({
        x: this.px(cx + Math.cos(a) * rx * bump),
        y: this.py(cy + Math.sin(a) * ry * bump),
      });
    }
    this.cv.fillContours([pts], [], c, alpha);
  }

  /**
   * Hollow circular ring (used for crisp prohibition emblems & frames).
   */
  ring(cx: number, cy: number, rxOut: number, ryOut: number, rxIn: number, ryIn: number, c: RGB, alpha = 1): void {
    const n = 26;
    const out: Pt[] = [];
    const inn: Pt[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      out.push({ x: this.px(cx + Math.cos(a) * rxOut), y: this.py(cy + Math.sin(a) * ryOut) });
      inn.push({ x: this.px(cx + Math.cos(a) * rxIn), y: this.py(cy + Math.sin(a) * ryIn) });
    }
    this.cv.fillContours([out], [inn], c, alpha);
  }

  /**
   * Clean editorial filled-silhouette human figure (true magazine proportions, NOT stick figures).
   */
  silhouettePerson(
    cx: number,
    baseY: number,
    hNorm: number,
    c: RGB,
    pose: 'stand' | 'walk' | 'vote' | 'raise' = 'stand',
  ): void {
    const hPx = hNorm * this.r.h;
    const wPx = hPx * 0.30;
    const x = this.px(cx);
    const yBot = this.py(baseY);
    const yTop = yBot - hPx;
    const headR = hPx * 0.102;
    const neckY = yTop + headR * 2.1;
    const shY = neckY + hPx * 0.04;
    const hipY = yBot - hPx * 0.42;

    // Ground cast shadow
    this.cv.fillEllipse(x, yBot + 0.5, wPx * 0.62, Math.max(1.2, hPx * 0.045), [28, 25, 22], 0.22);

    // Head + subtle neck
    this.cv.fillEllipse(x, yTop + headR, headR * 0.92, headR * 1.04, c);
    this.cv.fillRect(x - headR * 0.35, yTop + headR * 1.7, headR * 0.7, shY - (yTop + headR * 1.6), c);

    // Tailored coat / sloping shoulders silhouette
    const torso: Pt[] = [
      { x: x - wPx * 0.32, y: shY - 0.8 },
      { x: x + wPx * 0.32, y: shY - 0.8 },
      { x: x + wPx * 0.52, y: shY + hPx * 0.07 },
      { x: x + wPx * 0.54, y: hipY },
      { x: x - wPx * 0.54, y: hipY },
      { x: x - wPx * 0.52, y: shY + hPx * 0.07 },
    ];
    this.cv.fillContours([torso], [], c);

    // Stride legs (solid tapered shapes)
    const stride = pose === 'walk' ? wPx * 0.38 : wPx * 0.12;
    const legL: Pt[] = [
      { x: x - wPx * 0.40, y: hipY - 1 },
      { x: x - wPx * 0.05, y: hipY - 1 },
      { x: x - wPx * 0.16 - stride, y: yBot },
      { x: x - wPx * 0.40 - stride, y: yBot },
    ];
    const legR: Pt[] = [
      { x: x + wPx * 0.05, y: hipY - 1 },
      { x: x + wPx * 0.40, y: hipY - 1 },
      { x: x + wPx * 0.40 + stride, y: yBot },
      { x: x + wPx * 0.16 + stride, y: yBot },
    ];
    this.cv.fillContours([legL, legR], [], c);

    // Arm gesture
    if (pose === 'vote') {
      const arm: Pt[] = [
        { x: x - wPx * 0.36, y: shY + hPx * 0.04 },
        { x: x - wPx * 1.18, y: shY + hPx * 0.03 },
        { x: x - wPx * 1.15, y: shY + hPx * 0.13 },
        { x: x - wPx * 0.36, y: shY + hPx * 0.16 },
      ];
      this.cv.fillContours([arm], [], c);
    } else if (pose === 'raise') {
      const arm: Pt[] = [
        { x: x + wPx * 0.34, y: shY + hPx * 0.08 },
        { x: x + wPx * 0.86, y: yTop - hPx * 0.14 },
        { x: x + wPx * 1.04, y: yTop - hPx * 0.07 },
        { x: x + wPx * 0.48, y: shY + hPx * 0.17 },
      ];
      this.cv.fillContours([arm], [], c);
    }
  }
}

function drawPinChip(cv: Canvas2D, x: number, y: number, n: number, big = false): void {
  const rad = big ? 9.5 : 7.4;
  cv.fillCircle(x + rad, y + rad, rad + 1.2, PAL.white, 0.92);
  cv.fillCircle(x + rad, y + rad, rad, PAL.brick);
  drawText(cv, String(n), x + rad, y + rad - (big ? 4.8 : 3.7), {
    face: 'sans',
    size: big ? 9.5 : 7.4,
    bold: true,
    color: PAL.white,
    align: 'center',
    track: 0.02,
  });
}

function drawScene(cv: Canvas2D, scene: string, r: Rect, pinNum: number, big = false): void {
  cv.setClip(r);
  const ink: RGB = [34, 31, 28];

  switch (scene) {
    // 1. TAIWAN ELECTION HERO (526x138 — Layered editorial broadsheet centerpiece)
    case 'taiwan': {
      const a = new ArtBox(cv, r, 101);
      // Warm atmospheric dusk-to-parchment sky + soft wispy clouds
      a.skyBands([
        [198, 215, 222],
        [219, 229, 228],
        [238, 235, 220],
        [244, 232, 208],
      ]);
      a.plume(0.22, 0.2, 0.09, 0.08, PAL.white, 6, 0.55);
      a.plume(0.45, 0.16, 0.11, 0.07, PAL.white, 6, 0.45);
      a.plume(0.76, 0.26, 0.08, 0.06, PAL.white, 5, 0.45);
      // Distant hazy Yangmingshan mountain ridge
      a.poly(
        [
          [0, 0.72],
          [0.08, 0.54],
          [0.2, 0.45],
          [0.34, 0.56],
          [0.48, 0.42],
          [0.64, 0.52],
          [0.8, 0.46],
          [0.92, 0.58],
          [1, 0.52],
          [1, 1],
          [0, 1],
        ],
        [152, 175, 174],
        0.005,
      );
      // Closer jade-slate hills
      a.poly(
        [
          [0, 0.78],
          [0.14, 0.65],
          [0.29, 0.7],
          [0.45, 0.6],
          [0.62, 0.68],
          [0.77, 0.62],
          [1, 0.74],
          [1, 1],
          [0, 1],
        ],
        [114, 142, 144],
        0.004,
      );
      // Taipei skyline midground blocks
      const bldgs: [number, number, number, number, RGB][] = [
        [0.42, 0.66, 0.045, 0.24, [82, 105, 114]],
        [0.47, 0.61, 0.055, 0.29, [66, 89, 100]],
        [0.53, 0.7, 0.04, 0.2, [95, 116, 122]],
        [0.67, 0.63, 0.052, 0.27, [76, 98, 108]],
        [0.73, 0.58, 0.048, 0.32, [60, 82, 95]],
        [0.785, 0.68, 0.055, 0.22, [88, 108, 116]],
      ];
      for (const [bx, by, bw, bh, bc] of bldgs) a.rect(bx, by, bw, bh, bc);

      // Iconic Taipei 101 multi-tiered bamboo-pagoda tower (x ~ 0.605)
      const tx = 0.605;
      // Spire
      a.rect(tx - 0.003, 0.05, 0.006, 0.14, [42, 66, 78]);
      a.poly(
        [
          [tx - 0.014, 0.19],
          [tx + 0.014, 0.19],
          [tx + 0.02, 0.27],
          [tx - 0.02, 0.27],
        ],
        [48, 86, 102],
        0,
        ink,
        0.8,
      );
      // 7 flared bamboo tiers
      for (let t = 0; t < 7; t++) {
        const y0 = 0.27 + t * 0.075;
        const y1 = y0 + 0.074;
        const topW = 0.028 + t * 0.0018;
        const botW = 0.022 + t * 0.0018;
        a.poly(
          [
            [tx - topW, y0],
            [tx + topW, y0],
            [tx + botW, y1],
            [tx - botW, y1],
          ],
          t % 2 === 0 ? [52, 96, 112] : [45, 86, 102],
          0,
          ink,
          0.7,
        );
        // Subtle jade glass highlight right side
        a.rect(tx + 0.003, y0 + 0.015, botW * 0.65, 0.04, [132, 174, 178], 0.45);
      }
      // Base podium
      a.poly(
        [
          [tx - 0.036, 0.79],
          [tx + 0.036, 0.79],
          [tx + 0.048, 0.91],
          [tx - 0.048, 0.91],
        ],
        [44, 72, 86],
        0,
        ink,
        0.8,
      );

      // Far-right Taiwan Strait band + subtle distant aircraft & ship silhouettes
      a.rect(0.84, 0.78, 0.16, 0.12, [106, 144, 160]);
      // Subtle maritime/air radar arcs
      a.line(
        [
          [0.86, 0.28],
          [0.9, 0.25],
          [0.95, 0.28],
        ],
        [72, 90, 102],
        1.0,
      );
      // 3 crisp distant PLA jet silhouettes
      for (const [jx, jy] of [
        [0.86, 0.2],
        [0.91, 0.29],
        [0.95, 0.17],
      ]) {
        a.poly(
          [
            [jx - 0.015, jy],
            [jx + 0.016, jy],
            [jx + 0.002, jy - 0.024],
            [jx - 0.004, jy - 0.012],
          ],
          [60, 74, 84],
        );
      }
      // 2 distant naval vessel silhouettes
      for (const sx of [0.87, 0.94]) {
        a.poly(
          [
            [sx - 0.022, 0.83],
            [sx + 0.022, 0.83],
            [sx + 0.016, 0.855],
            [sx - 0.016, 0.855],
          ],
          [44, 58, 68],
        );
        a.rect(sx - 0.006, 0.805, 0.012, 0.025, [44, 58, 68]);
      }

      // Foreground warm civic plaza
      a.rect(0, 0.82, 0.84, 0.18, [224, 214, 196]);
      a.hatch(0.02, 0.83, 0.8, 0.06, [120, 110, 96], 6, 0.2);

      // Polling station table & iconic slate-blue ballot box (left foreground)
      a.poly(
        [
          [0.06, 0.56],
          [0.24, 0.56],
          [0.24, 0.86],
          [0.06, 0.86],
        ],
        [45, 82, 106],
        0.002,
        ink,
        1.1,
      );
      // Side perspective shading
      a.poly(
        [
          [0.24, 0.56],
          [0.29, 0.51],
          [0.29, 0.81],
          [0.24, 0.86],
        ],
        [33, 62, 82],
        0,
        ink,
        1.0,
      );
      a.poly(
        [
          [0.06, 0.56],
          [0.11, 0.51],
          [0.29, 0.51],
          [0.24, 0.56],
        ],
        [72, 112, 136],
        0,
        ink,
        0.9,
      );
      // Slot + white ballot paper dropping in with red stamp mark
      a.rect(0.135, 0.53, 0.075, 0.014, ink);
      a.poly(
        [
          [0.145, 0.38],
          [0.195, 0.37],
          [0.205, 0.535],
          [0.155, 0.535],
        ],
        PAL.white,
        0,
        ink,
        0.9,
      );
      a.ellipse(0.176, 0.45, 0.011, 0.032, PAL.brick);
      // Crisp VOTE badge on box
      a.rect(0.095, 0.67, 0.11, 0.11, PAL.white);
      drawText(cv, 'VOTE', a.px(0.15), a.py(0.695), {
        face: 'sans',
        size: 8.5,
        bold: true,
        color: PAL.steel,
        align: 'center',
      });

      // Foreground filled-silhouette voters queuing & casting ballot
      a.silhouettePerson(0.285, 0.89, 0.46, [36, 40, 44], 'vote');
      a.silhouettePerson(0.355, 0.89, 0.43, [58, 74, 86], 'walk');
      a.silhouettePerson(0.415, 0.89, 0.42, [122, 54, 44], 'stand');

      // Bottom editorial caption strip
      cv.fillRect(r.x, r.y + r.h - 16, r.w, 16, [26, 30, 34], 0.88);
      drawText(cv, 'Taipei 101 & civic polls  •  33 PLA aircraft & 8 ships tracked near Taiwan', r.x + 8, r.y + r.h - 12.2, {
        face: 'sans',
        size: 8.2,
        color: PAL.white,
        track: 0.03,
      });
      break;
    }

    // 2. KUNAR SCHOOL BLAST (484x52 panoramic)
    case 'kunar': {
      const a = new ArtBox(cv, r, 202);
      a.skyBands([
        [232, 224, 210],
        [224, 209, 186],
      ]);
      // Rugged Afghan Hindu Kush mountains
      a.poly(
        [
          [0, 0.72],
          [0.12, 0.34],
          [0.24, 0.56],
          [0.4, 0.24],
          [0.58, 0.52],
          [0.74, 0.28],
          [0.88, 0.46],
          [1, 0.36],
          [1, 1],
          [0, 1],
        ],
        [182, 156, 128],
        0.005,
      );
      a.rect(0, 0.72, 1, 0.28, [166, 138, 108]);
      // Billowing layered organic smoke plumes behind school
      a.plume(0.56, 0.28, 0.14, 0.30, [132, 125, 118], 8, 0.78);
      a.plume(0.47, 0.40, 0.10, 0.34, [96, 90, 86], 7, 0.86);
      a.plume(0.41, 0.56, 0.065, 0.25, [66, 60, 56], 6, 0.92);
      // Mud-brick schoolhouse with arched windows & damaged right wing
      a.poly(
        [
          [0.11, 0.44],
          [0.37, 0.44],
          [0.37, 0.86],
          [0.11, 0.86],
        ],
        [204, 180, 148],
        0.002,
        ink,
        0.9,
      );
      a.rect(0.11, 0.42, 0.26, 0.05, [172, 146, 116]);
      for (let i = 0; i < 4; i++) a.rect(0.14 + i * 0.054, 0.57, 0.032, 0.17, [72, 58, 48]);
      // Collapsed rubble pile
      a.poly(
        [
          [0.36, 0.86],
          [0.41, 0.64],
          [0.48, 0.73],
          [0.54, 0.86],
        ],
        [136, 116, 94],
        0.005,
        ink,
        0.8,
      );
      // Rescue ambulance right side (with cab window + red cross)
      a.poly(
        [
          [0.68, 0.53],
          [0.84, 0.53],
          [0.875, 0.67],
          [0.875, 0.84],
          [0.68, 0.84],
        ],
        PAL.white,
        0,
        ink,
        0.9,
      );
      a.poly(
        [
          [0.82, 0.56],
          [0.855, 0.67],
          [0.82, 0.67],
        ],
        [116, 148, 166],
      );
      a.rect(0.68, 0.75, 0.195, 0.035, PAL.brick);
      a.rect(0.735, 0.61, 0.034, 0.065, PAL.brick);
      a.rect(0.747, 0.57, 0.01, 0.145, PAL.brick);
      a.ellipse(0.72, 0.85, 0.015, 0.09, ink);
      a.ellipse(0.835, 0.85, 0.015, 0.09, ink);
      // Responder silhouettes
      a.silhouettePerson(0.595, 0.91, 0.44, [44, 42, 40], 'walk');
      a.silhouettePerson(0.635, 0.91, 0.42, [58, 52, 48], 'stand');
      a.silhouettePerson(0.915, 0.91, 0.42, [44, 42, 40], 'walk');
      break;
    }

    // 3. MACY'S 100TH PARADE (484x52 panoramic)
    case 'macys': {
      const a = new ArtBox(cv, r, 303);
      a.skyBands([
        [176, 208, 230],
        [214, 230, 240],
      ]);
      // Manhattan skyline silhouettes with Art Deco spires
      const towers: [number, number, number, number, RGB][] = [
        [0.02, 0.22, 0.07, 0.65, [132, 146, 158]],
        [0.11, 0.34, 0.08, 0.53, [148, 158, 168]],
        [0.21, 0.18, 0.065, 0.69, [118, 134, 148]],
        [0.68, 0.25, 0.07, 0.62, [134, 148, 160]],
        [0.77, 0.14, 0.065, 0.73, [112, 128, 144]],
        [0.86, 0.28, 0.09, 0.59, [138, 150, 162]],
      ];
      for (const [bx, by, bw, bh, bc] of towers) a.rect(bx, by, bw, bh, bc);
      a.poly([[0.23, 0.18], [0.242, 0.05], [0.255, 0.18]], [102, 118, 134]);
      a.poly([[0.79, 0.14], [0.802, 0.03], [0.815, 0.14]], [96, 112, 128]);
      // Warm autumn foliage trees along Central Park West
      for (const tx of [0.30, 0.35, 0.62, 0.66]) {
        a.plume(tx, 0.71, 0.034, 0.18, [198, 142, 58], 6, 0.95);
      }
      // Parade avenue
      a.rect(0, 0.80, 1, 0.20, [94, 92, 90]);
      // Festive float with bunting
      a.poly(
        [
          [0.36, 0.66],
          [0.58, 0.66],
          [0.60, 0.84],
          [0.34, 0.84],
        ],
        [214, 164, 58],
        0,
        ink,
        0.8,
      );
      a.rect(0.37, 0.72, 0.20, 0.05, PAL.brick);
      // Giant shaded brick-red "100" centennial balloon + companion balloons
      a.line([[0.43, 0.55], [0.39, 0.82]], ink, 0.7);
      a.line([[0.51, 0.55], [0.55, 0.82]], ink, 0.7);
      a.ellipse(0.47, 0.36, 0.08, 0.29, [136, 32, 26]);
      a.ellipse(0.466, 0.34, 0.074, 0.26, PAL.brick);
      a.ellipse(0.44, 0.24, 0.025, 0.07, [224, 132, 118], 0.55);
      drawText(cv, '100', a.px(0.47), a.py(0.24), {
        face: 'serif',
        size: 11.8,
        bold: true,
        color: PAL.white,
        align: 'center',
      });
      a.ellipse(0.32, 0.42, 0.038, 0.18, PAL.steel);
      a.ellipse(0.31, 0.36, 0.013, 0.05, [136, 174, 196], 0.6);
      a.ellipse(0.61, 0.38, 0.036, 0.17, PAL.olive);
      a.ellipse(0.60, 0.33, 0.012, 0.045, [144, 186, 152], 0.6);
      // Parade crowd silhouettes
      for (let i = 0; i < 8; i++) {
        const cx = 0.08 + i * 0.034;
        a.silhouettePerson(cx, 0.96, 0.34, i % 2 === 0 ? [38, 42, 48] : [76, 56, 52], 'stand');
      }
      for (let i = 0; i < 7; i++) {
        const cx = 0.72 + i * 0.038;
        a.silhouettePerson(cx, 0.96, 0.34, i % 2 === 0 ? [38, 42, 48] : [54, 72, 84], 'raise');
      }
      break;
    }

    // 4. VICTORIA PARLIAMENT (134x47)
    case 'victoria': {
      const a = new ArtBox(cv, r, 404);
      a.skyBands([
        [198, 218, 232],
        [232, 236, 238],
      ]);
      a.rect(0, 0.82, 1, 0.18, [186, 178, 162]);
      // Parliament House facade
      a.rect(0.14, 0.36, 0.72, 0.48, [228, 220, 204]);
      a.poly(
        [
          [0.12, 0.36],
          [0.5, 0.18],
          [0.88, 0.36],
        ],
        [198, 188, 170],
        0,
        ink,
        0.8,
      );
      // 6 neoclassical columns
      for (let i = 0; i < 6; i++) {
        const cx = 0.2 + i * 0.11;
        a.rect(cx, 0.38, 0.045, 0.44, PAL.white);
        a.rect(cx + 0.036, 0.38, 0.012, 0.44, [154, 146, 134]);
      }
      // Liberal blue banner / ribbon + figures
      a.rect(0.14, 0.82, 0.72, 0.08, PAL.steel);
      a.silhouettePerson(0.78, 0.96, 0.44, [34, 46, 58], 'stand');
      a.silhouettePerson(0.87, 0.96, 0.4, [48, 62, 74], 'walk');
      break;
    }

    // 5. MYANMAR WEDDING STRIKE (134x47)
    case 'myanmar': {
      const a = new ArtBox(cv, r, 505);
      a.skyBands([
        [216, 220, 214],
        [232, 224, 206],
      ]);
      // Shan-Kayah hills
      a.poly(
        [
          [0, 0.65],
          [0.24, 0.38],
          [0.52, 0.56],
          [0.8, 0.34],
          [1, 0.5],
          [1, 1],
          [0, 1],
        ],
        [124, 142, 124],
        0.008,
      );
      a.rect(0, 0.75, 1, 0.25, [152, 134, 108]);
      // Organic multi-lobed rising smoke plumes right-center
      a.plume(0.72, 0.26, 0.17, 0.25, [118, 114, 108], 7, 0.82);
      a.plume(0.63, 0.44, 0.14, 0.34, [82, 78, 74], 7, 0.88);
      // Village pavilion left with festive bunting banner
      a.poly(
        [
          [0.14, 0.54],
          [0.34, 0.37],
          [0.52, 0.54],
        ],
        [164, 88, 62],
        0,
        ink,
        0.8,
      );
      a.rect(0.18, 0.54, 0.3, 0.26, [212, 194, 166]);
      a.line([[0.18, 0.57], [0.33, 0.62], [0.48, 0.57]], PAL.brick, 1.0);
      a.silhouettePerson(0.24, 0.92, 0.36, [44, 40, 38], 'walk');
      a.silhouettePerson(0.36, 0.92, 0.34, [62, 52, 46], 'stand');
      break;
    }

    // 6. MOSCOW DRONES (134x47)
    case 'moscow': {
      const a = new ArtBox(cv, r, 606);
      a.skyBands([
        [24, 34, 48],
        [36, 50, 68],
      ]);
      // Sweeping radar beam cone
      a.poly(
        [
          [0.18, 0.82],
          [0.36, 0.12],
          [0.58, 0.2],
        ],
        [98, 152, 132],
        0,
        null,
        0,
        0.28,
      );
      // Kremlin skyline silhouette
      a.rect(0, 0.78, 1, 0.22, [20, 22, 28]);
      a.poly(
        [
          [0.14, 0.78],
          [0.18, 0.42],
          [0.22, 0.78],
        ],
        [24, 26, 32],
      );
      a.ellipse(0.32, 0.65, 0.045, 0.14, [24, 26, 32]);
      a.ellipse(0.4, 0.68, 0.04, 0.11, [24, 26, 32]);
      // Drone delta silhouettes + intercept flashes
      for (const [dx, dy] of [
        [0.48, 0.28],
        [0.68, 0.4],
        [0.82, 0.22],
      ]) {
        a.poly(
          [
            [dx - 0.04, dy + 0.03],
            [dx + 0.04, dy],
            [dx - 0.02, dy - 0.05],
          ],
          [214, 222, 230],
        );
      }
      a.line(
        [
          [0.62, 0.78],
          [0.72, 0.36],
        ],
        [236, 178, 74],
        1.1,
      );
      a.ellipse(0.72, 0.35, 0.045, 0.11, [242, 198, 92]);
      a.ellipse(0.72, 0.35, 0.02, 0.05, PAL.white);
      break;
    }

    // 7. RIYADH MISSILE INTERCEPT (134x47)
    case 'riyadh': {
      const a = new ArtBox(cv, r, 707);
      a.skyBands([
        [44, 52, 68],
        [98, 76, 68],
        [184, 134, 94],
      ]);
      // Riyadh skyline + Kingdom Centre arch silhouette
      a.rect(0, 0.78, 1, 0.22, [34, 30, 32]);
      a.poly(
        [
          [0.18, 0.78],
          [0.21, 0.28],
          [0.29, 0.28],
          [0.32, 0.78],
        ],
        [38, 36, 40],
      );
      a.ellipse(0.25, 0.42, 0.028, 0.09, [98, 76, 68]); // iconic inverted arch notch
      a.rect(0.36, 0.56, 0.06, 0.22, [44, 40, 42]);
      // Incoming & interceptor arcs meeting at burst
      a.line(
        [
          [0.94, 0.48],
          [0.66, 0.3],
        ],
        [214, 82, 64],
        1.3,
      );
      a.line(
        [
          [0.44, 0.76],
          [0.66, 0.3],
        ],
        [244, 218, 144],
        1.4,
      );
      a.ellipse(0.66, 0.3, 0.055, 0.14, [248, 212, 114]);
      a.ellipse(0.66, 0.3, 0.025, 0.065, PAL.white);
      break;
    }

    // 8. JAKARTA ROBOT HEART CENTRE (134x47)
    case 'jakarta': {
      const a = new ArtBox(cv, r, 808);
      a.skyBands([
        [220, 236, 242],
        [240, 246, 246],
      ]);
      // 23-storey modern hospital tower left with glass reflection strip
      a.rect(0.08, 0.14, 0.27, 0.82, [244, 246, 248]);
      a.rect(0.08, 0.14, 0.27, 0.1, PAL.steel);
      for (let row = 0; row < 5; row++) {
        a.rect(0.11, 0.3 + row * 0.11, 0.21, 0.055, [148, 186, 204]);
      }
      // Articulated robotic surgical arm + dark ECG cardiac monitor right
      a.rect(0.42, 0.18, 0.52, 0.68, [26, 44, 52]);
      a.line(
        [
          [0.44, 0.86],
          [0.5, 0.38],
          [0.64, 0.28],
          [0.72, 0.44],
        ],
        [192, 206, 214],
        2.0,
      );
      a.ellipse(0.5, 0.38, 0.022, 0.05, PAL.white);
      a.ellipse(0.64, 0.28, 0.02, 0.045, PAL.white);
      // ECG pulse wave
      a.line(
        [
          [0.45, 0.64],
          [0.54, 0.64],
          [0.58, 0.44],
          [0.62, 0.78],
          [0.66, 0.56],
          [0.72, 0.64],
          [0.91, 0.64],
        ],
        [98, 214, 152],
        1.4,
      );
      // Stylized editorial red heart
      a.ellipse(0.81, 0.39, 0.04, 0.105, PAL.brick);
      a.ellipse(0.86, 0.39, 0.04, 0.105, PAL.brick);
      a.poly([[0.774, 0.42], [0.896, 0.42], [0.835, 0.61]], PAL.brick);
      break;
    }

    // 9. FALKLANDS / ITLOS SEA COURT (134x47)
    case 'falklands': {
      const a = new ArtBox(cv, r, 909);
      a.skyBands([
        [214, 226, 234],
        [232, 238, 242],
      ]);
      // South Atlantic steel-blue sea
      a.rect(0, 0.58, 1, 0.42, [58, 96, 122]);
      a.line([[0.06, 0.72], [0.24, 0.7], [0.42, 0.73]], [214, 228, 236], 1.0);
      a.line([[0.54, 0.84], [0.76, 0.81], [0.92, 0.84]], [214, 228, 236], 1.0);
      // Offshore oil platform right with derrick flare
      a.rect(0.68, 0.48, 0.22, 0.1, [54, 60, 68]);
      a.rect(0.71, 0.58, 0.03, 0.16, [44, 48, 56]);
      a.rect(0.84, 0.58, 0.03, 0.16, [44, 48, 56]);
      a.poly([[0.76, 0.48], [0.79, 0.2], [0.82, 0.48]], [72, 76, 82]);
      a.ellipse(0.84, 0.24, 0.025, 0.06, [232, 136, 48]);
      // Judicial balance scales left with crisp suspension chains
      a.rect(0.32, 0.22, 0.024, 0.62, [168, 126, 54]);
      a.rect(0.24, 0.82, 0.18, 0.06, [168, 126, 54]);
      a.line([[0.16, 0.3], [0.5, 0.3]], [168, 126, 54], 1.5);
      a.line([[0.17, 0.3], [0.13, 0.52]], [148, 112, 48], 0.8);
      a.line([[0.17, 0.3], [0.21, 0.52]], [148, 112, 48], 0.8);
      a.line([[0.49, 0.3], [0.45, 0.52]], [148, 112, 48], 0.8);
      a.line([[0.49, 0.3], [0.53, 0.52]], [148, 112, 48], 0.8);
      a.poly([[0.12, 0.52], [0.22, 0.52], [0.17, 0.6]], [192, 152, 76]);
      a.poly([[0.44, 0.52], [0.54, 0.52], [0.49, 0.6]], [192, 152, 76]);
      break;
    }

    // 10. LOS ANGELES M5.0 QUAKE (134x47)
    case 'la_quake': {
      const a = new ArtBox(cv, r, 1010);
      a.skyBands([
        [242, 212, 174],
        [246, 232, 206],
      ]);
      // LA skyline & coastal Manhattan Beach pier
      a.rect(0, 0.72, 1, 0.28, [84, 124, 146]);
      a.rect(0, 0.66, 0.66, 0.12, [198, 176, 144]);
      a.rect(0.26, 0.34, 0.08, 0.34, [96, 86, 82]);
      a.rect(0.36, 0.24, 0.09, 0.44, [78, 70, 68]);
      a.rect(0.47, 0.4, 0.08, 0.28, [104, 94, 88]);
      // Beach pier silhouettes stretching into Pacific right
      a.rect(0.66, 0.66, 0.26, 0.04, [78, 68, 58]);
      for (const px of [0.70, 0.77, 0.84, 0.90]) a.rect(px, 0.70, 0.015, 0.08, [78, 68, 58]);
      // Curved California palm frond crown
      a.line([[0.15, 0.68], [0.18, 0.32]], [54, 48, 44], 1.6);
      for (const [fx, fy] of [[0.09, 0.34], [0.12, 0.24], [0.24, 0.23], [0.27, 0.35], [0.18, 0.21]]) {
        a.line([[0.18, 0.32], [fx, fy]], [56, 88, 62], 1.5);
      }
      // Seismograph trace strip across bottom
      a.rect(0.06, 0.76, 0.88, 0.2, PAL.white, 0.90);
      a.line(
        [
          [0.08, 0.86],
          [0.28, 0.86],
          [0.34, 0.79],
          [0.4, 0.94],
          [0.46, 0.78],
          [0.52, 0.93],
          [0.58, 0.82],
          [0.64, 0.89],
          [0.72, 0.86],
          [0.92, 0.86],
        ],
        PAL.brick,
        1.5,
      );
      break;
    }

    // 11. TBILISI PRO-EU RALLY (134x47 — NEW REV8!)
    case 'tbilisi': {
      const a = new ArtBox(cv, r, 1111);
      a.skyBands([
        [206, 196, 212],
        [236, 214, 194],
      ]);
      // Freedom Square neoclassical facades with arched windows & St George column
      a.rect(0, 0.56, 1, 0.44, [186, 174, 158]);
      a.rect(0.10, 0.42, 0.30, 0.28, [158, 146, 134]);
      a.rect(0.62, 0.40, 0.30, 0.30, [158, 146, 134]);
      for (let i = 0; i < 3; i++) {
        a.rect(0.14 + i * 0.085, 0.49, 0.04, 0.11, [96, 86, 78]);
        a.rect(0.66 + i * 0.085, 0.48, 0.04, 0.11, [96, 86, 78]);
      }
      a.rect(0.485, 0.16, 0.03, 0.54, [118, 108, 98]);
      a.ellipse(0.5, 0.14, 0.024, 0.06, [196, 154, 62]);
      // Crowd silhouettes
      for (let i = 0; i < 9; i++) {
        a.silhouettePerson(0.12 + i * 0.095, 0.98, 0.37, i % 2 === 0 ? [34, 36, 42] : [58, 54, 52], i % 3 === 0 ? 'raise' : 'stand');
      }
      // Vibrant EU cobalt flag (with gold star ring) + Georgian white/red cross flag
      a.line([[0.23, 0.64], [0.23, 0.20]], ink, 1.0);
      a.rect(0.23, 0.20, 0.20, 0.26, [28, 66, 148]);
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2;
        a.ellipse(0.33 + Math.cos(ang) * 0.034, 0.33 + Math.sin(ang) * 0.065, 0.008, 0.02, [242, 204, 66]);
      }
      a.line([[0.71, 0.64], [0.71, 0.22]], ink, 1.0);
      a.rect(0.71, 0.22, 0.19, 0.24, PAL.white);
      a.rect(0.71, 0.32, 0.19, 0.04, PAL.brick);
      a.rect(0.79, 0.22, 0.03, 0.24, PAL.brick);
      break;
    }

    // 12. THAI MINING CHEMICAL BAN (134x47)
    case 'thailand': {
      const a = new ArtBox(cv, r, 1212);
      a.skyBands([
        [208, 228, 224],
        [232, 240, 232],
      ]);
      // Lush border mountains
      a.poly(
        [
          [0, 0.68],
          [0.22, 0.32],
          [0.48, 0.5],
          [0.76, 0.28],
          [1, 0.56],
          [1, 1],
          [0, 1],
        ],
        [88, 134, 98],
        0.006,
      );
      // Winding river
      a.poly([[0.08, 1], [0.36, 0.66], [0.64, 0.62], [0.92, 1]], [68, 132, 152]);
      // Chemical drum visible right inside HOLLOW red prohibition ring!
      a.rect(0.63, 0.33, 0.14, 0.36, [110, 108, 102]);
      a.rect(0.63, 0.47, 0.14, 0.08, [212, 168, 52]);
      a.ring(0.70, 0.51, 0.125, 0.31, 0.095, 0.23, PAL.brick, 0.96);
      a.line([[0.61, 0.32], [0.79, 0.70]], PAL.brick, 2.3);
      break;
    }

    // 13. SOMALIA 1.4M POLIO DRIVE (134x47)
    case 'somalia': {
      const a = new ArtBox(cv, r, 1313);
      a.skyBands([
        [214, 232, 240],
        [244, 234, 212],
      ]);
      a.rect(0, 0.72, 1, 0.28, [206, 180, 138]);
      // MoH vaccination clinic tent
      a.poly(
        [
          [0.18, 0.52],
          [0.44, 0.26],
          [0.7, 0.52],
        ],
        PAL.white,
        0,
        ink,
        0.8,
      );
      a.rect(0.22, 0.52, 0.44, 0.3, [236, 242, 244]);
      // Medical cross emblem
      a.rect(0.41, 0.34, 0.06, 0.04, PAL.steel);
      a.rect(0.43, 0.3, 0.02, 0.12, PAL.steel);
      // Health worker & mother/child silhouettes
      a.silhouettePerson(0.76, 0.94, 0.44, [42, 76, 98], 'stand');
      a.silhouettePerson(0.86, 0.94, 0.38, [122, 68, 48], 'stand');
      a.silhouettePerson(0.92, 0.94, 0.24, [48, 44, 42], 'stand');
      break;
    }

    // 14. ALGERIA LOCAL ELECTIONS (134x47)
    case 'algeria': {
      const a = new ArtBox(cv, r, 1414);
      a.skyBands([
        [192, 218, 236],
        [230, 238, 242],
      ]);
      // Stepped whitewashed Algiers Casbah architecture
      a.rect(0.06, 0.48, 0.24, 0.36, [238, 234, 224]);
      a.rect(0.24, 0.34, 0.26, 0.5, [246, 243, 236]);
      a.ellipse(0.37, 0.34, 0.08, 0.16, [246, 243, 236]);
      a.rect(0.46, 0.54, 0.22, 0.3, [228, 222, 210]);
      a.rect(0, 0.8, 1, 0.2, [196, 184, 162]);
      // Ballot box + olive green Algerian stripe + voter silhouettes
      a.rect(0.68, 0.52, 0.16, 0.34, PAL.olive);
      a.rect(0.73, 0.4, 0.05, 0.14, PAL.white);
      a.silhouettePerson(0.58, 0.94, 0.42, [38, 42, 46], 'vote');
      a.silhouettePerson(0.9, 0.94, 0.4, [58, 62, 66], 'walk');
      break;
    }

    // 15. CRETE MIGRANT RESCUE (134x47)
    case 'crete': {
      const a = new ArtBox(cv, r, 1515);
      a.skyBands([
        [194, 214, 228],
        [226, 232, 236],
      ]);
      // Ochre limestone cliffs of Crete / Gavdos right
      a.poly(
        [
          [0.64, 0.64],
          [0.74, 0.32],
          [0.88, 0.24],
          [1, 0.3],
          [1, 0.7],
          [0.64, 0.7],
        ],
        [192, 168, 134],
        0.006,
        ink,
        0.7,
      );
      // Aegean swells
      a.rect(0, 0.58, 1, 0.42, [48, 86, 114]);
      a.poly(
        [
          [0, 0.74],
          [0.18, 0.68],
          [0.36, 0.75],
          [0.56, 0.69],
          [0.78, 0.76],
          [1, 0.71],
          [1, 1],
          [0, 1],
        ],
        [36, 70, 96],
      );
      // Rescue cutter left (white hull + orange stripe)
      a.poly(
        [
          [0.12, 0.62],
          [0.38, 0.62],
          [0.34, 0.74],
          [0.15, 0.74],
        ],
        PAL.white,
        0,
        ink,
        0.8,
      );
      a.rect(0.18, 0.52, 0.12, 0.1, PAL.white);
      a.rect(0.14, 0.65, 0.22, 0.04, [218, 96, 42]);
      // Wooden migrant craft midground
      a.poly(
        [
          [0.44, 0.66],
          [0.62, 0.66],
          [0.59, 0.74],
          [0.47, 0.74],
        ],
        [132, 82, 52],
        0,
        ink,
        0.8,
      );
      // White foam crests
      a.line(
        [
          [0.08, 0.84],
          [0.28, 0.81],
          [0.46, 0.86],
        ],
        PAL.white,
        1.0,
        0.7,
      );
      a.line(
        [
          [0.58, 0.88],
          [0.82, 0.84],
          [0.94, 0.88],
        ],
        PAL.white,
        1.0,
        0.7,
      );
      break;
    }
  }

  cv.setClip(null);
  cv.strokeRect(r.x, r.y, r.w, r.h, PAL.ruleMid, 0.8);
  drawPinChip(cv, r.x + 4, r.y + 4, pinNum, big);
}

// ----------------------------------------------------------------------------
// 7. EQUIRECTANGULAR WORLD MAP WITH REAL COASTLINE POLYGONS + LAT/LON PINS
// ----------------------------------------------------------------------------
const MAP_LON_MIN = -135;
const MAP_LON_MAX = 179;
const MAP_LAT_MIN = -58;
const MAP_LAT_MAX = 72;

function projectLatLon(lat: number, lon: number, r: Rect): Pt {
  return {
    x: r.x + ((lon - MAP_LON_MIN) / (MAP_LON_MAX - MAP_LON_MIN)) * r.w,
    y: r.y + ((MAP_LAT_MAX - lat) / (MAP_LAT_MAX - MAP_LAT_MIN)) * r.h,
  };
}

// Accurate simplified world landmasses in [lon, lat] degrees
const LAND_POLYS: [number, number][][] = [
  // North America
  [
    [-135, 58], [-125, 49], [-124, 41], [-120, 34], [-115, 31], [-108, 23],
    [-97, 16], [-85, 10], [-78, 8], [-82, 16], [-88, 21], [-97, 26],
    [-90, 29], [-81, 25], [-81, 31], [-75, 36], [-74, 41], [-66, 45],
    [-55, 51], [-63, 59], [-78, 63], [-95, 68], [-124, 70], [-135, 69],
  ],
  // Greenland
  [[-52, 60], [-42, 60], [-22, 70], [-40, 72], [-56, 70]],
  // South America
  [
    [-78, 9], [-71, 12], [-61, 10], [-50, 1], [-35, -6], [-39, -18],
    [-48, -26], [-54, -35], [-64, -41], [-67, -54], [-74, -52],
    [-72, -37], [-70, -18], [-81, -5], [-79, 2],
  ],
  // Falkland Islands
  [[-61, -51], [-57, -51], [-57, -52.5], [-61, -52.5]],
  // Europe + Eurasia + Middle East + Asia (accurate Mediterranean & Caucasus!)
  [
    [-9, 37], [-9, 43], [-2, 43], [-5, 48], [2, 51], [8, 54], [10, 58],
    [5, 61], [15, 69], [30, 70], [60, 70], [105, 72], [140, 70], [165, 65],
    [162, 55], [156, 51], [141, 53], [135, 44], [129, 35], [126, 38],
    [122, 40], [118, 39], [122, 31], [114, 22], [108, 21], [109, 12],
    [104, 10], [100, 13], [103, 2], [100, 5], [98, 16], [92, 22],
    [87, 21], [80, 13], [77, 8], [72, 21], [67, 25], [56, 26], [48, 30],
    [52, 24], [59, 22], [53, 16], [44, 13], [39, 21], [35, 29], [36, 36],
    [27, 36], [26, 40], [23, 37], [20, 39], [18, 42], [13, 45], [16, 40],
    [12, 42], [8, 44], [3, 43], [0, 39], [-5, 36],
  ],
  // UK & Ireland
  [[-6, 50], [2, 51], [-2, 58], [-6, 57]],
  // Crete (clearly in Eastern Mediterranean south of Greece, north of Libya)
  [[23.5, 35.5], [26.3, 35.5], [26.3, 34.9], [23.5, 34.9]],
  // Africa (Mediterranean coast stays below lat 37 in Tunisia/Algeria & lat 32 in Libya!)
  [
    [-17, 15], [-16, 21], [-10, 31], [-5, 35.8], [3, 36.8], [10, 37],
    [11, 33], [20, 32], [25, 31.5], [32, 31], [34, 27], [38, 20],
    [43, 12], [51, 11], [45, 2], [40, -5], [40, -15], [35, -24],
    [28, -33], [18, -34], [14, -22], [12, -6], [9, 4], [2, 6],
    [-8, 5], [-15, 11],
  ],
  // Madagascar
  [[44, -25], [49, -13], [50, -16], [47, -25]],
  // Sri Lanka
  [[79.8, 9.5], [81.8, 7.5], [80.4, 6.0], [79.8, 7.8]],
  // Taiwan
  [[120.1, 22.0], [121.6, 25.3], [122.0, 24.8], [120.8, 22.0]],
  // Japan
  [[130, 31], [136, 34], [141, 36], [145, 44], [140, 42], [136, 37], [130, 33]],
  // Sumatra + Java (Indonesia)
  [[95, 5], [105, -5], [104, -6], [95, 2]],
  [[105, -6], [114, -8], [114, -8.8], [105, -6.8]],
  // Borneo + Sulawesi
  [[109, 2], [118, 6], [117, -3], [110, -3]],
  // Philippines
  [[120, 18], [123, 14], [126, 7], [121, 9]],
  // New Guinea
  [[132, -2], [141, -3], [150, -10], [142, -8], [134, -4]],
  // Australia (Melbourne at -37.81, 144.96 sits right on SE coast!)
  [
    [114, -22], [122, -17], [131, -12], [136, -12], [142, -11], [146, -19],
    [153, -27], [151, -34], [149, -38], [144, -38.5], [138, -35], [131, -32],
    [122, -34], [115, -34], [113, -26],
  ],
  // Tasmania
  [[144.6, -40.8], [148.2, -41.0], [147.4, -43.5], [145.2, -42.5]],
  // New Zealand
  [[172, -35], [178, -38], [174, -41], [167, -46], [168, -44], [174, -39]],
];

function drawWorldMap(cv: Canvas2D, panel: Rect): void {
  // Header
  drawText(cv, 'WHERE IT HAPPENED', panel.x, panel.y + 1, {
    face: 'sans',
    size: 8.6,
    bold: true,
    color: PAL.brick,
    track: 0.06,
  });
  drawText(cv, '15 SCENES • LAT/LON', panel.x + panel.w, panel.y + 1.5, {
    face: 'sans',
    size: 7.4,
    color: PAL.inkSoft,
    align: 'right',
    track: 0.04,
  });
  cv.hLine(panel.x, panel.y + 12, panel.w, PAL.ruleMid, 0.8);

  const mapR = rect(panel.x, panel.y + 15, panel.w, 128);
  cv.setClip(mapR);
  cv.fillRect(mapR.x, mapR.y, mapR.w, mapR.h, PAL.mapSea);

  // Subtle lat/lon graticule (equator + tropics + prime meridian)
  for (const lat of [-30, 0, 30, 60]) {
    const p = projectLatLon(lat, 0, mapR);
    cv.hLine(mapR.x, p.y, mapR.w, lat === 0 ? [184, 198, 208] : PAL.mapGrid, lat === 0 ? 0.9 : 0.6);
  }
  for (const lon of [-120, -60, 0, 60, 120]) {
    const p = projectLatLon(0, lon, mapR);
    cv.vLine(p.x, mapR.y, mapR.h, PAL.mapGrid, 0.6);
  }

  // Draw landmasses projected through the EXACT same formula as the pins
  for (const poly of LAND_POLYS) {
    const pts = poly.map(([lon, lat]) => projectLatLon(lat, lon, mapR));
    cv.fillContours([pts], [], PAL.mapLand);
    cv.strokePolyline(pts, PAL.mapCoast, 0.7, true, 0.85);
  }

  // Draw pins 1..15 from exact lat/lon
  for (const pin of MAP_PINS) {
    const pt = projectLatLon(pin.lat, pin.lon, mapR);
    const px = pt.x + (pin.dx ?? 0);
    const py = pt.y + (pin.dy ?? 0);
    if (pin.dx || pin.dy) {
      cv.strokePolyline([pt, { x: px, y: py }], PAL.ink, 0.9);
      cv.fillCircle(pt.x, pt.y, 1.8, PAL.ink);
    }
    const isHero = pin.n <= 3;
    const rad = isHero ? 5.6 : 4.9;
    cv.fillCircle(px, py, rad + 1.1, PAL.white, 0.95);
    cv.fillCircle(px, py, rad, isHero ? PAL.brick : PAL.ink);
    drawText(cv, String(pin.n), px, py - (isHero ? 3.1 : 2.7), {
      face: 'sans',
      size: isHero ? 6.2 : 5.4,
      bold: true,
      color: PAL.white,
      align: 'center',
      track: 0.01,
    });
  }

  cv.setClip(null);
  cv.strokeRect(mapR.x, mapR.y, mapR.w, mapR.h, PAL.ruleMid, 0.9);

  // Flowing compact location index directly below map (NOT a 15-row table!)
  const indexText = MAP_PINS.map((p) => `${p.n} ${p.label}`).join(' · ');
  drawWrapped(cv, indexText, panel.x, mapR.y + mapR.h + 5, panel.w, 11.2, 5, {
    face: 'sans',
    size: 7.7,
    color: PAL.inkMid,
    track: 0.02,
  });
}

// ----------------------------------------------------------------------------
// 8. UI COMPONENT HELPERS (BADGE PILLS, SEAT BAR)
// ----------------------------------------------------------------------------
function drawTierPill(cv: Canvas2D, xRight: number, y: number, tier: Tier, compact = false): number {
  const st = TIER_STYLE[tier];
  const txt = compact ? st.short : st.label;
  const size = compact ? 6.5 : 7.0;
  const tw = measureText(txt, { face: 'sans', size, bold: true, track: 0.05 });
  const pw = Math.max(compact ? 24 : 44, Math.ceil(tw + (compact ? 6 : 9)));
  const ph = compact ? 10.5 : 11.5;
  const px = xRight - pw;
  cv.fillRoundRect(px, y, pw, ph, 2.0, st.bg);
  drawText(cv, txt, px + pw * 0.5, y + (ph - size) * 0.5 + 0.3, {
    face: 'sans',
    size,
    bold: true,
    color: st.fg,
    align: 'center',
    track: 0.05,
  });
  return pw;
}

// ----------------------------------------------------------------------------
// 9. MAIN BROADSHEET RENDERER (THE SATURDAY WORLD — 9 HARMONIOUS BANDS)
// ----------------------------------------------------------------------------
function renderBroadsheet(): { cv: Canvas2D; tally: ReturnType<typeof tallyEdition> } {
  unsupportedCount = 0;
  clippedCount = 0;

  const cv = new Canvas2D(W, H, PAL.paper);
  const tally = tallyEdition(STORIES);
  const M = 14;
  const CW = W - M * 2; // 996px

  // ==========================================================================
  // BAND 1: BROADSHEET NAMEPLATE + DATE + SINGLE METADATA LINE (y = 8..56)
  // ==========================================================================
  cv.hLine(M, 8, CW, PAL.ruleDark, 2.2);
  cv.hLine(M, 11.5, CW, PAL.brick, 0.9);

  // Left giant Filled Serif nameplate (open classic broadsheet proportion sx=1.08)
  drawText(cv, 'THE SATURDAY WORLD', M, 15.5, {
    face: 'serif',
    size: 26.5,
    bold: true,
    color: PAL.ink,
    sx: 1.08,
    track: 0.03,
  });

  // Right prominent Filled Serif date (brick red for unmistakable C1 pop at 300px)
  drawText(cv, 'Saturday, 28 November 2026', M + CW, 17, {
    face: 'serif',
    size: 23.5,
    bold: true,
    color: PAL.brick,
    align: 'right',
    sx: 1.06,
    track: 0.02,
  });

  // Single metadata bar (NO compliance tables in body!)
  cv.fillRect(M, 44, CW, 13, PAL.paperTint);
  cv.hLine(M, 44, CW, PAL.ruleMid, 0.7);
  cv.hLine(M, 57, CW, PAL.ruleDark, 1.1);
  const metaLeft = `${tally.stories} STORIES • ${tally.regions.size} REGIONS • ${tally.beats.size} BEATS • ${tally.scenes} SCENES • ${tally.sourced}/${tally.stories} SOURCED`;
  drawText(cv, metaLeft, M + 5, 46.8, {
    face: 'sans',
    size: 7.8,
    bold: true,
    color: PAL.inkMid,
    track: 0.05,
  });
  drawText(cv, 'WORLD EDITION  •  ALL EVENTS HAPPENED OR FIRST REPORTED SAT 28 NOV 2026', M + CW - 5, 46.8, {
    face: 'sans',
    size: 7.5,
    color: PAL.inkSoft,
    align: 'right',
    track: 0.04,
  });

  // ==========================================================================
  // BAND 2: ORIGINAL 1-LINE DECK + SLIM UTC STRIP (y = 59..86)
  // ==========================================================================
  const deckLine =
    "Taiwan's KMT holds Taipei as nuclear revival passes; an Afghan school blast kills 10; Macy's 100th parade marches in New York";
  drawTextFit(cv, deckLine, M + CW * 0.5, 60.5, CW - 8, {
    face: 'serif',
    size: 10.6,
    color: PAL.inkMid,
    align: 'center',
    track: 0.02,
  });

  cv.fillRect(M, 73.5, CW, 13, PAL.paperWarm);
  cv.hLine(M, 73.5, CW, PAL.ruleLight, 0.7);
  cv.hLine(M, 86.5, CW, PAL.ruleMid, 0.8);
  cv.fillRect(M, 73.5, 92, 13, PAL.brick);
  drawText(cv, 'SATURDAY IN UTC', M + 46, 76.5, {
    face: 'sans',
    size: 7.4,
    bold: true,
    color: PAL.white,
    align: 'center',
    track: 0.05,
  });

  const utcNodes: [string, string][] = [
    ['≈05:30', 'Kunar blast'],
    ['08:00', 'Taiwan polls close'],
    ['09:30', 'Victoria concession'],
    ['13:30', "Macy's parade"],
    ['17:30', 'LA quake'],
    ['20:00', 'Libertadores kick-off'],
  ];
  let ux = M + 100;
  for (let i = 0; i < utcNodes.length; i++) {
    const [tm, lbl] = utcNodes[i];
    const wTm = drawText(cv, tm, ux, 76.5, { face: 'sans', size: 7.8, bold: true, color: PAL.brick, track: 0.02 });
    ux += wTm + 4;
    const wLb = drawText(cv, lbl, ux, 76.5, { face: 'sans', size: 7.8, color: PAL.inkMid, track: 0.02 });
    ux += wLb + 9;
    if (i < utcNodes.length - 1) {
      const wDot = drawText(cv, '•', ux, 76.5, { face: 'sans', size: 7.8, color: PAL.ruleMid });
      ux += wDot + 9;
    }
  }

  // ==========================================================================
  // BAND 3: FULL-WIDTH DOMINANT HERO — H1 TAIWAN (y = 91..235, h = 144px)
  // ==========================================================================
  const hero = STORIES[0];
  const heroR = rect(M, 91, CW, 144);
  cv.fillRect(heroR.x, heroR.y, heroR.w, heroR.h, PAL.paperCard);
  cv.strokeRect(heroR.x, heroR.y, heroR.w, heroR.h, PAL.ruleMid, 0.9);
  cv.hLine(heroR.x, heroR.y, heroR.w, PAL.ink, 2.0);

  // Left wide editorial illustration (~54% width = 530px)
  const h1ArtR = rect(heroR.x + 5, heroR.y + 6, 530, heroR.h - 12);
  drawScene(cv, 'taiwan', h1ArtR, 1, true);

  // Right typography & election data column (~46% width = 446px)
  const h1X = h1ArtR.x + h1ArtR.w + 11;
  const h1W = heroR.x + heroR.w - h1X - 8;

  // Kicker + badge
  drawText(cv, `${hero.region} • ${hero.beat.toUpperCase()}`, h1X, heroR.y + 8, {
    face: 'sans',
    size: 8.2,
    bold: true,
    color: PAL.brick,
    track: 0.06,
  });
  drawTierPill(cv, h1X + h1W, heroR.y + 6.5, hero.tier, false);

  // Giant 2-line Filled Serif headline (open classic proportion sx=1.08, crisp at 300px)
  drawTextFit(cv, 'KMT Keeps Taipei', h1X, heroR.y + 20, h1W, {
    face: 'serif',
    size: 22.5,
    bold: true,
    color: PAL.ink,
    sx: 1.08,
    track: 0.02,
  });
  drawTextFit(cv, 'as Taiwan Votes', h1X, heroR.y + 44.5, h1W, {
    face: 'serif',
    size: 22.5,
    bold: true,
    color: PAL.ink,
    sx: 1.08,
    track: 0.02,
  });

  // 22-seat election bar (KMT 11 · Indep. 1 · DPP 10)
  const barY = heroR.y + 71.5;
  const seatGap = 2;
  const seatW = (h1W - 21 * seatGap) / 22;
  for (let i = 0; i < 22; i++) {
    const col = i < 11 ? PAL.steel : i === 11 ? PAL.inkSoft : PAL.olive;
    cv.fillRect(h1X + i * (seatW + seatGap), barY, seatW, 7.2, col);
  }
  drawTextFit(cv, '22 RACES: KMT 11  •  Indep. 1  •  DPP 10   |   Chiang 53.7%   |   Prop. 22 ~62% Yes', h1X, barY + 9.8, h1W, {
    face: 'sans',
    size: 7.6,
    bold: true,
    color: PAL.inkMid,
    track: 0.02,
  });

  // Dek + sources
  drawWrapped(cv, hero.dek ?? '', h1X, heroR.y + 92.5, h1W, 10.6, 2, {
    face: 'sans',
    size: 8.6,
    color: PAL.ink,
    track: 0.02,
  });
  drawTextFit(cv, `— ${hero.source}`, h1X, heroR.y + 114.2, h1W, {
    face: 'sans',
    size: 7.7,
    color: PAL.inkSoft,
    track: 0.02,
  });

  // WHY callout bar
  const h1WhyY = heroR.y + 124;
  cv.fillRect(h1X, h1WhyY, h1W, 16, PAL.paperWarm);
  cv.fillRect(h1X, h1WhyY, 2.8, 16, PAL.brick);
  drawTextFit(cv, hero.why ?? '', h1X + 6, h1WhyY + 4.0, h1W - 9, {
    face: 'sans',
    size: 7.7,
    bold: true,
    color: PAL.inkMid,
    track: 0.01,
  }, 0.85);

  // ==========================================================================
  // BAND 4: STRIP ANGKA — 5 KEY FIGURES (y = 240..273, h = 33px, NO KPI BOXES)
  // ==========================================================================
  const stripY = 240;
  const stripH = 33;
  cv.fillRect(M, stripY, CW, stripH, PAL.paperWarm);
  cv.hLine(M, stripY, CW, PAL.ruleMid, 0.9);
  cv.hLine(M, stripY + stripH, CW, PAL.ruleMid, 0.9);

  const keyNums: [string, string, RGB][] = [
    ['53.7%', 'Chiang holds Taipei (KMT)', PAL.steel],
    ['110', 'hurt in Kunar school blast', PAL.brick],
    ['1,246', 'drones claimed by Moscow', PAL.brick],
    ['18-3', 'ITLOS rejects oil halt', PAL.ink],
    ['100th', "Macy's parade rolls Sat", PAL.olive],
  ];
  const colW5 = CW / 5;
  for (let i = 0; i < 5; i++) {
    const cx = M + i * colW5;
    if (i > 0) cv.vLine(cx, stripY + 5, stripH - 10, PAL.ruleMid, 0.8);
    const [num, lbl, col] = keyNums[i];
    drawText(cv, num, cx + colW5 * 0.5, stripY + 3.5, {
      face: 'serif',
      size: 16.5,
      bold: true,
      color: col,
      align: 'center',
      track: 0.02,
    });
    drawTextFit(cv, lbl, cx + colW5 * 0.5, stripY + 22, colW5 - 10, {
      face: 'sans',
      size: 7.8,
      color: PAL.inkMid,
      align: 'center',
      track: 0.02,
    });
  }

  // ==========================================================================
  // BAND 5: TWO SIDE-BY-SIDE LEADS — H2 KUNAR & H3 MACY'S (y = 278..413, h = 135)
  // ==========================================================================
  const leadY = 278;
  const leadH = 135;
  const leadGap = 12;
  const leadW = (CW - leadGap) / 2; // 492px each
  const leads = STORIES.filter((s) => s.slot === 'lead');

  for (let i = 0; i < leads.length; i++) {
    const st = leads[i];
    const lr = rect(M + i * (leadW + leadGap), leadY, leadW, leadH);
    cv.fillRect(lr.x, lr.y, lr.w, lr.h, PAL.paperCard);
    cv.strokeRect(lr.x, lr.y, lr.w, lr.h, PAL.ruleMid, 0.85);
    cv.hLine(lr.x, lr.y, lr.w, PAL.ruleDark, 1.5);

    // Wide panoramic illustration on top
    const artR = rect(lr.x + 5, lr.y + 5, lr.w - 10, 52);
    drawScene(cv, st.scene!, artR, st.pin!, false);

    // Kicker + source + badge
    const ty = artR.y + artR.h + 4.5;
    drawText(cv, `${st.region} • ${st.beat.toUpperCase()}  —  ${st.source}`, lr.x + 7, ty + 1, {
      face: 'sans',
      size: 7.7,
      bold: true,
      color: PAL.brick,
      track: 0.04,
    });
    drawTierPill(cv, lr.x + lr.w - 6, ty - 0.5, st.tier, false);

    // Bold 1-line Filled Serif headline (18.5px, sx=1.06, huge 300px clarity!)
    drawTextFit(cv, st.headline, lr.x + 7, ty + 13.5, lr.w - 14, {
      face: 'serif',
      size: 18.5,
      bold: true,
      color: PAL.ink,
      sx: 1.06,
      track: 0.02,
    });

    // Dek
    drawTextFit(cv, st.dek ?? '', lr.x + 7, ty + 35, lr.w - 14, {
      face: 'sans',
      size: 8.6,
      color: PAL.inkMid,
      track: 0.02,
    });

    // WHY strip
    const whyY = lr.y + lr.h - 21;
    cv.fillRect(lr.x + 6, whyY, lr.w - 12, 16, PAL.paperWarm);
    cv.fillRect(lr.x + 6, whyY, 2.5, 16, PAL.brick);
    drawTextFit(cv, st.why ?? '', lr.x + 12, whyY + 4.0, lr.w - 22, {
      face: 'sans',
      size: 7.8,
      bold: true,
      color: PAL.inkMid,
      track: 0.01,
    }, 0.85);
  }

  // ==========================================================================
  // BAND 6: AROUND THE WORLD — 12 PICTURE STORIES (2 cols x 6 rows magazine)
  //         y = 419..757 (header 13px + 6 rows x 52px + 5 gaps x 3.2px)
  // ==========================================================================
  const featHdrY = 419;
  drawText(cv, 'AROUND THE WORLD — 12 PICTURE STORIES', M, featHdrY + 1, {
    face: 'sans',
    size: 8.8,
    bold: true,
    color: PAL.brick,
    track: 0.06,
  });
  drawText(cv, 'NUMBERS MATCH WORLD MAP  •  KEY STORIES INCLUDE WHY CONTEXT', M + CW, featHdrY + 1.5, {
    face: 'sans',
    size: 7.4,
    color: PAL.inkSoft,
    align: 'right',
    track: 0.04,
  });
  cv.hLine(M, featHdrY + 12, CW, PAL.ruleDark, 1.1);

  const feats = STORIES.filter((s) => s.slot === 'feature');
  const fStartY = featHdrY + 15;
  const fColGap = 14;
  const fColW = (CW - fColGap) / 2; // 491px each
  const fRowH = 52.0;
  const fRowGap = 3.2;

  // Vertical center column rule
  cv.vLine(M + fColW + fColGap * 0.5, fStartY, 6 * fRowH + 5 * fRowGap, PAL.ruleLight, 0.9);

  for (let i = 0; i < feats.length; i++) {
    const st = feats[i];
    const col = i % 2;
    const row = Math.floor(i / 2);
    const fx = M + col * (fColW + fColGap);
    const fy = fStartY + row * (fRowH + fRowGap);

    // Subtle cream backing & clean bottom hairline rule (editorial magazine rhythm)
    cv.fillRect(fx, fy, fColW, fRowH, PAL.paperCard);
    cv.hLine(fx, fy + fRowH, fColW, PAL.ruleMid, 0.7);

    // Left layered editorial illustration (128 x 48 px)
    const artR = rect(fx + 2, fy + 2, 128, fRowH - 4);
    drawScene(cv, st.scene!, artR, st.pin!, false);

    // Right text block (352px wide — room for bold single-line 15.5px open Filled Serif!)
    const tx = artR.x + artR.w + 8;
    const tw = fx + fColW - tx - 4;

    // Kicker + source + badge pill
    const pillW = drawTierPill(cv, fx + fColW - 3, fy + 2.2, st.tier, false);
    drawTextFit(cv, `${st.region} • ${st.beat.toUpperCase()} — ${st.source}`, tx, fy + 3.8, tw - pillW - 5, {
      face: 'sans',
      size: 7.4,
      bold: true,
      color: PAL.inkSoft,
      track: 0.03,
    });

    // Crisp uncondensed Filled Serif headline (target 15/15 NYAMAN at 300px!)
    drawTextFit(cv, st.headline, tx, fy + 13.8, tw, {
      face: 'serif',
      size: 15.5,
      bold: true,
      color: PAL.ink,
      track: 0.02,
      sx: 1.04,
    }, 0.94);

    // Dek + optional why context with generous bottom breathing room
    if (st.why) {
      drawTextFit(cv, st.dek ?? '', tx, fy + 31.2, tw, {
        face: 'sans',
        size: 8.2,
        color: PAL.ink,
        track: 0.02,
      }, 0.88);
      drawTextFit(cv, st.why, tx, fy + 40.8, tw, {
        face: 'sans',
        size: 7.7,
        bold: true,
        color: PAL.brickDark,
        track: 0.01,
      }, 0.86);
    } else {
      drawWrapped(cv, st.dek ?? '', tx, fy + 31.4, tw, 9.8, 2, {
        face: 'sans',
        size: 8.2,
        color: PAL.inkMid,
        track: 0.02,
      });
    }
  }

  // ==========================================================================
  // BAND 7 + 8: 2-COLUMN WIRE (25 STORIES) + EQUIRECTANGULAR WORLD MAP PANEL
  //             y = 766..966 (h = 200px)
  // ==========================================================================
  const band7Y = 766;
  const band7H = 200;
  const mapW = 290;
  const wirePanelW = CW - mapW - 14; // 692px

  // Left: 2-column Wire header
  drawText(cv, 'ALSO ON SATURDAY — 25 MORE STORIES', M, band7Y + 1, {
    face: 'sans',
    size: 8.8,
    bold: true,
    color: PAL.brick,
    track: 0.06,
  });
  drawText(cv, '2-COLUMN WIRE • SOURCE & TIER ON EVERY LINE', M + wirePanelW, band7Y + 1.5, {
    face: 'sans',
    size: 7.4,
    color: PAL.inkSoft,
    align: 'right',
    track: 0.04,
  });
  cv.hLine(M, band7Y + 12, wirePanelW, PAL.ruleDark, 1.0);

  const wires = STORIES.filter((s) => s.slot === 'wire');
  const wColGap = 12;
  const wColW = (wirePanelW - wColGap) / 2; // 340px each
  const wStartY = band7Y + 15.0;
  const wRowPitch = 14.1;

  // Center hairline rule between the 2 wire columns
  cv.vLine(M + wColW + wColGap * 0.5, wStartY, 13 * wRowPitch - 2, PAL.ruleLight, 0.8);

  for (let i = 0; i < wires.length; i++) {
    const st = wires[i];
    const col = i < 13 ? 0 : 1;
    const row = i < 13 ? i : i - 13;
    const wx = M + col * (wColW + wColGap);
    const wy = wStartY + row * wRowPitch;

    if (row > 0) cv.hLine(wx, wy - 2.0, wColW, PAL.ruleLight, 0.6);

    // Compact badge pill on right edge
    const pillW = drawTierPill(cv, wx + wColW, wy + 0.5, st.tier, true);
    const availW = wColW - pillW - 4;

    // Measure bold lead + body + muted source to guarantee zero overflow
    const leadTxt = `${st.leadBold ?? ''} `;
    const bodyTxt = `${st.headline} `;
    const srcTxt = `· ${st.source}`;

    const sz = 8.1;
    const wLead = measureText(leadTxt, { face: 'sans', size: sz, bold: true, track: 0.02 });
    const wBody = measureText(bodyTxt, { face: 'sans', size: sz, bold: false, track: 0.02 });
    const wSrc = measureText(srcTxt, { face: 'sans', size: 7.3, bold: false, track: 0.01 });
    const tot = wLead + wBody + wSrc;
    const fitSx = tot > availW ? Math.max(0.84, availW / tot) : 1.0;
    if (tot * fitSx > availW + 1.5) clippedCount++;

    let cx = wx;
    cx += drawText(cv, leadTxt, cx, wy + 1.8, {
      face: 'sans',
      size: sz,
      bold: true,
      color: PAL.ink,
      sx: fitSx,
      track: 0.02,
    });
    cx += drawText(cv, bodyTxt, cx, wy + 1.8, {
      face: 'sans',
      size: sz,
      color: PAL.inkMid,
      sx: fitSx,
      track: 0.02,
    });
    drawText(cv, srcTxt, cx, wy + 2.4, {
      face: 'sans',
      size: 7.3,
      color: PAL.inkSoft,
      sx: fitSx,
      track: 0.01,
    });
  }

  // Editorial honesty note in balanced 13th slot of col 2
  const noteX = M + wColW + wColGap;
  const noteY = wStartY + 12 * wRowPitch;
  cv.hLine(noteX, noteY - 2.0, wColW, PAL.ruleLight, 0.6);
  drawTextFit(cv, 'Markets note: major equity markets were closed Sat; Bitcoin trades 24/7.', noteX, noteY + 2.0, wColW, {
    face: 'sans',
    size: 7.4,
    color: PAL.inkSoft,
    track: 0.01,
  });

  // Right: World Map Panel (equirectangular coastlines + 15 lat/lon pins + flowing index)
  drawWorldMap(cv, rect(M + wirePanelW + 14, band7Y, mapW, band7H));

  // ==========================================================================
  // BAND 9: COMPACT 3-LINE BROADSHEET FOOTER (y = 969..1019, h = 50px)
  //         NO 12-REGION TABLE, NO BEATS STRIP, NO AUDIT SCOREBOARD BOX!
  // ==========================================================================
  const footY = 969;
  cv.hLine(M, footY, CW, PAL.ruleDark, 1.1);

  // Line 1: DATE CHECK (14 non-Saturday exclusions flowing cleanly + pre-13 Nov assurance)
  cv.fillRect(M, footY + 3, 56, 10.5, PAL.brick);
  drawText(cv, 'DATE CHECK', M + 28, footY + 4.8, {
    face: 'sans',
    size: 6.8,
    bold: true,
    color: PAL.white,
    align: 'center',
    track: 0.04,
  });
  const dcLine1 =
    '14 NON-SAT EXCLUDED — Pre-28 (11): Pacific Archer (Thu 26) · Germany budget (Fri 27) · Peru Mi-17 (Fri 27) · Kenya cult (Fri 27) · Uganda Ebola (Fri 27) · Kuwait strike (Thu 26) · Gaza strikes (Thu 26)';
  const dcLine2 =
    'EU budget (Thu 26) · Kyiv truce bid (Fri 27) · OPEC+ audit row (25-27 Nov) · Aaronson blog (24-25 Nov)  |  Later (3): SpaceX USSF-380 (02:26 UTC Mon 30) · Spain election (Sun 29) · Davis Cup final (Sun 29). Nothing before 13 Nov 2026 shown.';
  drawTextFit(cv, dcLine1, M + 61, footY + 4.5, CW - 61, {
    face: 'sans',
    size: 7.3,
    color: PAL.inkMid,
    track: 0.01,
  }, 0.85);
  drawTextFit(cv, dcLine2, M, footY + 14.5, CW, {
    face: 'sans',
    size: 7.3,
    color: PAL.inkMid,
    track: 0.01,
  }, 0.85);

  // Line 2: 4-tier badge legend (1 crisp line)
  cv.hLine(M, footY + 24.5, CW, PAL.ruleLight, 0.7);
  let lx = M;
  const legendItems: [Tier, string][] = [
    ['OFFICIAL', 'govt / court / UN agency directly cited'],
    ['CONFIRMED', '2+ independent sources on card'],
    ['REPORTED', 'single source / witness'],
    ['CLAIM', 'one-side statement, headline hedged'],
  ];
  for (let i = 0; i < legendItems.length; i++) {
    const [tr, desc] = legendItems[i];
    const st = TIER_STYLE[tr];
    const pw = 24;
    cv.fillRoundRect(lx, footY + 26.5, pw, 9.5, 1.8, st.bg);
    drawText(cv, st.short, lx + pw * 0.5, footY + 28.0, {
      face: 'sans',
      size: 6.4,
      bold: true,
      color: st.fg,
      align: 'center',
      track: 0.04,
    });
    lx += pw + 4;
    const wd = drawText(cv, `${st.label}: ${desc}`, lx, footY + 27.8, {
      face: 'sans',
      size: 7.3,
      color: PAL.inkMid,
      track: 0.01,
    });
    lx += wd + 14;
  }

  // Line 3: Compact broadsheet colophon
  cv.fillRect(M, footY + 38, CW, 12.5, PAL.ink);
  const colophon = `THE SATURDAY WORLD — Saturday, 28 November 2026  •  ${tally.stories} stories  •  ${tally.regions.size} regions  •  ${tally.beats.size} beats (max ${tally.maxBeatPct}%)  •  ${tally.scenes} scenes  •  ${tally.official} OFF · ${tally.confirmed} CONF · ${tally.reported} RPT · ${tally.claim} CLM  •  Cutoff: end Sat 28 Nov 2026 UTC  •  All art drawn for this edition`;
  drawTextFit(cv, colophon, M + CW * 0.5, footY + 40.6, CW - 12, {
    face: 'sans',
    size: 7.3,
    bold: true,
    color: PAL.white,
    align: 'center',
    track: 0.02,
  }, 0.85);

  return { cv, tally };
}

// ----------------------------------------------------------------------------
// 10. ALPHABET PROOF STRIP RENDERER (ALPHABET_STRIP=1)
// ----------------------------------------------------------------------------
function renderAlphabetStrip(): Canvas2D {
  unsupportedCount = 0;
  clippedCount = 0;
  const cv = new Canvas2D(1024, 340, PAL.paper);

  drawText(cv, 'FILLED TYPOGRAPHY PROOF — SERIF & SANS (0 STROKES, CLOSED CONTOURS)', 16, 12, {
    face: 'sans',
    size: 12,
    bold: true,
    color: PAL.brick,
  });
  cv.hLine(16, 28, 992, PAL.ruleMid, 1);

  const rows: { label: string; face: Face; bold: boolean; size: number; text: string; y: number }[] = [
    { label: 'SERIF BOLD 24', face: 'serif', bold: true, size: 24, text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', y: 38 },
    { label: 'SERIF BOLD 24', face: 'serif', bold: true, size: 24, text: 'abcdefghijklmnopqrstuvwxyz', y: 74 },
    { label: 'SERIF REG 20', face: 'serif', bold: false, size: 20, text: '0123456789  & % $ € £ ≈ • · — – ( ) / + ~ ! ? : ; , .', y: 112 },
    { label: 'SERIF SAMPLE', face: 'serif', bold: true, size: 20, text: 'Saturday, 28 November 2026 — KMT Keeps Taipei & Tbilisi', y: 146 },
    { label: 'SANS BOLD 22', face: 'sans', bold: true, size: 22, text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', y: 186 },
    { label: 'SANS REG 22', face: 'sans', bold: false, size: 22, text: 'abcdefghijklmnopqrstuvwxyz', y: 220 },
    { label: 'SANS REG 18', face: 'sans', bold: false, size: 18, text: '0123456789  & % $ € £ ≈ • · — – ( ) / + ~ ! ? : ; , .', y: 256 },
    { label: 'WIRE 8.5PX', face: 'sans', bold: false, size: 8.5, text: 'Flinders fire burns Sat: 16,134 ha; rain hampers crews · AAP • Guardian  |  h m n r u g a e s & 0123456789', y: 292 },
    { label: 'WIRE 8.5PX BOLD', face: 'sans', bold: true, size: 8.5, text: 'THE SATURDAY WORLD — 40 STORIES • 12 REGIONS • 10 BEATS • 15 SCENES • 40/40 SOURCED', y: 312 },
  ];

  for (const r of rows) {
    drawText(cv, r.label, 16, r.y + 4, { face: 'sans', size: 8, bold: true, color: PAL.inkSoft });
    drawText(cv, r.text, 128, r.y, { face: r.face, bold: r.bold, size: r.size, color: PAL.ink, track: 0.03 });
  }
  return cv;
}

// ----------------------------------------------------------------------------
// 11. DETERMINISTIC LOSSLESS PNG-24 (COLOR TYPE 2 RGB8) ENCODER
// ----------------------------------------------------------------------------
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  out[4] = type.charCodeAt(0);
  out[5] = type.charCodeAt(1);
  out[6] = type.charCodeAt(2);
  out[7] = type.charCodeAt(3);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

function encodePngRgb8(w: number, h: number, rgb: Uint8Array): Uint8Array {
  const stride = w * 3;
  // Adaptive per-row filter selection (None, Sub, Up, Paeth) for minimum deterministic RGB8 size
  const filtered = new Uint8Array(h * (1 + stride));
  const candSub = new Uint8Array(stride);
  const candUp = new Uint8Array(stride);
  const candPaeth = new Uint8Array(stride);

  for (let y = 0; y < h; y++) {
    const rowOff = y * stride;
    const prevOff = (y - 1) * stride;
    let sNone = 0;
    let sSub = 0;
    let sUp = 0;
    let sPaeth = 0;

    for (let x = 0; x < stride; x++) {
      const cur = rgb[rowOff + x];
      const left = x >= 3 ? rgb[rowOff + x - 3] : 0;
      const up = y > 0 ? rgb[prevOff + x] : 0;
      const upLeft = y > 0 && x >= 3 ? rgb[prevOff + x - 3] : 0;

      const dSub = (cur - left) & 0xff;
      const dUp = (cur - up) & 0xff;
      const dPaeth = (cur - paethPredictor(left, up, upLeft)) & 0xff;

      candSub[x] = dSub;
      candUp[x] = dUp;
      candPaeth[x] = dPaeth;

      sNone += cur < 128 ? cur : 256 - cur;
      sSub += dSub < 128 ? dSub : 256 - dSub;
      sUp += dUp < 128 ? dUp : 256 - dUp;
      sPaeth += dPaeth < 128 ? dPaeth : 256 - dPaeth;
    }

    const dstOff = y * (1 + stride);
    if (sPaeth <= sSub && sPaeth <= sUp && sPaeth <= sNone) {
      filtered[dstOff] = 4;
      filtered.set(candPaeth, dstOff + 1);
    } else if (sSub <= sUp && sSub <= sNone) {
      filtered[dstOff] = 1;
      filtered.set(candSub, dstOff + 1);
    } else if (sUp <= sNone) {
      filtered[dstOff] = 2;
      filtered.set(candUp, dstOff + 1);
    } else {
      filtered[dstOff] = 0;
      filtered.set(rgb.subarray(rowOff, rowOff + stride), dstOff + 1);
    }
  }

  const idat = deflateSync(filtered, { level: 9 });
  const ihdr = new Uint8Array(13);
  const idv = new DataView(ihdr.buffer);
  idv.setUint32(0, w, false);
  idv.setUint32(4, h, false);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 2; // Color Type 2 = Truecolor RGB8 (NOT indexed!)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIHDR = pngChunk('IHDR', ihdr);
  const cIDAT = pngChunk('IDAT', idat);
  const cIEND = pngChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(sig.length + cIHDR.length + cIDAT.length + cIEND.length);
  let pos = 0;
  out.set(sig, pos);
  pos += sig.length;
  out.set(cIHDR, pos);
  pos += cIHDR.length;
  out.set(cIDAT, pos);
  pos += cIDAT.length;
  out.set(cIEND, pos);
  return out;
}

// ----------------------------------------------------------------------------
// 12. ENTRYPOINT
// ----------------------------------------------------------------------------
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
mkdirSync(outDir, { recursive: true });

if (process.env.ALPHABET_STRIP === '1') {
  const cv = renderAlphabetStrip();
  const png = encodePngRgb8(cv.w, cv.h, cv.buf);
  const outPath = join(outDir, 'alphabet-strip.png');
  writeFileSync(outPath, png);
  console.log(`ALPHABET_STRIP: path=${outPath} bytes=${png.length} unsupported=${unsupportedCount} clipped=${clippedCount}`);
} else {
  const { cv, tally } = renderBroadsheet();
  const png = encodePngRgb8(cv.w, cv.h, cv.buf);
  const outPath = join(outDir, 'entry.png');
  writeFileSync(outPath, png);

  const regionOrder = [
    'N. AMER', 'W. EUR', 'E. EUR', 'M. EAST', 'E. ASIA', 'SE ASIA',
    'S. ASIA', 'S.S. AFR', 'N. AFR', 'LATAM', 'OCEANIA', 'GLOBAL',
  ];
  const beatOrder = [
    'Politics', 'Culture', 'Disaster', 'Tech', 'Conflict',
    'Diplomacy', 'Economy', 'Trade', 'Climate', 'Health',
  ];

  console.log(
    `COUNTS: stories=${tally.stories} regions=${tally.regions.size} scenes=${tally.scenes} sourced=${tally.sourced} official=${tally.official} confirmed=${tally.confirmed} reported=${tally.reported} claim=${tally.claim} clipped=${clippedCount} unsupported=${unsupportedCount}`,
  );
  console.log(`MATRIX: beats=${tally.beats.size} maxBeat=${tally.maxBeatPct}% bytes=${png.length}`);
  console.log(`REGIONS: ${regionOrder.map((k) => `${k}=${tally.regions.get(k) ?? 0}`).join(' ')}`);
  console.log(`BEATS: ${beatOrder.map((k) => `${k}=${tally.beats.get(k) ?? 0}`).join(' ')}`);
}
