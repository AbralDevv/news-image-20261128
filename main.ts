// THE SATURDAY WORLD — Saturday, 28 November 2026 (rev12)
// Clean-room standalone Node 22+ renderer (stdlib only: node:fs, node:path, node:zlib)
// Outputs deterministic 1024x1024 lossless RGB8 PNG (Color Type 2) to $MAKEFUN_OUTPUT_DIR/entry.png
// Option A architecture: 13 illustrated scenes (1 Hero + 4x3 Grid) + tall leader-line World Map + 27-story Digest = 40 stories.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// ============================================================================
// 1. TYPES & DETERMINISTIC PRNG
// ============================================================================

type RGB = readonly [number, number, number];
type Pt = readonly [number, number];
type Poly = readonly Pt[];
type Tier = 'OFFICIAL' | 'CONFIRMED' | 'REPORTED' | 'CLAIM';
type FaceKind = 'SERIF' | 'SANS_BOLD' | 'SANS_REG';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface HeroStory {
  id: string;
  pin: number;
  region: string;
  beat: string;
  tier: Tier;
  sources: string;
  timeLabel: string;
  headline: readonly [string, string];
  dek: string;
  calloutLead: string;
  calloutBody: string;
  seatSummary: string;
  lat: number;
  lon: number;
  mapLabel: string;
  labelDx: number;
  labelDy: number;
}

interface SceneStory {
  id: string;
  pin: number;
  region: string;
  beat: string;
  tier: Tier;
  sources: string;
  timeLabel: string;
  headline: readonly [string, string];
  dek: string;
  calloutLead: string;
  calloutBody: string;
  artKey: string;
  lat: number;
  lon: number;
  mapLabel: string;
  labelDx: number;
  labelDy: number;
}

interface DigestStory {
  id: string;
  region: string;
  beat: string;
  lead: string;
  text: string;
  sources: string;
  utc?: string;
}

interface GlyphLayers {
  adv: number;
  solids: Poly[];
  holes: Poly[];
  afterSolids: Poly[];
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  const k = clamp(t, 0, 1);
  return [
    Math.round(lerp(a[0], b[0], k)),
    Math.round(lerp(a[1], b[1], k)),
    Math.round(lerp(a[2], b[2], k)),
  ];
}

// ============================================================================
// 2. CURATED BROADSHEET PALETTE ("THE SATURDAY WORLD")
// ============================================================================

const PAL = {
  paper: [247, 242, 232] as RGB,
  paperWarm: [241, 234, 220] as RGB,
  cardBg: [252, 249, 243] as RGB,
  ink: [24, 23, 21] as RGB,
  inkSoft: [54, 51, 46] as RGB,
  inkMuted: [96, 90, 82] as RGB,
  rule: [198, 189, 173] as RGB,
  ruleDark: [58, 54, 48] as RGB,
  ruleLight: [222, 214, 199] as RGB,
  crimson: [166, 43, 34] as RGB,
  crimsonDark: [132, 30, 24] as RGB,
  crimsonTint: [247, 233, 229] as RGB,
  steel: [39, 77, 108] as RGB,
  steelLight: [78, 121, 155] as RGB,
  steelTint: [232, 240, 246] as RGB,
  olive: [54, 102, 72] as RGB,
  oliveLight: [82, 134, 98] as RGB,
  ochre: [176, 112, 34] as RGB,
  gold: [214, 162, 58] as RGB,
  white: [255, 255, 255] as RGB,
  mapOcean: [223, 233, 238] as RGB,
  mapOceanDeep: [212, 224, 231] as RGB,
  mapGrid: [200, 214, 222] as RGB,
  mapLand: [215, 207, 190] as RGB,
  mapLandEdge: [168, 158, 140] as RGB,
};

const TIER_STYLE: Record<Tier, { bg: RGB; fg: RGB; label: string }> = {
  OFFICIAL: { bg: PAL.steel, fg: PAL.white, label: 'OFFICIAL' },
  CONFIRMED: { bg: PAL.olive, fg: PAL.white, label: 'CONFIRMED' },
  REPORTED: { bg: PAL.ochre, fg: PAL.white, label: 'REPORTED' },
  CLAIM: { bg: PAL.crimson, fg: PAL.white, label: 'CLAIM' },
};

// ============================================================================
// 3. EDITION DATA — 40 VERIFIED SATURDAY 28 NOVEMBER 2026 STORIES
//    Option A: 13 illustrated scenes (1 Hero + 12 Grid) + 27 Digest = 40
// ============================================================================

const HERO_STORY: HeroStory = {
  id: 'H1',
  pin: 1,
  region: 'E. ASIA',
  beat: 'Politics',
  tier: 'CONFIRMED',
  sources: 'Focus Taiwan/CNA • AP',
  timeLabel: '08:00 UTC (polls close)',
  headline: ['KMT keeps Taipei', 'as Taiwan votes'],
  dek: 'Prop. 22 nuclear revival passes (~62%); Taipei says 33 PLA aircraft & 8 ships near island.',
  calloutLead: '53.7% Chiang:',
  calloutBody: 'DPP doubles 2022 tally & flips Taichung; Prop. 22 ends nuclear-free policy amid AI power demand.',
  seatSummary: 'KMT 11 • Indep. 1 • DPP 10',
  lat: 25.03,
  lon: 121.56,
  mapLabel: 'Taipei',
  labelDx: 15,
  labelDy: 3,
};

const SCENE_STORIES: readonly SceneStory[] = [
  {
    id: 'G1',
    pin: 2,
    region: 'S. ASIA',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    sources: 'AP • SCMP',
    timeLabel: '≈05:30 UTC',
    headline: ['Afghan school', 'blast kills 10'],
    dek: 'Officials say mining explosives depot erupted beside Asadabad school; mostly kids hit.',
    calloutLead: '10 dead, 110 hurt:',
    calloutBody: 'Classrooms fell; officials blame depot neglect & open probe.',
    artKey: 'kunar',
    lat: 34.87,
    lon: 71.15,
    mapLabel: 'Kunar',
    labelDx: 13,
    labelDy: -11,
  },
  {
    id: 'G2',
    pin: 3,
    region: 'OCEANIA',
    beat: 'Politics',
    tier: 'CONFIRMED',
    sources: 'The Guardian • ABC',
    timeLabel: '09:30 UTC',
    headline: ['Liberals win', 'Victoria vote'],
    dek: 'Coalition ends 12-yr Labor rule; Jess Wilson set to lead state.',
    calloutLead: '12-yr Labor end:',
    calloutBody: '1st elected woman premier; Ben Carroll loses Niddrie.',
    artKey: 'victoria',
    lat: -37.81,
    lon: 144.96,
    mapLabel: 'Melbourne',
    labelDx: -16,
    labelDy: 5,
  },
  {
    id: 'G3',
    pin: 4,
    region: 'SE ASIA',
    beat: 'Conflict',
    tier: 'REPORTED',
    sources: 'The Guardian',
    timeLabel: 'SAT 28 NOV',
    headline: ['Myanmar wedding', 'strike kills ~20'],
    dek: 'Group says airstrike hits displaced wedding at Moe Bye; 40+ hurt.',
    calloutLead: '40+ wounded:',
    calloutBody: 'Witnesses say displaced families & kids hit in southern Shan.',
    artKey: 'myanmar',
    lat: 19.90,
    lon: 97.10,
    mapLabel: 'Moe Bye',
    labelDx: -7,
    labelDy: 14,
  },
  {
    id: 'G4',
    pin: 5,
    region: 'E. EUR',
    beat: 'Conflict',
    tier: 'CLAIM',
    sources: 'CBS News',
    timeLabel: 'SAT 28 NOV',
    headline: ['Russia: 1,246', 'drones downed'],
    dek: '123 near Moscow; Moscow calls it a record. Strikes also hit Ukraine.',
    calloutLead: '1,246 drones:',
    calloutBody: 'Kyiv has not confirmed count; reports hits on Russian oil sites.',
    artKey: 'russia',
    lat: 55.76,
    lon: 37.62,
    mapLabel: 'Moscow',
    labelDx: -17,
    labelDy: -2,
  },
  {
    id: 'G5',
    pin: 6,
    region: 'M. EAST',
    beat: 'Conflict',
    tier: 'CLAIM',
    sources: 'Xinhua',
    timeLabel: 'SAT 28 NOV',
    headline: ['Saudi says', 'missile downed'],
    dek: 'Riyadh intercept; Xinhua: retaliation hits Sanaa & Mokha plant.',
    calloutLead: '15 hurt in Sanaa:',
    calloutBody: 'Houthi media cite capital casualties & Mokha power plant fire.',
    artKey: 'saudi',
    lat: 24.71,
    lon: 46.68,
    mapLabel: 'Riyadh',
    labelDx: 11,
    labelDy: 13,
  },
  {
    id: 'G6',
    pin: 7,
    region: 'LATAM',
    beat: 'Diplomacy',
    tier: 'OFFICIAL',
    sources: 'ITLOS',
    timeLabel: 'SAT 28 NOV',
    headline: ['Sea court denies', 'oil halt'],
    dek: 'Tribunal rejects Argentina bid to halt Falklands offshore oil.',
    calloutLead: '18-3 ruling:',
    calloutBody: 'Cites UNCLOS sovereignty limit; UK Sea Lion drilling proceeds.',
    artKey: 'itlos',
    lat: -51.70,
    lon: -57.85,
    mapLabel: 'Falklands',
    labelDx: 18,
    labelDy: -1,
  },
  {
    id: 'G7',
    pin: 8,
    region: 'N. AMER',
    beat: 'Disaster',
    tier: 'OFFICIAL',
    sources: 'USGS',
    timeLabel: '17:30 UTC',
    headline: ['M5.0 quake hits', 'Los Angeles'],
    dek: 'Offshore Manhattan Beach 17:30 UTC; brief LAX checks, no tsunami.',
    calloutLead: 'M4.5 aftershock:',
    calloutBody: 'Dozens followed ShakeAlert; strongest L.A. quake in 12 yrs.',
    artKey: 'la',
    lat: 33.88,
    lon: -118.41,
    mapLabel: 'L.A.',
    labelDx: 11,
    labelDy: 13,
  },
  {
    id: 'G8',
    pin: 9,
    region: 'E. EUR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    sources: 'AFP • Arab News',
    timeLabel: 'SAT 28 NOV',
    headline: ['Tbilisi rally', 'draws thousands'],
    dek: 'Pro-EU rally marks 2 yrs since Georgia shelved accession talks.',
    calloutLead: '3 march columns:',
    calloutBody: 'Opposition faces court ban bid; Zourabichvili backed rally.',
    artKey: 'tbilisi',
    lat: 41.72,
    lon: 44.79,
    mapLabel: 'Tbilisi',
    labelDx: 10,
    labelDy: -15,
  },
  {
    id: 'G10',
    pin: 10,
    region: 'W. EUR',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    sources: 'AP • AFP',
    timeLabel: 'SAT 28 NOV',
    headline: ['1,200+ migrants', 'reach Crete'],
    dek: '1,200+ reach Crete & Gavdos from Libya; 2 dead in crossings.',
    calloutLead: '41 rescued off Gavdos:',
    calloutBody: 'Frontex & Greek crews aided boats; shelters strained.',
    artKey: 'crete',
    lat: 35.24,
    lon: 24.81,
    mapLabel: 'Crete',
    labelDx: -19,
    labelDy: 8,
  },
  {
    id: 'G11',
    pin: 11,
    region: 'LATAM',
    beat: 'Culture',
    tier: 'CONFIRMED',
    sources: 'CONMEBOL • FIFA',
    timeLabel: '20:00 UTC',
    headline: ['Palmeiras lift', 'Libertadores'],
    dek: "Sosa 52' winner beats Estudiantes 1-0 in Montevideo for 4th title.",
    calloutLead: 'Brazil leads 26-25:',
    calloutBody: 'Breaks 25-25 all-time title tie with Argentina.',
    artKey: 'copa',
    lat: -34.90,
    lon: -56.16,
    mapLabel: 'Montevideo',
    labelDx: 17,
    labelDy: -6,
  },
  {
    id: 'F1',
    pin: 12,
    region: 'S.S. AFR',
    beat: 'Culture',
    tier: 'OFFICIAL',
    sources: 'The Presidency SA',
    timeLabel: 'SAT 28 NOV',
    headline: ['S. Africa holds', 'state funeral'],
    dek: 'Mlambo-Ngcuka honoured in Eastern Cape; Ramaphosa eulogy.',
    calloutLead: 'Aged 71, 1st woman DP:',
    calloutBody: 'Ex-UN Women chief buried with Category 2 rites.',
    artKey: 'sa_funeral',
    lat: -32.50,
    lon: 27.50,
    mapLabel: 'E. Cape',
    labelDx: 16,
    labelDy: 4,
  },
  {
    id: 'F3',
    pin: 13,
    region: 'N. AMER',
    beat: 'Culture',
    tier: 'CONFIRMED',
    sources: 'AP • CBS',
    timeLabel: '13:30 UTC',
    headline: ["Macy's 100th", 'parade rolls'],
    dek: 'First storm delay; NYC 2.5-mi route rolls Saturday.',
    calloutLead: '28 floats, 100 balloons:',
    calloutBody: 'Clear skies after delay; Gaynor & LL Cool J on route.',
    artKey: 'macys',
    lat: 40.76,
    lon: -73.98,
    mapLabel: 'New York',
    labelDx: 16,
    labelDy: -4,
  },
];

// 27 Digest stories = 24 original digest briefs + 3 moved scenes (Algeria, Netanyahu, Tiangong)
// Zero badge pills, zero repeated 'Sat' rail; verified full outlet names.
const DIGEST_STORIES: readonly DigestStory[] = [
  // Column 1 (9 rows)
  { id: 'D1', region: 'N. AFR', beat: 'Politics', lead: 'Algeria', text: '24M vote in 1,541 communes; 34.52% turnout', sources: 'Africanews · APS' },
  { id: 'D2', region: 'M. EAST', beat: 'Politics', lead: 'Israel', text: 'Netanyahu offers Eisenkot 1st PM term in unity bid', sources: 'The Guardian' },
  { id: 'D3', region: 'S. ASIA', beat: 'Tech', lead: 'Tiangong', text: 'Pakistan PM calls astronaut Zeeshan Ali in orbit', sources: 'AP' },
  { id: 'W1', region: 'SE ASIA', beat: 'Health', lead: 'Jakarta', text: 'Prabowo opens 23-storey robotic cardiac centre', sources: 'Kompas · Antara' },
  { id: 'W2', region: 'SE ASIA', beat: 'Climate', lead: 'Thailand', text: 'Mining chemical ban curbs Myanmar arsenic risk', sources: 'Bangkok Post · Nation' },
  { id: 'W3', region: 'S.S. AFR', beat: 'Health', lead: 'Somalia', text: '1.4M kids polio drive across 30 districts', sources: 'Somalia MoH' },
  { id: 'W4', region: 'N. AMER', beat: 'Culture', lead: 'Football', text: 'Canada beats Panama 4-0 for WC & LA28', sources: 'Concacaf · AP' },
  { id: 'W5', region: 'W. EUR', beat: 'Trade', lead: 'EU Trade', text: 'Delays hybrid CO2 utility factor rule to 2030', sources: 'Reuters' },
  { id: 'W6', region: 'E. ASIA', beat: 'Tech', lead: 'S. Korea', text: 'Breaks ground on 2.4GW AI data hub', sources: 'Korea Herald · Chosun' },

  // Column 2 (9 rows)
  { id: 'W7', region: 'W. EUR', beat: 'Culture', lead: 'Brentford', text: 'routs Man Utd 4-0 at Old Trafford', sources: 'NBC Sports · Al Jazeera' },
  { id: 'W8', region: 'W. EUR', beat: 'Politics', lead: 'Paris', text: 'Thousands march against femicide & violence', sources: 'AFP' },
  { id: 'W9', region: 'GLOBAL', beat: 'Economy', lead: 'Bitcoin', text: 'Slips under $60K (~$59.5K) amid liquidations', sources: 'Eurasia Biz · Opening Bell' },
  { id: 'W10', region: 'E. EUR', beat: 'Politics', lead: 'Tirana', text: 'Protests turn violent; 30+ hurt', sources: 'Washington Post · LA Times' },
  { id: 'W11', region: 'E. ASIA', beat: 'Disaster', lead: 'Kamchatka', text: 'Deep M6.7 quake strikes Russia', sources: 'USGS', utc: '13:15 UTC' },
  { id: 'W12', region: 'M. EAST', beat: 'Economy', lead: 'Iran', text: 'Rial plunges to record ~2.99M/$1', sources: 'Reuters · Arab News' },
  { id: 'W13', region: 'M. EAST', beat: 'Culture', lead: 'Qatar GP', text: 'Russell takes Lusail pole', sources: 'Formula 1 · Motorsport.com' },
  { id: 'W14', region: 'S. ASIA', beat: 'Health', lead: 'WHO', text: 'Urges measles action in S. & SE Asia', sources: 'WHO' },
  { id: 'W15', region: 'SE ASIA', beat: 'Climate', lead: 'SE Asia', text: 'KL floods; Thai 14-province warning', sources: 'Malay Mail · The Star' },

  // Column 3 (9 rows)
  { id: 'W16', region: 'SE ASIA', beat: 'Trade', lead: 'Vietnam', text: 'Mekong summits back Smart Dry Port', sources: 'VNA · VietnamNet' },
  { id: 'W17', region: 'S. ASIA', beat: 'Politics', lead: 'Rahul Gandhi', text: 'slams BJP delimitation bill', sources: 'The Hindu · Indian Express' },
  { id: 'W18', region: 'N. AFR', beat: 'Diplomacy', lead: 'Sudan', text: 'Army chief accuses 4 neighbours of aiding RSF', sources: 'Sudan Tribune' },
  { id: 'W19', region: 'LATAM', beat: 'Diplomacy', lead: 'Albanese', text: 'UN rapporteur leaves Costa Rica (50h bar)', sources: 'AP · Al-Monitor' },
  { id: 'W20', region: 'OCEANIA', beat: 'Climate', lead: 'Flinders', text: 'Bushfire burns Sat: 16,134 ha; rain hits crews', sources: 'AAP · The Guardian' },
  { id: 'W21', region: 'OCEANIA', beat: 'Culture', lead: 'All Blacks', text: 'beat England 26-8 at Twickenham', sources: 'The Guardian · CNA', utc: '16:40 UTC' },
  { id: 'W22', region: 'N. AMER', beat: 'Economy', lead: 'Small Business Sat', text: '88% of Americans plan to shop small', sources: 'Amex · SBA' },
  { id: 'W23', region: 'GLOBAL', beat: 'Culture', lead: 'Chess', text: 'Gukesh vs Sindarov level 2-2 in Geneva', sources: 'The Guardian' },
  { id: 'W24', region: 'W. EUR', beat: 'Tech', lead: 'UK DWP', text: 'Confirms cyberattack Sat; portals down, pay ok', sources: 'UK DWP · The Times' },
];

const UTC_NODES: readonly { time: string; label: string }[] = [
  { time: '≈05:30', label: 'Kunar blast' },
  { time: '08:00', label: 'Taiwan polls close' },
  { time: '09:30', label: 'Victoria concession' },
  { time: '13:30', label: "Macy's parade" },
  { time: '17:30', label: 'LA quake' },
  { time: '20:00', label: 'Libertadores kick-off' },
];

interface EditionTally {
  stories: number;
  regions: Map<string, number>;
  beats: Map<string, number>;
  scenes: number;
  sourced: number;
  official: number;
  confirmed: number;
  reported: number;
  claim: number;
  maxBeatPct: number;
}

function tallyEdition(): EditionTally {
  const regions = new Map<string, number>();
  const beats = new Map<string, number>();
  let official = 0;
  let confirmed = 0;
  let reported = 0;
  let claim = 0;
  let sourced = 0;

  const addMeta = (r: string, b: string, s: string) => {
    regions.set(r, (regions.get(r) ?? 0) + 1);
    beats.set(b, (beats.get(b) ?? 0) + 1);
    if (s.trim().length > 0) sourced++;
  };
  const addTier = (t: Tier) => {
    if (t === 'OFFICIAL') official++;
    else if (t === 'CONFIRMED') confirmed++;
    else if (t === 'REPORTED') reported++;
    else claim++;
  };

  addMeta(HERO_STORY.region, HERO_STORY.beat, HERO_STORY.sources);
  addTier(HERO_STORY.tier);
  for (const s of SCENE_STORIES) {
    addMeta(s.region, s.beat, s.sources);
    addTier(s.tier);
  }
  for (const d of DIGEST_STORIES) {
    addMeta(d.region, d.beat, d.sources);
  }

  const stories = 1 + SCENE_STORIES.length + DIGEST_STORIES.length;
  let maxBeat = 0;
  for (const v of beats.values()) if (v > maxBeat) maxBeat = v;
  return {
    stories,
    regions,
    beats,
    scenes: 1 + SCENE_STORIES.length,
    sourced,
    official,
    confirmed,
    reported,
    claim,
    maxBeatPct: (maxBeat / stories) * 100,
  };
}

// ============================================================================
// 4. 2D RGB PIXEL CANVAS WITH SCANLINE RASTERIZATION & CLIPPING
// ============================================================================

class PixelBoard {
  readonly w: number;
  readonly h: number;
  readonly buf: Uint8Array;
  private clipRect: Rect;

  constructor(w: number, h: number, fill: RGB) {
    this.w = w;
    this.h = h;
    this.buf = new Uint8Array(w * h * 3);
    this.clipRect = { x: 0, y: 0, w, h };
    for (let i = 0; i < this.buf.length; i += 3) {
      this.buf[i] = fill[0];
      this.buf[i + 1] = fill[1];
      this.buf[i + 2] = fill[2];
    }
  }

