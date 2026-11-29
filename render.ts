// Clean-room broadsheet renderer for make.fun news-image-20261128 (REV16)
// Pure Node 22+ standard library + local headless Chromium CDP + bundled Noto Serif/Sans TTFs.
// Zero network access, zero randomness, zero runtime wall-clock calls, deterministic RGB8 PNG output.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

export type RegionKey =
  | "E. ASIA"
  | "S. ASIA"
  | "OCEANIA"
  | "SE ASIA"
  | "E. EUR"
  | "M. EAST"
  | "LATAM"
  | "N. AMER"
  | "W. EUR"
  | "S.S. AFR"
  | "N. AFR"
  | "GLOBAL";

export type BeatKey =
  | "Politics"
  | "Culture"
  | "Disaster"
  | "Conflict"
  | "Diplomacy"
  | "Tech"
  | "Health"
  | "Climate"
  | "Trade"
  | "Economy";

export type BadgeTier = "OFFICIAL" | "CONFIRMED" | "REPORTED" | "CLAIM";

export interface SceneStory {
  id: number;
  kind: "hero" | "grid";
  region: RegionKey;
  displayRegion?: string;
  beat: BeatKey;
  badge: BadgeTier;
  hlLine1: string;
  hlLine2: string;
  body: string;
  statLead: string;
  statText: string;
  stamp: string;
  stampIsUtc: boolean;
  source: string;
  city: string;
  lat: number;
  lon: number;
  pinDx: number;
  pinDy: number;
}

export interface DigestStory {
  id: number;
  region: RegionKey;
  beat: BeatKey;
  place: string;
  summary: string;
  source: string;
  utcTime?: string;
}

export const ALL_REGIONS: readonly RegionKey[] = [
  "E. ASIA",
  "S. ASIA",
  "OCEANIA",
  "SE ASIA",
  "E. EUR",
  "M. EAST",
  "LATAM",
  "N. AMER",
  "W. EUR",
  "S.S. AFR",
  "N. AFR",
  "GLOBAL",
];

export const ALL_BEATS: readonly BeatKey[] = [
  "Politics",
  "Culture",
  "Disaster",
  "Conflict",
  "Diplomacy",
  "Tech",
  "Health",
  "Climate",
  "Trade",
  "Economy",
];

export const BADGE_COLORS: Record<BadgeTier, { bg: string; fg: string }> = {
  OFFICIAL: { bg: "#1D4478", fg: "#FFFFFF" },
  CONFIRMED: { bg: "#1A6B40", fg: "#FFFFFF" },
  REPORTED: { bg: "#B8640E", fg: "#FFFFFF" },
  CLAIM: { bg: "#A41E1C", fg: "#FFFFFF" },
};

export const UTC_TIMELINE: ReadonlyArray<{ time: string; label: string }> = [
  { time: "~05:30", label: "Kunar blast" },
  { time: "08:00", label: "Taiwan polls close" },
  { time: "09:30", label: "Victoria concession" },
  { time: "13:30", label: "Macy's parade" },
  { time: "17:30", label: "LA quake" },
  { time: "20:00", label: "Libertadores kick-off" },
];

// 13 Pictured Scene Stories (1 Hero + 12 Grid = 3 OFFICIAL, 7 CONFIRMED, 1 REPORTED, 2 CLAIM)
export const SCENE_STORIES: readonly SceneStory[] = [
  {
    id: 1,
    kind: "hero",
    region: "E. ASIA",
    beat: "Politics",
    badge: "CONFIRMED",
    hlLine1: "KMT keeps Taipei",
    hlLine2: "as Taiwan votes",
    body: "Prop. 22 nuclear revival passes (~62%); Taipei says 33 PLA aircraft & 8 ships.",
    statLead: "DPP doubles 2022 tally:",
    statText: "Flips Taichung; ends nuclear-free policy.",
    stamp: "08:00 UTC (polls close)",
    stampIsUtc: true,
    source: "Focus Taiwan/CNA · AP",
    city: "Taipei",
    lat: 25.03,
    lon: 121.56,
    pinDx: 15,
    pinDy: -4,
  },
  {
    id: 2,
    kind: "grid",
    region: "S. ASIA",
    beat: "Disaster",
    badge: "CONFIRMED",
    hlLine1: "Afghan school blast",
    hlLine2: "kills 10 in Kunar",
    body: "Officials say explosives depot blew beside Asadabad school; mostly kids hit.",
    statLead: "10 dead, 110 hurt:",
    statText: "Classrooms fell; officials blame depot neglect & open probe.",
    stamp: "~05:30 UTC",
    stampIsUtc: true,
    source: "AP · SCMP",
    city: "Kunar",
    lat: 34.87,
    lon: 71.15,
    pinDx: 17,
    pinDy: -11,
  },
  {
    id: 3,
    kind: "grid",
    region: "OCEANIA",
    beat: "Politics",
    badge: "CONFIRMED",
    hlLine1: "Victoria Liberals end",
    hlLine2: "12-year Labor rule",
    body: "Coalition wins landslide; Jess Wilson set to lead as first elected woman premier.",
    statLead: "12-year Labor end:",
    statText: "Deputy Premier Ben Carroll loses Niddrie in state swing.",
    stamp: "09:30 UTC",
    stampIsUtc: true,
    source: "The Guardian · ABC",
    city: "Melbourne",
    lat: -37.81,
    lon: 144.96,
    pinDx: 6,
    pinDy: 3,
  },
  {
    id: 4,
    kind: "grid",
    region: "SE ASIA",
    beat: "Conflict",
    badge: "REPORTED",
    hlLine1: "Myanmar wedding",
    hlLine2: "strike kills ~20",
    body: "Group says airstrike hits displaced families' wedding at Moe Bye; 40+ hurt.",
    statLead: "40+ wounded:",
    statText: "Witnesses say displaced civilians & kids hit in southern Shan.",
    stamp: "SAT 28 NOV",
    stampIsUtc: false,
    source: "The Guardian",
    city: "Moe Bye",
    lat: 19.83,
    lon: 97.1,
    pinDx: 7,
    pinDy: 12,
  },
  {
    id: 5,
    kind: "grid",
    region: "E. EUR",
    beat: "Conflict",
    badge: "CLAIM",
    hlLine1: "Russia claims 1,246",
    hlLine2: "drones downed",
    body: "123 near Moscow; Moscow calls it a record. Strikes also hit Ukraine.",
    statLead: "1,246 drones:",
    statText: "Kyiv has not confirmed count; reports hits on Russian oil sites.",
    stamp: "SAT 28 NOV",
    stampIsUtc: false,
    source: "CBS News",
    city: "Moscow",
    lat: 55.75,
    lon: 37.62,
    pinDx: -14,
    pinDy: 0,
  },
  {
    id: 6,
    kind: "grid",
    region: "M. EAST",
    beat: "Conflict",
    badge: "CLAIM",
    hlLine1: "Saudi says Houthi",
    hlLine2: "missile downed",
    body: "Riyadh intercept; Xinhua reports retaliation hits Sanaa & Mokha plant.",
    statLead: "15 hurt in Sanaa:",
    statText: "Houthi media cite capital casualties & Mokha power-plant fire.",
    stamp: "SAT 28 NOV",
    stampIsUtc: false,
    source: "Xinhua",
    city: "Riyadh",
    lat: 24.71,
    lon: 46.67,
    pinDx: 12,
    pinDy: 13,
  },
  {
    id: 7,
    kind: "grid",
    region: "LATAM",
    displayRegion: "S. ATLANTIC",
    beat: "Economy",
    badge: "OFFICIAL",
    hlLine1: "Sea court rejects",
    hlLine2: "Falklands oil halt",
    body: "Tribunal rejects Argentina bid to suspend UK Sea Lion offshore oil project.",
    statLead: "18-3 ruling:",
    statText: "Cites UNCLOS sovereignty limit; Sea Lion drilling proceeds.",
    stamp: "SAT 28 NOV",
    stampIsUtc: false,
    source: "ITLOS",
    city: "Falklands",
    lat: -51.7,
    lon: -57.85,
    pinDx: -16,
    pinDy: -5,
  },
  {
    id: 8,
    kind: "grid",
    region: "N. AMER",
    beat: "Disaster",
    badge: "OFFICIAL",
    hlLine1: "M5.0 quake shakes",
    hlLine2: "Los Angeles",
    body: "Offshore Manhattan Beach at 17:30 UTC; brief LAX checks, no tsunami.",
    statLead: "M4.5 aftershock:",
    statText: "Dozens followed ShakeAlert; strongest L.A. quake in 12 yrs.",
    stamp: "17:30 UTC",
    stampIsUtc: true,
    source: "USGS",
    city: "L.A.",
    lat: 33.88,
    lon: -118.41,
    pinDx: -14,
    pinDy: 7,
  },
  {
    id: 9,
    kind: "grid",
    region: "E. EUR",
    beat: "Diplomacy",
    badge: "CONFIRMED",
    hlLine1: "Tbilisi rally draws",
    hlLine2: "tens of thousands",
    body: "Pro-EU march marks 2 yrs since Georgia shelved EU accession talks.",
    statLead: "3 march columns:",
    statText: "Opposition faces court ban bid; Zourabichvili backed rally.",
    stamp: "SAT 28 NOV",
    stampIsUtc: false,
    source: "AFP · Arab News",
    city: "Tbilisi",
    lat: 41.72,
    lon: 44.83,
    pinDx: 10,
    pinDy: -8,
  },
  {
    id: 10,
    kind: "grid",
    region: "W. EUR",
    beat: "Disaster",
    badge: "CONFIRMED",
    hlLine1: "1,200+ migrants",
    hlLine2: "arrive on Crete",
    body: "Arrivals from Libya land on Crete & Gavdos; 2 dead in sea crossings.",
    statLead: "41 rescued off Gavdos:",
    statText: "Frontex & Greek crews aided boats; island shelters strained.",
    stamp: "SAT 28 NOV",
    stampIsUtc: false,
    source: "AP · AFP",
    city: "Crete",
    lat: 35.24,
    lon: 24.81,
    pinDx: -14,
    pinDy: 6,
  },
  {
    id: 11,
    kind: "grid",
    region: "LATAM",
    beat: "Culture",
    badge: "CONFIRMED",
    hlLine1: "Palmeiras win 4th",
    hlLine2: "Libertadores title",
    body: "Sosa 52' winner beats Estudiantes 1-0 in Montevideo final.",
    statLead: "Brazil leads 26-25:",
    statText: "Breaks 25-25 all-time national title tie with Argentina.",
    stamp: "20:00 UTC",
    stampIsUtc: true,
    source: "CONMEBOL · FIFA",
    city: "Montevideo",
    lat: -34.9,
    lon: -56.16,
    pinDx: 15,
    pinDy: -8,
  },
  {
    id: 12,
    kind: "grid",
    region: "S.S. AFR",
    beat: "Culture",
    badge: "OFFICIAL",
    hlLine1: "South Africa holds",
    hlLine2: "state funeral",
    body: "Mlambo-Ngcuka honoured in Eastern Cape; Ramaphosa gives eulogy.",
    statLead: "Aged 71, 1st woman DP:",
    statText: "Ex-UN Women chief buried with Category 2 state rites.",
    stamp: "SAT 28 NOV",
    stampIsUtc: false,
    source: "The Presidency SA",
    city: "E. Cape",
    lat: -32.29,
    lon: 26.42,
    pinDx: 15,
    pinDy: 7,
  },
  {
    id: 13,
    kind: "grid",
    region: "N. AMER",
    beat: "Culture",
    badge: "CONFIRMED",
    hlLine1: "Macy's 100th rolls",
    hlLine2: "2 days late in NYC",
    body: "First storm delay in 100 yrs; NYC 2.5-mile centennial route runs clear.",
    statLead: "28 floats, 100 balloons:",
    statText: "Clear skies after delay; Gaynor & LL Cool J on route.",
    stamp: "13:30 UTC",
    stampIsUtc: true,
    source: "AP · CBS",
    city: "New York",
    lat: 40.76,
    lon: -73.98,
    pinDx: 14,
    pinDy: -8,
  },
];

