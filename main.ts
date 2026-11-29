import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// ============================================================================
// THE SATURDAY WORLD — Saturday, 28 November 2026 (Rev11)
// Standalone deterministic Node 22+ broadsheet renderer (stdlib only)
// ============================================================================

const W = 1024;
const H = 1024;

type RGB = readonly [number, number, number];
type Tier = 'OFFICIAL' | 'CONFIRMED' | 'REPORTED' | 'CLAIM';
type FontFace = 'serif-heavy' | 'sans-bold' | 'sans-reg';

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

interface SceneStory {
  id: string;
  pin: number; // 1..15 land scenes, 16 orbit
  region: string;
  beat: string;
  tier: Tier;
  source: string;
  timeStamp: string;
  timeIsUtc: boolean;
  headLines: readonly [string, string];
  dek: string;
  leadTag: string;
  leadText: string;
  artKey: string;
  mapLabel?: string;
  lat?: number;
  lon?: number;
}

interface DigestStory {
  id: string;
  region: string;
  beat: string;
  source: string;
  place: string;
  text: string;
  stamp: string;
  stampIsUtc: boolean;
}

// ============================================================================
// EDITORIAL PALETTE — Warm Cream Newsprint, Charcoal Ink, Brick Red, Steel, Olive
// ============================================================================
const C = {
  paper: [248, 244, 236] as RGB,
  paperCard: [253, 250, 244] as RGB,
  paperTint: [239, 233, 220] as RGB,
  paperWarm: [243, 236, 222] as RGB,
  ink: [22, 21, 19] as RGB,
  inkDark: [38, 36, 32] as RGB,
  inkBody: [54, 50, 44] as RGB,
  inkMuted: [104, 96, 86] as RGB,
  ruleHeavy: [32, 30, 27] as RGB,
  ruleMid: [178, 168, 150] as RGB,
  ruleLight: [212, 204, 189] as RGB,
  brick: [166, 43, 34] as RGB,
  brickDark: [134, 31, 24] as RGB,
  steel: [35, 75, 110] as RGB,
  steelLight: [70, 118, 158] as RGB,
  olive: [44, 98, 69] as RGB,
  amber: [158, 92, 20] as RGB,
  creamText: [252, 249, 242] as RGB,
  slate: [132, 136, 138] as RGB,
  mapOcean: [224, 234, 239] as RGB,
  mapLand: [216, 208, 190] as RGB,
  mapStroke: [154, 146, 128] as RGB,
  captionBg: [26, 28, 31] as RGB,
};

const TIER_STYLE: Record<Tier, { bg: RGB; fg: RGB; short: string }> = {
  OFFICIAL: { bg: [34, 72, 108], fg: [252, 250, 245], short: 'OFFICIAL' },
  CONFIRMED: { bg: [44, 98, 69], fg: [252, 250, 245], short: 'CONFIRMED' },
  REPORTED: { bg: [162, 96, 22], fg: [252, 250, 245], short: 'REPORTED' },
  CLAIM: { bg: [166, 43, 34], fg: [252, 250, 245], short: 'CLAIM' },
};

// ============================================================================
// DETERMINISTIC SEEDED PRNG (Mulberry32)
// ============================================================================
function createRng(seed: number): () => number {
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
function rect(x: number, y: number, w: number, h: number): Rect {
  return { x, y, w, h };
}

function inset(r: Rect, dx: number, dy: number = dx): Rect {
  return { x: r.x + dx, y: r.y + dy, w: Math.max(0, r.w - 2 * dx), h: Math.max(0, r.h - 2 * dy) };
}

function splitCols(r: Rect, count: number, gap: number): Rect[] {
  const cw = (r.w - gap * (count - 1)) / count;
  const out: Rect[] = [];
  for (let i = 0; i < count; i++) {
    out.push({ x: r.x + i * (cw + gap), y: r.y, w: cw, h: r.h });
  }
  return out;
}

// ============================================================================
// 2D RGB PIXEL BOARD RASTERIZER (Quantized 5-level AA for Crisp Small PNG)
// ============================================================================
class PixelBoard {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
  private clipRect: Rect | null = null;

  constructor(w: number, h: number, bg: RGB) {
    this.width = w;
    this.height = h;
    this.data = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      const o = i * 3;
      this.data[o] = bg[0];
      this.data[o + 1] = bg[1];
      this.data[o + 2] = bg[2];
    }
  }

  setClip(r: Rect | null): void {
    this.clipRect = r;
  }

  private quantAlpha(a: number): number {
    if (a <= 0.08) return 0;
    if (a < 0.32) return 0.25;
    if (a < 0.58) return 0.5;
    if (a < 0.84) return 0.75;
    return 1;
  }

  blendPixel(x: number, y: number, color: RGB, alpha: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    if (this.clipRect) {
      if (
        x < Math.floor(this.clipRect.x) ||
        y < Math.floor(this.clipRect.y) ||
        x >= Math.ceil(this.clipRect.x + this.clipRect.w) ||
        y >= Math.ceil(this.clipRect.y + this.clipRect.h)
      ) {
        return;
      }
    }
    const qa = this.quantAlpha(alpha);
    if (qa <= 0) return;
    const o = (y * this.width + x) * 3;
    if (qa >= 1) {
      this.data[o] = color[0];
      this.data[o + 1] = color[1];
      this.data[o + 2] = color[2];
    } else {
      const inv = 1 - qa;
      this.data[o] = Math.round(this.data[o] * inv + color[0] * qa);
      this.data[o + 1] = Math.round(this.data[o + 1] * inv + color[1] * qa);
      this.data[o + 2] = Math.round(this.data[o + 2] * inv + color[2] * qa);
    }
  }

  fillRect(x: number, y: number, w: number, h: number, color: RGB, alpha = 1): void {
    if (w <= 0 || h <= 0) return;
    let x0 = Math.floor(x);
    let y0 = Math.floor(y);
    let x1 = Math.ceil(x + w);
    let y1 = Math.ceil(y + h);
    if (this.clipRect) {
      x0 = Math.max(x0, Math.floor(this.clipRect.x));
      y0 = Math.max(y0, Math.floor(this.clipRect.y));
      x1 = Math.min(x1, Math.ceil(this.clipRect.x + this.clipRect.w));
      y1 = Math.min(y1, Math.ceil(this.clipRect.y + this.clipRect.h));
    }
    x0 = Math.max(0, x0);
    y0 = Math.max(0, y0);
    x1 = Math.min(this.width, x1);
    y1 = Math.min(this.height, y1);
    const fx0 = x;
    const fy0 = y;
    const fx1 = x + w;
    const fy1 = y + h;
    for (let py = y0; py < y1; py++) {
      const cy = Math.min(py + 1, fy1) - Math.max(py, fy0);
      if (cy <= 0) continue;
      for (let px = x0; px < x1; px++) {
        const cx = Math.min(px + 1, fx1) - Math.max(px, fx0);
        if (cx <= 0) continue;
        this.blendPixel(px, py, color, alpha * cx * cy);
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, color: RGB, t = 1, alpha = 1): void {
    this.fillRect(x, y, w, t, color, alpha);
    this.fillRect(x, y + h - t, w, t, color, alpha);
    this.fillRect(x, y + t, t, Math.max(0, h - 2 * t), color, alpha);
    this.fillRect(x + w - t, y + t, t, Math.max(0, h - 2 * t), color, alpha);
  }

  fillRoundedRect(x: number, y: number, w: number, h: number, r: number, color: RGB, alpha = 1): void {
    const rad = Math.min(r, w / 2, h / 2);
    if (rad <= 0.5) {
      this.fillRect(x, y, w, h, color, alpha);
      return;
    }
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    for (let py = y0; py < y1; py++) {
      const cy = py + 0.5;
      for (let px = x0; px < x1; px++) {
        const cx = px + 0.5;
        let dx = 0;
        let dy = 0;
        if (cx < x + rad) dx = x + rad - cx;
        else if (cx > x + w - rad) dx = cx - (x + w - rad);
        if (cy < y + rad) dy = y + rad - cy;
        else if (cy > y + h - rad) dy = cy - (y + h - rad);
        const dist = Math.hypot(dx, dy) - rad;
        if (dist <= -0.5) this.blendPixel(px, py, color, alpha);
        else if (dist < 0.5) this.blendPixel(px, py, color, alpha * (0.5 - dist));
      }
    }
  }

  fillCircle(cx: number, cy: number, r: number, color: RGB, alpha = 1): void {
    if (r <= 0) return;
    const x0 = Math.max(0, Math.floor(cx - r - 1));
    const y0 = Math.max(0, Math.floor(cy - r - 1));
    const x1 = Math.min(this.width, Math.ceil(cx + r + 1));
    const y1 = Math.min(this.height, Math.ceil(cy + r + 1));
    for (let py = y0; py < y1; py++) {
      const dy = py + 0.5 - cy;
      for (let px = x0; px < x1; px++) {
        const dx = px + 0.5 - cx;
        const d = Math.hypot(dx, dy) - r;
        if (d <= -0.5) this.blendPixel(px, py, color, alpha);
        else if (d < 0.5) this.blendPixel(px, py, color, alpha * (0.5 - d));
      }
    }
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, color: RGB, alpha = 1): void {
    if (rx <= 0 || ry <= 0) return;
    const x0 = Math.max(0, Math.floor(cx - rx - 1));
    const y0 = Math.max(0, Math.floor(cy - ry - 1));
    const x1 = Math.min(this.width, Math.ceil(cx + rx + 1));
    const y1 = Math.min(this.height, Math.ceil(cy + ry + 1));
    const minR = Math.min(rx, ry);
    for (let py = y0; py < y1; py++) {
      const dy = (py + 0.5 - cy) / ry;
      for (let px = x0; px < x1; px++) {
        const dx = (px + 0.5 - cx) / rx;
        const n = Math.hypot(dx, dy);
        const dist = (n - 1) * minR;
        if (dist <= -0.5) this.blendPixel(px, py, color, alpha);
        else if (dist < 0.5) this.blendPixel(px, py, color, alpha * (0.5 - dist));
      }
    }
  }

  strokeEllipse(cx: number, cy: number, rx: number, ry: number, thick: number, color: RGB, alpha = 1): void {
    const half = thick / 2;
    const x0 = Math.max(0, Math.floor(cx - rx - half - 1));
    const y0 = Math.max(0, Math.floor(cy - ry - half - 1));
    const x1 = Math.min(this.width, Math.ceil(cx + rx + half + 1));
    const y1 = Math.min(this.height, Math.ceil(cy + ry + half + 1));
    const minR = Math.min(rx, ry);
    for (let py = y0; py < y1; py++) {
      const dy = (py + 0.5 - cy) / ry;
      for (let px = x0; px < x1; px++) {
        const dx = (px + 0.5 - cx) / rx;
        const dist = Math.abs(Math.hypot(dx, dy) - 1) * minR - half;
        if (dist <= -0.5) this.blendPixel(px, py, color, alpha);
        else if (dist < 0.5) this.blendPixel(px, py, color, alpha * (0.5 - dist));
      }
    }
  }

  drawLine(x0: number, y0: number, x1: number, y1: number, thick: number, color: RGB, alpha = 1): void {
    const half = thick / 2;
    const bx0 = Math.max(0, Math.floor(Math.min(x0, x1) - half - 1));
    const by0 = Math.max(0, Math.floor(Math.min(y0, y1) - half - 1));
    const bx1 = Math.min(this.width, Math.ceil(Math.max(x0, x1) + half + 1));
    const by1 = Math.min(this.height, Math.ceil(Math.max(y0, y1) + half + 1));
    const dx = x1 - x0;
    const dy = y1 - y0;
    const lenSq = dx * dx + dy * dy;
    for (let py = by0; py < by1; py++) {
      const y = py + 0.5;
      for (let px = bx0; px < bx1; px++) {
        const x = px + 0.5;
        let t = lenSq > 1e-6 ? ((x - x0) * dx + (y - y0) * dy) / lenSq : 0;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const d = Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy)) - half;
        if (d <= -0.5) this.blendPixel(px, py, color, alpha);
        else if (d < 0.5) this.blendPixel(px, py, color, alpha * (0.5 - d));
      }
    }
  }

  fillPolygon(pts: readonly Pt[], color: RGB, alpha = 1): void {
    if (pts.length < 3) return;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    let y0 = Math.max(0, Math.floor(minY));
    let y1 = Math.min(this.height - 1, Math.ceil(maxY));
    if (this.clipRect) {
      y0 = Math.max(y0, Math.floor(this.clipRect.y));
      y1 = Math.min(y1, Math.ceil(this.clipRect.y + this.clipRect.h) - 1);
    }
    const SUB = 4;
    const n = pts.length;
    for (let py = y0; py <= y1; py++) {
      const rowMap = new Map<number, number>();
      for (let s = 0; s < SUB; s++) {
        const sy = py + (s + 0.5) / SUB;
        const xs: number[] = [];
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const a = pts[j];
          const b = pts[i];
          if ((a.y <= sy && b.y > sy) || (b.y <= sy && a.y > sy)) {
            xs.push(a.x + ((sy - a.y) * (b.x - a.x)) / (b.y - a.y));
          }
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const lx = Math.max(0, xs[k]);
          const rx = Math.min(this.width, xs[k + 1]);
          if (rx <= lx) continue;
          const ix0 = Math.floor(lx);
          const ix1 = Math.floor(rx);
          for (let px = ix0; px <= ix1 && px < this.width; px++) {
            const cov = Math.min(px + 1, rx) - Math.max(px, lx);
            if (cov > 0) rowMap.set(px, (rowMap.get(px) ?? 0) + cov / SUB);
          }
        }
      }
      for (const [px, cov] of rowMap) {
        this.blendPixel(px, py, color, alpha * cov);
      }
    }
  }

  strokePolyline(pts: readonly Pt[], thick: number, color: RGB, close = false, alpha = 1): void {
    for (let i = 0; i < pts.length - 1; i++) {
      this.drawLine(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, thick, color, alpha);
    }
    if (close && pts.length > 2) {
      this.drawLine(pts[pts.length - 1].x, pts[pts.length - 1].y, pts[0].x, pts[0].y, thick, color, alpha);
    }
  }

  drawHatch(r: Rect, spacing: number, slope: number, color: RGB, alpha = 0.25, seed = 1): void {
    const rng = createRng(seed);
    const prev = this.clipRect;
    this.setClip(r);
    for (let x = r.x - r.h; x < r.x + r.w + r.h; x += spacing) {
      const j = (rng() - 0.5) * 1.1;
      this.drawLine(x + j, r.y, x + r.h * slope + j, r.y + r.h, 0.85, color, alpha);
    }
    this.setClip(prev);
  }
}

// ============================================================================
// CLOSED-CONTOUR ANALYTICAL SCANLINE FILLED TYPOGRAPHY ENGINE
// Three true print faces: Classic Heavy Broadsheet Serif, Open Bold Sans, Crisp Body Sans
// Architecture: UNION(solids) \ UNION(holes) ∪ UNION(afterSolids)
// Zero stroke-line hacks, zero Cyrillic inversions, clean semicircular right bowls
// ============================================================================
interface GlyphContours {
  adv: number;
  solids: Pt[][];
  holes: Pt[][];
  afterSolids: Pt[][];
}

function rectPoly(x: number, y: number, w: number, h: number): Pt[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

function quadPoly(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): Pt[] {
  return [
    { x: x0, y: y0 },
    { x: x1, y: y1 },
    { x: x2, y: y2 },
    { x: x3, y: y3 },
  ];
}

function ellipsePoly(cx: number, cy: number, rx: number, ry: number, segs = 28): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
  }
  return pts;
}

// Smooth stadium/D-bowl on right side (flat left at xLeft, semicircle/ellipse right to xRight)
function rightBowlPoly(xLeft: number, xRight: number, yTop: number, yBot: number, segs = 18): Pt[] {
  const ry = (yBot - yTop) / 2;
  const cy = (yTop + yBot) / 2;
  const rx = Math.min(xRight - xLeft, ry * 1.15);
  const cx = xRight - rx;
  const pts: Pt[] = [{ x: xLeft, y: yTop }];
  for (let i = 0; i <= segs; i++) {
    const a = -Math.PI / 2 + (i / segs) * Math.PI;
    pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
  }
  pts.push({ x: xLeft, y: yBot });
  return pts;
}

// Smooth band along an elliptical arc (angles in radians, standard screen coords: 0=right, PI/2=down, PI=left, 1.5PI=up)
function arcBandPoly(
  cx: number,
  cy: number,
  rxOut: number,
  ryOut: number,
  rxIn: number,
  ryIn: number,
  a0: number,
  a1: number,
  segs = 22
): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = a0 + ((a1 - a0) * i) / segs;
    pts.push({ x: cx + Math.cos(a) * rxOut, y: cy + Math.sin(a) * ryOut });
  }
  for (let i = segs; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / segs;
    pts.push({ x: cx + Math.cos(a) * rxIn, y: cy + Math.sin(a) * ryIn });
  }
  return pts;
}

// Thick diagonal bar from (x0,y0) to (x1,y1) with horizontal thickness hw (keeps horizontal cap flush!)
function diagBarH(x0: number, y0: number, x1: number, y1: number, hw: number): Pt[] {
  return [
    { x: x0, y: y0 },
    { x: x0 + hw, y: y0 },
    { x: x1 + hw, y: y1 },
    { x: x1, y: y1 },
  ];
}

// Thickened polyline ribbon along quadratic bezier curve
function quadCurveRibbon(
  p0: Pt,
  p1: Pt,
  p2: Pt,
  halfW: number,
  segs = 18
): Pt[] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const it = 1 - t;
    const x = it * it * p0.x + 2 * it * t * p1.x + t * t * p2.x;
    const y = it * it * p0.y + 2 * it * t * p1.y + t * t * p2.y;
    const tx = 2 * it * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
    const ty = 2 * it * (p1.y - p0.y) + 2 * t * (p2.y - p1.y);
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;
    left.push({ x: x + nx * halfW, y: y + ny * halfW });
    right.push({ x: x - nx * halfW, y: y - ny * halfW });
  }
  return left.concat(right.reverse());
}

interface FaceMetrics {
  serif: boolean;
  vStem: number; // vertical stem thickness (in cap-height units)
  hBar: number;  // horizontal bar thickness
  serifH: number;
  serifOut: number;
  xH: number;    // lowercase x-height top = 1 - xH
}

const FACE_METRICS: Record<FontFace, FaceMetrics> = {
  'serif-heavy': { serif: true, vStem: 0.190, hBar: 0.072, serifH: 0.058, serifOut: 0.084, xH: 0.68 },
  'sans-bold':   { serif: false, vStem: 0.168, hBar: 0.132, serifH: 0, serifOut: 0, xH: 0.74 },
  'sans-reg':    { serif: false, vStem: 0.114, hBar: 0.098, serifH: 0, serifOut: 0, xH: 0.72 },
};

const GLYPH_CACHE = new Map<string, GlyphContours>();

function addSerifFoot(solids: Pt[][], cx: number, y: number, stemW: number, m: FaceMetrics, side: 'top' | 'bot' | 'left-top' | 'right-top'): void {
  if (!m.serif) return;
  const sy = side.includes('top') ? y : y - m.serifH;
  let x0 = cx - stemW / 2 - m.serifOut;
  let x1 = cx + stemW / 2 + m.serifOut;
  if (side === 'left-top') x1 = cx + stemW / 2;
  if (side === 'right-top') x0 = cx - stemW / 2;
  solids.push(rectPoly(x0, sy, x1 - x0, m.serifH));
}