  setClip(r: Rect | null): void {
    if (!r) {
      this.clipRect = { x: 0, y: 0, w: this.w, h: this.h };
      return;
    }
    const x0 = clamp(Math.floor(r.x), 0, this.w);
    const y0 = clamp(Math.floor(r.y), 0, this.h);
    const x1 = clamp(Math.ceil(r.x + r.w), 0, this.w);
    const y1 = clamp(Math.ceil(r.y + r.h), 0, this.h);
    this.clipRect = { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
  }

  blendPx(x: number, y: number, col: RGB, alpha: number): void {
    const c = this.clipRect;
    if (x < c.x || x >= c.x + c.w || y < c.y || y >= c.y + c.h || alpha <= 0) return;
    // Clean 4-level quantized coverage AA: razor-sharp print edges + crisp lossless PNG compression
    const qAlpha = Math.round(clamp(alpha, 0, 1) * 4) / 4;
    if (qAlpha <= 0) return;
    const idx = (y * this.w + x) * 3;
    if (qAlpha >= 0.996) {
      this.buf[idx] = col[0];
      this.buf[idx + 1] = col[1];
      this.buf[idx + 2] = col[2];
      return;
    }
    const inv = 1 - qAlpha;
    this.buf[idx] = Math.round(this.buf[idx] * inv + col[0] * qAlpha);
    this.buf[idx + 1] = Math.round(this.buf[idx + 1] * inv + col[1] * qAlpha);
    this.buf[idx + 2] = Math.round(this.buf[idx + 2] * inv + col[2] * qAlpha);
  }

  fillRect(x: number, y: number, w: number, h: number, col: RGB, alpha = 1): void {
    const c = this.clipRect;
    const x0 = Math.max(c.x, Math.floor(x));
    const y0 = Math.max(c.y, Math.floor(y));
    const x1 = Math.min(c.x + c.w, Math.ceil(x + w));
    const y1 = Math.min(c.y + c.h, Math.ceil(y + h));
    if (x1 <= x0 || y1 <= y0 || alpha <= 0) return;
    const fx0 = x;
    const fx1 = x + w;
    const fy0 = y;
    const fy1 = y + h;
    for (let py = y0; py < y1; py++) {
      const cy = clamp(Math.min(py + 1, fy1) - Math.max(py, fy0), 0, 1);
      if (cy <= 0) continue;
      for (let px = x0; px < x1; px++) {
        const cx = clamp(Math.min(px + 1, fx1) - Math.max(px, fx0), 0, 1);
        const a = cx * cy * alpha;
        if (a > 0.004) this.blendPx(px, py, col, a);
      }
    }
  }

  fillGradV(x: number, y: number, w: number, h: number, top: RGB, bot: RGB, steps = 10): void {
    const qSteps = Math.min(steps, 10);
    const c = this.clipRect;
    const x0 = Math.max(c.x, Math.floor(x));
    const y0 = Math.max(c.y, Math.floor(y));
    const x1 = Math.min(c.x + c.w, Math.ceil(x + w));
    const y1 = Math.min(c.y + c.h, Math.ceil(y + h));
    if (x1 <= x0 || y1 <= y0 || h <= 0) return;
    for (let py = y0; py < y1; py++) {
      const rawT = clamp((py + 0.5 - y) / h, 0, 1);
      const qT = qSteps > 1 ? Math.round(rawT * (qSteps - 1)) / (qSteps - 1) : rawT;
      const col = mixRgb(top, bot, qT);
      for (let px = x0; px < x1; px++) {
        this.blendPx(px, py, col, 1);
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, col: RGB, t = 1, alpha = 1): void {
    this.fillRect(x, y, w, t, col, alpha);
    this.fillRect(x, y + h - t, w, t, col, alpha);
    this.fillRect(x, y + t, t, Math.max(0, h - 2 * t), col, alpha);
    this.fillRect(x + w - t, y + t, t, Math.max(0, h - 2 * t), col, alpha);
  }

  fillRoundRect(x: number, y: number, w: number, h: number, r: number, col: RGB, alpha = 1): void {
    const rad = clamp(r, 0, Math.min(w, h) * 0.5);
    if (rad <= 0.4) {
      this.fillRect(x, y, w, h, col, alpha);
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
        const a = lerp(a0, a1, i / segs);
        pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
      }
    }
    this.fillPoly(pts, col, alpha);
  }

  fillCircle(cx: number, cy: number, r: number, col: RGB, alpha = 1): void {
    const c = this.clipRect;
    const x0 = Math.max(c.x, Math.floor(cx - r - 1));
    const y0 = Math.max(c.y, Math.floor(cy - r - 1));
    const x1 = Math.min(c.x + c.w, Math.ceil(cx + r + 1));
    const y1 = Math.min(c.y + c.h, Math.ceil(cy + r + 1));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const d = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
        const cov = clamp(r + 0.5 - d, 0, 1);
        if (cov > 0.005) this.blendPx(px, py, col, cov * alpha);
      }
    }
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, col: RGB, alpha = 1): void {
    const steps = Math.max(16, Math.round(Math.max(rx, ry) * 1.8));
    const pts: Pt[] = [];
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
    this.fillPoly(pts, col, alpha);
  }

  drawLine(x0: number, y0: number, x1: number, y1: number, width: number, col: RGB, alpha = 1): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) {
      this.fillCircle(x0, y0, width * 0.5, col, alpha);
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
      col,
      alpha
    );
  }

  strokePoly(pts: Poly, width: number, col: RGB, closed = true, alpha = 1): void {
    if (pts.length < 2) return;
    const n = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      this.drawLine(a[0], a[1], b[0], b[1], width, col, alpha);
    }
  }

  // Analytical horizontal scanline polygon fill with 4x vertical supersampling
  fillPoly(pts: Poly, col: RGB, alpha = 1, ss = 4): void {
    if (pts.length < 3 || alpha <= 0) return;
    const c = this.clipRect;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of pts) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const yStart = Math.max(c.y, Math.floor(minY));
    const yEnd = Math.min(c.y + c.h, Math.ceil(maxY));
    if (yEnd <= yStart) return;

    const xs: number[] = [];
    const invSs = 1 / ss;
    const n = pts.length;
    for (let py = yStart; py < yEnd; py++) {
      const rowCov = new Map<number, number>();
      for (let s = 0; s < ss; s++) {
        const sy = py + (s + 0.5) * invSs;
        xs.length = 0;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const y1 = pts[j][1];
          const y2 = pts[i][1];
          if ((y1 <= sy && y2 > sy) || (y2 <= sy && y1 > sy)) {
            const t = (sy - y1) / (y2 - y1);
            xs.push(pts[j][0] + t * (pts[i][0] - pts[j][0]));
          }
        }
        if (xs.length < 2) continue;
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const lx = Math.max(c.x, xs[k]);
          const rx = Math.min(c.x + c.w, xs[k + 1]);
          if (rx <= lx) continue;
          const px0 = Math.floor(lx);
          const px1 = Math.ceil(rx);
          for (let px = px0; px < px1; px++) {
            const cov = Math.min(px + 1, rx) - Math.max(px, lx);
            rowCov.set(px, (rowCov.get(px) ?? 0) + cov * invSs);
          }
        }
      }
      for (const [px, cov] of rowCov) {
        if (cov > 0.005) this.blendPx(px, py, col, cov * alpha);
      }
    }
  }

  // Exact 3-layer boolean scanline rasterizer for closed-contour glyphs:
  // coverage = (UNION(solids) \ UNION(holes)) UNION UNION(afterSolids)
  fillGlyphPolys(
    solids: Poly[],
    holes: Poly[],
    afterSolids: Poly[],
    col: RGB,
    alpha = 1
  ): void {
    const c = this.clipRect;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const list of [solids, afterSolids]) {
      for (const poly of list) {
        for (const [, y] of poly) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    const yStart = Math.max(c.y, Math.floor(minY));
    const yEnd = Math.min(c.y + c.h, Math.ceil(maxY));
    if (yEnd <= yStart) return;

    const ss = 4;
    const invSs = 0.25;
    const scanIntervals = (polys: Poly[], sy: number): [number, number][] => {
      const spans: [number, number][] = [];
      for (const pts of polys) {
        const n = pts.length;
        if (n < 3) continue;
        const xs: number[] = [];
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const y1 = pts[j][1];
          const y2 = pts[i][1];
          if ((y1 <= sy && y2 > sy) || (y2 <= sy && y1 > sy)) {
            xs.push(pts[j][0] + ((sy - y1) / (y2 - y1)) * (pts[i][0] - pts[j][0]));
          }
        }
        if (xs.length < 2) continue;
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          if (xs[k + 1] > xs[k]) spans.push([xs[k], xs[k + 1]]);
        }
      }
      return mergeSpans(spans);
    };

    for (let py = yStart; py < yEnd; py++) {
      const rowCov = new Map<number, number>();
      for (let s = 0; s < ss; s++) {
        const sy = py + (s + 0.5) * invSs;
        let spans = scanIntervals(solids, sy);
        if (holes.length > 0 && spans.length > 0) {
          const hSpans = scanIntervals(holes, sy);
          if (hSpans.length > 0) spans = subtractSpans(spans, hSpans);
        }
        if (afterSolids.length > 0) {
          const aSpans = scanIntervals(afterSolids, sy);
          if (aSpans.length > 0) spans = mergeSpans([...spans, ...aSpans]);
        }
        for (const [a, b] of spans) {
          const lx = Math.max(c.x, a);
          const rx = Math.min(c.x + c.w, b);
          if (rx <= lx) continue;
          const px0 = Math.floor(lx);
          const px1 = Math.ceil(rx);
          for (let px = px0; px < px1; px++) {
            const cov = Math.min(px + 1, rx) - Math.max(px, lx);
            rowCov.set(px, (rowCov.get(px) ?? 0) + cov * invSs);
          }
        }
      }
      for (const [px, cov] of rowCov) {
        if (cov > 0.008) this.blendPx(px, py, col, cov * alpha);
      }
    }
  }

  // Subtle laid-newsprint tactile paper finish (deterministic, low-amplitude, crisp print look)
  applyNewsprintGrain(seed: number): void {
    const rng = makeRng(seed);
    for (let y = 0; y < this.h; y++) {
      const laidBias = (y % 4 === 0 ? -2 : 0) + (y % 11 === 0 ? 1 : 0);
      for (let x = 0; x < this.w; x++) {
        const idx = (y * this.w + x) * 3;
        const r = this.buf[idx];
        const g = this.buf[idx + 1];
        const b = this.buf[idx + 2];
        // Only gently modulate light paper/illustration tones, keep dark ink razor-crisp
        const lum = r * 0.3 + g * 0.59 + b * 0.11;
        if (lum < 95) continue;
        const n = Math.floor((rng() - 0.5) * 3.4) + (x % 19 === 0 ? laidBias : 0);
        if (n === 0) continue;
        this.buf[idx] = clamp(r + n, 0, 255);
        this.buf[idx + 1] = clamp(g + n, 0, 255);
        this.buf[idx + 2] = clamp(b + n, 0, 255);
      }
    }
  }
}

function mergeSpans(spans: [number, number][]): [number, number][] {
  if (spans.length <= 1) return spans;
  spans.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [spans[0]];
  for (let i = 1; i < spans.length; i++) {
    const prev = out[out.length - 1];
    const cur = spans[i];
    if (cur[0] <= prev[1] + 1e-6) {
      if (cur[1] > prev[1]) prev[1] = cur[1];
    } else {
      out.push(cur);
    }
  }
  return out;
}

function subtractSpans(base: [number, number][], cut: [number, number][]): [number, number][] {
  let cur = base;
  for (const [c0, c1] of cut) {
    const next: [number, number][] = [];
    for (const [b0, b1] of cur) {
      if (c1 <= b0 || c0 >= b1) {
        next.push([b0, b1]);
      } else {
        if (c0 > b0) next.push([b0, c0]);
        if (c1 < b1) next.push([c1, b1]);
      }
    }
    cur = next;
    if (cur.length === 0) break;
  }
  return cur;
}

// ============================================================================
// 5. CLOSED-CONTOUR FILLED VECTOR TYPOGRAPHY ENGINE
//    Coordinate system: y=0 top (cap), y=xh x-height, y=1.0 baseline, y=1.24 descender
//    Upward arch in y-down: theta from PI -> 1.5*PI (top) -> 2*PI (right)
//    Downward bowl in y-down: theta from PI -> 0.5*PI (bottom) -> 0 (right)
// ============================================================================

function rRect(x: number, y: number, w: number, h: number): Poly {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}

function rQuad(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): Poly {
  return [
    [x0, y0],
    [x1, y1],
    [x2, y2],
    [x3, y3],
  ];
}

function rDiag(x0: number, y0: number, x1: number, y1: number, thick: number): Poly {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * (thick * 0.5);
  const ny = (dx / len) * (thick * 0.5);
  return [
    [x0 + nx, y0 + ny],
    [x1 + nx, y1 + ny],
    [x1 - nx, y1 - ny],
    [x0 - nx, y0 - ny],
  ];
}

function rEllipse(cx: number, cy: number, rx: number, ry: number, steps = 20): Poly {
  const pts: Pt[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
}

// Closed arc ring sector from a0 to a1 (radians, y-down screen coordinates)
function rArcRing(
  cx: number,
  cy: number,
  rxOut: number,
  ryOut: number,
  rxIn: number,
  ryIn: number,
  a0: number,
  a1: number,
  steps = 16
): Poly {
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = lerp(a0, a1, i / steps);
    pts.push([cx + Math.cos(a) * rxOut, cy + Math.sin(a) * ryOut]);
  }
  for (let i = steps; i >= 0; i--) {
    const a = lerp(a0, a1, i / steps);
    pts.push([cx + Math.cos(a) * rxIn, cy + Math.sin(a) * ryIn]);
  }
  return pts;
}

// Right-facing D-bowl (flat left xL, semicircle right reaching xR, from yTop to yBot)
function rRightBowl(xL: number, xR: number, yTop: number, yBot: number, steps = 14): Poly {
  const cy = (yTop + yBot) * 0.5;
  const ry = (yBot - yTop) * 0.5;
  const cx = Math.max(xL, xR - ry * 0.92);
  const rx = Math.max(0.02, xR - cx);
  const pts: Pt[] = [[xL, yTop]];
  for (let i = 0; i <= steps; i++) {
    const a = lerp(-Math.PI * 0.5, Math.PI * 0.5, i / steps);
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  pts.push([xL, yBot]);
  return pts;
}

// Bezier ribbon (uniform thickness stroke converted cleanly into a closed filled polygon)
function rCurveRibbon(ptsIn: Pt[], thick: number): Poly {
  if (ptsIn.length < 2) return [];
  const half = thick * 0.5;
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < ptsIn.length; i++) {
    const pPrev = ptsIn[Math.max(0, i - 1)];
    const pNext = ptsIn[Math.min(ptsIn.length - 1, i + 1)];
    const dx = pNext[0] - pPrev[0];
    const dy = pNext[1] - pPrev[1];
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * half;
    const ny = (dx / len) * half;
    left.push([ptsIn[i][0] + nx, ptsIn[i][1] + ny]);
    right.push([ptsIn[i][0] - nx, ptsIn[i][1] - ny]);
  }
  return [...left, ...right.reverse()];
}

function sampleCubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, steps = 14): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return out;
}

interface FaceMetrics {
  sw: number;       // vertical stem width
  hw: number;       // horizontal bar height
  xh: number;       // lowercase x-height top y (lower value = taller x-height)
  serif: number;    // serif horizontal extension (0 for sans)
  serifH: number;   // serif slab thickness
  wide: number;     // horizontal proportion scale
}

const FACE_CFG: Record<FaceKind, FaceMetrics> = {
  SERIF: { sw: 0.168, hw: 0.084, xh: 0.30, serif: 0.088, serifH: 0.068, wide: 1.06 },
  SANS_BOLD: { sw: 0.174, hw: 0.144, xh: 0.27, serif: 0, serifH: 0, wide: 1.15 },
  SANS_REG: { sw: 0.120, hw: 0.104, xh: 0.27, serif: 0, serifH: 0, wide: 0.96 },
};

const GLYPH_CACHE = new Map<string, GlyphLayers>();

function getGlyph(ch: string, face: FaceKind): GlyphLayers | null {
  const key = `${face}:${ch}`;
  const cached = GLYPH_CACHE.get(key);
  if (cached) return cached;
  const g = buildGlyph(ch, face);
  if (g) GLYPH_CACHE.set(key, g);
  return g;
}

function addSerifCap(solids: Poly[], x: number, y: number, sw: number, ext: number, h: number, left = true, right = true): void {
  if (ext <= 0) return;
  const lx = left ? x - ext : x;
  const rx = right ? x + sw + ext : x + sw;
  solids.push(rRect(lx, y, rx - lx, h));
}

