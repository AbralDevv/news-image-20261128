import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// ============================================================================
// THE SATURDAY WORLD — Saturday, 28 November 2026 (REV9)
// Standalone Node 22+ (stdlib only), deterministic 1024x1024 RGB8 PNG
// ============================================================================

const W = 1024;
const H = 1024;

type RGB = readonly [number, number, number];
type Tier = 'OFFICIAL' | 'CONFIRMED' | 'REPORTED' | 'CLAIM';
type Face = 'serif' | 'sans';

interface Pt {
  x: number;
  y: number;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface SceneStory {
  id: string;
  pin: number; // 1..15 land, 16 orbit
  region: string;
  beat: string;
  tier: Tier;
  sources: string;
  headline: string;
  dek: string;
  why: string;
  utc: string;
  artId: string;
}

interface WireStory {
  id: string;
  region: string;
  beat: string;
  tier: Tier;
  lead: string;
  body: string;
  sources: string;
  utc: string;
}

interface MapPin {
  pin: number;
  label: string;
  lat: number;
  lon: number;
}

// Broadsheet palette (warm newsprint, deep charcoal press ink, brick red, steel blue, olive sage)
const PAL = {
  paper: [246, 241, 232] as RGB,
  card: [253, 251, 247] as RGB,
  sand: [236, 229, 216] as RGB,
  whyBg: [245, 239, 227] as RGB,
  rule: [208, 199, 184] as RGB,
  ruleSoft: [224, 217, 204] as RGB,
  ruleDark: [36, 33, 30] as RGB,
  ink: [24, 22, 20] as RGB,
  inkBody: [45, 42, 38] as RGB,
  inkMuted: [98, 90, 80] as RGB,
  inkSoft: [128, 119, 107] as RGB,
  brick: [166, 43, 34] as RGB,
  brickDark: [130, 32, 25] as RGB,
  steel: [42, 86, 126] as RGB,
  steelSoft: [74, 114, 148] as RGB,
  sage: [45, 108, 72] as RGB,
  ochre: [168, 112, 28] as RGB,
  white: [255, 255, 255] as RGB,
  creamText: [248, 244, 236] as RGB,
  ocean: [215, 228, 235] as RGB,
  land: [229, 221, 204] as RGB,
  landEdge: [182, 173, 155] as RGB,
};

function tierColor(tier: Tier): RGB {
  if (tier === 'OFFICIAL') return PAL.steel;
  if (tier === 'CONFIRMED') return PAL.sage;
  if (tier === 'REPORTED') return PAL.ochre;
  return PAL.brick;
}

function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================================
// VERIFIED SATURDAY 28 NOVEMBER 2026 EDITORIAL DECK (40 STORIES)
// ============================================================================

const HERO_STORY: SceneStory = {
  id: 'H1',
  pin: 1,
  region: 'E. ASIA',
  beat: 'Politics',
  tier: 'CONFIRMED',
  sources: 'Focus Taiwan/CNA • AP',
  headline: 'KMT Keeps Taipei as Taiwan Votes',
  dek: 'Chiang holds Taipei (53.7%); Prop. 22 nuclear passes (~62%); Taipei says 33 PLA aircraft & 8 ships.',
  why: 'DPP doubles 2022 tally & flips Taichung; Prop. 22 ends nuclear-free policy amid AI power demand.',
  utc: '08:00 UTC',
  artId: 'taiwan',
};

const LEAD_STORIES: SceneStory[] = [
  {
    id: 'H2',
    pin: 2,
    region: 'S. ASIA',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    sources: 'AP • SCMP',
    headline: 'Afghan School Blast Kills 10',
    dek: 'Officials say mining explosives depot erupted beside school in Asadabad; 110 hurt, mostly kids.',
    why: 'Officials blame depot negligence after classrooms collapsed; authorities opened a probe.',
    utc: '≈05:30 UTC',
    artId: 'kunar',
  },
  {
    id: 'L2',
    pin: 3,
    region: 'OCEANIA',
    beat: 'Politics',
    tier: 'CONFIRMED',
    sources: 'The Guardian • ABC',
    headline: 'Liberals Win Victoria',
    dek: 'Coalition ends 12-year Labor rule in state vote; Jess Wilson wins to become premier.',
    why: 'Wilson is Victoria’s first directly elected woman premier; Labor’s Ben Carroll loses Niddrie.',
    utc: '09:30 UTC',
    artId: 'victoria',
  },
];

const PICTURE_STORIES: SceneStory[] = [
  {
    id: 'P1',
    pin: 4,
    region: 'SE ASIA',
    beat: 'Conflict',
    tier: 'REPORTED',
    sources: 'The Guardian',
    headline: 'Myanmar Wedding Strike',
    dek: 'Group says airstrike kills ~20 at Moe Bye; 40+ hurt.',
    why: 'Local groups say displaced families hit; 2nd strike hit aid.',
    utc: 'SAT 28 NOV',
    artId: 'myanmar',
  },
  {
    id: 'P2',
    pin: 5,
    region: 'E. EUR',
    beat: 'Conflict',
    tier: 'CLAIM',
    sources: 'CBS News',
    headline: 'Russia Claims 1,246 Drones Downed',
    dek: '123 near Moscow; Moscow calls it record; strikes hit Ukraine.',
    why: 'Kyiv has not confirmed count; overnight aerial barrage.',
    utc: 'SAT 28 NOV',
    artId: 'russia',
  },
  {
    id: 'P3',
    pin: 6,
    region: 'M. EAST',
    beat: 'Conflict',
    tier: 'CLAIM',
    sources: 'Xinhua',
    headline: 'Saudi Says Missile Downed',
    dek: 'Riyadh intercept; Xinhua: strikes hit Sanaa & Mokha.',
    why: 'Houthi media cite 13+ hurt in Sanaa; Mokha power plant hit.',
    utc: 'SAT 28 NOV',
    artId: 'saudi',
  },
  {
    id: 'P4',
    pin: 7,
    region: 'LATAM',
    beat: 'Diplomacy',
    tier: 'OFFICIAL',
    sources: 'ITLOS',
    headline: 'Sea Court Denies Oil Halt',
    dek: '18-3 rejects Argentina bid to halt Falklands oil.',
    why: 'Cites sovereignty limit; UK Sea Lion drilling goes on.',
    utc: 'SAT 28 NOV',
    artId: 'itlos',
  },
  {
    id: 'P5',
    pin: 8,
    region: 'N. AMER',
    beat: 'Disaster',
    tier: 'OFFICIAL',
    sources: 'USGS',
    headline: 'M5.0 Quake Hits L.A.',
    dek: 'Offshore Manhattan Beach 17:30 UTC; brief LAX check.',
    why: 'M4.5 aftershock & dozens of tremors; no tsunami or harm.',
    utc: '17:30 UTC',
    artId: 'la',
  },
  {
    id: 'P6',
    pin: 9,
    region: 'E. EUR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    sources: 'AFP • Arab News',
    headline: 'Tens of Thousands Rally in Tbilisi',
    dek: 'Pro-EU rally marks 2 yrs since accession talks shelved.',
    why: 'Opposition faces court ban bid; Zourabichvili backed rally.',
    utc: 'SAT 28 NOV',
    artId: 'tbilisi',
  },
  {
    id: 'P7',
    pin: 10,
    region: 'N. AFR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    sources: 'Africanews • APS',
    headline: '24M Vote in Algeria',
    dek: 'Local polls in 1,541 communes; voting extended to 8pm.',
    why: 'ANIE cites 34.52% turnout renewing municipal councils.',
    utc: 'SAT 28 NOV',
    artId: 'algeria',
  },
  {
    id: 'P8',
    pin: 11,
    region: 'W. EUR',
    beat: 'Disaster',
    tier: 'CONFIRMED',
    sources: 'AP • AFP',
    headline: '1,200+ Migrants Reach Crete',
    dek: '1,200+ reach Crete & Gavdos from Libya; 2 dead.',
    why: 'Frontex & Greek coast guard rescues on Libya sea route.',
    utc: 'SAT 28 NOV',
    artId: 'crete',
  },
  {
    id: 'P9',
    pin: 12,
    region: 'LATAM',
    beat: 'Culture',
    tier: 'CONFIRMED',
    sources: 'CONMEBOL • FIFA',
    headline: 'Palmeiras Lift Copa Libertadores',
    dek: 'Sosa 52’ winner over Estudiantes in Montevideo; 4th title.',
    why: 'Breaks 25-25 title tie with Argentina; Brazil leads 26-25.',
    utc: '20:00 UTC',
    artId: 'copa',
  },
  {
    id: 'P10',
    pin: 13,
    region: 'M. EAST',
    beat: 'Politics',
    tier: 'REPORTED',
    sources: 'The Guardian',
    headline: 'Netanyahu Offers Unity Deal',
    dek: 'Offers rival Eisenkot 1st turn as PM in unity bid.',
    why: 'Eisenkot would serve first in rotation; 24h seriousness test.',
    utc: 'SAT 28 NOV',
    artId: 'netanyahu',
  },
  {
    id: 'P11',
    pin: 14,
    region: 'S.S. AFR',
    beat: 'Culture',
    tier: 'OFFICIAL',
    sources: 'The Presidency SA',
    headline: 'S. Africa Holds State Funeral',
    dek: 'Mlambo-Ngcuka funeral in E. Cape; Ramaphosa eulogy.',
    why: 'First female deputy president & ex-UN Women chief.',
    utc: 'SAT 28 NOV',
    artId: 'safuneral',
  },
  {
    id: 'P13',
    pin: 15,
    region: 'N. AMER',
    beat: 'Culture',
    tier: 'CONFIRMED',
    sources: 'AP • CBS',
    headline: 'Macy’s 100th Parade',
    dek: 'First storm delay; NYC 2.5-mi route rolls Saturday.',
    why: '100th: 28 floats, 100 balloons; Gaynor & LL Cool J.',
    utc: '13:30 UTC',
    artId: 'macys',
  },
];

const TIANGONG_STORY: SceneStory = {
  id: 'P12',
  pin: 16,
  region: 'S. ASIA',
  beat: 'Tech',
  tier: 'REPORTED',
  sources: 'AP',
  headline: 'Live Link From Orbit',
  dek: 'Pakistan PM Shehbaz Sharif calls astronaut Wing Cdr. Muhammad Zeeshan Ali aboard China’s Tiangong station.',
  why: 'First Pakistani & first foreign astronaut aboard China’s orbital station; live video call from Islamabad.',
  utc: 'SAT 28 NOV',
  artId: 'tiangong',
};

const WIRE_STORIES: WireStory[] = [
  // Column 1 (12 stories)
  {
    id: 'W1',
    region: 'SE ASIA',
    beat: 'Health',
    tier: 'CONFIRMED',
    lead: 'Jakarta',
    body: 'Prabowo opens 23-storey heart hub',
    sources: 'Kompas • Antara',
    utc: 'Sat',
  },
  {
    id: 'W2',
    region: 'SE ASIA',
    beat: 'Climate',
    tier: 'CONFIRMED',
    lead: 'Thailand',
    body: 'Bans Myanmar mining chemicals',
    sources: 'Bkk Post • Nation',
    utc: 'Sat',
  },
  {
    id: 'W3',
    region: 'S.S. AFR',
    beat: 'Health',
    tier: 'OFFICIAL',
    lead: 'Somalia',
    body: '1.4M kids polio drive (30 districts)',
    sources: 'Somalia MoH',
    utc: 'Sat',
  },
  {
    id: 'W4',
    region: 'N. AMER',
    beat: 'Culture',
    tier: 'CONFIRMED',
    lead: 'Football',
    body: 'Canada beats Panama 4-0; WC & LA28',
    sources: 'Concacaf • AP',
    utc: 'Sat',
  },
  {
    id: 'W5',
    region: 'W. EUR',
    beat: 'Trade',
    tier: 'REPORTED',
    lead: 'EU',
    body: 'Delays hybrid CO2 utility rule to 2030',
    sources: 'Reuters',
    utc: 'Sat',
  },
  {
    id: 'W6',
    region: 'E. ASIA',
    beat: 'Tech',
    tier: 'CONFIRMED',
    lead: 'S. Korea',
    body: 'Breaks ground on 2.4GW AI hub',
    sources: 'Korea Herald • Chosun',
    utc: 'Sat',
  },
  {
    id: 'W7',
    region: 'W. EUR',
    beat: 'Culture',
    tier: 'CONFIRMED',
    lead: 'England',
    body: 'Brentford routs Man Utd 4-0',
    sources: 'NBC • Al Jazeera',
    utc: 'Sat',
  },
  {
    id: 'W8',
    region: 'W. EUR',
    beat: 'Politics',
    tier: 'REPORTED',
    lead: 'Paris',
    body: 'Thousands march against femicide',
    sources: 'AFP',
    utc: 'Sat',
  },
  {
    id: 'W9',
    region: 'GLOBAL',
    beat: 'Economy',
    tier: 'CONFIRMED',
    lead: 'Bitcoin',
    body: 'Slips below $60K (~$59.5K)',
    sources: 'Eurasia • Opening Bell',
    utc: 'Sat',
  },
  {
    id: 'W10',
    region: 'E. EUR',
    beat: 'Politics',
    tier: 'CONFIRMED',
    lead: 'Tirana',
    body: 'Protests turn violent; 30+ hurt',
    sources: 'Wash. Post • LA Times',
    utc: 'Sat',
  },
  {
    id: 'W11',
    region: 'E. ASIA',
    beat: 'Disaster',
    tier: 'OFFICIAL',
    lead: 'Kamchatka',
    body: 'Deep M6.7 quake hits Russia',
    sources: 'USGS',
    utc: '13:15 UTC',
  },
  {
    id: 'W12',
    region: 'M. EAST',
    beat: 'Economy',
    tier: 'CONFIRMED',
    lead: 'Iran',
    body: 'Rial plunges to record ~2.99M/$1',
    sources: 'Reuters • Arab News',
    utc: 'Sat',
  },
  // Column 2 (12 stories)
  {
    id: 'W13',
    region: 'M. EAST',
    beat: 'Culture',
    tier: 'CONFIRMED',
    lead: 'Qatar GP',
    body: 'Russell takes F1 pole at Lusail',
    sources: 'F1.com • Motorsport',
    utc: 'Sat',
  },
  {
    id: 'W14',
    region: 'S. ASIA',
    beat: 'Health',
    tier: 'OFFICIAL',
    lead: 'WHO',
    body: 'Urges measles action in S. & SE Asia',
    sources: 'WHO',
    utc: 'Sat',
  },
  {
    id: 'W15',
    region: 'SE ASIA',
    beat: 'Climate',
    tier: 'CONFIRMED',
    lead: 'SE Asia',
    body: 'KL floods; Thai 14-prov. alert',
    sources: 'Malay Mail • The Star',
    utc: 'Sat',
  },
  {
    id: 'W16',
    region: 'SE ASIA',
    beat: 'Trade',
    tier: 'CONFIRMED',
    lead: 'Vietnam',
    body: 'Hosts Mekong summits; Dry Port',
    sources: 'VNA • VietnamNet',
    utc: 'Sat',
  },
  {
    id: 'W17',
    region: 'S. ASIA',
    beat: 'Politics',
    tier: 'CONFIRMED',
    lead: 'India',
    body: 'Gandhi slams BJP delimitation',
    sources: 'The Hindu • Indian Exp.',
    utc: 'Sat',
  },
  {
    id: 'W18',
    region: 'N. AFR',
    beat: 'Diplomacy',
    tier: 'CLAIM',
    lead: 'Sudan',
    body: 'Army chief accuses 4 states on RSF',
    sources: 'Sudan Tribune',
    utc: 'Sat',
  },
  {
    id: 'W19',
    region: 'LATAM',
    beat: 'Diplomacy',
    tier: 'CONFIRMED',
    lead: 'Costa Rica',
    body: 'Albanese leaves after 50h bar, to Mexico',
    sources: 'AP • Al-Monitor',
    utc: 'Sat',
  },
  {
    id: 'W20',
    region: 'OCEANIA',
    beat: 'Climate',
    tier: 'CONFIRMED',
    lead: 'Flinders',
    body: 'Fire burns Sat (16,134 ha); rain',
    sources: 'AAP • Guardian',
    utc: 'Sat',
  },
  {
    id: 'W21',
    region: 'OCEANIA',
    beat: 'Culture',
    tier: 'CONFIRMED',
    lead: 'Rugby',
    body: 'All Blacks beat England 26-8',
    sources: 'Guardian • CNA',
    utc: '16:40 UTC',
  },
  {
    id: 'W22',
    region: 'N. AMER',
    beat: 'Economy',
    tier: 'CONFIRMED',
    lead: 'US Retail',
    body: 'Small Business Sat: 88% shop small',
    sources: 'Amex • SBA',
    utc: 'Sat',
  },
  {
    id: 'W23',
    region: 'GLOBAL',
    beat: 'Culture',
    tier: 'REPORTED',
    lead: 'Chess',
    body: 'Gukesh & Sindarov level 2-2 (Geneva)',
    sources: 'The Guardian',
    utc: 'Sat',
  },
  {
    id: 'W24',
    region: 'W. EUR',
    beat: 'Tech',
    tier: 'OFFICIAL',
    lead: 'UK DWP',
    body: 'Confirms cyberattack Sat; pay ok',
    sources: 'UK DWP • The Times',
    utc: 'Sat',
  },
];

const UTC_NODES: readonly { time: string; label: string }[] = [
  { time: '≈05:30', label: 'Kunar blast' },
  { time: '08:00', label: 'Taiwan polls close' },
  { time: '09:30', label: 'Victoria concession' },
  { time: '13:30', label: 'Macy’s parade' },
  { time: '17:30', label: 'LA quake' },
  { time: '20:00', label: 'Libertadores kick-off' },
];

// All 15 terrestrial scenes mapped 1-to-1 by accurate real-world lat/lon
// Note: Melbourne is Southern Hemisphere (-37.81, 144.96); Tiangong (#16) is in orbit (not mapped).
const MAP_PINS: readonly MapPin[] = [
  { pin: 1, label: 'Taipei', lat: 25.03, lon: 121.56 },
  { pin: 2, label: 'Kunar', lat: 34.87, lon: 71.15 },
  { pin: 3, label: 'Melbourne', lat: -37.81, lon: 144.96 },
  { pin: 4, label: 'Moe Bye', lat: 19.90, lon: 97.10 },
  { pin: 5, label: 'Moscow', lat: 55.76, lon: 37.62 },
  { pin: 6, label: 'Riyadh', lat: 24.71, lon: 46.68 },
  { pin: 7, label: 'Falklands', lat: -51.70, lon: -57.85 },
  { pin: 8, label: 'L.A.', lat: 33.88, lon: -118.41 },
  { pin: 9, label: 'Tbilisi', lat: 41.72, lon: 44.79 },
  { pin: 10, label: 'Algiers', lat: 36.77, lon: 3.06 },
  { pin: 11, label: 'Crete', lat: 35.24, lon: 24.81 },
  { pin: 12, label: 'Montevideo', lat: -34.90, lon: -56.16 },
  { pin: 13, label: 'Jerusalem', lat: 31.77, lon: 35.21 },
  { pin: 14, label: 'E. Cape', lat: -32.50, lon: 27.50 },
  { pin: 15, label: 'New York', lat: 40.76, lon: -73.98 },
];

interface EditionTally {
  stories: number;
  scenes: number;
  sourced: number;
  regions: Map<string, number>;
  beats: Map<string, number>;
  tiers: Record<Tier, number>;
  maxBeatPct: number;
}

function tallyEdition(): EditionTally {
  const allScenes: SceneStory[] = [HERO_STORY, ...LEAD_STORIES, ...PICTURE_STORIES, TIANGONG_STORY];
  const regions = new Map<string, number>();
  const beats = new Map<string, number>();
  const tiers: Record<Tier, number> = { OFFICIAL: 0, CONFIRMED: 0, REPORTED: 0, CLAIM: 0 };
  let sourced = 0;

  const add = (r: string, b: string, t: Tier, s: string) => {
    regions.set(r, (regions.get(r) ?? 0) + 1);
    beats.set(b, (beats.get(b) ?? 0) + 1);
    tiers[t] += 1;
    if (s.trim().length > 0) sourced += 1;
  };

  for (const sc of allScenes) add(sc.region, sc.beat, sc.tier, sc.sources);
  for (const w of WIRE_STORIES) add(w.region, w.beat, w.tier, w.sources);

  const stories = allScenes.length + WIRE_STORIES.length;
  let maxBeat = 0;
  for (const c of beats.values()) if (c > maxBeat) maxBeat = c;
  const maxBeatPct = (maxBeat / stories) * 100;

  return {
    stories,
    scenes: allScenes.length,
    sourced,
    regions,
    beats,
    tiers,
    maxBeatPct,
  };
}

// ============================================================================
// RGB PIXEL CANVAS & ANALYTICAL SCANLINE RASTERIZER (QUANTIZED AA FOR LOW BYTES)
// ============================================================================

class CanvasRGB {
  readonly w: number;
  readonly h: number;
  readonly buf: Uint8Array;
  private clipRect: Rect | null = null;

  constructor(w: number, h: number, bg: RGB) {
    this.w = w;
    this.h = h;
    this.buf = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      const o = i * 3;
      this.buf[o] = bg[0];
      this.buf[o + 1] = bg[1];
      this.buf[o + 2] = bg[2];
    }
  }

  setClip(r: Rect | null): void {
    this.clipRect = r;
  }

  private getBounds(): { x0: number; y0: number; x1: number; y1: number } {
    if (!this.clipRect) return { x0: 0, y0: 0, x1: this.w, y1: this.h };
    return {
      x0: Math.max(0, Math.floor(this.clipRect.x)),
      y0: Math.max(0, Math.floor(this.clipRect.y)),
      x1: Math.min(this.w, Math.ceil(this.clipRect.x + this.clipRect.w)),
      y1: Math.min(this.h, Math.ceil(this.clipRect.y + this.clipRect.h)),
    };
  }

  blendPx(x: number, y: number, col: RGB, alpha: number): void {
    if (alpha <= 0.04) return;
    const b = this.getBounds();
    if (x < b.x0 || x >= b.x1 || y < b.y0 || y >= b.y1) return;
    // Quantize AA to 5 discrete levels (0, 0.25, 0.5, 0.75, 1.0) for ultra-clean lossless PNG compression
    const qa = alpha >= 0.9 ? 1 : Math.round(alpha * 4) / 4;
    if (qa <= 0) return;
    const o = (y * this.w + x) * 3;
    if (qa >= 1) {
      this.buf[o] = col[0];
      this.buf[o + 1] = col[1];
      this.buf[o + 2] = col[2];
      return;
    }
    const inv = 1 - qa;
    this.buf[o] = Math.round(this.buf[o] * inv + col[0] * qa);
    this.buf[o + 1] = Math.round(this.buf[o + 1] * inv + col[1] * qa);
    this.buf[o + 2] = Math.round(this.buf[o + 2] * inv + col[2] * qa);
  }

