const R = (x: number, y: number, w: number, h: number, f: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"/>`;
const SVG = (inner: string, bg: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 140" preserveAspectRatio="none" width="100%" height="100%">${R(0,0,320,140,bg)}${inner}</svg>`;

function falklands() {
  let s = R(0,0,320,100,'#0d4a52') + R(0,100,320,40,'#0a3a41') + R(0,97,320,4,'#5eead4');
  s += '<path d="M118 100 l14 -34 h44 l14 34" stroke="#e5e7eb" stroke-width="4" fill="none"/>';
  s += R(128,46,56,22,'#f87171') + '<path d="M128 46 l28 -18 l28 18 z" fill="#fca5a5"/>' + R(152,22,6,24,'#e5e7eb');
  s += R(226,64,50,13,'#f5d6a0') + R(244,77,10,28,'#c8a875');
  return SVG(s,'#0d4a52');
}
function tbilisi() {
  let s = R(0,0,320,104,'#3b1d6e') + R(0,104,320,36,'#2a1252');
  s += R(36,24,54,34,'#ffffff') + R(59,24,8,34,'#dc2626') + R(36,38,54,6,'#dc2626');
  s += R(221,24,74,48,'#1e40af');
  for (let i=0;i<12;i++) { const x=20+i*25; s += `<circle cx="${x}" cy="${114-(i%3)*6}" r="9" fill="#e9d5ff"/>`; }
  s += R(38,58,4,46,'#94a3b8');
  return SVG(s,'#3b1d6e');
}
function crete() {
  let s = R(0,0,320,92,'#0e5a8a') + R(0,92,320,48,'#0b4670');
  s += '<path d="M66 100 q66 32 154 0 l-16 24 q-62 14 -124 0 z" fill="#f8fafc"/>';
  for (let i=0;i<6;i++) s += `<circle cx="${94+i*20}" cy="94" r="8" fill="#fb923c"/>`;
  s += '<circle cx="256" cy="74" r="16" fill="none" stroke="#fca5a5" stroke-width="7"/>';
  return SVG(s,'#0e5a8a');
}
function southafrica() {
  let s = R(0,0,320,110,'#12351f') + R(0,110,320,30,'#0c2415');
  s += R(100,26,110,66,'#007a4d') + R(100,26,110,22,'#de3831') + R(100,70,110,22,'#002395');
  s += '<path d="M100 59 l34 -22 l0 44 z" fill="#ffb612"/>';
  s += '<path d="M40 72 q26 -30 52 0 q-26 30 -52 0 z" fill="#166534"/>';
  for (let i=0;i<7;i++) { const a=(i/7)*Math.PI*2; s += `<circle cx="${66+Math.cos(a)*24}" cy="${72+Math.sin(a)*24}" r="5" fill="#facc15"/>`; }
  s += R(230,40,54,58,'#0b3d22') + '<path d="M244 92 l0 -30 m14 30 l0 -34" stroke="#fde68a" stroke-width="3"/>';
  return SVG(s,'#12351f');
}
function macys() {
  let s = R(0,0,320,112,'#123a6b') + R(0,112,320,28,'#0b2749');
  s += '<ellipse cx="58" cy="44" rx="20" ry="19" fill="#fbbf24"/><ellipse cx="58" cy="32" rx="8" ry="5" fill="#fde68a"/>';
  s += '<path d="M58 63 l-4 10 l8 0 z" fill="#f59e0b"/>';
  s += '<circle cx="160" cy="40" r="24" fill="#dc2626"/>';
  s += '<text x="160" y="48" font-family="Georgia,serif" font-size="20" font-weight="bold" fill="#ffffff" text-anchor="middle">100</text>';
  s += '<path d="M142 32 q18 -12 36 0" stroke="#facc15" stroke-width="5" fill="none"/>';
  s += '<ellipse cx="252" cy="48" rx="18" ry="18" fill="#3b82f6"/><ellipse cx="252" cy="38" rx="7" ry="4" fill="#93c5fd"/>';
  s += '<path d="M58 73 q-4 30 -18 38 M160 64 q2 26 -4 34 M252 66 q6 24 18 32" stroke="#cbd5e1" stroke-width="1.5" fill="none"/>';
  for (let i=0;i<3;i++) s += `<circle cx="${40+i*100}" cy="118" r="4" fill="#94a3b8"/>`;
  return SVG(s,'#123a6b');
}
export const SCENES_B: Record<string, () => string> = { falklands, tbilisi, crete, southafrica, macys };
