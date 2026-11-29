import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

// ============================================================================
// THE WORLD IN ONE DAY — Saturday, 28 November 2026 (REV6 Broadsheet Edition)
// Standalone Node 22+ stdlib-only deterministic renderer (1024x1024 RGB8 PNG)
// ============================================================================

const W = 1024;
const H = 1024;
const MARGIN = 16;
const CONTENT_W = W - MARGIN * 2; // 992

type RGB = readonly [number, number, number];
type Tier = "OFFICIAL" | "CONFIRMED" | "REPORTED" | "CLAIM";
type Region =
  | "N. AMER"
  | "W. EUR"
  | "E. EUR"
  | "M. EAST"
  | "E. ASIA"
  | "SE ASIA"
  | "S. ASIA"
  | "S.S. AFR"
  | "N. AFR"
  | "LATAM"
  | "OCEANIA"
  | "GLOBAL";
type Beat =
  | "Politics"
  | "Culture"
  | "Disaster"
  | "Tech"
  | "Conflict"
  | "Diplomacy"
  | "Economy"
  | "Trade"
  | "Climate"
  | "Health";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface HeroStory {
  id: string;
  pin: number;
  pinLabel: string;
  lon: number;
  lat: number;
  region: Region;
  beat: Beat;
  tier: Tier;
  source: string;
  headline: string;
  dek: string;
  why: string;
  accent: RGB;
  artKey: string;
}

interface FeaturedStory {
  id: string;
  pin: number;
  pinLabel: string;
  lon: number;
  lat: number;
  region: Region;
  beat: Beat;
  tier: Tier;
  source: string;
  headline: string;
  subline: string;
  artKey: string;
}

interface WireStory {
  id: string;
  region: Region;
  beat: Beat;
  tier: Tier;
  source: string;
  headline: string;
  detail?: string;
}

// ============================================================================
// CURATED FLAT EDITORIAL PALETTE (Strictly flat colors -> compact PNG-24)
// ============================================================================
const C = {
  paper: [247, 243, 234] as RGB,
  paperAlt: [239, 234, 222] as RGB,
  white: [255, 255, 255] as RGB,
  whyBg: [248, 240, 222] as RGB,
  ink: [19, 25, 36] as RGB,
  inkMid: [45, 55, 72] as RGB,
  muted: [92, 102, 118] as RGB,
  rule: [208, 199, 181] as RGB,
  ruleLight: [228, 222, 208] as RGB,
  navy: [18, 34, 56] as RGB,
  navyMid: [33, 58, 92] as RGB,
  gold: [218, 168, 56] as RGB,
  goldDark: [148, 94, 16] as RGB,
  goldPale: [244, 222, 164] as RGB,
  crimson: [168, 36, 36] as RGB,
  crimsonBright: [214, 62, 54] as RGB,
  amber: [188, 96, 20] as RGB,
  orange: [226, 126, 36] as RGB,
  emerald: [24, 114, 72] as RGB,
  emeraldBright: [46, 162, 104] as RGB,
  cobalt: [26, 82, 142] as RGB,
  sky: [110, 168, 212] as RGB,
  skyPale: [212, 230, 242] as RGB,
  ocean: [214, 230, 240] as RGB,
  oceanDeep: [32, 74, 112] as RGB,
  land: [214, 200, 170] as RGB,
  landBorder: [176, 162, 134] as RGB,
  teal: [24, 122, 124] as RGB,
  sand: [222, 186, 126] as RGB,
  slate: [72, 86, 106] as RGB,
  charcoal: [34, 42, 54] as RGB,
  smoke: [118, 126, 138] as RGB,
};

const TIER_COLORS: Record<Tier, RGB> = {
  OFFICIAL: C.cobalt,
  CONFIRMED: C.emerald,
  REPORTED: C.amber,
  CLAIM: C.crimson,
};

const TIER_SHORT: Record<Tier, string> = {
  OFFICIAL: "OFF",
  CONFIRMED: "CONF",
  REPORTED: "RPT",
  CLAIM: "CLM",
};

const BEAT_COLORS: Record<Beat, RGB> = {
  Politics: C.cobalt,
  Culture: C.goldDark,
  Disaster: C.crimson,
  Tech: C.teal,
  Conflict: C.crimsonBright,
  Diplomacy: C.navyMid,
  Economy: C.amber,
  Trade: C.emerald,
  Climate: C.emeraldBright,
  Health: C.orange,
};

const REGION_ORDER: Region[] = [
  "N. AMER",
  "W. EUR",
  "E. EUR",
  "M. EAST",
  "E. ASIA",
  "SE ASIA",
  "S. ASIA",
  "S.S. AFR",
  "N. AFR",
  "LATAM",
  "OCEANIA",
  "GLOBAL",
];

const BEAT_ORDER: Beat[] = [
  "Politics",
  "Culture",
  "Disaster",
  "Tech",
  "Conflict",
  "Diplomacy",
  "Economy",
  "Trade",
  "Climate",
  "Health",
];

// ============================================================================
// VERIFIED REV6 EDITION DECK — 40 PURE-SATURDAY 28 NOV 2026 STORIES
// ============================================================================

const HERO_DECK: HeroStory[] = [
  {
    id: "H1",
    pin: 1,
    pinLabel: "Moscow",
    lon: 40.5,
    lat: 57.5,
    region: "E. EUR",
    beat: "Conflict",
    tier: "CLAIM",
    source: "CBS News",
    headline: "RUSSIA CLAIMS 1,246 DRONES DOWNED",
    dek: "123 near Moscow; Moscow calls it a record. Overnight barrage; strikes also hit Ukraine.",
    why: "Moscow calls the 1,246 figure a record; Kyiv has not confirmed the count.",
    accent: C.crimson,
    artKey: "h1_drones",
  },
  {
    id: "H2",
    pin: 2,
    pinLabel: "Kunar",
    lon: 71.1,
    lat: 34.9,
    region: "S. ASIA",
    beat: "Disaster",
    tier: "CONFIRMED",
    source: "AP • SCMP",
    headline: "AFGHAN SCHOOL BLAST KILLS 10",
    dek: "Officials say mining explosives depot erupted beside school in Asadabad; 110 hurt, mostly kids",
    why: "Officials say most of the 110 hurt are schoolchildren.",
    accent: C.amber,
    artKey: "h2_kunar",
  },
  {
    id: "H3",
    pin: 3,
    pinLabel: "Taiwan",
    lon: 121.5,
    lat: 25.0,
    region: "E. ASIA",
    beat: "Politics",
    tier: "CONFIRMED",
    source: "PBS • DW",
    headline: "TAIWAN VOTES IN 22 RACES",
    dek: "DPP wins 9, KMT keeps Taipei; Prop. 22 nuclear yes; 33 PLA aircraft",
    why: "Analysts say the vote tests the island's course before 2028.",
    accent: C.cobalt,
    artKey: "h3_taiwan",
  },
];

const FEATURED_DECK: FeaturedStory[] = [
  {
    id: "S1",
    pin: 4,
    pinLabel: "New York",
    lon: -74.0,
    lat: 40.7,
    region: "N. AMER",
    beat: "Culture",
    tier: "CONFIRMED",
    source: "AP • CBS",
    headline: "MACY'S 100TH PARADE",
    subline: "First storm delay; NYC 2.5-mi route rolls Sat",
    artKey: "s1_macys",
  },
  {
    id: "S2",
    pin: 5,
    pinLabel: "Myanmar",
    lon: 94.0,
    lat: 22.8,
    region: "SE ASIA",
    beat: "Conflict",
    tier: "REPORTED",
    source: "The Guardian",
    headline: "MYANMAR WEDDING STRIKE",
    subline: "Airstrike kills ~20 at Moe Bye; 40+ hurt",
    artKey: "s2_myanmar",
  },
  {
    id: "S3",
    pin: 6,
    pinLabel: "Victoria",
    lon: 145.0,
    lat: -37.8,
    region: "OCEANIA",
    beat: "Politics",
    tier: "CONFIRMED",
    source: "The Guardian • ABC",
    headline: "LIBERALS WIN VICTORIA",
    subline: "End 12-yr Labor rule; Wilson wins — why: first change of government in 12 years",
    artKey: "s3_victoria",
  },
  {
    id: "S4",
    pin: 7,
    pinLabel: "Riyadh",
    lon: 46.7,
    lat: 24.7,
    region: "M. EAST",
    beat: "Conflict",
    tier: "CLAIM",
    source: "Xinhua",
    headline: "SAUDI SAYS MISSILE DOWNED",
    subline: "Riyadh intercept; retaliation hits Sanaa & Mokha",
    artKey: "s4_saudi",
  },
  {
    id: "S5",
    pin: 8,
    pinLabel: "Jakarta",
    lon: 106.8,
    lat: -6.2,
    region: "SE ASIA",
    beat: "Health",
    tier: "CONFIRMED",
    source: "Kompas • Antara",
    headline: "ROBOT HEART CENTRE OPENS",
    subline: "Prabowo opens 23-storey Jakarta cardiac centre",
    artKey: "s5_heart",
  },
  {
    id: "S6",
    pin: 9,
    pinLabel: "Falklands",
    lon: -59.0,
    lat: -51.7,
    region: "LATAM",
    beat: "Diplomacy",
    tier: "OFFICIAL",
    source: "ITLOS",
    headline: "UN COURT DENIES OIL HALT",
    subline: "18-3 rejects Falklands oil bid — why: ruling clears the way to drill",
    artKey: "s6_falklands",
  },
  {
    id: "S7",
    pin: 10,
    pinLabel: "Los Angeles",
    lon: -118.4,
    lat: 33.9,
    region: "N. AMER",
    beat: "Disaster",
    tier: "OFFICIAL",
    source: "USGS",
    headline: "M5.0 QUAKE HITS L.A.",
    subline: "Manhattan Beach 17:30 UTC; LAX check",
    artKey: "s7_laquake",
  },
  {
    id: "S9",
    pin: 11,
    pinLabel: "Black Sea",
    lon: 30.0,
    lat: 43.2,
    region: "E. EUR",
    beat: "Trade",
    tier: "CONFIRMED",
    source: "Al Jazeera • RFE/RL",
    headline: "KYIV BLACK SEA TRUCE BID",
    subline: "FM Sybiha grain-ship truce — why: grain corridor feeds millions",
    artKey: "s9_blacksea",
  },
  {
    id: "S10",
    pin: 12,
    pinLabel: "Thailand",
    lon: 103.8,
    lat: 13.0,
    region: "SE ASIA",
    beat: "Climate",
    tier: "CONFIRMED",
    source: "Bangkok Post • Nation Thailand",
    headline: "THAI MINING CHEMICAL BAN",
    subline: "Curbs Myanmar arsenic risk — why: poison crossed the border",
    artKey: "s10_thai",
  },
  {
    id: "S12",
    pin: 13,
    pinLabel: "Somalia",
    lon: 45.3,
    lat: 2.0,
    region: "S.S. AFR",
    beat: "Health",
    tier: "OFFICIAL",
    source: "Somalia MoH",
    headline: "SOMALIA 1.4M POLIO DRIVE",
    subline: "Targets kids under 5 in 30 districts",
    artKey: "s12_somalia",
  },
  {
    id: "S13",
    pin: 14,
    pinLabel: "Algeria",
    lon: 3.1,
    lat: 36.7,
    region: "N. AFR",
    beat: "Politics",
    tier: "CONFIRMED",
    source: "Africanews • APS",
    headline: "24M VOTE IN ALGERIA",
    subline: "1,541 communes; 8pm ext. — why: 24M called to vote",
    artKey: "s13_algeria",
  },
  {
    id: "S14",
    pin: 15,
    pinLabel: "Global",
    lon: -28.0,
    lat: -12.0,
    region: "GLOBAL",
    beat: "Economy",
    tier: "CONFIRMED",
    source: "Eurasia Biz • Opening Bell",
    headline: "BITCOIN SLIPS UNDER $60K",
    subline: "Trades ~$59.5K amid liquidations",
    artKey: "s14_bitcoin",
  },
];

const WIRE_DECK: WireStory[] = [
  { id: "W1", region: "N. AMER", beat: "Culture", tier: "CONFIRMED", source: "Concacaf • AP", headline: "Canada beats Panama 4-0; World Cup & LA28" },
  { id: "W2", region: "W. EUR", beat: "Economy", tier: "REPORTED", source: "Saab", headline: "Saab wins €450M Ukraine radar deal" },
  { id: "W3", region: "E. ASIA", beat: "Tech", tier: "CONFIRMED", source: "Korea Herald • Chosun Ilbo", headline: "S. Korea breaks ground on 2.4GW AI hub" },
  { id: "W4", region: "W. EUR", beat: "Culture", tier: "CONFIRMED", source: "NBC Sports • Al Jazeera", headline: "Brentford routs Man Utd 4-0 at Old Trafford" },
  { id: "W5", region: "W. EUR", beat: "Politics", tier: "REPORTED", source: "AFP", headline: "Thousands march in Paris against femicide" },
  { id: "W6", region: "W. EUR", beat: "Disaster", tier: "CONFIRMED", source: "AP • AFP", headline: "1,200+ migrants reach Crete & Gavdos; 2 dead" },
  { id: "W7", region: "E. EUR", beat: "Politics", tier: "CONFIRMED", source: "Washington Post • LA Times", headline: "Tirana protests turn violent; 30+ hurt" },
  { id: "W8", region: "E. ASIA", beat: "Disaster", tier: "OFFICIAL", source: "USGS", headline: "Deep M6.7 quake strikes Russia's Kamchatka" },
  { id: "W9", region: "M. EAST", beat: "Politics", tier: "REPORTED", source: "The Guardian", headline: "Netanyahu offers rival 1st term in unity bid" },
  { id: "W10", region: "M. EAST", beat: "Economy", tier: "CONFIRMED", source: "Reuters • Arab News", headline: "Iranian rial plunges to record ~2.99M/$1" },
  { id: "W11", region: "M. EAST", beat: "Culture", tier: "CONFIRMED", source: "Formula1.com • Motorsport.com", headline: "Russell takes Qatar GP pole" },
  { id: "W12", region: "S. ASIA", beat: "Health", tier: "OFFICIAL", source: "WHO", headline: "WHO urges measles action in S. & SE Asia" },
  { id: "W13", region: "SE ASIA", beat: "Climate", tier: "CONFIRMED", source: "Malay Mail • The Star", headline: "Kuala Lumpur floods; Thai 14-province alert" },
  { id: "W14", region: "SE ASIA", beat: "Trade", tier: "CONFIRMED", source: "VNA • VietnamNet", headline: "Vietnam hosts Mekong summits" },
  { id: "W15", region: "S. ASIA", beat: "Politics", tier: "CONFIRMED", source: "The Hindu • Indian Express", headline: "Rahul Gandhi slams BJP delimitation bill" },
  { id: "W16", region: "S.S. AFR", beat: "Culture", tier: "OFFICIAL", source: "The Presidency SA", headline: "S. Africa holds Mlambo-Ngcuka funeral" },
  { id: "W17", region: "N. AFR", beat: "Diplomacy", tier: "CLAIM", source: "Sudan Tribune", headline: "Sudan army chief accuses 4 neighbours on RSF" },
  { id: "W18", region: "LATAM", beat: "Culture", tier: "CONFIRMED", source: "CONMEBOL • FIFA", headline: "Palmeiras beats Estudiantes 1-0 for Copa" },
  { id: "W19", region: "LATAM", beat: "Diplomacy", tier: "CONFIRMED", source: "AP • Al-Monitor", headline: "UN rapporteur leaves Costa Rica; entry bar ends, to Mexico" },
  { id: "W20", region: "OCEANIA", beat: "Climate", tier: "CONFIRMED", source: "The Guardian • Wildfire Today", headline: "Flinders Island bushfire burns 15,000+ ha" },
  { id: "W21", region: "OCEANIA", beat: "Culture", tier: "CONFIRMED", source: "The Guardian • CNA", headline: "All Blacks beat England 26-8 at Twickenham" },
  { id: "W22", region: "GLOBAL", beat: "Trade", tier: "REPORTED", source: "Reuters", headline: "Iraq, Kazakhstan dispute OPEC+ oil audits" },
  { id: "W23", region: "GLOBAL", beat: "Tech", tier: "REPORTED", source: "The Guardian", headline: "Guardian Sat: Aaronson warns on encryption" },
  { id: "W24", region: "W. EUR", beat: "Tech", tier: "OFFICIAL", source: "UK DWP", headline: "UK Work & Pensions portals shut; pay intact" },
  { id: "W25", region: "S. ASIA", beat: "Tech", tier: "REPORTED", source: "AP", headline: "Live link to Zeeshan Ali on China station" },
];