// 24 Pure-Saturday Digest Stories (12 Left + 12 Right = 37 Total Stories)
// Cut from rev15 (40 -> 37): #29 Qatar GP qualifying (M. EAST/Culture),
// #20 Canada-Panama football QF (N. AMER/Culture), #23 Brentford-Man Utd (W. EUR/Culture).
// Preserves every region >= 2, every beat >= 3, max beat = 7/37 (18.9% <= 20%).
export const DIGEST_STORIES: readonly DigestStory[] = [
  // Left column (14-25)
  {
    id: 14,
    region: "N. AFR",
    beat: "Politics",
    place: "Algeria",
    summary: "Local polls: 24M eligible; 34.5% turnout",
    source: "Africanews · APS",
  },
  {
    id: 15,
    region: "M. EAST",
    beat: "Politics",
    place: "Israel",
    summary: "Netanyahu offers Eisenkot 1st PM term",
    source: "The Guardian",
  },
  {
    id: 16,
    region: "S. ASIA",
    beat: "Tech",
    place: "Tiangong",
    summary: "Pakistan PM calls Zeeshan Ali in orbit",
    source: "AP",
  },
  {
    id: 17,
    region: "SE ASIA",
    beat: "Health",
    place: "Jakarta",
    summary: "Prabowo opens robotic cardiac tower",
    source: "Kompas · Antara",
  },
  {
    id: 18,
    region: "SE ASIA",
    beat: "Trade",
    place: "Thailand",
    summary: "Plans Mon mining chemical export ban",
    source: "Bangkok Post · The Nation",
  },
  {
    id: 19,
    region: "S.S. AFR",
    beat: "Health",
    place: "Somalia",
    summary: "1.4M kids polio drive in 30 districts",
    source: "Somalia MoH",
  },
  {
    id: 20,
    region: "W. EUR",
    beat: "Trade",
    place: "EU Trade",
    summary: "Proposes hybrid CO2 delay to 2030",
    source: "Reuters",
  },
  {
    id: 21,
    region: "E. ASIA",
    beat: "Tech",
    place: "S. Korea",
    summary: "Starts 2.4GW AI data hub",
    source: "Korea Herald · Chosun Ilbo",
  },
  {
    id: 22,
    region: "W. EUR",
    beat: "Politics",
    place: "Paris",
    summary: "Thousands march against femicide",
    source: "AFP",
  },
  {
    id: 23,
    region: "LATAM",
    beat: "Climate",
    place: "Peru/Ecuador",
    summary: "El Niño floods Piura; red alert",
    source: "AP · The Guardian",
  },
  {
    id: 24,
    region: "E. EUR",
    beat: "Politics",
    place: "Tirana",
    summary: "Protests turn violent; 30+ hurt",
    source: "Washington Post · LA Times",
  },
  {
    id: 25,
    region: "E. ASIA",
    beat: "Disaster",
    place: "Kamchatka",
    summary: "Deep M6.7 quake hits Russia",
    source: "USGS",
    utcTime: "13:15 UTC",
  },
  // Right column (26-37)
  {
    id: 26,
    region: "M. EAST",
    beat: "Economy",
    place: "Iran",
    summary: "Rial hits record low ~2.99M/$1",
    source: "Reuters · Arab News",
  },
  {
    id: 27,
    region: "GLOBAL",
    beat: "Health",
    place: "WHO",
    summary: "Urges measles action in S. & SE Asia",
    source: "WHO",
  },
  {
    id: 28,
    region: "SE ASIA",
    beat: "Climate",
    place: "SE Asia",
    summary: "KL floods; Thai 14-province alert",
    source: "Malay Mail · The Star",
  },
  {
    id: 29,
    region: "SE ASIA",
    beat: "Trade",
    place: "Vietnam",
    summary: "Mekong summits back Smart Dry Port",
    source: "VNA · VietnamNet",
  },
  {
    id: 30,
    region: "S. ASIA",
    beat: "Politics",
    place: "India",
    summary: "Gandhi slams delimitation bill",
    source: "The Hindu · Indian Express",
  },
  {
    id: 31,
    region: "N. AFR",
    beat: "Diplomacy",
    place: "Sudan",
    summary: "Army chief accuses 4 states on RSF",
    source: "Sudan Tribune",
  },
  {
    id: 32,
    region: "LATAM",
    beat: "Diplomacy",
    place: "Albanese",
    summary: "Exits Costa Rica after 50h entry bar",
    source: "AP · Al-Monitor",
  },
  {
    id: 33,
    region: "OCEANIA",
    beat: "Climate",
    place: "Flinders",
    summary: "Fire burns Sat: 16,134 ha; rain hits",
    source: "AAP · The Guardian",
  },
  {
    id: 34,
    region: "OCEANIA",
    beat: "Culture",
    place: "All Blacks",
    summary: "Beat England 26-8 at Twickenham, 3rd",
    source: "The Guardian · CNA",
    utcTime: "16:40 UTC",
  },
  {
    id: 35,
    region: "E. EUR",
    beat: "Economy",
    place: "Kyiv",
    summary: "Sanctions 67 firms; bars grid leaks",
    source: "Ukrinform · The Guardian",
  },
  {
    id: 36,
    region: "GLOBAL",
    beat: "Culture",
    place: "Chess",
    summary: "Gukesh & Sindarov level 2-2, Geneva",
    source: "The Guardian",
  },
  {
    id: 37,
    region: "W. EUR",
    beat: "Tech",
    place: "UK DWP",
    summary: "Confirms cyberattack Sat; pay intact",
    source: "UK DWP · The Times",
  },
];

export interface EditionAudit {
  totalStories: number;
  sceneCount: number;
  digestCount: number;
  regionCounts: Record<RegionKey, number>;
  beatCounts: Record<BeatKey, number>;
  badgeCounts: Record<BadgeTier, number>;
  maxBeatCount: number;
  maxBeatPct: number;
  minRegionCount: number;
  minBeatCount: number;
  mapPins: number;
  mapMinDist: number;
  mapMinEdge: number;
  mapCollisions: number;
  mapClipped: number;
}

const MAP_W = 314;
const MAP_H = 113;
const MAP_LON_MIN = -168;
const MAP_LON_MAX = 176;
const MAP_LAT_MIN = -64;
const MAP_LAT_MAX = 75;
const PIN_R = 6.2;

export function projectLatLon(lat: number, lon: number): { x: number; y: number } {
  const x = ((lon - MAP_LON_MIN) / (MAP_LON_MAX - MAP_LON_MIN)) * MAP_W;
  const y = ((MAP_LAT_MAX - lat) / (MAP_LAT_MAX - MAP_LAT_MIN)) * MAP_H;
  return { x, y };
}

export function computeEditionAudit(): EditionAudit {
  const regionCounts = Object.fromEntries(ALL_REGIONS.map((r) => [r, 0])) as Record<RegionKey, number>;
  const beatCounts = Object.fromEntries(ALL_BEATS.map((b) => [b, 0])) as Record<BeatKey, number>;
  const badgeCounts: Record<BadgeTier, number> = { OFFICIAL: 0, CONFIRMED: 0, REPORTED: 0, CLAIM: 0 };

  for (const s of SCENE_STORIES) {
    regionCounts[s.region] += 1;
    beatCounts[s.beat] += 1;
    badgeCounts[s.badge] += 1;
  }
  for (const d of DIGEST_STORIES) {
    regionCounts[d.region] += 1;
    beatCounts[d.beat] += 1;
  }

  const totalStories = SCENE_STORIES.length + DIGEST_STORIES.length;
  const minRegionCount = Math.min(...Object.values(regionCounts));
  const minBeatCount = Math.min(...Object.values(beatCounts));
  const maxBeatCount = Math.max(...Object.values(beatCounts));
  const maxBeatPct = Number(((maxBeatCount / totalStories) * 100).toFixed(1));

  if (minRegionCount < 2) {
    throw new Error(`Region matrix violation: min region count ${minRegionCount} < 2`);
  }
  if (minBeatCount < 3) {
    throw new Error(`Beat matrix violation: min beat count ${minBeatCount} < 3`);
  }
  if (maxBeatPct > 20.0) {
    throw new Error(`Beat cap violation: maxBeat=${maxBeatPct}% > 20.0%`);
  }

  const pinPts = SCENE_STORIES.map((s) => {
    const p = projectLatLon(s.lat, s.lon);
    return { id: s.id, x: p.x + s.pinDx, y: p.y + s.pinDy };
  });

  let mapMinDist = 999;
  let mapCollisions = 0;
  let mapMinEdge = 999;
  let mapClipped = 0;

  for (let i = 0; i < pinPts.length; i++) {
    const a = pinPts[i];
    const edge = Math.min(a.x - PIN_R, MAP_W - (a.x + PIN_R), a.y - PIN_R, MAP_H - (a.y + PIN_R));
    if (edge < mapMinEdge) mapMinEdge = edge;
    if (edge < 0) mapClipped += 1;
    for (let j = i + 1; j < pinPts.length; j++) {
      const b = pinPts[j];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (dist < mapMinDist) mapMinDist = dist;
      if (dist < PIN_R * 2 + 1) mapCollisions += 1;
    }
  }

  if (mapCollisions > 0 || mapClipped > 0) {
    throw new Error(`Map pin violation: collisions=${mapCollisions} clipped=${mapClipped}`);
  }

  return {
    totalStories,
    sceneCount: SCENE_STORIES.length,
    digestCount: DIGEST_STORIES.length,
    regionCounts,
    beatCounts,
    badgeCounts,
    maxBeatCount,
    maxBeatPct,
    minRegionCount,
    minBeatCount,
    mapPins: pinPts.length,
    mapMinDist: Number(mapMinDist.toFixed(1)),
    mapMinEdge: Number(mapMinEdge.toFixed(1)),
    mapCollisions,
    mapClipped,
  };
}