function buildGlyph(ch: string, face: FontFace): GlyphContours | null {
  const key = `${face}:${ch}`;
  const cached = GLYPH_CACHE.get(key);
  if (cached) return cached;

  const m = FACE_METRICS[face];
  const v = m.vStem;
  const h = m.hBar;
  const yx = 1 - m.xH; // top of lowercase x-height
  const solids: Pt[][] = [];
  const holes: Pt[][] = [];
  const afterSolids: Pt[][] = [];
  let adv = 0.68;

  const pad = m.serif ? 0.08 : 0.04;

  switch (ch) {
    case ' ':
      adv = 0.34;
      break;
    // ===================== UPPERCASE A-Z =====================
    case 'A': {
      adv = m.serif ? 0.80 : 0.74;
      const w = adv - pad * 2;
      const mid = pad + w / 2;
      solids.push(diagBarH(mid - v * 0.55, 0, pad, 1, v * 0.92));
      solids.push(diagBarH(mid - v * 0.35, 0, pad + w - v * 0.92, 1, v * 0.92));
      solids.push(rectPoly(pad + w * 0.18, 0.64, w * 0.64, h));
      addSerifFoot(solids, pad + v * 0.46, 1, v * 0.92, m, 'bot');
      addSerifFoot(solids, pad + w - v * 0.46, 1, v * 0.92, m, 'bot');
      break;
    }
    case 'B': {
      adv = m.serif ? 0.76 : 0.72;
      const r = adv - pad;
      solids.push(rectPoly(pad, 0, v, 1));
      solids.push(rightBowlPoly(pad + v * 0.5, r - 0.04, 0, 0.50 + h * 0.4));
      solids.push(rightBowlPoly(pad + v * 0.5, r, 0.50 - h * 0.4, 1));
      holes.push(rightBowlPoly(pad + v, r - 0.04 - v * 0.95, h, 0.50 - h * 0.45));
      holes.push(rightBowlPoly(pad + v, r - v * 0.95, 0.50 + h * 0.45, 1 - h));
      afterSolids.push(rectPoly(pad, 0, v, 1));
      afterSolids.push(rectPoly(pad, 0.50 - h * 0.45, (r - pad) * 0.62, h * 0.95));
      addSerifFoot(solids, pad + v / 2, 0, v, m, 'left-top');
      addSerifFoot(solids, pad + v / 2, 1, v, m, 'bot');
      break;
    }
    case 'C': {
      adv = m.serif ? 0.78 : 0.72;
      const cx = adv / 2 + 0.02;
      const rx = adv / 2 - pad * 0.7;
      solids.push(arcBandPoly(cx, 0.50, rx, 0.51, rx - v, 0.51 - h * 1.15, 0.22 * Math.PI, 1.78 * Math.PI, 28));
      if (m.serif) {
        solids.push(rectPoly(cx + rx * 0.66, 0.03, v * 0.58, 0.22));
      }
      break;
    }
    case 'D': {
      adv = m.serif ? 0.80 : 0.75;
      const r = adv - pad;
      solids.push(rightBowlPoly(pad, r, 0, 1, 22));
      holes.push(rightBowlPoly(pad + v, r - v * 0.96, h, 1 - h, 20));
      afterSolids.push(rectPoly(pad, 0, v, 1));
      addSerifFoot(solids, pad + v / 2, 0, v, m, 'left-top');
      addSerifFoot(solids, pad + v / 2, 1, v, m, 'bot');
      break;
    }
    case 'E': {
      adv = m.serif ? 0.72 : 0.66;
      const r = adv - pad;
      solids.push(rectPoly(pad, 0, v, 1));
      solids.push(rectPoly(pad, 0, r - pad, h));
      solids.push(rectPoly(pad, 0.48 - h / 2, (r - pad) * 0.84, h));
      solids.push(rectPoly(pad, 1 - h, r - pad, h));
      if (m.serif) {
        solids.push(rectPoly(r - v * 0.42, 0, v * 0.42, 0.16));
        solids.push(rectPoly(r - v * 0.42, 0.84, v * 0.42, 0.16));
        addSerifFoot(solids, pad + v / 2, 0, v, m, 'left-top');
        addSerifFoot(solids, pad + v / 2, 1, v, m, 'bot');
      }
      break;
    }
    case 'F': {
      adv = m.serif ? 0.68 : 0.62;
      const r = adv - pad;
      solids.push(rectPoly(pad, 0, v, 1));
      solids.push(rectPoly(pad, 0, r - pad, h));
      solids.push(rectPoly(pad, 0.48 - h / 2, (r - pad) * 0.82, h));
      if (m.serif) {
        solids.push(rectPoly(r - v * 0.42, 0, v * 0.42, 0.16));
        addSerifFoot(solids, pad + v / 2, 0, v, m, 'left-top');
        addSerifFoot(solids, pad + v / 2, 1, v, m, 'bot');
      }
      break;
    }
    case 'G': {
      adv = m.serif ? 0.82 : 0.76;
      const cx = adv / 2 + 0.01;
      const rx = adv / 2 - pad * 0.75;
      solids.push(arcBandPoly(cx, 0.50, rx, 0.51, rx - v, 0.51 - h * 1.12, 0.02 * Math.PI, 1.78 * Math.PI, 28));
      afterSolids.push(rectPoly(cx + 0.01, 0.50, rx - 0.01, h));
      afterSolids.push(rectPoly(cx + rx - v, 0.50, v, 0.46));
      if (m.serif) solids.push(rectPoly(cx + rx * 0.68, 0.03, v * 0.55, 0.21));
      break;
    }
    case 'H': {
      adv = m.serif ? 0.82 : 0.76;
      const r = adv - pad;
      solids.push(rectPoly(pad, 0, v, 1));
      solids.push(rectPoly(r - v, 0, v, 1));
      solids.push(rectPoly(pad, 0.48 - h / 2, r - pad, h));
      addSerifFoot(solids, pad + v / 2, 0, v, m, 'top');
      addSerifFoot(solids, pad + v / 2, 1, v, m, 'bot');
      addSerifFoot(solids, r - v / 2, 0, v, m, 'top');
      addSerifFoot(solids, r - v / 2, 1, v, m, 'bot');
      break;
    }
    case 'I': {
      adv = m.serif ? 0.40 : 0.30;
      const cx = adv / 2;
      solids.push(rectPoly(cx - v / 2, 0, v, 1));
      addSerifFoot(solids, cx, 0, v, m, 'top');
      addSerifFoot(solids, cx, 1, v, m, 'bot');
      break;
    }
    case 'J': {
      adv = m.serif ? 0.62 : 0.56;
      const r = adv - pad;
      solids.push(rectPoly(r - v, 0, v, 0.68));
      solids.push(arcBandPoly(r - 0.25, 0.68, 0.25, 0.33, 0.25 - v, 0.33 - h * 1.15, 0, 0.96 * Math.PI, 18));
      addSerifFoot(solids, r - v / 2, 0, v, m, 'top');
      break;
    }
    case 'K': {
      adv = m.serif ? 0.78 : 0.72;
      const r = adv - pad;
      solids.push(rectPoly(pad, 0, v, 1));
      solids.push(diagBarH(r - v * 0.95, 0, pad + v * 0.7, 0.55, v * 0.92));
      solids.push(diagBarH(pad + v * 0.9, 0.45, r - v * 0.95, 1, v * 0.95));
      addSerifFoot(solids, pad + v / 2, 0, v, m, 'top');
      addSerifFoot(solids, pad + v / 2, 1, v, m, 'bot');
      addSerifFoot(solids, r - v * 0.48, 1, v * 0.92, m, 'bot');
      break;
    }
    case 'L': {
      adv = m.serif ? 0.68 : 0.62;
      const r = adv - pad;
      solids.push(rectPoly(pad, 0, v, 1));
      solids.push(rectPoly(pad, 1 - h, r - pad, h));
      if (m.serif) {
        solids.push(rectPoly(r - v * 0.42, 0.80, v * 0.42, 0.20));
        addSerifFoot(solids, pad + v / 2, 0, v, m, 'top');
        addSerifFoot(solids, pad + v / 2, 1, v, m, 'bot');
      }
      break;
    }
    case 'M': {
      adv = m.serif ? 0.96 : 0.88;
      const r = adv - pad;
      const mid = adv / 2;
      solids.push(rectPoly(pad, 0, v * 0.92, 1));
      solids.push(rectPoly(r - v * 0.92, 0, v * 0.92, 1));
      solids.push(diagBarH(pad + v * 0.1, 0, mid - v * 0.42, 0.74, v * 0.84));
      solids.push(diagBarH(r - v * 0.94, 0, mid - v * 0.42, 0.74, v * 0.84));
      addSerifFoot(solids, pad + v * 0.46, 0, v * 0.92, m, 'left-top');
      addSerifFoot(solids, pad + v * 0.46, 1, v * 0.92, m, 'bot');
      addSerifFoot(solids, r - v * 0.46, 0, v * 0.92, m, 'right-top');
      addSerifFoot(solids, r - v * 0.46, 1, v * 0.92, m, 'bot');
      break;
    }
    case 'N': {
      adv = m.serif ? 0.82 : 0.75;
      const r = adv - pad;
      solids.push(rectPoly(pad, 0, v * 0.92, 1));
      solids.push(rectPoly(r - v * 0.92, 0, v * 0.92, 1));
      solids.push(diagBarH(pad + v * 0.05, 0, r - v * 0.97, 1, v * 0.92));
      addSerifFoot(solids, pad + v * 0.46, 0, v * 0.92, m, 'left-top');
      addSerifFoot(solids, pad + v * 0.46, 1, v * 0.92, m, 'bot');
      addSerifFoot(solids, r - v * 0.46, 0, v * 0.92, m, 'top');
      break;
    }
    case 'O': {
      adv = m.serif ? 0.84 : 0.78;
      const cx = adv / 2;
      const rx = adv / 2 - pad * 0.65;
      solids.push(ellipsePoly(cx, 0.50, rx, 0.51, 30));
      holes.push(ellipsePoly(cx, 0.50, rx - v, 0.51 - h * 1.1, 26));
      break;
    }
    case 'P': {
      adv = m.serif ? 0.72 : 0.68;
      const r = adv - pad;
      solids.push(rightBowlPoly(pad, r, 0, 0.56, 18));
      holes.push(rightBowlPoly(pad + v, r - v * 0.95, h, 0.56 - h, 16));
      afterSolids.push(rectPoly(pad, 0, v, 1));
      addSerifFoot(solids, pad + v / 2, 0, v, m, 'left-top');
      addSerifFoot(solids, pad + v / 2, 1, v, m, 'bot');
      break;
    }
    case 'Q': {
      adv = m.serif ? 0.84 : 0.78;
      const cx = adv / 2;
      const rx = adv / 2 - pad * 0.65;
      solids.push(ellipsePoly(cx, 0.50, rx, 0.51, 30));
      holes.push(ellipsePoly(cx, 0.50, rx - v, 0.51 - h * 1.1, 26));
      afterSolids.push(diagBarH(cx + 0.04, 0.72, cx + rx + 0.04, 1.12, v * 0.82));
      break;
    }
    case 'R': {
      adv = m.serif ? 0.76 : 0.72;
      const r = adv - pad;
      solids.push(rightBowlPoly(pad, r - 0.02, 0, 0.55, 18));
      holes.push(rightBowlPoly(pad + v, r - 0.02 - v * 0.95, h, 0.55 - h, 16));
      afterSolids.push(rectPoly(pad, 0, v, 1));
      afterSolids.push(diagBarH(pad + v * 1.3, 0.52, r - v * 0.85, 1, v * 0.94));
      addSerifFoot(solids, pad + v / 2, 0, v, m, 'left-top');
      addSerifFoot(solids, pad + v / 2, 1, v, m, 'bot');
      addSerifFoot(solids, r - v * 0.42, 1, v * 0.9, m, 'bot');
      break;
    }
    case 'S': {
      adv = m.serif ? 0.70 : 0.66;
      const cx = adv / 2;
      const rx = adv / 2 - pad * 0.7;
      // Smooth S composed of upper C-arc, middle spine, lower reversed C-arc
      solids.push(arcBandPoly(cx, 0.27, rx * 0.95, 0.28, rx * 0.95 - v * 0.92, 0.28 - h * 1.1, 0.55 * Math.PI, 1.88 * Math.PI, 20));
      solids.push(arcBandPoly(cx, 0.73, rx, 0.28, rx - v * 0.95, 0.28 - h * 1.1, -0.45 * Math.PI, 0.88 * Math.PI, 20));
      solids.push(quadCurveRibbon(
        { x: cx - rx * 0.62, y: 0.37 },
        { x: cx, y: 0.50 },
        { x: cx + rx * 0.66, y: 0.63 },
        v * 0.48,
        14
      ));
      break;
    }
    case 'T': {
      adv = m.serif ? 0.74 : 0.66;
      const cx = adv / 2;
      solids.push(rectPoly(pad * 0.5, 0, adv - pad, h * 1.08));
      solids.push(rectPoly(cx - v / 2, 0, v, 1));
      if (m.serif) {
        solids.push(rectPoly(pad * 0.5, 0, v * 0.36, 0.16));
        solids.push(rectPoly(adv - pad * 0.5 - v * 0.36, 0, v * 0.36, 0.16));
        addSerifFoot(solids, cx, 1, v, m, 'bot');
      }
      break;
    }
    case 'U': {
      adv = m.serif ? 0.80 : 0.74;
      const r = adv - pad;
      const cx = adv / 2;
      const rx = (r - pad) / 2;
      solids.push(rectPoly(pad, 0, v, 0.64));
      solids.push(rectPoly(r - v, 0, v, 0.64));
      // Downward bowl: 0 -> PI
      solids.push(arcBandPoly(cx, 0.64, rx, 0.37, rx - v, 0.37 - h * 1.15, 0, Math.PI, 20));
      addSerifFoot(solids, pad + v / 2, 0, v, m, 'top');
      addSerifFoot(solids, r - v / 2, 0, v, m, 'top');
      break;
    }
    case 'V': {
      adv = m.serif ? 0.78 : 0.72;
      const r = adv - pad;
      const mid = adv / 2;
      solids.push(diagBarH(pad, 0, mid - v * 0.46, 1, v * 0.92));
      solids.push(diagBarH(r - v * 0.92, 0, mid - v * 0.46, 1, v * 0.92));
      addSerifFoot(solids, pad + v * 0.46, 0, v * 0.92, m, 'top');
      addSerifFoot(solids, r - v * 0.46, 0, v * 0.92, m, 'top');
      break;
    }
    case 'W': {
      adv = m.serif ? 1.04 : 0.96;
      const r = adv - pad;
      const w = r - pad;
      const bw = v * 0.82;
      solids.push(diagBarH(pad, 0, pad + w * 0.24 - bw / 2, 1, bw));
      solids.push(diagBarH(pad + w * 0.50 - bw / 2, 0.14, pad + w * 0.24 - bw / 2, 1, bw));
      solids.push(diagBarH(pad + w * 0.50 - bw / 2, 0.14, pad + w * 0.76 - bw / 2, 1, bw));
      solids.push(diagBarH(r - bw, 0, pad + w * 0.76 - bw / 2, 1, bw));
      addSerifFoot(solids, pad + bw / 2, 0, bw, m, 'top');
      addSerifFoot(solids, r - bw / 2, 0, bw, m, 'top');
      break;
    }
    case 'X': {
      adv = m.serif ? 0.76 : 0.70;
      const r = adv - pad;
      solids.push(diagBarH(pad, 0, r - v * 0.94, 1, v * 0.94));
      solids.push(diagBarH(r - v * 0.94, 0, pad, 1, v * 0.94));
      addSerifFoot(solids, pad + v * 0.47, 0, v * 0.94, m, 'top');
      addSerifFoot(solids, r - v * 0.47, 0, v * 0.94, m, 'top');
      addSerifFoot(solids, pad + v * 0.47, 1, v * 0.94, m, 'bot');
      addSerifFoot(solids, r - v * 0.47, 1, v * 0.94, m, 'bot');
      break;
    }
    case 'Y': {
      adv = m.serif ? 0.76 : 0.70;
      const r = adv - pad;
      const mid = adv / 2;
      solids.push(diagBarH(pad, 0, mid - v * 0.48, 0.54, v * 0.92));
      solids.push(diagBarH(r - v * 0.92, 0, mid - v * 0.44, 0.54, v * 0.92));
      solids.push(rectPoly(mid - v / 2, 0.48, v, 0.52));
      addSerifFoot(solids, pad + v * 0.46, 0, v * 0.92, m, 'top');
      addSerifFoot(solids, r - v * 0.46, 0, v * 0.92, m, 'top');
      addSerifFoot(solids, mid, 1, v, m, 'bot');
      break;
    }
    case 'Z': {
      adv = m.serif ? 0.72 : 0.66;
      const r = adv - pad;
      solids.push(rectPoly(pad, 0, r - pad, h));
      solids.push(rectPoly(pad, 1 - h, r - pad, h));
      solids.push(diagBarH(r - v * 0.96, h * 0.5, pad, 1 - h * 0.5, v * 0.96));
      break;
    }

    // ===================== LOWERCASE a-z (UPWARD ARCHES ON h/m/n/r, OPEN COUNTERS) =====================
    case 'a': {
      adv = 0.62;
      const r = adv - 0.05;
      const l = 0.05;
      const vs = v * 0.90;
      const hs = h * 0.95;
      // Top hood curving over
      solids.push(arcBandPoly((l + r) / 2, yx + 0.18, (r - l) / 2, 0.19, (r - l) / 2 - vs, 0.19 - hs, 1.10 * Math.PI, 2.0 * Math.PI, 16));
      // Right vertical stem
      solids.push(rectPoly(r - vs, yx + 0.16, vs, 1 - (yx + 0.16)));
      // Lower bowl
      const bTop = yx + (1 - yx) * 0.36;
      const bCy = (bTop + 1.01) / 2;
      const bRy = (1.01 - bTop) / 2;
      const bRx = (r - l) / 2;
      solids.push(ellipsePoly(l + bRx, bCy, bRx, bRy, 22));
      holes.push(ellipsePoly(l + bRx + 0.01, bCy, Math.max(0.05, bRx - vs * 0.92), Math.max(0.04, bRy - hs * 0.96), 18));
      afterSolids.push(rectPoly(r - vs, yx + 0.16, vs, 1 - (yx + 0.16)));
      break;
    }
    case 'b': {
      adv = 0.64;
      const l = 0.06;
      const r = adv - 0.05;
      const vs = v * 0.92;
      const cy = (yx + 1.01) / 2;
      const ry = (1.01 - yx) / 2;
      const rx = (r - l) / 2;
      solids.push(ellipsePoly(l + rx, cy, rx, ry, 24));
      holes.push(ellipsePoly(l + rx, cy, rx - vs * 0.92, ry - h * 1.02, 20));
      afterSolids.push(rectPoly(l, -0.02, vs, 1.02));
      break;
    }
    case 'c': {
      adv = 0.58;
      const cx = adv / 2 + 0.02;
      const rx = adv / 2 - 0.04;
      const cy = (yx + 1.01) / 2;
      const ry = (1.01 - yx) / 2;
      solids.push(arcBandPoly(cx, cy, rx, ry, rx - v * 0.92, ry - h * 1.05, 0.22 * Math.PI, 1.78 * Math.PI, 24));
      break;
    }
    case 'd': {
      adv = 0.64;
      const l = 0.05;
      const r = adv - 0.06;
      const vs = v * 0.92;
      const cy = (yx + 1.01) / 2;
      const ry = (1.01 - yx) / 2;
      const rx = (r - l) / 2;
      solids.push(ellipsePoly(l + rx, cy, rx, ry, 24));
      holes.push(ellipsePoly(l + rx, cy, rx - vs * 0.92, ry - h * 1.02, 20));
      afterSolids.push(rectPoly(r - vs, -0.02, vs, 1.02));
      break;
    }
    case 'e': {
      adv = 0.60;
      const cx = adv / 2;
      const rx = adv / 2 - 0.04;
      const cy = (yx + 1.01) / 2;
      const ry = (1.01 - yx) / 2;
      // Open lower-right gap so 'e' reads unmistakably at 300px!
      solids.push(arcBandPoly(cx, cy, rx, ry, rx - v * 0.90, ry - h * 1.02, 0.24 * Math.PI, 2.02 * Math.PI, 26));
      afterSolids.push(rectPoly(cx - rx + 0.02, cy - h * 0.45, rx * 2 - 0.03, h * 0.95));
      break;
    }
    case 'f': {
      adv = 0.42;
      const vs = v * 0.90;
      const sx = 0.11;
      solids.push(rectPoly(sx, 0.14, vs, 0.86));
      // Upward arch curving right at top: PI -> 1.75*PI
      solids.push(arcBandPoly(sx + 0.16, 0.16, 0.16, 0.18, 0.16 - vs, 0.18 - h, Math.PI, 1.82 * Math.PI, 14));
      afterSolids.push(rectPoly(0.03, yx, adv - 0.06, h * 0.95));
      break;
    }
    case 'g': {
      adv = 0.64;
      const l = 0.05;
      const r = adv - 0.06;
      const vs = v * 0.90;
      const cy = (yx + 0.98) / 2;
      const ry = (0.98 - yx) / 2;
      const rx = (r - l) / 2;
      solids.push(ellipsePoly(l + rx, cy, rx, ry, 24));
      holes.push(ellipsePoly(l + rx, cy, rx - vs * 0.90, ry - h * 1.02, 20));
      afterSolids.push(rectPoly(r - vs, yx, vs, 1.06 - yx));
      // Downward descender hook: 0 -> 0.85*PI
      afterSolids.push(arcBandPoly(l + rx, 1.02, rx, 0.24, rx - vs * 0.92, 0.24 - h * 1.05, 0, 0.85 * Math.PI, 16));
      break;
    }
    case 'h': {
      adv = 0.64;
      const l = 0.06;
      const r = adv - 0.06;
      const vs = v * 0.92;
      const mid = (l + r) / 2;
      const rx = (r - l) / 2;
      solids.push(rectPoly(l, -0.02, vs, 1.02));
      // UPWARD ARCH: PI -> 2*PI (zero Cyrillic inversion!)
      solids.push(arcBandPoly(mid, yx + 0.24, rx, 0.25, rx - vs * 0.94, 0.25 - h * 1.02, Math.PI, 2 * Math.PI, 18));
      solids.push(rectPoly(r - vs, yx + 0.22, vs, 1 - (yx + 0.22)));
      addSerifFoot(solids, l + vs / 2, 1, vs, m, 'bot');
      addSerifFoot(solids, r - vs / 2, 1, vs, m, 'bot');
      break;
    }
    case 'i': {
      adv = m.serif ? 0.34 : 0.30;
      const vs = v * 0.92;
      const cx = adv / 2;
      solids.push(rectPoly(cx - vs / 2, yx, vs, 1 - yx));
      solids.push(ellipsePoly(cx, Math.max(0.08, yx - 0.16), vs * 0.56, vs * 0.56, 14));
      addSerifFoot(solids, cx, 1, vs, m, 'bot');
      addSerifFoot(solids, cx, yx, vs, m, 'left-top');
      break;
    }
    case 'j': {
      adv = 0.34;
      const vs = v * 0.90;
      const sx = 0.13;
      solids.push(rectPoly(sx, yx, vs, 1.04 - yx));
      solids.push(ellipsePoly(sx + vs / 2, Math.max(0.08, yx - 0.16), vs * 0.56, vs * 0.56, 14));
      // Downward hook left: 0 -> 0.78*PI
      solids.push(arcBandPoly(sx + vs - 0.16, 1.02, 0.16, 0.24, 0.16 - vs, 0.24 - h * 1.02, 0, 0.78 * Math.PI, 14));
      break;
    }
    case 'k': {
      adv = 0.60;
      const l = 0.06;
      const r = adv - 0.05;
      const vs = v * 0.92;
      solids.push(rectPoly(l, -0.02, vs, 1.02));
      solids.push(diagBarH(r - vs * 0.95, yx, l + vs * 0.72, (yx + 1) / 2 + 0.04, vs * 0.90));
      solids.push(diagBarH(l + vs * 0.95, (yx + 1) / 2 - 0.04, r - vs * 0.92, 1, vs * 0.92));
      addSerifFoot(solids, l + vs / 2, 1, vs, m, 'bot');
      addSerifFoot(solids, r - vs * 0.46, 1, vs * 0.92, m, 'bot');
      break;
    }
    case 'l': {
      adv = m.serif ? 0.34 : 0.30;
      const vs = v * 0.92;
      const cx = adv / 2;
      solids.push(rectPoly(cx - vs / 2, -0.02, vs, 1.02));
      addSerifFoot(solids, cx, 1, vs, m, 'bot');
      addSerifFoot(solids, cx, -0.02, vs, m, 'left-top');
      break;
    }
    case 'm': {
      adv = 0.94;
      const l = 0.05;
      const r = adv - 0.05;
      const vs = v * 0.86;
      const span = (r - l + vs) / 2;
      const m1 = l + span / 2;
      const m2 = r - span / 2;
      const rx = span / 2;
      solids.push(rectPoly(l, yx, vs, 1 - yx));
      // TWO UPWARD ARCHES: PI -> 2*PI
      solids.push(arcBandPoly(m1, yx + 0.22, rx, 0.23, rx - vs * 0.94, 0.23 - h, Math.PI, 2 * Math.PI, 16));
      solids.push(rectPoly(l + span - vs, yx + 0.20, vs, 1 - (yx + 0.20)));
      solids.push(arcBandPoly(m2, yx + 0.22, rx, 0.23, rx - vs * 0.94, 0.23 - h, Math.PI, 2 * Math.PI, 16));
      solids.push(rectPoly(r - vs, yx + 0.20, vs, 1 - (yx + 0.20)));
      addSerifFoot(solids, l + vs / 2, 1, vs, m, 'bot');
      addSerifFoot(solids, r - vs / 2, 1, vs, m, 'bot');
      break;
    }
    case 'n': {
      adv = 0.64;
      const l = 0.06;
      const r = adv - 0.06;
      const vs = v * 0.92;
      const mid = (l + r) / 2;
      const rx = (r - l) / 2;
      solids.push(rectPoly(l, yx, vs, 1 - yx));
      // UPWARD ARCH: PI -> 2*PI
      solids.push(arcBandPoly(mid, yx + 0.24, rx, 0.25, rx - vs * 0.94, 0.25 - h * 1.02, Math.PI, 2 * Math.PI, 18));
      solids.push(rectPoly(r - vs, yx + 0.22, vs, 1 - (yx + 0.22)));
      addSerifFoot(solids, l + vs / 2, 1, vs, m, 'bot');
      addSerifFoot(solids, r - vs / 2, 1, vs, m, 'bot');
      break;
    }
    case 'o': {
      adv = 0.62;
      const cx = adv / 2;
      const rx = adv / 2 - 0.04;
      const cy = (yx + 1.01) / 2;
      const ry = (1.01 - yx) / 2;
      solids.push(ellipsePoly(cx, cy, rx, ry, 24));
      holes.push(ellipsePoly(cx, cy, rx - v * 0.92, ry - h * 1.05, 20));
      break;
    }
    case 'p': {
      adv = 0.64;
      const l = 0.06;
      const r = adv - 0.05;
      const vs = v * 0.92;
      const cy = (yx + 1.00) / 2;
      const ry = (1.00 - yx) / 2;
      const rx = (r - l) / 2;
      solids.push(ellipsePoly(l + rx, cy, rx, ry, 24));
      holes.push(ellipsePoly(l + rx, cy, rx - vs * 0.92, ry - h * 1.02, 20));
      afterSolids.push(rectPoly(l, yx, vs, 1.25 - yx));
      addSerifFoot(afterSolids, l + vs / 2, 1.25, vs, m, 'bot');
      break;
    }
    case 'q': {
      adv = 0.64;
      const l = 0.05;
      const r = adv - 0.06;
      const vs = v * 0.92;
      const cy = (yx + 1.00) / 2;
      const ry = (1.00 - yx) / 2;
      const rx = (r - l) / 2;
      solids.push(ellipsePoly(l + rx, cy, rx, ry, 24));
      holes.push(ellipsePoly(l + rx, cy, rx - vs * 0.92, ry - h * 1.02, 20));
      afterSolids.push(rectPoly(r - vs, yx, vs, 1.25 - yx));
      addSerifFoot(afterSolids, r - vs / 2, 1.25, vs, m, 'bot');
      break;
    }
    case 'r': {
      adv = 0.42;
      const l = 0.06;
      const vs = v * 0.92;
      solids.push(rectPoly(l, yx, vs, 1 - yx));
      // UPWARD ARCH curving right: PI -> 1.72*PI
      solids.push(arcBandPoly(l + 0.19, yx + 0.22, 0.19, 0.23, 0.19 - vs * 0.92, 0.23 - h * 1.02, Math.PI, 1.72 * Math.PI, 14));
      addSerifFoot(solids, l + vs / 2, 1, vs, m, 'bot');
      break;
    }
    case 's': {
      adv = 0.54;
      const cx = adv / 2;
      const rx = adv / 2 - 0.04;
      const mid = (yx + 1) / 2;
      const ry = (1 - yx) * 0.27;
      solids.push(arcBandPoly(cx, yx + ry, rx * 0.94, ry, rx * 0.94 - v * 0.88, Math.max(0.03, ry - h * 1.0), 0.55 * Math.PI, 1.86 * Math.PI, 18));
      solids.push(arcBandPoly(cx, 1.01 - ry, rx, ry, rx - v * 0.90, Math.max(0.03, ry - h * 1.0), -0.45 * Math.PI, 0.86 * Math.PI, 18));
      solids.push(quadCurveRibbon(
        { x: cx - rx * 0.56, y: mid - 0.07 },
        { x: cx, y: mid },
        { x: cx + rx * 0.58, y: mid + 0.07 },
        v * 0.48,
        12
      ));
      break;
    }
    case 't': {
      adv = 0.42;
      const vs = v * 0.90;
      const sx = 0.12;
      solids.push(rectPoly(sx, 0.08, vs, 0.74));
      solids.push(rectPoly(0.03, yx, adv - 0.07, h * 0.95));
      // Clean bottom-right curve: 0.48*PI -> PI
      solids.push(arcBandPoly(sx + 0.15, 0.82, 0.15, 0.19, 0.15 - vs * 0.92, 0.19 - h * 1.02, 0.44 * Math.PI, Math.PI, 12));
      break;
    }
    case 'u': {
      adv = 0.64;
      const l = 0.06;
      const r = adv - 0.06;
      const vs = v * 0.92;
      const mid = (l + r) / 2;
      const rx = (r - l) / 2;
      solids.push(rectPoly(l, yx, vs, 0.76 - yx));
      solids.push(rectPoly(r - vs, yx, vs, 1 - yx));
      // DOWNWARD BOWL: 0 -> PI
      solids.push(arcBandPoly(mid, 0.76, rx, 0.25, rx - vs * 0.94, 0.25 - h * 1.02, 0, Math.PI, 18));
      break;
    }
    case 'v': {
      adv = 0.58;
      const l = 0.04;
      const r = adv - 0.04;
      const vs = v * 0.88;
      const mid = adv / 2;
      solids.push(diagBarH(l, yx, mid - vs / 2, 1, vs));
      solids.push(diagBarH(r - vs, yx, mid - vs / 2, 1, vs));
      break;
    }
    case 'w': {
      adv = 0.86;
      const l = 0.04;
      const r = adv - 0.04;
      const w = r - l;
      const vs = v * 0.80;
      solids.push(diagBarH(l, yx, l + w * 0.25 - vs / 2, 1, vs));
      solids.push(diagBarH(l + w * 0.50 - vs / 2, yx + 0.06, l + w * 0.25 - vs / 2, 1, vs));
      solids.push(diagBarH(l + w * 0.50 - vs / 2, yx + 0.06, l + w * 0.75 - vs / 2, 1, vs));
      solids.push(diagBarH(r - vs, yx, l + w * 0.75 - vs / 2, 1, vs));
      break;
    }
    case 'x': {
      adv = 0.58;
      const l = 0.05;
      const r = adv - 0.05;
      const vs = v * 0.90;
      solids.push(diagBarH(l, yx, r - vs, 1, vs));
      solids.push(diagBarH(r - vs, yx, l, 1, vs));
      break;
    }
    case 'y': {
      adv = 0.58;
      const l = 0.04;
      const r = adv - 0.04;
      const vs = v * 0.88;
      const mid = adv / 2;
      solids.push(diagBarH(l, yx, mid - vs * 0.42, 0.98, vs));
      solids.push(diagBarH(r - vs, yx, l + 0.06, 1.24, vs));
      break;
    }
    case 'z': {
      adv = 0.56;
      const l = 0.05;
      const r = adv - 0.05;
      const vs = v * 0.92;
      solids.push(rectPoly(l, yx, r - l, h * 0.96));
      solids.push(rectPoly(l, 1 - h * 0.96, r - l, h * 0.96));
      solids.push(diagBarH(r - vs, yx + h * 0.5, l, 1 - h * 0.5, vs));
      break;
    }

    // ===================== DIGITS 0-9 =====================
    case '0': {
      adv = 0.66;
      const cx = adv / 2;
      const rx = adv / 2 - 0.05;
      solids.push(ellipsePoly(cx, 0.50, rx, 0.51, 26));
      holes.push(ellipsePoly(cx, 0.50, rx - v * 0.92, 0.51 - h * 1.12, 22));
      break;
    }
    case '1': {
      adv = 0.56;
      const cx = adv / 2 + 0.02;
      solids.push(rectPoly(cx - v / 2, 0, v, 1));
      solids.push(diagBarH(cx - v * 0.5, 0, 0.08, 0.22, v * 0.85));
      solids.push(rectPoly(0.10, 1 - h, adv - 0.18, h));
      break;
    }
    case '2': {
      adv = 0.64;
      const l = 0.06;
      const r = adv - 0.06;
      const cx = adv / 2;
      const rx = (r - l) / 2;
      solids.push(arcBandPoly(cx, 0.29, rx, 0.30, rx - v * 0.92, 0.30 - h * 1.10, 1.02 * Math.PI, 2.22 * Math.PI, 20));
      solids.push(diagBarH(r - v * 1.0, 0.42, l, 1 - h * 0.6, v * 0.96));
      solids.push(rectPoly(l, 1 - h * 1.05, r - l, h * 1.05));
      break;
    }
    case '3': {
      adv = 0.64;
      const cx = adv / 2 - 0.01;
      const rx = adv / 2 - 0.05;
      solids.push(arcBandPoly(cx, 0.26, rx * 0.94, 0.27, rx * 0.94 - v * 0.90, 0.27 - h * 1.05, -0.88 * Math.PI, 0.52 * Math.PI, 20));
      solids.push(arcBandPoly(cx, 0.74, rx, 0.27, rx - v * 0.92, 0.27 - h * 1.05, -0.52 * Math.PI, 0.88 * Math.PI, 20));
      afterSolids.push(rectPoly(cx - 0.06, 0.49 - h * 0.48, rx * 0.62, h * 0.96));
      break;
    }
    case '4': {
      adv = 0.66;
      const r = adv - 0.05;
      const sx = r - 0.22;
      solids.push(rectPoly(sx, 0, v * 0.94, 1));
      solids.push(diagBarH(sx + 0.02, 0, 0.05, 0.66, v * 0.92));
      solids.push(rectPoly(0.05, 0.64, r - 0.05, h * 1.05));
      break;
    }
    case '5': {
      adv = 0.64;
      const l = 0.07;
      const r = adv - 0.06;
      const cx = adv / 2;
      const rx = (r - l) / 2;
      solids.push(rectPoly(l, 0, r - l - 0.02, h * 1.05));
      solids.push(rectPoly(l, 0, v * 0.92, 0.48));
      solids.push(arcBandPoly(cx, 0.68, rx, 0.33, rx - v * 0.94, 0.33 - h * 1.12, -0.68 * Math.PI, 0.88 * Math.PI, 20));
      break;
    }
    case '6': {
      adv = 0.66;
      const cx = adv / 2;
      const rx = adv / 2 - 0.05;
      // Back & top curve
      solids.push(arcBandPoly(cx, 0.50, rx, 0.51, rx - v * 0.94, 0.51 - h * 1.1, 0.52 * Math.PI, 1.82 * Math.PI, 24));
      // Lower closed bowl
      solids.push(ellipsePoly(cx, 0.68, rx, 0.33, 22));
      holes.push(ellipsePoly(cx, 0.68, rx - v * 0.92, 0.33 - h * 1.08, 18));
      break;
    }
    case '7': {
      adv = 0.62;
      const l = 0.05;
      const r = adv - 0.05;
      solids.push(rectPoly(l, 0, r - l, h * 1.08));
      solids.push(diagBarH(r - v * 0.98, h * 0.5, 0.16, 1, v * 0.96));
      break;
    }
    case '8': {
      adv = 0.66;
      const cx = adv / 2;
      const rx = adv / 2 - 0.05;
      solids.push(ellipsePoly(cx, 0.26, rx * 0.92, 0.27, 22));
      solids.push(ellipsePoly(cx, 0.74, rx, 0.28, 22));
      holes.push(ellipsePoly(cx, 0.26, rx * 0.92 - v * 0.88, 0.27 - h * 1.0, 18));
      holes.push(ellipsePoly(cx, 0.74, rx - v * 0.90, 0.28 - h * 1.0, 18));
      break;
    }
    case '9': {
      adv = 0.66;
      const cx = adv / 2;
      const rx = adv / 2 - 0.05;
      // Right & bottom sweep
      solids.push(arcBandPoly(cx, 0.50, rx, 0.51, rx - v * 0.94, 0.51 - h * 1.1, -0.48 * Math.PI, 0.82 * Math.PI, 24));
      // Upper closed bowl
      solids.push(ellipsePoly(cx, 0.32, rx, 0.33, 22));
      holes.push(ellipsePoly(cx, 0.32, rx - v * 0.92, 0.33 - h * 1.08, 18));
      break;
    }

    // ===================== PUNCTUATION & EDITORIAL SYMBOLS =====================
    case '.': {
      adv = 0.26;
      solids.push(ellipsePoly(adv / 2, 0.92, v * 0.56, v * 0.56, 14));
      break;
    }
    case ',': {
      adv = 0.26;
      const cx = adv / 2;
      solids.push(ellipsePoly(cx, 0.92, v * 0.54, v * 0.54, 12));
      solids.push(diagBarH(cx - 0.01, 0.93, cx - 0.08, 1.18, v * 0.58));
      break;
    }
    case ':': {
      adv = 0.28;
      const cx = adv / 2;
      solids.push(ellipsePoly(cx, 0.42, v * 0.54, v * 0.54, 12));
      solids.push(ellipsePoly(cx, 0.91, v * 0.54, v * 0.54, 12));
      break;
    }
    case ';': {
      adv = 0.28;
      const cx = adv / 2;
      solids.push(ellipsePoly(cx, 0.42, v * 0.54, v * 0.54, 12));
      solids.push(ellipsePoly(cx, 0.91, v * 0.54, v * 0.54, 12));
      solids.push(diagBarH(cx - 0.01, 0.92, cx - 0.08, 1.18, v * 0.58));
      break;
    }
    case '-':
    case '–': {
      adv = ch === '–' ? 0.50 : 0.38;
      solids.push(rectPoly(0.06, 0.56 - h * 0.5, adv - 0.12, h));
      break;
    }
    case '—': {
      adv = 0.72;
      solids.push(rectPoly(0.05, 0.56 - h * 0.48, adv - 0.10, h * 0.96));
      break;
    }
    case '\'':
    case '’': {
      adv = 0.24;
      solids.push(rectPoly(adv / 2 - v * 0.42, 0.02, v * 0.84, 0.26));
      break;
    }
    case '"': {
      adv = 0.42;
      solids.push(rectPoly(0.08, 0.02, v * 0.74, 0.26));
      solids.push(rectPoly(0.24, 0.02, v * 0.74, 0.26));
      break;
    }
    case '/': {
      adv = 0.44;
      solids.push(diagBarH(adv - 0.08 - v * 0.72, -0.02, 0.06, 1.06, v * 0.76));
      break;
    }
    case '(': {
      adv = 0.34;
      solids.push(arcBandPoly(0.36, 0.52, 0.30, 0.58, 0.30 - v * 0.84, 0.58 - h * 0.9, 0.62 * Math.PI, 1.38 * Math.PI, 18));
      break;
    }
    case ')': {
      adv = 0.34;
      solids.push(arcBandPoly(-0.02, 0.52, 0.30, 0.58, 0.30 - v * 0.84, 0.58 - h * 0.9, -0.38 * Math.PI, 0.38 * Math.PI, 18));
      break;
    }
    case '+': {
      adv = 0.56;
      const cx = adv / 2;
      solids.push(rectPoly(0.07, 0.55 - h * 0.5, adv - 0.14, h));
      solids.push(rectPoly(cx - v * 0.46, 0.28, v * 0.92, 0.54));
      break;
    }
    case '~': {
      adv = 0.58;
      solids.push(quadCurveRibbon({ x: 0.05, y: 0.56 }, { x: 0.18, y: 0.38 }, { x: 0.29, y: 0.53 }, h * 0.48, 10));
      solids.push(quadCurveRibbon({ x: 0.29, y: 0.53 }, { x: 0.40, y: 0.68 }, { x: 0.53, y: 0.50 }, h * 0.48, 10));
      break;
    }
    case '≈': {
      adv = 0.60;
      for (const dy of [-0.16, 0.16]) {
        solids.push(quadCurveRibbon({ x: 0.05, y: 0.54 + dy }, { x: 0.19, y: 0.40 + dy }, { x: 0.30, y: 0.52 + dy }, h * 0.38, 10));
        solids.push(quadCurveRibbon({ x: 0.30, y: 0.52 + dy }, { x: 0.41, y: 0.64 + dy }, { x: 0.55, y: 0.50 + dy }, h * 0.38, 10));
      }
      break;
    }
    case '•':
    case '·': {
      adv = 0.34;
      solids.push(ellipsePoly(adv / 2, 0.54, 0.11, 0.11, 14));
      break;
    }
    case '%': {
      adv = 0.80;
      solids.push(ellipsePoly(0.20, 0.22, 0.15, 0.20, 16));
      holes.push(ellipsePoly(0.20, 0.22, 0.07, 0.11, 12));
      solids.push(ellipsePoly(0.60, 0.78, 0.15, 0.20, 16));
      holes.push(ellipsePoly(0.60, 0.78, 0.07, 0.11, 12));
      afterSolids.push(diagBarH(0.58, 0.02, 0.16, 0.98, v * 0.72));
      break;
    }
    case '$': {
      adv = 0.66;
      const cx = adv / 2;
      const rx = adv / 2 - 0.06;
      solids.push(arcBandPoly(cx, 0.30, rx * 0.92, 0.24, rx * 0.92 - v * 0.84, 0.24 - h * 0.95, 0.55 * Math.PI, 1.86 * Math.PI, 18));
      solids.push(arcBandPoly(cx, 0.70, rx, 0.24, rx - v * 0.86, 0.24 - h * 0.95, -0.45 * Math.PI, 0.86 * Math.PI, 18));
      solids.push(quadCurveRibbon({ x: cx - rx * 0.55, y: 0.40 }, { x: cx, y: 0.50 }, { x: cx + rx * 0.58, y: 0.60 }, v * 0.42, 10));
      afterSolids.push(rectPoly(cx - v * 0.38, -0.08, v * 0.76, 1.16));
      break;
    }
    case '€': {
      adv = 0.68;
      const cx = adv / 2 + 0.04;
      const rx = adv / 2 - 0.06;
      solids.push(arcBandPoly(cx, 0.50, rx, 0.50, rx - v * 0.90, 0.50 - h * 1.05, 0.24 * Math.PI, 1.76 * Math.PI, 24));
      afterSolids.push(rectPoly(0.03, 0.36, adv * 0.66, h * 0.85));
      afterSolids.push(rectPoly(0.03, 0.58, adv * 0.58, h * 0.85));
      break;
    }
    case '&': {
      adv = 0.78;
      const cx = 0.35;
      // Top loop curving UPWARD (0.76*PI -> 2.18*PI)
      solids.push(arcBandPoly(cx, 0.24, 0.19, 0.24, 0.19 - v * 0.84, 0.24 - h * 0.94, 0.76 * Math.PI, 2.20 * Math.PI, 20));
      // Smooth bottom bowl
      solids.push(arcBandPoly(0.32, 0.74, 0.25, 0.27, 0.25 - v * 0.86, 0.27 - h * 1.0, 0.08 * Math.PI, 1.36 * Math.PI, 22));
      // Crossing spine from upper loop down to right tail + counter hook
      afterSolids.push(quadCurveRibbon({ x: 0.21, y: 0.34 }, { x: 0.40, y: 0.66 }, { x: 0.65, y: 0.96 }, v * 0.45, 16));
      afterSolids.push(quadCurveRibbon({ x: 0.62, y: 0.52 }, { x: 0.54, y: 0.76 }, { x: 0.44, y: 0.92 }, v * 0.38, 12));
      break;
    }
    case '!': {
      adv = 0.28;
      const cx = adv / 2;
      solids.push(rectPoly(cx - v * 0.48, 0, v * 0.96, 0.68));
      solids.push(ellipsePoly(cx, 0.91, v * 0.54, v * 0.54, 12));
      break;
    }
    case '?': {
      adv = 0.56;
      const cx = adv / 2;
      solids.push(arcBandPoly(cx, 0.24, 0.22, 0.25, 0.22 - v * 0.88, 0.25 - h * 1.0, 1.05 * Math.PI, 2.30 * Math.PI, 18));
      solids.push(rectPoly(cx - v * 0.45, 0.44, v * 0.90, 0.24));
      solids.push(ellipsePoly(cx, 0.91, v * 0.54, v * 0.54, 12));
      break;
    }
    case '°': {
      adv = 0.34;
      solids.push(ellipsePoly(0.17, 0.18, 0.12, 0.13, 14));
      holes.push(ellipsePoly(0.17, 0.18, 0.055, 0.06, 10));
      break;
    }
    default:
      return null;
  }

  const out: GlyphContours = { adv, solids, holes, afterSolids };
  GLYPH_CACHE.set(key, out);
  return out;
}