  fillRect(x: number, y: number, w: number, h: number, col: RGB, alpha = 1): void {
    const b = this.getBounds();
    const x0 = Math.max(b.x0, Math.round(x));
    const y0 = Math.max(b.y0, Math.round(y));
    const x1 = Math.min(b.x1, Math.round(x + w));
    const y1 = Math.min(b.y1, Math.round(y + h));
    if (x0 >= x1 || y0 >= y1) return;
    if (alpha >= 0.99) {
      for (let py = y0; py < y1; py++) {
        let o = (py * this.w + x0) * 3;
        for (let px = x0; px < x1; px++) {
          this.buf[o++] = col[0];
          this.buf[o++] = col[1];
          this.buf[o++] = col[2];
        }
      }
    } else {
      for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
          this.blendPx(px, py, col, alpha);
        }
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, col: RGB, t = 1): void {
    this.fillRect(x, y, w, t, col);
    this.fillRect(x, y + h - t, w, t, col);
    this.fillRect(x, y, t, h, col);
    this.fillRect(x + w - t, y, t, h, col);
  }

  fillRoundRect(x: number, y: number, w: number, h: number, r: number, col: RGB, alpha = 1): void {
    const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
    if (rad < 0.75) {
      this.fillRect(x, y, w, h, col, alpha);
      return;
    }
    const pts: Pt[] = [];
    const seg = 5;
    const corners = [
      { cx: x + w - rad, cy: y + rad, a0: -Math.PI / 2, a1: 0 },
      { cx: x + w - rad, cy: y + h - rad, a0: 0, a1: Math.PI / 2 },
      { cx: x + rad, cy: y + h - rad, a0: Math.PI / 2, a1: Math.PI },
      { cx: x + rad, cy: y + rad, a0: Math.PI, a1: Math.PI * 1.5 },
    ];
    for (const c of corners) {
      for (let i = 0; i <= seg; i++) {
        const a = c.a0 + ((c.a1 - c.a0) * i) / seg;
        pts.push({ x: c.cx + Math.cos(a) * rad, y: c.cy + Math.sin(a) * rad });
      }
    }
    this.fillPolygon(pts, col, alpha);
  }

  strokeRoundRect(x: number, y: number, w: number, h: number, r: number, col: RGB, t = 1): void {
    const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
    const outer: Pt[] = [];
    const inner: Pt[] = [];
    const seg = 5;
    const oc = [
      { cx: x + w - rad, cy: y + rad, a0: -Math.PI / 2, a1: 0 },
      { cx: x + w - rad, cy: y + h - rad, a0: 0, a1: Math.PI / 2 },
      { cx: x + rad, cy: y + h - rad, a0: Math.PI / 2, a1: Math.PI },
      { cx: x + rad, cy: y + rad, a0: Math.PI, a1: Math.PI * 1.5 },
    ];
    const ir = Math.max(0, rad - t);
    const ic = [
      { cx: x + w - t - ir, cy: y + t + ir, a0: -Math.PI / 2, a1: 0 },
      { cx: x + w - t - ir, cy: y + h - t - ir, a0: 0, a1: Math.PI / 2 },
      { cx: x + t + ir, cy: y + h - t - ir, a0: Math.PI / 2, a1: Math.PI },
      { cx: x + t + ir, cy: y + t + ir, a0: Math.PI, a1: Math.PI * 1.5 },
    ];
    for (const c of oc) {
      for (let i = 0; i <= seg; i++) {
        const a = c.a0 + ((c.a1 - c.a0) * i) / seg;
        outer.push({ x: c.cx + Math.cos(a) * rad, y: c.cy + Math.sin(a) * rad });
      }
    }
    for (const c of ic) {
      for (let i = 0; i <= seg; i++) {
        const a = c.a0 + ((c.a1 - c.a0) * i) / seg;
        inner.push({ x: c.cx + Math.cos(a) * ir, y: c.cy + Math.sin(a) * ir });
      }
    }
    this.fillSolidsMinusHoles([outer], [inner], col, 1);
  }

  fillCircle(cx: number, cy: number, r: number, col: RGB, alpha = 1): void {
    this.fillEllipse(cx, cy, r, r, col, alpha);
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, col: RGB, alpha = 1): void {
    const b = this.getBounds();
    const x0 = Math.max(b.x0, Math.floor(cx - rx - 1));
    const x1 = Math.min(b.x1, Math.ceil(cx + rx + 1));
    const y0 = Math.max(b.y0, Math.floor(cy - ry - 1));
    const y1 = Math.min(b.y1, Math.ceil(cy + ry + 1));
    if (x0 >= x1 || y0 >= y1 || rx <= 0 || ry <= 0) return;
    const invRx = 1 / rx;
    const invRy = 1 / ry;
    const avgScale = Math.min(rx, ry);
    for (let py = y0; py < y1; py++) {
      const dy = (py + 0.5 - cy) * invRy;
      const dy2 = dy * dy;
      for (let px = x0; px < x1; px++) {
        const dx = (px + 0.5 - cx) * invRx;
        const d = Math.sqrt(dx * dx + dy2);
        const edge = (1 - d) * avgScale;
        if (edge >= 0.5) {
          this.blendPx(px, py, col, alpha);
        } else if (edge > -0.5) {
          this.blendPx(px, py, col, alpha * (edge + 0.5));
        }
      }
    }
  }

  drawLine(x1: number, y1: number, x2: number, y2: number, col: RGB, width = 1, alpha = 1): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.001) {
      this.fillCircle(x1, y1, width * 0.5, col, alpha);
      return;
    }
    const nx = (-dy / len) * (width * 0.5);
    const ny = (dx / len) * (width * 0.5);
    this.fillPolygon(
      [
        { x: x1 + nx, y: y1 + ny },
        { x: x2 + nx, y: y2 + ny },
        { x: x2 - nx, y: y2 - ny },
        { x: x1 - nx, y: y1 - ny },
      ],
      col,
      alpha,
    );
  }

  drawPolyline(pts: readonly Pt[], col: RGB, width = 1, closed = false, alpha = 1): void {
    if (pts.length < 2) return;
    const n = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      this.drawLine(a.x, a.y, b.x, b.y, col, width, alpha);
    }
  }

  fillPolygon(pts: readonly Pt[], col: RGB, alpha = 1): void {
    if (pts.length < 3) return;
    this.fillSolidsMinusHoles([pts], [], col, alpha);
  }

  fillSolidsMinusHoles(
    solids: readonly (readonly Pt[])[],
    holes: readonly (readonly Pt[])[],
    col: RGB,
    alpha = 1,
  ): void {
    const b = this.getBounds();
    let minY = Infinity;
    let maxY = -Infinity;
    for (const poly of solids) {
      for (const p of poly) {
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
    }
    if (!Number.isFinite(minY)) return;
    const y0 = Math.max(b.y0, Math.floor(minY));
    const y1 = Math.min(b.y1, Math.ceil(maxY));
    if (y0 >= y1) return;

    const SUB = 4;
    const subOffsets = [0.125, 0.375, 0.625, 0.875];
    const rowCov = new Float32Array(b.x1 - b.x0);

    for (let py = y0; py < y1; py++) {
      rowCov.fill(0);
      let any = false;
      for (let s = 0; s < SUB; s++) {
        const sy = py + subOffsets[s];
        const sSpans = scanUnionIntervals(solids, sy);
        if (sSpans.length === 0) continue;
        const finalSpans =
          holes.length > 0 ? subtractIntervals(sSpans, scanUnionIntervals(holes, sy)) : sSpans;
        for (let k = 0; k < finalSpans.length; k += 2) {
          const sx0 = finalSpans[k];
          const sx1 = finalSpans[k + 1];
          const pxStart = Math.max(b.x0, Math.floor(sx0));
          const pxEnd = Math.min(b.x1, Math.ceil(sx1));
          for (let px = pxStart; px < pxEnd; px++) {
            const ov = Math.min(px + 1, sx1) - Math.max(px, sx0);
            if (ov > 0) {
              rowCov[px - b.x0] += ov * 0.25;
              any = true;
            }
          }
        }
      }
      if (!any) continue;
      for (let i = 0; i < rowCov.length; i++) {
        const c = rowCov[i];
        if (c > 0.04) {
          this.blendPx(b.x0 + i, py, col, Math.min(1, c) * alpha);
        }
      }
    }
  }
}

function scanUnionIntervals(polys: readonly (readonly Pt[])[], y: number): number[] {
  const raw: number[] = [];
  for (const poly of polys) {
    const n = poly.length;
    if (n < 3) continue;
    const xs: number[] = [];
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const pi = poly[i];
      const pj = poly[j];
      if ((pi.y <= y && pj.y > y) || (pj.y <= y && pi.y > y)) {
        xs.push(pi.x + ((y - pi.y) * (pj.x - pi.x)) / (pj.y - pi.y));
      }
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      if (xs[k + 1] > xs[k]) raw.push(xs[k], xs[k + 1]);
    }
  }
  if (raw.length <= 2) return raw;
  const pairs: [number, number][] = [];
  for (let i = 0; i < raw.length; i += 2) pairs.push([raw[i], raw[i + 1]]);
  pairs.sort((a, b) => a[0] - b[0]);
  const out: number[] = [];
  let cur0 = pairs[0][0];
  let cur1 = pairs[0][1];
  for (let i = 1; i < pairs.length; i++) {
    const [a, b] = pairs[i];
    if (a <= cur1) {
      if (b > cur1) cur1 = b;
    } else {
      out.push(cur0, cur1);
      cur0 = a;
      cur1 = b;
    }
  }
  out.push(cur0, cur1);
  return out;
}

function subtractIntervals(solids: number[], holes: number[]): number[] {
  if (holes.length === 0 || solids.length === 0) return solids;
  let cur = solids;
  for (let h = 0; h < holes.length; h += 2) {
    const h0 = holes[h];
    const h1 = holes[h + 1];
    const next: number[] = [];
    for (let s = 0; s < cur.length; s += 2) {
      const s0 = cur[s];
      const s1 = cur[s + 1];
      if (h1 <= s0 || h0 >= s1) {
        next.push(s0, s1);
      } else {
        if (h0 > s0) next.push(s0, h0);
        if (h1 < s1) next.push(h1, s1);
      }
    }
    cur = next;
    if (cur.length === 0) break;
  }
  return cur;
}

// ============================================================================
// FILLED-CONTOUR BROADSHEET TYPOGRAPHY ENGINE (SERIF + SANS, ZERO STROKES)
// Coordinate space: y=0 cap-top, y=0.40 x-height top, y=1.00 baseline, y=1.24 descender
// Strictly upward arches on h/m/n/r; strictly downward bowls on u/U/J/g/j.
// ============================================================================

interface GlyphShape {
  adv: number;
  solids: Pt[][];
  holes: Pt[][];
  afterSolids: Pt[][];
}

interface GlyphBuilderOpts {
  serif: boolean;
  bold: boolean;
  opticalBoost: number; // >= 1.0 for small sans clarity
}

function polyRect(x: number, y: number, w: number, h: number): Pt[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

function polyEllipse(cx: number, cy: number, rx: number, ry: number, steps = 20): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
  }
  return pts;
}

function sampleQuad(p0: Pt, p1: Pt, p2: Pt, segs = 10): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const mt = 1 - t;
    out.push({
      x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
    });
  }
  return out;
}

function sampleCubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, segs = 14): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const mt = 1 - t;
    out.push({
      x:
        mt * mt * mt * p0.x +
        3 * mt * mt * t * p1.x +
        3 * mt * t * t * p2.x +
        t * t * t * p3.x,
      y:
        mt * mt * mt * p0.y +
        3 * mt * mt * t * p1.y +
        3 * mt * t * t * p2.y +
        t * t * t * p3.y,
    });
  }
  return out;
}

function ribbonFromCurve(pts: readonly Pt[], wV: number, wH: number): Pt[] {
  const n = pts.length;
  if (n < 2) return [];
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    // Calligraphic modulation: vertical tangent (|ty| near 1) -> thick wV; horizontal -> thin wH
    const half = 0.5 * (wH + (wV - wH) * (ty * ty));
    const nx = -ty * half;
    const ny = tx * half;
    left.push({ x: pts[i].x + nx, y: pts[i].y + ny });
    right.push({ x: pts[i].x - nx, y: pts[i].y - ny });
  }
  right.reverse();
  return [...left, ...right];
}

function diagBar(x1: number, y1: number, x2: number, y2: number, w: number): Pt[] {
  const hw = w * 0.5;
  return [
    { x: x1 - hw, y: y1 },
    { x: x1 + hw, y: y1 },
    { x: x2 + hw, y: y2 },
    { x: x2 - hw, y: y2 },
  ];
}