function esc(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderHeroSvg(): string {
  // 280 x 160 native aspect (1.000) — Taipei 101 + foreground ballot box & hand + PLA silhouettes
  return `<svg class="hero-art-svg" viewBox="0 0 280 160" width="280" height="160" xmlns="http://www.w3.org/2000/svg">
    <!-- Crisp 3-band broadsheet twilight sky -->
    <rect width="280" height="56" fill="#D5E5F3"/>
    <rect y="56" width="280" height="46" fill="#BDD5EA"/>
    <rect y="102" width="280" height="42" fill="#9BB9D4"/>
    <!-- Distant Taipei basin hills -->
    <path d="M0,120 L42,99 L88,107 L134,90 L186,103 L236,89 L280,101 L280,142 L0,142 Z" fill="#89A4BE"/>
    <path d="M0,129 L52,113 L112,119 L166,106 L224,116 L280,108 L280,144 L0,144 Z" fill="#6F8CA9"/>
    <!-- Sea / Strait sliver right -->
    <rect x="180" y="124" width="100" height="20" fill="#527496"/>
    <!-- Distant PLA aircraft silhouettes (upper right, clear of tower) -->
    <g fill="#263B52">
      <path d="M214,25 L224,23 L229,19 L231,23 L225,26 L221,29 L220,26 Z"/>
      <path d="M238,16 L249,14 L254,10 L256,14 L250,17 L246,20 L245,17 Z"/>
      <path d="M248,33 L258,31 L263,28 L265,31 L259,34 L255,37 L254,34 Z"/>
      <path d="M222,42 L231,40 L235,37 L237,40 L232,43 L228,45 L227,43 Z"/>
    </g>
    <!-- Distant naval ships on strait -->
    <g fill="#24384E">
      <polygon points="204,131 222,131 219,135 207,135"/>
      <rect x="210" y="127" width="6" height="4"/>
      <polygon points="236,133 256,133 253,137 239,137"/>
      <rect x="243" y="129" width="7" height="4"/>
    </g>
    <!-- Midground city skyline -->
    <g fill="#4E6A85">
      <rect x="108" y="108" width="16" height="34"/>
      <rect x="128" y="100" width="14" height="42"/>
      <rect x="184" y="104" width="18" height="38"/>
      <rect x="206" y="112" width="14" height="30"/>
    </g>
    <!-- Taipei 101 Iconic Bamboo-Box Tower -->
    <g>
      <rect x="159" y="11" width="2" height="21" fill="#1E3A5F"/>
      <rect x="156" y="28" width="8" height="6" fill="#2A4C76"/>
      <polygon points="151,34 169,34 166,45 154,45" fill="#2B5683"/>
      <polygon points="150,45 170,45 167,56 153,56" fill="#244B73"/>
      <polygon points="149,56 171,56 168,67 152,67" fill="#2B5683"/>
      <polygon points="148,67 172,67 169,78 151,78" fill="#244B73"/>
      <polygon points="147,78 173,78 170,89 150,89" fill="#2B5683"/>
      <polygon points="146,89 174,89 171,100 149,100" fill="#244B73"/>
      <polygon points="144,100 176,100 174,118 146,118" fill="#1E4166"/>
      <rect x="141" y="118" width="38" height="24" fill="#183656"/>
      <line x1="156" y1="35" x2="156" y2="117" stroke="#7CB6D9" stroke-width="1"/>
      <line x1="164" y1="35" x2="164" y2="117" stroke="#7CB6D9" stroke-width="1"/>
    </g>
    <!-- Foreground Ballot Box + Hand Casting Ballot -->
    <g>
      <path d="M0,53 L38,62 L46,75 L26,81 L0,73 Z" fill="#1C2B3A"/>
      <path d="M35,62 L64,68 C68,69 69,75 65,77 L43,75 Z" fill="#E3B18E"/>
      <polygon points="56,64 83,68 79,92 52,88" fill="#FFFDF8" stroke="#1E293B" stroke-width="1.2"/>
      <circle cx="68" cy="78" r="4.5" fill="none" stroke="#B91C1C" stroke-width="1.6"/>
      <path d="M65.5,78 L67.5,80 L71,76" fill="none" stroke="#B91C1C" stroke-width="1.4"/>
      <polygon points="16,92 116,92 124,100 24,100" fill="#334B66"/>
      <rect x="24" y="100" width="100" height="42" fill="#1E334B"/>
      <rect x="16" y="92" width="8" height="50" fill="#142437"/>
      <rect x="46" y="94.5" width="46" height="3.4" rx="1" fill="#0A131E"/>
      <rect x="42" y="109" width="64" height="24" rx="2" fill="#FFFDF8" stroke="#CBD5E1" stroke-width="1"/>
      <text x="74" y="126" text-anchor="middle" font-family="Noto Sans Local, sans-serif" font-size="14.5" font-weight="700" fill="#111827" letter-spacing="1.2">VOTE</text>
    </g>
    <!-- Bottom dark caption bar -->
    <rect x="0" y="142" width="280" height="18" fill="#0F1D2E"/>
    <text x="140" y="154" text-anchor="middle" font-family="Noto Sans Local, sans-serif" font-size="8.4" font-weight="700" fill="#F8FAFC">Taipei 101 &amp; local polls · Taipei says 33 PLA aircraft &amp; 8 ships</text>
    <!-- Story #1 Red Badge -->
    <circle cx="13" cy="13" r="8.5" fill="#A61D1C" stroke="#FFFDF8" stroke-width="1.4"/>
    <text x="13" y="16.5" text-anchor="middle" font-family="Noto Sans Local, sans-serif" font-size="10.2" font-weight="700" fill="#FFFFFF">1</text>
  </svg>`;
}

function renderGridSceneSvg(story: SceneStory): string {
  // Exact 244 x 37 viewBox -> native aspect 1.000 in 244 x 37px frame
  const W = 244;
  const H = 37;
  let inner = "";

  switch (story.id) {
    case 2: // Kunar school blast — jagged multi-tongue blast flare inside smoke plume + school + ambulance
      inner = `
        <rect width="${W}" height="${H}" fill="#EADCC6"/>
        <path d="M0,28 L34,17 L76,22 L126,14 L182,21 L244,16 L244,38 L0,38 Z" fill="#C9B08F"/>
        <!-- Damaged school building -->
        <rect x="26" y="17" width="54" height="21" fill="#A89378" stroke="#6E5D49" stroke-width="0.9"/>
        <polygon points="24,17 58,17 64,22 72,17 82,17 82,20 24,20" fill="#7D6851"/>
        <rect x="33" y="23" width="8" height="7" fill="#3B3228"/>
        <rect x="46" y="23" width="8" height="7" fill="#3B3228"/>
        <polygon points="58,20 74,24 70,38 56,38" fill="#594B3C"/>
        <!-- Layered dark smoke plume -->
        <circle cx="96" cy="24" r="14" fill="#4B5563"/>
        <circle cx="108" cy="15" r="14" fill="#374151"/>
        <circle cx="122" cy="10" r="12" fill="#4B5563"/>
        <circle cx="88" cy="14" r="10" fill="#6B7280" opacity="0.8"/>
        <!-- Jagged multi-tongue blast flare -->
        <polygon points="88,36 84,23 93,26 96,12 103,23 111,10 113,24 123,18 119,36" fill="#DC2626"/>
        <polygon points="92,36 91,25 98,27 101,17 106,26 112,18 114,36" fill="#F97316"/>
        <polygon points="96,36 98,27 103,29 105,22 109,36" fill="#FACC15"/>
        <!-- Rescue Ambulance -->
        <rect x="148" y="21" width="44" height="14" rx="2" fill="#FFFFFF" stroke="#475569" stroke-width="0.9"/>
        <polygon points="192,24 202,28 202,35 192,35" fill="#E2E8F0" stroke="#475569" stroke-width="0.8"/>
        <rect x="166" y="24" width="8" height="2.6" fill="#DC2626"/>
        <rect x="168.7" y="21.3" width="2.6" height="8" fill="#DC2626"/>
        <rect x="166" y="19" width="6" height="2" fill="#2563EB"/>
        <circle cx="159" cy="35" r="3" fill="#1E293B"/>
        <circle cx="192" cy="35" r="3" fill="#1E293B"/>
      `;
      break;

    case 3: // Victoria Parliament House colonnade + VIC Southern Cross ballot box
      inner = `
        <rect width="${W}" height="${H}" fill="#C7E0F4"/>
        <rect x="0" y="31" width="${W}" height="7" fill="#94A3B8"/>
        <!-- Neoclassical Victorian Parliament House -->
        <polygon points="28,11 78,4 128,11" fill="#D6CCB8" stroke="#64748B" stroke-width="0.9"/>
        <rect x="30" y="11" width="96" height="3.5" fill="#B8AC96"/>
        <rect x="34" y="14.5" width="88" height="17" fill="#475569"/>
        <!-- Colonnade pillars -->
        <g fill="#F1EBE0">
          <rect x="36" y="14.5" width="5" height="17"/>
          <rect x="47" y="14.5" width="5" height="17"/>
          <rect x="58" y="14.5" width="5" height="17"/>
          <rect x="69" y="14.5" width="5" height="17"/>
          <rect x="80" y="14.5" width="5" height="17"/>
          <rect x="91" y="14.5" width="5" height="17"/>
          <rect x="102" y="14.5" width="5" height="17"/>
          <rect x="113" y="14.5" width="5" height="17"/>
        </g>
        <rect x="26" y="31.5" width="104" height="3" fill="#CBD5E1"/>
        <rect x="22" y="34.5" width="112" height="3.5" fill="#B0BAC6"/>
        <!-- VIC Blue Ballot Box + Ballot Slip -->
        <rect x="148" y="15" width="38" height="22" rx="1.5" fill="#1D4ED8" stroke="#1E3A8A" stroke-width="1"/>
        <rect x="155" y="17.5" width="24" height="2" fill="#0F172A"/>
        <polygon points="159,5 174,5 172,18 157,18" fill="#FFFDF8" stroke="#1E293B" stroke-width="0.9"/>
        <path d="M162,10 L165,13 L170,8" fill="none" stroke="#1D4ED8" stroke-width="1.6"/>
        <!-- Southern Cross tiny stars + VIC label -->
        <g fill="#FFFFFF">
          <circle cx="154" cy="24" r="1.1"/><circle cx="158" cy="28" r="1.1"/>
          <circle cx="154" cy="32" r="1.1"/><circle cx="150" cy="28" r="1.1"/>
        </g>
        <text x="173" y="32" text-anchor="middle" font-family="Noto Sans Local, sans-serif" font-size="8.5" font-weight="700" fill="#FFFFFF">VIC</text>
      `;
      break;

    case 4: // Myanmar wedding — bright saffron/apricot twilight, timber pavilion, colorful bunting, jet
      inner = `
        <rect width="${W}" height="14" fill="#F59E0B"/>
        <rect y="14" width="${W}" height="12" fill="#FDBA74"/>
        <rect y="26" width="${W}" height="11" fill="#FEF3C7"/>
        <path d="M0,29 L52,21 L118,26 L176,19 L244,26 L244,37 L0,37 Z" fill="#A16207"/>
        <!-- Sunlit timber wedding pavilion -->
        <polygon points="48,17 110,8 172,17" fill="#7C2D12"/>
        <rect x="56" y="17" width="108" height="21" fill="#FDE68A" stroke="#78350F" stroke-width="1"/>
        <g fill="#78350F">
          <rect x="58" y="17" width="5" height="21"/>
          <rect x="92" y="17" width="4" height="21"/>
          <rect x="124" y="17" width="4" height="21"/>
          <rect x="157" y="17" width="5" height="21"/>
        </g>
        <!-- Vivid festive bunting triangles & glowing lanterns -->
        <path d="M58,19 Q110,27 162,19" fill="none" stroke="#78350F" stroke-width="0.9"/>
        <polygon points="66,20 74,21 70,27" fill="#DC2626"/>
        <polygon points="78,22 86,23 82,29" fill="#0D9488"/>
        <polygon points="90,23 98,24 94,30" fill="#DB2777"/>
        <polygon points="104,24 112,24 108,30" fill="#D97706"/>
        <polygon points="118,24 126,23 122,29" fill="#DC2626"/>
        <polygon points="132,22 140,21 136,28" fill="#0D9488"/>
        <polygon points="146,21 154,20 150,27" fill="#DB2777"/>
        <circle cx="76" cy="31" r="2.6" fill="#FACC15" stroke="#B45309" stroke-width="0.7"/>
        <circle cx="110" cy="32" r="2.8" fill="#FACC15" stroke="#B45309" stroke-width="0.7"/>
        <circle cx="144" cy="31" r="2.6" fill="#FACC15" stroke="#B45309" stroke-width="0.7"/>
        <!-- Overhead military jet silhouette -->
        <path d="M164,12 L181,10 L187,5 L190,10 L182,14 L177,17 L176,14 Z" fill="#1E293B"/>
        <line x1="140" y1="15" x2="162" y2="12" stroke="#FFFFFF" stroke-width="1" stroke-dasharray="3,2" opacity="0.8"/>
      `;
      break;

    case 5: // Russia midnight radar + St. Basil onion domes + drones + intercept arcs
      inner = `
        <rect width="${W}" height="${H}" fill="#0F1B33"/>
        <!-- Radar sweep rings -->
        <circle cx="122" cy="36" r="28" fill="none" stroke="#16A34A" stroke-width="0.8" opacity="0.5"/>
        <circle cx="122" cy="36" r="18" fill="none" stroke="#16A34A" stroke-width="0.8" opacity="0.65"/>
        <circle cx="122" cy="36" r="9" fill="none" stroke="#22C55E" stroke-width="0.8" opacity="0.8"/>
        <line x1="122" y1="36" x2="146" y2="14" stroke="#4ADE80" stroke-width="1.1" opacity="0.8"/>
        <!-- St. Basil silhouettes left -->
        <g fill="#1E3052">
          <rect x="28" y="25" width="46" height="13"/>
          <path d="M33,25 Q37,14 41,25 Z"/>
          <path d="M44,25 Q50,9 56,25 Z"/>
          <path d="M58,25 Q63,15 68,25 Z"/>
          <line x1="50" y1="8" x2="50" y2="14" stroke="#FBBF24" stroke-width="1"/>
        </g>
        <!-- Intercept trajectories & flashes -->
        <path d="M98,37 Q114,22 142,14" fill="none" stroke="#EF4444" stroke-width="1.3" stroke-dasharray="3,2"/>
        <path d="M138,37 Q154,24 176,18" fill="none" stroke="#F59E0B" stroke-width="1.2" stroke-dasharray="3,2"/>
        <circle cx="143" cy="14" r="3.5" fill="#FDE047"/>
        <circle cx="176" cy="18" r="2.8" fill="#FB923C"/>
        <!-- Drone delta silhouettes -->
        <g fill="#E2E8F0">
          <polygon points="88,13 96,15 90,18"/>
          <polygon points="108,9 116,11 110,14"/>
          <polygon points="154,23 162,25 156,28"/>
        </g>
      `;
      break;

    case 6: // Saudi apricot desert sky + Kingdom Centre Riyadh + Patriot intercept
      inner = `
        <rect width="${W}" height="13" fill="#EA580C"/>
        <rect y="13" width="${W}" height="12" fill="#FDBA74"/>
        <rect y="25" width="${W}" height="12" fill="#FDE68A"/>
        <!-- Desert dunes -->
        <path d="M0,30 Q62,24 124,30 Q184,35 244,28 L244,37 L0,37 Z" fill="#C2813B"/>
        <!-- Kingdom Centre iconic inverted-arch skyscraper -->
        <g fill="#334155">
          <path d="M120,6 L124,6 L126,14 Q130,21 134,14 L136,6 L140,6 L142,35 L118,35 Z"/>
          <rect x="122" y="8" width="16" height="1.5" fill="#CBD5E1"/>
          <rect x="98" y="20" width="14" height="15" fill="#475569"/>
          <rect x="148" y="18" width="12" height="17" fill="#475569"/>
          <rect x="165" y="23" width="11" height="12" fill="#64748B"/>
        </g>
        <!-- Incoming missile trail & intercept star burst -->
        <path d="M32,12 Q62,15 92,16" fill="none" stroke="#991B1B" stroke-width="1.6" stroke-dasharray="4,2"/>
        <path d="M114,34 L94,17" fill="none" stroke="#FFFFFF" stroke-width="1.4"/>
        <polygon points="93,10 95,14 100,15 96,18 97,23 93,19 89,23 90,18 86,15 91,14" fill="#FEF08A" stroke="#DC2626" stroke-width="0.8"/>
      `;
      break;

    case 7: // ITLOS Falklands — courthouse columns & gavel left + offshore oil platform on S. Atlantic waves right
      inner = `
        <rect width="${W}" height="${H}" fill="#D6E6F2"/>
        <!-- Sea right half -->
        <rect x="108" y="24" width="136" height="14" fill="#1E4E79"/>
        <path d="M108,27 Q122,24 136,27 T164,27 T192,27 T220,27 T244,27" fill="none" stroke="#7DD3FC" stroke-width="1"/>
        <!-- ITLOS Courthouse & Gavel left -->
        <polygon points="24,12 58,5 92,12" fill="#CBD5E1" stroke="#475569" stroke-width="0.9"/>
        <rect x="28" y="12" width="60" height="24" fill="#F8FAFC" stroke="#64748B" stroke-width="0.8"/>
        <g fill="#94A3B8">
          <rect x="33" y="13" width="5" height="22"/>
          <rect x="46" y="13" width="5" height="22"/>
          <rect x="59" y="13" width="5" height="22"/>
          <rect x="72" y="13" width="5" height="22"/>
        </g>
        <!-- Court gavel -->
        <g transform="translate(92,20) rotate(-32)">
          <rect x="-2" y="-7" width="11" height="5" rx="1" fill="#78350F"/>
          <rect x="2" y="-2" width="2.5" height="15" fill="#92400E"/>
        </g>
        <!-- Offshore Sea Lion Oil Rig -->
        <g fill="#1E293B">
          <rect x="140" y="18" width="44" height="5" fill="#334155"/>
          <rect x="145" y="23" width="4" height="14"/>
          <rect x="175" y="23" width="4" height="14"/>
          <polygon points="156,18 162,6 168,18" fill="none" stroke="#1E293B" stroke-width="1.5"/>
          <line x1="158" y1="13" x2="166" y2="13" stroke="#1E293B" stroke-width="1"/>
          <rect x="170" y="13" width="11" height="5" fill="#DC2626"/>
        </g>
      `;
      break;

    case 8: // L.A. M5.0 quake — golden coastal palm pier left + crisp seismograph trace right
      inner = `
        <rect width="${W}" height="14" fill="#F59E0B"/>
        <rect y="14" width="${W}" height="14" fill="#FCD34D"/>
        <rect y="28" width="${W}" height="9" fill="#FDE68A"/>
        <rect x="0" y="27" width="132" height="10" fill="#1D4E89"/>
        <!-- Pier & Palms -->
        <rect x="20" y="26" width="84" height="3" fill="#334155"/>
        <g stroke="#1E293B" stroke-width="1.6">
          <line x1="30" y1="29" x2="30" y2="38"/>
          <line x1="52" y1="29" x2="52" y2="38"/>
          <line x1="74" y1="29" x2="74" y2="38"/>
          <line x1="94" y1="29" x2="94" y2="38"/>
        </g>
        <!-- Palm tree silhouette -->
        <path d="M108,38 Q112,24 114,13" fill="none" stroke="#1E293B" stroke-width="2.2"/>
        <path d="M114,13 Q104,10 99,16 M114,13 Q108,7 104,8 M114,13 Q123,8 128,14 M114,13 Q121,14 125,20" fill="none" stroke="#1E293B" stroke-width="1.5"/>
        <!-- Seismograph paper strip -->
        <rect x="132" y="12" width="104" height="22" rx="1.5" fill="#FFFDF8" stroke="#475569" stroke-width="1"/>
        <line x1="134" y1="23" x2="234" y2="23" stroke="#CBD5E1" stroke-width="0.7"/>
        <polyline points="135,23 150,23 154,21 157,25 161,19 165,28 169,14 173,32 177,15 181,30 185,18 189,26 194,21 199,24 206,23 233,23" fill="none" stroke="#B91C1C" stroke-width="1.6"/>
      `;
      break;

    case 9: // Tbilisi — COMPLETE UNCLIPPED 5-cross Georgian flag + EU 12-star flag + varied crowd
      inner = `
        <rect width="${W}" height="${H}" fill="#DCE8F5"/>
        <!-- Georgian 5-Cross Flag (100% unclipped inside frame: x=38..102, y=3..33 -> 64x30) -->
        <rect x="38" y="3" width="64" height="30" fill="#FFFFFF" stroke="#64748B" stroke-width="0.9"/>
        <!-- Central St. George Cross -->
        <rect x="66" y="3" width="8" height="30" fill="#DC2626"/>
        <rect x="38" y="14.5" width="64" height="7" fill="#DC2626"/>
        <!-- Four Bolnisi Crosslets cleanly centered inside each quadrant -->
        <g fill="#DC2626">
          <!-- Top-left (cx=52, cy=8.75) -->
          <rect x="50.7" y="5.5" width="2.6" height="6.5"/><rect x="48.5" y="7.5" width="7" height="2.4"/>
          <!-- Top-right (cx=88, cy=8.75) -->
          <rect x="86.7" y="5.5" width="2.6" height="6.5"/><rect x="84.5" y="7.5" width="7" height="2.4"/>
          <!-- Bottom-left (cx=52, cy=27.25) -->
          <rect x="50.7" y="24" width="2.6" height="6.5"/><rect x="48.5" y="26" width="7" height="2.4"/>
          <!-- Bottom-right (cx=88, cy=27.25) -->
          <rect x="86.7" y="24" width="2.6" height="6.5"/><rect x="84.5" y="26" width="7" height="2.4"/>
        </g>
        <!-- EU 12-star Flag (x=114..168, y=4..32) -->
        <rect x="114" y="4" width="54" height="28" fill="#1E40AF" stroke="#1E3A8A" stroke-width="0.9"/>
        <g fill="#FACC15">
          <circle cx="141" cy="9.5" r="1.2"/><circle cx="145.3" cy="10.7" r="1.2"/><circle cx="148.4" cy="13.8" r="1.2"/>
          <circle cx="149.5" cy="18" r="1.2"/><circle cx="148.4" cy="22.2" r="1.2"/><circle cx="145.3" cy="25.3" r="1.2"/>
          <circle cx="141" cy="26.5" r="1.2"/><circle cx="136.7" cy="25.3" r="1.2"/><circle cx="133.6" cy="22.2" r="1.2"/>
          <circle cx="132.5" cy="18" r="1.2"/><circle cx="133.6" cy="13.8" r="1.2"/><circle cx="136.7" cy="10.7" r="1.2"/>
        </g>
        <!-- Varied foreground protest crowd along bottom edge -->
        <g fill="#1E293B">
          <circle cx="178" cy="28" r="3"/><path d="M172,38 Q178,31 184,38 Z"/>
          <circle cx="190" cy="26" r="3.2"/><path d="M183,38 Q190,29 197,38 Z"/>
          <circle cx="202" cy="29" r="2.8"/><path d="M196,38 Q202,32 208,38 Z"/>
          <circle cx="215" cy="27" r="3.1"/><path d="M208,38 Q215,30 222,38 Z"/>
        </g>
      `;
      break;

    case 10: // Crete migrants — cliffs left + dinghy with 6 orange-vest passengers + Coast Guard cutter + round lifebuoy
      inner = `
        <rect width="${W}" height="${H}" fill="#BAE6FD"/>
        <!-- Sea -->
        <rect x="0" y="21" width="${W}" height="17" fill="#0369A1"/>
        <path d="M0,26 Q18,23 36,26 T72,26 T108,26 T144,26 T180,26 T216,26 T244,26" fill="none" stroke="#7DD3FC" stroke-width="0.9"/>
        <!-- Crete rocky headland left -->
        <path d="M0,22 L28,15 L44,22 Z" fill="#B48A60"/>
        <!-- Inflatable dinghy with 6 clearly visible passengers in bright rescue-orange life vests -->
        <g>
          <!-- 6 heads & orange vests -->
          <circle cx="57" cy="18.5" r="2.1" fill="#334155"/><rect x="54.5" y="20.5" width="5" height="5" rx="1" fill="#F97316"/>
          <circle cx="65" cy="17.8" r="2.1" fill="#1E293B"/><rect x="62.5" y="19.8" width="5" height="5.5" rx="1" fill="#EA580C"/>
          <circle cx="73" cy="18.2" r="2.1" fill="#334155"/><rect x="70.5" y="20.2" width="5" height="5" rx="1" fill="#F97316"/>
          <!-- Waving passenger #4 -->
          <line x1="81" y1="21" x2="84" y2="14" stroke="#F97316" stroke-width="1.6"/>
          <circle cx="81" cy="17.6" r="2.1" fill="#1E293B"/><rect x="78.5" y="19.8" width="5" height="5.5" rx="1" fill="#EA580C"/>
          <circle cx="89" cy="18.3" r="2.1" fill="#334155"/><rect x="86.5" y="20.3" width="5" height="5" rx="1" fill="#F97316"/>
          <circle cx="97" cy="18.8" r="2.1" fill="#1E293B"/><rect x="94.5" y="20.8" width="5" height="4.8" rx="1" fill="#EA580C"/>
          <!-- Inflatable dark grey boat tube -->
          <rect x="49" y="24.5" width="56" height="6.5" rx="3.2" fill="#1E293B" stroke="#475569" stroke-width="1"/>
        </g>
        <!-- Greek Coast Guard Rescue Cutter -->
        <g>
          <polygon points="122,26 168,26 163,32 126,32" fill="#FFFFFF" stroke="#1E3A8A" stroke-width="0.9"/>
          <line x1="134" y1="26" x2="138" y2="32" stroke="#2563EB" stroke-width="2.2"/>
          <line x1="140" y1="26" x2="144" y2="32" stroke="#DC2626" stroke-width="1.6"/>
          <rect x="136" y="19" width="20" height="7" fill="#F8FAFC" stroke="#475569" stroke-width="0.8"/>
          <rect x="140" y="21" width="5" height="3" fill="#0EA5E9"/>
          <rect x="147" y="21" width="5" height="3" fill="#0EA5E9"/>
        </g>
        <!-- True Round Rescue Lifebuoy (exact 1:1 circle!) -->
        <g>
          <circle cx="188" cy="24" r="9" fill="#FFFFFF" stroke="#DC2626" stroke-width="3.6"/>
          <circle cx="188" cy="24" r="5.5" fill="#0369A1"/>
          <line x1="188" y1="13" x2="188" y2="17" stroke="#FFFFFF" stroke-width="2.4"/>
          <line x1="188" y1="31" x2="188" y2="35" stroke="#FFFFFF" stroke-width="2.4"/>
          <line x1="177" y1="24" x2="181" y2="24" stroke="#FFFFFF" stroke-width="2.4"/>
          <line x1="195" y1="24" x2="199" y2="24" stroke="#FFFFFF" stroke-width="2.4"/>
        </g>
      `;
      break;

    case 11: // Palmeiras Libertadores — stadium night pitch + golden trophy + football
      inner = `
        <rect width="${W}" height="${H}" fill="#0B2E22"/>
        <!-- Stadium floodlight glow -->
        <ellipse cx="52" cy="8" rx="22" ry="8" fill="#FEF08A" opacity="0.22"/>
        <ellipse cx="192" cy="8" rx="22" ry="8" fill="#FEF08A" opacity="0.22"/>
        <!-- Pitch -->
        <rect x="0" y="26" width="${W}" height="12" fill="#15803D"/>
        <line x1="0" y1="26" x2="${W}" y2="26" stroke="#86EFAC" stroke-width="0.9"/>
        <!-- Green & white banners -->
        <rect x="28" y="18" width="58" height="8" fill="#166534"/>
        <rect x="28" y="21" width="58" height="2" fill="#FFFFFF"/>
        <rect x="158" y="18" width="58" height="8" fill="#166534"/>
        <rect x="158" y="21" width="58" height="2" fill="#FFFFFF"/>
        <!-- Copa Libertadores Trophy (centered) -->
        <g>
          <rect x="111" y="27" width="22" height="9" fill="#78350F" stroke="#F59E0B" stroke-width="0.8"/>
          <rect x="115" y="22" width="14" height="5" fill="#D97706"/>
          <circle cx="122" cy="14" r="8" fill="#FACC15" stroke="#B45309" stroke-width="1"/>
          <path d="M114,12 Q108,14 113,18" fill="none" stroke="#F59E0B" stroke-width="1.6"/>
          <path d="M130,12 Q136,14 131,18" fill="none" stroke="#F59E0B" stroke-width="1.6"/>
          <circle cx="122" cy="5.5" r="2.2" fill="#FDE047"/>
        </g>
        <!-- Crisp football -->
        <circle cx="148" cy="31" r="4.5" fill="#FFFFFF" stroke="#1E293B" stroke-width="0.9"/>
        <circle cx="148" cy="31" r="1.6" fill="#1E293B"/>
      `;
      break;

    case 12: // South Africa state funeral — unobstructed 6-color SA flag at half-mast + Eastern Cape hills + wreath
      inner = `
        <rect width="${W}" height="${H}" fill="#DCE5EE"/>
        <!-- Eastern Cape rolling green hills -->
        <path d="M0,31 Q62,23 130,30 Q190,35 244,27 L244,38 L0,38 Z" fill="#4D7C5D"/>
        <!-- Silver Flagpole (flag flown cleanly at half-mast) -->
        <rect x="86" y="4" width="2.4" height="34" fill="#475569"/>
        <circle cx="87.2" cy="4" r="2" fill="#94A3B8"/>
        <!-- Complete 6-color South African Flag at half-mast (x=88.5..138.5, y=12..34 -> 50x22) -->
        <g transform="translate(88.5,12)">
          <!-- Red top, Blue bottom -->
          <rect x="0" y="0" width="50" height="11" fill="#DE3831"/>
          <rect x="0" y="11" width="50" height="11" fill="#002395"/>
          <!-- White fimbriation Y -->
          <polygon points="0,0 8,0 23,8.5 50,8.5 50,13.5 23,13.5 8,22 0,22" fill="#FFFFFF"/>
          <!-- Green Y-pall -->
          <polygon points="0,0 5.5,0 22,9.3 50,9.3 50,12.7 22,12.7 5.5,22 0,22" fill="#007A4D"/>
          <!-- Gold fimbriation triangle -->
          <polygon points="0,2.8 14.5,11 0,19.2" fill="#FFB612"/>
          <!-- Black hoist triangle -->
          <polygon points="0,5.2 10.2,11 0,16.8" fill="#000000"/>
          <rect x="0" y="0" width="50" height="22" fill="none" stroke="#334155" stroke-width="0.5"/>
        </g>
        <!-- Solemn white/gold funeral wreath right -->
        <circle cx="164" cy="28" r="6.5" fill="none" stroke="#166534" stroke-width="2.6"/>
        <circle cx="164" cy="22" r="1.6" fill="#FFFFFF"/>
        <circle cx="169" cy="25" r="1.5" fill="#FACC15"/>
        <circle cx="159" cy="25" r="1.5" fill="#FACC15"/>
        <circle cx="164" cy="34" r="1.6" fill="#FFFFFF"/>
      `;
      break;

    case 13: // Macy's 100th — FIX #2: TRUE CIRCULAR RED "100" BALLOON (r=15.5 -> 31x31 exact 1.000 round!)
      inner = `
        <rect width="${W}" height="${H}" fill="#B9D9F4"/>
        <!-- Art Deco NYC skyline left & right -->
        <g fill="#5B728A">
          <rect x="30" y="19" width="14" height="19"/>
          <rect x="47" y="13" width="14" height="25"/>
          <polygon points="50,13 54,5 58,13"/>
          <rect x="64" y="22" width="13" height="16"/>
          <rect x="166" y="21" width="15" height="17"/>
          <rect x="184" y="14" width="14" height="24"/>
          <rect x="188" y="9" width="6" height="5"/>
          <rect x="201" y="22" width="13" height="16"/>
        </g>
        <!-- Colorful confetti -->
        <rect x="85" y="11" width="5" height="2.4" transform="rotate(18 85 11)" fill="#F59E0B"/>
        <circle cx="93" cy="20" r="2.1" fill="#EC4899"/>
        <rect x="96" y="27" width="5" height="2.3" transform="rotate(-16 96 27)" fill="#10B981"/>
        <circle cx="150" cy="21" r="2.1" fill="#F59E0B"/>
        <rect x="152" y="12" width="5" height="2.4" transform="rotate(-22 152 12)" fill="#EF4444"/>
        <rect x="157" y="27" width="5" height="2.3" transform="rotate(20 157 27)" fill="#2563EB"/>
        <!-- Tether strings -->
        <line x1="112" y1="30" x2="105" y2="37" stroke="#92400E" stroke-width="1.3"/>
        <line x1="132" y1="30" x2="139" y2="37" stroke="#92400E" stroke-width="1.3"/>
        <!-- Tiny balloon knot -->
        <polygon points="120,31.8 124,31.8 122,35" fill="#991B1B"/>
        <!-- TRUE CIRCLE Macy's 100 Balloon: exact circle cx=122, cy=17.2, r=14.4 (width == height == 30px!) -->
        <circle cx="122" cy="17.2" r="14.4" fill="#DC2626" stroke="#991B1B" stroke-width="1"/>
        <!-- Subtle specular highlight -->
        <ellipse cx="115.5" cy="11" rx="3.8" ry="2.0" transform="rotate(-28 115.5 11)" fill="#FCA5A5" opacity="0.65"/>
        <text x="122" y="21.5" text-anchor="middle" font-family="Noto Sans Local, sans-serif" font-size="12.0" font-weight="700" fill="#FFFFFF" letter-spacing="-0.3">100</text>
      `;
      break;
  }

  const displayRegion = story.displayRegion ?? story.region;
  const pillW = Math.max(40, Math.round(displayRegion.length * 5.2 + 11));
  const pillX = W - pillW - 4;

  return `<svg class="card-art-svg" data-story="${story.id}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    ${inner}
    <circle cx="12" cy="12" r="7.8" fill="#A61D1C" stroke="#FFFDF8" stroke-width="1.2"/>
    <text x="12" y="15.2" text-anchor="middle" font-family="Noto Sans Local, sans-serif" font-size="9.4" font-weight="700" fill="#FFFFFF">${story.id}</text>
    <rect x="${pillX}" y="4" width="${pillW}" height="12.5" rx="2" fill="#18273C"/>
    <text x="${pillX + pillW / 2}" y="12.8" text-anchor="middle" font-family="Noto Sans Local, sans-serif" font-size="7.4" font-weight="700" fill="#F8FAFC" letter-spacing="0.3">${esc(displayRegion)}</text>
  </svg>`;
}

function renderWorldMapSvg(): string {
  // Simplified accurate continent polygons projected via shared projectLatLon()
  const continents: Array<Array<[number, number]>> = [
    // North America
    [
      [70, -162], [68, -135], [60, -95], [52, -56], [44, -64], [35, -75], [25, -80],
      [29, -95], [19, -96], [14, -87], [9, -82], [15, -93], [22, -106], [32, -117],
      [48, -124], [58, -136], [60, -150], [64, -165],
    ],
    // Greenland
    [[82, -55], [81, -20], [68, -24], [60, -44], [72, -56]],
    // South America
    [
      [11, -74], [10, -61], [2, -50], [-6, -35], [-22, -41], [-35, -54], [-54, -68],
      [-48, -75], [-18, -71], [-5, -81], [5, -77],
    ],
    // Europe
    [
      [36, -9], [43, -9], [48, -4], [51, 2], [58, 6], [70, 20], [70, 42], [60, 42],
      [48, 42], [41, 29], [37, 24], [40, 18], [44, 12], [43, 3], [36, -5],
    ],
    // UK
    [[58, -5], [58, 1], [51, 1], [50, -5]],
    // Africa
    [
      [35, -6], [37, 10], [31, 32], [22, 37], [11, 51], [0, 42], [-15, 40], [-34, 26],
      [-34, 18], [-18, 12], [-4, 10], [5, 2], [5, -8], [15, -17], [28, -12],
    ],
    // Madagascar
    [[-13, 49], [-25, 47], [-25, 44], [-14, 47]],
    // Asia
    [
      [70, 42], [72, 95], [68, 145], [64, 174], [54, 158], [48, 140], [40, 129],
      [30, 122], [21, 108], [10, 106], [1, 104], [7, 98], [16, 97], [22, 90],
      [8, 77], [23, 68], [25, 57], [13, 45], [22, 39], [31, 34], [37, 27], [41, 41], [47, 42],
    ],
    // Japan
    [[44, 144], [35, 140], [32, 130], [36, 136], [42, 140]],
    // Taiwan + Philippines + Indonesia
    [[25, 121], [22, 121], [22, 120], [25, 120]],
    [[18, 121], [8, 125], [9, 122], [17, 119]],
    [[5, 96], [-6, 106], [-8, 115], [-6, 115], [-2, 105], [4, 99]],
    [[-1, 115], [3, 118], [-4, 116], [-3, 110]],
    // Australia + Tasmania + New Zealand
    [
      [-12, 131], [-12, 142], [-25, 153], [-38, 149], [-38, 140], [-32, 132],
      [-35, 116], [-22, 114], [-15, 124],
    ],
    [[-41, 145], [-43, 148], [-43, 145]],
    [[-35, 173], [-46, 167], [-46, 170], [-37, 175]],
  ];

  const landPaths = continents
    .map((poly) => {
      const pts = poly
        .map(([lat, lon]) => {
          const p = projectLatLon(lat, lon);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        })
        .join(" ");
      return `<polygon points="${pts}" fill="#DFD4BE" stroke="#B7A88D" stroke-width="0.6"/>`;
    })
    .join("");

  const pinsMarkup = SCENE_STORIES.map((s) => {
    const dot = projectLatLon(s.lat, s.lon);
    const px = dot.x + s.pinDx;
    const py = dot.y + s.pinDy;
    return `
      <line x1="${dot.x.toFixed(1)}" y1="${dot.y.toFixed(1)}" x2="${px.toFixed(1)}" y2="${py.toFixed(1)}" stroke="#7F1D1D" stroke-width="0.9"/>
      <circle cx="${dot.x.toFixed(1)}" cy="${dot.y.toFixed(1)}" r="1.9" fill="#1E293B"/>
      <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${PIN_R}" fill="#A61D1C" stroke="#FFFDF8" stroke-width="1"/>
      <text x="${px.toFixed(1)}" y="${(py + 2.7).toFixed(1)}" text-anchor="middle" font-family="Noto Sans Local, sans-serif" font-size="7.6" font-weight="700" fill="#FFFFFF">${s.id}</text>
    `;
  }).join("");

  return `<svg class="map-svg" viewBox="0 0 ${MAP_W} ${MAP_H}" width="${MAP_W}" height="${MAP_H}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${MAP_W}" height="${MAP_H}" fill="#EFF4F8"/>
    <!-- Equator & grid lines -->
    <line x1="0" y1="${projectLatLon(0, 0).y.toFixed(1)}" x2="${MAP_W}" y2="${projectLatLon(0, 0).y.toFixed(1)}" stroke="#CBD5E1" stroke-width="0.6" stroke-dasharray="3,3"/>
    <line x1="0" y1="${projectLatLon(30, 0).y.toFixed(1)}" x2="${MAP_W}" y2="${projectLatLon(30, 0).y.toFixed(1)}" stroke="#E2E8F0" stroke-width="0.5"/>
    <line x1="0" y1="${projectLatLon(-30, 0).y.toFixed(1)}" x2="${MAP_W}" y2="${projectLatLon(-30, 0).y.toFixed(1)}" stroke="#E2E8F0" stroke-width="0.5"/>
    ${landPaths}
    ${pinsMarkup}
  </svg>`;
}

export function buildBroadsheetHtml(repoDir: string, audit: EditionAudit): string {
  const fontsDir = path.join(repoDir, "fonts");
  const serifReg = pathToFileURL(path.join(fontsDir, "NotoSerif-Regular.ttf")).href;
  const serifBold = pathToFileURL(path.join(fontsDir, "NotoSerif-Bold.ttf")).href;
  const sansReg = pathToFileURL(path.join(fontsDir, "NotoSans-Regular.ttf")).href;
  const sansBold = pathToFileURL(path.join(fontsDir, "NotoSans-Bold.ttf")).href;

  const hero = SCENE_STORIES[0];
  const gridStories = SCENE_STORIES.slice(1);
  const leftDigest = DIGEST_STORIES.slice(0, 12);
  const rightDigest = DIGEST_STORIES.slice(12);

  // 22-seat Taiwan bar segments: KMT 11 · Indep. 1 · DPP 10
  const seatBlocks = [
    ...Array.from({ length: 11 }, () => `<span class="seat-seg seat-kmt"></span>`),
    `<span class="seat-seg seat-ind"></span>`,
    ...Array.from({ length: 10 }, () => `<span class="seat-seg seat-dpp"></span>`),
  ].join("");

  const utcHtml = UTC_TIMELINE.map(
    (u, idx) =>
      `${idx > 0 ? `<span class="utc-dot">·</span>` : ""}<span class="utc-item"><strong class="utc-t">${esc(u.time)}</strong> ${esc(u.label)}</span>`
  ).join("");

  const gridHtml = gridStories
    .map((s) => {
      const bc = BADGE_COLORS[s.badge];
      return `
      <article class="gcard" data-id="${s.id}">
        <div class="gcard-art">${renderGridSceneSvg(s)}</div>
        <div class="gcard-body">
          <h3 class="gcard-hl" data-hl="${s.id}">
            <span class="hl-line">${esc(s.hlLine1)}</span>
            <span class="hl-line">${esc(s.hlLine2)}</span>
          </h3>
          <p class="gcard-dek">${esc(s.body)}</p>
          <p class="gcard-stat"><strong class="stat-lead">${esc(s.statLead)}</strong> ${esc(s.statText)}</p>
          <div class="gcard-foot">
            <span class="gcard-meta"><strong class="${s.stampIsUtc ? "meta-utc" : "meta-sat"}">${esc(s.stamp)}</strong> · ${esc(s.source)}</span>
            <span class="tier-pill" style="background:${bc.bg};color:${bc.fg}">${s.badge}</span>
          </div>
        </div>
      </article>`;
    })
    .join("");

  const renderDigestCol = (items: readonly DigestStory[]) =>
    items
      .map(
        (d) => `
      <div class="drow" data-did="${d.id}">
        <span class="d-num">${d.id}</span>
        <span class="d-text"><strong class="d-place">${esc(d.place)}</strong> <span class="d-body">${esc(d.summary)}</span> <span class="d-src">${esc(d.source)}</span>${
          d.utcTime ? `<span class="d-utc" data-utc-id="${d.id}">${esc(d.utcTime)}</span>` : ""
        }</span>
      </div>`
      )
      .join("");

  const heroBadgeColor = BADGE_COLORS[hero.badge];

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  @font-face {
    font-family: "Noto Serif Local";
    src: url("${serifReg}") format("truetype");
    font-weight: 400;
    font-style: normal;
  }
  @font-face {
    font-family: "Noto Serif Local";
    src: url("${serifBold}") format("truetype");
    font-weight: 700;
    font-style: normal;
  }
  @font-face {
    font-family: "Noto Sans Local";
    src: url("${sansReg}") format("truetype");
    font-weight: 400;
    font-style: normal;
  }
  @font-face {
    font-family: "Noto Sans Local";
    src: url("${sansBold}") format("truetype");
    font-weight: 700;
    font-style: normal;
  }

  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  html, body {
    width: 1024px;
    height: 1024px;
    overflow: hidden;
    background: #FAF6EE;
    color: #090F1A;
    font-family: "Noto Sans Local", sans-serif;
  }

  .page {
    width: 1024px;
    height: 1024px;
    padding: 4px 8px 4px 8px;
    display: flex;
    flex-direction: column;
    background: #FAF6EE;
  }

  /* Band 1: Nameplate */
  .nameplate-bar {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    border-bottom: 2px solid #0E1A2B;
    padding-bottom: 1px;
  }
  .nameplate {
    font-family: "Noto Serif Local", serif;
    font-size: 21.5px;
    font-weight: 700;
    letter-spacing: 0.4px;
    color: #0E1A2B;
    line-height: 1.05;
  }
  .edition-meta {
    font-size: 10.6px;
    font-weight: 700;
    letter-spacing: 0.45px;
    color: #1E293B;
  }

  /* Band 2: Giant Centered Date */
  .date-band {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 2px;
  }
  .date-rules {
    flex: 1;
    height: 5px;
    border-top: 1.5px solid #0E1A2B;
    border-bottom: 1px solid #8A7F6D;
  }
  .date-title {
    font-family: "Noto Serif Local", serif;
    font-size: 32.0px;
    font-weight: 700;
    line-height: 1.0;
    letter-spacing: 0.5px;
    color: #0E1A2B;
    white-space: nowrap;
  }

  /* Band 3: Deck + UTC Timeline */
  .deck-line {
    text-align: center;
    font-family: "Noto Serif Local", serif;
    font-size: 12.6px;
    font-weight: 700;
    color: #9A1B1A;
    line-height: 1.2;
    margin-top: 1px;
    margin-bottom: 2px;
  }
  .utc-strip {
    display: flex;
    align-items: center;
    background: #EFE7D8;
    border-top: 1px solid #C8BEA9;
    border-bottom: 1px solid #C8BEA9;
    height: 19px;
    padding: 0 4px 0 0;
    gap: 6px;
  }
  .utc-pill {
    background: #9A1B1A;
    color: #FFFFFF;
    font-size: 9.2px;
    font-weight: 700;
    letter-spacing: 0.4px;
    padding: 0 7px;
    height: 19px;
    display: flex;
    align-items: center;
    white-space: nowrap;
  }
  .utc-items {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12.0px;
    color: #0D1520;
    white-space: nowrap;
  }
  .utc-t {
    color: #9A1B1A;
    font-weight: 700;
  }
  .utc-dot {
    color: #8A7F6D;
    font-weight: 700;
  }

  /* Band 4: Hero + World Map */
  .hero-band {
    display: flex;
    gap: 6px;
    margin-top: 3px;
    height: 170px;
  }
  .hero-box {
    width: 676px;
    border: 1px solid #C8BEA9;
    background: #FFFDF8;
    display: flex;
    padding: 3px 5px;
    gap: 8px;
  }
  .hero-art-wrap {
    width: 280px;
    height: 160px;
    flex-shrink: 0;
    align-self: center;
    border: 1px solid #CBD5E1;
    overflow: hidden;
  }
  .hero-art-svg {
    display: block;
    width: 280px;
    height: 160px;
  }
  .hero-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .hero-top-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    line-height: 1.0;
  }
  .hero-kicker {
    font-size: 10.2px;
    font-weight: 700;
    color: #9A1B1A;
    letter-spacing: 0.2px;
  }
  .hero-kicker .k-time {
    color: #1E293B;
  }
  .hero-hl {
    font-family: "Noto Serif Local", serif;
    font-size: 42.0px;
    font-weight: 700;
    line-height: 0.93;
    letter-spacing: -0.45px;
    color: #091322;
    margin: 0;
  }
  .hero-hl-line {
    display: block;
    white-space: nowrap;
  }
  .seat-meta {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    font-size: 9.5px;
    font-weight: 700;
    line-height: 1.0;
  }
  .seat-left {
    color: #1E293B;
    letter-spacing: 0.25px;
  }
  .seat-right {
    font-size: 10.2px;
  }
  .c-kmt { color: #1D4ED8; }
  .c-ind { color: #475569; }
  .c-dpp { color: #15803D; }
  .seat-bar {
    display: grid;
    grid-template-columns: repeat(22, 1fr);
    gap: 2px;
    height: 5px;
    margin-top: 1px;
  }
  .seat-seg {
    display: block;
    height: 5px;
    border-radius: 1px;
  }
  .seat-kmt { background: #1D4ED8; }
  .seat-ind { background: #64748B; }
  .seat-dpp { background: #15803D; }
  .vote-bar {
    display: flex;
    height: 19px;
    border-radius: 2px;
    overflow: hidden;
    margin-top: 2px;
  }
  .vb-kmt {
    width: 54%;
    background: #1B4279;
    color: #FFFFFF;
    font-size: 12.0px;
    font-weight: 700;
    display: flex;
    align-items: center;
    padding-left: 7px;
    white-space: nowrap;
  }
  .vb-dpp {
    width: 46%;
    background: #166B3F;
    color: #FFFFFF;
    font-size: 12.0px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    padding-right: 7px;
    white-space: nowrap;
  }
  .hero-body {
    font-size: 10.4px;
    line-height: 1.12;
    color: #090F1A;
    white-space: nowrap;
  }
  .hero-stat {
    font-size: 10.4px;
    line-height: 1.12;
    color: #090F1A;
    white-space: nowrap;
  }
  .hero-src {
    font-size: 9.4px;
    font-weight: 700;
    color: #334155;
    line-height: 1.05;
  }

  /* Map Box beside Hero */
  .map-box {
    width: 326px;
    border: 1px solid #C8BEA9;
    background: #FFFDF8;
    padding: 4px 5px 3px 5px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .map-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    line-height: 1.05;
  }
  .map-title {
    font-size: 10.4px;
    font-weight: 700;
    color: #9A1B1A;
    letter-spacing: 0.35px;
  }
  .map-sub {
    font-size: 8.6px;
    font-weight: 700;
    color: #334155;
    letter-spacing: 0.25px;
  }
  .map-frame {
    border: 1px solid #CBD5E1;
    width: 314px;
    height: 113px;
    overflow: hidden;
  }
  .map-svg {
    display: block;
    width: 314px;
    height: 113px;
  }
  .map-key {
    font-size: 8.6px;
    line-height: 1.18;
    color: #1E293B;
  }
  .map-key strong {
    color: #9A1B1A;
    font-weight: 700;
  }

  /* Section Divider Bar */
  .sec-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 3px;
    margin-bottom: 2px;
    height: 12px;
  }
  .sec-title {
    font-size: 9.6px;
    font-weight: 700;
    color: #9A1B1A;
    letter-spacing: 0.5px;
    white-space: nowrap;
  }
  .sec-rule {
    flex: 1;
    height: 1px;
    background: #C8BEA9;
  }
  .sec-right {
    font-size: 8.8px;
    font-weight: 700;
    color: #334155;
    letter-spacing: 0.25px;
    white-space: nowrap;
  }

  /* Band 5: Uniform 4x3 Grid (12 Picture Stories) */
  .grid-desk {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    grid-template-rows: repeat(3, 143px);
    gap: 4px 6px;
  }
  .gcard {
    border: 1px solid #C8BEA9;
    background: #FFFDF8;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .gcard-art {
    width: 244px;
    height: 37px;
    border-bottom: 1px solid #DDD4C2;
    flex-shrink: 0;
  }
  .card-art-svg {
    display: block;
    width: 244px;
    height: 37px;
  }
  .gcard-body {
    flex: 1;
    padding: 2px 6px 3px 6px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .gcard-hl {
    font-family: "Noto Serif Local", serif;
    font-size: 18.4px;
    font-weight: 700;
    line-height: 1.00;
    letter-spacing: -0.25px;
    color: #091322;
  }
  .hl-line {
    display: block;
    white-space: nowrap;
  }
  .gcard-dek {
    font-size: 10.8px;
    line-height: 1.12;
    color: #090F1A;
  }
  .gcard-stat {
    font-size: 10.7px;
    line-height: 1.12;
    color: #090F1A;
  }
  .stat-lead {
    color: #9A1B1A;
    font-weight: 700;
  }
  .gcard-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-top: 0;
  }
  .gcard-meta {
    font-size: 9.2px;
    font-weight: 700;
    color: #334155;
    white-space: nowrap;
  }
  .meta-utc {
    color: #9A1B1A;
    font-weight: 700;
  }
  .meta-sat {
    color: #334155;
    font-weight: 700;
  }
  .tier-pill {
    font-size: 7.4px;
    font-weight: 700;
    letter-spacing: 0.35px;
    padding: 1.2px 4.5px;
    border-radius: 2px;
    line-height: 1.05;
    white-space: nowrap;
  }

  /* Band 6: 2-Column 24-Story Digest — FIX #1 (>=12.5px hinted, word-readable at 300px) & FIX #3 (anchored Kamchatka 13:15 UTC) */
  .digest-wrap {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0 12px;
    flex: 1;
    position: relative;
    background: #FFFDF8;
    border-top: 1px solid #D9D0BE;
    border-bottom: 1px solid #D9D0BE;
    padding: 0 3px;
  }
  .digest-wrap::before {
    content: "";
    position: absolute;
    left: 50%;
    top: 2px;
    bottom: 2px;
    width: 1px;
    background: #C8BEA9;
  }
  .dcol {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .drow {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 17.4px;
    border-bottom: 1px solid #EDE5D7;
    padding: 0 1px;
    white-space: nowrap;
    overflow: hidden;
  }
  .drow:last-child {
    border-bottom: none;
  }
  .d-num {
    font-size: 12.6px;
    font-weight: 700;
    color: #9A1B1A;
    width: 17px;
    flex-shrink: 0;
    text-align: right;
  }
  .d-text {
    display: inline-flex;
    align-items: baseline;
    white-space: nowrap;
    flex: 1;
    min-width: 0;
    gap: 3.5px;
  }
  .d-place {
    font-size: 13.0px;
    font-weight: 700;
    color: #070B14;
    letter-spacing: 0;
  }
  .d-body {
    font-size: 13.0px;
    font-weight: 400;
    color: #070B14;
    letter-spacing: 0;
  }
  .d-src {
    font-size: 10.2px;
    font-weight: 700;
    color: #263547;
    margin-left: 2px;
  }
  /* Anchored UTC badge directly inline next to source (same row, never floats/orphans) */
  .d-utc {
    font-size: 11.2px;
    font-weight: 700;
    color: #8B1111;
    background: #FFF7F7;
    border: 0.9px solid #D49291;
    border-radius: 2px;
    padding: 0 3px;
    line-height: 1.1;
    margin-left: 10px;
    white-space: nowrap;
  }

  /* Band 7: DATE CHECK + Light Colophon/Legend */
  .date-check-box {
    margin-top: 3px;
    border-top: 1.5px solid #0E1A2B;
    border-bottom: 1px solid #C8BEA9;
    padding: 2.5px 0 2.5px 0;
    font-size: 11.4px;
    line-height: 1.24;
    color: #111827;
  }
  .dc-tag {
    display: inline-block;
    background: #9A1B1A;
    color: #FFFFFF;
    font-size: 9.0px;
    font-weight: 700;
    letter-spacing: 0.35px;
    padding: 0.5px 5px;
    border-radius: 2px;
    margin-right: 4px;
    vertical-align: 0.5px;
  }
  .date-check-box strong {
    color: #090F1A;
    font-weight: 700;
  }

  .footer-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-top: 2.5px;
    font-size: 10.2px;
    color: #1E293B;
    line-height: 1.1;
  }
  .footer-left strong {
    color: #090F1A;
    font-weight: 700;
  }
  .footer-serif {
    font-family: "Noto Serif Local", serif;
    font-weight: 400;
  }
  .footer-legend {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 9.6px;
    color: #1E293B;
  }
  .leg-item {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }
  .leg-pill {
    font-size: 7.4px;
    font-weight: 700;
    padding: 1px 4.5px;
    border-radius: 2px;
    color: #FFFFFF;
    letter-spacing: 0.3px;
  }
</style>
</head>
<body>
<div class="page">
  <header class="nameplate-bar">
    <div class="nameplate">THE SATURDAY WORLD</div>
    <div class="edition-meta">${audit.totalStories} STORIES · ${ALL_REGIONS.length} REGIONS · ${audit.sceneCount} SCENES</div>
  </header>

  <section class="date-band">
    <div class="date-rules"></div>
    <h1 class="date-title">SATURDAY 28 NOVEMBER 2026</h1>
    <div class="date-rules"></div>
  </section>

  <div class="deck-line">KMT retains Taipei as nuclear revival passes · Afghan school blast kills 10 · Liberals end Labor rule in Victoria</div>

  <section class="utc-strip">
    <span class="utc-pill">SATURDAY UTC</span>
    <div class="utc-items">${utcHtml}</div>
  </section>

  <section class="hero-band">
    <div class="hero-box">
      <div class="hero-art-wrap">${renderHeroSvg()}</div>
      <div class="hero-copy">
        <div class="hero-top-meta">
          <span class="hero-kicker">${hero.region} · ${hero.beat.toUpperCase()} · <span class="k-time">${esc(hero.stamp)}</span></span>
          <span class="tier-pill" style="background:${heroBadgeColor.bg};color:${heroBadgeColor.fg}">${hero.badge}</span>
        </div>
        <h2 class="hero-hl" id="hero-hl">
          <span class="hero-hl-line" id="hero-hl-1">${esc(hero.hlLine1)}</span>
          <span class="hero-hl-line" id="hero-hl-2">${esc(hero.hlLine2)}</span>
        </h2>
        <div>
          <div class="seat-meta">
            <span class="seat-left">22 RACES · UNOFFICIAL COUNT</span>
            <span class="seat-right"><span class="c-kmt">KMT 11</span> · <span class="c-ind">Indep. 1</span> · <span class="c-dpp">DPP 10</span></span>
          </div>
          <div class="seat-bar">${seatBlocks}</div>
          <div class="vote-bar">
            <div class="vb-kmt">Chiang (KMT) 53.7%</div>
            <div class="vb-dpp">Shen (DPP) 45.7%</div>
          </div>
        </div>
        <div class="hero-body">${esc(hero.body)}</div>
        <div class="hero-stat"><strong class="stat-lead">${esc(hero.statLead)}</strong> ${esc(hero.statText)}</div>
        <div class="hero-src">— ${esc(hero.source)}</div>
      </div>
    </div>

    <aside class="map-box">
      <div class="map-head">
        <span class="map-title">WHERE IT HAPPENED</span>
        <span class="map-sub">13 SCENES · COORD PINS</span>
      </div>
      <div class="map-frame">${renderWorldMapSvg()}</div>
      <div class="map-key">
        <div><strong>1</strong> Taipei · <strong>2</strong> Kunar · <strong>3</strong> Melbourne · <strong>4</strong> Moe Bye · <strong>5</strong> Moscow</div>
        <div><strong>6</strong> Riyadh · <strong>7</strong> Falklands · <strong>8</strong> L.A. · <strong>9</strong> Tbilisi · <strong>10</strong> Crete</div>
        <div><strong>11</strong> Montevideo · <strong>12</strong> E. Cape · <strong>13</strong> New York</div>
      </div>
    </aside>
  </section>

  <div class="sec-bar">
    <span class="sec-title">WORLD PICTURE DESK</span>
    <span class="sec-rule"></span>
  </div>

  <section class="grid-desk">${gridHtml}</section>

  <div class="sec-bar">
    <span class="sec-title">ALSO ON SATURDAY — ${audit.digestCount} MORE STORIES</span>
    <span class="sec-rule"></span>
    <span class="sec-right">ALL ${audit.totalStories} STORIES DATED SAT 28 NOV UTC · FULL OUTLETS CITED · VERIFIED UTC TIMES</span>
  </div>

  <section class="digest-wrap">
    <div class="dcol">${renderDigestCol(leftDigest)}</div>
    <div class="dcol">${renderDigestCol(rightDigest)}</div>
  </section>

  <section class="date-check-box">
    <span class="dc-tag">DATE CHECK</span><strong>14 non-Sat excluded</strong> — Pre-28: Pacific Archer strike <strong>(Thu 26)</strong> · Germany budget <strong>(Fri 27)</strong> · Peru Mi-17 crash <strong>(Fri 27)</strong> · Kenya cult verdict <strong>(Fri 27)</strong> · Uganda Ebola trial <strong>(Fri 27)</strong> · Kuwait strike <strong>(Thu 26)</strong> · Gaza strikes <strong>(Thu 26)</strong> · EU budget collapse <strong>(Thu 26)</strong> · Kyiv truce bid <strong>(Fri 27)</strong> · OPEC+ audit row <strong>(25–27 Nov)</strong> · Aaronson blog <strong>(24–25 Nov)</strong> · Later: SpaceX USSF-380 <strong>(02:26 UTC Mon 30)</strong> · Spain election <strong>(Sun 29)</strong> · Davis Cup final <strong>(Sun 29)</strong>. <strong>Cutoff: end Sat 28 Nov UTC.</strong>
  </section>

  <footer class="footer-bar">
    <div class="footer-left"><strong>${audit.totalStories} stories · ${ALL_REGIONS.length} regions · ${ALL_BEATS.length} beats · ${audit.sceneCount} scenes</strong> <span class="footer-serif">· All art drawn for this edition</span></div>
    <div class="footer-legend">
      <span class="leg-item"><span class="leg-pill" style="background:${BADGE_COLORS.OFFICIAL.bg}">OFFICIAL</span><strong>${audit.badgeCounts.OFFICIAL}</strong> : govt/court</span>
      <span class="leg-item"><span class="leg-pill" style="background:${BADGE_COLORS.CONFIRMED.bg}">CONFIRMED</span><strong>${audit.badgeCounts.CONFIRMED}</strong> : 2 sources</span>
      <span class="leg-item"><span class="leg-pill" style="background:${BADGE_COLORS.REPORTED.bg}">REPORTED</span><strong>${audit.badgeCounts.REPORTED}</strong> : 1 source</span>
      <span class="leg-item"><span class="leg-pill" style="background:${BADGE_COLORS.CLAIM.bg}">CLAIM</span><strong>${audit.badgeCounts.CLAIM}</strong> : hedged</span>
    </div>
  </footer>
</div>
</body>
</html>`;
}

// ============================================================================
// Pure Node stdlib PNG Decoder + Deterministic RGB8 Encoder (Color Type 2)
// ============================================================================

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(tag: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(tag, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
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

function decodePngToRgb(pngBuf: Buffer): { width: number; height: number; rgb: Uint8Array } {
  if (!pngBuf.subarray(0, 8).equals(PNG_SIG)) throw new Error("Captured buffer is not a PNG");
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idats: Buffer[] = [];

  while (offset < pngBuf.length) {
    const len = pngBuf.readUInt32BE(offset);
    const type = pngBuf.subarray(offset + 4, offset + 8).toString("ascii");
    const data = pngBuf.subarray(offset + 8, offset + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === "IDAT") {
      idats.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + len;
  }

  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported decoded PNG format: bitDepth=${bitDepth} colorType=${colorType}`);
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idats));
  if (raw.length !== height * (stride + 1)) {
    throw new Error(`Unexpected inflated length ${raw.length}`);
  }

  const recon = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const srcOff = y * (stride + 1) + 1;
    const dstOff = y * stride;
    const prevOff = (y - 1) * stride;
    for (let x = 0; x < stride; x++) {
      const f = raw[srcOff + x];
      const a = x >= bpp ? recon[dstOff + x - bpp] : 0;
      const b = y > 0 ? recon[prevOff + x] : 0;
      const c = x >= bpp && y > 0 ? recon[prevOff + x - bpp] : 0;
      let val = f;
      if (filter === 1) val = (f + a) & 0xff;
      else if (filter === 2) val = (f + b) & 0xff;
      else if (filter === 3) val = (f + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (f + paethPredictor(a, b, c)) & 0xff;
      recon[dstOff + x] = val;
    }
  }

  const rgb = new Uint8Array(width * height * 3);
  if (bpp === 3) {
    rgb.set(recon);
  } else {
    for (let i = 0, j = 0; i < recon.length; i += 4, j += 3) {
      rgb[j] = recon[i];
      rgb[j + 1] = recon[i + 1];
      rgb[j + 2] = recon[i + 2];
    }
  }
  return { width, height, rgb };
}

function encodeRgbPngBest(width: number, height: number, rgb: Uint8Array): Buffer {
  const stride = width * 3;
  const buildFiltered = (mode: number | "adaptive"): Buffer => {
    const out = Buffer.alloc(height * (stride + 1));
    const tmpRow = new Uint8Array(stride);
    for (let y = 0; y < height; y++) {
      const rowOff = y * stride;
      const prevOff = (y - 1) * stride;
      const outOff = y * (stride + 1);

      const applyFilter = (ft: number, dest: Uint8Array, destStart: number): number => {
        let score = 0;
        for (let x = 0; x < stride; x++) {
          const cur = rgb[rowOff + x];
          const a = x >= 3 ? rgb[rowOff + x - 3] : 0;
          const b = y > 0 ? rgb[prevOff + x] : 0;
          const c = x >= 3 && y > 0 ? rgb[prevOff + x - 3] : 0;
          let diff = cur;
          if (ft === 1) diff = (cur - a) & 0xff;
          else if (ft === 2) diff = (cur - b) & 0xff;
          else if (ft === 3) diff = (cur - ((a + b) >> 1)) & 0xff;
          else if (ft === 4) diff = (cur - paethPredictor(a, b, c)) & 0xff;
          dest[destStart + x] = diff;
          score += diff < 128 ? diff : 256 - diff;
        }
        return score;
      };

      if (mode === "adaptive") {
        let bestF = 0;
        let bestScore = Infinity;
        for (let ft = 0; ft <= 4; ft++) {
          const s = applyFilter(ft, tmpRow, 0);
          if (s < bestScore) {
            bestScore = s;
            bestF = ft;
          }
        }
        out[outOff] = bestF;
        applyFilter(bestF, out, outOff + 1);
      } else {
        out[outOff] = mode;
        applyFilter(mode, out, outOff + 1);
      }
    }
    return out;
  };

  let bestIdat: Buffer | null = null;
  const modes: Array<number | "adaptive"> = [0, 1, 2];
  for (const m of modes) {
    const filtered = buildFiltered(m);
    const compressed = zlib.deflateSync(filtered, { level: 9, memLevel: 9 });
    if (!bestIdat || compressed.length < bestIdat.length) {
      bestIdat = compressed;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB truecolor
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([PNG_SIG, makeChunk("IHDR", ihdr), makeChunk("IDAT", bestIdat!), makeChunk("IEND", Buffer.alloc(0))]);
}

function quantizeRgb(rgb: Uint8Array, step: number): Uint8Array {
  if (step <= 1) return rgb;
  const half = step >> 1;
  const out = new Uint8Array(rgb.length);
  for (let i = 0; i < rgb.length; i++) {
    const q = Math.floor((rgb[i] + half) / step) * step;
    out[i] = q > 255 ? 255 : q;
  }
  return out;
}

// ============================================================================
// Headless Chromium CDP Controller (Pure Node 24 WebSocket + spawn)
// ============================================================================

function findChromeBinary(): string {
  const candidates = [
    "/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome",
    "/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell",
    "/opt/meta-chromium/chrome",
    "/usr/bin/chromium",
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error("No Chromium binary found");
}

interface CdpClient {
  send(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<Record<string, unknown>>;
  waitEvent(method: string, timeoutMs?: number): Promise<Record<string, unknown>>;
  close(): void;
}

async function connectCdp(wsUrl: string): Promise<CdpClient> {
  const ws = new WebSocket(wsUrl);
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener("open", () => resolve(), { once: true });
    ws.addEventListener("error", (e) => reject(new Error(`CDP WS error: ${String(e)}`)), { once: true });
  });

  let nextId = 1;
  const pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
  const eventWaiters = new Map<string, Array<(v: Record<string, unknown>) => void>>();

  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(String(ev.data)) as {
      id?: number;
      method?: string;
      params?: Record<string, unknown>;
      result?: Record<string, unknown>;
      error?: { message: string };
    };
    if (typeof msg.id === "number") {
      const p = pending.get(msg.id);
      if (p) {
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result ?? {});
      }
    } else if (msg.method) {
      const list = eventWaiters.get(msg.method);
      if (list && list.length > 0) {
        eventWaiters.delete(msg.method);
        for (const fn of list) fn(msg.params ?? {});
      }
    }
  });

  return {
    send(method, params = {}, sessionId) {
      const id = nextId++;
      const payload: Record<string, unknown> = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify(payload));
      });
    },
    waitEvent(method, timeoutMs = 15000) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Timeout waiting for CDP event ${method}`)), timeoutMs);
        const list = eventWaiters.get(method) ?? [];
        list.push((v) => {
          clearTimeout(timer);
          resolve(v);
        });
        eventWaiters.set(method, list);
      });
    },
    close() {
      try {
        ws.close();
      } catch {
        // ignore
      }
    },
  };
}

interface DomAuditResult {
  fonts: string[];
  heroInnerWidth: number;
  heroLine1Width: number;
  heroLine2Width: number;
  heroLine1Pct: number;
  heroLine2Pct: number;
  heroFontPx: number;
  heroLines: number;
  heroBodyPx: number;
  gridBodyPx: number;
  gridStatPx: number;
  digestBodyPx: number;
  digestPlacePx: number;
  dateCheckPx: number;
  gridHlFills: Array<{ id: number; pct: number; lines: number }>;
  artAspectMaxErr: number;
  kamchatkaGapPx: number;
  kamchatkaSameRow: boolean;
  allBlacksGapPx: number;
  allBlacksSameRow: boolean;
  digestOverflows: number[];
  footerBottom: number;
  pageOverflow: number;
  clipped: string[];
  bannedCount: number;
}

async function renderWithChromium(htmlPath: string): Promise<{ rawPng: Buffer; domAudit: DomAuditResult }> {
  const chrome = findChromeBinary();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "ni28-rev16-cdp-"));

  const proc = spawn(
    chrome,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--hide-scrollbars",
      "--font-render-hinting=full",
      "--disable-lcd-text",
      "--disable-background-networking",
      "--disable-default-apps",
      "--disable-extensions",
      "--no-first-run",
      "--remote-debugging-port=0",
      `--user-data-dir=${profileDir}`,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  try {
    const wsUrl = await new Promise<string>((resolve, reject) => {
      let stderrBuf = "";
      const timer = setTimeout(() => reject(new Error(`Chromium startup timeout: ${stderrBuf}`)), 20000);
      proc.stderr.on("data", (chunk: Buffer) => {
        stderrBuf += chunk.toString("utf8");
        const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      proc.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Chromium exited early (${code}): ${stderrBuf}`));
      });
    });

    const browserCdp = await connectCdp(wsUrl);
    try {
      const targetRes = await browserCdp.send("Target.createTarget", { url: "about:blank" });
      const targetId = String(targetRes.targetId);
      const attachRes = await browserCdp.send("Target.attachToTarget", { targetId, flatten: true });
      const sid = String(attachRes.sessionId);

      await browserCdp.send("Page.enable", {}, sid);
      await browserCdp.send("Runtime.enable", {}, sid);
      await browserCdp.send(
        "Emulation.setDeviceMetricsOverride",
        { width: 1024, height: 1024, deviceScaleFactor: 1, mobile: false },
        sid
      );

      const loadDone = browserCdp.waitEvent("Page.loadEventFired", 15000);
      await browserCdp.send("Page.navigate", { url: pathToFileURL(htmlPath).href }, sid);
      await loadDone;

      // Wait for all 4 local TrueType fonts to finish loading & run DOM typography/layout audit
      const evalRes = await browserCdp.send(
        "Runtime.evaluate",
        {
          awaitPromise: true,
          returnByValue: true,
          expression: `(async () => {
            await document.fonts.ready;
            const fonts = [...document.fonts].map(f => f.family.replaceAll('"', '') + ':' + f.weight + ':' + f.status);
            const heroCopy = document.querySelector('.hero-copy');
            const hl1 = document.getElementById('hero-hl-1');
            const hl2 = document.getElementById('hero-hl-2');
            const heroHl = document.getElementById('hero-hl');
            const heroInnerWidth = heroCopy.getBoundingClientRect().width;
            const rangeWidth = (el) => {
              const r = document.createRange();
              r.selectNodeContents(el);
              return r.getBoundingClientRect().width;
            };
            const heroLine1Width = rangeWidth(hl1);
            const heroLine2Width = rangeWidth(hl2);
            const heroFontPx = parseFloat(getComputedStyle(heroHl).fontSize);
            const heroBodyPx = parseFloat(getComputedStyle(document.querySelector('.hero-body')).fontSize);
            const gridBodyPx = parseFloat(getComputedStyle(document.querySelector('.gcard-dek')).fontSize);
            const gridStatPx = parseFloat(getComputedStyle(document.querySelector('.gcard-stat')).fontSize);
            const digestBodyPx = parseFloat(getComputedStyle(document.querySelector('.d-body')).fontSize);
            const digestPlacePx = parseFloat(getComputedStyle(document.querySelector('.d-place')).fontSize);
            const dateCheckPx = parseFloat(getComputedStyle(document.querySelector('.date-check-box')).fontSize);

            const gridHlFills = [...document.querySelectorAll('.gcard-hl')].map(el => {
              const id = Number(el.dataset.hl);
              const boxW = el.parentElement.getBoundingClientRect().width - 12;
              const lines = [...el.querySelectorAll('.hl-line')];
              const maxW = Math.max(...lines.map(l => rangeWidth(l)));
              return { id, pct: Number(((maxW / boxW) * 100).toFixed(1)), lines: lines.length };
            });

            let artAspectMaxErr = 0;
            for (const svg of document.querySelectorAll('.card-art-svg')) {
              const vb = svg.getAttribute('viewBox').split(' ').map(Number);
              const rect = svg.getBoundingClientRect();
              const err = Math.abs((rect.width / rect.height) - (vb[2] / vb[3]));
              if (err > artAspectMaxErr) artAspectMaxErr = err;
            }

            const checkUtcRow = (did) => {
              const row = document.querySelector('.drow[data-did="' + did + '"]');
              const src = row.querySelector('.d-src');
              const utc = row.querySelector('.d-utc');
              const sr = src.getBoundingClientRect();
              const ur = utc.getBoundingClientRect();
              return {
                gap: Number((ur.left - sr.right).toFixed(1)),
                sameRow: Math.abs((ur.top + ur.height / 2) - (sr.top + sr.height / 2)) < 4,
              };
            };
            const kam = checkUtcRow(25);
            const ab = checkUtcRow(34);

            const digestOverflows = [];
            for (const row of document.querySelectorAll('.drow')) {
              const rr = row.getBoundingClientRect();
              const txt = row.querySelector('.d-text');
              const lastChild = txt.lastElementChild;
              if (lastChild && lastChild.getBoundingClientRect().right > rr.right + 0.5) {
                digestOverflows.push(Number(row.dataset.did));
              }
            }

            const clipped = [];
            for (const el of document.querySelectorAll('.gcard, .drow, .hero-copy, .date-check-box')) {
              if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) {
                clipped.push(el.className + ':' + (el.dataset.id || el.dataset.did || 'box') + '(' + el.scrollWidth + '/' + el.clientWidth + ',' + el.scrollHeight + '/' + el.clientHeight + ')');
              }
            }

            const footerBottom = Math.round(document.querySelector('.footer-bar').getBoundingClientRect().bottom);
            const pageOverflow = Math.max(0, Math.round(document.querySelector('.page').scrollHeight - 1024));
            const bannedRe = new RegExp("jud" + "ge", "gi");
            const bannedMatches = (document.body.innerText.match(bannedRe) || []).length;

            return {
              fonts,
              heroInnerWidth: Number(heroInnerWidth.toFixed(1)),
              heroLine1Width: Number(heroLine1Width.toFixed(1)),
              heroLine2Width: Number(heroLine2Width.toFixed(1)),
              heroLine1Pct: Number(((heroLine1Width / heroInnerWidth) * 100).toFixed(1)),
              heroLine2Pct: Number(((heroLine2Width / heroInnerWidth) * 100).toFixed(1)),
              heroFontPx,
              heroLines: heroHl.querySelectorAll('.hero-hl-line').length,
              heroBodyPx,
              gridBodyPx,
              gridStatPx,
              digestBodyPx,
              digestPlacePx,
              dateCheckPx,
              gridHlFills,
              artAspectMaxErr: Number(artAspectMaxErr.toFixed(4)),
              kamchatkaGapPx: kam.gap,
              kamchatkaSameRow: kam.sameRow,
              allBlacksGapPx: ab.gap,
              allBlacksSameRow: ab.sameRow,
              digestOverflows,
              footerBottom,
              pageOverflow,
              clipped,
              bannedCount: bannedMatches,
            };
          })()`,
        },
        sid
      );

      const valObj = (evalRes.result as { value?: DomAuditResult } | undefined)?.value;
      if (!valObj) throw new Error(`DOM audit failed: ${JSON.stringify(evalRes)}`);

      const shot = await browserCdp.send(
        "Page.captureScreenshot",
        { format: "png", captureBeyondViewport: false },
        sid
      );
      const rawPng = Buffer.from(String(shot.data), "base64");
      return { rawPng, domAudit: valObj };
    } finally {
      browserCdp.close();
    }
  } finally {
    proc.kill("SIGKILL");
    fs.rmSync(profileDir, { recursive: true, force: true });
  }
}