const UTC_NODES = [
  { time: "≈05:30", label: "Kunar blast" },
  { time: "08:00", label: "Taiwan polls close" },
  { time: "09:30", label: "Victoria concession" },
  { time: "13:30", label: "Macy's parade" },
  { time: "17:30", label: "LA quake" },
  { time: "20:00", label: "Libertadores kick-off" },
];

const EXCLUDED_PRE28 = [
  "Pacific Archer strike (Thu 26)",
  "Germany budget (Fri 27)",
  "Peru Mi-17 crash (Fri 27)",
  "Kenya cult verdict (Fri 27)",
  "Uganda Ebola trial (Fri 27)",
  "Kuwait strike (Thu 26)",
  "Gaza strikes (Thu 26)",
  "EU budget collapse (Thu 26)",
];

const EXCLUDED_SUN29 = [
  "SpaceX USSF-380 (04:39 UTC)",
  "Spain general election",
  "Davis Cup final",
];

// ============================================================================
// PROGRAMMATIC EDITION TALLY (Single Source of Truth)
// ============================================================================
interface EditionTally {
  stories: number;
  regions: number;
  scenes: number;
  sourced: number;
  beats: number;
  maxBeatPct: number;
  tiers: Record<Tier, number>;
  regionCounts: Record<Region, number>;
  beatCounts: Record<Beat, number>;
}

function tallyEdition(): EditionTally {
  const tiers: Record<Tier, number> = { OFFICIAL: 0, CONFIRMED: 0, REPORTED: 0, CLAIM: 0 };
  const regionCounts = Object.fromEntries(REGION_ORDER.map((r) => [r, 0])) as Record<Region, number>;
  const beatCounts = Object.fromEntries(BEAT_ORDER.map((b) => [b, 0])) as Record<Beat, number>;

  const all: Array<{ region: Region; beat: Beat; tier: Tier; source: string }> = [
    ...HERO_DECK,
    ...FEATURED_DECK,
    ...WIRE_DECK,
  ];
  let sourced = 0;
  for (const item of all) {
    tiers[item.tier] += 1;
    regionCounts[item.region] += 1;
    beatCounts[item.beat] += 1;
    if (item.source.trim().length > 0) sourced += 1;
  }
  const activeRegions = REGION_ORDER.filter((r) => regionCounts[r] > 0).length;
  const activeBeats = BEAT_ORDER.filter((b) => beatCounts[b] > 0).length;
  const maxBeat = Math.max(...BEAT_ORDER.map((b) => beatCounts[b]));
  return {
    stories: all.length,
    regions: activeRegions,
    scenes: HERO_DECK.length + FEATURED_DECK.length,
    sourced,
    beats: activeBeats,
    maxBeatPct: (maxBeat / all.length) * 100,
    tiers,
    regionCounts,
    beatCounts,
  };
}

// ============================================================================
// PIXELBOARD — DETERMINISTIC 2D RGB8 RASTERIZER WITH CLIPPING & FLAT SHAPES
// ============================================================================
class PixelBoard {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
  private clip: Rect;

  constructor(width: number, height: number, bg: RGB) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 3);
    this.clip = { x: 0, y: 0, w: width, h: height };
    this.clear(bg);
  }

  clear(rgb: RGB): void {
    const [r, g, b] = rgb;
    const d = this.data;
    for (let i = 0; i < d.length; i += 3) {
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
    }
  }

  withClip(rect: Rect, fn: () => void): void {
    const prev = this.clip;
    const x0 = Math.max(prev.x, Math.floor(rect.x));
    const y0 = Math.max(prev.y, Math.floor(rect.y));
    const x1 = Math.min(prev.x + prev.w, Math.ceil(rect.x + rect.w));
    const y1 = Math.min(prev.y + prev.h, Math.ceil(rect.y + rect.h));
    this.clip = { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
    fn();
    this.clip = prev;
  }

  blendPixel(ix: number, iy: number, rgb: RGB, alpha: number): void {
    // 5-level quantized coverage preserves exact flat palette colors + crisp smooth edges + compact PNG DEFLATE
    const q = Math.round(Math.max(0, Math.min(1, alpha)) * 4) / 4;
    if (q <= 0) return;
    const c = this.clip;
    if (ix < c.x || iy < c.y || ix >= c.x + c.w || iy >= c.y + c.h) return;
    const idx = (iy * this.width + ix) * 3;
    const d = this.data;
    if (q >= 1) {
      d[idx] = rgb[0];
      d[idx + 1] = rgb[1];
      d[idx + 2] = rgb[2];
    } else {
      const inv = 1 - q;
      d[idx] = (d[idx] * inv + rgb[0] * q + 0.5) | 0;
      d[idx + 1] = (d[idx + 1] * inv + rgb[1] * q + 0.5) | 0;
      d[idx + 2] = (d[idx + 2] * inv + rgb[2] * q + 0.5) | 0;
    }
  }

  fillRect(x: number, y: number, w: number, h: number, rgb: RGB, alpha = 1): void {
    const c = this.clip;
    const x0 = Math.max(c.x, Math.round(x));
    const y0 = Math.max(c.y, Math.round(y));
    const x1 = Math.min(c.x + c.w, Math.round(x + w));
    const y1 = Math.min(c.y + c.h, Math.round(y + h));
    if (x1 <= x0 || y1 <= y0) return;
    const [r, g, b] = rgb;
    const d = this.data;
    if (alpha >= 0.999) {
      for (let py = y0; py < y1; py++) {
        let idx = (py * this.width + x0) * 3;
        for (let px = x0; px < x1; px++) {
          d[idx] = r;
          d[idx + 1] = g;
          d[idx + 2] = b;
          idx += 3;
        }
      }
    } else {
      const inv = 1 - alpha;
      for (let py = y0; py < y1; py++) {
        let idx = (py * this.width + x0) * 3;
        for (let px = x0; px < x1; px++) {
          d[idx] = (d[idx] * inv + r * alpha + 0.5) | 0;
          d[idx + 1] = (d[idx + 1] * inv + g * alpha + 0.5) | 0;
          d[idx + 2] = (d[idx + 2] * inv + b * alpha + 0.5) | 0;
          idx += 3;
        }
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, rgb: RGB, t = 1): void {
    this.fillRect(x, y, w, t, rgb);
    this.fillRect(x, y + h - t, w, t, rgb);
    this.fillRect(x, y, t, h, rgb);
    this.fillRect(x + w - t, y, t, h, rgb);
  }

  fillRoundRect(x: number, y: number, w: number, h: number, radius: number, rgb: RGB, alpha = 1): void {
    const r = Math.min(radius, w * 0.5, h * 0.5);
    if (r <= 0.5) {
      this.fillRect(x, y, w, h, rgb, alpha);
      return;
    }
    const c = this.clip;
    const x0 = Math.max(c.x, Math.floor(x));
    const y0 = Math.max(c.y, Math.floor(y));
    const x1 = Math.min(c.x + c.w, Math.ceil(x + w));
    const y1 = Math.min(c.y + c.h, Math.ceil(y + h));
    for (let py = y0; py < y1; py++) {
      const cy = py + 0.5;
      const dy = cy < y + r ? y + r - cy : cy > y + h - r ? cy - (y + h - r) : 0;
      for (let px = x0; px < x1; px++) {
        const cx = px + 0.5;
        const dx = cx < x + r ? x + r - cx : cx > x + w - r ? cx - (x + w - r) : 0;
        if (dx === 0 && dy === 0) {
          this.blendPixel(px, py, rgb, alpha);
        } else {
          const dist = Math.hypot(dx, dy);
          if (dist <= r + 0.5) {
            const cov = dist <= r - 0.5 ? 1 : r + 0.5 - dist;
            this.blendPixel(px, py, rgb, alpha * cov);
          }
        }
      }
    }
  }

  fillCircle(cx: number, cy: number, radius: number, rgb: RGB, alpha = 1): void {
    const c = this.clip;
    const x0 = Math.max(c.x, Math.floor(cx - radius - 1));
    const y0 = Math.max(c.y, Math.floor(cy - radius - 1));
    const x1 = Math.min(c.x + c.w, Math.ceil(cx + radius + 1));
    const y1 = Math.min(c.y + c.h, Math.ceil(cy + radius + 1));
    for (let py = y0; py < y1; py++) {
      const dy = py + 0.5 - cy;
      for (let px = x0; px < x1; px++) {
        const dx = px + 0.5 - cx;
        const dist = Math.hypot(dx, dy);
        if (dist <= radius + 0.5) {
          const cov = dist <= radius - 0.5 ? 1 : radius + 0.5 - dist;
          this.blendPixel(px, py, rgb, alpha * cov);
        }
      }
    }
  }

  strokeCircle(cx: number, cy: number, radius: number, thickness: number, rgb: RGB, alpha = 1): void {
    const half = thickness * 0.5;
    const c = this.clip;
    const outer = radius + half + 1;
    const x0 = Math.max(c.x, Math.floor(cx - outer));
    const y0 = Math.max(c.y, Math.floor(cy - outer));
    const x1 = Math.min(c.x + c.w, Math.ceil(cx + outer));
    const y1 = Math.min(c.y + c.h, Math.ceil(cy + outer));
    for (let py = y0; py < y1; py++) {
      const dy = py + 0.5 - cy;
      for (let px = x0; px < x1; px++) {
        const dx = px + 0.5 - cx;
        const delta = Math.abs(Math.hypot(dx, dy) - radius);
        if (delta <= half + 0.5) {
          const cov = delta <= half - 0.5 ? 1 : half + 0.5 - delta;
          this.blendPixel(px, py, rgb, alpha * cov);
        }
      }
    }
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, rgb: RGB, alpha = 1): void {
    if (rx <= 0 || ry <= 0) return;
    const c = this.clip;
    const x0 = Math.max(c.x, Math.floor(cx - rx - 1));
    const y0 = Math.max(c.y, Math.floor(cy - ry - 1));
    const x1 = Math.min(c.x + c.w, Math.ceil(cx + rx + 1));
    const y1 = Math.min(c.y + c.h, Math.ceil(cy + ry + 1));
    for (let py = y0; py < y1; py++) {
      const ny = (py + 0.5 - cy) / ry;
      for (let px = x0; px < x1; px++) {
        const nx = (px + 0.5 - cx) / rx;
        const d = Math.hypot(nx, ny);
        if (d <= 1.03) {
          const cov = d <= 0.96 ? 1 : Math.max(0, (1.03 - d) / 0.07);
          this.blendPixel(px, py, rgb, alpha * cov);
        }
      }
    }
  }

  fillPolygon(pts: ReadonlyArray<readonly [number, number]>, rgb: RGB, alpha = 1): void {
    const n = pts.length;
    if (n < 3) return;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const y = pts[i][1];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const c = this.clip;
    const y0 = Math.max(c.y, Math.floor(minY));
    const y1 = Math.min(c.y + c.h, Math.ceil(maxY));
    const xs: number[] = [];
    for (let py = y0; py < y1; py++) {
      const sy = py + 0.5;
      xs.length = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const [xi, yi] = pts[i];
        const [xj, yj] = pts[j];
        if ((yi <= sy && yj > sy) || (yj <= sy && yi > sy)) {
          xs.push(xi + ((sy - yi) * (xj - xi)) / (yj - yi));
        }
      }
      if (xs.length < 2) continue;
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const sx0 = Math.max(c.x, Math.round(xs[k]));
        const sx1 = Math.min(c.x + c.w, Math.round(xs[k + 1]));
        for (let px = sx0; px < sx1; px++) {
          this.blendPixel(px, py, rgb, alpha);
        }
      }
    }
  }

  drawSegment(x0: number, y0: number, x1: number, y1: number, radius: number, rgb: RGB, alpha = 1): void {
    const c = this.clip;
    const pad = radius + 1.1;
    const bx0 = Math.max(c.x, Math.floor(Math.min(x0, x1) - pad));
    const by0 = Math.max(c.y, Math.floor(Math.min(y0, y1) - pad));
    const bx1 = Math.min(c.x + c.w, Math.ceil(Math.max(x0, x1) + pad));
    const by1 = Math.min(c.y + c.h, Math.ceil(Math.max(y0, y1) + pad));
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy;
    for (let py = by0; py < by1; py++) {
      const pcy = py + 0.5;
      for (let px = bx0; px < bx1; px++) {
        const pcx = px + 0.5;
        let t = 0;
        if (len2 > 1e-6) {
          t = ((pcx - x0) * dx + (pcy - y0) * dy) / len2;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
        }
        const dist = Math.hypot(pcx - (x0 + t * dx), pcy - (y0 + t * dy));
        if (dist <= radius + 0.55) {
          const cov = dist <= radius - 0.45 ? 1 : (radius + 0.55 - dist);
          this.blendPixel(px, py, rgb, alpha * Math.min(1, Math.max(0, cov)));
        }
      }
    }
  }

  drawPolyline(pts: ReadonlyArray<readonly [number, number]>, radius: number, rgb: RGB, alpha = 1, closed = false): void {
    if (pts.length < 2) return;
    for (let i = 0; i < pts.length - 1; i++) {
      this.drawSegment(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], radius, rgb, alpha);
    }
    if (closed && pts.length > 2) {
      this.drawSegment(pts[pts.length - 1][0], pts[pts.length - 1][1], pts[0][0], pts[0][1], radius, rgb, alpha);
    }
  }

  drawDashedLine(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
    dash: number,
    gap: number,
    rgb: RGB,
    alpha = 1,
  ): void {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    if (dist < 0.5) return;
    const ux = (x1 - x0) / dist;
    const uy = (y1 - y0) / dist;
    let pos = 0;
    while (pos < dist) {
      const end = Math.min(dist, pos + dash);
      this.drawSegment(x0 + ux * pos, y0 + uy * pos, x0 + ux * end, y0 + uy * end, radius, rgb, alpha);
      pos += dash + gap;
    }
  }
}