// ============================================================================
// TEXT METRICS & ANALYTICAL SCANLINE RENDERER WITH OVERFLOW / UNSUPPORTED TRACKING
// ============================================================================
let clippedCount = 0;
let unsupportedCount = 0;

function mergeSpans(spans: Array<[number, number]>): Array<[number, number]> {
  if (spans.length <= 1) return spans;
  spans.sort((a, b) => a[0] - b[0]);
  const res: Array<[number, number]> = [spans[0]];
  for (let i = 1; i < spans.length; i++) {
    const prev = res[res.length - 1];
    const cur = spans[i];
    if (cur[0] <= prev[1]) {
      if (cur[1] > prev[1]) prev[1] = cur[1];
    } else {
      res.push(cur);
    }
  }
  return res;
}

function subtractSpans(base: Array<[number, number]>, cut: Array<[number, number]>): Array<[number, number]> {
  if (base.length === 0 || cut.length === 0) return base;
  const out: Array<[number, number]> = [];
  for (const [bx0, bx1] of base) {
    let segs: Array<[number, number]> = [[bx0, bx1]];
    for (const [cx0, cx1] of cut) {
      const next: Array<[number, number]> = [];
      for (const [sx0, sx1] of segs) {
        if (cx1 <= sx0 || cx0 >= sx1) {
          next.push([sx0, sx1]);
        } else {
          if (cx0 > sx0) next.push([sx0, cx0]);
          if (cx1 < sx1) next.push([cx1, sx1]);
        }
      }
      segs = next;
      if (segs.length === 0) break;
    }
    for (const s of segs) out.push(s);
  }
  return out;
}