function buildGlyph(ch: string, opts: GlyphBuilderOpts): GlyphShape | null {
  const { serif, bold, opticalBoost } = opts;
  const swBase = serif ? (bold ? 0.156 : 0.118) : bold ? 0.150 : 0.112;
  const wV = swBase * opticalBoost;
  const wH = (serif ? (bold ? 0.078 : 0.060) : bold ? 0.132 : 0.104) * opticalBoost;
  const srLen = serif ? 0.090 : 0;
  const srH = serif ? (bold ? 0.054 : 0.045) : 0;
  const xTop = 0.39; // Generous editorial x-height (61% of cap height)

  const solids: Pt[][] = [];
  const holes: Pt[][] = [];
  const afterSolids: Pt[][] = [];

  const stem = (x: number, y0: number, y1: number, w = wV, after = false) => {
    (after ? afterSolids : solids).push(polyRect(x, y0, w, y1 - y0));
  };
  const bar = (x0: number, y: number, x1: number, h = wH, after = false) => {
    (after ? afterSolids : solids).push(polyRect(x0, y, x1 - x0, h));
  };
  const footSerif = (cx: number, yBase: number, lMult = 1, rMult = 1) => {
    if (!serif) return;
    const x0 = cx - wV * 0.5 - srLen * lMult;
    const x1 = cx + wV * 0.5 + srLen * rMult;
    solids.push(polyRect(x0, yBase - srH, x1 - x0, srH));
  };
  const capSerif = (cx: number, yTop: number, lMult = 1, rMult = 1) => {
    if (!serif) return;
    const x0 = cx - wV * 0.5 - srLen * lMult;
    const x1 = cx + wV * 0.5 + srLen * rMult;
    solids.push(polyRect(x0, yTop, x1 - x0, srH));
  };
  const bowl = (cx: number, cy: number, rx: number, ry: number, thickV = wV, thickH = wH) => {
    solids.push(polyEllipse(cx, cy, rx, ry, 22));
    const irx = Math.max(0.01, rx - thickV);
    const iry = Math.max(0.01, ry - thickH);
    holes.push(polyEllipse(cx, cy, irx, iry, 20));
  };
  const curve = (pts: Pt[], vW = wV, hW = wH) => {
    solids.push(ribbonFromCurve(pts, vW, hW));
  };

  // Normalize curly quotes & editorial glyphs
  const norm =
    ch === '’' || ch === '‘'
      ? "'"
      : ch === '“' || ch === '”'
        ? '"'
        : ch === 'é'
          ? 'e'
          : ch === '–'
            ? '-'
            : ch;

  const ret = (adv: number): GlyphShape => ({ adv, solids, holes, afterSolids });

  switch (norm) {
    case ' ':
      return ret(0.28);

    // -------------------- UPPERCASE --------------------
    case 'A': {
      const adv = 0.72;
      const cx = adv * 0.5;
      solids.push(diagBar(cx - 0.01, 0, 0.08 + wV * 0.45, 1.0, wV * 0.86));
      solids.push(diagBar(cx + 0.01, 0, adv - 0.08 - wV * 0.45, 1.0, wV * 1.04));
      bar(0.18, 0.65, adv - 0.18, wH * 1.05);
      footSerif(0.08 + wV * 0.45, 1.0, 0.9, 0.9);
      footSerif(adv - 0.08 - wV * 0.45, 1.0, 0.9, 0.9);
      return { adv, solids, holes, afterSolids };
    }
    case 'B': {
      const adv = 0.68;
      stem(0.07, 0, 1.0);
      capSerif(0.07 + wV * 0.5, 0, 0.9, 0.3);
      footSerif(0.07 + wV * 0.5, 1.0, 0.9, 0.3);
      // Upper lobe
      solids.push(polyRect(0.07, 0, 0.34, 0.49));
      solids.push(polyEllipse(0.41, 0.245, 0.20, 0.245, 18));
      holes.push(polyRect(0.07 + wV, wH, 0.34 - wV, 0.49 - wH * 2));
      holes.push(polyEllipse(0.41, 0.245, Math.max(0.02, 0.20 - wV), Math.max(0.02, 0.245 - wH), 16));
      // Lower lobe
      solids.push(polyRect(0.07, 0.46, 0.36, 0.54));
      solids.push(polyEllipse(0.43, 0.73, 0.21, 0.27, 18));
      holes.push(polyRect(0.07 + wV, 0.46 + wH, 0.36 - wV, 0.54 - wH * 2));
      holes.push(polyEllipse(0.43, 0.73, Math.max(0.02, 0.21 - wV), Math.max(0.02, 0.27 - wH), 16));
      return { adv, solids, holes, afterSolids };
    }
    case 'C': {
      const adv = 0.68;
      bowl(0.37, 0.50, 0.31, 0.50);
      holes.push(polyRect(0.47, 0.24, 0.26, 0.52));
      if (serif) {
        solids.push(polyRect(0.57, 0.08, 0.06, 0.16));
      }
      return { adv, solids, holes, afterSolids };
    }
    case 'D': {
      const adv = 0.72;
      stem(0.07, 0, 1.0);
      capSerif(0.07 + wV * 0.5, 0, 0.9, 0.2);
      footSerif(0.07 + wV * 0.5, 1.0, 0.9, 0.2);
      solids.push(polyRect(0.07, 0, 0.29, 1.0));
      solids.push(polyEllipse(0.36, 0.50, 0.30, 0.50, 22));
      holes.push(polyRect(0.07 + wV, wH, 0.29 - wV, 1.0 - wH * 2));
      holes.push(polyEllipse(0.36, 0.50, Math.max(0.02, 0.30 - wV), Math.max(0.02, 0.50 - wH), 20));
      return { adv, solids, holes, afterSolids };
    }
    case 'E': {
      const adv = 0.63;
      stem(0.07, 0, 1.0);
      bar(0.07, 0, adv - 0.07, wH * 1.08);
      bar(0.07, 0.46, adv - 0.14, wH * 1.02);
      bar(0.07, 1.0 - wH * 1.08, adv - 0.06, wH * 1.08);
      if (serif) {
        capSerif(0.07 + wV * 0.5, 0, 0.85, 0.2);
        footSerif(0.07 + wV * 0.5, 1.0, 0.85, 0.2);
        solids.push(polyRect(adv - 0.12, 0, 0.05, 0.13));
        solids.push(polyRect(adv - 0.11, 0.86, 0.05, 0.14));
      }
      return { adv, solids, holes, afterSolids };
    }
    case 'F': {
      const adv = 0.59;
      stem(0.07, 0, 1.0);
      bar(0.07, 0, adv - 0.06, wH * 1.08);
      bar(0.07, 0.47, adv - 0.13, wH * 1.02);
      capSerif(0.07 + wV * 0.5, 0, 0.85, 0.2);
      footSerif(0.07 + wV * 0.5, 1.0, 0.85, 0.95);
      if (serif) solids.push(polyRect(adv - 0.11, 0, 0.05, 0.13));
      return { adv, solids, holes, afterSolids };
    }
    case 'G': {
      const adv = 0.72;
      bowl(0.37, 0.50, 0.31, 0.50);
      holes.push(polyRect(0.47, 0.22, 0.28, 0.30));
      stem(0.68 - wV, 0.50, 0.96, wV, true);
      bar(0.39, 0.49, 0.68, wH * 1.12, true);
      return ret(adv);
    }
    case 'H': {
      const adv = 0.73;
      stem(0.07, 0, 1.0);
      stem(adv - 0.07 - wV, 0, 1.0);
      bar(0.07, 0.46, adv - 0.07, wH * 1.05);
      capSerif(0.07 + wV * 0.5, 0, 0.85, 0.85);
      footSerif(0.07 + wV * 0.5, 1.0, 0.85, 0.85);
      capSerif(adv - 0.07 - wV * 0.5, 0, 0.85, 0.85);
      footSerif(adv - 0.07 - wV * 0.5, 1.0, 0.85, 0.85);
      return { adv, solids, holes, afterSolids };
    }
    case 'I': {
      const adv = serif ? 0.38 : 0.30;
      const cx = adv * 0.5;
      stem(cx - wV * 0.5, 0, 1.0);
      capSerif(cx, 0, 1.05, 1.05);
      footSerif(cx, 1.0, 1.05, 1.05);
      return { adv, solids, holes, afterSolids };
    }
    case 'J': {
      const adv = 0.54;
      const rx = adv - 0.09 - wV * 0.5;
      stem(rx - wV * 0.5, 0, 0.72);
      capSerif(rx, 0, 0.9, 0.9);
      // Downward hook curving down to y=0.96 then up-left
      curve(
        sampleCubic(
          { x: rx, y: 0.70 },
          { x: rx, y: 0.98 },
          { x: 0.14, y: 1.00 },
          { x: 0.09, y: 0.77 },
          14,
        ),
      );
      return { adv, solids, holes, afterSolids };
    }
    case 'K': {
      const adv = 0.68;
      stem(0.07, 0, 1.0);
      capSerif(0.07 + wV * 0.5, 0, 0.85, 0.85);
      footSerif(0.07 + wV * 0.5, 1.0, 0.85, 0.85);
      solids.push(diagBar(adv - 0.11, 0, 0.07 + wV * 0.85, 0.56, wV * 0.88));
      solids.push(diagBar(0.24, 0.44, adv - 0.08, 1.0, wV * 1.05));
      footSerif(adv - 0.09, 1.0, 0.6, 0.85);
      return { adv, solids, holes, afterSolids };
    }
    case 'L': {
      const adv = 0.58;
      stem(0.07, 0, 1.0);
      bar(0.07, 1.0 - wH * 1.08, adv - 0.05, wH * 1.08);
      capSerif(0.07 + wV * 0.5, 0, 0.85, 0.85);
      footSerif(0.07 + wV * 0.5, 1.0, 0.85, 0.2);
      if (serif) solids.push(polyRect(adv - 0.10, 0.85, 0.05, 0.15));
      return { adv, solids, holes, afterSolids };
    }
    case 'M': {
      const adv = 0.86;
      stem(0.06, 0, 1.0, wV * 0.92);
      stem(adv - 0.06 - wV * 0.98, 0, 1.0, wV * 0.98);
      solids.push(diagBar(0.06 + wV * 0.5, 0, adv * 0.5, 0.82, wV * 0.92));
      solids.push(diagBar(adv - 0.06 - wV * 0.5, 0, adv * 0.5, 0.82, wV * 0.86));
      capSerif(0.06 + wV * 0.46, 0, 0.8, 0.3);
      footSerif(0.06 + wV * 0.46, 1.0, 0.8, 0.8);
      capSerif(adv - 0.06 - wV * 0.49, 0, 0.3, 0.8);
      footSerif(adv - 0.06 - wV * 0.49, 1.0, 0.8, 0.8);
      return { adv, solids, holes, afterSolids };
    }
    case 'N': {
      const adv = 0.72;
      stem(0.07, 0, 1.0, wV * 0.92);
      stem(adv - 0.07 - wV * 0.92, 0, 1.0, wV * 0.92);
      solids.push(diagBar(0.07 + wV * 0.5, 0, adv - 0.07 - wV * 0.5, 1.0, wV * 0.98));
      capSerif(0.07 + wV * 0.46, 0, 0.8, 0.3);
      footSerif(0.07 + wV * 0.46, 1.0, 0.8, 0.8);
      capSerif(adv - 0.07 - wV * 0.46, 0, 0.8, 0.8);
      return { adv, solids, holes, afterSolids };
    }
    case 'O': {
      const adv = 0.76;
      bowl(adv * 0.5, 0.50, 0.32, 0.50);
      return { adv, solids, holes, afterSolids };
    }
    case 'P': {
      const adv = 0.64;
      stem(0.07, 0, 1.0);
      capSerif(0.07 + wV * 0.5, 0, 0.85, 0.2);
      footSerif(0.07 + wV * 0.5, 1.0, 0.85, 0.95);
      solids.push(polyRect(0.07, 0, 0.30, 0.56));
      solids.push(polyEllipse(0.37, 0.28, 0.22, 0.28, 18));
      holes.push(polyRect(0.07 + wV, wH, 0.30 - wV, 0.56 - wH * 2));
      holes.push(polyEllipse(0.37, 0.28, Math.max(0.02, 0.22 - wV), Math.max(0.02, 0.28 - wH), 16));
      return { adv, solids, holes, afterSolids };
    }
    case 'Q': {
      const adv = 0.76;
      bowl(adv * 0.5, 0.49, 0.32, 0.49);
      afterSolids.push(diagBar(0.45, 0.76, 0.69, 1.07, wV * 0.9));
      return ret(adv);
    }
    case 'R': {
      const adv = 0.68;
      stem(0.07, 0, 1.0);
      capSerif(0.07 + wV * 0.5, 0, 0.85, 0.2);
      footSerif(0.07 + wV * 0.5, 1.0, 0.85, 0.85);
      solids.push(polyRect(0.07, 0, 0.31, 0.54));
      solids.push(polyEllipse(0.38, 0.27, 0.22, 0.27, 18));
      holes.push(polyRect(0.07 + wV, wH, 0.31 - wV, 0.54 - wH * 2));
      holes.push(polyEllipse(0.38, 0.27, Math.max(0.02, 0.22 - wV), Math.max(0.02, 0.27 - wH), 16));
      solids.push(diagBar(0.35, 0.50, adv - 0.07, 1.0, wV * 1.02));
      footSerif(adv - 0.08, 1.0, 0.5, 0.85);
      return { adv, solids, holes, afterSolids };
    }
    case 'S': {
      const adv = 0.62;
      const pts = [
        ...sampleCubic(
          { x: 0.53, y: 0.17 },
          { x: 0.49, y: 0.01 },
          { x: 0.10, y: 0.01 },
          { x: 0.10, y: 0.23 },
          10,
        ),
        ...sampleCubic(
          { x: 0.10, y: 0.23 },
          { x: 0.10, y: 0.48 },
          { x: 0.54, y: 0.49 },
          { x: 0.54, y: 0.76 },
          12,
        ),
        ...sampleCubic(
          { x: 0.54, y: 0.76 },
          { x: 0.54, y: 1.00 },
          { x: 0.12, y: 1.00 },
          { x: 0.08, y: 0.82 },
          10,
        ),
      ];
      curve(pts, wV * 1.02, wH * 1.12);
      return { adv, solids, holes, afterSolids };
    }
    case 'T': {
      const adv = 0.66;
      const cx = adv * 0.5;
      stem(cx - wV * 0.5, 0, 1.0);
      bar(0.04, 0, adv - 0.04, wH * 1.1);
      footSerif(cx, 1.0, 1.05, 1.05);
      if (serif) {
        solids.push(polyRect(0.04, 0, 0.05, 0.14));
        solids.push(polyRect(adv - 0.09, 0, 0.05, 0.14));
      }
      return { adv, solids, holes, afterSolids };
    }
    case 'U': {
      const adv = 0.72;
      const lx = 0.08 + wV * 0.5;
      const rx = adv - 0.08 - wV * 0.5;
      stem(lx - wV * 0.5, 0, 0.67);
      stem(rx - wV * 0.5, 0, 0.67);
      capSerif(lx, 0, 0.85, 0.85);
      capSerif(rx, 0, 0.85, 0.85);
      curve(
        sampleCubic(
          { x: lx, y: 0.65 },
          { x: lx, y: 1.01 },
          { x: rx, y: 1.01 },
          { x: rx, y: 0.65 },
          16,
        ),
      );
      return { adv, solids, holes, afterSolids };
    }
    case 'V': {
      const adv = 0.70;
      const cx = adv * 0.5;
      solids.push(diagBar(0.07 + wV * 0.45, 0, cx, 1.0, wV * 1.02));
      solids.push(diagBar(adv - 0.07 - wV * 0.45, 0, cx, 1.0, wV * 0.88));
      capSerif(0.07 + wV * 0.45, 0, 0.85, 0.85);
      capSerif(adv - 0.07 - wV * 0.45, 0, 0.85, 0.85);
      return { adv, solids, holes, afterSolids };
    }
    case 'W': {
      const adv = 0.94;
      const s1 = 0.06 + wV * 0.45;
      const s2 = adv * 0.30;
      const s3 = adv * 0.50;
      const s4 = adv * 0.70;
      const s5 = adv - 0.06 - wV * 0.45;
      solids.push(diagBar(s1, 0, s2, 1.0, wV * 0.94));
      solids.push(diagBar(s3, 0.16, s2, 1.0, wV * 0.82));
      solids.push(diagBar(s3, 0.16, s4, 1.0, wV * 0.92));
      solids.push(diagBar(s5, 0, s4, 1.0, wV * 0.82));
      capSerif(s1, 0, 0.75, 0.75);
      capSerif(s5, 0, 0.75, 0.75);
      return { adv, solids, holes, afterSolids };
    }
    case 'X': {
      const adv = 0.68;
      solids.push(diagBar(0.08 + wV * 0.4, 0, adv - 0.08 - wV * 0.4, 1.0, wV * 1.0));
      solids.push(diagBar(adv - 0.08 - wV * 0.4, 0, 0.08 + wV * 0.4, 1.0, wV * 0.88));
      capSerif(0.08 + wV * 0.4, 0, 0.8, 0.8);
      capSerif(adv - 0.08 - wV * 0.4, 0, 0.8, 0.8);
      footSerif(0.08 + wV * 0.4, 1.0, 0.8, 0.8);
      footSerif(adv - 0.08 - wV * 0.4, 1.0, 0.8, 0.8);
      return { adv, solids, holes, afterSolids };
    }
    case 'Y': {
      const adv = 0.66;
      const cx = adv * 0.5;
      solids.push(diagBar(0.07 + wV * 0.4, 0, cx, 0.54, wV * 0.98));
      solids.push(diagBar(adv - 0.07 - wV * 0.4, 0, cx, 0.54, wV * 0.86));
      stem(cx - wV * 0.5, 0.50, 1.0);
      capSerif(0.07 + wV * 0.4, 0, 0.8, 0.8);
      capSerif(adv - 0.07 - wV * 0.4, 0, 0.8, 0.8);
      footSerif(cx, 1.0, 0.95, 0.95);
      return { adv, solids, holes, afterSolids };
    }
    case 'Z': {
      const adv = 0.64;
      bar(0.06, 0, adv - 0.06, wH * 1.1);
      bar(0.06, 1.0 - wH * 1.1, adv - 0.06, wH * 1.1);
      solids.push(diagBar(adv - 0.08 - wV * 0.45, wH * 0.5, 0.08 + wV * 0.45, 1.0 - wH * 0.5, wV * 0.98));
      return { adv, solids, holes, afterSolids };
    }

    // -------------------- LOWERCASE --------------------
    case 'a': {
      const adv = 0.56;
      const rx = adv - 0.07 - wV * 0.5;
      // Top hood arching UP over xTop and down right stem
      curve(
        sampleCubic(
          { x: 0.11, y: xTop + 0.12 },
          { x: 0.15, y: xTop - 0.02 },
          { x: rx, y: xTop - 0.01 },
          { x: rx, y: xTop + 0.18 },
          12,
        ),
      );
      stem(rx - wV * 0.5, xTop + 0.15, 1.0, wV, true);
      footSerif(rx, 1.0, 0.1, 0.8);
      // Lower closed bowl
      bowl(0.28, 0.82, 0.21, 0.18, wV * 0.9, wH * 0.95);
      return ret(adv);
    }
    case 'b': {
      const adv = 0.59;
      stem(0.07, 0, 1.0, wV, true);
      capSerif(0.07 + wV * 0.5, 0, 0.85, 0.1);
      bowl(0.32, (xTop + 1.0) * 0.5, 0.22, (1.0 - xTop) * 0.5, wV * 0.95, wH * 0.95);
      return ret(adv);
    }
    case 'c': {
      const adv = 0.52;
      bowl(0.29, (xTop + 1.0) * 0.5, 0.23, (1.0 - xTop) * 0.5, wV * 0.95, wH * 1.0);
      holes.push(polyRect(0.37, xTop + 0.14, 0.20, 0.32));
      return ret(adv);
    }
    case 'd': {
      const adv = 0.59;
      const rx = adv - 0.07 - wV;
      stem(rx, 0, 1.0, wV, true);
      capSerif(rx + wV * 0.5, 0, 0.85, 0.1);
      footSerif(rx + wV * 0.5, 1.0, 0.1, 0.8);
      bowl(0.27, (xTop + 1.0) * 0.5, 0.22, (1.0 - xTop) * 0.5, wV * 0.95, wH * 0.95);
      return ret(adv);
    }
    case 'e': {
      const adv = 0.55;
      const cy = (xTop + 1.0) * 0.5;
      const ry = (1.0 - xTop) * 0.5;
      bowl(0.28, cy, 0.23, ry, wV * 0.96, wH * 1.08);
      // Cut open lower-right gap while afterSolids draws a razor-sharp unbroken crossbar!
      holes.push(polyRect(0.34, cy + wH * 0.45, 0.22, 0.18));
      bar(0.07, cy - wH * 0.48, 0.50, wH * 1.15, true);
      return ret(adv);
    }
    case 'f': {
      const adv = 0.37;
      const sx = 0.13;
      stem(sx, 0.14, 1.0);
      curve(
        sampleQuad(
          { x: sx + wV * 0.5, y: 0.16 },
          { x: sx + wV * 0.5, y: 0.0 },
          { x: adv - 0.03, y: 0.04 },
          10,
        ),
      );
      bar(0.03, xTop, adv - 0.03, wH * 1.05);
      footSerif(sx + wV * 0.5, 1.0, 0.85, 0.95);
      return { adv, solids, holes, afterSolids };
    }
    case 'g': {
      const adv = 0.58;
      const rx = adv - 0.07 - wV * 0.5;
      // Clean single-story editorial g: crisp closed oval + right stem + downward hook
      bowl(0.27, (xTop + 0.96) * 0.5, 0.21, (0.96 - xTop) * 0.5, wV * 0.92, wH * 0.95);
      stem(rx - wV * 0.5, xTop, 1.06, wV, true);
      afterSolids.push(
        ribbonFromCurve(
          sampleCubic(
            { x: rx, y: 1.02 },
            { x: rx, y: 1.24 },
            { x: 0.14, y: 1.24 },
            { x: 0.10, y: 1.12 },
            14,
          ),
          wV,
          wH,
        ),
      );
      return ret(adv);
    }
    case 'h': {
      const adv = 0.59;
      const lx = 0.07 + wV * 0.5;
      const rx = adv - 0.07 - wV * 0.5;
      stem(0.07, 0, 1.0);
      capSerif(lx, 0, 0.85, 0.1);
      footSerif(lx, 1.0, 0.85, 0.75);
      // STRICT UPWARD ARCH (y goes up toward xTop=0.39, then down to 1.0)
      curve(
        sampleCubic(
          { x: lx, y: xTop + 0.18 },
          { x: lx + 0.06, y: xTop - 0.01 },
          { x: rx, y: xTop - 0.01 },
          { x: rx, y: xTop + 0.22 },
          14,
        ),
      );
      stem(rx - wV * 0.5, xTop + 0.20, 1.0);
      footSerif(rx, 1.0, 0.75, 0.85);
      return { adv, solids, holes, afterSolids };
    }
    case 'i': {
      const adv = 0.29;
      const cx = adv * 0.5;
      stem(cx - wV * 0.5, xTop, 1.0);
      capSerif(cx, xTop, 0.9, 0.15);
      footSerif(cx, 1.0, 0.95, 0.95);
      solids.push(polyEllipse(cx, 0.16, wV * 0.62, wV * 0.62, 12));
      return { adv, solids, holes, afterSolids };
    }
    case 'j': {
      const adv = 0.31;
      const cx = adv * 0.58;
      stem(cx - wV * 0.5, xTop, 1.02);
      capSerif(cx, xTop, 0.85, 0.15);
      // Downward descender hook to y=1.22
      curve(
        sampleQuad(
          { x: cx, y: 1.00 },
          { x: cx, y: 1.24 },
          { x: 0.03, y: 1.20 },
          10,
        ),
      );
      solids.push(polyEllipse(cx, 0.16, wV * 0.62, wV * 0.62, 12));
      return { adv, solids, holes, afterSolids };
    }
    case 'k': {
      const adv = 0.55;
      stem(0.07, 0, 1.0);
      capSerif(0.07 + wV * 0.5, 0, 0.85, 0.1);
      footSerif(0.07 + wV * 0.5, 1.0, 0.85, 0.8);
      solids.push(diagBar(adv - 0.09, xTop, 0.07 + wV * 0.8, 0.72, wV * 0.85));
      solids.push(diagBar(0.22, 0.62, adv - 0.07, 1.0, wV * 0.96));
      footSerif(adv - 0.08, 1.0, 0.5, 0.85);
      return { adv, solids, holes, afterSolids };
    }
    case 'l': {
      const adv = 0.29;
      const cx = adv * 0.5;
      stem(cx - wV * 0.5, 0, 1.0);
      capSerif(cx, 0, 0.9, 0.15);
      footSerif(cx, 1.0, 0.95, 0.95);
      return { adv, solids, holes, afterSolids };
    }
    case 'm': {
      const adv = 0.86;
      const x1 = 0.06 + wV * 0.45;
      const x2 = adv * 0.5;
      const x3 = adv - 0.06 - wV * 0.45;
      const wM = wV * 0.92;
      stem(x1 - wM * 0.5, xTop, 1.0, wM);
      capSerif(x1, xTop, 0.75, 0.1);
      footSerif(x1, 1.0, 0.75, 0.6);
      // Arch 1: STRICT UPWARD ARCH
      curve(
        sampleCubic(
          { x: x1, y: xTop + 0.18 },
          { x: x1 + 0.05, y: xTop - 0.01 },
          { x: x2, y: xTop - 0.01 },
          { x: x2, y: xTop + 0.22 },
          12,
        ),
        wM,
        wH,
      );
      stem(x2 - wM * 0.5, xTop + 0.20, 1.0, wM);
      footSerif(x2, 1.0, 0.55, 0.55);
      // Arch 2: STRICT UPWARD ARCH
      curve(
        sampleCubic(
          { x: x2, y: xTop + 0.18 },
          { x: x2 + 0.05, y: xTop - 0.01 },
          { x: x3, y: xTop - 0.01 },
          { x: x3, y: xTop + 0.22 },
          12,
        ),
        wM,
        wH,
      );
      stem(x3 - wM * 0.5, xTop + 0.20, 1.0, wM);
      footSerif(x3, 1.0, 0.6, 0.75);
      return { adv, solids, holes, afterSolids };
    }
    case 'n': {
      const adv = 0.59;
      const lx = 0.07 + wV * 0.5;
      const rx = adv - 0.07 - wV * 0.5;
      stem(0.07, xTop, 1.0);
      capSerif(lx, xTop, 0.8, 0.1);
      footSerif(lx, 1.0, 0.8, 0.75);
      // STRICT UPWARD ARCH
      curve(
        sampleCubic(
          { x: lx, y: xTop + 0.18 },
          { x: lx + 0.06, y: xTop - 0.01 },
          { x: rx, y: xTop - 0.01 },
          { x: rx, y: xTop + 0.22 },
          14,
        ),
      );
      stem(rx - wV * 0.5, xTop + 0.20, 1.0);
      footSerif(rx, 1.0, 0.75, 0.85);
      return { adv, solids, holes, afterSolids };
    }
    case 'o': {
      const adv = 0.57;
      bowl(adv * 0.5, (xTop + 1.0) * 0.5, 0.23, (1.0 - xTop) * 0.5, wV * 0.96, wH * 1.0);
      return { adv, solids, holes, afterSolids };
    }
    case 'p': {
      const adv = 0.59;
      stem(0.07, xTop, 1.24, wV, true);
      capSerif(0.07 + wV * 0.5, xTop, 0.8, 0.1);
      footSerif(0.07 + wV * 0.5, 1.24, 0.85, 0.85);
      bowl(0.32, (xTop + 1.0) * 0.5, 0.22, (1.0 - xTop) * 0.5, wV * 0.95, wH * 0.95);
      return ret(adv);
    }
    case 'q': {
      const adv = 0.59;
      const rx = adv - 0.07 - wV;
      stem(rx, xTop, 1.24, wV, true);
      footSerif(rx + wV * 0.5, 1.24, 0.85, 0.85);
      bowl(0.27, (xTop + 1.0) * 0.5, 0.22, (1.0 - xTop) * 0.5, wV * 0.95, wH * 0.95);
      return ret(adv);
    }
    case 'r': {
      const adv = 0.40;
      const lx = 0.07 + wV * 0.5;
      stem(0.07, xTop, 1.0);
      capSerif(lx, xTop, 0.8, 0.1);
      footSerif(lx, 1.0, 0.85, 0.95);
      // STRICT UPWARD SHOULDER ARCH curving up to xTop=0.39 and right
      curve(
        sampleCubic(
          { x: lx, y: xTop + 0.18 },
          { x: lx + 0.05, y: xTop - 0.01 },
          { x: adv - 0.08, y: xTop - 0.01 },
          { x: adv - 0.04, y: xTop + 0.07 },
          12,
        ),
      );
      return { adv, solids, holes, afterSolids };
    }
    case 's': {
      const adv = 0.49;
      const pts = [
        ...sampleCubic(
          { x: 0.42, y: xTop + 0.11 },
          { x: 0.39, y: xTop - 0.01 },
          { x: 0.09, y: xTop - 0.01 },
          { x: 0.09, y: xTop + 0.15 },
          9,
        ),
        ...sampleCubic(
          { x: 0.09, y: xTop + 0.15 },
          { x: 0.09, y: xTop + 0.30 },
          { x: 0.43, y: xTop + 0.31 },
          { x: 0.43, y: 0.85 },
          10,
        ),
        ...sampleCubic(
          { x: 0.43, y: 0.85 },
          { x: 0.43, y: 1.01 },
          { x: 0.11, y: 1.01 },
          { x: 0.07, y: 0.89 },
          9,
        ),
      ];
      curve(pts, wV * 0.98, wH * 1.10);
      return { adv, solids, holes, afterSolids };
    }
    case 't': {
      const adv = 0.38;
      const sx = 0.12 + wV * 0.5;
      stem(sx - wV * 0.5, 0.16, 0.86);
      curve(
        sampleQuad(
          { x: sx, y: 0.84 },
          { x: sx, y: 1.00 },
          { x: adv - 0.04, y: 0.96 },
          10,
        ),
      );
      bar(0.03, xTop, adv - 0.04, wH * 1.05);
      return { adv, solids, holes, afterSolids };
    }
    case 'u': {
      const adv = 0.59;
      const lx = 0.07 + wV * 0.5;
      const rx = adv - 0.07 - wV * 0.5;
      stem(0.07, xTop, 0.80);
      capSerif(lx, xTop, 0.8, 0.1);
      // STRICT DOWNWARD BOWL (y goes down to 1.00, then up to right stem)
      curve(
        sampleCubic(
          { x: lx, y: 0.78 },
          { x: lx, y: 1.01 },
          { x: rx - 0.04, y: 1.01 },
          { x: rx, y: 0.80 },
          14,
        ),
      );
      stem(rx - wV * 0.5, xTop, 1.0);
      capSerif(rx, xTop, 0.8, 0.1);
      footSerif(rx, 1.0, 0.1, 0.85);
      return { adv, solids, holes, afterSolids };
    }
    case 'v': {
      const adv = 0.54;
      const cx = adv * 0.5;
      solids.push(diagBar(0.06 + wV * 0.4, xTop, cx, 1.0, wV * 0.96));
      solids.push(diagBar(adv - 0.06 - wV * 0.4, xTop, cx, 1.0, wV * 0.84));
      capSerif(0.06 + wV * 0.4, xTop, 0.7, 0.7);
      capSerif(adv - 0.06 - wV * 0.4, xTop, 0.7, 0.7);
      return { adv, solids, holes, afterSolids };
    }
    case 'w': {
      const adv = 0.78;
      const s1 = 0.05 + wV * 0.4;
      const s2 = adv * 0.30;
      const s3 = adv * 0.50;
      const s4 = adv * 0.70;
      const s5 = adv - 0.05 - wV * 0.4;
      solids.push(diagBar(s1, xTop, s2, 1.0, wV * 0.90));
      solids.push(diagBar(s3, xTop + 0.08, s2, 1.0, wV * 0.80));
      solids.push(diagBar(s3, xTop + 0.08, s4, 1.0, wV * 0.88));
      solids.push(diagBar(s5, xTop, s4, 1.0, wV * 0.80));
      return { adv, solids, holes, afterSolids };
    }
    case 'x': {
      const adv = 0.53;
      solids.push(diagBar(0.06 + wV * 0.4, xTop, adv - 0.06 - wV * 0.4, 1.0, wV * 0.95));
      solids.push(diagBar(adv - 0.06 - wV * 0.4, xTop, 0.06 + wV * 0.4, 1.0, wV * 0.84));
      return { adv, solids, holes, afterSolids };
    }
    case 'y': {
      const adv = 0.55;
      solids.push(diagBar(0.06 + wV * 0.4, xTop, adv * 0.48, 0.96, wV * 0.95));
      solids.push(diagBar(adv - 0.06 - wV * 0.4, xTop, 0.16, 1.24, wV * 0.88));
      return { adv, solids, holes, afterSolids };
    }
    case 'z': {
      const adv = 0.51;
      bar(0.06, xTop, adv - 0.06, wH * 1.08);
      bar(0.06, 1.0 - wH * 1.08, adv - 0.06, wH * 1.08);
      solids.push(diagBar(adv - 0.08 - wV * 0.4, xTop + wH * 0.4, 0.08 + wV * 0.4, 1.0 - wH * 0.4, wV * 0.94));
      return { adv, solids, holes, afterSolids };
    }

    // -------------------- DIGITS --------------------
    case '0': {
      const adv = 0.60;
      bowl(adv * 0.5, 0.50, 0.24, 0.50, wV * 0.96, wH * 1.0);
      return { adv, solids, holes, afterSolids };
    }
    case '1': {
      const adv = 0.50;
      const cx = adv * 0.54;
      stem(cx - wV * 0.5, 0, 1.0);
      solids.push(diagBar(cx - 0.01, 0.04, 0.09, 0.24, wV * 0.82));
      bar(0.09, 1.0 - wH * 1.1, adv - 0.07, wH * 1.1);
      return { adv, solids, holes, afterSolids };
    }
    case '2': {
      const adv = 0.58;
      curve(
        sampleCubic(
          { x: 0.09, y: 0.25 },
          { x: 0.11, y: 0.00 },
          { x: 0.50, y: 0.00 },
          { x: 0.50, y: 0.26 },
          14,
        ),
        wV * 0.96,
        wH * 1.05,
      );
      solids.push(diagBar(0.49, 0.25, 0.11, 0.94, wV * 0.95));
      bar(0.06, 1.0 - wH * 1.15, adv - 0.06, wH * 1.15);
      return { adv, solids, holes, afterSolids };
    }
    case '3': {
      const adv = 0.58;
      curve(
        sampleCubic(
          { x: 0.10, y: 0.20 },
          { x: 0.14, y: 0.00 },
          { x: 0.49, y: 0.02 },
          { x: 0.48, y: 0.26 },
          10,
        ),
        wV * 0.96,
        wH * 1.06,
      );
      curve(
        sampleCubic(
          { x: 0.48, y: 0.26 },
          { x: 0.47, y: 0.45 },
          { x: 0.28, y: 0.47 },
          { x: 0.22, y: 0.47 },
          8,
        ),
        wV * 0.95,
        wH * 1.06,
      );
      curve(
        sampleCubic(
          { x: 0.22, y: 0.48 },
          { x: 0.52, y: 0.48 },
          { x: 0.53, y: 1.00 },
          { x: 0.26, y: 0.98 },
          12,
        ),
        wV * 0.98,
        wH * 1.06,
      );
      curve(
        sampleQuad({ x: 0.26, y: 0.98 }, { x: 0.12, y: 0.97 }, { x: 0.08, y: 0.81 }, 6),
        wV * 0.94,
        wH * 1.06,
      );
      return { adv, solids, holes, afterSolids };
    }
    case '4': {
      const adv = 0.60;
      const sx = adv - 0.14 - wV * 0.5;
      stem(sx - wV * 0.5, 0, 1.0);
      solids.push(diagBar(sx - 0.01, 0.02, 0.08, 0.70, wV * 0.86));
      bar(0.05, 0.67, adv - 0.05, wH * 1.12);
      footSerif(sx, 1.0, 0.8, 0.8);
      return { adv, solids, holes, afterSolids };
    }
    case '5': {
      const adv = 0.58;
      bar(0.11, 0, adv - 0.09, wH * 1.15);
      stem(0.11, 0, 0.47, wV * 0.95);
      curve(
        sampleCubic(
          { x: 0.13, y: 0.45 },
          { x: 0.52, y: 0.34 },
          { x: 0.55, y: 0.99 },
          { x: 0.26, y: 0.98 },
          14,
        ),
        wV * 0.98,
        wH * 1.08,
      );
      curve(
        sampleQuad({ x: 0.26, y: 0.98 }, { x: 0.12, y: 0.97 }, { x: 0.08, y: 0.81 }, 6),
        wV * 0.92,
        wH * 1.08,
      );
      return { adv, solids, holes, afterSolids };
    }
    case '6': {
      const adv = 0.59;
      bowl(0.30, 0.72, 0.23, 0.28, wV * 0.95, wH * 1.02);
      curve(
        sampleCubic(
          { x: 0.12, y: 0.70 },
          { x: 0.08, y: 0.18 },
          { x: 0.28, y: 0.01 },
          { x: 0.49, y: 0.08 },
          14,
        ),
        wV * 0.96,
        wH * 1.04,
      );
      return { adv, solids, holes, afterSolids };
    }
    case '7': {
      const adv = 0.56;
      bar(0.06, 0, adv - 0.06, wH * 1.15);
      solids.push(diagBar(adv - 0.09 - wV * 0.35, wH * 0.5, 0.19, 1.0, wV * 0.98));
      return { adv, solids, holes, afterSolids };
    }
    case '8': {
      const adv = 0.60;
      bowl(adv * 0.5, 0.25, 0.21, 0.25, wV * 0.92, wH * 1.0);
      bowl(adv * 0.5, 0.73, 0.24, 0.27, wV * 0.96, wH * 1.02);
      return { adv, solids, holes, afterSolids };
    }
    case '9': {
      const adv = 0.59;
      bowl(0.29, 0.28, 0.23, 0.28, wV * 0.95, wH * 1.02);
      curve(
        sampleCubic(
          { x: 0.47, y: 0.30 },
          { x: 0.51, y: 0.82 },
          { x: 0.31, y: 0.99 },
          { x: 0.11, y: 0.92 },
          14,
        ),
        wV * 0.96,
        wH * 1.04,
      );
      return { adv, solids, holes, afterSolids };
    }

    // -------------------- PUNCTUATION & SYMBOLS --------------------
    case '.': {
      const adv = 0.25;
      solids.push(polyEllipse(adv * 0.5, 0.92, wV * 0.66, wV * 0.66, 12));
      return { adv, solids, holes, afterSolids };
    }
    case ',': {
      const adv = 0.26;
      solids.push(polyEllipse(adv * 0.52, 0.91, wV * 0.62, wV * 0.62, 12));
      solids.push(diagBar(adv * 0.56, 0.93, adv * 0.34, 1.15, wV * 0.56));
      return { adv, solids, holes, afterSolids };
    }
    case ':': {
      const adv = 0.27;
      solids.push(polyEllipse(adv * 0.5, 0.46, wV * 0.62, wV * 0.62, 12));
      solids.push(polyEllipse(adv * 0.5, 0.92, wV * 0.62, wV * 0.62, 12));
      return { adv, solids, holes, afterSolids };
    }
    case ';': {
      const adv = 0.27;
      solids.push(polyEllipse(adv * 0.5, 0.46, wV * 0.62, wV * 0.62, 12));
      solids.push(polyEllipse(adv * 0.52, 0.91, wV * 0.62, wV * 0.62, 12));
      solids.push(diagBar(adv * 0.56, 0.93, adv * 0.34, 1.15, wV * 0.56));
      return { adv, solids, holes, afterSolids };
    }
    case '!': {
      const adv = 0.28;
      const cx = adv * 0.5;
      stem(cx - wV * 0.5, 0, 0.72);
      solids.push(polyEllipse(cx, 0.92, wV * 0.64, wV * 0.64, 12));
      return { adv, solids, holes, afterSolids };
    }
    case '?': {
      const adv = 0.52;
      curve(
        sampleCubic(
          { x: 0.10, y: 0.24 },
          { x: 0.12, y: 0.00 },
          { x: 0.45, y: 0.00 },
          { x: 0.44, y: 0.26 },
          12,
        ),
        wV * 0.94,
        wH * 1.04,
      );
      curve(
        sampleQuad({ x: 0.44, y: 0.26 }, { x: 0.42, y: 0.48 }, { x: 0.25, y: 0.55 }, 8),
        wV * 0.92,
        wH * 1.0,
      );
      stem(0.25 - wV * 0.46, 0.54, 0.72, wV * 0.92);
      solids.push(polyEllipse(0.25, 0.92, wV * 0.64, wV * 0.64, 12));
      return { adv, solids, holes, afterSolids };
    }
    case '-': {
      const adv = 0.36;
      bar(0.05, 0.56, adv - 0.05, wH * 1.1);
      return { adv, solids, holes, afterSolids };
    }
    case '—': {
      const adv = 0.68;
      bar(0.04, 0.56, adv - 0.04, wH * 1.05);
      return { adv, solids, holes, afterSolids };
    }
    case '•':
    case '·': {
      const adv = 0.36;
      const r = norm === '•' ? 0.125 : 0.095;
      solids.push(polyEllipse(adv * 0.5, 0.56, r, r, 12));
      return ret(adv);
    }
    case '/': {
      const adv = 0.42;
      solids.push(diagBar(adv - 0.06, 0, 0.06, 1.04, wV * 0.78));
      return { adv, solids, holes, afterSolids };
    }
    case '+': {
      const adv = 0.56;
      const cx = adv * 0.5;
      bar(0.07, 0.52 - wH * 0.55, adv - 0.07, wH * 1.1);
      stem(cx - wV * 0.48, 0.26, 0.78, wV * 0.96);
      return { adv, solids, holes, afterSolids };
    }
    case '=': {
      const adv = 0.56;
      bar(0.07, 0.39, adv - 0.07, wH * 1.05);
      bar(0.07, 0.63, adv - 0.07, wH * 1.05);
      return { adv, solids, holes, afterSolids };
    }
    case '~': {
      const adv = 0.54;
      curve(
        sampleCubic(
          { x: 0.06, y: 0.58 },
          { x: 0.20, y: 0.36 },
          { x: 0.34, y: 0.76 },
          { x: 0.48, y: 0.52 },
          14,
        ),
        wV * 0.85,
        wH * 1.1,
      );
      return { adv, solids, holes, afterSolids };
    }
    case '≈': {
      const adv = 0.56;
      for (const dy of [-0.13, 0.13]) {
        curve(
          sampleCubic(
            { x: 0.06, y: 0.56 + dy },
            { x: 0.20, y: 0.38 + dy },
            { x: 0.36, y: 0.72 + dy },
            { x: 0.50, y: 0.52 + dy },
            14,
          ),
          wV * 0.78,
          wH * 1.0,
        );
      }
      return { adv, solids, holes, afterSolids };
    }
    case '%': {
      const adv = 0.76;
      solids.push(diagBar(adv - 0.12, 0.02, 0.12, 0.98, wV * 0.74));
      bowl(0.20, 0.22, 0.14, 0.18, wV * 0.68, wH * 0.82);
      bowl(adv - 0.20, 0.78, 0.14, 0.18, wV * 0.68, wH * 0.82);
      return { adv, solids, holes, afterSolids };
    }
    case '$': {
      const adv = 0.60;
      const pts = [
        ...sampleCubic(
          { x: 0.50, y: 0.22 },
          { x: 0.46, y: 0.06 },
          { x: 0.11, y: 0.06 },
          { x: 0.11, y: 0.27 },
          10,
        ),
        ...sampleCubic(
          { x: 0.11, y: 0.27 },
          { x: 0.11, y: 0.49 },
          { x: 0.51, y: 0.50 },
          { x: 0.51, y: 0.74 },
          10,
        ),
        ...sampleCubic(
          { x: 0.51, y: 0.74 },
          { x: 0.51, y: 0.96 },
          { x: 0.13, y: 0.96 },
          { x: 0.09, y: 0.80 },
          10,
        ),
      ];
      curve(pts, wV * 0.94, wH * 1.05);
      stem(adv * 0.5 - wV * 0.32, -0.05, 1.06, wV * 0.64, true);
      return ret(adv);
    }
    case '&': {
      const adv = 0.72;
      // Clean ampersand: upper closed oval arching UP, lower bowl arching DOWN, crisp unbroken diagonal
      bowl(0.30, 0.23, 0.17, 0.21, wV * 0.82, wH * 0.94);
      bowl(0.31, 0.75, 0.23, 0.24, wV * 0.88, wH * 0.96);
      holes.push(polyRect(0.42, 0.52, 0.18, 0.22));
      afterSolids.push(diagBar(0.24, 0.42, 0.62, 0.98, wV * 0.92));
      afterSolids.push(diagBar(0.64, 0.52, 0.45, 0.94, wV * 0.78));
      return ret(adv);
    }
    case '(': {
      const adv = 0.34;
      curve(
        sampleCubic(
          { x: 0.28, y: -0.02 },
          { x: 0.06, y: 0.24 },
          { x: 0.06, y: 0.84 },
          { x: 0.28, y: 1.12 },
          14,
        ),
        wV * 0.85,
        wH * 0.95,
      );
      return { adv, solids, holes, afterSolids };
    }
    case ')': {
      const adv = 0.34;
      curve(
        sampleCubic(
          { x: 0.06, y: -0.02 },
          { x: 0.28, y: 0.24 },
          { x: 0.28, y: 0.84 },
          { x: 0.06, y: 1.12 },
          14,
        ),
        wV * 0.85,
        wH * 0.95,
      );
      return { adv, solids, holes, afterSolids };
    }
    case "'": {
      const adv = 0.22;
      solids.push(polyEllipse(adv * 0.52, 0.11, wV * 0.52, wV * 0.52, 10));
      solids.push(diagBar(adv * 0.54, 0.12, adv * 0.42, 0.31, wV * 0.46));
      return { adv, solids, holes, afterSolids };
    }
    case '"': {
      const adv = 0.38;
      stem(0.08, 0.04, 0.28, wV * 0.65);
      stem(0.22, 0.04, 0.28, wV * 0.65);
      return { adv, solids, holes, afterSolids };
    }
    case '#': {
      const adv = 0.62;
      solids.push(diagBar(0.24, 0.06, 0.16, 0.94, wV * 0.72));
      solids.push(diagBar(0.46, 0.06, 0.38, 0.94, wV * 0.72));
      bar(0.06, 0.33, adv - 0.06, wH * 0.95);
      bar(0.04, 0.64, adv - 0.08, wH * 0.95);
      return { adv, solids, holes, afterSolids };
    }
    case '°': {
      const adv = 0.34;
      bowl(adv * 0.5, 0.18, 0.12, 0.13, wV * 0.6, wH * 0.75);
      return { adv, solids, holes, afterSolids };
    }
    case '×': {
      const adv = 0.50;
      solids.push(diagBar(0.08, 0.26, adv - 0.08, 0.80, wV * 0.8));
      solids.push(diagBar(adv - 0.08, 0.26, 0.08, 0.80, wV * 0.8));
      return { adv, solids, holes, afterSolids };
    }
    case '€': {
      const adv = 0.64;
      bowl(0.38, 0.50, 0.28, 0.48);
      holes.push(polyRect(0.46, 0.22, 0.24, 0.56));
      bar(0.04, 0.38, 0.46, wH * 1.02, true);
      bar(0.04, 0.58, 0.43, wH * 1.02, true);
      return ret(adv);
    }
    default:
      return null;
  }
}

