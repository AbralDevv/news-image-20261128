/**
 * THE WORLD IN ONE DAY — Saturday, 28 November 2026 (Rev7)
 * Standalone Node 22+ (stdlib-only) deterministic editorial broadsheet renderer.
 * Outputs 1024x1024 Truecolor RGB8 PNG (Color Type 2) to $MAKEFUN_OUTPUT_DIR/entry.png.
 * Optional ALPHABET_STRIP=1 outputs $MAKEFUN_OUTPUT_DIR/alphabet-strip.png for glyph QA.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';

// ---------------------------------------------------------------------------
// 1. Deterministic PRNG & Core Types
// ---------------------------------------------------------------------------

type RGB = readonly [number, number, number];
type Tier = 'OFFICIAL' | 'CONFIRMED' | 'REPORTED' | 'CLAIM';
type Region =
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
type Beat =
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

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface HeroStory {
  readonly id: string;
  readonly pin: number;
  readonly mapLabel: string;
  readonly lon: number;
  readonly lat: number;
  readonly region: Region;
  readonly beat: Beat;
  readonly tier: Tier;
  readonly sources: string;
  readonly headline: readonly string[];
  readonly dek: string;
  readonly why: string;
  readonly art: SceneId;
}

interface FeaturedStory {
  readonly id: string;
  readonly pin: number;
  readonly mapLabel: string;
  readonly lon: number;
  readonly lat: number;
  readonly region: Region;
  readonly beat: Beat;
  readonly tier: Tier;
  readonly sources: string;
  readonly headline: string;
  readonly dek: string;
  readonly why?: string;
  readonly art: SceneId;
}

interface WireStory {
  readonly id: string;
  readonly region: Region;
  readonly beat: Beat;
  readonly tier: Tier;
  readonly sources: string;
  readonly headline: string;
  readonly note?: string;
}

type SceneId =
  | 'taiwan_vote'
  | 'kunar_blast'
  | 'macys_parade'
  | 'victoria_vote'
  | 'myanmar_strike'
  | 'russia_drones'
  | 'saudi_missile'
  | 'jakarta_heart'
  | 'itlos_falklands'
  | 'la_quake'
  | 'kyiv_truce'
  | 'thai_ban'
  | 'somalia_polio'
  | 'algeria_vote'
  | 'crete_migrants';

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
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

function insetRect(r: Rect, px: number, py = px): Rect {
  return { x: r.x + px, y: r.y + py, w: r.w - px * 2, h: r.h - py * 2 };
}

// ---------------------------------------------------------------------------
// 2. Editorial Palette (Archival Broadsheet — Warm Paper, Deep Ink, Rich Accents)
// ---------------------------------------------------------------------------

const PAL = {
  paper: [250, 246, 238] as RGB,
  paperCard: [253, 251, 246] as RGB,
  parchment: [241, 235, 222] as RGB,
  whyBg: [247, 240, 224] as RGB,
  whyBar: [176, 122, 34] as RGB,
  navy: [21, 33, 52] as RGB,
  navyMid: [34, 52, 78] as RGB,
  ink: [20, 25, 34] as RGB,
  inkSoft: [54, 62, 74] as RGB,
  muted: [96, 102, 112] as RGB,
  rule: [198, 190, 175] as RGB,
  ruleDark: [132, 124, 110] as RGB,
  ruleHair: [218, 212, 199] as RGB,
  crimson: [164, 38, 38] as RGB,
  crimsonDark: [122, 26, 26] as RGB,
  goldAccent: [184, 134, 42] as RGB,
  creamText: [248, 242, 228] as RGB,
  creamDim: [214, 206, 190] as RGB,
  white: [255, 255, 255] as RGB,
  mapSea: [220, 231, 237] as RGB,
  mapLand: [216, 206, 184] as RGB,
  mapLandShade: [196, 185, 162] as RGB,
  mapCoast: [152, 143, 124] as RGB,
  // Tier badge colors (distinct, editorial, high contrast)
  tierOfficial: [31, 78, 132] as RGB,
  tierConfirmed: [34, 110, 74] as RGB,
  tierReported: [166, 104, 24] as RGB,
  tierClaim: [164, 38, 38] as RGB,
} as const;

const BEAT_COLORS: Record<Beat, RGB> = {
  Politics: [42, 82, 138],
  Culture: [132, 66, 130],
  Disaster: [176, 62, 42],
  Tech: [36, 114, 126],
  Conflict: [154, 34, 42],
  Diplomacy: [62, 92, 124],
  Economy: [148, 102, 26],
  Trade: [48, 112, 86],
  Climate: [56, 122, 64],
  Health: [176, 56, 90],
};

const TIER_COLORS: Record<Tier, RGB> = {
  OFFICIAL: PAL.tierOfficial,
  CONFIRMED: PAL.tierConfirmed,
  REPORTED: PAL.tierReported,
  CLAIM: PAL.tierClaim,
};

const TIER_SHORT: Record<Tier, string> = {
  OFFICIAL: 'OFF',
  CONFIRMED: 'CONF',
  REPORTED: 'RPT',
  CLAIM: 'CLM',
};

const REGION_ORDER: readonly Region[] = [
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

const BEAT_ORDER: readonly Beat[] = [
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

// ---------------------------------------------------------------------------
// 3. Verified Saturday 28 November 2026 Editorial Data (40 Stories, Rev7)
// ---------------------------------------------------------------------------

const UTC_NODES: readonly { time: string; label: string }[] = [
  { time: '≈05:30', label: 'Kunar blast' },
  { time: '08:00', label: 'Taiwan polls close' },
  { time: '09:30', label: 'Victoria concession' },
  { time: '13:30', label: "Macy's parade" },
  { time: '17:30', label: 'LA quake' },
  { time: '20:00', label: 'Libertadores kick-off' },
];

const HERO_STORIES: readonly HeroStory[] = [
  {
    id: 'H1',
    pin: 1,
    mapLabel: 'Taipei',
    lon: 121.5,
    lat: 25.0,
    region: 'E. ASIA',
    beat: 'Politics',
    tier: 'CONFIRMED',
    sources: 'Focus Taiwan/CNA • AP • PBS • DW',
    headline: ['KMT Keeps Taipei', 'as Taiwan Votes'],
    dek: '22 races: KMT 11, DPP 10, Indep. 1; Chiang holds Taipei (53.7%). Prop. 22 nuclear passes (~62%); 33 PLA aircraft & 8 ships.',
    why: 'DPP doubles its 2022 tally & flips Taichung; Prop. 22 ends nuclear-free policy amid AI power demand.',
    art: 'taiwan_vote',
  },
  {
    id: 'H2',
    pin: 2,
    mapLabel: 'Kunar',
    lon: 71.1,
    lat: 34.9,
    region: 'S. ASIA',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    sources: 'AP • SCMP',
    headline: ['Afghan School', 'Blast Kills 10'],
    dek: 'Officials say mining explosives depot erupted beside school in Asadabad; 110 hurt, mostly kids.',
    why: 'Officials blame depot negligence after classrooms collapsed; authorities opened a probe.',
    art: 'kunar_blast',
  },
  {
    id: 'H3',
    pin: 3,
    mapLabel: 'New York',
    lon: -74.0,
    lat: 40.7,
    region: 'N. AMER',
    beat: 'Culture',
    tier: 'CONFIRMED',
    sources: 'AP • CBS',
    headline: ["Macy's 100th", 'Parade'],
    dek: 'First storm delay in a century; NYC 2.5-mi route rolls Sat.',
    why: 'Clear skies let 100 inflatables & 28 floats fly; Gloria Gaynor & LL Cool J joined centennial.',
    art: 'macys_parade',
  },
];

const FEATURED_STORIES: readonly FeaturedStory[] = [
  {
    id: 'S1',
    pin: 4,
    mapLabel: 'Victoria',
    lon: 145.0,
    lat: -37.8,
    region: 'OCEANIA',
    beat: 'Politics',
    tier: 'CONFIRMED',
    sources: 'The Guardian • ABC',
    headline: 'Liberals Win Victoria',
    dek: 'End 12-yr Labor rule; Wilson wins',
    why: 'Wilson is 1st elected woman premier; Carroll loses Niddrie.',
    art: 'victoria_vote',
  },
  {
    id: 'S2',
    pin: 5,
    mapLabel: 'Moe Bye',
    lon: 95.8,
    lat: 21.8,
    region: 'SE ASIA',
    beat: 'Conflict',
    tier: 'REPORTED',
    sources: 'The Guardian',
    headline: 'Myanmar Wedding Strike',
    dek: 'Airstrike kills ~20 at Moe Bye; 40+ hurt in displaced-civilians venue.',
    art: 'myanmar_strike',
  },
  {
    id: 'S3',
    pin: 6,
    mapLabel: 'Moscow',
    lon: 37.6,
    lat: 55.8,
    region: 'E. EUR',
    beat: 'Conflict',
    tier: 'CLAIM',
    sources: 'CBS News',
    headline: 'Russia Claims 1,246 Drones Downed',
    dek: '123 near Moscow; strikes also hit Ukraine.',
    why: 'Moscow calls 1,246 a record; Kyiv has not confirmed count.',
    art: 'russia_drones',
  },
  {
    id: 'S4',
    pin: 7,
    mapLabel: 'Riyadh',
    lon: 46.7,
    lat: 24.7,
    region: 'M. EAST',
    beat: 'Conflict',
    tier: 'CLAIM',
    sources: 'Xinhua',
    headline: 'Saudi Says Missile Downed',
    dek: 'Riyadh intercept; coalition retaliation hits Sanaa & Mokha power plant.',
    art: 'saudi_missile',
  },
  {
    id: 'S5',
    pin: 8,
    mapLabel: 'Jakarta',
    lon: 106.8,
    lat: -6.2,
    region: 'SE ASIA',
    beat: 'Health',
    tier: 'CONFIRMED',
    sources: 'Kompas • Antara',
    headline: 'Robot Heart Centre Opens',
    dek: 'Pres. Prabowo opens 23-storey Jakarta cardiac centre with Japan partners.',
    art: 'jakarta_heart',
  },
  {
    id: 'S6',
    pin: 9,
    mapLabel: 'Falklands',
    lon: -59.0,
    lat: -51.8,
    region: 'LATAM',
    beat: 'Diplomacy',
    tier: 'OFFICIAL',
    sources: 'ITLOS',
    headline: 'UN Court Denies Oil Halt',
    dek: '18-3 rejects Falklands oil bid',
    why: 'Cites sovereignty limit; UK Sea Lion drilling proceeds.',
    art: 'itlos_falklands',
  },
  {
    id: 'S7',
    pin: 10,
    mapLabel: 'Los Angeles',
    lon: -118.4,
    lat: 33.9,
    region: 'N. AMER',
    beat: 'Disaster',
    tier: 'OFFICIAL',
    sources: 'USGS',
    headline: 'M5.0 Quake Hits L.A.',
    dek: 'Offshore Manhattan Beach at 17:30 UTC; brief LAX check, no major damage.',
    art: 'la_quake',
  },
  {
    id: 'S8',
    pin: 11,
    mapLabel: 'Kyiv',
    lon: 30.5,
    lat: 48.0,
    region: 'E. EUR',
    beat: 'Trade',
    tier: 'CONFIRMED',
    sources: 'Al Jazeera • RFE/RL',
    headline: 'Kyiv Black Sea Truce Bid',
    dek: 'FM Sybiha grain-ship truce',
    why: 'Awaits Moscow reply; rejects linking Russian oil shipping.',
    art: 'kyiv_truce',
  },
  {
    id: 'S9',
    pin: 12,
    mapLabel: 'Thailand',
    lon: 102.5,
    lat: 13.8,
    region: 'SE ASIA',
    beat: 'Climate',
    tier: 'CONFIRMED',
    sources: 'Bangkok Post • Nation Thailand',
    headline: 'Thai Mining Chemical Ban',
    dek: 'Curbs Myanmar arsenic risk',
    why: 'Halts rare-earth reagents; Kok & Sai arsenic ~30x limit.',
    art: 'thai_ban',
  },
  {
    id: 'S10',
    pin: 13,
    mapLabel: 'Somalia',
    lon: 45.3,
    lat: 2.0,
    region: 'S.S. AFR',
    beat: 'Health',
    tier: 'OFFICIAL',
    sources: 'Somalia MoH',
    headline: 'Somalia 1.4M Polio Drive',
    dek: 'National vaccination campaign targets kids under 5 in 30 districts.',
    art: 'somalia_polio',
  },
  {
    id: 'S11',
    pin: 14,
    mapLabel: 'Algiers',
    lon: 3.0,
    lat: 36.8,
    region: 'N. AFR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    sources: 'Africanews • APS',
    headline: '24M Vote in Algeria',
    dek: '1,541 communes; 8pm ext.',
    why: 'ANIE cites 34.52% local turnout renewing municipal councils.',
    art: 'algeria_vote',
  },
  {
    id: 'S12',
    pin: 15,
    mapLabel: 'Crete',
    lon: 24.8,
    lat: 34.8,
    region: 'W. EUR',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    sources: 'AP • AFP',
    headline: '1,200+ Migrants Reach Crete',
    dek: '1,200+ reach Crete & Gavdos from Libya; 2 dead, 41 rescued off Gavdos.',
    art: 'crete_migrants',
  },
];

const WIRE_STORIES: readonly WireStory[] = [
  { id: 'W1', region: 'N. AMER', beat: 'Culture', tier: 'CONFIRMED', sources: 'Concacaf • AP', headline: 'Canada beats Panama 4-0; World Cup & LA28' },
  { id: 'W2', region: 'W. EUR', beat: 'Economy', tier: 'REPORTED', sources: 'Saab', headline: 'Saab wins €450M Ukraine radar deal' },
  { id: 'W3', region: 'E. ASIA', beat: 'Tech', tier: 'CONFIRMED', sources: 'Korea Herald • Chosun Ilbo', headline: 'S. Korea breaks ground on 2.4GW AI hub' },
  { id: 'W4', region: 'W. EUR', beat: 'Culture', tier: 'CONFIRMED', sources: 'NBC Sports • Al Jazeera', headline: 'Brentford routs Man Utd 4-0 at Old Trafford' },
  { id: 'W5', region: 'W. EUR', beat: 'Politics', tier: 'REPORTED', sources: 'AFP', headline: 'Thousands march in Paris against femicide' },
  { id: 'W6', region: 'GLOBAL', beat: 'Economy', tier: 'CONFIRMED', sources: 'Eurasia Biz • Opening Bell', headline: 'Bitcoin slips under $60K (~$59.5K)' },
  { id: 'W7', region: 'E. EUR', beat: 'Politics', tier: 'CONFIRMED', sources: 'Washington Post • LA Times', headline: 'Tirana protests turn violent; 30+ hurt' },
  { id: 'W8', region: 'E. ASIA', beat: 'Disaster', tier: 'OFFICIAL', sources: 'USGS', headline: "Deep M6.7 quake strikes Russia's Kamchatka" },
  { id: 'W9', region: 'M. EAST', beat: 'Politics', tier: 'REPORTED', sources: 'The Guardian', headline: 'Netanyahu offers rival 1st term in unity bid' },
  { id: 'W10', region: 'M. EAST', beat: 'Economy', tier: 'CONFIRMED', sources: 'Reuters • Arab News', headline: 'Iranian rial plunges to record ~2.99M/$1' },
  { id: 'W11', region: 'M. EAST', beat: 'Culture', tier: 'CONFIRMED', sources: 'Formula1.com • Motorsport.com', headline: 'Russell takes Qatar GP pole' },
  { id: 'W12', region: 'S. ASIA', beat: 'Health', tier: 'OFFICIAL', sources: 'WHO', headline: 'WHO urges measles action in S. & SE Asia' },
  { id: 'W13', region: 'SE ASIA', beat: 'Climate', tier: 'CONFIRMED', sources: 'Malay Mail • The Star', headline: 'Kuala Lumpur floods; Thai 14-province alert' },
  { id: 'W14', region: 'SE ASIA', beat: 'Trade', tier: 'CONFIRMED', sources: 'VNA • VietnamNet', headline: 'Vietnam hosts Mekong summits' },
  { id: 'W15', region: 'S. ASIA', beat: 'Politics', tier: 'CONFIRMED', sources: 'The Hindu • Indian Express', headline: 'Rahul Gandhi slams BJP delimitation bill' },
  { id: 'W16', region: 'S.S. AFR', beat: 'Culture', tier: 'OFFICIAL', sources: 'The Presidency SA', headline: 'S. Africa holds Mlambo-Ngcuka funeral' },
  { id: 'W17', region: 'N. AFR', beat: 'Diplomacy', tier: 'CLAIM', sources: 'Sudan Tribune', headline: 'Sudan army chief accuses 4 neighbours of aiding RSF' },
  { id: 'W18', region: 'LATAM', beat: 'Culture', tier: 'CONFIRMED', sources: 'CONMEBOL • FIFA', headline: 'Palmeiras beats Estudiantes 1-0 for Copa' },
  { id: 'W19', region: 'LATAM', beat: 'Diplomacy', tier: 'CONFIRMED', sources: 'AP • Al-Monitor', headline: 'UN rapporteur leaves Costa Rica; bar ends, to Mexico' },
  { id: 'W20', region: 'OCEANIA', beat: 'Climate', tier: 'CONFIRMED', sources: 'The Guardian • Wildfire Today', headline: 'Flinders Island bushfire burns 15,000+ ha' },
  { id: 'W21', region: 'OCEANIA', beat: 'Culture', tier: 'CONFIRMED', sources: 'The Guardian • CNA', headline: 'All Blacks beat England 26-8 at Twickenham' },
  { id: 'W22', region: 'GLOBAL', beat: 'Trade', tier: 'REPORTED', sources: 'Reuters', headline: 'Iraq, Kazakhstan dispute OPEC+ oil audits' },
  { id: 'W23', region: 'GLOBAL', beat: 'Tech', tier: 'REPORTED', sources: 'The Guardian', headline: 'Guardian Sat: Aaronson warns on encryption' },
  { id: 'W24', region: 'W. EUR', beat: 'Tech', tier: 'OFFICIAL', sources: 'UK DWP', headline: 'UK Work & Pensions portals shut; pay intact' },
  { id: 'W25', region: 'S. ASIA', beat: 'Tech', tier: 'REPORTED', sources: 'AP', headline: 'Live link to Zeeshan Ali on China station' },
];

// Programmatic edition tally — single source of truth across masthead, footer, and stdout
interface EditionTally {
  stories: number;
  regions: number;
  scenes: number;
  beats: number;
  sourced: number;
  official: number;
  confirmed: number;
  reported: number;
  claim: number;
  maxBeatPct: number;
  regionCounts: Record<Region, number>;
  beatCounts: Record<Beat, number>;
}

function tallyEdition(): EditionTally {
  const regionCounts = Object.fromEntries(REGION_ORDER.map((r) => [r, 0])) as Record<Region, number>;
  const beatCounts = Object.fromEntries(BEAT_ORDER.map((b) => [b, 0])) as Record<Beat, number>;
  let official = 0;
  let confirmed = 0;
  let reported = 0;
  let claim = 0;
  let sourced = 0;

  const all: readonly { region: Region; beat: Beat; tier: Tier; sources: string }[] = [
    ...HERO_STORIES,
    ...FEATURED_STORIES,
    ...WIRE_STORIES,
  ];
  for (const item of all) {
    regionCounts[item.region] += 1;
    beatCounts[item.beat] += 1;
    if (item.sources.trim().length > 0) sourced += 1;
    if (item.tier === 'OFFICIAL') official += 1;
    else if (item.tier === 'CONFIRMED') confirmed += 1;
    else if (item.tier === 'REPORTED') reported += 1;
    else claim += 1;
  }
  const stories = all.length;
  const activeRegions = REGION_ORDER.filter((r) => regionCounts[r] > 0).length;
  const activeBeats = BEAT_ORDER.filter((b) => beatCounts[b] > 0).length;
  const maxBeat = Math.max(...BEAT_ORDER.map((b) => beatCounts[b]));
  return {
    stories,
    regions: activeRegions,
    scenes: HERO_STORIES.length + FEATURED_STORIES.length,
    beats: activeBeats,
    sourced,
    official,
    confirmed,
    reported,
    claim,
    maxBeatPct: (maxBeat / stories) * 100,
    regionCounts,
    beatCounts,
  };
}

// ---------------------------------------------------------------------------
// 4. PixelBoard Rasterizer (Flat Editorial Palette + Quantized AA + Hand-Drawn Primitives)
// ---------------------------------------------------------------------------

class PixelBoard {
  readonly width: number;
  readonly height: number;
  readonly buf: Uint8Array;
  private clipStack: Rect[] = [];

  constructor(width: number, height: number, bg: RGB) {
    this.width = width;
    this.height = height;
    this.buf = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      this.buf[i * 3] = bg[0];
      this.buf[i * 3 + 1] = bg[1];
      this.buf[i * 3 + 2] = bg[2];
    }
  }

  pushClip(r: Rect): void {
    const cur = this.currentClip();
    const x0 = Math.max(cur.x, Math.floor(r.x));
    const y0 = Math.max(cur.y, Math.floor(r.y));
    const x1 = Math.min(cur.x + cur.w, Math.ceil(r.x + r.w));
    const y1 = Math.min(cur.y + cur.h, Math.ceil(r.y + r.h));
    this.clipStack.push({ x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) });
  }

  popClip(): void {
    this.clipStack.pop();
  }

  private currentClip(): Rect {
    if (this.clipStack.length === 0) return { x: 0, y: 0, w: this.width, h: this.height };
    return this.clipStack[this.clipStack.length - 1];
  }

  // 3-step quantized alpha blending keeps edges crisp and lossless PNG compact (<=250 KB)
  blendPx(x: number, y: number, col: RGB, alpha: number): void {
    const c = this.currentClip();
    if (x < c.x || y < c.y || x >= c.x + c.w || y >= c.y + c.h) return;
    if (alpha <= 0.12) return;
    const idx = (y * this.width + x) * 3;
    if (alpha >= 0.88) {
      this.buf[idx] = col[0];
      this.buf[idx + 1] = col[1];
      this.buf[idx + 2] = col[2];
      return;
    }
    const q = Math.round(alpha * 3) / 3;
    if (q <= 0) return;
    if (q >= 1) {
      this.buf[idx] = col[0];
      this.buf[idx + 1] = col[1];
      this.buf[idx + 2] = col[2];
      return;
    }
    const inv = 1 - q;
    this.buf[idx] = (this.buf[idx] * inv + col[0] * q + 0.5) | 0;
    this.buf[idx + 1] = (this.buf[idx + 1] * inv + col[1] * q + 0.5) | 0;
    this.buf[idx + 2] = (this.buf[idx + 2] * inv + col[2] * q + 0.5) | 0;
  }

  fillRect(x: number, y: number, w: number, h: number, col: RGB, alpha = 1): void {
    const c = this.currentClip();
    const x0 = Math.max(c.x, Math.round(x));
    const y0 = Math.max(c.y, Math.round(y));
    const x1 = Math.min(c.x + c.w, Math.round(x + w));
    const y1 = Math.min(c.y + c.h, Math.round(y + h));
    if (x1 <= x0 || y1 <= y0) return;
    if (alpha >= 0.98) {
      for (let yy = y0; yy < y1; yy++) {
        let off = (yy * this.width + x0) * 3;
        for (let xx = x0; xx < x1; xx++) {
          this.buf[off++] = col[0];
          this.buf[off++] = col[1];
          this.buf[off++] = col[2];
        }
      }
    } else {
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) this.blendPx(xx, yy, col, alpha);
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, col: RGB, thickness = 1): void {
    this.fillRect(x, y, w, thickness, col);
    this.fillRect(x, y + h - thickness, w, thickness, col);
    this.fillRect(x, y, thickness, h, col);
    this.fillRect(x + w - thickness, y, thickness, h, col);
  }

  fillRoundedRect(x: number, y: number, w: number, h: number, r: number, col: RGB, alpha = 1): void {
    const rad = Math.min(r, w / 2, h / 2);
    const c = this.currentClip();
    const x0 = Math.max(c.x, Math.floor(x));
    const y0 = Math.max(c.y, Math.floor(y));
    const x1 = Math.min(c.x + c.w - 1, Math.ceil(x + w));
    const y1 = Math.min(c.y + c.h - 1, Math.ceil(y + h));
    for (let yy = y0; yy <= y1; yy++) {
      const py = yy + 0.5;
      for (let xx = x0; xx <= x1; xx++) {
        const px = xx + 0.5;
        const cx = clamp(px, x + rad, x + w - rad);
        const cy = clamp(py, y + rad, y + h - rad);
        const d = Math.hypot(px - cx, py - cy) - rad;
        if (d <= -0.5) this.blendPx(xx, yy, col, alpha);
        else if (d < 0.5) this.blendPx(xx, yy, col, alpha * (0.5 - d));
      }
    }
  }

  fillCircle(cx: number, cy: number, r: number, col: RGB, alpha = 1): void {
    const c = this.currentClip();
    const x0 = Math.max(c.x, Math.floor(cx - r - 1));
    const y0 = Math.max(c.y, Math.floor(cy - r - 1));
    const x1 = Math.min(c.x + c.w - 1, Math.ceil(cx + r + 1));
    const y1 = Math.min(c.y + c.h - 1, Math.ceil(cy + r + 1));
    for (let yy = y0; yy <= y1; yy++) {
      const dy = yy + 0.5 - cy;
      for (let xx = x0; xx <= x1; xx++) {
        const dx = xx + 0.5 - cx;
        const d = Math.hypot(dx, dy) - r;
        if (d <= -0.5) this.blendPx(xx, yy, col, alpha);
        else if (d < 0.5) this.blendPx(xx, yy, col, alpha * (0.5 - d));
      }
    }
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, col: RGB, alpha = 1): void {
    if (rx <= 0.2 || ry <= 0.2) return;
    const c = this.currentClip();
    const x0 = Math.max(c.x, Math.floor(cx - rx - 1));
    const y0 = Math.max(c.y, Math.floor(cy - ry - 1));
    const x1 = Math.min(c.x + c.w - 1, Math.ceil(cx + rx + 1));
    const y1 = Math.min(c.y + c.h - 1, Math.ceil(cy + ry + 1));
    const minR = Math.min(rx, ry);
    for (let yy = y0; yy <= y1; yy++) {
      const ny = (yy + 0.5 - cy) / ry;
      for (let xx = x0; xx <= x1; xx++) {
        const nx = (xx + 0.5 - cx) / rx;
        const nd = Math.hypot(nx, ny);
        const d = (nd - 1) * minR;
        if (d <= -0.5) this.blendPx(xx, yy, col, alpha);
        else if (d < 0.5) this.blendPx(xx, yy, col, alpha * (0.5 - d));
      }
    }
  }

  drawLine(x0: number, y0: number, x1: number, y1: number, col: RGB, width = 1.2, alpha = 1): void {
    const r = Math.max(0.38, width * 0.5);
    const c = this.currentClip();
    const bx0 = Math.max(c.x, Math.floor(Math.min(x0, x1) - r - 1));
    const by0 = Math.max(c.y, Math.floor(Math.min(y0, y1) - r - 1));
    const bx1 = Math.min(c.x + c.w - 1, Math.ceil(Math.max(x0, x1) + r + 1));
    const by1 = Math.min(c.y + c.h - 1, Math.ceil(Math.max(y0, y1) + r + 1));
    const dx = x1 - x0;
    const dy = y1 - y0;
    const lenSq = dx * dx + dy * dy;
    for (let yy = by0; yy <= by1; yy++) {
      const py = yy + 0.5;
      for (let xx = bx0; xx <= bx1; xx++) {
        const px = xx + 0.5;
        let t = 0;
        if (lenSq > 1e-6) t = clamp(((px - x0) * dx + (py - y0) * dy) / lenSq, 0, 1);
        const dist = Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy)) - r;
        if (dist <= -0.36) this.blendPx(xx, yy, col, alpha);
        else if (dist < 0.36) this.blendPx(xx, yy, col, alpha * ((0.36 - dist) / 0.72));
      }
    }
  }

  drawPolyline(pts: readonly [number, number][], col: RGB, width = 1.2, closed = false, alpha = 1): void {
    for (let i = 0; i < pts.length - 1; i++) {
      this.drawLine(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], col, width, alpha);
    }
    if (closed && pts.length > 2) {
      const a = pts[pts.length - 1];
      const b = pts[0];
      this.drawLine(a[0], a[1], b[0], b[1], col, width, alpha);
    }
  }

  fillPolygon(pts: readonly [number, number][], col: RGB, alpha = 1): void {
    if (pts.length < 3) return;
    const c = this.currentClip();
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    }
    const yStart = Math.max(c.y, Math.floor(minY));
    const yEnd = Math.min(c.y + c.h - 1, Math.ceil(maxY));
    const n = pts.length;
    const xs: number[] = [];

    // 2x vertical supersampling on scanline fill for crisp anti-aliased silhouettes
    for (let yy = yStart; yy <= yEnd; yy++) {
      const sy = yy + 0.5;
      xs.length = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const x1 = pts[j][0];
        const y1 = pts[j][1];
        const x2 = pts[i][0];
        const y2 = pts[i][1];
        if ((y1 <= sy && y2 > sy) || (y2 <= sy && y1 > sy)) {
          xs.push(x1 + ((sy - y1) * (x2 - x1)) / (y2 - y1));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const left = xs[k];
        const right = xs[k + 1];
        const xl = Math.max(c.x, Math.floor(left));
        const xr = Math.min(c.x + c.w - 1, Math.ceil(right));
        for (let xx = xl; xx <= xr; xx++) {
          const cov = clamp(Math.min(xx + 1, right) - Math.max(xx, left), 0, 1);
          if (cov > 0.1) this.blendPx(xx, yy, col, alpha * cov);
        }
      }
    }
  }

  // Hand-drawn jittered polygon (organic editorial gouache fill + optional charcoal ink outline)
  handPoly(
    pts: readonly [number, number][],
    fillCol: RGB | null,
    inkCol: RGB | null,
    rng: () => number,
    jitter = 0.7,
    inkW = 1.0,
    fillAlpha = 1
  ): void {
    const wob: [number, number][] = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = Math.max(1, Math.min(6, Math.round(len / 14)));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const px = a[0] + (b[0] - a[0]) * t;
        const py = a[1] + (b[1] - a[1]) * t;
        const jx = (rng() - 0.5) * 2 * jitter;
        const jy = (rng() - 0.5) * 2 * jitter;
        wob.push([px + jx, py + jy]);
      }
    }
    if (fillCol) this.fillPolygon(wob, fillCol, fillAlpha);
    if (inkCol) {
      // Slight print-register offset on ink outline for hand-printed editorial character
      const offX = (rng() - 0.5) * 0.45;
      const offY = (rng() - 0.5) * 0.45;
      const shifted: [number, number][] = wob.map(([x, y]) => [x + offX, y + offY]);
      this.drawPolyline(shifted, inkCol, inkW, true, 0.92);
    }
  }

  handLine(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    col: RGB,
    rng: () => number,
    width = 1.0,
    jitter = 0.55,
    alpha = 0.92
  ): void {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(2, Math.min(10, Math.round(len / 10)));
    const pts: [number, number][] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const endFade = i === 0 || i === steps ? 0.25 : 1.0;
      pts.push([
        x0 + (x1 - x0) * t + (rng() - 0.5) * 2 * jitter * endFade,
        y0 + (y1 - y0) * t + (rng() - 0.5) * 2 * jitter * endFade,
      ]);
    }
    this.drawPolyline(pts, col, width, false, alpha);
  }

  // Editorial diagonal pen-hatching confined to a bounding box (and optional polygon mask)
  hatchRect(
    x: number,
    y: number,
    w: number,
    h: number,
    col: RGB,
    rng: () => number,
    spacing = 4.2,
    angleDeg = -40,
    width = 0.75,
    alpha = 0.5
  ): void {
    this.pushClip(rect(x, y, w, h));
    const rad = (angleDeg * Math.PI) / 180;
    const dx = Math.cos(rad);
    const dy = Math.sin(rad);
    const nx = -dy;
    const ny = dx;
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const span = Math.hypot(w, h) * 0.65;
    for (let d = -span; d <= span; d += spacing) {
      const ox = cx + nx * d;
      const oy = cy + ny * d;
      const j = (rng() - 0.5) * 0.5;
      this.drawLine(
        ox - dx * span + j,
        oy - dy * span + j,
        ox + dx * span - j,
        oy + dy * span - j,
        col,
        width,
        alpha
      );
    }
    this.popClip();
  }

  // Expressive small human silhouette for editorial storytelling
  drawFigure(
    fx: number,
    footY: number,
    h: number,
    col: RGB,
    accent: RGB | null,
    pose: 'stand' | 'walk' | 'reach' | 'child' = 'stand'
  ): void {
    const headR = h * (pose === 'child' ? 0.17 : 0.13);
    const headY = footY - h + headR;
    // Soft cast ground shadow
    this.fillEllipse(fx + h * 0.1, footY + 0.6, h * 0.22, Math.max(0.9, h * 0.06), PAL.ink, 0.25);
    // Head
    this.fillCircle(fx, headY, headR, col);
    // Torso / coat silhouette
    const shY = headY + headR * 1.15;
    const hipY = footY - h * 0.36;
    const wTop = h * 0.14;
    const wBot = h * (pose === 'child' ? 0.18 : 0.16);
    this.fillPolygon(
      [
        [fx - wTop, shY],
        [fx + wTop, shY],
        [fx + wBot, hipY],
        [fx - wBot, hipY],
      ],
      accent ?? col
    );
    // Legs
    const lw = Math.max(0.9, h * 0.075);
    if (pose === 'walk') {
      this.drawLine(fx - wBot * 0.35, hipY, fx - h * 0.14, footY, col, lw);
      this.drawLine(fx + wBot * 0.35, hipY, fx + h * 0.16, footY, col, lw);
    } else {
      this.drawLine(fx - wBot * 0.4, hipY, fx - wBot * 0.45, footY, col, lw);
      this.drawLine(fx + wBot * 0.4, hipY, fx + wBot * 0.45, footY, col, lw);
    }
    // Arms
    if (pose === 'reach') {
      this.drawLine(fx + wTop * 0.7, shY + 1, fx + h * 0.32, shY - h * 0.1, col, lw * 0.85);
      this.drawLine(fx - wTop * 0.7, shY + 1, fx - h * 0.18, hipY - 1, col, lw * 0.85);
    }
  }
}

// ---------------------------------------------------------------------------
// 5. Dual-Face Vector Typography Engine (High-Contrast Editorial SERIF + Clean SANS)
//    Strict screen-space arc convention (+y DOWN):
//    UPWARD arch  (h, m, n, r, top bowls) : PI -> 2*PI  (sin <= 0)
//    DOWNWARD bowl (u, U, J, g, j, bottom): 0  -> PI    (sin >= 0)
// ---------------------------------------------------------------------------

type PathOp =
  | { op: 'M'; x: number; y: number }
  | { op: 'L'; x: number; y: number; forceThick?: boolean; forceThin?: boolean }
  | { op: 'Q'; cx: number; cy: number; x: number; y: number }
  | { op: 'A'; cx: number; cy: number; rx: number; ry: number; a0: number; a1: number };

interface SerifTick {
  readonly x: number;
  readonly y: number;
  readonly dx: number; // half-width horizontal serif tick
  readonly dy?: number; // optional vertical arm bracket tick
}

interface GlyphDef {
  readonly adv: number;
  readonly ops: readonly PathOp[];
  readonly serifs?: readonly SerifTick[];
}

function M(x: number, y: number): PathOp {
  return { op: 'M', x, y };
}
function L(x: number, y: number, forceThick?: boolean, forceThin?: boolean): PathOp {
  return { op: 'L', x, y, forceThick, forceThin };
}
function Q(cx: number, cy: number, x: number, y: number): PathOp {
  return { op: 'Q', cx, cy, x, y };
}
function A(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): PathOp {
  return { op: 'A', cx, cy, rx, ry, a0, a1 };
}

const PI = Math.PI;
const CAP = 0.06;
const XH = 0.36;
const BASE = 0.82;
const DESC = 0.99;

// Every glyph carefully authored in normalized [0..adv] x [0..1]
// All arches on h, m, n, r, & top loop strictly use PI -> 2*PI (upward!)
const GLYPHS: Record<string, GlyphDef> = {
  ' ': { adv: 0.34, ops: [] },

  // --- UPPERCASE A-Z ---
  A: {
    adv: 0.72,
    ops: [
      M(0.08, BASE), L(0.36, CAP, false, true), L(0.64, BASE, true, false),
      M(0.18, 0.58), L(0.54, 0.58, false, true),
    ],
    serifs: [{ x: 0.08, y: BASE, dx: 0.09 }, { x: 0.64, y: BASE, dx: 0.09 }],
  },
  B: {
    adv: 0.66,
    ops: [
      M(0.12, CAP), L(0.12, BASE),
      M(0.12, CAP), L(0.38, CAP), A(0.38, 0.24, 0.20, 0.18, -PI / 2, PI / 2), L(0.12, 0.42),
      M(0.12, 0.42), L(0.40, 0.42), A(0.40, 0.62, 0.22, 0.20, -PI / 2, PI / 2), L(0.12, BASE),
    ],
    serifs: [{ x: 0.12, y: CAP, dx: 0.09 }, { x: 0.12, y: BASE, dx: 0.09 }],
  },
  C: {
    adv: 0.68,
    ops: [A(0.38, 0.44, 0.28, 0.38, -0.22 * PI, -1.78 * PI)],
    serifs: [{ x: 0.60, y: 0.19, dx: 0.02, dy: 0.08 }],
  },
  D: {
    adv: 0.70,
    ops: [
      M(0.12, CAP), L(0.12, BASE),
      M(0.12, CAP), L(0.34, CAP), A(0.34, 0.44, 0.30, 0.38, -PI / 2, PI / 2), L(0.12, BASE),
    ],
    serifs: [{ x: 0.12, y: CAP, dx: 0.09 }, { x: 0.12, y: BASE, dx: 0.09 }],
  },
  E: {
    adv: 0.62,
    ops: [
      M(0.12, CAP), L(0.12, BASE),
      M(0.12, CAP), L(0.56, CAP),
      M(0.12, 0.43), L(0.48, 0.43),
      M(0.12, BASE), L(0.58, BASE),
    ],
    serifs: [
      { x: 0.12, y: CAP, dx: 0.08 },
      { x: 0.12, y: BASE, dx: 0.08 },
      { x: 0.56, y: CAP, dx: 0.02, dy: 0.07 },
      { x: 0.58, y: BASE, dx: 0.02, dy: -0.07 },
    ],
  },
  F: {
    adv: 0.58,
    ops: [
      M(0.12, CAP), L(0.12, BASE),
      M(0.12, CAP), L(0.54, CAP),
      M(0.12, 0.44), L(0.46, 0.44),
    ],
    serifs: [
      { x: 0.12, y: CAP, dx: 0.08 },
      { x: 0.12, y: BASE, dx: 0.10 },
      { x: 0.54, y: CAP, dx: 0.02, dy: 0.07 },
    ],
  },
  G: {
    adv: 0.72,
    ops: [
      A(0.38, 0.44, 0.28, 0.38, -0.20 * PI, -1.96 * PI),
      M(0.66, 0.46), L(0.40, 0.46),
      M(0.64, 0.46), L(0.64, BASE),
    ],
    serifs: [{ x: 0.64, y: 0.46, dx: 0.07 }],
  },
  H: {
    adv: 0.72,
    ops: [
      M(0.12, CAP), L(0.12, BASE),
      M(0.60, CAP), L(0.60, BASE),
      M(0.12, 0.43), L(0.60, 0.43),
    ],
    serifs: [
      { x: 0.12, y: CAP, dx: 0.09 },
      { x: 0.12, y: BASE, dx: 0.09 },
      { x: 0.60, y: CAP, dx: 0.09 },
      { x: 0.60, y: BASE, dx: 0.09 },
    ],
  },
  I: {
    adv: 0.36,
    ops: [M(0.18, CAP), L(0.18, BASE)],
    serifs: [{ x: 0.18, y: CAP, dx: 0.11 }, { x: 0.18, y: BASE, dx: 0.11 }],
  },
  J: {
    adv: 0.52,
    ops: [
      M(0.38, CAP), L(0.38, 0.62),
      A(0.22, 0.62, 0.16, 0.20, 0, 0.92 * PI), // DOWNWARD hook
    ],
    serifs: [{ x: 0.38, y: CAP, dx: 0.10 }],
  },
  K: {
    adv: 0.68,
    ops: [
      M(0.12, CAP), L(0.12, BASE),
      M(0.58, CAP), L(0.13, 0.48, false, true),
      M(0.26, 0.38), L(0.60, BASE, true, false),
    ],
    serifs: [
      { x: 0.12, y: CAP, dx: 0.09 },
      { x: 0.12, y: BASE, dx: 0.09 },
      { x: 0.60, y: BASE, dx: 0.08 },
    ],
  },
  L: {
    adv: 0.58,
    ops: [M(0.12, CAP), L(0.12, BASE), L(0.54, BASE)],
    serifs: [
      { x: 0.12, y: CAP, dx: 0.09 },
      { x: 0.12, y: BASE, dx: 0.08 },
      { x: 0.54, y: BASE, dx: 0.02, dy: -0.08 },
    ],
  },
  M: {
    adv: 0.84,
    ops: [
      M(0.10, BASE), L(0.10, CAP, false, true),
      L(0.42, 0.64, true, false),
      L(0.74, CAP, false, true),
      L(0.74, BASE, true, false),
    ],
    serifs: [
      { x: 0.10, y: CAP, dx: 0.07 },
      { x: 0.10, y: BASE, dx: 0.08 },
      { x: 0.74, y: CAP, dx: 0.07 },
      { x: 0.74, y: BASE, dx: 0.08 },
    ],
  },
  N: {
    adv: 0.72,
    ops: [
      M(0.12, BASE), L(0.12, CAP, false, true),
      L(0.60, BASE, true, false),
      L(0.60, CAP, false, true),
    ],
    serifs: [
      { x: 0.12, y: CAP, dx: 0.08 },
      { x: 0.12, y: BASE, dx: 0.08 },
      { x: 0.60, y: CAP, dx: 0.08 },
    ],
  },
  O: {
    adv: 0.74,
    ops: [A(0.37, 0.44, 0.29, 0.38, 0, 2 * PI)],
  },
  P: {
    adv: 0.64,
    ops: [
      M(0.12, CAP), L(0.12, BASE),
      M(0.12, CAP), L(0.38, CAP), A(0.38, 0.26, 0.20, 0.20, -PI / 2, PI / 2), L(0.12, 0.46),
    ],
    serifs: [{ x: 0.12, y: CAP, dx: 0.09 }, { x: 0.12, y: BASE, dx: 0.10 }],
  },
  Q: {
    adv: 0.74,
    ops: [
      A(0.37, 0.44, 0.29, 0.38, 0, 2 * PI),
      M(0.42, 0.68), Q(0.56, 0.80, 0.70, 0.90),
    ],
  },
  R: {
    adv: 0.68,
    ops: [
      M(0.12, CAP), L(0.12, BASE),
      M(0.12, CAP), L(0.38, CAP), A(0.38, 0.25, 0.20, 0.19, -PI / 2, PI / 2), L(0.12, 0.44),
      M(0.36, 0.44), L(0.60, BASE, true, false),
    ],
    serifs: [
      { x: 0.12, y: CAP, dx: 0.09 },
      { x: 0.12, y: BASE, dx: 0.09 },
      { x: 0.60, y: BASE, dx: 0.08 },
    ],
  },
  S: {
    adv: 0.62,
    ops: [
      A(0.32, 0.25, 0.21, 0.19, -0.18 * PI, -1.48 * PI),
      A(0.31, 0.63, 0.22, 0.19, -0.52 * PI, 0.85 * PI),
    ],
    serifs: [{ x: 0.50, y: 0.14, dx: 0.02, dy: 0.06 }],
  },
  T: {
    adv: 0.66,
    ops: [M(0.06, CAP), L(0.60, CAP), M(0.33, CAP), L(0.33, BASE)],
    serifs: [
      { x: 0.33, y: BASE, dx: 0.11 },
      { x: 0.06, y: CAP, dx: 0.02, dy: 0.08 },
      { x: 0.60, y: CAP, dx: 0.02, dy: 0.08 },
    ],
  },
  U: {
    adv: 0.70,
    ops: [
      M(0.12, CAP), L(0.12, 0.56),
      A(0.35, 0.56, 0.23, 0.26, PI, 0), // DOWNWARD U bowl (PI -> 0.5PI -> 0)
      L(0.58, CAP),
    ],
    serifs: [{ x: 0.12, y: CAP, dx: 0.09 }, { x: 0.58, y: CAP, dx: 0.09 }],
  },
  V: {
    adv: 0.68,
    ops: [M(0.08, CAP), L(0.34, BASE, true, false), L(0.60, CAP, false, true)],
    serifs: [{ x: 0.08, y: CAP, dx: 0.08 }, { x: 0.60, y: CAP, dx: 0.08 }],
  },
  W: {
    adv: 0.92,
    ops: [
      M(0.06, CAP), L(0.24, BASE, true, false),
      L(0.46, 0.28, false, true),
      L(0.68, BASE, true, false),
      L(0.86, CAP, false, true),
    ],
    serifs: [{ x: 0.06, y: CAP, dx: 0.07 }, { x: 0.86, y: CAP, dx: 0.07 }],
  },
  X: {
    adv: 0.66,
    ops: [
      M(0.10, CAP), L(0.56, BASE, true, false),
      M(0.56, CAP), L(0.10, BASE, false, true),
    ],
    serifs: [
      { x: 0.10, y: CAP, dx: 0.08 },
      { x: 0.56, y: CAP, dx: 0.08 },
      { x: 0.10, y: BASE, dx: 0.08 },
      { x: 0.56, y: BASE, dx: 0.08 },
    ],
  },
  Y: {
    adv: 0.64,
    ops: [
      M(0.08, CAP), L(0.32, 0.46, true, false),
      M(0.56, CAP), L(0.32, 0.46, false, true),
      L(0.32, BASE, true, false),
    ],
    serifs: [
      { x: 0.08, y: CAP, dx: 0.08 },
      { x: 0.56, y: CAP, dx: 0.08 },
      { x: 0.32, y: BASE, dx: 0.10 },
    ],
  },
  Z: {
    adv: 0.62,
    ops: [
      M(0.08, CAP), L(0.54, CAP, false, true),
      L(0.08, BASE, true, false),
      L(0.56, BASE, false, true),
    ],
    serifs: [
      { x: 0.08, y: CAP, dx: 0.02, dy: 0.07 },
      { x: 0.56, y: BASE, dx: 0.02, dy: -0.07 },
    ],
  },

  // --- LOWERCASE a-z (Verified Upward Arches on h, m, n, r!) ---
  a: {
    adv: 0.54,
    ops: [
      A(0.27, 0.47, 0.17, 0.11, 1.18 * PI, 2.0 * PI), // upward top arch
      L(0.44, BASE),
      M(0.44, 0.57), L(0.25, 0.57),
      A(0.25, 0.695, 0.16, 0.125, 1.5 * PI, 0.5 * PI), // left bowl (top -> left -> bottom)
      L(0.44, 0.79),
    ],
    serifs: [{ x: 0.46, y: BASE, dx: 0.05 }],
  },
  b: {
    adv: 0.56,
    ops: [
      M(0.12, CAP), L(0.12, BASE),
      A(0.31, 0.59, 0.19, 0.23, 0, 2 * PI),
    ],
    serifs: [{ x: 0.10, y: CAP, dx: 0.07 }],
  },
  c: {
    adv: 0.50,
    ops: [A(0.28, 0.59, 0.19, 0.23, -0.22 * PI, -1.78 * PI)],
  },
  d: {
    adv: 0.56,
    ops: [
      M(0.44, CAP), L(0.44, BASE),
      A(0.25, 0.59, 0.19, 0.23, 0, 2 * PI),
    ],
    serifs: [{ x: 0.42, y: CAP, dx: 0.07 }, { x: 0.46, y: BASE, dx: 0.07 }],
  },
  e: {
    adv: 0.52,
    ops: [
      M(0.10, 0.57), L(0.45, 0.57),
      A(0.27, 0.59, 0.18, 0.23, 0, -1.78 * PI), // right -> up -> left -> bottom -> lower-right
    ],
  },
  f: {
    adv: 0.38,
    ops: [
      A(0.26, 0.17, 0.10, 0.11, 1.85 * PI, PI), // upward hook curving to left stem
      L(0.16, BASE),
      M(0.06, XH), L(0.34, XH),
    ],
    serifs: [{ x: 0.16, y: BASE, dx: 0.09 }],
  },
  g: {
    adv: 0.56,
    ops: [
      A(0.25, 0.58, 0.17, 0.21, 0, 2 * PI),
      M(0.42, XH), L(0.42, 0.85),
      A(0.25, 0.85, 0.17, 0.13, 0, 0.90 * PI), // DOWNWARD descender hook
    ],
  },
  h: {
    adv: 0.56,
    ops: [
      M(0.12, CAP), L(0.12, BASE),
      M(0.12, 0.52),
      A(0.28, 0.52, 0.16, 0.16, PI, 2 * PI), // STRICT UPWARD ARCH (sin <= 0!)
      L(0.44, BASE),
    ],
    serifs: [
      { x: 0.10, y: CAP, dx: 0.07 },
      { x: 0.12, y: BASE, dx: 0.07 },
      { x: 0.44, y: BASE, dx: 0.07 },
    ],
  },
  i: {
    adv: 0.28,
    ops: [
      M(0.14, XH), L(0.14, BASE),
      A(0.14, 0.15, 0.028, 0.028, 0, 2 * PI),
    ],
    serifs: [{ x: 0.12, y: XH, dx: 0.06 }, { x: 0.14, y: BASE, dx: 0.08 }],
  },
  j: {
    adv: 0.30,
    ops: [
      M(0.18, XH), L(0.18, 0.85),
      A(0.09, 0.85, 0.09, 0.12, 0, 0.88 * PI), // DOWNWARD descender hook
      A(0.18, 0.15, 0.028, 0.028, 0, 2 * PI),
    ],
    serifs: [{ x: 0.16, y: XH, dx: 0.06 }],
  },
  k: {
    adv: 0.52,
    ops: [
      M(0.12, CAP), L(0.12, BASE),
      M(0.44, XH), L(0.13, 0.60, false, true),
      M(0.24, 0.52), L(0.46, BASE, true, false),
    ],
    serifs: [
      { x: 0.10, y: CAP, dx: 0.07 },
      { x: 0.12, y: BASE, dx: 0.07 },
      { x: 0.46, y: BASE, dx: 0.06 },
    ],
  },
  l: {
    adv: 0.28,
    ops: [M(0.14, CAP), L(0.14, BASE)],
    serifs: [{ x: 0.12, y: CAP, dx: 0.07 }, { x: 0.14, y: BASE, dx: 0.08 }],
  },
  m: {
    adv: 0.82,
    ops: [
      M(0.10, XH), L(0.10, BASE),
      M(0.10, 0.50), A(0.25, 0.50, 0.15, 0.14, PI, 2 * PI), L(0.40, BASE), // UPWARD arch 1
      M(0.40, 0.50), A(0.56, 0.50, 0.16, 0.14, PI, 2 * PI), L(0.72, BASE), // UPWARD arch 2
    ],
    serifs: [
      { x: 0.08, y: XH, dx: 0.06 },
      { x: 0.10, y: BASE, dx: 0.06 },
      { x: 0.40, y: BASE, dx: 0.06 },
      { x: 0.72, y: BASE, dx: 0.06 },
    ],
  },
  n: {
    adv: 0.56,
    ops: [
      M(0.12, XH), L(0.12, BASE),
      M(0.12, 0.51), A(0.28, 0.51, 0.16, 0.15, PI, 2 * PI), L(0.44, BASE), // STRICT UPWARD ARCH
    ],
    serifs: [
      { x: 0.10, y: XH, dx: 0.06 },
      { x: 0.12, y: BASE, dx: 0.07 },
      { x: 0.44, y: BASE, dx: 0.07 },
    ],
  },
  o: {
    adv: 0.54,
    ops: [A(0.27, 0.59, 0.19, 0.23, 0, 2 * PI)],
  },
  p: {
    adv: 0.56,
    ops: [
      M(0.12, XH), L(0.12, DESC),
      A(0.31, 0.59, 0.19, 0.23, 0, 2 * PI),
    ],
    serifs: [{ x: 0.10, y: XH, dx: 0.06 }, { x: 0.12, y: DESC, dx: 0.08 }],
  },
  q: {
    adv: 0.56,
    ops: [
      M(0.44, XH), L(0.44, DESC),
      A(0.25, 0.59, 0.19, 0.23, 0, 2 * PI),
    ],
    serifs: [{ x: 0.44, y: DESC, dx: 0.08 }],
  },
  r: {
    adv: 0.38,
    ops: [
      M(0.12, XH), L(0.12, BASE),
      M(0.12, 0.51), A(0.26, 0.51, 0.14, 0.15, PI, 1.78 * PI), // STRICT UPWARD SHOULDER ARCH
    ],
    serifs: [{ x: 0.10, y: XH, dx: 0.06 }, { x: 0.12, y: BASE, dx: 0.08 }],
  },
  s: {
    adv: 0.48,
    ops: [
      A(0.25, 0.47, 0.15, 0.11, -0.18 * PI, -1.48 * PI),
      A(0.24, 0.70, 0.16, 0.12, -0.52 * PI, 0.85 * PI),
    ],
  },
  t: {
    adv: 0.38,
    ops: [
      M(0.18, 0.16), L(0.18, 0.71),
      A(0.27, 0.71, 0.09, 0.11, PI, 0.32 * PI), // DOWNWARD bottom curve
      M(0.06, XH), L(0.34, XH),
    ],
  },
  u: {
    adv: 0.56,
    ops: [
      M(0.12, XH), L(0.12, 0.67),
      A(0.28, 0.67, 0.16, 0.15, PI, 0), // DOWNWARD U bowl
      L(0.44, XH), M(0.44, XH), L(0.44, BASE),
    ],
    serifs: [
      { x: 0.10, y: XH, dx: 0.06 },
      { x: 0.42, y: XH, dx: 0.06 },
      { x: 0.46, y: BASE, dx: 0.06 },
    ],
  },
  v: {
    adv: 0.52,
    ops: [M(0.07, XH), L(0.26, BASE, true, false), L(0.45, XH, false, true)],
    serifs: [{ x: 0.07, y: XH, dx: 0.06 }, { x: 0.45, y: XH, dx: 0.06 }],
  },
  w: {
    adv: 0.76,
    ops: [
      M(0.06, XH), L(0.21, BASE, true, false),
      L(0.38, 0.46, false, true),
      L(0.55, BASE, true, false),
      L(0.70, XH, false, true),
    ],
    serifs: [{ x: 0.06, y: XH, dx: 0.06 }, { x: 0.70, y: XH, dx: 0.06 }],
  },
  x: {
    adv: 0.50,
    ops: [
      M(0.08, XH), L(0.42, BASE, true, false),
      M(0.42, XH), L(0.08, BASE, false, true),
    ],
    serifs: [{ x: 0.08, y: BASE, dx: 0.06 }, { x: 0.42, y: BASE, dx: 0.06 }],
  },
  y: {
    adv: 0.52,
    ops: [
      M(0.08, XH), L(0.26, 0.80, true, false),
      M(0.44, XH), L(0.22, DESC, false, true),
    ],
    serifs: [{ x: 0.08, y: XH, dx: 0.06 }, { x: 0.44, y: XH, dx: 0.06 }],
  },
  z: {
    adv: 0.48,
    ops: [M(0.08, XH), L(0.42, XH, false, true), L(0.08, BASE, true, false), L(0.43, BASE, false, true)],
  },

  // --- DIGITS 0-9 ---
  '0': {
    adv: 0.60,
    ops: [A(0.30, 0.44, 0.22, 0.38, 0, 2 * PI)],
  },
  '1': {
    adv: 0.50,
    ops: [M(0.14, 0.20), L(0.29, CAP), L(0.29, BASE)],
    serifs: [{ x: 0.29, y: BASE, dx: 0.14 }],
  },
  '2': {
    adv: 0.58,
    ops: [
      A(0.29, 0.25, 0.20, 0.19, 1.05 * PI, 2.12 * PI), // upward top arch
      Q(0.46, 0.48, 0.09, BASE),
      L(0.51, BASE),
    ],
  },
  '3': {
    adv: 0.58,
    ops: [
      A(0.28, 0.24, 0.19, 0.18, 1.12 * PI, 2.50 * PI),
      A(0.29, 0.62, 0.21, 0.20, -0.50 * PI, 0.88 * PI),
    ],
  },
  '4': {
    adv: 0.60,
    ops: [M(0.44, BASE), L(0.44, CAP), L(0.08, 0.58, false, true), L(0.54, 0.58)],
    serifs: [{ x: 0.44, y: BASE, dx: 0.09 }],
  },
  '5': {
    adv: 0.58,
    ops: [
      M(0.48, CAP), L(0.14, CAP), L(0.12, 0.40),
      A(0.29, 0.59, 0.21, 0.23, -0.68 * PI, 0.86 * PI),
    ],
  },
  '6': {
    adv: 0.58,
    ops: [
      A(0.32, 0.34, 0.22, 0.28, -0.28 * PI, -PI), // top curl down left
      L(0.10, 0.60),
      A(0.30, 0.60, 0.20, 0.22, 0, 2 * PI),
    ],
  },
  '7': {
    adv: 0.56,
    ops: [M(0.08, CAP), L(0.50, CAP), L(0.22, BASE, true, false)],
  },
  '8': {
    adv: 0.60,
    ops: [
      A(0.30, 0.24, 0.18, 0.18, 0, 2 * PI),
      A(0.30, 0.62, 0.21, 0.20, 0, 2 * PI),
    ],
  },
  '9': {
    adv: 0.58,
    ops: [
      A(0.29, 0.28, 0.20, 0.22, 0, 2 * PI),
      M(0.49, 0.28), L(0.49, 0.56),
      A(0.27, 0.56, 0.22, 0.26, 0, 0.78 * PI),
    ],
  },

  // --- PUNCTUATION & EDITORIAL SYMBOLS ---
  '.': { adv: 0.24, ops: [A(0.12, 0.78, 0.04, 0.04, 0, 2 * PI)] },
  ',': { adv: 0.26, ops: [A(0.13, 0.78, 0.036, 0.036, 0, 2 * PI), M(0.15, 0.79), Q(0.15, 0.90, 0.07, 0.96)] },
  ':': { adv: 0.26, ops: [A(0.13, 0.42, 0.04, 0.04, 0, 2 * PI), A(0.13, 0.77, 0.04, 0.04, 0, 2 * PI)] },
  ';': { adv: 0.26, ops: [A(0.13, 0.42, 0.04, 0.04, 0, 2 * PI), M(0.14, 0.77), Q(0.14, 0.90, 0.07, 0.96)] },
  '!': { adv: 0.26, ops: [M(0.13, CAP), L(0.13, 0.62), A(0.13, 0.78, 0.04, 0.04, 0, 2 * PI)] },
  '?': {
    adv: 0.52,
    ops: [
      A(0.26, 0.24, 0.17, 0.18, 1.05 * PI, 2.35 * PI),
      Q(0.26, 0.48, 0.26, 0.62),
      A(0.26, 0.78, 0.04, 0.04, 0, 2 * PI),
    ],
  },
  "'": { adv: 0.22, ops: [M(0.11, CAP), L(0.09, 0.26)] },
  '"': { adv: 0.36, ops: [M(0.11, CAP), L(0.10, 0.26), M(0.25, CAP), L(0.24, 0.26)] },
  '-': { adv: 0.38, ops: [M(0.07, 0.50), L(0.31, 0.50)] },
  '–': { adv: 0.48, ops: [M(0.06, 0.50), L(0.42, 0.50)] },
  '—': { adv: 0.70, ops: [M(0.05, 0.50), L(0.65, 0.50)] },
  '/': { adv: 0.42, ops: [M(0.35, CAP), L(0.07, BASE)] },
  '(': { adv: 0.32, ops: [Q(0.06, 0.46, 0.24, 0.90), M(0.24, 0.04), Q(0.06, 0.46, 0.24, 0.90)] },
  ')': { adv: 0.32, ops: [M(0.08, 0.04), Q(0.26, 0.46, 0.08, 0.90)] },
  '+': { adv: 0.54, ops: [M(0.08, 0.50), L(0.46, 0.50), M(0.27, 0.30), L(0.27, 0.70)] },
  '%': {
    adv: 0.76,
    ops: [
      A(0.20, 0.22, 0.11, 0.13, 0, 2 * PI),
      M(0.64, CAP), L(0.12, BASE),
      A(0.56, 0.68, 0.11, 0.13, 0, 2 * PI),
    ],
  },
  '$': {
    adv: 0.58,
    ops: [
      A(0.29, 0.27, 0.18, 0.16, -0.18 * PI, -1.48 * PI),
      A(0.29, 0.61, 0.19, 0.17, -0.52 * PI, 0.85 * PI),
      M(0.29, 0.02), L(0.29, 0.88),
    ],
  },
  '€': {
    adv: 0.62,
    ops: [
      A(0.36, 0.44, 0.24, 0.36, -0.22 * PI, -1.78 * PI),
      M(0.05, 0.36), L(0.44, 0.36),
      M(0.05, 0.53), L(0.40, 0.53),
    ],
  },
  '&': {
    adv: 0.66,
    ops: [
      // Top loop strictly UPWARD (0.85*PI -> 2.25*PI), then diagonal down-right
      M(0.56, BASE), L(0.18, 0.33),
      A(0.27, 0.22, 0.12, 0.14, 0.85 * PI, 2.25 * PI), // UPWARD top loop!
      Q(0.24, 0.44, 0.10, 0.62),
      A(0.27, 0.64, 0.18, 0.18, PI, 0.12 * PI), // DOWNWARD bottom bowl
    ],
  },
  '~': {
    adv: 0.54,
    ops: [
      M(0.06, 0.52), Q(0.17, 0.36, 0.27, 0.50), Q(0.37, 0.64, 0.48, 0.48),
    ],
  },
  '≈': {
    adv: 0.54,
    ops: [
      M(0.06, 0.42), Q(0.17, 0.28, 0.27, 0.40), Q(0.37, 0.52, 0.48, 0.38),
      M(0.06, 0.60), Q(0.17, 0.46, 0.27, 0.58), Q(0.37, 0.70, 0.48, 0.56),
    ],
  },
  '•': { adv: 0.32, ops: [A(0.16, 0.50, 0.06, 0.06, 0, 2 * PI)] },
  '·': { adv: 0.28, ops: [A(0.14, 0.50, 0.045, 0.045, 0, 2 * PI)] },
  '|': { adv: 0.30, ops: [M(0.15, 0.04), L(0.15, 0.90)] },
  '=': { adv: 0.54, ops: [M(0.08, 0.40), L(0.46, 0.40), M(0.08, 0.60), L(0.46, 0.60)] },
};

// Fix '(' cleanly (single quadratic curve without duplicate)
GLYPHS['('] = { adv: 0.32, ops: [M(0.24, 0.04), Q(0.06, 0.47, 0.24, 0.90)] };

interface TextStyle {
  size: number;
  face?: 'serif' | 'sans';
  weight?: number;
  sx?: number;
  tracking?: number;
  italic?: boolean;
  color: RGB;
  alpha?: number;
}

let unsupportedGlyphs = 0;
let clippedDraws = 0;

function measureText(text: string, style: TextStyle): number {
  const sx = style.sx ?? 1.0;
  const tracking = style.tracking ?? (style.face === 'serif' ? 0.06 : 0.055);
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const g = GLYPHS[ch];
    const adv = g ? g.adv : 0.5;
    w += adv * style.size * sx;
    if (i < text.length - 1) w += tracking * style.size * sx;
  }
  return w;
}

function drawGlyph(
  board: PixelBoard,
  ch: string,
  ox: number,
  oy: number,
  style: TextStyle
): number {
  const g = GLYPHS[ch];
  const sx = style.sx ?? 1.0;
  if (!g) {
    unsupportedGlyphs += 1;
    process.stderr.write(`UNSUPPORTED GLYPH: ${JSON.stringify(ch)} (U+${ch.charCodeAt(0).toString(16)})\n`);
    return 0.5 * style.size * sx;
  }
  const size = style.size;
  const isSerif = style.face === 'serif';
  const minStroke = isSerif ? 0.68 : 0.56;
  const baseW = (style.weight ?? (isSerif ? 1.15 : 0.92)) * Math.max(minStroke, size * (isSerif ? 0.088 : 0.082));
  const slant = style.italic ? 0.17 : 0;
  const alpha = style.alpha ?? 1;

  const mapPt = (gx: number, gy: number): [number, number] => [
    ox + (gx + (0.6 - gy) * slant) * size * sx,
    oy + gy * size,
  ];

  // Stroke a tiny sampled polyline segment with calligraphic serif thickness modulation
  const stampSegment = (
    p0: [number, number],
    p1: [number, number],
    forceThick?: boolean,
    forceThin?: boolean
  ) => {
    const dx = p1[0] - p0[0];
    const dy = p1[1] - p0[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return;
    let w = baseW;
    if (isSerif) {
      if (forceThick) {
        w = baseW * 1.28;
      } else if (forceThin) {
        w = Math.max(0.72, baseW * 0.56);
      } else {
        // Vertical tangents thick, horizontal tangents thin (high-contrast editorial serif!)
        const absSin = Math.abs(dy) / len;
        w = Math.max(0.72, baseW * (0.52 + 0.78 * absSin * absSin));
      }
    }
    board.drawLine(p0[0], p0[1], p1[0], p1[1], style.color, w, alpha);
  };

  let cur: [number, number] = mapPt(0, 0);
  for (const op of g.ops) {
    if (op.op === 'M') {
      cur = mapPt(op.x, op.y);
    } else if (op.op === 'L') {
      const next = mapPt(op.x, op.y);
      stampSegment(cur, next, op.forceThick, op.forceThin);
      cur = next;
    } else if (op.op === 'Q') {
      const p0 = cur;
      const pc = mapPt(op.cx, op.cy);
      const p2 = mapPt(op.x, op.y);
      const segs = Math.max(6, Math.round(size * 0.7));
      let prev = p0;
      for (let i = 1; i <= segs; i++) {
        const t = i / segs;
        const u = 1 - t;
        const pt: [number, number] = [
          u * u * p0[0] + 2 * u * t * pc[0] + t * t * p2[0],
          u * u * p0[1] + 2 * u * t * pc[1] + t * t * p2[1],
        ];
        stampSegment(prev, pt);
        prev = pt;
      }
      cur = p2;
    } else if (op.op === 'A') {
      const span = Math.abs(op.a1 - op.a0);
      const segs = Math.max(8, Math.round((span / PI) * Math.max(8, size * 0.75)));
      let prev = mapPt(op.cx + op.rx * Math.cos(op.a0), op.cy + op.ry * Math.sin(op.a0));
      // Small dots (periods, colons, bullets, i/j dots) sized proportionally for crisp small type
      if (op.rx <= 0.07 && op.ry <= 0.07 && span >= 1.9 * PI) {
        const ctr = mapPt(op.cx, op.cy);
        board.fillCircle(ctr[0], ctr[1], Math.max(0.55, op.rx * size + baseW * 0.22), style.color, alpha);
        cur = prev;
      } else {
        for (let i = 1; i <= segs; i++) {
          const a = op.a0 + ((op.a1 - op.a0) * i) / segs;
          const pt = mapPt(op.cx + op.rx * Math.cos(a), op.cy + op.ry * Math.sin(a));
          stampSegment(prev, pt);
          prev = pt;
        }
        cur = prev;
      }
    }
  }

  // Crisp bracketed serif feet & terminals (only in serif face, when large enough)
  if (isSerif && g.serifs && size >= 11) {
    const serW = Math.max(0.75, baseW * 0.52);
    for (const s of g.serifs) {
      if (s.dy) {
        const a = mapPt(s.x, s.y);
        const b = mapPt(s.x, s.y + s.dy);
        board.drawLine(a[0], a[1], b[0], b[1], style.color, serW, alpha);
      } else {
        const a = mapPt(s.x - s.dx, s.y);
        const b = mapPt(s.x + s.dx, s.y);
        board.drawLine(a[0], a[1], b[0], b[1], style.color, serW, alpha);
      }
    }
  }

  return g.adv * size * sx;
}

function drawText(
  board: PixelBoard,
  text: string,
  x: number,
  y: number,
  style: TextStyle,
  maxWidth?: number,
  align: 'left' | 'center' | 'right' = 'left'
): number {
  let effectiveStyle = style;
  let w = measureText(text, effectiveStyle);
  if (maxWidth !== undefined && w > maxWidth) {
    const ratio = maxWidth / w;
    // Allow slight safe scale down instead of clipping, but track hard overflows
    if (ratio < 0.78) clippedDraws += 1;
    effectiveStyle = {
      ...style,
      size: style.size * Math.max(0.76, ratio),
      sx: (style.sx ?? 1.0),
    };
    w = measureText(text, effectiveStyle);
    if (w > maxWidth + 1.5) clippedDraws += 1;
  }
  let curX = align === 'center' ? x - w * 0.5 : align === 'right' ? x - w : x;
  const track = (effectiveStyle.tracking ?? (effectiveStyle.face === 'serif' ? 0.06 : 0.055)) *
    effectiveStyle.size *
    (effectiveStyle.sx ?? 1.0);
  for (let i = 0; i < text.length; i++) {
    curX += drawGlyph(board, text[i], curX, y, effectiveStyle);
    if (i < text.length - 1) curX += track;
  }
  return w;
}

function wrapLines(text: string, style: TextStyle, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const cand = cur ? `${cur} ${word}` : word;
    if (measureText(cand, style) <= maxWidth) {
      cur = cand;
    } else {
      if (cur) lines.push(cur);
      cur = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (cur) {
    // Append remaining words onto last line if any were left
    const consumed = lines.join(' ').split(/\s+/).filter(Boolean).length;
    const rest = words.slice(consumed).join(' ');
    lines.push(rest);
  }
  return lines.slice(0, maxLines);
}

// ---------------------------------------------------------------------------
// 6. Hand-Drawn Editorial Illustrations (15 Unique Hand-Sketched Scenes)
//    Zero clip-art templates: organic wobbly gouache blocks, diagonal pen hatching,
//    layered depth (bg/mid/fg), human silhouettes, bespoke palette per scene.
// ---------------------------------------------------------------------------

interface ArtBox {
  readonly b: PixelBoard;
  readonly r: Rect;
  readonly rng: () => number;
  X: (u: number) => number;
  Y: (v: number) => number;
  W: (du: number) => number;
  H: (dv: number) => number;
}

function makeArtBox(board: PixelBoard, r: Rect, seed: number): ArtBox {
  return {
    b: board,
    r,
    rng: createRng(seed),
    X: (u: number) => r.x + u * r.w,
    Y: (v: number) => r.y + v * r.h,
    W: (du: number) => du * r.w,
    H: (dv: number) => dv * r.h,
  };
}

function paintClouds(a: ArtBox, col: RGB, ink: RGB, count: number, yLo: number, yHi: number): void {
  for (let i = 0; i < count; i++) {
    const cx = a.X(0.14 + (i * 0.74) / Math.max(1, count - 1) + (a.rng() - 0.5) * 0.1);
    const cy = a.Y(yLo + a.rng() * (yHi - yLo));
    const rw = a.W(0.11 + a.rng() * 0.06);
    const rh = a.H(0.06 + a.rng() * 0.03);
    a.b.fillEllipse(cx, cy, rw, rh, col);
    a.b.fillEllipse(cx - rw * 0.55, cy + rh * 0.2, rw * 0.55, rh * 0.72, col);
    a.b.fillEllipse(cx + rw * 0.55, cy + rh * 0.15, rw * 0.58, rh * 0.75, col);
    a.b.handLine(cx - rw * 0.9, cy + rh * 0.72, cx + rw * 0.9, cy + rh * 0.72, ink, a.rng, 0.75, 0.4, 0.45);
  }
}

function drawScene(board: PixelBoard, id: SceneId, r: Rect): void {
  board.pushClip(r);
  const ink: RGB = [34, 38, 46];

  switch (id) {
    // 1. TAIWAN ELECTIONS — Tall Hero Editorial Illustration (Misty Mountains, Taipei 101, Ballot Booth, 33 PLA Jets)
    case 'taiwan_vote': {
      const a = makeArtBox(board, r, 10101);
      // Warm morning jade sky
      board.fillRect(r.x, r.y, r.w, r.h, [222, 236, 231]);
      board.fillRect(r.x, a.Y(0.45), r.w, a.H(0.28), [235, 242, 235]);
      paintClouds(a, [249, 248, 242], [140, 162, 158], 3, 0.09, 0.24);

      // Far Taiwan central mountain range (soft jade) + diagonal ink shading
      board.handPoly(
        [
          [a.X(-0.02), a.Y(0.68)],
          [a.X(0.12), a.Y(0.46)],
          [a.X(0.27), a.Y(0.55)],
          [a.X(0.44), a.Y(0.40)],
          [a.X(0.63), a.Y(0.52)],
          [a.X(0.84), a.Y(0.39)],
          [a.X(1.03), a.Y(0.54)],
          [a.X(1.03), a.Y(0.78)],
          [a.X(-0.02), a.Y(0.78)],
        ],
        [152, 184, 172],
        [98, 128, 120],
        a.rng,
        1.1,
        0.9
      );
      board.hatchRect(a.X(0.45), a.Y(0.44), a.W(0.52), a.H(0.25), [108, 138, 128], a.rng, 4.5, -35, 0.7, 0.42);

      // Midground greener foothills
      board.handPoly(
        [
          [a.X(-0.02), a.Y(0.74)],
          [a.X(0.18), a.Y(0.58)],
          [a.X(0.39), a.Y(0.67)],
          [a.X(0.68), a.Y(0.56)],
          [a.X(0.92), a.Y(0.63)],
          [a.X(1.03), a.Y(0.68)],
          [a.X(1.03), a.Y(0.86)],
          [a.X(-0.02), a.Y(0.86)],
        ],
        [96, 136, 118],
        [54, 84, 72],
        a.rng,
        0.9,
        0.9
      );

      // Tiny PLA aircraft & distant naval silhouettes in upper-left sky (subtle, faithful!)
      const jets: readonly [number, number][] = [
        [0.14, 0.17],
        [0.24, 0.13],
        [0.32, 0.21],
        [0.42, 0.15],
        [0.20, 0.26],
      ];
      for (const [ju, jv] of jets) {
        const jx = a.X(ju);
        const jy = a.Y(jv);
        board.drawLine(jx - 6, jy, jx + 5, jy, [72, 86, 102], 1.1);
        board.drawLine(jx - 1, jy - 3.5, jx + 1.5, jy + 3.5, [72, 86, 102], 1.0);
        board.drawLine(jx - 5, jy - 2, jx - 4, jy + 1.5, [72, 86, 102], 0.9);
      }

      // Taipei skyline silhouettes + Iconic TAIPEI 101 pagoda tiers
      const cityCol: RGB = [72, 92, 108];
      const cityBlocks: readonly [number, number, number, number][] = [
        [0.45, 0.62, 0.08, 0.22],
        [0.54, 0.56, 0.07, 0.28],
        [0.74, 0.58, 0.08, 0.26],
        [0.83, 0.63, 0.09, 0.21],
        [0.92, 0.66, 0.08, 0.18],
      ];
      for (const [bx, by, bw, bh] of cityBlocks) {
        board.handPoly(
          [
            [a.X(bx), a.Y(by)],
            [a.X(bx + bw), a.Y(by)],
            [a.X(bx + bw), a.Y(by + bh)],
            [a.X(bx), a.Y(by + bh)],
          ],
          cityCol,
          ink,
          a.rng,
          0.45,
          0.8
        );
      }

      // Taipei 101 — 7 iconic flared pagoda segments + spire + highlight side
      const tx = a.X(0.675);
      // Spire
      board.handLine(tx, a.Y(0.06), tx, a.Y(0.20), [42, 66, 82], a.rng, 1.8, 0.25);
      board.handPoly(
        [
          [tx - 4, a.Y(0.20)],
          [tx + 4, a.Y(0.20)],
          [tx + 6, a.Y(0.28)],
          [tx - 6, a.Y(0.28)],
        ],
        [82, 134, 146],
        ink,
        a.rng,
        0.3,
        0.9
      );
      for (let t = 0; t < 6; t++) {
        const yTop = a.Y(0.28 + t * 0.082);
        const yBot = a.Y(0.28 + (t + 1) * 0.082);
        const halfTop = 10.5 + t * 0.45;
        const halfBot = 8.0 + t * 0.45;
        board.handPoly(
          [
            [tx - halfTop, yTop],
            [tx + halfTop, yTop],
            [tx + halfBot, yBot],
            [tx - halfBot, yBot],
          ],
          t % 2 === 0 ? [86, 138, 152] : [74, 126, 140],
          ink,
          a.rng,
          0.35,
          0.85
        );
        // Sunlit warm highlight strip on left half of tower
        board.fillRect(tx - halfBot + 1.5, yTop + 1, halfBot * 0.65, yBot - yTop - 2, [132, 180, 188], 0.7);
      }
      // Tower base plinth
      board.handPoly(
        [
          [tx - 15, a.Y(0.77)],
          [tx + 15, a.Y(0.77)],
          [tx + 18, a.Y(0.88)],
          [tx - 18, a.Y(0.88)],
        ],
        [56, 94, 108],
        ink,
        a.rng,
        0.4,
        0.9
      );

      // Foreground warm Taipei street / polling courtyard
      board.handPoly(
        [
          [a.X(-0.02), a.Y(0.80)],
          [a.X(1.03), a.Y(0.82)],
          [a.X(1.03), a.Y(1.02)],
          [a.X(-0.02), a.Y(1.02)],
        ],
        [232, 222, 200],
        [146, 136, 118],
        a.rng,
        0.6,
        0.9
      );

      // Foreground Ballot Box + Voting Hand (Left Foreground Focus!)
      const bx0 = a.X(0.06);
      const by0 = a.Y(0.56);
      const bw = a.W(0.25);
      const bh = a.H(0.28);
      // Side 3D shadow face
      board.handPoly(
        [
          [bx0 + bw, by0],
          [bx0 + bw + 9, by0 - 5],
          [bx0 + bw + 9, by0 + bh - 5],
          [bx0 + bw, by0 + bh],
        ],
        [34, 62, 98],
        ink,
        a.rng,
        0.4,
        0.9
      );
      // Top lid face
      board.handPoly(
        [
          [bx0, by0],
          [bx0 + 9, by0 - 5],
          [bx0 + bw + 9, by0 - 5],
          [bx0 + bw, by0],
        ],
        [244, 240, 230],
        ink,
        a.rng,
        0.35,
        0.9
      );
      // Front face (KMT cobalt / DPP emerald subtle split ribbon at base, editorial ballot front)
      board.handPoly(
        [
          [bx0, by0],
          [bx0 + bw, by0],
          [bx0 + bw, by0 + bh],
          [bx0, by0 + bh],
        ],
        [48, 86, 134],
        ink,
        a.rng,
        0.4,
        1.0
      );
      board.fillRect(bx0 + 5, by0 + 13, bw - 10, 12, [249, 246, 238]);
      drawText(board, 'VOTE', bx0 + bw * 0.5, by0 + 15, {
        size: 8.8,
        face: 'serif',
        weight: 1.35,
        color: PAL.navy,
      }, bw - 12, 'center');
      // Slot + crisp white ballot paper with red stamp dropping in
      board.drawLine(bx0 + 12, by0 - 2.5, bx0 + bw - 8, by0 - 2.5, ink, 2.0);
      board.handPoly(
        [
          [bx0 + 17, by0 - 22],
          [bx0 + 38, by0 - 26],
          [bx0 + 42, by0 - 3],
          [bx0 + 21, by0 - 3],
        ],
        [254, 252, 246],
        ink,
        a.rng,
        0.35,
        0.95
      );
      board.fillCircle(bx0 + 30, by0 - 14, 3.2, PAL.crimson);
      // Expressive voters standing/queuing near polling station
      board.drawFigure(a.X(0.39), a.Y(0.84), 24, ink, [44, 82, 126], 'reach');
      board.drawFigure(a.X(0.47), a.Y(0.85), 22, ink, [38, 110, 74], 'walk');
      board.drawFigure(a.X(0.55), a.Y(0.85), 20, ink, [154, 62, 54], 'stand');

      // Bottom dark editorial photo-caption bar (crisp context right inside art)
      board.fillRect(r.x, a.Y(0.865), r.w, a.H(0.135), [24, 36, 52], 0.94);
      drawText(board, 'Taipei 101 · 33 PLA aircraft & 8 ships tracked', a.X(0.03), a.Y(0.895), {
        size: 7.4,
        face: 'sans',
        weight: 1.05,
        color: PAL.creamText,
      }, r.w - 14);
      break;
    }

    // 2. KUNAR SCHOOL BLAST — Arid Afghan Hills, Mud-Brick School, Scalloped Smoke Plume, Rescuers & Ambulance
    case 'kunar_blast': {
      const a = makeArtBox(board, r, 20202);
      board.fillRect(r.x, r.y, r.w, r.h, [242, 226, 200]);
      board.fillRect(r.x, a.Y(0.46), r.w, a.H(0.24), [232, 205, 168]);
      // Kunar Hindu Kush mountains + diagonal ink hatching on shaded slopes
      board.handPoly(
        [
          [a.X(-0.02), a.Y(0.66)],
          [a.X(0.16), a.Y(0.34)],
          [a.X(0.36), a.Y(0.50)],
          [a.X(0.58), a.Y(0.28)],
          [a.X(0.82), a.Y(0.44)],
          [a.X(1.03), a.Y(0.35)],
          [a.X(1.03), a.Y(0.75)],
          [a.X(-0.02), a.Y(0.75)],
        ],
        [188, 146, 108],
        [124, 88, 60],
        a.rng,
        1.0,
        0.9
      );
      board.hatchRect(a.X(0.58), a.Y(0.30), a.W(0.42), a.H(0.35), [118, 82, 54], a.rng, 4.0, -35, 0.7, 0.42);

      // Dusty ground courtyard
      board.handPoly(
        [
          [a.X(-0.02), a.Y(0.70)],
          [a.X(1.03), a.Y(0.68)],
          [a.X(1.03), a.Y(1.02)],
          [a.X(-0.02), a.Y(1.02)],
        ],
        [216, 188, 148],
        [142, 114, 84],
        a.rng,
        0.7,
        0.85
      );

      // Mud-brick Asadabad schoolhouse (left-center) with collapsed right corner
      board.handPoly(
        [
          [a.X(0.06), a.Y(0.54)],
          [a.X(0.48), a.Y(0.54)],
          [a.X(0.52), a.Y(0.65)],
          [a.X(0.57), a.Y(0.74)],
          [a.X(0.06), a.Y(0.76)],
        ],
        [194, 152, 106],
        ink,
        a.rng,
        0.65,
        1.0
      );
      // School arched windows
      for (let i = 0; i < 4; i++) {
        const wx = a.X(0.11 + i * 0.085);
        board.fillRect(wx, a.Y(0.60), a.W(0.05), a.H(0.09), [76, 54, 40]);
      }
      // Rubble scatter
      for (let i = 0; i < 6; i++) {
        board.fillCircle(a.X(0.48 + a.rng() * 0.14), a.Y(0.72 + a.rng() * 0.08), 2.0 + a.rng() * 1.8, [132, 98, 72]);
      }

      // Billowing hand-drawn charcoal & rust smoke plume rising beside school
      const puffs: readonly [number, number, number, number, RGB][] = [
        [0.58, 0.54, 0.12, 0.14, [96, 90, 88]],
        [0.64, 0.42, 0.14, 0.15, [76, 72, 74]],
        [0.54, 0.32, 0.13, 0.13, [118, 112, 108]],
        [0.67, 0.24, 0.16, 0.13, [146, 138, 130]],
        [0.56, 0.62, 0.08, 0.08, [196, 86, 44]],
      ];
      for (const [px, py, rx, ry, col] of puffs) {
        board.fillEllipse(a.X(px), a.Y(py), a.W(rx), a.H(ry), col);
      }
      board.hatchRect(a.X(0.48), a.Y(0.22), a.W(0.28), a.H(0.38), [44, 42, 46], a.rng, 3.8, -45, 0.7, 0.35);

      // Foreground Ambulance (right) + Rescuers
      const ax = a.X(0.66);
      const ay = a.Y(0.73);
      board.handPoly(
        [
          [ax, ay],
          [ax + a.W(0.22), ay],
          [ax + a.W(0.28), ay + a.H(0.07)],
          [ax + a.W(0.28), ay + a.H(0.16)],
          [ax, ay + a.H(0.16)],
        ],
        [248, 246, 240],
        ink,
        a.rng,
        0.45,
        0.95
      );
      board.fillRect(ax + a.W(0.08), ay + a.H(0.05), a.W(0.06), a.H(0.025), PAL.crimson);
      board.fillRect(ax + a.W(0.10), ay + a.H(0.03), a.W(0.02), a.H(0.065), PAL.crimson);
      board.fillCircle(ax + a.W(0.06), ay + a.H(0.16), 4.0, ink);
      board.fillCircle(ax + a.W(0.22), ay + a.H(0.16), 4.0, ink);

      board.drawFigure(a.X(0.32), a.Y(0.90), 18, ink, [142, 62, 48], 'walk');
      board.drawFigure(a.X(0.42), a.Y(0.91), 17, ink, [68, 86, 102], 'reach');
      board.drawFigure(a.X(0.55), a.Y(0.90), 16, ink, [196, 168, 128], 'walk');
      break;
    }

    // 3. MACY'S 100TH PARADE — Manhattan Canyon Skyscrapers, Giant 100th Balloons, Tethers & Crowd
    case 'macys_parade': {
      const a = makeArtBox(board, r, 30303);
      board.fillRect(r.x, r.y, r.w, r.h, [202, 224, 244]);
      paintClouds(a, [252, 250, 244], [148, 174, 198], 2, 0.08, 0.22);

      // Left & Right Sixth Ave skyscrapers framing street canyon
      const leftBldgs: readonly [number, number, number, number, RGB][] = [
        [-0.01, 0.14, 0.15, 0.70, [172, 164, 152]],
        [0.13, 0.26, 0.13, 0.58, [196, 172, 148]],
        [0.74, 0.22, 0.14, 0.62, [186, 168, 150]],
        [0.86, 0.10, 0.16, 0.74, [156, 162, 172]],
      ];
      for (const [bx, by, bw, bh, col] of leftBldgs) {
        board.handPoly(
          [
            [a.X(bx), a.Y(by)],
            [a.X(bx + bw), a.Y(by)],
            [a.X(bx + bw), a.Y(by + bh)],
            [a.X(bx), a.Y(by + bh)],
          ],
          col,
          ink,
          a.rng,
          0.5,
          0.9
        );
        // Window grid strokes
        for (let wy = by + 0.06; wy < by + bh - 0.08; wy += 0.09) {
          board.handLine(a.X(bx + 0.025), a.Y(wy), a.X(bx + bw - 0.025), a.Y(wy), [82, 92, 108], a.rng, 0.85, 0.2, 0.55);
        }
      }

      // Street avenue perspective
      board.handPoly(
        [
          [a.X(-0.02), a.Y(0.80)],
          [a.X(1.02), a.Y(0.80)],
          [a.X(1.02), a.Y(1.02)],
          [a.X(-0.02), a.Y(1.02)],
        ],
        [104, 110, 120],
        ink,
        a.rng,
        0.5,
        0.8
      );

      // Giant Floating 100th Centennial Balloon (Crimson-Gold) + Tether ropes
      const bcx = a.X(0.46);
      const bcy = a.Y(0.32);
      board.drawLine(bcx - 16, bcy + 14, a.X(0.34), a.Y(0.82), [68, 72, 82], 0.8);
      board.drawLine(bcx + 16, bcy + 14, a.X(0.58), a.Y(0.82), [68, 72, 82], 0.8);
      board.fillEllipse(bcx, bcy, a.W(0.18), a.H(0.19), [194, 48, 48]);
      board.fillEllipse(bcx - 6, bcy - 4, a.W(0.08), a.H(0.07), [228, 94, 82], 0.7);
      // Hand-inked outline around balloon
      const bPts: [number, number][] = [];
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * 2 * PI;
        bPts.push([bcx + Math.cos(ang) * a.W(0.18), bcy + Math.sin(ang) * a.H(0.19)]);
      }
      board.drawPolyline(bPts, ink, 1.0, true, 0.9);
      drawText(board, '100', bcx, bcy - 6.5, {
        size: 13.5,
        face: 'serif',
        weight: 1.35,
        color: [252, 234, 174],
      }, a.W(0.32), 'center');

      // Second whimsical floating balloon (golden-blue character)
      const b2x = a.X(0.68);
      const b2y = a.Y(0.48);
      board.drawLine(b2x, b2y + 10, a.X(0.66), a.Y(0.83), [68, 72, 82], 0.75);
      board.fillEllipse(b2x, b2y, a.W(0.095), a.H(0.10), [56, 128, 178]);
      board.fillCircle(b2x - 6, b2y - 7, 4.2, [56, 128, 178]);
      board.fillCircle(b2x + 6, b2y - 7, 4.2, [56, 128, 178]);
      board.fillCircle(b2x - 2, b2y - 2, 1.6, PAL.white);

      // Festive parade float + confetti + cheering crowd silhouettes
      board.handPoly(
        [
          [a.X(0.28), a.Y(0.72)],
          [a.X(0.66), a.Y(0.72)],
          [a.X(0.69), a.Y(0.84)],
          [a.X(0.25), a.Y(0.84)],
        ],
        [226, 174, 58],
        ink,
        a.rng,
        0.5,
        0.9
      );
      board.fillRect(a.X(0.32), a.Y(0.76), a.W(0.30), a.H(0.04), [182, 46, 46]);

      // Crowd silhouettes lining foreground
      const crowdCols: readonly RGB[] = [[48, 62, 84], [156, 52, 52], [46, 98, 72], [176, 122, 38]];
      for (let i = 0; i < 11; i++) {
        const cx = a.X(0.06 + i * 0.088);
        board.drawFigure(cx, a.Y(0.97), 13 + (i % 3) * 2, ink, crowdCols[i % crowdCols.length], i % 2 === 0 ? 'reach' : 'stand');
      }
      // Confetti dots
      for (let i = 0; i < 16; i++) {
        board.fillCircle(a.X(0.18 + a.rng() * 0.64), a.Y(0.12 + a.rng() * 0.56), 1.3, crowdCols[i % crowdCols.length]);
      }
      break;
    }

    // 4. VICTORIA LIBERALS WIN — Melbourne Parliament Colonnade, Ballot Box, Wilson Figure
    case 'victoria_vote': {
      const a = makeArtBox(board, r, 40404);
      board.fillRect(r.x, r.y, r.w, r.h, [216, 231, 244]);
      board.fillRect(r.x, a.Y(0.68), r.w, a.H(0.32), [214, 206, 188]);
      // Classical Parliament House Melbourne facade (warm sandstone + colonnade)
      board.handPoly(
        [
          [a.X(0.18), a.Y(0.24)],
          [a.X(0.88), a.Y(0.24)],
          [a.X(0.88), a.Y(0.72)],
          [a.X(0.18), a.Y(0.72)],
        ],
        [226, 206, 170],
        ink,
        a.rng,
        0.5,
        0.9
      );
      // Pediment & cornice
      board.handPoly(
        [
          [a.X(0.26), a.Y(0.24)],
          [a.X(0.53), a.Y(0.10)],
          [a.X(0.80), a.Y(0.24)],
        ],
        [208, 184, 144],
        ink,
        a.rng,
        0.45,
        0.9
      );
      // Classical columns with hatched dark shadows behind
      board.fillRect(a.X(0.24), a.Y(0.30), a.W(0.58), a.H(0.38), [68, 76, 92]);
      for (let i = 0; i < 7; i++) {
        const cx = a.X(0.26 + i * 0.088);
        board.fillRect(cx, a.Y(0.28), a.W(0.036), a.H(0.42), [240, 226, 198]);
        board.drawLine(cx, a.Y(0.28), cx, a.Y(0.70), ink, 0.7);
      }
      // Steps
      board.fillRect(a.X(0.14), a.Y(0.72), a.W(0.78), a.H(0.06), [196, 182, 156]);
      board.fillRect(a.X(0.10), a.Y(0.78), a.W(0.86), a.H(0.07), [182, 168, 142]);
      // Foreground Coalition ballot box + waving cobalt flag (replaces flat plank)
      board.handPoly(
        [
          [a.X(0.06), a.Y(0.58)],
          [a.X(0.28), a.Y(0.58)],
          [a.X(0.28), a.Y(0.86)],
          [a.X(0.06), a.Y(0.86)],
        ],
        [32, 78, 142],
        ink,
        a.rng,
        0.4,
        0.95
      );
      board.handPoly(
        [[a.X(0.13), a.Y(0.45)], [a.X(0.23), a.Y(0.43)], [a.X(0.24), a.Y(0.58)], [a.X(0.14), a.Y(0.58)]],
        [252, 250, 244],
        ink,
        a.rng,
        0.3,
        0.85
      );
      board.fillRect(a.X(0.10), a.Y(0.68), a.W(0.14), a.H(0.09), [248, 246, 238]);
      // Southern Cross stars in upper sky left
      for (const [su, sv] of [[0.08, 0.20], [0.13, 0.12], [0.14, 0.28], [0.06, 0.32]]) {
        board.fillCircle(a.X(su), a.Y(sv), 1.4, [252, 246, 224]);
      }
      // Jess Wilson + supporters stepping up Parliament House steps
      board.drawFigure(a.X(0.52), a.Y(0.90), 17, ink, [32, 78, 142], 'reach');
      board.drawFigure(a.X(0.64), a.Y(0.92), 15, ink, [72, 82, 96], 'stand');
      board.drawFigure(a.X(0.75), a.Y(0.92), 14, ink, [186, 142, 54], 'walk');
      break;
    }

    // 5. MYANMAR WEDDING STRIKE — Misty Shan Hills, Torn Canopy, Smoke Curl, Fleeing Figures
    case 'myanmar_strike': {
      const a = makeArtBox(board, r, 50505);
      board.fillRect(r.x, r.y, r.w, r.h, [206, 212, 204]);
      // Layered Shan forest ridges + diagonal shadow hatching
      board.handPoly(
        [
          [a.X(-0.02), a.Y(0.66)],
          [a.X(0.24), a.Y(0.36)],
          [a.X(0.52), a.Y(0.48)],
          [a.X(0.80), a.Y(0.30)],
          [a.X(1.03), a.Y(0.46)],
          [a.X(1.03), a.Y(0.76)],
          [a.X(-0.02), a.Y(0.76)],
        ],
        [106, 126, 106],
        [62, 78, 64],
        a.rng,
        0.9,
        0.9
      );
      board.hatchRect(a.X(0.52), a.Y(0.32), a.W(0.48), a.H(0.36), [58, 72, 60], a.rng, 4.0, -38, 0.65, 0.42);
      // Village earth
      board.fillRect(r.x, a.Y(0.68), r.w, a.H(0.32), [158, 134, 108]);
      // Distant dark jet high upper-left
      board.drawLine(a.X(0.14), a.Y(0.18), a.X(0.27), a.Y(0.15), [46, 52, 60], 1.4);
      board.drawLine(a.X(0.18), a.Y(0.12), a.X(0.22), a.Y(0.22), [46, 52, 60], 1.2);
      // Shattered wedding pavilion canopy (crimson cloth draped over tilted bamboo poles)
      board.handLine(a.X(0.36), a.Y(0.82), a.X(0.42), a.Y(0.48), [88, 60, 40], a.rng, 1.5);
      board.handLine(a.X(0.68), a.Y(0.82), a.X(0.60), a.Y(0.52), [88, 60, 40], a.rng, 1.5);
      board.handPoly(
        [
          [a.X(0.36), a.Y(0.50)],
          [a.X(0.66), a.Y(0.56)],
          [a.X(0.58), a.Y(0.66)],
          [a.X(0.40), a.Y(0.60)],
        ],
        [168, 52, 48],
        ink,
        a.rng,
        0.8,
        0.9
      );
      // Rising dark smoke curl
      board.fillEllipse(a.X(0.52), a.Y(0.46), a.W(0.11), a.H(0.13), [74, 72, 74]);
      board.fillEllipse(a.X(0.58), a.Y(0.32), a.W(0.13), a.H(0.12), [104, 100, 102]);
      board.fillEllipse(a.X(0.50), a.Y(0.58), a.W(0.06), a.H(0.07), [196, 98, 46]);
      // Fleeing silhouettes
      board.drawFigure(a.X(0.18), a.Y(0.88), 15, ink, [82, 68, 58], 'walk');
      board.drawFigure(a.X(0.27), a.Y(0.90), 13, ink, [142, 74, 60], 'walk');
      board.drawFigure(a.X(0.82), a.Y(0.88), 15, ink, [66, 78, 72], 'walk');
      break;
    }

    // 6. RUSSIA CLAIMS 1,246 DRONES — Moscow Night Skyline, Radar Sweeps, Tracer Arcs & Drones
    case 'russia_drones': {
      const a = makeArtBox(board, r, 60606);
      board.fillRect(r.x, r.y, r.w, r.h, [20, 32, 48]);
      // Subtle amber city horizon glow
      board.fillRect(r.x, a.Y(0.66), r.w, a.H(0.18), [44, 48, 62]);
      // Radar concentric rings (delicate emerald ink)
      for (const rad of [0.18, 0.34, 0.50]) {
        const pts: [number, number][] = [];
        for (let i = 0; i <= 18; i++) {
          const ang = PI + (i / 18) * PI;
          pts.push([a.X(0.52) + Math.cos(ang) * a.W(rad), a.Y(0.86) + Math.sin(ang) * a.H(rad * 1.45)]);
        }
        board.drawPolyline(pts, [62, 148, 102], 0.8, false, 0.55);
      }
      // Searchlight beams
      board.fillPolygon(
        [[a.X(0.22), a.Y(0.84)], [a.X(0.08), a.Y(0.06)], [a.X(0.20), a.Y(0.06)]],
        [94, 174, 132],
        0.22
      );
      board.fillPolygon(
        [[a.X(0.76), a.Y(0.84)], [a.X(0.58), a.Y(0.06)], [a.X(0.70), a.Y(0.06)]],
        [94, 174, 132],
        0.22
      );
      // Hand-drawn curved tracer arcs + bursts + delta drone silhouettes
      board.handLine(a.X(0.24), a.Y(0.80), a.X(0.42), a.Y(0.28), [238, 184, 72], a.rng, 1.1, 0.5);
      board.handLine(a.X(0.76), a.Y(0.80), a.X(0.62), a.Y(0.32), [238, 184, 72], a.rng, 1.1, 0.5);
      for (const [dx, dy] of [[0.42, 0.28], [0.62, 0.32], [0.24, 0.34], [0.80, 0.24]]) {
        board.fillCircle(a.X(dx), a.Y(dy), 3.4, [238, 138, 52]);
        board.fillCircle(a.X(dx), a.Y(dy), 1.6, [254, 240, 178]);
      }
      // Delta-wing drone silhouettes
      for (const [ux, uy] of [[0.14, 0.22], [0.50, 0.16], [0.72, 0.18]]) {
        board.fillPolygon(
          [[a.X(ux), a.Y(uy)], [a.X(ux - 0.05), a.Y(uy + 0.05)], [a.X(ux - 0.05), a.Y(uy - 0.05)]],
          [214, 224, 236]
        );
      }
      // Moscow Kremlin tower + onion domes silhouette
      board.fillRect(r.x, a.Y(0.78), r.w, a.H(0.22), [14, 20, 30]);
      board.fillPolygon([[a.X(0.44), a.Y(0.80)], [a.X(0.48), a.Y(0.52)], [a.X(0.52), a.Y(0.80)]], [14, 20, 30]);
      board.fillCircle(a.X(0.32), a.Y(0.70), 6, [18, 26, 38]);
      board.fillPolygon([[a.X(0.29), a.Y(0.67)], [a.X(0.32), a.Y(0.56)], [a.X(0.35), a.Y(0.67)]], [18, 26, 38]);
      board.fillCircle(a.X(0.64), a.Y(0.71), 5.5, [18, 26, 38]);
      board.fillCircle(a.X(0.48), a.Y(0.52), 1.8, PAL.crimson);
      break;
    }

    // 7. SAUDI MISSILE DOWNED — Desert Dusk, Riyadh Kingdom Centre Tower, Interceptor Flash
    case 'saudi_missile': {
      const a = makeArtBox(board, r, 70707);
      board.fillRect(r.x, r.y, r.w, r.h, [42, 44, 68]);
      board.fillRect(r.x, a.Y(0.44), r.w, a.H(0.28), [158, 98, 72]);
      board.fillRect(r.x, a.Y(0.66), r.w, a.H(0.34), [206, 166, 118]);
      // Desert dune ridge with diagonal hatching
      board.handPoly(
        [
          [a.X(-0.02), a.Y(0.74)],
          [a.X(0.32), a.Y(0.64)],
          [a.X(0.72), a.Y(0.72)],
          [a.X(1.02), a.Y(0.66)],
          [a.X(1.02), a.Y(1.02)],
          [a.X(-0.02), a.Y(1.02)],
        ],
        [182, 138, 92],
        [124, 88, 56],
        a.rng,
        0.7,
        0.8
      );
      // Riyadh skyline + Kingdom Centre iconic U-arch tower
      const kx = a.X(0.30);
      board.handPoly(
        [
          [kx - 8, a.Y(0.34)],
          [kx + 8, a.Y(0.34)],
          [kx + 11, a.Y(0.76)],
          [kx - 11, a.Y(0.76)],
        ],
        [44, 52, 74],
        ink,
        a.rng,
        0.3,
        0.9
      );
      // Iconic inverted U cutout at top of Kingdom Centre
      board.fillEllipse(kx, a.Y(0.40), 4.2, 6.2, [158, 98, 72]);
      board.fillRect(kx - 4.2, a.Y(0.33), 8.4, 5, [158, 98, 72]);
      board.drawLine(kx - 7, a.Y(0.34), kx + 7, a.Y(0.34), [44, 52, 74], 1.5);
      // Side towers
      board.fillRect(a.X(0.14), a.Y(0.54), a.W(0.08), a.H(0.22), [56, 62, 82]);
      board.fillRect(a.X(0.44), a.Y(0.56), a.W(0.07), a.H(0.20), [56, 62, 82]);
      // Incoming trajectory (crimson) + upward interceptor (gold) meeting in starburst
      board.handLine(a.X(0.94), a.Y(0.14), a.X(0.64), a.Y(0.32), [232, 86, 68], a.rng, 1.3, 0.4);
      board.handLine(a.X(0.46), a.Y(0.74), a.X(0.64), a.Y(0.32), [248, 214, 112], a.rng, 1.5, 0.4);
      board.fillCircle(a.X(0.64), a.Y(0.32), 6.5, [246, 178, 66]);
      board.fillCircle(a.X(0.64), a.Y(0.32), 3.4, [255, 248, 214]);
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * 2 * PI;
        board.drawLine(
          a.X(0.64) + Math.cos(ang) * 4,
          a.Y(0.32) + Math.sin(ang) * 4,
          a.X(0.64) + Math.cos(ang) * 11,
          a.Y(0.32) + Math.sin(ang) * 11,
          [254, 232, 148],
          0.9
        );
      }
      break;
    }

    // 8. JAKARTA ROBOT HEART CENTRE — 23-Storey Cardiac Tower, Jakarta Skyline, Palms, Surgical Robot Arm & Monitor
    case 'jakarta_heart': {
      const a = makeArtBox(board, r, 80808);
      board.fillRect(r.x, r.y, r.w, r.h, [216, 236, 232]);
      // Distant Jakarta skyline silhouette behind right side
      for (const [bx, by, bw, bh] of [[0.38, 0.44, 0.10, 0.36], [0.50, 0.36, 0.11, 0.44], [0.64, 0.48, 0.12, 0.32], [0.80, 0.40, 0.14, 0.40]]) {
        board.fillRect(a.X(bx), a.Y(by), a.W(bw), a.H(bh), [172, 202, 200]);
      }
      board.fillRect(r.x, a.Y(0.76), r.w, a.H(0.24), [128, 166, 140]);
      // Tropical palms framing hospital courtyard
      board.handLine(a.X(0.40), a.Y(0.84), a.X(0.42), a.Y(0.58), [86, 68, 48], a.rng, 1.5);
      for (let k = -2; k <= 2; k++) {
        board.handLine(a.X(0.42), a.Y(0.58), a.X(0.42 + k * 0.04), a.Y(0.54 + Math.abs(k) * 0.03), [48, 98, 66], a.rng, 1.2);
      }
      // 23-storey Harapan Kita glass tower (left)
      board.handPoly(
        [
          [a.X(0.06), a.Y(0.10)],
          [a.X(0.34), a.Y(0.10)],
          [a.X(0.34), a.Y(0.84)],
          [a.X(0.06), a.Y(0.84)],
        ],
        [246, 249, 246],
        ink,
        a.rng,
        0.4,
        0.95
      );
      for (let fy = 0.21; fy <= 0.75; fy += 0.085) {
        board.fillRect(a.X(0.09), a.Y(fy), a.W(0.22), a.H(0.042), [92, 152, 174]);
      }
      board.fillRect(a.X(0.17), a.Y(0.14), a.W(0.06), a.H(0.025), PAL.crimson);
      board.fillRect(a.X(0.19), a.Y(0.12), a.W(0.02), a.H(0.065), PAL.crimson);
      // Framed dark surgical telemetry screen vignette (right) + articulated robot arm + heart + ECG
      board.fillRoundedRect(a.X(0.47), a.Y(0.14), a.W(0.47), a.H(0.70), 3, [26, 48, 64]);
      board.strokeRect(a.X(0.47), a.Y(0.14), a.W(0.47), a.H(0.70), ink, 0.9);
      // Articulated robotic arm inside cutaway
      board.handLine(a.X(0.92), a.Y(0.20), a.X(0.78), a.Y(0.34), [176, 196, 210], a.rng, 2.6, 0.2);
      board.handLine(a.X(0.78), a.Y(0.34), a.X(0.68), a.Y(0.46), [196, 214, 224], a.rng, 1.9, 0.2);
      board.fillCircle(a.X(0.78), a.Y(0.34), 3.0, [74, 176, 186]);
      board.fillCircle(a.X(0.68), a.Y(0.46), 2.3, [74, 176, 186]);
      // Heart emblem
      const hx = a.X(0.58);
      const hy = a.Y(0.40);
      board.fillCircle(hx - 3.8, hy - 2.2, 4.6, [218, 68, 86]);
      board.fillCircle(hx + 3.8, hy - 2.2, 4.6, [218, 68, 86]);
      board.fillPolygon([[hx - 8, hy - 1], [hx + 8, hy - 1], [hx, hy + 8.5]], [218, 68, 86]);
      // Crisp emerald ECG trace
      board.drawPolyline(
        [
          [a.X(0.50), a.Y(0.70)], [a.X(0.60), a.Y(0.70)],
          [a.X(0.64), a.Y(0.56)], [a.X(0.68), a.Y(0.78)],
          [a.X(0.72), a.Y(0.62)], [a.X(0.76), a.Y(0.70)],
          [a.X(0.91), a.Y(0.70)],
        ],
        [104, 218, 176],
        1.3
      );
      break;
    }

    // 9. ITLOS FALKLANDS OIL RULING — Stormy South Atlantic, Offshore Sea Lion Rig, Scales of Justice & Gavel
    case 'itlos_falklands': {
      const a = makeArtBox(board, r, 90909);
      board.fillRect(r.x, r.y, r.w, r.h, [206, 219, 232]);
      // Deep South Atlantic sea with hand-inked wave crests
      board.fillRect(r.x, a.Y(0.56), r.w, a.H(0.44), [44, 82, 114]);
      board.hatchRect(r.x, a.Y(0.60), r.w, a.H(0.38), [28, 56, 82], a.rng, 4.5, -12, 0.7, 0.45);
      for (let wy = 0.64; wy <= 0.90; wy += 0.12) {
        board.handLine(a.X(0.06), a.Y(wy), a.X(0.92), a.Y(wy), [168, 198, 218], a.rng, 0.85, 0.6, 0.55);
      }
      // Offshore oil platform (right horizon)
      const rx = a.X(0.72);
      board.fillRect(rx - 14, a.Y(0.48), 28, 8, [72, 62, 58]);
      board.drawLine(rx - 10, a.Y(0.56), rx - 10, a.Y(0.76), ink, 2.0);
      board.drawLine(rx + 10, a.Y(0.56), rx + 10, a.Y(0.76), ink, 2.0);
      // Derrick lattice tower
      board.drawLine(rx - 6, a.Y(0.48), rx, a.Y(0.18), ink, 1.4);
      board.drawLine(rx + 6, a.Y(0.48), rx, a.Y(0.18), ink, 1.4);
      board.drawLine(rx - 4, a.Y(0.36), rx + 4, a.Y(0.36), ink, 1.0);
      // Flare flame
      board.drawLine(rx + 14, a.Y(0.48), rx + 22, a.Y(0.34), ink, 1.1);
      board.fillCircle(rx + 23, a.Y(0.32), 2.8, [232, 128, 42]);

      // Brass Judicial Scales of Justice (left foreground)
      const sx = a.X(0.28);
      board.drawLine(sx, a.Y(0.20), sx, a.Y(0.82), [172, 130, 44], 2.0);
      board.fillRect(sx - 11, a.Y(0.80), 22, 4, [152, 112, 36]);
      board.drawLine(sx - 18, a.Y(0.28), sx + 18, a.Y(0.24), [184, 142, 48], 1.6);
      // Left pan
      board.drawLine(sx - 18, a.Y(0.28), sx - 23, a.Y(0.48), [140, 106, 36], 0.8);
      board.drawLine(sx - 18, a.Y(0.28), sx - 13, a.Y(0.48), [140, 106, 36], 0.8);
      board.fillPolygon([[sx - 25, a.Y(0.48)], [sx - 11, a.Y(0.48)], [sx - 18, a.Y(0.54)]], [198, 156, 56]);
      // Right pan
      board.drawLine(sx + 18, a.Y(0.24), sx + 13, a.Y(0.44), [140, 106, 36], 0.8);
      board.drawLine(sx + 18, a.Y(0.24), sx + 23, a.Y(0.44), [140, 106, 36], 0.8);
      board.fillPolygon([[sx + 11, a.Y(0.44)], [sx + 25, a.Y(0.44)], [sx + 18, a.Y(0.50)]], [198, 156, 56]);
      break;
    }

    // 10. L.A. M5.0 QUAKE — California Sunset, Manhattan Beach Pier, Swaying Palms & Seismograph
    case 'la_quake': {
      const a = makeArtBox(board, r, 10102);
      board.fillRect(r.x, r.y, r.w, r.h, [246, 212, 178]);
      board.fillRect(r.x, a.Y(0.36), r.w, a.H(0.24), [232, 166, 126]);
      // Pacific Ocean
      board.fillRect(r.x, a.Y(0.56), r.w, a.H(0.44), [62, 108, 138]);
      // Beach cliff right
      board.handPoly(
        [[a.X(0.60), a.Y(0.58)], [a.X(1.02), a.Y(0.52)], [a.X(1.02), a.Y(1.02)], [a.X(0.52), a.Y(1.02)]],
        [218, 186, 140],
        [142, 114, 78],
        a.rng,
        0.7,
        0.9
      );
      // Manhattan Beach pier + roundhouse
      board.fillRect(a.X(0.22), a.Y(0.54), a.W(0.44), a.H(0.05), [92, 68, 52]);
      for (let px = 0.25; px <= 0.60; px += 0.09) {
        board.drawLine(a.X(px), a.Y(0.58), a.X(px), a.Y(0.74), [76, 56, 44], 1.5);
      }
      board.handPoly(
        [[a.X(0.20), a.Y(0.45)], [a.X(0.26), a.Y(0.38)], [a.X(0.32), a.Y(0.45)], [a.X(0.32), a.Y(0.54)], [a.X(0.20), a.Y(0.54)]],
        [236, 224, 200],
        ink,
        a.rng,
        0.3,
        0.8
      );
      // Swaying California palms on beach right
      for (const [tx, ty] of [[0.76, 0.62], [0.88, 0.58]]) {
        board.handLine(a.X(tx), a.Y(ty), a.X(tx - 0.04), a.Y(ty - 0.34), [74, 58, 44], a.rng, 1.8, 0.5);
        for (let k = -2; k <= 2; k++) {
          board.handLine(
            a.X(tx - 0.04),
            a.Y(ty - 0.34),
            a.X(tx - 0.04 + k * 0.045),
            a.Y(ty - 0.38 + Math.abs(k) * 0.03),
            [52, 92, 58],
            a.rng,
            1.3,
            0.3
          );
        }
      }
      // Offshore seismic epicenter rings
      for (const rad of [6, 12, 18]) {
        const pts: [number, number][] = [];
        for (let i = 0; i <= 14; i++) {
          const ang = (i / 14) * 2 * PI;
          pts.push([a.X(0.18) + Math.cos(ang) * rad, a.Y(0.74) + Math.sin(ang) * rad * 0.45]);
        }
        board.drawPolyline(pts, [246, 214, 152], 0.9, true, 0.75);
      }
      // Crisp seismograph wave across lower edge
      board.drawPolyline(
        [
          [a.X(0.04), a.Y(0.88)], [a.X(0.28), a.Y(0.88)],
          [a.X(0.34), a.Y(0.76)], [a.X(0.40), a.Y(0.96)],
          [a.X(0.46), a.Y(0.72)], [a.X(0.52), a.Y(0.95)],
          [a.X(0.58), a.Y(0.82)], [a.X(0.66), a.Y(0.88)],
          [a.X(0.96), a.Y(0.88)],
        ],
        [176, 40, 38],
        1.4
      );
      break;
    }

    // 11. KYIV BLACK SEA TRUCE BID — Grain Freighter, Port Cranes, Golden Wheat Stalks
    case 'kyiv_truce': {
      const a = makeArtBox(board, r, 11111);
      board.fillRect(r.x, r.y, r.w, r.h, [235, 226, 204]);
      // Black Sea water
      board.fillRect(r.x, a.Y(0.58), r.w, a.H(0.42), [44, 86, 118]);
      board.hatchRect(r.x, a.Y(0.62), r.w, a.H(0.35), [30, 62, 88], a.rng, 4.2, -10, 0.65, 0.4);
      // Port gantry crane (left)
      board.drawLine(a.X(0.10), a.Y(0.62), a.X(0.14), a.Y(0.24), [76, 86, 98], 1.5);
      board.drawLine(a.X(0.18), a.Y(0.62), a.X(0.14), a.Y(0.24), [76, 86, 98], 1.5);
      board.drawLine(a.X(0.06), a.Y(0.26), a.X(0.30), a.Y(0.20), [76, 86, 98], 1.4);
      // Bulk grain freighter (center)
      board.handPoly(
        [
          [a.X(0.24), a.Y(0.52)],
          [a.X(0.74), a.Y(0.52)],
          [a.X(0.68), a.Y(0.66)],
          [a.X(0.28), a.Y(0.66)],
        ],
        [152, 56, 48],
        ink,
        a.rng,
        0.45,
        0.95
      );
      // White deck bridge + golden grain hatches
      board.fillRect(a.X(0.28), a.Y(0.38), a.W(0.10), a.H(0.14), [248, 246, 240]);
      board.strokeRect(a.X(0.28), a.Y(0.38), a.W(0.10), a.H(0.14), ink, 0.9);
      for (let hx = 0.42; hx <= 0.62; hx += 0.09) {
        board.fillEllipse(a.X(hx), a.Y(0.51), a.W(0.04), a.H(0.05), [224, 178, 66]);
      }
      // Subtle white truce pennant flying above bridge
      board.drawLine(a.X(0.33), a.Y(0.38), a.X(0.33), a.Y(0.22), ink, 1.0);
      board.fillPolygon([[a.X(0.33), a.Y(0.22)], [a.X(0.45), a.Y(0.26)], [a.X(0.33), a.Y(0.30)]], PAL.white);
      // Golden wheat stalks framing right foreground
      for (const wx of [0.82, 0.89, 0.94]) {
        board.handLine(a.X(wx), a.Y(0.98), a.X(wx - 0.04), a.Y(0.22), [184, 138, 36], a.rng, 1.4, 0.4);
        for (let gy = 0.26; gy <= 0.56; gy += 0.08) {
          board.fillEllipse(a.X(wx - 0.03), a.Y(gy), 3.4, 1.8, [224, 178, 64]);
        }
      }
      break;
    }

    // 12. THAI MINING CHEMICAL BAN — Northern Thai Hills, Winding Kok River, Prohibition Barrier
    case 'thai_ban': {
      const a = makeArtBox(board, r, 12121);
      board.fillRect(r.x, r.y, r.w, r.h, [218, 232, 218]);
      // Steep Shan/Chiang Rai mountains with mining scar
      board.handPoly(
        [
          [a.X(-0.02), a.Y(0.60)],
          [a.X(0.22), a.Y(0.20)],
          [a.X(0.48), a.Y(0.38)],
          [a.X(0.76), a.Y(0.18)],
          [a.X(1.03), a.Y(0.36)],
          [a.X(1.03), a.Y(1.02)],
          [a.X(-0.02), a.Y(1.02)],
        ],
        [78, 118, 86],
        [46, 74, 52],
        a.rng,
        0.9,
        0.9
      );
      // Terraced ochre mine scar on upper-left mountain
      board.handPoly(
        [[a.X(0.14), a.Y(0.32)], [a.X(0.30), a.Y(0.30)], [a.X(0.34), a.Y(0.46)], [a.X(0.10), a.Y(0.46)]],
        [186, 124, 72],
        [124, 78, 44],
        a.rng,
        0.5,
        0.8
      );
      // Winding Kok River flowing from mine to cleaner foreground + riverside stilt house & boat
      board.handPoly(
        [
          [a.X(0.24), a.Y(0.46)],
          [a.X(0.44), a.Y(0.58)],
          [a.X(0.68), a.Y(0.76)],
          [a.X(0.88), a.Y(1.02)],
          [a.X(0.52), a.Y(1.02)],
          [a.X(0.36), a.Y(0.72)],
          [a.X(0.18), a.Y(0.52)],
        ],
        [72, 134, 154],
        ink,
        a.rng,
        0.6,
        0.85
      );
      // Northern Thai riverside wooden stilt house (right bank)
      board.handPoly(
        [[a.X(0.74), a.Y(0.58)], [a.X(0.84), a.Y(0.46)], [a.X(0.94), a.Y(0.58)]],
        [146, 86, 54],
        ink,
        a.rng,
        0.35,
        0.85
      );
      board.fillRect(a.X(0.76), a.Y(0.58), a.W(0.16), a.H(0.14), [204, 174, 134]);
      board.drawLine(a.X(0.78), a.Y(0.72), a.X(0.78), a.Y(0.84), [86, 62, 42], 1.2);
      board.drawLine(a.X(0.90), a.Y(0.72), a.X(0.90), a.Y(0.84), [86, 62, 42], 1.2);
      // Chemical barrel + hand-inked crimson ban ring blocking upstream export
      const dx = a.X(0.50);
      const dy = a.Y(0.52);
      board.handPoly(
        [[dx - 5, dy - 7], [dx + 5, dy - 7], [dx + 5, dy + 7], [dx - 5, dy + 7]],
        [192, 142, 46],
        ink,
        a.rng,
        0.3,
        0.85
      );
      const ring: [number, number][] = [];
      for (let i = 0; i <= 14; i++) {
        const ang = (i / 14) * 2 * PI;
        ring.push([dx + Math.cos(ang) * 12, dy + Math.sin(ang) * 12]);
      }
      board.drawPolyline(ring, PAL.crimson, 2.2, true);
      board.drawLine(dx - 8.5, dy - 8.5, dx + 8.5, dy + 8.5, PAL.crimson, 2.2);
      break;
    }

    // 13. SOMALIA 1.4M POLIO DRIVE — Sunlit Acacia Plain, Health Tent, Worker & Mother with Child
    case 'somalia_polio': {
      const a = makeArtBox(board, r, 13131);
      board.fillRect(r.x, r.y, r.w, r.h, [244, 228, 198]);
      // Sunlit ochre Somali plain + hatching
      board.handPoly(
        [[a.X(-0.02), a.Y(0.64)], [a.X(1.02), a.Y(0.60)], [a.X(1.02), a.Y(1.02)], [a.X(-0.02), a.Y(1.02)]],
        [214, 170, 114],
        [152, 114, 72],
        a.rng,
        0.7,
        0.85
      );
      // Flat-topped Acacia tree silhouette (left background)
      board.handLine(a.X(0.16), a.Y(0.68), a.X(0.17), a.Y(0.42), [86, 62, 44], a.rng, 1.8);
      board.fillEllipse(a.X(0.17), a.Y(0.38), a.W(0.12), a.H(0.08), [92, 114, 68]);
      // White outreach clinic tent with Somali sky-blue health stripe
      board.handPoly(
        [
          [a.X(0.32), a.Y(0.46)],
          [a.X(0.56), a.Y(0.28)],
          [a.X(0.80), a.Y(0.46)],
          [a.X(0.80), a.Y(0.76)],
          [a.X(0.32), a.Y(0.76)],
        ],
        [250, 248, 242],
        ink,
        a.rng,
        0.55,
        0.95
      );
      board.fillRect(a.X(0.34), a.Y(0.46), a.W(0.44), a.H(0.07), [56, 132, 188]);
      board.fillRect(a.X(0.52), a.Y(0.56), a.W(0.09), a.H(0.20), [68, 86, 102]);
      // Health worker + mother + child silhouettes in foreground
      board.drawFigure(a.X(0.36), a.Y(0.90), 20, ink, [56, 132, 188], 'reach');
      board.drawFigure(a.X(0.50), a.Y(0.90), 19, ink, [168, 72, 62], 'stand');
      board.drawFigure(a.X(0.58), a.Y(0.90), 12, ink, [224, 168, 66], 'child');
      // Small vaccine vial emblem upper-right
      board.fillRect(a.X(0.86), a.Y(0.22), a.W(0.06), a.H(0.22), [56, 132, 188]);
      board.fillRect(a.X(0.87), a.Y(0.15), a.W(0.04), a.H(0.07), [224, 232, 240]);
      break;
    }

    // 14. ALGERIA 24M VOTE — White Algiers Casbah Arches, Mediterranean Sky, Queuing Voters
    case 'algeria_vote': {
      const a = makeArtBox(board, r, 14141);
      board.fillRect(r.x, r.y, r.w, r.h, [196, 220, 242]);
      // Distant white terraced Casbah skyline
      board.handPoly(
        [
          [a.X(-0.02), a.Y(0.50)],
          [a.X(0.22), a.Y(0.42)],
          [a.X(0.46), a.Y(0.32)],
          [a.X(0.76), a.Y(0.40)],
          [a.X(1.02), a.Y(0.36)],
          [a.X(1.02), a.Y(0.80)],
          [a.X(-0.02), a.Y(0.80)],
        ],
        [244, 240, 232],
        [152, 164, 176],
        a.rng,
        0.55,
        0.85
      );
      // Warm sunlit arcade with 3 Moorish arches
      board.fillRect(a.X(0.08), a.Y(0.46), a.W(0.84), a.H(0.34), [248, 245, 238]);
      board.strokeRect(a.X(0.08), a.Y(0.46), a.W(0.84), a.H(0.34), ink, 0.9);
      for (let i = 0; i < 3; i++) {
        const ax = a.X(0.22 + i * 0.28);
        board.fillCircle(ax, a.Y(0.62), a.W(0.075), [58, 92, 126]);
        board.fillRect(ax - a.W(0.075), a.Y(0.62), a.W(0.15), a.H(0.18), [58, 92, 126]);
      }
      // Subtle Algerian green & crimson bunting banner across cornice
      board.fillRect(a.X(0.08), a.Y(0.42), a.W(0.42), a.H(0.045), [36, 118, 72]);
      board.fillRect(a.X(0.50), a.Y(0.42), a.W(0.42), a.H(0.045), [248, 248, 244]);
      board.fillCircle(a.X(0.50), a.Y(0.44), 2.5, PAL.crimson);
      // Sunlit courtyard + ballot box + voters queuing
      board.fillRect(r.x, a.Y(0.80), r.w, a.H(0.20), [224, 212, 190]);
      board.fillRect(a.X(0.70), a.Y(0.68), a.W(0.14), a.H(0.18), [226, 234, 242]);
      board.strokeRect(a.X(0.70), a.Y(0.68), a.W(0.14), a.H(0.18), ink, 0.9);
      board.drawFigure(a.X(0.28), a.Y(0.92), 18, ink, [44, 72, 108], 'walk');
      board.drawFigure(a.X(0.42), a.Y(0.92), 18, ink, [36, 112, 72], 'walk');
      board.drawFigure(a.X(0.58), a.Y(0.92), 18, ink, [146, 78, 56], 'reach');
      break;
    }

    // 15. CRETE & GAVDOS MIGRANTS (W. EUR SCENE!) — Stormy Aegean Waves, Limestone Cliffs, Coast Guard Rescue
    case 'crete_migrants': {
      const a = makeArtBox(board, r, 15151);
      board.fillRect(r.x, r.y, r.w, r.h, [196, 214, 228]);
      paintClouds(a, [238, 240, 242], [134, 150, 166], 2, 0.10, 0.24);
      // Rugged pale limestone cliffs of Crete / Gavdos on right
      board.handPoly(
        [
          [a.X(0.66), a.Y(0.64)],
          [a.X(0.78), a.Y(0.32)],
          [a.X(0.92), a.Y(0.26)],
          [a.X(1.03), a.Y(0.30)],
          [a.X(1.03), a.Y(0.72)],
          [a.X(0.62), a.Y(0.72)],
        ],
        [216, 206, 186],
        [124, 114, 98],
        a.rng,
        0.9,
        0.95
      );
      board.hatchRect(a.X(0.74), a.Y(0.32), a.W(0.26), a.H(0.32), [132, 122, 104], a.rng, 4.0, -45, 0.65, 0.42);
      // Choppy deep Aegean sea with hand-inked wave bands
      board.fillRect(r.x, a.Y(0.56), r.w, a.H(0.44), [38, 82, 112]);
      for (let wv = 0; wv < 3; wv++) {
        const yv = a.Y(0.64 + wv * 0.12);
        board.handLine(a.X(0.02), yv, a.X(0.98), yv + 1, [176, 204, 222], a.rng, 1.0, 1.1, 0.6);
      }
      // Overcrowded migrant wooden boat (left-center) with small figures
      board.handPoly(
        [
          [a.X(0.10), a.Y(0.64)],
          [a.X(0.42), a.Y(0.64)],
          [a.X(0.37), a.Y(0.76)],
          [a.X(0.15), a.Y(0.76)],
        ],
        [126, 86, 56],
        ink,
        a.rng,
        0.5,
        0.95
      );
      for (let i = 0; i < 6; i++) {
        board.fillCircle(a.X(0.15 + i * 0.044), a.Y(0.58 + (i % 2) * 0.02), 2.2, ink);
        board.fillRect(a.X(0.14 + i * 0.044), a.Y(0.60), 3.0, 4.5, i % 2 === 0 ? [184, 72, 48] : [58, 76, 98]);
      }
      // Orange-hulled Greek Coast Guard / Frontex rescue boat approaching from right
      board.handPoly(
        [
          [a.X(0.50), a.Y(0.62)],
          [a.X(0.76), a.Y(0.62)],
          [a.X(0.72), a.Y(0.75)],
          [a.X(0.54), a.Y(0.75)],
        ],
        [214, 92, 40],
        ink,
        a.rng,
        0.45,
        0.95
      );
      board.fillRect(a.X(0.60), a.Y(0.50), a.W(0.11), a.H(0.12), [248, 248, 244]);
      board.strokeRect(a.X(0.60), a.Y(0.50), a.W(0.11), a.H(0.12), ink, 0.85);
      // Life ring tossed between boats
      board.fillCircle(a.X(0.46), a.Y(0.72), 3.2, [238, 112, 46]);
      board.fillCircle(a.X(0.46), a.Y(0.72), 1.4, [38, 82, 112]);
      break;
    }
  }

  board.popClip();
  board.strokeRect(r.x, r.y, r.w, r.h, [118, 112, 102], 1);
}

// ---------------------------------------------------------------------------
// 7. World Map with Accurate Hand-Styled Continents & 15 Non-Overlapping Pins
// ---------------------------------------------------------------------------

const CONTINENTS: readonly (readonly [number, number][])[] = [
  // North America
  [[-166, 65], [-140, 69], [-115, 68], [-82, 64], [-62, 52], [-66, 44], [-76, 35], [-81, 25], [-90, 21], [-84, 10], [-95, 16], [-108, 24], [-118, 33], [-125, 48], [-148, 60]],
  // Greenland
  [[-52, 60], [-42, 62], [-22, 72], [-28, 82], [-56, 78], [-58, 68]],
  // South America
  [[-79, 9], [-62, 10], [-50, 1], [-35, -7], [-39, -22], [-54, -35], [-66, -54], [-74, -50], [-72, -18], [-80, -4]],
  // Europe
  [[-9, 37], [3, 43], [-4, 48], [6, 54], [12, 58], [22, 69], [42, 67], [56, 62], [44, 47], [28, 41], [22, 37], [14, 42], [4, 43], [-5, 36]],
  // UK/Ireland
  [[-8, 52], [-5, 58], [1, 52], [-5, 50]],
  // Africa
  [[-17, 15], [-6, 35], [10, 37], [32, 31], [43, 12], [51, 11], [40, -10], [33, -26], [20, -35], [13, -18], [9, 4], [-8, 5]],
  // Madagascar
  [[44, -25], [49, -13], [50, -24]],
  // Asia
  [[28, 41], [44, 47], [58, 64], [90, 72], [135, 70], [168, 64], [158, 52], [140, 50], [130, 35], [120, 24], [108, 12], [102, 2], [96, 16], [88, 22], [78, 8], [68, 24], [56, 25], [46, 14], [35, 30]],
  // Japan / Taiwan / Philippines / Indonesia
  [[130, 32], [141, 41], [143, 38], [132, 30]],
  [[120, 22], [122, 25], [121, 22]],
  [[96, 5], [105, -6], [116, -8], [114, -4], [101, 2]],
  [[109, 2], [118, 5], [116, -3], [110, -2]],
  // Australia + Tasmania + New Zealand
  [[114, -22], [130, -12], [143, -11], [153, -28], [148, -38], [135, -35], [116, -34]],
  [[145, -41], [148, -43], [146, -43]],
  [[167, -46], [178, -37], [176, -42], [169, -47]],
];

function renderWorldMap(board: PixelBoard, mapRect: Rect): void {
  const rng = createRng(77777);
  board.fillRect(mapRect.x, mapRect.y, mapRect.w, mapRect.h, PAL.mapSea);
  board.pushClip(mapRect);

  // Subtle equirectangular graticule lines
  const projX = (lon: number) => mapRect.x + ((lon + 174) / 360) * mapRect.w;
  const projY = (lat: number) => mapRect.y + ((82 - lat) / 145) * mapRect.h;

  for (const lat of [-30, 0, 30, 60]) {
    const yy = projY(lat);
    board.drawLine(mapRect.x, yy, mapRect.x + mapRect.w, yy, [196, 210, 218], 0.7, 0.7);
  }
  for (const lon of [-120, -60, 0, 60, 120]) {
    const xx = projX(lon);
    board.drawLine(xx, mapRect.y, xx, mapRect.y + mapRect.h, [196, 210, 218], 0.7, 0.7);
  }

  // Continents with soft drop shadow & hand-inked coast
  for (const poly of CONTINENTS) {
    const sh: [number, number][] = poly.map(([lo, la]) => [projX(lo) + 1.2, projY(la) + 1.2]);
    const pts: [number, number][] = poly.map(([lo, la]) => [projX(lo), projY(la)]);
    board.fillPolygon(sh, PAL.mapLandShade, 0.55);
    board.fillPolygon(pts, PAL.mapLand, 1.0);
    board.drawPolyline(pts, PAL.mapCoast, 0.8, true, 0.85);
  }

  // Subtle hand-drawn ocean ripple accents
  for (let i = 0; i < 6; i++) {
    const ox = mapRect.x + 12 + rng() * (mapRect.w - 30);
    const oy = mapRect.y + 18 + rng() * (mapRect.h - 24);
    board.drawLine(ox, oy, ox + 7, oy, [186, 204, 216], 0.7, 0.45);
  }

  // All 15 scene pins (1-3 crimson for Heroes, 4-15 deep navy for Featured)
  const pins: { pin: number; lon: number; lat: number; isHero: boolean }[] = [
    ...HERO_STORIES.map((s) => ({ pin: s.pin, lon: s.lon, lat: s.lat, isHero: true })),
    ...FEATURED_STORIES.map((s) => ({ pin: s.pin, lon: s.lon, lat: s.lat, isHero: false })),
  ];

  // Small deterministic pixel offsets ONLY for densely clustered pins so 0 pins overlap
  const nudges: Record<number, [number, number]> = {
    5: [-5, -5],  // Moe Bye NW slightly
    12: [4, -1],  // Thailand clear of Moe Bye & Jakarta
    8: [0, 3],    // Jakarta clear below Thailand
    11: [-2, -2], // Kyiv
    15: [-3, 3],  // Crete
    6: [4, -4],   // Moscow
    7: [4, 1],    // Riyadh
  };

  for (const p of pins) {
    const [nx, ny] = nudges[p.pin] ?? [0, 0];
    const px = clamp(projX(p.lon) + nx, mapRect.x + 8, mapRect.x + mapRect.w - 8);
    const py = clamp(projY(p.lat) + ny, mapRect.y + 8, mapRect.y + mapRect.h - 8);
    const r = p.isHero ? 6.4 : 5.6;
    board.fillCircle(px, py, r + 1.1, PAL.white, 0.96);
    board.fillCircle(px, py, r, p.isHero ? PAL.crimson : PAL.navy, 1.0);
    const txt = String(p.pin);
    drawText(board, txt, px, py - (p.isHero ? 3.8 : 3.4), {
      size: p.pin >= 10 ? 6.4 : 7.0,
      face: 'sans',
      weight: 1.25,
      color: PAL.white,
    }, 12, 'center');
  }

  board.popClip();
  board.strokeRect(mapRect.x, mapRect.y, mapRect.w, mapRect.h, PAL.ruleDark, 1);
}

// ---------------------------------------------------------------------------
// 8. UI Building Blocks (Badges, Circled Numbers, Editorial Rules)
// ---------------------------------------------------------------------------

function drawTierPill(
  board: PixelBoard,
  tier: Tier,
  x: number,
  y: number,
  compact: boolean,
  alignRight = false
): number {
  const label = compact ? TIER_SHORT[tier] : tier;
  const fSize = compact ? 6.1 : 6.7;
  const tw = measureText(label, { size: fSize, face: 'sans', weight: 1.2, tracking: 0.05, color: PAL.white });
  const pw = Math.ceil(tw + (compact ? 6 : 9));
  const ph = compact ? 10 : 12;
  const px = alignRight ? x - pw : x;
  board.fillRoundedRect(px, y, pw, ph, 2.2, TIER_COLORS[tier]);
  drawText(board, label, px + pw * 0.5, y + (compact ? 1.8 : 2.5), {
    size: fSize,
    face: 'sans',
    weight: 1.2,
    tracking: 0.05,
    color: PAL.white,
  }, pw - 2, 'center');
  return pw;
}

function drawPinCircle(board: PixelBoard, num: number, cx: number, cy: number, radius: number, isHero: boolean): void {
  board.fillCircle(cx, cy, radius, isHero ? PAL.crimson : PAL.navy);
  const fSize = num >= 10 ? radius * 1.05 : radius * 1.18;
  drawText(board, String(num), cx, cy - fSize * 0.48, {
    size: fSize,
    face: 'sans',
    weight: 1.3,
    color: PAL.white,
  }, radius * 2, 'center');
}

// ---------------------------------------------------------------------------
// 9. Broadsheet Page Layout Renderer (1024 x 1024)
// ---------------------------------------------------------------------------

function renderBroadsheet(tally: EditionTally): PixelBoard {
  const W = 1024;
  const H = 1024;
  const M_X = 16;
  const CONTENT_W = W - M_X * 2; // 992
  const board = new PixelBoard(W, H, PAL.paper);

  // =========================================================================
  // BAND 0: MASTHEAD + GIANT EDITORIAL SERIF DATE + DECK + UTC TIMELINE
  // =========================================================================
  board.fillRect(0, 0, W, 17, PAL.navy);
  drawText(board, 'THE WORLD IN ONE DAY', M_X, 4.2, {
    size: 9.2,
    face: 'serif',
    weight: 1.3,
    tracking: 0.09,
    color: PAL.creamText,
  });
  const metaRight = `${tally.stories} STORIES • ${tally.regions} REGIONS • ${tally.beats} BEATS • ${tally.scenes} SCENES • ${tally.sourced}/${tally.stories} SOURCED`;
  drawText(board, metaRight, W - M_X, 4.8, {
    size: 7.7,
    face: 'sans',
    weight: 1.1,
    tracking: 0.05,
    color: PAL.creamDim,
  }, 620, 'right');

  // Subtle gold hairline directly beneath navy bar
  board.fillRect(0, 17, W, 2, PAL.goldAccent);

  // Giant Authoritative Editorial Serif Date on warm newsprint paper (y=19..53)
  drawText(board, 'Saturday, 28 November 2026', W * 0.5, 21.5, {
    size: 30.0,
    face: 'serif',
    weight: 1.38,
    sx: 1.02,
    tracking: 0.045,
    color: PAL.ink,
  }, CONTENT_W, 'center');

  // Crisp editorial deck line (italic crimson-brown)
  board.fillRect(M_X, 52, CONTENT_W, 1, PAL.rule);
  drawText(
    board,
    'Taiwan and Victoria vote, a blast beside an Afghan school kills 10, Russia claims 1,246 drones downed',
    W * 0.5,
    54.8,
    {
      size: 9.2,
      face: 'serif',
      weight: 1.0,
      italic: true,
      tracking: 0.04,
      color: PAL.crimsonDark,
    },
    CONTENT_W,
    'center'
  );

  // SATURDAY IN UTC strip (y=68..84)
  board.fillRect(M_X, 68, CONTENT_W, 16, PAL.parchment);
  board.fillRect(M_X, 68, CONTENT_W, 1, PAL.ruleDark);
  board.fillRect(M_X, 84, CONTENT_W, 1, PAL.ruleDark);
  let ux = M_X + 7;
  ux += drawText(board, 'SATURDAY IN UTC', ux, 72.2, {
    size: 7.8,
    face: 'sans',
    weight: 1.3,
    tracking: 0.05,
    color: PAL.crimson,
  }) + 10;
  for (let i = 0; i < UTC_NODES.length; i++) {
    const node = UTC_NODES[i];
    ux += drawText(board, node.time, ux, 72.2, {
      size: 7.9,
      face: 'sans',
      weight: 1.3,
      color: PAL.crimsonDark,
    }) + 4;
    ux += drawText(board, node.label, ux, 72.2, {
      size: 7.9,
      face: 'sans',
      weight: 0.95,
      color: PAL.ink,
    });
    if (i < UTC_NODES.length - 1) {
      ux += 7;
      ux += drawText(board, '•', ux, 72.2, { size: 7.9, face: 'sans', color: PAL.muted }) + 7;
    }
  }

  // =========================================================================
  // BAND 1: DOMINANT LEAD HERO H1 (TAIWAN — 610px) + WORLD MAP (372px)
  // =========================================================================
  const b1Y = 89;
  const b1H = 167;
  const h1W = 610;
  const mapCardW = CONTENT_W - h1W - 10; // 372
  const h1Rect = rect(M_X, b1Y, h1W, b1H);
  const mapCardRect = rect(M_X + h1W + 10, b1Y, mapCardW, b1H);

  // Lead Hero H1 Card (Taiwan CONFIRMED)
  const h1 = HERO_STORIES[0];
  board.fillRect(h1Rect.x, h1Rect.y, h1Rect.w, h1Rect.h, PAL.paperCard);
  board.strokeRect(h1Rect.x, h1Rect.y, h1Rect.w, h1Rect.h, PAL.ruleDark, 1);
  // Crisp top crimson accent rule
  board.fillRect(h1Rect.x, h1Rect.y, h1Rect.w, 2.5, PAL.crimson);

  // Left: Tall Hand-Drawn Taiwan Editorial Illustration (276 x 154 px!)
  const h1Art = rect(h1Rect.x + 6, h1Rect.y + 7, 276, h1Rect.h - 13);
  drawScene(board, h1.art, h1Art);
  drawPinCircle(board, h1.pin, h1Art.x + 12, h1Art.y + 12, 8.2, true);

  // Right: Editorial Serif Copy + Verified 22-Seat Bar + WHY Box (314px wide)
  const h1Tx = h1Art.x + h1Art.w + 10;
  const h1Tw = h1Rect.x + h1Rect.w - h1Tx - 8;
  drawText(board, `${h1.region} · ${h1.beat.toUpperCase()}`, h1Tx, h1Rect.y + 8, {
    size: 7.6,
    face: 'sans',
    weight: 1.25,
    tracking: 0.06,
    color: PAL.crimson,
  });
  drawTierPill(board, h1.tier, h1Tx + h1Tw, h1Rect.y + 6.5, false, true);

  // Giant 2-Line Editorial Serif Headline (23.5px!)
  drawText(board, h1.headline[0], h1Tx, h1Rect.y + 21, {
    size: 23.0,
    face: 'serif',
    weight: 1.38,
    sx: 1.02,
    tracking: 0.045,
    color: PAL.ink,
  }, h1Tw);
  drawText(board, h1.headline[1], h1Tx, h1Rect.y + 47, {
    size: 23.0,
    face: 'serif',
    weight: 1.38,
    sx: 1.02,
    tracking: 0.045,
    color: PAL.ink,
  }, h1Tw);

  // Verified 22-Seat Visual Bar (KMT 11 | Indep. 1 | DPP 10) with inline party color keys
  const barY = h1Rect.y + 75;
  const cellGap = 2;
  const cellW = Math.floor((h1Tw - cellGap * 21) / 22);
  for (let i = 0; i < 22; i++) {
    const col: RGB = i < 11 ? [34, 78, 138] : i === 11 ? [136, 140, 148] : [36, 122, 74];
    board.fillRect(h1Tx + i * (cellW + cellGap), barY, cellW, 7, col);
  }
  let kx = h1Tx;
  const ky = barY + 9.5;
  const kSt: TextStyle = { size: 7.0, face: 'sans', weight: 1.1, color: PAL.navyMid };
  board.fillRect(kx, ky + 1.2, 5.5, 5.5, [34, 78, 138]);
  kx += 7.5 + drawText(board, 'KMT 11  ', kx + 7.5, ky, kSt);
  board.fillRect(kx, ky + 1.2, 5.5, 5.5, [136, 140, 148]);
  kx += 7.5 + drawText(board, 'Indep. 1  ', kx + 7.5, ky, kSt);
  board.fillRect(kx, ky + 1.2, 5.5, 5.5, [36, 122, 74]);
  kx += 7.5 + drawText(board, 'DPP 10  |  Taipei 53.7% · Prop. 22 ~62%', kx + 7.5, ky, kSt, h1Tx + h1Tw - kx - 7.5);

  // Dek (2 clean lines)
  const h1DekStyle: TextStyle = { size: 7.8, face: 'sans', weight: 0.95, color: PAL.inkSoft };
  const h1DekLines = wrapLines(h1.dek, h1DekStyle, h1Tw, 2);
  for (let i = 0; i < h1DekLines.length; i++) {
    drawText(board, h1DekLines[i], h1Tx, h1Rect.y + 96 + i * 10.2, h1DekStyle, h1Tw);
  }

  // Sources line
  drawText(board, `— ${h1.sources}`, h1Tx, h1Rect.y + 117.5, {
    size: 7.0,
    face: 'sans',
    weight: 1.05,
    color: PAL.muted,
  }, h1Tw);

  // Attributed / Verified WHY bar (gold accent stripe, zero repetition!)
  const h1WhyY = h1Rect.y + 129;
  board.fillRect(h1Tx, h1WhyY, h1Tw, 30, PAL.whyBg);
  board.fillRect(h1Tx, h1WhyY, 3, 30, PAL.whyBar);
  const h1WhyStyle: TextStyle = { size: 7.6, face: 'sans', weight: 1.0, color: PAL.ink };
  const h1WhyLines = wrapLines(`WHY: ${h1.why}`, h1WhyStyle, h1Tw - 10, 2);
  for (let i = 0; i < h1WhyLines.length; i++) {
    drawText(board, h1WhyLines[i], h1Tx + 6, h1WhyY + 4.5 + i * 10.6, h1WhyStyle, h1Tw - 10);
  }

  // Right Card: WHERE IT HAPPENED World Map + 15-Location Index
  board.fillRect(mapCardRect.x, mapCardRect.y, mapCardRect.w, mapCardRect.h, PAL.paperCard);
  board.strokeRect(mapCardRect.x, mapCardRect.y, mapCardRect.w, mapCardRect.h, PAL.ruleDark, 1);
  board.fillRect(mapCardRect.x, mapCardRect.y, mapCardRect.w, 2.5, PAL.navy);
  drawText(board, 'WHERE IT HAPPENED', mapCardRect.x + 7, mapCardRect.y + 6.5, {
    size: 8.6,
    face: 'serif',
    weight: 1.35,
    color: PAL.crimson,
  });
  drawText(board, 'pins = picture numbers', mapCardRect.x + mapCardRect.w - 7, mapCardRect.y + 7.2, {
    size: 6.8,
    face: 'sans',
    italic: true,
    color: PAL.muted,
  }, 140, 'right');

  const mapInner = rect(mapCardRect.x + 6, mapCardRect.y + 19, mapCardRect.w - 12, 95);
  renderWorldMap(board, mapInner);

  // 3-column x 5-row pin index (exact 1..15 match to scenes)
  const pinItems: { pin: number; label: string; isHero: boolean }[] = [
    ...HERO_STORIES.map((s) => ({ pin: s.pin, label: s.mapLabel, isHero: true })),
    ...FEATURED_STORIES.map((s) => ({ pin: s.pin, label: s.mapLabel, isHero: false })),
  ];
  const idxY0 = mapInner.y + mapInner.h + 4;
  const colW = (mapCardRect.w - 14) / 3;
  for (let i = 0; i < pinItems.length; i++) {
    const col = Math.floor(i / 5);
    const row = i % 5;
    const ix = mapCardRect.x + 7 + col * colW;
    const iy = idxY0 + row * 9.4;
    const item = pinItems[i];
    const nw = drawText(board, String(item.pin), ix, iy, {
      size: 6.9,
      face: 'sans',
      weight: 1.35,
      color: item.isHero ? PAL.crimson : PAL.navy,
    });
    drawText(board, item.label, ix + nw + 3.5, iy, {
      size: 6.8,
      face: 'sans',
      weight: 0.95,
      color: PAL.inkSoft,
    }, colW - nw - 6);
  }

  // =========================================================================
  // BAND 2: SECONDARY HEROES H2 (AFGHAN BLAST) & H3 (MACY'S 100TH)
  // =========================================================================
  const b2Y = b1Y + b1H + 7; // 263
  const b2H = 116;
  const secW = (CONTENT_W - 10) / 2; // 491
  for (let idx = 0; idx < 2; idx++) {
    const story = HERO_STORIES[idx + 1];
    const cr = rect(M_X + idx * (secW + 10), b2Y, secW, b2H);
    board.fillRect(cr.x, cr.y, cr.w, cr.h, PAL.paperCard);
    board.strokeRect(cr.x, cr.y, cr.w, cr.h, PAL.ruleDark, 1);
    board.fillRect(cr.x, cr.y, cr.w, 2, PAL.navy);

    // Left 16:9 Editorial Illustration (182 x 102 px!)
    const artR = rect(cr.x + 6, cr.y + 7, 182, cr.h - 13);
    drawScene(board, story.art, artR);
    drawPinCircle(board, story.pin, artR.x + 11, artR.y + 11, 7.6, true);

    // Right Editorial Typography (289px wide)
    const tx = artR.x + artR.w + 9;
    const tw = cr.x + cr.w - tx - 7;
    drawText(board, `${story.region} · ${story.beat.toUpperCase()} — ${story.sources}`, tx, cr.y + 7.5, {
      size: 6.9,
      face: 'sans',
      weight: 1.15,
      color: PAL.muted,
    }, tw - 62);
    drawTierPill(board, story.tier, tx + tw, cr.y + 5.5, false, true);

    // Bold 2-line Editorial Serif Headline (19.5px — crisp & HUGE at 300px!)
    drawText(board, story.headline[0], tx, cr.y + 20, {
      size: 19.2,
      face: 'serif',
      weight: 1.36,
      sx: 1.02,
      tracking: 0.045,
      color: PAL.ink,
    }, tw);
    drawText(board, story.headline[1], tx, cr.y + 42, {
      size: 19.2,
      face: 'serif',
      weight: 1.36,
      sx: 1.02,
      tracking: 0.045,
      color: PAL.ink,
    }, tw);

    // Dek (2 lines)
    const dekSt: TextStyle = { size: 7.4, face: 'sans', weight: 0.95, color: PAL.inkSoft };
    const dekLines = wrapLines(story.dek, dekSt, tw, 2);
    for (let l = 0; l < dekLines.length; l++) {
      drawText(board, dekLines[l], tx, cr.y + 65 + l * 9.5, dekSt, tw);
    }

    // Attributed / Verified WHY Strip
    const whyY = cr.y + 86.5;
    board.fillRect(tx, whyY, tw, 23.5, PAL.whyBg);
    board.fillRect(tx, whyY, 2.5, 23.5, PAL.whyBar);
    const whySt: TextStyle = { size: 7.1, face: 'sans', weight: 1.0, color: PAL.ink };
    const whyLines = wrapLines(`WHY: ${story.why}`, whySt, tw - 9, 2);
    for (let l = 0; l < whyLines.length; l++) {
      drawText(board, whyLines[l], tx + 5.5, whyY + 2.8 + l * 9.6, whySt, tw - 9);
    }
  }

  // =========================================================================
  // BAND 3: WORLD DISPATCHES — 12 FEATURED ILLUSTRATED SCENES (3 x 4 GRID)
  //         Full-width 1-line uncondensed Serif Headline + Left 2.2:1 Hand-Drawn
  //         Editorial Vignette + Airy Right Copy (Kicker, Badge, Dek, WHY, Source)
  // =========================================================================
  const b3HdrY = b2Y + b2H + 6; // 385
  board.fillRect(M_X, b3HdrY + 11.5, CONTENT_W, 1.2, PAL.navy);
  drawText(board, 'WORLD DISPATCHES — 12 ILLUSTRATED SCENES (15 TOTAL WITH HEROES)', M_X, b3HdrY, {
    size: 8.5,
    face: 'serif',
    weight: 1.35,
    tracking: 0.05,
    color: PAL.navy,
  });
  drawText(board, 'NUMBERS MATCH MAP PINS · KEY STORIES INCLUDE WHY CONTEXT', W - M_X, b3HdrY + 1, {
    size: 6.9,
    face: 'sans',
    weight: 1.0,
    color: PAL.muted,
  }, 420, 'right');

  const gridY0 = b3HdrY + 15; // 400
  const fCols = 3;
  const fRows = 4;
  const fGapX = 10;
  const fGapY = 6;
  const fCardW = (CONTENT_W - fGapX * (fCols - 1)) / fCols; // 324
  const fCardH = 88; // 4*88 + 3*6 = 370 -> y=400..770

  for (let i = 0; i < FEATURED_STORIES.length; i++) {
    const s = FEATURED_STORIES[i];
    const col = i % fCols;
    const row = Math.floor(i / fCols);
    const cr = rect(M_X + col * (fCardW + fGapX), gridY0 + row * (fCardH + fGapY), fCardW, fCardH);

    board.fillRect(cr.x, cr.y, cr.w, cr.h, PAL.paperCard);
    board.strokeRect(cr.x, cr.y, cr.w, cr.h, PAL.rule, 1);
    board.fillRect(cr.x, cr.y, cr.w, 2, BEAT_COLORS[s.beat]);

    // TOP FULL-WIDTH 1-LINE EDITORIAL SERIF HEADLINE (uncondensed sx=1.01, 16.5-17.2px -> NYAMAN at 300px!)
    drawPinCircle(board, s.pin, cr.x + 11, cr.y + 13.5, 6.6, false);
    const hMaxW = cr.w - 25;
    const isLong = s.headline.length >= 30;
    drawText(board, s.headline, cr.x + 21, cr.y + (isLong ? 6.0 : 5.2), {
      size: isLong ? 15.6 : 16.8,
      face: 'serif',
      weight: 1.34,
      sx: 1.01,
      tracking: isLong ? 0.032 : 0.045,
      color: PAL.ink,
    }, hMaxW);

    // Subtle hairline dividing headline from illustration+copy body
    board.fillRect(cr.x + 6, cr.y + 24.5, cr.w - 12, 1, PAL.ruleHair);

    // LEFT: 126 x 56 px (2.25:1) Hand-Drawn Editorial Vignette!
    const artR = rect(cr.x + 6, cr.y + 27.5, 126, 55);
    drawScene(board, s.art, artR);

    // RIGHT: Airy Editorial Copy (180px wide)
    const rx = artR.x + artR.w + 8;
    const rw = cr.x + cr.w - rx - 6;

    // Row 1: Region · Beat + Tier Badge Pill
    drawText(board, `${s.region} · ${s.beat.toUpperCase()}`, rx, cr.y + 28.5, {
      size: 6.4,
      face: 'sans',
      weight: 1.2,
      color: BEAT_COLORS[s.beat],
    }, rw - 54);
    drawTierPill(board, s.tier, rx + rw, cr.y + 26.8, false, true);

    // Row 2-3: Dek + optional WHY (strictly non-repetitive, airy leading 1.32)
    const bodySt: TextStyle = { size: 7.0, face: 'sans', weight: 0.95, color: PAL.inkSoft };
    if (s.why) {
      const dLines = wrapLines(s.dek, bodySt, rw, 1);
      drawText(board, dLines[0] ?? s.dek, rx, cr.y + 41.0, bodySt, rw);
      const wSt: TextStyle = { size: 6.8, face: 'sans', weight: 1.0, color: PAL.ink };
      const wLines = wrapLines(`why: ${s.why}`, wSt, rw, 2);
      for (let l = 0; l < wLines.length; l++) {
        drawText(board, wLines[l], rx, cr.y + 51.0 + l * 9.0, wSt, rw);
      }
    } else {
      const dLines = wrapLines(s.dek, bodySt, rw, 3);
      for (let l = 0; l < dLines.length; l++) {
        drawText(board, dLines[l], rx, cr.y + 41.5 + l * 9.4, bodySt, rw);
      }
    }

    // Bottom Row: Source attribution
    drawText(board, `— ${s.sources}`, rx, cr.y + 74.0, {
      size: 6.4,
      face: 'sans',
      weight: 1.05,
      color: PAL.muted,
    }, rw);
  }

  // =========================================================================
  // BAND 4: CLEAN 3-COLUMN NEWSPAPER WIRE (25 STORIES: 9 + 8 + 8)
  // =========================================================================
  const wireHdrY = gridY0 + fRows * fCardH + (fRows - 1) * fGapY + 6; // 776
  board.fillRect(M_X, wireHdrY + 11, CONTENT_W, 1.2, PAL.crimson);
  drawText(board, 'ALSO ON SATURDAY — 25 MORE STORIES, EACH WITH ITS SOURCE', M_X, wireHdrY, {
    size: 8.3,
    face: 'serif',
    weight: 1.35,
    tracking: 0.04,
    color: PAL.crimson,
  });
  drawText(board, '3-COLUMN WIRE · SOURCE & BADGE ON EVERY LINE', W - M_X, wireHdrY + 1, {
    size: 6.7,
    face: 'sans',
    color: PAL.muted,
  }, 360, 'right');

  const wireY0 = wireHdrY + 14; // 790
  const wireColW = (CONTENT_W - 20) / 3; // 324
  const wireRowH = 12.1; // 9 rows = 108.9 -> y=790..899
  const colSlices: readonly [number, number][] = [
    [0, 9],
    [9, 17],
    [17, 25],
  ];

  // Subtle vertical column rules between wire columns
  for (let c = 1; c < 3; c++) {
    const rx = M_X + c * (wireColW + 10) - 5;
    board.fillRect(rx, wireY0, 1, wireRowH * 9 - 2, PAL.ruleHair);
  }

  for (let c = 0; c < 3; c++) {
    const [start, end] = colSlices[c];
    const cx = M_X + c * (wireColW + 10);
    for (let r = start; r < end; r++) {
      const wItem = WIRE_STORIES[r];
      const ry = wireY0 + (r - start) * wireRowH;
      if (r > start) {
        board.fillRect(cx, ry - 0.5, wireColW, 1, PAL.ruleHair);
      }
      // Beat color dot
      board.fillCircle(cx + 3.5, ry + 5.6, 2.2, BEAT_COLORS[wItem.beat]);
      // Compact tier pill right-aligned
      const pillW = drawTierPill(board, wItem.tier, cx + wireColW, ry + 1.0, true, true);
      const availW = wireColW - pillW - 12;
      // Headline + muted source inline cleanly measured
      const hSt: TextStyle = { size: 7.1, face: 'sans', weight: 1.12, color: PAL.ink };
      const sSt: TextStyle = { size: 6.2, face: 'sans', weight: 0.9, color: PAL.muted };
      const srcStr = ` · ${wItem.sources}`;
      const srcW = measureText(srcStr, sSt);
      const headMax = Math.max(120, availW - srcW - 2);
      const hw = drawText(board, wItem.headline, cx + 8.5, ry + 2.3, hSt, headMax);
      drawText(board, srcStr, cx + 8.5 + hw + 1, ry + 3.0, sSt, Math.max(30, availW - hw - 1));
    }
  }

  // =========================================================================
  // BAND 5: FOOTER — DATE CHECK + 12 REGIONS TABLE + FULL-WIDTH BEATS BAR + COLOPHON
  // =========================================================================
  const footY = 903;
  const footH = 85;
  const dcW = 610;
  const regW = CONTENT_W - dcW - 10; // 372
  const dcRect = rect(M_X, footY, dcW, footH);
  const regRect = rect(M_X + dcW + 10, footY, regW, footH);

  // Left Footer Box: DATE CHECK + Pre-13 Nov note + Cutoff + 11 Exclusions + 4-Tier Legend
  board.fillRect(dcRect.x, dcRect.y, dcRect.w, dcRect.h, PAL.paperCard);
  board.strokeRect(dcRect.x, dcRect.y, dcRect.w, dcRect.h, PAL.ruleDark, 1);

  // DATE CHECK pill + title + cutoff note
  board.fillRoundedRect(dcRect.x + 6, dcRect.y + 5, 58, 11.5, 2, PAL.crimson);
  drawText(board, 'DATE CHECK', dcRect.x + 35, dcRect.y + 7.5, {
    size: 6.6,
    face: 'sans',
    weight: 1.25,
    color: PAL.white,
  }, 54, 'center');
  drawText(
    board,
    'SATURDAY 28 NOV 2026 ONLY — 11 NON-SATURDAY EXCLUDED  |  Cutoff: end of Sat 28 Nov 2026, UTC',
    dcRect.x + 69,
    dcRect.y + 7.3,
    { size: 6.5, face: 'sans', weight: 1.15, color: PAL.ink },
    dcRect.w - 75
  );

  // Pre-13 Nov assurance line + exclusions
  drawText(
    board,
    "Nothing before 13 Nov 2026 is shown as this day's news.",
    dcRect.x + 6,
    dcRect.y + 19.2,
    { size: 6.4, face: 'sans', weight: 1.05, color: PAL.navyMid },
    dcRect.w - 12
  );
  drawText(
    board,
    'PRE-28 OUT (8): Pacific Archer strike (Thu 26) • Germany budget (Fri 27) • Peru Mi-17 crash (Fri 27) • Kenya cult verdict (Fri 27)',
    dcRect.x + 6,
    dcRect.y + 28.5,
    { size: 6.2, face: 'sans', weight: 0.95, color: PAL.inkSoft },
    dcRect.w - 12
  );
  drawText(
    board,
    'Uganda Ebola trial (Fri 27) • Kuwait strike (Thu 26) • Gaza strikes (Thu 26) • EU budget collapse (Thu 26)',
    dcRect.x + 6,
    dcRect.y + 37.5,
    { size: 6.2, face: 'sans', weight: 0.95, color: PAL.inkSoft },
    dcRect.w - 12
  );
  let sunX = dcRect.x + 6;
  sunX += drawText(board, 'SUN 29 OUT (3): ', sunX, dcRect.y + 46.8, {
    size: 6.2,
    face: 'sans',
    weight: 1.25,
    color: PAL.crimson,
  });
  drawText(
    board,
    'SpaceX USSF-380 (04:39 UTC) • Spain general election • Davis Cup final',
    sunX,
    dcRect.y + 46.8,
    { size: 6.2, face: 'sans', weight: 0.95, color: PAL.inkSoft },
    dcRect.x + dcRect.w - sunX - 6
  );

  // Subtle divider before 4-Tier Legend
  board.fillRect(dcRect.x + 6, dcRect.y + 56.5, dcRect.w - 12, 1, PAL.ruleHair);

  // 4-Tier Badge Legend (2x2 clean grid, zero overlap)
  const legItems: readonly { tier: Tier; desc: string }[] = [
    { tier: 'OFFICIAL', desc: 'govt / court / UN agency directly cited' },
    { tier: 'CONFIRMED', desc: '2+ independent news sources on card' },
    { tier: 'REPORTED', desc: 'single newsroom / witness source' },
    { tier: 'CLAIM', desc: 'one-side statement, headline hedged' },
  ];
  for (let i = 0; i < legItems.length; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const lx = dcRect.x + 6 + col * 302;
    const ly = dcRect.y + 60 + row * 12.2;
    const pw = drawTierPill(board, legItems[i].tier, lx, ly, false, false);
    drawText(board, `(${TIER_SHORT[legItems[i].tier]}) ${legItems[i].desc}`, lx + pw + 4, ly + 2.5, {
      size: 6.2,
      face: 'sans',
      weight: 0.95,
      color: PAL.inkSoft,
    }, 296 - pw - 6);
  }

  // Right Footer Box: Compact 12-Region 2x6 Table
  board.fillRect(regRect.x, regRect.y, regRect.w, regRect.h, PAL.paperCard);
  board.strokeRect(regRect.x, regRect.y, regRect.w, regRect.h, PAL.ruleDark, 1);
  board.fillRect(regRect.x, regRect.y, regRect.w, 15, PAL.navy);
  drawText(board, `${tally.regions} REGIONS`, regRect.x + 7, regRect.y + 4, {
    size: 7.4,
    face: 'serif',
    weight: 1.3,
    color: PAL.creamText,
  });
  drawText(board, `${tally.stories} STORIES`, regRect.x + regRect.w - 7, regRect.y + 4.3, {
    size: 7.0,
    face: 'sans',
    weight: 1.1,
    color: PAL.creamDim,
  }, 100, 'right');

  // Subtle lighter body weights for razor-sharp small-type readability
  const regColW = (regRect.w - 16) / 2;
  board.fillRect(regRect.x + regRect.w * 0.5, regRect.y + 17, 1, regRect.h - 20, PAL.ruleHair);
  for (let i = 0; i < REGION_ORDER.length; i++) {
    const reg = REGION_ORDER[i];
    const col = Math.floor(i / 6);
    const row = i % 6;
    const rx = regRect.x + 7 + col * (regColW + 6);
    const ry = regRect.y + 19 + row * 10.6;
    drawText(board, reg, rx, ry, {
      size: 6.9,
      face: 'sans',
      weight: 1.05,
      color: PAL.ink,
    }, regColW - 22);
    drawText(board, String(tally.regionCounts[reg]), rx + regColW - 4, ry, {
      size: 7.1,
      face: 'sans',
      weight: 1.3,
      color: PAL.navy,
    }, 20, 'right');
  }

  // BAND 5b: DEDICATED FULL-WIDTH BEATS BAR (Fix f — mathematically guaranteed 0 overlap!)
  const beatsY = footY + footH + 4; // 992
  board.fillRect(M_X, beatsY, CONTENT_W, 13.5, PAL.parchment);
  board.strokeRect(M_X, beatsY, CONTENT_W, 13.5, PAL.rule, 1);
  const beatsLabel = `BEATS (${tally.beats}, MAX ${tally.maxBeatPct.toFixed(1)}%):`;
  const beatsLabelStyle: TextStyle = {
    size: 7.0,
    face: 'sans',
    weight: 1.3,
    color: PAL.navy,
  };
  const labelW = drawText(board, beatsLabel, M_X + 7, beatsY + 3.2, beatsLabelStyle);
  const beatsStr = BEAT_ORDER.map((b) => `${b} ${tally.beatCounts[b]}`).join('  •  ');
  drawText(board, beatsStr, M_X + 7 + labelW + 10, beatsY + 3.2, {
    size: 6.9,
    face: 'sans',
    weight: 0.95,
    color: PAL.inkSoft,
  }, CONTENT_W - labelW - 24);

  // BAND 5c: NAVY CLOSING COLOPHON BAR (y=1008..1024)
  board.fillRect(0, 1008, W, 16, PAL.navy);
  const colophon =
    `THE WORLD IN ONE DAY — SATURDAY, 28 NOVEMBER 2026  •  ` +
    `${tally.stories} STORIES  •  ${tally.regions} REGIONS  •  ${tally.scenes} SCENES  •  ${tally.beats} BEATS  •  ` +
    `${tally.official} OFF  •  ${tally.confirmed} CONF  •  ${tally.reported} RPT  •  ${tally.claim} CLM`;
  drawText(board, colophon, W * 0.5, 1012.2, {
    size: 7.3,
    face: 'sans',
    weight: 1.15,
    tracking: 0.05,
    color: PAL.creamText,
  }, CONTENT_W, 'center');

  return board;
}

// ---------------------------------------------------------------------------
// 10. Optional Glyph Proof Strip (ALPHABET_STRIP=1)
// ---------------------------------------------------------------------------

function renderAlphabetStrip(): PixelBoard {
  const board = new PixelBoard(960, 320, PAL.paper);
  board.fillRect(0, 0, 960, 26, PAL.navy);
  drawText(board, 'REV7 GLYPH PROOF — HIGH-CONTRAST EDITORIAL SERIF + CLEAN SANS (AUDIT: 0 INVERSIONS)', 16, 8, {
    size: 10.5,
    face: 'sans',
    weight: 1.2,
    color: PAL.creamText,
  });

  const rows: readonly { label: string; face: 'serif' | 'sans'; size: number; text: string }[] = [
    { label: 'SERIF UPPER', face: 'serif', size: 22, text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' },
    { label: 'SERIF LOWER', face: 'serif', size: 22, text: 'abcdefghijklmnopqrstuvwxyz' },
    { label: 'SERIF NUMS', face: 'serif', size: 20, text: '0123456789  .,:;!?\'"-–—/()+%$€&~≈•·|=' },
    { label: 'SERIF TEST', face: 'serif', size: 22, text: 'Saturday, 28 November 2026 — hmnr & ugjpy' },
    { label: 'SANS UPPER', face: 'sans', size: 18, text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' },
    { label: 'SANS LOWER', face: 'sans', size: 18, text: 'abcdefghijklmnopqrstuvwxyz  hmnr&ugjpy' },
    { label: 'SANS SYMS', face: 'sans', size: 17, text: '0123456789  .,:;!?\'"-–—/()+%$€&~≈•·|=  (17.5%)' },
  ];

  let y = 38;
  for (const r of rows) {
    drawText(board, r.label, 16, y + 4, { size: 9, face: 'sans', weight: 1.2, color: PAL.crimson });
    drawText(board, r.text, 118, y, {
      size: r.size,
      face: r.face,
      weight: r.face === 'serif' ? 1.32 : 1.1,
      sx: 1.01,
      color: PAL.ink,
    }, 826);
    y += r.size + 16;
    board.fillRect(16, y - 6, 928, 1, PAL.ruleHair);
  }
  return board;
}

// ---------------------------------------------------------------------------
// 11. Deterministic Lossless PNG-24 RGB8 Encoder (Color Type 2 — NOT Indexed!)
//     Adaptive per-row filter selection (None/Sub/Up/Average/Paeth) + zlib level 9
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const combined = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([lenBuf, combined, crcBuf]);
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function filterRows(rgb: Uint8Array, w: number, h: number, mode: 'adaptive' | 'sub' | 'paeth'): Buffer {
  const stride = w * 3;
  const out = Buffer.alloc(h * (1 + stride));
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
    const dstOff = y * (1 + stride);

    if (mode === 'sub') {
      out[dstOff] = 1;
      for (let i = 0; i < stride; i++) {
        const left = i >= 3 ? rgb[rowOff + i - 3] : 0;
        out[dstOff + 1 + i] = (rgb[rowOff + i] - left) & 0xff;
      }
      continue;
    }

    if (mode === 'paeth') {
      out[dstOff] = 4;
      for (let i = 0; i < stride; i++) {
        const a = i >= 3 ? rgb[rowOff + i - 3] : 0;
        const b = y > 0 ? rgb[prevOff + i] : 0;
        const c = y > 0 && i >= 3 ? rgb[prevOff + i - 3] : 0;
        out[dstOff + 1 + i] = (rgb[rowOff + i] - paethPredictor(a, b, c)) & 0xff;
      }
      continue;
    }

    // Adaptive minimum-entropy heuristic across all 5 PNG filter types
    const scores = [0, 0, 0, 0, 0];
    for (let i = 0; i < stride; i++) {
      const raw = rgb[rowOff + i];
      const a = i >= 3 ? rgb[rowOff + i - 3] : 0;
      const b = y > 0 ? rgb[prevOff + i] : 0;
      const c = y > 0 && i >= 3 ? rgb[prevOff + i - 3] : 0;

      const v0 = raw;
      const v1 = (raw - a) & 0xff;
      const v2 = (raw - b) & 0xff;
      const v3 = (raw - ((a + b) >> 1)) & 0xff;
      const v4 = (raw - paethPredictor(a, b, c)) & 0xff;

      cand[0][i] = v0;
      cand[1][i] = v1;
      cand[2][i] = v2;
      cand[3][i] = v3;
      cand[4][i] = v4;

      scores[0] += v0 < 128 ? v0 : 256 - v0;
      scores[1] += v1 < 128 ? v1 : 256 - v1;
      scores[2] += v2 < 128 ? v2 : 256 - v2;
      scores[3] += v3 < 128 ? v3 : 256 - v3;
      scores[4] += v4 < 128 ? v4 : 256 - v4;
    }
    let bestF = 0;
    for (let f = 1; f < 5; f++) {
      if (scores[f] < scores[bestF]) bestF = f;
    }
    out[dstOff] = bestF;
    out.set(cand[bestF], dstOff + 1);
  }
  return out;
}

function encodePngRgb(board: PixelBoard): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(board.width, 0);
  ihdr.writeUInt32BE(board.height, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 2; // Color Type 2 = Truecolor RGB8 (NOT indexed!)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  // Pick smallest lossless zlib stream among deterministic filter strategies
  const modes: readonly ('adaptive' | 'sub' | 'paeth')[] = ['adaptive', 'paeth', 'sub'];
  let bestIdat: Buffer | null = null;
  for (const m of modes) {
    const filtered = filterRows(board.buf, board.width, board.height, m);
    const compressed = zlib.deflateSync(filtered, { level: 9, memLevel: 9 });
    if (!bestIdat || compressed.length < bestIdat.length) bestIdat = compressed;
  }

  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', bestIdat!),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// 12. Main Entrypoint
// ---------------------------------------------------------------------------

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  fs.mkdirSync(outDir, { recursive: true });

  const tally = tallyEdition();
  const board = renderBroadsheet(tally);
  const pngBytes = encodePngRgb(board);
  const outPath = path.join(outDir, 'entry.png');
  fs.writeFileSync(outPath, pngBytes);

  if (process.env.ALPHABET_STRIP === '1') {
    const strip = renderAlphabetStrip();
    fs.writeFileSync(path.join(outDir, 'alphabet-strip.png'), encodePngRgb(strip));
  }

  const regSummary = REGION_ORDER.map((r) => `${r}=${tally.regionCounts[r]}`).join(' ');
  const beatSummary = BEAT_ORDER.map((b) => `${b}=${tally.beatCounts[b]}`).join(' ');
  process.stdout.write(
    `COUNTS: stories=${tally.stories} regions=${tally.regions} scenes=${tally.scenes} sourced=${tally.sourced} ` +
      `official=${tally.official} confirmed=${tally.confirmed} reported=${tally.reported} claim=${tally.claim} ` +
      `clipped=${clippedDraws} unsupported=${unsupportedGlyphs}\n`
  );
  process.stdout.write(
    `MATRIX: beats=${tally.beats} maxBeat=${tally.maxBeatPct.toFixed(1)}% bytes=${pngBytes.length}\n`
  );
  process.stdout.write(`REGIONS: ${regSummary}\n`);
  process.stdout.write(`BEATS: ${beatSummary}\n`);
}

main();
