import { PIC, DIG, STATS, UTC, REGION_COLOR, TOTAL, regionCounts, badgeCounts } from './stories.ts';
import { SCENES } from './scenes.ts';
import { mapSvg, PINS } from './map.ts';
const rc = regionCounts(), bc = badgeCounts(), NR = Object.keys(rc).length;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const badge = (b: string) => `<span class="badge b-${b}">${b}</span>`;
const BADGE_LINE = `OFFICIAL ${bc.OFFICIAL} · CONFIRMED ${bc.CONFIRMED} · REPORTED ${bc.REPORTED} · CLAIM ${bc.CLAIM}`;

function topbar() { return `<div class="topbar"><span class="tbL">THE SATURDAY WORLD</span><span class="tbR">${TOTAL} STORIES · ${NR} REGIONS · 10 SCENES · ALL FROM SATURDAY 28 NOVEMBER 2026</span></div>`; }
function dateline() { return `<div class="date">SATURDAY 28 NOVEMBER 2026</div><div class="deck">KMT retains Taipei as nuclear revival passes · Afghan school blast kills 10 · Liberals end Labor rule in Victoria</div>`; }
function numbers() { return `<div class="nums">${STATS.map((s, i) => `<div class="ncell${i < 4 ? ' brd' : ''}"><span class="nbig">${s.num}</span><span class="nlab">${s.lab}</span></div>`).join('')}</div>`; }
function utcbar() { return `<div class="utc"><b>SATURDAY IN UTC</b>${UTC.map(u => `<span>${esc(u)}</span>`).join('<i>·</i>')}</div>`; }

function hero() {
  const h = PIC[0];
  return `<div class="herorow">
  <div class="hcol"><div class="hhead">KMT keeps Taipei<br>as Taiwan votes</div>
  <div class="charttop"><b>22 RACES · UNOFFICIAL COUNT</b></div>
  <div class="seats"><span class="s1">KMT <b>11</b></span><span class="s2">Indep. <b>1</b></span><span class="s3">DPP <b>10</b></span></div>
  <div class="seatbar"><i style="width:50%"></i><i style="width:4.5%"></i><i style="width:45.5%"></i></div>
  <div class="cand"><span>Chiang (KMT) <b>53.7%</b></span><span>Shen (DPP) <b>45.7%</b></span></div>
  <div class="votebar"><i style="width:53.7%"></i><i style="width:45.7%"></i></div>
  <div class="hbody">${esc(h.body)}<span class="hsrc"> · ${esc(h.src)}</span></div>
  <div class="hfoot">${badge('CONFIRMED')}<span class="reg">E. ASIA · POLITICS</span></div></div>
  <div class="artcol"><div class="heart">${SCENES[h.scene]()}</div><div class="cap">VOTE · TAIPEI 101 · 33 PLA AIRCRAFT TRACKED</div></div>
  <div class="mapcol"><div class="maplab">WHERE IT HAPPENED — 10 SCENES · COORD PINS</div><div class="mapbox">${mapSvg()}</div>
  <div class="pins">${PINS.map(p => `<span><b>${p.n}</b>${esc(p.name)}</span>`).join('')}</div></div></div>`;
}

function grid() {
  const cards = PIC.slice(1).map(s => `<div class="card"><div class="cart">${SCENES[s.scene]()}<span class="clab">${s.label}</span></div>
  <div class="chead">${esc(s.head)}</div><div class="cbody">${esc(s.body)}</div><div class="cstat">${esc(s.stat)}</div>
  <div class="cfoot">${badge(s.badge)}<span class="creg" style="color:${REGION_COLOR[s.region]}">${s.n} · ${s.region}</span><span class="csrc">${esc(s.src)}</span></div></div>`).join('');
  return `<div class="secbar"><span>WORLD PICTURE DESK — 9 ILLUSTRATED SCENES · ALL DATED SAT 28 NOV UTC</span><span>ALSO ON SATURDAY — 29 MORE STORIES</span></div><div class="grid">${cards}</div>`;
}