// ============================================================================
// EXPLICIT QUADRATIC BEZIER VECTOR FONT (ZERO CYRILLIC ARCH INVERSIONS)
// Coordinate space: x in [0..adv], y=0 cap top, y=0.34 x-height, y=1.0 baseline, y=1.24 descender
// ============================================================================
type GlyphStroke = Array<[number, number]>;
interface CompiledGlyph {
  advance: number;
  strokes: GlyphStroke[];
  dots?: Array<[number, number, number]>;
}

function sampleQuad(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  steps = 8,
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    out.push([
      mt * mt * x0 + 2 * mt * t * cx + t * t * x1,
      mt * mt * y0 + 2 * mt * t * cy + t * t * y1,
    ]);
  }
  return out;
}

function compilePath(spec: string): GlyphStroke[] {
  const strokes: GlyphStroke[] = [];
  const tokens = spec.trim().split(/\s+/);
  let i = 0;
  let cur: GlyphStroke | null = null;
  let cx = 0;
  let cy = 0;
  while (i < tokens.length) {
    const cmd = tokens[i++];
    if (cmd === "M") {
      cx = parseFloat(tokens[i++]);
      cy = parseFloat(tokens[i++]);
      cur = [[cx, cy]];
      strokes.push(cur);
    } else if (cmd === "L") {
      cx = parseFloat(tokens[i++]);
      cy = parseFloat(tokens[i++]);
      if (cur) cur.push([cx, cy]);
    } else if (cmd === "Q") {
      const qx = parseFloat(tokens[i++]);
      const qy = parseFloat(tokens[i++]);
      const x1 = parseFloat(tokens[i++]);
      const y1 = parseFloat(tokens[i++]);
      if (cur) {
        const pts = sampleQuad(cx, cy, qx, qy, x1, y1, 7);
        for (const p of pts) cur.push(p);
      }
      cx = x1;
      cy = y1;
    }
  }
  return strokes;
}

function defineGlyph(advance: number, pathSpec: string, dots?: Array<[number, number, number]>): CompiledGlyph {
  return { advance, strokes: pathSpec ? compilePath(pathSpec) : [], dots };
}

const FONT: Record<string, CompiledGlyph> = {
  " ": defineGlyph(0.32, ""),
  // UPPERCASE A-Z
  A: defineGlyph(0.68, "M 0.06 1.00 L 0.34 0.06 L 0.62 1.00 M 0.16 0.68 L 0.52 0.68"),
  B: defineGlyph(0.66, "M 0.10 0.06 L 0.10 1.00 M 0.10 0.06 L 0.40 0.06 Q 0.58 0.06 0.58 0.28 Q 0.58 0.50 0.38 0.50 L 0.10 0.50 M 0.38 0.50 Q 0.61 0.50 0.61 0.75 Q 0.61 1.00 0.40 1.00 L 0.10 1.00"),
  C: defineGlyph(0.66, "M 0.58 0.22 Q 0.48 0.06 0.34 0.06 Q 0.08 0.06 0.08 0.53 Q 0.08 1.00 0.34 1.00 Q 0.49 1.00 0.59 0.84"),
  D: defineGlyph(0.68, "M 0.10 0.06 L 0.10 1.00 L 0.34 1.00 Q 0.61 1.00 0.61 0.53 Q 0.61 0.06 0.34 0.06 L 0.10 0.06"),
  E: defineGlyph(0.60, "M 0.53 0.06 L 0.10 0.06 L 0.10 1.00 L 0.54 1.00 M 0.10 0.51 L 0.46 0.51"),
  F: defineGlyph(0.56, "M 0.50 0.06 L 0.10 0.06 L 0.10 1.00 M 0.10 0.52 L 0.44 0.52"),
  G: defineGlyph(0.70, "M 0.60 0.22 Q 0.50 0.06 0.35 0.06 Q 0.08 0.06 0.08 0.53 Q 0.08 1.00 0.36 1.00 Q 0.61 1.00 0.61 0.72 L 0.61 0.56 L 0.38 0.56"),
  H: defineGlyph(0.68, "M 0.10 0.06 L 0.10 1.00 M 0.58 0.06 L 0.58 1.00 M 0.10 0.51 L 0.58 0.51"),
  I: defineGlyph(0.32, "M 0.16 0.06 L 0.16 1.00 M 0.06 0.06 L 0.26 0.06 M 0.06 1.00 L 0.26 1.00"),
  J: defineGlyph(0.54, "M 0.44 0.06 L 0.44 0.76 Q 0.44 1.00 0.25 1.00 Q 0.08 1.00 0.08 0.80"),
  K: defineGlyph(0.66, "M 0.10 0.06 L 0.10 1.00 M 0.58 0.06 L 0.12 0.55 M 0.26 0.42 L 0.60 1.00"),
  L: defineGlyph(0.56, "M 0.10 0.06 L 0.10 1.00 L 0.52 1.00"),
  M: defineGlyph(0.82, "M 0.09 1.00 L 0.09 0.06 L 0.41 0.72 L 0.73 0.06 L 0.73 1.00"),
  N: defineGlyph(0.70, "M 0.10 1.00 L 0.10 0.06 L 0.60 1.00 L 0.60 0.06"),
  O: defineGlyph(0.72, "M 0.36 0.06 Q 0.08 0.06 0.08 0.53 Q 0.08 1.00 0.36 1.00 Q 0.64 1.00 0.64 0.53 Q 0.64 0.06 0.36 0.06"),
  P: defineGlyph(0.64, "M 0.10 1.00 L 0.10 0.06 L 0.38 0.06 Q 0.58 0.06 0.58 0.31 Q 0.58 0.56 0.38 0.56 L 0.10 0.56"),
  Q: defineGlyph(0.72, "M 0.36 0.06 Q 0.08 0.06 0.08 0.53 Q 0.08 1.00 0.36 1.00 Q 0.64 1.00 0.64 0.53 Q 0.64 0.06 0.36 0.06 M 0.44 0.78 L 0.66 1.05"),
  R: defineGlyph(0.66, "M 0.10 1.00 L 0.10 0.06 L 0.38 0.06 Q 0.58 0.06 0.58 0.30 Q 0.58 0.54 0.38 0.54 L 0.10 0.54 M 0.36 0.54 L 0.60 1.00"),
  S: defineGlyph(0.64, "M 0.56 0.22 Q 0.48 0.06 0.32 0.06 Q 0.10 0.06 0.10 0.28 Q 0.10 0.46 0.34 0.52 Q 0.58 0.58 0.58 0.78 Q 0.58 1.00 0.32 1.00 Q 0.14 1.00 0.08 0.84"),
  T: defineGlyph(0.64, "M 0.04 0.06 L 0.60 0.06 M 0.32 0.06 L 0.32 1.00"),
  U: defineGlyph(0.68, "M 0.10 0.06 L 0.10 0.72 Q 0.10 1.00 0.34 1.00 Q 0.58 1.00 0.58 0.72 L 0.58 0.06"),
  V: defineGlyph(0.66, "M 0.06 0.06 L 0.33 1.00 L 0.60 0.06"),
  W: defineGlyph(0.88, "M 0.06 0.06 L 0.24 1.00 L 0.44 0.32 L 0.64 1.00 L 0.82 0.06"),
  X: defineGlyph(0.64, "M 0.08 0.06 L 0.56 1.00 M 0.56 0.06 L 0.08 1.00"),
  Y: defineGlyph(0.64, "M 0.06 0.06 L 0.32 0.52 L 0.58 0.06 M 0.32 0.52 L 0.32 1.00"),
  Z: defineGlyph(0.62, "M 0.08 0.06 L 0.54 0.06 L 0.08 1.00 L 0.56 1.00"),

  // LOWERCASE a-z (explicit upward arches on h, m, n, r — ZERO inversions!)
  a: defineGlyph(0.56, "M 0.11 0.44 Q 0.20 0.33 0.32 0.33 Q 0.48 0.33 0.48 0.54 L 0.48 1.00 M 0.48 0.62 L 0.26 0.62 Q 0.08 0.62 0.08 0.81 Q 0.08 1.00 0.26 1.00 Q 0.42 1.00 0.48 0.86"),
  b: defineGlyph(0.58, "M 0.10 0.04 L 0.10 1.00 M 0.10 0.52 Q 0.16 0.33 0.33 0.33 Q 0.52 0.33 0.52 0.66 Q 0.52 1.00 0.33 1.00 Q 0.16 1.00 0.10 0.84"),
  c: defineGlyph(0.52, "M 0.46 0.46 Q 0.39 0.33 0.27 0.33 Q 0.08 0.33 0.08 0.67 Q 0.08 1.00 0.28 1.00 Q 0.40 1.00 0.47 0.88"),
  d: defineGlyph(0.58, "M 0.48 0.04 L 0.48 1.00 M 0.48 0.52 Q 0.42 0.33 0.25 0.33 Q 0.07 0.33 0.07 0.66 Q 0.07 1.00 0.25 1.00 Q 0.42 1.00 0.48 0.84"),
  e: defineGlyph(0.56, "M 0.09 0.64 L 0.50 0.64 Q 0.50 0.33 0.29 0.33 Q 0.08 0.33 0.08 0.66 Q 0.08 1.00 0.31 1.00 Q 0.42 1.00 0.49 0.90"),
  f: defineGlyph(0.38, "M 0.34 0.08 Q 0.20 0.04 0.17 0.22 L 0.17 1.00 M 0.06 0.38 L 0.32 0.38"),
  g: defineGlyph(0.58, "M 0.48 0.34 L 0.48 1.04 Q 0.48 1.24 0.26 1.24 Q 0.14 1.24 0.09 1.15 M 0.48 0.50 Q 0.41 0.33 0.26 0.33 Q 0.07 0.33 0.07 0.66 Q 0.07 0.98 0.26 0.98 Q 0.41 0.98 0.48 0.82"),
  h: defineGlyph(0.58, "M 0.10 0.04 L 0.10 1.00 M 0.10 0.56 Q 0.13 0.33 0.32 0.33 Q 0.50 0.33 0.50 0.56 L 0.50 1.00"),
  i: defineGlyph(0.26, "M 0.13 0.35 L 0.13 1.00", [[0.13, 0.14, 0.055]]),
  j: defineGlyph(0.28, "M 0.18 0.35 L 0.18 1.06 Q 0.18 1.24 0.05 1.24", [[0.18, 0.14, 0.055]]),
  k: defineGlyph(0.54, "M 0.10 0.04 L 0.10 1.00 M 0.48 0.34 L 0.11 0.68 M 0.23 0.58 L 0.50 1.00"),
  l: defineGlyph(0.26, "M 0.13 0.04 L 0.13 1.00"),
  m: defineGlyph(0.84, "M 0.08 0.34 L 0.08 1.00 M 0.08 0.55 Q 0.11 0.33 0.26 0.33 Q 0.42 0.33 0.42 0.55 L 0.42 1.00 M 0.42 0.55 Q 0.45 0.33 0.60 0.33 Q 0.76 0.33 0.76 0.55 L 0.76 1.00"),
  n: defineGlyph(0.58, "M 0.10 0.34 L 0.10 1.00 M 0.10 0.56 Q 0.13 0.33 0.32 0.33 Q 0.50 0.33 0.50 0.56 L 0.50 1.00"),
  o: defineGlyph(0.58, "M 0.29 0.33 Q 0.07 0.33 0.07 0.66 Q 0.07 1.00 0.29 1.00 Q 0.51 1.00 0.51 0.66 Q 0.51 0.33 0.29 0.33"),
  p: defineGlyph(0.58, "M 0.10 0.34 L 0.10 1.24 M 0.10 0.52 Q 0.17 0.33 0.33 0.33 Q 0.52 0.33 0.52 0.66 Q 0.52 1.00 0.33 1.00 Q 0.17 1.00 0.10 0.84"),
  q: defineGlyph(0.58, "M 0.48 0.34 L 0.48 1.24 M 0.48 0.52 Q 0.41 0.33 0.25 0.33 Q 0.07 0.33 0.07 0.66 Q 0.07 1.00 0.25 1.00 Q 0.41 1.00 0.48 0.84"),
  r: defineGlyph(0.40, "M 0.10 0.34 L 0.10 1.00 M 0.10 0.58 Q 0.14 0.33 0.34 0.33"),
  s: defineGlyph(0.52, "M 0.45 0.44 Q 0.39 0.33 0.25 0.33 Q 0.08 0.33 0.08 0.49 Q 0.08 0.62 0.27 0.67 Q 0.46 0.72 0.46 0.86 Q 0.46 1.00 0.26 1.00 Q 0.12 1.00 0.07 0.89"),
  t: defineGlyph(0.38, "M 0.18 0.12 L 0.18 0.86 Q 0.18 1.00 0.32 1.00 M 0.06 0.36 L 0.32 0.36"),
  u: defineGlyph(0.58, "M 0.10 0.34 L 0.10 0.77 Q 0.10 1.00 0.29 1.00 Q 0.48 1.00 0.48 0.77 M 0.48 0.34 L 0.48 1.00"),
  v: defineGlyph(0.54, "M 0.06 0.34 L 0.27 1.00 L 0.48 0.34"),
  w: defineGlyph(0.76, "M 0.05 0.34 L 0.20 1.00 L 0.38 0.48 L 0.56 1.00 L 0.71 0.34"),
  x: defineGlyph(0.52, "M 0.07 0.34 L 0.45 1.00 M 0.45 0.34 L 0.07 1.00"),
  y: defineGlyph(0.54, "M 0.06 0.34 L 0.27 0.98 M 0.48 0.34 L 0.20 1.18 Q 0.16 1.24 0.09 1.24"),
  z: defineGlyph(0.50, "M 0.07 0.34 L 0.44 0.34 L 0.07 1.00 L 0.45 1.00"),

  // DIGITS 0-9
  "0": defineGlyph(0.62, "M 0.31 0.06 Q 0.08 0.06 0.08 0.53 Q 0.08 1.00 0.31 1.00 Q 0.54 1.00 0.54 0.53 Q 0.54 0.06 0.31 0.06"),
  "1": defineGlyph(0.50, "M 0.14 0.22 L 0.30 0.06 L 0.30 1.00 M 0.12 1.00 L 0.44 1.00"),
  "2": defineGlyph(0.60, "M 0.10 0.26 Q 0.12 0.06 0.31 0.06 Q 0.51 0.06 0.51 0.28 Q 0.51 0.46 0.34 0.62 L 0.09 1.00 L 0.54 1.00"),
  "3": defineGlyph(0.60, "M 0.10 0.20 Q 0.16 0.06 0.32 0.06 Q 0.51 0.06 0.51 0.27 Q 0.51 0.49 0.28 0.50 Q 0.53 0.52 0.53 0.76 Q 0.53 1.00 0.31 1.00 Q 0.14 1.00 0.08 0.86"),
  "4": defineGlyph(0.62, "M 0.45 1.00 L 0.45 0.06 L 0.07 0.70 L 0.56 0.70"),
  "5": defineGlyph(0.60, "M 0.50 0.06 L 0.13 0.06 L 0.11 0.48 Q 0.20 0.39 0.33 0.39 Q 0.53 0.39 0.53 0.70 Q 0.53 1.00 0.30 1.00 Q 0.14 1.00 0.08 0.87"),
  "6": defineGlyph(0.60, "M 0.48 0.16 Q 0.42 0.06 0.31 0.06 Q 0.09 0.06 0.09 0.58 Q 0.09 1.00 0.32 1.00 Q 0.53 1.00 0.53 0.72 Q 0.53 0.45 0.31 0.45 Q 0.13 0.45 0.09 0.65"),
  "7": defineGlyph(0.58, "M 0.07 0.06 L 0.53 0.06 L 0.22 1.00"),
  "8": defineGlyph(0.60, "M 0.30 0.06 Q 0.11 0.06 0.11 0.27 Q 0.11 0.49 0.30 0.50 Q 0.49 0.49 0.49 0.27 Q 0.49 0.06 0.30 0.06 M 0.30 0.50 Q 0.08 0.52 0.08 0.75 Q 0.08 1.00 0.30 1.00 Q 0.52 1.00 0.52 0.75 Q 0.52 0.52 0.30 0.50"),
  "9": defineGlyph(0.60, "M 0.12 0.90 Q 0.18 1.00 0.29 1.00 Q 0.51 1.00 0.51 0.48 Q 0.51 0.06 0.29 0.06 Q 0.08 0.06 0.08 0.34 Q 0.08 0.60 0.29 0.60 Q 0.46 0.60 0.51 0.42"),

  // PUNCTUATION & EDITORIAL SYMBOLS
  ".": defineGlyph(0.24, "", [[0.12, 0.95, 0.06]]),
  ",": defineGlyph(0.26, "M 0.14 0.94 Q 0.15 1.12 0.07 1.18", [[0.13, 0.93, 0.055]]),
  ":": defineGlyph(0.24, "", [[0.12, 0.44, 0.055], [0.12, 0.94, 0.055]]),
  ";": defineGlyph(0.26, "M 0.14 0.94 Q 0.15 1.12 0.07 1.18", [[0.13, 0.44, 0.055], [0.13, 0.93, 0.055]]),
  "-": defineGlyph(0.38, "M 0.07 0.58 L 0.31 0.58"),
  "–": defineGlyph(0.50, "M 0.06 0.58 L 0.44 0.58"),
  "—": defineGlyph(0.68, "M 0.05 0.58 L 0.63 0.58"),
  "/": defineGlyph(0.42, "M 0.35 0.04 L 0.08 1.04"),
  "(": defineGlyph(0.32, "M 0.24 0.04 Q 0.07 0.54 0.24 1.08"),
  ")": defineGlyph(0.32, "M 0.08 0.04 Q 0.25 0.54 0.08 1.08"),
  "'": defineGlyph(0.22, "M 0.12 0.06 L 0.10 0.30"),
  "’": defineGlyph(0.22, "M 0.12 0.06 L 0.10 0.30"),
  '"': defineGlyph(0.36, "M 0.11 0.06 L 0.10 0.30 M 0.25 0.06 L 0.24 0.30"),
  "+": defineGlyph(0.54, "M 0.27 0.28 L 0.27 0.84 M 0.06 0.56 L 0.48 0.56"),
  "=": defineGlyph(0.54, "M 0.07 0.44 L 0.47 0.44 M 0.07 0.70 L 0.47 0.70"),
  "%": defineGlyph(0.76, "M 0.62 0.08 L 0.14 1.00 M 0.18 0.10 Q 0.07 0.10 0.07 0.24 Q 0.07 0.38 0.18 0.38 Q 0.29 0.38 0.29 0.24 Q 0.29 0.10 0.18 0.10 M 0.58 0.72 Q 0.47 0.72 0.47 0.86 Q 0.47 1.00 0.58 1.00 Q 0.69 1.00 0.69 0.86 Q 0.69 0.72 0.58 0.72"),
  "$": defineGlyph(0.64, "M 0.32 0.00 L 0.32 1.08 M 0.54 0.24 Q 0.46 0.10 0.32 0.10 Q 0.11 0.10 0.11 0.30 Q 0.11 0.48 0.33 0.53 Q 0.56 0.59 0.56 0.78 Q 0.56 0.98 0.32 0.98 Q 0.14 0.98 0.09 0.84"),
  "€": defineGlyph(0.66, "M 0.58 0.22 Q 0.48 0.06 0.34 0.06 Q 0.10 0.06 0.10 0.53 Q 0.10 1.00 0.35 1.00 Q 0.49 1.00 0.58 0.84 M 0.03 0.42 L 0.44 0.42 M 0.03 0.64 L 0.40 0.64"),
  "&": defineGlyph(0.70, "M 0.60 1.00 L 0.22 0.46 Q 0.14 0.34 0.14 0.22 Q 0.14 0.06 0.30 0.06 Q 0.46 0.06 0.46 0.22 Q 0.46 0.36 0.24 0.52 Q 0.08 0.63 0.08 0.80 Q 0.08 1.00 0.30 1.00 Q 0.48 1.00 0.60 0.64"),
  "•": defineGlyph(0.36, "", [[0.18, 0.56, 0.095]]),
  "~": defineGlyph(0.56, "M 0.06 0.58 Q 0.18 0.42 0.28 0.56 Q 0.38 0.70 0.50 0.54"),
  "≈": defineGlyph(0.58, "M 0.06 0.46 Q 0.18 0.30 0.29 0.44 Q 0.40 0.58 0.52 0.42 M 0.06 0.72 Q 0.18 0.56 0.29 0.70 Q 0.40 0.84 0.52 0.68"),
  "!": defineGlyph(0.28, "M 0.14 0.06 L 0.14 0.72", [[0.14, 0.94, 0.06]]),
  "?": defineGlyph(0.56, "M 0.10 0.24 Q 0.14 0.06 0.30 0.06 Q 0.48 0.06 0.48 0.25 Q 0.48 0.42 0.30 0.52 L 0.28 0.72", [[0.28, 0.94, 0.06]]),
};