class TextEngine {
  private cache = new Map<string, GlyphShape | null>();
  unsupported = 0;
  clipped = 0;

  private getGlyph(ch: string, face: Face, bold: boolean, size: number): GlyphShape | null {
    const opticalKey = face === 'sans' ? (size < 9.5 ? 2 : size < 11.5 ? 1 : 0) : 0;
    const key = `${face}|${bold ? 1 : 0}|${opticalKey}|${ch}`;
    if (this.cache.has(key)) return this.cache.get(key)!;
    const opticalBoost =
      face === 'sans' ? (opticalKey === 2 ? 1.24 : opticalKey === 1 ? 1.12 : 1.0) : 1.0;
    const g = buildGlyph(ch, { serif: face === 'serif', bold, opticalBoost });
    this.cache.set(key, g);
    return g;
  }

  measure(text: string, size: number, face: Face, bold = false, sx = 1.0, tracking = 0.03): number {
    let w = 0;
    for (let i = 0; i < text.length; i++) {
      const g = this.getGlyph(text[i], face, bold, size);
      if (!g) continue;
      w += (g.adv + (i + 1 < text.length ? tracking : 0)) * size * sx;
    }
    return w;
  }

  draw(
    cv: CanvasRGB,
    text: string,
    x: number,
    yTop: number,
    size: number,
    col: RGB,
    opts: {
      face?: Face;
      bold?: boolean;
      sx?: number;
      tracking?: number;
      align?: 'left' | 'center' | 'right';
      maxW?: number;
    } = {},
  ): number {
    const face = opts.face ?? 'sans';
    const bold = opts.bold ?? false;
    const sx = opts.sx ?? (face === 'serif' ? 1.03 : 1.01);
    const tracking = opts.tracking ?? (face === 'serif' ? 0.025 : 0.032);
    const align = opts.align ?? 'left';

    const totalW = this.measure(text, size, face, bold, sx, tracking);
    if (opts.maxW !== undefined && totalW > opts.maxW + 1.5) {
      this.clipped += 1;
    }

    let curX = x;
    if (align === 'center') curX = x - totalW * 0.5;
    else if (align === 'right') curX = x - totalW;

    // Snap small sans start baseline to pixel grid for crisp edges
    const baseY = face === 'sans' && size < 12 ? Math.round(yTop) : yTop;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const g = this.getGlyph(ch, face, bold, size);
      if (!g) {
        this.unsupported += 1;
        curX += 0.4 * size * sx;
        continue;
      }
      if (g.solids.length > 0 || g.afterSolids.length > 0) {
        const gx = face === 'sans' && size < 11 ? Math.round(curX * 2) * 0.5 : curX;
        if (g.solids.length > 0) {
          const tSolids = g.solids.map((poly) =>
            poly.map((p) => ({ x: gx + p.x * size * sx, y: baseY + p.y * size })),
          );
          const tHoles = g.holes.map((poly) =>
            poly.map((p) => ({ x: gx + p.x * size * sx, y: baseY + p.y * size })),
          );
          cv.fillSolidsMinusHoles(tSolids, tHoles, col, 1);
        }
        if (g.afterSolids.length > 0) {
          const tAfter = g.afterSolids.map((poly) =>
            poly.map((p) => ({ x: gx + p.x * size * sx, y: baseY + p.y * size })),
          );
          cv.fillSolidsMinusHoles(tAfter, [], col, 1);
        }
      }
      curX += (g.adv + tracking) * size * sx;
    }
    return totalW;
  }

  // Fit single line cleanly by reducing size slightly (never condensing sx below 1.00!)
  fitSingleLine(
    text: string,
    maxW: number,
    maxSize: number,
    minSize: number,
    face: Face,
    bold: boolean,
    sx = 1.01,
    tracking = 0.025,
  ): number {
    let sz = maxSize;
    while (sz > minSize && this.measure(text, sz, face, bold, sx, tracking) > maxW) {
      sz -= 0.25;
    }
    return sz;
  }

  wrap(
    text: string,
    maxW: number,
    size: number,
    face: Face,
    bold = false,
    sx = 1.01,
    tracking = 0.03,
  ): string[] {
    const words = text.split(' ');
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      const cand = cur ? `${cur} ${w}` : w;
      if (this.measure(cand, size, face, bold, sx, tracking) <= maxW || !cur) {
        cur = cand;
      } else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }
}

// ============================================================================
// EDITORIAL ILLUSTRATION HELPERS & 16 BESPOKE LAYERED SCENES
// ============================================================================

class ScenePainter {
  readonly cv: CanvasRGB;
  readonly r: Rect;
  readonly rng: () => number;

  constructor(cv: CanvasRGB, r: Rect, seed: number) {
    this.cv = cv;
    this.r = r;
    this.rng = makeRng(seed);
  }

  px(nx: number): number {
    return this.r.x + nx * this.r.w;
  }
  py(ny: number): number {
    return this.r.y + ny * this.r.h;
  }
  pw(nw: number): number {
    return nw * this.r.w;
  }
  ph(nh: number): number {
    return nh * this.r.h;
  }

  bg(col: RGB): void {
    this.cv.fillRect(this.r.x, this.r.y, this.r.w, this.r.h, col);
  }

  rect(nx: number, ny: number, nw: number, nh: number, col: RGB, alpha = 1): void {
    this.cv.fillRect(this.px(nx), this.py(ny), this.pw(nw), this.ph(nh), col, alpha);
  }

  poly(normPts: readonly [number, number][], col: RGB, alpha = 1, jitter = 0): void {
    const pts = normPts.map(([nx, ny]) => ({
      x: this.px(nx) + (jitter ? (this.rng() - 0.5) * jitter : 0),
      y: this.py(ny) + (jitter ? (this.rng() - 0.5) * jitter : 0),
    }));
    this.cv.fillPolygon(pts, col, alpha);
  }

  outline(normPts: readonly [number, number][], col: RGB, width = 1, closed = true, alpha = 1): void {
    const pts = normPts.map(([nx, ny]) => ({ x: this.px(nx), y: this.py(ny) }));
    this.cv.drawPolyline(pts, col, width, closed, alpha);
  }

  line(x1: number, y1: number, x2: number, y2: number, col: RGB, width = 1, alpha = 1): void {
    this.cv.drawLine(this.px(x1), this.py(y1), this.px(x2), this.py(y2), col, width, alpha);
  }

  circle(nx: number, ny: number, nr: number, col: RGB, alpha = 1): void {
    this.cv.fillCircle(this.px(nx), this.py(ny), nr * Math.min(this.r.w, this.r.h), col, alpha);
  }

  ellipse(nx: number, ny: number, nrx: number, nry: number, col: RGB, alpha = 1): void {
    this.cv.fillEllipse(this.px(nx), this.py(ny), this.pw(nrx), this.ph(nry), col, alpha);
  }