function collectRowSpans(polys: readonly Pt[][], sy: number, ox: number, oy: number, sx: number, syScale: number): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  for (const poly of polys) {
    const n = poly.length;
    if (n < 3) continue;
    const xs: number[] = [];
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ay = oy + poly[j].y * syScale;
      const by = oy + poly[i].y * syScale;
      if ((ay <= sy && by > sy) || (by <= sy && ay > sy)) {
        const ax = ox + poly[j].x * sx;
        const bx = ox + poly[i].x * sx;
        xs.push(ax + ((sy - ay) * (bx - ax)) / (by - ay));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      if (xs[k + 1] > xs[k]) spans.push([xs[k], xs[k + 1]]);
    }
  }
  return mergeSpans(spans);
}

function rasterizeGlyph(
  board: PixelBoard,
  glyph: GlyphContours,
  ox: number,
  oy: number,
  capH: number,
  sxFactor: number,
  color: RGB,
  alpha = 1
): void {
  if (glyph.solids.length === 0 && glyph.afterSolids.length === 0) return;
  const sx = capH * sxFactor;
  const syScale = capH;
  const y0 = Math.max(0, Math.floor(oy - 0.12 * capH));
  const y1 = Math.min(board.height - 1, Math.ceil(oy + 1.32 * capH));
  const SUB = 4;

  for (let py = y0; py <= y1; py++) {
    const covMap = new Map<number, number>();
    for (let s = 0; s < SUB; s++) {
      const sy = py + (s + 0.5) / SUB;
      let spans = collectRowSpans(glyph.solids, sy, ox, oy, sx, syScale);
      if (glyph.holes.length > 0 && spans.length > 0) {
        const holeSpans = collectRowSpans(glyph.holes, sy, ox, oy, sx, syScale);
        spans = subtractSpans(spans, holeSpans);
      }
      if (glyph.afterSolids.length > 0) {
        const after = collectRowSpans(glyph.afterSolids, sy, ox, oy, sx, syScale);
        if (after.length > 0) spans = mergeSpans(spans.concat(after));
      }
      for (const [lx, rx] of spans) {
        const ix0 = Math.max(0, Math.floor(lx));
        const ix1 = Math.min(board.width - 1, Math.floor(rx));
        for (let px = ix0; px <= ix1; px++) {
          const cov = Math.min(px + 1, rx) - Math.max(px, lx);
          if (cov > 0) covMap.set(px, (covMap.get(px) ?? 0) + cov / SUB);
        }
      }
    }
    for (const [px, cov] of covMap) {
      board.blendPixel(px, py, color, alpha * cov);
    }
  }
}

interface TextStyle {
  face: FontFace;
  capH: number; // Cap height in px (baseline = y + capH)
  sx?: number;
  tracking?: number; // extra spacing in capH units
  color: RGB;
  alpha?: number;
}

function measureText(text: string, style: Pick<TextStyle, 'face' | 'capH' | 'sx' | 'tracking'>): number {
  const sx = style.sx ?? 1.0;
  const tr = style.tracking ?? 0.035;
  let w = 0;
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    const g = buildGlyph(chars[i], style.face);
    if (!g) {
      w += 0.5 * style.capH * sx;
    } else {
      w += g.adv * style.capH * sx;
    }
    if (i < chars.length - 1) w += tr * style.capH;
  }
  return w;
}

function drawText(
  board: PixelBoard,
  text: string,
  x: number,
  y: number,
  style: TextStyle,
  opts?: { align?: 'left' | 'center' | 'right'; maxW?: number; trackOverflow?: boolean }
): number {
  const sx = style.sx ?? 1.0;
  const tr = style.tracking ?? 0.035;
  const align = opts?.align ?? 'left';
  const totalW = measureText(text, style);
  if (opts?.maxW !== undefined && totalW > opts.maxW + 0.6) {
    if (opts.trackOverflow !== false) {
      clippedCount++;
      console.error(`CLIP_OVERFLOW: "${text}" width=${totalW.toFixed(1)} > maxW=${opts.maxW.toFixed(1)}`);
    }
  }
  let curX = x;
  if (align === 'center') curX = x - totalW / 2;
  else if (align === 'right') curX = x - totalW;

  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const g = buildGlyph(ch, style.face);
    if (!g) {
      unsupportedCount++;
      console.error(`UNSUPPORTED_GLYPH: "${ch}" in "${text}"`);
      curX += 0.5 * style.capH * sx;
    } else {
      rasterizeGlyph(board, g, curX, y, style.capH, sx, style.color, style.alpha ?? 1);
      curX += g.adv * style.capH * sx;
    }
    if (i < chars.length - 1) curX += tr * style.capH;
  }
  return totalW;
}

interface TextRun {
  text: string;
  style: TextStyle;
}

function drawRuns(
  board: PixelBoard,
  runs: readonly TextRun[],
  x: number,
  y: number,
  maxW?: number,
  align: 'left' | 'center' | 'right' = 'left'
): number {
  let total = 0;
  for (const r of runs) total += measureText(r.text, r.style);
  if (maxW !== undefined && total > maxW + 0.6) {
    clippedCount++;
    console.error(`CLIP_RUN_OVERFLOW: "${runs.map((r) => r.text).join('')}" width=${total.toFixed(1)} > maxW=${maxW.toFixed(1)}`);
  }
  let curX = x;
  if (align === 'center') curX = x - total / 2;
  else if (align === 'right') curX = x - total;
  for (const r of runs) {
    const w = drawText(board, r.text, curX, y, r.style, { trackOverflow: false });
    curX += w;
  }
  return total;
}

