// Rev14 Editorial Broadsheet Renderer — news-image-20261128 (Saturday, 28 November 2026)
// Pure Node 22+ stdlib + local headless Chromium via CDP + bundled Noto Serif & Noto Sans TrueType fonts.
// Zero network access, zero animations, zero Date/clock calls, zero randomness.
// Deterministically re-encodes Chromium screenshot into pure 8-bit Truecolor RGB8 PNG (Color Type 2).

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import http from "node:http";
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
  displayPill: string;
  beat: BeatKey;
  badge: BadgeTier;
  headlineLines: [string, string];
  body: string;
  statLead: string;
  statRest: string;
  timestamp: string;
  isExactUtc: boolean;
  source: string;
  mapLabel: string;
  lat: number;
  lon: number;
  badgePos: [number, number];
  artId: string;
}

export interface DigestStory {
  id: number;
  region: RegionKey;
  beat: BeatKey;
  lead: string;
  text: string;
  source: string;
  utcStamp?: string;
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

export const BADGE_COLORS: Record<BadgeTier, { bg: string; fg: string; def: string }> = {
  OFFICIAL: { bg: "#1E3A8A", fg: "#FFFFFF", def: "govt/court" },
  CONFIRMED: { bg: "#166534", fg: "#FFFFFF", def: "2 sources" },
  REPORTED: { bg: "#B45309", fg: "#FFFFFF", def: "1 source" },
  CLAIM: { bg: "#991B1B", fg: "#FFFFFF", def: "hedged" },
};

export const TIMELINE_NODES: ReadonlyArray<{ time: string; label: string }> = [
  { time: "~05:30", label: "Kunar blast" },
  { time: "08:00", label: "Taiwan polls close" },
  { time: "09:30", label: "Victoria concession" },
  { time: "13:30", label: "Macy's parade" },
  { time: "17:30", label: "LA quake" },
  { time: "20:00", label: "Libertadores kick-off" },
];

export const SCENE_STORIES: readonly SceneStory[] = [
  {
    id: 1,
    kind: "hero",
    region: "E. ASIA",
    displayPill: "E. ASIA",
    beat: "Politics",
    badge: "CONFIRMED",
    headlineLines: ["KMT keeps Taipei", "as Taiwan votes"],
    body: "Prop. 22 nuclear revival passes (~62%); Taipei says 33 PLA aircraft & 8 ships.",
    statLead: "DPP doubles 2022 tally:",
    statRest: "Flips Taichung; ends nuclear-free policy.",
    timestamp: "08:00 UTC (polls close)",
    isExactUtc: true,
    source: "Focus Taiwan/CNA · AP",
    mapLabel: "Taipei",
    lat: 25.03,
    lon: 121.56,
    badgePos: [274, 37],
    artId: "taiwan",
  },
  {
    id: 2,
    kind: "grid",
    region: "S. ASIA",
    displayPill: "S. ASIA",
    beat: "Disaster",
    badge: "CONFIRMED",
    headlineLines: ["Afghan school blast", "kills 10 in Kunar"],
    body: "Officials say explosives depot blew beside Asadabad school; mostly kids hit.",
    statLead: "10 dead, 110 hurt:",
    statRest: "Classrooms fell; officials blame depot neglect & open probe.",
    timestamp: "~05:30 UTC",
    isExactUtc: true,
    source: "AP · SCMP",
    mapLabel: "Kunar",
    lat: 34.87,
    lon: 71.15,
    badgePos: [215, 15],
    artId: "kunar",
  },
  {
    id: 3,
    kind: "grid",
    region: "OCEANIA",
    displayPill: "OCEANIA",
    beat: "Politics",
    badge: "CONFIRMED",
    headlineLines: ["Victoria Liberals end", "12-year Labor rule"],
    body: "Coalition wins landslide; Jess Wilson set to lead as first elected woman premier.",
    statLead: "12-year Labor end:",
    statRest: "Deputy Premier Ben Carroll loses Niddrie in state swing.",
    timestamp: "09:30 UTC",
    isExactUtc: true,
    source: "The Guardian · ABC",
    mapLabel: "Melbourne",
    lat: -37.81,
    lon: 144.96,
    badgePos: [297, 83],
    artId: "victoria",
  },
  {
    id: 4,
    kind: "grid",
    region: "SE ASIA",
    displayPill: "SE ASIA",
    beat: "Conflict",
    badge: "REPORTED",
    headlineLines: ["Myanmar wedding", "strike kills ~20"],
    body: "Group says airstrike hits displaced families' wedding at Moe Bye; 40+ hurt.",
    statLead: "40+ wounded:",
    statRest: "Witnesses say displaced civilians & kids hit in southern Shan.",
    timestamp: "SAT 28 NOV",
    isExactUtc: false,
    source: "The Guardian",
    mapLabel: "Moe Bye",
    lat: 19.75,
    lon: 97.10,
    badgePos: [243, 55],
    artId: "myanmar",
  },
  {
    id: 5,
    kind: "grid",
    region: "E. EUR",
    displayPill: "E. EUR",
    beat: "Conflict",
    badge: "CLAIM",
    headlineLines: ["Russia claims 1,246", "drones downed"],
    body: "123 near Moscow; Moscow calls it a record. Strikes also hit Ukraine.",
    statLead: "1,246 drones:",
    statRest: "Kyiv has not confirmed count; reports hits on Russian oil sites.",
    timestamp: "SAT 28 NOV",
    isExactUtc: false,
    source: "CBS News",
    mapLabel: "Moscow",
    lat: 55.75,
    lon: 37.62,
    badgePos: [158, 13],
    artId: "russia",
  },
  {
    id: 6,
    kind: "grid",
    region: "M. EAST",
    displayPill: "M. EAST",
    beat: "Conflict",
    badge: "CLAIM",
    headlineLines: ["Saudi says Houthi", "missile downed"],
    body: "Riyadh intercept; Xinhua reports retaliation hits Sanaa & Mokha plant.",
    statLead: "15 hurt in Sanaa:",
    statRest: "Houthi media cite capital casualties & Mokha power plant fire.",
    timestamp: "SAT 28 NOV",
    isExactUtc: false,
    source: "Xinhua",
    mapLabel: "Riyadh",
    lat: 24.71,
    lon: 46.67,
    badgePos: [195, 49],
    artId: "saudi",
  },
  {
    id: 7,
    kind: "grid",
    region: "LATAM",
    displayPill: "S. ATLANTIC",
    beat: "Economy",
    badge: "OFFICIAL",
    headlineLines: ["Sea court rejects", "Falklands oil halt"],
    body: "Tribunal rejects Argentina bid to suspend UK Sea Lion offshore oil project.",
    statLead: "18-3 ruling:",
    statRest: "Cites UNCLOS sovereignty limit; Sea Lion drilling proceeds.",
    timestamp: "SAT 28 NOV",
    isExactUtc: false,
    source: "ITLOS",
    mapLabel: "Falklands",
    lat: -51.70,
    lon: -57.85,
    badgePos: [92, 87],
    artId: "falklands",
  },
  {
    id: 8,
    kind: "grid",
    region: "N. AMER",
    displayPill: "N. AMER",
    beat: "Disaster",
    badge: "OFFICIAL",
    headlineLines: ["M5.0 quake shakes", "Los Angeles"],
    body: "Offshore Manhattan Beach at 17:30 UTC; brief LAX checks, no tsunami.",
    statLead: "M4.5 aftershock:",
    statRest: "Dozens followed ShakeAlert; strongest L.A. quake in 12 yrs.",
    timestamp: "17:30 UTC",
    isExactUtc: true,
    source: "USGS",
    mapLabel: "L.A.",
    lat: 33.88,
    lon: -118.41,
    badgePos: [15, 46],
    artId: "la_quake",
  },
  {
    id: 9,
    kind: "grid",
    region: "E. EUR",
    displayPill: "E. EUR",
    beat: "Diplomacy",
    badge: "CONFIRMED",
    headlineLines: ["Tbilisi rally draws", "tens of thousands"],
    body: "Pro-EU march marks 2 yrs since Georgia shelved EU accession talks.",
    statLead: "3 march columns:",
    statRest: "Opposition faces court ban bid; Zourabichvili backed rally.",
    timestamp: "SAT 28 NOV",
    isExactUtc: false,
    source: "AFP · Arab News",
    mapLabel: "Tbilisi",
    lat: 41.72,
    lon: 44.80,
    badgePos: [188, 13],
    artId: "tbilisi",
  },
  {
    id: 10,
    kind: "grid",
    region: "W. EUR",
    displayPill: "W. EUR",
    beat: "Disaster",
    badge: "CONFIRMED",
    headlineLines: ["1,200+ migrants", "arrive on Crete"],
    body: "Arrivals from Libya land on Crete & Gavdos; 2 dead in sea crossings.",
    statLead: "41 rescued off Gavdos:",
    statRest: "Frontex & Greek crews aided boats; island shelters strained.",
    timestamp: "SAT 28 NOV",
    isExactUtc: false,
    source: "AP · AFP",
    mapLabel: "Crete",
    lat: 35.15,
    lon: 24.90,
    badgePos: [143, 35],
    artId: "crete",
  },
  {
    id: 11,
    kind: "grid",
    region: "LATAM",
    displayPill: "LATAM",
    beat: "Culture",
    badge: "CONFIRMED",
    headlineLines: ["Palmeiras win 4th", "Libertadores title"],
    body: "Sosa 52' winner beats Estudiantes 1-0 in Montevideo final.",
    statLead: "Brazil leads 26-25:",
    statRest: "Breaks 25-25 all-time national title tie with Argentina.",
    timestamp: "20:00 UTC",
    isExactUtc: true,
    source: "CONMEBOL · FIFA",
    mapLabel: "Montevideo",
    lat: -34.90,
    lon: -56.16,
    badgePos: [62, 68],
    artId: "copa",
  },
  {
    id: 12,
    kind: "grid",
    region: "S.S. AFR",
    displayPill: "S.S. AFR",
    beat: "Culture",
    badge: "OFFICIAL",
    headlineLines: ["South Africa holds", "state funeral"],
    body: "Mlambo-Ngcuka honoured in Eastern Cape; Ramaphosa gives eulogy.",
    statLead: "Aged 71, 1st woman DP:",
    statRest: "Ex-UN Women chief buried with Category 2 state rites.",
    timestamp: "SAT 28 NOV",
    isExactUtc: false,
    source: "The Presidency SA",
    mapLabel: "E. Cape",
    lat: -32.98,
    lon: 27.87,
    badgePos: [165, 86],
    artId: "sa_funeral",
  },
  {
    id: 13,
    kind: "grid",
    region: "N. AMER",
    displayPill: "N. AMER",
    beat: "Culture",
    badge: "CONFIRMED",
    headlineLines: ["Macy's 100th rolls", "2 days late in NYC"],
    body: "First storm delay in 100 yrs; NYC 2.5-mile centennial route runs clear.",
    statLead: "28 floats, 100 balloons:",
    statRest: "Clear skies after delay; Gaynor & LL Cool J on route.",
    timestamp: "13:30 UTC",
    isExactUtc: true,
    source: "AP · CBS",
    mapLabel: "New York",
    lat: 40.76,
    lon: -73.98,
    badgePos: [76, 17],
    artId: "macys",
  },
];

export const DIGEST_STORIES: readonly DigestStory[] = [
  // Column 1 (14..22)
  { id: 14, region: "N. AFR", beat: "Politics", lead: "Algeria", text: "Local polls: 24M eligible; 34.5% turnout", source: "Africanews · APS" },
  { id: 15, region: "M. EAST", beat: "Politics", lead: "Israel", text: "Netanyahu offers Eisenkot 1st PM term", source: "The Guardian" },
  { id: 16, region: "S. ASIA", beat: "Tech", lead: "Tiangong", text: "Pakistan PM calls Zeeshan Ali in orbit", source: "AP" },
  { id: 17, region: "SE ASIA", beat: "Health", lead: "Jakarta", text: "Prabowo opens robotic cardiac tower", source: "Kompas · Antara" },
  { id: 18, region: "SE ASIA", beat: "Trade", lead: "Thailand", text: "Plans chemical export ban", source: "Bangkok Post · The Nation" },
  { id: 19, region: "S.S. AFR", beat: "Health", lead: "Somalia", text: "1.4M kids polio drive in 30 districts", source: "Somalia MoH" },
  { id: 20, region: "N. AMER", beat: "Culture", lead: "Football", text: "Canada beats Panama 4-0, WC & LA28", source: "Concacaf · AP" },
  { id: 21, region: "W. EUR", beat: "Trade", lead: "EU Trade", text: "Proposes hybrid CO2 delay to 2030", source: "Reuters" },
  { id: 22, region: "E. ASIA", beat: "Tech", lead: "S. Korea", text: "Starts 2.4GW AI data hub", source: "Korea Herald · Chosun Ilbo" },

  // Column 2 (23..31)
  { id: 23, region: "W. EUR", beat: "Culture", lead: "Brentford", text: "Routs Man Utd 4-0, Old Trafford", source: "NBC Sports · Al Jazeera" },
  { id: 24, region: "W. EUR", beat: "Politics", lead: "Paris", text: "Thousands march against femicide", source: "AFP" },
  { id: 25, region: "LATAM", beat: "Climate", lead: "Peru/Ecuador", text: "El Niño floods Piura; red alert", source: "AP · The Guardian" },
  { id: 26, region: "E. EUR", beat: "Politics", lead: "Tirana", text: "Protests turn violent; 30+ hurt", source: "Washington Post · LA Times" },
  { id: 27, region: "E. ASIA", beat: "Disaster", lead: "Kamchatka", text: "Deep M6.7 quake hits Russia", source: "USGS", utcStamp: "13:15 UTC" },
  { id: 28, region: "M. EAST", beat: "Economy", lead: "Iran", text: "Rial hits record low ~2.99M/$1", source: "Reuters · Arab News" },
  { id: 29, region: "M. EAST", beat: "Culture", lead: "Qatar GP", text: "Russell takes Lusail pole", source: "Formula 1 · Motorsport.com" },
  { id: 30, region: "GLOBAL", beat: "Health", lead: "WHO", text: "Urges measles action in S. & SE Asia", source: "WHO" },
  { id: 31, region: "SE ASIA", beat: "Climate", lead: "SE Asia", text: "KL floods; Thai 14-province alert", source: "Malay Mail · The Star" },

  // Column 3 (32..40)
  { id: 32, region: "SE ASIA", beat: "Trade", lead: "Vietnam", text: "Mekong summits back Smart Dry Port", source: "VNA · VietnamNet" },
  { id: 33, region: "S. ASIA", beat: "Politics", lead: "India", text: "Gandhi slams delimitation bill", source: "The Hindu · Indian Express" },
  { id: 34, region: "N. AFR", beat: "Diplomacy", lead: "Sudan", text: "Army chief accuses 4 states on RSF", source: "Sudan Tribune" },
  { id: 35, region: "LATAM", beat: "Diplomacy", lead: "Albanese", text: "Exits Costa Rica after 50h entry bar", source: "AP · Al-Monitor" },
  { id: 36, region: "OCEANIA", beat: "Climate", lead: "Flinders", text: "Fire burns Sat: 16,134 ha; rain hits", source: "AAP · The Guardian" },
  { id: 37, region: "OCEANIA", beat: "Culture", lead: "All Blacks", text: "Beat England 26-8, 3rd", source: "The Guardian · CNA", utcStamp: "16:40 UTC" },
  { id: 38, region: "E. EUR", beat: "Economy", lead: "Kyiv", text: "Sanctions 67 firms; bars grid leaks", source: "Ukrinform · The Guardian" },
  { id: 39, region: "GLOBAL", beat: "Culture", lead: "Chess", text: "Gukesh & Sindarov level 2-2, Geneva", source: "The Guardian" },
  { id: 40, region: "W. EUR", beat: "Tech", lead: "UK DWP", text: "Confirms cyberattack Sat; pay intact", source: "UK DWP · The Times" },
];

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// =============================================================================
// Programmatic Matrix & Map Geometry Audits
// =============================================================================

const MAP_W = 314;
const MAP_H = 100;
const MAP_LON_MIN = -135;
const MAP_LON_MAX = 175;
const MAP_LAT_MIN = -62;
const MAP_LAT_MAX = 72;
const MAP_PIN_R = 6.2;

function projectLatLon(lat: number, lon: number): [number, number] {
  const x = ((lon - MAP_LON_MIN) / (MAP_LON_MAX - MAP_LON_MIN)) * MAP_W;
  const y = ((MAP_LAT_MAX - lat) / (MAP_LAT_MAX - MAP_LAT_MIN)) * MAP_H;
  return [Number(x.toFixed(1)), Number(y.toFixed(1))];
}

interface EditionAudit {
  totalStories: number;
  sceneCount: number;
  digestCount: number;
  regionCounts: Record<RegionKey, number>;
  beatCounts: Record<BeatKey, number>;
  badgeCounts: Record<BadgeTier, number>;
  maxBeatPct: number;
  mapMinDist: number;
  mapMinEdge: number;
  mapCollisions: number;
  mapClipped: number;
}

function computeAudit(): EditionAudit {
  const regionCounts = Object.fromEntries(ALL_REGIONS.map((r) => [r, 0])) as Record<RegionKey, number>;
  const beatCounts = Object.fromEntries(ALL_BEATS.map((b) => [b, 0])) as Record<BeatKey, number>;
  const badgeCounts: Record<BadgeTier, number> = { OFFICIAL: 0, CONFIRMED: 0, REPORTED: 0, CLAIM: 0 };

  for (const s of SCENE_STORIES) {
    regionCounts[s.region]++;
    beatCounts[s.beat]++;
    badgeCounts[s.badge]++;
  }
  for (const d of DIGEST_STORIES) {
    regionCounts[d.region]++;
    beatCounts[d.beat]++;
  }

  const totalStories = SCENE_STORIES.length + DIGEST_STORIES.length;
  const regionSum = Object.values(regionCounts).reduce((a, b) => a + b, 0);
  const beatSum = Object.values(beatCounts).reduce((a, b) => a + b, 0);
  const badgeSum = Object.values(badgeCounts).reduce((a, b) => a + b, 0);

  if (totalStories !== 40 || regionSum !== 40 || beatSum !== 40 || badgeSum !== 13) {
    throw new Error(`Count invariant failed: stories=${totalStories} regions=${regionSum} beats=${beatSum} badges=${badgeSum}`);
  }
  for (const r of ALL_REGIONS) {
    if (regionCounts[r] < 2 || regionCounts[r] > 5) {
      throw new Error(`Region ${r} out of range 2..5: ${regionCounts[r]}`);
    }
  }
  let maxBeat = 0;
  for (const b of ALL_BEATS) {
    if (beatCounts[b] < 3) {
      throw new Error(`Beat ${b} below minimum 3: ${beatCounts[b]}`);
    }
    if (beatCounts[b] > maxBeat) maxBeat = beatCounts[b];
  }
  const maxBeatPct = (maxBeat / totalStories) * 100;
  if (maxBeatPct > 20.0001) {
    throw new Error(`Max beat exceeds 20%: ${maxBeatPct.toFixed(1)}%`);
  }

  let mapMinDist = 9999;
  let mapMinEdge = 9999;
  let mapCollisions = 0;
  let mapClipped = 0;

  for (let i = 0; i < SCENE_STORIES.length; i++) {
    const [bx, by] = SCENE_STORIES[i].badgePos;
    const edge = Math.min(bx - MAP_PIN_R, MAP_W - (bx + MAP_PIN_R), by - MAP_PIN_R, MAP_H - (by + MAP_PIN_R));
    if (edge < mapMinEdge) mapMinEdge = edge;
    if (edge < 0) mapClipped++;
    for (let j = i + 1; j < SCENE_STORIES.length; j++) {
      const [ox, oy] = SCENE_STORIES[j].badgePos;
      const dist = Math.hypot(bx - ox, by - oy);
      if (dist < mapMinDist) mapMinDist = dist;
      if (dist < MAP_PIN_R * 2 + 1.5) mapCollisions++;
    }
  }

  if (mapCollisions > 0 || mapClipped > 0) {
    throw new Error(`Map audit failed: collisions=${mapCollisions} clipped=${mapClipped}`);
  }

  return {
    totalStories,
    sceneCount: SCENE_STORIES.length,
    digestCount: DIGEST_STORIES.length,
    regionCounts,
    beatCounts,
    badgeCounts,
    maxBeatPct,
    mapMinDist,
    mapMinEdge,
    mapCollisions,
    mapClipped,
  };
}

// =============================================================================
// World Map SVG (Equirectangular Projection, Accurate Coastlines, Leader Lines)
// =============================================================================

const WORLD_POLYGONS: ReadonlyArray<ReadonlyArray<[number, number]>> = [
  // North America
  [
    [60, -135], [68, -134], [70, -110], [66, -86], [58, -64], [52, -56], [45, -62], [41, -70],
    [35, -75], [25, -80], [29, -84], [29, -95], [22, -98], [18, -94], [14, -84], [8, -79],
    [10, -85], [16, -96], [23, -106], [31, -114], [34, -119], [42, -124], [50, -128], [58, -135],
  ],
  // Greenland
  [[60, -45], [66, -53], [72, -55], [72, -22], [65, -35]],
  // South America
  [
    [11, -75], [10, -62], [5, -52], [0, -50], [-6, -35], [-15, -39], [-23, -43], [-34, -53],
    [-42, -64], [-53, -68], [-55, -71], [-44, -74], [-30, -72], [-18, -71], [-5, -81], [4, -77],
  ],
  // Falklands
  [[-51.2, -61.0], [-51.2, -57.5], [-52.3, -57.5], [-52.3, -61.0]],
  // UK & Ireland
  [[50, -5], [58, -6], [58, -2], [51, 1]],
  // Europe & Eurasia
  [
    [36, -9], [43, -9], [44, -1], [49, -4], [51, 2], [54, 8], [58, 5], [65, 11], [70, 20],
    [70, 32], [67, 45], [70, 68], [72, 105], [70, 145], [66, 174], [60, 164], [52, 158],
    [55, 138], [44, 135], [35, 129], [38, 125], [40, 120], [31, 122], [22, 114], [20, 106],
    [10, 109], [9, 104], [14, 100], [6, 101], [2, 103], [7, 98], [16, 97], [22, 91], [21, 87],
    [8, 77], [22, 69], [25, 62], [27, 56], [30, 48], [26, 51], [22, 59], [13, 44], [28, 35],
    [31, 34], [37, 36], [36, 27], [40, 26], [37, 23], [40, 19], [45, 14], [40, 16], [44, 9],
    [42, 3], [36, -5],
  ],
  // Crete
  [[35.5, 23.6], [35.5, 26.2], [34.9, 26.2], [34.9, 23.6]],
  // Africa
  [
    [35, -6], [37, 10], [32, 15], [31, 32], [22, 37], [12, 44], [11, 51], [2, 45], [-8, 39],
    [-16, 40], [-26, 33], [-34, 26], [-34, 18], [-22, 14], [-10, 13], [4, 9], [5, -4], [11, -16],
    [21, -17], [30, -10],
  ],
  // Madagascar
  [[-13, 49], [-16, 50], [-25, 47], [-25, 44], [-16, 45]],
  // Sri Lanka
  [[9.5, 80.2], [6.2, 81.5], [6.2, 79.8]],
  // Taiwan
  [[25.3, 121.5], [22.0, 121.0], [22.6, 120.2], [25.0, 120.9]],
  // Japan
  [[31, 131], [35, 136], [40, 141], [44, 145], [43, 140], [36, 136], [33, 130]],
  // Sumatra & Java & Borneo
  [[5, 95], [-6, 105], [-7, 114], [-8, 114], [-6, 103], [4, 96]],
  [[6, 116], [1, 118], [-3, 116], [-3, 110], [2, 109]],
  // Philippines
  [[18, 120], [18, 122], [8, 126], [8, 123]],
  // New Guinea
  [[-2, 133], [-5, 141], [-10, 150], [-8, 140], [-4, 132]],
  // Australia
  [
    [-12, 131], [-12, 136], [-16, 136], [-11, 142], [-20, 149], [-28, 153], [-37, 150],
    [-38, 141], [-33, 134], [-35, 116], [-22, 114], [-16, 123],
  ],
  // Tasmania
  [[-40.8, 144.8], [-40.8, 148.2], [-43.5, 147.8], [-43.2, 145.2]],
  // New Zealand
  [[-35, 173], [-39, 175], [-46, 168], [-45, 166], [-39, 172]],
];

function renderWorldMapSvg(): string {
  const landPaths = WORLD_POLYGONS.map((poly) => {
    const pts = poly.map(([lat, lon]) => projectLatLon(lat, lon).join(",")).join(" ");
    return `<polygon points="${pts}" fill="#D6CEBC" stroke="#A69C88" stroke-width="0.65" stroke-linejoin="round"/>`;
  }).join("");

  const gridLines = [
    // Equator + Tropics
    `<line x1="0" y1="${projectLatLon(0, 0)[1]}" x2="${MAP_W}" y2="${projectLatLon(0, 0)[1]}" stroke="#C5D3DB" stroke-width="0.6" stroke-dasharray="2,2"/>`,
    `<line x1="0" y1="${projectLatLon(30, 0)[1]}" x2="${MAP_W}" y2="${projectLatLon(30, 0)[1]}" stroke="#D3DFE6" stroke-width="0.45"/>`,
    `<line x1="0" y1="${projectLatLon(-30, 0)[1]}" x2="${MAP_W}" y2="${projectLatLon(-30, 0)[1]}" stroke="#D3DFE6" stroke-width="0.45"/>`,
    `<line x1="${projectLatLon(0, 0)[0]}" y1="0" x2="${projectLatLon(0, 0)[0]}" y2="${MAP_H}" stroke="#D3DFE6" stroke-width="0.45"/>`,
  ].join("");

  const leaders: string[] = [];
  const dots: string[] = [];
  const badges: string[] = [];

  for (const s of SCENE_STORIES) {
    const [px, py] = projectLatLon(s.lat, s.lon);
    const [bx, by] = s.badgePos;
    leaders.push(
      `<line x1="${px}" y1="${py}" x2="${bx}" y2="${by}" stroke="#7F1D1D" stroke-width="1.0" stroke-linecap="round"/>`
    );
    dots.push(`<circle cx="${px}" cy="${py}" r="2.0" fill="#0F172A" stroke="#FFFFFF" stroke-width="0.6"/>`);
    badges.push(
      `<g>
        <circle cx="${bx}" cy="${by}" r="${MAP_PIN_R}" fill="#B91C1C" stroke="#FFFFFF" stroke-width="1.15"/>
        <text x="${bx}" y="${(by + 2.9).toFixed(1)}" text-anchor="middle" font-family="Noto Sans Local" font-size="7.8" font-weight="700" fill="#FFFFFF">${s.id}</text>
      </g>`
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${MAP_W} ${MAP_H}" width="${MAP_W}" height="${MAP_H}" style="display:block;width:100%;height:${MAP_H}px;background:#E5EEF3;border:1px solid #C8BFA8;">
    ${gridLines}
    ${landPaths}
    ${leaders.join("")}
    ${dots.join("")}
    ${badges.join("")}
  </svg>`;
}

// =============================================================================
// 13 Bespoke Unobstructed Flat-Editorial Inline SVG Scenes
// =============================================================================

function renderSceneArt(artId: string): string {
  switch (artId) {
    case "taiwan":
      // Hero 284x140 (caption bar sits below inside container)
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 284 136" width="284" height="140" preserveAspectRatio="none" style="display:block;width:100%;height:140px;">
        <rect width="284" height="136" fill="#B9D3E6"/>
        <rect y="56" width="284" height="44" fill="#CEE1EF"/>
        <rect y="100" width="284" height="36" fill="#E3DACB"/>
        <!-- Misty mountain ridges -->
        <polygon points="0,104 42,68 92,82 148,54 206,74 252,58 284,72 284,110 0,110" fill="#8BA4B8"/>
        <polygon points="0,108 55,84 125,94 195,78 248,88 284,80 284,112 0,112" fill="#68849B"/>
        <!-- Distant PLA aircraft & naval ships -->
        <g fill="#334155">
          <polygon points="196,24 206,27 200,29 202,32 197,29 191,31 196,27"/>
          <polygon points="222,17 234,20 227,22 229,25 224,22 217,24 222,20"/>
          <polygon points="247,29 258,32 251,34 253,37 248,34 242,36 247,32"/>
          <polygon points="212,42 221,44 216,46 217,48 213,46 208,47 212,44"/>
        </g>
        <g fill="#475569">
          <polygon points="225,103 246,103 249,99 240,99 238,95 234,95 233,99 223,99"/>
          <polygon points="256,105 274,105 277,102 269,102 268,99 264,99 263,102 254,102"/>
        </g>
        <!-- Taipei 101 iconic tiered pagoda silhouette -->
        <g>
          <rect x="169" y="8" width="2" height="17" fill="#1E3A5F"/>
          <polygon points="165,25 175,25 177,36 163,36" fill="#2A587A"/>
          <polygon points="162,37 178,37 180,48 160,48" fill="#214E6E"/>
          <polygon points="161,49 179,49 181,60 159,60" fill="#2A587A"/>
          <polygon points="160,61 180,61 182,72 158,72" fill="#214E6E"/>
          <polygon points="159,73 181,73 183,84 157,84" fill="#2A587A"/>
          <polygon points="158,85 182,85 184,96 156,96" fill="#214E6E"/>
          <polygon points="155,97 185,97 188,136 152,136" fill="#1A415E"/>
          <!-- Window bands -->
          <rect x="164" y="40" width="12" height="2" fill="#7FB5D4"/>
          <rect x="163" y="52" width="14" height="2" fill="#7FB5D4"/>
          <rect x="162" y="64" width="16" height="2" fill="#7FB5D4"/>
          <rect x="161" y="76" width="18" height="2" fill="#7FB5D4"/>
          <rect x="160" y="88" width="20" height="2" fill="#7FB5D4"/>
        </g>
        <!-- Civic plaza voters silhouettes -->
        <g fill="#1E293B">
          <circle cx="204" cy="112" r="4"/>
          <rect x="199" y="117" width="10" height="19" rx="2"/>
          <circle cx="220" cy="114" r="3.8"/>
          <rect x="215" y="119" width="10" height="17" rx="2" fill="#334155"/>
          <circle cx="236" cy="113" r="3.8"/>
          <rect x="232" y="118" width="9" height="18" rx="2"/>
        </g>
        <!-- Foreground navy VOTE ballot box & arm casting crisp ballot -->
        <polygon points="16,66 118,66 132,76 132,136 16,136" fill="#1E3A5F"/>
        <polygon points="16,66 118,66 132,76 30,76" fill="#355B87"/>
        <rect x="16" y="76" width="102" height="60" fill="#183254"/>
        <rect x="52" y="70" width="44" height="4" rx="1" fill="#0B192C"/>
        <!-- White ballot paper with crimson stamp -->
        <polygon points="56,50 86,52 82,73 53,71" fill="#FFFDF8" stroke="#CBD5E1" stroke-width="0.9"/>
        <circle cx="69" cy="61" r="4.5" fill="none" stroke="#B91C1C" stroke-width="1.6"/>
        <line x1="66" y1="61" x2="72" y2="61" stroke="#B91C1C" stroke-width="1.5"/>
        <!-- Sleeve & hand holding ballot -->
        <polygon points="0,34 46,38 56,52 44,61 0,53" fill="#0F172A"/>
        <polygon points="44,41 64,44 68,54 58,58 46,54" fill="#F1C29B"/>
        <rect x="33" y="92" width="68" height="26" rx="2" fill="#FFFDF8"/>
        <text x="67" y="111" text-anchor="middle" font-family="Noto Sans Local" font-size="16" font-weight="700" fill="#183254" letter-spacing="1.5">VOTE</text>
      </svg>`;

    case "kunar":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 44" width="244" height="38" preserveAspectRatio="none" style="display:block;width:100%;height:38px;">
        <rect width="244" height="44" fill="#E6D5B8"/>
        <rect y="28" width="244" height="16" fill="#C4AD88"/>
        <!-- Hindu Kush mountain range -->
        <polygon points="0,30 34,12 72,24 114,8 158,21 200,10 244,24 244,32 0,32" fill="#8C7B65"/>
        <!-- Damaged school building -->
        <rect x="16" y="20" width="66" height="20" fill="#B59B78" stroke="#6E5A42" stroke-width="0.8"/>
        <rect x="22" y="25" width="9" height="8" fill="#4B3E31"/>
        <rect x="36" y="25" width="9" height="8" fill="#4B3E31"/>
        <polygon points="62,20 82,20 82,36 72,29 66,34" fill="#594838"/>
        <!-- Billowing multi-lobe smoke plume -->
        <g fill="#4B5563">
          <circle cx="104" cy="24" r="14"/>
          <circle cx="118" cy="18" r="15"/>
          <circle cx="132" cy="25" r="12"/>
          <circle cx="95" cy="17" r="10"/>
        </g>
        <g fill="#6B7280">
          <circle cx="108" cy="15" r="10"/>
          <circle cx="123" cy="12" r="11"/>
        </g>
        <!-- Crisp jagged multi-tongue blast flare -->
        <polygon points="88,36 96,17 104,26 112,8 119,23 128,13 134,27 142,20 138,36" fill="#DC2626"/>
        <polygon points="94,36 101,21 108,28 114,14 120,27 127,19 133,36" fill="#F97316"/>
        <polygon points="101,36 108,24 114,20 121,28 126,36" fill="#FDE047"/>
        <!-- Ambulance with crimson cross -->
        <rect x="158" y="23" width="44" height="16" rx="2" fill="#FFFFFF" stroke="#334155" stroke-width="0.9"/>
        <polygon points="194,23 202,23 206,30 206,39 194,39" fill="#E2E8F0" stroke="#334155" stroke-width="0.9"/>
        <rect x="172" y="26" width="4" height="10" fill="#B91C1C"/>
        <rect x="169" y="29" width="10" height="4" fill="#B91C1C"/>
        <rect x="178" y="20" width="6" height="3" fill="#DC2626"/>
        <circle cx="168" cy="39" r="3.6" fill="#1E293B"/>
        <circle cx="196" cy="39" r="3.6" fill="#1E293B"/>
      </svg>`;

    case "victoria":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 44" width="244" height="38" preserveAspectRatio="none" style="display:block;width:100%;height:38px;">
        <rect width="244" height="44" fill="#BFD8EC"/>
        <rect y="33" width="244" height="11" fill="#8C968A"/>
        <!-- Melbourne distant skyline -->
        <rect x="8" y="16" width="14" height="20" fill="#7D97AD"/>
        <rect x="25" y="11" width="12" height="25" fill="#6B87A0"/>
        <rect x="40" y="19" width="16" height="17" fill="#7D97AD"/>
        <!-- Neoclassical Victorian Parliament House colonnade -->
        <rect x="64" y="15" width="96" height="21" fill="#EFE7D6" stroke="#7A7060" stroke-width="0.8"/>
        <polygon points="60,15 112,5 164,15" fill="#DFD4BD" stroke="#7A7060" stroke-width="0.8"/>
        <rect x="64" y="14" width="96" height="3" fill="#C9BC9E"/>
        <g fill="#FFFDF8" stroke="#8C826E" stroke-width="0.6">
          <rect x="70" y="17" width="5" height="17"/>
          <rect x="81" y="17" width="5" height="17"/>
          <rect x="92" y="17" width="5" height="17"/>
          <rect x="103" y="17" width="5" height="17"/>
          <rect x="114" y="17" width="5" height="17"/>
          <rect x="125" y="17" width="5" height="17"/>
          <rect x="136" y="17" width="5" height="17"/>
          <rect x="147" y="17" width="5" height="17"/>
        </g>
        <rect x="58" y="34" width="108" height="3" fill="#C9BC9E"/>
        <rect x="54" y="37" width="116" height="4" fill="#B5A78C"/>
        <!-- Southern Cross Navy Ballot Box on right (clear of top-right region pill) -->
        <rect x="174" y="23" width="44" height="19" rx="1.5" fill="#1E3A8A" stroke="#0F172A" stroke-width="0.8"/>
        <rect x="186" y="25" width="20" height="2.4" fill="#0B192C"/>
        <polygon points="190,18 203,19 201,26 189,25" fill="#FFFFFF" stroke="#94A3B8" stroke-width="0.6"/>
        <circle cx="183" cy="34" r="1.4" fill="#FDE047"/>
        <circle cx="192" cy="31" r="1.6" fill="#FDE047"/>
        <circle cx="201" cy="35" r="1.4" fill="#FDE047"/>
        <circle cx="196" cy="38" r="1.2" fill="#FDE047"/>
        <circle cx="209" cy="32" r="1.4" fill="#FDE047"/>
      </svg>`;

    case "myanmar":
      // BRIGHTENED per rev14 spec: warm bright saffron sky, vivid bunting, bright wooden pavilion & lanterns + jet
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 44" width="244" height="38" preserveAspectRatio="none" style="display:block;width:100%;height:38px;">
        <rect width="244" height="44" fill="#F6C88A"/>
        <rect y="18" width="244" height="15" fill="#FBE0B4"/>
        <!-- Shan hills -->
        <polygon points="0,33 45,22 104,29 166,20 220,27 244,23 244,44 0,44" fill="#4D7C5B"/>
        <rect y="35" width="244" height="9" fill="#3B6147"/>
        <!-- Bright warm timber wedding pavilion -->
        <rect x="44" y="20" width="136" height="19" fill="#FEF3C7" stroke="#92400E" stroke-width="0.9"/>
        <polygon points="36,21 112,10 188,21" fill="#B45309" stroke="#78350F" stroke-width="0.9"/>
        <rect x="52" y="21" width="4" height="18" fill="#92400E"/>
        <rect x="92" y="21" width="4" height="18" fill="#92400E"/>
        <rect x="132" y="21" width="4" height="18" fill="#92400E"/>
        <rect x="168" y="21" width="4" height="18" fill="#92400E"/>
        <!-- Vivid festive bunting triangles & glowing lanterns -->
        <g>
          <polygon points="54,21 63,21 58.5,28" fill="#DC2626"/>
          <polygon points="64,21 73,21 68.5,28" fill="#F59E0B"/>
          <polygon points="74,21 83,21 78.5,28" fill="#0D9488"/>
          <polygon points="84,21 93,21 88.5,28" fill="#DB2777"/>
          <polygon points="96,21 105,21 100.5,28" fill="#DC2626"/>
          <polygon points="106,21 115,21 110.5,28" fill="#F59E0B"/>
          <polygon points="116,21 125,21 120.5,28" fill="#0D9488"/>
          <polygon points="126,21 135,21 130.5,28" fill="#DB2777"/>
          <polygon points="136,21 145,21 140.5,28" fill="#DC2626"/>
          <polygon points="146,21 155,21 150.5,28" fill="#F59E0B"/>
          <polygon points="156,21 165,21 160.5,28" fill="#0D9488"/>
        </g>
        <!-- Glowing yellow lanterns -->
        <circle cx="72" cy="32" r="3" fill="#FBBF24" stroke="#B45309" stroke-width="0.6"/>
        <circle cx="112" cy="32" r="3" fill="#FBBF24" stroke="#B45309" stroke-width="0.6"/>
        <circle cx="152" cy="32" r="3" fill="#FBBF24" stroke="#B45309" stroke-width="0.6"/>
        <!-- Passing jet silhouette overhead (left-center, clear of badges) -->
        <line x1="22" y1="9" x2="68" y2="11" stroke="#FFFBEB" stroke-width="1.4" stroke-dasharray="3,2"/>
        <polygon points="66,9 84,11 75,13 78,16 70,13 62,15 67,11" fill="#1E293B"/>
      </svg>`;

    case "russia":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 44" width="244" height="38" preserveAspectRatio="none" style="display:block;width:100%;height:38px;">
        <rect width="244" height="44" fill="#0F1C36"/>
        <rect y="35" width="244" height="9" fill="#1E293B"/>
        <!-- St. Basil's colorful domes on left -->
        <rect x="26" y="24" width="60" height="14" fill="#991B1B"/>
        <rect x="33" y="19" width="12" height="19" fill="#B91C1C"/>
        <circle cx="39" cy="16" r="6" fill="#059669"/>
        <polygon points="39,6 36,12 42,12" fill="#FDE047"/>
        <rect x="49" y="14" width="14" height="24" fill="#DC2626"/>
        <circle cx="56" cy="11" r="6.5" fill="#F59E0B"/>
        <polygon points="56,2 53,8 59,8" fill="#FDE047"/>
        <rect x="67" y="19" width="12" height="19" fill="#B91C1C"/>
        <circle cx="73" cy="16" r="5.5" fill="#2563EB"/>
        <polygon points="73,7 70,12 76,12" fill="#FDE047"/>
        <!-- Emerald radar arcs on right -->
        <g fill="none" stroke="#10B981" stroke-width="0.9">
          <path d="M 118 42 A 42 42 0 0 1 202 42"/>
          <path d="M 132 42 A 28 28 0 0 1 188 42"/>
          <path d="M 146 42 A 14 14 0 0 1 174 42"/>
        </g>
        <line x1="160" y1="42" x2="188" y2="10" stroke="#34D399" stroke-width="1.1"/>
        <!-- Delta drones + intercept sparks -->
        <polygon points="122,15 132,18 124,20" fill="#E2E8F0"/>
        <polygon points="145,10 155,13 147,15" fill="#E2E8F0"/>
        <polygon points="174,19 184,22 176,24" fill="#E2E8F0"/>
        <polygon points="136,24 140,19 144,24 140,29" fill="#FDE047"/>
        <polygon points="166,12 170,8 174,12 170,16" fill="#F97316"/>
      </svg>`;

    case "saudi":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 44" width="244" height="38" preserveAspectRatio="none" style="display:block;width:100%;height:38px;">
        <rect width="244" height="44" fill="#F4A261"/>
        <rect y="18" width="244" height="14" fill="#F6BD60"/>
        <!-- Golden desert dunes -->
        <polygon points="0,34 48,26 110,33 175,25 244,32 244,44 0,44" fill="#D9822B"/>
        <polygon points="0,39 68,32 140,38 208,33 244,37 244,44 0,44" fill="#B8621B"/>
        <!-- Riyadh Kingdom Centre iconic parabolic tower -->
        <polygon points="160,38 164,6 177,6 181,38" fill="#334155"/>
        <ellipse cx="170.5" cy="14" rx="4.5" ry="6.5" fill="#F4A261"/>
        <rect x="165" y="7" width="11" height="2" fill="#94A3B8"/>
        <rect x="142" y="22" width="12" height="16" fill="#475569"/>
        <rect x="186" y="24" width="14" height="14" fill="#475569"/>
        <!-- Missile arc + high intercept starburst -->
        <path d="M 28 38 Q 76 16 112 14" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-dasharray="4,2"/>
        <path d="M 156 36 Q 134 22 114 15" fill="none" stroke="#FEF08A" stroke-width="1.4"/>
        <polygon points="113,5 116,12 123,11 117,16 121,23 113,18 106,23 109,16 103,11 110,12" fill="#DC2626"/>
        <circle cx="113" cy="14" r="3.5" fill="#FEF08A"/>
      </svg>`;

    case "falklands":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 44" width="244" height="38" preserveAspectRatio="none" style="display:block;width:100%;height:38px;">
        <rect width="244" height="44" fill="#C4D7E6"/>
        <rect y="28" width="244" height="16" fill="#25638A"/>
        <rect y="35" width="244" height="9" fill="#1B4D6E"/>
        <!-- ITLOS Courthouse facade + gavel left -->
        <rect x="20" y="13" width="66" height="22" fill="#F3EFE4" stroke="#64748B" stroke-width="0.8"/>
        <polygon points="17,13 53,5 89,13" fill="#DFD8C8" stroke="#64748B" stroke-width="0.8"/>
        <g fill="#CBD5E1">
          <rect x="27" y="16" width="5" height="17"/>
          <rect x="38" y="16" width="5" height="17"/>
          <rect x="49" y="16" width="5" height="17"/>
          <rect x="60" y="16" width="5" height="17"/>
          <rect x="71" y="16" width="5" height="17"/>
        </g>
        <!-- Wooden gavel -->
        <rect x="96" y="18" width="16" height="6" rx="1" fill="#78350F" transform="rotate(-24 104 21)"/>
        <rect x="103" y="21" width="18" height="3" fill="#92400E" transform="rotate(25 112 22)"/>
        <!-- Sea Lion offshore oil platform right -->
        <rect x="148" y="21" width="56" height="6" fill="#334155"/>
        <rect x="154" y="27" width="4" height="16" fill="#1E293B"/>
        <rect x="194" y="27" width="4" height="16" fill="#1E293B"/>
        <polygon points="168,21 176,6 184,21" fill="none" stroke="#1E293B" stroke-width="1.6"/>
        <line x1="170" y1="15" x2="182" y2="15" stroke="#1E293B" stroke-width="1.1"/>
        <!-- Flare boom & orange flame -->
        <line x1="198" y1="21" x2="214" y2="14" stroke="#334155" stroke-width="1.3"/>
        <polygon points="214,14 218,8 221,14 217,16" fill="#F97316"/>
        <circle cx="217" cy="13" r="1.8" fill="#FDE047"/>
      </svg>`;

    case "la_quake":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 44" width="244" height="38" preserveAspectRatio="none" style="display:block;width:100%;height:38px;">
        <rect width="244" height="44" fill="#F8E7C8"/>
        <rect y="28" width="244" height="16" fill="#2E86AB"/>
        <polygon points="0,34 86,31 112,44 0,44" fill="#E6C78B"/>
        <!-- Manhattan Beach Pier -->
        <rect x="114" y="25" width="124" height="4" fill="#475569"/>
        <g fill="#334155">
          <rect x="128" y="29" width="3" height="14"/>
          <rect x="148" y="29" width="3" height="14"/>
          <rect x="168" y="29" width="3" height="14"/>
          <rect x="188" y="29" width="3" height="14"/>
          <rect x="208" y="29" width="3" height="14"/>
        </g>
        <!-- Palm trees on coast left -->
        <path d="M 32 39 Q 35 26 30 16" fill="none" stroke="#5C4033" stroke-width="2.4"/>
        <path d="M 30 16 Q 20 13 15 19 M 30 16 Q 24 9 32 10 M 30 16 Q 40 12 44 18 M 30 16 Q 38 17 40 23" fill="none" stroke="#2D6A4F" stroke-width="1.8"/>
        <path d="M 56 38 Q 59 29 55 21" fill="none" stroke="#5C4033" stroke-width="2"/>
        <path d="M 55 21 Q 47 18 43 23 M 55 21 Q 63 18 67 23 M 55 21 Q 56 15 62 17" fill="none" stroke="#2D6A4F" stroke-width="1.6"/>
        <!-- Bold crimson M5.0 seismograph spike across sky -->
        <polyline points="20,14 78,14 86,11 92,18 98,5 104,25 110,4 116,22 122,9 128,17 134,12 142,14 190,14" fill="none" stroke="#B91C1C" stroke-width="2.1" stroke-linejoin="round"/>
      </svg>`;

    case "tbilisi":
      // COMPLETE UNCLIPPED 5-CROSS GEORGIAN FLAG + EU 12-STAR FLAG + VARIED CROWD
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 44" width="244" height="38" preserveAspectRatio="none" style="display:block;width:100%;height:38px;">
        <rect width="244" height="44" fill="#C9DCF0"/>
        <!-- Freedom Square facades -->
        <rect x="0" y="22" width="244" height="16" fill="#DDD4C3"/>
        <rect x="10" y="18" width="44" height="18" fill="#CFC4B0"/>
        <rect x="190" y="18" width="48" height="18" fill="#CFC4B0"/>
        <!-- Complete Unclipped 5-Cross Georgian Flag (x=42..96, y=4..32 — 100% inside frame, clear of pin & pill!) -->
        <line x1="41" y1="3" x2="41" y2="41" stroke="#334155" stroke-width="1.5"/>
        <g>
          <rect x="42" y="4" width="54" height="28" fill="#FFFFFF" stroke="#94A3B8" stroke-width="0.6"/>
          <!-- Main central cross -->
          <rect x="65" y="4" width="8" height="28" fill="#DC2626"/>
          <rect x="42" y="14.5" width="54" height="7" fill="#DC2626"/>
          <!-- 4 Bolnisi quadrant crosses -->
          <g fill="#DC2626">
            <rect x="52" y="6.2" width="2.4" height="6.4"/><rect x="50" y="8.2" width="6.4" height="2.4"/>
            <rect x="83" y="6.2" width="2.4" height="6.4"/><rect x="81" y="8.2" width="6.4" height="2.4"/>
            <rect x="52" y="23.2" width="2.4" height="6.4"/><rect x="50" y="25.2" width="6.4" height="2.4"/>
            <rect x="83" y="23.2" width="2.4" height="6.4"/><rect x="81" y="25.2" width="6.4" height="2.4"/>
          </g>
        </g>
        <!-- EU 12-star Flag (x=114..166, y=4..32 — clear of top-right pill!) -->
        <line x1="113" y1="3" x2="113" y2="41" stroke="#334155" stroke-width="1.5"/>
        <rect x="114" y="4" width="52" height="28" fill="#1D4ED8"/>
        <g fill="#FDE047">
          <circle cx="140" cy="9.5" r="1.2"/><circle cx="144.3" cy="10.6" r="1.2"/><circle cx="147.4" cy="13.7" r="1.2"/>
          <circle cx="148.5" cy="18" r="1.2"/><circle cx="147.4" cy="22.3" r="1.2"/><circle cx="144.3" cy="25.4" r="1.2"/>
          <circle cx="140" cy="26.5" r="1.2"/><circle cx="135.7" cy="25.4" r="1.2"/><circle cx="132.6" cy="22.3" r="1.2"/>
          <circle cx="131.5" cy="18" r="1.2"/><circle cx="132.6" cy="13.7" r="1.2"/><circle cx="135.7" cy="10.6" r="1.2"/>
        </g>
        <!-- Varied crowd silhouettes along foreground -->
        <g fill="#1E293B">
          <circle cx="14" cy="35" r="3.2"/><rect x="10" y="38" width="8" height="6"/>
          <circle cx="28" cy="36" r="3"/><rect x="24" y="39" width="8" height="5" fill="#334155"/>
          <circle cx="52" cy="35" r="3.3"/><rect x="48" y="38" width="9" height="6"/>
          <circle cx="69" cy="36" r="3"/><rect x="65" y="39" width="8" height="5" fill="#475569"/>
          <circle cx="88" cy="35" r="3.2"/><rect x="84" y="38" width="8" height="6"/>
          <circle cx="105" cy="36" r="3"/><rect x="101" y="39" width="8" height="5" fill="#334155"/>
          <circle cx="126" cy="35" r="3.3"/><rect x="122" y="38" width="9" height="6"/>
          <circle cx="146" cy="36" r="3"/><rect x="142" y="39" width="8" height="5" fill="#475569"/>
          <circle cx="174" cy="35" r="3.2"/><rect x="170" y="38" width="8" height="6"/>
          <circle cx="194" cy="36" r="3"/><rect x="190" y="39" width="8" height="5" fill="#334155"/>
          <circle cx="214" cy="35" r="3.2"/><rect x="210" y="38" width="8" height="6"/>
          <circle cx="231" cy="36" r="3"/><rect x="227" y="39" width="8" height="5" fill="#475569"/>
        </g>
      </svg>`;

    case "crete":
      // POLISHED per rev14 spec: visible passengers in bright orange life vests inside the dinghy!
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 44" width="244" height="38" preserveAspectRatio="none" style="display:block;width:100%;height:38px;">
        <rect width="244" height="44" fill="#CBE4F5"/>
        <!-- Crete limestone cliffs on far left -->
        <polygon points="0,30 0,14 26,18 46,28 56,30" fill="#D5C7AD"/>
        <polygon points="0,30 16,22 36,27 46,30" fill="#BFA988"/>
        <!-- Deep cobalt Aegean Sea -->
        <rect y="28" width="244" height="16" fill="#1D6FA5"/>
        <path d="M 0 36 Q 20 33 40 36 T 80 36 T 120 36 T 160 36 T 200 36 T 244 36 L 244 44 L 0 44 Z" fill="#155787"/>
        <!-- Inflatable migrant dinghy with 6 clearly visible passengers in rescue-orange life vests -->
        <g>
          <!-- Passenger heads & orange life vests -->
          <circle cx="67" cy="21" r="2.6" fill="#1E293B"/>
          <rect x="64" y="23.5" width="6" height="6.5" rx="1.5" fill="#F97316"/>
          <circle cx="77" cy="20" r="2.7" fill="#1E293B"/>
          <rect x="74" y="22.8" width="6.5" height="7.2" rx="1.5" fill="#EA580C"/>
          <circle cx="88" cy="21" r="2.6" fill="#1E293B"/>
          <rect x="85" y="23.5" width="6" height="6.5" rx="1.5" fill="#F97316"/>
          <!-- Waving arm on passenger 4 -->
          <line x1="99" y1="24" x2="104" y2="17" stroke="#1E293B" stroke-width="1.6" stroke-linecap="round"/>
          <circle cx="98" cy="20" r="2.7" fill="#1E293B"/>
          <rect x="95" y="22.8" width="6.5" height="7.2" rx="1.5" fill="#EA580C"/>
          <circle cx="109" cy="21" r="2.6" fill="#1E293B"/>
          <rect x="106" y="23.5" width="6" height="6.5" rx="1.5" fill="#F97316"/>
          <circle cx="119" cy="22" r="2.5" fill="#1E293B"/>
          <rect x="116" y="24.5" width="5.8" height="5.5" rx="1.5" fill="#EA580C"/>
          <!-- Dark inflatable tube hull -->
          <rect x="54" y="28.5" width="76" height="7.5" rx="3.8" fill="#334155" stroke="#0F172A" stroke-width="0.9"/>
          <line x1="60" y1="32" x2="124" y2="32" stroke="#64748B" stroke-width="1"/>
        </g>
        <!-- Greek Coast Guard white rescue cutter bow right + rescue lifebuoy -->
        <polygon points="154,32 162,23 226,23 226,35 162,35" fill="#FFFFFF" stroke="#334155" stroke-width="0.9"/>
        <polygon points="170,23 176,14 206,14 210,23" fill="#F1F5F9" stroke="#334155" stroke-width="0.8"/>
        <rect x="180" y="16" width="18" height="4" fill="#1D4ED8"/>
        <line x1="163" y1="27" x2="176" y2="32" stroke="#1D4ED8" stroke-width="2.2"/>
        <line x1="170" y1="27" x2="183" y2="32" stroke="#DC2626" stroke-width="1.8"/>
        <!-- Bright rescue lifebuoy ring -->
        <circle cx="143" cy="34" r="4.8" fill="none" stroke="#F97316" stroke-width="2.4"/>
        <circle cx="143" cy="34" r="4.8" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-dasharray="2.5,5"/>
      </svg>`;

    case "copa":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 44" width="244" height="38" preserveAspectRatio="none" style="display:block;width:100%;height:38px;">
        <rect width="244" height="44" fill="#0B192E"/>
        <rect y="32" width="244" height="12" fill="#15803D"/>
        <line x1="0" y1="36" x2="244" y2="36" stroke="#4ADE80" stroke-width="0.9"/>
        <!-- Floodlight cones -->
        <polygon points="34,11 8,36 74,36" fill="#FEF08A" opacity="0.22"/>
        <polygon points="210,11 170,36 236,36" fill="#FEF08A" opacity="0.22"/>
        <!-- Stadium floodlight towers -->
        <rect x="33" y="14" width="3" height="20" fill="#64748B"/>
        <rect x="27" y="11" width="15" height="4" fill="#F8FAFC"/>
        <rect x="208" y="16" width="3" height="18" fill="#64748B"/>
        <rect x="202" y="13" width="15" height="4" fill="#F8FAFC"/>
        <!-- Golden Copa Libertadores trophy -->
        <rect x="108" y="31" width="28" height="8" rx="1" fill="#78350F"/>
        <rect x="115" y="25" width="14" height="6" fill="#D97706"/>
        <circle cx="122" cy="15" r="9.5" fill="#FACC15" stroke="#B45309" stroke-width="0.9"/>
        <circle cx="122" cy="6" r="3" fill="#FDE047"/>
        <path d="M 112 13 Q 106 15 111 20 M 132 13 Q 138 15 133 20" fill="none" stroke="#FACC15" stroke-width="1.8"/>
        <!-- Emerald & gold confetti bursts -->
        <g>
          <rect x="76" y="10" width="4" height="2.5" fill="#22C55E" transform="rotate(20 78 11)"/>
          <rect x="88" y="17" width="4" height="2.5" fill="#FDE047" transform="rotate(-25 90 18)"/>
          <rect x="96" y="8" width="4" height="2.5" fill="#4ADE80"/>
          <rect x="148" y="9" width="4" height="2.5" fill="#FDE047" transform="rotate(30 150 10)"/>
          <rect x="158" y="18" width="4" height="2.5" fill="#22C55E" transform="rotate(-18 160 19)"/>
          <rect x="168" y="11" width="4" height="2.5" fill="#4ADE80"/>
        </g>
      </svg>`;

    case "sa_funeral":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 44" width="244" height="38" preserveAspectRatio="none" style="display:block;width:100%;height:38px;">
        <rect width="244" height="44" fill="#CBDDE9"/>
        <!-- Rolling Eastern Cape hills -->
        <polygon points="0,30 58,21 132,29 194,20 244,27 244,44 0,44" fill="#5A8354"/>
        <polygon points="0,36 82,29 162,35 244,30 244,44 0,44" fill="#41693E"/>
        <!-- Flagpole & Complete 6-color South African Flag at HALF-MAST (clear of pin & pill!) -->
        <rect x="66" y="3" width="2.2" height="39" fill="#334155"/>
        <circle cx="67.1" cy="3" r="1.8" fill="#B45309"/>
        <g transform="translate(68.2, 13)">
          <rect width="40" height="24" fill="#002395"/>
          <rect width="40" height="12" fill="#DE3831"/>
          <polygon points="0,0 18,12 0,24" fill="#FFB612"/>
          <polygon points="0,3.5 13,12 0,20.5" fill="#111827"/>
          <path d="M 0 0 L 18 12 L 40 12 M 0 24 L 18 12" fill="none" stroke="#FFFFFF" stroke-width="6"/>
          <path d="M 0 0 L 18 12 L 40 12 M 0 24 L 18 12" fill="none" stroke="#007A4D" stroke-width="3.8"/>
          <polygon points="0,3.5 12,12 0,20.5" fill="#FFB612"/>
          <polygon points="0,5.5 9.5,12 0,18.5" fill="#111827"/>
        </g>
        <!-- White floral memorial wreath -->
        <line x1="138" y1="30" x2="132" y2="42" stroke="#475569" stroke-width="1.3"/>
        <line x1="138" y1="30" x2="144" y2="42" stroke="#475569" stroke-width="1.3"/>
        <circle cx="138" cy="28" r="6.5" fill="none" stroke="#166534" stroke-width="3.2"/>
        <circle cx="138" cy="28" r="6.5" fill="none" stroke="#FFFDF8" stroke-width="2.2" stroke-dasharray="2.5,3.5"/>
        <!-- Respectful bowed mourners right -->
        <g fill="#1E293B">
          <circle cx="166" cy="27" r="3.1"/><rect x="162" y="30.5" width="8" height="12" rx="1.5"/>
          <circle cx="180" cy="28" r="3.0"/><rect x="176" y="31.5" width="8" height="11" rx="1.5" fill="#334155"/>
          <circle cx="194" cy="27" r="3.1"/><rect x="190" y="30.5" width="8" height="12" rx="1.5"/>
        </g>
      </svg>`;

    case "macys":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 44" width="244" height="38" preserveAspectRatio="none" style="display:block;width:100%;height:38px;">
        <rect width="244" height="44" fill="#9BD0F2"/>
        <!-- Art Deco NYC Midtown skyline -->
        <rect x="8" y="22" width="18" height="22" fill="#64748B"/>
        <rect x="29" y="16" width="16" height="28" fill="#475569"/>
        <polygon points="37,6 34,16 40,16" fill="#475569"/>
        <rect x="49" y="24" width="22" height="20" fill="#7D91A6"/>
        <rect x="166" y="20" width="18" height="24" fill="#64748B"/>
        <rect x="188" y="13" width="17" height="31" fill="#475569"/>
        <polygon points="196.5,5 193,13 200,13" fill="#475569"/>
        <rect x="209" y="22" width="24" height="22" fill="#7D91A6"/>
        <!-- Giant floating crimson 100 centennial balloon (unobstructed!) -->
        <line x1="114" y1="30" x2="105" y2="43" stroke="#334155" stroke-width="0.9"/>
        <line x1="130" y1="30" x2="138" y2="43" stroke="#334155" stroke-width="0.9"/>
        <ellipse cx="122" cy="18" rx="28" ry="13.5" fill="#DC2626" stroke="#991B1B" stroke-width="1"/>
        <text x="122" y="23.5" text-anchor="middle" font-family="Noto Sans Local" font-size="14.5" font-weight="700" fill="#FFFFFF" letter-spacing="0.5">100</text>
        <!-- Teal & yellow parade balloons -->
        <line x1="76" y1="28" x2="73" y2="43" stroke="#334155" stroke-width="0.8"/>
        <ellipse cx="76" cy="20" rx="10" ry="8" fill="#0D9488"/>
        <line x1="160" y1="29" x2="162" y2="43" stroke="#334155" stroke-width="0.8"/>
        <ellipse cx="160" cy="22" rx="9" ry="7.5" fill="#F59E0B"/>
        <!-- Confetti -->
        <rect x="56" y="10" width="4" height="2.2" fill="#FDE047" transform="rotate(24 58 11)"/>
        <rect x="92" y="7" width="4" height="2.2" fill="#FFFFFF" transform="rotate(-18 94 8)"/>
        <rect x="150" y="8" width="4" height="2.2" fill="#FDE047" transform="rotate(30 152 9)"/>
        <rect x="176" y="11" width="4" height="2.2" fill="#EF4444" transform="rotate(-22 178 12)"/>
      </svg>`;

    default:
      throw new Error(`Unknown artId: ${artId}`);
  }
}

// =============================================================================
// Build Self-Contained Local HTML Document
// =============================================================================

function buildHtml(repoDir: string, audit: EditionAudit): string {
  const fontUrl = (file: string) => pathToFileURL(path.join(repoDir, "fonts", file)).href;
  const hero = SCENE_STORIES[0];
  const gridCards = SCENE_STORIES.slice(1);
  const col1 = DIGEST_STORIES.slice(0, 9);
  const col2 = DIGEST_STORIES.slice(9, 18);
  const col3 = DIGEST_STORIES.slice(18, 27);

  const seatBlocks = [
    ...Array(11).fill("#1E3A8A"),
    "#64748B",
    ...Array(10).fill("#166534"),
  ]
    .map((c) => `<span class="seat-seg" style="background:${c}"></span>`)
    .join("");

  const timelineHtml = TIMELINE_NODES.map(
    (n, idx) =>
      `${idx > 0 ? `<span class="tl-dot">&bull;</span>` : ""}<span class="tl-item"><strong class="tl-t">${esc(n.time)}</strong> ${esc(n.label)}</span>`
  ).join("");

  const mapKeyRows = [
    SCENE_STORIES.slice(0, 5),
    SCENE_STORIES.slice(5, 10),
    SCENE_STORIES.slice(10, 13),
  ]
    .map(
      (row) =>
        `<div class="map-key-row">${row
          .map((s) => `<span class="mk-item"><strong>${s.id}</strong> ${esc(s.mapLabel)}</span>`)
          .join(`<span class="mk-sep">&middot;</span>`)}</div>`
    )
    .join("");

  const renderBadgePill = (tier: BadgeTier) => {
    const m = BADGE_COLORS[tier];
    return `<span class="tier-pill" style="background:${m.bg};color:${m.fg}">${tier}</span>`;
  };

  const gridHtml = gridCards
    .map(
      (c) => `<article class="gcard" data-id="${c.id}">
      <div class="gart">
        ${renderSceneArt(c.artId)}
        <span class="pin-dot">${c.id}</span>
        <span class="reg-pill">${esc(c.displayPill)}</span>
      </div>
      <div class="gbody">
        <h3 class="ghl" data-hl="${c.id}"><span>${esc(c.headlineLines[0])}</span><br/><span>${esc(c.headlineLines[1])}</span></h3>
        <p class="gdek">${esc(c.body)}</p>
        <p class="gstat"><strong>${esc(c.statLead)}</strong> ${esc(c.statRest)}</p>
        <div class="gfoot">
          <div class="gmeta">
            <span class="${c.isExactUtc ? "gt-utc" : "gt-sat"}">${esc(c.timestamp)}</span>
            <span class="gsep">&middot;</span>
            <span class="gsrc">${esc(c.source)}</span>
          </div>
          ${renderBadgePill(c.badge)}
        </div>
      </div>
    </article>`
    )
    .join("");

  const renderDigestCol = (items: readonly DigestStory[]) =>
    items
      .map(
        (d) => `<div class="drow" data-digest="${d.id}">
        <span class="dnum">${d.id}</span>
        <span class="dmain"><strong class="dlead">${esc(d.lead)}</strong> <span class="dtxt">${esc(d.text)}</span> <span class="dsrc">${esc(d.source)}</span></span>
        ${d.utcStamp ? `<span class="dutc">${esc(d.utcStamp)}</span>` : ""}
      </div>`
      )
      .join("");

  const footerLegendHtml = (["OFFICIAL", "CONFIRMED", "REPORTED", "CLAIM"] as BadgeTier[])
    .map((tier) => {
      const m = BADGE_COLORS[tier];
      return `<span class="fleg-item"><span class="tier-pill" style="background:${m.bg};color:${m.fg}">${tier}</span> <strong>${audit.badgeCounts[tier]}:</strong> ${m.def}</span>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<style>
  @font-face {
    font-family: "Noto Serif Local";
    src: url("${fontUrl("NotoSerif-Regular.ttf")}") format("truetype");
    font-weight: 400;
    font-style: normal;
  }
  @font-face {
    font-family: "Noto Serif Local";
    src: url("${fontUrl("NotoSerif-Bold.ttf")}") format("truetype");
    font-weight: 700;
    font-style: normal;
  }
  @font-face {
    font-family: "Noto Sans Local";
    src: url("${fontUrl("NotoSans-Regular.ttf")}") format("truetype");
    font-weight: 400;
    font-style: normal;
  }
  @font-face {
    font-family: "Noto Sans Local";
    src: url("${fontUrl("NotoSans-Bold.ttf")}") format("truetype");
    font-weight: 700;
    font-style: normal;
  }

  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1024px;
    height: 1024px;
    overflow: hidden;
    background: #F6F2E8;
    color: #0F172A;
    font-family: "Noto Sans Local", sans-serif;
    -webkit-font-smoothing: antialiased;
    text-rendering: geometricPrecision;
  }

  .page {
    width: 1024px;
    height: 1024px;
    padding: 4px 10px 4px 10px;
    display: flex;
    flex-direction: column;
  }

  /* Band 1: Nameplate */
  .nameplate {
    height: 24px;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    border-bottom: 2px solid #0F172A;
    padding-bottom: 2px;
    flex-shrink: 0;
  }
  .np-title {
    font-family: "Noto Serif Local", serif;
    font-size: 21.5px;
    font-weight: 700;
    letter-spacing: 0.9px;
    line-height: 1;
    color: #0F172A;
  }
  .np-meta {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.45px;
    color: #1E293B;
  }
  .double-rule-gap {
    height: 2px;
    border-bottom: 1px solid #0F172A;
    flex-shrink: 0;
  }

  /* Band 2: Giant Centered Date */
  .date-band {
    height: 37px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    border-bottom: 1.5px solid #0F172A;
    flex-shrink: 0;
  }
  .date-rule {
    flex: 1;
    height: 4px;
    border-top: 1.2px solid #0F172A;
    border-bottom: 1.2px solid #0F172A;
  }
  .date-text {
    font-family: "Noto Serif Local", serif;
    font-size: 32px;
    font-weight: 700;
    letter-spacing: 0.5px;
    line-height: 1;
    color: #0F172A;
    white-space: nowrap;
  }

  /* Band 3: Summary Deck + UTC Timeline */
  .deck-row {
    height: 17px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: "Noto Serif Local", serif;
    font-size: 12.6px;
    font-weight: 700;
    color: #9E1F1D;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .utc-strip {
    height: 20px;
    background: #EFE9DC;
    border-top: 1px solid #C8BFA8;
    border-bottom: 1px solid #C8BFA8;
    display: flex;
    align-items: center;
    padding: 0 5px 0 0;
    gap: 6px;
    flex-shrink: 0;
  }
  .utc-pill {
    height: 100%;
    padding: 0 7px;
    background: #9E1F1D;
    color: #FFFFFF;
    font-size: 9.8px;
    font-weight: 700;
    letter-spacing: 0.4px;
    display: flex;
    align-items: center;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .utc-list {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    color: #0F172A;
    white-space: nowrap;
  }
  .tl-t { color: #9E1F1D; font-weight: 700; }
  .tl-dot { color: #64748B; font-weight: 700; }

  /* Band 4: Hero + World Map */
  .hero-band {
    height: 164px;
    margin-top: 3px;
    display: flex;
    gap: 7px;
    flex-shrink: 0;
  }
  .hero-card {
    width: 669px;
    height: 164px;
    background: #FFFDF8;
    border: 1px solid #C4BA9F;
    display: flex;
    overflow: hidden;
  }
  .hero-art-col {
    width: 284px;
    height: 162px;
    display: flex;
    flex-direction: column;
    position: relative;
    flex-shrink: 0;
    border-right: 1px solid #D8CEB6;
  }
  .hero-cap {
    height: 22px;
    background: #111827;
    color: #F8FAFC;
    font-size: 9.2px;
    font-weight: 700;
    padding: 0 6px;
    display: flex;
    align-items: center;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .hero-copy {
    flex: 1;
    padding: 3px 8px 3px 9px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .hero-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 1px;
    flex-shrink: 0;
  }
  .hero-kicker {
    font-size: 9.8px;
    font-weight: 700;
    color: #9E1F1D;
    letter-spacing: 0.3px;
  }
  .hero-time {
    font-size: 9.8px;
    font-weight: 700;
    color: #334155;
    margin-left: 5px;
  }
  .hero-hl {
    font-family: "Noto Serif Local", serif;
    font-size: 22.8px;
    font-weight: 700;
    line-height: 1.01;
    color: #0F172A;
    margin-bottom: 2px;
    flex-shrink: 0;
  }
  .seat-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 9.6px;
    font-weight: 700;
    margin-bottom: 1.5px;
    flex-shrink: 0;
  }
  .seat-title { color: #334155; letter-spacing: 0.25px; font-size: 9px; }
  .seat-counts { color: #0F172A; font-size: 10.6px; }
  .sc-kmt { color: #1E3A8A; }
  .sc-ind { color: #475569; }
  .sc-dpp { color: #166534; }
  .seat-bar {
    height: 8px;
    display: flex;
    gap: 2px;
    margin-bottom: 2.5px;
    flex-shrink: 0;
  }
  .seat-seg {
    flex: 1;
    height: 100%;
    border-radius: 1px;
  }
  .vote-bar {
    height: 19px;
    display: flex;
    border-radius: 1.5px;
    overflow: hidden;
    margin-bottom: 2.5px;
    font-size: 12px;
    font-weight: 700;
    color: #FFFFFF;
    flex-shrink: 0;
  }
  .vb-left {
    width: 54%;
    background: #1E3A8A;
    display: flex;
    align-items: center;
    padding-left: 6px;
    white-space: nowrap;
  }
  .vb-right {
    width: 46%;
    background: #166534;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    padding-right: 6px;
    border-left: 1.5px solid #FFFDF8;
    white-space: nowrap;
  }
  .hero-body {
    font-size: 9.8px;
    line-height: 1.15;
    color: #0F172A;
    margin-bottom: 2px;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .hero-stat-row {
    margin-top: auto;
    border-top: 1px solid #DDD6C5;
    padding-top: 2px;
    font-size: 9.8px;
    line-height: 1.13;
    color: #0F172A;
    flex-shrink: 0;
  }
  .hero-stat-row strong { color: #9E1F1D; font-weight: 700; }
  .hero-src {
    font-size: 9.2px;
    font-weight: 700;
    color: #334155;
    margin-left: 5px;
    white-space: nowrap;
  }

  /* Map Box */
  .map-panel {
    width: 328px;
    height: 164px;
    background: #FFFDF8;
    border: 1px solid #C4BA9F;
    padding: 3.5px 6px 3px 6px;
    display: flex;
    flex-direction: column;
    flex-shrink: 0;
  }
  .map-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 2.5px;
  }
  .map-title {
    font-size: 9.8px;
    font-weight: 700;
    color: #9E1F1D;
    letter-spacing: 0.35px;
  }
  .map-sub {
    font-size: 8.8px;
    font-weight: 700;
    color: #334155;
  }
  .map-key {
    margin-top: auto;
    display: flex;
    flex-direction: column;
    gap: 1.5px;
  }
  .map-key-row {
    font-size: 8.8px;
    line-height: 1.18;
    color: #1E293B;
    white-space: nowrap;
  }
  .mk-item strong { color: #9E1F1D; font-weight: 700; }
  .mk-sep { color: #64748B; margin: 0 3px; font-weight: 700; }

  /* Band 5: Uniform 4x3 Picture-Story Grid */
  .section-eyebrow {
    height: 12px;
    margin-top: 2.5px;
    margin-bottom: 2px;
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }
  .eyebrow-txt {
    font-size: 9.6px;
    font-weight: 700;
    color: #9E1F1D;
    letter-spacing: 0.45px;
    white-space: nowrap;
  }
  .eyebrow-rule {
    flex: 1;
    height: 1px;
    background: #C4BA9F;
  }

  .grid-4x3 {
    height: 473px;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    grid-template-rows: repeat(3, 1fr);
    gap: 5px 6px;
    flex-shrink: 0;
  }
  .gcard {
    background: #FFFDF8;
    border: 1px solid #C4BA9F;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .gart {
    height: 38px;
    position: relative;
    overflow: hidden;
    flex-shrink: 0;
    border-bottom: 1px solid #D8CEB6;
    background: #D5E2EC;
  }
  .pin-dot {
    position: absolute;
    top: 2.5px;
    left: 2.5px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: #B91C1C;
    color: #FFFFFF;
    border: 1.1px solid #FFFFFF;
    font-size: 8.5px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    line-height: 1;
  }
  .reg-pill {
    position: absolute;
    top: 2.5px;
    right: 2.5px;
    background: #1E293B;
    color: #FFFFFF;
    font-size: 7.5px;
    font-weight: 700;
    letter-spacing: 0.3px;
    padding: 1.2px 4px;
    border-radius: 2px;
    line-height: 1.1;
  }
  .gbody {
    flex: 1;
    padding: 3px 6.5px 3px 6.5px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .ghl {
    font-family: "Noto Serif Local", serif;
    font-size: 18.4px;
    font-weight: 700;
    line-height: 1.06;
    color: #0F172A;
    margin-bottom: 2px;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .gdek {
    font-size: 10.3px;
    line-height: 1.16;
    color: #0F172A;
    margin-bottom: 2px;
    flex-shrink: 0;
  }
  .gstat {
    font-size: 10.2px;
    line-height: 1.15;
    color: #1E293B;
    flex-shrink: 0;
  }
  .gstat strong {
    color: #9E1F1D;
    font-weight: 700;
  }
  .gfoot {
    margin-top: auto;
    border-top: 0.75px solid #E2DACA;
    padding-top: 2px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 3px;
    flex-shrink: 0;
  }
  .gmeta {
    display: flex;
    align-items: baseline;
    gap: 2.5px;
    white-space: nowrap;
    overflow: hidden;
  }
  .gt-utc { font-size: 9.2px; font-weight: 700; color: #9E1F1D; }
  .gt-sat { font-size: 9.2px; font-weight: 700; color: #1E293B; }
  .gsep { font-size: 9.2px; color: #475569; font-weight: 700; }
  .gsrc { font-size: 9.2px; font-weight: 700; color: #334155; }
  .tier-pill {
    font-size: 7.4px;
    font-weight: 700;
    letter-spacing: 0.3px;
    padding: 1.2px 4.5px;
    border-radius: 2px;
    line-height: 1.1;
    white-space: nowrap;
    flex-shrink: 0;
  }

  /* Band 6: 3-Column 27-Story Digest */
  .digest-cols {
    height: 158px;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0;
    flex-shrink: 0;
  }
  .dcol {
    display: flex;
    flex-direction: column;
    padding-right: 5px;
    border-right: 1px solid #C4BA9F;
    overflow: hidden;
  }
  .dcol:nth-child(2) { padding-left: 5px; }
  .dcol:last-child { padding-left: 5px; padding-right: 0; border-right: none; }
  .drow {
    height: 17.5px;
    display: flex;
    align-items: center;
    border-bottom: 0.6px solid #E5DEC9;
    white-space: nowrap;
    overflow: hidden;
  }
  .drow:last-child { border-bottom: none; }
  .dnum {
    width: 14px;
    font-size: 9.8px;
    font-weight: 700;
    color: #9E1F1D;
    flex-shrink: 0;
  }
  .dmain {
    flex: 1;
    font-size: 10px;
    line-height: 1.1;
    color: #0F172A;
    white-space: nowrap;
    overflow: hidden;
  }
  .dlead { font-size: 10.1px; font-weight: 700; color: #0F172A; }
  .dtxt { font-size: 10px; font-weight: 400; color: #111827; }
  .dsrc { font-size: 9.2px; font-weight: 700; color: #334155; }
  .dutc {
    font-size: 9.3px;
    font-weight: 700;
    color: #9E1F1D;
    margin-left: 4px;
    flex-shrink: 0;
  }

  /* Band 7: Light 2-Part Footer */
  .footer {
    margin-top: auto;
    border-top: 1.5px solid #0F172A;
    padding-top: 2.5px;
    display: flex;
    flex-direction: column;
    gap: 2.5px;
    flex-shrink: 0;
  }
  .dc-box {
    font-size: 12px;
    line-height: 1.19;
    color: #0F172A;
  }
  .dc-pill {
    display: inline-block;
    background: #9E1F1D;
    color: #FFFFFF;
    font-size: 9.8px;
    font-weight: 700;
    letter-spacing: 0.35px;
    padding: 0.5px 5px;
    border-radius: 2px;
    margin-right: 4px;
    vertical-align: 0.5px;
  }
  .dc-box strong { font-weight: 700; color: #0F172A; }
  .colophon {
    border-top: 0.8px solid #C4BA9F;
    padding-top: 2px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 10px;
    color: #1E293B;
  }
  .colo-left { font-weight: 700; color: #1E293B; }
  .colo-serif { font-family: "Noto Serif Local", serif; font-weight: 400; color: #1E293B; }
  .colo-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .fleg-item {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 9.6px;
    color: #1E293B;
  }
  .fleg-item strong { color: #0F172A; }
</style>
</head>
<body>
<div class="page">
  <!-- Band 1 -->
  <header class="nameplate">
    <div class="np-title">THE SATURDAY WORLD</div>
    <div class="np-meta">${audit.totalStories} STORIES &bull; ${ALL_REGIONS.length} REGIONS &bull; ${audit.sceneCount} SCENES</div>
  </header>
  <div class="double-rule-gap"></div>

  <!-- Band 2 -->
  <section class="date-band">
    <div class="date-rule"></div>
    <h1 class="date-text">SATURDAY 28 NOVEMBER 2026</h1>
    <div class="date-rule"></div>
  </section>

  <!-- Band 3 -->
  <section class="deck-row">
    KMT retains Taipei as nuclear revival passes &nbsp;&bull;&nbsp; Afghan school blast kills 10 &nbsp;&bull;&nbsp; Liberals end Labor rule in Victoria
  </section>
  <section class="utc-strip">
    <div class="utc-pill">SATURDAY UTC</div>
    <div class="utc-list">${timelineHtml}</div>
  </section>

  <!-- Band 4 -->
  <section class="hero-band">
    <article class="hero-card">
      <div class="hero-art-col">
        ${renderSceneArt(hero.artId)}
        <span class="pin-dot">1</span>
        <div class="hero-cap">Taipei 101 &amp; local polls &middot; Taipei says 33 PLA aircraft &amp; 8 ships</div>
      </div>
      <div class="hero-copy">
        <div class="hero-meta">
          <div><span class="hero-kicker">E. ASIA &bull; POLITICS</span><span class="hero-time">&middot; ${esc(hero.timestamp)}</span></div>
          ${renderBadgePill(hero.badge)}
        </div>
        <h2 class="hero-hl" data-hl="1"><span>${esc(hero.headlineLines[0])}</span><br/><span>${esc(hero.headlineLines[1])}</span></h2>
        <div class="seat-meta">
          <span class="seat-title">22 RACES &bull; UNOFFICIAL COUNT</span>
          <span class="seat-counts"><span class="sc-kmt">KMT 11</span> &middot; <span class="sc-ind">Indep. 1</span> &middot; <span class="sc-dpp">DPP 10</span></span>
        </div>
        <div class="seat-bar">${seatBlocks}</div>
        <div class="vote-bar">
          <div class="vb-left">Chiang (KMT) 53.7%</div>
          <div class="vb-right">Shen (DPP) 45.7%</div>
        </div>
        <p class="hero-body">${esc(hero.body)}</p>
        <div class="hero-stat-row">
          <strong>${esc(hero.statLead)}</strong> ${esc(hero.statRest)} <span class="hero-src">&mdash; ${esc(hero.source)}</span>
        </div>
      </div>
    </article>

    <aside class="map-panel">
      <div class="map-head">
        <span class="map-title">WHERE IT HAPPENED</span>
        <span class="map-sub">13 SCENES &middot; COORD PINS</span>
      </div>
      ${renderWorldMapSvg()}
      <div class="map-key">${mapKeyRows}</div>
    </aside>
  </section>

  <!-- Band 5 -->
  <div class="section-eyebrow">
    <span class="eyebrow-txt">WORLD PICTURE DESK</span>
    <div class="eyebrow-rule"></div>
  </div>
  <section class="grid-4x3">${gridHtml}</section>

  <!-- Band 6 -->
  <div class="section-eyebrow">
    <span class="eyebrow-txt">ALSO ON SATURDAY &mdash; ${audit.digestCount} MORE STORIES</span>
    <div class="eyebrow-rule"></div>
  </div>
  <section class="digest-cols">
    <div class="dcol">${renderDigestCol(col1)}</div>
    <div class="dcol">${renderDigestCol(col2)}</div>
    <div class="dcol">${renderDigestCol(col3)}</div>
  </section>

  <!-- Band 7 -->
  <footer class="footer">
    <div class="dc-box">
      <span class="dc-pill">DATE CHECK</span><strong>14 non-Sat excluded</strong> &mdash; Pre-28: Pacific Archer strike <strong>(Thu 26)</strong> &middot; Germany budget <strong>(Fri 27)</strong> &middot; Peru Mi-17 crash <strong>(Fri 27)</strong> &middot; Kenya cult verdict <strong>(Fri 27)</strong> &middot; Uganda Ebola trial <strong>(Fri 27)</strong> &middot; Kuwait strike <strong>(Thu 26)</strong> &middot; Gaza strikes <strong>(Thu 26)</strong> &middot; EU budget collapse <strong>(Thu 26)</strong> &middot; Kyiv truce bid <strong>(Fri 27)</strong> &middot; OPEC+ audit row <strong>(25&ndash;27 Nov)</strong> &middot; Aaronson blog <strong>(24&ndash;25 Nov)</strong> &middot; Later: SpaceX USSF-380 <strong>(02:26 UTC Mon 30)</strong> &middot; Spain election <strong>(Sun 29)</strong> &middot; Davis Cup final <strong>(Sun 29)</strong>. <strong>Cutoff: end Sat 28 Nov UTC.</strong>
    </div>
    <div class="colophon">
      <div class="colo-left">${audit.totalStories} stories &bull; ${ALL_REGIONS.length} regions &bull; ${ALL_BEATS.length} beats &bull; ${audit.sceneCount} scenes &bull; <span class="colo-serif">All art drawn for this edition</span></div>
      <div class="colo-right">${footerLegendHtml}</div>
    </div>
  </footer>
</div>
</body>
</html>`;
}

// =============================================================================
// Pure Node Stdlib PNG Decoder & Deterministic RGB8 Re-Encoder
// =============================================================================

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_LUT = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_LUT[n] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_LUT[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.allocUnsafe(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, "ascii");
  data.copy(out, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  out.writeUInt32BE(crc, 8 + data.length);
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

function decodePngToRgb(pngBuf: Buffer): { width: number; height: number; rgb: Uint8Array } {
  if (!pngBuf.subarray(0, 8).equals(PNG_MAGIC)) {
    throw new Error("Captured screenshot is not a valid PNG");
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatParts: Buffer[] = [];

  while (offset < pngBuf.length) {
    const len = pngBuf.readUInt32BE(offset);
    const type = pngBuf.subarray(offset + 4, offset + 8).toString("ascii");
    const data = pngBuf.subarray(offset + 8, offset + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
        throw new Error(`Unsupported screenshot PNG format: bitDepth=${bitDepth} colorType=${colorType}`);
      }
      if (data[12] !== 0) {
        throw new Error("Interlaced PNG unsupported");
      }
    } else if (type === "IDAT") {
      idatParts.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + len;
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatParts));
  if (raw.length !== height * (1 + stride)) {
    throw new Error(`Inflated size mismatch: got ${raw.length}, expected ${height * (1 + stride)}`);
  }

  const unfilt = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const ftype = raw[y * (1 + stride)];
    const srcOff = y * (1 + stride) + 1;
    const dstOff = y * stride;
    const prevOff = (y - 1) * stride;

    for (let x = 0; x < stride; x++) {
      const xByte = raw[srcOff + x];
      const a = x >= bpp ? unfilt[dstOff + x - bpp] : 0;
      const b = y > 0 ? unfilt[prevOff + x] : 0;
      const c = y > 0 && x >= bpp ? unfilt[prevOff + x - bpp] : 0;
      let val = xByte;
      if (ftype === 1) val = (xByte + a) & 0xff;
      else if (ftype === 2) val = (xByte + b) & 0xff;
      else if (ftype === 3) val = (xByte + ((a + b) >> 1)) & 0xff;
      else if (ftype === 4) val = (xByte + paethPredictor(a, b, c)) & 0xff;
      else if (ftype !== 0) throw new Error(`Unknown PNG filter type ${ftype}`);
      unfilt[dstOff + x] = val;
    }
  }

  const rgb = new Uint8Array(width * height * 3);
  if (bpp === 3) {
    rgb.set(unfilt);
  } else {
    // Composite RGBA cleanly onto warm archival background #F6F2E8
    for (let i = 0, j = 0; i < unfilt.length; i += 4, j += 3) {
      const a = unfilt[i + 3];
      if (a === 255) {
        rgb[j] = unfilt[i];
        rgb[j + 1] = unfilt[i + 1];
        rgb[j + 2] = unfilt[i + 2];
      } else {
        const inv = 255 - a;
        rgb[j] = Math.round((unfilt[i] * a + 0xf6 * inv) / 255);
        rgb[j + 1] = Math.round((unfilt[i + 1] * a + 0xf2 * inv) / 255);
        rgb[j + 2] = Math.round((unfilt[i + 2] * a + 0xe8 * inv) / 255);
      }
    }
  }

  return { width, height, rgb };
}

function filterScanline(
  rgb: Uint8Array,
  y: number,
  stride: number,
  ftype: number,
  out: Uint8Array,
  outOff: number
): number {
  const rowOff = y * stride;
  const prevOff = (y - 1) * stride;
  out[outOff] = ftype;
  let score = 0;

  for (let x = 0; x < stride; x++) {
    const raw = rgb[rowOff + x];
    let diff = raw;
    if (ftype === 1) {
      const a = x >= 3 ? rgb[rowOff + x - 3] : 0;
      diff = (raw - a) & 0xff;
    } else if (ftype === 2) {
      const b = y > 0 ? rgb[prevOff + x] : 0;
      diff = (raw - b) & 0xff;
    } else if (ftype === 3) {
      const a = x >= 3 ? rgb[rowOff + x - 3] : 0;
      const b = y > 0 ? rgb[prevOff + x] : 0;
      diff = (raw - ((a + b) >> 1)) & 0xff;
    } else if (ftype === 4) {
      const a = x >= 3 ? rgb[rowOff + x - 3] : 0;
      const b = y > 0 ? rgb[prevOff + x] : 0;
      const c = y > 0 && x >= 3 ? rgb[prevOff + x - 3] : 0;
      diff = (raw - paethPredictor(a, b, c)) & 0xff;
    }
    out[outOff + 1 + x] = diff;
    score += diff < 128 ? diff : 256 - diff;
  }
  return score;
}

function buildFilteredStream(rgb: Uint8Array, width: number, height: number, mode: "adaptive" | number): Uint8Array {
  const stride = width * 3;
  const stream = new Uint8Array(height * (1 + stride));
  const scratch = new Uint8Array(1 + stride);
  const bestRow = new Uint8Array(1 + stride);

  for (let y = 0; y < height; y++) {
    const outOff = y * (1 + stride);
    if (mode === "adaptive") {
      let bestScore = Number.MAX_SAFE_INTEGER;
      for (let f = 0; f <= 4; f++) {
        const s = filterScanline(rgb, y, stride, f, scratch, 0);
        if (s < bestScore) {
          bestScore = s;
          bestRow.set(scratch);
        }
      }
      stream.set(bestRow, outOff);
    } else {
      filterScanline(rgb, y, stride, mode, stream, outOff);
    }
  }
  return stream;
}

function quantizeAaRgb(rgb: Uint8Array, step: number): Uint8Array {
  const out = new Uint8Array(rgb.length);
  const half = step / 2;
  for (let i = 0; i < rgb.length; i++) {
    const v = rgb[i];
    if (v < half) out[i] = 0;
    else if (v > 255 - half) out[i] = 255;
    else out[i] = Math.min(255, Math.round(v / step) * step);
  }
  return out;
}

function encodeRgbPngDeterministic(width: number, height: number, rgb: Uint8Array): Buffer {
  const cleanRgb = quantizeAaRgb(rgb, 8);
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 2; // Truecolor RGB (Color Type 2)
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // standard filter
  ihdr[12] = 0; // non-interlaced

  const modes: Array<"adaptive" | number> = [0, 1, 2, "adaptive", 4];
  const strategies = [zlib.constants.Z_DEFAULT_STRATEGY, zlib.constants.Z_FILTERED];

  let bestIdat: Buffer | null = null;
  for (const mode of modes) {
    const stream = buildFilteredStream(cleanRgb, width, height, mode);
    for (const strategy of strategies) {
      const deflated = zlib.deflateSync(stream, {
        level: 9,
        memLevel: 9,
        strategy,
      });
      if (!bestIdat || deflated.length < bestIdat.length) {
        bestIdat = deflated;
      }
    }
  }

  return Buffer.concat([
    PNG_MAGIC,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", bestIdat!),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

// =============================================================================
// Headless Chromium CDP Client (Pure Node 22 Stdlib)
// =============================================================================

function findChromeBinary(): string {
  const candidates = [
    "/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome",
    "/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell",
    "/opt/meta-chromium/chrome",
    "/usr/bin/chromium",
  ];
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  throw new Error(`No Chromium binary found in: ${candidates.join(", ")}`);
}

function httpGetJson(url: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
          } catch (err) {
            reject(err);
          }
        });
      })
      .on("error", reject);
  });
}

class CdpSession {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private eventWaiters = new Map<string, Array<(params: any) => void>>();

  constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (typeof msg.id === "number") {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(`CDP error ${msg.error.code}: ${msg.error.message}`));
          else p.resolve(msg.result);
        }
      } else if (typeof msg.method === "string") {
        const list = this.eventWaiters.get(msg.method);
        if (list && list.length > 0) {
          this.eventWaiters.delete(msg.method);
          for (const fn of list) fn(msg.params);
        }
      }
    });
  }

  static async connect(wsUrl: string): Promise<CdpSession> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      ws.addEventListener("open", () => resolve(new CdpSession(ws)));
      ws.addEventListener("error", () => reject(new Error(`WebSocket connect failed: ${wsUrl}`)));
    });
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  waitForEvent(method: string): Promise<any> {
    return new Promise((resolve) => {
      const list = this.eventWaiters.get(method) || [];
      list.push(resolve);
      this.eventWaiters.set(method, list);
    });
  }

  close(): void {
    this.ws.close();
  }
}

interface DomAuditResult {
  fontsLoaded: string;
  clippedElements: string[];
  headlineFills: Array<{ id: number; fillPct: number; fontSize: number }>;
  digest37GapPx: number;
  pageOverflowPx: number;
  footerBottomPx: number;
}

async function captureViaCdp(htmlPath: string, profileDir: string): Promise<{ rawPng: Buffer; dom: DomAuditResult }> {
  const chromeBin = findChromeBinary();
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.mkdirSync(profileDir, { recursive: true });

  const child = spawn(
    chromeBin,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--hide-scrollbars",
      "--disable-dev-shm-usage",
      "--disable-extensions",
      "--disable-background-networking",
      "--no-first-run",
      "--disable-sync",
      "--font-render-hinting=full",
      "--disable-lcd-text",
      "--remote-debugging-port=0",
      `--user-data-dir=${profileDir}`,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  try {
    const wsBrowserUrl: string = await new Promise((resolve, reject) => {
      let stderrBuf = "";
      const timer = setTimeout(() => reject(new Error(`Chromium CDP start timeout. stderr:\n${stderrBuf}`)), 20_000);
      child.stderr.on("data", (chunk: Buffer) => {
        stderrBuf += chunk.toString("utf8");
        const m = stderrBuf.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Chromium exited early (${code}). stderr:\n${stderrBuf}`));
      });
    });

    const portMatch = wsBrowserUrl.match(/127\.0\.0\.1:(\d+)/);
    if (!portMatch) throw new Error(`Could not parse CDP port from ${wsBrowserUrl}`);
    const port = portMatch[1];

    const targets = (await httpGetJson(`http://127.0.0.1:${port}/json/list`)) as Array<{
      type: string;
      webSocketDebuggerUrl?: string;
    }>;
    const pageTarget = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error("No inspectable CDP page target found");
    }

    const cdp = await CdpSession.connect(pageTarget.webSocketDebuggerUrl);
    try {
      await cdp.send("Page.enable");
      await cdp.send("Runtime.enable");
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1024,
        height: 1024,
        deviceScaleFactor: 1,
        mobile: false,
      });

      const loadDone = cdp.waitForEvent("Page.loadEventFired");
      await cdp.send("Page.navigate", { url: pathToFileURL(htmlPath).href });
      await loadDone;

      const fontRes = await cdp.send("Runtime.evaluate", {
        expression: `document.fonts.ready.then(() => Array.from(document.fonts).map(f => f.family + ':' + f.weight + ':' + f.status).join(','))`,
        awaitPromise: true,
        returnByValue: true,
      });

      const auditExpr = `(() => {
        const clipped = [];
        const checkBox = (el, label) => {
          if (el.scrollWidth > el.clientWidth + 1) clipped.push(label + ':w(' + el.scrollWidth + '>' + el.clientWidth + ')');
          if (el.scrollHeight > el.clientHeight + 1) clipped.push(label + ':h(' + el.scrollHeight + '>' + el.clientHeight + ')');
        };
        document.querySelectorAll('.gcard').forEach(el => checkBox(el, 'card#' + el.getAttribute('data-id')));
        document.querySelectorAll('.gbody').forEach(el => checkBox(el, 'gbody#' + el.parentElement.getAttribute('data-id')));
        document.querySelectorAll('.drow').forEach(el => {
          const id = el.getAttribute('data-digest');
          const m = el.querySelector('.dmain');
          if (m && m.scrollWidth > m.clientWidth + 1) clipped.push('digest#' + id + ':w(' + m.scrollWidth + '>' + m.clientWidth + ')');
        });
        document.querySelectorAll('.hero-copy').forEach(el => checkBox(el, 'hero-copy'));
        document.querySelectorAll('.hero-body').forEach(el => checkBox(el, 'hero-body'));
        document.querySelectorAll('.dc-box').forEach(el => checkBox(el, 'dc-box'));
        const pageEl = document.querySelector('.page');
        const footerRect = document.querySelector('.footer').getBoundingClientRect();
        const pageOverflowPx = Math.max(0, Math.round(footerRect.bottom - 1024));

        const headlineFills = [];
        document.querySelectorAll('[data-hl]').forEach(hl => {
          const id = Number(hl.getAttribute('data-hl'));
          const innerW = hl.getBoundingClientRect().width;
          const spans = Array.from(hl.querySelectorAll('span'));
          const maxSpanW = Math.max(...spans.map(s => s.getBoundingClientRect().width));
          const fs = parseFloat(getComputedStyle(hl).fontSize);
          headlineFills.push({ id, fillPct: Number(((maxSpanW / innerW) * 100).toFixed(1)), fontSize: fs });
        });

        const d37 = document.querySelector('[data-digest="37"]');
        let digest37GapPx = -1;
        if (d37) {
          const srcRect = d37.querySelector('.dsrc').getBoundingClientRect();
          const utcRect = d37.querySelector('.dutc').getBoundingClientRect();
          digest37GapPx = Number((utcRect.left - srcRect.right).toFixed(1));
        }

        return {
          clippedElements: clipped,
          headlineFills,
          digest37GapPx,
          pageOverflowPx,
          footerBottomPx: Number(footerRect.bottom.toFixed(1)),
        };
      })()`;

      const domRes = await cdp.send("Runtime.evaluate", {
        expression: auditExpr,
        returnByValue: true,
      });

      const shot = await cdp.send("Page.captureScreenshot", {
        format: "png",
        clip: { x: 0, y: 0, width: 1024, height: 1024, scale: 1 },
        captureBeyondViewport: false,
      });

      return {
        rawPng: Buffer.from(shot.data, "base64"),
        dom: {
          fontsLoaded: String(fontRes.result?.value || ""),
          ...domRes.result?.value,
        },
      };
    } finally {
      cdp.close();
    }
  } finally {
    child.kill("SIGKILL");
    await new Promise((r) => setTimeout(r, 150));
    fs.rmSync(profileDir, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const repoDir = path.dirname(fileURLToPath(import.meta.url));
  const outPng = process.env.MAKEFUN_RENDER_OUT
    ? path.resolve(process.env.MAKEFUN_RENDER_OUT)
    : path.join(repoDir, "entry.png");

  const scratchDir = path.join(repoDir, ".render-tmp");
  fs.mkdirSync(scratchDir, { recursive: true });
  fs.mkdirSync(path.dirname(outPng), { recursive: true });

  const audit = computeAudit();
  const html = buildHtml(repoDir, audit);
  const htmlPath = path.join(scratchDir, "broadsheet.html");
  const profileDir = path.join(scratchDir, "chrome-profile");
  fs.writeFileSync(htmlPath, html, "utf8");

  const { rawPng, dom } = await captureViaCdp(htmlPath, profileDir);
  const { width, height, rgb } = decodePngToRgb(rawPng);
  if (width !== 1024 || height !== 1024) {
    throw new Error(`Expected 1024x1024 capture, got ${width}x${height}`);
  }

  const finalPng = encodeRgbPngDeterministic(width, height, rgb);
  fs.writeFileSync(outPng, finalPng);
  fs.rmSync(scratchDir, { recursive: true, force: true });

  const sha256 = crypto.createHash("sha256").update(finalPng).digest("hex");
  const hlSummary = dom.headlineFills
    .map((h) => `#${h.id}:${h.fillPct}%@${h.fontSize}px`)
    .join(" ");

  console.log(
    `COUNTS: stories=${audit.totalStories} regions=${ALL_REGIONS.length} scenes=${audit.sceneCount} sourced=${audit.totalStories} official=${audit.badgeCounts.OFFICIAL} confirmed=${audit.badgeCounts.CONFIRMED} reported=${audit.badgeCounts.REPORTED} claim=${audit.badgeCounts.CLAIM} clipped=${dom.clippedElements.length}`
  );
  console.log(
    `MATRIX: beats=${ALL_BEATS.length} maxBeat=${audit.maxBeatPct.toFixed(1)}% rawBytes=${rawPng.length} rgbBytes=${finalPng.length} sha256=${sha256}`
  );
  console.log(
    `REGIONS: ${ALL_REGIONS.map((r) => `${r}=${audit.regionCounts[r]}`).join(" ")}`
  );
  console.log(
    `BEATS: ${ALL_BEATS.map((b) => `${b}=${audit.beatCounts[b]}`).join(" ")}`
  );
  console.log(
    `MAP_AUDIT: pins=${audit.sceneCount} minDist=${audit.mapMinDist.toFixed(1)}px minEdge=${audit.mapMinEdge.toFixed(1)}px collisions=${audit.mapCollisions} clipped=${audit.mapClipped}`
  );
  console.log(`HEADLINES: [${hlSummary}]`);
  console.log(
    `DOM_AUDIT: digest37Gap=${dom.digest37GapPx}px footerBottom=${dom.footerBottomPx}px pageOverflow=${dom.pageOverflowPx}px clipped=[${dom.clippedElements.join("; ")}]`
  );
  console.log(`FONTS: ${dom.fontsLoaded}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