  hatch(nx: number, ny: number, nw: number, nh: number, col: RGB, stepPx = 5, alpha = 0.25): void {
    const x0 = this.px(nx);
    const y0 = this.py(ny);
    const w = this.pw(nw);
    const h = this.ph(nh);
    for (let d = -h; d < w + h; d += stepPx) {
      const ax = Math.max(x0, x0 + d);
      const ay = y0 + Math.max(0, -d);
      const bx = Math.min(x0 + w, x0 + d + h);
      const by = y0 + Math.min(h, w - d);
      if (bx > ax && by > ay) {
        this.cv.drawLine(ax, ay, bx, by, col, 0.9, alpha);
      }
    }
  }
}

function drawSceneArt(cv: CanvasRGB, tx: TextEngine, artId: string, r: Rect): void {
  cv.setClip(r);
  const ink: RGB = [32, 30, 28];

  switch (artId) {
    // 1. TAIWAN HERO: Taipei 101 + misty Yangmingshan hills + giant foreground hand & ballot box + PLA jets/ships
    case 'taiwan': {
      const p = new ScenePainter(cv, r, 101);
      p.bg([216, 228, 236]); // cool morning sky
      p.rect(0, 0.56, 1, 0.44, [186, 206, 218]); // distant harbor water
      // Misty Yangmingshan mountain ridges
      p.poly(
        [
          [0, 0.72], [0.12, 0.46], [0.26, 0.54], [0.42, 0.41],
          [0.58, 0.50], [0.76, 0.42], [0.92, 0.52], [1, 0.48], [1, 0.78], [0, 0.78],
        ],
        [140, 166, 174],
      );
      p.poly(
        [
          [0, 0.78], [0.16, 0.58], [0.34, 0.65], [0.54, 0.56],
          [0.70, 0.64], [0.88, 0.57], [1, 0.63], [1, 0.85], [0, 0.85],
        ],
        [102, 132, 136],
      );
      // Taipei city skyline silhouettes
      const bldgs: [number, number, number, number][] = [
        [0.44, 0.62, 0.04, 0.24], [0.49, 0.56, 0.045, 0.30], [0.54, 0.64, 0.035, 0.22],
        [0.67, 0.60, 0.04, 0.26], [0.72, 0.66, 0.045, 0.20], [0.78, 0.68, 0.035, 0.18],
      ];
      for (const [bx, by, bw, bh] of bldgs) p.rect(bx, by, bw, bh, [76, 98, 110]);
      // Iconic Taipei 101 (right-of-center, 8 flared pagoda tiers + spire)
      const tx0 = 0.615;
      p.rect(tx0 - 0.028, 0.74, 0.056, 0.16, [44, 86, 108]);
      for (let tier = 0; tier < 8; tier++) {
        const ty = 0.68 - tier * 0.062;
        const tw = 0.025 - tier * 0.0005;
        p.poly(
          [
            [tx0 - tw * 0.86, ty + 0.058],
            [tx0 + tw * 0.86, ty + 0.058],
            [tx0 + tw * 1.12, ty],
            [tx0 - tw * 1.12, ty],
          ],
          tier % 2 === 0 ? [48, 102, 126] : [58, 114, 138],
        );
        p.line(tx0 - tw * 1.08, ty + 0.006, tx0 + tw * 1.08, ty + 0.006, [188, 218, 228], 1);
      }
      p.rect(tx0 - 0.009, 0.14, 0.018, 0.06, [44, 86, 108]);
      p.line(tx0, 0.05, tx0, 0.14, [38, 72, 92], 2);
      // Distant Taiwan Strait ships & PLA aircraft silhouettes on far right
      for (const [jx, jy] of [[0.81, 0.20], [0.87, 0.26], [0.92, 0.17]] as [number, number][]) {
        p.poly([[jx - 0.016, jy], [jx + 0.018, jy - 0.008], [jx + 0.004, jy + 0.012]], [66, 78, 92]);
      }
      for (const sx of [0.83, 0.91]) {
        p.poly([[sx - 0.026, 0.79], [sx + 0.026, 0.79], [sx + 0.020, 0.82], [sx - 0.020, 0.82]], [54, 68, 82]);
        p.rect(sx - 0.008, 0.76, 0.016, 0.03, [54, 68, 82]);
      }
      // Foreground civic plaza ledge
      p.rect(0, 0.82, 1, 0.18, [68, 76, 82]);
      // Prominent foreground ballot box (left-center, 3/4 editorial perspective)
      p.poly([[0.12, 0.52], [0.33, 0.52], [0.36, 0.59], [0.15, 0.59]], [236, 232, 222]); // top lid
      p.rect(0.12, 0.59, 0.21, 0.34, [40, 74, 108]); // front face
      p.poly([[0.33, 0.59], [0.36, 0.59], [0.36, 0.91], [0.33, 0.93]], [28, 52, 78]); // right side
      p.rect(0.18, 0.545, 0.10, 0.022, ink); // ballot slot
      p.rect(0.16, 0.67, 0.13, 0.12, [248, 244, 236]);
      tx.draw(cv, 'VOTE', p.px(0.225), p.py(0.695), 9.5, [40, 74, 108], {
        face: 'sans',
        bold: true,
        align: 'center',
      });
      // Dramatic foreground forearm & hand dropping ballot paper into slot (NOT standing pawn row!)
      p.poly([[0.0, 0.32], [0.16, 0.38], [0.22, 0.44], [0.18, 0.50], [0.0, 0.44]], [48, 56, 68]); // sleeve
      p.poly([[0.16, 0.39], [0.24, 0.41], [0.26, 0.46], [0.18, 0.48]], [222, 184, 154]); // hand
      // Folded ballot card with crimson stamp going into slot
      p.poly([[0.21, 0.43], [0.28, 0.42], [0.27, 0.555], [0.20, 0.555]], [252, 250, 245]);
      p.outline([[0.21, 0.43], [0.28, 0.42], [0.27, 0.555], [0.20, 0.555]], ink, 1, true);
      p.circle(0.24, 0.49, 0.036, PAL.brick);
      p.hatch(0.33, 0.59, 0.03, 0.34, ink, 4, 0.25);
      // Dark editorial caption ribbon at bottom
      p.rect(0, 0.85, 1, 0.15, [28, 36, 44], 0.92);
      tx.draw(
        cv,
        'Taipei 101 & local polls • Taipei says 33 PLA aircraft & 8 ships near island',
        r.x + 8,
        p.py(0.885),
        8.2,
        PAL.creamText,
        { face: 'sans', sx: 1.0 },
      );
      break;
    }

    // 2. KUNAR SCHOOL BLAST: Hindu Kush ridges + damaged school + multi-lobe smoke + rescue ambulance
    case 'kunar': {
      const p = new ScenePainter(cv, r, 202);
      p.bg([234, 214, 186]); // warm dusty Afghan ochre sky
      p.poly(
        [
          [0, 0.72], [0.14, 0.26], [0.30, 0.48], [0.48, 0.18],
          [0.66, 0.42], [0.82, 0.22], [1, 0.44], [1, 0.82], [0, 0.82],
        ],
        [182, 152, 120],
      );
      p.poly(
        [
          [0, 0.80], [0.22, 0.54], [0.46, 0.68], [0.72, 0.50], [1, 0.64], [1, 0.88], [0, 0.88],
        ],
        [148, 118, 88],
      );
      // Road / dusty valley floor
      p.rect(0, 0.78, 1, 0.22, [118, 96, 76]);
      // Damaged mud-brick school building (left-center)
      p.rect(0.10, 0.42, 0.28, 0.40, [202, 174, 138]);
      p.poly([[0.08, 0.43], [0.24, 0.26], [0.40, 0.43]], [136, 72, 52]); // broken roofline
      // Cracked wall & school windows
      for (const wx of [0.13, 0.19, 0.25]) p.rect(wx, 0.54, 0.036, 0.14, [66, 52, 42]);
      p.poly([[0.30, 0.42], [0.38, 0.42], [0.38, 0.82], [0.33, 0.74], [0.35, 0.58]], [164, 134, 102]); // blast breach
      // Fallen rubble
      p.poly([[0.34, 0.82], [0.40, 0.66], [0.47, 0.74], [0.52, 0.82]], [132, 106, 82]);
      // Multi-lobe billowing explosion smoke rising right-upward
      const smoke: [number, number, number, number, RGB][] = [
        [0.44, 0.64, 0.055, 0.26, [88, 78, 72]],
        [0.48, 0.42, 0.070, 0.30, [74, 68, 64]],
        [0.54, 0.26, 0.085, 0.28, [104, 96, 90]],
        [0.62, 0.20, 0.075, 0.24, [132, 124, 116]],
        [0.42, 0.72, 0.045, 0.18, [196, 92, 42]], // inner ember glow
      ];
      for (const [cx, cy, rx, ry, col] of smoke) p.ellipse(cx, cy, rx, ry, col);
      // White emergency ambulance rushing on right road
      p.rect(0.70, 0.50, 0.16, 0.28, [248, 246, 242]);
      p.poly([[0.86, 0.58], [0.91, 0.58], [0.93, 0.78], [0.86, 0.78]], [236, 234, 228]);
      p.rect(0.87, 0.60, 0.035, 0.09, [88, 124, 148]); // cab window
      p.rect(0.70, 0.68, 0.16, 0.05, PAL.brick); // red stripe
      p.rect(0.76, 0.54, 0.04, 0.11, PAL.brick); // medical cross vertical
      p.rect(0.745, 0.575, 0.07, 0.04, PAL.brick); // horizontal
      p.circle(0.74, 0.79, 0.13, ink);
      p.circle(0.88, 0.79, 0.13, ink);
      break;
    }

    // 3. VICTORIA ELECTION: Melbourne skyline (Eureka Tower + Arts Centre spire) + Yarra River + ballot box
    case 'victoria': {
      const p = new ScenePainter(cv, r, 303);
      p.bg([196, 220, 238]); // bright Aussie sky
      // Melbourne CBD skyline across right 65%
      const towers: [number, number, number, number, RGB][] = [
        [0.36, 0.36, 0.05, 0.42, [82, 108, 134]],
        [0.42, 0.26, 0.055, 0.52, [64, 92, 120]],
        [0.48, 0.40, 0.045, 0.38, [96, 120, 144]],
        [0.54, 0.12, 0.052, 0.66, [44, 74, 108]], // Eureka Tower!
        [0.60, 0.34, 0.055, 0.44, [78, 104, 130]],
        [0.67, 0.28, 0.06, 0.50, [62, 88, 114]],
        [0.74, 0.44, 0.05, 0.34, [96, 118, 138]],
        [0.88, 0.38, 0.06, 0.40, [74, 100, 126]],
      ];
      for (const [bx, by, bw, bh, col] of towers) p.rect(bx, by, bw, bh, col);
      // Eureka Tower iconic gold crown stripe
      p.rect(0.54, 0.12, 0.052, 0.12, [218, 174, 62]);
      // Arts Centre Melbourne iconic white lattice spire (right-of-center)
      p.poly([[0.80, 0.76], [0.835, 0.10], [0.87, 0.76]], [244, 240, 232]);
      p.outline([[0.80, 0.76], [0.835, 0.10], [0.87, 0.76]], [68, 84, 98], 1.2, true);
      // Yarra River blue ribbon + green riverbanks
      p.rect(0, 0.74, 1, 0.26, [66, 122, 162]);
      p.poly([[0, 0.76], [0.34, 0.72], [0.34, 1], [0, 1]], [74, 124, 82]);
      // Foreground Victorian ballot box (shifted right so pin 3 sits clear in blue sky)
      p.rect(0.11, 0.36, 0.18, 0.56, [32, 68, 118]);
      p.rect(0.10, 0.31, 0.20, 0.09, [238, 234, 224]);
      p.rect(0.15, 0.34, 0.10, 0.03, ink);
      // Checked white ballot sliding in
      p.poly([[0.16, 0.08], [0.25, 0.06], [0.24, 0.35], [0.15, 0.35]], [254, 252, 248]);
      p.outline([[0.16, 0.08], [0.25, 0.06], [0.24, 0.35], [0.15, 0.35]], ink, 1);
      p.line(0.18, 0.21, 0.20, 0.27, PAL.sage, 1.8);
      p.line(0.20, 0.27, 0.23, 0.14, PAL.sage, 1.8);
      // Small Southern Cross stars on ballot box front
      for (const [sx, sy] of [[0.17, 0.54], [0.20, 0.64], [0.23, 0.56], [0.20, 0.76]] as [number, number][]) {
        p.circle(sx, sy, 0.04, PAL.white);
      }
      // Festive blue/gold confetti strips right of box
      const confCols: RGB[] = [PAL.steel, [222, 174, 52], PAL.white];
      for (let i = 0; i < 9; i++) {
        p.rect(0.30 + (i % 4) * 0.015, 0.22 + Math.floor(i / 4) * 0.18, 0.010, 0.07, confCols[i % 3]);
      }
      break;
    }

    // 4. MYANMAR WEDDING STRIKE: Traditional SE Asian wooden pavilion + festive bunting + candles + dark jet overhead
    case 'myanmar': {
      const p = new ScenePainter(cv, r, 404);
      p.bg([232, 194, 134]); // warm lantern saffron dusk
      p.rect(0, 0.68, 1, 0.32, [108, 76, 56]); // warm earth veranda
      // Distant green Shan/Karenni hills
      p.poly([[0, 0.72], [0.24, 0.50], [0.58, 0.56], [0.85, 0.46], [1, 0.54], [1, 0.74], [0, 0.74]], [96, 114, 86]);
      // Traditional tiered wooden wedding pavilion (center-left)
      p.rect(0.18, 0.48, 0.46, 0.34, [132, 74, 48]);
      p.rect(0.23, 0.54, 0.36, 0.28, [246, 214, 152]); // lit warm interior
      p.poly([[0.12, 0.50], [0.41, 0.28], [0.70, 0.50]], [116, 42, 34]); // tiered curved roof
      p.poly([[0.22, 0.36], [0.41, 0.20], [0.60, 0.36]], [142, 52, 40]); // upper spire tier
      // Festive wedding bunting / umbul-umbul pennants strung across pavilion
      p.line(0.14, 0.51, 0.68, 0.51, ink, 1);
      const pennCols: RGB[] = [PAL.brick, [232, 174, 44], [248, 244, 232], [48, 126, 94]];
      for (let i = 0; i < 9; i++) {
        const bx = 0.16 + i * 0.056;
        p.poly([[bx, 0.51], [bx + 0.044, 0.51], [bx + 0.022, 0.61]], pennCols[i % 4]);
      }
      // Ceremonial glowing candles in foreground
      for (const cx of [0.28, 0.35, 0.48, 0.55]) {
        p.rect(cx - 0.012, 0.74, 0.024, 0.16, [248, 240, 224]);
        p.ellipse(cx, 0.70, 0.015, 0.055, [248, 186, 46]);
      }
      // Stark contrast: dark military jet banking high-right + broken roof shockwave on right eave
      p.poly([[0.74, 0.28], [0.89, 0.20], [0.84, 0.32], [0.80, 0.28]], [36, 38, 44]);
      p.poly([[0.64, 0.44], [0.76, 0.38], [0.71, 0.52], [0.79, 0.62], [0.66, 0.56]], [198, 72, 40], 0.85);
      break;
    }

    // 5. RUSSIA DRONES: Cold midnight navy + Moscow St. Basil's onion domes + green radar sweep + delta drones
    case 'russia': {
      const p = new ScenePainter(cv, r, 505);
      p.bg([20, 32, 52]); // cold Russian winter midnight navy
      // Concentric cyan-green air-defense radar arcs (right half)
      for (const rad of [0.26, 0.46, 0.66]) {
        const pts: [number, number][] = [];
        for (let i = 0; i <= 18; i++) {
          const a = -Math.PI + (i / 18) * Math.PI;
          pts.push([0.66 + Math.cos(a) * rad * 0.55, 0.96 + Math.sin(a) * rad]);
        }
        p.outline(pts, [52, 168, 128], 1, false, 0.75);
      }
      p.poly([[0.66, 0.96], [0.54, 0.22], [0.76, 0.28]], [46, 174, 130], 0.25); // radar sweep cone
      // Iconic St. Basil's Cathedral colorful onion domes (lower-left Moscow silhouette)
      p.rect(0.06, 0.62, 0.38, 0.38, [122, 46, 42]); // red brick base
      const domes: [number, number, number, RGB][] = [
        [0.12, 0.54, 0.042, [44, 134, 96]],
        [0.20, 0.44, 0.050, [212, 166, 48]],
        [0.28, 0.50, 0.044, [186, 52, 44]],
        [0.36, 0.58, 0.038, [56, 114, 168]],
      ];
      for (const [dx, dy, dr, col] of domes) {
        p.rect(dx - dr * 0.5, dy + 0.05, dr, 0.22, [218, 206, 192]);
        p.ellipse(dx, dy, dr, dr * 1.9, col);
        p.poly([[dx - dr * 0.4, dy - 0.05], [dx, dy - 0.16], [dx + dr * 0.4, dy - 0.05]], col);
        p.line(dx, dy - 0.20, dx, dy - 0.14, [238, 212, 110], 1);
      }
      // Delta-wing drone silhouettes + target locks on right
      const drones: [number, number][] = [[0.56, 0.36], [0.72, 0.44], [0.85, 0.30], [0.64, 0.64]];
      for (const [dx, dy] of drones) {
        p.poly([[dx - 0.045, dy], [dx + 0.025, dy - 0.06], [dx + 0.015, dy + 0.06]], [226, 236, 244]);
        p.circle(dx, dy, 0.055, [224, 72, 58], 0.5);
      }
      break;
    }

    // 6. SAUDI MISSILE INTERCEPT: Warm desert sunset apricot + golden dunes + Riyadh Kingdom Centre tower + vapor arc
    case 'saudi': {
      const p = new ScenePainter(cv, r, 606);
      p.bg([238, 174, 118]); // warm Arabian sunset apricot (polar opposite of Russia navy!)
      p.rect(0, 0.42, 1, 0.30, [226, 146, 92]); // lower warm dusk band
      // Sweeping golden desert sand dunes across foreground
      p.poly([[0, 0.72], [0.22, 0.62], [0.48, 0.76], [0.74, 0.64], [1, 0.74], [1, 1], [0, 1]], [204, 148, 82]);
      p.poly([[0, 0.84], [0.30, 0.74], [0.62, 0.88], [0.88, 0.78], [1, 0.84], [1, 1], [0, 1]], [176, 118, 62]);
      // Distinctive Riyadh Kingdom Centre skyscraper (inverted parabolic cutout at top!)
      const kx = 0.74;
      p.rect(kx - 0.042, 0.28, 0.084, 0.50, [94, 84, 96]);
      // Parabolic cutout filled with sky apricot
      p.poly([[kx - 0.024, 0.28], [kx + 0.024, 0.28], [kx + 0.014, 0.44], [kx - 0.014, 0.44]], [238, 174, 118]);
      p.rect(kx - 0.042, 0.26, 0.084, 0.035, [120, 110, 122]); // skybridge top!
      // Neighboring Riyadh towers
      p.rect(0.62, 0.48, 0.05, 0.30, [118, 98, 96]);
      p.rect(0.85, 0.44, 0.048, 0.34, [112, 92, 92]);
      // Incoming missile trail from left + Patriot interceptor rising from right meeting in bright burst
      p.outline([[0.06, 0.56], [0.24, 0.38], [0.44, 0.28]], [132, 46, 36], 1.8, false);
      p.outline([[0.64, 0.72], [0.54, 0.46], [0.44, 0.28]], [254, 248, 224], 2.0, false);
      // Intercept flash starburst
      p.circle(0.44, 0.28, 0.14, [255, 246, 198]);
      p.circle(0.44, 0.28, 0.075, [224, 82, 44]);
      break;
    }

    // 7. ITLOS SEA COURT: Stately courthouse portico + wooden gavel (NO scales!) + South Atlantic waves + oil rig
    case 'itlos': {
      const p = new ScenePainter(cv, r, 707);
      p.bg([204, 222, 232]); // crisp maritime slate-blue sky
      // Left half: neoclassical sea tribunal courthouse portico + wooden gavel
      p.rect(0.04, 0.36, 0.42, 0.64, [238, 232, 220]);
      p.poly([[0.02, 0.38], [0.25, 0.18], [0.48, 0.38]], [168, 158, 142]); // pediment
      for (const cx of [0.08, 0.16, 0.24, 0.32, 0.40]) {
        p.rect(cx, 0.38, 0.032, 0.56, [214, 206, 192]);
      }
      // Prominent wooden mallet/gavel + soundblock in foreground left-center
      p.rect(0.18, 0.84, 0.20, 0.10, [118, 66, 36]); // soundblock
      p.poly([[0.22, 0.62], [0.34, 0.52], [0.38, 0.62], [0.26, 0.72]], [142, 78, 42]); // gavel head
      p.line(0.32, 0.62, 0.48, 0.80, [118, 64, 34], 4); // gavel handle
      // Right half: South Atlantic waves + offshore Falklands oil platform rig
      p.rect(0.48, 0.66, 0.52, 0.34, [44, 102, 134]);
      // Wave crests
      for (const wy of [0.74, 0.86]) {
        p.outline(
          [[0.48, wy], [0.58, wy - 0.05], [0.68, wy], [0.78, wy - 0.05], [0.88, wy], [1, wy - 0.04]],
          [220, 238, 246],
          1.5,
          false,
        );
      }
      // Offshore Sea Lion oil platform rig on horizon
      p.rect(0.68, 0.48, 0.22, 0.09, [66, 76, 86]); // main deck
      p.rect(0.71, 0.57, 0.03, 0.18, [50, 58, 68]); // leg 1
      p.rect(0.84, 0.57, 0.03, 0.18, [50, 58, 68]); // leg 2
      p.poly([[0.75, 0.48], [0.79, 0.18], [0.83, 0.48]], [88, 98, 110]); // derrick tower
      p.ellipse(0.88, 0.32, 0.025, 0.07, [232, 132, 42]); // flare
      break;
    }

    // 8. M5.0 QUAKE L.A.: California coral dusk + leaning palm trees + Manhattan Beach pier + bold red seismograph spike
    case 'la': {
      const p = new ScenePainter(cv, r, 808);
      p.bg([244, 206, 178]); // California coastal peach sky
      p.rect(0, 0.58, 1, 0.20, [74, 128, 158]); // Pacific surf
      p.rect(0, 0.74, 1, 0.26, [224, 198, 156]); // Manhattan Beach sand
      // Manhattan Beach pier stretching across right ocean
      p.rect(0.48, 0.52, 0.48, 0.06, [98, 74, 56]);
      for (const px of [0.54, 0.64, 0.74, 0.84, 0.92]) p.rect(px, 0.58, 0.02, 0.18, [76, 56, 44]);
      p.poly([[0.82, 0.52], [0.89, 0.38], [0.96, 0.52]], [176, 72, 54]); // iconic Roundhouse red roof!
      p.rect(0.84, 0.44, 0.10, 0.08, [242, 234, 218]);
      // Curved California palm trees on left beach (clear of top-left badge)
      const palms: [number, number, number][] = [[0.17, 0.78, 0.34], [0.30, 0.80, 0.38]];
      for (const [bx, by, topY] of palms) {
        p.outline([[bx, by], [bx + 0.02, (by + topY) * 0.5], [bx + 0.05, topY]], [92, 68, 48], 3.2, false);
        const fx = bx + 0.05;
        for (const [dx, dy] of [[-0.09, -0.04], [-0.07, 0.06], [0.09, -0.05], [0.08, 0.06], [0, -0.10]] as [number, number][]) {
          p.outline([[fx, topY], [fx + dx * 0.55, topY + dy - 0.04], [fx + dx, topY + dy + 0.03]], [54, 108, 66], 2.2, false);
        }
      }
      // Crisp editorial seismograph trace banner across lower foreground!
      p.rect(0.04, 0.74, 0.92, 0.22, [252, 248, 240], 0.92);
      p.outline(
        [
          [0.06, 0.85], [0.22, 0.85], [0.30, 0.82], [0.35, 0.89], [0.40, 0.76],
          [0.45, 0.95], [0.50, 0.74], [0.55, 0.94], [0.60, 0.79], [0.66, 0.88],
          [0.74, 0.84], [0.94, 0.85],
        ],
        PAL.brick,
        1.9,
        false,
      );
      break;
    }

    // 9. TBILISI PRO-EU RALLY: Freedom Square column + COMPLETE 5-CROSS GEORGIAN FLAG + EU star flag + varied crowd
    case 'tbilisi': {
      const p = new ScenePainter(cv, r, 909);
      p.bg([168, 178, 198]); // cool Tbilisi dusk lavender-slate
      // Freedom Square neoclassical facade + St. George monument column
      p.rect(0, 0.50, 1, 0.34, [202, 190, 174]);
      for (const fx of [0.06, 0.16, 0.26, 0.72, 0.82, 0.92]) p.rect(fx, 0.56, 0.05, 0.14, [118, 114, 118]);
      p.rect(0.48, 0.18, 0.04, 0.56, [232, 226, 214]); // central column
      p.circle(0.50, 0.14, 0.055, [218, 174, 58]); // golden St. George statue
      // LARGE PROMINENT GEORGIAN 5-CROSS FLAG (positioned cleanly below top-left badge!)
      const gx = 0.14;
      const gy = 0.29;
      const gw = 0.29;
      const gh = 0.36;
      p.line(gx, gy, gx, 0.86, [66, 60, 54], 2); // flagpole
      p.rect(gx, gy, gw, gh, [252, 250, 246]); // pure white field
      p.outline([[gx, gy], [gx + gw, gy], [gx + gw, gy + gh], [gx, gy + gh]], [142, 136, 128], 0.9);
      // 1 big central crimson cross
      p.rect(gx + gw * 0.43, gy, gw * 0.14, gh, PAL.brick);
      p.rect(gx, gy + gh * 0.41, gw, gh * 0.18, PAL.brick);
      // 4 CLEAR SMALL BOLNISI CROSSES in ALL FOUR white quadrants (impossible to confuse with England flag!)
      const quads: [number, number][] = [
        [gx + gw * 0.21, gy + gh * 0.20],
        [gx + gw * 0.79, gy + gh * 0.20],
        [gx + gw * 0.21, gy + gh * 0.80],
        [gx + gw * 0.79, gy + gh * 0.80],
      ];
      for (const [qx, qy] of quads) {
        p.rect(qx - gw * 0.028, qy - gh * 0.12, gw * 0.056, gh * 0.24, PAL.brick);
        p.rect(qx - gw * 0.09, qy - gh * 0.045, gw * 0.18, gh * 0.09, PAL.brick);
      }
      // Deep blue EU flag with gold star ring (right-center, clear of top-right pill!)
      const ex = 0.60;
      const ey = 0.29;
      const ew = 0.27;
      const eh = 0.35;
      p.line(ex, ey, ex, 0.86, [66, 60, 54], 2);
      p.rect(ex, ey, ew, eh, [28, 66, 146]);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        p.circle(ex + ew * 0.5 + Math.cos(a) * ew * 0.26, ey + eh * 0.5 + Math.sin(a) * eh * 0.28, 0.028, [242, 204, 62]);
      }
      // Dynamic varied crowd silhouettes (different heights, coat colors, raised arms — NOT clone pawns!)
      const crowd: [number, number, number, RGB, boolean][] = [
        [0.08, 0.76, 0.09, [48, 56, 72], false],
        [0.20, 0.72, 0.11, [74, 52, 56], true],
        [0.34, 0.78, 0.10, [42, 68, 76], false],
        [0.48, 0.74, 0.12, [58, 52, 48], true],
        [0.64, 0.77, 0.10, [36, 48, 68], false],
        [0.78, 0.73, 0.11, [82, 54, 48], true],
        [0.91, 0.79, 0.09, [52, 64, 58], false],
      ];
      for (const [cx, cy, cw, col, raised] of crowd) {
        p.poly([[cx - cw * 0.65, 1.0], [cx - cw * 0.42, cy], [cx + cw * 0.42, cy], [cx + cw * 0.65, 1.0]], col);
        p.circle(cx, cy - 0.06, 0.075, col);
        if (raised) p.line(cx + cw * 0.3, cy + 0.02, cx + cw * 0.55, cy - 0.18, col, 2.5);
      }
      break;
    }

    // 10. ALGERIA ELECTIONS: Whitewashed Casbah arches & dome + sunlit terracotta + Algerian ballot box & hand
    case 'algeria': {
      const p = new ScenePainter(cv, r, 1010);
      p.bg([192, 224, 214]); // sunlit Mediterranean pale turquoise
      // Tiered whitewashed Algiers Casbah hillside buildings & mosque dome (left 65%)
      p.rect(0.04, 0.36, 0.22, 0.64, [242, 236, 224]);
      p.rect(0.22, 0.26, 0.26, 0.74, [250, 246, 238]);
      p.rect(0.44, 0.44, 0.18, 0.56, [234, 226, 212]);
      // Mosque dome & slender minaret
      p.ellipse(0.35, 0.26, 0.09, 0.14, [246, 242, 232]);
      p.rect(0.11, 0.14, 0.05, 0.24, [236, 228, 214]);
      p.poly([[0.10, 0.14], [0.135, 0.06], [0.17, 0.14]], PAL.sage);
      // Iconic arched Casbah doorways
      for (const [ax, ay] of [[0.10, 0.64], [0.29, 0.58], [0.39, 0.58], [0.50, 0.68]] as [number, number][]) {
        p.rect(ax, ay, 0.06, 0.22, [68, 92, 108]);
        p.ellipse(ax + 0.03, ay, 0.03, 0.06, [68, 92, 108]);
      }
      // Foreground Algerian ballot box (right, clear of top-right pill!)
      p.rect(0.64, 0.52, 0.26, 0.44, [248, 246, 240]);
      p.rect(0.64, 0.52, 0.13, 0.44, PAL.sage);
      p.outline([[0.64, 0.52], [0.90, 0.52], [0.90, 0.96], [0.64, 0.96]], ink, 1.2);
      p.circle(0.77, 0.74, 0.085, PAL.brick);
      p.circle(0.79, 0.74, 0.062, [248, 246, 240]);
      // Voter hand dropping envelope into slot
      p.rect(0.70, 0.50, 0.14, 0.03, ink);
      p.poly([[0.72, 0.32], [0.82, 0.30], [0.81, 0.50], [0.71, 0.50]], [252, 248, 236]);
      p.outline([[0.72, 0.32], [0.82, 0.30], [0.81, 0.50], [0.71, 0.50]], ink, 0.9);
      break;
    }

    // 11. CRETE MIGRANT RESCUES: Pale limestone cliffs + deep Aegean waves + inflatable raft + bright orange lifebuoy
    case 'crete': {
      const p = new ScenePainter(cv, r, 1111);
      p.bg([196, 218, 232]); // pale Aegean overcast sky
      // Pale limestone Crete / Gavdos cliffs on left horizon
      p.poly([[0, 0.56], [0.12, 0.30], [0.28, 0.34], [0.38, 0.52], [0.44, 0.56], [0, 0.56]], [192, 178, 156]);
      // Deep Mediterranean sea & layered waves
      p.rect(0, 0.54, 1, 0.46, [38, 94, 132]);
      p.poly([[0, 0.68], [0.24, 0.62], [0.52, 0.70], [0.78, 0.63], [1, 0.69], [1, 1], [0, 1]], [28, 76, 112]);
      // Tilted dark inflatable raft in midground
      p.poly([[0.34, 0.66], [0.62, 0.62], [0.60, 0.74], [0.36, 0.76]], [48, 54, 62]);
      for (const rx of [0.40, 0.46, 0.52, 0.57]) p.circle(rx, 0.59, 0.048, [34, 38, 46]);
      // White coast guard rescue bow approaching from right
      p.poly([[0.76, 0.56], [1.0, 0.50], [1.0, 0.74], [0.80, 0.72]], [248, 246, 242]);
      p.line(0.78, 0.62, 1.0, 0.58, PAL.steel, 2.2);
      // PROMINENT BRIGHT RESCUE-ORANGE LIFEBUOY RING in foreground left-center!
      const lx = 0.24;
      const ly = 0.80;
      cv.fillSolidsMinusHoles(
        [polyEllipse(p.px(lx), p.py(ly), p.pw(0.085), p.ph(0.18), 22)],
        [polyEllipse(p.px(lx), p.py(ly), p.pw(0.042), p.ph(0.09), 18)],
        [232, 96, 36],
        1,
      );
      // White reflective stripes on lifebuoy
      p.rect(lx - 0.015, ly - 0.18, 0.03, 0.08, PAL.white);
      p.rect(lx - 0.015, ly + 0.10, 0.03, 0.08, PAL.white);
      break;
    }

    // 12. PALMEIRAS COPA LIBERTADORES: Floodlit Centenario stadium + gleaming gold trophy + emerald/gold confetti
    case 'copa': {
      const p = new ScenePainter(cv, r, 1212);
      p.bg([22, 42, 56]); // floodlit Montevideo night sky
      // Stadium floodlight beams crossing sky
      p.poly([[0.12, 0.18], [0.36, 0.84], [0.48, 0.84], [0.16, 0.18]], [244, 242, 206], 0.22);
      p.poly([[0.88, 0.18], [0.54, 0.84], [0.66, 0.84], [0.84, 0.18]], [244, 242, 206], 0.22);
      // Estadio Centenario curved stadium bowl + Tower of Homage (left)
      p.rect(0.18, 0.24, 0.06, 0.42, [196, 192, 182]); // Tower of Homage
      p.poly([[0.04, 0.68], [0.18, 0.54], [0.82, 0.54], [0.96, 0.68], [0.96, 0.78], [0.04, 0.78]], [82, 96, 108]);
      // Lush emerald pitch foreground
      p.rect(0, 0.74, 1, 0.26, [38, 128, 68]);
      p.line(0, 0.84, 1, 0.84, [238, 246, 238], 1.2);
      // Gleaming gold/silver Copa Libertadores trophy centered in foreground
      p.rect(0.42, 0.72, 0.16, 0.22, [138, 92, 44]); // wooden tiered base with plaques
      p.rect(0.45, 0.62, 0.10, 0.12, [224, 186, 62]); // stem
      p.circle(0.50, 0.46, 0.20, [238, 202, 76]); // gleaming trophy globe!
      p.circle(0.50, 0.46, 0.12, [248, 224, 124]); // specular highlight
      p.circle(0.50, 0.24, 0.055, [238, 202, 76]); // footballer finial
      // Palmeiras emerald & white & gold celebration confetti
      const cCols: RGB[] = [[44, 178, 86], PAL.white, [242, 204, 62]];
      for (let i = 0; i < 16; i++) {
        const cx = 0.08 + ((i * 37) % 84) * 0.01;
        const cy = 0.18 + ((i * 23) % 44) * 0.01;
        p.rect(cx, cy, 0.020, 0.045, cCols[i % 3]);
      }
      break;
    }

    // 13. NETANYAHU UNITY OFFER: Jerusalem limestone Knesset colonnade + two close-up suited figures shaking hands
    case 'netanyahu': {
      const p = new ScenePainter(cv, r, 1313);
      p.bg([214, 226, 238]); // clear Jerusalem sky
      // Iconic Knesset horizontal limestone colonnade in midground
      p.rect(0.08, 0.24, 0.84, 0.10, [226, 212, 186]); // flat overhanging cornice
      p.rect(0.12, 0.34, 0.76, 0.34, [156, 146, 132]); // recessed glass shadow
      for (let i = 0; i < 8; i++) {
        p.rect(0.14 + i * 0.098, 0.34, 0.036, 0.36, [238, 226, 202]); // signature stone pillars
      }
      p.rect(0, 0.68, 1, 0.32, [212, 198, 172]); // limestone plaza
      // Two close-up suited political rivals facing each other extending handshake across center!
      // Left figure (deep navy suit, crisp white shirt collar & crimson tie)
      p.poly([[0.12, 1.0], [0.16, 0.56], [0.36, 0.56], [0.38, 1.0]], [34, 52, 82]);
      p.poly([[0.23, 0.56], [0.29, 0.56], [0.26, 0.72]], [246, 244, 240]);
      p.line(0.26, 0.58, 0.26, 0.74, PAL.brick, 2.2);
      p.circle(0.26, 0.44, 0.12, [44, 56, 76]);
      p.poly([[0.34, 0.64], [0.49, 0.72], [0.48, 0.82], [0.32, 0.76]], [34, 52, 82]); // extended arm
      // Right figure (charcoal slate suit, crisp white shirt collar & steel-blue tie)
      p.poly([[0.62, 1.0], [0.64, 0.56], [0.84, 0.56], [0.88, 1.0]], [62, 66, 72]);
      p.poly([[0.71, 0.56], [0.77, 0.56], [0.74, 0.72]], [246, 244, 240]);
      p.line(0.74, 0.58, 0.74, 0.74, PAL.steel, 2.2);
      p.circle(0.74, 0.44, 0.12, [62, 66, 72]);
      p.poly([[0.66, 0.64], [0.51, 0.72], [0.52, 0.82], [0.68, 0.76]], [62, 66, 72]); // extended arm
      // Clasped handshake highlight right at center
      p.ellipse(0.50, 0.77, 0.055, 0.075, [226, 188, 156]);
      p.outline([[0.45, 0.77], [0.55, 0.77]], ink, 1, false);
      break;
    }

    // 14. SOUTH AFRICA STATE FUNERAL: Eastern Cape rolling hills + ACCURATE 6-COLOR SA FLAG at half-mast + wreath & mourners
    case 'safuneral': {
      const p = new ScenePainter(cv, r, 1414);
      p.bg([218, 224, 214]); // solemn misty Eastern Cape dawn
      // Rolling Eastern Cape hills
      p.poly([[0, 0.66], [0.22, 0.46], [0.54, 0.54], [0.80, 0.42], [1, 0.52], [1, 1], [0, 1]], [126, 144, 114]);
      p.poly([[0, 0.76], [0.32, 0.66], [0.68, 0.74], [1, 0.66], [1, 1], [0, 1]], [96, 114, 86]);
      // Tall ceremonial flagpole with ACCURATE 6-COLOR SOUTH AFRICAN FLAG at HALF-MAST (clear of top-left tag!)
      const fx = 0.16;
      const fy = 0.37; // lowered to half-mast on pole starting at y=0.24
      const fw = 0.30;
      const fh = 0.34;
      p.line(fx, 0.24, fx, 0.94, [66, 62, 58], 2.2);
      p.circle(fx, 0.23, 0.032, [216, 178, 66]); // gold finial
      // Top red stripe & bottom blue stripe
      p.rect(fx, fy, fw, fh * 0.5, [202, 46, 38]);
      p.rect(fx, fy + fh * 0.5, fw, fh * 0.5, [26, 62, 138]);
      // White horizontal Y-fimbriation + green Y-pall
      p.poly(
        [
          [fx, fy], [fx + fw * 0.16, fy], [fx + fw * 0.52, fy + fh * 0.36], [fx + fw, fy + fh * 0.36],
          [fx + fw, fy + fh * 0.64], [fx + fw * 0.52, fy + fh * 0.64], [fx + fw * 0.16, fy + fh], [fx, fy + fh],
        ],
        PAL.white,
      );
      p.poly(
        [
          [fx, fy + fh * 0.08], [fx + fw * 0.12, fy + fh * 0.08], [fx + fw * 0.48, fy + fh * 0.42], [fx + fw, fy + fh * 0.42],
          [fx + fw, fy + fh * 0.58], [fx + fw * 0.48, fy + fh * 0.58], [fx + fw * 0.12, fy + fh * 0.92], [fx, fy + fh * 0.92],
        ],
        [24, 124, 68],
      );
      // Gold triangle fimbriation + black hoist triangle
      p.poly([[fx, fy + fh * 0.18], [fx + fw * 0.34, fy + fh * 0.5], [fx, fy + fh * 0.82]], [236, 186, 44]);
      p.poly([[fx, fy + fh * 0.26], [fx + fw * 0.25, fy + fh * 0.5], [fx, fy + fh * 0.74]], [24, 24, 24]);
      // Draped ceremonial catafalque & floral wreath on right hillside
      p.rect(0.56, 0.72, 0.24, 0.18, [44, 48, 54]);
      p.circle(0.68, 0.68, 0.11, [54, 118, 66]);
      p.circle(0.68, 0.68, 0.055, [242, 206, 78]);
      // Bowed solemn mourners in draped coats (NOT upright pawns!)
      for (const mx of [0.85, 0.92]) {
        p.poly([[mx - 0.04, 0.96], [mx - 0.025, 0.66], [mx + 0.025, 0.66], [mx + 0.04, 0.96]], [38, 42, 46]);
        p.circle(mx - 0.008, 0.60, 0.06, [38, 42, 46]); // slightly bowed head
      }
      break;
    }

    // 15. MACY'S 100TH PARADE: Clear Manhattan blue sky + Art Deco skyscrapers + GIANT FLOATING BALLOONS (100 + star + yellow) + confetti (NO crowd pawn row!)
    case 'macys': {
      const p = new ScenePainter(cv, r, 1515);
      p.bg([176, 214, 240]); // bright clear crisp NYC sky
      // Art Deco Manhattan skyline (Chrysler terraced metallic crown + Empire State spire!)
      p.rect(0.04, 0.42, 0.13, 0.58, [132, 146, 162]);
      // Chrysler Building terraced Art Deco crown (left-center)
      p.rect(0.20, 0.38, 0.11, 0.62, [166, 174, 182]);
      p.poly([[0.20, 0.38], [0.255, 0.14], [0.31, 0.38]], [198, 206, 214]);
      p.line(0.255, 0.06, 0.255, 0.15, [120, 130, 142], 1.5);
      // Empire State spire (right)
      p.rect(0.74, 0.30, 0.13, 0.70, [148, 156, 166]);
      p.rect(0.77, 0.20, 0.07, 0.10, [168, 176, 186]);
      p.line(0.805, 0.06, 0.805, 0.20, [112, 122, 134], 1.8);
      p.rect(0.89, 0.46, 0.11, 0.54, [126, 138, 152]);
      // THREE giant floating parade balloons + diagonal tether strings (focus upward, zero pawn silhouettes!)
      // Balloon 1: Giant crimson "100" centennial balloon (center)
      p.line(0.50, 0.68, 0.44, 1.0, [74, 70, 66], 1);
      p.line(0.50, 0.68, 0.56, 1.0, [74, 70, 66], 1);
      p.ellipse(0.50, 0.44, 0.16, 0.26, PAL.brick);
      p.ellipse(0.45, 0.34, 0.055, 0.08, [206, 86, 74]); // balloon shine
      tx.draw(cv, '100', p.px(0.50), p.py(0.32), 11.5, [252, 236, 178], {
        face: 'serif',
        bold: true,
        align: 'center',
      });
      // Balloon 2: Teal character star balloon (left)
      p.line(0.18, 0.74, 0.14, 1.0, [74, 70, 66], 1);
      p.ellipse(0.18, 0.58, 0.09, 0.17, [44, 144, 142]);
      p.circle(0.14, 0.48, 0.055, [44, 144, 142]); // ears
      p.circle(0.22, 0.48, 0.055, [44, 144, 142]);
      // Balloon 3: Golden yellow festive balloon (right)
      p.line(0.78, 0.74, 0.82, 1.0, [74, 70, 66], 1);
      p.ellipse(0.78, 0.58, 0.085, 0.17, [234, 184, 48]);
      // Festive colorful confetti ribbons across sky
      const mCols: RGB[] = [PAL.brick, [238, 192, 48], [46, 148, 134], PAL.white];
      for (let i = 0; i < 14; i++) {
        p.rect(0.08 + ((i * 41) % 84) * 0.01, 0.72 + ((i * 19) % 24) * 0.01, 0.018, 0.045, mCols[i % 4]);
      }
      break;
    }

    // 16. TIANGONG WIDE STRIP: Deep space starfield + curved blue Earth horizon + T-shaped Tiangong station + gold solar wings + astronaut + radio beam
    case 'tiangong': {
      const p = new ScenePainter(cv, r, 1616);
      p.bg([14, 22, 38]); // deep orbital space navy-black
      // Crisp white starfield
      for (let i = 0; i < 26; i++) {
        const sx = 0.04 + ((i * 37 + 11) % 92) * 0.01;
        const sy = 0.08 + ((i * 29 + 7) % 62) * 0.01;
        p.circle(sx, sy, i % 4 === 0 ? 0.025 : 0.016, [238, 242, 250]);
      }
      // Sweeping luminous blue curved Earth horizon across lower edge
      p.ellipse(0.50, 1.88, 0.76, 1.24, [42, 114, 186]); // blue Earth limb
      p.ellipse(0.50, 1.88, 0.77, 1.27, [122, 194, 244], 0.35); // atmospheric glow rim
      // Swirled white Earth cloud bands
      p.ellipse(0.28, 0.84, 0.12, 0.05, [236, 244, 252], 0.8);
      p.ellipse(0.68, 0.86, 0.14, 0.045, [236, 244, 252], 0.8);
      // Detailed Chinese Tiangong T-shaped space station (center-left)
      // Golden solar array wings (4 large ribbed panels!)
      const panels: [number, number, number, number][] = [
        [0.14, 0.18, 0.22, 0.12],
        [0.14, 0.56, 0.22, 0.12],
        [0.48, 0.18, 0.22, 0.12],
        [0.48, 0.56, 0.22, 0.12],
      ];
      for (const [px, py, pw, ph] of panels) {
        p.rect(px, py, pw, ph, [208, 148, 48]);
        p.line(px, py + ph * 0.5, px + pw, py + ph * 0.5, [132, 86, 24], 0.9);
        for (let k = 1; k < 5; k++) {
          p.line(px + (pw * k) / 5, py, px + (pw * k) / 5, py + ph, [132, 86, 24], 0.8);
        }
      }
      // Core Tianhe + Wentian/Mengtian white orbital cylinders
      p.rect(0.32, 0.36, 0.24, 0.14, [236, 240, 246]);
      p.rect(0.40, 0.26, 0.08, 0.34, [218, 224, 232]);
      p.circle(0.44, 0.43, 0.08, [186, 196, 210]); // docking node
      // Floating white-suited astronaut (right of station) + live radio signal arcs beaming to Earth!
      const ax = 0.78;
      const ay = 0.42;
      p.rect(ax - 0.025, ay - 0.04, 0.05, 0.18, [246, 248, 252]); // EVA torso
      p.circle(ax, ay - 0.11, 0.09, [246, 248, 252]); // helmet
      p.ellipse(ax + 0.008, ay - 0.11, 0.022, 0.05, [212, 152, 46]); // gold visor!
      p.line(ax - 0.025, ay + 0.02, ax - 0.065, ay - 0.04, [238, 242, 248], 2.2); // left arm
      p.line(ax + 0.025, ay + 0.02, ax + 0.065, ay + 0.08, [238, 242, 248], 2.2); // right arm
      p.line(ax - 0.015, ay + 0.14, ax - 0.03, ay + 0.26, [238, 242, 248], 2.4); // left leg
      p.line(ax + 0.015, ay + 0.14, ax + 0.035, ay + 0.25, [238, 242, 248], 2.4); // right leg
      // Signal waves beaming down toward Pakistan/Earth
      for (const sr of [0.06, 0.11, 0.16]) {
        const arcPts: [number, number][] = [];
        for (let i = 0; i <= 10; i++) {
          const a = 0.25 * Math.PI + (i / 10) * 0.5 * Math.PI;
          arcPts.push([0.66 + Math.cos(a) * sr * 0.55, 0.50 + Math.sin(a) * sr * 1.4]);
        }
        p.outline(arcPts, [118, 224, 174], 1.3, false, 0.9);
      }
      break;
    }
  }

  cv.setClip(null);
}

