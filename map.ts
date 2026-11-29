export interface Pin { n: number; name: string; lat: number; lon: number; }
export const PINS: Pin[] = [
  { n: 1, name: 'Taipei', lat: 25.0, lon: 121.6 },
  { n: 2, name: 'Kunar', lat: 34.9, lon: 71.1 },
  { n: 3, name: 'Melbourne', lat: -37.8, lon: 145.0 },
  { n: 4, name: 'Moe Bye', lat: 19.8, lon: 97.1 },
  { n: 5, name: 'Moscow', lat: 55.75, lon: 37.6 },
  { n: 6, name: 'Falklands', lat: -51.7, lon: -57.8 },
  { n: 7, name: 'Tbilisi', lat: 41.7, lon: 44.8 },
  { n: 8, name: 'Crete', lat: 35.2, lon: 25.1 },
  { n: 9, name: 'E. Cape', lat: -33.9, lon: 25.6 },
  { n: 10, name: 'New York', lat: 40.7, lon: -74.0 },
];
const W = 320, H = 136, MIN_D = 20;
export const px = (lon: number) => ((lon + 180) / 360) * W;
export const py = (lat: number) => ((90 - lat) / 180) * H;
const LAND: number[][][] = [
  [[-168,66],[-140,71],[-100,73],[-80,72],[-58,60],[-55,47],[-70,41],[-82,24],[-97,17],[-106,21],[-116,31],[-126,41],[-136,59]],
  [[-81,10],[-70,12],[-49,0],[-35,-8],[-41,-23],[-56,-36],[-66,-55],[-72,-49],[-70,-29],[-78,-4]],
  [[-10,36],[0,44],[13,45],[29,45],[41,48],[31,58],[22,70],[10,60],[-5,50],[-9,42]],
  [[-17,15],[0,20],[12,32],[33,31],[43,12],[51,11],[41,-5],[40,-18],[33,-27],[20,-35],[15,-28],[12,-8],[8,4],[-8,5],[-17,10]],
  [[40,48],[60,56],[80,71],[110,76],[140,72],[162,68],[146,55],[140,45],[130,35],[120,25],[110,20],[100,10],[95,22],[78,30],[60,30],[45,35],[40,42]],
  [[68,24],[80,28],[90,25],[92,20],[80,8],[72,18]],
  [[95,10],[110,15],[125,10],[140,0],[130,-8],[115,-10],[100,0]],
  [[114,-22],[125,-16],[140,-14],[150,-22],[153,-30],[147,-38],[135,-35],[120,-33],[114,-28]],
  [[-55,60],[-30,68],[-20,78],[-45,84],[-68,78],[-60,68]],
  [[20,36],[30,38],[36,37],[28,32],[24,32]],
];
const pathOf = (pts: number[][]) => pts.map((p, i) => `${i ? 'L' : 'M'}${px(p[0]).toFixed(1)} ${py(p[1]).toFixed(1)}`).join(' ') + ' Z';
const COL = ['#b91c1c','#c2410c','#0f766e','#1d4ed8','#6d28d9','#a16207','#15803d','#1e3a8a','#9d174d','#4d7c0f'];

// deterministic de-collision: push overlapping pins apart along their own axis, keep a leader to the true spot
export function pinPositions() {
  const pts = PINS.map(p => ({ n: p.n, name: p.name, tx: px(p.lon), ty: py(p.lat), x: px(p.lon), y: py(p.lat) }));
  for (let it = 0; it < 40; it++) {
    let moved = false;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const a = pts[i], b = pts[j];
      let dx = b.x - a.x, dy = b.y - a.y;
      let d = Math.hypot(dx, dy);
      if (d === 0) { dx = 0.7; dy = 0.7; d = 1; }
      if (d < MIN_D) {
        const push = (MIN_D - d) / 2 + 0.2;
        a.x -= (dx / d) * push; a.y -= (dy / d) * push;
        b.x += (dx / d) * push; b.y += (dy / d) * push;
        moved = true;
      }
    }
    if (!moved) break;
    for (const p of pts) { p.x = Math.min(W - 9, Math.max(9, p.x)); p.y = Math.min(H - 9, Math.max(9, p.y)); }
  }
  return pts;
}

export function mapSvg() {
  let s = `<rect width="${W}" height="${H}" fill="#efe9d8"/>`;
  for (let i = 1; i < 6; i++) s += `<line x1="${(i*W/6).toFixed(1)}" y1="0" x2="${(i*W/6).toFixed(1)}" y2="${H}" stroke="#ded6bf" stroke-width="0.6"/>`;
  s += `<line x1="0" y1="${py(0).toFixed(1)}" x2="${W}" y2="${py(0).toFixed(1)}" stroke="#c9bd9c" stroke-width="0.8" stroke-dasharray="3 3"/>`;
  for (const poly of LAND) s += `<path d="${pathOf(poly)}" fill="#b3a67c" stroke="#8a7f5c" stroke-width="0.6"/>`;
  for (const p of pinPositions()) {
    const off = Math.hypot(p.x - p.tx, p.y - p.ty) > 1.5;
    if (off) s += `<line x1="${p.tx.toFixed(1)}" y1="${p.ty.toFixed(1)}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}" stroke="#5b5540" stroke-width="0.8"/>`;
    s += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="7" fill="${COL[(p.n-1)%10]}" stroke="#ffffff" stroke-width="1.2"/>`;
    s += `<text x="${p.x.toFixed(1)}" y="${(p.y+2.9).toFixed(1)}" font-family="Arial,sans-serif" font-size="8.5" font-weight="bold" fill="#ffffff" text-anchor="middle">${p.n}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" width="100%" height="100%">${s}</svg>`;
}