function wrapText(text: string, style: Pick<TextStyle, 'face' | 'capH' | 'sx' | 'tracking'>, maxW: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const cand = cur ? `${cur} ${w}` : w;
    if (measureText(cand, style) <= maxW || !cur) {
      cur = cand;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

// ============================================================================
// EDITORIAL DATA DECK — 40 VERIFIED SATURDAY 28 NOVEMBER 2026 STORIES
// 16 Illustrated Scenes (1 Hero + 12 Grid + 3 Feature) + 24 Digest Briefs
// Scene Badges: 3 OFFICIAL / 8 CONFIRMED / 3 REPORTED / 2 CLAIM = 16
// Varied Lead-ins: 0x "Why:", 16 unique editorial lead-in tags (max 1x each)
// ============================================================================
const HERO_STORY: SceneStory = {
  id: 'H1',
  pin: 1,
  region: 'E. ASIA',
  beat: 'Politics',
  tier: 'CONFIRMED',
  source: 'Focus Taiwan/CNA • AP',
  timeStamp: '08:00 UTC (polls close)',
  timeIsUtc: true,
  headLines: ['KMT keeps Taipei', 'as Taiwan votes'],
  dek: 'Chiang holds Taipei (53.7%); Prop. 22 nuclear passes (~62%); Taipei says 33 PLA aircraft & 8 ships.',
  leadTag: 'The shift:',
  leadText: 'DPP doubles its 2022 tally & flips Taichung; Prop. 22 ends nuclear-free policy amid AI power demand.',
  artKey: 'taiwan',
  mapLabel: 'Taipei',
  lat: 25.03,
  lon: 121.56,
};

const GRID_STORIES: readonly SceneStory[] = [
  {
    id: 'G1',
    pin: 2,
    region: 'S. ASIA',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    source: 'AP • SCMP',
    timeStamp: '≈05:30 UTC',
    timeIsUtc: true,
    headLines: ['Afghan school', 'blast kills 10'],
    dek: 'Officials say mining depot blew by Asadabad school; 110 hurt.',
    leadTag: 'On the ground:',
    leadText: 'Mostly kids hurt; classrooms fell, officials open probe.',
    artKey: 'kunar',
    mapLabel: 'Kunar',
    lat: 34.87,
    lon: 71.15,
  },
  {
    id: 'G2',
    pin: 3,
    region: 'OCEANIA',
    beat: 'Politics',
    tier: 'CONFIRMED',
    source: 'The Guardian • ABC',
    timeStamp: '09:30 UTC',
    timeIsUtc: true,
    headLines: ['Liberals win', 'Victoria'],
    dek: 'Coalition ends 12-yr Labor rule; Jess Wilson set to lead.',
    leadTag: 'Historic first:',
    leadText: '1st elected woman premier; Ben Carroll loses Niddrie.',
    artKey: 'victoria',
    mapLabel: 'Melbourne',
    lat: -37.81,
    lon: 144.96,
  },
  {
    id: 'G3',
    pin: 4,
    region: 'SE ASIA',
    beat: 'Conflict',
    tier: 'REPORTED',
    source: 'The Guardian',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    headLines: ['Myanmar wedding', 'strike kills ~20'],
    dek: 'Group says airstrike kills ~20 at Moe Bye; 40+ hurt.',
    leadTag: 'Witnesses say:',
    leadText: 'Displaced families & kids hit at southern Shan wedding.',
    artKey: 'myanmar',
    mapLabel: 'Moe Bye',
    lat: 19.90,
    lon: 97.10,
  },
  {
    id: 'G4',
    pin: 5,
    region: 'E. EUR',
    beat: 'Conflict',
    tier: 'CLAIM',
    source: 'CBS News',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    headLines: ['Russia: 1,246', 'drones downed'],
    dek: '123 near Moscow; record claim; strikes also hit Ukraine.',
    leadTag: 'Moscow tally:',
    leadText: 'Kyiv has not confirmed count; reports hits on oil sites.',
    artKey: 'russia',
    mapLabel: 'Moscow',
    lat: 55.76,
    lon: 37.62,
  },
  {
    id: 'G5',
    pin: 6,
    region: 'M. EAST',
    beat: 'Conflict',
    tier: 'CLAIM',
    source: 'Xinhua',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    headLines: ['Saudi says', 'missile downed'],
    dek: 'Riyadh intercept; Xinhua: retaliation hits Sanaa & Mokha.',
    leadTag: 'Regional toll:',
    leadText: 'Houthi media cite 15 hurt in Sanaa & Mokha plant fire.',
    artKey: 'saudi',
    mapLabel: 'Riyadh',
    lat: 24.71,
    lon: 46.68,
  },
  {
    id: 'G6',
    pin: 7,
    region: 'LATAM',
    beat: 'Diplomacy',
    tier: 'OFFICIAL',
    source: 'ITLOS',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    headLines: ['Sea court denies', 'oil halt'],
    dek: '18-3 order rejects Argentina bid to halt Falklands oil.',
    leadTag: 'The ruling:',
    leadText: 'Cites UNCLOS sovereignty limit; Sea Lion drilling proceeds.',
    artKey: 'itlos',
    mapLabel: 'Falklands',
    lat: -51.70,
    lon: -57.85,
  },
  {
    id: 'G7',
    pin: 8,
    region: 'N. AMER',
    beat: 'Disaster',
    tier: 'OFFICIAL',
    source: 'USGS',
    timeStamp: '17:30 UTC',
    timeIsUtc: true,
    headLines: ['M5.0 quake', 'hits L.A.'],
    dek: 'Offshore Manhattan Beach 17:30 UTC; brief LAX checks.',
    leadTag: 'Aftershocks:',
    leadText: 'M4.5 & dozens of tremors followed; ShakeAlert, no tsunami.',
    artKey: 'la',
    mapLabel: 'L.A.',
    lat: 33.88,
    lon: -118.41,
  },
  {
    id: 'G8',
    pin: 9,
    region: 'E. EUR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    source: 'AFP • Arab News',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    headLines: ['Tbilisi rally', 'draws thousands'],
    dek: 'Pro-EU rally marks 2 yrs since accession talks shelved.',
    leadTag: 'The stakes:',
    leadText: '5 opposition parties face ban bid; Zourabichvili backed it.',
    artKey: 'tbilisi',
    mapLabel: 'Tbilisi',
    lat: 41.72,
    lon: 44.79,
  },
  {
    id: 'G9',
    pin: 10,
    region: 'N. AFR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    source: 'Africanews • APS',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    headLines: ['24M vote', 'in Algeria'],
    dek: 'Local polls across 1,541 communes; voting extended to 8pm.',
    leadTag: 'By the numbers:',
    leadText: 'ANIE cites 34.52% local & 32.96% provincial turnout.',
    artKey: 'algeria',
    mapLabel: 'Algiers',
    lat: 36.77,
    lon: 3.06,
  },
  {
    id: 'G10',
    pin: 11,
    region: 'W. EUR',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    source: 'AP • AFP',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    headLines: ['1,200+ migrants', 'reach Crete'],
    dek: '1,200+ reach Crete & Gavdos from Libya; 2 dead.',
    leadTag: 'At sea:',
    leadText: 'Frontex & Greek Coast Guard aided boats; 2 died off Gavdos.',
    artKey: 'crete',
    mapLabel: 'Crete',
    lat: 35.24,
    lon: 24.81,
  },
  {
    id: 'G11',
    pin: 12,
    region: 'LATAM',
    beat: 'Culture',
    tier: 'CONFIRMED',
    source: 'CONMEBOL • FIFA',
    timeStamp: '20:00 UTC',
    timeIsUtc: true,
    headLines: ['Palmeiras lift', 'Libertadores'],
    dek: 'Sosa 52\' winner beats Estudiantes 1-0 in Montevideo; 4th.',
    leadTag: 'Title record:',
    leadText: 'Breaks 25-25 title tie with Argentina; Brazil leads 26-25.',
    artKey: 'copa',
    mapLabel: 'Montevideo',
    lat: -34.90,
    lon: -56.16,
  },
  {
    id: 'G12',
    pin: 13,
    region: 'M. EAST',
    beat: 'Politics',
    tier: 'REPORTED',
    source: 'The Guardian',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    headLines: ['Netanyahu offers', 'unity deal'],
    dek: 'Offers rival Gadi Eisenkot 1st term in rotating unity bid.',
    leadTag: 'The test:',
    leadText: 'Eisenkot sets 24h seriousness check ahead of Dec 6 limit.',
    artKey: 'netanyahu',
    mapLabel: 'Jerusalem',
    lat: 31.77,
    lon: 35.21,
  },
];

const FEATURE_STORIES: readonly SceneStory[] = [
  {
    id: 'F1',
    pin: 14,
    region: 'S.S. AFR',
    beat: 'Culture',
    tier: 'OFFICIAL',
    source: 'The Presidency SA',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    headLines: ['S. Africa holds', 'state funeral'],
    dek: 'Mlambo-Ngcuka funeral in Eastern Cape; Ramaphosa gives eulogy.',
    leadTag: 'Her legacy:',
    leadText: 'Ex-deputy president & ex-UN Women chief honoured in Eastern Cape.',
    artKey: 'safrica',
    mapLabel: 'E. Cape',
    lat: -32.50,
    lon: 27.50,
  },
  {
    id: 'F2',
    pin: 15,
    region: 'N. AMER',
    beat: 'Culture',
    tier: 'CONFIRMED',
    source: 'AP • CBS',
    timeStamp: '13:30 UTC',
    timeIsUtc: true,
    headLines: ['Macy\'s 100th', 'parade'],
    dek: 'First storm delay; NYC 2.5-mile route rolls Saturday.',
    leadTag: 'Centennial scale:',
    leadText: '100th edition: 28 floats & 100 balloons; Gaynor & LL Cool J on route.',
    artKey: 'macys',
    mapLabel: 'New York',
    lat: 40.76,
    lon: -73.98,
  },
  {
    id: 'F3',
    pin: 16,
    region: 'S. ASIA',
    beat: 'Tech',
    tier: 'REPORTED',
    source: 'AP',
    timeStamp: 'SAT 28 NOV',
    timeIsUtc: false,
    headLines: ['Live link', 'from orbit'],
    dek: 'Pakistan PM calls astronaut Zeeshan Ali aboard China\'s Tiangong.',
    leadTag: 'Orbital first:',
    leadText: 'First Pakistani & first foreign astronaut on China\'s station; Islamabad call.',
    artKey: 'tiangong',
  },
];

const DIGEST_STORIES: readonly DigestStory[] = [
  // Column 1 (W1-W8)
  { id: 'W1', region: 'SE ASIA', beat: 'Health', source: 'Kompas • Antara', place: 'Jakarta', text: 'Robot heart centre opens (23 storeys)', stamp: 'Sat', stampIsUtc: false },
  { id: 'W2', region: 'SE ASIA', beat: 'Climate', source: 'Bangkok Post • Nation', place: 'Thailand', text: 'Mining chemical ban curbs arsenic', stamp: 'Sat', stampIsUtc: false },
  { id: 'W3', region: 'S.S. AFR', beat: 'Health', source: 'Somalia MoH', place: 'Somalia', text: '1.4M kids polio drive in 30 districts', stamp: 'Sat', stampIsUtc: false },
  { id: 'W4', region: 'N. AMER', beat: 'Culture', source: 'Concacaf • AP', place: 'Football', text: 'Canada beats Panama 4-0 for WC & LA28', stamp: 'Sat', stampIsUtc: false },
  { id: 'W5', region: 'W. EUR', beat: 'Trade', source: 'Reuters', place: 'EU Trade', text: 'Delays hybrid CO2 rule to 2030', stamp: 'Sat', stampIsUtc: false },
  { id: 'W6', region: 'E. ASIA', beat: 'Tech', source: 'Korea Herald • Chosun', place: 'S. Korea', text: 'Breaks ground on 2.4GW AI hub', stamp: 'Sat', stampIsUtc: false },
  { id: 'W7', region: 'W. EUR', beat: 'Culture', source: 'NBC • Al Jazeera', place: 'England', text: 'Brentford routs Man Utd 4-0 at home', stamp: 'Sat', stampIsUtc: false },
  { id: 'W8', region: 'W. EUR', beat: 'Politics', source: 'AFP', place: 'Paris', text: 'Thousands march against femicide', stamp: 'Sat', stampIsUtc: false },
  // Column 2 (W9-W16)
  { id: 'W9', region: 'GLOBAL', beat: 'Economy', source: 'Eurasia • Opening Bell', place: 'Bitcoin', text: 'Slips under $60K (~$59.5K)', stamp: 'Sat', stampIsUtc: false },
  { id: 'W10', region: 'E. EUR', beat: 'Politics', source: 'Wash. Post • LA Times', place: 'Tirana', text: 'Protests turn violent; 30+ hurt', stamp: 'Sat', stampIsUtc: false },
  { id: 'W11', region: 'E. ASIA', beat: 'Disaster', source: 'USGS', place: 'Kamchatka', text: 'Deep M6.7 quake hits Russia', stamp: '13:15 UTC', stampIsUtc: true },
  { id: 'W12', region: 'M. EAST', beat: 'Economy', source: 'Reuters • Arab News', place: 'Iran', text: 'Rial plunges to record ~2.99M/$1', stamp: 'Sat', stampIsUtc: false },
  { id: 'W13', region: 'M. EAST', beat: 'Culture', source: 'F1.com • Motorsport', place: 'Qatar GP', text: 'Russell takes F1 pole at Lusail', stamp: 'Sat', stampIsUtc: false },
  { id: 'W14', region: 'S. ASIA', beat: 'Health', source: 'WHO', place: 'WHO', text: 'Urges measles action in S. & SE Asia', stamp: 'Sat', stampIsUtc: false },
  { id: 'W15', region: 'SE ASIA', beat: 'Climate', source: 'Malay Mail • The Star', place: 'SE Asia', text: 'KL floods; Thai 14-province alert', stamp: 'Sat', stampIsUtc: false },
  { id: 'W16', region: 'SE ASIA', beat: 'Trade', source: 'VNA • VietnamNet', place: 'Vietnam', text: 'Mekong summits back Smart Dry Port', stamp: 'Sat', stampIsUtc: false },
  // Column 3 (W17-W24)
  { id: 'W17', region: 'S. ASIA', beat: 'Politics', source: 'The Hindu • Indian Exp.', place: 'India', text: 'Gandhi slams BJP delimitation bill', stamp: 'Sat', stampIsUtc: false },
  { id: 'W18', region: 'N. AFR', beat: 'Diplomacy', source: 'Sudan Tribune', place: 'Sudan', text: 'Army chief accuses 4 neighbours', stamp: 'Sat', stampIsUtc: false },
  { id: 'W19', region: 'LATAM', beat: 'Diplomacy', source: 'AP • Al-Monitor', place: 'Costa Rica', text: 'Albanese leaves after 50h bar', stamp: 'Sat', stampIsUtc: false },
  { id: 'W20', region: 'OCEANIA', beat: 'Climate', source: 'AAP • The Guardian', place: 'Flinders', text: 'Fire burns Sat: 16,134 ha', stamp: 'Sat', stampIsUtc: false },
  { id: 'W21', region: 'OCEANIA', beat: 'Culture', source: 'The Guardian • CNA', place: 'Rugby', text: 'All Blacks beat England 26-8', stamp: '16:40 UTC', stampIsUtc: true },
  { id: 'W22', region: 'N. AMER', beat: 'Economy', source: 'Amex • SBA', place: 'US Retail', text: 'Small Business Saturday (88%)', stamp: 'Sat', stampIsUtc: false },
  { id: 'W23', region: 'GLOBAL', beat: 'Culture', source: 'The Guardian', place: 'Chess', text: 'Gukesh vs Sindarov level 2-2', stamp: 'Sat', stampIsUtc: false },
  { id: 'W24', region: 'W. EUR', beat: 'Tech', source: 'UK DWP • The Times', place: 'UK DWP', text: 'Confirms cyberattack Sat; pay ok', stamp: 'Sat', stampIsUtc: false },
];

const ALL_SCENES: readonly SceneStory[] = [HERO_STORY, ...GRID_STORIES, ...FEATURE_STORIES];

function tallyEdition() {
  const regionMap = new Map<string, number>();
  const beatMap = new Map<string, number>();
  const tierCounts: Record<Tier, number> = { OFFICIAL: 0, CONFIRMED: 0, REPORTED: 0, CLAIM: 0 };
  let sourced = 0;

  for (const s of ALL_SCENES) {
    regionMap.set(s.region, (regionMap.get(s.region) ?? 0) + 1);
    beatMap.set(s.beat, (beatMap.get(s.beat) ?? 0) + 1);
    tierCounts[s.tier]++;
    if (s.source.trim().length > 0) sourced++;
  }
  for (const d of DIGEST_STORIES) {
    regionMap.set(d.region, (regionMap.get(d.region) ?? 0) + 1);
    beatMap.set(d.beat, (beatMap.get(d.beat) ?? 0) + 1);
    if (d.source.trim().length > 0) sourced++;
  }
  const stories = ALL_SCENES.length + DIGEST_STORIES.length;
  let maxBeat = 0;
  for (const cnt of beatMap.values()) {
    if (cnt > maxBeat) maxBeat = cnt;
  }
  return {
    stories,
    regions: regionMap.size,
    scenes: ALL_SCENES.length,
    sourced,
    beats: beatMap.size,
    maxBeatPct: (maxBeat / stories) * 100,
    tierCounts,
    regionMap,
    beatMap,
  };
}

// ============================================================================
// ART DRAWING HELPERS — LAYERED HAND-INKED EDITORIAL ILLUSTRATIONS
// (Zero gradients, zero noise, restrained 4-6 color palette per scene, zero stick figures)
// ============================================================================
class ArtFrame {
  readonly board: PixelBoard;
  readonly r: Rect;
  readonly rng: () => number;

  constructor(board: PixelBoard, r: Rect, seed: number) {
    this.board = board;
    this.r = r;
    this.rng = createRng(seed);
  }

  px(u: number): number {
    return this.r.x + u * this.r.w;
  }

  py(v: number): number {
    return this.r.y + v * this.r.h;
  }

  poly(uvs: ReadonlyArray<readonly [number, number]>, fill: RGB, outline?: RGB, jitter = 0.55): void {
    const pts: Pt[] = uvs.map(([u, v]) => ({
      x: this.px(u) + (this.rng() - 0.5) * jitter,
      y: this.py(v) + (this.rng() - 0.5) * jitter,
    }));
    this.board.fillPolygon(pts, fill);
    if (outline) this.board.strokePolyline(pts, 0.9, outline, true, 0.78);
  }

  box(u: number, v: number, uw: number, vh: number, fill: RGB, outline?: RGB): void {
    const x = this.px(u);
    const y = this.py(v);
    const w = uw * this.r.w;
    const h = vh * this.r.h;
    this.board.fillRect(x, y, w, h, fill);
    if (outline) this.board.strokeRect(x, y, w, h, outline, 0.9, 0.78);
  }

  circ(u: number, v: number, radiusPx: number, fill: RGB, outline?: RGB): void {
    const cx = this.px(u);
    const cy = this.py(v);
    this.board.fillCircle(cx, cy, radiusPx, fill);
    if (outline) this.board.strokeEllipse(cx, cy, radiusPx, radiusPx, 0.9, outline, 0.75);
  }

  ell(u: number, v: number, rxPx: number, ryPx: number, fill: RGB, outline?: RGB): void {
    const cx = this.px(u);
    const cy = this.py(v);
    this.board.fillEllipse(cx, cy, rxPx, ryPx, fill);
    if (outline) this.board.strokeEllipse(cx, cy, rxPx, ryPx, 0.9, outline, 0.75);
  }

  line(u0: number, v0: number, u1: number, v1: number, thick: number, color: RGB, alpha = 1): void {
    this.board.drawLine(this.px(u0), this.py(v0), this.px(u1), this.py(v1), thick, color, alpha);
  }

  // Filled human silhouette (varied head, torso, coat/legs, optional arm raise — NEVER stick figure)
  person(u: number, vFoot: number, hPx: number, coat: RGB, head: RGB, pose: 'stand' | 'walk' | 'raise' | 'bow' = 'stand'): void {
    const x = this.px(u);
    const y = this.py(vFoot);
    const w = hPx * 0.34;
    // Soft ground shadow
    this.board.fillEllipse(x, y, w * 0.9, Math.max(1.2, hPx * 0.08), C.ink, 0.25);
    // Legs/coat base
    const torsoTop = y - hPx * 0.72;
    const legSplit = pose === 'walk' ? w * 0.38 : w * 0.16;
    const lean = pose === 'bow' ? w * 0.35 : 0;
    this.board.fillPolygon(
      [
        { x: x - w * 0.55 + lean, y: torsoTop },
        { x: x + w * 0.55 + lean, y: torsoTop },
        { x: x + w * 0.45 + legSplit, y },
        { x: x + w * 0.06, y },
        { x, y: y - hPx * 0.32 },
        { x: x - w * 0.06, y },
        { x: x - w * 0.45 - legSplit, y },
      ],
      coat
    );
    if (pose === 'raise') {
      this.board.drawLine(x + w * 0.42, torsoTop + 2, x + w * 0.95, torsoTop - hPx * 0.26, Math.max(1.6, w * 0.28), coat);
    }
    const headR = Math.max(1.8, hPx * 0.145);
    this.board.fillCircle(x + lean * 1.25, torsoTop - headR * 1.05, headR, head);
  }

  // Multi-lobe billowing smoke or cloud mass
  smokeCloud(u: number, v: number, scalePx: number, dark: RGB, light: RGB): void {
    const offsets: Array<[number, number, number]> = [
      [0, 0, 1.0],
      [-0.75, 0.22, 0.78],
      [0.72, 0.18, 0.82],
      [-0.35, -0.52, 0.86],
      [0.42, -0.58, 0.78],
      [0.05, -0.96, 0.68],
      [0.88, -0.82, 0.56],
    ];
    for (const [dx, dy, s] of offsets) {
      this.board.fillCircle(this.px(u) + dx * scalePx, this.py(v) + dy * scalePx, scalePx * s, dark);
    }
    for (const [dx, dy, s] of offsets.slice(0, 5)) {
      this.board.fillCircle(this.px(u) + (dx - 0.14) * scalePx, this.py(v) + (dy - 0.14) * scalePx, scalePx * s * 0.62, light);
    }
  }
}

function drawSceneArt(board: PixelBoard, r: Rect, key: string, seed: number): void {
  const prevClip = board;
  board.setClip(r);
  const f = new ArtFrame(board, r, seed);
  const ink: RGB = [30, 32, 36];

  switch (key) {
    case 'taiwan': {
      // Cool dawn mountain sky, Yangmingshan ridges, Taipei 101 pagoda tiers, foreground hand + VOTE ballot box, voters, distant PLA jets/ships
      f.box(0, 0, 1, 1, [206, 222, 232]);
      f.box(0, 0, 1, 0.44, [186, 208, 224]);
      // Distant mountains
      f.poly([[0, 0.76], [0.16, 0.50], [0.36, 0.64], [0.58, 0.44], [0.80, 0.58], [1, 0.46], [1, 0.88], [0, 0.88]], [142, 162, 174]);
      f.poly([[0, 0.82], [0.22, 0.62], [0.46, 0.74], [0.72, 0.56], [0.92, 0.68], [1, 0.62], [1, 0.90], [0, 0.90]], [108, 128, 140]);
      // Distant sea horizon on right with tiny PLA ships & jets
      f.box(0.68, 0.72, 0.32, 0.16, [82, 114, 138]);
      for (const [jx, jy] of [[0.73, 0.16], [0.81, 0.11], [0.89, 0.19]]) {
        f.poly([[jx, jy], [jx + 0.032, jy + 0.015], [jx + 0.008, jy + 0.030], [jx + 0.014, jy + 0.015]], [58, 66, 76], undefined, 0);
      }
      for (const sx of [0.76, 0.88]) {
        f.poly([[sx, 0.79], [sx + 0.06, 0.79], [sx + 0.052, 0.82], [sx + 0.008, 0.82]], [52, 62, 72], undefined, 0);
        f.box(sx + 0.022, 0.76, 0.016, 0.03, [52, 62, 72]);
      }
      // Midground Taipei skyline + Iconic Taipei 101 (center-right)
      f.box(0.36, 0.68, 0.06, 0.22, [88, 102, 114]);
      f.box(0.43, 0.64, 0.05, 0.26, [74, 88, 100]);
      f.box(0.62, 0.66, 0.06, 0.24, [82, 96, 108]);
      const tx = 0.545;
      // Taipei 101 base + 8 flared pagoda segments + spire
      f.poly([[tx - 0.034, 0.90], [tx + 0.034, 0.90], [tx + 0.026, 0.64], [tx - 0.026, 0.64]], [56, 86, 108], ink, 0);
      for (let t = 0; t < 7; t++) {
        const yBot = 0.64 - t * 0.066;
        const yTop = yBot - 0.064;
        const wBot = 0.020 - t * 0.0008;
        const wTop = wBot + 0.008;
        f.poly(
          [[tx - wBot, yBot], [tx + wBot, yBot], [tx + wTop, yTop], [tx - wTop, yTop]],
          t % 2 === 0 ? [62, 98, 120] : [74, 112, 134],
          ink,
          0
        );
        // Subtle illuminated window band
        f.box(tx - wBot * 0.75, yTop + 0.022, wBot * 1.5, 0.014, [218, 232, 238]);
      }
      f.line(tx, 0.19, tx, 0.05, 1.8, [46, 68, 86]);
      // Ground plaza
      f.box(0, 0.84, 1, 0.16, [72, 78, 84]);
      // Voters walking toward polling station
      f.person(0.40, 0.86, 20, [48, 62, 78], [186, 146, 118], 'walk');
      f.person(0.45, 0.86, 18, [132, 54, 46], [192, 152, 124], 'stand');
      f.person(0.66, 0.86, 19, [48, 84, 68], [180, 140, 112], 'walk');
      // Foreground steel-blue VOTE ballot box + arm inserting stamped ballot
      f.poly([[0.07, 0.56], [0.35, 0.56], [0.37, 0.64], [0.05, 0.64]], [64, 98, 128], ink, 0);
      f.box(0.05, 0.64, 0.32, 0.24, [38, 66, 94], ink);
      f.box(0.14, 0.59, 0.14, 0.022, [18, 22, 26]); // ballot slot
      // White label on box reading VOTE
      f.box(0.11, 0.70, 0.20, 0.13, [246, 242, 234], ink);
      drawText(board, 'VOTE', f.px(0.21), f.py(0.72), {
        face: 'sans-bold',
        capH: 9.5,
        sx: 1.05,
        color: C.steel,
      }, { align: 'center', trackOverflow: false });
      // Arm & hand dropping ballot paper with red stamp
      f.poly([[0.0, 0.26], [0.16, 0.38], [0.14, 0.48], [0.0, 0.40]], [42, 50, 62], ink, 0);
      f.ell(0.185, 0.45, 11, 7, [224, 182, 148], ink);
      f.poly([[0.175, 0.44], [0.245, 0.40], [0.262, 0.59], [0.185, 0.59]], [252, 249, 240], ink, 0);
      f.circ(0.22, 0.51, 3.4, C.brick);
      board.drawHatch(rect(f.px(0.05), f.py(0.64), 0.08 * r.w, 0.22 * r.h), 5, 0.6, C.ink, 0.16, seed + 2);
      break;
    }

    case 'kunar': {
      // Dusty Afghan ochre sky, Hindu Kush peaks, damaged brick school, billowing multi-lobe smoke, red-cross ambulance
      f.box(0, 0, 1, 1, [232, 214, 184]);
      f.box(0, 0, 1, 0.46, [222, 198, 162]);
      f.poly([[0, 0.66], [0.18, 0.32], [0.36, 0.48], [0.62, 0.24], [0.84, 0.42], [1, 0.30], [1, 0.76], [0, 0.76]], [172, 148, 122]);
      f.box(0, 0.74, 1, 0.26, [186, 164, 134]);
      // Multi-lobe billowing explosion smoke from adjacent depot
      f.smokeCloud(0.58, 0.48, 18, [68, 62, 58], [136, 124, 112]);
      f.smokeCloud(0.72, 0.26, 14, [82, 76, 70], [156, 146, 134]);
      // Primary school building with damaged right wing
      f.box(0.08, 0.46, 0.42, 0.34, [212, 186, 150], ink);
      f.poly([[0.06, 0.46], [0.52, 0.46], [0.46, 0.38], [0.10, 0.38]], [142, 76, 56], ink, 0);
      for (const wx of [0.12, 0.21, 0.30]) {
        f.box(wx, 0.54, 0.06, 0.12, [64, 72, 80], ink);
      }
      // Damaged jagged fracture & rubble on right of school
      f.poly([[0.40, 0.46], [0.50, 0.46], [0.50, 0.80], [0.44, 0.66], [0.38, 0.74]], [96, 82, 68], ink, 0.8);
      f.poly([[0.42, 0.80], [0.56, 0.72], [0.64, 0.82]], [124, 108, 90], ink);
      // White ambulance with crisp red cross in right foreground
      f.box(0.64, 0.68, 0.25, 0.18, [250, 248, 242], ink);
      f.poly([[0.89, 0.72], [0.95, 0.75], [0.95, 0.86], [0.89, 0.86]], [238, 236, 228], ink, 0);
      f.box(0.895, 0.74, 0.04, 0.05, [114, 146, 168]);
      f.box(0.74, 0.72, 0.04, 0.10, C.brick);
      f.box(0.715, 0.75, 0.09, 0.04, C.brick);
      f.circ(0.70, 0.87, 4.2, [42, 42, 44]);
      f.circ(0.90, 0.87, 4.2, [42, 42, 44]);
      break;
    }

    case 'victoria': {
      // Crisp Melbourne sky, Eureka Tower & Arts Centre spire, Yarra water, ballot box with Southern Cross, voters
      f.box(0, 0, 1, 1, [202, 224, 238]);
      f.box(0, 0.68, 1, 0.16, [92, 134, 168]); // Yarra river
      f.box(0, 0.82, 1, 0.18, [162, 158, 148]);
      // Melbourne skyline
      f.box(0.06, 0.36, 0.10, 0.34, [82, 102, 122], ink);
      // Eureka tower with gold crown stripe
      f.box(0.20, 0.14, 0.10, 0.56, [54, 76, 98], ink);
      f.box(0.20, 0.14, 0.10, 0.08, [212, 174, 62]);
      // Arts Centre Melbourne iconic lattice spire
      f.poly([[0.36, 0.70], [0.46, 0.70], [0.42, 0.44], [0.40, 0.44]], [228, 226, 218], ink, 0);
      f.line(0.41, 0.44, 0.41, 0.12, 1.5, [242, 240, 234]);
      f.box(0.50, 0.42, 0.11, 0.28, [96, 114, 130], ink);
      // Ballot box + Southern Cross flag panel right
      f.box(0.66, 0.48, 0.24, 0.36, [34, 62, 102], ink);
      f.box(0.71, 0.46, 0.14, 0.03, [20, 22, 26]);
      // Slip going into slot
      f.poly([[0.74, 0.30], [0.83, 0.30], [0.81, 0.48], [0.73, 0.48]], [252, 248, 238], ink, 0);
      // Southern Cross 5 white stars on ballot box
      for (const [sx, sy] of [[0.78, 0.58], [0.74, 0.67], [0.82, 0.66], [0.78, 0.76], [0.80, 0.71]]) {
        f.circ(sx, sy, 1.8, [252, 250, 244]);
      }
      // Voters
      f.person(0.54, 0.88, 22, [40, 74, 112], [218, 180, 152], 'walk');
      f.person(0.62, 0.88, 20, [146, 52, 46], [212, 176, 148], 'stand');
      break;
    }

    case 'myanmar': {
      // Shan hills dusk, wooden wedding pavilion, colorful bunting flags, glowing warm candles, distant single jet high up (NO explosion!)
      f.box(0, 0, 1, 1, [224, 198, 168]);
      f.box(0, 0, 1, 0.44, [196, 168, 152]);
      f.poly([[0, 0.66], [0.28, 0.48], [0.64, 0.56], [1, 0.44], [1, 0.86], [0, 0.86]], [102, 118, 92]);
      f.box(0, 0.80, 1, 0.20, [86, 94, 72]);
      // Distant dark jet high upper right
      f.poly([[0.76, 0.14], [0.87, 0.19], [0.79, 0.22], [0.81, 0.18]], [46, 50, 56], undefined, 0);
      // Wooden wedding pavilion
      f.poly([[0.12, 0.44], [0.50, 0.22], [0.88, 0.44]], [136, 68, 46], ink, 0.4);
      f.box(0.18, 0.44, 0.64, 0.40, [238, 224, 198], ink);
      for (const px of [0.18, 0.38, 0.60, 0.79]) {
        f.box(px, 0.44, 0.032, 0.40, [118, 72, 44], ink);
      }
      // Festive colorful triangular wedding bunting along pavilion eaves
      const buntColors: RGB[] = [[186, 52, 44], [226, 178, 54], [52, 128, 108], [216, 122, 62]];
      for (let i = 0; i < 10; i++) {
        const bx = 0.20 + i * 0.06;
        f.poly([[bx, 0.45], [bx + 0.052, 0.45], [bx + 0.026, 0.56]], buntColors[i % buntColors.length], undefined, 0);
      }
      // Glowing memorial / ceremony candles in foreground
      for (const cx of [0.28, 0.42, 0.56, 0.70]) {
        f.box(cx, 0.72, 0.024, 0.14, [248, 242, 228], ink);
        f.ell(cx + 0.012, 0.68, 2.8, 4.5, [242, 178, 46]);
        f.circ(cx + 0.012, 0.69, 1.5, [254, 240, 178]);
      }
      break;
    }

    case 'russia': {
      // Deep midnight navy sky, sweeping emerald radar rings, colorful St. Basil's onion domes left, delta drones & tracers right
      f.box(0, 0, 1, 1, [18, 30, 52]);
      // Green radar sweep arcs centered right
      board.strokeEllipse(f.px(0.76), f.py(0.54), 56, 56, 1.0, [52, 174, 114], 0.55);
      board.strokeEllipse(f.px(0.76), f.py(0.54), 36, 36, 1.0, [52, 174, 114], 0.65);
      board.strokeEllipse(f.px(0.76), f.py(0.54), 18, 18, 1.0, [52, 174, 114], 0.75);
      f.line(0.76, 0.54, 0.54, 0.14, 1.2, [82, 212, 142], 0.7);
      // Angular delta-wing drone silhouettes
      for (const [dx, dy] of [[0.58, 0.24], [0.76, 0.18], [0.88, 0.34]]) {
        f.poly([[dx, dy], [dx + 0.065, dy + 0.04], [dx + 0.015, dy + 0.095], [dx + 0.022, dy + 0.045]], [214, 224, 234], undefined, 0);
      }
      f.line(0.46, 0.86, 0.62, 0.28, 1.0, [242, 198, 86], 0.8);
      f.line(0.68, 0.86, 0.80, 0.22, 1.0, [242, 198, 86], 0.7);
      // St. Basil's Cathedral towers & colorful onion domes (left-center)
      f.box(0.05, 0.64, 0.44, 0.36, [148, 56, 48], ink);
      const domes: Array<[number, number, number, RGB]> = [
        [0.12, 0.46, 9, [58, 146, 118]],
        [0.24, 0.30, 12, [218, 172, 54]],
        [0.36, 0.44, 10, [196, 62, 48]],
        [0.44, 0.54, 8, [68, 124, 176]],
      ];
      for (const [du, dv, dr, col] of domes) {
        f.box(du - 0.032, dv + 0.12, 0.064, 0.86 - dv, [214, 204, 186], ink);
        f.circ(du, dv, dr, col, ink);
        f.poly([[du - 0.022, dv - 0.06], [du, dv - 0.22], [du + 0.022, dv - 0.06]], col);
      }
      break;
    }

    case 'saudi': {
      // Warm apricot Arabian sunset, golden dunes, Riyadh Kingdom Centre parabolic tower + Al Faisaliah, missile intercept burst (100% distinct from Russia!)
      f.box(0, 0, 1, 1, [242, 204, 158]);
      f.box(0, 0, 1, 0.48, [234, 182, 134]);
      // Rolling golden desert dunes
      f.poly([[0, 0.76], [0.22, 0.62], [0.54, 0.74], [0.80, 0.66], [1, 0.72], [1, 1], [0, 1]], [214, 168, 104]);
      f.poly([[0, 0.86], [0.34, 0.74], [0.72, 0.84], [1, 0.78], [1, 1], [0, 1]], [188, 138, 78]);
      // Riyadh skyline right: Kingdom Centre parabolic arch tower + Al Faisaliah spire
      f.box(0.64, 0.46, 0.07, 0.34, [132, 116, 108], ink);
      // Kingdom Centre
      f.box(0.74, 0.22, 0.12, 0.58, [96, 104, 118], ink);
      f.ell(0.80, 0.34, 6.5, 11, [238, 192, 144]); // signature parabolic void
      f.box(0.74, 0.22, 0.12, 0.05, [86, 94, 108]); // skybridge top
      // Al Faisaliah pyramid spire
      f.poly([[0.89, 0.80], [0.97, 0.80], [0.93, 0.30]], [116, 112, 116], ink, 0);
      f.circ(0.93, 0.44, 3.0, [242, 214, 128]);
      // Incoming missile arc from lower left + high intercept burst
      const arcPts: Pt[] = [];
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        arcPts.push({ x: f.px(0.06 + t * 0.38), y: f.py(0.70 - Math.sin(t * Math.PI * 0.65) * 0.48) });
      }
      board.strokePolyline(arcPts, 2.0, C.brick);
      f.line(0.76, 0.64, 0.44, 0.25, 1.6, [252, 248, 238]);
      // Crisp intercept starburst
      f.circ(0.44, 0.25, 8, [238, 124, 48]);
      f.circ(0.44, 0.25, 4.2, [254, 242, 186]);
      break;
    }

    case 'itlos': {
      // Maritime courthouse portico left, wooden judge gavel striking block center foreground, ocean waves & Sea Lion oil rig right (NO scales!)
      f.box(0, 0, 1, 1, [196, 214, 224]);
      // Ocean waves across lower half
      f.box(0, 0.64, 1, 0.36, [44, 90, 124]);
      for (let i = 0; i < 6; i++) {
        f.line(0.05 + i * 0.16, 0.78 + (i % 2) * 0.06, 0.17 + i * 0.16, 0.78 + (i % 2) * 0.06, 1.5, [182, 214, 232]);
      }
      // Neoclassical courthouse portico left
      f.poly([[0.04, 0.30], [0.22, 0.14], [0.40, 0.30]], [236, 230, 216], ink, 0);
      f.box(0.06, 0.30, 0.32, 0.36, [224, 218, 204], ink);
      for (const cx of [0.09, 0.17, 0.25, 0.33]) {
        f.box(cx, 0.30, 0.032, 0.34, [246, 242, 232], ink);
      }
      // Distant Sea Lion offshore oil platform right
      f.box(0.74, 0.48, 0.18, 0.06, [66, 74, 82], ink);
      f.line(0.77, 0.54, 0.77, 0.66, 2.2, [58, 66, 74]);
      f.line(0.89, 0.54, 0.89, 0.66, 2.2, [58, 66, 74]);
      f.poly([[0.80, 0.48], [0.86, 0.48], [0.83, 0.24]], [96, 62, 54], ink, 0);
      f.circ(0.92, 0.36, 3.0, [238, 142, 42]); // rig flare
      // Bold mahogany judge's gavel + soundblock center foreground
      f.box(0.40, 0.78, 0.22, 0.10, [118, 66, 36], ink);
      f.line(0.48, 0.52, 0.72, 0.76, 4.2, [132, 74, 38]);
      f.poly([[0.40, 0.48], [0.52, 0.32], [0.60, 0.40], [0.48, 0.56]], [104, 52, 26], ink, 0);
      break;
    }

    case 'la': {
      // Golden California sky, curved palm trees left, Manhattan Beach pier & surf, bold red seismograph spike
      f.box(0, 0, 1, 1, [246, 222, 184]);
      f.box(0, 0.60, 1, 0.40, [68, 120, 152]);
      f.poly([[0, 0.78], [0.42, 0.78], [0.34, 1], [0, 1]], [224, 198, 152]); // sandy beach left
      // Wooden Manhattan Beach pier extending right + roundhouse
      f.box(0.32, 0.62, 0.62, 0.05, [116, 86, 62], ink);
      for (const px of [0.40, 0.52, 0.64, 0.76, 0.88]) {
        f.line(px, 0.67, px, 0.82, 2.0, [88, 66, 48]);
      }
      f.poly([[0.82, 0.52], [0.92, 0.52], [0.90, 0.44], [0.84, 0.44]], [176, 74, 58], ink, 0);
      f.box(0.83, 0.52, 0.08, 0.10, [242, 236, 224], ink);
      // Curved California palm trees left
      for (const [bx, tx, ty] of [[0.10, 0.14, 0.26], [0.22, 0.27, 0.34]]) {
        f.line(bx, 0.84, tx, ty, 3.2, [82, 62, 46]);
        for (const [fx, fy] of [[-0.08, -0.05], [-0.07, 0.07], [0.08, -0.06], [0.09, 0.05], [0, -0.10]]) {
          f.line(tx, ty, tx + fx, ty + fy, 2.2, [54, 102, 62]);
        }
      }
      // Crisp white seismograph strip with bold brick-red M5.0 spike
      f.box(0.38, 0.16, 0.56, 0.26, [252, 249, 242], ink);
      const seis: Pt[] = [
        { x: f.px(0.40), y: f.py(0.29) },
        { x: f.px(0.50), y: f.py(0.29) },
        { x: f.px(0.54), y: f.py(0.25) },
        { x: f.px(0.58), y: f.py(0.34) },
        { x: f.px(0.62), y: f.py(0.18) },
        { x: f.px(0.66), y: f.py(0.40) },
        { x: f.px(0.70), y: f.py(0.21) },
        { x: f.px(0.75), y: f.py(0.35) },
        { x: f.px(0.80), y: f.py(0.27) },
        { x: f.px(0.92), y: f.py(0.29) },
      ];
      board.strokePolyline(seis, 2.0, C.brick);
      break;
    }

    case 'tbilisi': {
      // Twilight Freedom Square, COMPLETE 5-CROSS GEORGIAN FLAG (large & crystal-clear!), EU flag, varied crowd silhouettes
      f.box(0, 0, 1, 1, [66, 82, 116]);
      f.box(0, 0.56, 1, 0.44, [48, 56, 76]);
      // Freedom Square neoclassical facade & column silhouette
      f.box(0.04, 0.42, 0.34, 0.34, [156, 146, 134], ink);
      f.box(0.64, 0.44, 0.32, 0.32, [148, 138, 126], ink);
      f.box(0.48, 0.28, 0.036, 0.44, [212, 198, 168], ink);
      f.circ(0.498, 0.24, 3.2, [224, 184, 68]); // golden St. George statue
      // LARGE COMPLETE 5-CROSS GEORGIAN FLAG (left-center, clearly visible!)
      const gx = f.px(0.13);
      const gy = f.py(0.10);
      const gw = 58;
      const gh = 36;
      board.fillRect(gx, gy, gw, gh, [252, 250, 246]);
      board.strokeRect(gx, gy, gw, gh, ink, 0.9);
      // 1 big central red cross
      const cx = gx + gw / 2;
      const cy = gy + gh / 2;
      board.fillRect(cx - 4, gy, 8, gh, [196, 36, 36]);
      board.fillRect(gx, cy - 4, gw, 8, [196, 36, 36]);
      // 4 distinct red Bolnisi crosses in each of the 4 quadrants!
      const quads: Array<[number, number]> = [
        [gx + gw * 0.22, gy + gh * 0.22],
        [gx + gw * 0.78, gy + gh * 0.22],
        [gx + gw * 0.22, gy + gh * 0.78],
        [gx + gw * 0.78, gy + gh * 0.78],
      ];
      for (const [qx, qy] of quads) {
        board.fillRect(qx - 1.5, qy - 4.5, 3.0, 9.0, [196, 36, 36]);
        board.fillRect(qx - 4.5, qy - 1.5, 9.0, 3.0, [196, 36, 36]);
      }
      f.line(0.13, 0.10, 0.13, 0.78, 1.8, [228, 224, 214]);
      // Deep-blue EU flag with ring of gold stars on right
      const ex = f.px(0.56);
      const ey = f.py(0.12);
      const ew = 48;
      const eh = 31;
      board.fillRect(ex, ey, ew, eh, [26, 62, 138]);
      board.strokeRect(ex, ey, ew, eh, ink, 0.9);
      for (let s = 0; s < 12; s++) {
        const a = (s / 12) * Math.PI * 2;
        board.fillCircle(ex + ew / 2 + Math.cos(a) * 9.5, ey + eh / 2 + Math.sin(a) * 9.5, 1.3, [242, 202, 54]);
      }
      f.line(0.56, 0.12, 0.56, 0.78, 1.8, [228, 224, 214]);
      // Varied rally crowd silhouettes (distinct heights, coats, poses)
      const crowd: Array<[number, number, RGB, 'stand' | 'raise' | 'walk']> = [
        [0.10, 22, [44, 52, 68], 'raise'],
        [0.22, 25, [142, 48, 46], 'stand'],
        [0.34, 20, [52, 74, 108], 'raise'],
        [0.45, 24, [38, 46, 56], 'walk'],
        [0.58, 21, [168, 114, 54], 'raise'],
        [0.70, 25, [46, 78, 66], 'stand'],
        [0.82, 22, [82, 54, 72], 'raise'],
        [0.92, 20, [48, 58, 74], 'stand'],
      ];
      for (const [cu, ch, col, pose] of crowd) {
        f.person(cu, 0.96, ch, col, [214, 178, 152], pose);
      }
      break;
    }

    case 'algeria': {
      // Bright Mediterranean sky, whitewashed Algiers Casbah terraces/arches/minaret, crescent ballot box & voters
      f.box(0, 0, 1, 1, [186, 218, 236]);
      f.box(0, 0.78, 1, 0.22, [202, 188, 162]);
      // Whitewashed stepped Casbah buildings & mosque dome/minaret
      f.box(0.05, 0.36, 0.22, 0.44, [248, 244, 234], ink);
      f.box(0.24, 0.26, 0.20, 0.54, [240, 234, 220], ink);
      f.box(0.42, 0.42, 0.18, 0.38, [246, 242, 232], ink);
      // Mosque dome & tall minaret
      f.circ(0.34, 0.26, 10, [248, 244, 234], ink);
      f.box(0.48, 0.12, 0.06, 0.32, [244, 238, 224], ink);
      f.poly([[0.48, 0.12], [0.54, 0.12], [0.51, 0.04]], [44, 112, 72]);
      // Terracotta doors/arches
      for (const ax of [0.11, 0.30, 0.48]) {
        f.box(ax, 0.56, 0.06, 0.18, [76, 106, 128]);
      }
      // Foreground Algerian green-white ballot box with red crescent
      f.box(0.64, 0.46, 0.26, 0.38, [248, 246, 240], ink);
      f.box(0.64, 0.46, 0.13, 0.38, [34, 114, 68], ink);
      f.circ(0.77, 0.65, 6.2, [196, 42, 38]);
      f.circ(0.79, 0.65, 4.8, [248, 246, 240]);
      f.box(0.70, 0.44, 0.14, 0.03, [22, 24, 26]);
      f.poly([[0.73, 0.28], [0.82, 0.28], [0.80, 0.46], [0.72, 0.46]], [252, 248, 238], ink, 0);
      f.person(0.56, 0.90, 23, [56, 86, 112], [186, 146, 114], 'walk');
      break;
    }

    case 'crete': {
      // Aegean blue sky, Cretan limestone cliffs left, deep Mediterranean sea, raft, Coast Guard rescue bow w/ red stripe, bright orange lifebuoy foreground
      f.box(0, 0, 1, 1, [194, 220, 236]);
      // Cretan limestone cliffs left
      f.poly([[0, 0.32], [0.18, 0.38], [0.28, 0.58], [0.32, 0.68], [0, 0.68]], [198, 178, 146], ink, 0.7);
      // Deep Mediterranean sea
      f.box(0, 0.56, 1, 0.44, [38, 96, 134]);
      for (let i = 0; i < 6; i++) {
        f.line(0.04 + i * 0.16, 0.68 + (i % 2) * 0.08, 0.14 + i * 0.16, 0.68 + (i % 2) * 0.08, 1.4, [152, 198, 222]);
      }
      // Dark inflatable raft center-left with seated silhouettes
      f.ell(0.46, 0.66, 20, 6.5, [48, 52, 58], ink);
      for (const rx of [0.40, 0.45, 0.50]) {
        f.circ(rx, 0.57, 2.8, [64, 52, 46]);
      }
      // Greek Coast Guard / Frontex white rescue ship bow right with crisp red diagonal hull stripe
      f.poly([[0.68, 0.52], [0.98, 0.46], [0.98, 0.72], [0.74, 0.72]], [248, 246, 240], ink, 0);
      f.box(0.82, 0.36, 0.14, 0.14, [238, 236, 228], ink);
      f.line(0.76, 0.52, 0.84, 0.70, 3.8, [196, 44, 36]);
      // Bright rescue-orange lifebuoy in foreground water
      f.circ(0.24, 0.80, 11.5, [232, 92, 34], ink);
      f.circ(0.24, 0.80, 5.2, [38, 96, 134], ink);
      f.box(0.225, 0.66, 0.03, 0.07, [252, 249, 240]);
      f.box(0.225, 0.88, 0.03, 0.07, [252, 249, 240]);
      break;
    }

    case 'copa': {
      // Floodlit Estadio Centenario night sky, emerald pitch, gleaming gold Libertadores trophy, green/gold confetti
      f.box(0, 0, 1, 1, [26, 44, 66]);
      // Stadium light towers
      for (const lx of [0.14, 0.86]) {
        f.line(lx, 0.64, lx, 0.16, 2.2, [168, 178, 188]);
        f.box(lx - 0.05, 0.12, 0.10, 0.08, [252, 244, 198], ink);
      }
      // Stadium curved bowl & bright emerald pitch
      f.poly([[0, 0.58], [1, 0.58], [1, 0.76], [0, 0.76]], [64, 78, 94]);
      f.box(0, 0.74, 1, 0.26, [38, 122, 68]);
      f.line(0.06, 0.86, 0.94, 0.86, 1.2, [236, 242, 234], 0.75);
      // Gleaming gold Copa Libertadores trophy centered
      f.box(0.41, 0.78, 0.18, 0.16, [118, 72, 36], ink); // wooden pedestal
      f.box(0.45, 0.62, 0.10, 0.16, [218, 174, 54], ink); // stem
      f.circ(0.50, 0.42, 13, [234, 192, 62], ink); // silver-gold globe cup
      f.circ(0.50, 0.42, 9, [246, 224, 132]);
      f.circ(0.50, 0.22, 4.5, [234, 192, 62], ink); // top figure
      // Confetti ribbons
      const conf: Array<[number, number, RGB]> = [
        [0.24, 0.24, [52, 168, 86]], [0.32, 0.36, [242, 204, 64]], [0.66, 0.26, [52, 168, 86]],
        [0.74, 0.40, [248, 246, 240]], [0.28, 0.52, [242, 204, 64]], [0.70, 0.54, [52, 168, 86]],
      ];
      for (const [cx, cy, col] of conf) {
        f.box(cx, cy, 0.032, 0.06, col);
      }
      break;
    }

    case 'netanyahu': {
      // Warm Jerusalem limestone Knesset colonnade + two distinct suited leaders with crisp white collars & ties shaking hands foreground
      f.box(0, 0, 1, 1, [224, 212, 192]);
      f.box(0, 0, 1, 0.46, [194, 210, 224]);
      // Knesset limestone facade with pillars
      f.box(0.10, 0.24, 0.80, 0.46, [238, 226, 202], ink);
      f.box(0.08, 0.20, 0.84, 0.06, [224, 210, 184], ink);
      for (let i = 0; i < 8; i++) {
        f.box(0.14 + i * 0.098, 0.26, 0.036, 0.42, [202, 188, 162]);
      }
      // Subtle blue-white banner left of Knesset
      f.box(0.16, 0.10, 0.12, 0.10, [252, 250, 246], ink);
      f.box(0.16, 0.115, 0.12, 0.02, [34, 86, 158]);
      f.box(0.16, 0.165, 0.12, 0.02, [34, 86, 158]);
      f.box(0, 0.70, 1, 0.30, [168, 158, 142]);
      // Leader 1 (left, navy suit, white shirt, red tie)
      f.poly([[0.20, 0.98], [0.24, 0.60], [0.38, 0.60], [0.42, 0.98]], [34, 52, 82], ink, 0);
      f.poly([[0.29, 0.60], [0.33, 0.60], [0.31, 0.76]], [250, 248, 242]);
      f.line(0.31, 0.62, 0.31, 0.78, 2.2, C.brick);
      f.circ(0.31, 0.48, 8.5, [226, 190, 162], ink);
      f.ell(0.31, 0.40, 8.2, 3.6, [186, 186, 190]); // silver hair
      // Leader 2 (right, charcoal suit, white shirt, steel-blue tie)
      f.poly([[0.58, 0.98], [0.62, 0.60], [0.76, 0.60], [0.80, 0.98]], [56, 60, 68], ink, 0);
      f.poly([[0.67, 0.60], [0.71, 0.60], [0.69, 0.76]], [250, 248, 242]);
      f.line(0.69, 0.62, 0.69, 0.78, 2.2, C.steel);
      f.circ(0.69, 0.48, 8.5, [222, 186, 158], ink);
      f.ell(0.69, 0.40, 7.6, 3.2, [142, 138, 134]);
      // Clasp handshake in center
      f.line(0.37, 0.72, 0.49, 0.78, 5.2, [34, 52, 82]);
      f.line(0.63, 0.72, 0.51, 0.78, 5.2, [56, 60, 68]);
      f.ell(0.50, 0.78, 6.2, 4.2, [224, 188, 160], ink);
      break;
    }

    case 'safrica': {
      // Dawn sky over rolling sage-green Eastern Cape hills, 6-color South African flag at HALF-MAST, wreath & bowed mourners
      f.box(0, 0, 1, 1, [238, 214, 186]);
      f.box(0, 0, 1, 0.46, [218, 196, 178]);
      // Rolling Eastern Cape hills
      f.poly([[0, 0.68], [0.26, 0.48], [0.58, 0.60], [0.84, 0.44], [1, 0.54], [1, 1], [0, 1]], [106, 132, 92]);
      f.poly([[0, 0.80], [0.38, 0.66], [0.76, 0.76], [1, 0.68], [1, 1], [0, 1]], [76, 102, 68]);
      // Tall flagpole + 6-color SA flag clearly at HALF-MAST
      f.line(0.24, 0.08, 0.24, 0.90, 2.2, [68, 66, 62]);
      f.circ(0.24, 0.08, 2.5, [218, 178, 58]);
      const fx = f.px(0.245);
      const fy = f.py(0.34); // half-mast!
      const fw = 52;
      const fh = 32;
      board.fillRect(fx, fy, fw, fh * 0.44, [196, 42, 36]); // red top
      board.fillRect(fx, fy + fh * 0.56, fw, fh * 0.44, [28, 62, 132]); // blue bottom
      board.fillRect(fx, fy + fh * 0.36, fw, fh * 0.28, [252, 250, 246]); // white fimbriation
      // Green Y-pall
      board.fillPolygon(
        [
          { x: fx, y: fy },
          { x: fx + fw * 0.14, y: fy },
          { x: fx + fw * 0.46, y: fy + fh * 0.40 },
          { x: fx + fw, y: fy + fh * 0.40 },
          { x: fx + fw, y: fy + fh * 0.60 },
          { x: fx + fw * 0.46, y: fy + fh * 0.60 },
          { x: fx + fw * 0.14, y: fy + fh },
          { x: fx, y: fy + fh },
        ],
        [32, 122, 72]
      );
      // Gold triangle + black hoist triangle
      board.fillPolygon([{ x: fx, y: fy + fh * 0.14 }, { x: fx + fw * 0.34, y: fy + fh * 0.50 }, { x: fx, y: fy + fh * 0.86 }], [236, 184, 42]);
      board.fillPolygon([{ x: fx, y: fy + fh * 0.24 }, { x: fx + fw * 0.24, y: fy + fh * 0.50 }, { x: fx, y: fy + fh * 0.76 }], [24, 24, 26]);
      board.strokeRect(fx, fy, fw, fh, ink, 0.8);
      // Memorial wreath + bowed mourners right
      f.circ(0.56, 0.78, 10, [48, 104, 62], ink);
      f.circ(0.56, 0.78, 5, [76, 102, 68]);
      for (const [wx, wy] of [[0.54, 0.70], [0.58, 0.72], [0.56, 0.86]]) {
        f.circ(wx, wy, 2.2, [242, 232, 198]);
      }
      f.person(0.68, 0.92, 25, [32, 34, 38], [112, 78, 58], 'bow');
      f.person(0.77, 0.92, 23, [44, 46, 52], [118, 84, 62], 'bow');
      f.person(0.86, 0.92, 24, [30, 32, 36], [108, 74, 54], 'stand');
      break;
    }

    case 'macys': {
      // Bright NYC sky, Art Deco Manhattan towers (Chrysler & Empire State), 3 giant parade balloons ('100', teal, gold) & confetti (ZERO ground crowd!)
      f.box(0, 0, 1, 1, [164, 206, 234]);
      f.box(0, 0, 1, 0.50, [138, 188, 224]);
      // Art Deco Manhattan skyline
      f.box(0.04, 0.44, 0.12, 0.56, [118, 130, 146], ink);
      // Empire State left-mid
      f.box(0.18, 0.34, 0.11, 0.66, [98, 112, 130], ink);
      f.box(0.205, 0.22, 0.06, 0.14, [112, 126, 142], ink);
      f.line(0.235, 0.22, 0.235, 0.08, 1.8, [92, 104, 120]);
      // Chrysler terraced crown right
      f.box(0.76, 0.36, 0.12, 0.64, [104, 118, 136], ink);
      f.poly([[0.77, 0.36], [0.87, 0.36], [0.82, 0.12]], [212, 220, 228], ink, 0);
      f.box(0.90, 0.52, 0.08, 0.48, [122, 134, 148], ink);
      // Tether lines descending cleanly
      f.line(0.38, 0.58, 0.34, 0.98, 0.9, [62, 68, 78], 0.7);
      f.line(0.52, 0.54, 0.52, 0.98, 0.9, [62, 68, 78], 0.7);
      f.line(0.67, 0.62, 0.69, 0.98, 0.9, [62, 68, 78], 0.7);
      // 3 Giant floating balloons
      f.ell(0.36, 0.48, 24, 15, [48, 136, 144], ink); // starry teal balloon
      f.circ(0.36, 0.48, 3.2, [242, 206, 72]);
      f.ell(0.68, 0.52, 22, 14, [226, 178, 56], ink); // warm gold balloon
      f.ell(0.52, 0.38, 32, 20, C.brick, ink); // giant brick-red 100 balloon
      drawText(board, '100', f.px(0.52), f.py(0.27), {
        face: 'sans-bold',
        capH: 13.5,
        sx: 1.02,
        color: C.creamText,
      }, { align: 'center', trackOverflow: false });
      // Floating festive confetti
      const bits: Array<[number, number, RGB]> = [
        [0.14, 0.24, [242, 198, 56]], [0.30, 0.18, [226, 78, 58]], [0.68, 0.20, [52, 154, 128]],
        [0.74, 0.28, [248, 244, 232]], [0.44, 0.78, [242, 198, 56]], [0.60, 0.74, [226, 78, 58]],
      ];
      for (const [cx, cy, col] of bits) f.box(cx, cy, 0.022, 0.055, col);
      break;
    }

    case 'tiangong': {
      // Deep obsidian starfield, curved luminous blue Earth limb below, white & gold Tiangong station, tethered astronaut, teal radio arc
      f.box(0, 0, 1, 1, [14, 20, 34]);
      // Deterministic crisp starfield
      for (let i = 0; i < 28; i++) {
        const su = f.rng();
        const sv = f.rng() * 0.66;
        f.circ(su, sv, i % 5 === 0 ? 1.3 : 0.85, [238, 242, 248]);
      }
      // Curved bright blue Earth limb across bottom
      f.ell(0.50, 1.92, r.w * 0.82, r.h * 1.24, [52, 128, 192]);
      board.strokeEllipse(f.px(0.50), f.py(1.92), r.w * 0.82, r.h * 1.24, 3.0, [138, 204, 242], 0.85);
      // Soft white cloud wisps on Earth limb
      f.ell(0.32, 0.88, 26, 5, [232, 242, 248]);
      f.ell(0.68, 0.90, 22, 4.5, [232, 242, 248]);
      // Radio link waves beaming from Tiangong toward Earth
      for (const rad of [14, 24, 34]) {
        board.strokeEllipse(f.px(0.52), f.py(0.48), rad, rad * 0.7, 1.1, [88, 214, 186], 0.65);
      }
      // Tiangong T-shaped core modules + golden solar wing arrays
      // Solar wings
      f.box(0.18, 0.22, 0.18, 0.14, [212, 166, 56], ink);
      f.box(0.18, 0.44, 0.18, 0.14, [212, 166, 56], ink);
      f.box(0.66, 0.22, 0.18, 0.14, [212, 166, 56], ink);
      f.box(0.66, 0.44, 0.18, 0.14, [212, 166, 56], ink);
      // Central cylindrical white modules
      f.box(0.34, 0.34, 0.34, 0.12, [242, 244, 248], ink);
      f.box(0.46, 0.20, 0.10, 0.36, [230, 234, 240], ink);
      f.circ(0.51, 0.39, 3.2, [58, 118, 166]);
      // White-suited astronaut tethered nearby
      f.line(0.60, 0.42, 0.78, 0.66, 0.9, [202, 212, 224], 0.7);
      f.circ(0.80, 0.62, 3.5, [248, 248, 250], ink);
      f.circ(0.805, 0.62, 1.8, [224, 174, 52]); // gold visor
      f.box(0.785, 0.67, 0.032, 0.11, [242, 244, 248], ink);
      break;
    }
  }

  // Subtle editorial print border around illustration
  board.strokeRect(r.x, r.y, r.w, r.h, C.ruleMid, 0.8);
  prevClip.setClip(null);
}

// ============================================================================
// EQUIRECTANGULAR WORLD MAP — SHARED projectLatLon(lat, lon) FOR COASTLINES & 15 PINS
// ============================================================================
const MAP_LON_MIN = -140;
const MAP_LON_MAX = 175;
const MAP_LAT_MIN = -64;
const MAP_LAT_MAX = 69;

function projectLatLon(lat: number, lon: number, box: Rect): Pt {
  const u = (lon - MAP_LON_MIN) / (MAP_LON_MAX - MAP_LON_MIN);
  const v = (MAP_LAT_MAX - lat) / (MAP_LAT_MAX - MAP_LAT_MIN);
  return {
    x: box.x + u * box.w,
    y: box.y + v * box.h,
  };
}

// Simplified accurate geographic continent & key-island outlines in [lat, lon]
const WORLD_POLYS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  // North America
  [
    [66, -138], [68, -110], [60, -95], [52, -56], [44, -64], [40, -74], [30, -81], [25, -80],
    [29, -90], [26, -97], [18, -94], [14, -84], [8, -78], [15, -94], [22, -106], [32, -117],
    [38, -123], [49, -125], [58, -136],
  ],
  // Greenland
  [[60, -44], [66, -34], [70, -24], [70, -50], [64, -52]],
  // South America
  [
    [11, -74], [10, -62], [2, -50], [-6, -35], [-18, -39], [-24, -46], [-35, -56],
    [-42, -64], [-54, -68], [-52, -74], [-36, -73], [-18, -71], [-5, -81], [6, -77],
  ],
  // Falkland Islands
  [[-51.2, -60.5], [-51.2, -57.5], [-52.3, -57.8], [-52.3, -60.5]],
  // Europe + Eurasia
  [
    [36, -9], [43, -9], [48, -4], [51, 2], [54, 9], [58, 11], [66, 14], [69, 28],
    [68, 60], [68, 110], [66, 165], [58, 162], [52, 156], [56, 140], [44, 135],
    [38, 128], [34, 127], [39, 120], [31, 122], [22, 114], [20, 106], [10, 106],
    [14, 100], [8, 98], [16, 96], [22, 90], [16, 80], [8, 77], [22, 68], [25, 62],
    [26, 56], [30, 48], [24, 52], [13, 45], [14, 43], [28, 35], [32, 35], [36, 36],
    [37, 27], [41, 28], [41, 41], [44, 39], [46, 32], [42, 28], [38, 24], [40, 19],
    [45, 13], [40, 16], [44, 8], [41, 1], [36, -5],
  ],
  // UK
  [[50, -5], [58, -5], [58, -1], [51, 1]],
  // Crete
  [[35.4, 23.6], [35.4, 26.2], [34.9, 26.2], [34.9, 23.6]],
  // Africa
  [
    [35, -6], [37, 10], [32, 15], [31, 32], [22, 37], [12, 44], [11, 51], [2, 45],
    [-10, 40], [-25, 35], [-34, 26], [-34, 18], [-22, 14], [-6, 12], [4, 9], [5, -8],
    [15, -17], [28, -13],
  ],
  // Madagascar
  [[-12, 49], [-16, 50], [-25, 47], [-25, 44], [-16, 45]],
  // Taiwan
  [[25.3, 121.0], [25.3, 122.0], [22.0, 121.2], [22.0, 120.2]],
  // Japan
  [[43, 141], [41, 142], [35, 140], [32, 131], [35, 132], [40, 140]],
  // Sumatra & Java & Borneo
  [[5, 95], [-6, 105], [-8, 114], [-7, 106], [1, 102]],
  [[6, 116], [1, 118], [-3, 116], [-2, 110], [2, 110]],
  // Australia
  [
    [-12, 131], [-12, 136], [-16, 141], [-12, 142], [-20, 149], [-28, 153],
    [-38, 149], [-38, 141], [-34, 135], [-32, 128], [-35, 115], [-22, 114], [-15, 124],
  ],
  // Tasmania
  [[-40.8, 144.8], [-40.8, 148.2], [-43.5, 147.2], [-43.2, 145.2]],
  // New Zealand
  [[-35, 173], [-39, 177], [-46, 168], [-44, 167], [-38, 174]],
];