// ============================================================================
// EQUIRECTANGULAR WORLD MAP (SHARED projectLatLon FOR COASTLINES + 15 PINS)
// ============================================================================

const MAP_LON_MIN = -135;
const MAP_LON_MAX = 179;
const MAP_LAT_MIN = -58;
const MAP_LAT_MAX = 72;

function projectLatLon(lat: number, lon: number, r: Rect): Pt {
  const nx = (lon - MAP_LON_MIN) / (MAP_LON_MAX - MAP_LON_MIN);
  const ny = (MAP_LAT_MAX - lat) / (MAP_LAT_MAX - MAP_LAT_MIN);
  return { x: r.x + nx * r.w, y: r.y + ny * r.h };
}

// Accurate simplified landmass polygons in [lat, lon] pairs
const WORLD_POLYS: readonly (readonly [number, number][])[] = [
  // North & Central America
  [
    [68, -135], [70, -110], [64, -92], [58, -78], [52, -56], [44, -64], [41, -70],
    [35, -75], [25, -80], [30, -88], [26, -97], [19, -96], [21, -87], [15, -84],
    [9, -79], [8, -83], [16, -95], [22, -106], [32, -117], [34, -120], [40, -124],
    [49, -125], [58, -135],
  ],
  // Greenland
  [
    [72, -54], [72, -22], [65, -36], [60, -44], [66, -53],
  ],
  // South America
  [
    [11, -74], [10, -62], [5, -52], [0, -49], [-6, -35], [-15, -39], [-23, -43],
    [-34, -53], [-36, -57], [-42, -64], [-53, -68], [-55, -71], [-46, -74],
    [-33, -72], [-18, -71], [-5, -81], [4, -77],
  ],
  // Falkland Islands
  [
    [-51.0, -61.0], [-51.0, -57.2], [-52.4, -57.2], [-52.4, -61.0],
  ],
  // Europe + Scandinavia
  [
    [36, -9], [43, -9], [44, -2], [48, -4], [51, 2], [54, 8], [57, 9], [60, 5],
    [68, 14], [70, 28], [66, 40], [56, 38], [47, 39], [45, 30], [41, 29],
    [38, 24], [40, 20], [45, 14], [40, 18], [38, 15], [44, 8], [42, 3], [36, -5],
  ],
  // UK & Ireland
  [
    [50, -5], [51, 1], [55, -1], [58, -3], [58, -6], [53, -5],
  ],
  [
    [51.5, -10], [55, -6], [55, -8], [52, -10],
  ],
  // Crete
  [
    [35.6, 23.5], [35.6, 26.3], [34.8, 26.3], [34.8, 23.5],
  ],
  // Africa
  [
    [36, -6], [37, 10], [33, 12], [31, 20], [32, 32], [22, 37], [12, 44], [11, 51],
    [2, 45], [-6, 39], [-16, 40], [-26, 33], [-34, 26], [-34, 18], [-22, 14],
    [-6, 12], [4, 9], [5, -4], [10, -15], [16, -17], [28, -13],
  ],
  // Madagascar
  [
    [-12, 49], [-16, 50], [-25, 47], [-25, 44], [-16, 45],
  ],
  // Asia + Middle East + India + SE Asia
  [
    [66, 40], [70, 70], [72, 110], [68, 145], [64, 174], [56, 162], [51, 156],
    [54, 140], [43, 134], [38, 129], [35, 127], [40, 122], [31, 122], [23, 116],
    [21, 108], [12, 109], [9, 105], [13, 100], [6, 101], [2, 103], [8, 98],
    [16, 97], [22, 91], [16, 81], [8, 77], [18, 73], [24, 67], [26, 56],
    [24, 52], [17, 54], [13, 44], [28, 35], [32, 35], [37, 36], [41, 29],
    [42, 41], [46, 39], [56, 38],
  ],
  // Sri Lanka
  [
    [9.8, 79.8], [9.8, 81.8], [6.0, 81.8], [6.0, 79.8],
  ],
  // Taiwan
  [
    [25.3, 121.0], [25.3, 122.1], [21.9, 121.5], [22.0, 120.2],
  ],
  // Japan
  [
    [44, 145], [41, 141], [35, 140], [33, 131], [36, 136], [40, 140],
  ],
  // Philippines
  [
    [18, 120], [18, 123], [9, 126], [8, 122],
  ],
  // Indonesia (Sumatra/Java/Borneo)
  [
    [5, 95], [-6, 105], [-8, 114], [-8, 116], [-5, 106], [3, 98],
  ],
  [
    [6, 117], [1, 118], [-3, 115], [-3, 110], [2, 109],
  ],
  // Australia
  [
    [-12, 131], [-12, 136], [-16, 136], [-11, 142], [-20, 149], [-28, 153],
    [-38, 149], [-38, 141], [-35, 137], [-32, 132], [-34, 115], [-22, 114], [-15, 124],
  ],
  // Tasmania
  [
    [-40.7, 144.6], [-40.7, 148.3], [-43.6, 147.8], [-43.4, 145.4],
  ],
  // New Zealand (North & South Islands)
  [
    [-35, 173], [-38, 178], [-41.5, 175.5], [-40, 174],
  ],
  [
    [-41, 173], [-44, 171], [-46.5, 168], [-45, 166.5], [-41.5, 171.5],
  ],
];