interface TextStyle {
  size: number;
  color: RGB;
  weight?: number;
  tracking?: number;
  sx?: number;
  italic?: boolean;
  align?: "left" | "center" | "right";
}

class TextEngine {
  readonly board: PixelBoard;
  clipped = 0;
  unsupported = 0;
  readonly unsupportedChars = new Set<string>();
  readonly clipLog: string[] = [];

  constructor(board: PixelBoard) {
    this.board = board;
  }

  measure(text: string, size: number, tracking = 0.055, sx = 1.0): number {
    let w = 0;
    const chars = Array.from(text);
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const g = FONT[ch];
      if (!g) {
        this.unsupported += 1;
        this.unsupportedChars.add(ch);
        w += 0.5 * size * sx;
      } else {
        w += g.advance * size * sx;
      }
      if (i + 1 < chars.length) w += tracking * size * sx;
    }
    return w;
  }

  draw(text: string, x: number, y: number, style: TextStyle, maxWidth?: number): number {
    const size = style.size;
    const sx = style.sx ?? 1.0;
    const tracking = style.tracking ?? 0.055;
    const weight = style.weight ?? 1.0;
    const shear = style.italic ? -0.17 : 0;
    const totalW = this.measure(text, size, tracking, sx);
    if (maxWidth !== undefined && totalW > maxWidth + 0.5) {
      this.clipped += 1;
      this.clipLog.push(`CLIP "${text}" w=${totalW.toFixed(1)} > ${maxWidth.toFixed(1)} (sz=${size})`);
    }
    let penX = x;
    if (style.align === "center") penX -= totalW * 0.5;
    else if (style.align === "right") penX -= totalW;

    const strokeR = Math.max(0.45, size * 0.056 * weight);
    const chars = Array.from(text);
    for (let ci = 0; ci < chars.length; ci++) {
      const ch = chars[ci];
      const g = FONT[ch];
      if (!g) {
        penX += 0.5 * size * sx + tracking * size * sx;
        continue;
      }
      for (const stroke of g.strokes) {
        for (let i = 0; i < stroke.length - 1; i++) {
          const [ax, ay] = stroke[i];
          const [bx, by] = stroke[i + 1];
          const x0 = penX + ax * size * sx + (ay - 0.5) * size * shear;
          const y0 = y + ay * size;
          const x1 = penX + bx * size * sx + (by - 0.5) * size * shear;
          const y1 = y + by * size;
          this.board.drawSegment(x0, y0, x1, y1, strokeR, style.color);
        }
      }
      if (g.dots) {
        for (const [dx, dy, dr] of g.dots) {
          const px = penX + dx * size * sx + (dy - 0.5) * size * shear;
          const py = y + dy * size;
          this.board.fillCircle(px, py, Math.max(strokeR * 1.08, dr * size * Math.sqrt(weight)), style.color);
        }
      }
      penX += (g.advance + tracking) * size * sx;
    }
    return totalW;
  }

  wrapLines(text: string, size: number, maxWidth: number, tracking = 0.055, sx = 1.0): string[] {
    const words = text.split(/\s+/);
    const lines: string[] = [];
    let cur = "";
    for (const w of words) {
      const cand = cur ? `${cur} ${w}` : w;
      if (this.measure(cand, size, tracking, sx) <= maxWidth || !cur) {
        cur = cand;
      } else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  drawWrapped(
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    maxLines: number,
    lineHeight: number,
    style: TextStyle,
  ): number {
    const lines = this.wrapLines(text, style.size, maxWidth, style.tracking ?? 0.055, style.sx ?? 1.0);
    if (lines.length > maxLines) {
      this.clipped += 1;
      this.clipLog.push(`WRAP_OVERFLOW "${text}" lines=${lines.length} > ${maxLines} (maxW=${maxWidth.toFixed(1)}, sz=${style.size})`);
    }
    const n = Math.min(lines.length, maxLines);
    for (let i = 0; i < n; i++) {
      this.draw(lines[i], x, y + i * style.size * lineHeight, style, maxWidth);
    }
    return n;
  }

  // Fit single-line headline without condensing (keeps sx >= 1.00; scales font slightly only if needed)
  drawHeadlineFit(
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    preferredSize: number,
    minSize: number,
    color: RGB,
    weight = 1.62,
    tracking = 0.072,
    sx = 1.0,
  ): number {
    let sz = preferredSize;
    while (sz > minSize && this.measure(text, sz, tracking, sx) > maxWidth) {
      sz -= 0.25;
    }
    this.draw(text, x, y, { size: sz, color, weight, tracking, sx }, maxWidth);
    return sz;
  }
}

// ============================================================================
// NORMALIZED ART FRAME FOR 15 PANORAMIC EDITORIAL ILLUSTRATIONS (FLAT COLORS)
// ============================================================================
class ArtFrame {
  readonly b: PixelBoard;
  readonly r: Rect;

  constructor(board: PixelBoard, rect: Rect) {
    this.b = board;
    this.r = rect;
  }

  nx(u: number): number {
    return this.r.x + u * this.r.w;
  }
  ny(v: number): number {
    return this.r.y + v * this.r.h;
  }
  nw(u: number): number {
    return u * this.r.w;
  }
  nh(v: number): number {
    return v * this.r.h;
  }

  rect(u: number, v: number, uw: number, vh: number, rgb: RGB, alpha = 1): void {
    this.b.fillRect(this.nx(u), this.ny(v), this.nw(uw), this.nh(vh), rgb, alpha);
  }

  poly(pts: ReadonlyArray<readonly [number, number]>, rgb: RGB, alpha = 1): void {
    this.b.fillPolygon(
      pts.map(([u, v]) => [this.nx(u), this.ny(v)] as const),
      rgb,
      alpha,
    );
  }

  circle(u: number, v: number, rPx: number, rgb: RGB, alpha = 1): void {
    this.b.fillCircle(this.nx(u), this.ny(v), rPx, rgb, alpha);
  }

  ring(u: number, v: number, rPx: number, t: number, rgb: RGB, alpha = 1): void {
    this.b.strokeCircle(this.nx(u), this.ny(v), rPx, t, rgb, alpha);
  }

  ellipse(u: number, v: number, rxPx: number, ryPx: number, rgb: RGB, alpha = 1): void {
    this.b.fillEllipse(this.nx(u), this.ny(v), rxPx, ryPx, rgb, alpha);
  }

  line(u0: number, v0: number, u1: number, v1: number, rPx: number, rgb: RGB, alpha = 1): void {
    this.b.drawSegment(this.nx(u0), this.ny(v0), this.nx(u1), this.ny(v1), rPx, rgb, alpha);
  }

  dashed(u0: number, v0: number, u1: number, v1: number, rPx: number, dash: number, gap: number, rgb: RGB): void {
    this.b.drawDashedLine(this.nx(u0), this.ny(v0), this.nx(u1), this.ny(v1), rPx, dash, gap, rgb);
  }

  polyline(pts: ReadonlyArray<readonly [number, number]>, rPx: number, rgb: RGB, alpha = 1): void {
    this.b.drawPolyline(
      pts.map(([u, v]) => [this.nx(u), this.ny(v)] as const),
      rPx,
      rgb,
      alpha,
    );
  }

  starburst(u: number, v: number, outerPx: number, innerPx: number, spikes: number, rgb: RGB): void {
    const cx = this.nx(u);
    const cy = this.ny(v);
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < spikes * 2; i++) {
      const ang = (i * Math.PI) / spikes - Math.PI / 2;
      const rad = i % 2 === 0 ? outerPx : innerPx;
      pts.push([cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad]);
    }
    this.b.fillPolygon(pts, rgb);
  }
}