function drawMapStrip(board: PixelBoard, band: Rect): void {
  board.fillRect(band.x, band.y, band.w, band.h, C.paperCard);
  board.strokeRect(band.x, band.y, band.w, band.h, C.ruleMid, 0.9);

  // Left: Crisp equirectangular World Map (~350px wide x 62px tall)
  const mapBox = rect(band.x + 2, band.y + 2, 348, band.h - 4);
  board.setClip(mapBox);
  board.fillRect(mapBox.x, mapBox.y, mapBox.w, mapBox.h, C.mapOcean);
  // Subtle equator & latitude lines
  for (const lat of [-30, 0, 30]) {
    const p0 = projectLatLon(lat, MAP_LON_MIN, mapBox);
    const p1 = projectLatLon(lat, MAP_LON_MAX, mapBox);
    board.drawLine(p0.x, p0.y, p1.x, p1.y, 0.7, [196, 212, 222], 0.8);
  }
  for (const poly of WORLD_POLYS) {
    const pts = poly.map(([la, lo]) => projectLatLon(la, lo, mapBox));
    board.fillPolygon(pts, C.mapLand);
    board.strokePolyline(pts, 0.75, C.mapStroke, true, 0.85);
  }

  // Plot all 15 land pins via exact projectLatLon()
  const landScenes = ALL_SCENES.filter((s) => s.lat !== undefined && s.lon !== undefined);
  for (const s of landScenes) {
    const p = projectLatLon(s.lat!, s.lon!, mapBox);
    board.fillCircle(p.x, p.y, 4.4, C.paperCard);
    board.fillCircle(p.x, p.y, 3.85, C.brick);
    drawText(board, String(s.pin), p.x, p.y - 2.1, {
      face: 'sans-bold',
      capH: 4.2,
      sx: 0.92,
      tracking: 0.02,
      color: C.creamText,
    }, { align: 'center', trackOverflow: false });
  }
  board.setClip(null);
  board.strokeRect(mapBox.x, mapBox.y, mapBox.w, mapBox.h, C.ruleMid, 0.8);

  // Right: WHERE IT HAPPENED header + spacious flowing 15-pin location key + 16 Tiangong orbit note
  const keyX = mapBox.x + mapBox.w + 10;
  const keyW = band.x + band.w - keyX - 8;

  drawRuns(
    board,
    [
      { text: 'WHERE IT HAPPENED', style: { face: 'sans-bold', capH: 6.4, sx: 1.02, color: C.brick } },
      { text: '   —   15 LAND SCENES MAPPED BY COORDINATES', style: { face: 'sans-reg', capH: 6.0, sx: 1.0, color: C.inkMuted } },
    ],
    keyX,
    band.y + 6,
    keyW
  );
  board.drawLine(keyX, band.y + 15.5, keyX + keyW, band.y + 15.5, 0.7, C.ruleLight);

  // Row 1: pins 1..8
  const row1 = landScenes.slice(0, 8).map((s) => `${s.pin} ${s.mapLabel}`).join('   •   ');
  const row2 = landScenes.slice(8, 15).map((s) => `${s.pin} ${s.mapLabel}`).join('   •   ');
  drawText(board, row1, keyX, band.y + 20.5, {
    face: 'sans-reg',
    capH: 6.4,
    sx: 1.0,
    tracking: 0.03,
    color: C.inkDark,
  }, { maxW: keyW });

  drawText(board, row2, keyX, band.y + 34.0, {
    face: 'sans-reg',
    capH: 6.4,
    sx: 1.0,
    tracking: 0.03,
    color: C.inkDark,
  }, { maxW: keyW });

  // Dedicated orbital note line (clearly set off in steel blue)
  drawRuns(
    board,
    [
      { text: '16 Tiangong:', style: { face: 'sans-bold', capH: 6.4, sx: 1.0, color: C.steel } },
      { text: ' in orbit (not mapped)', style: { face: 'sans-reg', capH: 6.2, sx: 1.0, color: C.inkMuted } },
    ],
    keyX,
    band.y + 48.0,
    keyW
  );
}