function drawWorldMap(cv: CanvasRGB, tx: TextEngine, r: Rect): void {
  cv.setClip(r);
  cv.fillRect(r.x, r.y, r.w, r.h, PAL.ocean);

  // Subtle lat/lon graticule lines
  for (const lat of [-30, 0, 30, 60]) {
    const a = projectLatLon(lat, MAP_LON_MIN, r);
    const b = projectLatLon(lat, MAP_LON_MAX, r);
    cv.drawLine(a.x, a.y, b.x, b.y, [196, 212, 222], 0.8);
  }
  for (const lon of [-120, -60, 0, 60, 120]) {
    const a = projectLatLon(MAP_LAT_MAX, lon, r);
    const b = projectLatLon(MAP_LAT_MIN, lon, r);
    cv.drawLine(a.x, a.y, b.x, b.y, [196, 212, 222], 0.8);
  }

  // Coastline polygons projected through shared projectLatLon()
  for (const poly of WORLD_POLYS) {
    const pts = poly.map(([lat, lon]) => projectLatLon(lat, lon, r));
    cv.fillPolygon(pts, PAL.land);
    cv.drawPolyline(pts, PAL.landEdge, 0.85, true);
  }

  // Draw all 15 land pins
  for (const mp of MAP_PINS) {
    const pt = projectLatLon(mp.lat, mp.lon, r);
    cv.fillCircle(pt.x, pt.y, 6.0, PAL.card);
    cv.fillCircle(pt.x, pt.y, 4.9, PAL.brick);
    const label = String(mp.pin);
    const sz = label.length > 1 ? 6.0 : 6.6;
    tx.draw(cv, label, pt.x, pt.y - sz * 0.5, sz, PAL.white, {
      face: 'sans',
      bold: true,
      sx: 0.98,
      tracking: 0.01,
      align: 'center',
    });
  }

  cv.setClip(null);
  cv.strokeRect(r.x, r.y, r.w, r.h, PAL.rule, 1);
}

// ============================================================================
// UI BADGE & CARD HELPERS
// ============================================================================

function drawPinCircle(cv: CanvasRGB, tx: TextEngine, x: number, y: number, num: number, col: RGB = PAL.brick): void {
  cv.fillCircle(x, y, 7.2, PAL.card);
  cv.fillCircle(x, y, 6.1, col);
  const s = String(num);
  const sz = s.length > 1 ? 6.8 : 7.5;
  tx.draw(cv, s, x, y - sz * 0.5, sz, PAL.white, {
    face: 'sans',
    bold: true,
    sx: 0.98,
    tracking: 0.01,
    align: 'center',
  });
}

function drawSceneTierPill(cv: CanvasRGB, tx: TextEngine, rightX: number, topY: number, tier: Tier): number {
  const sz = 7.4;
  const tw = tx.measure(tier, sz, 'sans', true, 1.0, 0.035);
  const pw = Math.ceil(tw + 9);
  const ph = 12;
  const px = rightX - pw;
  cv.fillRoundRect(px, topY, pw, ph, 2.5, tierColor(tier));
  tx.draw(cv, tier, px + pw * 0.5, topY + 2.4, sz, PAL.white, {
    face: 'sans',
    bold: true,
    sx: 1.0,
    tracking: 0.035,
    align: 'center',
  });
  return pw;
}

// Subtle monochrome ink-outline tier pill for wire (NO colorful audit dashboard fills!)
function drawWireSubtleBadge(cv: CanvasRGB, tx: TextEngine, rightX: number, topY: number, tier: Tier): number {
  const sz = 6.9;
  const tw = tx.measure(tier, sz, 'sans', true, 1.0, 0.03);
  const pw = Math.ceil(tw + 7);
  const ph = 11;
  const px = rightX - pw;
  cv.strokeRoundRect(px, topY, pw, ph, 2.0, [154, 146, 134], 0.9);
  tx.draw(cv, tier, px + pw * 0.5, topY + 2.2, sz, [78, 72, 64], {
    face: 'sans',
    bold: true,
    sx: 1.0,
    tracking: 0.03,
    align: 'center',
  });
  return pw;
}

// ============================================================================
// MAIN 9-BAND BROADSHEET RENDERER (THE SATURDAY WORLD — REV9)
// ============================================================================