function digest() {
  const it = (d: any) => `<div class="ditem"><span class="dn" style="color:${REGION_COLOR[d.region]}">${d.n}</span> <b>${esc(d.city)}</b> ${esc(d.text)} <span class="dsrc">— ${esc(d.src)}</span></div>`;
  return `<div class="digest"><div class="dcol">${DIG.slice(0, 15).map(it).join('')}</div><div class="dcol">${DIG.slice(15).map(it).join('')}</div></div>`;
}

function bottom() {
  return `<div class="datecheck">Left out — other days' news: Germany, Peru, Kenya (Fri 27); Pacific Archer, Gaza (Thu 26); Spain, Davis Cup (Sun 29); SpaceX (Mon 30); +6 older. Cutoff: end Sat 28 Nov UTC.</div>
  <div class="foot"><div class="flegend"><b>OFFICIAL</b> an authority's word · <b>CONFIRMED</b> 2+ outlets · <b>REPORTED</b> one outlet · <b>CLAIM</b> one side, unverified</div>
  <div class="fcounts">${TOTAL} stories · ${NR} regions · 10 scenes · All art drawn for this edition · BADGES ON SCENES ${BADGE_LINE}</div></div>`;
}

const CSS = `
@font-face{font-family:'Noto Serif';src:url('fonts/NotoSerif-Regular.ttf');font-weight:400}
@font-face{font-family:'Noto Serif';src:url('fonts/NotoSerif-Bold.ttf');font-weight:700}
@font-face{font-family:'Noto Sans';src:url('fonts/NotoSans-Regular.ttf');font-weight:400}
@font-face{font-family:'Noto Sans';src:url('fonts/NotoSans-Bold.ttf');font-weight:700}
*{margin:0;padding:0;box-sizing:border-box}
html,body{background:#f5f1e6}
body{width:1024px;height:1024px;overflow:hidden;font-family:'Noto Serif',serif;color:#111;padding:0 9px;background:#f5f1e6}
.topbar{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid #111;padding:1.5px 0 1px;font-family:'Noto Sans',sans-serif}
.tbL{font-size:10.5px;font-weight:700;letter-spacing:2.6px}
.tbR{font-size:8.4px;letter-spacing:.6px;color:#333}
.date{font-size:62px;line-height:.99;font-weight:700;letter-spacing:-2.3px;text-align:center;padding:1px 0 0;white-space:nowrap}
.deck{font-size:13.4px;font-style:italic;color:#8d1a1a;text-align:center;padding:1px 0 2px;border-bottom:1px solid #b9b2a0;white-space:nowrap}
.nums{display:flex;background:#141b33;color:#fff;height:43px;margin-top:2px}
.ncell{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center}
.ncell.brd{border-right:1px solid #3a4166}
.nbig{font-size:27px;font-weight:700;line-height:1;letter-spacing:.4px}
.nlab{font-family:'Noto Sans',sans-serif;font-size:6.4px;letter-spacing:.8px;text-transform:uppercase;color:#c7cee8;padding-top:2px}
.utc{font-family:'Noto Sans',sans-serif;font-size:8.8px;text-align:center;color:#333;padding:1.5px 0;border-bottom:2px solid #111;white-space:nowrap}
.utc b{letter-spacing:.8px;margin-right:5px}.utc span{margin:0 3px}.utc i{color:#9a9382;font-style:normal}
.herorow{display:flex;gap:9px;padding:1px 0 0}
.hcol{width:412px;flex:none}
.hhead{font-size:45px;line-height:.88;font-weight:700;letter-spacing:-.4px}
.charttop{font-family:'Noto Sans',sans-serif;font-size:7.4px;letter-spacing:.7px;padding:2px 0 1px;color:#333}
.seats{display:flex;font-size:10.2px;gap:8px}.seats b{font-size:12.4px}
.s1 b{color:#1d4ed8}.s2 b{color:#6d28d9}.s3 b{color:#15803d}
.seatbar{display:flex;height:7px;margin:1px 0 2px}.seatbar i{display:block;height:7px}
.seatbar i:nth-child(1){background:#1d4ed8}.seatbar i:nth-child(2){background:#6d28d9}.seatbar i:nth-child(3){background:#15803d}
.cand{display:flex;justify-content:space-between;font-size:9.2px;padding-bottom:1px}
.votebar{display:flex;height:16px;border:1px solid #111}.votebar i{display:block}
.votebar i:nth-child(1){background:#1d4ed8}.votebar i:nth-child(2){background:#c7d2fe}
.hbody{font-size:12.8px;line-height:1.05;padding:2px 0 1px}
.hsrc{color:#444;font-size:11.4px}
.hfoot{display:flex;align-items:center;gap:5px;padding-top:1px}
.badge{font-family:'Noto Sans',sans-serif;font-size:6.5px;font-weight:700;letter-spacing:.8px;padding:1px 3.5px;color:#fff}
.b-CONFIRMED{background:#111}.b-OFFICIAL{background:#0f766e}.b-REPORTED{background:#a16207}.b-CLAIM{background:#9d174d}
.reg{font-family:'Noto Sans',sans-serif;font-size:7.2px;letter-spacing:.6px;color:#444}
.artcol{width:292px;flex:none}
.heart{height:126px;border:1px solid #111;overflow:hidden}
.cap{font-family:'Noto Sans',sans-serif;font-size:6.6px;letter-spacing:.5px;color:#333;padding-top:2px;text-align:center}
.mapcol{flex:1;min-width:0}
.maplab{font-family:'Noto Sans',sans-serif;font-size:6.8px;font-weight:700;letter-spacing:.6px;color:#141b33;padding-bottom:2px}
.mapbox{height:134px;border:2px solid #141b33;overflow:hidden}
.pins{overflow:hidden;padding-top:2px;font-family:'Noto Sans',sans-serif;font-size:6.1px;color:#222;line-height:8.6px}
.pins span{margin-right:2.6px;white-space:nowrap;letter-spacing:-.2px}.pins b{color:#8d1a1a;margin-right:1.5px}
.secbar{display:flex;justify-content:space-between;font-family:'Noto Sans',sans-serif;font-size:7.4px;font-weight:700;letter-spacing:.6px;background:#111;color:#f5f1e6;padding:2px 5px;margin:2px 0}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:2px}
.card{height:122px;border:1px solid #b9b2a0;padding:2px 3px;overflow:hidden;background:#fdfbf4}
.cart{height:23px;overflow:hidden;position:relative}
.clab{position:absolute;left:2px;bottom:1px;font-family:'Noto Sans',sans-serif;font-size:5.6px;font-weight:700;letter-spacing:.9px;color:#fff;background:#111a;padding:0 2px}
.chead{font-size:17.6px;font-weight:700;line-height:1.05;letter-spacing:-.2px;padding-top:1px;white-space:nowrap}
.cbody{font-size:13px;line-height:1.1;padding-top:1px;height:46px;overflow:hidden}
.cstat{font-size:12.4px;font-weight:700;color:#8d1a1a;padding-top:1px;white-space:nowrap}
.cfoot{display:flex;align-items:center;gap:3px;padding-top:1px}
.creg{font-family:'Noto Sans',sans-serif;font-size:6.4px;font-weight:700;letter-spacing:.3px}
.csrc{font-family:'Noto Sans',sans-serif;font-size:6.4px;color:#444;margin-left:auto;white-space:nowrap}
.digest{display:flex;gap:8px;margin-top:1px}
.dcol{flex:1;min-width:0}
.ditem{font-size:13.8px;line-height:14.9px;height:14.9px;white-space:nowrap;overflow:hidden;color:#111}
.dn{font-family:'Noto Sans',sans-serif;font-size:12px;font-weight:700}
.dsrc{color:#444;font-size:12.2px}
.datecheck{font-size:12px;color:#111;padding:1px 20px 1px 0;white-space:nowrap;border-top:2px solid #111;margin-top:1px}
.foot{display:flex;justify-content:space-between;gap:8px;font-family:'Noto Sans',sans-serif;font-size:7.2px;color:#222;padding:1px 20px 1px 0}
.flegend b{color:#111}.fcounts{white-space:nowrap;color:#333}
`;