// ============================================================================
// UI CHROME HELPERS — TIER PILLS, SCENE CARDS (UNIFORM FAMILY FOR GRID & FEATURE)
// ============================================================================
function drawTierPill(board: PixelBoard, tier: Tier, rightX: number, y: number, h = 10.5): number {
  const st = TIER_STYLE[tier];
  const capH = 5.4;
  const tw = measureText(st.short, { face: 'sans-bold', capH, sx: 0.98, tracking: 0.04 });
  const pw = tw + 7.5;
  const x = rightX - pw;
  board.fillRoundedRect(x, y, pw, h, 2.0, st.bg);
  drawText(board, st.short, x + pw / 2, y + (h - capH) / 2, {
    face: 'sans-bold',
    capH,
    sx: 0.98,
    tracking: 0.04,
    color: st.fg,
  }, { align: 'center', trackOverflow: false });
  return pw;
}

function drawPinTag(board: PixelBoard, pin: number, x: number, y: number): void {
  board.fillCircle(x + 6.5, y + 6.5, 6.2, C.paperCard);
  board.fillCircle(x + 6.5, y + 6.5, 5.3, C.brick);
  drawText(board, String(pin), x + 6.5, y + 3.6, {
    face: 'sans-bold',
    capH: 5.8,
    sx: 0.96,
    tracking: 0.02,
    color: C.creamText,
  }, { align: 'center', trackOverflow: false });
}

function drawRegionTag(board: PixelBoard, region: string, rightX: number, y: number): void {
  const capH = 5.2;
  const tw = measureText(region, { face: 'sans-bold', capH, sx: 0.98, tracking: 0.04 });
  const pw = tw + 7;
  const x = rightX - pw;
  board.fillRoundedRect(x, y, pw, 10, 1.8, C.captionBg, 0.86);
  drawText(board, region, x + pw / 2, y + 2.4, {
    face: 'sans-bold',
    capH,
    sx: 0.98,
    tracking: 0.04,
    color: C.creamText,
  }, { align: 'center', trackOverflow: false });
}

function drawPictureCard(board: PixelBoard, card: Rect, story: SceneStory, artH: number, isFeature: boolean, seed: number): void {
  // Warm newsprint card background & crisp fine editorial border
  board.fillRect(card.x, card.y, card.w, card.h, C.paperCard);
  board.strokeRect(card.x, card.y, card.w, card.h, C.ruleMid, 0.85);
  // Subtle top dark accent hairline
  board.fillRect(card.x, card.y, card.w, 1.4, C.inkDark);

  // Top illustration
  const artR = rect(card.x + 1, card.y + 1.4, card.w - 2, artH);
  drawSceneArt(board, artR, story.artKey, seed);
  drawPinTag(board, story.pin, artR.x + 3.5, artR.y + 3);
  drawRegionTag(board, story.region, artR.x + artR.w - 3.5, artR.y + 3.5);

  const padX = 6.5;
  const tx = card.x + padX;
  const tw = card.w - padX * 2;
  let cy = artR.y + artR.h + 3.5;

  // Mixed-Case Open Bold Sans 2-line Headline (Engineered FIRST for 300px readability!)
  const headCap = isFeature ? 10.6 : 10.2;
  const headPitch = isFeature ? 13.8 : 13.4;
  drawText(board, story.headLines[0], tx, cy, {
    face: 'sans-bold',
    capH: headCap,
    sx: 1.01,
    tracking: 0.032,
    color: C.ink,
  }, { maxW: tw });
  cy += headPitch;
  drawText(board, story.headLines[1], tx, cy, {
    face: 'sans-bold',
    capH: headCap,
    sx: 1.01,
    tracking: 0.032,
    color: C.ink,
  }, { maxW: tw });

  // Single-line crisp dek
  const dekCap = isFeature ? 6.0 : 5.8;
  cy += headCap + 4.4;
  drawText(board, story.dek, tx, cy, {
    face: 'sans-reg',
    capH: dekCap,
    sx: 1.0,
    tracking: 0.024,
    color: C.inkBody,
  }, { maxW: tw });

  // Varied Lead-in context line — gap >= 4.6px below dek descender, leading >= 1.40!
  // NO repeated "Why:" — distinct bold burgundy prose/stat lead per card!
  cy += dekCap + 6.0; // capH(5.8) + descender(~1.2) => 4.8px clean vertical gap below descender!
  drawRuns(
    board,
    [
      { text: `${story.leadTag} `, style: { face: 'sans-bold', capH: dekCap, sx: 1.0, tracking: 0.025, color: C.brickDark } },
      { text: story.leadText, style: { face: 'sans-reg', capH: dekCap, sx: 1.0, tracking: 0.022, color: C.inkDark } },
    ],
    tx,
    cy,
    tw
  );

  // Bottom metadata row: Honest timestamp + verified source left, compact tier pill right
  const metaY = card.y + card.h - 12.2;
  const pillW = drawTierPill(board, story.tier, card.x + card.w - padX, metaY, 10.0);
  const metaMaxW = tw - pillW - 5;
  drawRuns(
    board,
    [
      { text: story.timeStamp, style: { face: 'sans-bold', capH: 5.5, sx: 1.0, tracking: 0.028, color: story.timeIsUtc ? C.brick : C.inkDark } },
      { text: ` • ${story.source}`, style: { face: 'sans-reg', capH: 5.5, sx: 1.0, tracking: 0.025, color: C.inkMuted } },
    ],
    tx,
    metaY + 2.2,
    metaMaxW
  );
}