function renderFrontPage(): { cv: CanvasRGB; tx: TextEngine; tally: EditionTally } {
  const cv = new CanvasRGB(W, H, PAL.paper);
  const tx = new TextEngine();
  const tally = tallyEdition();

  const M = 14;
  const CW = W - M * 2; // 996px

  // Top heavy masthead rule
  cv.fillRect(M, 6, CW, 2.5, PAL.ruleDark);

  // ==========================================================================
  // BAND 1: NAMEPLATE (1 ROW: y=9..33)
  // ==========================================================================
  tx.draw(cv, 'THE SATURDAY WORLD', M, 12, 19.5, PAL.ink, {
    face: 'serif',
    bold: true,
    sx: 1.06,
    tracking: 0.035,
  });

  const editionMeta = `${tally.stories} STORIES • ${tally.regions.size} REGIONS • ${tally.scenes} SCENES • ${tally.sourced}/${tally.stories} SOURCED`;
  tx.draw(cv, editionMeta, M + CW, 17, 9.0, PAL.inkMuted, {
    face: 'sans',
    bold: true,
    sx: 1.01,
    tracking: 0.035,
    align: 'right',
    maxW: 520,
  });
  cv.fillRect(M, 34, CW, 1, PAL.rule);

  // ==========================================================================
  // BAND 2: GIANT CENTERED DATE (1 ROW: y=36..70)
  // ==========================================================================
  tx.draw(cv, 'SATURDAY 28 NOVEMBER 2026', W * 0.5, 38.5, 29.0, PAL.ink, {
    face: 'serif',
    bold: true,
    sx: 1.05,
    tracking: 0.03,
    align: 'center',
    maxW: CW - 20,
  });
  cv.fillRect(M, 70, CW, 1.5, PAL.brick);

  // ==========================================================================
  // BAND 3: ORIGINAL 1-LINE DECK + SLIM 6-NODE UTC STRIP (y=72..99)
  // ==========================================================================
  const deckLine =
    'Taiwan’s KMT holds Taipei as nuclear revival passes • Afghan school blast kills 10 • Victoria ousts Labor • Palmeiras lift Copa';
  tx.draw(cv, deckLine, W * 0.5, 74, 9.6, PAL.brickDark, {
    face: 'serif',
    bold: false,
    sx: 1.02,
    tracking: 0.02,
    align: 'center',
    maxW: CW - 8,
  });

  // Slim UTC bar
  const utcY = 86;
  cv.fillRect(M, utcY, CW, 14, PAL.sand);
  cv.fillRect(M, utcY, 82, 14, PAL.brick);
  tx.draw(cv, 'SATURDAY UTC', M + 41, utcY + 3.2, 7.8, PAL.white, {
    face: 'sans',
    bold: true,
    sx: 1.0,
    tracking: 0.03,
    align: 'center',
  });

  let ux = M + 92;
  for (let i = 0; i < UTC_NODES.length; i++) {
    const n = UTC_NODES[i];
    const tw = tx.draw(cv, n.time, ux, utcY + 3.1, 8.2, PAL.brickDark, {
      face: 'sans',
      bold: true,
      sx: 1.0,
      tracking: 0.02,
    });
    ux += tw + 4;
    const lw = tx.draw(cv, n.label, ux, utcY + 3.1, 8.2, PAL.inkBody, {
      face: 'sans',
      bold: false,
      sx: 1.0,
      tracking: 0.02,
    });
    ux += lw;
    if (i + 1 < UTC_NODES.length) {
      ux += 7;
      tx.draw(cv, '•', ux, utcY + 3.1, 8.2, PAL.inkSoft, { face: 'sans' });
      ux += 10;
    }
  }

  // ==========================================================================
  // BAND 4: FULL-WIDTH TAIWAN HERO (y=105..229, h=124px — NO 5-NUMBER STRIP!)
  // ==========================================================================
  const heroRect: Rect = { x: M, y: 105, w: CW, h: 124 };
  cv.fillRect(heroRect.x, heroRect.y, heroRect.w, heroRect.h, PAL.card);
  cv.strokeRect(heroRect.x, heroRect.y, heroRect.w, heroRect.h, PAL.rule, 1);

  const heroArtRect: Rect = { x: heroRect.x + 1, y: heroRect.y + 1, w: 540, h: heroRect.h - 2 };
  drawSceneArt(cv, tx, HERO_STORY.artId, heroArtRect);
  drawPinCircle(cv, tx, heroArtRect.x + 13, heroArtRect.y + 13, HERO_STORY.pin);

  // Right text column (~45%, 454px)
  const htx = heroArtRect.x + heroArtRect.w + 12;
  const htw = heroRect.x + heroRect.w - htx - 12;
  const hty = heroRect.y + 6;

  // Row 1: Kicker + UTC + Tier Pill
  const hKickW = tx.draw(cv, `${HERO_STORY.region} • ${HERO_STORY.beat.toUpperCase()}`, htx, hty + 1.5, 8.2, PAL.brick, {
    face: 'sans',
    bold: true,
    sx: 1.01,
  });
  tx.draw(cv, `•  ${HERO_STORY.utc} (polls close)`, htx + hKickW + 6, hty + 1.5, 8.2, PAL.inkMuted, {
    face: 'sans',
    bold: true,
    sx: 1.0,
  });
  drawSceneTierPill(cv, tx, htx + htw, hty, HERO_STORY.tier);

  // Row 2: Dominant 2-line Serif Headline (clean breathing room above seat bar!)
  tx.draw(cv, 'KMT Keeps Taipei', htx, hty + 15, 19.2, PAL.ink, {
    face: 'serif',
    bold: true,
    sx: 1.04,
    tracking: 0.025,
    maxW: htw,
  });
  tx.draw(cv, 'as Taiwan Votes', htx, hty + 35, 19.2, PAL.ink, {
    face: 'serif',
    bold: true,
    sx: 1.04,
    tracking: 0.025,
    maxW: htw,
  });

  // Row 3: 22-seat bar with explicit UNOFFICIAL COUNT label
  const seatY = hty + 60;
  tx.draw(cv, '22 RACES • UNOFFICIAL COUNT', htx, seatY, 7.8, PAL.ink, {
    face: 'sans',
    bold: true,
    sx: 1.01,
    tracking: 0.03,
  });
  tx.draw(cv, 'KMT 11 • Indep. 1 • DPP 10', htx + htw, seatY, 7.8, PAL.inkBody, {
    face: 'sans',
    bold: true,
    sx: 1.0,
    align: 'right',
  });
  const barY = seatY + 10;
  const cellGap = 2;
  const cellW = (htw - cellGap * 21) / 22;
  for (let i = 0; i < 22; i++) {
    const col = i < 11 ? PAL.steel : i === 11 ? [150, 144, 134] as RGB : PAL.sage;
    cv.fillRect(htx + i * (cellW + cellGap), barY, cellW, 6, col);
  }

  // Row 4: Dek + Sources (clear spacing!)
  const dekY = barY + 9;
  tx.draw(
    cv,
    'Chiang holds Taipei (53.7%); Prop. 22 nuclear passes (~62%).',
    htx,
    dekY,
    8.7,
    PAL.inkBody,
    { face: 'sans', sx: 1.02, maxW: htw },
  );
  tx.draw(
    cv,
    `Taipei says 33 PLA aircraft & 8 ships  •  ${HERO_STORY.sources}`,
    htx,
    dekY + 11.5,
    8.5,
    PAL.inkMuted,
    { face: 'sans', sx: 1.02, maxW: htw },
  );

  // Row 5: WHY bar (explicit 5px clearance below dek!)
  const hWhyY = dekY + 25;
  cv.fillRect(htx, hWhyY, htw, 13.5, PAL.whyBg);
  cv.fillRect(htx, hWhyY, 2.5, 13.5, PAL.brick);
  const hWhyLabelW = tx.draw(cv, 'WHY:', htx + 6, hWhyY + 2.8, 8.1, PAL.brickDark, {
    face: 'sans',
    bold: true,
    sx: 1.01,
  });
  tx.draw(
    cv,
    'DPP doubles 2022 tally & flips Taichung; Prop. 22 ends nuclear-free policy for AI power.',
    htx + 6 + hWhyLabelW + 4,
    hWhyY + 2.8,
    8.0,
    PAL.inkBody,
    { face: 'sans', sx: 1.01, maxW: htw - hWhyLabelW - 12 },
  );

  // ==========================================================================
  // BAND 5: TWO SIDE-BY-SIDE PANORAMIC LEADS (Kunar + Victoria: y=234..338, h=104px)
  // ==========================================================================
  const leadY = 234;
  const leadH = 104;
  const leadGap = 8;
  const leadW = (CW - leadGap) * 0.5; // 494px

  for (let i = 0; i < LEAD_STORIES.length; i++) {
    const st = LEAD_STORIES[i];
    const lx = M + i * (leadW + leadGap);
    cv.fillRect(lx, leadY, leadW, leadH, PAL.card);
    cv.strokeRect(lx, leadY, leadW, leadH, PAL.rule, 1);

    // Wide panoramic illustration across top (492 x 44)
    const artR: Rect = { x: lx + 1, y: leadY + 1, w: leadW - 2, h: 44 };
    drawSceneArt(cv, tx, st.artId, artR);
    drawPinCircle(cv, tx, artR.x + 12, artR.y + 12, st.pin);

    // Meta row (y+48)
    const pad = 8;
    const twMax = leadW - pad * 2;
    const metaY = leadY + 48;
    const kW = tx.draw(cv, `${st.region} • ${st.beat.toUpperCase()}`, lx + pad, metaY + 1.5, 7.9, PAL.brick, {
      face: 'sans',
      bold: true,
      sx: 1.01,
    });
    tx.draw(cv, `•  ${st.utc}  •  ${st.sources}`, lx + pad + kW + 5, metaY + 1.5, 7.9, PAL.inkMuted, {
      face: 'sans',
      bold: false,
      sx: 1.0,
    });
    drawSceneTierPill(cv, tx, lx + leadW - pad, metaY, st.tier);

    // 1-line bold Serif headline (15.8px, huge 300px clarity!)
    tx.draw(cv, st.headline, lx + pad, leadY + 61, 15.8, PAL.ink, {
      face: 'serif',
      bold: true,
      sx: 1.04,
      tracking: 0.025,
      maxW: twMax,
    });

    // Dek (y+78, 8.5px uncondensed sans, extra breathing room above WHY)
    tx.draw(cv, st.dek, lx + pad, leadY + 78, 8.5, PAL.inkBody, {
      face: 'sans',
      sx: 1.0,
      maxW: twMax,
    });

    // WHY bar (y+91, >=4.5px clear gap below dek!)
    const wy = leadY + 91;
    cv.fillRect(lx + pad, wy, twMax, 11.5, PAL.whyBg);
    cv.fillRect(lx + pad, wy, 2, 11.5, PAL.brick);
    const wlW = tx.draw(cv, 'WHY:', lx + pad + 5, wy + 2, 7.9, PAL.brickDark, {
      face: 'sans',
      bold: true,
      sx: 1.0,
    });
    tx.draw(cv, st.why, lx + pad + 5 + wlW + 4, wy + 2, 7.9, PAL.inkBody, {
      face: 'sans',
      sx: 1.0,
      maxW: twMax - wlW - 12,
    });
  }

  // ==========================================================================
  // BAND 6: 12 PICTURE STORIES IN UNIFORM 4x3 GRID (y=343..715)
  // Each card = 244 x 116px (>=110px!), illustration = 242 x 60px (>=60px!)
  // ==========================================================================
  const sec6Y = 343;
  tx.draw(cv, 'AROUND THE WORLD — 12 PICTURE STORIES', M, sec6Y, 8.2, PAL.brick, {
    face: 'sans',
    bold: true,
    sx: 1.02,
    tracking: 0.04,
  });
  tx.draw(cv, 'NUMBERS MATCH WORLD MAP • EVERY SCENE HAS WHY & UTC', M + CW, sec6Y, 7.8, PAL.inkMuted, {
    face: 'sans',
    bold: true,
    sx: 1.0,
    tracking: 0.03,
    align: 'right',
  });
  cv.fillRect(M, sec6Y + 10, CW, 1, PAL.ruleDark);

  const gridY = sec6Y + 13; // 356
  const cols = 4;
  const rows = 3;
  const colGap = 6;
  const rowGap = 5;
  const cardW = (CW - colGap * (cols - 1)) / cols; // 244.5px
  const cardH = 116; // >= 110px requirement!
  const artH = 60;   // >= 60px requirement!

  for (let idx = 0; idx < PICTURE_STORIES.length; idx++) {
    const st = PICTURE_STORIES[idx];
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx = M + col * (cardW + colGap);
    const cy = gridY + row * (cardH + rowGap);

    cv.fillRect(cx, cy, cardW, cardH, PAL.card);
    cv.strokeRect(cx, cy, cardW, cardH, PAL.rule, 1);

    // Top 60px illustration
    const artR: Rect = { x: cx + 1, y: cy + 1, w: cardW - 2, h: artH };
    drawSceneArt(cv, tx, st.artId, artR);

    // Pin badge + dark compact Region tag (top-left of art) + Tier pill (top-right of art)
    drawPinCircle(cv, tx, artR.x + 11, artR.y + 10, st.pin);
    const regTxt = st.region;
    const regW = Math.ceil(tx.measure(regTxt, 6.9, 'sans', true, 1.0, 0.03) + 8);
    cv.fillRoundRect(artR.x + 21, artR.y + 4, regW, 11.5, 2, [28, 32, 38], 0.85);
    tx.draw(cv, regTxt, artR.x + 21 + regW * 0.5, artR.y + 6.4, 6.9, PAL.white, {
      face: 'sans',
      bold: true,
      sx: 1.0,
      tracking: 0.03,
      align: 'center',
    });
    drawSceneTierPill(cv, tx, artR.x + artR.w - 4, artR.y + 4, st.tier);

    // Clean airy typography below art (y = cy + 61 .. cy + 116 -> 55px)
    const pad = 6;
    const tw = cardW - pad * 2; // 232.5px

    // Headline: bold uncondensed Filled Serif, fitted cleanly to 1 crisp line (sx >= 1.02!)
    const hlSize = tx.fitSingleLine(st.headline, tw, 14.4, 11.8, 'serif', true, 1.02, 0.02);
    tx.draw(cv, st.headline, cx + pad, cy + 63, hlSize, PAL.ink, {
      face: 'serif',
      bold: true,
      sx: 1.02,
      tracking: 0.02,
      maxW: tw,
    });

    // Dek (1 crisp line at cy+79.5, generous clearance below headline!)
    const dekSz = tx.fitSingleLine(st.dek, tw, 8.3, 7.6, 'sans', false, 1.02, 0.02);
    tx.draw(cv, st.dek, cx + pad, cy + 80, dekSz, PAL.inkBody, {
      face: 'sans',
      sx: 1.02,
      tracking: 0.02,
      maxW: tw,
    });

    // WHY line (at cy+92.5 -> >=4.5px clear gap below dek, NEVER collides with descenders!)
    const whyY = cy + 92.5;
    cv.fillRect(cx + pad, whyY, tw, 11, PAL.whyBg);
    cv.fillRect(cx + pad, whyY, 2, 11, PAL.brick);
    const wLblW = tx.draw(cv, 'why:', cx + pad + 4, whyY + 1.8, 7.6, PAL.brickDark, {
      face: 'sans',
      bold: true,
      sx: 1.01,
      tracking: 0.02,
    });
    const whyMaxW = tw - wLblW - 10;
    const whySz = tx.fitSingleLine(st.why, whyMaxW, 7.7, 7.0, 'sans', false, 1.01, 0.018);
    tx.draw(cv, st.why, cx + pad + 4 + wLblW + 3, whyY + 1.8, whySz, PAL.inkBody, {
      face: 'sans',
      sx: 1.01,
      tracking: 0.018,
      maxW: whyMaxW,
    });

    // Bottom UTC + Source line (cy+105.5)
    const utcW = tx.draw(cv, st.utc, cx + pad, cy + 105.5, 7.4, PAL.ink, {
      face: 'sans',
      bold: true,
      sx: 1.0,
      tracking: 0.02,
    });
    tx.draw(cv, `•  ${st.sources}`, cx + pad + utcW + 4, cy + 105.5, 7.4, PAL.inkMuted, {
      face: 'sans',
      sx: 1.0,
      tracking: 0.02,
      maxW: tw - utcW - 4,
    });
  }

  // ==========================================================================
  // BAND 7: TIANGONG WIDE FEATURE STRIP (y=719..777, h=58px)
  // ==========================================================================
  const tY = 719;
  const tH = 58;
  cv.fillRect(M, tY, CW, tH, PAL.card);
  cv.strokeRect(M, tY, CW, tH, PAL.rule, 1);

  const tArtR: Rect = { x: M + 1, y: tY + 1, w: 296, h: tH - 2 };
  drawSceneArt(cv, tx, TIANGONG_STORY.artId, tArtR);
  drawPinCircle(cv, tx, tArtR.x + 12, tArtR.y + 12, TIANGONG_STORY.pin, PAL.steel);

  const ttx = tArtR.x + tArtR.w + 12;
  const ttw = M + CW - ttx - 10;

  // Row 1: FROM ORBIT kicker + UTC + source + pill
  const okW = tx.draw(
    cv,
    'FROM ORBIT — LIVE LINK FROM TIANGONG',
    ttx,
    tY + 6,
    8.2,
    PAL.steel,
    { face: 'sans', bold: true, sx: 1.02, tracking: 0.035 },
  );
  tx.draw(
    cv,
    `•  ${TIANGONG_STORY.region} • ${TIANGONG_STORY.utc} • ${TIANGONG_STORY.sources}`,
    ttx + okW + 8,
    tY + 6,
    8.0,
    PAL.inkMuted,
    { face: 'sans', bold: true, sx: 1.0 },
  );
  drawSceneTierPill(cv, tx, ttx + ttw, tY + 4.5, TIANGONG_STORY.tier);

  // Row 2: Headline + dek side-by-side cleanly or stacked
  const tHlW = tx.draw(cv, TIANGONG_STORY.headline, ttx, tY + 18.5, 14.8, PAL.ink, {
    face: 'serif',
    bold: true,
    sx: 1.04,
    tracking: 0.025,
  });
  tx.draw(
    cv,
    `—  ${TIANGONG_STORY.dek}`,
    ttx + tHlW + 8,
    tY + 23.5,
    8.4,
    PAL.inkBody,
    { face: 'sans', sx: 1.0, maxW: ttw - tHlW - 8 },
  );

  // Row 3: WHY bar with clean vertical clearance
  const tWhyY = tY + 39.5;
  cv.fillRect(ttx, tWhyY, ttw, 13.5, PAL.whyBg);
  cv.fillRect(ttx, tWhyY, 2.5, 13.5, PAL.steel);
  const tWlW = tx.draw(cv, 'WHY:', ttx + 6, tWhyY + 2.8, 8.1, PAL.steel, {
    face: 'sans',
    bold: true,
    sx: 1.0,
  });
  tx.draw(
    cv,
    `${TIANGONG_STORY.why} (In orbit — not mapped)`,
    ttx + 6 + tWlW + 5,
    tWhyY + 2.8,
    8.1,
    PAL.inkBody,
    { face: 'sans', sx: 1.0, maxW: ttw - tWlW - 14 },
  );

  // ==========================================================================
  // BAND 8: 2-COLUMN WIRE (24 STORIES, LEFT 674px) + WORLD MAP (RIGHT 314px)
  // y=783..970 (h=187px)
  // ==========================================================================
  const b8Y = 783;
  const wireTotalW = 674;
  const mapGap = 8;
  const mapColX = M + wireTotalW + mapGap;
  const mapColW = CW - wireTotalW - mapGap; // 314px

  // Wire section header
  tx.draw(cv, 'ALSO ON SATURDAY — 24 MORE STORIES', M, b8Y, 8.2, PAL.brick, {
    face: 'sans',
    bold: true,
    sx: 1.02,
    tracking: 0.035,
  });
  tx.draw(cv, 'SOURCE • SAT / UTC • TIER (MARKETS CLOSED SAT)', M + wireTotalW, b8Y, 7.6, PAL.inkMuted, {
    face: 'sans',
    bold: true,
    sx: 1.0,
    tracking: 0.025,
    align: 'right',
  });
  cv.fillRect(M, b8Y + 10, wireTotalW, 1, PAL.ruleDark);

  // Two spacious columns of 12 wire items each
  const wColGap = 10;
  const wColW = (wireTotalW - wColGap) * 0.5; // 332px
  const wStartY = b8Y + 13;
  const wRowPitch = 14.5; // 12 * 14.5 = 174px -> ends at 970!

  for (let c = 0; c < 2; c++) {
    const colX = M + c * (wColW + wColGap);
    if (c === 1) {
      cv.fillRect(colX - wColGap * 0.5, wStartY, 1, wRowPitch * 12 - 2, PAL.ruleSoft);
    }
    for (let rIdx = 0; rIdx < 12; rIdx++) {
      const w = WIRE_STORIES[c * 12 + rIdx];
      const ry = wStartY + rIdx * wRowPitch;

      if (rIdx > 0) {
        cv.fillRect(colX, ry - 1.5, wColW, 0.8, PAL.ruleSoft);
      }

      // Subtle monochrome outline badge on far right
      const badgeW = drawWireSubtleBadge(cv, tx, colX + wColW, ry + 1.2, w.tier);

      // UTC/Sat stamp right before badge with crisp spacing
      const utcSz = 7.2;
      const utcW = tx.draw(cv, w.utc, colX + wColW - badgeW - 5, ry + 3.2, utcSz, PAL.inkMuted, {
        face: 'sans',
        bold: w.utc.includes('UTC'),
        sx: 1.0,
        tracking: 0.02,
        align: 'right',
      });

      const availW = wColW - badgeW - utcW - 12;

      // Guaranteed zero-collision fit with wide open sans (sx=1.02)
      const leadStr = `${w.lead} `;
      const bodyStr = `${w.body} `;
      const srcStr = w.sources;

      let txtSz = 9.0;
      let srcSz = 7.8;
      while (txtSz > 7.6) {
        const lw = tx.measure(leadStr, txtSz, 'sans', true, 1.02, 0.022);
        const bw = tx.measure(bodyStr, txtSz, 'sans', false, 1.02, 0.02);
        const sw = tx.measure(srcStr, srcSz, 'sans', false, 1.01, 0.018);
        if (lw + bw + sw <= availW) break;
        txtSz -= 0.15;
        srcSz = Math.max(7.0, txtSz - 1.15);
      }

      let wx = colX;
      wx += tx.draw(cv, leadStr, wx, ry + 2.2, txtSz, PAL.ink, {
        face: 'sans',
        bold: true,
        sx: 1.02,
        tracking: 0.022,
      });
      wx += tx.draw(cv, bodyStr, wx, ry + 2.2, txtSz, PAL.inkBody, {
        face: 'sans',
        bold: false,
        sx: 1.02,
        tracking: 0.02,
      });
      tx.draw(cv, srcStr, wx, ry + 3.1, srcSz, PAL.inkSoft, {
        face: 'sans',
        bold: false,
        sx: 1.01,
        tracking: 0.018,
        maxW: colX + availW - wx + 1,
      });
    }
  }

  // Right Panel: World Map + Flowing Pin Key
  tx.draw(cv, 'WHERE IT HAPPENED', mapColX, b8Y, 8.2, PAL.brick, {
    face: 'sans',
    bold: true,
    sx: 1.02,
    tracking: 0.035,
  });
  tx.draw(cv, '15 LAND PINS • LAT/LON', mapColX + mapColW, b8Y, 7.6, PAL.inkMuted, {
    face: 'sans',
    bold: true,
    sx: 1.0,
    align: 'right',
  });
  cv.fillRect(mapColX, b8Y + 10, mapColW, 1, PAL.ruleDark);

  const mapRect: Rect = { x: mapColX, y: b8Y + 13, w: mapColW, h: 128 };
  drawWorldMap(cv, tx, mapRect);

  // Flowing location key beneath map + explicit Tiangong orbit note
  const keyText =
    MAP_PINS.map((p) => `${p.pin} ${p.label}`).join(' • ') + ' • 16 Tiangong: in orbit (not mapped)';
  const keyLines = tx.wrap(keyText, mapColW, 7.9, 'sans', false, 1.0, 0.02);
  let ky = mapRect.y + mapRect.h + 4;
  for (const ln of keyLines) {
    tx.draw(cv, ln, mapColX, ky, 7.9, PAL.inkBody, {
      face: 'sans',
      sx: 1.0,
      tracking: 0.02,
      maxW: mapColW,
    });
    ky += 10.2;
  }

  // ==========================================================================
  // BAND 9: COMPACT 2-PART FOOTER (DATE CHECK + COLOPHON ONLY: y=974..1020)
  // ZERO BEATS strip, ZERO region table, ZERO audit box, ZERO max-beat metric!
  // ==========================================================================
  const fY = 974;
  cv.fillRect(M, fY, CW, 1.5, PAL.ruleDark);

  // Row 1 (2 crisp wrapped lines of >=8.5px uncondensed text): DATE CHECK + 14 exclusions + pre-13 Nov assurance + UTC cutoff
  const dcY = fY + 4;
  const dcTagW = 66;
  cv.fillRect(M, dcY, dcTagW, 11.5, PAL.brick);
  tx.draw(cv, 'DATE CHECK', M + dcTagW * 0.5, dcY + 2.1, 7.4, PAL.white, {
    face: 'sans',
    bold: true,
    sx: 1.0,
    tracking: 0.03,
    align: 'center',
  });

  const dcLine1 =
    '14 non-Sat excluded — Pre-28: Pacific Archer (Thu 26) • Germany budget (Fri 27) • Peru Mi-17 (Fri 27) • Kenya verdict (Fri 27) • Uganda Ebola (Fri 27) • Kuwait (Thu 26) • Gaza (Thu 26) •';
  const dcLine2 =
    'EU budget (Thu 26) • Kyiv truce (Fri 27) • OPEC+ row (25-27 Nov) • Aaronson (24-25 Nov) • Later: SpaceX USSF-380 (02:26 UTC Mon 30) • Spain & Davis Cup (Sun 29). Nothing before 13 Nov 2026 shown. Edition cutoff: end of Sat 28 Nov 2026, UTC.';

  const dcSz1 = tx.fitSingleLine(dcLine1, CW - dcTagW - 8, 8.5, 8.2, 'sans', false, 1.0, 0.02);
  tx.draw(cv, dcLine1, M + dcTagW + 6, dcY + 1.5, dcSz1, PAL.inkBody, {
    face: 'sans',
    sx: 1.0,
    tracking: 0.02,
    maxW: CW - dcTagW - 6,
  });

  const dcSz2 = tx.fitSingleLine(dcLine2, CW, 8.5, 7.9, 'sans', false, 1.0, 0.018);
  tx.draw(cv, dcLine2, M, dcY + 13.5, dcSz2, PAL.inkBody, {
    face: 'sans',
    sx: 1.0,
    tracking: 0.018,
    maxW: CW,
  });

  // Row 2 (1-line dark colophon bar, y=1004..1020)
  const colY = 1004;
  cv.fillRect(M, colY, CW, 16, PAL.ink);
  const colophon = `THE SATURDAY WORLD — Saturday, 28 November 2026  •  ${tally.stories} stories  •  ${tally.regions.size} regions  •  ${tally.beats.size} beats  •  ${tally.scenes} scenes  •  ${tally.sourced}/${tally.stories} sourced  •  All art drawn for this edition`;
  tx.draw(cv, colophon, W * 0.5, colY + 3.8, 8.6, PAL.creamText, {
    face: 'sans',
    bold: true,
    sx: 1.01,
    tracking: 0.025,
    align: 'center',
    maxW: CW - 16,
  });

  return { cv, tx, tally };
}

// ============================================================================
// ALPHABET STRIP PROOF MODE (ALPHABET_STRIP=1)
// ============================================================================

function renderAlphabetStrip(): { cv: CanvasRGB; tx: TextEngine } {
  const sw = 1024;
  const sh = 320;
  const cv = new CanvasRGB(sw, sh, PAL.paper);
  const tx = new TextEngine();

  const rows: { label: string; text: string; face: Face; bold: boolean; size: number }[] = [
    { label: 'SERIF BOLD UPPER', text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', face: 'serif', bold: true, size: 22 },
    { label: 'SERIF BOLD LOWER', text: 'abcdefghijklmnopqrstuvwxyz  h m n r u g j &', face: 'serif', bold: true, size: 22 },
    { label: 'SERIF NUM/PUNCT', text: '0123456789  .,:;!?-—•/+=$%&#()’"~≈°×€', face: 'serif', bold: false, size: 20 },
    { label: 'SANS BOLD UPPER', text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', face: 'sans', bold: true, size: 20 },
    { label: 'SANS REG LOWER', text: 'abcdefghijklmnopqrstuvwxyz  h m n r u g j &', face: 'sans', bold: false, size: 20 },
    { label: 'SANS 9px WIRE', text: 'The quick brown fox jumps over 1,246 lazy dogs — 08:00 UTC • $59.5K • 53.7% • ≈05:30', face: 'sans', bold: false, size: 9.2 },
  ];

  let y = 16;
  for (const r of rows) {
    tx.draw(cv, r.label, 16, y, 9.5, PAL.brick, { face: 'sans', bold: true });
    tx.draw(cv, r.text, 150, y - 2, r.size, PAL.ink, { face: r.face, bold: r.bold, sx: 1.03, tracking: 0.03 });
    cv.fillRect(16, y + r.size + 14, sw - 32, 1, PAL.ruleSoft);
    y += r.size + 26;
  }

  return { cv, tx };
}

// ============================================================================
// DETERMINISTIC ADAPTIVE LOSSLESS PNG-24 RGB8 ENCODER (COLOR TYPE 2)
// ============================================================================

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const body = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([lenBuf, body, crcBuf]);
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

function encodePngRgb(cv: CanvasRGB): Buffer {
  const stride = cv.w * 3;
  const raw = Buffer.alloc((stride + 1) * cv.h);
  const cand = [
    new Uint8Array(stride),
    new Uint8Array(stride),
    new Uint8Array(stride),
    new Uint8Array(stride),
    new Uint8Array(stride),
  ];

  for (let y = 0; y < cv.h; y++) {
    const rowOff = y * stride;
    const prevOff = (y - 1) * stride;
    const scores = [0, 0, 0, 0, 0];

    for (let i = 0; i < stride; i++) {
      const cur = cv.buf[rowOff + i];
      const a = i >= 3 ? cv.buf[rowOff + i - 3] : 0;
      const b = y > 0 ? cv.buf[prevOff + i] : 0;
      const c = y > 0 && i >= 3 ? cv.buf[prevOff + i - 3] : 0;

      const f0 = cur;
      const f1 = (cur - a) & 0xff;
      const f2 = (cur - b) & 0xff;
      const f3 = (cur - ((a + b) >> 1)) & 0xff;
      const f4 = (cur - paeth(a, b, c)) & 0xff;

      cand[0][i] = f0;
      cand[1][i] = f1;
      cand[2][i] = f2;
      cand[3][i] = f3;
      cand[4][i] = f4;

      scores[0] += f0 < 128 ? f0 : 256 - f0;
      scores[1] += f1 < 128 ? f1 : 256 - f1;
      scores[2] += f2 < 128 ? f2 : 256 - f2;
      scores[3] += f3 < 128 ? f3 : 256 - f3;
      scores[4] += f4 < 128 ? f4 : 256 - f4;
    }

    let bestF = 0;
    let bestS = scores[0];
    for (let f = 1; f < 5; f++) {
      if (scores[f] < bestS) {
        bestS = scores[f];
        bestF = f;
      }
    }

    const dst = y * (stride + 1);
    raw[dst] = bestF;
    raw.set(cand[bestF], dst + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(cv.w, 0);
  ihdr.writeUInt32BE(cv.h, 4);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 2; // Color Type 2: Truecolor RGB8 (NOT indexed!)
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
    const { cv, tx } = renderAlphabetStrip();
    const png = encodePngRgb(cv);
    const outPath = path.join(outDir, 'alphabet-strip.png');
    fs.writeFileSync(outPath, png);
    console.log(`ALPHABET_STRIP: bytes=${png.length} unsupported=${tx.unsupported} clipped=${tx.clipped}`);
    return;
  }

  const { cv, tx, tally } = renderFrontPage();
  const png = encodePngRgb(cv);
  const outPath = path.join(outDir, 'entry.png');
  fs.writeFileSync(outPath, png);

  console.log(
    `COUNTS: stories=${tally.stories} regions=${tally.regions.size} scenes=${tally.scenes} sourced=${tally.sourced} official=${tally.tiers.OFFICIAL} confirmed=${tally.tiers.CONFIRMED} reported=${tally.tiers.REPORTED} claim=${tally.tiers.CLAIM} clipped=${tx.clipped} unsupported=${tx.unsupported}`,
  );
  console.log(`MATRIX: beats=${tally.beats.size} maxBeat=${tally.maxBeatPct.toFixed(1)}% bytes=${png.length}`);

  const regList = [...tally.regions.entries()].map(([k, v]) => `${k}=${v}`).join(' ');
  const beatList = [...tally.beats.entries()].map(([k, v]) => `${k}=${v}`).join(' ');
  console.log(`REGIONS: ${regList}`);
  console.log(`BEATS: ${beatList}`);
}

main();