function drawPanoramicArt(board: PixelBoard, te: TextEngine, rect: Rect, key: string): void {
  board.withClip(rect, () => {
    const a = new ArtFrame(board, rect);

    switch (key) {
      case "h1_drones": {
        // Midnight Eastern European air-defense radar panorama
        a.rect(0, 0, 1, 1, C.navy);
        a.rect(0, 0.72, 1, 0.28, C.charcoal);
        // Flat city skyline on left + Kremlin-like towers
        a.rect(0.02, 0.56, 0.04, 0.22, C.slate);
        a.rect(0.07, 0.44, 0.035, 0.34, C.ink);
        a.poly([[0.07, 0.44], [0.0875, 0.30], [0.105, 0.44]], C.crimson);
        a.rect(0.115, 0.52, 0.055, 0.26, C.slate);
        a.circle(0.142, 0.48, 7, C.goldDark);
        a.rect(0.18, 0.60, 0.06, 0.18, C.ink);
        a.rect(0.25, 0.55, 0.04, 0.23, C.slate);
        // Radar station & sweeping green beam on right-center
        a.poly([[0.58, 0.74], [0.22, 0.08], [0.46, 0.05]], C.emerald, 0.26);
        a.line(0.58, 0.74, 0.32, 0.08, 1.0, C.emeraldBright);
        a.ring(0.58, 0.74, 24, 1.2, C.emeraldBright, 0.55);
        a.ring(0.58, 0.74, 44, 1.0, C.emeraldBright, 0.35);
        a.circle(0.58, 0.74, 9, C.white);
        a.rect(0.555, 0.74, 0.05, 0.16, C.slate);
        // Incoming delta drone silhouettes (flat crisp shapes)
        const drones: Array<[number, number]> = [
          [0.16, 0.20], [0.24, 0.32], [0.31, 0.16], [0.39, 0.28],
          [0.46, 0.14], [0.53, 0.34], [0.64, 0.20], [0.72, 0.36],
        ];
        for (const [du, dv] of drones) {
          a.poly([[du - 0.015, dv + 0.04], [du + 0.016, dv], [du - 0.008, dv - 0.04]], C.skyPale);
          a.line(du - 0.05, dv + 0.07, du - 0.016, dv + 0.01, 0.7, C.crimsonBright, 0.7);
        }
        // Golden interceptor arcs + crisp bursts
        a.line(0.12, 0.72, 0.24, 0.32, 1.2, C.gold);
        a.starburst(0.24, 0.32, 7.5, 3.2, 6, C.gold);
        a.circle(0.24, 0.32, 2.5, C.white);
        a.line(0.56, 0.72, 0.46, 0.16, 1.2, C.gold);
        a.starburst(0.46, 0.16, 8.5, 3.6, 6, C.orange);
        a.circle(0.46, 0.16, 3.0, C.white);
        a.line(0.60, 0.72, 0.64, 0.20, 1.1, C.gold);
        a.starburst(0.64, 0.20, 6.5, 2.8, 6, C.gold);
        // Right callout plaque
        const px = rect.x + rect.w - 134;
        const py = rect.y + 8;
        board.fillRoundRect(px, py, 126, 48, 3, C.ink, 0.92);
        board.strokeRect(px, py, 126, 48, C.crimsonBright, 1.4);
        te.draw("1,246 DRONES", px + 63, py + 7, { size: 13.5, color: C.white, weight: 1.65, align: "center" });
        te.draw("123 NEAR MOSCOW", px + 63, py + 24, { size: 7.8, color: C.goldPale, weight: 1.25, align: "center" });
        te.draw("MOSCOW CLAIM", px + 63, py + 35, { size: 7.4, color: C.crimsonBright, weight: 1.35, align: "center" });
        break;
      }

      case "h2_kunar": {
        // Kunar Afghan mountain valley + school + blast plume + rescue ambulance
        a.rect(0, 0, 1, 0.62, C.skyPale);
        a.poly([[0, 0.64], [0.14, 0.24], [0.30, 0.50], [0.48, 0.18], [0.66, 0.48], [0.85, 0.22], [1, 0.52], [1, 0.66], [0, 0.66]], C.sand);
        a.rect(0, 0.62, 1, 0.38, C.land);
        a.rect(0, 0.78, 1, 0.22, C.landBorder);
        // Terracotta Afghan schoolhouse on left
        a.rect(0.05, 0.38, 0.24, 0.36, C.amber);
        a.rect(0.04, 0.34, 0.26, 0.06, C.goldDark);
        for (let i = 0; i < 4; i++) {
          a.rect(0.075 + i * 0.052, 0.46, 0.032, 0.12, C.paper);
        }
        a.rect(0.15, 0.60, 0.036, 0.14, C.charcoal);
        // Explosives depot blast plume beside school
        a.circle(0.42, 0.44, 15, C.smoke);
        a.circle(0.46, 0.32, 12, C.charcoal);
        a.circle(0.39, 0.36, 10, C.smoke);
        a.starburst(0.42, 0.56, 16, 7.5, 8, C.crimsonBright);
        a.starburst(0.42, 0.58, 10, 4.5, 7, C.gold);
        // Ambulance arriving from right
        a.rect(0.56, 0.56, 0.12, 0.18, C.white);
        a.rect(0.66, 0.61, 0.04, 0.13, C.sky);
        a.rect(0.605, 0.59, 0.012, 0.10, C.crimsonBright);
        a.rect(0.592, 0.625, 0.038, 0.03, C.crimsonBright);
        a.circle(0.59, 0.75, 4, C.ink);
        a.circle(0.675, 0.75, 4, C.ink);
        // Right callout plaque
        const px = rect.x + rect.w - 114;
        const py = rect.y + 6;
        board.fillRoundRect(px, py, 106, 36, 3, C.ink, 0.92);
        board.strokeRect(px, py, 106, 36, C.amber, 1.3);
        te.draw("10 DEAD", px + 53, py + 5, { size: 12.5, color: C.white, weight: 1.65, align: "center" });
        te.draw("110 HURT • KUNAR", px + 53, py + 21, { size: 7.4, color: C.goldPale, weight: 1.3, align: "center" });
        break;
      }

      case "h3_taiwan": {
        // Taipei 101 skyline + ballot box + 22-race tally + PLA aircraft silhouettes
        a.rect(0, 0, 1, 0.76, C.skyPale);
        a.rect(0, 0.76, 1, 0.24, C.navyMid);
        // Taipei skyline + iconic stepped Taipei 101 tower
        a.rect(0.32, 0.52, 0.05, 0.26, C.slate);
        a.rect(0.39, 0.44, 0.04, 0.34, C.navyMid);
        // Taipei 101 bamboo tiers
        for (let t = 0; t < 4; t++) {
          const ty = 0.20 + t * 0.14;
          a.poly([[0.46, ty + 0.14], [0.453, ty], [0.517, ty], [0.51, ty + 0.14]], C.teal);
        }
        a.line(0.485, 0.20, 0.485, 0.05, 1.2, C.teal);
        a.rect(0.54, 0.50, 0.05, 0.28, C.slate);
        a.rect(0.61, 0.58, 0.06, 0.20, C.navyMid);
        // Ballot box on left
        a.rect(0.06, 0.42, 0.16, 0.38, C.white);
        board.strokeRect(a.nx(0.06), a.ny(0.42), a.nw(0.16), a.nh(0.38), C.navy, 1.4);
        a.rect(0.09, 0.47, 0.10, 0.04, C.navy);
        a.poly([[0.105, 0.47], [0.115, 0.14], [0.175, 0.14], [0.165, 0.47]], C.goldPale);
        a.polyline([[0.125, 0.30], [0.138, 0.37], [0.162, 0.22]], 1.2, C.emerald);
        // 22-race tally bar at bottom-left
        a.rect(0.06, 0.84, 0.14, 0.10, C.cobalt);
        a.rect(0.21, 0.84, 0.11, 0.10, C.emeraldBright);
        // 33 PLA jet silhouettes in upper-right sky
        for (const [ju, jv] of [[0.62, 0.20], [0.68, 0.32], [0.73, 0.16]]) {
          a.poly([[ju - 0.02, jv], [ju + 0.02, jv - 0.03], [ju + 0.005, jv + 0.04]], C.charcoal);
        }
        // Right callout plaque
        const px = rect.x + rect.w - 118;
        const py = rect.y + 6;
        board.fillRoundRect(px, py, 110, 36, 3, C.ink, 0.92);
        board.strokeRect(px, py, 110, 36, C.emeraldBright, 1.3);
        te.draw("22 RACES", px + 55, py + 5, { size: 12.2, color: C.white, weight: 1.65, align: "center" });
        te.draw("PROP 22 YES • 33 PLA", px + 55, py + 21, { size: 7.2, color: C.goldPale, weight: 1.3, align: "center" });
        break;
      }

      case "s1_macys": {
        // Macy's 100th NYC parade panorama: skyscrapers + giant balloons + crowd
        a.rect(0, 0, 1, 0.72, C.skyPale);
        a.rect(0, 0.72, 1, 0.28, C.slate);
        // NYC skyline flanking avenue
        const bldgs: Array<[number, number, number]> = [
          [0.02, 0.18, 0.07], [0.10, 0.30, 0.06], [0.18, 0.12, 0.07],
          [0.74, 0.20, 0.07], [0.82, 0.10, 0.07], [0.90, 0.26, 0.08],
        ];
        for (const [bx, by, bw] of bldgs) {
          a.rect(bx, by, bw, 0.72 - by, C.navyMid);
          a.rect(bx + 0.015, by + 0.08, bw - 0.03, 0.08, C.goldPale);
        }
        // Giant parade balloons + tether lines
        a.line(0.38, 0.56, 0.34, 0.88, 0.7, C.charcoal);
        a.line(0.46, 0.56, 0.50, 0.88, 0.7, C.charcoal);
        a.starburst(0.42, 0.38, 12, 5.5, 5, C.crimsonBright);
        a.ellipse(0.60, 0.34, 15, 9, C.gold);
        a.line(0.57, 0.56, 0.55, 0.88, 0.7, C.charcoal);
        a.line(0.63, 0.56, 0.65, 0.88, 0.7, C.charcoal);
        // Festive parade float & crowd dots
        a.rect(0.30, 0.74, 0.40, 0.16, C.white);
        a.rect(0.30, 0.82, 0.40, 0.08, C.cobalt);
        for (let i = 0; i < 12; i++) {
          a.circle(0.28 + i * 0.04, 0.93, 2.2, i % 2 === 0 ? C.crimson : C.gold);
        }
        break;
      }

      case "s2_myanmar": {
        // Moe Bye Shan valley, wedding tent, smoke plume & jet
        a.rect(0, 0, 1, 0.58, C.paperAlt);
        a.poly([[0, 0.60], [0.22, 0.26], [0.46, 0.48], [0.72, 0.20], [1, 0.52], [1, 0.68], [0, 0.68]], C.emerald);
        a.rect(0, 0.64, 1, 0.36, C.land);
        // Festive crimson/gold wedding marquee canopy
        a.poly([[0.22, 0.66], [0.35, 0.44], [0.48, 0.66]], C.crimson);
        a.rect(0.24, 0.66, 0.22, 0.24, C.paper);
        a.rect(0.24, 0.66, 0.22, 0.06, C.gold);
        // Blast smoke plume over canopy
        a.circle(0.47, 0.48, 11, C.charcoal);
        a.circle(0.52, 0.34, 9, C.smoke);
        a.starburst(0.45, 0.64, 9, 4, 6, C.orange);
        // High fighter jet silhouette on right
        a.poly([[0.76, 0.22], [0.85, 0.16], [0.81, 0.30]], C.ink);
        a.line(0.66, 0.30, 0.75, 0.23, 0.8, C.smoke);
        break;
      }

      case "s3_victoria": {
        // Melbourne Flinders St dome + Liberal blue swing bar past red (clear of top-right tag)
        a.rect(0, 0, 1, 0.66, C.skyPale);
        a.rect(0, 0.66, 1, 0.34, C.paperAlt);
        // Flinders St dome + skyline on left
        a.rect(0.08, 0.48, 0.30, 0.28, C.sand);
        a.circle(0.23, 0.45, 10, C.teal);
        a.rect(0.11, 0.56, 0.04, 0.14, C.navy);
        a.rect(0.18, 0.56, 0.04, 0.14, C.navy);
        a.rect(0.25, 0.56, 0.04, 0.14, C.navy);
        a.rect(0.32, 0.56, 0.04, 0.14, C.navy);
        // Coalition swing bars & ballot tick positioned cleanly below top-right tag
        a.rect(0.47, 0.38, 0.36, 0.22, C.cobalt);
        a.rect(0.47, 0.66, 0.20, 0.20, C.crimson);
        a.polyline([[0.86, 0.58], [0.90, 0.72], [0.96, 0.40]], 1.9, C.emerald);
        break;
      }

      case "s4_saudi": {
        // Riyadh desert dusk + Kingdom tower + mid-air missile intercept
        a.rect(0, 0, 1, 0.72, C.navy);
        a.poly([[0, 0.72], [0.28, 0.62], [0.62, 0.70], [1, 0.60], [1, 1], [0, 1]], C.sand);
        // Kingdom Tower notched silhouette on left
        a.rect(0.16, 0.20, 0.07, 0.54, C.slate);
        a.circle(0.195, 0.28, 5, C.navy);
        a.rect(0.08, 0.44, 0.05, 0.30, C.charcoal);
        a.rect(0.25, 0.48, 0.05, 0.26, C.charcoal);
        // Incoming missile from right + Riyadh interceptor from left
        a.line(0.92, 0.38, 0.58, 0.40, 1.6, C.crimsonBright);
        a.line(0.28, 0.68, 0.58, 0.40, 1.5, C.sky);
        a.starburst(0.58, 0.40, 11, 4.5, 7, C.gold);
        a.circle(0.58, 0.40, 3.2, C.white);
        break;
      }

      case "s5_heart": {
        // Jakarta 23-storey robotic heart centre: sleek framed tower + robotic arm + heart & ECG
        a.rect(0, 0, 1, 1, C.navyMid);
        a.rect(0, 0.80, 1, 0.20, C.charcoal);
        // 23-storey modern Jakarta cardiac tower on left with crisp outline & spire
        a.rect(0.12, 0.14, 0.16, 0.70, C.white);
        board.strokeRect(a.nx(0.12), a.ny(0.14), a.nw(0.16), a.nh(0.70), C.slate, 1.2);
        a.line(0.20, 0.14, 0.20, 0.04, 1.2, C.skyPale);
        for (let f = 0; f < 5; f++) {
          a.rect(0.14, 0.20 + f * 0.11, 0.12, 0.05, C.sky);
        }
        a.rect(0.175, 0.72, 0.05, 0.12, C.navy);
        // Red medical cross emblem beside tower
        a.rect(0.325, 0.26, 0.03, 0.32, C.crimsonBright);
        a.rect(0.305, 0.37, 0.07, 0.10, C.crimsonBright);
        // Articulated robotic surgical arm + stylized heart + teal ECG waveform below tag
        a.polyline([[0.45, 0.82], [0.49, 0.36], [0.60, 0.46]], 2.2, C.skyPale);
        a.circle(0.49, 0.36, 3.2, C.gold);
        a.circle(0.60, 0.46, 2.5, C.gold);
        a.circle(0.65, 0.48, 5.8, C.crimsonBright);
        a.circle(0.69, 0.48, 5.8, C.crimsonBright);
        a.poly([[0.625, 0.52], [0.715, 0.52], [0.67, 0.78]], C.crimsonBright);
        a.polyline(
          [[0.74, 0.64], [0.79, 0.64], [0.82, 0.40], [0.85, 0.84], [0.88, 0.58], [0.97, 0.58]],
          1.4,
          C.emeraldBright,
        );
        break;
      }

      case "s6_falklands": {
        // ITLOS ruling + South Atlantic offshore oil rig (shifted left, clear of top-right tag)
        a.rect(0, 0, 1, 0.54, C.skyPale);
        a.rect(0, 0.54, 1, 0.46, C.oceanDeep);
        // Gold Scales of Justice on left
        a.line(0.24, 0.20, 0.24, 0.82, 1.6, C.gold);
        a.line(0.13, 0.30, 0.35, 0.30, 1.5, C.gold);
        a.line(0.15, 0.30, 0.13, 0.58, 0.9, C.gold);
        a.line(0.33, 0.30, 0.35, 0.58, 0.9, C.gold);
        a.rect(0.10, 0.58, 0.07, 0.08, C.gold);
        a.rect(0.31, 0.58, 0.07, 0.08, C.gold);
        a.rect(0.18, 0.82, 0.12, 0.08, C.gold);
        // Offshore oil rig positioned cleanly left of top-right tag
        a.rect(0.51, 0.44, 0.24, 0.12, C.crimson);
        a.rect(0.54, 0.56, 0.03, 0.34, C.slate);
        a.rect(0.69, 0.56, 0.03, 0.34, C.slate);
        a.poly([[0.59, 0.44], [0.63, 0.14], [0.67, 0.44]], C.charcoal);
        a.starburst(0.76, 0.34, 6.2, 2.6, 5, C.orange);
        a.dashed(0.42, 0.84, 0.94, 0.84, 0.9, 5, 4, C.sky);
        break;
      }

      case "s7_laquake": {
        // LA skyline + palms + offshore concentric epicenter rings + seismograph
        a.rect(0, 0, 1, 0.66, C.goldPale);
        a.rect(0, 0.66, 0.55, 0.34, C.land);
        a.rect(0.55, 0.66, 0.45, 0.34, C.cobalt);
        a.rect(0.08, 0.34, 0.06, 0.34, C.navyMid);
        a.rect(0.15, 0.20, 0.07, 0.48, C.slate);
        a.rect(0.23, 0.38, 0.06, 0.30, C.navyMid);
        a.line(0.35, 0.68, 0.37, 0.36, 1.3, C.charcoal);
        a.line(0.37, 0.36, 0.31, 0.42, 1.1, C.emerald);
        a.line(0.37, 0.36, 0.43, 0.42, 1.1, C.emerald);
        a.ring(0.78, 0.66, 14, 1.5, C.crimsonBright);
        a.ring(0.78, 0.66, 8.5, 1.5, C.crimson);
        a.circle(0.78, 0.66, 3.2, C.gold);
        a.polyline(
          [[0.40, 0.44], [0.47, 0.44], [0.51, 0.18], [0.55, 0.64], [0.59, 0.22], [0.63, 0.56], [0.67, 0.44], [0.95, 0.44]],
          1.3,
          C.crimson,
        );
        break;
      }

      case "s9_blacksea": {
        // Black Sea grain cargo ship sailing along safe shipping lane
        a.rect(0, 0, 1, 0.54, C.skyPale);
        a.rect(0, 0.54, 1, 0.46, C.cobalt);
        a.dashed(0.04, 0.85, 0.96, 0.85, 1.1, 6, 4, C.gold);
        a.poly([[0.20, 0.56], [0.73, 0.56], [0.68, 0.76], [0.24, 0.76]], C.crimson);
        a.rect(0.22, 0.32, 0.10, 0.24, C.white);
        a.rect(0.24, 0.38, 0.06, 0.06, C.navy);
        a.rect(0.25, 0.22, 0.035, 0.10, C.navy);
        a.ellipse(0.43, 0.54, 16, 6, C.gold);
        a.ellipse(0.57, 0.54, 16, 6, C.gold);
        // Wheat sheaf positioned cleanly below top-right tag
        a.line(0.86, 0.86, 0.86, 0.46, 1.4, C.gold);
        a.line(0.86, 0.68, 0.81, 0.56, 1.2, C.gold);
        a.line(0.86, 0.68, 0.91, 0.56, 1.2, C.gold);
        a.line(0.86, 0.54, 0.82, 0.45, 1.2, C.gold);
        a.line(0.86, 0.54, 0.90, 0.45, 1.2, C.gold);
        break;
      }

      case "s10_thai": {
        // Border hills + hillside quarry + winding teal river + red BAN over chemical drum
        a.rect(0, 0, 1, 0.48, C.skyPale);
        a.poly([[0, 0.50], [0.24, 0.18], [0.54, 0.46], [0.80, 0.22], [1, 0.48], [1, 1], [0, 1]], C.emerald);
        // Terraced quarry & amber runoff stopped at border
        a.poly([[0.12, 0.68], [0.24, 0.42], [0.34, 0.68]], C.sand);
        a.line(0.28, 0.62, 0.42, 0.62, 1.8, C.orange);
        a.poly([[0.22, 1], [0.42, 0.58], [0.70, 0.54], [0.94, 1]], C.teal);
        a.rect(0.46, 0.28, 0.09, 0.48, C.gold);
        a.rect(0.46, 0.46, 0.09, 0.12, C.charcoal);
        a.ring(0.505, 0.52, 13.5, 2.3, C.crimsonBright);
        a.line(0.465, 0.28, 0.545, 0.76, 1.9, C.crimsonBright);
        break;
      }

      case "s12_somalia": {
        // Sunlit Somalia clinic tent + vaccine cooler + oral polio dropper
        a.rect(0, 0, 1, 0.62, C.goldPale);
        a.rect(0, 0.62, 1, 0.38, C.sand);
        a.poly([[0.09, 0.52], [0.26, 0.20], [0.43, 0.52]], C.white);
        a.rect(0.12, 0.52, 0.28, 0.34, C.paper);
        board.strokeRect(a.nx(0.12), a.ny(0.52), a.nw(0.28), a.nh(0.34), C.landBorder, 1);
        a.rect(0.245, 0.32, 0.03, 0.34, C.teal);
        a.rect(0.21, 0.44, 0.10, 0.10, C.teal);
        a.rect(0.52, 0.48, 0.18, 0.36, C.cobalt);
        a.rect(0.51, 0.42, 0.20, 0.08, C.white);
        board.strokeRect(a.nx(0.51), a.ny(0.42), a.nw(0.20), a.nh(0.08), C.cobalt, 0.8);
        a.rect(0.58, 0.58, 0.06, 0.16, C.skyPale);
        a.line(0.84, 0.38, 0.84, 0.62, 2.0, C.navyMid);
        a.circle(0.84, 0.78, 4.5, C.teal);
        break;
      }

      case "s13_algeria": {
        // Algiers dusk arches + unobstructed crescent moon + ballot box
        a.rect(0, 0, 1, 0.68, C.navyMid);
        a.rect(0, 0.68, 1, 0.32, C.sand);
        a.rect(0.06, 0.30, 0.40, 0.46, C.white);
        for (let i = 0; i < 3; i++) {
          const ux = 0.11 + i * 0.125;
          a.circle(ux + 0.032, 0.52, 6.8, C.navy);
          a.rect(ux, 0.52, 0.065, 0.24, C.navy);
        }
        // Crescent moon clearly visible in night sky left of top-right tag
        a.circle(0.52, 0.28, 6.2, C.goldPale);
        a.circle(0.54, 0.25, 5.2, C.navyMid);
        // Emerald-accented ballot box + ballot on right
        a.rect(0.62, 0.46, 0.20, 0.38, C.white);
        a.rect(0.62, 0.72, 0.20, 0.12, C.emerald);
        a.rect(0.66, 0.50, 0.12, 0.04, C.navy);
        a.rect(0.68, 0.22, 0.08, 0.28, C.goldPale);
        break;
      }

      case "s14_bitcoin": {
        // Dark financial ticker canvas + $60K dashed line + red candlestick drop + orange BTC coin
        a.rect(0, 0, 1, 1, C.ink);
        a.dashed(0.28, 0.46, 0.96, 0.46, 0.9, 5, 3, C.gold);
        a.circle(0.16, 0.50, 12.5, C.orange);
        a.ring(0.16, 0.50, 10.5, 1.0, C.goldPale);
        te.draw("B", a.nx(0.16), a.ny(0.50) - 6.5, { size: 13.5, color: C.white, weight: 1.7, align: "center" });
        const candles: Array<[number, number, number, RGB]> = [
          [0.40, 0.22, 0.20, C.emeraldBright],
          [0.48, 0.18, 0.22, C.emeraldBright],
          [0.56, 0.28, 0.22, C.crimsonBright],
          [0.64, 0.36, 0.24, C.crimsonBright],
          [0.72, 0.46, 0.26, C.crimsonBright],
          [0.80, 0.54, 0.24, C.crimsonBright],
          [0.88, 0.62, 0.22, C.crimsonBright],
        ];
        for (const [cu, top, h, col] of candles) {
          a.line(cu, Math.max(0.10, top - 0.08), cu, Math.min(0.94, top + h + 0.08), 0.8, col);
          a.rect(cu - 0.022, top, 0.044, h, col);
        }
        te.draw("$60K", a.nx(0.25), a.ny(0.53), { size: 7.4, color: C.goldPale, weight: 1.35 });
        break;
      }
    }
  });
}