function buildGlyph(ch: string, face: FaceKind): GlyphLayers | null {
  const m = FACE_CFG[face];
  const sw = m.sw;
  const hw = m.hw;
  const xh = m.xh;
  const sf = m.serif;
  const sfH = m.serifH;
  const isSerif = sf > 0;
  const solids: Poly[] = [];
  const holes: Poly[] = [];
  const afterSolids: Poly[] = [];
  const pad = isSerif ? 0.06 : 0.035;

  const cap = (x: number, y: number, l = true, r = true) => addSerifCap(solids, x, y, sw, sf, sfH, l, r);

  switch (ch) {
    case ' ':
      return { adv: isSerif ? 0.30 : 0.28, solids, holes, afterSolids };

    // ---------------- UPPERCASE ----------------
    case 'A': {
      const w = 0.72;
      const xL = pad;
      const xR = pad + w;
      const mid = (xL + xR) * 0.5;
      solids.push(rQuad(mid - sw * 0.52, 0, mid + sw * 0.52, 0, xL + sw * 1.05, 1, xL, 1));
      solids.push(rQuad(mid - sw * 0.52, 0, mid + sw * 0.52, 0, xR, 1, xR - sw * 1.05, 1));
      afterSolids.push(rRect(xL + w * 0.17, 0.64, w * 0.66, hw));
      if (isSerif) {
        solids.push(rRect(xL - sf * 0.8, 1 - sfH, sw + sf * 1.5, sfH));
        solids.push(rRect(xR - sw - sf * 0.7, 1 - sfH, sw + sf * 1.5, sfH));
      }
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case 'B': {
      const w = 0.65;
      const x = pad;
      solids.push(rRect(x, 0, sw, 1));
      solids.push(rRightBowl(x + sw * 0.4, x + w * 0.94, 0, 0.52));
      solids.push(rRightBowl(x + sw * 0.4, x + w, 0.44, 1));
      holes.push(rRightBowl(x + sw, x + w * 0.94 - sw * 0.95, hw, 0.52 - hw * 0.65));
      holes.push(rRightBowl(x + sw, x + w - sw * 0.98, 0.44 + hw * 0.75, 1 - hw));
      afterSolids.push(rRect(x + sw * 0.5, 0.44, w * 0.52, hw * 0.95));
      cap(x, 0, true, false);
      cap(x, 1 - sfH, true, false);
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case 'C': {
      const w = 0.68;
      const cx = pad + w * 0.52;
      const rx = w * 0.5;
      solids.push(rArcRing(cx, 0.5, rx, 0.5, rx - sw * 1.02, 0.5 - hw * 1.05, 0.42, Math.PI * 2 - 0.42, 24));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case 'D': {
      const w = 0.68;
      const x = pad;
      solids.push(rRightBowl(x, x + w, 0, 1, 18));
      holes.push(rRightBowl(x + sw, x + w - sw * 1.02, hw, 1 - hw, 16));
      cap(x, 0, true, false);
      cap(x, 1 - sfH, true, false);
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case 'E': {
      const w = 0.59;
      const x = pad;
      solids.push(rRect(x, 0, sw, 1));
      solids.push(rRect(x, 0, w, hw));
      solids.push(rRect(x, 0.45, w * 0.86, hw));
      solids.push(rRect(x, 1 - hw, w, hw));
      if (isSerif) {
        cap(x, 0, true, false);
        cap(x, 1 - sfH, true, false);
        solids.push(rRect(x + w - hw * 0.8, 0, hw * 0.8, 0.17));
        solids.push(rRect(x + w - hw * 0.8, 0.83, hw * 0.8, 0.17));
      }
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case 'F': {
      const w = 0.56;
      const x = pad;
      solids.push(rRect(x, 0, sw, 1));
      solids.push(rRect(x, 0, w, hw));
      solids.push(rRect(x, 0.46, w * 0.84, hw));
      if (isSerif) {
        cap(x, 0, true, false);
        cap(x, 1 - sfH, true, true);
        solids.push(rRect(x + w - hw * 0.8, 0, hw * 0.8, 0.17));
      }
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case 'G': {
      const w = 0.71;
      const cx = pad + w * 0.51;
      const rx = w * 0.5;
      solids.push(rArcRing(cx, 0.5, rx, 0.5, rx - sw * 1.02, 0.5 - hw * 1.05, 0.20, Math.PI * 2 - 0.44, 24));
      afterSolids.push(rRect(cx - 0.02, 0.50, rx + 0.02, hw));
      afterSolids.push(rRect(cx + rx - sw, 0.50, sw, 0.50));
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case 'H': {
      const w = 0.68;
      const x = pad;
      solids.push(rRect(x, 0, sw, 1));
      solids.push(rRect(x + w - sw, 0, sw, 1));
      solids.push(rRect(x, 0.45, w, hw));
      cap(x, 0);
      cap(x, 1 - sfH);
      cap(x + w - sw, 0);
      cap(x + w - sw, 1 - sfH);
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case 'I': {
      const w = isSerif ? 0.34 : 0.24;
      const x = pad + (w - sw) * 0.5;
      solids.push(rRect(x, 0, sw, 1));
      if (isSerif) {
        cap(x, 0);
        cap(x, 1 - sfH);
      }
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case 'J': {
      const w = 0.52;
      const x = pad;
      solids.push(rRect(x + w - sw, 0, sw, 0.68));
      // Downward hook (PI -> 0.5*PI -> 0)
      const cx = x + w * 0.46;
      const rx = x + w - cx;
      solids.push(rArcRing(cx, 0.68, rx, 0.32, Math.max(0.03, rx - sw), Math.max(0.03, 0.32 - hw * 1.1), 0, Math.PI * 0.95, 16));
      cap(x + w - sw, 0);
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case 'K': {
      const w = 0.66;
      const x = pad;
      solids.push(rRect(x, 0, sw, 1));
      solids.push(rQuad(x + w - sw * 1.1, 0, x + w, 0, x + sw * 1.25, 0.56, x + sw * 0.55, 0.48));
      solids.push(rQuad(x + sw * 0.85, 0.42, x + sw * 1.75, 0.38, x + w, 1, x + w - sw * 1.15, 1));
      cap(x, 0);
      cap(x, 1 - sfH);
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case 'L': {
      const w = 0.56;
      const x = pad;
      solids.push(rRect(x, 0, sw, 1));
      solids.push(rRect(x, 1 - hw, w, hw));
      if (isSerif) {
        cap(x, 0);
        cap(x, 1 - sfH, true, false);
        solids.push(rRect(x + w - hw * 0.8, 0.82, hw * 0.8, 0.18));
      }
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case 'M': {
      const w = 0.84;
      const x = pad;
      const mid = x + w * 0.5;
      solids.push(rRect(x, 0, sw * 0.94, 1));
      solids.push(rRect(x + w - sw * 0.94, 0, sw * 0.94, 1));
      solids.push(rQuad(x, 0, x + sw * 1.0, 0, mid + sw * 0.32, 0.84, mid - sw * 0.32, 0.84));
      solids.push(rQuad(x + w - sw * 1.0, 0, x + w, 0, mid + sw * 0.32, 0.84, mid - sw * 0.32, 0.84));
      cap(x, 0, true, false);
      cap(x, 1 - sfH);
      cap(x + w - sw * 0.94, 0, false, true);
      cap(x + w - sw * 0.94, 1 - sfH);
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case 'N': {
      const w = 0.69;
      const x = pad;
      solids.push(rRect(x, 0, sw * 0.94, 1));
      solids.push(rRect(x + w - sw * 0.94, 0, sw * 0.94, 1));
      solids.push(rQuad(x, 0, x + sw * 1.04, 0, x + w, 1, x + w - sw * 1.04, 1));
      cap(x, 0, true, false);
      cap(x, 1 - sfH);
      cap(x + w - sw * 0.94, 0);
      cap(x + w - sw * 0.94, 1 - sfH, false, true);
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case 'O': {
      const w = 0.72;
      const cx = pad + w * 0.5;
      solids.push(rEllipse(cx, 0.5, w * 0.5, 0.5, 24));
      holes.push(rEllipse(cx, 0.5, w * 0.5 - sw * 1.02, 0.5 - hw * 1.06, 20));
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case 'P': {
      const w = 0.63;
      const x = pad;
      solids.push(rRect(x, 0, sw, 1));
      solids.push(rRightBowl(x + sw * 0.4, x + w, 0, 0.56));
      holes.push(rRightBowl(x + sw, x + w - sw * 0.98, hw, 0.56 - hw));
      cap(x, 0, true, false);
      cap(x, 1 - sfH);
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case 'Q': {
      const w = 0.73;
      const cx = pad + w * 0.5;
      solids.push(rEllipse(cx, 0.5, w * 0.5, 0.5, 24));
      holes.push(rEllipse(cx, 0.5, w * 0.5 - sw * 1.02, 0.5 - hw * 1.06, 20));
      afterSolids.push(rDiag(cx + 0.08, 0.74, cx + w * 0.52, 1.12, hw * 1.02));
      return { adv: w + pad * 2.1, solids, holes, afterSolids };
    }
    case 'R': {
      const w = 0.66;
      const x = pad;
      solids.push(rRect(x, 0, sw, 1));
      solids.push(rRightBowl(x + sw * 0.4, x + w * 0.96, 0, 0.55));
      holes.push(rRightBowl(x + sw, x + w * 0.96 - sw * 0.98, hw, 0.55 - hw));
      afterSolids.push(rQuad(x + w * 0.44, 0.50, x + w * 0.68, 0.50, x + w, 1, x + w - sw * 1.12, 1));
      cap(x, 0, true, false);
      cap(x, 1 - sfH);
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case 'S': {
      const w = 0.62;
      const x = pad;
      const pts = [
        ...sampleCubic([x + w * 0.88, 0.16], [x + w * 0.76, -0.02], [x + w * 0.14, -0.02], [x + w * 0.12, 0.24], 10),
        ...sampleCubic([x + w * 0.12, 0.24], [x + w * 0.10, 0.46], [x + w * 0.90, 0.48], [x + w * 0.88, 0.75], 12).slice(1),
        ...sampleCubic([x + w * 0.88, 0.75], [x + w * 0.86, 1.02], [x + w * 0.20, 1.02], [x + w * 0.10, 0.82], 10).slice(1),
      ];
      solids.push(rCurveRibbon(pts, Math.max(sw * 0.86, hw * 1.15)));
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case 'T': {
      const w = 0.64;
      const x = pad;
      const sx = x + (w - sw) * 0.5;
      solids.push(rRect(x, 0, w, hw));
      solids.push(rRect(sx, 0, sw, 1));
      if (isSerif) {
        cap(sx, 1 - sfH);
        solids.push(rRect(x, 0, hw * 0.8, 0.16));
        solids.push(rRect(x + w - hw * 0.8, 0, hw * 0.8, 0.16));
      }
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case 'U': {
      const w = 0.68;
      const x = pad;
      solids.push(rRect(x, 0, sw, 0.64));
      solids.push(rRect(x + w - sw, 0, sw, 0.64));
      // Downward bowl (0 -> 0.5*PI -> PI)
      solids.push(rArcRing(x + w * 0.5, 0.64, w * 0.5, 0.36, w * 0.5 - sw, 0.36 - hw * 1.08, 0, Math.PI, 18));
      cap(x, 0);
      cap(x + w - sw, 0);
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case 'V': {
      const w = 0.68;
      const x = pad;
      const mid = x + w * 0.5;
      solids.push(rQuad(x, 0, x + sw * 1.05, 0, mid + sw * 0.45, 1, mid - sw * 0.45, 1));
      solids.push(rQuad(x + w - sw * 1.05, 0, x + w, 0, mid + sw * 0.45, 1, mid - sw * 0.45, 1));
      cap(x, 0);
      cap(x + w - sw * 1.05, 0);
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case 'W': {
      const w = 0.92;
      const x = pad;
      const st = sw * 0.90;
      const q1 = x + w * 0.25;
      const mid = x + w * 0.5;
      const q3 = x + w * 0.75;
      solids.push(rQuad(x, 0, x + st, 0, q1 + st * 0.48, 1, q1 - st * 0.48, 1));
      solids.push(rQuad(mid - st * 0.48, 0.14, mid + st * 0.48, 0.14, q1 + st * 0.48, 1, q1 - st * 0.48, 1));
      solids.push(rQuad(mid - st * 0.48, 0.14, mid + st * 0.48, 0.14, q3 + st * 0.48, 1, q3 - st * 0.48, 1));
      solids.push(rQuad(x + w - st, 0, x + w, 0, q3 + st * 0.48, 1, q3 - st * 0.48, 1));
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case 'X': {
      const w = 0.66;
      const x = pad;
      solids.push(rQuad(x, 0, x + sw * 1.08, 0, x + w, 1, x + w - sw * 1.08, 1));
      solids.push(rQuad(x + w - sw * 1.08, 0, x + w, 0, x + sw * 1.08, 1, x, 1));
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case 'Y': {
      const w = 0.64;
      const x = pad;
      const mid = x + w * 0.5;
      solids.push(rQuad(x, 0, x + sw * 1.06, 0, mid + sw * 0.42, 0.54, mid - sw * 0.42, 0.54));
      solids.push(rQuad(x + w - sw * 1.06, 0, x + w, 0, mid + sw * 0.42, 0.54, mid - sw * 0.42, 0.54));
      solids.push(rRect(mid - sw * 0.5, 0.48, sw, 0.52));
      cap(mid - sw * 0.5, 1 - sfH);
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case 'Z': {
      const w = 0.62;
      const x = pad;
      solids.push(rRect(x, 0, w, hw));
      solids.push(rRect(x, 1 - hw, w, hw));
      solids.push(rQuad(x + w - sw * 1.12, hw * 0.5, x + w, hw * 0.5, x + sw * 1.12, 1 - hw * 0.5, x, 1 - hw * 0.5));
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }

    // ---------------- LOWERCASE ----------------
    case 'a': {
      const w = 0.56;
      const x = pad;
      const st = sw * 0.92;
      const hh = hw * 0.92;
      // Top hook arching upward from left -> top -> right stem
      solids.push(rArcRing(x + w * 0.48, xh + 0.20, w * 0.48, 0.20, Math.max(0.03, w * 0.48 - st), Math.max(0.03, 0.20 - hh), Math.PI * 1.08, Math.PI * 2.0, 14));
      // Right vertical stem
      solids.push(rRect(x + w - st, xh + 0.18, st, 1 - (xh + 0.18)));
      // Bottom closed belly
      const bellyTop = xh + 0.28;
      const by = (bellyTop + 1.0) * 0.5;
      const bry = (1.0 - bellyTop) * 0.5;
      solids.push(rEllipse(x + w * 0.44, by, w * 0.44, bry, 18));
      holes.push(rEllipse(x + w * 0.46, by, Math.max(0.03, w * 0.44 - st * 0.92), Math.max(0.03, bry - hh * 0.95), 14));
      afterSolids.push(rRect(x + w - st, xh + 0.20, st, 1 - (xh + 0.20)));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case 'b': {
      const w = 0.58;
      const x = pad;
      const st = sw * 0.92;
      const hh = hw * 0.94;
      solids.push(rRect(x, 0, st, 1));
      const cy = (xh + 1) * 0.5;
      const ry = (1 - xh) * 0.5;
      solids.push(rEllipse(x + w * 0.52, cy, w * 0.48, ry, 20));
      holes.push(rEllipse(x + w * 0.52, cy, Math.max(0.03, w * 0.48 - st * 0.95), Math.max(0.03, ry - hh * 0.95), 16));
      afterSolids.push(rRect(x, 0, st, 1));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case 'c': {
      const w = 0.53;
      const cx = pad + w * 0.52;
      const cy = (xh + 1) * 0.5;
      const ry = (1 - xh) * 0.5;
      const rx = w * 0.5;
      solids.push(rArcRing(cx, cy, rx, ry, rx - sw * 0.92, ry - hw * 0.96, 0.48, Math.PI * 2 - 0.48, 20));
      return { adv: w + pad * 1.7, solids, holes, afterSolids };
    }
    case 'd': {
      const w = 0.58;
      const x = pad;
      const st = sw * 0.92;
      const hh = hw * 0.94;
      const cy = (xh + 1) * 0.5;
      const ry = (1 - xh) * 0.5;
      solids.push(rEllipse(x + w * 0.48, cy, w * 0.48, ry, 20));
      holes.push(rEllipse(x + w * 0.48, cy, Math.max(0.03, w * 0.48 - st * 0.95), Math.max(0.03, ry - hh * 0.95), 16));
      afterSolids.push(rRect(x + w - st, 0, st, 1));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case 'e': {
      const w = 0.56;
      const cx = pad + w * 0.5;
      const cy = (xh + 1) * 0.5;
      const ry = (1 - xh) * 0.5;
      const rx = w * 0.5;
      const st = sw * 0.90;
      const hh = hw * 0.92;
      // Full outer ellipse minus open lower-right gap + inner counter hole + solid crossbar on top!
      solids.push(rArcRing(cx, cy, rx, ry, rx - st, ry - hh, 0.42, Math.PI * 2.02, 22));
      afterSolids.push(rRect(cx - rx + st * 0.25, cy - hh * 0.45, rx * 2 - st * 0.35, hh * 0.95));
      return { adv: w + pad * 1.75, solids, holes, afterSolids };
    }
    case 'f': {
      const w = 0.36;
      const x = pad;
      const st = sw * 0.90;
      const sx = x + 0.08;
      solids.push(rRect(sx, 0.20, st, 0.80));
      // Upward top hook from left stem curving right: PI -> 1.5*PI -> 1.85*PI
      solids.push(rArcRing(sx + 0.16, 0.20, 0.16, 0.20, Math.max(0.02, 0.16 - st), Math.max(0.02, 0.20 - hw * 0.95), Math.PI, Math.PI * 1.92, 12));
      solids.push(rRect(x, xh + 0.02, w, hw * 0.92));
      return { adv: w + pad * 1.5, solids, holes, afterSolids };
    }
    case 'g': {
      const w = 0.57;
      const x = pad;
      const st = sw * 0.92;
      const hh = hw * 0.92;
      const cy = (xh + 0.96) * 0.5;
      const ry = (0.96 - xh) * 0.5;
      solids.push(rEllipse(x + w * 0.48, cy, w * 0.48, ry, 20));
      holes.push(rEllipse(x + w * 0.48, cy, Math.max(0.03, w * 0.48 - st * 0.95), Math.max(0.03, ry - hh * 0.95), 16));
      afterSolids.push(rRect(x + w - st, xh, st, 1.02 - xh));
      // Downward descender hook: 0 -> 0.5*PI -> 0.92*PI
      const hx = x + w * 0.48;
      const hrx = x + w - hx;
      afterSolids.push(rArcRing(hx, 1.00, hrx, 0.24, Math.max(0.02, hrx - st), Math.max(0.02, 0.24 - hh), 0, Math.PI * 0.92, 14));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case 'h': {
      const w = 0.57;
      const x = pad;
      const st = sw * 0.92;
      const archR = (w - st) * 0.5;
      solids.push(rRect(x, 0, st, 1));
      // UPWARD arch (PI -> 1.5*PI [top at y=xh] -> 2*PI)
      solids.push(rArcRing(x + w * 0.5, xh + 0.24, w * 0.5, 0.24, Math.max(0.03, archR - st * 0.4), Math.max(0.03, 0.24 - hw * 0.98), Math.PI, Math.PI * 2, 16));
      solids.push(rRect(x + w - st, xh + 0.22, st, 1 - (xh + 0.22)));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case 'i': {
      const st = sw * 0.92;
      const w = isSerif ? 0.28 : 0.22;
      const sx = pad + (w - st) * 0.5;
      solids.push(rRect(sx, xh, st, 1 - xh));
      solids.push(rEllipse(sx + st * 0.5, Math.max(0.08, xh * 0.42), st * 0.56, st * 0.54, 12));
      return { adv: w + pad * 1.6, solids, holes, afterSolids };
    }
    case 'j': {
      const st = sw * 0.92;
      const w = 0.28;
      const sx = pad + w - st;
      solids.push(rRect(sx, xh, st, 1.02 - xh));
      solids.push(rEllipse(sx + st * 0.5, Math.max(0.08, xh * 0.42), st * 0.56, st * 0.54, 12));
      // Downward descender hook (0 -> 0.5*PI -> 0.85*PI)
      solids.push(rArcRing(sx - 0.08, 1.01, 0.08 + st, 0.22, 0.08, Math.max(0.02, 0.22 - hw), 0, Math.PI * 0.85, 12));
      return { adv: w + pad * 1.6, solids, holes, afterSolids };
    }
    case 'k': {
      const w = 0.54;
      const x = pad;
      const st = sw * 0.92;
      solids.push(rRect(x, 0, st, 1));
      solids.push(rQuad(x + w - st * 1.05, xh, x + w, xh, x + st * 1.15, 0.70, x + st * 0.45, 0.62));
      solids.push(rQuad(x + st * 0.95, 0.58, x + st * 1.75, 0.54, x + w, 1, x + w - st * 1.08, 1));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case 'l': {
      const st = sw * 0.92;
      const w = isSerif ? 0.28 : 0.22;
      const sx = pad + (w - st) * 0.5;
      solids.push(rRect(sx, 0, st, 1));
      if (isSerif) cap(sx, 1 - sfH);
      return { adv: w + pad * 1.6, solids, holes, afterSolids };
    }
    case 'm': {
      const w = 0.86;
      const x = pad;
      const st = sw * 0.86;
      const half = (w + st) * 0.5;
      solids.push(rRect(x, xh, st, 1 - xh));
      // First UPWARD arch (PI -> 1.5*PI -> 2*PI)
      solids.push(rArcRing(x + half * 0.5, xh + 0.23, half * 0.5, 0.23, Math.max(0.03, half * 0.5 - st), Math.max(0.03, 0.23 - hw * 0.95), Math.PI, Math.PI * 2, 14));
      solids.push(rRect(x + half - st, xh + 0.21, st, 1 - (xh + 0.21)));
      // Second UPWARD arch (PI -> 1.5*PI -> 2*PI)
      solids.push(rArcRing(x + w - half * 0.5, xh + 0.23, half * 0.5, 0.23, Math.max(0.03, half * 0.5 - st), Math.max(0.03, 0.23 - hw * 0.95), Math.PI, Math.PI * 2, 14));
      solids.push(rRect(x + w - st, xh + 0.21, st, 1 - (xh + 0.21)));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case 'n': {
      const w = 0.57;
      const x = pad;
      const st = sw * 0.92;
      solids.push(rRect(x, xh, st, 1 - xh));
      // UPWARD arch (PI -> 1.5*PI -> 2*PI)
      solids.push(rArcRing(x + w * 0.5, xh + 0.24, w * 0.5, 0.24, Math.max(0.03, w * 0.5 - st), Math.max(0.03, 0.24 - hw * 0.98), Math.PI, Math.PI * 2, 16));
      solids.push(rRect(x + w - st, xh + 0.22, st, 1 - (xh + 0.22)));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case 'o': {
      const w = 0.58;
      const cx = pad + w * 0.5;
      const cy = (xh + 1) * 0.5;
      const ry = (1 - xh) * 0.5;
      solids.push(rEllipse(cx, cy, w * 0.5, ry, 20));
      holes.push(rEllipse(cx, cy, w * 0.5 - sw * 0.94, ry - hw * 0.98, 16));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case 'p': {
      const w = 0.58;
      const x = pad;
      const st = sw * 0.92;
      const hh = hw * 0.94;
      const cy = (xh + 1) * 0.5;
      const ry = (1 - xh) * 0.5;
      solids.push(rEllipse(x + w * 0.52, cy, w * 0.48, ry, 20));
      holes.push(rEllipse(x + w * 0.52, cy, Math.max(0.03, w * 0.48 - st * 0.95), Math.max(0.03, ry - hh * 0.95), 16));
      afterSolids.push(rRect(x, xh, st, 1.24 - xh));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case 'q': {
      const w = 0.58;
      const x = pad;
      const st = sw * 0.92;
      const hh = hw * 0.94;
      const cy = (xh + 1) * 0.5;
      const ry = (1 - xh) * 0.5;
      solids.push(rEllipse(x + w * 0.48, cy, w * 0.48, ry, 20));
      holes.push(rEllipse(x + w * 0.48, cy, Math.max(0.03, w * 0.48 - st * 0.95), Math.max(0.03, ry - hh * 0.95), 16));
      afterSolids.push(rRect(x + w - st, xh, st, 1.24 - xh));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case 'r': {
      const w = 0.37;
      const x = pad;
      const st = sw * 0.92;
      solids.push(rRect(x, xh, st, 1 - xh));
      // UPWARD shoulder arch from stem to right: PI -> 1.5*PI -> 1.82*PI
      solids.push(rArcRing(x + w * 0.72, xh + 0.24, w * 0.72, 0.24, Math.max(0.02, w * 0.72 - st), Math.max(0.02, 0.24 - hw * 0.98), Math.PI, Math.PI * 1.80, 12));
      return { adv: w + pad * 1.5, solids, holes, afterSolids };
    }
    case 's': {
      const w = 0.51;
      const x = pad;
      const h = 1 - xh;
      const pts = [
        ...sampleCubic([x + w * 0.86, xh + h * 0.18], [x + w * 0.74, xh - 0.02], [x + w * 0.16, xh - 0.02], [x + w * 0.14, xh + h * 0.24], 9),
        ...sampleCubic([x + w * 0.14, xh + h * 0.24], [x + w * 0.12, xh + h * 0.48], [x + w * 0.88, xh + h * 0.48], [x + w * 0.86, xh + h * 0.76], 10).slice(1),
        ...sampleCubic([x + w * 0.86, xh + h * 0.76], [x + w * 0.84, 1.02], [x + w * 0.20, 1.02], [x + w * 0.10, xh + h * 0.82], 9).slice(1),
      ];
      solids.push(rCurveRibbon(pts, Math.max(sw * 0.78, hw * 1.04)));
      return { adv: w + pad * 1.7, solids, holes, afterSolids };
    }
    case 't': {
      const w = 0.37;
      const x = pad;
      const st = sw * 0.90;
      const sx = x + 0.09;
      solids.push(rRect(sx, 0.10, st, 0.72));
      solids.push(rRect(x, xh, w, hw * 0.92));
      // Downward bottom tail curving right: PI -> 0.5*PI -> 0.20*PI
      solids.push(rArcRing(sx + 0.18, 0.80, 0.18, 0.20, Math.max(0.02, 0.18 - st), Math.max(0.02, 0.20 - hw * 0.94), Math.PI * 0.22, Math.PI, 10));
      return { adv: w + pad * 1.5, solids, holes, afterSolids };
    }
    case 'u': {
      const w = 0.57;
      const x = pad;
      const st = sw * 0.92;
      solids.push(rRect(x, xh, st, 0.76 - xh));
      solids.push(rRect(x + w - st, xh, st, 1 - xh));
      // DOWNWARD bowl (0 -> 0.5*PI [bottom at y=1] -> PI)
      solids.push(rArcRing(x + w * 0.5, 0.76, w * 0.5, 0.24, Math.max(0.03, w * 0.5 - st), Math.max(0.03, 0.24 - hw * 0.98), 0, Math.PI, 16));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case 'v': {
      const w = 0.54;
      const x = pad;
      const st = sw * 0.92;
      const mid = x + w * 0.5;
      solids.push(rQuad(x, xh, x + st, xh, mid + st * 0.45, 1, mid - st * 0.45, 1));
      solids.push(rQuad(x + w - st, xh, x + w, xh, mid + st * 0.45, 1, mid - st * 0.45, 1));
      return { adv: w + pad * 1.7, solids, holes, afterSolids };
    }
    case 'w': {
      const w = 0.79;
      const x = pad;
      const st = sw * 0.84;
      const q1 = x + w * 0.25;
      const mid = x + w * 0.5;
      const q3 = x + w * 0.75;
      solids.push(rQuad(x, xh, x + st, xh, q1 + st * 0.45, 1, q1 - st * 0.45, 1));
      solids.push(rQuad(mid - st * 0.45, xh + 0.08, mid + st * 0.45, xh + 0.08, q1 + st * 0.45, 1, q1 - st * 0.45, 1));
      solids.push(rQuad(mid - st * 0.45, xh + 0.08, mid + st * 0.45, xh + 0.08, q3 + st * 0.45, 1, q3 - st * 0.45, 1));
      solids.push(rQuad(x + w - st, xh, x + w, xh, q3 + st * 0.45, 1, q3 - st * 0.45, 1));
      return { adv: w + pad * 1.7, solids, holes, afterSolids };
    }
    case 'x': {
      const w = 0.52;
      const x = pad;
      const st = sw * 0.94;
      solids.push(rQuad(x, xh, x + st, xh, x + w, 1, x + w - st, 1));
      solids.push(rQuad(x + w - st, xh, x + w, xh, x + st, 1, x, 1));
      return { adv: w + pad * 1.7, solids, holes, afterSolids };
    }
    case 'y': {
      const w = 0.54;
      const x = pad;
      const st = sw * 0.90;
      const mid = x + w * 0.5;
      solids.push(rQuad(x, xh, x + st, xh, mid + st * 0.35, 0.96, mid - st * 0.45, 0.96));
      solids.push(rQuad(x + w - st, xh, x + w, xh, x + st * 1.15, 1.24, x + st * 0.15, 1.24));
      return { adv: w + pad * 1.7, solids, holes, afterSolids };
    }
    case 'z': {
      const w = 0.50;
      const x = pad;
      const hh = hw * 0.94;
      solids.push(rRect(x, xh, w, hh));
      solids.push(rRect(x, 1 - hh, w, hh));
      solids.push(rQuad(x + w - sw * 0.95, xh + hh * 0.4, x + w, xh + hh * 0.4, x + sw * 0.95, 1 - hh * 0.4, x, 1 - hh * 0.4));
      return { adv: w + pad * 1.7, solids, holes, afterSolids };
    }

    // ---------------- NUMERALS ----------------
    case '0': {
      const w = 0.60;
      const cx = pad + w * 0.5;
      solids.push(rEllipse(cx, 0.5, w * 0.5, 0.5, 22));
      holes.push(rEllipse(cx, 0.5, w * 0.5 - sw * 0.96, 0.5 - hw * 1.05, 18));
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case '1': {
      const w = 0.46;
      const sx = pad + w * 0.42;
      solids.push(rRect(sx, 0, sw, 1));
      solids.push(rQuad(pad + 0.03, 0.17, sx + 0.02, 0, sx + 0.02, 0.14, pad + 0.03, 0.28));
      solids.push(rRect(pad + 0.03, 1 - hw, w - 0.04, hw));
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case '2': {
      const w = 0.58;
      const x = pad;
      const pts = [
        ...sampleCubic([x + w * 0.08, 0.26], [x + w * 0.10, -0.02], [x + w * 0.90, -0.02], [x + w * 0.88, 0.28], 12),
        ...sampleCubic([x + w * 0.88, 0.28], [x + w * 0.86, 0.54], [x + w * 0.34, 0.68], [x + w * 0.10, 0.94], 10).slice(1),
      ];
      solids.push(rCurveRibbon(pts, Math.max(sw * 0.84, hw * 1.12)));
      solids.push(rRect(x + 0.02, 1 - hw * 1.06, w - 0.04, hw * 1.06));
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case '3': {
      const w = 0.58;
      const x = pad;
      const topPts = sampleCubic([x + w * 0.12, 0.18], [x + w * 0.22, -0.02], [x + w * 0.90, 0.02], [x + w * 0.86, 0.26], 10);
      const midPts = sampleCubic([x + w * 0.86, 0.26], [x + w * 0.84, 0.45], [x + w * 0.56, 0.48], [x + w * 0.36, 0.48], 8);
      const botPts = [
        ...sampleCubic([x + w * 0.38, 0.48], [x + w * 0.86, 0.48], [x + w * 0.92, 0.68], [x + w * 0.86, 0.82], 10),
        ...sampleCubic([x + w * 0.86, 0.82], [x + w * 0.78, 1.02], [x + w * 0.18, 1.02], [x + w * 0.08, 0.84], 10).slice(1),
      ];
      const th = Math.max(sw * 0.82, hw * 1.08);
      solids.push(rCurveRibbon([...topPts, ...midPts.slice(1)], th));
      solids.push(rCurveRibbon(botPts, th));
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case '4': {
      const w = 0.62;
      const x = pad;
      const rx = x + w * 0.62;
      solids.push(rRect(rx, 0, sw * 0.94, 1));
      solids.push(rQuad(rx, 0, rx + sw * 0.92, 0, x + sw * 0.95, 0.68, x, 0.68));
      afterSolids.push(rRect(x, 0.62, w, hw * 1.02));
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case '5': {
      const w = 0.58;
      const x = pad;
      solids.push(rRect(x + 0.04, 0, w * 0.84, hw * 1.04));
      solids.push(rRect(x + 0.04, 0, sw * 0.92, 0.48));
      const pts = [
        ...sampleCubic([x + 0.10, 0.44], [x + w * 0.34, 0.33], [x + w * 0.90, 0.36], [x + w * 0.88, 0.68], 10),
        ...sampleCubic([x + w * 0.88, 0.68], [x + w * 0.86, 1.02], [x + w * 0.24, 1.02], [x + w * 0.08, 0.84], 10).slice(1),
      ];
      solids.push(rCurveRibbon(pts, Math.max(sw * 0.84, hw * 1.12)));
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case '6': {
      const w = 0.60;
      const x = pad;
      const cx = x + w * 0.5;
      solids.push(rEllipse(cx, 0.68, w * 0.48, 0.32, 20));
      holes.push(rEllipse(cx, 0.68, w * 0.48 - sw * 0.92, 0.32 - hw * 0.98, 16));
      const topArc = sampleCubic([x + w * 0.84, 0.14], [x + w * 0.54, -0.04], [x + w * 0.08, 0.12], [x + w * 0.08, 0.68], 14);
      afterSolids.push(rCurveRibbon(topArc, Math.max(sw * 0.86, hw * 1.1)));
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case '7': {
      const w = 0.56;
      const x = pad;
      solids.push(rRect(x, 0, w, hw * 1.06));
      solids.push(rQuad(x + w - sw * 1.08, hw * 0.4, x + w, hw * 0.4, x + w * 0.42, 1, x + w * 0.42 - sw * 1.05, 1));
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case '8': {
      const w = 0.60;
      const cx = pad + w * 0.5;
      solids.push(rEllipse(cx, 0.26, w * 0.43, 0.26, 18));
      solids.push(rEllipse(cx, 0.72, w * 0.49, 0.28, 20));
      holes.push(rEllipse(cx, 0.26, w * 0.43 - sw * 0.88, 0.26 - hw * 0.92, 14));
      holes.push(rEllipse(cx, 0.72, w * 0.49 - sw * 0.92, 0.28 - hw * 0.95, 16));
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case '9': {
      const w = 0.60;
      const x = pad;
      const cx = x + w * 0.5;
      solids.push(rEllipse(cx, 0.32, w * 0.48, 0.32, 20));
      holes.push(rEllipse(cx, 0.32, w * 0.48 - sw * 0.92, 0.32 - hw * 0.98, 16));
      const botArc = sampleCubic([x + w * 0.92, 0.32], [x + w * 0.92, 0.88], [x + w * 0.46, 1.04], [x + w * 0.16, 0.86], 14);
      afterSolids.push(rCurveRibbon(botArc, Math.max(sw * 0.86, hw * 1.1)));
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }

    // ---------------- PUNCTUATION & SYMBOLS ----------------
    case '.': {
      const r = Math.max(0.075, sw * 0.56);
      solids.push(rEllipse(pad + r, 1 - r, r, r, 12));
      return { adv: r * 2 + pad * 2, solids, holes, afterSolids };
    }
    case ',': {
      const r = Math.max(0.072, sw * 0.54);
      solids.push(rEllipse(pad + r, 1 - r, r, r, 10));
      solids.push(rQuad(pad + r * 0.6, 1 - r, pad + r * 1.8, 1 - r, pad + r * 0.5, 1.22, pad - 0.02, 1.18));
      return { adv: r * 2 + pad * 2, solids, holes, afterSolids };
    }
    case ':': {
      const r = Math.max(0.072, sw * 0.54);
      solids.push(rEllipse(pad + r, 0.44, r, r, 10));
      solids.push(rEllipse(pad + r, 1 - r, r, r, 10));
      return { adv: r * 2 + pad * 2.1, solids, holes, afterSolids };
    }
    case ';': {
      const r = Math.max(0.072, sw * 0.54);
      solids.push(rEllipse(pad + r, 0.44, r, r, 10));
      solids.push(rEllipse(pad + r, 1 - r, r, r, 10));
      solids.push(rQuad(pad + r * 0.6, 1 - r, pad + r * 1.8, 1 - r, pad + r * 0.5, 1.22, pad - 0.02, 1.18));
      return { adv: r * 2 + pad * 2.1, solids, holes, afterSolids };
    }
    case '!': {
      const r = Math.max(0.072, sw * 0.54);
      const sx = pad + 0.03;
      solids.push(rRect(sx, 0, sw * 0.88, 0.72));
      solids.push(rEllipse(sx + sw * 0.44, 1 - r, r, r, 10));
      return { adv: sw + pad * 2.2, solids, holes, afterSolids };
    }
    case '?': {
      const w = 0.52;
      const x = pad;
      const top = sampleCubic([x + w * 0.12, 0.24], [x + w * 0.14, -0.02], [x + w * 0.88, -0.02], [x + w * 0.86, 0.28], 10);
      const stem = sampleCubic([x + w * 0.86, 0.28], [x + w * 0.84, 0.48], [x + w * 0.48, 0.50], [x + w * 0.48, 0.72], 8);
      solids.push(rCurveRibbon([...top, ...stem.slice(1)], Math.max(sw * 0.82, hw * 1.05)));
      solids.push(rEllipse(x + w * 0.48, 0.92, sw * 0.52, sw * 0.52, 10));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case "'":
    case '’': {
      const st = sw * 0.78;
      solids.push(rQuad(pad + 0.02, 0, pad + 0.02 + st, 0, pad + 0.01 + st * 0.7, 0.30, pad, 0.30));
      return { adv: st + pad * 1.8, solids, holes, afterSolids };
    }
    case '"': {
      const st = sw * 0.72;
      solids.push(rRect(pad + 0.02, 0, st, 0.30));
      solids.push(rRect(pad + 0.06 + st, 0, st, 0.30));
      return { adv: st * 2 + 0.06 + pad * 2, solids, holes, afterSolids };
    }
    case '-': {
      const w = 0.34;
      solids.push(rRect(pad, 0.52, w, hw * 0.92));
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case '–': {
      const w = 0.46;
      solids.push(rRect(pad, 0.52, w, hw * 0.88));
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case '—': {
      const w = 0.72;
      solids.push(rRect(pad, 0.52, w, hw * 0.84));
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case '/': {
      const w = 0.38;
      solids.push(rQuad(pad + w - sw * 0.78, 0, pad + w, 0, pad + sw * 0.78, 1.06, pad, 1.06));
      return { adv: w + pad * 1.6, solids, holes, afterSolids };
    }
    case '(': {
      const w = 0.30;
      const pts = sampleCubic([pad + w, -0.04], [pad + 0.03, 0.25], [pad + 0.03, 0.82], [pad + w, 1.12], 12);
      solids.push(rCurveRibbon(pts, Math.max(sw * 0.70, hw * 0.92)));
      return { adv: w + pad * 1.6, solids, holes, afterSolids };
    }
    case ')': {
      const w = 0.30;
      const pts = sampleCubic([pad, -0.04], [pad + w - 0.03, 0.25], [pad + w - 0.03, 0.82], [pad, 1.12], 12);
      solids.push(rCurveRibbon(pts, Math.max(sw * 0.70, hw * 0.92)));
      return { adv: w + pad * 1.6, solids, holes, afterSolids };
    }
    case '+': {
      const w = 0.52;
      const th = Math.max(sw * 0.76, hw * 0.95);
      solids.push(rRect(pad, 0.54 - th * 0.5, w, th));
      solids.push(rRect(pad + (w - th) * 0.5, 0.28, th, 0.52));
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case '%': {
      const w = 0.78;
      const x = pad;
      solids.push(rEllipse(x + 0.18, 0.24, 0.17, 0.21, 14));
      holes.push(rEllipse(x + 0.18, 0.24, 0.08, 0.12, 12));
      solids.push(rEllipse(x + w - 0.18, 0.78, 0.17, 0.21, 14));
      holes.push(rEllipse(x + w - 0.18, 0.78, 0.08, 0.12, 12));
      afterSolids.push(rQuad(x + w - 0.16, 0, x + w - 0.04, 0, x + 0.16, 1, x + 0.04, 1));
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case '$': {
      const w = 0.60;
      const x = pad;
      const pts = [
        ...sampleCubic([x + w * 0.86, 0.20], [x + w * 0.74, 0.04], [x + w * 0.14, 0.04], [x + w * 0.12, 0.28], 10),
        ...sampleCubic([x + w * 0.12, 0.28], [x + w * 0.10, 0.48], [x + w * 0.90, 0.50], [x + w * 0.88, 0.74], 10).slice(1),
        ...sampleCubic([x + w * 0.88, 0.74], [x + w * 0.86, 0.98], [x + w * 0.20, 0.98], [x + w * 0.10, 0.80], 10).slice(1),
      ];
      solids.push(rCurveRibbon(pts, Math.max(sw * 0.78, hw * 1.05)));
      afterSolids.push(rRect(x + w * 0.5 - sw * 0.36, -0.08, sw * 0.72, 1.16));
      return { adv: w + pad * 2, solids, holes, afterSolids };
    }
    case '&': {
      const w = 0.68;
      const x = pad;
      // Top loop curving UPWARD (clean counter) + lower bowl + diagonal leg
      solids.push(rEllipse(x + w * 0.38, 0.24, w * 0.24, 0.23, 16));
      holes.push(rEllipse(x + w * 0.38, 0.24, w * 0.24 - sw * 0.76, 0.23 - hw * 0.86, 12));
      solids.push(rEllipse(x + w * 0.36, 0.74, w * 0.34, 0.27, 18));
      holes.push(rEllipse(x + w * 0.36, 0.74, w * 0.34 - sw * 0.84, 0.27 - hw * 0.92, 14));
      afterSolids.push(rQuad(x + w * 0.22, 0.36, x + w * 0.38, 0.32, x + w * 0.96, 1.0, x + w * 0.78, 1.0));
      afterSolids.push(rQuad(x + w * 0.74, 0.52, x + w * 0.90, 0.52, x + w * 0.66, 0.98, x + w * 0.50, 0.98));
      return { adv: w + pad * 1.9, solids, holes, afterSolids };
    }
    case '~': {
      const w = 0.54;
      const x = pad;
      const pts = sampleCubic([x, 0.56], [x + w * 0.30, 0.24], [x + w * 0.70, 0.84], [x + w, 0.50], 14);
      solids.push(rCurveRibbon(pts, Math.max(sw * 0.70, hw * 0.95)));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case '≈': {
      const w = 0.54;
      const x = pad;
      const th = Math.max(sw * 0.62, hw * 0.82);
      const p1 = sampleCubic([x, 0.42], [x + w * 0.30, 0.18], [x + w * 0.70, 0.62], [x + w, 0.38], 12);
      const p2 = sampleCubic([x, 0.70], [x + w * 0.30, 0.46], [x + w * 0.70, 0.90], [x + w, 0.66], 12);
      solids.push(rCurveRibbon(p1, th));
      solids.push(rCurveRibbon(p2, th));
      return { adv: w + pad * 1.8, solids, holes, afterSolids };
    }
    case '•': {
      const r = Math.max(0.11, sw * 0.72);
      solids.push(rEllipse(pad + r + 0.04, 0.54, r, r, 12));
      return { adv: r * 2 + 0.08 + pad * 2, solids, holes, afterSolids };
    }
    case '·': {
      const r = Math.max(0.085, sw * 0.56);
      solids.push(rEllipse(pad + r + 0.04, 0.54, r, r, 10));
      return { adv: r * 2 + 0.08 + pad * 2, solids, holes, afterSolids };
    }
    default:
      return null;
  }
}

// Track unsupported & clipped text metrics globally for programmatic QA audit
let UNSUPPORTED_GLYPHS = 0;
let CLIPPED_LINES = 0;

interface TextOpts {
  face: FaceKind;
  size: number;
  sx?: number;
  tracking?: number;
  col: RGB;
  alpha?: number;
  align?: 'left' | 'center' | 'right';
}

function measureText(text: string, face: FaceKind, size: number, sx = 1.0, tracking = 0.02): number {
  const m = FACE_CFG[face];
  const scaleX = size * sx * m.wide;
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const g = getGlyph(text[i], face);
    if (!g) {
      UNSUPPORTED_GLYPHS++;
      w += 0.45 * scaleX;
    } else {
      w += g.adv * scaleX;
    }
    if (i + 1 < text.length) w += tracking * size;
  }
  return w;
}

function drawText(board: PixelBoard, text: string, x: number, y: number, opts: TextOpts): number {
  const sx = opts.sx ?? 1.0;
  const tracking = opts.tracking ?? 0.02;
  const align = opts.align ?? 'left';
  const alpha = opts.alpha ?? 1.0;
  const totalW = measureText(text, opts.face, opts.size, sx, tracking);
  let cx = x;
  if (align === 'center') cx = x - totalW * 0.5;
  else if (align === 'right') cx = x - totalW;

  const m = FACE_CFG[opts.face];
  const scaleX = opts.size * sx * m.wide;
  const scaleY = opts.size;

  const xform = (polys: Poly[], ox: number, oy: number): Poly[] =>
    polys.map((poly) => poly.map(([px, py]) => [ox + px * scaleX, oy + py * scaleY] as Pt));

  for (let i = 0; i < text.length; i++) {
    const g = getGlyph(text[i], opts.face);
    if (!g) {
      UNSUPPORTED_GLYPHS++;
      cx += 0.45 * scaleX + tracking * opts.size;
      continue;
    }
    if (g.solids.length > 0 || g.afterSolids.length > 0) {
      board.fillGlyphPolys(
        xform(g.solids, cx, y),
        xform(g.holes, cx, y),
        xform(g.afterSolids, cx, y),
        opts.col,
        alpha
      );
    }
    cx += g.adv * scaleX + tracking * opts.size;
  }
  return totalW;
}

// Safe single-line draw that records overflow if text exceeds maxW
function drawTextBounded(
  board: PixelBoard,
  text: string,
  x: number,
  y: number,
  maxW: number,
  opts: TextOpts,
  allowAutoSx = false
): number {
  const sx0 = opts.sx ?? 1.0;
  const tr = opts.tracking ?? 0.02;
  const w0 = measureText(text, opts.face, opts.size, sx0, tr);
  if (w0 <= maxW + 0.5) {
    return drawText(board, text, x, y, opts);
  }
  if (allowAutoSx) {
    const ratio = maxW / w0;
    if (ratio >= 0.84) {
      return drawText(board, text, x, y, { ...opts, sx: sx0 * ratio });
    }
  }
  CLIPPED_LINES++;
  return drawText(board, text, x, y, opts);
}

// Wrap words into <= maxLines lines cleanly
function wrapWords(text: string, face: FaceKind, size: number, maxW: number, maxLines: number, sx = 1.0, tracking = 0.02): { lines: string[]; overflow: boolean } {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  let idx = 0;
  while (idx < words.length) {
    const w = words[idx];
    const cand = cur ? `${cur} ${w}` : w;
    if (measureText(cand, face, size, sx, tracking) <= maxW + 0.4) {
      cur = cand;
      idx++;
    } else if (!cur) {
      lines.push(w);
      idx++;
      if (lines.length >= maxLines) break;
    } else {
      lines.push(cur);
      cur = '';
      if (lines.length >= maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  const overflow = idx < words.length;
  return { lines, overflow };
}

// Draw inline mixed-style wrapped paragraph: crimson bold lead-in + charcoal regular body
function drawLeadParagraph(
  board: PixelBoard,
  lead: string,
  body: string,
  x: number,
  y: number,
  maxW: number,
  size: number,
  linePitch: number,
  maxLines: number,
  leadCol: RGB,
  bodyCol: RGB,
  sx = 0.96,
  tracking = 0.015
): number {
  const leadW = measureText(lead, 'SANS_BOLD', size, sx, tracking);
  const spaceW = measureText(' ', 'SANS_REG', size, sx, tracking);
  const words = body.split(/\s+/).filter(Boolean);
  const lines: { hasLead: boolean; bodyText: string }[] = [];

  let lineIdx = 0;
  let wi = 0;
  while (lineIdx < maxLines && (lineIdx === 0 || wi < words.length)) {
    const hasLead = lineIdx === 0;
    const avail = hasLead ? maxW - leadW - spaceW : maxW;
    let cur = '';
    while (wi < words.length) {
      const cand = cur ? `${cur} ${words[wi]}` : words[wi];
      if (measureText(cand, 'SANS_REG', size, sx, tracking) <= avail + 0.4) {
        cur = cand;
        wi++;
      } else {
        break;
      }
    }
    lines.push({ hasLead, bodyText: cur });
    lineIdx++;
    if (wi >= words.length) break;
  }
  if (wi < words.length) CLIPPED_LINES++;

  for (let i = 0; i < lines.length; i++) {
    const ly = y + i * linePitch;
    if (lines[i].hasLead) {
      drawText(board, lead, x, ly, { face: 'SANS_BOLD', size, sx, tracking, col: leadCol });
      if (lines[i].bodyText) {
        drawText(board, lines[i].bodyText, x + leadW + spaceW, ly, { face: 'SANS_REG', size, sx, tracking, col: bodyCol });
      }
    } else if (lines[i].bodyText) {
      drawText(board, lines[i].bodyText, x, ly, { face: 'SANS_REG', size, sx, tracking, col: bodyCol });
    }
  }
  return lines.length;
}

// ============================================================================
// 6. EDITORIAL ILLUSTRATION HELPERS & 13 PAIRWISE-DISTINCT SCENES
// ============================================================================

function drawHatchLines(
  board: PixelBoard,
  x: number,
  y: number,
  w: number,
  h: number,
  spacing: number,
  slope: number,
  col: RGB,
  alpha: number
): void {
  const span = w + Math.abs(h / slope) + spacing;
  for (let off = -Math.abs(h / slope); off < span; off += spacing) {
    board.drawLine(x + off, y, x + off + h / slope, y + h, 0.75, col, alpha);
  }
}

// Tailored filled editorial human figure (head, shoulders, coat/torso, legs, cast shadow — zero stick figures!)
function drawPerson(
  board: PixelBoard,
  cx: number,
  footY: number,
  h: number,
  coat: RGB,
  trouser: RGB,
  skin: RGB,
  pose: 'stand' | 'walk' | 'wave' | 'bow' = 'stand'
): void {
  // Subtle ground shadow
  board.fillEllipse(cx, footY + 0.6, h * 0.22, h * 0.06, [30, 28, 25], 0.25);
  const headR = h * 0.115;
  const shoulderY = footY - h * 0.72;
  const hipY = footY - h * 0.38;
  const headX = pose === 'bow' ? cx + h * 0.08 : cx;
  const headY = pose === 'bow' ? shoulderY - headR * 0.65 : shoulderY - headR * 1.15;

  // Legs
  const stride = pose === 'walk' ? h * 0.11 : h * 0.04;
  board.fillPoly([
    [cx - h * 0.09, hipY],
    [cx - h * 0.01, hipY],
    [cx - stride, footY],
    [cx - stride - h * 0.065, footY],
  ], trouser);
  board.fillPoly([
    [cx + h * 0.01, hipY],
    [cx + h * 0.09, hipY],
    [cx + stride + h * 0.065, footY],
    [cx + stride, footY],
  ], trouser);

  // Tailored torso/coat
  board.fillPoly([
    [cx - h * 0.13, shoulderY],
    [cx + h * 0.13, shoulderY],
    [cx + h * 0.11, hipY + h * 0.04],
    [cx - h * 0.11, hipY + h * 0.04],
  ], coat);

  // Arms
  if (pose === 'wave') {
    board.drawLine(cx + h * 0.11, shoulderY + h * 0.04, cx + h * 0.24, shoulderY - h * 0.20, h * 0.065, coat);
    board.drawLine(cx - h * 0.11, shoulderY + h * 0.04, cx - h * 0.16, hipY, h * 0.06, coat);
  } else {
    board.drawLine(cx - h * 0.12, shoulderY + h * 0.04, cx - h * 0.15, hipY + h * 0.02, h * 0.055, coat);
    board.drawLine(cx + h * 0.12, shoulderY + h * 0.04, cx + h * 0.15, hipY + h * 0.02, h * 0.055, coat);
  }

  // Head + hair cap
  board.fillCircle(headX, headY, headR, skin);
  board.fillPoly([
    [headX - headR, headY - headR * 0.1],
    [headX - headR * 0.7, headY - headR * 1.05],
    [headX + headR * 0.7, headY - headR * 1.05],
    [headX + headR, headY - headR * 0.1],
  ], [38, 34, 32]);
}

function drawHeroTaiwanArt(board: PixelBoard, r: Rect): void {
  board.setClip(r);
  const { x, y, w, h } = r;
  // Soft morning sky gradient over Taipei basin
  board.fillGradV(x, y, w, h * 0.72, [190, 212, 228], [236, 232, 219], 20);
  // Subtle sunlit clouds
  board.fillEllipse(x + w * 0.22, y + h * 0.20, 44, 11, [246, 245, 240], 0.75);
  board.fillEllipse(x + w * 0.76, y + h * 0.16, 52, 12, [246, 245, 240], 0.70);

  // Far misty Yangmingshan / Central ridges + fine engraving hatch on shaded slopes
  board.fillPoly([
    [x, y + h * 0.66],
    [x + w * 0.18, y + h * 0.44],
    [x + w * 0.36, y + h * 0.56],
    [x + w * 0.58, y + h * 0.40],
    [x + w * 0.80, y + h * 0.52],
    [x + w, y + h * 0.45],
    [x + w, y + h * 0.75],
    [x, y + h * 0.75],
  ], [148, 169, 179]);

  // Midground forested foothills
  board.fillPoly([
    [x, y + h * 0.74],
    [x + w * 0.14, y + h * 0.57],
    [x + w * 0.33, y + h * 0.65],
    [x + w * 0.52, y + h * 0.55],
    [x + w * 0.74, y + h * 0.62],
    [x + w, y + h * 0.58],
    [x + w, y + h * 0.80],
    [x, y + h * 0.80],
  ], [110, 134, 144]);
  drawHatchLines(board, x + w * 0.52, y + h * 0.56, w * 0.48, h * 0.18, 4.5, 1.4, [72, 94, 106], 0.22);

  // Taiwan Strait strip + 2 distant PLA naval silhouettes + 3 distant aircraft silhouettes (far right horizon)
  board.fillRect(x + w * 0.64, y + h * 0.71, w * 0.36, h * 0.08, [88, 114, 132]);
  for (const sx of [x + w * 0.76, x + w * 0.89]) {
    const sy = y + h * 0.745;
    board.fillPoly([[sx - 11, sy], [sx + 11, sy], [sx + 8, sy + 3.2], [sx - 8, sy + 3.2]], [42, 54, 66]);
    board.fillRect(sx - 3, sy - 3.5, 5, 3.5, [42, 54, 66]);
  }
  for (const [jx, jy] of [[x + w * 0.74, y + h * 0.23], [x + w * 0.83, y + h * 0.28], [x + w * 0.90, y + h * 0.20]]) {
    board.fillPoly([[jx - 7, jy], [jx + 6, jy + 1.5], [jx - 1, jy + 3.2]], [74, 86, 98]);
    board.drawLine(jx - 3, jy - 2, jx - 1, jy + 3.5, 1.2, [74, 86, 98]);
  }

  // City skyline silhouette + Iconic Taipei 101 (right-of-center anchor!)
  const cityY = y + h * 0.76;
  const bldgs: [number, number, number][] = [
    [0.44, 0.06, 0.16], [0.51, 0.05, 0.22], [0.57, 0.05, 0.18],
    [0.72, 0.05, 0.15], [0.78, 0.06, 0.12],
  ];
  for (const [bx, bw, bh] of bldgs) {
    board.fillRect(x + w * bx, cityY - h * bh, w * bw, h * bh, [88, 104, 118]);
    board.fillRect(x + w * bx + 2, cityY - h * bh + 3, w * bw * 0.3, h * bh - 4, [106, 124, 138]);
  }
  // Taipei 101 bamboo-pagoda tiers
  const tCx = x + w * 0.655;
  const tBaseY = cityY + 2;
  board.fillRect(tCx - 13, tBaseY - 22, 26, 22, [60, 88, 104]);
  for (let tier = 0; tier < 8; tier++) {
    const ty = tBaseY - 22 - tier * 10.5;
    const twBot = 10.2 - tier * 0.25;
    const twTop = 12.6 - tier * 0.28;
    board.fillPoly([
      [tCx - twBot, ty],
      [tCx + twBot, ty],
      [tCx + twTop, ty - 9.8],
      [tCx - twTop, ty - 9.8],
    ], tier % 2 === 0 ? [58, 94, 112] : [69, 108, 126]);
    board.drawLine(tCx - twTop, ty - 9.8, tCx + twTop, ty - 9.8, 1.1, [34, 56, 70]);
    // Glass highlight strip
    board.fillRect(tCx - twBot * 0.45, ty - 8.5, 4.2, 7.2, [132, 168, 184], 0.45);
  }
  // Spire
  board.fillRect(tCx - 4.5, tBaseY - 114, 9, 10, [52, 82, 98]);
  board.fillRect(tCx - 1.3, tBaseY - 132, 2.6, 19, [38, 60, 74]);

  // Foreground civic plaza floor
  board.fillRect(x, cityY, w, h - (cityY - y), [218, 211, 196]);
  board.drawLine(x, cityY, x + w, cityY, 1.2, [145, 136, 122]);

  // Background queue of voters near polling plaza
  drawPerson(board, x + w * 0.50, y + h * 0.90, 32, [44, 72, 98], [38, 42, 48], [228, 194, 166], 'walk');
  drawPerson(board, x + w * 0.57, y + h * 0.91, 30, [146, 54, 46], [42, 46, 52], [224, 188, 160], 'stand');
  drawPerson(board, x + w * 0.82, y + h * 0.90, 31, [54, 98, 72], [44, 46, 50], [230, 196, 168], 'walk');
  drawPerson(board, x + w * 0.89, y + h * 0.91, 29, [66, 74, 86], [36, 38, 44], [220, 184, 158], 'stand');

  // Dramatic FOREGROUND Ballot Box + Hand inserting ballot slip (left side!)
  const bx = x + 20;
  const by = y + h * 0.54;
  const bw = 114;
  const bh = h * 0.43;
  // Box top perspective lid
  board.fillPoly([
    [bx + 10, by - 12],
    [bx + bw - 8, by - 12],
    [bx + bw, by],
    [bx, by],
  ], [68, 102, 128]);
  // Ballot slot
  board.fillRect(bx + 32, by - 7.5, 48, 3.6, [22, 28, 36]);
  // Box front face + shaded right side
  board.fillRect(bx, by, bw - 14, bh, [42, 74, 100]);
  board.fillRect(bx + bw - 14, by, 14, bh, [29, 54, 76]);
  board.strokeRect(bx, by, bw, bh, [26, 44, 60], 1.2);
  // Crisp white VOTE plaque on box front
  board.fillRoundRect(bx + 20, by + 16, 62, 22, 2.5, PAL.white);
  drawText(board, 'VOTE', bx + 51, by + 20.5, { face: 'SANS_BOLD', size: 13.5, sx: 1.05, tracking: 0.05, col: PAL.steel, align: 'center' });

  // Crisp ballot paper being inserted into slot + forearm/hand!
  board.fillPoly([
    [bx + 40, by - 28],
    [bx + 72, by - 25],
    [bx + 68, by - 5.5],
    [bx + 39, by - 5.5],
  ], [254, 252, 246]);
  board.strokePoly([
    [bx + 40, by - 28],
    [bx + 72, by - 25],
    [bx + 68, by - 5.5],
    [bx + 39, by - 5.5],
  ], 1.0, [95, 90, 82]);
  // Crimson checkmark/stamp on ballot
  board.drawLine(bx + 49, by - 16, bx + 55, by - 11, 2.0, PAL.crimson);
  board.drawLine(bx + 55, by - 11, bx + 64, by - 22, 2.0, PAL.crimson);
  // Sleeved arm + hand from upper left holding the ballot
  board.fillPoly([
    [x, y + h * 0.24],
    [bx + 44, by - 36],
    [bx + 39, by - 22],
    [x, y + h * 0.36],
  ], [46, 56, 68]);
  board.fillEllipse(bx + 45, by - 29, 10, 7.5, [229, 192, 162]);
  board.fillEllipse(bx + 53, by - 26, 6.5, 4.5, [218, 178, 148]);

  // Crisp ink border
  board.strokeRect(x, y, w, h, PAL.ruleDark, 1);
  board.setClip(null);
}

function drawSceneArt(board: PixelBoard, key: string, r: Rect): void {
  board.setClip(r);
  const { x, y, w, h } = r;

  switch (key) {
    case 'kunar': {
      // Dusty Afghan ochre sky + Hindu Kush peaks + damaged Asadabad school + multi-lobe smoke + red-cross ambulance
      board.fillGradV(x, y, w, h, [235, 214, 184], [218, 189, 152], 14);
      board.fillPoly([[x, y + h * 0.72], [x + w * 0.22, y + h * 0.28], [x + w * 0.45, y + h * 0.54], [x + w * 0.74, y + h * 0.22], [x + w, y + h * 0.56], [x + w, y + h], [x, y + h]], [164, 134, 104]);
      drawHatchLines(board, x + w * 0.16, y + h * 0.30, w * 0.72, h * 0.42, 4.5, 1.3, [122, 95, 70], 0.24);
      board.fillRect(x, y + h * 0.72, w, h * 0.28, [196, 169, 132]);
      // Damaged school building (left-center)
      board.fillRect(x + 14, y + h * 0.44, 78, h * 0.32, [224, 212, 192]);
      board.fillPoly([[x + 12, y + h * 0.44], [x + 94, y + h * 0.44], [x + 88, y + h * 0.38], [x + 18, y + h * 0.38]], [136, 98, 76]);
      // Collapsed breach on right end of school
      board.fillPoly([[x + 74, y + h * 0.44], [x + 92, y + h * 0.44], [x + 92, y + h * 0.76], [x + 68, y + h * 0.76], [x + 78, y + h * 0.58]], [102, 82, 68]);
      for (let i = 0; i < 4; i++) board.fillRect(x + 21 + i * 13, y + h * 0.52, 8, 9, [78, 72, 66]);
      // Billowing multi-lobe dark smoke plume rising right of school
      const smokeCols: [number, number, number, number, RGB][] = [
        [106, 0.56, 18, 13, [76, 70, 66]],
        [120, 0.42, 23, 16, [92, 86, 81]],
        [136, 0.26, 26, 15, [112, 105, 98]],
        [156, 0.18, 22, 12, [132, 125, 118]],
        [114, 0.54, 13, 9, [188, 86, 44]],
      ];
      for (const [sx, sy, rx, ry, col] of smokeCols) {
        board.fillEllipse(x + sx, y + h * sy, rx, ry, col, 0.94);
      }
      // Red-cross ambulance foreground right
      board.fillRoundRect(x + 158, y + h * 0.56, 56, 20, 3, [248, 246, 240]);
      board.fillRect(x + 200, y + h * 0.59, 12, 9, [118, 152, 174]);
      board.fillRect(x + 158, y + h * 0.70, 56, 3.5, PAL.crimson);
      board.fillRect(x + 176, y + h * 0.59, 4, 10, PAL.crimson);
      board.fillRect(x + 173, y + h * 0.62, 10, 4, PAL.crimson);
      board.fillCircle(x + 171, y + h * 0.78, 4.5, [36, 36, 38]);
      board.fillCircle(x + 202, y + h * 0.78, 4.5, [36, 36, 38]);
      break;
    }

    case 'victoria': {
      // Crisp Australian blue daylight + Melbourne skyline (Eureka Tower + Arts Centre spire) + Yarra + ballot booth & voters
      board.fillGradV(x, y, w, h * 0.76, [158, 198, 226], [224, 236, 244], 14);
      // Melbourne skyline
      const sy = y + h * 0.74;
      board.fillRect(x + 18, y + 14, 20, sy - (y + 14), [78, 108, 134]);
      // Eureka Tower gold crown
      board.fillRect(x + 42, y + 5, 16, sy - (y + 5), [44, 78, 110]);
      board.fillRect(x + 42, y + 5, 16, 7, [212, 168, 62]);
      board.fillRect(x + 62, y + 18, 18, sy - (y + 18), [96, 124, 146]);
      // Arts Centre lattice spire
      board.fillPoly([[x + 92, sy], [x + 104, y + 6], [x + 116, sy]], [238, 238, 234]);
      board.drawLine(x + 104, y + 4, x + 104, sy, 1.3, [145, 152, 160]);
      board.fillRect(x + 124, y + 20, 22, sy - (y + 20), [82, 106, 126]);
      // Yarra River reflection strip
      board.fillRect(x, sy, w, h * 0.26, [104, 146, 174]);
      drawHatchLines(board, x, sy + 2, w, h * 0.22, 6, 4.5, [196, 220, 236], 0.35);
      // Polling table + ballot box + voters on foreground bank (right)
      board.fillRect(x + 146, y + h * 0.62, w - 146, h * 0.38, [216, 208, 192]);
      board.fillRect(x + 162, y + h * 0.44, 34, 22, [34, 68, 106]);
      board.fillRect(x + 169, y + h * 0.40, 20, 4, [242, 242, 238]);
      board.fillRect(x + 169, y + h * 0.50, 20, 8, PAL.white);
      drawPerson(board, x + 153, y + h * 0.94, 24, [154, 48, 42], [38, 42, 48], [232, 198, 172], 'walk');
      drawPerson(board, x + 210, y + h * 0.94, 25, [42, 74, 108], [36, 40, 46], [228, 192, 164], 'stand');
      drawPerson(board, x + 226, y + h * 0.94, 23, [64, 96, 72], [44, 46, 52], [226, 190, 164], 'walk');
      break;
    }

    case 'myanmar': {
      // Warm Shan twilight hills + wooden wedding pavilion + colorful bunting + glowing candles + distant jet (NO explosion!)
      board.fillGradV(x, y, w, h * 0.72, [198, 166, 134], [236, 210, 176], 14);
      board.fillPoly([[x, y + h * 0.74], [x + w * 0.30, y + h * 0.46], [x + w * 0.65, y + h * 0.56], [x + w, y + h * 0.40], [x + w, y + h], [x, y + h]], [102, 112, 86]);
      board.fillRect(x, y + h * 0.76, w, h * 0.24, [154, 128, 96]);
      // Wooden wedding pavilion (center)
      board.fillPoly([[x + 36, y + h * 0.46], [x + 120, y + h * 0.20], [x + 204, y + h * 0.46]], [126, 62, 42]);
      board.strokePoly([[x + 36, y + h * 0.46], [x + 120, y + h * 0.20], [x + 204, y + h * 0.46]], 1.2, [74, 34, 22]);
      for (const px of [52, 92, 148, 188]) {
        board.fillRect(x + px, y + h * 0.46, 5, h * 0.38, [104, 68, 42]);
      }
      // Festive wedding bunting triangles strung across eaves
      const buntCols: RGB[] = [PAL.crimson, PAL.gold, [242, 238, 224], PAL.olive, PAL.gold];
      for (let i = 0; i < 11; i++) {
        const bx = x + 48 + i * 13.5;
        board.fillPoly([[bx, y + h * 0.46], [bx + 11, y + h * 0.46], [bx + 5.5, y + h * 0.60]], buntCols[i % buntCols.length]);
      }
      // Warm glowing wedding candles on long table
      board.fillRect(x + 68, y + h * 0.72, 104, 6, [238, 232, 218]);
      for (let i = 0; i < 6; i++) {
        const cx = x + 78 + i * 17;
        board.fillRect(cx - 1.2, y + h * 0.64, 2.4, 8, [252, 248, 236]);
        board.fillCircle(cx, y + h * 0.61, 3.6, [248, 198, 72], 0.45);
        board.fillCircle(cx, y + h * 0.62, 1.8, [255, 234, 128]);
      }
      // Small distant dark jet silhouette upper right
      board.fillPoly([[x + 196, y + 10], [x + 220, y + 13], [x + 202, y + 16]], [48, 46, 52]);
      break;
    }

    case 'russia': {
      // Deep midnight navy + colorful St. Basil's onion domes (left) + glowing emerald radar arcs & delta drones (right)
      board.fillGradV(x, y, w, h, [16, 24, 44], [30, 44, 72], 14);
      // St. Basil's towers & colorful domes (left half)
      board.fillRect(x + 10, y + h * 0.66, 106, h * 0.34, [132, 54, 46]);
      const domes: [number, number, number, RGB, RGB][] = [
        [24, 0.56, 10, [48, 114, 152], PAL.gold],
        [44, 0.44, 12, [178, 52, 42], [242, 232, 194]],
        [66, 0.34, 14, [218, 168, 54], [166, 43, 34]],
        [88, 0.46, 11, [58, 124, 84], PAL.gold],
        [106, 0.58, 9, [166, 48, 42], [238, 224, 192]],
      ];
      for (const [dx, dy, rad, c1, c2] of domes) {
        board.fillRect(x + dx - rad * 0.62, y + h * dy, rad * 1.24, h * (1 - dy), [186, 174, 154]);
        board.fillEllipse(x + dx, y + h * dy - 2, rad * 0.85, rad * 0.72, c1);
        board.fillPoly([[x + dx - 3, y + h * dy - rad * 0.65], [x + dx, y + h * dy - rad * 1.25], [x + dx + 3, y + h * dy - rad * 0.65]], c2);
        board.drawLine(x + dx, y + h * dy - rad * 0.7, x + dx, y + h * dy + rad * 0.5, 1.3, c2);
      }
      // Emerald radar rings + sweep line (right half)
      const rcx = x + 178;
      const rcy = y + h * 0.78;
      for (const rr of [16, 30, 44]) {
        const ringPts: Pt[] = [];
        for (let i = 0; i <= 20; i++) {
          const a = lerp(Math.PI, Math.PI * 2, i / 20);
          ringPts.push([rcx + Math.cos(a) * rr, rcy + Math.sin(a) * rr]);
        }
        board.strokePoly(ringPts, 1.0, [74, 214, 134], false, 0.58);
      }
      board.drawLine(rcx, rcy, rcx + 28, rcy - 34, 1.5, [110, 245, 168], 0.85);
      // 4 crisp delta-wing drone silhouettes
      for (const [drx, dry] of [[146, 14], [174, 24], [202, 15], [220, 32]]) {
        board.fillPoly([[x + drx, y + dry], [x + drx - 9, y + dry + 5], [x + drx + 6, y + dry + 7]], [226, 238, 246]);
        board.fillCircle(x + drx, y + dry + 3, 2.2, [242, 82, 68]);
      }
      break;
    }

    case 'saudi': {
      // Warm Arabian apricot sunset + sculpted desert dunes + Riyadh Kingdom Centre parabolic tower + high intercept starburst
      board.fillGradV(x, y, w, h * 0.78, [238, 164, 108], [248, 216, 162], 14);
      // Sculpted golden sand dunes
      board.fillPoly([[x, y + h * 0.72], [x + w * 0.25, y + h * 0.58], [x + w * 0.56, y + h * 0.74], [x + w, y + h * 0.62], [x + w, y + h], [x, y + h]], [214, 162, 92]);
      board.fillPoly([[x, y + h * 0.82], [x + w * 0.40, y + h * 0.70], [x + w * 0.82, y + h * 0.84], [x + w, y + h * 0.76], [x + w, y + h], [x, y + h]], [186, 134, 68]);
      drawHatchLines(board, x + 6, y + h * 0.74, w * 0.65, h * 0.24, 5, 2.1, [146, 98, 44], 0.24);
      // Riyadh skyline + Kingdom Centre tower (right)
      const rBase = y + h * 0.80;
      board.fillRect(x + 158, rBase - 18, 12, 18, [88, 76, 86]);
      board.fillRect(x + 174, rBase - 24, 11, 24, [76, 66, 78]);
      // Parabolic arch Kingdom Centre skyscraper
      board.fillPoly([[x + 190, rBase], [x + 193, y + 9], [x + 209, y + 9], [x + 212, rBase]], [70, 82, 104]);
      board.fillEllipse(x + 201, y + 16, 4.8, 7.2, [242, 184, 130]);
      board.fillRect(x + 216, rBase - 16, 13, 16, [92, 80, 90]);
      // Missile arc from left & Patriot intercept arc from Riyadh meeting in bright burst!
      const mArc = sampleCubic([x + 14, y + h * 0.64], [x + 48, y + h * 0.26], [x + 86, y + h * 0.16], [x + 122, y + h * 0.24], 16);
      board.strokePoly(mArc, 1.8, [255, 246, 224], false, 0.9);
      const iArc = sampleCubic([x + 176, y + h * 0.68], [x + 158, y + h * 0.44], [x + 140, y + h * 0.30], [x + 122, y + h * 0.24], 12);
      board.strokePoly(iArc, 1.4, PAL.crimson, false, 0.9);
      board.fillCircle(x + 122, y + h * 0.24, 8.5, [252, 124, 52], 0.55);
      board.fillCircle(x + 122, y + h * 0.24, 4.6, [255, 244, 186]);
      break;
    }

    case 'itlos': {
      // Neoclassical court portico + mahogany gavel + Atlantic waves + distant Falklands offshore oil rig (NO scales!)
      board.fillGradV(x, y, w, h * 0.68, [186, 204, 218], [228, 232, 234], 12);
      // Deep South Atlantic waves (right half + bottom)
      board.fillRect(x, y + h * 0.64, w, h * 0.36, [48, 86, 114]);
      for (let i = 0; i < 6; i++) {
        board.drawLine(x + 8 + i * 38, y + h * 0.76 + (i % 2) * 4, x + 32 + i * 38, y + h * 0.76 + (i % 2) * 4, 1.3, [146, 182, 206], 0.6);
      }
      // Courthouse portico (left)
      board.fillPoly([[x + 8, y + 18], [x + 46, y + 5], [x + 84, y + 18]], [198, 188, 170]);
      board.fillRect(x + 12, y + 18, 68, h * 0.52, [224, 216, 202]);
      for (let c = 0; c < 4; c++) {
        board.fillRect(x + 18 + c * 17, y + 20, 6.5, h * 0.48, [242, 238, 228]);
        board.strokeRect(x + 18 + c * 17, y + 20, 6.5, h * 0.48, [148, 138, 124], 0.7);
      }
      // Mahogany gavel & sounding block (center foreground) with crisp bevel highlight
      board.fillRoundRect(x + 96, y + h * 0.62, 38, 9.5, 2, [96, 54, 34]);
      board.fillRect(x + 98, y + h * 0.63, 34, 2.0, [142, 88, 56]);
      board.drawLine(x + 104, y + h * 0.35, x + 150, y + h * 0.60, 4.4, [122, 68, 38]);
      board.fillPoly([[x + 90, y + h * 0.34], [x + 106, y + h * 0.18], [x + 118, y + h * 0.30], [x + 102, y + h * 0.46]], [82, 42, 24]);
      board.drawLine(x + 93, y + h * 0.32, x + 107, y + h * 0.20, 1.5, [156, 102, 68]);
      // Falklands offshore Sea Lion rig (right)
      board.fillRect(x + 178, y + h * 0.48, 38, 8, [62, 68, 76]);
      board.fillRect(x + 184, y + h * 0.56, 4.5, 16, [44, 48, 56]);
      board.fillRect(x + 206, y + h * 0.56, 4.5, 16, [44, 48, 56]);
      board.fillPoly([[x + 190, y + h * 0.48], [x + 197, y + 12], [x + 204, y + h * 0.48]], [78, 84, 92]);
      board.fillCircle(x + 220, y + h * 0.38, 4.2, [238, 118, 44]);
      break;
    }

    case 'la': {
      // Golden California sky + swaying palm trees + Manhattan Beach pier + white seismograph tape with crimson M5.0 spike
      board.fillGradV(x, y, w, h * 0.70, [242, 210, 158], [248, 232, 198], 12);
      // Ocean & beach
      board.fillRect(x, y + h * 0.64, w, h * 0.22, [64, 126, 158]);
      board.fillRect(x, y + h * 0.82, w, h * 0.18, [224, 196, 146]);
      // Wooden Manhattan Beach pier & roundhouse
      board.fillRect(x + 68, y + h * 0.60, 122, 4, [116, 84, 58]);
      for (let p = 0; p < 7; p++) board.fillRect(x + 74 + p * 18, y + h * 0.64, 3, 14, [88, 62, 42]);
      board.fillRect(x + 170, y + h * 0.44, 22, 16, [238, 226, 204]);
      board.fillPoly([[x + 166, y + h * 0.44], [x + 181, y + h * 0.34], [x + 196, y + h * 0.44]], PAL.crimson);
      // Curved California palm silhouettes (left)
      for (const [px, ph] of [[24, 44], [48, 36]]) {
        const trunk = sampleCubic([x + px, y + h * 0.96], [x + px + 4, y + h * 0.66], [x + px + 10, y + h * 0.44], [x + px + 14, y + h - ph], 10);
        board.strokePoly(trunk, 3.4, [84, 64, 46], false);
        const top = trunk[trunk.length - 1];
        for (const [fx, fy] of [[-16, -4], [-13, 6], [16, -5], [15, 6], [2, -10]]) {
          board.drawLine(top[0], top[1], top[0] + fx, top[1] + fy, 2.2, [56, 98, 62]);
        }
      }
      // Crisp seismograph tape upper right with dramatic M5.0 crimson spike!
      board.fillRect(x + 92, y + 6, 138, 20, [252, 250, 245], 0.94);
      board.strokeRect(x + 92, y + 6, 138, 20, [132, 124, 112], 0.8);
      const seisPts: Pt[] = [
        [x + 96, y + 16], [x + 122, y + 16], [x + 132, y + 14], [x + 140, y + 19],
        [x + 147, y + 8], [x + 153, y + 24], [x + 160, y + 9], [x + 167, y + 22],
        [x + 174, y + 12], [x + 183, y + 19], [x + 194, y + 15], [x + 226, y + 16],
      ];
      board.strokePoly(seisPts, 1.5, PAL.crimson, false);
      break;
    }

    case 'tbilisi': {
      // Dusk sky + Freedom Square colonnade + COMPLETE 5-CROSS GEORGIAN FLAG + EU flag + varied protesters
      board.fillGradV(x, y, w, h, [44, 62, 92], [72, 92, 122], 12);
      // Classical Freedom Square colonnade facade
      board.fillRect(x, y + h * 0.36, w, h * 0.44, [182, 170, 152]);
      for (let i = 0; i < 10; i++) {
        board.fillRect(x + 8 + i * 24, y + h * 0.40, 12, h * 0.36, [126, 114, 98]);
      }
      board.fillRect(x, y + h * 0.78, w, h * 0.22, [82, 78, 76]);

      // LARGE COMPLETE 5-CROSS GEORGIAN FLAG (left-center — unmistakable!)
      const gx = x + 28;
      const gy = y + 6;
      const gw = 66;
      const gh = 36;
      board.drawLine(gx, gy, gx, y + h * 0.94, 1.8, [224, 218, 204]);
      board.fillRect(gx, gy, gw, gh, [252, 250, 246]);
      board.strokeRect(gx, gy, gw, gh, [80, 76, 72], 0.8);
      // 1 big central crimson cross
      board.fillRect(gx + gw * 0.5 - 4.2, gy, 8.4, gh, PAL.crimson);
      board.fillRect(gx, gy + gh * 0.5 - 4.0, gw, 8.0, PAL.crimson);
      // 4 crisp crimson Bolnisi crosslets, one centered in EACH quadrant!
      for (const qx of [gx + gw * 0.23, gx + gw * 0.77]) {
        for (const qy of [gy + gh * 0.24, gy + gh * 0.76]) {
          board.fillRect(qx - 1.5, qy - 4.5, 3.0, 9.0, PAL.crimson);
          board.fillRect(qx - 4.5, qy - 1.5, 9.0, 3.0, PAL.crimson);
        }
      }

      // EU Flag with gold star ring (right-center)
      const ex = x + 132;
      const ey = y + 8;
      const ew = 52;
      const eh = 32;
      board.drawLine(ex, ey, ex, y + h * 0.94, 1.8, [224, 218, 204]);
      board.fillRect(ex, ey, ew, eh, [28, 62, 134]);
      for (let s = 0; s < 10; s++) {
        const a = (s / 10) * Math.PI * 2;
        board.fillCircle(ex + ew * 0.5 + Math.cos(a) * 9.5, ey + eh * 0.5 + Math.sin(a) * 9.5, 1.5, [242, 202, 54]);
      }

      // Varied protesters across foreground (diverse heights, coat colors, poses!)
      drawPerson(board, x + 22, y + h * 0.98, 22, [154, 48, 42], [32, 34, 40], [230, 196, 170], 'wave');
      drawPerson(board, x + 54, y + h * 0.98, 25, [38, 64, 96], [34, 36, 42], [224, 188, 162], 'stand');
      drawPerson(board, x + 88, y + h * 0.98, 21, [66, 94, 68], [38, 40, 44], [232, 198, 172], 'walk');
      drawPerson(board, x + 120, y + h * 0.98, 24, [118, 72, 48], [32, 34, 38], [228, 192, 166], 'wave');
      drawPerson(board, x + 162, y + h * 0.98, 23, [46, 56, 78], [36, 38, 42], [224, 188, 162], 'stand');
      drawPerson(board, x + 206, y + h * 0.98, 22, [142, 54, 52], [34, 36, 40], [230, 194, 168], 'wave');
      break;
    }

    case 'crete': {
      // Bright Aegean sky + Crete limestone cliffs + choppy turquoise waves + raft + Coast Guard bow + bright orange lifebuoy!
      board.fillGradV(x, y, w, h * 0.52, [146, 198, 230], [218, 236, 246], 12);
      // Rugged limestone Crete cliffs (left)
      board.fillPoly([[x, y + h * 0.54], [x + 14, y + 10], [x + 48, y + 16], [x + 76, y + h * 0.54]], [198, 184, 158]);
      drawHatchLines(board, x + 8, y + 14, 56, h * 0.38, 4.5, 1.4, [148, 134, 110], 0.28);
      // Turquoise Mediterranean sea
      board.fillGradV(x, y + h * 0.50, w, h * 0.50, [42, 114, 148], [26, 76, 108], 10);
      for (let i = 0; i < 8; i++) {
        board.drawLine(x + 6 + i * 30, y + h * 0.62 + (i % 2) * 6, x + 24 + i * 30, y + h * 0.62 + (i % 2) * 6, 1.2, [196, 226, 238], 0.55);
      }
      // Migrant inflatable raft (center-left)
      board.fillRoundRect(x + 84, y + h * 0.56, 56, 10, 5, [54, 62, 68]);
      for (const ox of [94, 104, 114, 124, 132]) {
        board.fillCircle(x + ox, y + h * 0.52, 2.8, [44, 42, 46]);
        board.fillRect(x + ox - 2.6, y + h * 0.54, 5.2, 5, ox % 20 === 4 ? [228, 108, 42] : [64, 82, 106]);
      }
      // Greek Coast Guard rescue vessel bow (right)
      board.fillPoly([[x + 170, y + h * 0.52], [x + w, y + h * 0.48], [x + w, y + h * 0.68], [x + 182, y + h * 0.68]], [244, 244, 240]);
      board.fillPoly([[x + 182, y + h * 0.52], [x + 194, y + h * 0.51], [x + 198, y + h * 0.68], [x + 186, y + h * 0.68]], [36, 98, 166]);
      // Prominent bright rescue-orange lifebuoy in foreground!
      const lx = x + 64;
      const ly = y + h * 0.78;
      board.fillCircle(lx, ly, 12.5, [236, 98, 36]);
      board.fillCircle(lx, ly, 5.8, [34, 88, 118]);
      board.fillRect(lx - 12.5, ly - 2, 7, 4, PAL.white);
      board.fillRect(lx + 5.5, ly - 2, 7, 4, PAL.white);
      board.fillRect(lx - 2, ly - 12.5, 4, 7, PAL.white);
      board.fillRect(lx - 2, ly + 5.5, 4, 7, PAL.white);
      break;
    }

    case 'copa': {
      // Floodlit Centenario night stadium + gleaming golden Libertadores trophy + emerald/gold confetti
      board.fillGradV(x, y, w, h, [18, 30, 52], [28, 52, 78], 12);
      // Stadium light beams + stands
      for (const tx of [36, 204]) {
        board.fillRect(x + tx - 2, y + 6, 4, h * 0.56, [118, 128, 140]);
        board.fillRect(x + tx - 10, y + 4, 20, 6, [248, 246, 224]);
        board.fillPoly([[x + tx - 10, y + 10], [x + tx + 10, y + 10], [x + tx + 34, y + h * 0.80], [x + tx - 34, y + h * 0.80]], [248, 244, 206], 0.14);
      }
      board.fillRect(x, y + h * 0.64, w, h * 0.36, [38, 108, 64]);
      board.strokeRect(x + 28, y + h * 0.68, w - 56, h * 0.24, [212, 232, 214], 1.1);
      // Iconic golden Copa Libertadores trophy (center hero object!)
      const cx = x + w * 0.5;
      board.fillRect(cx - 14, y + h * 0.62, 28, 18, [108, 68, 42]);
      board.fillRect(cx - 11, y + h * 0.54, 22, 9, [196, 202, 208]);
      board.fillCircle(cx, y + h * 0.36, 12.5, [224, 178, 56]);
      board.fillCircle(cx - 3.5, y + h * 0.32, 4.5, [252, 226, 126]);
      board.fillCircle(cx, y + h * 0.17, 3.6, [238, 194, 72]);
      // Winged trophy handles
      board.strokePoly([[cx - 12, y + h * 0.32], [cx - 21, y + h * 0.36], [cx - 16, y + h * 0.48], [cx - 9, y + h * 0.46]], 2.2, [218, 170, 48], false);
      board.strokePoly([[cx + 12, y + h * 0.32], [cx + 21, y + h * 0.36], [cx + 16, y + h * 0.48], [cx + 9, y + h * 0.46]], 2.2, [218, 170, 48], false);
      // Emerald & gold confetti flakes
      const rng = makeRng(20261128);
      for (let i = 0; i < 24; i++) {
        const cfX = x + 12 + rng() * (w - 24);
        const cfY = y + 6 + rng() * (h * 0.58);
        board.fillRect(cfX, cfY, 3.5, 2.2, i % 2 === 0 ? [58, 178, 96] : [244, 204, 68]);
      }
      break;
    }

    case 'sa_funeral': {
      // Dignified soft sky + rolling Eastern Cape green hills + 6-color South African flag at HALF-MAST + mourners & wreath
      board.fillGradV(x, y, w, h * 0.66, [186, 198, 208], [226, 228, 224], 12);
      board.fillPoly([[x, y + h * 0.68], [x + w * 0.32, y + h * 0.48], [x + w * 0.68, y + h * 0.56], [x + w, y + h * 0.46], [x + w, y + h], [x, y + h]], [92, 118, 82]);
      board.fillPoly([[x, y + h * 0.76], [x + w * 0.45, y + h * 0.64], [x + w, y + h * 0.72], [x + w, y + h], [x, y + h]], [72, 98, 64]);
      drawHatchLines(board, x, y + h * 0.64, w, h * 0.32, 5.5, 2.2, [52, 74, 46], 0.22);

      // Flagpole + 6-COLOR SOUTH AFRICAN FLAG AT HALF-MAST!
      const fx = x + 52;
      const fy = y + 16; // lowered to half-mast!
      const fw = 54;
      const fh = 32;
      board.drawLine(fx, y + 4, fx, y + h * 0.94, 2.0, [236, 234, 226]);
      board.fillCircle(fx, y + 4, 2.2, [212, 172, 62]);
      // Top crimson, bottom navy, white fimbriation, green Y-pall, gold & black hoist triangle
      board.fillRect(fx, fy, fw, fh * 0.5, [196, 44, 38]);
      board.fillRect(fx, fy + fh * 0.5, fw, fh * 0.5, [22, 48, 120]);
      // White bands
      board.fillRect(fx, fy + fh * 0.33, fw, fh * 0.34, PAL.white);
      board.fillPoly([[fx, fy], [fx + 10, fy], [fx + 29, fy + fh * 0.5], [fx + 10, fy + fh], [fx, fy + fh]], PAL.white);
      // Green Y-pall
      board.fillRect(fx, fy + fh * 0.39, fw, fh * 0.22, [22, 118, 64]);
      board.fillPoly([[fx, fy], [fx + 6, fy], [fx + 24, fy + fh * 0.5], [fx + 6, fy + fh], [fx, fy + fh]], [22, 118, 64]);
      // Gold fimbriation + black hoist triangle
      board.fillPoly([[fx, fy + 4.5], [fx + 18, fy + fh * 0.5], [fx, fy + fh - 4.5]], [236, 182, 42]);
      board.fillPoly([[fx, fy + 8], [fx + 13.5, fy + fh * 0.5], [fx, fy + fh - 8]], [24, 24, 26]);

      // Floral wreath & solemn bowed mourners (right)
      board.fillCircle(x + 136, y + h * 0.80, 8.5, [242, 240, 232]);
      board.fillCircle(x + 136, y + h * 0.80, 4.2, [72, 98, 64]);
      board.fillCircle(x + 132, y + h * 0.77, 1.8, PAL.crimson);
      board.fillCircle(x + 140, y + h * 0.83, 1.8, PAL.gold);
      drawPerson(board, x + 166, y + h * 0.94, 24, [30, 32, 36], [24, 24, 28], [134, 92, 68], 'bow');
      drawPerson(board, x + 190, y + h * 0.94, 25, [36, 38, 42], [24, 26, 30], [122, 82, 60], 'stand');
      drawPerson(board, x + 214, y + h * 0.94, 23, [28, 30, 34], [22, 24, 28], [138, 96, 72], 'bow');
      break;
    }

    case 'macys': {
      // Bright NYC blue sky + Art Deco skyscrapers (Chrysler + Empire State) + giant '100' balloon + balloons + confetti (ZERO crowd!)
      board.fillGradV(x, y, w, h, [132, 184, 224], [214, 234, 248], 14);
      // Art Deco Manhattan skyline
      const bCol: RGB = [114, 132, 150];
      board.fillRect(x + 8, y + h * 0.42, 22, h * 0.58, bCol);
      // Chrysler Building Art Deco terraced spire
      board.fillRect(x + 36, y + h * 0.32, 18, h * 0.68, [96, 114, 134]);
      board.fillPoly([[x + 38, y + h * 0.32], [x + 45, y + 6], [x + 52, y + h * 0.32]], [142, 160, 178]);
      board.fillRect(x + 60, y + h * 0.52, 24, h * 0.48, [128, 144, 160]);
      // Empire State Building (right)
      board.fillRect(x + 186, y + h * 0.36, 22, h * 0.64, [92, 110, 130]);
      board.fillRect(x + 191, y + h * 0.22, 12, h * 0.14, [108, 126, 146]);
      board.fillRect(x + 196, y + 4, 2.2, h * 0.18, [74, 92, 112]);
      board.fillRect(x + 214, y + h * 0.48, 22, h * 0.52, bCol);
      // Tether strings + floating parade balloons (teal, golden, giant crimson '100')
      board.drawLine(x + 88, y + h * 0.52, x + 82, y + h, 0.9, [92, 96, 102]);
      board.drawLine(x + 124, y + h * 0.54, x + 124, y + h, 0.9, [92, 96, 102]);
      board.drawLine(x + 160, y + h * 0.56, x + 166, y + h, 0.9, [92, 96, 102]);
      board.fillEllipse(x + 88, y + h * 0.44, 15, 11, [48, 144, 156]);
      board.fillEllipse(x + 160, y + h * 0.46, 14, 10.5, [224, 174, 52]);
      // Giant crimson '100' centennial balloon
      board.fillEllipse(x + 124, y + h * 0.38, 26, 16.5, PAL.crimson);
      board.fillEllipse(x + 116, y + h * 0.29, 8, 3.5, [216, 106, 94], 0.55);
      drawText(board, '100', x + 124, y + h * 0.24, { face: 'SANS_BOLD', size: 14, sx: 1.0, tracking: 0.02, col: PAL.white, align: 'center' });
      // Cheerful confetti
      const rng = makeRng(1002026);
      const cols: RGB[] = [PAL.crimson, PAL.gold, [48, 144, 156], PAL.white];
      for (let i = 0; i < 20; i++) {
        board.fillRect(x + 10 + rng() * (w - 20), y + 5 + rng() * (h * 0.8), 3.2, 2.2, cols[i % cols.length]);
      }
      break;
    }

    default:
      board.fillRect(x, y, w, h, PAL.paperWarm);
  }

  board.strokeRect(x, y, w, h, PAL.ruleDark, 0.9);
  board.setClip(null);
}

// ============================================================================
// 7. EQUIRECTANGULAR WORLD MAP WITH COORDINATE DOTS & LEADER LINES
// ============================================================================

const MAP_LON_MIN = -132;
const MAP_LON_MAX = 175;
const MAP_LAT_MIN = -64; // Guarantees #7 Falklands (-51.70, -57.85) stays well inside frame!
const MAP_LAT_MAX = 72;

function projectLatLon(lat: number, lon: number, r: Rect): Pt {
  const u = (lon - MAP_LON_MIN) / (MAP_LON_MAX - MAP_LON_MIN);
  const v = (MAP_LAT_MAX - lat) / (MAP_LAT_MAX - MAP_LAT_MIN);
  return [r.x + u * r.w, r.y + v * r.h];
}

// Simplified geographically faithful continent/island outlines (lat, lon pairs)
const WORLD_POLYS: readonly (readonly [number, number][])[] = [
  // North America
  [[70, -130], [66, -125], [60, -130], [54, -129], [48, -124], [40, -124], [34, -120], [32, -117], [23, -110], [20, -105], [14, -92], [8, -80], [10, -76], [16, -84], [21, -87], [22, -97], [29, -95], [30, -85], [25, -80], [31, -81], [35, -75], [41, -70], [45, -60], [52, -55], [60, -64], [64, -78], [56, -80], [60, -94], [69, -96], [71, -116]],
  // Greenland
  [[60, -44], [66, -54], [72, -55], [72, -22], [65, -36]],
  // South America
  [[11, -75], [10, -62], [4, -51], [-5, -35], [-16, -39], [-23, -43], [-35, -53], [-42, -64], [-54, -68], [-55, -73], [-42, -74], [-18, -71], [-5, -81], [5, -77]],
  // Falklands
  [[-51.1, -60.5], [-51.1, -57.5], [-52.3, -57.5], [-52.3, -60.5]],
  // UK & Ireland
  [[58, -6], [58, -2], [51, 1], [50, -5], [54, -6]],
  // Europe + Scandinavia + Balkans + Greece
  [[36, -9], [43, -9], [44, -2], [48, -4], [51, 2], [54, 9], [58, 6], [64, 10], [70, 20], [70, 32], [66, 40], [60, 30], [55, 20], [54, 14], [58, 12], [59, 18], [64, 21], [66, 28], [68, 42], [70, 60], [55, 60], [46, 48], [44, 40], [42, 42], [41, 29], [38, 24], [37, 22], [41, 19], [45, 13], [40, 18], [38, 15], [44, 9], [43, 3], [36, -5]],
  // Crete
  [[35.6, 23.5], [35.6, 26.3], [34.8, 26.3], [34.8, 23.5]],
  // Africa
  [[36, -6], [37, 10], [32, 15], [31, 32], [22, 37], [12, 44], [11, 51], [2, 45], [-10, 40], [-24, 35], [-34, 26], [-34, 18], [-22, 14], [-6, 12], [4, 9], [5, -8], [15, -17], [28, -13]],
  // Madagascar
  [[-12, 49], [-16, 50], [-25, 47], [-25, 44], [-16, 44]],
  // Asia + Arabian Peninsula + India + SE Asia
  [[41, 28], [42, 41], [47, 48], [55, 60], [70, 60], [72, 105], [68, 140], [64, 174], [58, 162], [51, 156], [56, 140], [46, 136], [39, 128], [35, 129], [36, 126], [40, 121], [35, 119], [30, 122], [22, 114], [20, 106], [11, 109], [9, 105], [14, 100], [5, 103], [1, 104], [7, 99], [16, 97], [22, 91], [20, 86], [8, 77], [22, 69], [25, 62], [26, 56], [22, 59], [13, 45], [16, 42], [29, 35], [36, 36], [37, 27]],
  // Taiwan
  [[25.3, 121.0], [25.3, 122.1], [21.9, 121.4], [22.2, 120.2]],
  // Japan
  [[44, 145], [40, 142], [35, 140], [33, 130], [36, 136], [41, 140]],
  // Sumatra / Java / Borneo / Philippines
  [[5, 95], [-6, 105], [-6, 103], [2, 98]],
  [[-6, 106], [-8, 114], [-8, 106]],
  [[6, 117], [1, 118], [-3, 115], [-2, 110], [2, 110]],
  [[18, 121], [14, 122], [14, 120], [18, 120]],
  // Australia
  [[-12, 131], [-12, 136], [-16, 137], [-11, 142], [-20, 149], [-28, 153], [-38, 149], [-39, 143], [-35, 136], [-32, 126], [-34, 115], [-22, 114], [-15, 124]],
  // Tasmania
  [[-40.8, 144.6], [-40.8, 148.3], [-43.6, 147.8], [-43.4, 145.4]],
  // New Zealand
  [[-35, 173], [-38, 175], [-41, 174], [-46, 168], [-45, 167], [-39, 174]],
];

interface MapPinAudit {
  pinCount: number;
  minBadgeDist: number;
  minEdgeClearance: number;
  collisions: number;
  clipped: number;
}

function drawWorldMapPanel(board: PixelBoard, panel: Rect): MapPinAudit {
  board.fillRect(panel.x, panel.y, panel.w, panel.h, PAL.cardBg);
  board.strokeRect(panel.x, panel.y, panel.w, panel.h, PAL.rule, 1);

  // Panel header
  drawText(board, 'WHERE IT HAPPENED', panel.x + 8, panel.y + 5.2, {
    face: 'SANS_BOLD', size: 8.8, sx: 0.94, tracking: 0.035, col: PAL.crimson,
  });
  drawText(board, '13 SCENES • COORD PINS', panel.x + panel.w - 8, panel.y + 5.6, {
    face: 'SANS_REG', size: 8.2, sx: 0.96, tracking: 0.02, col: PAL.inkMuted, align: 'right',
  });

  // Tall map frame
  const mapR: Rect = { x: panel.x + 6, y: panel.y + 17.5, w: panel.w - 12, h: 109 };
  board.setClip(mapR);
  board.fillGradV(mapR.x, mapR.y, mapR.w, mapR.h, PAL.mapOcean, PAL.mapOceanDeep, 10);

  // Subtle graticule (equator + tropics + meridians)
  for (const lat of [-30, 0, 30]) {
    const [, py] = projectLatLon(lat, 0, mapR);
    board.drawLine(mapR.x, py, mapR.x + mapR.w, py, lat === 0 ? 0.8 : 0.55, PAL.mapGrid, lat === 0 ? 0.9 : 0.65);
  }
  for (const lon of [-90, -30, 30, 90, 150]) {
    const [px] = projectLatLon(0, lon, mapR);
    board.drawLine(px, mapR.y, px, mapR.y + mapR.h, 0.55, PAL.mapGrid, 0.65);
  }

  // Continents
  for (const polyLL of WORLD_POLYS) {
    const pts = polyLL.map(([la, lo]) => projectLatLon(la, lo, mapR));
    board.fillPoly(pts, PAL.mapLand);
    board.strokePoly(pts, 0.7, PAL.mapLandEdge, true, 0.85);
  }

  // Gather all 13 terrestrial pins
  const pins = [
    { pin: HERO_STORY.pin, lat: HERO_STORY.lat, lon: HERO_STORY.lon, dx: HERO_STORY.labelDx, dy: HERO_STORY.labelDy, name: HERO_STORY.mapLabel },
    ...SCENE_STORIES.map((s) => ({ pin: s.pin, lat: s.lat, lon: s.lon, dx: s.labelDx, dy: s.labelDy, name: s.mapLabel })),
  ];

  const badgeR = 5.4;
  const placed: { pin: number; px: number; py: number; lx: number; ly: number }[] = [];

  for (const p of pins) {
    const [px, py] = projectLatLon(p.lat, p.lon, mapR);
    const lx = px + p.dx;
    const ly = py + p.dy;
    placed.push({ pin: p.pin, px, py, lx, ly });
  }

  // Pass 1: leader lines + exact coordinate dots
  for (const item of placed) {
    board.drawLine(item.px, item.py, item.lx, item.ly, 0.95, PAL.inkSoft, 0.88);
    board.fillCircle(item.px, item.py, 3.0, PAL.white, 0.95);
    board.fillCircle(item.px, item.py, 2.0, PAL.crimson, 1.0);
  }

  // Pass 2: clean numbered callout discs with crisp white halos
  for (const item of placed) {
    board.fillCircle(item.lx, item.ly, badgeR + 1.1, PAL.white, 0.96);
    board.fillCircle(item.lx, item.ly, badgeR, PAL.crimson, 1.0);
    const numStr = String(item.pin);
    const numSize = numStr.length > 1 ? 6.9 : 7.6;
    drawText(board, numStr, item.lx, item.ly - numSize * 0.50, {
      face: 'SANS_BOLD', size: numSize, sx: numStr.length > 1 ? 0.90 : 1.0, tracking: 0.01, col: PAL.white, align: 'center',
    });
  }

  board.setClip(null);
  board.strokeRect(mapR.x, mapR.y, mapR.w, mapR.h, PAL.ruleDark, 0.85);

  // Audit badge spacing & border clearance
  let minBadgeDist = Infinity;
  let collisions = 0;
  let minEdgeClearance = Infinity;
  let clipped = 0;

  for (let i = 0; i < placed.length; i++) {
    const a = placed[i];
    const clr = Math.min(
      a.lx - (badgeR + 1.1) - mapR.x,
      mapR.x + mapR.w - (a.lx + badgeR + 1.1),
      a.ly - (badgeR + 1.1) - mapR.y,
      mapR.y + mapR.h - (a.ly + badgeR + 1.1)
    );
    if (clr < minEdgeClearance) minEdgeClearance = clr;
    if (clr < 0) clipped++;
    for (let j = i + 1; j < placed.length; j++) {
      const b = placed[j];
      const d = Math.hypot(a.lx - b.lx, a.ly - b.ly);
      if (d < minBadgeDist) minBadgeDist = d;
      if (d < (badgeR + 1.1) * 2) collisions++;
    }
  }

  // Compact 3-line location index beneath map (matches card numbers 1..13)
  const keyRows = [
    '1 Taipei · 2 Kunar · 3 Melbourne · 4 Moe Bye · 5 Moscow',
    '6 Riyadh · 7 Falklands · 8 L.A. · 9 Tbilisi · 10 Crete',
    '11 Montevideo · 12 E. Cape · 13 New York',
  ];
  const keyTopY = mapR.y + mapR.h + 5;
  for (let i = 0; i < keyRows.length; i++) {
    drawTextBounded(board, keyRows[i], panel.x + 8, keyTopY + i * 11.2, panel.w - 16, {
      face: 'SANS_REG', size: 8.6, sx: 0.96, tracking: 0.01, col: PAL.inkSoft,
    }, true);
  }

  return { pinCount: placed.length, minBadgeDist, minEdgeClearance, collisions, clipped };
}

// ============================================================================
// 8. FULL BROADSHEET COMPOSITION (1024 x 1024)
// ============================================================================

interface LayoutAudit {
  datePx: number;
  bodyPx: number;
  digestPx: number;
  digestLeading: number;
  footerPx: number;
  headlineRatios: { pin: number; pct: number; px: number }[];
  mapAudit: MapPinAudit;
}

function drawBadgePill(board: PixelBoard, tier: Tier, xRight: number, y: number, height = 11.5): number {
  const st = TIER_STYLE[tier];
  const fs = 7.3;
  const tw = measureText(st.label, 'SANS_BOLD', fs, 0.90, 0.025);
  const pw = tw + 8;
  const px = xRight - pw;
  board.fillRoundRect(px, y, pw, height, 2.0, st.bg);
  drawText(board, st.label, px + pw * 0.5, y + (height - fs) * 0.5 + 0.1, {
    face: 'SANS_BOLD', size: fs, sx: 0.90, tracking: 0.025, col: st.fg, align: 'center',
  });
  return pw;
}

function renderBroadsheet(tally: EditionTally): { board: PixelBoard; audit: LayoutAudit } {
  const W = 1024;
  const H = 1024;
  const M = 14;
  const INNER = W - M * 2; // 996 px
  const board = new PixelBoard(W, H, PAL.paper);

  // Subtle decorative top double rule
  board.fillRect(M, 6, INNER, 2.2, PAL.ink);

  // ---------------- BAND 1: CLASSIC HEAVY SERIF NAMEPLATE ----------------
  const band1Y = 11;
  drawText(board, 'THE SATURDAY WORLD', M, band1Y, {
    face: 'SERIF', size: 24.5, sx: 1.04, tracking: 0.045, col: PAL.ink,
  });
  const metaRight = `${tally.stories} STORIES  •  ${tally.regions.size} REGIONS  •  ${tally.scenes} SCENES`;
  drawText(board, metaRight, M + INNER, band1Y + 11.5, {
    face: 'SANS_BOLD', size: 9.6, sx: 1.0, tracking: 0.045, col: PAL.inkSoft, align: 'right',
  });
  board.fillRect(M, 38.5, INNER, 0.9, PAL.ruleDark);

  // ---------------- BAND 2: GIANT CENTERED DATE (>=22px) ----------------
  const datePx = 25.5;
  const dateY = 42.5;
  const dateStr = 'SATURDAY 28 NOVEMBER 2026';
  const dateW = measureText(dateStr, 'SERIF', datePx, 1.03, 0.04);
  const dateLeft = W * 0.5 - dateW * 0.5;
  const dateRight = W * 0.5 + dateW * 0.5;
  // Flanking classic newspaper double rules
  if (dateLeft - M > 18) {
    board.fillRect(M, dateY + 10.5, dateLeft - M - 12, 1.0, PAL.ruleDark);
    board.fillRect(M, dateY + 14.5, dateLeft - M - 12, 0.8, PAL.rule);
    board.fillRect(dateRight + 12, dateY + 10.5, M + INNER - (dateRight + 12), 1.0, PAL.ruleDark);
    board.fillRect(dateRight + 12, dateY + 14.5, M + INNER - (dateRight + 12), 0.8, PAL.rule);
  }
  drawText(board, dateStr, W * 0.5, dateY, {
    face: 'SERIF', size: datePx, sx: 1.03, tracking: 0.04, col: PAL.ink, align: 'center',
  });
  board.fillRect(M, 71, INNER, 1.4, PAL.ink);

  // ---------------- BAND 3: SUMMARY DECK + SATURDAY UTC STRIP ----------------
  const deckStr = 'KMT retains Taipei as nuclear revival passes  •  Afghan school blast kills 10  •  Liberals oust Labor in Victoria';
  drawTextBounded(board, deckStr, W * 0.5, 74.5, INNER, {
    face: 'SANS_BOLD', size: 9.8, sx: 0.98, tracking: 0.015, col: PAL.crimson, align: 'center',
  }, true);

  const utcY = 88;
  board.fillRect(M, utcY, INNER, 16, PAL.paperWarm);
  board.fillRect(M, utcY, 88, 16, PAL.crimson);
  drawText(board, 'SATURDAY UTC', M + 44, utcY + 4.0, {
    face: 'SANS_BOLD', size: 8.1, sx: 0.88, tracking: 0.025, col: PAL.white, align: 'center',
  });

  // Evenly distribute 6 UTC timeline nodes across remaining 908px
  const utcStart = M + 96;
  const utcSpan = INNER - 104;
  const nodeWidths = UTC_NODES.map((n) => measureText(`${n.time} `, 'SANS_BOLD', 8.8, 0.90, 0.012) + measureText(n.label, 'SANS_REG', 9.0, 0.96, 0.014));
  const totalNodeW = nodeWidths.reduce((a, b) => a + b, 0);
  const nodeGap = (utcSpan - totalNodeW) / (UTC_NODES.length - 1);
  let curUtcX = utcStart;
  for (let i = 0; i < UTC_NODES.length; i++) {
    const n = UTC_NODES[i];
    const tw = drawText(board, `${n.time} `, curUtcX, utcY + 3.6, {
      face: 'SANS_BOLD', size: 8.8, sx: 0.90, tracking: 0.012, col: PAL.crimson,
    });
    drawText(board, n.label, curUtcX + tw, utcY + 3.6, {
      face: 'SANS_REG', size: 9.0, sx: 0.96, tracking: 0.014, col: PAL.inkSoft,
    });
    curUtcX += nodeWidths[i] + nodeGap;
    if (i < UTC_NODES.length - 1) {
      drawText(board, '·', curUtcX - nodeGap * 0.5, utcY + 3.6, {
        face: 'SANS_BOLD', size: 8.8, col: PAL.inkMuted, align: 'center',
      });
    }
  }
  board.fillRect(M, 106, INNER, 1.0, PAL.ruleDark);

  // ---------------- BAND 4: HERO #1 TAIWAN (LEFT 656px) + TALL WORLD MAP (RIGHT 330px) ----------------
  const band4Y = 108;
  const band4H = 168;
  const heroW = 656;
  const mapGap = 10;
  const mapW = INNER - heroW - mapGap; // 330 px

  // Hero container
  board.fillRect(M, band4Y, heroW, band4H, PAL.cardBg);
  board.strokeRect(M, band4Y, heroW, band4H, PAL.rule, 1);

  // Hero Left Art Panel (294 x 156 px)
  const heroArtR: Rect = { x: M + 6, y: band4Y + 6, w: 294, h: 156 };
  drawHeroTaiwanArt(board, heroArtR);
  // Pin #1 badge cleanly at top-left of art
  board.fillCircle(heroArtR.x + 11, heroArtR.y + 11, 7.6, PAL.white, 0.95);
  board.fillCircle(heroArtR.x + 11, heroArtR.y + 11, 6.4, PAL.crimson);
  drawText(board, '1', heroArtR.x + 11, heroArtR.y + 6.5, {
    face: 'SANS_BOLD', size: 9.0, col: PAL.white, align: 'center',
  });
  // Bottom dark caption strip on hero art
  board.fillRect(heroArtR.x + 1, heroArtR.y + heroArtR.h - 15, heroArtR.w - 2, 14, [24, 28, 34], 0.86);
  drawTextBounded(board, 'Taipei 101 & local polls  •  Taipei says 33 PLA aircraft & 8 ships', heroArtR.x + 6, heroArtR.y + heroArtR.h - 12.2, heroArtR.w - 12, {
    face: 'SANS_REG', size: 8.3, sx: 0.95, tracking: 0.01, col: [242, 240, 232],
  }, true);

  // Hero Right Election Column (338 px wide)
  const hcX = heroArtR.x + heroArtR.w + 10;
  const hcW = heroW - (hcX - M) - 8; // 338 px
  let hy = band4Y + 6;

  // Meta row: E. ASIA · POLITICS · 08:00 UTC + CONFIRMED pill
  drawText(board, `${HERO_STORY.region} · ${HERO_STORY.beat.toUpperCase()}`, hcX, hy, {
    face: 'SANS_BOLD', size: 8.4, sx: 0.94, tracking: 0.02, col: PAL.crimson,
  });
  const regW = measureText(`${HERO_STORY.region} · ${HERO_STORY.beat.toUpperCase()}`, 'SANS_BOLD', 8.4, 0.94, 0.02);
  drawText(board, `  ·  ${HERO_STORY.timeLabel}`, hcX + regW, hy, {
    face: 'SANS_REG', size: 8.5, sx: 0.95, tracking: 0.01, col: PAL.inkMuted,
  });
  drawBadgePill(board, HERO_STORY.tier, hcX + hcW, hy - 1.5, 11.5);
  hy += 13;

  // Giant Mixed-Case Heavy Serif Hero Headline (2 lines filling ~83% of hero col width!)
  const heroHeadPx = 23.6;
  const h1W0 = drawTextBounded(board, HERO_STORY.headline[0], hcX, hy, hcW, {
    face: 'SERIF', size: heroHeadPx, sx: 1.05, tracking: 0.03, col: PAL.ink,
  }, true);
  const h1W1 = drawTextBounded(board, HERO_STORY.headline[1], hcX, hy + 23.2, hcW, {
    face: 'SERIF', size: heroHeadPx, sx: 1.05, tracking: 0.03, col: PAL.ink,
  }, true);
  const headlineRatios: { pin: number; pct: number; px: number }[] = [
    { pin: 1, pct: Math.round((Math.max(h1W0, h1W1) / hcW) * 1000) / 10, px: heroHeadPx },
  ];
  hy += 51.5;

  // SEAT BAR (22 seats labeled UNOFFICIAL COUNT: KMT 11 · Indep. 1 · DPP 10)
  drawText(board, '22 RACES  •  UNOFFICIAL COUNT', hcX, hy, {
    face: 'SANS_BOLD', size: 8.2, sx: 0.92, tracking: 0.018, col: PAL.inkSoft,
  });
  drawText(board, HERO_STORY.seatSummary, hcX + hcW, hy, {
    face: 'SANS_BOLD', size: 8.2, sx: 0.92, tracking: 0.015, col: PAL.steel, align: 'right',
  });
  hy += 10;
  const seatCount = 22;
  const seatGap = 2.2;
  const seatW = (hcW - seatGap * (seatCount - 1)) / seatCount;
  for (let i = 0; i < seatCount; i++) {
    const col = i < 11 ? PAL.steel : i === 11 ? [140, 134, 124] as RGB : PAL.olive;
    board.fillRoundRect(hcX + i * (seatW + seatGap), hy, seatW, 7.8, 1.2, col);
  }
  hy += 10.5;

  // RESTORED VOTE BAR (Chiang 53.7% vs Shen 45.7% — zero empty strip!)
  const vbH = 15.8;
  const kmtFrac = 53.7 / (53.7 + 45.7);
  const kmtW = Math.round(hcW * kmtFrac);
  const dppW = hcW - kmtW - 1.5;
  board.fillRoundRect(hcX, hy, kmtW, vbH, 2.0, PAL.steel);
  board.fillRoundRect(hcX + kmtW + 1.5, hy, dppW, vbH, 2.0, PAL.olive);
  drawText(board, 'Chiang (KMT) 53.7%', hcX + 6, hy + 3.4, {
    face: 'SANS_BOLD', size: 8.9, sx: 0.94, tracking: 0.012, col: PAL.white,
  });
  drawText(board, 'Shen (DPP) 45.7%', hcX + hcW - 6, hy + 3.4, {
    face: 'SANS_BOLD', size: 8.9, sx: 0.94, tracking: 0.012, col: PAL.white, align: 'right',
  });
  hy += vbH + 4.5;

  // Hero Dek (9.4px, 2 lines)
  const bodyPx = 9.4;
  const hDekLines = wrapWords(`${HERO_STORY.dek} — ${HERO_STORY.sources}`, 'SANS_REG', bodyPx, hcW, 2, 0.96, 0.012);
  if (hDekLines.overflow) CLIPPED_LINES++;
  for (let i = 0; i < hDekLines.lines.length; i++) {
    drawText(board, hDekLines.lines[i], hcX, hy + i * 11.0, {
      face: 'SANS_REG', size: bodyPx, sx: 0.96, tracking: 0.012, col: PAL.inkSoft,
    });
  }
  hy += 24.5;

  // Hero Crimson Stat Callout (9.3px, 2 lines)
  board.fillRect(hcX, hy - 2.2, hcW, 0.7, PAL.ruleLight);
  drawLeadParagraph(
    board,
    HERO_STORY.calloutLead,
    HERO_STORY.calloutBody,
    hcX,
    hy + 0.8,
    hcW,
    9.3,
    11.0,
    2,
    PAL.crimson,
    PAL.ink,
    0.94,
    0.010
  );

  // World Map Panel beside Hero
  const mapPanelR: Rect = { x: M + heroW + mapGap, y: band4Y, w: mapW, h: band4H };
  const mapAudit = drawWorldMapPanel(board, mapPanelR);

  // ---------------- BAND 5: UNIFORM 4x3 PICTURE-STORY GRID (12 SCENES #2..#13) ----------------
  const gridEyebrowY = 280;
  drawText(board, 'WORLD PICTURE DESK', M, gridEyebrowY, {
    face: 'SANS_BOLD', size: 8.8, sx: 0.96, tracking: 0.045, col: PAL.crimson,
  });
  const ebW = measureText('WORLD PICTURE DESK', 'SANS_BOLD', 8.8, 0.96, 0.045);
  board.fillRect(M + ebW + 8, gridEyebrowY + 4.2, INNER - ebW - 8, 0.9, PAL.rule);

  const gridTopY = 292;
  const cols = 4;
  const gapX = 8;
  const gapY = 6;
  const cardW = (INNER - gapX * (cols - 1)) / cols; // 243 px
  const cardH = 160; // 3*160 + 2*6 = 492 px -> ends at y=784

  for (let idx = 0; idx < SCENE_STORIES.length; idx++) {
    const s = SCENE_STORIES[idx];
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const cx = M + c * (cardW + gapX);
    const cy = gridTopY + r * (cardH + gapY);

    // Card frame
    board.fillRect(cx, cy, cardW, cardH, PAL.cardBg);
    board.strokeRect(cx, cy, cardW, cardH, PAL.rule, 0.9);

    // Top Illustration (241 x 44 px — crisp panoramic art, generous headline & text budget!)
    const artR: Rect = { x: cx + 1, y: cy + 1, w: cardW - 2, h: 44 };
    drawSceneArt(board, s.artKey, artR);

    // Numbered crimson pin badge top-left of art (matches World Map!)
    board.fillCircle(artR.x + 9.5, artR.y + 9.5, 6.6, PAL.white, 0.95);
    board.fillCircle(artR.x + 9.5, artR.y + 9.5, 5.5, PAL.crimson);
    const pStr = String(s.pin);
    drawText(board, pStr, artR.x + 9.5, artR.y + (pStr.length > 1 ? 6.1 : 5.8), {
      face: 'SANS_BOLD', size: pStr.length > 1 ? 6.9 : 7.8, sx: pStr.length > 1 ? 0.84 : 0.94, col: PAL.white, align: 'center',
    });

    // Crisp Region tag top-right of art
    const regTag = s.region;
    const rtW = measureText(regTag, 'SANS_BOLD', 7.1, 0.92, 0.025) + 8;
    board.fillRoundRect(artR.x + artR.w - rtW - 3, artR.y + 3, rtW, 10.8, 1.8, [24, 28, 34], 0.84);
    drawText(board, regTag, artR.x + artR.w - 3 - rtW * 0.5, artR.y + 4.8, {
      face: 'SANS_BOLD', size: 7.1, sx: 0.92, tracking: 0.025, col: PAL.white, align: 'center',
    });

    // Card Text Column
    const tx = cx + 7;
    const tw = cardW - 14; // 229 px
    let ty = artR.y + artR.h + 2.5;

    // WIDE + BOLD MIXED-CASE 2-LINE HEADLINE — fills ~78–88% of card width with >=3px descender air!
    const rawL0 = measureText(s.headline[0], 'SANS_BOLD', 1.0, 1.03, 0.03);
    const rawL1 = measureText(s.headline[1], 'SANS_BOLD', 1.0, 1.03, 0.03);
    const maxEm = Math.max(rawL0, rawL1);
    let headSize = clamp((tw * 0.86) / maxEm, 16.0, 18.4);
    let headSx = 1.03;
    let headTr = 0.03;
    const checkW = Math.max(
      measureText(s.headline[0], 'SANS_BOLD', headSize, headSx, headTr),
      measureText(s.headline[1], 'SANS_BOLD', headSize, headSx, headTr)
    );
    if (checkW < tw * 0.80) {
      headSx = 1.05;
      headTr = 0.05;
      const maxEmWide = Math.max(
        measureText(s.headline[0], 'SANS_BOLD', 1.0, headSx, headTr),
        measureText(s.headline[1], 'SANS_BOLD', 1.0, headSx, headTr)
      );
      headSize = clamp((tw * 0.85) / maxEmWide, 16.2, 18.6);
    }
    const lineStep = Math.min(20.2, headSize * 1.08);
    const w0 = drawTextBounded(board, s.headline[0], tx, ty, tw, {
      face: 'SANS_BOLD', size: headSize, sx: headSx, tracking: headTr, col: PAL.ink,
    }, true);
    const w1 = drawTextBounded(board, s.headline[1], tx, ty + lineStep, tw, {
      face: 'SANS_BOLD', size: headSize, sx: headSx, tracking: headTr, col: PAL.ink,
    }, true);
    headlineRatios.push({ pin: s.pin, pct: Math.round((Math.max(w0, w1) / tw) * 1000) / 10, px: Math.round(headSize * 10) / 10 });

    // Fixed anchor positions below headline so even line-2 descenders (p/g/y) clear dek cleanly!
    ty = cy + 93.8;

    // Body / Dek (>=9px: 9.3px, 2 crisp lines: y+93.0 .. y+112.5)
    const dekWrap = wrapWords(s.dek, 'SANS_REG', 9.3, tw, 2, 0.96, 0.011);
    if (dekWrap.overflow) CLIPPED_LINES++;
    for (let li = 0; li < dekWrap.lines.length; li++) {
      drawText(board, dekWrap.lines[li], tx, ty + li * 10.6, {
        face: 'SANS_REG', size: 9.3, sx: 0.96, tracking: 0.011, col: PAL.inkSoft,
      });
    }

    // Crimson Hard-Fact Stat Callout (>=9px: 9.2px, 2 crisp lines: y+117.0 .. y+136.5)
    drawLeadParagraph(
      board,
      s.calloutLead,
      s.calloutBody,
      tx,
      cy + 117.0,
      tw,
      9.2,
      10.6,
      2,
      PAL.crimson,
      PAL.ink,
      0.93,
      0.010
    );

    // Bottom Meta Row: >= 6px below line 2 of callout! (divider y+142.5, text y+145.5)
    const metaY = cy + cardH - 14.5;
    board.fillRect(tx, metaY - 3.0, tw, 0.6, PAL.ruleLight);
    const pillW = drawBadgePill(board, s.tier, cx + cardW - 6, metaY - 0.8, 11.2);
    const isUtc = s.timeLabel.includes('UTC');
    const tW = drawText(board, s.timeLabel, tx, metaY + 0.5, {
      face: 'SANS_BOLD', size: 8.5, sx: 0.89, tracking: 0.01, col: isUtc ? PAL.crimson : PAL.inkSoft,
    });
    const srcAvail = tw - pillW - tW - 6;
    drawTextBounded(board, ` · ${s.sources}`, tx + tW, metaY + 0.5, srcAvail, {
      face: 'SANS_REG', size: 8.6, sx: 0.94, tracking: 0.01, col: PAL.inkMuted,
    }, true);
  }

  // ---------------- BAND 6: SPACIOUS 3-COLUMN DIGEST (27 STORIES = 9+9+9) ----------------
  // >=10-11px font size, >=1.35 leading (10.2px @ 15.2px pitch = 1.49x!), ZERO 'Sat' rail, ZERO badges!
  const digestEyebrowY = 789;
  drawText(board, 'ALSO ON SATURDAY  —  27 MORE STORIES', M, digestEyebrowY, {
    face: 'SANS_BOLD', size: 9.0, sx: 0.95, tracking: 0.04, col: PAL.crimson,
  });
  const deW = measureText('ALSO ON SATURDAY  —  27 MORE STORIES', 'SANS_BOLD', 9.0, 0.95, 0.04);
  board.fillRect(M + deW + 8, digestEyebrowY + 4.3, INNER - deW - 8, 1.0, PAL.ruleDark);

  const digestTopY = 802;
  const dCols = 3;
  const dRows = 9;
  const dColGap = 12;
  const dColW = (INNER - dColGap * (dCols - 1)) / dCols; // 324 px
  const digestPx = 10.2;
  const digestPitch = 15.3; // 15.3 / 10.2 = 1.50x leading (>= 1.35!) -> 9*15.3 = 137.7 px (ends y=939.7)

  // Column hairline dividers
  for (let dc = 1; dc < dCols; dc++) {
    const vx = M + dc * dColW + (dc - 0.5) * dColGap;
    board.fillRect(vx, digestTopY, 0.8, dRows * digestPitch - 2, PAL.rule);
  }

  for (let i = 0; i < DIGEST_STORIES.length; i++) {
    const d = DIGEST_STORIES[i];
    const dc = Math.floor(i / dRows);
    const dr = i % dRows;
    const dx = M + dc * (dColW + dColGap);
    const dy = digestTopY + dr * digestPitch;

    if (dr > 0) {
      board.fillRect(dx, dy - 2.4, dColW, 0.6, PAL.ruleLight);
    }

    // Reserve verified UTC tag on right ONLY when verified (Kamchatka 13:15 UTC, Rugby 16:40 UTC)
    let availW = dColW;
    if (d.utc) {
      const utcW = drawText(board, d.utc, dx + dColW, dy + 0.5, {
        face: 'SANS_BOLD', size: 9.1, sx: 0.88, tracking: 0.01, col: PAL.crimson, align: 'right',
      });
      availW -= utcW + 5;
    }

    // Measure full single-line item (Bold Lead + Regular Text + Muted Sources) and fit cleanly at 10.2px
    const leadStr = `${d.lead} `;
    const bodyStr = `${d.text} `;
    const srcStr = d.sources;

    const wLead0 = measureText(leadStr, 'SANS_BOLD', digestPx, 0.90, 0.01);
    const wBody0 = measureText(bodyStr, 'SANS_REG', digestPx, 0.96, 0.01);
    const wSrc0 = measureText(srcStr, 'SANS_REG', 9.2, 0.94, 0.01);
    const tot0 = wLead0 + wBody0 + wSrc0;

    let scaleSx = 1.0;
    if (tot0 > availW) {
      scaleSx = availW / tot0;
      if (scaleSx < 0.82) CLIPPED_LINES++;
    }

    const wL = drawText(board, leadStr, dx, dy, {
      face: 'SANS_BOLD', size: digestPx, sx: 0.90 * scaleSx, tracking: 0.01 * scaleSx, col: PAL.ink,
    });
    const wB = drawText(board, bodyStr, dx + wL, dy, {
      face: 'SANS_REG', size: digestPx, sx: 0.96 * scaleSx, tracking: 0.01 * scaleSx, col: PAL.inkSoft,
    });
    drawText(board, srcStr, dx + wL + wB, dy + 0.8, {
      face: 'SANS_REG', size: 9.2, sx: 0.94 * scaleSx, tracking: 0.01 * scaleSx, col: PAL.inkMuted,
    });
  }

  // ---------------- BAND 7: LIGHT 2-PART FOOTER (>=8.5px) ----------------
  const footerTopY = 945;
  const footerPx = 8.9;
  board.fillRect(M, footerTopY, INNER, 1.2, PAL.ruleDark);

  // DATE CHECK Box (2 crisp lines, 14 non-Saturday exclusions + UTC edition cutoff)
  const dcY = footerTopY + 5;
  board.fillRect(M, dcY, INNER, 35, PAL.paperWarm);
  board.strokeRect(M, dcY, INNER, 35, PAL.rule, 0.8);
  board.fillRect(M + 4, dcY + 4, 66, 12.5, PAL.crimson);
  drawText(board, 'DATE CHECK', M + 37, dcY + 6.4, {
    face: 'SANS_BOLD', size: 7.8, sx: 0.90, tracking: 0.025, col: PAL.white, align: 'center',
  });

  const dcLine1 = '14 non-Sat excluded — Pre-28: Pacific Archer strike (Thu 26) • Germany budget (Fri 27) • Peru Mi-17 crash (Fri 27) • Kenya cult verdict (Fri 27) • Uganda Ebola trial (Fri 27) • Kuwait strike (Thu 26) • Gaza strikes (Thu 26)';
  const dcLine2 = 'EU budget collapse (Thu 26) • Kyiv truce bid (Fri 27) • OPEC+ audit row (25–27 Nov) • Aaronson encryption blog (24–25 Nov) • Later: SpaceX USSF-380 (02:26 UTC Mon 30) • Spain general election (Sun 29) • Davis Cup final (Sun 29). Cutoff: end Sat 28 Nov UTC.';

  drawTextBounded(board, dcLine1, M + 76, dcY + 5.6, INNER - 82, {
    face: 'SANS_REG', size: footerPx, sx: 0.94, tracking: 0.008, col: PAL.inkSoft,
  }, true);
  drawTextBounded(board, dcLine2, M + 6, dcY + 20.0, INNER - 12, {
    face: 'SANS_REG', size: footerPx, sx: 0.94, tracking: 0.008, col: PAL.inkSoft,
  }, true);

  // Colophon + Programmatic 4-Tier Scene Badge Legend (exact tally matches rendered pills!)
  const colY = dcY + 41;
  const colophon = `${tally.stories} stories • ${tally.regions.size} regions • ${tally.beats.size} beats • ${tally.scenes} scenes • All art drawn for this edition`;
  drawText(board, colophon, M, colY + 2.5, {
    face: 'SANS_REG', size: footerPx, sx: 0.96, tracking: 0.01, col: PAL.inkSoft,
  });

  // Right-aligned 4-tier legend showing exact programmatic counts matching rendered scene pills!
  const legendItems: { tier: Tier; desc: string }[] = [
    { tier: 'OFFICIAL', desc: `${tally.official}: govt/court` },
    { tier: 'CONFIRMED', desc: `${tally.confirmed}: 2 sources` },
    { tier: 'REPORTED', desc: `${tally.reported}: 1 source` },
    { tier: 'CLAIM', desc: `${tally.claim}: hedged` },
  ];
  let legX = M + INNER;
  for (let i = legendItems.length - 1; i >= 0; i--) {
    const it = legendItems[i];
    const dw = drawText(board, it.desc, legX, colY + 2.6, {
      face: 'SANS_REG', size: footerPx, sx: 0.95, tracking: 0.01, col: PAL.inkSoft, align: 'right',
    });
    legX -= dw + 4;
    const pw = drawBadgePill(board, it.tier, legX, colY + 0.8, 12.2);
    legX -= pw + 10;
  }

  return {
    board,
    audit: {
      datePx,
      bodyPx,
      digestPx,
      digestLeading: Math.round((digestPitch / digestPx) * 100) / 100,
      footerPx,
      headlineRatios,
      mapAudit,
    },
  };
}

// ============================================================================
// 9. ALPHABET PROOF STRIP (ALPHABET_STRIP=1)
// ============================================================================

function renderAlphabetStrip(): PixelBoard {
  const board = new PixelBoard(920, 340, PAL.paper);
  const rows: { label: string; face: FaceKind; size: number; text: string }[] = [
    { label: 'SERIF UPPER', face: 'SERIF', size: 22, text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' },
    { label: 'SERIF LOWER', face: 'SERIF', size: 22, text: 'abcdefghijklmnopqrstuvwxyz' },
    { label: 'SANS BOLD UP', face: 'SANS_BOLD', size: 20, text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' },
    { label: 'SANS BOLD LO', face: 'SANS_BOLD', size: 20, text: 'abcdefghijklmnopqrstuvwxyz' },
    { label: 'SANS REG LO', face: 'SANS_REG', size: 18, text: 'abcdefghijklmnopqrstuvwxyz  h m n r u g j y & $ %' },
    { label: 'NUMS & SYM', face: 'SANS_BOLD', size: 20, text: '0123456789  .,:;!?\'"-–—/()+%$&~≈•·' },
  ];
  let y = 18;
  for (const r of rows) {
    drawText(board, r.label, 14, y + 4, { face: 'SANS_BOLD', size: 10, col: PAL.crimson });
    drawText(board, r.text, 130, y, { face: r.face, size: r.size, sx: 1.02, tracking: 0.03, col: PAL.ink });
    y += 52;
  }
  return board;
}

// ============================================================================
// 10. LOSSLESS RGB8 PNG ENCODER (COLOR TYPE 2, ADAPTIVE ROW FILTERING)
// ============================================================================

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function encodePngRgb(board: PixelBoard): Uint8Array {
  const { w, h, buf } = board;
  const stride = w * 3;
  const raw = new Uint8Array((stride + 1) * h);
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
    let bestF = 0;
    let bestScore = Infinity;

    for (let f = 0; f < 5; f++) {
      const dst = cand[f];
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const cur = buf[rowOff + i];
        const a = i >= 3 ? buf[rowOff + i - 3] : 0;
        const b = y > 0 ? buf[prevOff + i] : 0;
        const c = y > 0 && i >= 3 ? buf[prevOff + i - 3] : 0;
        let v = cur;
        if (f === 1) v = (cur - a) & 0xff;
        else if (f === 2) v = (cur - b) & 0xff;
        else if (f === 3) v = (cur - ((a + b) >> 1)) & 0xff;
        else if (f === 4) v = (cur - paeth(a, b, c)) & 0xff;
        dst[i] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) {
        bestScore = score;
        bestF = f;
      }
    }
    const outOff = y * (stride + 1);
    raw[outOff] = bestF;
    raw.set(cand[bestF], outOff + 1);
  }

  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, w, false);
  iv.setUint32(4, h, false);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 2; // Color Type 2 = Truecolor RGB8 (NOT palette/indexed)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIHDR = pngChunk('IHDR', ihdr);
  const cIDAT = pngChunk('IDAT', idat);
  const cIEND = pngChunk('IEND', new Uint8Array(0));

  const total = new Uint8Array(sig.length + cIHDR.length + cIDAT.length + cIEND.length);
  let p = 0;
  for (const part of [sig, cIHDR, cIDAT, cIEND]) {
    total.set(part, p);
    p += part.length;
  }
  return total;
}

// ============================================================================
// 11. MAIN ENTRYPOINT
// ============================================================================

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  fs.mkdirSync(outDir, { recursive: true });

  if (process.env.ALPHABET_STRIP === '1') {
    UNSUPPORTED_GLYPHS = 0;
    CLIPPED_LINES = 0;
    const strip = renderAlphabetStrip();
    const png = encodePngRgb(strip);
    const outPath = path.join(outDir, 'alphabet-strip.png');
    fs.writeFileSync(outPath, png);
    console.log(`ALPHABET_STRIP: path=${outPath} bytes=${png.length} clipped=${CLIPPED_LINES} unsupported=${UNSUPPORTED_GLYPHS}`);
    return;
  }

  UNSUPPORTED_GLYPHS = 0;
  CLIPPED_LINES = 0;
  const tally = tallyEdition();
  const { board, audit } = renderBroadsheet(tally);
  const png = encodePngRgb(board);
  const outPath = path.join(outDir, 'entry.png');
  fs.writeFileSync(outPath, png);

  const regionStr = [...tally.regions.entries()].map(([k, v]) => `${k}=${v}`).join(' ');
  const beatStr = [...tally.beats.entries()].map(([k, v]) => `${k}=${v}`).join(' ');
  const ratioStr = audit.headlineRatios.map((r) => `#${r.pin}:${r.pct}%@${r.px}px`).join(' ');

  console.log(
    `COUNTS: stories=${tally.stories} regions=${tally.regions.size} scenes=${tally.scenes} sourced=${tally.sourced} ` +
      `official=${tally.official} confirmed=${tally.confirmed} reported=${tally.reported} claim=${tally.claim} ` +
      `clipped=${CLIPPED_LINES} unsupported=${UNSUPPORTED_GLYPHS}`
  );
  console.log(`MATRIX: beats=${tally.beats.size} maxBeat=${tally.maxBeatPct.toFixed(1)}% bytes=${png.length}`);
  console.log(`REGIONS: ${regionStr}`);
  console.log(`BEATS: ${beatStr}`);
  console.log(
    `TYPOGRAPHY: date=${audit.datePx}px body=${audit.bodyPx}px digest=${audit.digestPx}px(leading=${audit.digestLeading}x) ` +
      `footer=${audit.footerPx}px headlines=[${ratioStr}]`
  );
  console.log(
    `MAP_AUDIT: pins=${audit.mapAudit.pinCount} minDist=${audit.mapAudit.minBadgeDist.toFixed(1)}px ` +
      `minEdge=${audit.mapAudit.minEdgeClearance.toFixed(1)}px collisions=${audit.mapAudit.collisions} clipped=${audit.mapAudit.clipped}`
  );
}

main();