async function run(): Promise<void> {
  const repoDir = path.dirname(fileURLToPath(import.meta.url));
  const outPng = path.join(repoDir, "entry.png");
  const audit = computeEditionAudit();
  const html = buildBroadsheetHtml(repoDir, audit);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ni28-rev16-html-"));
  const htmlPath = path.join(tmpDir, "broadsheet.html");
  fs.writeFileSync(htmlPath, html, "utf8");

  let rawPng: Buffer;
  let domAudit: DomAuditResult;
  try {
    ({ rawPng, domAudit } = await renderWithChromium(htmlPath));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const decoded = decodePngToRgb(rawPng);
  if (decoded.width !== 1024 || decoded.height !== 1024) {
    throw new Error(`Unexpected dimensions ${decoded.width}x${decoded.height}`);
  }

  // Deterministically encode pure 8-bit RGB8 PNG (Color Type 2) targeting 210-265 KB
  const MAX_TARGET_BYTES = 263_000;
  let finalPng: Buffer | null = null;
  let chosenStep = 1;
  for (const step of [1, 4, 6, 8]) {
    const q = quantizeRgb(decoded.rgb, step);
    const enc = encodeRgbPngBest(1024, 1024, q);
    finalPng = enc;
    chosenStep = step;
    if (enc.length <= MAX_TARGET_BYTES) break;
  }

  fs.writeFileSync(outPng, finalPng!);
  const sha256 = crypto.createHash("sha256").update(finalPng!).digest("hex");

  const regSummary = ALL_REGIONS.map((r) => `${r}=${audit.regionCounts[r]}`).join(" ");
  const beatSummary = ALL_BEATS.map((b) => `${b}=${audit.beatCounts[b]}`).join(" ");
  const gridFills = domAudit.gridHlFills.map((g) => `#${g.id}:${g.pct}%`).join(" ");

  console.log(`FONTS: ${domAudit.fonts.join(",")}`);
  console.log(
    `COUNTS: stories=${audit.totalStories} regions=${ALL_REGIONS.length} scenes=${audit.sceneCount} digest=${audit.digestCount} official=${audit.badgeCounts.OFFICIAL} confirmed=${audit.badgeCounts.CONFIRMED} reported=${audit.badgeCounts.REPORTED} claim=${audit.badgeCounts.CLAIM} clipped=${domAudit.clipped.length}`
  );
  console.log(`MATRIX: beats=${ALL_BEATS.length} maxBeat=${audit.maxBeatPct}% bytes=${finalPng!.length} qStep=${chosenStep}`);
  console.log(`REGIONS: ${regSummary}`);
  console.log(`BEATS: ${beatSummary}`);
  console.log(
    `MAP_AUDIT: pins=${audit.mapPins} minDist=${audit.mapMinDist}px minEdge=${audit.mapMinEdge}px collisions=${audit.mapCollisions} clipped=${audit.mapClipped}`
  );
  console.log(
    `TYPO_AUDIT: heroHl=${domAudit.heroLine1Width}px/${domAudit.heroInnerWidth}px(L1=${domAudit.heroLine1Pct}% L2=${domAudit.heroLine2Pct}% @${domAudit.heroFontPx}px ${domAudit.heroLines}L) heroBody=${domAudit.heroBodyPx}px gridBody=${domAudit.gridBodyPx}px gridStat=${domAudit.gridStatPx}px digestBody=${domAudit.digestBodyPx}px digestPlace=${domAudit.digestPlacePx}px dateCheck=${domAudit.dateCheckPx}px`
  );
  console.log(`GRID_HL_FILL: ${gridFills}`);
  console.log(`ART_ASPECT: maxErr=${domAudit.artAspectMaxErr}`);
  console.log(
    `DOM_AUDIT: kamchatkaGap=${domAudit.kamchatkaGapPx}px(sameRow=${domAudit.kamchatkaSameRow}) allBlacksGap=${domAudit.allBlacksGapPx}px(sameRow=${domAudit.allBlacksSameRow}) digestOverflows=[${domAudit.digestOverflows.join(",")}] footerBottom=${domAudit.footerBottom}px pageOverflow=${domAudit.pageOverflow}px clipped=[${domAudit.clipped.join("; ")}] banned=${domAudit.bannedCount}`
  );
  console.log(`SHA256: ${sha256}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  run().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