// ============================================================================
// WORLD MAP VECTOR CONTINENTS + 15 NUMBERED PINS (1..15)
// ============================================================================
const CONTINENTS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  // North America
  [[-166, 65], [-140, 70], [-95, 70], [-78, 62], [-56, 52], [-66, 44], [-75, 36], [-81, 25], [-90, 29], [-98, 26], [-96, 18], [-84, 10], [-78, 8], [-86, 14], [-104, 19], [-116, 32], [-125, 48], [-146, 60]],
  // Greenland
  [[-52, 60], [-42, 60], [-20, 72], [-34, 80], [-56, 76]],
  // South America
  [[-78, 10], [-62, 10], [-50, 1], [-35, -6], [-40, -22], [-54, -34], [-65, -42], [-68, -55], [-74, -52], [-72, -32], [-71, -18], [-81, -5]],
  // Europe (mainland + Scandinavia)
  [[-9, 37], [4, 43], [16, 41], [24, 38], [30, 46], [42, 47], [58, 56], [56, 68], [30, 70], [18, 69], [6, 60], [10, 54], [2, 51], [-5, 48], [-9, 43]],
  // Great Britain
  [[-5, 50], [2, 51], [0, 58], [-5, 57]],
  // Africa
  [[-17, 15], [-10, 34], [10, 37], [32, 31], [43, 12], [51, 11], [41, -3], [40, -16], [33, -26], [26, -34], [18, -34], [12, -16], [9, 4], [-8, 5]],
  // Madagascar
  [[44, -25], [49, -13], [50, -16], [47, -25]],
  // Asia + Middle East + India + SE Asia
  [[30, 42], [36, 36], [35, 30], [43, 13], [56, 22], [60, 25], [68, 24], [77, 8], [86, 20], [92, 22], [98, 16], [101, 2], [104, 10], [109, 13], [108, 21], [121, 25], [122, 32], [120, 40], [130, 42], [142, 54], [162, 60], [178, 66], [140, 72], [96, 74], [60, 70], [42, 47]],
  // Japan
  [[130, 32], [140, 36], [144, 44], [140, 43], [132, 35]],
  // Taiwan
  [[120.2, 22.0], [121.8, 22.4], [122.0, 25.3], [120.8, 25.0]],
  // Indonesia (Sumatra + Java + Borneo)
  [[95, 5], [105, -5], [115, -8], [106, -7], [96, 2]],
  [[109, 2], [118, 5], [118, -3], [110, -3]],
  // Australia
  [[114, -22], [130, -12], [142, -11], [153, -26], [149, -38], [136, -35], [115, -34]],
  // New Zealand
  [[167, -46], [174, -36], [178, -38], [171, -46]],
];

function projectLonLat(lon: number, lat: number, mapRect: Rect): [number, number] {
  const minLon = -152;
  const maxLon = 178;
  const minLat = -62;
  const maxLat = 74;
  const u = (lon - minLon) / (maxLon - minLon);
  const v = (maxLat - lat) / (maxLat - minLat);
  return [mapRect.x + u * mapRect.w, mapRect.y + v * mapRect.h];
}

function drawWorldMapWithPins(board: PixelBoard, te: TextEngine, mapRect: Rect): void {
  board.fillRect(mapRect.x, mapRect.y, mapRect.w, mapRect.h, C.ocean);
  board.withClip(mapRect, () => {
    // Subtle flat lat/lon gridlines (every 30 deg lat, 60 deg lon)
    for (const lat of [-30, 0, 30, 60]) {
      const [, gy] = projectLonLat(0, lat, mapRect);
      board.fillRect(mapRect.x, Math.round(gy), mapRect.w, 1, C.skyPale);
    }
    for (const lon of [-120, -60, 0, 60, 120]) {
      const [gx] = projectLonLat(lon, 0, mapRect);
      board.fillRect(Math.round(gx), mapRect.y, 1, mapRect.h, C.skyPale);
    }
    // Flat vector continents
    for (const poly of CONTINENTS) {
      const pts = poly.map(([lon, lat]) => projectLonLat(lon, lat, mapRect));
      board.fillPolygon(pts, C.land);
      board.drawPolyline(pts, 0.55, C.landBorder, 1, true);
    }
    // 15 numbered scene pins (1..15)
    const allScenes: Array<{ pin: number; lon: number; lat: number; hero: boolean }> = [
      ...HERO_DECK.map((h) => ({ pin: h.pin, lon: h.lon, lat: h.lat, hero: true })),
      ...FEATURED_DECK.map((f) => ({ pin: f.pin, lon: f.lon, lat: f.lat, hero: false })),
    ];
    for (const s of allScenes) {
      const [px, py] = projectLonLat(s.lon, s.lat, mapRect);
      const r = s.hero ? 6.0 : 5.3;
      board.fillCircle(px, py, r + 1.1, C.white);
      board.fillCircle(px, py, r, s.hero ? C.crimson : C.navy);
      const label = String(s.pin);
      te.draw(label, px, py - (s.hero ? 3.5 : 3.2), {
        size: label.length > 1 ? 6.2 : 7.0,
        color: C.white,
        weight: 1.55,
        align: "center",
        tracking: 0.02,
      });
    }
  });
  board.strokeRect(mapRect.x, mapRect.y, mapRect.w, mapRect.h, C.rule, 1);
}

// ============================================================================
// UI HELPERS (Pills, Pin Badges, Eyebrows)
// ============================================================================
function drawTierPill(
  board: PixelBoard,
  te: TextEngine,
  tier: Tier,
  rightX: number,
  topY: number,
  compact = false,
): number {
  const label = compact ? TIER_SHORT[tier] : tier;
  const fontSize = compact ? 6.2 : 6.7;
  const padX = compact ? 4 : 5;
  const textW = te.measure(label, fontSize, 0.06, 1.0);
  const pillW = Math.ceil(textW + padX * 2);
  const pillH = compact ? 10 : 11;
  const x = Math.round(rightX - pillW);
  board.fillRoundRect(x, topY, pillW, pillH, 2.5, TIER_COLORS[tier]);
  te.draw(label, x + pillW * 0.5, topY + (compact ? 1.8 : 2.1), {
    size: fontSize,
    color: C.white,
    weight: 1.45,
    tracking: 0.06,
    align: "center",
  });
  return pillW;
}

function drawPinCircle(board: PixelBoard, te: TextEngine, pin: number, cx: number, cy: number, hero = false): void {
  const r = hero ? 6.2 : 5.8;
  board.fillCircle(cx, cy, r + 1, C.white);
  board.fillCircle(cx, cy, r, hero ? C.crimson : C.navy);
  const s = String(pin);
  te.draw(s, cx, cy - 3.4, {
    size: s.length > 1 ? 6.4 : 7.2,
    color: C.white,
    weight: 1.55,
    align: "center",
    tracking: 0.02,
  });
}

