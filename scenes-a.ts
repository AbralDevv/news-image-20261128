const R = (x: number, y: number, w: number, h: number, f: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"/>`;
const SVG = (inner: string, bg: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 140" preserveAspectRatio="none" width="100%" height="100%">${R(0,0,320,140,bg)}${inner}</svg>`;
function taipei() {
  let s = R(0,0,320,96,'#cfe2f1') + R(0,96,320,44,'#d7dee2');
  // soft clouds
  s += '<ellipse cx="62" cy="22" rx="28" ry="7" fill="#ffffff" opacity="0.8"/><ellipse cx="86" cy="18" rx="15" ry="6" fill="#ffffff" opacity="0.75"/>';
  s += '<ellipse cx="252" cy="30" rx="30" ry="8" fill="#ffffff" opacity="0.75"/><ellipse cx="228" cy="26" rx="14" ry="6" fill="#ffffff" opacity="0.7"/>';
  // distant hills
  s += '<path d="M0 112 q34 -20 66 -5 q30 14 58 -2 q26 -13 52 0 q30 15 62 2 q22 -9 82 5 l0 28 l-320 0 z" fill="#b8c7b4"/>';
  // ground
  s += R(0,126,320,14,'#a9b3a4') + R(0,126,320,2,'#8e9a8c');
  // Taipei 101: tapered segmented tower
  s += R(138,124,46,5,'#9aa6a0');
  for (let i = 0; i < 8; i++) {
    const yb = 124 - i * 11, w = 25 - i * 0.9;
    s += R(158 - w / 2, yb - 9, w, 9, i % 2 ? '#8ec9b4' : '#7dbca6');
    s += R(158 - (w + 5) / 2, yb - 1.6, w + 5, 1.6, '#5c9d8a');
    s += R(158 - w / 2, yb - 9, 1.2, 9, '#67a894');
  }
  // crown + spire
  s += R(153,32,11,6,'#7dbca6') + '<path d="M151 32 l7 -7 l7 7 z" fill="#8ec9b4"/>';
  s += R(156.9,17,2.2,10,'#cbd5e1') + R(156.2,14,3.6,3.4,'#e2e8f0');
  // ballot box with ballot
  s += R(30,94,74,34,'#e6ebf1') + '<rect x="30" y="94" width="74" height="34" fill="none" stroke="#3f4a56" stroke-width="2"/>';
  s += R(38,102,58,5,'#1b2532');
  s += '<g transform="rotate(-14 66 84)"><rect x="50" y="66" width="32" height="30" fill="#ffffff" stroke="#3f4a56" stroke-width="1.4"/><rect x="54" y="72" width="12" height="2.4" fill="#9aa6b2"/><rect x="54" y="77" width="16" height="2.4" fill="#9aa6b2"/><rect x="54" y="82" width="10" height="2.4" fill="#9aa6b2"/><path d="M70 86 l4 4 l8 -9" stroke="#16a34a" stroke-width="3" fill="none"/></g>';
  s += R(40,110,20,9,'#8d1a1a') + R(42,112,16,5,'#f5f1e6');
  // three jets with contrails
  for (let i = 0; i < 3; i++) {
    const x = 46 + i * 92, y = 12 + (i % 2) * 12;
    s += R(x - 30, y + 3, 30, 1.6, '#ffffff');
    s += '<path d="M' + x + ' ' + y + ' l18 5 l-18 5 l4 -5 z" fill="#5b6b7c"/><path d="M' + x + ' ' + y + ' l-4 -1 l10 5 l-6 1 z" fill="#7b8b9c"/>';
  }
  return SVG(s, '#cfe2f1');
}
function kunar() {
  let s = R(0,0,320,110,'#fde9d0') + R(0,110,320,32,'#c98a4b');
  s += R(38,60,92,52,'#b06a34') + R(50,74,20,16,'#5b3418') + R(82,74,20,16,'#5b3418');
  s += '<path d="M34 60 l50 -20 l50 20 z" fill="#8a4f24"/>';
  s += '<path d="M180 132 q10 -78 46 -78 q36 0 46 78 z" fill="#ea580c"/>';
  s += '<path d="M198 132 q8 -52 28 -52 q20 0 28 52 z" fill="#facc15"/>';
  s += '<path d="M212 132 q6 -28 14 -28 q8 0 14 28 z" fill="#fff7ed"/>';
  for (let i=0;i<5;i++) s += R(120+i*7,26+(i%3)*9,6,6,'#7c2d12');
  return SVG(s,'#fde9d0');
}
function victoria() {
  let s = R(0,0,320,112,'#0c2f5e') + R(0,112,320,30,'#0a2647');
  s += R(88,66,144,46,'#dbeafe') + R(88,66,144,7,'#93c5fd');
  for (let i=0;i<5;i++) s += R(98+i*27,80,13,32,'#1e40af');
  s += '<path d="M82 66 l78 -30 l78 30 z" fill="#bfdbfe"/>';
  s += R(238,94,54,22,'#f8fafc') + R(254,90,22,6,'#334155');
  return SVG(s,'#0c2f5e');
}
function myanmar() {
  let s = R(0,0,320,112,'#7c2d12') + R(0,112,320,30,'#431407');
  s += '<path d="M64 112 l64 -56 l64 56 z" fill="#fef3c7"/>' + R(94,96,68,16,'#f59e0b');
  s += '<path d="M214 132 q12 -88 46 -88 q34 0 46 88 z" fill="#dc2626"/>';
  s += '<path d="M232 132 q10 -58 28 -58 q18 0 28 58 z" fill="#fb923c"/>';
  s += '<path d="M246 132 q6 -32 14 -32 q8 0 14 32 z" fill="#fde68a"/>';
  return SVG(s,'#7c2d12');
}
function russia() {
  let s = R(0,0,320,112,'#1f2937') + R(0,112,320,30,'#111827');
  s += R(56,56,30,56,'#b91c1c') + '<path d="M56 56 l15 -18 l15 18 z" fill="#f59e0b"/>';
  s += R(206,52,36,60,'#b91c1c') + '<path d="M206 52 l18 -20 l18 20 z" fill="#f59e0b"/>';
  s += R(118,74,90,38,'#9ca3af') + '<path d="M130 74 q10 -26 20 0 z" fill="#fbbf24"/>';
  for (let i=0;i<6;i++) { const x=24+i*46, y=14+((i*13)%30); s += `<path d="M${x} ${y} l22 6 l-22 6 z" fill="#e5e7eb"/>` + R(x+2,y+4,4,4,'#ef4444'); }
  return SVG(s,'#1f2937');
}
export const SCENES_A: Record<string, () => string> = { taipei, kunar, victoria, myanmar, russia };
