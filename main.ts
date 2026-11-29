/**
 * news-image-20261128 (rev2) — "THE WORLD IN ONE DAY" (Saturday, 28 November 2026)
 * Standalone deterministic Node 22+ TypeScript broadsheet renderer (stdlib-only).
 * Normal mode: writes 1024x1024 RGB8 PNG to `${MAKEFUN_OUTPUT_DIR || '/output'}/entry.png`.
 * Proof mode (ALPHABET_STRIP=1): writes Latin glyph audit strip to `alphabet-strip.png`.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';

// ============================================================================
// SECTION A — EDITION DATA MODEL & VERIFIED SATURDAY 28 NOV 2026 DATASET
// ============================================================================

type ColorRGB = readonly [number, number, number];
type VerificationTier = 'OFFICIAL' | 'CONFIRMED' | 'REPORTED' | 'CLAIM';

type EditorialRegion =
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

type BeatCategory =
  | 'Politics'
  | 'Culture'
  | 'Conflict'
  | 'Disaster'
  | 'Tech'
  | 'Diplomacy'
  | 'Economy'
  | 'Trade'
  | 'Climate'
  | 'Health';

type HeroArtKey = 'hero_ukraine_drones' | 'hero_kunar_blast' | 'hero_taiwan_vote';
type SmallArtKey =
  | 'macys_parade'
  | 'myanmar_wedding'
  | 'victoria_vote'
  | 'riyadh_missile'
  | 'gaza_msf'
  | 'itlos_falklands'
  | 'la_quake'
  | 'uk_dwp_cyber'
  | 'black_sea_truce'
  | 'thai_mining_ban'
  | 'pakistan_space'
  | 'somalia_polio'
  | 'algeria_vote'
  | 'bitcoin_dip';

interface RegionDescriptor {
  key: EditorialRegion;
  label: string;
  color: ColorRGB;
  pinLon: number;
  pinLat: number;
}

interface StatCallout {
  numeral: string;
  label: string;
  sub: string;
  accent: ColorRGB;
  region: EditorialRegion;
}

interface HeadlineHero {
  id: string;
  region: EditorialRegion;
  beat: BeatCategory;
  badge: VerificationTier;
  art: HeroArtKey;
  headline: string;
  subline: string;
  source: string;
}

interface IllustratedReport {
  id: string;
  region: EditorialRegion;
  beat: BeatCategory;
  badge: VerificationTier;
  art: SmallArtKey;
  headline: string;
  detail: string;
  maxHeadlineLines?: number;
}

interface WireDispatch {
  id: string;
  region: EditorialRegion;
  beat: BeatCategory;
  badge: VerificationTier;
  headline: string;
  detail: string;
}

interface TimelineStop {
  utc: string;
  label: string;
}

interface DigestBox {
  title: string;
  line1: string;
  line2: string;
}

const REGIONS_LIST: ReadonlyArray<RegionDescriptor> = [
  { key: 'N. AMER', label: 'N. America', color: [29, 78, 216], pinLon: -102, pinLat: 42 },
  { key: 'W. EUR', label: 'W. Europe', color: [15, 118, 110], pinLon: -2, pinLat: 53 },
  { key: 'E. EUR', label: 'E. Europe', color: [67, 56, 202], pinLon: 32, pinLat: 52 },
  { key: 'M. EAST', label: 'Middle East', color: [185, 28, 28], pinLon: 46, pinLat: 26 },
  { key: 'E. ASIA', label: 'East Asia', color: [147, 51, 234], pinLon: 118, pinLat: 36 },
  { key: 'SE ASIA', label: 'SE Asia', color: [4, 120, 87], pinLon: 108, pinLat: 5 },
  { key: 'S. ASIA', label: 'South Asia', color: [194, 65, 12], pinLon: 77, pinLat: 25 },
  { key: 'S.S. AFR', label: 'Sub-Sah. Afr.', color: [180, 83, 9], pinLon: 24, pinLat: -8 },
  { key: 'N. AFR', label: 'N. Africa', color: [161, 98, 7], pinLon: 4, pinLat: 22 },
  { key: 'LATAM', label: 'Lat. America', color: [14, 116, 144], pinLon: -62, pinLat: -16 },
  { key: 'OCEANIA', label: 'Oceania', color: [3, 105, 161], pinLon: 142, pinLat: -30 },
  { key: 'GLOBAL', label: 'Global', color: [55, 65, 81], pinLon: -152, pinLat: -36 },
];

const REGION_LOOKUP = new Map<EditorialRegion, RegionDescriptor>(REGIONS_LIST.map((r) => [r.key, r]));

const BEATS_LIST: ReadonlyArray<{ key: BeatCategory; color: ColorRGB }> = [
  { key: 'Politics', color: [67, 56, 202] },
  { key: 'Culture', color: [147, 51, 234] },
  { key: 'Conflict', color: [185, 28, 28] },
  { key: 'Disaster', color: [194, 65, 12] },
  { key: 'Tech', color: [29, 78, 216] },
  { key: 'Diplomacy', color: [14, 116, 144] },
  { key: 'Economy', color: [4, 120, 87] },
  { key: 'Trade', color: [15, 118, 110] },
  { key: 'Climate', color: [21, 128, 61] },
  { key: 'Health', color: [180, 83, 9] },
];

const DAY_NUMBER_TILES: ReadonlyArray<StatCallout> = [
  { numeral: '1,246', label: 'DRONES CLAIM', sub: 'Russia MoD [CLAIM]', accent: [185, 28, 28], region: 'E. EUR' },
  { numeral: '10', label: 'KUNAR DEAD', sub: '110 hurt near school', accent: [194, 65, 12], region: 'S. ASIA' },
  { numeral: '100TH', label: "MACY'S PARADE", sub: 'NYC Sat reschedule', accent: [29, 78, 216], region: 'N. AMER' },
  { numeral: '33', label: 'PLA AIRCRAFT', sub: 'Taiwan 22-race vote', accent: [147, 51, 234], region: 'E. ASIA' },
  { numeral: '18-3', label: 'ITLOS RULING', sub: 'Falklands oil vote', accent: [14, 116, 144], region: 'LATAM' },
  { numeral: '$59.5K', label: 'BITCOIN DIPS', sub: 'Under $60K Sat trade', accent: [4, 120, 87], region: 'GLOBAL' },
];

const HERO_STORIES: ReadonlyArray<HeadlineHero> = [
  {
    id: 'H1',
    region: 'E. EUR',
    beat: 'Conflict',
    badge: 'CLAIM',
    art: 'hero_ukraine_drones',
    headline: 'RUSSIA CLAIMS 1,246 DRONES DOWNED',
    subline: '123 near Moscow; Moscow calls it a record. Overnight barrage; strikes also hit Ukraine.',
    source: 'CBS News • CNA • RFE/RL (28 Nov)',
  },
  {
    id: 'H2',
    region: 'S. ASIA',
    beat: 'Disaster',
    badge: 'OFFICIAL',
    art: 'hero_kunar_blast',
    headline: 'AFGHAN SCHOOL BLAST KILLS 10',
    subline: 'Mining explosives depot erupts in Asadabad; 110 hurt, mostly kids.',
    source: 'AP • SCMP • Anadolu • UNICEF (28 Nov)',
  },
  {
    id: 'H3',
    region: 'E. ASIA',
    beat: 'Politics',
    badge: 'OFFICIAL',
    art: 'hero_taiwan_vote',
    headline: 'TAIWAN VOTES IN 22 RACES',
    subline: 'DPP wins 9, KMT keeps Taipei; Prop. 22 backs nuclear; 33 aircraft fly.',
    source: 'PBS • DW • Focus Taiwan • MND (28 Nov)',
  },
];

const ILLUSTRATED_REPORTS: ReadonlyArray<IllustratedReport> = [
  {
    id: 'S1',
    region: 'N. AMER',
    beat: 'Culture',
    badge: 'OFFICIAL',
    art: 'macys_parade',
    headline: "MACY'S 100TH PARADE ROLLS",
    detail: 'First storm delay; NYC 2.5-mile route Sat',
  },
  {
    id: 'S2',
    region: 'SE ASIA',
    beat: 'Conflict',
    badge: 'REPORTED',
    art: 'myanmar_wedding',
    headline: 'MYANMAR STRIKE HITS WEDDING',
    detail: 'Witnesses: ~20 dead at Moe Bye; 40+ hurt',
  },
  {
    id: 'S3',
    region: 'OCEANIA',
    beat: 'Politics',
    badge: 'OFFICIAL',
    art: 'victoria_vote',
    headline: 'LIBERALS WIN VICTORIA POLL',
    detail: 'End 12-yr Labor rule; Jess Wilson premier',
  },
  {
    id: 'S4',
    region: 'M. EAST',
    beat: 'Conflict',
    badge: 'CLAIM',
    art: 'riyadh_missile',
    headline: 'Saudi says it downed Houthi Riyadh missile',
    detail: 'Strikes hit Sanaa (13+ hurt) & Mokha plant',
    maxHeadlineLines: 3,
  },
  {
    id: 'S5',
    region: 'M. EAST',
    beat: 'Health',
    badge: 'REPORTED',
    art: 'gaza_msf',
    headline: 'MSF CONDEMNS GAZA STRIKE',
    detail: 'Sat outrage; 17 MSF staff dead in total as of Sat',
  },
  {
    id: 'S6',
    region: 'LATAM',
    beat: 'Diplomacy',
    badge: 'OFFICIAL',
    art: 'itlos_falklands',
    headline: 'UN COURT REJECTS OIL HALT',
    detail: 'ITLOS 18-3 dismisses Argentina Sea Lion bid',
  },
  {
    id: 'S7',
    region: 'N. AMER',
    beat: 'Disaster',
    badge: 'OFFICIAL',
    art: 'la_quake',
    headline: 'M5.0 QUAKE HITS LOS ANGELES',
    detail: 'Manhattan Beach 17:30 UTC; brief LAX check',
  },
  {
    id: 'S8',
    region: 'W. EUR',
    beat: 'Tech',
    badge: 'OFFICIAL',
    art: 'uk_dwp_cyber',
    headline: 'UK DWP CONFIRMS CYBERATTACK',
    detail: 'Welfare web portals shut; benefit pay intact',
  },
  {
    id: 'S9',
    region: 'E. EUR',
    beat: 'Trade',
    badge: 'OFFICIAL',
    art: 'black_sea_truce',
    headline: 'KYIV PROPOSES BLACK SEA TRUCE',
    detail: 'FM Sybiha submits grain-shipping ceasefire',
  },
  {
    id: 'S10',
    region: 'SE ASIA',
    beat: 'Climate',
    badge: 'OFFICIAL',
    art: 'thai_mining_ban',
    headline: 'THAI MINING CHEMICAL BAN',
    detail: 'Curbs Myanmar river arsenic pollution Sat',
  },
  {
    id: 'S11',
    region: 'S. ASIA',
    beat: 'Tech',
    badge: 'OFFICIAL',
    art: 'pakistan_space',
    headline: 'PAKISTAN PM CALLS ASTRONAUT',
    detail: 'Live link to Zeeshan Ali aboard Tiangong',
  },
  {
    id: 'S12',
    region: 'S.S. AFR',
    beat: 'Health',
    badge: 'OFFICIAL',
    art: 'somalia_polio',
    headline: 'SOMALIA 1.4M POLIO DRIVE',
    detail: 'MoH targets kids under 5 in 30 districts',
  },
  {
    id: 'S13',
    region: 'N. AFR',
    beat: 'Politics',
    badge: 'OFFICIAL',
    art: 'algeria_vote',
    headline: '24M ALGERIANS LOCAL POLLS',
    detail: '1,541 communes; voting extended to 8pm',
  },
  {
    id: 'S14',
    region: 'GLOBAL',
    beat: 'Economy',
    badge: 'CONFIRMED',
    art: 'bitcoin_dip',
    headline: 'BITCOIN SLIPS UNDER $60K',
    detail: 'Trades ~$59.5K on Sat amid liquidations',
  },
];

const WIRE_DISPATCHES: ReadonlyArray<WireDispatch> = [
  { id: 'W1', region: 'E. ASIA', beat: 'Conflict', badge: 'OFFICIAL', headline: 'China flies 33 aircraft near Taiwan', detail: 'Warships patrol during Sat 22-race vote' },
  { id: 'W2', region: 'W. EUR', beat: 'Economy', badge: 'OFFICIAL', headline: 'Saab wins €450M Ukraine radar contract', detail: 'Giraffe 1X 3D air-defense radars due 2027' },
  { id: 'W3', region: 'E. ASIA', beat: 'Tech', badge: 'OFFICIAL', headline: 'S. Korea breaks ground on 2.4GW AI hub', detail: 'Pres. Lee launches GS Donghae campus Sat' },
  { id: 'W4', region: 'W. EUR', beat: 'Culture', badge: 'CONFIRMED', headline: 'Brentford routs Man Utd 4-0 at Old Trafford', detail: 'Pochettino loses 1st home match; fans jeer' },
  { id: 'W5', region: 'W. EUR', beat: 'Politics', badge: 'CONFIRMED', headline: 'Thousands march in Paris against femicide', detail: 'Twin Sat routes demand gender-violence law' },
  { id: 'W6', region: 'W. EUR', beat: 'Disaster', badge: 'CONFIRMED', headline: '1,200+ migrants reach Crete & Gavdos; 2 dead', detail: 'Surge from Libya; Frontex rescues boats' },
  { id: 'W7', region: 'E. EUR', beat: 'Politics', badge: 'CONFIRMED', headline: 'Tirana protests turn violent; ~30 injured', detail: 'Tear gas & water cannon on Independence Day' },
  { id: 'W8', region: 'E. EUR', beat: 'Disaster', badge: 'OFFICIAL', headline: "Deep M6.7 quake strikes Russia's Kamchatka", detail: '13:15 UTC, 188 km deep; no tsunami threat' },
  { id: 'W9', region: 'M. EAST', beat: 'Politics', badge: 'OFFICIAL', headline: 'Netanyahu offers Eisenkot rotating PM deal', detail: 'Proposes rival serve 1st in unity coalition' },
  { id: 'W10', region: 'M. EAST', beat: 'Economy', badge: 'CONFIRMED', headline: 'Iranian rial plunges to record ~2.99M/$1', detail: 'Open market nears 3M under sanctions & war' },
  { id: 'W11', region: 'M. EAST', beat: 'Culture', badge: 'CONFIRMED', headline: 'F1 Qatar GP: Russell edges Antonelli for pole', detail: 'Mercedes locks front row at Lusail Sat' },
  { id: 'W12', region: 'SE ASIA', beat: 'Health', badge: 'OFFICIAL', headline: 'Indonesia opens 23-story robotic heart center', detail: 'Prabowo opens Jakarta-Japan cardiac tower' },
  { id: 'W13', region: 'SE ASIA', beat: 'Climate', badge: 'CONFIRMED', headline: 'KL flash floods; Thai alert for 14 provinces', detail: 'Torrential rain hits Klang; 3m Gulf waves' },
  { id: 'W14', region: 'SE ASIA', beat: 'Trade', badge: 'OFFICIAL', headline: 'Vietnam hosts 12th CLMV & 11th ACMECS', detail: 'Hanoi Mekong summits push Smart Dry Port' },
  { id: 'W15', region: 'S. ASIA', beat: 'Politics', badge: 'CONFIRMED', headline: 'Rahul Gandhi slams 850-seat delimitation bill', detail: "Calls BJP plan 'murder of democracy' Sat" },
  { id: 'W16', region: 'S.S. AFR', beat: 'Culture', badge: 'OFFICIAL', headline: 'South Africa holds Mlambo-Ngcuka funeral', detail: 'Ramaphosa eulogizes ex-deputy pres. in E. Cape' },
  { id: 'W17', region: 'N. AFR', beat: 'Diplomacy', badge: 'CLAIM', headline: 'Sudan army chief accuses 4 neighbors on RSF', detail: 'Al-Burhan warns Ethiopia, Chad, Libya, S. Sudan' },
  { id: 'W18', region: 'LATAM', beat: 'Culture', badge: 'CONFIRMED', headline: 'Palmeiras beats Estudiantes 1-0 for Copa', detail: "Sosa 52' winner in Montevideo; 4th title" },
  { id: 'W19', region: 'LATAM', beat: 'Diplomacy', badge: 'CONFIRMED', headline: 'UN envoy Albanese leaves Costa Rica after 50h', detail: 'Flies to Mexico City; UN rights chief concerned' },
  { id: 'W20', region: 'OCEANIA', beat: 'Climate', badge: 'CONFIRMED', headline: 'Flinders Island bushfire burns 15,000+ ha', detail: '10% of Tasmania isle hit; 60 km/h winds Sat' },
  { id: 'W21', region: 'OCEANIA', beat: 'Culture', badge: 'CONFIRMED', headline: 'All Blacks beat England 26-8 at Twickenham', detail: 'NZ takes 3rd; Matildas beat Colombia 3-1' },
  { id: 'W22', region: 'GLOBAL', beat: 'Trade', badge: 'REPORTED', headline: 'Iraq, Kazakhstan dispute OPEC+ oil audits', detail: 'Reuters Sat: both reject baselines; Q1 freeze seen' },
  { id: 'W23', region: 'GLOBAL', beat: 'Tech', badge: 'REPORTED', headline: 'Experts warn AI labs hold crypto breakthroughs', detail: 'Guardian Sat: Aaronson warns on encryption' },
];

const TIMELINE_STOPS: ReadonlyArray<TimelineStop> = [
  { utc: '05:30*', label: 'Kunar school blast' },
  { utc: '08:00', label: 'Taiwan polls close' },
  { utc: '13:15', label: 'Kamchatka M6.7 quake' },
  { utc: '13:30', label: "Macy's 100th rolls" },
  { utc: '17:30', label: 'LA M5.0 earthquake' },
  { utc: '20:00', label: 'Palmeiras wins 1-0' },
];

const DIGEST_BOXES: ReadonlyArray<DigestBox> = [
  {
    title: 'MARKETS & INDUSTRY (SAT 28 NOV)',
    line1: 'Bitcoin ~$59.5K (<$60K) • Iran rial ~2.99M/$1',
    line2: 'Saab €450M Ukraine radars • Korea 2.4GW AI hub',
  },
  {
    title: 'SEISMIC & WEATHER (SAT 28 NOV)',
    line1: 'Quakes: Kamchatka M6.7 (13:15) • LA M5.0 (17:30 UTC)',
    line2: 'Flinders Isl. fire 15K+ ha • KL floods • Thai 14-prov alert',
  },
  {
    title: 'GLOBAL SNAPSHOT (SAT 28 NOV)',
    line1: '1,246 drones [CLAIM] • Kunar 10 dead, 110 hurt • Taiwan 22',
    line2: 'Myanmar wedding ~20 dead • ITLOS 18-3 • Palmeiras 1-0',
  },
];

const DATE_GATE_EXCLUSIONS: ReadonlyArray<string> = [
  'EXCLUDED (25-27 NOV): Kuwait 2 Italians (26) • Gaza 10 dead (26)',
  "US storm peak & Macy's delay call (25-26) • EU budget summit (26)",
  'Argentina bank ban (26) • Germany €556B 2027 budget vote (27)',
  'Pacific Archer (26-27) • Kenya Mackenzie cult verdict (27 Nov)',
];

const WORLD_SHAPES: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  // North America
  [[-166, 65], [-140, 70], [-112, 70], [-82, 63], [-64, 58], [-55, 48], [-67, 44], [-75, 35], [-81, 25], [-88, 29], [-97, 26], [-96, 19], [-88, 15], [-82, 9], [-85, 11], [-93, 15], [-105, 20], [-115, 31], [-124, 41], [-125, 49], [-138, 59], [-156, 57], [-164, 60]],
  // Greenland
  [[-46, 60], [-22, 70], [-20, 81], [-52, 82], [-66, 75], [-52, 64]],
  // South America
  [[-79, 9], [-72, 11], [-61, 10], [-50, 1], [-35, -6], [-38, -16], [-48, -26], [-56, -35], [-66, -45], [-70, -54], [-74, -46], [-72, -32], [-71, -18], [-81, -5], [-78, 2]],
  // Europe
  [[-9, 37], [-9, 43], [-2, 43], [-5, 48], [2, 51], [8, 54], [10, 58], [5, 61], [15, 68], [28, 70], [42, 67], [58, 69], [58, 52], [44, 45], [38, 45], [29, 41], [23, 37], [16, 40], [12, 44], [5, 43], [-2, 36]],
  // UK & Ireland
  [[-6, 50], [-2, 50], [1, 52], [-2, 58], [-6, 57], [-8, 53]],
  // Africa
  [[-17, 15], [-15, 28], [-6, 35], [10, 37], [12, 33], [25, 32], [33, 31], [42, 12], [51, 11], [41, -2], [40, -15], [33, -26], [26, -33], [18, -34], [14, -22], [11, -5], [8, 4], [-5, 5], [-14, 10]],
  // Madagascar
  [[44, -25], [47, -25], [50, -13], [47, -14]],
  // Mainland Asia
  [[36, 42], [45, 42], [58, 52], [60, 68], [84, 73], [112, 74], [140, 71], [170, 66], [162, 56], [142, 53], [134, 43], [128, 35], [122, 38], [121, 31], [116, 22], [108, 20], [109, 12], [103, 2], [99, 8], [96, 17], [89, 22], [80, 14], [77, 8], [72, 21], [66, 25], [56, 26], [50, 29], [59, 22], [52, 16], [44, 13], [35, 29], [35, 37]],
  // Japan
  [[130, 31], [136, 34], [141, 36], [144, 43], [140, 42], [136, 36], [131, 33]],
  // Indonesia & Philippines
  [[96, 5], [105, -6], [115, -8], [116, -2], [104, 1]],
  [[120, 18], [126, 12], [124, 6], [120, 12]],
  // Australia
  [[114, -22], [122, -16], [131, -12], [137, -15], [143, -11], [151, -23], [153, -29], [148, -38], [138, -36], [128, -32], [115, -34]],
  // New Zealand
  [[167, -46], [173, -41], [178, -37], [174, -35], [170, -42]],
];

interface EditionStats {
  totalStories: number;
  regionCounts: Map<EditorialRegion, number>;
  beatCounts: Map<BeatCategory, number>;
  badgeCounts: Record<VerificationTier, number>;
  sceneCount: number;
  maxBeatPct: number;
}

function auditEditionStats(): EditionStats {
  const regionCounts = new Map<EditorialRegion, number>(REGIONS_LIST.map((r) => [r.key, 0]));
  const beatCounts = new Map<BeatCategory, number>(BEATS_LIST.map((b) => [b.key, 0]));
  const badgeCounts: Record<VerificationTier, number> = { OFFICIAL: 0, CONFIRMED: 0, REPORTED: 0, CLAIM: 0 };

  const allItems: ReadonlyArray<{ region: EditorialRegion; beat: BeatCategory; badge: VerificationTier }> = [
    ...HERO_STORIES,
    ...ILLUSTRATED_REPORTS,
    ...WIRE_DISPATCHES,
  ];
  for (const item of allItems) {
    regionCounts.set(item.region, (regionCounts.get(item.region) ?? 0) + 1);
    beatCounts.set(item.beat, (beatCounts.get(item.beat) ?? 0) + 1);
    badgeCounts[item.badge]++;
  }
  let topBeat = 0;
  for (const count of beatCounts.values()) {
    if (count > topBeat) topBeat = count;
  }
  return {
    totalStories: allItems.length,
    regionCounts,
    beatCounts,
    badgeCounts,
    sceneCount: HERO_STORIES.length + ILLUSTRATED_REPORTS.length,
    maxBeatPct: (topBeat / allItems.length) * 100,
  };
}

// ============================================================================
// SECTION B — COLOR SYSTEM & EXACT 1024x1024 BROADSHEET BAND GEOMETRY
// ============================================================================

const PAGE_W = 1024;
const PAGE_H = 1024;
const PAD_X = 14;
const INNER_W = PAGE_W - PAD_X * 2; // 996 px

const BANDS = {
  mastheadY: 5,
  mastheadH: 78,
  numbersY: 86,
  numbersH: 63,
  heroY: 152,
  heroH: 166,
  mapY: 321,
  mapH: 80,
  scenesY: 404,
  scenesH: 245,
  wiresY: 652,
  wiresH: 237,
  timelineY: 892,
  timelineH: 44,
  digestY: 939,
  digestH: 42,
  footerY: 984,
  footerH: 34,
} as const;

const THEME = {
  paper: [246, 243, 236] as ColorRGB,
  paperTint: [238, 234, 224] as ColorRGB,
  card: [255, 255, 255] as ColorRGB,
  hairline: [208, 204, 194] as ColorRGB,
  borderMid: [148, 154, 166] as ColorRGB,
  inkStrong: [11, 17, 32] as ColorRGB,
  inkBody: [45, 58, 76] as ColorRGB,
  inkCaption: [90, 102, 118] as ColorRGB,
  navy: [15, 41, 66] as ColorRGB,
  navyDark: [10, 27, 46] as ColorRGB,
  gold: [245, 208, 107] as ColorRGB,
  dateTint: [234, 242, 246] as ColorRGB,
  sea: [228, 239, 247] as ColorRGB,
  continent: [211, 206, 193] as ColorRGB,
  coast: [164, 160, 148] as ColorRGB,
  white: [255, 255, 255] as ColorRGB,
  crimson: [185, 28, 28] as ColorRGB,
  emerald: [21, 128, 61] as ColorRGB,
  royal: [29, 78, 216] as ColorRGB,
} as const;

const TIER_BADGES: Record<VerificationTier, { bg: ColorRGB; fg: ColorRGB; label: string }> = {
  OFFICIAL: { bg: [15, 41, 66], fg: [255, 255, 255], label: 'OFFICIAL' },
  CONFIRMED: { bg: [21, 128, 61], fg: [255, 255, 255], label: 'CONFIRMED' },
  REPORTED: { bg: [29, 78, 216], fg: [255, 255, 255], label: 'REPORTED' },
  CLAIM: { bg: [185, 28, 28], fg: [255, 255, 255], label: 'CLAIM' },
};

// ============================================================================
// SECTION C — RGB FRAMEBUFFER & ANTI-ALIASED 2D GEOMETRY ENGINE
// ============================================================================

interface ScissorRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

class RasterSurface {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
  private clipStack: ScissorRect[];

  constructor(w: number, h: number, fill: ColorRGB) {
    this.width = w;
    this.height = h;
    this.pixels = new Uint8Array(w * h * 3);
    this.clipStack = [{ x0: 0, y0: 0, x1: w, y1: h }];
    for (let i = 0; i < w * h; i++) {
      const k = i * 3;
      this.pixels[k] = fill[0];
      this.pixels[k + 1] = fill[1];
      this.pixels[k + 2] = fill[2];
    }
  }

  private activeClip(): ScissorRect {
    return this.clipStack[this.clipStack.length - 1];
  }

  clipPush(x: number, y: number, w: number, h: number): void {
    const cur = this.activeClip();
    const x0 = Math.max(cur.x0, Math.floor(x));
    const y0 = Math.max(cur.y0, Math.floor(y));
    const x1 = Math.min(cur.x1, Math.ceil(x + w));
    const y1 = Math.min(cur.y1, Math.ceil(y + h));
    this.clipStack.push({ x0, y0, x1: Math.max(x0, x1), y1: Math.max(y0, y1) });
  }

  clipPop(): void {
    if (this.clipStack.length > 1) this.clipStack.pop();
  }

  plotBlend(x: number, y: number, rgb: ColorRGB, alpha: number): void {
    if (alpha <= 0.002) return;
    const cl = this.activeClip();
    if (x < cl.x0 || x >= cl.x1 || y < cl.y0 || y >= cl.y1) return;
    const idx = (y * this.width + x) * 3;
    if (alpha >= 0.998) {
      this.pixels[idx] = rgb[0];
      this.pixels[idx + 1] = rgb[1];
      this.pixels[idx + 2] = rgb[2];
      return;
    }
    const inv = 1 - alpha;
    this.pixels[idx] = Math.round(this.pixels[idx] * inv + rgb[0] * alpha);
    this.pixels[idx + 1] = Math.round(this.pixels[idx + 1] * inv + rgb[1] * alpha);
    this.pixels[idx + 2] = Math.round(this.pixels[idx + 2] * inv + rgb[2] * alpha);
  }

  rectFill(x: number, y: number, w: number, h: number, rgb: ColorRGB, alpha = 1): void {
    if (w <= 0 || h <= 0 || alpha <= 0) return;
    const cl = this.activeClip();
    const x0 = Math.max(cl.x0, Math.floor(x));
    const y0 = Math.max(cl.y0, Math.floor(y));
    const x1 = Math.min(cl.x1, Math.ceil(x + w));
    const y1 = Math.min(cl.y1, Math.ceil(y + h));
    for (let py = y0; py < y1; py++) {
      const cy = Math.max(0, Math.min(py + 1, y + h) - Math.max(py, y));
      if (cy <= 0) continue;
      for (let px = x0; px < x1; px++) {
        const cx = Math.max(0, Math.min(px + 1, x + w) - Math.max(px, x));
        if (cx > 0) this.plotBlend(px, py, rgb, alpha * cx * cy);
      }
    }
  }

  rectOutline(x: number, y: number, w: number, h: number, rgb: ColorRGB, stroke = 1, alpha = 1): void {
    this.rectFill(x, y, w, stroke, rgb, alpha);
    this.rectFill(x, y + h - stroke, w, stroke, rgb, alpha);
    this.rectFill(x, y + stroke, stroke, Math.max(0, h - stroke * 2), rgb, alpha);
    this.rectFill(x + w - stroke, y + stroke, stroke, Math.max(0, h - stroke * 2), rgb, alpha);
  }

  vertGradient(x: number, y: number, w: number, h: number, top: ColorRGB, bottom: ColorRGB, alpha = 1): void {
    if (w <= 0 || h <= 0) return;
    const cl = this.activeClip();
    const x0 = Math.max(cl.x0, Math.floor(x));
    const y0 = Math.max(cl.y0, Math.floor(y));
    const x1 = Math.min(cl.x1, Math.ceil(x + w));
    const y1 = Math.min(cl.y1, Math.ceil(y + h));
    for (let py = y0; py < y1; py++) {
      const t = Math.max(0, Math.min(1, (py + 0.5 - y) / h));
      const rgb: ColorRGB = [
        Math.round(top[0] + (bottom[0] - top[0]) * t),
        Math.round(top[1] + (bottom[1] - top[1]) * t),
        Math.round(top[2] + (bottom[2] - top[2]) * t),
      ];
      const cy = Math.max(0, Math.min(py + 1, y + h) - Math.max(py, y));
      for (let px = x0; px < x1; px++) {
        const cx = Math.max(0, Math.min(px + 1, x + w) - Math.max(px, x));
        this.plotBlend(px, py, rgb, alpha * cx * cy);
      }
    }
  }

  private signedRoundBox(px: number, py: number, cx: number, cy: number, hw: number, hh: number, r: number): number {
    const qx = Math.abs(px - cx) - (hw - r);
    const qy = Math.abs(py - cy) - (hh - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  }

  roundedFill(x: number, y: number, w: number, h: number, rad: number, rgb: ColorRGB, alpha = 1): void {
    const r = Math.min(rad, w * 0.5, h * 0.5);
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const hw = w * 0.5;
    const hh = h * 0.5;
    const cl = this.activeClip();
    const x0 = Math.max(cl.x0, Math.floor(x - 1));
    const y0 = Math.max(cl.y0, Math.floor(y - 1));
    const x1 = Math.min(cl.x1, Math.ceil(x + w + 1));
    const y1 = Math.min(cl.y1, Math.ceil(y + h + 1));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const d = this.signedRoundBox(px + 0.5, py + 0.5, cx, cy, hw, hh, r);
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        if (cov > 0) this.plotBlend(px, py, rgb, alpha * cov);
      }
    }
  }

  roundedStroke(x: number, y: number, w: number, h: number, rad: number, rgb: ColorRGB, stroke = 1, alpha = 1): void {
    const r = Math.min(rad, w * 0.5, h * 0.5);
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const hw = w * 0.5;
    const hh = h * 0.5;
    const half = stroke * 0.5;
    const cl = this.activeClip();
    const x0 = Math.max(cl.x0, Math.floor(x - stroke - 1));
    const y0 = Math.max(cl.y0, Math.floor(y - stroke - 1));
    const x1 = Math.min(cl.x1, Math.ceil(x + w + stroke + 1));
    const y1 = Math.min(cl.y1, Math.ceil(y + h + stroke + 1));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const d = Math.abs(this.signedRoundBox(px + 0.5, py + 0.5, cx, cy, hw, hh, r)) - half;
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        if (cov > 0) this.plotBlend(px, py, rgb, alpha * cov);
      }
    }
  }

  discFill(cx: number, cy: number, r: number, rgb: ColorRGB, alpha = 1): void {
    const cl = this.activeClip();
    const x0 = Math.max(cl.x0, Math.floor(cx - r - 1));
    const y0 = Math.max(cl.y0, Math.floor(cy - r - 1));
    const x1 = Math.min(cl.x1, Math.ceil(cx + r + 1));
    const y1 = Math.min(cl.y1, Math.ceil(cy + r + 1));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const cov = Math.max(0, Math.min(1, 0.5 - (Math.hypot(px + 0.5 - cx, py + 0.5 - cy) - r)));
        if (cov > 0) this.plotBlend(px, py, rgb, alpha * cov);
      }
    }
  }

  ringStroke(cx: number, cy: number, r: number, rgb: ColorRGB, stroke = 1.2, alpha = 1): void {
    const half = stroke * 0.5;
    const cl = this.activeClip();
    const x0 = Math.max(cl.x0, Math.floor(cx - r - stroke - 1));
    const y0 = Math.max(cl.y0, Math.floor(cy - r - stroke - 1));
    const x1 = Math.min(cl.x1, Math.ceil(cx + r + stroke + 1));
    const y1 = Math.min(cl.y1, Math.ceil(cy + r + stroke + 1));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const d = Math.abs(Math.hypot(px + 0.5 - cx, py + 0.5 - cy) - r) - half;
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        if (cov > 0) this.plotBlend(px, py, rgb, alpha * cov);
      }
    }
  }

  ovalFill(cx: number, cy: number, rx: number, ry: number, rgb: ColorRGB, alpha = 1): void {
    if (rx <= 0 || ry <= 0) return;
    const cl = this.activeClip();
    const x0 = Math.max(cl.x0, Math.floor(cx - rx - 1));
    const y0 = Math.max(cl.y0, Math.floor(cy - ry - 1));
    const x1 = Math.min(cl.x1, Math.ceil(cx + rx + 1));
    const y1 = Math.min(cl.y1, Math.ceil(cy + ry + 1));
    const s = Math.min(rx, ry);
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const d = (Math.hypot((px + 0.5 - cx) / rx, (py + 0.5 - cy) / ry) - 1) * s;
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        if (cov > 0) this.plotBlend(px, py, rgb, alpha * cov);
      }
    }
  }

  polygonFill(verts: ReadonlyArray<readonly [number, number]>, rgb: ColorRGB, alpha = 1): void {
    const n = verts.length;
    if (n < 3 || alpha <= 0) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const [vx, vy] = verts[i];
      if (vx < minX) minX = vx;
      if (vx > maxX) maxX = vx;
      if (vy < minY) minY = vy;
      if (vy > maxY) maxY = vy;
    }
    const cl = this.activeClip();
    const x0 = Math.max(cl.x0, Math.floor(minX));
    const y0 = Math.max(cl.y0, Math.floor(minY));
    const x1 = Math.min(cl.x1, Math.ceil(maxX));
    const y1 = Math.min(cl.y1, Math.ceil(maxY));
    if (x0 >= x1 || y0 >= y1) return;

    const ss = 4;
    const hits = new Uint8Array(x1 - x0);
    const spans: number[] = [];

    for (let py = y0; py < y1; py++) {
      hits.fill(0);
      for (let sy = 0; sy < ss; sy++) {
        const yS = py + (sy + 0.5) / ss;
        spans.length = 0;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const [xi, yi] = verts[i];
          const [xj, yj] = verts[j];
          if ((yi > yS) !== (yj > yS)) {
            spans.push(xi + ((yS - yi) * (xj - xi)) / (yj - yi));
          }
        }
        if (spans.length < 2) continue;
        spans.sort((a, b) => a - b);
        for (let k = 0; k + 1 < spans.length; k += 2) {
          const a = spans[k];
          const b = spans[k + 1];
          const sx0 = Math.max(x0, Math.floor(a));
          const sx1 = Math.min(x1, Math.ceil(b));
          for (let px = sx0; px < sx1; px++) {
            for (let sx = 0; sx < ss; sx++) {
              const xS = px + (sx + 0.5) / ss;
              if (xS >= a && xS <= b) hits[px - x0]++;
            }
          }
        }
      }
      for (let px = x0; px < x1; px++) {
        const cnt = hits[px - x0];
        if (cnt > 0) this.plotBlend(px, py, rgb, alpha * (cnt / 16));
      }
    }
  }

  lineStroke(ax: number, ay: number, bx: number, by: number, rgb: ColorRGB, stroke = 1.2, alpha = 1): void {
    const half = stroke * 0.5;
    const pad = Math.ceil(half + 1.5);
    const cl = this.activeClip();
    const x0 = Math.max(cl.x0, Math.floor(Math.min(ax, bx) - pad));
    const y0 = Math.max(cl.y0, Math.floor(Math.min(ay, by) - pad));
    const x1 = Math.min(cl.x1, Math.ceil(Math.max(ax, bx) + pad));
    const y1 = Math.min(cl.y1, Math.ceil(Math.max(ay, by) + pad));
    const dx = bx - ax;
    const dy = by - ay;
    const lsq = dx * dx + dy * dy;
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const cx = px + 0.5;
        const cy = py + 0.5;
        const t = lsq > 1e-6 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / lsq)) : 0;
        const d = Math.hypot(cx - (ax + t * dx), cy - (ay + t * dy)) - half;
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        if (cov > 0) this.plotBlend(px, py, rgb, alpha * cov);
      }
    }
  }

  polylineStroke(pts: ReadonlyArray<readonly [number, number]>, rgb: ColorRGB, stroke = 1.2, alpha = 1, closed = false): void {
    if (pts.length < 2) return;
    const half = stroke * 0.5;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [vx, vy] of pts) {
      if (vx < minX) minX = vx;
      if (vx > maxX) maxX = vx;
      if (vy < minY) minY = vy;
      if (vy > maxY) maxY = vy;
    }
    const pad = Math.ceil(half + 1.5);
    const cl = this.activeClip();
    const x0 = Math.max(cl.x0, Math.floor(minX - pad));
    const y0 = Math.max(cl.y0, Math.floor(minY - pad));
    const x1 = Math.min(cl.x1, Math.ceil(maxX + pad));
    const y1 = Math.min(cl.y1, Math.ceil(maxY + pad));
    const segs = closed ? pts.length : pts.length - 1;
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const cx = px + 0.5;
        const cy = py + 0.5;
        let best = Infinity;
        for (let s = 0; s < segs; s++) {
          const [ax, ay] = pts[s];
          const [bx, by] = pts[(s + 1) % pts.length];
          const dx = bx - ax;
          const dy = by - ay;
          const lsq = dx * dx + dy * dy;
          const t = lsq > 1e-6 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / lsq)) : 0;
          const dist = Math.hypot(cx - (ax + t * dx), cy - (ay + t * dy));
          if (dist < best) best = dist;
        }
        const cov = Math.max(0, Math.min(1, 0.5 - (best - half)));
        if (cov > 0) this.plotBlend(px, py, rgb, alpha * cov);
      }
    }
  }
}

// ============================================================================
// SECTION D — REPAIRED LATIN VECTOR TYPOGRAPHY ENGINE & PROOF-SHEET RENDERER
// ============================================================================

type GlyphStroke = ReadonlyArray<readonly [number, number]>;
interface VectorGlyph {
  adv: number;
  paths: ReadonlyArray<GlyphStroke>;
}

// Screen-space parametric ellipse arc (y increases downward):
//   0 / 2*PI = right, +PI/2 = bottom, PI = left, 1.5*PI / -PI/2 = top.
//   PI -> 2*PI arches UPWARD (h, m, n, r, top loop of &).
//   PI -> 0    bowls DOWNWARD (U, u).
//   0  -> PI   hooks DOWNWARD (J, g, j).
function curveArc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, steps = 8): GlyphStroke {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
}

const PI = Math.PI;
const LATIN_FONT: Record<string, VectorGlyph> = {
  ' ': { adv: 0.34, paths: [] },
  // Uppercase A-Z
  A: { adv: 0.68, paths: [[[0.06, 1], [0.34, 0], [0.62, 1]], [[0.16, 0.68], [0.52, 0.68]]] },
  B: { adv: 0.66, paths: [[[0.09, 0], [0.09, 1]], [[0.09, 0], [0.38, 0], ...curveArc(0.38, 0.24, 0.19, 0.24, -PI / 2, PI / 2, 6), [0.09, 0.48]], [[0.09, 0.48], [0.40, 0.48], ...curveArc(0.40, 0.74, 0.20, 0.26, -PI / 2, PI / 2, 6), [0.09, 1]]] },
  C: { adv: 0.66, paths: [curveArc(0.37, 0.5, 0.28, 0.5, -0.25 * PI, -1.75 * PI, 12)] },
  D: { adv: 0.68, paths: [[[0.09, 0], [0.09, 1], [0.31, 1], ...curveArc(0.31, 0.5, 0.29, 0.5, PI / 2, -PI / 2, 10), [0.09, 0]]] },
  E: { adv: 0.60, paths: [[[0.53, 0], [0.09, 0], [0.09, 1], [0.54, 1]], [[0.09, 0.49], [0.46, 0.49]]] },
  F: { adv: 0.56, paths: [[[0.50, 0], [0.09, 0], [0.09, 1]], [[0.09, 0.49], [0.44, 0.49]]] },
  G: { adv: 0.70, paths: [curveArc(0.38, 0.5, 0.29, 0.5, -0.22 * PI, -1.85 * PI, 12), [[0.64, 0.72], [0.64, 0.52], [0.40, 0.52]]] },
  H: { adv: 0.68, paths: [[[0.10, 0], [0.10, 1]], [[0.58, 0], [0.58, 1]], [[0.10, 0.49], [0.58, 0.49]]] },
  I: { adv: 0.34, paths: [[[0.17, 0], [0.17, 1]], [[0.07, 0], [0.27, 0]], [[0.07, 1], [0.27, 1]]] },
  J: { adv: 0.52, paths: [[[0.42, 0], [0.42, 0.72], ...curveArc(0.24, 0.72, 0.18, 0.28, 0, PI, 8)]] },
  K: { adv: 0.64, paths: [[[0.10, 0], [0.10, 1]], [[0.56, 0], [0.10, 0.54]], [[0.24, 0.40], [0.58, 1]]] },
  L: { adv: 0.54, paths: [[[0.10, 0], [0.10, 1], [0.50, 1]]] },
  M: { adv: 0.80, paths: [[[0.09, 1], [0.09, 0], [0.40, 0.62], [0.71, 0], [0.71, 1]]] },
  N: { adv: 0.70, paths: [[[0.10, 1], [0.10, 0], [0.60, 1], [0.60, 0]]] },
  O: { adv: 0.72, paths: [curveArc(0.36, 0.5, 0.28, 0.5, 0, 2 * PI, 14)] },
  P: { adv: 0.62, paths: [[[0.10, 1], [0.10, 0], [0.36, 0], ...curveArc(0.36, 0.27, 0.20, 0.27, -PI / 2, PI / 2, 8), [0.10, 0.54]]] },
  Q: { adv: 0.72, paths: [curveArc(0.36, 0.5, 0.28, 0.5, 0, 2 * PI, 14), [[0.44, 0.76], [0.66, 1.06]]] },
  R: { adv: 0.66, paths: [[[0.10, 1], [0.10, 0], [0.36, 0], ...curveArc(0.36, 0.27, 0.20, 0.27, -PI / 2, PI / 2, 8), [0.10, 0.54]], [[0.34, 0.54], [0.58, 1]]] },
  S: { adv: 0.62, paths: [[...curveArc(0.31, 0.25, 0.22, 0.25, -0.15 * PI, -1.5 * PI, 8), ...curveArc(0.31, 0.75, 0.23, 0.25, -0.5 * PI, 0.85 * PI, 8)]] },
  T: { adv: 0.60, paths: [[[0.05, 0], [0.55, 0]], [[0.30, 0], [0.30, 1]]] },
  U: { adv: 0.68, paths: [[[0.10, 0], [0.10, 0.68], ...curveArc(0.34, 0.68, 0.24, 0.32, PI, 0, 8), [0.58, 0]]] },
  V: { adv: 0.66, paths: [[[0.06, 0], [0.33, 1], [0.60, 0]]] },
  W: { adv: 0.86, paths: [[[0.06, 0], [0.22, 1], [0.43, 0.32], [0.64, 1], [0.80, 0]]] },
  X: { adv: 0.64, paths: [[[0.08, 0], [0.56, 1]], [[0.56, 0], [0.08, 1]]] },
  Y: { adv: 0.64, paths: [[[0.07, 0], [0.32, 0.50], [0.57, 0]], [[0.32, 0.50], [0.32, 1]]] },
  Z: { adv: 0.60, paths: [[[0.07, 0], [0.53, 0], [0.07, 1], [0.53, 1]]] },
  // Lowercase a-z (ALL arches audited: h, m, n, r sweep UPWARD via PI -> 2*PI / 1.8*PI)
  a: { adv: 0.56, paths: [[...curveArc(0.27, 0.50, 0.19, 0.14, -0.85 * PI, 0, 6), [0.46, 0.62], [0.46, 1]], curveArc(0.27, 0.79, 0.19, 0.21, 0, 2 * PI, 11)] },
  b: { adv: 0.58, paths: [[[0.10, 0], [0.10, 1]], curveArc(0.30, 0.68, 0.20, 0.32, -PI, PI, 12)] },
  c: { adv: 0.52, paths: [curveArc(0.29, 0.68, 0.21, 0.32, -0.22 * PI, -1.78 * PI, 10)] },
  d: { adv: 0.58, paths: [[[0.48, 0], [0.48, 1]], curveArc(0.28, 0.68, 0.20, 0.32, 0, 2 * PI, 12)] },
  e: { adv: 0.55, paths: [[[0.08, 0.68], [0.48, 0.68], ...curveArc(0.28, 0.68, 0.20, 0.32, 0, -1.78 * PI, 12)]] },
  f: { adv: 0.38, paths: [[...curveArc(0.28, 0.18, 0.12, 0.18, -0.25 * PI, -PI, 6), [0.16, 1]], [[0.06, 0.38], [0.34, 0.38]]] },
  g: { adv: 0.58, paths: [curveArc(0.28, 0.66, 0.20, 0.30, 0, 2 * PI, 12), [[0.48, 0.36], [0.48, 1.04], ...curveArc(0.28, 1.04, 0.20, 0.18, 0, 0.85 * PI, 6)]] },
  h: { adv: 0.56, paths: [[[0.10, 0], [0.10, 1]], [[0.10, 0.56], ...curveArc(0.28, 0.56, 0.18, 0.20, PI, 2 * PI, 7), [0.46, 1]]] },
  i: { adv: 0.26, paths: [[[0.13, 0.36], [0.13, 1]], [[0.13, 0.11], [0.13, 0.16]]] },
  j: { adv: 0.30, paths: [[[0.18, 0.36], [0.18, 1.06], ...curveArc(0.08, 1.06, 0.10, 0.16, 0, 0.85 * PI, 6)], [[0.18, 0.11], [0.18, 0.16]]] },
  k: { adv: 0.52, paths: [[[0.10, 0], [0.10, 1]], [[0.46, 0.36], [0.10, 0.72]], [[0.22, 0.62], [0.47, 1]]] },
  l: { adv: 0.26, paths: [[[0.13, 0], [0.13, 0.94], [0.20, 1]]] },
  m: { adv: 0.82, paths: [[[0.09, 0.36], [0.09, 1]], [[0.09, 0.55], ...curveArc(0.25, 0.55, 0.16, 0.19, PI, 2 * PI, 6), [0.41, 1]], [[0.41, 0.55], ...curveArc(0.57, 0.55, 0.16, 0.19, PI, 2 * PI, 6), [0.73, 1]]] },
  n: { adv: 0.56, paths: [[[0.10, 0.36], [0.10, 1]], [[0.10, 0.56], ...curveArc(0.28, 0.56, 0.18, 0.20, PI, 2 * PI, 7), [0.46, 1]]] },
  o: { adv: 0.58, paths: [curveArc(0.29, 0.68, 0.21, 0.32, 0, 2 * PI, 12)] },
  p: { adv: 0.58, paths: [[[0.10, 0.36], [0.10, 1.20]], curveArc(0.30, 0.68, 0.20, 0.32, -PI, PI, 12)] },
  q: { adv: 0.58, paths: [[[0.48, 0.36], [0.48, 1.20]], curveArc(0.28, 0.68, 0.20, 0.32, 0, 2 * PI, 12)] },
  r: { adv: 0.40, paths: [[[0.10, 0.36], [0.10, 1]], [[0.10, 0.56], ...curveArc(0.25, 0.56, 0.15, 0.20, PI, 1.8 * PI, 6)]] },
  s: { adv: 0.50, paths: [[...curveArc(0.25, 0.52, 0.17, 0.16, -0.15 * PI, -1.5 * PI, 7), ...curveArc(0.25, 0.84, 0.18, 0.16, -0.5 * PI, 0.85 * PI, 7)]] },
  t: { adv: 0.38, paths: [[[0.18, 0.12], [0.18, 0.88], [0.24, 1], [0.33, 1]], [[0.06, 0.36], [0.32, 0.36]]] },
  u: { adv: 0.56, paths: [[[0.10, 0.36], [0.10, 0.80], ...curveArc(0.28, 0.80, 0.18, 0.20, PI, 0, 7), [0.46, 0.80]], [[0.46, 0.36], [0.46, 1]]] },
  v: { adv: 0.52, paths: [[[0.06, 0.36], [0.26, 1], [0.46, 0.36]]] },
  w: { adv: 0.76, paths: [[[0.06, 0.36], [0.20, 1], [0.38, 0.50], [0.56, 1], [0.70, 0.36]]] },
  x: { adv: 0.52, paths: [[[0.08, 0.36], [0.44, 1]], [[0.44, 0.36], [0.08, 1]]] },
  y: { adv: 0.54, paths: [[[0.06, 0.36], [0.27, 0.98]], [[0.48, 0.36], [0.20, 1.18], [0.08, 1.20]]] },
  z: { adv: 0.50, paths: [[[0.08, 0.36], [0.42, 0.36], [0.08, 1], [0.42, 1]]] },
  // Digits 0-9
  '0': { adv: 0.62, paths: [curveArc(0.31, 0.5, 0.23, 0.5, 0, 2 * PI, 14)] },
  '1': { adv: 0.50, paths: [[[0.13, 0.19], [0.28, 0], [0.28, 1]], [[0.11, 1], [0.44, 1]]] },
  '2': { adv: 0.60, paths: [[...curveArc(0.30, 0.25, 0.22, 0.25, -0.92 * PI, 0.22 * PI, 8), [0.08, 1], [0.53, 1]]] },
  '3': { adv: 0.60, paths: [curveArc(0.29, 0.25, 0.21, 0.25, -0.88 * PI, 0.5 * PI, 8), curveArc(0.29, 0.75, 0.22, 0.25, -0.5 * PI, 0.88 * PI, 8)] },
  '4': { adv: 0.62, paths: [[[0.43, 1], [0.43, 0], [0.06, 0.68], [0.55, 0.68]]] },
  '5': { adv: 0.60, paths: [[[0.50, 0], [0.13, 0], [0.11, 0.44], [0.30, 0.40], ...curveArc(0.30, 0.70, 0.22, 0.30, -0.5 * PI, 0.92 * PI, 9)]] },
  '6': { adv: 0.62, paths: [[...curveArc(0.32, 0.50, 0.23, 0.50, -0.25 * PI, -1.05 * PI, 7), [0.09, 0.68]], curveArc(0.31, 0.70, 0.22, 0.30, 0, 2 * PI, 12)] },
  '7': { adv: 0.58, paths: [[[0.07, 0], [0.52, 0], [0.22, 1]]] },
  '8': { adv: 0.62, paths: [curveArc(0.31, 0.24, 0.20, 0.24, 0, 2 * PI, 12), curveArc(0.31, 0.74, 0.23, 0.26, 0, 2 * PI, 12)] },
  '9': { adv: 0.62, paths: [curveArc(0.31, 0.30, 0.22, 0.30, 0, 2 * PI, 12), [[0.53, 0.32], ...curveArc(0.30, 0.50, 0.23, 0.50, 0, 0.75 * PI, 7)]] },
  // Currency & Editorial Symbols (repaired '&' top loop arches UPWARD via 0.85*PI -> 2.20*PI)
  '$': {
    adv: 0.66,
    paths: [
      [[0.33, -0.06], [0.33, 1.06]],
      [...curveArc(0.33, 0.26, 0.23, 0.23, -0.15 * PI, -1.5 * PI, 8), ...curveArc(0.33, 0.73, 0.24, 0.24, -0.5 * PI, 0.85 * PI, 8)],
    ],
  },
  '€': { adv: 0.66, paths: [curveArc(0.39, 0.5, 0.25, 0.48, -0.25 * PI, -1.75 * PI, 10), [[0.06, 0.38], [0.46, 0.38]], [[0.06, 0.62], [0.44, 0.62]]] },
  '£': { adv: 0.64, paths: [[...curveArc(0.37, 0.22, 0.18, 0.22, -0.2 * PI, -PI, 6), [0.19, 1], [0.55, 1]], [[0.08, 0.52], [0.46, 0.52]]] },
  '%': { adv: 0.76, paths: [[[0.14, 0.96], [0.62, 0.04]], curveArc(0.20, 0.22, 0.12, 0.16, 0, 2 * PI, 8), curveArc(0.56, 0.78, 0.12, 0.16, 0, 2 * PI, 8)] },
  '&': {
    adv: 0.70,
    paths: [[
      [0.60, 0.98],
      ...curveArc(0.29, 0.20, 0.14, 0.18, 0.85 * PI, 2.20 * PI, 8),
      [0.12, 0.74],
      ...curveArc(0.29, 0.78, 0.18, 0.22, PI, 0.08 * PI, 8),
      [0.58, 0.56],
    ]],
  },
  '.': { adv: 0.24, paths: [[[0.12, 0.94], [0.12, 0.99]]] },
  ',': { adv: 0.26, paths: [[[0.14, 0.92], [0.10, 1.14]]] },
  ':': { adv: 0.26, paths: [[[0.13, 0.36], [0.13, 0.42]], [[0.13, 0.92], [0.13, 0.98]]] },
  ';': { adv: 0.28, paths: [[[0.14, 0.36], [0.14, 0.42]], [[0.14, 0.92], [0.10, 1.14]]] },
  '!': { adv: 0.28, paths: [[[0.14, 0], [0.14, 0.70]], [[0.14, 0.93], [0.14, 0.99]]] },
  '?': { adv: 0.54, paths: [[...curveArc(0.27, 0.22, 0.18, 0.22, -0.95 * PI, 0.25 * PI, 8), [0.27, 0.56], [0.27, 0.72]], [[0.27, 0.93], [0.27, 0.99]]] },
  '\'': { adv: 0.22, paths: [[[0.11, 0], [0.09, 0.24]]] },
  '"': { adv: 0.36, paths: [[[0.11, 0], [0.11, 0.24]], [[0.25, 0], [0.25, 0.24]]] },
  '-': { adv: 0.38, paths: [[[0.07, 0.54], [0.31, 0.54]]] },
  '—': { adv: 0.74, paths: [[[0.06, 0.52], [0.68, 0.52]]] },
  '–': { adv: 0.52, paths: [[[0.06, 0.52], [0.46, 0.52]]] },
  '•': { adv: 0.42, paths: [curveArc(0.21, 0.52, 0.08, 0.08, 0, 2 * PI, 6)] },
  '+': { adv: 0.54, paths: [[[0.08, 0.52], [0.46, 0.52]], [[0.27, 0.24], [0.27, 0.80]]] },
  '=': { adv: 0.54, paths: [[[0.08, 0.38], [0.46, 0.38]], [[0.08, 0.66], [0.46, 0.66]]] },
  '/': { adv: 0.44, paths: [[[0.08, 1.02], [0.36, -0.02]]] },
  '(': { adv: 0.34, paths: [curveArc(0.32, 0.5, 0.20, 0.56, 0.65 * PI, 1.35 * PI, 8)] },
  ')': { adv: 0.34, paths: [curveArc(0.02, 0.5, 0.20, 0.56, -0.35 * PI, 0.35 * PI, 8)] },
  '[': { adv: 0.34, paths: [[[0.26, -0.02], [0.10, -0.02], [0.10, 1.04], [0.26, 1.04]]] },
  ']': { adv: 0.34, paths: [[[0.08, -0.02], [0.24, -0.02], [0.24, 1.04], [0.08, 1.04]]] },
  '<': { adv: 0.54, paths: [[[0.44, 0.22], [0.10, 0.52], [0.44, 0.82]]] },
  '>': { adv: 0.54, paths: [[[0.10, 0.22], [0.44, 0.52], [0.10, 0.82]]] },
  '~': { adv: 0.56, paths: [[[0.06, 0.56], [0.18, 0.42], [0.38, 0.62], [0.50, 0.48]]] },
  '*': { adv: 0.46, paths: [[[0.23, 0.06], [0.23, 0.42]], [[0.09, 0.14], [0.37, 0.34]], [[0.37, 0.14], [0.09, 0.34]]] },
  '°': { adv: 0.34, paths: [curveArc(0.17, 0.16, 0.10, 0.12, 0, 2 * PI, 8)] },
  '_': { adv: 0.52, paths: [[[0.04, 1.02], [0.48, 1.02]]] },
};

const TEXT_AUDIT = {
  clippedBoxes: 0,
  unsupportedChars: 0,
  clipLog: [] as string[],
};

function lookupGlyph(ch: string): VectorGlyph {
  const g = LATIN_FONT[ch];
  if (g) return g;
  TEXT_AUDIT.unsupportedChars++;
  return LATIN_FONT['?'];
}

function textWidth(text: string, size: number, scaleX = 1, tracking = 0.04): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const g = lookupGlyph(text[i]);
    w += g.adv * size * scaleX;
    if (i + 1 < text.length) w += tracking * size * scaleX;
  }
  return w;
}

function renderGlyphRun(
  surf: RasterSurface,
  text: string,
  x: number,
  y: number,
  size: number,
  rgb: ColorRGB,
  weight = 1.0,
  scaleX = 1.0,
  tracking = 0.04,
  align: 'left' | 'center' | 'right' = 'left',
  alpha = 1,
): number {
  const totalW = textWidth(text, size, scaleX, tracking);
  let cursorX = x;
  if (align === 'center') cursorX = x - totalW * 0.5;
  else if (align === 'right') cursorX = x - totalW;
  const baseStroke = Math.max(0.95, size * 0.106 * weight);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const g = lookupGlyph(ch);
    const strokeW = ch === '$' && size >= 15 ? baseStroke * 1.08 : baseStroke;
    for (const segs of g.paths) {
      if (segs.length === 2) {
        surf.lineStroke(
          cursorX + segs[0][0] * size * scaleX,
          y + segs[0][1] * size,
          cursorX + segs[1][0] * size * scaleX,
          y + segs[1][1] * size,
          rgb,
          strokeW,
          alpha,
        );
      } else {
        const mapped = segs.map(([px, py]) => [cursorX + px * size * scaleX, y + py * size] as const);
        surf.polylineStroke(mapped, rgb, strokeW, alpha);
      }
    }
    cursorX += (g.adv + tracking) * size * scaleX;
  }
  return totalW;
}

interface BoxFitConfig {
  maxSize: number;
  minSize: number;
  maxLines?: number;
  lineHeight?: number;
  color: ColorRGB;
  weight?: number;
  scaleX?: number;
  minScaleX?: number;
  tracking?: number;
  align?: 'left' | 'center' | 'right';
  vAlign?: 'top' | 'middle';
  alpha?: number;
  tag?: string;
}

function splitWrappedLines(text: string, size: number, maxW: number, scaleX: number, tracking: number): string[] {
  const words = text.trim().split(/\s+/);
  if (words.length === 0) return [];
  const out: string[] = [];
  let line = words[0];
  for (let i = 1; i < words.length; i++) {
    const trial = `${line} ${words[i]}`;
    if (textWidth(trial, size, scaleX, tracking) <= maxW + 0.3) {
      line = trial;
    } else {
      out.push(line);
      line = words[i];
    }
  }
  out.push(line);
  return out;
}

function fitTextInRect(
  surf: RasterSurface,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  cfg: BoxFitConfig,
): { size: number; lines: number; ok: boolean } {
  const maxLines = cfg.maxLines ?? 1;
  const lh = cfg.lineHeight ?? 1.22;
  const weight = cfg.weight ?? 1.0;
  const baseScaleX = cfg.scaleX ?? 1.0;
  const minScaleX = cfg.minScaleX ?? Math.min(baseScaleX, 0.86);
  const tracking = cfg.tracking ?? 0.04;
  const align = cfg.align ?? 'left';
  const vAlign = cfg.vAlign ?? 'top';
  const alpha = cfg.alpha ?? 1;

  let bestSize = cfg.minSize;
  let bestScaleX = minScaleX;
  let bestLines: string[] = [text];
  let matched = false;

  for (let s = cfg.maxSize; s >= cfg.minSize - 0.01; s -= 0.3) {
    const sz = Math.max(cfg.minSize, s);
    for (let sx = baseScaleX; sx >= minScaleX - 0.005; sx -= 0.03) {
      const scx = Math.max(minScaleX, sx);
      const lines = maxLines === 1 ? [text] : splitWrappedLines(text, sz, w, scx, tracking);
      if (lines.length > maxLines) continue;
      let widest = 0;
      for (const ln of lines) {
        const lw = textWidth(ln, sz, scx, tracking);
        if (lw > widest) widest = lw;
      }
      const totalH = sz + (lines.length - 1) * sz * lh;
      if (widest <= w + 0.4 && totalH <= h + 0.6) {
        bestSize = sz;
        bestScaleX = scx;
        bestLines = lines;
        matched = true;
        break;
      }
    }
    if (matched) break;
  }

  if (!matched) {
    TEXT_AUDIT.clippedBoxes++;
    TEXT_AUDIT.clipLog.push(`[CLIP ${cfg.tag ?? 'box'}] "${text}" box=${w.toFixed(1)}x${h.toFixed(1)} minSz=${cfg.minSize}`);
    bestLines = maxLines === 1 ? [text] : splitWrappedLines(text, cfg.minSize, w, minScaleX, tracking).slice(0, maxLines);
  }

  const blockH = bestSize + (bestLines.length - 1) * bestSize * lh;
  const startY = vAlign === 'middle' ? y + (h - blockH) * 0.5 : y;
  const anchorX = align === 'center' ? x + w * 0.5 : align === 'right' ? x + w : x;

  for (let i = 0; i < bestLines.length; i++) {
    renderGlyphRun(
      surf,
      bestLines[i],
      anchorX,
      startY + i * bestSize * lh,
      bestSize,
      cfg.color,
      weight,
      bestScaleX,
      tracking,
      align,
      alpha,
    );
  }
  return { size: bestSize, lines: bestLines.length, ok: matched };
}

function drawSingleLineFit(
  surf: RasterSurface,
  text: string,
  x: number,
  y: number,
  maxW: number,
  opts: {
    size: number;
    minSize?: number;
    color: ColorRGB;
    weight?: number;
    scaleX?: number;
    minScaleX?: number;
    tracking?: number;
    align?: 'left' | 'center' | 'right';
    alpha?: number;
    tag?: string;
  },
): void {
  fitTextInRect(surf, text, x, y, maxW, opts.size * 1.35, {
    maxSize: opts.size,
    minSize: opts.minSize ?? Math.max(6.4, opts.size - 1.5),
    maxLines: 1,
    color: opts.color,
    weight: opts.weight,
    scaleX: opts.scaleX,
    minScaleX: opts.minScaleX ?? 0.85,
    tracking: opts.tracking,
    align: opts.align,
    alpha: opts.alpha,
    tag: opts.tag,
  });
}

function renderAlphabetProofSheet(): Buffer {
  const pw = 1024;
  const ph = 520;
  const surf = new RasterSurface(pw, ph, THEME.card);
  surf.rectFill(0, 0, pw, 42, THEME.navy);
  renderGlyphRun(surf, 'LATIN GLYPH AUDIT STRIP — REV2 (ZERO CYRILLIC ARCH INVERSIONS)', 24, 12, 17, THEME.white, 1.7);

  // Large specimens (28 px)
  renderGlyphRun(surf, 'UPPERCASE (28px):', 24, 58, 12, THEME.navy, 1.5);
  renderGlyphRun(surf, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 24, 78, 28, THEME.inkStrong, 1.5, 1.0, 0.07);

  renderGlyphRun(surf, 'LOWERCASE (28px) — AUDITED ARCHES h m n r & u f g j:', 24, 128, 12, THEME.navy, 1.5);
  renderGlyphRun(surf, 'abcdefghijklmnopqrstuvwxyz', 24, 148, 28, THEME.inkStrong, 1.5, 1.0, 0.08);

  renderGlyphRun(surf, 'DIGITS & SYMBOLS (26px):', 24, 200, 12, THEME.navy, 1.5);
  renderGlyphRun(surf, '0123456789  $ € £ % & ( ) [ ] ! ? : ; , . - — • / + = ~ *', 24, 220, 26, THEME.inkStrong, 1.5, 1.0, 0.06);

  // Critical words highlighting h/m/n/r/& at large & body sizes
  surf.rectFill(24, 268, pw - 48, 1.5, THEME.borderMid);
  renderGlyphRun(surf, 'CRITICAL ARCH TEST WORDS (22px):', 24, 280, 12, THEME.crimson, 1.6);
  renderGlyphRun(surf, 'humanitarian  morning  northern  number  Myanmar  harmonium  running', 24, 302, 21, THEME.inkStrong, 1.5, 1.0, 0.05);
  renderGlyphRun(surf, 'Sanaa & Mokha  •  Crete & Gavdos  •  1,246 drones near Moscow  •  $59.5K & €450M', 24, 340, 19, THEME.inkBody, 1.35, 1.0, 0.045);

  // Small broadsheet sizes (14 px, 11 px, 9 px)
  surf.rectFill(24, 378, pw - 48, 1.5, THEME.borderMid);
  renderGlyphRun(surf, 'BROADSHEET SIZES (14px / 11px / 9px):', 24, 390, 12, THEME.navy, 1.5);
  renderGlyphRun(surf, '14px: The quick brown fox jumps over 1,246 humming drones & marching men in Myanmar.', 24, 412, 14, THEME.inkStrong, 1.5, 1.0, 0.045);
  renderGlyphRun(surf, '11px: Saudi says it downed Houthi Riyadh missile; Sat outrage; 17 MSF staff dead in total as of Sat.', 24, 440, 11, THEME.inkStrong, 1.45, 1.0, 0.04);
  renderGlyphRun(surf, ' 9px: abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789 $59.5K €450M Iraq & Kazakhstan', 24, 468, 9, THEME.inkBody, 1.2, 1.0, 0.04);

  surf.rectOutline(4, 4, pw - 8, ph - 8, THEME.navy, 2);
  return encodeLosslessPng24(surf.pixels, pw, ph);
}

// ============================================================================
// SECTION E — STATUS PILLS, BEAT ICONS & ALL 17 VECTOR SCENES (3 HERO + 14 SMALL)
// ============================================================================

function paintTierPill(
  surf: RasterSurface,
  tier: VerificationTier,
  rightX: number,
  y: number,
  h = 9.8,
  fontSize = 6.4,
): number {
  const st = TIER_BADGES[tier];
  const tw = textWidth(st.label, fontSize, 0.94, 0.04);
  const pillW = Math.ceil(tw + 7.5);
  const px = rightX - pillW;
  surf.roundedFill(px, y, pillW, h, 2.2, st.bg);
  renderGlyphRun(surf, st.label, px + pillW * 0.5, y + (h - fontSize) * 0.5 - 0.1, fontSize, st.fg, 1.35, 0.94, 0.04, 'center');
  return pillW;
}

function paintBeatGlyph(surf: RasterSurface, beat: BeatCategory, x: number, y: number, sz: number, col: ColorRGB): void {
  const cx = x + sz * 0.5;
  const cy = y + sz * 0.5;
  switch (beat) {
    case 'Politics':
      surf.rectFill(x + 1, y + sz - 2, sz - 2, 1.4, col);
      surf.rectFill(x + 2, y + 4.2, 1.2, sz - 6.2, col);
      surf.rectFill(cx - 0.6, y + 4.2, 1.2, sz - 6.2, col);
      surf.rectFill(x + sz - 3.2, y + 4.2, 1.2, sz - 6.2, col);
      surf.polygonFill([[x + 1, y + 4.2], [cx, y + 1], [x + sz - 1, y + 4.2]], col);
      break;
    case 'Conflict':
      surf.ringStroke(cx, cy, sz * 0.34, col, 1.1);
      surf.lineStroke(cx, y + 0.6, cx, y + sz - 0.6, col, 1.0);
      surf.lineStroke(x + 0.6, cy, x + sz - 0.6, cy, col, 1.0);
      break;
    case 'Diplomacy':
      surf.ringStroke(cx, cy, sz * 0.4, col, 1.0);
      surf.lineStroke(x + 1.1, cy, x + sz - 1.1, cy, col, 0.9);
      surf.lineStroke(cx, y + 1.1, cx, y + sz - 1.1, col, 0.9);
      break;
    case 'Economy':
      surf.rectFill(x + 1.1, y + sz - 3.8, 1.7, 2.8, col);
      surf.rectFill(x + 3.9, y + sz - 6.2, 1.7, 5.2, col);
      surf.rectFill(x + 6.7, y + sz - 7.8, 1.7, 6.8, col);
      break;
    case 'Trade':
      surf.lineStroke(x + 1.1, y + 3.0, x + sz - 1.4, y + 3.0, col, 1.1);
      surf.lineStroke(x + sz - 3.0, y + 1.5, x + sz - 1.3, y + 3.0, col, 1.0);
      surf.lineStroke(x + 1.4, y + sz - 3.0, x + sz - 1.1, y + sz - 3.0, col, 1.1);
      surf.lineStroke(x + 3.0, y + sz - 1.5, x + 1.3, y + sz - 3.0, col, 1.0);
      break;
    case 'Tech':
      surf.rectOutline(x + 2.3, y + 2.3, sz - 4.6, sz - 4.6, col, 1.0);
      surf.rectFill(cx - 1.1, cy - 1.1, 2.2, 2.2, col);
      surf.lineStroke(cx, y + 0.5, cx, y + 2.2, col, 1.0);
      surf.lineStroke(cx, y + sz - 2.2, cx, y + sz - 0.5, col, 1.0);
      surf.lineStroke(x + 0.5, cy, x + 2.2, cy, col, 1.0);
      surf.lineStroke(x + sz - 2.2, cy, x + sz - 0.5, cy, col, 1.0);
      break;
    case 'Disaster':
      surf.polygonFill([[cx, y + 1], [x + sz - 0.8, y + sz - 1.1], [x + 0.8, y + sz - 1.1]], col);
      surf.rectFill(cx - 0.55, y + 3.3, 1.1, 2.6, THEME.white);
      surf.rectFill(cx - 0.55, y + 6.6, 1.1, 1.0, THEME.white);
      break;
    case 'Climate':
      surf.polygonFill([[cx, y + 1], [x + sz - 1.4, cy + 1], [cx, y + sz - 1], [x + 1.4, cy + 1]], col);
      break;
    case 'Health':
      surf.rectFill(cx - 1.1, y + 1.1, 2.2, sz - 2.2, col);
      surf.rectFill(x + 1.1, cy - 1.1, sz - 2.2, 2.2, col);
      break;
    case 'Culture':
      surf.polygonFill([
        [cx, y + 0.8],
        [cx + 1.4, cy - 1.1],
        [x + sz - 0.8, cy],
        [cx + 1.4, cy + 1.1],
        [cx, y + sz - 0.8],
        [cx - 1.4, cy + 1.1],
        [x + 0.8, cy],
        [cx - 1.4, cy - 1.1],
      ], col);
      break;
  }
}

// --- THREE BIG HERO ILLUSTRATIONS (316 x 88 px) ---

function paintHeroUkraineDrones(surf: RasterSurface, x: number, y: number, w: number, h: number): void {
  surf.clipPush(x, y, w, h);
  // Deep night air-defense sky over Eastern Europe
  surf.vertGradient(x, y, w, h, [9, 17, 36], [24, 42, 74]);

  // Sweeping cyan radar grid
  const rcx = x + 98;
  const rcy = y + 54;
  surf.ringStroke(rcx, rcy, 52, [56, 189, 248], 0.9, 0.25);
  surf.ringStroke(rcx, rcy, 34, [56, 189, 248], 1.0, 0.35);
  surf.ringStroke(rcx, rcy, 18, [56, 189, 248], 1.0, 0.45);
  surf.lineStroke(rcx - 56, rcy, rcx + 56, rcy, [56, 189, 248], 0.7, 0.22);
  surf.lineStroke(rcx, rcy - 48, rcx, rcy + 26, [56, 189, 248], 0.7, 0.22);

  // City skyline silhouette along bottom horizon
  const skyCol: ColorRGB = [12, 20, 34];
  surf.rectFill(x, y + h - 14, w, 14, skyCol);
  const blocks: ReadonlyArray<readonly [number, number, number]> = [
    [6, 62, 18], [26, 54, 16], [46, 66, 20], [70, 50, 14], [88, 60, 22],
    [114, 48, 16], [134, 58, 20], [158, 52, 18], [180, 64, 18],
  ];
  for (const [bx, topY, bw] of blocks) {
    surf.rectFill(x + bx, y + topY, bw, h - topY - 12, skyCol);
    surf.rectFill(x + bx + 3, y + topY + 4, 2.5, 2.5, [254, 240, 138], 0.5);
    surf.rectFill(x + bx + bw - 6, y + topY + 9, 2.5, 2.5, [254, 240, 138], 0.4);
  }

  // Anti-air tracer beams rising from ground
  surf.lineStroke(x + 42, y + h - 14, x + 76, y + 34, [253, 224, 71], 1.3, 0.75);
  surf.lineStroke(x + 148, y + h - 14, x + 122, y + 26, [56, 189, 248], 1.4, 0.8);
  surf.lineStroke(x + 94, y + h - 14, x + 162, y + 40, [253, 224, 71], 1.1, 0.65);

  // Incoming delta-wing drone silhouettes
  const drones: ReadonlyArray<readonly [number, number, number]> = [
    [x + 26, y + 22, 1.0],
    [x + 62, y + 16, 0.9],
    [x + 154, y + 18, 1.0],
    [x + 178, y + 36, 0.85],
    [x + 36, y + 42, 0.85],
  ];
  for (const [dx, dy, sc] of drones) {
    surf.polygonFill([
      [dx + 10 * sc, dy],
      [dx - 7 * sc, dy - 6 * sc],
      [dx - 3 * sc, dy],
      [dx - 7 * sc, dy + 6 * sc],
    ], [248, 113, 113]);
  }

  // Two bright mid-air intercept starbursts
  const bursts: ReadonlyArray<readonly [number, number, number]> = [
    [x + 122, y + 26, 14],
    [x + 76, y + 34, 10],
  ];
  for (const [bx, by, rad] of bursts) {
    surf.discFill(bx, by, rad + 4, [239, 68, 68], 0.35);
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < 12; i++) {
      const a = (i * PI) / 6;
      const r = i % 2 === 0 ? rad : rad * 0.45;
      pts.push([bx + Math.cos(a) * r, by + Math.sin(a) * r]);
    }
    surf.polygonFill(pts, [249, 115, 22]);
    surf.discFill(bx, by, rad * 0.42, [254, 249, 195]);
  }

  // Right-side bold crimson callout plaque
  const px = x + 198;
  const py = y + 8;
  const pw = 110;
  const ph = 72;
  surf.roundedFill(px, py, pw, ph, 5, [127, 29, 29], 0.95);
  surf.roundedStroke(px, py, pw, ph, 5, [252, 165, 165], 1.4);
  drawSingleLineFit(surf, '1,246', px + 4, py + 9, pw - 8, { size: 22, minSize: 18, color: THEME.white, weight: 2.1, align: 'center', tag: 'h1-num' });
  drawSingleLineFit(surf, 'DRONES CLAIM', px + 4, py + 38, pw - 8, { size: 9.8, minSize: 8.4, color: [254, 240, 138], weight: 1.65, align: 'center', tag: 'h1-lbl' });
  drawSingleLineFit(surf, 'MOSCOW [CLAIM]', px + 4, py + 54, pw - 8, { size: 8.2, minSize: 7.2, color: [254, 226, 226], weight: 1.3, align: 'center', tag: 'h1-sub' });
  surf.clipPop();
}

function paintHeroKunarBlast(surf: RasterSurface, x: number, y: number, w: number, h: number): void {
  surf.clipPush(x, y, w, h);
  surf.vertGradient(x, y, w, h, [58, 34, 34], [148, 86, 62]);
  // Kunar mountain ridge
  surf.polygonFill([
    [x, y + 62], [x + 30, y + 34], [x + 68, y + 48], [x + 108, y + 24],
    [x + 150, y + 44], [x + 195, y + 28], [x + 230, y + 50], [x + w, y + 38],
    [x + w, y + h], [x, y + h],
  ], [72, 46, 38]);
  surf.rectFill(x, y + h - 16, w, 16, [56, 38, 30]);

  // Schoolhouse left-center
  surf.rectFill(x + 16, y + 42, 60, 30, [214, 198, 174]);
  surf.polygonFill([[x + 12, y + 42], [x + 46, y + 28], [x + 80, y + 42]], [120, 62, 44]);
  for (let wx = 22; wx <= 62; wx += 14) {
    surf.rectFill(x + wx, y + 50, 8, 9, [44, 34, 30]);
  }

  // Depot blast shockwave & smoke column
  const ex = x + 104;
  const ey = y + 50;
  surf.ringStroke(ex, ey, 28, [254, 215, 170], 1.4, 0.55);
  surf.ringStroke(ex, ey, 19, [251, 146, 60], 1.8, 0.75);
  surf.discFill(ex + 4, ey - 22, 15, [55, 50, 52], 0.82);
  surf.discFill(ex - 9, ey - 15, 12, [75, 68, 70], 0.78);
  surf.discFill(ex + 15, ey - 13, 11, [65, 60, 62], 0.78);

  const burst: Array<[number, number]> = [];
  for (let i = 0; i < 16; i++) {
    const a = (i * PI) / 8;
    const r = i % 2 === 0 ? 18 : 8.5;
    burst.push([ex + Math.cos(a) * r, ey + Math.sin(a) * r]);
  }
  surf.polygonFill(burst, [234, 88, 12]);
  surf.discFill(ex, ey, 7.5, [254, 240, 138]);

  // Emergency ambulance
  surf.roundedFill(x + 140, y + 58, 44, 17, 2, THEME.white);
  surf.rectFill(x + 172, y + 61, 10, 6.5, [147, 197, 253]);
  surf.rectFill(x + 150, y + 63, 10, 3, THEME.crimson);
  surf.rectFill(x + 153.5, y + 59.5, 3, 10, THEME.crimson);
  surf.discFill(x + 149, y + 76, 3.8, THEME.inkStrong);
  surf.discFill(x + 175, y + 76, 3.8, THEME.inkStrong);

  // Right callout plaque
  const px = x + 202;
  const py = y + 8;
  const pw = 106;
  const ph = 72;
  surf.roundedFill(px, py, pw, ph, 5, [127, 29, 29], 0.95);
  surf.roundedStroke(px, py, pw, ph, 5, [252, 165, 165], 1.4);
  drawSingleLineFit(surf, '10 DEAD', px + 4, py + 10, pw - 8, { size: 19, minSize: 15, color: THEME.white, weight: 2.05, align: 'center', tag: 'h2-10' });
  drawSingleLineFit(surf, '110 INJURED', px + 4, py + 37, pw - 8, { size: 11.2, minSize: 9.2, color: [254, 240, 138], weight: 1.65, align: 'center', tag: 'h2-110' });
  drawSingleLineFit(surf, 'KUNAR • SCHOOL', px + 4, py + 54, pw - 8, { size: 8.3, minSize: 7.3, color: [254, 226, 226], weight: 1.25, align: 'center', tag: 'h2-sub' });
  surf.clipPop();
}

function paintHeroTaiwanVote(surf: RasterSurface, x: number, y: number, w: number, h: number): void {
  surf.clipPush(x, y, w, h);
  surf.vertGradient(x, y, w, h, [14, 36, 66], [24, 68, 104]);

  // Strait defense radar arcs
  const rcx = x + 102;
  const rcy = y + 46;
  surf.ringStroke(rcx, rcy, 36, [56, 189, 248], 1.0, 0.35);
  surf.ringStroke(rcx, rcy, 24, [56, 189, 248], 1.0, 0.45);
  surf.lineStroke(rcx - 40, rcy, rcx + 40, rcy, [56, 189, 248], 0.8, 0.25);
  surf.lineStroke(rcx, rcy - 38, rcx, rcy + 38, [56, 189, 248], 0.8, 0.25);

  // Stylized Taiwan island
  const twPoly: ReadonlyArray<readonly [number, number]> = [
    [x + 105, y + 13], [x + 113, y + 19], [x + 114, y + 34], [x + 108, y + 55],
    [x + 102, y + 73], [x + 97, y + 69], [x + 93, y + 50], [x + 96, y + 28],
  ];
  surf.polygonFill(twPoly, [34, 197, 94]);
  surf.polylineStroke(twPoly, [187, 247, 208], 1.0, 0.9, true);

  // Ballot box + checkmark
  surf.roundedFill(x + 14, y + 34, 46, 38, 3, THEME.white);
  surf.rectFill(x + 22, y + 38, 30, 4, THEME.navy);
  surf.rectFill(x + 26, y + 13, 22, 27, [254, 249, 195]);
  surf.rectOutline(x + 26, y + 13, 22, 27, [180, 130, 24], 1.0);
  surf.polylineStroke([[x + 31, y + 25], [x + 36, y + 31], [x + 44, y + 19]], [21, 128, 61], 2.4);

  // Nuclear cooling tower
  surf.polygonFill([[x + 146, y + 75], [x + 150, y + 50], [x + 162, y + 50], [x + 166, y + 75]], [203, 213, 225]);
  surf.discFill(x + 156, y + 42, 4.8, [241, 245, 249], 0.72);
  surf.discFill(x + 162, y + 37, 3.8, [241, 245, 249], 0.55);

  // 3 PLA fighter aircraft triangles
  const jets: ReadonlyArray<readonly [number, number]> = [[x + 76, y + 23], [x + 134, y + 21], [x + 132, y + 54]];
  for (const [jx, jy] of jets) {
    surf.polygonFill([[jx + 8, jy], [jx - 6, jy - 5], [jx - 3, jy], [jx - 6, jy + 5]], [248, 113, 113]);
  }

  // Right navy-gold callout plaque
  const px = x + 200;
  const py = y + 8;
  const pw = 108;
  const ph = 72;
  surf.roundedFill(px, py, pw, ph, 5, [15, 23, 42], 0.94);
  surf.roundedStroke(px, py, pw, ph, 5, [245, 208, 107], 1.4);
  drawSingleLineFit(surf, '22 RACES', px + 4, py + 10, pw - 8, { size: 17.5, minSize: 14, color: THEME.white, weight: 2.05, align: 'center', tag: 'h3-22' });
  drawSingleLineFit(surf, 'NUCLEAR YES', px + 4, py + 37, pw - 8, { size: 10.6, minSize: 8.8, color: [134, 239, 172], weight: 1.55, align: 'center', tag: 'h3-nuc' });
  drawSingleLineFit(surf, '33 PLA AIRCRAFT', px + 4, py + 54, pw - 8, { size: 8.7, minSize: 7.5, color: [252, 165, 165], weight: 1.35, align: 'center', tag: 'h3-pla' });
  surf.clipPop();
}

function paintHeroArt(surf: RasterSurface, key: HeroArtKey, x: number, y: number, w: number, h: number): void {
  if (key === 'hero_ukraine_drones') paintHeroUkraineDrones(surf, x, y, w, h);
  else if (key === 'hero_kunar_blast') paintHeroKunarBlast(surf, x, y, w, h);
  else paintHeroTaiwanVote(surf, x, y, w, h);
  surf.rectOutline(x, y, w, h, THEME.borderMid, 1);
}

// --- FOURTEEN SMALL ILLUSTRATED SCENES (40 x 40 px) ---

function paintSmallArt(surf: RasterSurface, key: SmallArtKey, x: number, y: number, w: number, h: number): void {
  surf.clipPush(x, y, w, h);
  switch (key) {
    case 'macys_parade': {
      // Crisp NYC sky, dark Midtown skyline, giant red-gold Macy's 100th star balloon
      surf.vertGradient(x, y, w, h, [32, 95, 168], [134, 192, 240]);
      surf.rectFill(x + 3, y + 25, 7, 15, [26, 46, 74]);
      surf.rectFill(x + 12, y + 21, 7, 19, [26, 46, 74]);
      surf.rectFill(x + 21, y + 23, 8, 17, [26, 46, 74]);
      surf.rectFill(x + 31, y + 27, 6, 13, [26, 46, 74]);
      surf.lineStroke(x + 14, y + 22, x + 12, y + 38, THEME.white, 0.9, 0.85);
      surf.lineStroke(x + 26, y + 22, x + 28, y + 38, THEME.white, 0.9, 0.85);
      surf.ovalFill(x + 20, y + 14, 15, 10, [196, 26, 36]);
      surf.ovalFill(x + 16, y + 11, 7, 3.5, [248, 113, 113], 0.55);
      const star: Array<[number, number]> = [];
      for (let i = 0; i < 10; i++) {
        const a = -PI / 2 + (i * PI) / 5;
        const r = i % 2 === 0 ? 6.2 : 2.6;
        star.push([x + 20 + Math.cos(a) * r, y + 14 + Math.sin(a) * r]);
      }
      surf.polygonFill(star, [250, 204, 21]);
      surf.rectFill(x, y + 35, w, 5, [30, 41, 59]);
      break;
    }
    case 'myanmar_wedding': {
      // Shan-Karenni hills, festive white wedding marquee with colorful bunting, dark jet + strike burst
      surf.vertGradient(x, y, w, h, [71, 85, 105], [148, 163, 184]);
      surf.polygonFill([[x, y + 26], [x + 12, y + 17], [x + 25, y + 22], [x + w, y + 16], [x + w, y + h], [x, y + h]], [63, 98, 65]);
      // White wedding marquee tent
      surf.rectFill(x + 5, y + 25, 18, 12, THEME.white);
      surf.polygonFill([[x + 3, y + 25], [x + 14, y + 17], [x + 25, y + 25]], [226, 232, 240]);
      // Festive red & gold bunting triangles
      surf.polygonFill([[x + 6, y + 25], [x + 9, y + 29], [x + 12, y + 25]], THEME.crimson);
      surf.polygonFill([[x + 12, y + 25], [x + 15, y + 29], [x + 18, y + 25]], [250, 204, 21]);
      surf.polygonFill([[x + 18, y + 25], [x + 21, y + 29], [x + 23, y + 25]], THEME.crimson);
      // Overhead fighter jet silhouette
      surf.polygonFill([[x + 36, y + 8], [x + 22, y + 5], [x + 25, y + 8], [x + 22, y + 11]], [15, 23, 42]);
      // Blast shockwave right of tent
      surf.ringStroke(x + 28, y + 26, 9, [254, 215, 170], 1.2, 0.7);
      surf.discFill(x + 28, y + 26, 6.2, [234, 88, 12]);
      surf.discFill(x + 28, y + 26, 3.0, [254, 240, 138]);
      break;
    }
    case 'victoria_vote': {
      surf.vertGradient(x, y, w, h, [14, 52, 112], [29, 78, 216]);
      surf.roundedFill(x + 6, y + 17, 28, 18, 2, THEME.white);
      surf.rectFill(x + 12, y + 20, 16, 2.5, THEME.navy);
      surf.rectFill(x + 14, y + 5, 12, 15, [254, 249, 195]);
      surf.polylineStroke([[x + 16.5, y + 12], [x + 19.5, y + 15.5], [x + 24.5, y + 8.5]], [21, 128, 61], 2.0);
      surf.rectFill(x + 6, y + 32, 28, 3.5, [250, 204, 21]);
      break;
    }
    case 'riyadh_missile': {
      surf.vertGradient(x, y, w, h, [32, 22, 48], [108, 52, 48]);
      surf.rectFill(x + 3, y + 27, 8, 13, [30, 34, 48]);
      surf.rectFill(x + 13, y + 21, 7, 19, [30, 34, 48]);
      surf.rectFill(x + 22, y + 25, 8, 15, [30, 34, 48]);
      surf.rectFill(x + 32, y + 29, 6, 11, [30, 34, 48]);
      surf.lineStroke(x + 36, y + 5, x + 21, y + 14, [248, 113, 113], 2.0);
      surf.lineStroke(x + 8, y + 25, x + 21, y + 14, [56, 189, 248], 1.5);
      surf.discFill(x + 21, y + 14, 4.8, [249, 115, 22]);
      surf.discFill(x + 21, y + 14, 2.3, [254, 240, 138]);
      break;
    }
    case 'gaza_msf': {
      surf.vertGradient(x, y, w, h, [51, 65, 85], [30, 41, 59]);
      surf.roundedFill(x + 5, y + 9, 30, 25, 2.5, THEME.white);
      surf.rectFill(x + 5, y + 9, 30, 5, THEME.crimson);
      surf.rectFill(x + 17.5, y + 17, 5, 13, THEME.crimson);
      surf.rectFill(x + 13.5, y + 21, 13, 5, THEME.crimson);
      break;
    }
    case 'itlos_falklands': {
      surf.vertGradient(x, y, w, h, [14, 74, 110], [8, 47, 73]);
      surf.rectFill(x, y + 29, w, 11, [14, 116, 144]);
      surf.rectFill(x + 22, y + 22, 13, 4, [203, 213, 225]);
      surf.rectFill(x + 24, y + 26, 2.4, 7.5, [148, 163, 184]);
      surf.rectFill(x + 31, y + 26, 2.4, 7.5, [148, 163, 184]);
      surf.polygonFill([[x + 26.5, y + 22], [x + 28.5, y + 10], [x + 30.5, y + 22]], [226, 232, 240]);
      surf.lineStroke(x + 11.5, y + 7, x + 11.5, y + 27, [250, 204, 21], 1.6);
      surf.lineStroke(x + 5, y + 12, x + 18, y + 12, [250, 204, 21], 1.5);
      surf.discFill(x + 6, y + 18, 2.8, [250, 204, 21]);
      surf.discFill(x + 17, y + 18, 2.8, [250, 204, 21]);
      break;
    }
    case 'la_quake': {
      surf.vertGradient(x, y, w, h, [124, 45, 18], [217, 119, 6]);
      surf.rectFill(x, y + 29, w, 11, [44, 34, 30]);
      surf.polylineStroke([
        [x + 2, y + 20], [x + 8, y + 20], [x + 12, y + 11], [x + 16, y + 29],
        [x + 20, y + 6], [x + 24, y + 32], [x + 28, y + 13], [x + 32, y + 22], [x + 38, y + 20],
      ], [254, 240, 138], 2.0);
      break;
    }
    case 'uk_dwp_cyber': {
      surf.vertGradient(x, y, w, h, [15, 23, 42], [30, 58, 138]);
      const sh: ReadonlyArray<readonly [number, number]> = [
        [x + 20, y + 4], [x + 33, y + 10], [x + 31, y + 27], [x + 20, y + 36], [x + 9, y + 27], [x + 7, y + 10],
      ];
      surf.polygonFill(sh, [51, 65, 85]);
      surf.polylineStroke(sh, [147, 197, 253], 1.2, 1, true);
      surf.roundedFill(x + 13, y + 18, 14, 10.5, 2, [239, 68, 68]);
      surf.ringStroke(x + 20, y + 17, 4.2, [254, 202, 202], 1.7);
      surf.discFill(x + 20, y + 23.2, 1.7, THEME.white);
      break;
    }
    case 'black_sea_truce': {
      surf.vertGradient(x, y, w, h, [30, 64, 175], [14, 116, 144]);
      surf.rectFill(x, y + 27, w, 13, [15, 41, 66]);
      surf.polygonFill([[x + 5, y + 23], [x + 34, y + 23], [x + 31, y + 30], [x + 8, y + 30]], [226, 232, 240]);
      surf.rectFill(x + 10, y + 17, 9, 6, [250, 204, 21]);
      surf.rectFill(x + 21, y + 15, 8, 8, THEME.white);
      surf.lineStroke(x + 4, y + 34, x + 36, y + 34, [125, 211, 252], 1.3);
      break;
    }
    case 'thai_mining_ban': {
      surf.vertGradient(x, y, w, h, [6, 78, 59], [4, 120, 87]);
      surf.rectFill(x, y + 27, w, 13, [14, 116, 144]);
      surf.polygonFill([[x + 16, y + 10], [x + 24, y + 10], [x + 28, y + 26], [x + 12, y + 26]], [254, 240, 138]);
      surf.ringStroke(x + 20, y + 19, 13.5, [239, 68, 68], 2.4);
      surf.lineStroke(x + 10.5, y + 9.5, x + 29.5, y + 28.5, [239, 68, 68], 2.4);
      break;
    }
    case 'pakistan_space': {
      surf.vertGradient(x, y, w, h, [8, 15, 34], [15, 41, 66]);
      surf.discFill(x + 7, y + 8, 1.0, THEME.white);
      surf.discFill(x + 33, y + 9, 1.0, THEME.white);
      surf.discFill(x + 9, y + 30, 1.0, THEME.white);
      surf.rectFill(x + 4, y + 13, 11, 5.5, [56, 189, 248]);
      surf.rectFill(x + 25, y + 13, 11, 5.5, [56, 189, 248]);
      surf.roundedFill(x + 15, y + 11, 10, 9.5, 2, [226, 232, 240]);
      surf.ovalFill(x + 20, y + 41, 23, 9.5, [21, 128, 61]);
      surf.ringStroke(x + 20, y + 25, 4.8, [134, 239, 172], 1.1);
      break;
    }
    case 'somalia_polio': {
      surf.vertGradient(x, y, w, h, [14, 116, 144], [2, 132, 199]);
      surf.discFill(x + 20, y + 20, 14.2, THEME.white);
      surf.rectFill(x + 17.5, y + 10.5, 5, 19, [21, 128, 61]);
      surf.rectFill(x + 10.5, y + 17.5, 19, 5, [21, 128, 61]);
      surf.discFill(x + 31.5, y + 9.5, 4.2, [250, 204, 21]);
      break;
    }
    case 'algeria_vote': {
      surf.rectFill(x, y, w * 0.5, h, [21, 128, 61]);
      surf.rectFill(x + w * 0.5, y, w * 0.5, h, [241, 245, 249]);
      surf.roundedFill(x + 7, y + 17, 26, 17, 2, THEME.navy);
      surf.rectFill(x + 12, y + 20, 16, 2.4, [245, 208, 107]);
      surf.rectFill(x + 14, y + 6.5, 12, 13.5, THEME.white);
      surf.rectOutline(x + 14, y + 6.5, 12, 13.5, THEME.navy, 1.0);
      surf.discFill(x + 20, y + 13, 2.8, THEME.crimson);
      break;
    }
    case 'bitcoin_dip': {
      surf.vertGradient(x, y, w, h, [17, 24, 39], [31, 41, 55]);
      surf.discFill(x + 13.5, y + 13.5, 9.0, [245, 158, 11]);
      drawSingleLineFit(surf, 'B', x + 8.5, y + 8.2, 10, { size: 10.6, minSize: 8.8, color: THEME.white, weight: 1.9, align: 'center', tag: 'btc-b' });
      surf.polylineStroke([[x + 5, y + 28], [x + 15, y + 24], [x + 22, y + 29.5], [x + 33.5, y + 34]], [248, 113, 113], 2.2);
      surf.polygonFill([[x + 35.5, y + 35], [x + 28.5, y + 34], [x + 33.5, y + 28.5]], [248, 113, 113]);
      break;
    }
  }
  surf.rectOutline(x, y, w, h, THEME.borderMid, 1);
  surf.clipPop();
}

// ============================================================================
// SECTION F — NINE-BAND BROADSHEET COMPOSITOR (1024 x 1024 PIXEL-EXACT)
// ============================================================================

function composeMasthead(surf: RasterSurface, stats: EditionStats): void {
  const y0 = BANDS.mastheadY;
  surf.rectFill(PAD_X, y0, INNER_W, 2.2, THEME.inkStrong);
  surf.rectFill(PAD_X, y0 + 3.4, INNER_W, 0.9, THEME.inkStrong);

  // Flanking metadata & nameplate (clear breathing gap above navy ribbon)
  drawSingleLineFit(surf, 'ZERO PRE-13 NOV • SAT 28 NOV', PAD_X, y0 + 14.0, 210, {
    size: 8.6, minSize: 7.4, color: THEME.inkBody, weight: 1.35, tag: 'b1-left',
  });
  drawSingleLineFit(surf, 'THE WORLD IN ONE DAY', PAD_X + 216, y0 + 7.5, 564, {
    size: 19.6, minSize: 17.5, color: THEME.inkStrong, weight: 1.85, align: 'center', tag: 'b1-title',
  });
  drawSingleLineFit(surf, `${stats.totalStories} VERIFIED STORIES`, PAD_X + INNER_W - 210, y0 + 14.0, 210, {
    size: 8.8, minSize: 7.4, color: THEME.inkBody, weight: 1.4, align: 'right', tag: 'b1-right',
  });

  // Commanding Navy Date Ribbon (y = 37..63)
  const ribY = y0 + 32;
  const ribH = 26;
  surf.rectFill(PAD_X, ribY, INNER_W, ribH, THEME.navy);
  surf.rectFill(PAD_X, ribY, INNER_W, 1.4, THEME.gold);
  surf.rectFill(PAD_X, ribY + ribH - 1.4, INNER_W, 1.4, THEME.gold);

  drawSingleLineFit(surf, 'EDITION: 28 NOV 2026', PAD_X + 10, ribY + 8.5, 185, {
    size: 8.8, minSize: 7.6, color: THEME.gold, weight: 1.4, tag: 'b1-ed',
  });
  drawSingleLineFit(surf, 'SATURDAY, 28 NOVEMBER 2026', PAD_X + 200, ribY + 4.8, 596, {
    size: 16.8, minSize: 14.8, color: THEME.white, weight: 1.85, align: 'center', tag: 'b1-date',
  });
  drawSingleLineFit(
    surf,
    `${REGIONS_LIST.length} REGIONS • ${stats.sceneCount} SCENES • ${BEATS_LIST.length} BEATS`,
    PAD_X + INNER_W - 235,
    ribY + 8.5,
    225,
    { size: 8.4, minSize: 7.2, color: THEME.gold, weight: 1.35, align: 'right', tag: 'b1-counts' },
  );

  // Hard-news TOP 3 TODAY strapline (y = 65..83)
  const strY = ribY + ribH + 2;
  const strH = 18;
  surf.rectFill(PAD_X, strY, INNER_W, strH, THEME.paperTint);
  surf.rectOutline(PAD_X, strY, INNER_W, strH, THEME.hairline, 1);
  drawSingleLineFit(
    surf,
    'TOP 3 TODAY: RUSSIA CLAIMS 1,246 DRONES DOWNED • AFGHAN SCHOOL BLAST KILLS 10 • TAIWAN VOTES IN 22 RACES',
    PAD_X + 10,
    strY + 4.6,
    INNER_W - 20,
    { size: 9.1, minSize: 7.6, color: THEME.inkStrong, weight: 1.5, align: 'center', tag: 'b1-strap' },
  );
}

function composeNumbersBar(surf: RasterSurface): void {
  const y0 = BANDS.numbersY;
  surf.rectFill(PAD_X, y0 + 4.0, 16, 2, THEME.navy);
  drawSingleLineFit(surf, 'THE DAY IN NUMBERS — SATURDAY 28 NOV ONLY (ZERO MULTI-DAY TOTALS)', PAD_X + 22, y0 + 0.2, INNER_W - 24, {
    size: 8.6, minSize: 7.6, color: THEME.navy, weight: 1.6, tag: 'b2-eye',
  });

  // 6 tiles: 161 x 52 px, gx = 6 px — generous vertical separation between numeral, L1, and L2 (ZERO OVERLAP)
  const tileY = y0 + 11;
  const tileH = 52;
  const tileW = 161;
  const gx = 6;
  const padX = 12;

  for (let i = 0; i < DAY_NUMBER_TILES.length; i++) {
    const t = DAY_NUMBER_TILES[i];
    const tx = PAD_X + i * (tileW + gx);
    surf.roundedFill(tx, tileY, tileW, tileH, 3, THEME.card);
    surf.roundedStroke(tx, tileY, tileW, tileH, 3, THEME.hairline, 1);
    surf.rectFill(tx + 1, tileY + 1, tileW - 2, 3, t.accent);

    // Big crisp numeral: y+5.6..21.6 (even comma & $ bar clear L1 by >3.5px)
    drawSingleLineFit(surf, t.numeral, tx + padX, tileY + 5.6, tileW - padX * 2, {
      size: 16.0, minSize: 14.5, color: t.accent, weight: 1.85, scaleX: 1.0, minScaleX: 0.94, align: 'center', tag: `b2-num-${i}`,
    });
    // Label L1: y+29.6..37.9
    drawSingleLineFit(surf, t.label, tx + 6, tileY + 29.6, tileW - 12, {
      size: 8.3, minSize: 7.2, color: THEME.inkStrong, weight: 1.55, align: 'center', tag: `b2-l1-${i}`,
    });
    // Sublabel L2: y+41.4..48.7
    drawSingleLineFit(surf, t.sub, tx + 6, tileY + 41.4, tileW - 12, {
      size: 7.3, minSize: 6.5, color: THEME.inkCaption, weight: 1.15, align: 'center', tag: `b2-l2-${i}`,
    });
  }
}

function composeHeroTriptych(surf: RasterSurface): void {
  const y0 = BANDS.heroY;
  const cardW = 328;
  const cardH = BANDS.heroH;
  const gx = 6;

  for (let i = 0; i < HERO_STORIES.length; i++) {
    const h = HERO_STORIES[i];
    const reg = REGION_LOOKUP.get(h.region)!;
    const cx = PAD_X + i * (cardW + gx);

    surf.roundedFill(cx, y0, cardW, cardH, 3, THEME.card);
    surf.roundedStroke(cx, y0, cardW, cardH, 3, THEME.hairline, 1);
    surf.rectFill(cx + 1, y0 + 1, cardW - 2, 3.2, reg.color);

    const pillW = paintTierPill(surf, h.badge, cx + cardW - 6, y0 + 5.0, 10.2, 6.6);
    drawSingleLineFit(surf, `${h.region} • ${h.beat.toUpperCase()}`, cx + 7, y0 + 6.2, cardW - pillW - 18, {
      size: 8.4, minSize: 7.4, color: reg.color, weight: 1.6, tag: `h-kicker-${i}`,
    });

    paintHeroArt(surf, h.art, cx + 6, y0 + 16.5, 316, 88);

    // Bold 15.4 px headline with crisp open counters for instant 300px clarity
    drawSingleLineFit(surf, h.headline, cx + 7, y0 + 108.5, cardW - 14, {
      size: 15.4, minSize: 12.2, color: THEME.inkStrong, weight: 1.85, minScaleX: 0.85, tag: `h-head-${i}`,
    });

    // Crisp 2-line factual summary
    fitTextInRect(surf, h.subline, cx + 7, y0 + 127.5, cardW - 14, 23, {
      maxSize: 9.4, minSize: 8.0, maxLines: 2, lineHeight: 1.22, color: THEME.inkBody, weight: 1.15, tag: `h-sub-${i}`,
    });

    // Source line
    drawSingleLineFit(surf, `Source: ${h.source}`, cx + 7, y0 + 153.5, cardW - 14, {
      size: 7.7, minSize: 6.7, color: THEME.inkCaption, weight: 1.1, tag: `h-src-${i}`,
    });
  }
}

function composeMapAndDateGate(surf: RasterSurface, stats: EditionStats): void {
  const y0 = BANDS.mapY;
  const h = BANDS.mapH;
  const leftW = 612;
  const rightX = PAD_X + leftW + 8;
  const rightW = INNER_W - leftW - 8; // 376

  // Left card: Vector World Map + 12 Color-Coded Region Pills
  surf.roundedFill(PAD_X, y0, leftW, h, 3, THEME.card);
  surf.roundedStroke(PAD_X, y0, leftW, h, 3, THEME.hairline, 1);

  const mapX = PAD_X + 6;
  const mapY = y0 + 5;
  const mapW = 220;
  const mapH = 70;
  surf.rectFill(mapX, mapY, mapW, mapH, THEME.sea);
  surf.clipPush(mapX, mapY, mapW, mapH);
  surf.lineStroke(mapX, mapY + mapH * 0.5, mapX + mapW, mapY + mapH * 0.5, [200, 218, 232], 0.8);
  surf.lineStroke(mapX + mapW * 0.5, mapY, mapX + mapW * 0.5, mapY + mapH, [200, 218, 232], 0.8);

  const project = (lon: number, lat: number): [number, number] => [
    mapX + ((lon + 180) / 360) * mapW,
    mapY + ((90 - lat) / 180) * mapH,
  ];

  for (const poly of WORLD_SHAPES) {
    const mapped = poly.map(([lo, la]) => project(lo, la));
    surf.polygonFill(mapped, THEME.continent);
    surf.polylineStroke(mapped, THEME.coast, 0.7, 0.85, true);
  }

  for (const r of REGIONS_LIST) {
    const cnt = stats.regionCounts.get(r.key) ?? 0;
    const [px, py] = project(r.pinLon, r.pinLat);
    surf.discFill(px, py, 5.2, THEME.white);
    surf.discFill(px, py, 4.3, r.color);
    renderGlyphRun(surf, String(cnt), px, py - 3.0, 6.2, THEME.white, 1.5, 0.96, 0.02, 'center');
  }
  surf.clipPop();
  surf.rectOutline(mapX, mapY, mapW, mapH, THEME.borderMid, 1);

  // 12 Region Pills (3 x 4)
  const pillX0 = mapX + mapW + 8;
  const pillAreaW = leftW - mapW - 20;
  drawSingleLineFit(surf, `STORIES BY REGION (${REGIONS_LIST.length} REGIONS • ${stats.totalStories} STORIES)`, pillX0, y0 + 4.5, pillAreaW, {
    size: 8.2, minSize: 7.2, color: THEME.navy, weight: 1.6, tag: 'b4-reg-hdr',
  });

  const cols = 3;
  const pGx = 5;
  const pGy = 2.5;
  const pW = Math.floor((pillAreaW - pGx * (cols - 1)) / cols);
  const pH = 13.0;
  for (let i = 0; i < REGIONS_LIST.length; i++) {
    const r = REGIONS_LIST[i];
    const cnt = stats.regionCounts.get(r.key) ?? 0;
    const px = pillX0 + (i % cols) * (pW + pGx);
    const py = y0 + 16.5 + Math.floor(i / cols) * (pH + pGy);
    surf.roundedFill(px, py, pW, pH, 3.2, THEME.paper);
    surf.roundedStroke(px, py, pW, pH, 3.2, r.color, 1.0, 0.78);
    surf.discFill(px + 6.5, py + pH * 0.5, 2.6, r.color);
    drawSingleLineFit(surf, r.label, px + 12, py + 2.8, pW - 29, {
      size: 7.6, minSize: 6.6, color: THEME.inkStrong, weight: 1.35, tag: `b4-pill-${i}`,
    });
    drawSingleLineFit(surf, String(cnt), px + pW - 15, py + 2.8, 11, {
      size: 7.8, minSize: 6.8, color: r.color, weight: 1.7, align: 'right', tag: `b4-cnt-${i}`,
    });
  }

  // Right card: DATE CHECK + 8 Named Pre-28 Nov Exclusions + 4-Tier Key
  surf.roundedFill(rightX, y0, rightW, h, 3, THEME.dateTint);
  surf.roundedStroke(rightX, y0, rightW, h, 3, THEME.borderMid, 1);
  surf.rectFill(rightX + 1, y0 + 1, 4, h - 2, THEME.navy);

  drawSingleLineFit(surf, 'DATE CHECK • SAT 28 NOV 2026 ONLY • ZERO PRE-13 NOV', rightX + 10, y0 + 4.5, rightW - 16, {
    size: 8.2, minSize: 7.2, color: THEME.navy, weight: 1.65, tag: 'b4-dc-hdr',
  });
  for (let i = 0; i < DATE_GATE_EXCLUSIONS.length; i++) {
    drawSingleLineFit(surf, DATE_GATE_EXCLUSIONS[i], rightX + 10, y0 + 15.8 + i * 10.6, rightW - 16, {
      size: 7.4, minSize: 6.6, color: THEME.inkBody, weight: 1.15, tag: `b4-ex-${i}`,
    });
  }

  const keyY = y0 + 62.5;
  surf.rectFill(rightX + 10, keyY - 3, rightW - 18, 0.8, THEME.borderMid);
  const tiers: ReadonlyArray<VerificationTier> = ['OFFICIAL', 'CONFIRMED', 'REPORTED', 'CLAIM'];
  let kx = rightX + 10;
  for (const t of tiers) {
    const st = TIER_BADGES[t];
    const pw = Math.ceil(textWidth(st.label, 6.2, 0.94, 0.04) + 7.5);
    surf.roundedFill(kx, keyY, pw, 11.2, 2.2, st.bg);
    renderGlyphRun(surf, st.label, kx + pw * 0.5, keyY + 2.4, 6.2, st.fg, 1.35, 0.94, 0.04, 'center');
    kx += pw + 4;
  }
  drawSingleLineFit(surf, '0 UNVERIFIED', kx + 2, keyY + 2.0, rightX + rightW - kx - 8, {
    size: 7.3, minSize: 6.5, color: THEME.navy, weight: 1.5, align: 'right', tag: 'b4-unv',
  });
}

function composeIllustratedGrid(surf: RasterSurface, stats: EditionStats): void {
  const y0 = BANDS.scenesY;
  surf.rectFill(PAD_X, y0 + 4.0, 16, 2, THEME.navy);
  drawSingleLineFit(
    surf,
    'FEATURED ILLUSTRATED REPORTS — 14 SCENES ACROSS ALL 12 REGIONS & 10 BEATS',
    PAD_X + 22,
    y0 + 0.2,
    INNER_W - 24,
    { size: 8.5, minSize: 7.5, color: THEME.navy, weight: 1.6, tag: 'b5-eye' },
  );

  // 5 x 3 grid: cellW = 196, cellH = 76, gx = 4, gy = 3
  const gridY = y0 + 11;
  const cols = 5;
  const cellW = 196;
  const cellH = 76;
  const gx = 4;
  const gy = 3;

  for (let i = 0; i < ILLUSTRATED_REPORTS.length; i++) {
    const s = ILLUSTRATED_REPORTS[i];
    const reg = REGION_LOOKUP.get(s.region)!;
    const cx = PAD_X + (i % cols) * (cellW + gx);
    const cy = gridY + Math.floor(i / cols) * (cellH + gy);

    surf.roundedFill(cx, cy, cellW, cellH, 2.5, THEME.card);
    surf.roundedStroke(cx, cy, cellW, cellH, 2.5, THEME.hairline, 1);
    surf.rectFill(cx + 1, cy + 1, cellW - 2, 2.2, reg.color);

    // Header row: region + beat left, status pill right
    const pillW = paintTierPill(surf, s.badge, cx + cellW - 4, cy + 3.8, 9.4, 6.1);
    drawSingleLineFit(surf, `${s.region} • ${s.beat.toUpperCase()}`, cx + 5, cy + 4.8, cellW - pillW - 12, {
      size: 7.2, minSize: 6.4, color: reg.color, weight: 1.55, tag: `b5-tag-${i}`,
    });

    // Middle row (y+15..55): 40x40 vector art left + HIGH-IMPACT 300px-READABLE BOLD HEADLINE right
    paintSmallArt(surf, s.art, cx + 5, cy + 15.0, 40, 40);
    const hx = cx + 49;
    const hw = cellW - 53; // 143 px dedicated solely to the headline
    fitTextInRect(surf, s.headline, hx, cy + 14.5, hw, 41.0, {
      maxSize: s.maxHeadlineLines === 3 ? 11.8 : 13.8,
      minSize: 10.2,
      maxLines: s.maxHeadlineLines ?? 2,
      lineHeight: 1.30,
      color: THEME.inkStrong,
      weight: 1.72,
      scaleX: 0.96,
      minScaleX: 0.85,
      tracking: 0.055,
      vAlign: 'middle',
      tag: `b5-hd-${i}`,
    });

    // Bottom full-width factual detail strip (186 px wide — crisp single-line readout)
    surf.rectFill(cx + 5, cy + 57.5, cellW - 10, 0.7, THEME.paperTint);
    drawSingleLineFit(surf, s.detail, cx + 5, cy + 60.5, cellW - 10, {
      size: 8.2, minSize: 6.9, color: THEME.inkBody, weight: 1.12, minScaleX: 0.83, tag: `b5-dt-${i}`,
    });
  }

  // Slot 15 (row 2, col 4): COVERAGE BY BEAT (10) — spacious 9.6 px row pitch (ZERO OVERLAP)
  const bx = PAD_X + 4 * (cellW + gx);
  const by = gridY + 2 * (cellH + gy);
  surf.roundedFill(bx, by, cellW, cellH, 2.5, THEME.paperTint);
  surf.roundedStroke(bx, by, cellW, cellH, 2.5, THEME.navy, 1);
  surf.rectFill(bx + 1, by + 1, cellW - 2, 12.5, THEME.navy);
  drawSingleLineFit(surf, `COVERAGE BY BEAT (${BEATS_LIST.length})`, bx + 5, by + 3.2, cellW - 10, {
    size: 7.7, minSize: 6.8, color: THEME.gold, weight: 1.55, align: 'center', tag: 'b5-beat-hdr',
  });

  const colW = (cellW - 16) / 2;
  for (let i = 0; i < BEATS_LIST.length; i++) {
    const bm = BEATS_LIST[i];
    const cnt = stats.beatCounts.get(bm.key) ?? 0;
    const col = i < 5 ? 0 : 1;
    const row = i % 5;
    const ix = bx + 6 + col * (colW + 4);
    const iy = by + 16.0 + row * 9.5; // 9.5 px pitch vs 6.9 px font -> crisp separation!
    surf.rectFill(ix, iy + 1.3, 3.2, 4.4, bm.color);
    drawSingleLineFit(surf, bm.key, ix + 5.5, iy, colW - 18, {
      size: 6.9, minSize: 6.2, color: THEME.inkStrong, weight: 1.3, tag: `b5-bm-${i}`,
    });
    drawSingleLineFit(surf, String(cnt), ix + colW - 12, iy, 11, {
      size: 7.1, minSize: 6.3, color: bm.color, weight: 1.7, align: 'right', tag: `b5-bc-${i}`,
    });
  }
  surf.rectFill(bx + 6, by + 64.2, cellW - 12, 0.7, THEME.borderMid);
  drawSingleLineFit(surf, `MAX BEAT ${stats.maxBeatPct.toFixed(1)}% (<20% CAP)`, bx + 5, by + 66.2, cellW - 10, {
    size: 6.8, minSize: 6.1, color: THEME.navy, weight: 1.45, align: 'center', tag: 'b5-beat-ft',
  });
}

function composeWireGrid(surf: RasterSurface, stats: EditionStats): void {
  const y0 = BANDS.wiresY;
  surf.rectFill(PAD_X, y0 + 4.0, 16, 2, THEME.navy);
  drawSingleLineFit(
    surf,
    `GLOBAL WIRE BRIEFS — ${WIRE_DISPATCHES.length} VERIFIED SATURDAY 28 NOV REPORTS`,
    PAD_X + 22,
    y0 + 0.2,
    INNER_W - 24,
    { size: 8.5, minSize: 7.5, color: THEME.navy, weight: 1.6, tag: 'b6-eye' },
  );

  // 4 x 6 grid: cellW = 246, cellH = 36, gx = 4, gy = 2
  const gridY = y0 + 11;
  const cols = 4;
  const cellW = 246;
  const cellH = 36;
  const gx = 4;
  const gy = 2;

  for (let i = 0; i < WIRE_DISPATCHES.length; i++) {
    const b = WIRE_DISPATCHES[i];
    const reg = REGION_LOOKUP.get(b.region)!;
    const cx = PAD_X + (i % cols) * (cellW + gx);
    const cy = gridY + Math.floor(i / cols) * (cellH + gy);

    surf.roundedFill(cx, cy, cellW, cellH, 2.2, THEME.card);
    surf.roundedStroke(cx, cy, cellW, cellH, 2.2, THEME.hairline, 1);
    surf.rectFill(cx + 1, cy + 1, 3, cellH - 2, reg.color);

    paintBeatGlyph(surf, b.beat, cx + 6.5, cy + 2.4, 8.6, reg.color);
    const pillW = paintTierPill(surf, b.badge, cx + cellW - 4, cy + 2.2, 9.0, 5.9);
    drawSingleLineFit(surf, `${b.region} • ${b.beat.toUpperCase()}`, cx + 17.5, cy + 3.2, cellW - pillW - 25, {
      size: 7.1, minSize: 6.3, color: reg.color, weight: 1.5, tag: `b6-tag-${i}`,
    });

    drawSingleLineFit(surf, b.headline, cx + 7, cy + 13.4, cellW - 12, {
      size: 9.2, minSize: 7.9, color: THEME.inkStrong, weight: 1.65, minScaleX: 0.85, tag: `b6-hd-${i}`,
    });

    drawSingleLineFit(surf, b.detail, cx + 7, cy + 24.8, cellW - 12, {
      size: 8.1, minSize: 7.0, color: THEME.inkBody, weight: 1.08, minScaleX: 0.84, tag: `b6-dt-${i}`,
    });
  }

  // Slot 24 (row 5, col 3): STATUS BADGE AUDIT
  const ax = PAD_X + 3 * (cellW + gx);
  const ay = gridY + 5 * (cellH + gy);
  surf.roundedFill(ax, ay, cellW, cellH, 2.2, THEME.paperTint);
  surf.roundedStroke(ax, ay, cellW, cellH, 2.2, THEME.navy, 1);
  surf.rectFill(ax + 1, ay + 1, cellW - 2, 11.0, THEME.navy);
  drawSingleLineFit(surf, `STATUS BADGE AUDIT (${stats.totalStories} STORIES)`, ax + 5, ay + 2.4, cellW - 10, {
    size: 7.4, minSize: 6.5, color: THEME.gold, weight: 1.55, align: 'center', tag: 'b6-aud-hdr',
  });

  const auditRows: ReadonlyArray<{ short: string; count: number; col: ColorRGB }> = [
    { short: 'OFF', count: stats.badgeCounts.OFFICIAL, col: TIER_BADGES.OFFICIAL.bg },
    { short: 'CONF', count: stats.badgeCounts.CONFIRMED, col: TIER_BADGES.CONFIRMED.bg },
    { short: 'RPT', count: stats.badgeCounts.REPORTED, col: TIER_BADGES.REPORTED.bg },
    { short: 'CLM', count: stats.badgeCounts.CLAIM, col: TIER_BADGES.CLAIM.bg },
  ];
  const segW = (cellW - 12) / 4;
  for (let i = 0; i < auditRows.length; i++) {
    const it = auditRows[i];
    const ix = ax + 6 + i * segW;
    surf.discFill(ix + 3.5, ay + 17.5, 2.5, it.col);
    drawSingleLineFit(surf, `${it.count} ${it.short}`, ix + 8, ay + 14.0, segW - 9, {
      size: 7.5, minSize: 6.7, color: THEME.inkStrong, weight: 1.55, tag: `b6-aud-${i}`,
    });
  }
  surf.rectFill(ax + 6, ay + 24.0, cellW - 12, 0.7, THEME.borderMid);
  drawSingleLineFit(surf, `0 UNVERIFIED • ALL ${stats.totalStories} STORIES VERIFIED SAT 28 NOV`, ax + 6, ay + 26.2, cellW - 12, {
    size: 6.9, minSize: 6.3, color: THEME.navy, weight: 1.4, align: 'center', tag: 'b6-aud-ft',
  });
}

function composeUtcStrip(surf: RasterSurface): void {
  const y0 = BANDS.timelineY;
  const h = BANDS.timelineH;
  surf.roundedFill(PAD_X, y0, INNER_W, h, 3, THEME.paperTint);
  surf.roundedStroke(PAD_X, y0, INNER_W, h, 3, THEME.borderMid, 1);

  surf.rectFill(PAD_X + 1, y0 + 1, INNER_W - 2, 11.5, THEME.navy);
  drawSingleLineFit(surf, 'SATURDAY 28 NOV 2026 — THE DAY IN UTC', PAD_X + 9, y0 + 2.8, 420, {
    size: 7.6, minSize: 6.7, color: THEME.white, weight: 1.55, tag: 'b7-hdr',
  });
  drawSingleLineFit(surf, '* = approx. UTC', PAD_X + INNER_W - 130, y0 + 2.9, 120, {
    size: 7.3, minSize: 6.5, color: THEME.gold, weight: 1.35, align: 'right', tag: 'b7-note',
  });

  const axisY = y0 + 27.5;
  const xStart = PAD_X + 78;
  const xEnd = PAD_X + INNER_W - 78;
  surf.lineStroke(xStart, axisY, xEnd, axisY, THEME.navy, 1.8);

  const n = TIMELINE_STOPS.length;
  for (let i = 0; i < n; i++) {
    const stop = TIMELINE_STOPS[i];
    const nx = xStart + ((xEnd - xStart) * i) / (n - 1);
    drawSingleLineFit(surf, stop.utc, nx - 44, y0 + 14.2, 88, {
      size: 8.4, minSize: 7.4, color: THEME.navy, weight: 1.75, align: 'center', tag: `b7-t-${i}`,
    });
    surf.discFill(nx, axisY, 4.0, THEME.white);
    surf.discFill(nx, axisY, 3.0, THEME.navy);
    surf.discFill(nx, axisY, 1.3, THEME.gold);
    drawSingleLineFit(surf, stop.label, nx - 74, y0 + 33.2, 148, {
      size: 8.3, minSize: 7.3, color: THEME.inkStrong, weight: 1.4, align: 'center', tag: `b7-l-${i}`,
    });
  }
}

function composeBottomDigest(surf: RasterSurface): void {
  const y0 = BANDS.digestY;
  const boxW = 328;
  const boxH = BANDS.digestH;
  const gx = 6;

  for (let i = 0; i < DIGEST_BOXES.length; i++) {
    const m = DIGEST_BOXES[i];
    const mx = PAD_X + i * (boxW + gx);
    surf.roundedFill(mx, y0, boxW, boxH, 2.5, THEME.card);
    surf.roundedStroke(mx, y0, boxW, boxH, 2.5, THEME.hairline, 1);
    surf.rectFill(mx + 1, y0 + 1, boxW - 2, 2.2, THEME.navy);

    drawSingleLineFit(surf, m.title, mx + 7, y0 + 4.8, boxW - 14, {
      size: 8.0, minSize: 7.0, color: THEME.navy, weight: 1.65, tag: `b8-t-${i}`,
    });
    drawSingleLineFit(surf, m.line1, mx + 7, y0 + 16.5, boxW - 14, {
      size: 8.4, minSize: 7.3, color: THEME.inkStrong, weight: 1.3, minScaleX: 0.85, tag: `b8-l1-${i}`,
    });
    drawSingleLineFit(surf, m.line2, mx + 7, y0 + 28.8, boxW - 14, {
      size: 8.2, minSize: 7.1, color: THEME.inkBody, weight: 1.15, minScaleX: 0.85, tag: `b8-l2-${i}`,
    });
  }
}

function composeFooter(surf: RasterSurface, stats: EditionStats): void {
  const y0 = BANDS.footerY;
  surf.rectFill(PAD_X, y0, INNER_W, 1.5, THEME.inkStrong);
  drawSingleLineFit(
    surf,
    'Sources: AP, Reuters, AFP, CBS, PBS, DW, The Guardian, WashPost, LA Times, Al Jazeera, ITLOS, USGS, UNICEF, MSF, CONMEBOL, Saab, Korea Herald, Taiwan MND (Sat 28 Nov 2026).',
    PAD_X + 4,
    y0 + 5.5,
    INNER_W - 8,
    { size: 8.0, minSize: 6.8, color: THEME.inkStrong, weight: 1.2, align: 'center', tag: 'b9-src' },
  );
  drawSingleLineFit(
    surf,
    `SATURDAY, 28 NOVEMBER 2026 • ${stats.totalStories} STORIES • ${REGIONS_LIST.length} REGIONS • ${stats.sceneCount} SCENES (3+14) • ${BEATS_LIST.length} BEATS • ${stats.badgeCounts.OFFICIAL} OFF / ${stats.badgeCounts.CONFIRMED} CONF / ${stats.badgeCounts.REPORTED} RPT / ${stats.badgeCounts.CLAIM} CLM / 0 UNV`,
    PAD_X + 4,
    y0 + 19.0,
    INNER_W - 8,
    { size: 7.9, minSize: 6.7, color: THEME.inkCaption, weight: 1.35, align: 'center', tag: 'b9-tot' },
  );
}

// ============================================================================
// SECTION G — DETERMINISTIC MULTI-STRATEGY LOSSLESS PNG-24 CODEC
// ============================================================================

const PNG_CRC_LUT = (() => {
  const lut = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : (c >>> 1) >>> 0;
    }
    lut[n] = c >>> 0;
  }
  return lut;
})();

function computeCrc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = PNG_CRC_LUT[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function packPngChunk(type: string, payload: Uint8Array): Buffer {
  const chunk = Buffer.allocUnsafe(12 + payload.length);
  chunk.writeUInt32BE(payload.length, 0);
  chunk.write(type, 4, 4, 'ascii');
  if (payload.length > 0) chunk.set(payload, 8);
  chunk.writeUInt32BE(computeCrc32(chunk.subarray(4, 8 + payload.length)), 8 + payload.length);
  return chunk;
}

function predictPaeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

type ScanFilterMode = 'none' | 'sub' | 'up' | 'avg' | 'paeth' | 'minSum';

function filterRgbScanlines(rgb: Uint8Array, w: number, h: number, mode: ScanFilterMode): Uint8Array {
  const stride = w * 3;
  const out = new Uint8Array(h * (stride + 1));
  const rowCands = mode === 'minSum' ? Array.from({ length: 5 }, () => new Uint8Array(stride)) : null;

  for (let y = 0; y < h; y++) {
    const rowOff = y * stride;
    const prevOff = (y - 1) * stride;
    const dstOff = y * (stride + 1);

    if (mode === 'none') {
      out[dstOff] = 0;
      out.set(rgb.subarray(rowOff, rowOff + stride), dstOff + 1);
      continue;
    }
    if (mode === 'sub') {
      out[dstOff] = 1;
      for (let x = 0; x < stride; x++) {
        const a = x >= 3 ? rgb[rowOff + x - 3] : 0;
        out[dstOff + 1 + x] = (rgb[rowOff + x] - a) & 0xff;
      }
      continue;
    }
    if (mode === 'up') {
      out[dstOff] = 2;
      for (let x = 0; x < stride; x++) {
        const b = y > 0 ? rgb[prevOff + x] : 0;
        out[dstOff + 1 + x] = (rgb[rowOff + x] - b) & 0xff;
      }
      continue;
    }
    if (mode === 'avg') {
      out[dstOff] = 3;
      for (let x = 0; x < stride; x++) {
        const a = x >= 3 ? rgb[rowOff + x - 3] : 0;
        const b = y > 0 ? rgb[prevOff + x] : 0;
        out[dstOff + 1 + x] = (rgb[rowOff + x] - ((a + b) >> 1)) & 0xff;
      }
      continue;
    }
    if (mode === 'paeth') {
      out[dstOff] = 4;
      for (let x = 0; x < stride; x++) {
        const a = x >= 3 ? rgb[rowOff + x - 3] : 0;
        const b = y > 0 ? rgb[prevOff + x] : 0;
        const c = x >= 3 && y > 0 ? rgb[prevOff + x - 3] : 0;
        out[dstOff + 1 + x] = (rgb[rowOff + x] - predictPaeth(a, b, c)) & 0xff;
      }
      continue;
    }

    const cands = rowCands!;
    const sums = [0, 0, 0, 0, 0];
    for (let x = 0; x < stride; x++) {
      const raw = rgb[rowOff + x];
      const a = x >= 3 ? rgb[rowOff + x - 3] : 0;
      const b = y > 0 ? rgb[prevOff + x] : 0;
      const c = x >= 3 && y > 0 ? rgb[prevOff + x - 3] : 0;

      const f0 = raw;
      const f1 = (raw - a) & 0xff;
      const f2 = (raw - b) & 0xff;
      const f3 = (raw - ((a + b) >> 1)) & 0xff;
      const f4 = (raw - predictPaeth(a, b, c)) & 0xff;

      cands[0][x] = f0;
      cands[1][x] = f1;
      cands[2][x] = f2;
      cands[3][x] = f3;
      cands[4][x] = f4;

      sums[0] += f0 < 128 ? f0 : 256 - f0;
      sums[1] += f1 < 128 ? f1 : 256 - f1;
      sums[2] += f2 < 128 ? f2 : 256 - f2;
      sums[3] += f3 < 128 ? f3 : 256 - f3;
      sums[4] += f4 < 128 ? f4 : 256 - f4;
    }
    let bestMode = 0;
    let bestCost = sums[0];
    for (let m = 1; m < 5; m++) {
      if (sums[m] < bestCost) {
        bestCost = sums[m];
        bestMode = m;
      }
    }
    out[dstOff] = bestMode;
    out.set(cands[bestMode], dstOff + 1);
  }
  return out;
}

function encodeLosslessPng24(rgb: Uint8Array, w: number, h: number): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // 8-bit RGB
  ihdr[9] = 2; // Truecolor
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const trials: ReadonlyArray<{ mode: ScanFilterMode; memLevel: number; strategy: number }> = [
    { mode: 'none', memLevel: 8, strategy: zlib.constants.Z_DEFAULT_STRATEGY },
    { mode: 'none', memLevel: 9, strategy: zlib.constants.Z_FILTERED },
    { mode: 'sub', memLevel: 9, strategy: zlib.constants.Z_DEFAULT_STRATEGY },
    { mode: 'up', memLevel: 9, strategy: zlib.constants.Z_DEFAULT_STRATEGY },
    { mode: 'avg', memLevel: 9, strategy: zlib.constants.Z_FILTERED },
    { mode: 'paeth', memLevel: 9, strategy: zlib.constants.Z_FILTERED },
    { mode: 'minSum', memLevel: 9, strategy: zlib.constants.Z_DEFAULT_STRATEGY },
    { mode: 'minSum', memLevel: 8, strategy: zlib.constants.Z_FILTERED },
    { mode: 'sub', memLevel: 9, strategy: zlib.constants.Z_RLE },
  ];

  const cache = new Map<ScanFilterMode, Uint8Array>();
  let smallest: Buffer | null = null;
  for (const trial of trials) {
    let scan = cache.get(trial.mode);
    if (!scan) {
      scan = filterRgbScanlines(rgb, w, h, trial.mode);
      cache.set(trial.mode, scan);
    }
    const deflated = zlib.deflateSync(scan, {
      level: 9,
      memLevel: trial.memLevel,
      strategy: trial.strategy,
    });
    if (smallest === null || deflated.length < smallest.length) {
      smallest = deflated;
    }
  }

  return Buffer.concat([
    sig,
    packPngChunk('IHDR', ihdr),
    packPngChunk('IDAT', smallest!),
    packPngChunk('IEND', new Uint8Array(0)),
  ]);
}

// ============================================================================
// SECTION H — ENTRYPOINT, ALPHABET PROOF MODE & SELF-AUDIT
// ============================================================================

function runBuild(): void {
  if (process.env.ALPHABET_STRIP === '1') {
    const stripDir = process.env.MAKEFUN_OUTPUT_DIR || '/home/hatch/workspace/makefun/work/news-image-20261128-rev2';
    fs.mkdirSync(stripDir, { recursive: true });
    const stripPath = path.join(stripDir, 'alphabet-strip.png');
    const stripBuf = renderAlphabetProofSheet();
    fs.writeFileSync(stripPath, stripBuf);
    console.log(`ALPHABET_STRIP ${stripPath} | ${stripBuf.length} bytes | unsupported=${TEXT_AUDIT.unsupportedChars}`);
    if (TEXT_AUDIT.unsupportedChars > 0) {
      throw new Error(`Alphabet strip hit unsupported chars: ${TEXT_AUDIT.unsupportedChars}`);
    }
    return;
  }

  const stats = auditEditionStats();
  const surf = new RasterSurface(PAGE_W, PAGE_H, THEME.paper);

  composeMasthead(surf, stats);
  composeNumbersBar(surf);
  composeHeroTriptych(surf);
  composeMapAndDateGate(surf, stats);
  composeIllustratedGrid(surf, stats);
  composeWireGrid(surf, stats);
  composeUtcStrip(surf);
  composeBottomDigest(surf);
  composeFooter(surf, stats);

  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'entry.png');
  const pngBuf = encodeLosslessPng24(surf.pixels, PAGE_W, PAGE_H);
  fs.writeFileSync(outPath, pngBuf);

  const regionSummary = REGIONS_LIST.map((r) => `${r.key}=${stats.regionCounts.get(r.key)}`).join(' ');
  const beatSummary = BEATS_LIST.map((b) => `${b.key}=${stats.beatCounts.get(b.key)}`).join(' ');
  console.log(`RENDERED ${outPath} | ${PAGE_W}x${PAGE_H} RGB8 | ${pngBuf.length} bytes (${(pngBuf.length / 1024).toFixed(1)} KiB)`);
  console.log(
    `COUNTS: stories=${stats.totalStories} regions=${REGIONS_LIST.length} scenes=${stats.sceneCount} beats=${BEATS_LIST.length} maxBeat=${stats.maxBeatPct.toFixed(1)}% official=${stats.badgeCounts.OFFICIAL} confirmed=${stats.badgeCounts.CONFIRMED} reported=${stats.badgeCounts.REPORTED} claim=${stats.badgeCounts.CLAIM} unverified=0 clipped=${TEXT_AUDIT.clippedBoxes} unsupported=${TEXT_AUDIT.unsupportedChars}`,
  );
  console.log(`REGIONS: ${regionSummary}`);
  console.log(`BEATS: ${beatSummary}`);
  if (TEXT_AUDIT.clipLog.length > 0) {
    console.log(`CLIP_LOG:\n${TEXT_AUDIT.clipLog.join('\n')}`);
  }
  if (pngBuf.length > 1048576) {
    throw new Error(`PNG size ${pngBuf.length} exceeds 1 MiB ceiling!`);
  }
  if (TEXT_AUDIT.clippedBoxes > 0 || TEXT_AUDIT.unsupportedChars > 0) {
    throw new Error(`Audit failed: clipped=${TEXT_AUDIT.clippedBoxes}, unsupported=${TEXT_AUDIT.unsupportedChars}`);
  }
}

runBuild();