// ============================================================================
// MAIN BROADSHEET RENDERER (1024 x 1024)
// ============================================================================
function renderBroadsheet(tally: EditionTally): { board: PixelBoard; te: TextEngine } {
  const board = new PixelBoard(W, H, C.paper);
  const te = new TextEngine(board);

  // --------------------------------------------------------------------------
  // BAND 1 — MASTHEAD (y = 0..61) + BAND 2 — UTC TIMELINE (y = 62..78)
  // --------------------------------------------------------------------------
  // Top thin navy bar (y = 0..16)
  board.fillRect(0, 0, W, 16, C.navy);
  te.draw("THE WORLD IN ONE DAY", MARGIN, 3.5, {
    size: 9.2,
    color: C.white,
    weight: 1.65,
    tracking: 0.1,
  });
  const mastStats = `${tally.stories} STORIES • ${tally.regions} REGIONS • ${tally.beats} BEATS • ${tally.scenes} SCENES • ${tally.sourced}/${tally.stories} SOURCED`;
  te.draw(mastStats, W - MARGIN, 4.0, {
    size: 8.1,
    color: C.goldPale,
    weight: 1.3,
    tracking: 0.06,
    align: "right",
  });

  // Giant archival gold date banner (y = 16..46)
  board.fillRect(0, 16, W, 30, C.gold);
  board.fillRect(0, 45, W, 1, C.goldDark);
  te.draw("SATURDAY, 28 NOVEMBER 2026", W * 0.5, 20.5, {
    size: 21.5,
    color: C.ink,
    weight: 1.78,
    tracking: 0.09,
    sx: 1.02,
    align: "center",
  });

  // Italic editorial deck line (y = 46..61)
  board.fillRect(0, 46, W, 15, C.white);
  board.fillRect(0, 61, W, 1, C.rule);
  te.draw(
    "Taiwan and Victoria vote, a blast beside an Afghan school kills 10, Russia claims 1,246 drones downed",
    W * 0.5,
    49.5,
    {
      size: 8.6,
      color: C.inkMid,
      weight: 1.2,
      tracking: 0.045,
      italic: true,
      align: "center",
    },
    CONTENT_W,
  );

  // Slim UTC timeline strip (y = 62..78)
  board.fillRect(0, 62, W, 16, C.paperAlt);
  board.fillRect(0, 78, W, 1, C.rule);
  let tx = MARGIN;
  tx += te.draw("SATURDAY IN UTC", tx, 66.2, {
    size: 8.0,
    color: C.crimson,
    weight: 1.55,
    tracking: 0.06,
  });
  tx += 12;
  for (let i = 0; i < UTC_NODES.length; i++) {
    const node = UTC_NODES[i];
    if (i > 0) {
      tx += te.draw(" • ", tx, 66.2, { size: 8.0, color: C.muted, weight: 1.1 });
    }
    tx += te.draw(node.time + " ", tx, 66.2, { size: 8.0, color: C.crimson, weight: 1.5 });
    tx += te.draw(node.label, tx, 66.2, { size: 8.0, color: C.ink, weight: 1.15 });
  }

  // --------------------------------------------------------------------------
  // BAND 3 — DOMINANT LEAD HERO H1 (~62%) + WORLD MAP WITH 15 PINS (~38%)
  // y = 87..245 (h = 158)
  // --------------------------------------------------------------------------
  const b3Y = 87;
  const b3H = 158;
  const h1W = 610;
  const mapColX = MARGIN + h1W + 10;
  const mapColW = CONTENT_W - h1W - 10; // 372

  // --- HERO H1 ---
  const h1 = HERO_DECK[0];
  board.fillRect(MARGIN, b3Y, h1W, b3H, C.white);
  board.strokeRect(MARGIN, b3Y, h1W, b3H, C.rule, 1);
  board.fillRect(MARGIN, b3Y, h1W, 3, h1.accent);

  const h1InX = MARGIN + 7;
  const h1InW = h1W - 14; // 596
  // Eyebrow row
  drawPinCircle(board, te, h1.pin, h1InX + 6, b3Y + 11, true);
  te.draw(`${h1.region} • ${h1.beat.toUpperCase()} — ${h1.source}`, h1InX + 16, b3Y + 7.2, {
    size: 8.0,
    color: C.inkMid,
    weight: 1.35,
    tracking: 0.05,
  });
  drawTierPill(board, te, h1.tier, MARGIN + h1W - 7, b3Y + 5.5, false);

  // H1 Panoramic illustration (596 x 64)
  const h1Art: Rect = { x: h1InX, y: b3Y + 20, w: h1InW, h: 64 };
  drawPanoramicArt(board, te, h1Art, h1.artKey);
  board.strokeRect(h1Art.x, h1Art.y, h1Art.w, h1Art.h, C.rule, 1);

  // H1 Dominant Headline
  te.drawHeadlineFit(h1.headline, h1InX, b3Y + 89, h1InW, 21.5, 18.0, C.ink, 1.72, 0.072, 1.01);

  // H1 Dek
  te.draw(h1.dek, h1InX, b3Y + 116, { size: 8.7, color: C.inkMid, weight: 1.15, tracking: 0.04 }, h1InW);

  // H1 Attributed WHY callout bar
  const h1WhyY = b3Y + 132;
  board.fillRect(h1InX, h1WhyY, h1InW, 19, C.whyBg);
  board.fillRect(h1InX, h1WhyY, 3, 19, C.gold);
  const wLabel = te.draw("WHY: ", h1InX + 7, h1WhyY + 5.2, {
    size: 8.5,
    color: C.goldDark,
    weight: 1.6,
    tracking: 0.05,
  });
  te.draw(h1.why, h1InX + 7 + wLabel, h1WhyY + 5.2, {
    size: 8.5,
    color: C.ink,
    weight: 1.2,
    tracking: 0.04,
  }, h1InW - 12 - wLabel);

  // --- RIGHT COLUMN: WORLD MAP + 15 PIN INDEX ---
  board.fillRect(mapColX, b3Y, mapColW, b3H, C.white);
  board.strokeRect(mapColX, b3Y, mapColW, b3H, C.rule, 1);
  board.fillRect(mapColX, b3Y, mapColW, 3, C.navy);

  te.draw("WHERE IT HAPPENED", mapColX + 7, b3Y + 6.5, {
    size: 8.2,
    color: C.crimson,
    weight: 1.6,
    tracking: 0.06,
  });
  te.draw("pins = picture numbers", mapColX + mapColW - 7, b3Y + 7.0, {
    size: 7.4,
    color: C.muted,
    weight: 1.15,
    align: "right",
  });

  const mapRect: Rect = { x: mapColX + 7, y: b3Y + 18, w: mapColW - 14, h: 87 };
  drawWorldMapWithPins(board, te, mapRect);

  // Compact 15-pin index below map (3 aligned columns x 5 rows = zero overlap, crisp legibility)
  const pinItems: Array<{ pin: number; label: string }> = [
    ...HERO_DECK.map((h) => ({ pin: h.pin, label: h.pinLabel })),
    ...FEATURED_DECK.map((f) => ({ pin: f.pin, label: f.pinLabel })),
  ];
  const idxY = b3Y + 109;
  const colW = (mapColW - 14) / 3;
  for (let i = 0; i < pinItems.length; i++) {
    const col = Math.floor(i / 5);
    const row = i % 5;
    const ix = mapColX + 7 + col * colW;
    const iy = idxY + row * 9.4;
    const p = pinItems[i];
    const numW = te.draw(String(p.pin), ix, iy, {
      size: 7.2,
      color: p.pin <= 3 ? C.crimson : C.navy,
      weight: 1.6,
      tracking: 0.03,
    });
    te.draw(p.label, ix + numW + 3.5, iy, {
      size: 7.2,
      color: C.inkMid,
      weight: 1.15,
      tracking: 0.03,
    }, colW - numW - 5);
  }

  // --------------------------------------------------------------------------
  // BAND 4 — HEROES H2 & H3 SIDE BY SIDE (~50% each)
  // y = 253..383 (h = 130)
  // --------------------------------------------------------------------------
  const b4Y = 253;
  const b4H = 130;
  const halfW = (CONTENT_W - 10) / 2; // 491

  for (let idx = 0; idx < 2; idx++) {
    const h = HERO_DECK[idx + 1];
    const cx = MARGIN + idx * (halfW + 10);
    board.fillRect(cx, b4Y, halfW, b4H, C.white);
    board.strokeRect(cx, b4Y, halfW, b4H, C.rule, 1);
    board.fillRect(cx, b4Y, halfW, 3, h.accent);

    const inX = cx + 7;
    const inW = halfW - 14; // 477
    drawPinCircle(board, te, h.pin, inX + 6, b4Y + 11, true);
    te.draw(`${h.region} • ${h.beat.toUpperCase()} — ${h.source}`, inX + 16, b4Y + 7.2, {
      size: 7.8,
      color: C.inkMid,
      weight: 1.35,
      tracking: 0.05,
    });
    drawTierPill(board, te, h.tier, cx + halfW - 7, b4Y + 5.5, false);

    // Panoramic art (477 x 46)
    const artR: Rect = { x: inX, y: b4Y + 20, w: inW, h: 46 };
    drawPanoramicArt(board, te, artR, h.artKey);
    board.strokeRect(artR.x, artR.y, artR.w, artR.h, C.rule, 1);

    // Headline (single huge crisp line)
    te.drawHeadlineFit(h.headline, inX, b4Y + 70, inW, 19.2, 16.5, C.ink, 1.72, 0.072, 1.01);

    // Dek (1 clean line)
    te.draw(h.dek, inX, b4Y + 94, { size: 7.8, color: C.inkMid, weight: 1.15, tracking: 0.035 }, inW);

    // Attributed WHY bar
    const whyY = b4Y + 107;
    board.fillRect(inX, whyY, inW, 17, C.whyBg);
    board.fillRect(inX, whyY, 3, 17, C.gold);
    const wl = te.draw("WHY: ", inX + 6, whyY + 4.4, {
      size: 7.9,
      color: C.goldDark,
      weight: 1.6,
      tracking: 0.045,
    });
    te.draw(h.why, inX + 6 + wl, whyY + 4.4, {
      size: 7.9,
      color: C.ink,
      weight: 1.2,
      tracking: 0.035,
    }, inW - 10 - wl);
  }

  // --------------------------------------------------------------------------
  // BAND 5 — FEATURED SCENES: 12 SCENES IN 3 COLUMNS x 4 ROWS
  // y = 391..775 (h = 384)
  // --------------------------------------------------------------------------
  const b5Y = 391;
  board.fillRect(MARGIN, b5Y + 11, CONTENT_W, 1, C.ink);
  te.draw("WORLD DISPATCHES — 12 ILLUSTRATED SCENES (15 TOTAL WITH HEROES)", MARGIN, b5Y + 1, {
    size: 8.2,
    color: C.ink,
    weight: 1.6,
    tracking: 0.07,
  });
  te.draw("NUMBERS MATCH MAP PINS • KEY STORIES INCLUDE WHY CONTEXT", W - MARGIN, b5Y + 1.5, {
    size: 7.4,
    color: C.muted,
    weight: 1.2,
    tracking: 0.05,
    align: "right",
  });

  const gridY = b5Y + 15; // 406
  const gapX = 9;
  const gapY = 8;
  const cardW = (CONTENT_W - gapX * 2) / 3; // 324.67 -> use exact rounded spans
  const cardH = 86; // 4*86 + 3*8 = 368 -> ends at 774

  for (let i = 0; i < FEATURED_DECK.length; i++) {
    const s = FEATURED_DECK[i];
    const col = i % 3;
    const row = Math.floor(i / 3);
    const cx = Math.round(MARGIN + col * (cardW + gapX));
    const cw = col === 2 ? W - MARGIN - cx : Math.round(cardW);
    const cy = gridY + row * (cardH + gapY);

    board.fillRect(cx, cy, cw, cardH, C.white);
    board.strokeRect(cx, cy, cw, cardH, C.rule, 1);

    // Top full-width panoramic editorial illustration (cw x 35)
    const artR: Rect = { x: cx + 1, y: cy + 1, w: cw - 2, h: 35 };
    drawPanoramicArt(board, te, artR, s.artKey);
    board.fillRect(cx + 1, cy + 36, cw - 2, 1, C.rule);

    // Pin number badge in top-left of art + compact dark region/beat tag in top-right of art
    drawPinCircle(board, te, s.pin, cx + 10, cy + 10, false);
    const tagTxt = `${s.region} • ${s.beat.toUpperCase()}`;
    const tagW = Math.ceil(te.measure(tagTxt, 6.2, 0.05, 1.0) + 8);
    board.fillRect(cx + cw - tagW - 3, cy + 3, tagW, 10.5, C.ink, 0.84);
    te.draw(tagTxt, cx + cw - tagW * 0.5 - 3, cy + 5.1, {
      size: 6.2,
      color: C.white,
      weight: 1.35,
      tracking: 0.05,
      align: "center",
    });

    // Crisp uncondensed ALL CAPS Headline (single line, engineered for 15/15 NYAMAN at 300px)
    const inX = cx + 6;
    const inW = cw - 12; // ~312
    te.drawHeadlineFit(s.headline, inX, cy + 39.2, inW, 17.2, 15.2, C.ink, 1.7, 0.068, 1.01);

    // Subline (clean vertical breathing room below headline; wraps safely if needed)
    te.drawWrapped(s.subline, inX, cy + 61.2, inW, 2, 1.16, {
      size: 7.6,
      color: C.inkMid,
      weight: 1.15,
      tracking: 0.03,
    });

    // Bottom source + tier badge row
    const botY = cy + cardH - 12.5;
    const pillW = drawTierPill(board, te, s.tier, cx + cw - 5, botY, false);
    te.draw(`— ${s.source}`, inX, botY + 2.0, {
      size: 7.2,
      color: C.muted,
      weight: 1.25,
      tracking: 0.035,
    }, inW - pillW - 5);
  }

  // --------------------------------------------------------------------------
  // BAND 6 — WIRE BRIEFS: 25 STORIES IN 3 CLEAN COLUMNS (NO BOXY BORDERS)
  // y = 783..907 (h = 124)
  // --------------------------------------------------------------------------
  const b6Y = 783;
  board.fillRect(MARGIN, b6Y + 11, CONTENT_W, 1, C.ink);
  te.draw("ALSO ON SATURDAY — 25 MORE STORIES, EACH WITH ITS SOURCE", MARGIN, b6Y + 1, {
    size: 8.2,
    color: C.crimson,
    weight: 1.65,
    tracking: 0.065,
  });
  te.draw("3-COLUMN WIRE • SOURCE & BADGE ON EVERY LINE", W - MARGIN, b6Y + 1.5, {
    size: 7.3,
    color: C.muted,
    weight: 1.2,
    tracking: 0.05,
    align: "right",
  });

  const wireY = b6Y + 14; // 797
  const wireRowH = 12.1; // 9 rows = 108.9 -> ends at 905.9
  const wireColGap = 12;
  const wireColW = (CONTENT_W - wireColGap * 2) / 3; // 322.67
  const colCounts = [9, 8, 8];
  let wireIdx = 0;

  for (let col = 0; col < 3; col++) {
    const colX = Math.round(MARGIN + col * (wireColW + wireColGap));
    const cw = col === 2 ? W - MARGIN - colX : Math.round(wireColW);
    if (col > 0) {
      board.fillRect(colX - Math.floor(wireColGap / 2), wireY + 1, 1, Math.round(9 * wireRowH) - 2, C.rule);
    }
    const count = colCounts[col];
    for (let r = 0; r < count; r++) {
      const w = WIRE_DECK[wireIdx++];
      const ry = wireY + r * wireRowH;
      if (r > 0) {
        board.fillRect(colX, Math.round(ry), cw, 1, C.ruleLight);
      }
      board.fillCircle(colX + 3, ry + 6.2, 2.0, BEAT_COLORS[w.beat]);
      const pillW = drawTierPill(board, te, w.tier, colX + cw, ry + 1.2, true);
      const availW = cw - pillW - 10;
      let sz = 6.7;
      const srcTxt = `  ${w.source}`;
      while (sz > 5.4 && te.measure(w.headline, sz, 0.028, 1.0) + te.measure(srcTxt, sz * 0.9, 0.024, 1.0) > availW) {
        sz -= 0.15;
      }
      const hw = te.draw(w.headline, colX + 8, ry + 2.8, {
        size: sz,
        color: C.ink,
        weight: 1.32,
        tracking: 0.028,
      }, availW);
      te.draw(srcTxt, colX + 8 + hw, ry + 3.1, {
        size: sz * 0.9,
        color: C.muted,
        weight: 1.08,
        tracking: 0.024,
      }, availW - hw + 1);
    }
  }

  // --------------------------------------------------------------------------
  // BAND 7 — FOOTER: DATE CHECK + 12-REGION TABLE + 4-TIER LEGEND + BEATS + COLOPHON
  // y = 914..1024 (h = 110)
  // --------------------------------------------------------------------------
  const b7Y = 914;
  const footTopH = 76; // y = 914..990
  const leftFootW = 636;
  const rightFootX = MARGIN + leftFootW + 10;
  const rightFootW = CONTENT_W - leftFootW - 10; // 346

  // Left Footer Box: DATE CHECK (11 exclusions) + 4-Tier Badge Legend
  board.fillRect(MARGIN, b7Y, leftFootW, footTopH, C.white);
  board.strokeRect(MARGIN, b7Y, leftFootW, footTopH, C.rule, 1);
  board.fillRect(MARGIN, b7Y, 3, footTopH, C.crimson);

  const fx = MARGIN + 8;
  const fw = leftFootW - 14;
  board.fillRoundRect(fx, b7Y + 4, 62, 10, 2, C.crimson);
  te.draw("DATE CHECK", fx + 31, b7Y + 5.8, { size: 6.5, color: C.white, weight: 1.55, align: "center" });
  te.draw("SATURDAY 28 NOV 2026 ONLY — 11 NON-SATURDAY EXCLUDED", fx + 67, b7Y + 5.8, {
    size: 7.0,
    color: C.ink,
    weight: 1.45,
    tracking: 0.04,
  });

  const preLine1 = `PRE-28 OUT (8): ${EXCLUDED_PRE28.slice(0, 4).join(" • ")}`;
  const preLine2 = EXCLUDED_PRE28.slice(4).join(" • ");
  te.draw(preLine1, fx, b7Y + 17.5, { size: 6.6, color: C.inkMid, weight: 1.08, tracking: 0.025 }, fw);
  te.draw(preLine2, fx, b7Y + 27.0, { size: 6.6, color: C.inkMid, weight: 1.08, tracking: 0.025 }, fw);

  const sunLabelW = te.draw("SUN 29 OUT (3): ", fx, b7Y + 36.5, {
    size: 6.6,
    color: C.crimson,
    weight: 1.4,
    tracking: 0.025,
  });
  te.draw(EXCLUDED_SUN29.join(" • "), fx + sunLabelW, b7Y + 36.5, {
    size: 6.6,
    color: C.inkMid,
    weight: 1.08,
    tracking: 0.025,
  }, fw - sunLabelW);

  board.fillRect(fx, b7Y + 46.5, fw, 1, C.ruleLight);

  const legendItems: Array<{ tier: Tier; def: string }> = [
    { tier: "OFFICIAL", def: "govt / court / UN agency directly cited" },
    { tier: "CONFIRMED", def: "2+ independent news sources on card" },
    { tier: "REPORTED", def: "single newsroom / witness source" },
    { tier: "CLAIM", def: "one-side statement, headline hedged" },
  ];
  for (let i = 0; i < 4; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const lx = fx + col * 314;
    const ly = b7Y + 50.0 + row * 12.2;
    const item = legendItems[i];
    const lbl = `${item.tier} (${TIER_SHORT[item.tier]})`;
    const pw = Math.ceil(te.measure(lbl, 6.0, 0.04, 1.0) + 7);
    board.fillRoundRect(lx, ly, pw, 9.5, 2, TIER_COLORS[item.tier]);
    te.draw(lbl, lx + pw * 0.5, ly + 1.8, { size: 6.0, color: C.white, weight: 1.45, align: "center" });
    te.draw(item.def, lx + pw + 5, ly + 1.8, {
      size: 6.5,
      color: C.inkMid,
      weight: 1.1,
      tracking: 0.025,
    }, 310 - pw - 8);
  }

  // Right Footer Box: Compact 12-Region Table (2 cols x 6 rows)
  board.fillRect(rightFootX, b7Y, rightFootW, footTopH, C.white);
  board.strokeRect(rightFootX, b7Y, rightFootW, footTopH, C.rule, 1);
  board.fillRect(rightFootX, b7Y, rightFootW, 13, C.navy);
  te.draw("12 REGIONS", rightFootX + 7, b7Y + 3.2, { size: 7.0, color: C.white, weight: 1.55, tracking: 0.06 });
  te.draw(`${tally.stories} STORIES`, rightFootX + rightFootW - 7, b7Y + 3.2, {
    size: 7.0,
    color: C.goldPale,
    weight: 1.4,
    align: "right",
  });

  const regColW = (rightFootW - 14) / 2;
  const regRowH = 9.9;
  for (let i = 0; i < REGION_ORDER.length; i++) {
    const col = Math.floor(i / 6);
    const row = i % 6;
    const rx = rightFootX + 7 + col * (regColW + 4);
    const ry = b7Y + 15.5 + row * regRowH;
    if (row % 2 === 1) {
      board.fillRect(rx - 2, ry - 0.5, regColW - 2, regRowH, C.paper);
    }
    const reg = REGION_ORDER[i];
    te.draw(reg, rx + 2, ry + 1.6, { size: 6.7, color: C.ink, weight: 1.35, tracking: 0.04 });
    te.draw(String(tally.regionCounts[reg]), rx + regColW - 6, ry + 1.6, {
      size: 6.7,
      color: C.cobalt,
      weight: 1.6,
      align: "right",
    });
  }
  board.fillRect(rightFootX + Math.round(rightFootW * 0.5), b7Y + 15, 1, 59, C.ruleLight);

  // Beat Summary single-line strip (y = 992..1006)
  board.fillRect(MARGIN, 992, CONTENT_W, 14, C.paperAlt);
  board.strokeRect(MARGIN, 992, CONTENT_W, 14, C.rule, 1);
  const beatStr = BEAT_ORDER.map((b) => `${b} ${tally.beatCounts[b]}`).join(" • ");
  const beatHdrW = te.draw(`BEATS (${tally.beats}, MAX ${tally.maxBeatPct.toFixed(1)}%): `, MARGIN + 7, 995.8, {
    size: 6.9,
    color: C.navy,
    weight: 1.55,
    tracking: 0.04,
  });
  te.draw(beatStr, MARGIN + 7 + beatHdrW, 995.8, {
    size: 6.9,
    color: C.inkMid,
    weight: 1.15,
    tracking: 0.03,
  }, CONTENT_W - 14 - beatHdrW);

  // Closing Colophon Dark Navy Bar (y = 1008..1024)
  board.fillRect(0, 1008, W, 16, C.navy);
  const colophon =
    `THE WORLD IN ONE DAY — SATURDAY, 28 NOVEMBER 2026 • ${tally.stories} STORIES • ${tally.regions} REGIONS • ` +
    `${tally.scenes} SCENES • ${tally.beats} BEATS • ${tally.tiers.OFFICIAL} OFF • ${tally.tiers.CONFIRMED} CONF • ` +
    `${tally.tiers.REPORTED} RPT • ${tally.tiers.CLAIM} CLM`;
  te.draw(colophon, W * 0.5, 1012.2, {
    size: 7.4,
    color: C.white,
    weight: 1.35,
    tracking: 0.055,
    align: "center",
  }, CONTENT_W);

  return { board, te };
}