// ============================================================================
// MAIN PAGE COMPOSER — 9-BAND BROADSHEET RHYTHM (EXACT 1024x1024)
// ============================================================================
function renderFrontPage(): { board: PixelBoard; stats: ReturnType<typeof tallyEdition> } {
  clippedCount = 0;
  unsupportedCount = 0;

  const board = new PixelBoard(W, H, C.paper);
  const stats = tallyEdition();
  const M = 16;
  const CW = W - M * 2; // 992px

  // --------------------------------------------------------------------------
  // BAND 1: NAMEPLATE (1 row, y = 6..39)
  // Heavy classic weekend-newspaper SERIF nameplate + single-row edition metadata right
  // --------------------------------------------------------------------------
  board.fillRect(M, 6, CW, 2.2, C.ruleHeavy);
  board.fillRect(M, 9.5, CW, 0.8, C.ruleHeavy);

  drawText(board, 'THE SATURDAY WORLD', M, 14.0, {
    face: 'serif-heavy',
    capH: 22.5,
    sx: 1.05,
    tracking: 0.055,
    color: C.ink,
  }, { maxW: 600 });

  const metaLine = `${stats.stories} STORIES  •  ${stats.regions} REGIONS  •  ${stats.scenes} SCENES`;
  drawText(board, metaLine, M + CW, 25.5, {
    face: 'sans-bold',
    capH: 7.4,
    sx: 1.02,
    tracking: 0.05,
    color: C.inkBody,
  }, { align: 'right', maxW: 360 });

  board.fillRect(M, 39.5, CW, 0.9, C.ruleMid);

  // --------------------------------------------------------------------------
  // BAND 2: GIANT CENTERED DATE (1 row, y = 42..70)
  // --------------------------------------------------------------------------
  const dateStr = 'SATURDAY 28 NOVEMBER 2026';
  const dateStyle: TextStyle = {
    face: 'serif-heavy',
    capH: 23.0,
    sx: 1.03,
    tracking: 0.05,
    color: C.ink,
  };
  const dateW = measureText(dateStr, dateStyle);
  const dateLeft = W / 2 - dateW / 2;
  const dateRight = W / 2 + dateW / 2;
  // Classic flanking broadsheet rules
  if (dateLeft - M > 18) {
    board.fillRect(M, 54.0, dateLeft - M - 12, 1.0, C.ruleMid);
    board.fillRect(M, 57.0, dateLeft - M - 12, 0.8, C.ruleLight);
    board.fillRect(dateRight + 12, 54.0, M + CW - (dateRight + 12), 1.0, C.ruleMid);
    board.fillRect(dateRight + 12, 57.0, M + CW - (dateRight + 12), 0.8, C.ruleLight);
  }
  drawText(board, dateStr, W / 2, 44.5, dateStyle, { align: 'center', maxW: CW });
  board.fillRect(M, 70.5, CW, 1.4, C.ruleHeavy);

  // --------------------------------------------------------------------------
  // BAND 3: OWN-WORDS 1-LINE DECK + SLIM 6-NODE UTC STRIP (y = 73..98)
  // --------------------------------------------------------------------------
  const deckLine = 'KMT retains Taipei as nuclear revival passes  •  Afghan school blast kills 10  •  Liberals oust Labor in Victoria';
  drawText(board, deckLine, W / 2, 74.5, {
    face: 'sans-bold',
    capH: 6.8,
    sx: 1.0,
    tracking: 0.028,
    color: C.brickDark,
  }, { align: 'center', maxW: CW });

  // Slim warm-tinted UTC strip
  const utcRect = rect(M, 84.5, CW, 13.5);
  board.fillRect(utcRect.x, utcRect.y, utcRect.w, utcRect.h, C.paperTint);
  board.fillRect(utcRect.x, utcRect.y, utcRect.w, 0.7, C.ruleMid);
  board.fillRect(utcRect.x, utcRect.y + utcRect.h - 0.7, utcRect.w, 0.7, C.ruleMid);
  // Left brick UTC badge
  board.fillRect(utcRect.x, utcRect.y, 76, utcRect.h, C.brick);
  drawText(board, 'SATURDAY UTC', utcRect.x + 38, utcRect.y + 3.8, {
    face: 'sans-bold',
    capH: 5.8,
    sx: 1.0,
    tracking: 0.04,
    color: C.creamText,
  }, { align: 'center', trackOverflow: false });

  const utcNodes: Array<[string, string]> = [
    ['≈05:30', 'Kunar blast'],
    ['08:00', 'Taiwan polls close'],
    ['09:30', 'Victoria concession'],
    ['13:30', 'Macy\'s parade'],
    ['17:30', 'LA quake'],
    ['20:00', 'Libertadores kick-off'],
  ];
  const utcRuns: TextRun[] = [];
  for (let i = 0; i < utcNodes.length; i++) {
    if (i > 0) {
      utcRuns.push({ text: '   •   ', style: { face: 'sans-reg', capH: 6.0, sx: 1.0, color: C.inkMuted } });
    }
    utcRuns.push({ text: `${utcNodes[i][0]} `, style: { face: 'sans-bold', capH: 6.0, sx: 1.0, color: C.brickDark } });
    utcRuns.push({ text: utcNodes[i][1], style: { face: 'sans-reg', capH: 6.0, sx: 1.0, color: C.inkDark } });
  }
  drawRuns(board, utcRuns, utcRect.x + 76 + (utcRect.w - 76) / 2, utcRect.y + 3.6, utcRect.w - 82, 'center');

  // --------------------------------------------------------------------------
  // BAND 4: HERO FULL-WIDTH TAIWAN (y = 103..221, height = 118px)
  // Left ~55% (540px) editorial art, Right ~45% (438px) classic serif headline + 22-seat bar + dek + varied lead-in
  // --------------------------------------------------------------------------
  const heroRect = rect(M, 103, CW, 118);
  board.fillRect(heroRect.x, heroRect.y, heroRect.w, heroRect.h, C.paperCard);
  board.strokeRect(heroRect.x, heroRect.y, heroRect.w, heroRect.h, C.ruleMid, 0.9);
  board.fillRect(heroRect.x, heroRect.y, heroRect.w, 1.8, C.brick);

  const heroArtR = rect(heroRect.x + 2, heroRect.y + 2, 538, heroRect.h - 4);
  drawSceneArt(board, heroArtR, HERO_STORY.artKey, 101);
  drawPinTag(board, HERO_STORY.pin, heroArtR.x + 5, heroArtR.y + 5);
  // Subtle dark editorial caption strip at bottom of hero illustration
  const capStripR = rect(heroArtR.x, heroArtR.y + heroArtR.h - 13, heroArtR.w, 13);
  board.fillRect(capStripR.x, capStripR.y, capStripR.w, capStripR.h, C.captionBg, 0.86);
  drawText(board, 'Taipei 101 & local polls  •  Taipei says 33 PLA aircraft & 8 ships near island', capStripR.x + 7, capStripR.y + 3.4, {
    face: 'sans-reg',
    capH: 6.0,
    sx: 1.0,
    tracking: 0.025,
    color: C.creamText,
  }, { maxW: capStripR.w - 14 });

  // Right editorial column
  const hrX = heroArtR.x + heroArtR.w + 12;
  const hrW = heroRect.x + heroRect.w - hrX - 10;

  // Kicker + verified UTC + CONFIRMED pill
  drawRuns(
    board,
    [
      { text: `${HERO_STORY.region} • ${HERO_STORY.beat.toUpperCase()}`, style: { face: 'sans-bold', capH: 6.2, sx: 1.02, color: C.brick } },
      { text: `   •   ${HERO_STORY.timeStamp}`, style: { face: 'sans-reg', capH: 6.2, sx: 1.0, color: C.inkMuted } },
    ],
    hrX,
    heroRect.y + 7,
    hrW - 70
  );
  drawTierPill(board, HERO_STORY.tier, hrX + hrW, heroRect.y + 5.5, 10.5);

  // Giant Mixed-Case Classic Heavy Serif 2-line Hero Headline
  drawText(board, HERO_STORY.headLines[0], hrX, heroRect.y + 19.5, {
    face: 'serif-heavy',
    capH: 17.5,
    sx: 1.04,
    tracking: 0.032,
    color: C.ink,
  }, { maxW: hrW });
  drawText(board, HERO_STORY.headLines[1], hrX, heroRect.y + 40.5, {
    face: 'serif-heavy',
    capH: 17.5,
    sx: 1.04,
    tracking: 0.032,
    color: C.ink,
  }, { maxW: hrW });

  // 22-seat visual bar labeled UNOFFICIAL COUNT
  const barLabelY = heroRect.y + 62.5;
  drawText(board, '22 RACES  •  UNOFFICIAL COUNT', hrX, barLabelY, {
    face: 'sans-bold',
    capH: 5.8,
    sx: 1.0,
    tracking: 0.035,
    color: C.inkDark,
  }, { maxW: hrW * 0.58 });
  drawRuns(
    board,
    [
      { text: 'KMT 11', style: { face: 'sans-bold', capH: 5.8, sx: 1.0, color: C.steel } },
      { text: '  •  Indep. 1  •  ', style: { face: 'sans-reg', capH: 5.8, sx: 1.0, color: C.inkMuted } },
      { text: 'DPP 10', style: { face: 'sans-bold', capH: 5.8, sx: 1.0, color: C.olive } },
    ],
    hrX + hrW,
    barLabelY,
    hrW * 0.52,
    'right'
  );
  const seatsY = barLabelY + 8.0;
  const seatGap = 2.0;
  const seatW = (hrW - seatGap * 21) / 22;
  for (let i = 0; i < 22; i++) {
    const col = i < 11 ? C.steel : i === 11 ? C.slate : C.olive;
    board.fillRoundedRect(hrX + i * (seatW + seatGap), seatsY, seatW, 6.2, 1.0, col);
  }

  // Hero Dek (2 crisp lines) + Source attribution
  const dekStyle: TextStyle = { face: 'sans-reg', capH: 6.2, sx: 1.0, tracking: 0.025, color: C.inkBody };
  const heroDekFull = `${HERO_STORY.dek} — ${HERO_STORY.source}`;
  const heroDekLines = wrapText(heroDekFull, dekStyle, hrW);
  let hcy = seatsY + 10.0;
  for (let i = 0; i < Math.min(2, heroDekLines.length); i++) {
    drawText(board, heroDekLines[i], hrX, hcy + i * 9.5, dekStyle, { maxW: hrW });
  }
  if (heroDekLines.length > 2) clippedCount++;

  // Hero Varied Context Lead-in (NO "Why:", gap >= 4.6px below dek!)
  const hLeadY = hcy + 19.5 + 3.5;
  board.fillRect(hrX, hLeadY - 2.5, hrW, 0.6, C.ruleLight);
  const leadPref = `${HERO_STORY.leadTag} `;
  const prefW = measureText(leadPref, { face: 'sans-bold', capH: 6.1, sx: 1.0, tracking: 0.025 });
  const leadStyle: TextStyle = { face: 'sans-reg', capH: 6.1, sx: 1.0, tracking: 0.024, color: C.inkDark };
  const leadLines = wrapText(HERO_STORY.leadText, leadStyle, hrW - prefW);
  // Actually wrap nicely with first line indented by prefW and second line full width
  const words = HERO_STORY.leadText.split(' ');
  let l1 = '';
  let idx = 0;
  while (idx < words.length) {
    const cand = l1 ? `${l1} ${words[idx]}` : words[idx];
    if (measureText(cand, leadStyle) <= hrW - prefW) {
      l1 = cand;
      idx++;
    } else break;
  }
  const l2 = words.slice(idx).join(' ');
  drawRuns(
    board,
    [
      { text: leadPref, style: { face: 'sans-bold', capH: 6.1, sx: 1.0, tracking: 0.025, color: C.brickDark } },
      { text: l1, style: leadStyle },
    ],
    hrX,
    hLeadY,
    hrW
  );
  if (l2) {
    drawText(board, l2, hrX, hLeadY + 9.2, leadStyle, { maxW: hrW });
  }
  void leadLines;

  // --------------------------------------------------------------------------
  // SECTION DIVIDER: WORLD PICTURE DESK (y = 225..233)
  // --------------------------------------------------------------------------
  const secY = 225;
  const secLabel = 'WORLD PICTURE DESK';
  const secW = drawText(board, secLabel, M, secY, {
    face: 'sans-bold',
    capH: 6.5,
    sx: 1.02,
    tracking: 0.045,
    color: C.brick,
  });
  board.fillRect(M + secW + 8, secY + 3.0, CW - secW - 8, 0.9, C.ruleMid);

  // --------------------------------------------------------------------------
  // BAND 5: UNIFORM GRID 4 COLUMNS x 3 ROWS = 12 PICTURE-STORY CARDS (y = 235..649)
  // Each card: 241.25px wide x 134px tall, Art = 70px tall! (+53% area vs rev10!)
  // --------------------------------------------------------------------------
  const gridY = 235;
  const rowH = 134;
  const rowGap = 6;
  const colGap = 9;
  for (let rIdx = 0; rIdx < 3; rIdx++) {
    const ry = gridY + rIdx * (rowH + rowGap);
    const cols = splitCols(rect(M, ry, CW, rowH), 4, colGap);
    for (let cIdx = 0; cIdx < 4; cIdx++) {
      const story = GRID_STORIES[rIdx * 4 + cIdx];
      drawPictureCard(board, cols[cIdx], story, 68, false, 200 + story.pin * 17);
    }
  }

  // --------------------------------------------------------------------------
  // BAND 6: FEATURE ROW — 3 WIDE CARDS OF THE SAME FAMILY (y = 655..791, height = 136px)
  // Each card: 324px wide x 136px tall, Art = 72px tall!
  // --------------------------------------------------------------------------
  const featY = 655;
  const featH = 136;
  const featCols = splitCols(rect(M, featY, CW, featH), 3, 10);
  for (let i = 0; i < 3; i++) {
    const story = FEATURE_STORIES[i];
    drawPictureCard(board, featCols[i], story, 70, true, 400 + story.pin * 23);
  }

  // --------------------------------------------------------------------------
  // BAND 7: FULL-WIDTH MAP STRIP (OUTSIDE DIGEST, y = 796..860, height = 64px)
  // --------------------------------------------------------------------------
  drawMapStrip(board, rect(M, 796, CW, 64));

  // --------------------------------------------------------------------------
  // BAND 8: PLAIN 3-COLUMN DIGEST — 24 BRIEFS, 8 SINGLE-LINE ROWS PER COL (y = 865..973)
  // ZERO badge pills, ZERO tier labels, generous breathing leading!
  // --------------------------------------------------------------------------
  const digY = 865;
  const digHead = 'ALSO ON SATURDAY  —  24 MORE STORIES';
  const digHW = drawText(board, digHead, M, digY, {
    face: 'sans-bold',
    capH: 6.4,
    sx: 1.02,
    tracking: 0.04,
    color: C.brick,
  });
  board.fillRect(M + digHW + 8, digY + 3.0, CW - digHW - 8, 0.9, C.ruleMid);

  const digTop = digY + 11.5;
  const digPitch = 11.8; // 8 * 11.8 = 94.4px => ends cleanly at 970.9!
  const digCols = splitCols(rect(M, digTop, CW, 96), 3, 14);

  // Subtle vertical column rules between the 3 digest columns
  for (let c = 0; c < 2; c++) {
    const rx = digCols[c].x + digCols[c].w + 7;
    board.fillRect(rx, digTop, 0.8, 93, C.ruleLight);
  }

  for (let c = 0; c < 3; c++) {
    const colR = digCols[c];
    for (let rIdx = 0; rIdx < 8; rIdx++) {
      const item = DIGEST_STORIES[c * 8 + rIdx];
      const iy = digTop + rIdx * digPitch;
      // Subtle hairline rule beneath rows 0..6
      if (rIdx < 7) {
        board.fillRect(colR.x, iy + digPitch - 1.8, colR.w, 0.6, C.ruleLight, 0.7);
      }
      // Right-aligned honest timestamp (Sat or verified UTC in brick bold)
      const stStyle: TextStyle = {
        face: item.stampIsUtc ? 'sans-bold' : 'sans-reg',
        capH: 6.0,
        sx: 1.0,
        tracking: 0.02,
        color: item.stampIsUtc ? C.brick : C.inkMuted,
      };
      const stampW = drawText(board, item.stamp, colR.x + colR.w, iy + 0.8, stStyle, { align: 'right', trackOverflow: false });

      // Single crisp line: Bold place + story text + muted outlet name
      const rowMaxW = colR.w - stampW - 5.5;
      drawRuns(
        board,
        [
          { text: `${item.place} `, style: { face: 'sans-bold', capH: 6.2, sx: 1.0, tracking: 0.022, color: C.ink } },
          { text: `${item.text} `, style: { face: 'sans-reg', capH: 6.1, sx: 1.0, tracking: 0.02, color: C.inkDark } },
          { text: item.source, style: { face: 'sans-reg', capH: 5.7, sx: 0.99, tracking: 0.018, color: C.inkMuted } },
        ],
        colR.x,
        iy + 0.7,
        rowMaxW
      );
    }
  }

  // --------------------------------------------------------------------------
  // BAND 9: LIGHT NEWSPAPER FOOTER (y = 975..1019 — NO HEAVY BLACK BAR!)
  // (1) DATE CHECK: 2 clean lines (14 exclusions + Edition cutoff)
  // (2) Colophon 1 line + compact 4-tier badge legend on light cream newsprint
  // --------------------------------------------------------------------------
  const dcRect = rect(M, 975, CW, 26);
  board.fillRect(dcRect.x, dcRect.y, dcRect.w, dcRect.h, C.paperWarm);
  board.strokeRect(dcRect.x, dcRect.y, dcRect.w, dcRect.h, C.ruleMid, 0.85);
  // Crisp small brick DATE CHECK badge on top-left
  board.fillRoundedRect(dcRect.x + 4, dcRect.y + 3.2, 56, 9.2, 1.5, C.brick);
  drawText(board, 'DATE CHECK', dcRect.x + 32, dcRect.y + 5.1, {
    face: 'sans-bold',
    capH: 5.4,
    sx: 1.0,
    tracking: 0.035,
    color: C.creamText,
  }, { align: 'center', trackOverflow: false });

  const dcLine1 = '14 non-Sat excluded — Pre-28: Pacific Archer strike (Thu 26) • Germany budget (Fri 27) • Peru Mi-17 crash (Fri 27) • Kenya cult verdict (Fri 27) • Uganda Ebola trial (Fri 27) • Kuwait strike (Thu 26) • Gaza strikes (Thu 26)';
  const dcLine2 = 'EU budget collapse (Thu 26) • Kyiv truce bid (Fri 27) • OPEC+ audit row (25-27 Nov) • Aaronson encryption blog (24-25 Nov) • Later: SpaceX USSF-380 (02:26 UTC Mon 30) • Spain general election (Sun 29) • Davis Cup final (Sun 29). Edition cutoff: end of Sat 28 Nov 2026, UTC.';

  drawText(board, dcLine1, dcRect.x + 65, dcRect.y + 4.4, {
    face: 'sans-reg',
    capH: 5.8,
    sx: 0.99,
    tracking: 0.016,
    color: C.inkDark,
  }, { maxW: dcRect.w - 70 });

  drawText(board, dcLine2, dcRect.x + 5, dcRect.y + 15.6, {
    face: 'sans-reg',
    capH: 5.8,
    sx: 0.99,
    tracking: 0.016,
    color: C.inkDark,
  }, { maxW: dcRect.w - 10 });

  // Light 1-line colophon + compact 4-tier badge legend on warm cream newsprint (y = 1004..1019)
  board.fillRect(M, 1004.5, CW, 0.8, C.ruleMid);
  const coloY = 1008.2;
  const coloText = `${stats.stories} stories • ${stats.regions} regions • ${stats.beats} beats • ${stats.scenes} scenes • All art drawn for this edition`;
  drawText(board, coloText, M, coloY + 1.2, {
    face: 'sans-reg',
    capH: 6.0,
    sx: 1.0,
    tracking: 0.025,
    color: C.inkBody,
  }, { maxW: 510 });

  // Right-aligned compact badge legend
  const legendItems: Array<[Tier, string]> = [
    ['OFFICIAL', 'govt/court'],
    ['CONFIRMED', '2 sources'],
    ['REPORTED', '1 source'],
    ['CLAIM', 'hedged'],
  ];
  // Measure from right to left so it aligns cleanly with M + CW
  const legCap = 5.6;
  const pillCap = 5.0;
  let curR = M + CW;
  for (let i = legendItems.length - 1; i >= 0; i--) {
    const [tier, desc] = legendItems[i];
    const dw = measureText(desc, { face: 'sans-reg', capH: legCap, sx: 1.0, tracking: 0.022 });
    drawText(board, desc, curR, coloY + 1.6, {
      face: 'sans-reg',
      capH: legCap,
      sx: 1.0,
      tracking: 0.022,
      color: C.inkMuted,
    }, { align: 'right', trackOverflow: false });
    curR -= dw + 3.5;

    const st = TIER_STYLE[tier];
    const pw = measureText(st.short, { face: 'sans-bold', capH: pillCap, sx: 0.98, tracking: 0.035 }) + 6.5;
    board.fillRoundedRect(curR - pw, coloY - 0.5, pw, 9.5, 1.8, st.bg);
    drawText(board, st.short, curR - pw / 2, coloY + 1.7, {
      face: 'sans-bold',
      capH: pillCap,
      sx: 0.98,
      tracking: 0.035,
      color: st.fg,
    }, { align: 'center', trackOverflow: false });
    curR -= pw + 9.0;
  }

  return { board, stats };
}

// ============================================================================
// ALPHABET STRIP PROOF GENERATOR (ALPHABET_STRIP=1)
// ============================================================================
function renderAlphabetStrip(): PixelBoard {
  clippedCount = 0;
  unsupportedCount = 0;
  const board = new PixelBoard(920, 320, C.paper);
  const rows: Array<[string, FontFace, number, string]> = [
    ['SERIF-HEAVY UPPER', 'serif-heavy', 20, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789'],
    ['SERIF-HEAVY LOWER', 'serif-heavy', 18, 'abcdefghijklmnopqrstuvwxyz hmnr ugjpqy & $ € % ≈ •'],
    ['SANS-BOLD UPPER', 'sans-bold', 18, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789'],
    ['SANS-BOLD LOWER', 'sans-bold', 17, 'abcdefghijklmnopqrstuvwxyz hmnr ugjpqy & $ € % ≈ •'],
    ['SANS-REG BODY', 'sans-reg', 15, 'AaBbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUuVvWwXxYyZz'],
    ['SYMBOLS & PUNCT', 'sans-reg', 15, '0123456789 .,:;-–—\'"/()+~≈•%$€&!?°'],
  ];
  let y = 16;
  for (const [label, face, capH, sample] of rows) {
    drawText(board, label, 14, y, { face: 'sans-bold', capH: 7.5, color: C.brick });
    drawText(board, sample, 14, y + 12, { face, capH, sx: 1.02, tracking: 0.04, color: C.ink });
    y += 50;
  }
  return board;
}

// ============================================================================
// LOSSLESS PNG-24 ENCODER (TRUECOLOR RGB8 COLOR TYPE 2, ADAPTIVE ROW FILTERING)
// ============================================================================
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, 'ascii');
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function encodePngRgb(board: PixelBoard): Buffer {
  const { width, height, data } = board;
  const stride = width * 3;
  const raw = Buffer.alloc(height * (stride + 1));

  // Adaptive per-scanline filter selection (None, Sub, Up, Average, Paeth)
  const cand = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const rowOff = y * stride;
    const prevOff = (y - 1) * stride;
    let bestFilter = 0;
    let bestScore = Infinity;
    let bestBuf = new Uint8Array(stride);

    for (let f = 0; f <= 4; f++) {
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const x = data[rowOff + i];
        const a = i >= 3 ? data[rowOff + i - 3] : 0;
        const b = y > 0 ? data[prevOff + i] : 0;
        const c = y > 0 && i >= 3 ? data[prevOff + i - 3] : 0;
        let v = x;
        if (f === 1) v = (x - a) & 0xff;
        else if (f === 2) v = (x - b) & 0xff;
        else if (f === 3) v = (x - ((a + b) >> 1)) & 0xff;
        else if (f === 4) v = (x - paeth(a, b, c)) & 0xff;
        cand[i] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) {
        bestScore = score;
        bestFilter = f;
        bestBuf = cand.slice();
      }
    }
    const dstOff = y * (stride + 1);
    raw[dstOff] = bestFilter;
    raw.set(bestBuf, dstOff + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // Color Type 2 = Truecolor RGB8 (NOT indexed)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

// ============================================================================
// ENTRYPOINT
// ============================================================================
function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  fs.mkdirSync(outDir, { recursive: true });

  if (process.env.ALPHABET_STRIP === '1') {
    const strip = renderAlphabetStrip();
    const png = encodePngRgb(strip);
    const outPath = path.join(outDir, 'alphabet-strip.png');
    fs.writeFileSync(outPath, png);
    console.log(`ALPHABET_STRIP: bytes=${png.length} clipped=${clippedCount} unsupported=${unsupportedCount}`);
    return;
  }

  const { board, stats } = renderFrontPage();
  const png = encodePngRgb(board);
  const outPath = path.join(outDir, 'entry.png');
  fs.writeFileSync(outPath, png);

  const regList = Array.from(stats.regionMap.entries()).map(([k, v]) => `${k}=${v}`).join(' ');
  const beatList = Array.from(stats.beatMap.entries()).map(([k, v]) => `${k}=${v}`).join(' ');

  console.log(
    `COUNTS: stories=${stats.stories} regions=${stats.regions} scenes=${stats.scenes} sourced=${stats.sourced} ` +
    `official=${stats.tierCounts.OFFICIAL} confirmed=${stats.tierCounts.CONFIRMED} ` +
    `reported=${stats.tierCounts.REPORTED} claim=${stats.tierCounts.CLAIM} ` +
    `clipped=${clippedCount} unsupported=${unsupportedCount}`
  );
  console.log(`MATRIX: beats=${stats.beats} maxBeat=${stats.maxBeatPct.toFixed(1)}% bytes=${png.length}`);
  console.log(`REGIONS: ${regList}`);
  console.log(`BEATS: ${beatList}`);
}

main();