const MEASURE = `<script>
window.addEventListener('load',function(){setTimeout(function(){
const q=s=>document.querySelectorAll(s);
const box=e=>{const r=e.getBoundingClientRect();return{w:Math.round(r.width*10)/10,h:Math.round(r.height*10)/10,l:Math.round(r.left),r:Math.round(r.right),t:Math.round(r.top),b:Math.round(r.bottom)};};
const txtw=e=>{const r2=document.createRange();r2.selectNodeContents(e);return Math.round(r2.getBoundingClientRect().width*10)/10;};
const hh=q('.hhead')[0];
const rg=document.createRange();rg.selectNodeContents(hh);const lines=[...rg.getClientRects()].map(r=>Math.round(r.width*10)/10);
const heads=[...q('.chead')].map(e=>({t:e.textContent.slice(0,26),len:txtw(e),cw:e.clientWidth,h:Math.round(e.getBoundingClientRect().height)}));
const headSW=[...q('.chead')].map(e=>e.scrollWidth);
const bodies=[...q('.cbody')].map(e=>({sh:e.scrollHeight,ch:e.clientHeight,lines:Math.round(e.scrollHeight/(13*1.1))}));
const dits=[...q('.ditem')].map(e=>({len:txtw(e),cw:e.clientWidth,h:Math.round(e.getBoundingClientRect().height)}));
const dc=q('.datecheck')[0];const rg2=document.createRange();rg2.selectNodeContents(dc);const dcl=[...rg2.getClientRects()].length;const dcr=rg2.getBoundingClientRect();
const m={sw:document.documentElement.scrollWidth,sh:document.documentElement.scrollHeight,bsw:document.body.scrollWidth,bsh:document.body.scrollHeight,ovf:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>1024.4).map(e=>({c:String(e.className||e.tagName),r:Math.round(e.getBoundingClientRect().right),l:Math.round(e.getBoundingClientRect().left),t:(e.textContent||'').slice(0,30)})),maxR:[...document.querySelectorAll('body *')].reduce((a,e)=>{const r=e.getBoundingClientRect();return r.right>a.r?{r:Math.round(r.right*10)/10,c:String(e.className||e.tagName)}:a;},{r:0,c:''}),maxB:[...document.querySelectorAll('body *')].reduce((a,e)=>{const r=e.getBoundingClientRect();return r.bottom>a.b?{b:Math.round(r.bottom*10)/10,c:String(e.className||e.tagName)}:a;},{b:0,c:''}),hero:box(hh),heroLines:lines,heads:heads,headSW:headSW,bodies:bodies,dits:dits,
dc:box(dc),dclines:dcl,dcTextRight:Math.round(dcr.right),dcRightMargin:1024-Math.round(dcr.right),
datew:txtw(q('.date')[0]),deckw:txtw(q('.deck')[0]),deckcw:q('.deck')[0].clientWidth,tbRw:txtw(q('.tbR')[0]),utcw:txtw(q('.utc')[0]),utccw:q('.utc')[0].clientWidth,
cells:[...q('.ncell')].map(box),nbig:getComputedStyle(q('.nbig')[0]).fontSize,nlab:getComputedStyle(q('.nlab')[0]).fontSize,
map:box(q('.mapbox')[0]),date:box(q('.date')[0]),datefs:getComputedStyle(q('.date')[0]).fontSize,
nums:box(q('.nums')[0]),herorow:box(q('.herorow')[0]),grid:box(q('.grid')[0]),digest:box(q('.digest')[0]),foot:box(q('.foot')[0]),pins:box(q('.pins')[0]),
dn:getComputedStyle(q('.dn')[0]).fontSize,dnw:getComputedStyle(q('.dn')[0]).fontWeight,bodyCol:getComputedStyle(q('.ditem')[0]).color,srcCol:getComputedStyle(q('.dsrc')[0]).color,
cardfs:getComputedStyle(q('.chead')[0]).fontSize,bodyfs:getComputedStyle(q('.cbody')[0]).fontSize,dcfs:getComputedStyle(dc).fontSize,footw:txtw(q('.fcounts')[0]),footcw:q('.fcounts')[0].clientWidth};
document.title='M'+JSON.stringify(m)+'M';
},500);});
</script>`;

export function buildHtml() { return `<!doctype html><html><head><meta charset="utf-8"><title>page</title><style>${CSS}</style></head><body>
${topbar()}${dateline()}${numbers()}${utcbar()}${hero()}${grid()}${digest()}${bottom()}${MEASURE}
</body></html>`; }
export { rc, bc, NR };