// ============================================================================
// GLYPH PROOF STRIP MODE (ALPHABET_STRIP=1 -> alphabet-strip.png)
// ============================================================================
function renderAlphabetStrip(): { board: PixelBoard; te: TextEngine } {
  const sw = 960;
  const sh = 280;
  const board = new PixelBoard(sw, sh, C.paper);
  const te = new TextEngine(board);
  board.fillRect(0, 0, sw, 26, C.navy);
  te.draw("REV6 GLYPH PROOF STRIP — ARCH & PUNCTUATION AUDIT (ZERO INVERSIONS)", 16, 7, {
    size: 11.5,
    color: C.white,
    weight: 1.5,
  });
  const rows: Array<{ text: string; size: number; y: number; weight?: number; italic?: boolean }> = [
    { text: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", size: 22, y: 40, weight: 1.65 },
    { text: "abcdefghijklmnopqrstuvwxyz", size: 22, y: 80, weight: 1.35 },
    { text: "0123456789  .,:;-–—/()\'\"+=%$€&•~≈!?", size: 20, y: 120, weight: 1.4 },
    { text: "hummer rhythm morning & handyman: hundred miners run in harm", size: 17, y: 162, weight: 1.3 },
    { text: "Taiwan and Victoria vote, Russia claims 1,246 drones downed (italic)", size: 15, y: 202, weight: 1.25, italic: true },
    { text: "≈05:30 • €450M • $59.5K • 15,000+ ha • 18-3 • 1.4M • 24M • 1,541 • 33 PLA", size: 15, y: 238, weight: 1.35 },
  ];
  for (const r of rows) {
    te.draw(r.text, 16, r.y, { size: r.size, color: C.ink, weight: r.weight ?? 1.3, italic: r.italic });
  }
  return { board, te };
}

// ============================================================================
// ADAPTIVE LOSSLESS PNG-24 (COLOR TYPE 2 RGB8) ENCODER — ZERO DEPS
// ============================================================================
const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crcInput = out.subarray(4, 8 + data.length);
  view.setUint32(8 + data.length, crc32(crcInput), false);
  return out;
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

function encodePngRgb(width: number, height: number, rgb: Uint8Array): Uint8Array {
  const stride = width * 3;
  // Strategy A: Filter 0 (None) — excels on flat-palette + quantized-AA graphics via exact LZ77 glyph matches
  const rawNone = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const outOff = y * (stride + 1);
    rawNone[outOff] = 0;
    rawNone.set(rgb.subarray(y * stride, (y + 1) * stride), outOff + 1);
  }
  const compNone = zlib.deflateSync(rawNone, { level: 9 });

  // Strategy B: Per-row adaptive filter (0..4) — pick strictly smaller deterministic DEFLATE payload
  const rawAdapt = new Uint8Array((stride + 1) * height);
  const cand = [
    new Uint8Array(stride),
    new Uint8Array(stride),
    new Uint8Array(stride),
    new Uint8Array(stride),
    new Uint8Array(stride),
  ];

  for (let y = 0; y < height; y++) {
    const rowOff = y * stride;
    const prevOff = (y - 1) * stride;
    let bestFilter = 0;
    let bestScore = Infinity;

    for (let f = 0; f < 5; f++) {
      const dst = cand[f];
      let score = 0;
      for (let x = 0; x < stride; x++) {
        const cur = rgb[rowOff + x];
        const left = x >= 3 ? rgb[rowOff + x - 3] : 0;
        const up = y > 0 ? rgb[prevOff + x] : 0;
        const upLeft = y > 0 && x >= 3 ? rgb[prevOff + x - 3] : 0;
        let v = cur;
        if (f === 1) v = (cur - left) & 0xff;
        else if (f === 2) v = (cur - up) & 0xff;
        else if (f === 3) v = (cur - ((left + up) >> 1)) & 0xff;
        else if (f === 4) v = (cur - paethPredictor(left, up, upLeft)) & 0xff;
        dst[x] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) {
        bestScore = score;
        bestFilter = f;
      }
    }

    const outOff = y * (stride + 1);
    rawAdapt[outOff] = bestFilter;
    rawAdapt.set(cand[bestFilter], outOff + 1);
  }

  const compAdapt = zlib.deflateSync(rawAdapt, { level: 9 });
  const compressed = compNone.length <= compAdapt.length ? compNone : compAdapt;
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width, false);
  iv.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 2; // color type 2 = Truecolor RGB (NOT indexed!)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIHDR = pngChunk("IHDR", ihdr);
  const cIDAT = pngChunk("IDAT", compressed);
  const cIEND = pngChunk("IEND", new Uint8Array(0));

  const png = new Uint8Array(sig.length + cIHDR.length + cIDAT.length + cIEND.length);
  let p = 0;
  png.set(sig, p); p += sig.length;
  png.set(cIHDR, p); p += cIHDR.length;
  png.set(cIDAT, p); p += cIDAT.length;
  png.set(cIEND, p);
  return png;
}

// ============================================================================
// ENTRYPOINT
// ============================================================================
function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  fs.mkdirSync(outDir, { recursive: true });

  if (process.env.ALPHABET_STRIP === "1") {
    const { board, te } = renderAlphabetStrip();
    const png = encodePngRgb(board.width, board.height, board.data);
    const outPath = path.join(outDir, "alphabet-strip.png");
    fs.writeFileSync(outPath, png);
    console.log(`ALPHABET_STRIP: path=${outPath} bytes=${png.length} unsupported=${te.unsupported}`);
    return;
  }

  const tally = tallyEdition();
  const { board, te } = renderBroadsheet(tally);
  const png = encodePngRgb(board.width, board.height, board.data);
  const outPath = path.join(outDir, "entry.png");
  fs.writeFileSync(outPath, png);

  const regSummary = REGION_ORDER.map((r) => `${r}=${tally.regionCounts[r]}`).join(" ");
  const beatSummary = BEAT_ORDER.map((b) => `${b}=${tally.beatCounts[b]}`).join(" ");

  console.log(
    `COUNTS: stories=${tally.stories} regions=${tally.regions} scenes=${tally.scenes} sourced=${tally.sourced} ` +
      `official=${tally.tiers.OFFICIAL} confirmed=${tally.tiers.CONFIRMED} reported=${tally.tiers.REPORTED} ` +
      `claim=${tally.tiers.CLAIM} clipped=${te.clipped} unsupported=${te.unsupported}`,
  );
  console.log(`MATRIX: beats=${tally.beats} maxBeat=${tally.maxBeatPct.toFixed(1)}% bytes=${png.length}`);
  console.log(`REGIONS: ${regSummary}`);
  console.log(`BEATS: ${beatSummary}`);
  if (te.clipLog.length > 0) {
    for (const msg of te.clipLog) console.error(msg);
  }
  if (te.unsupportedChars.size > 0) {
    console.error("UNSUPPORTED:", [...te.unsupportedChars].join(" "));
  }
}

main();
