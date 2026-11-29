// Clean-room broadsheet renderer for make.fun news-image-20261128 (Rev15)
// Saturday, 28 November 2026 — "THE SATURDAY WORLD"
// Renders a deterministic 1024x1024 RGB8 truecolor PNG via local headless Chromium CDP
// using bundled hinted TrueType Noto Serif / Noto Sans fonts (zero network, zero Date/random).

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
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
  artId: string;
  headlineLines: readonly [string, string];
  body: string;
  statLead: string;
  statDetail: string;
  timeStamp: string;
  timeIsUtc: boolean;
  sources: string;
  mapCity: string;
  lat: number;
  lon: number;
  pinX: number;
  pinY: number;
}

export interface DigestStory {
  id: number;
  region: RegionKey;
  beat: BeatKey;
  lead: string;
  body: string;
  sources: string;
  utcStamp?: string;
}

export interface EditionAudit {
  totalStories: number;
  sceneCount: number;
  digestCount: number;
  regionCount: number;
  beatCount: number;
  maxBeatPct: number;
  regions: Record<RegionKey, number>;
  beats: Record<BeatKey, number>;
  badges: Record<BadgeTier, number>;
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

export const BADGE_STYLES: Record<BadgeTier, { bg: string; fg: string; legend: string }> = {
  OFFICIAL: { bg: "#1d3c70", fg: "#ffffff", legend: "govt/court" },
  CONFIRMED: { bg: "#166534", fg: "#ffffff", legend: "2 sources" },
  REPORTED: { bg: "#b45309", fg: "#ffffff", legend: "1 source" },
  CLAIM: { bg: "#991b1b", fg: "#ffffff", legend: "hedged" },
};

export const UTC_TIMELINE: ReadonlyArray<{ time: string; label: string }> = [
  { time: "~05:30", label: "Kunar blast" },
  { time: "08:00", label: "Taiwan polls close" },
  { time: "09:30", label: "Victoria concession" },
  { time: "13:30", label: "Macy's parade" },
  { time: "17:30", label: "LA quake" },
  { time: "20:00", label: "Libertadores kick-off" },
];

// Map geometry: 312x102 native equirectangular viewport
const MAP_W = 312;
const MAP_H = 102;
const MAP_LON_MIN = -140;
const MAP_LON_MAX = 166;
const MAP_LAT_MIN = -64;
const MAP_LAT_MAX = 76;

export function projectLatLon(lat: number, lon: number): [number, number] {
  const x = ((lon - MAP_LON_MIN) / (MAP_LON_MAX - MAP_LON_MIN)) * MAP_W;
  const y = ((MAP_LAT_MAX - lat) / (MAP_LAT_MAX - MAP_LAT_MIN)) * MAP_H;
  return [Number(x.toFixed(1)), Number(y.toFixed(1))];
}

// 13 Pictured Stories (1 Hero + 12 Uniform 4x3 Grid Cards)
export const SCENE_STORIES: readonly SceneStory[] = [
  {
    id: 1,
    kind: "hero",
    region: "E. ASIA",
    beat: "Politics",
    badge: "CONFIRMED",
    artId: "taiwan",
    headlineLines: ["KMT keeps Taipei", "as Taiwan votes"],
    body: "Prop. 22 nuclear revival passes (~62%); Taipei says 33 PLA aircraft & 8 ships.",
    statLead: "DPP doubles 2022 tally:",
    statDetail: "Flips Taichung; ends nuclear-free policy.",
    timeStamp: "08:00 UTC (polls close)",
    timeIsUtc: true,
    sources: "Focus Taiwan/CNA · AP",
    mapCity: "Taipei",
    lat: 25.03,
    lon: 121.56,
    pinX: 280,
    pinY: 36,
  },
  {
    id: 2,
    kind: "grid",
    region: "S. ASIA",
    beat: "Disaster",
    badge: "CONFIRMED",
    artId: "kunar",
    headlineLines: ["Afghan school blast", "kills 10 in Kunar"],
    body: "Officials say explosives depot blew beside Asadabad school; mostly kids hit.",
    statLead: "10 dead, 110 hurt:",
    statDetail: "Classrooms fell; officials blame depot neglect & open probe.",
    timeStamp: "~05:30 UTC",
    timeIsUtc: true,
    sources: "AP · SCMP",
    mapCity: "Kunar",
    lat: 34.87,
    lon: 71.15,
    pinX: 222,
    pinY: 16,
  },
  {
    id: 3,
    kind: "grid",
    region: "OCEANIA",
    beat: "Politics",
    badge: "CONFIRMED",
    artId: "victoria",
    headlineLines: ["Victoria Liberals end", "12-year Labor rule"],
    body: "Coalition wins landslide; Jess Wilson set to lead as first elected woman premier.",
    statLead: "12-year Labor end:",
    statDetail: "Deputy Premier Ben Carroll loses Niddrie in state swing.",
    timeStamp: "09:30 UTC",
    timeIsUtc: true,
    sources: "The Guardian · ABC",
    mapCity: "Melbourne",
    lat: -37.81,
    lon: 144.96,
    pinX: 294,
    pinY: 84,
  },
  {
    id: 4,
    kind: "grid",
    region: "SE ASIA",
    beat: "Conflict",
    badge: "REPORTED",
    artId: "myanmar",
    headlineLines: ["Myanmar wedding", "strike kills ~20"],
    body: "Group says airstrike hits displaced families' wedding at Moe Bye; 40+ hurt.",
    statLead: "40+ wounded:",
    statDetail: "Witnesses say displaced civilians & kids hit in southern Shan.",
    timeStamp: "SAT 28 NOV",
    timeIsUtc: false,
    sources: "The Guardian",
    mapCity: "Moe Bye",
    lat: 19.78,
    lon: 97.1,
    pinX: 244,
    pinY: 56,
  },
  {
    id: 5,
    kind: "grid",
    region: "E. EUR",
    beat: "Conflict",
    badge: "CLAIM",
    artId: "russia",
    headlineLines: ["Russia claims 1,246", "drones downed"],
    body: "123 near Moscow; Moscow calls it a record. Strikes also hit Ukraine.",
    statLead: "1,246 drones:",
    statDetail: "Kyiv has not confirmed count; reports hits on Russian oil sites.",
    timeStamp: "SAT 28 NOV",
    timeIsUtc: false,
    sources: "CBS News",
    mapCity: "Moscow",
    lat: 55.76,
    lon: 37.62,
    pinX: 162,
    pinY: 14,
  },
  {
    id: 6,
    kind: "grid",
    region: "M. EAST",
    beat: "Conflict",
    badge: "CLAIM",
    artId: "saudi",
    headlineLines: ["Saudi says Houthi", "missile downed"],
    body: "Riyadh intercept; Xinhua reports retaliation hits Sanaa & Mokha plant.",
    statLead: "15 hurt in Sanaa:",
    statDetail: "Houthi media cite capital casualties & Mokha power-plant fire.",
    timeStamp: "SAT 28 NOV",
    timeIsUtc: false,
    sources: "Xinhua",
    mapCity: "Riyadh",
    lat: 24.71,
    lon: 46.68,
    pinX: 196,
    pinY: 52,
  },
  {
    id: 7,
    kind: "grid",
    region: "LATAM",
    displayRegion: "S. ATLANTIC",
    beat: "Economy",
    badge: "OFFICIAL",
    artId: "falklands",
    headlineLines: ["Sea court rejects", "Falklands oil halt"],
    body: "Tribunal rejects Argentina bid to suspend UK Sea Lion offshore oil project.",
    statLead: "18-3 ruling:",
    statDetail: "Cites UNCLOS sovereignty limit; Sea Lion drilling proceeds.",
    timeStamp: "SAT 28 NOV",
    timeIsUtc: false,
    sources: "ITLOS",
    mapCity: "Falklands",
    lat: -51.7,
    lon: -57.85,
    pinX: 98,
    pinY: 88,
  },
  {
    id: 8,
    kind: "grid",
    region: "N. AMER",
    beat: "Disaster",
    badge: "OFFICIAL",
    artId: "laquake",
    headlineLines: ["M5.0 quake shakes", "Los Angeles"],
    body: "Offshore Manhattan Beach at 17:30 UTC; brief LAX checks, no tsunami.",
    statLead: "M4.5 aftershock:",
    statDetail: "Dozens followed ShakeAlert; strongest L.A. quake in 12 yrs.",
    timeStamp: "17:30 UTC",
    timeIsUtc: true,
    sources: "USGS",
    mapCity: "L.A.",
    lat: 34.05,
    lon: -118.24,
    pinX: 18,
    pinY: 46,
  },
  {
    id: 9,
    kind: "grid",
    region: "E. EUR",
    beat: "Diplomacy",
    badge: "CONFIRMED",
    artId: "tbilisi",
    headlineLines: ["Tbilisi rally draws", "tens of thousands"],
    body: "Pro-EU march marks 2 yrs since Georgia shelved EU accession talks.",
    statLead: "3 march columns:",
    statDetail: "Opposition faces court ban bid; Zourabichvili backed rally.",
    timeStamp: "SAT 28 NOV",
    timeIsUtc: false,
    sources: "AFP · Arab News",
    mapCity: "Tbilisi",
    lat: 41.72,
    lon: 44.79,
    pinX: 193,
    pinY: 16,
  },
  {
    id: 10,
    kind: "grid",
    region: "W. EUR",
    beat: "Disaster",
    badge: "CONFIRMED",
    artId: "crete",
    headlineLines: ["1,200+ migrants", "arrive on Crete"],
    body: "Arrivals from Libya land on Crete & Gavdos; 2 dead in sea crossings.",
    statLead: "41 rescued off Gavdos:",
    statDetail: "Frontex & Greek crews aided boats; island shelters strained.",
    timeStamp: "SAT 28 NOV",
    timeIsUtc: false,
    sources: "AP · AFP",
    mapCity: "Crete",
    lat: 35.24,
    lon: 24.81,
    pinX: 145,
    pinY: 38,
  },
  {
    id: 11,
    kind: "grid",
    region: "LATAM",
    beat: "Culture",
    badge: "CONFIRMED",
    artId: "libertadores",
    headlineLines: ["Palmeiras win 4th", "Libertadores title"],
    body: "Sosa 52' winner beats Estudiantes 1-0 in Montevideo final.",
    statLead: "Brazil leads 26-25:",
    statDetail: "Breaks 25-25 all-time national title tie with Argentina.",
    timeStamp: "20:00 UTC",
    timeIsUtc: true,
    sources: "CONMEBOL · FIFA",
    mapCity: "Montevideo",
    lat: -34.9,
    lon: -56.16,
    pinX: 65,
    pinY: 73,
  },
  {
    id: 12,
    kind: "grid",
    region: "S.S. AFR",
    beat: "Culture",
    badge: "OFFICIAL",
    artId: "safuneral",
    headlineLines: ["South Africa holds", "state funeral"],
    body: "Mlambo-Ngcuka honoured in Eastern Cape; Ramaphosa gives eulogy.",
    statLead: "Aged 71, 1st woman DP:",
    statDetail: "Ex-UN Women chief buried with Category 2 state rites.",
    timeStamp: "SAT 28 NOV",
    timeIsUtc: false,
    sources: "The Presidency SA",
    mapCity: "E. Cape",
    lat: -32.3,
    lon: 26.42,
    pinX: 170,
    pinY: 87,
  },
  {
    id: 13,
    kind: "grid",
    region: "N. AMER",
    beat: "Culture",
    badge: "CONFIRMED",
    artId: "macys",
    headlineLines: ["Macy's 100th rolls", "2 days late in NYC"],
    body: "First storm delay in 100 yrs; NYC 2.5-mile centennial route runs clear.",
    statLead: "28 floats, 100 balloons:",
    statDetail: "Clear skies after delay; Gaynor & LL Cool J on route.",
    timeStamp: "13:30 UTC",
    timeIsUtc: true,
    sources: "AP · CBS",
    mapCity: "New York",
    lat: 40.71,
    lon: -74.01,
    pinX: 80,
    pinY: 18,
  },
];

// 27 Digest Stories (#14-#40) — full restored detail (#18 Mon mining, #37 Twickenham)
export const DIGEST_STORIES: readonly DigestStory[] = [
  { id: 14, region: "N. AFR", beat: "Politics", lead: "Algeria", body: "Local polls: 24M eligible; 34.5% turnout", sources: "Africanews · APS" },
  { id: 15, region: "M. EAST", beat: "Politics", lead: "Israel", body: "Netanyahu offers Eisenkot 1st PM term", sources: "The Guardian" },
  { id: 16, region: "S. ASIA", beat: "Tech", lead: "Tiangong", body: "Pakistan PM calls Zeeshan Ali in orbit", sources: "AP" },
  { id: 17, region: "SE ASIA", beat: "Health", lead: "Jakarta", body: "Prabowo opens robotic cardiac tower", sources: "Kompas · Antara" },
  { id: 18, region: "SE ASIA", beat: "Trade", lead: "Thailand", body: "Plans Mon mining chemical export ban", sources: "Bangkok Post · The Nation" },
  { id: 19, region: "S.S. AFR", beat: "Health", lead: "Somalia", body: "1.4M kids polio drive in 30 districts", sources: "Somalia MoH" },
  { id: 20, region: "N. AMER", beat: "Culture", lead: "Football", body: "Canada beats Panama 4-0, WC & LA28", sources: "Concacaf · AP" },
  { id: 21, region: "W. EUR", beat: "Trade", lead: "EU Trade", body: "Proposes hybrid CO2 delay to 2030", sources: "Reuters" },
  { id: 22, region: "E. ASIA", beat: "Tech", lead: "S. Korea", body: "Starts 2.4GW AI data hub", sources: "Korea Herald · Chosun Ilbo" },
  { id: 23, region: "W. EUR", beat: "Culture", lead: "Brentford", body: "Routs Man Utd 4-0, Old Trafford", sources: "NBC Sports · Al Jazeera" },
  { id: 24, region: "W. EUR", beat: "Politics", lead: "Paris", body: "Thousands march against femicide", sources: "AFP" },
  { id: 25, region: "LATAM", beat: "Climate", lead: "Peru/Ecuador", body: "El Niño floods Piura; red alert", sources: "AP · The Guardian" },
  { id: 26, region: "E. EUR", beat: "Politics", lead: "Tirana", body: "Protests turn violent; 30+ hurt", sources: "Washington Post · LA Times" },
  { id: 27, region: "E. ASIA", beat: "Disaster", lead: "Kamchatka", body: "Deep M6.7 quake hits Russia", sources: "USGS", utcStamp: "13:15 UTC" },
  { id: 28, region: "M. EAST", beat: "Economy", lead: "Iran", body: "Rial hits record low ~2.99M/$1", sources: "Reuters · Arab News" },
  { id: 29, region: "M. EAST", beat: "Culture", lead: "Qatar GP", body: "Russell takes Lusail pole", sources: "Formula 1 · Motorsport.com" },
  { id: 30, region: "GLOBAL", beat: "Health", lead: "WHO", body: "Urges measles action in S. & SE Asia", sources: "WHO" },
  { id: 31, region: "SE ASIA", beat: "Climate", lead: "SE Asia", body: "KL floods; Thai 14-province alert", sources: "Malay Mail · The Star" },
  { id: 32, region: "SE ASIA", beat: "Trade", lead: "Vietnam", body: "Mekong summits back Smart Dry Port", sources: "VNA · VietnamNet" },
  { id: 33, region: "S. ASIA", beat: "Politics", lead: "India", body: "Gandhi slams delimitation bill", sources: "The Hindu · Indian Express" },
  { id: 34, region: "N. AFR", beat: "Diplomacy", lead: "Sudan", body: "Army chief accuses 4 states on RSF", sources: "Sudan Tribune" },
  { id: 35, region: "LATAM", beat: "Diplomacy", lead: "Albanese", body: "Exits Costa Rica after 50h entry bar", sources: "AP · Al-Monitor" },
  { id: 36, region: "OCEANIA", beat: "Climate", lead: "Flinders", body: "Fire burns Sat: 16,134 ha; rain hits", sources: "AAP · The Guardian" },
  { id: 37, region: "OCEANIA", beat: "Culture", lead: "All Blacks", body: "Beat England 26-8 at Twickenham, 3rd", sources: "The Guardian · CNA", utcStamp: "16:40 UTC" },
  { id: 38, region: "E. EUR", beat: "Economy", lead: "Kyiv", body: "Sanctions 67 firms; bars grid leaks", sources: "Ukrinform · The Guardian" },
  { id: 39, region: "GLOBAL", beat: "Culture", lead: "Chess", body: "Gukesh & Sindarov level 2-2, Geneva", sources: "The Guardian" },
  { id: 40, region: "W. EUR", beat: "Tech", lead: "UK DWP", body: "Confirms cyberattack Sat; pay intact", sources: "UK DWP · The Times" },
];

export function computeAudit(): EditionAudit {
  const regions = Object.fromEntries(ALL_REGIONS.map((r) => [r, 0])) as Record<RegionKey, number>;
  const beats = Object.fromEntries(ALL_BEATS.map((b) => [b, 0])) as Record<BeatKey, number>;
  const badges: Record<BadgeTier, number> = { OFFICIAL: 0, CONFIRMED: 0, REPORTED: 0, CLAIM: 0 };

  for (const s of SCENE_STORIES) {
    regions[s.region] += 1;
    beats[s.beat] += 1;
    badges[s.badge] += 1;
  }
  for (const d of DIGEST_STORIES) {
    regions[d.region] += 1;
    beats[d.beat] += 1;
  }

  const totalStories = SCENE_STORIES.length + DIGEST_STORIES.length;
  const maxBeat = Math.max(...Object.values(beats));
  const maxBeatPct = Number(((maxBeat / totalStories) * 100).toFixed(1));

  // Verify hard invariants
  for (const r of ALL_REGIONS) {
    if (regions[r] < 2) throw new Error(`Region ${r} below minimum 2: ${regions[r]}`);
  }
  for (const b of ALL_BEATS) {
    if (beats[b] < 3) throw new Error(`Beat ${b} below minimum 3: ${beats[b]}`);
  }
  if (maxBeatPct > 20.0) throw new Error(`Max beat exceeds 20%: ${maxBeatPct}%`);
  if (totalStories !== 40) throw new Error(`Expected 40 stories, got ${totalStories}`);

  return {
    totalStories,
    sceneCount: SCENE_STORIES.length,
    digestCount: DIGEST_STORIES.length,
    regionCount: ALL_REGIONS.length,
    beatCount: ALL_BEATS.length,
    maxBeatPct,
    regions,
    beats,
    badges,
  };
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function mapAudit(): { pins: number; minDist: number; minEdge: number; collisions: number; clipped: number } {
  const R = 6.2;
  let minDist = Infinity;
  let minEdge = Infinity;
  let collisions = 0;
  let clipped = 0;

  for (let i = 0; i < SCENE_STORIES.length; i++) {
    const a = SCENE_STORIES[i];
    const edge = Math.min(a.pinX - R, MAP_W - (a.pinX + R), a.pinY - R, MAP_H - (a.pinY + R));
    if (edge < minEdge) minEdge = edge;
    if (edge < 0) clipped += 1;

    const [dx, dy] = projectLatLon(a.lat, a.lon);
    if (dx < 0 || dx > MAP_W || dy < 0 || dy > MAP_H) clipped += 1;

    for (let j = i + 1; j < SCENE_STORIES.length; j++) {
      const b = SCENE_STORIES[j];
      const dist = Math.hypot(a.pinX - b.pinX, a.pinY - b.pinY);
      if (dist < minDist) minDist = dist;
      if (dist < R * 2 + 1.5) collisions += 1;
    }
  }

  return {
    pins: SCENE_STORIES.length,
    minDist: Number(minDist.toFixed(1)),
    minEdge: Number(minEdge.toFixed(1)),
    collisions,
    clipped,
  };
}

// Simplified geographic continent polygons projected using shared projectLatLon()
const LANDMASS_LATLON: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  // North America + Central America
  [
    [70, -138], [69, -120], [64, -92], [58, -78], [52, -56], [44, -64], [40, -74],
    [30, -81], [25, -80], [29, -90], [26, -97], [19, -96], [21, -87], [15, -84],
    [8, -78], [9, -84], [15, -93], [23, -106], [32, -117], [40, -124], [49, -125],
    [59, -138],
  ],
  // Greenland
  [
    [75, -52], [75, -20], [68, -22], [60, -44], [66, -54],
  ],
  // South America
  [
    [11, -75], [10, -62], [4, -51], [-5, -35], [-15, -39], [-24, -44], [-35, -53],
    [-42, -64], [-54, -68], [-53, -74], [-40, -74], [-18, -71], [-5, -81], [4, -77],
  ],
  // Falkland Islands
  [
    [-51.1, -60.5], [-51.1, -57.6], [-52.3, -57.6], [-52.3, -60.5],
  ],
  // UK & Ireland
  [
    [58.5, -5.5], [57.5, -1.8], [51.0, 1.4], [50.2, -5.4], [54.5, -6.5],
  ],
  // Continental Europe + Scandinavia + Eurasia + Middle East + South/East/SE Asia
  [
    [36, -9], [43, -9], [48, -4], [51, 2], [55, 8], [58, 6], [64, 10], [70, 20],
    [70, 31], [67, 42], [72, 68], [73, 108], [70, 145], [65, 165], [58, 162],
    [51, 156], [54, 140], [43, 132], [38, 128], [35, 129], [39, 122], [31, 122],
    [22, 114], [16, 108], [10, 105], [14, 100], [6, 102], [2, 103], [8, 98],
    [17, 96], [22, 90], [16, 81], [8, 77], [22, 69], [25, 62], [26, 56], [30, 48],
    [24, 52], [22, 59], [13, 44], [20, 40], [30, 34], [36, 36], [37, 27], [41, 29],
    [45, 31], [42, 41], [40, 24], [38, 22], [45, 13], [40, 18], [44, 9], [42, 3], [36, -5],
  ],
  // Africa
  [
    [36, -6], [37, 10], [32, 15], [31, 32], [22, 37], [12, 44], [11, 51], [2, 45],
    [-11, 40], [-25, 33], [-34, 26], [-34, 18], [-22, 14], [-6, 12], [4, 9], [5, -4],
    [14, -17], [28, -13],
  ],
  // Madagascar
  [
    [-12, 49], [-16, 50], [-25, 47], [-25, 44], [-15, 46],
  ],
  // Japan
  [
    [43, 145], [40, 142], [35, 140], [32, 131], [35, 135], [41, 140],
  ],
  // Taiwan
  [
    [25.3, 121.6], [23.0, 121.4], [21.9, 120.8], [24.2, 120.4],
  ],
  // Sumatra + Java + Borneo
  [
    [5, 95], [1, 101], [-6, 105], [-8, 114], [-7, 106], [0, 99],
  ],
  [
    [6, 117], [1, 119], [-3, 116], [-2, 110], [3, 112],
  ],
  // Australia
  [
    [-12, 131], [-12, 136], [-16, 136], [-12, 142], [-20, 149], [-28, 153],
    [-38, 149], [-38, 141], [-33, 135], [-34, 115], [-22, 114], [-16, 123],
  ],
  // Tasmania
  [
    [-40.7, 144.8], [-40.9, 148.2], [-43.5, 147.2], [-43.0, 145.3],
  ],
  // New Zealand
  [
    [-35, 173], [-38, 178], [-41, 175], [-46, 168], [-42, 171],
  ],
];

function renderWorldMapSvg(): string {
  const landPolys = LANDMASS_LATLON.map((ring) => {
    const pts = ring
      .map(([lat, lon]) => {
        const [x, y] = projectLatLon(lat, lon);
        return `${x},${y}`;
      })
      .join(" ");
    return `<polygon points="${pts}" fill="#dfd4be" stroke="#b3a48b" stroke-width="0.65" stroke-linejoin="round"/>`;
  }).join("");

  // Subtle graticule lines
  const [, eqY] = projectLatLon(0, 0);
  const [, trN] = projectLatLon(30, 0);
  const [, trS] = projectLatLon(-30, 0);
  const [pmX] = projectLatLon(0, 0);
  const [e60] = projectLatLon(0, 60);
  const [e120] = projectLatLon(0, 120);
  const [w60] = projectLatLon(0, -60);

  const leadersAndPins = SCENE_STORIES.map((s) => {
    const [dx, dy] = projectLatLon(s.lat, s.lon);
    return [
      `<line x1="${dx}" y1="${dy}" x2="${s.pinX}" y2="${s.pinY}" stroke="#334155" stroke-width="0.95"/>`,
      `<circle cx="${dx}" cy="${dy}" r="2.0" fill="#111827" stroke="#ffffff" stroke-width="0.6"/>`,
      `<circle cx="${s.pinX}" cy="${s.pinY}" r="6.1" fill="#a81e22" stroke="#ffffff" stroke-width="1.05"/>`,
      `<text x="${s.pinX}" y="${s.pinY + 2.7}" text-anchor="middle" font-family="'Noto Sans Local', sans-serif" font-size="7.4" font-weight="700" fill="#ffffff">${s.id}</text>`,
    ].join("");
  }).join("");

  return `<svg class="map-svg" viewBox="0 0 ${MAP_W} ${MAP_H}" width="${MAP_W}" height="${MAP_H}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="0" width="${MAP_W}" height="${MAP_H}" fill="#ebf2f7"/>
    <g stroke="#d5e1ea" stroke-width="0.55" stroke-dasharray="2,2">
      <line x1="0" y1="${eqY}" x2="${MAP_W}" y2="${eqY}"/>
      <line x1="0" y1="${trN}" x2="${MAP_W}" y2="${trN}"/>
      <line x1="0" y1="${trS}" x2="${MAP_W}" y2="${trS}"/>
      <line x1="${w60}" y1="0" x2="${w60}" y2="${MAP_H}"/>
      <line x1="${pmX}" y1="0" x2="${pmX}" y2="${MAP_H}"/>
      <line x1="${e60}" y1="0" x2="${e60}" y2="${MAP_H}"/>
      <line x1="${e120}" y1="0" x2="${e120}" y2="${MAP_H}"/>
    </g>
    ${landPolys}
    ${leadersAndPins}
    <rect x="0.5" y="0.5" width="${MAP_W - 1}" height="${MAP_H - 1}" fill="none" stroke="#c3b7a0" stroke-width="1"/>
  </svg>`;
}

// Native-aspect Hero Art (exact 270x162 viewBox — ZERO squash!)
function renderHeroArtSvg(): string {
  const W = 270;
  const H = 162;
  return `<svg class="hero-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="twSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#c6ddf0"/>
        <stop offset="65%" stop-color="#e4eff7"/>
        <stop offset="100%" stop-color="#f2ebe0"/>
      </linearGradient>
    </defs>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#twSky)"/>
    <!-- Soft Taipei mountain ridges -->
    <polygon points="0,120 42,88 94,104 148,80 202,98 270,84 270,146 0,146" fill="#9fb5c7"/>
    <polygon points="0,126 56,98 118,112 178,94 235,108 270,98 270,146 0,146" fill="#829cb0"/>
    <!-- Taiwan Strait water strip right -->
    <rect x="172" y="122" width="98" height="24" fill="#4f7494"/>
    <line x1="176" y1="130" x2="264" y2="130" stroke="#7aa0be" stroke-width="0.9"/>
    <line x1="184" y1="138" x2="256" y2="138" stroke="#7aa0be" stroke-width="0.8"/>
    <!-- Distant PLA naval ships (3 dark silhouettes on strait) -->
    <g fill="#1e293b">
      <polygon points="196,125 216,125 213,129 199,129"/><rect x="202" y="120" width="6" height="5"/><line x1="205" y1="115" x2="205" y2="120" stroke="#1e293b" stroke-width="1"/>
      <polygon points="224,129 242,129 240,132 226,132"/><rect x="230" y="125" width="5" height="4"/>
      <polygon points="247,124 263,124 261,127 249,127"/><rect x="252" y="120" width="4" height="4"/>
    </g>
    <!-- Distant PLA jets upper right -->
    <g fill="#1e3a5f">
      <polygon points="204,22 216,19 211,24 214,27 207,25 203,26"/>
      <polygon points="228,16 241,13 235,18 238,21 231,19 227,20"/>
      <polygon points="244,31 256,28 251,33 254,36 247,34 243,35"/>
      <polygon points="214,38 225,35 220,40 223,43 217,41 213,42"/>
    </g>
    <!-- Midground Taipei skyline -->
    <g fill="#5b7890">
      <rect x="114" y="108" width="16" height="38"/>
      <rect x="132" y="100" width="14" height="46"/>
      <rect x="182" y="106" width="14" height="40"/>
      <rect x="198" y="114" width="12" height="32"/>
    </g>
    <!-- Iconic Taipei 101 skyscraper (tiered pagoda sections + spire) -->
    <g>
      <line x1="162" y1="12" x2="162" y2="30" stroke="#1e3a5f" stroke-width="2.2"/>
      <rect x="157" y="30" width="10" height="8" fill="#2c597d"/>
      <polygon points="154,38 170,38 168,49 156,49" fill="#32678f" stroke="#1f4463" stroke-width="0.7"/>
      <polygon points="153,49 171,49 169,60 155,60" fill="#3b749e" stroke="#1f4463" stroke-width="0.7"/>
      <polygon points="152,60 172,60 170,71 154,71" fill="#32678f" stroke="#1f4463" stroke-width="0.7"/>
      <polygon points="151,71 173,71 171,82 153,82" fill="#3b749e" stroke="#1f4463" stroke-width="0.7"/>
      <polygon points="150,82 174,82 172,93 152,93" fill="#32678f" stroke="#1f4463" stroke-width="0.7"/>
      <polygon points="149,93 175,93 173,104 151,104" fill="#3b749e" stroke="#1f4463" stroke-width="0.7"/>
      <polygon points="147,104 177,104 179,146 145,146" fill="#264f70" stroke="#18354d" stroke-width="0.8"/>
      <!-- Vertical center mullions -->
      <line x1="162" y1="38" x2="162" y2="146" stroke="#8fc0df" stroke-width="1.1"/>
      <circle cx="162" cy="112" r="3.2" fill="#d4b46a" stroke="#1e3a5f" stroke-width="0.7"/>
    </g>
    <!-- Foreground voters silhouetted behind ballot box -->
    <g fill="#23374d">
      <circle cx="122" cy="115" r="5.2"/><path d="M113,146 L115,123 L129,123 L131,146 Z"/>
      <circle cx="137" cy="119" r="4.6"/><path d="M129,146 L131,126 L143,126 L145,146 Z"/>
    </g>
    <!-- Foreground Ballot Box -->
    <g>
      <polygon points="16,80 108,80 120,90 28,90" fill="#2c4e75" stroke="#152c47" stroke-width="1"/>
      <rect x="28" y="90" width="92" height="56" fill="#1b3a5c" stroke="#10253d" stroke-width="1"/>
      <polygon points="16,80 28,90 28,146 16,136" fill="#132b45" stroke="#0d1e30" stroke-width="1"/>
      <!-- Ballot slot -->
      <rect x="46" y="83" width="44" height="4" rx="1" fill="#09131f"/>
      <!-- White VOTE label on box front -->
      <rect x="42" y="104" width="64" height="26" rx="2" fill="#fffdf8" stroke="#d4c9b4" stroke-width="0.9"/>
      <text x="74" y="122" text-anchor="middle" font-family="'Noto Serif Local', serif" font-size="16" font-weight="700" fill="#162b4d" letter-spacing="1.2">VOTE</text>
    </g>
    <!-- Foreground hand inserting stamped ballot -->
    <g>
      <!-- Ballot sheet with red Taiwan election chop -->
      <polygon points="50,55 82,58 79,86 47,83" fill="#ffffff" stroke="#94a3b8" stroke-width="0.9"/>
      <circle cx="65" cy="70" r="6" fill="none" stroke="#b91c1c" stroke-width="1.8"/>
      <line x1="65" y1="66" x2="65" y2="74" stroke="#b91c1c" stroke-width="1.5"/>
      <line x1="61" y1="70" x2="69" y2="70" stroke="#b91c1c" stroke-width="1.5"/>
      <!-- Sleeve & hand -->
      <polygon points="0,42 46,48 42,64 0,60" fill="#1e293b"/>
      <polygon points="43,48 53,49 51,64 41,63" fill="#e2e8f0"/>
      <path d="M51,50 L68,52 C72,53 72,58 67,59 L56,60 L64,62 C67,63 66,67 62,67 L49,64 Z" fill="#e2b48c" stroke="#a67856" stroke-width="0.7"/>
    </g>
    <!-- Bottom dark caption bar -->
    <rect x="0" y="144" width="${W}" height="18" fill="#132238"/>
    <text x="7" y="156" font-family="'Noto Sans Local', sans-serif" font-size="8.6" font-weight="700" fill="#f8fafc">Taipei 101 &amp; local polls · Taipei says 33 PLA aircraft &amp; 8 ships</text>
    <!-- Story badge #1 top-left -->
    <circle cx="13" cy="13" r="8.5" fill="#a81e22" stroke="#ffffff" stroke-width="1.3"/>
    <text x="13" y="16.4" text-anchor="middle" font-family="'Noto Sans Local', sans-serif" font-size="9.5" font-weight="700" fill="#ffffff">1</text>
  </svg>`;
}

// Native-aspect Grid Scene Art: exact 245x38 viewBox matched 1:1 to CSS container (1.000x, ZERO squash!)
const GRID_ART_W = 245;
const GRID_ART_H = 38;

function renderGridArtSvg(story: SceneStory): string {
  const W = GRID_ART_W;
  const H = GRID_ART_H;
  let inner = "";

  switch (story.artId) {
    case "kunar":
      // Kunar Afghan school blast — jagged multi-tongue blast flare + smoke + damaged school + ambulance
      inner = `
        <rect width="${W}" height="${H}" fill="#e6d3b3"/>
        <polygon points="0,22 44,9 92,16 148,7 202,15 245,10 245,38 0,38" fill="#c2a378"/>
        <rect x="0" y="31" width="${W}" height="7" fill="#a8895e"/>
        <!-- Damaged school building left -->
        <rect x="24" y="17" width="60" height="15" fill="#d8c3a2" stroke="#785e3c" stroke-width="0.9"/>
        <polygon points="22,17 62,17 70,22 86,17 86,19 22,19" fill="#6b4f30"/>
        <rect x="30" y="21" width="7" height="5.5" fill="#3a2f26"/>
        <rect x="42" y="21" width="7" height="5.5" fill="#3a2f26"/>
        <rect x="54" y="22" width="8" height="10" fill="#2c221b"/>
        <!-- Layered dark smoke plume -->
        <circle cx="95" cy="18" r="8.5" fill="#5b5c61"/>
        <circle cx="107" cy="13" r="10" fill="#4b4d52"/>
        <circle cx="121" cy="10" r="8.5" fill="#696b70"/>
        <circle cx="135" cy="8" r="7" fill="#82858a"/>
        <!-- Jagged multi-tongue orange/yellow blast flare (NOT a flat oval!) -->
        <polygon points="83,31 87,19 93,23 98,10 104,20 111,12 113,22 122,18 119,27 127,31" fill="#dc2626"/>
        <polygon points="88,31 92,21 97,25 101,15 106,23 112,17 114,25 120,22 118,31" fill="#f97316"/>
        <polygon points="94,31 98,23 102,19 106,26 110,21 113,31" fill="#fde047"/>
        <!-- White ambulance with crisp red cross right -->
        <rect x="155" y="19" width="38" height="12.5" rx="1.5" fill="#f8fafc" stroke="#475569" stroke-width="0.8"/>
        <polygon points="193,22 202,22 205,27 205,31.5 193,31.5" fill="#e2e8f0" stroke="#475569" stroke-width="0.8"/>
        <rect x="166" y="21.5" width="3" height="7.5" fill="#dc2626"/>
        <rect x="163.5" y="24" width="8" height="3" fill="#dc2626"/>
        <circle cx="164" cy="33" r="2.8" fill="#1e293b"/>
        <circle cx="197" cy="33" r="2.8" fill="#1e293b"/>
      `;
      break;

    case "victoria":
      // Neoclassical Victorian Parliament House colonnade + Southern Cross ballot box (clear of OCEANIA pill!)
      inner = `
        <rect width="${W}" height="${H}" fill="#cfe0ef"/>
        <rect x="0" y="32" width="${W}" height="6" fill="#c7bba4"/>
        <!-- Victorian Parliament colonnade -->
        <rect x="20" y="12" width="110" height="21" fill="#e8dec9" stroke="#8a7c64" stroke-width="0.8"/>
        <polygon points="16,12 75,3.5 134,12" fill="#d9ccb2" stroke="#756851" stroke-width="0.8"/>
        <rect x="24" y="14.5" width="102" height="16.5" fill="#5e5445"/>
        <!-- Fluted columns -->
        <g fill="#f5efe2">
          <rect x="27" y="14" width="4.4" height="17"/><rect x="38" y="14" width="4.4" height="17"/>
          <rect x="49" y="14" width="4.4" height="17"/><rect x="60" y="14" width="4.4" height="17"/>
          <rect x="71" y="14" width="4.4" height="17"/><rect x="82" y="14" width="4.4" height="17"/>
          <rect x="93" y="14" width="4.4" height="17"/><rect x="104" y="14" width="4.4" height="17"/>
          <rect x="115" y="14" width="4.4" height="17"/><rect x="122" y="14" width="4.4" height="17"/>
        </g>
        <rect x="18" y="31" width="114" height="2.8" fill="#b8aa90"/>
        <!-- Southern Cross blue ballot box cleanly left of OCEANIA pill -->
        <rect x="142" y="16" width="46" height="19" rx="1.5" fill="#1d4ed8" stroke="#1e3a8a" stroke-width="0.9"/>
        <rect x="154" y="18" width="22" height="2.2" fill="#0f172a"/>
        <!-- White ballot slip inserting (completely unobstructed!) -->
        <rect x="157" y="6" width="16" height="12.5" fill="#ffffff" stroke="#64748b" stroke-width="0.8"/>
        <line x1="160" y1="10" x2="170" y2="10" stroke="#1d4ed8" stroke-width="1.1"/>
        <line x1="160" y1="14" x2="168" y2="14" stroke="#1d4ed8" stroke-width="1.1"/>
        <!-- Southern Cross white stars -->
        <g fill="#ffffff">
          <circle cx="150" cy="25.5" r="1.3"/><circle cx="156" cy="29.5" r="1.3"/>
          <circle cx="162" cy="24.5" r="1.4"/><circle cx="156" cy="22.5" r="1.1"/><circle cx="159" cy="27.5" r="0.9"/>
        </g>
        <text x="176" y="29.5" text-anchor="middle" font-family="'Noto Sans Local', sans-serif" font-size="7.4" font-weight="700" fill="#ffffff">VIC</text>
      `;
      break;

    case "myanmar":
      // Brightened warm saffron/apricot twilight sky, sunlit timber wedding pavilion, vivid bunting, clear jet
      inner = `
        <defs>
          <linearGradient id="mmSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#f59e0b"/>
            <stop offset="55%" stop-color="#fcd34d"/>
            <stop offset="100%" stop-color="#fde68a"/>
          </linearGradient>
        </defs>
        <rect width="${W}" height="${H}" fill="url(#mmSky)"/>
        <polygon points="0,30 52,17 118,25 188,15 245,23 245,38 0,38" fill="#c08457"/>
        <rect x="0" y="32" width="${W}" height="6" fill="#7c5638"/>
        <!-- Sunlit timber wedding pavilion -->
        <polygon points="34,17.5 96,8 158,17.5" fill="#9a3412" stroke="#6c230c" stroke-width="0.8"/>
        <rect x="44" y="17.5" width="104" height="15.5" fill="#fef3c7" stroke="#92400e" stroke-width="0.8"/>
        <rect x="46" y="17.5" width="4" height="15.5" fill="#78350f"/>
        <rect x="94" y="17.5" width="4" height="15.5" fill="#78350f"/>
        <rect x="142" y="17.5" width="4" height="15.5" fill="#78350f"/>
        <!-- Vivid festive triangular bunting garlands -->
        <path d="M48,19.5 Q72,25 94,19.5 Q118,25 142,19.5" fill="none" stroke="#78350f" stroke-width="0.7"/>
        <polygon points="54,20.5 61,21.5 57,27.5" fill="#dc2626"/>
        <polygon points="65,22.5 72,22.5 68,28.5" fill="#0d9488"/>
        <polygon points="76,22.5 83,21.5 80,27.5" fill="#d946ef"/>
        <polygon points="100,20.5 107,22.5 103,27.5" fill="#ea580c"/>
        <polygon points="112,22.5 119,22.5 115,28.5" fill="#dc2626"/>
        <polygon points="124,22.5 131,20.5 128,27.5" fill="#0d9488"/>
        <circle cx="62" cy="22.5" r="2.1" fill="#fef08a" stroke="#d97706" stroke-width="0.6"/>
        <circle cx="128" cy="22.5" r="2.1" fill="#fef08a" stroke="#d97706" stroke-width="0.6"/>
        <!-- Stark military jet banking in bright upper sky (clear of pavilion & SE ASIA pill) -->
        <line x1="146" y1="6.5" x2="165" y2="9" stroke="#ffffff" stroke-width="0.95" stroke-dasharray="3,2"/>
        <polygon points="161,8.5 186,10.5 174,13.5 178,17.5 168,13.5 159,12.5" fill="#1e293b"/>
      `;
      break;

    case "russia":
      // Midnight Moscow navy sky, St. Basil's silhouettes, emerald radar arcs & intercept streaks
      inner = `
        <rect width="${W}" height="${H}" fill="#0f1e3a"/>
        <g fill="#1d3557" stroke="#3b5b84" stroke-width="0.6">
          <rect x="26" y="22" width="66" height="16"/>
          <polygon points="34,22 41,10 48,22"/>
          <circle cx="57" cy="16.5" r="4.8"/><polygon points="55,11.5 57,6 59,11.5"/>
          <circle cx="70" cy="18.5" r="4.2"/><polygon points="68,14 70,9 72,14"/>
          <polygon points="79,22 84,12 89,22"/>
        </g>
        <circle cx="174" cy="35" r="13" fill="none" stroke="#22c55e" stroke-width="0.8" opacity="0.7"/>
        <circle cx="174" cy="35" r="22" fill="none" stroke="#22c55e" stroke-width="0.8" opacity="0.5"/>
        <circle cx="174" cy="35" r="31" fill="none" stroke="#22c55e" stroke-width="0.7" opacity="0.35"/>
        <line x1="174" y1="35" x2="148" y2="9" stroke="#4ade80" stroke-width="1.2"/>
        <line x1="106" y1="34" x2="132" y2="12" stroke="#fbbf24" stroke-width="1.2"/>
        <circle cx="133" cy="11" r="2.5" fill="#fef08a"/>
        <line x1="198" y1="34" x2="176" y2="14" stroke="#fbbf24" stroke-width="1.1"/>
        <circle cx="175" cy="13" r="2.2" fill="#fde047"/>
        <g fill="#ef4444">
          <polygon points="116,9 123,11 116,13 118,11"/>
          <polygon points="154,7 161,9 154,11 156,9"/>
          <polygon points="196,17 203,19 196,21 198,19"/>
        </g>
      `;
      break;

    case "saudi":
      // Warm apricot desert sky, Riyadh Kingdom Centre tower with parabolic arch, missile intercept burst
      inner = `
        <defs>
          <linearGradient id="saSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#f59e6c"/>
            <stop offset="65%" stop-color="#fbd2a8"/>
            <stop offset="100%" stop-color="#fde5c6"/>
          </linearGradient>
        </defs>
        <rect width="${W}" height="${H}" fill="url(#saSky)"/>
        <path d="M0,31 Q62,25 128,30 T245,29 L245,38 L0,38 Z" fill="#d49b63"/>
        <rect x="26" y="23" width="12" height="15" fill="#7c5642"/>
        <path d="M44,38 L46,6 L53,6 L55,14 L57,6 L64,6 L66,38 Z" fill="#475569" stroke="#1e293b" stroke-width="0.7"/>
        <rect x="72" y="20" width="14" height="18" fill="#8b624c"/>
        <rect x="90" y="25" width="10" height="13" fill="#9a725b"/>
        <path d="M226,26 Q186,12 146,14" fill="none" stroke="#b91c1c" stroke-width="1.3" stroke-dasharray="4,2"/>
        <line x1="94" y1="34" x2="145" y2="15" stroke="#1d4ed8" stroke-width="1.4"/>
        <polygon points="146,7 148,12 154,11 150,15 153,20 147,17 143,21 143,16 138,14 143,12" fill="#fef08a" stroke="#ea580c" stroke-width="0.8"/>
      `;
      break;

    case "falklands":
      // ITLOS Hamburg tribunal + gavel left, South Atlantic blue ocean + offshore Sea Lion oil rig right
      inner = `
        <rect width="${W}" height="${H}" fill="#d4e4f1"/>
        <rect x="20" y="11" width="66" height="27" fill="#e8e2d5" stroke="#7c7465" stroke-width="0.8"/>
        <polygon points="16,11 53,3.5 90,11" fill="#d1c8b6" stroke="#6b6355" stroke-width="0.8"/>
        <g fill="#f8f6f0" stroke="#948c7d" stroke-width="0.5">
          <rect x="26" y="13" width="6" height="19"/><rect x="40" y="13" width="6" height="19"/>
          <rect x="58" y="13" width="6" height="19"/><rect x="72" y="13" width="6" height="19"/>
        </g>
        <!-- Wooden court gavel foreground left-center -->
        <line x1="94" y1="28" x2="112" y2="16" stroke="#7c2d12" stroke-width="2.5" stroke-linecap="round"/>
        <rect x="106" y="10" width="11" height="5.5" rx="1" transform="rotate(-32 111 13)" fill="#9a3412" stroke="#431407" stroke-width="0.7"/>
        <rect x="88" y="30" width="22" height="4" rx="1" fill="#78350f"/>
        <rect x="122" y="23" width="123" height="15" fill="#256388"/>
        <path d="M122,28 Q140,26 158,28 T194,28 T230,28" fill="none" stroke="#93c5fd" stroke-width="0.8"/>
        <!-- Steel Sea Lion offshore platform -->
        <line x1="154" y1="21" x2="154" y2="36" stroke="#1e293b" stroke-width="2.2"/>
        <line x1="180" y1="21" x2="180" y2="36" stroke="#1e293b" stroke-width="2.2"/>
        <rect x="146" y="16" width="44" height="6.5" fill="#334155" stroke="#0f172a" stroke-width="0.7"/>
        <polygon points="161,16 167,6 173,16" fill="none" stroke="#0f172a" stroke-width="1.3"/>
        <line x1="190" y1="18" x2="203" y2="12" stroke="#334155" stroke-width="1.2"/>
        <polygon points="203,12 206,7 208,12" fill="#f97316"/>
      `;
      break;

    case "laquake":
      // Golden LA sunset, Manhattan Beach pier & palms, perfectly round seismic rings, seismograph clear of N. AMER pill!
      inner = `
        <defs>
          <linearGradient id="laSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#f59e0b"/>
            <stop offset="65%" stop-color="#fed7aa"/>
            <stop offset="100%" stop-color="#ffedd5"/>
          </linearGradient>
        </defs>
        <rect width="${W}" height="${H}" fill="url(#laSky)"/>
        <rect x="0" y="22" width="${W}" height="16" fill="#2b6cb0"/>
        <rect x="20" y="21" width="64" height="2.4" fill="#475569"/>
        <g stroke="#334155" stroke-width="1.3">
          <line x1="28" y1="23" x2="28" y2="33"/><line x1="44" y1="23" x2="44" y2="33"/>
          <line x1="60" y1="23" x2="60" y2="33"/><line x1="76" y1="23" x2="76" y2="33"/>
        </g>
        <rect x="76" y="16.5" width="9" height="4.5" fill="#7c2d12"/>
        <g stroke="#1e293b" stroke-width="1.4" fill="none">
          <path d="M102,33 Q104,21 100,11"/>
          <path d="M100,11 Q92,8 88,13 M100,11 Q98,5 104,6 M100,11 Q108,9 110,14"/>
          <path d="M117,33 Q115,23 119,14"/>
          <path d="M119,14 Q112,11 109,16 M119,14 Q125,11 129,16"/>
        </g>
        <!-- Perfectly circular offshore seismic wave rings (1.000x native!) -->
        <circle cx="152" cy="25" r="4.2" fill="none" stroke="#fef08a" stroke-width="1.2"/>
        <circle cx="152" cy="25" r="8.4" fill="none" stroke="#fde047" stroke-width="1.0" opacity="0.85"/>
        <circle cx="152" cy="25" r="12.6" fill="none" stroke="#fef9c3" stroke-width="0.9" opacity="0.65"/>
        <!-- Seismograph panel cleanly below N. AMER pill -->
        <rect x="174" y="17.5" width="65" height="18" rx="1.5" fill="#fffdf8" stroke="#94a3b8" stroke-width="0.8"/>
        <polyline points="177,26.5 186,26.5 190,23 193,31 197,19.5 201,33.5 205,20.5 209,30.5 213,24 217,28.5 222,26 236,26.5" fill="none" stroke="#dc2626" stroke-width="1.35"/>
      `;
      break;

    case "tbilisi": {
      // Unclipped 5-cross Georgian flag + EU 12-star flag (perfect circle!) + crowd silhouettes
      const stars: string[] = [];
      for (let i = 0; i < 12; i++) {
        const ang = (i * Math.PI * 2) / 12;
        const sx = (146 + Math.cos(ang) * 8.8).toFixed(1);
        const sy = (16.5 + Math.sin(ang) * 8.8).toFixed(1);
        stars.push(`<circle cx="${sx}" cy="${sy}" r="1.2" fill="#facc15"/>`);
      }
      inner = `
        <rect width="${W}" height="${H}" fill="#d8e3ee"/>
        <rect x="0" y="23" width="${W}" height="15" fill="#9fb0c2"/>
        <!-- 100% UNCLIPPED complete 5-cross Georgian national flag (x=46..102, y=2.5..30.5) -->
        <rect x="46" y="2.5" width="56" height="28" fill="#ffffff" stroke="#64748b" stroke-width="0.8"/>
        <rect x="70.5" y="2.5" width="7" height="28" fill="#dc2626"/>
        <rect x="46" y="13" width="56" height="7" fill="#dc2626"/>
        <g fill="#dc2626">
          <rect x="57" y="4.8" width="2.4" height="6"/><rect x="55.2" y="6.6" width="6" height="2.4"/>
          <rect x="88.5" y="4.8" width="2.4" height="6"/><rect x="86.7" y="6.6" width="6" height="2.4"/>
          <rect x="57" y="22.2" width="2.4" height="6"/><rect x="55.2" y="24" width="6" height="2.4"/>
          <rect x="88.5" y="22.2" width="2.4" height="6"/><rect x="86.7" y="24" width="6" height="2.4"/>
        </g>
        <!-- EU Flag right with perfectly circular 12-star ring -->
        <rect x="120" y="2.5" width="52" height="28" fill="#1d4ed8" stroke="#1e3a8a" stroke-width="0.8"/>
        ${stars.join("")}
        <!-- Crowd silhouettes cleanly along lower margin -->
        <g fill="#1e293b">
          <circle cx="24" cy="33.5" r="2.9"/><rect x="19" y="35.5" width="10" height="2.5"/>
          <circle cx="37" cy="32.5" r="2.8"/><rect x="33" y="34.5" width="8" height="3.5"/>
          <circle cx="111" cy="33.5" r="2.9"/><rect x="106" y="35.5" width="10" height="2.5"/>
          <circle cx="186" cy="32.5" r="2.9"/><rect x="181" y="34.5" width="10" height="3.5"/>
          <circle cx="201" cy="33.5" r="2.7"/><rect x="197" y="35.5" width="8" height="2.5"/>
          <circle cx="215" cy="32.5" r="2.9"/><rect x="210" y="34.5" width="10" height="3.5"/>
        </g>
      `;
      break;
    }

    case "crete":
      // Crete limestone headland, dinghy with 6 orange-vested passengers, Coast Guard cutter, 100% ROUND lifebuoy completely clear of W. EUR pill!
      inner = `
        <rect width="${W}" height="${H}" fill="#c8e1f5"/>
        <polygon points="0,11 21,9 36,19 0,22" fill="#d6c5a3" stroke="#9e8c68" stroke-width="0.7"/>
        <rect x="0" y="19" width="${W}" height="19" fill="#1d6fa5"/>
        <path d="M0,24 Q18,22 36,24 T72,24 T108,24 T144,24 T180,24" fill="none" stroke="#93c5fd" stroke-width="0.8"/>
        <!-- Inflatable rubber dinghy with 6 clearly visible orange-vested passengers -->
        <g>
          <circle cx="44" cy="19" r="2.1" fill="#1e293b"/><rect x="41.4" y="21.1" width="5.2" height="5.2" rx="1" fill="#f97316"/>
          <circle cx="53" cy="18.5" r="2.1" fill="#1e293b"/><rect x="50.4" y="20.7" width="5.2" height="5.5" rx="1" fill="#f97316"/>
          <circle cx="62" cy="19" r="2.1" fill="#1e293b"/><rect x="59.4" y="21.1" width="5.2" height="5.2" rx="1" fill="#f97316"/>
          <!-- Waving passenger -->
          <line x1="74" y1="21" x2="78" y2="13.5" stroke="#1e293b" stroke-width="1.4" stroke-linecap="round"/>
          <circle cx="71" cy="18.5" r="2.1" fill="#1e293b"/><rect x="68.4" y="20.7" width="5.2" height="5.5" rx="1" fill="#f97316"/>
          <circle cx="80" cy="19" r="2.1" fill="#1e293b"/><rect x="77.4" y="21.1" width="5.2" height="5.2" rx="1" fill="#f97316"/>
          <circle cx="89" cy="19.5" r="2.0" fill="#1e293b"/><rect x="86.4" y="21.5" width="5.2" height="5.0" rx="1" fill="#f97316"/>
          <rect x="35" y="25" width="62" height="6.5" rx="3.2" fill="#334155" stroke="#0f172a" stroke-width="0.9"/>
        </g>
        <!-- Greek Coast Guard white/blue rescue cutter -->
        <polygon points="104,23 158,23 152,30.5 110,30.5" fill="#f8fafc" stroke="#1e3a8a" stroke-width="0.9"/>
        <rect x="120" y="15.5" width="22" height="7.5" fill="#ffffff" stroke="#1e3a8a" stroke-width="0.8"/>
        <rect x="124" y="17.5" width="6.5" height="3.2" fill="#1d4ed8"/>
        <line x1="112" y1="26" x2="151" y2="26" stroke="#1d4ed8" stroke-width="1.7"/>
        <!-- 100% MATHEMATICALLY ROUND red-and-white lifebuoy ring (cx=183, cy=25.5, r=10.5 — completely clear of W. EUR pill & 1.000x native!) -->
        <g>
          <circle cx="183" cy="25.5" r="10.5" fill="#ffffff" stroke="#b91c1c" stroke-width="1.15"/>
          <path d="M183,15 A10.5,10.5 0 0,1 193.5,25.5 L188.4,25.5 A5.4,5.4 0 0,0 183,20.1 Z" fill="#dc2626"/>
          <path d="M183,36 A10.5,10.5 0 0,1 172.5,25.5 L177.6,25.5 A5.4,5.4 0 0,0 183,30.9 Z" fill="#dc2626"/>
          <circle cx="183" cy="25.5" r="5.3" fill="#1d6fa5" stroke="#b91c1c" stroke-width="0.95"/>
        </g>
      `;
      break;

    case "libertadores":
      // Montevideo Centenario stadium floodlights, emerald pitch, silver Copa Libertadores trophy with round globe
      inner = `
        <rect width="${W}" height="${H}" fill="#13293d"/>
        <polygon points="40,4 76,32 10,32" fill="#fef08a" opacity="0.16"/>
        <polygon points="204,4 235,32 168,32" fill="#fef08a" opacity="0.16"/>
        <rect x="35" y="3.5" width="10" height="3.8" fill="#fef9c3"/>
        <rect x="199" y="3.5" width="10" height="3.8" fill="#fef9c3"/>
        <rect x="0" y="17.5" width="${W}" height="7.5" fill="#14532d"/>
        <rect x="28" y="19.5" width="54" height="3.8" fill="#ffffff" opacity="0.85"/>
        <rect x="160" y="19.5" width="52" height="3.8" fill="#ffffff" opacity="0.85"/>
        <rect x="0" y="25" width="${W}" height="13" fill="#15803d"/>
        <line x1="0" y1="31" x2="${W}" y2="31" stroke="#bbf7d0" stroke-width="0.9"/>
        <!-- Silver Copa Libertadores trophy (perfect circular globe!) -->
        <rect x="115" y="25" width="14" height="9.5" fill="#78350f" stroke="#451a03" stroke-width="0.7"/>
        <rect x="118" y="17.5" width="8" height="7.5" fill="#cbd5e1" stroke="#475569" stroke-width="0.6"/>
        <circle cx="122" cy="12" r="5.8" fill="#e2e8f0" stroke="#475569" stroke-width="0.8"/>
        <path d="M116.2,12 L127.8,12 M122,6.2 L122,17.8" stroke="#94a3b8" stroke-width="0.7"/>
        <g fill="#4ade80">
          <rect x="88" y="8" width="3" height="2"/><rect x="148" y="10" width="3" height="2"/>
          <rect x="100" y="15" width="2.5" height="2"/><rect x="140" y="16" width="2.5" height="2"/>
        </g>
        <g fill="#facc15">
          <rect x="94" y="11" width="2.5" height="2"/><rect x="155" y="7" width="2.5" height="2"/>
        </g>
      `;
      break;

    case "safuneral":
      // Eastern Cape sky/hills, unobstructed 6-color South African flag at half-mast
      inner = `
        <rect width="${W}" height="${H}" fill="#d6e7f5"/>
        <path d="M0,31 Q68,22 134,29 T245,26 L245,38 L0,38 Z" fill="#8ca886"/>
        <rect x="0" y="33.5" width="${W}" height="4.5" fill="#6f8d6a"/>
        <line x1="88" y1="2" x2="88" y2="38" stroke="#475569" stroke-width="2.2"/>
        <circle cx="88" cy="3" r="1.7" fill="#ca8a04"/>
        <!-- Unobstructed 6-color South African flag at HALF-MAST (x=90..144, y=12..34) -->
        <g>
          <rect x="90" y="12" width="54" height="11" fill="#dc2626"/>
          <rect x="90" y="23" width="54" height="11" fill="#1d4ed8"/>
          <polygon points="90,12 97.5,12 113,20.2 144,20.2 144,25.8 113,25.8 97.5,34 90,34" fill="#ffffff"/>
          <polygon points="90,13.6 95.8,13.6 111.8,21.4 144,21.4 144,24.6 111.8,24.6 95.8,32.4 90,32.4" fill="#15803d"/>
          <polygon points="90,16 103,23 90,30" fill="#facc15"/>
          <polygon points="90,18 99.5,23 90,28" fill="#111827"/>
          <rect x="90" y="12" width="54" height="22" fill="none" stroke="#64748b" stroke-width="0.6"/>
        </g>
        <circle cx="174" cy="29.5" r="5.2" fill="none" stroke="#166534" stroke-width="2.1"/>
        <circle cx="174" cy="24.5" r="1.3" fill="#facc15"/>
        <circle cx="169" cy="29.5" r="1.3" fill="#ffffff"/>
        <circle cx="179" cy="29.5" r="1.3" fill="#dc2626"/>
      `;
      break;

    case "macys":
      // Clear blue NYC sky, Art Deco skyline, confetti, 100% MATHEMATICALLY ROUND red "100" balloon!
      inner = `
        <rect width="${W}" height="${H}" fill="#bfe0f7"/>
        <g fill="#5b758f">
          <rect x="20" y="17" width="13" height="21"/>
          <rect x="36" y="12" width="14" height="26"/><polygon points="40,12 43,4 46,12"/>
          <rect x="53" y="21" width="12" height="17"/>
          <rect x="166" y="18" width="14" height="20"/>
          <rect x="183" y="13" width="13" height="25"/><rect x="187" y="8" width="5" height="5"/>
          <rect x="199" y="20" width="15" height="18"/>
        </g>
        <g>
          <rect x="74" y="8" width="4" height="2.2" fill="#f59e0b" transform="rotate(20 76 9)"/>
          <rect x="86" y="23" width="4" height="2.2" fill="#0d9488" transform="rotate(-18 88 24)"/>
          <rect x="150" y="10" width="4" height="2.2" fill="#dc2626" transform="rotate(-24 152 11)"/>
          <rect x="154" y="25" width="4" height="2.2" fill="#2563eb" transform="rotate(22 156 26)"/>
          <circle cx="80" cy="17" r="1.7" fill="#ec4899"/>
          <circle cx="147" cy="19" r="1.7" fill="#f59e0b"/>
        </g>
        <line x1="113" y1="29" x2="105" y2="38" stroke="#b45309" stroke-width="0.9"/>
        <line x1="131" y1="29" x2="139" y2="38" stroke="#b45309" stroke-width="0.9"/>
        <!-- 100% MATHEMATICALLY ROUND crimson "100" parade balloon (cx=122, cy=18, r=15.5 — 1.000x native!) -->
        <circle cx="122" cy="18" r="15.5" fill="#dc2626" stroke="#991b1b" stroke-width="1.0"/>
        <ellipse cx="115" cy="11" rx="4.2" ry="2.2" transform="rotate(-28 115 11)" fill="#fca5a5" opacity="0.55"/>
        <text x="122" y="22.5" text-anchor="middle" font-family="'Noto Sans Local', sans-serif" font-size="13.0" font-weight="700" fill="#ffffff" letter-spacing="-0.4">100</text>
      `;
      break;
  }

  const pillText = escapeXml(story.displayRegion ?? story.region);
  const pillWidth = Math.max(36, Math.round(pillText.length * 5.2 + 10));
  const pillX = W - pillWidth - 4;

  return `<svg class="grid-svg" data-story="${story.id}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">
    ${inner}
    <!-- Story number badge top-left -->
    <circle cx="10.5" cy="10.5" r="7.2" fill="#a81e22" stroke="#ffffff" stroke-width="1.1"/>
    <text x="10.5" y="13.3" text-anchor="middle" font-family="'Noto Sans Local', sans-serif" font-size="8.2" font-weight="700" fill="#ffffff">${story.id}</text>
    <!-- Region pill top-right -->
    <rect x="${pillX}" y="3.5" width="${pillWidth}" height="12.5" rx="2" fill="#132238" opacity="0.92"/>
    <text x="${pillX + pillWidth / 2}" y="12.3" text-anchor="middle" font-family="'Noto Sans Local', sans-serif" font-size="7.6" font-weight="700" fill="#ffffff" letter-spacing="0.3">${pillText}</text>
  </svg>`;
}

function renderGridCardHtml(story: SceneStory): string {
  const b = BADGE_STYLES[story.badge];
  const timeCls = story.timeIsUtc ? "card-time-utc" : "card-time-sat";
  return `<article class="grid-card" data-id="${story.id}">
    <div class="card-art">${renderGridArtSvg(story)}</div>
    <div class="card-body">
      <h3 class="card-hl"><span>${escapeXml(story.headlineLines[0])}</span><span>${escapeXml(story.headlineLines[1])}</span></h3>
      <p class="card-dek">${escapeXml(story.body)}</p>
      <p class="card-stat"><strong class="stat-lead">${escapeXml(story.statLead)}</strong> ${escapeXml(story.statDetail)}</p>
      <div class="card-meta">
        <span class="card-src"><strong class="${timeCls}">${escapeXml(story.timeStamp)}</strong> · ${escapeXml(story.sources)}</span>
        <span class="tier-pill" style="background:${b.bg};color:${b.fg}">${story.badge}</span>
      </div>
    </div>
  </article>`;
}

function renderDigestRowHtml(d: DigestStory): string {
  const utcPart = d.utcStamp
    ? `<span class="d-utc" data-utc-id="${d.id}">${escapeXml(d.utcStamp)}</span>`
    : "";
  return `<div class="d-row" data-digest-id="${d.id}">
    <span class="d-num">${d.id}</span>
    <span class="d-main"><strong class="d-lead">${escapeXml(d.lead)}</strong> <span class="d-text">${escapeXml(d.body)}</span> <strong class="d-src" data-src-id="${d.id}">${escapeXml(d.sources)}</strong></span>
    ${utcPart}
  </div>`;
}

export function buildHtml(repoDir: string, audit: EditionAudit): string {
  const fontsDir = path.join(repoDir, "fonts");
  const fontUrls = {
    serifReg: pathToFileURL(path.join(fontsDir, "NotoSerif-Regular.ttf")).href,
    serifBold: pathToFileURL(path.join(fontsDir, "NotoSerif-Bold.ttf")).href,
    sansReg: pathToFileURL(path.join(fontsDir, "NotoSans-Regular.ttf")).href,
    sansBold: pathToFileURL(path.join(fontsDir, "NotoSans-Bold.ttf")).href,
  };

  const hero = SCENE_STORIES[0];
  const heroBadge = BADGE_STYLES[hero.badge];
  const gridCardsHtml = SCENE_STORIES.slice(1).map(renderGridCardHtml).join("\n");

  // 2-Column 27-Story Digest: Left = #14..#27 (14 items), Right = #28..#40 (13 items) + 1 summary row
  const leftDigestHtml = DIGEST_STORIES.slice(0, 14).map(renderDigestRowHtml).join("\n");
  const rightDigestHtml = DIGEST_STORIES.slice(14).map(renderDigestRowHtml).join("\n");

  const utcHtml = UTC_TIMELINE.map(
    (u) => `<span class="utc-item"><strong class="utc-t">${escapeXml(u.time)}</strong> ${escapeXml(u.label)}</span>`
  ).join(`<span class="utc-dot">·</span>`);

  // 22-seat mini blocks (11 KMT blue, 1 Indep slate, 10 DPP green)
  const seatBlocks = [
    ...Array.from({ length: 11 }, () => `<span class="sb kmt"></span>`),
    `<span class="sb ind"></span>`,
    ...Array.from({ length: 10 }, () => `<span class="sb dpp"></span>`),
  ].join("");

  // Footer 4-tier scene badge legend (computed programmatically from audit.badges)
  const tierOrder: readonly BadgeTier[] = ["OFFICIAL", "CONFIRMED", "REPORTED", "CLAIM"];
  const footerLegendHtml = tierOrder
    .map((tier) => {
      const st = BADGE_STYLES[tier];
      return `<span class="leg-item"><span class="tier-pill leg-pill" style="background:${st.bg};color:${st.fg}">${tier}</span> <strong>${audit.badges[tier]}</strong>: ${st.legend}</span>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>THE SATURDAY WORLD — Saturday 28 November 2026</title>
<style>
  @font-face {
    font-family: 'Noto Serif Local';
    src: url('${fontUrls.serifReg}') format('truetype');
    font-weight: 400;
    font-style: normal;
  }
  @font-face {
    font-family: 'Noto Serif Local';
    src: url('${fontUrls.serifBold}') format('truetype');
    font-weight: 700;
    font-style: normal;
  }
  @font-face {
    font-family: 'Noto Sans Local';
    src: url('${fontUrls.sansReg}') format('truetype');
    font-weight: 400;
    font-style: normal;
  }
  @font-face {
    font-family: 'Noto Sans Local';
    src: url('${fontUrls.sansBold}') format('truetype');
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
    background: #f6f0e4;
    color: #111827;
    font-family: 'Noto Sans Local', sans-serif;
    -webkit-font-smoothing: antialiased;
  }

  .page {
    width: 1024px;
    height: 1024px;
    padding: 4px 10px 3px 10px;
    display: flex;
    flex-direction: column;
    background: #f6f0e4;
  }

  /* Band 1: Nameplate */
  .nameplate {
    height: 21px;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    border-bottom: 2px solid #111827;
    padding-bottom: 1.5px;
  }
  .brand {
    font-family: 'Noto Serif Local', serif;
    font-size: 21.5px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.3px;
    color: #111827;
  }
  .edition-meta {
    font-size: 10.6px;
    font-weight: 700;
    letter-spacing: 0.4px;
    color: #1f2937;
  }

  /* Band 2: Giant Centered Date */
  .date-band {
    height: 31px;
    margin-top: 1.5px;
    border-top: 1px solid #111827;
    border-bottom: 1px solid #111827;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
  }
  .date-rules {
    flex: 1;
    height: 5px;
    border-top: 1.5px solid #111827;
    border-bottom: 1px solid #475569;
  }
  .date-title {
    font-family: 'Noto Serif Local', serif;
    font-size: 32.0px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.3px;
    color: #111827;
    white-space: nowrap;
  }

  /* Band 3: Deck + UTC Strip */
  .deck-band {
    height: 15px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: 'Noto Serif Local', serif;
    font-size: 12.6px;
    font-weight: 700;
    color: #a81e22;
    white-space: nowrap;
  }
  .utc-band {
    height: 19px;
    background: #ece3d2;
    border: 1px solid #cfc3ad;
    display: flex;
    align-items: center;
    padding: 0 6px 0 0;
    gap: 7px;
  }
  .utc-pill {
    height: 100%;
    padding: 0 7px;
    background: #a81e22;
    color: #ffffff;
    font-size: 9.8px;
    font-weight: 700;
    letter-spacing: 0.35px;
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
    color: #111827;
    white-space: nowrap;
  }
  .utc-t {
    color: #a81e22;
    font-weight: 700;
  }
  .utc-dot {
    color: #64748b;
    font-weight: 700;
  }

  /* Band 4: Hero #1 + World Map */
  .hero-band {
    margin-top: 3px;
    height: 164px;
    display: flex;
    gap: 8px;
  }
  .hero-card {
    width: 672px;
    height: 164px;
    background: #fffdf8;
    border: 1px solid #c9bda6;
    display: flex;
    overflow: hidden;
  }
  .hero-art-box {
    width: 270px;
    height: 162px;
    flex-shrink: 0;
    border-right: 1px solid #d5cab6;
    overflow: hidden;
  }
  .hero-svg {
    display: block;
    width: 270px;
    height: 162px;
  }
  .hero-text {
    width: 400px;
    height: 162px;
    padding: 2px 8px 2px 8px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    overflow: hidden;
  }
  .hero-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .hero-kicker {
    font-size: 9.8px;
    font-weight: 700;
    color: #334155;
    white-space: nowrap;
  }
  .hero-kicker .hk-reg {
    color: #a81e22;
  }
  .hero-hl {
    font-family: 'Noto Serif Local', serif;
    font-size: 36.8px;
    font-weight: 700;
    line-height: 0.945;
    letter-spacing: 0.05px;
    color: #111827;
  }
  .hero-hl-row {
    display: block;
    white-space: nowrap;
  }
  .hero-hl-line {
    display: inline-block;
  }
  .seat-meta {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    font-size: 10.4px;
    font-weight: 700;
    line-height: 1.08;
  }
  .seat-title {
    color: #1e293b;
    font-size: 9.2px;
    letter-spacing: 0.2px;
  }
  .seat-counts {
    font-size: 10.6px;
  }
  .c-kmt { color: #1d4ed8; }
  .c-ind { color: #475569; }
  .c-dpp { color: #15803d; }

  .seat-bar {
    height: 5px;
    display: grid;
    grid-template-columns: repeat(22, 1fr);
    gap: 1.5px;
    margin: 0.5px 0 1px 0;
  }
  .sb { height: 100%; border-radius: 0.5px; }
  .sb.kmt { background: #1d4ed8; }
  .sb.ind { background: #64748b; }
  .sb.dpp { background: #15803d; }

  .vote-bar {
    height: 19px;
    display: flex;
    border-radius: 1.5px;
    overflow: hidden;
    font-size: 12.0px;
    font-weight: 700;
    color: #ffffff;
  }
  .vb-left {
    width: 54%;
    background: #1b3d7a;
    display: flex;
    align-items: center;
    padding-left: 7px;
    white-space: nowrap;
  }
  .vb-right {
    width: 46%;
    background: #157347;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    padding-right: 7px;
    white-space: nowrap;
  }

  .hero-body {
    font-size: 10.4px;
    line-height: 1.12;
    color: #1f2937;
    white-space: nowrap;
  }
  .hero-bottom {
    border-top: 1px solid #e5dcc9;
    padding-top: 1.5px;
    display: flex;
    flex-direction: column;
    gap: 0.5px;
  }
  .hero-stat {
    font-size: 10.4px;
    line-height: 1.12;
    color: #1f2937;
    white-space: nowrap;
  }
  .hero-stat strong {
    color: #a81e22;
    font-weight: 700;
  }
  .hero-src {
    font-size: 9.3px;
    font-weight: 700;
    line-height: 1.08;
    color: #334155;
    white-space: nowrap;
  }

  /* Map Box */
  .map-panel {
    width: 324px;
    height: 164px;
    background: #fffdf8;
    border: 1px solid #c9bda6;
    padding: 3.5px 5px 2.5px 5px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .map-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    line-height: 1;
  }
  .map-title {
    font-size: 9.8px;
    font-weight: 700;
    color: #a81e22;
    letter-spacing: 0.3px;
  }
  .map-sub {
    font-size: 8.8px;
    font-weight: 700;
    color: #334155;
  }
  .map-svg {
    display: block;
    width: 312px;
    height: 102px;
  }
  .map-key {
    font-size: 9.2px;
    line-height: 1.2;
    color: #1f2937;
  }
  .map-key b {
    color: #a81e22;
    font-weight: 700;
  }

  /* Section Rule Headers */
  .sec-bar {
    height: 11px;
    margin-top: 2px;
    display: flex;
    align-items: center;
    gap: 7px;
  }
  .sec-title {
    font-size: 9.6px;
    font-weight: 700;
    letter-spacing: 0.45px;
    color: #a81e22;
    white-space: nowrap;
  }
  .sec-rule {
    flex: 1;
    height: 1px;
    background: #c9bda6;
  }
  .sec-note {
    font-size: 8.6px;
    font-weight: 700;
    color: #475569;
    white-space: nowrap;
  }

  /* Band 5: 4x3 Picture-Story Grid (12 Uniform Cards) */
  .grid-band {
    margin-top: 2px;
    height: 461px;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    grid-template-rows: repeat(3, 151px);
    column-gap: 6px;
    row-gap: 4px;
  }
  .grid-card {
    width: 246.5px;
    height: 151px;
    background: #fffdf8;
    border: 1px solid #cfc4ae;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .card-art {
    width: 244.5px;
    height: 38px;
    flex-shrink: 0;
    border-bottom: 1px solid #ddd3c0;
    overflow: hidden;
  }
  .grid-svg {
    display: block;
    width: 245px;
    height: 38px;
  }
  .card-body {
    flex: 1;
    padding: 2px 6.5px 2px 6.5px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .card-hl {
    font-family: 'Noto Serif Local', serif;
    font-size: 18.4px;
    font-weight: 700;
    line-height: 1.00;
    letter-spacing: -0.1px;
    color: #111827;
  }
  .card-hl span {
    display: block;
    white-space: nowrap;
  }
  .card-dek {
    margin-top: 2px;
    font-size: 10.8px;
    line-height: 1.11;
    color: #1f2937;
  }
  .card-stat {
    margin-top: 1.5px;
    font-size: 10.7px;
    line-height: 1.11;
    color: #1f2937;
  }
  .stat-lead {
    color: #a81e22;
    font-weight: 700;
  }
  .card-meta {
    margin-top: auto;
    border-top: 1px solid #e6decb;
    padding-top: 1.5px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 3px;
  }
  .card-src {
    font-size: 9.2px;
    font-weight: 700;
    color: #334155;
    white-space: nowrap;
  }
  .card-time-utc {
    color: #a81e22;
    font-weight: 700;
  }
  .card-time-sat {
    color: #1e293b;
    font-weight: 700;
  }
  .tier-pill {
    font-size: 7.7px;
    font-weight: 700;
    letter-spacing: 0.3px;
    padding: 1px 4.5px;
    border-radius: 2px;
    line-height: 1.12;
    white-space: nowrap;
  }

  /* Band 6: Spacious 2-Column 27-Story Digest (#14-#40) */
  .digest-band {
    margin-top: 2px;
    height: 209px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    column-gap: 14px;
    position: relative;
  }
  .digest-col {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    overflow: hidden;
  }
  .digest-col.right-col {
    border-left: 1px solid #d1c5ae;
    padding-left: 8px;
  }
  .d-row {
    height: 14.9px;
    display: flex;
    align-items: center;
    gap: 3.5px;
    border-bottom: 1px solid #e7dfd0;
    white-space: nowrap;
    overflow-x: hidden;
    overflow-y: visible;
  }
  .d-row:last-child {
    border-bottom: none;
  }
  .d-num {
    width: 16.5px;
    flex-shrink: 0;
    font-size: 11.4px;
    font-weight: 700;
    line-height: 1.2;
    color: #a81e22;
    text-align: right;
  }
  .d-main {
    font-size: 11.4px;
    line-height: 1.24;
    color: #1f2937;
    white-space: nowrap;
  }
  .d-lead {
    font-size: 11.6px;
    font-weight: 700;
    color: #111827;
  }
  .d-text {
    font-size: 11.4px;
    color: #1f2937;
  }
  .d-src {
    font-size: 10.2px;
    font-weight: 700;
    color: #334155;
    margin-left: 2px;
  }
  .d-utc {
    margin-left: auto;
    padding-left: 4px;
    font-size: 10.4px;
    font-weight: 700;
    color: #a81e22;
    flex-shrink: 0;
  }
  .d-note-row {
    height: 14.9px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: #eee6d6;
    border-top: 1px solid #d4c9b4;
    padding: 0 6px;
    font-family: 'Noto Serif Local', serif;
    font-size: 9.8px;
    font-weight: 400;
    color: #334155;
    white-space: nowrap;
  }

  /* Band 7: DATE CHECK + Colophon/Legend Footer */
  .date-check {
    margin-top: 3px;
    border-top: 1.5px solid #111827;
    padding-top: 2px;
    font-size: 11.4px;
    line-height: 1.14;
    color: #1f2937;
  }
  .dc-tag {
    display: inline-block;
    background: #a81e22;
    color: #ffffff;
    font-size: 9.4px;
    font-weight: 700;
    padding: 0.5px 5px;
    border-radius: 1.5px;
    margin-right: 4px;
    letter-spacing: 0.3px;
    vertical-align: 0.5px;
  }
  .date-check strong {
    color: #111827;
    font-weight: 700;
  }

  .footer-bar {
    margin-top: auto;
    height: 16.5px;
    border-top: 1px solid #cfc3ad;
    padding-top: 1.5px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 10.1px;
    color: #1f2937;
    white-space: nowrap;
  }
  .footer-left strong {
    color: #111827;
    font-weight: 700;
  }
  .footer-legend {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 9.8px;
  }
  .leg-item {
    display: inline-flex;
    align-items: center;
    gap: 2.5px;
  }
  .leg-pill {
    font-size: 7.6px;
    padding: 1px 4px;
  }
</style>
</head>
<body>
<div class="page">
  <header class="nameplate">
    <div class="brand">THE SATURDAY WORLD</div>
    <div class="edition-meta">${audit.totalStories} STORIES · ${audit.regionCount} REGIONS · ${audit.sceneCount} SCENES</div>
  </header>

  <section class="date-band">
    <div class="date-rules"></div>
    <h1 class="date-title">SATURDAY 28 NOVEMBER 2026</h1>
    <div class="date-rules"></div>
  </section>

  <section class="deck-band">
    KMT retains Taipei as nuclear revival passes · Afghan school blast kills 10 · Liberals end Labor rule in Victoria
  </section>

  <section class="utc-band">
    <div class="utc-pill">SATURDAY UTC</div>
    <div class="utc-items">${utcHtml}</div>
  </section>

  <section class="hero-band">
    <article class="hero-card" data-id="1">
      <div class="hero-art-box">${renderHeroArtSvg()}</div>
      <div class="hero-text">
        <div class="hero-top">
          <div class="hero-kicker"><span class="hk-reg">${hero.region} · ${hero.beat.toUpperCase()}</span> · ${escapeXml(hero.timeStamp)}</div>
          <span class="tier-pill" style="background:${heroBadge.bg};color:${heroBadge.fg}">${hero.badge}</span>
        </div>
        <h2 class="hero-hl"><span class="hero-hl-row"><span class="hero-hl-line">${escapeXml(hero.headlineLines[0])}</span></span><span class="hero-hl-row"><span class="hero-hl-line">${escapeXml(hero.headlineLines[1])}</span></span></h2>
        <div>
          <div class="seat-meta">
            <span class="seat-title">22 RACES · UNOFFICIAL COUNT</span>
            <span class="seat-counts"><span class="c-kmt">KMT 11</span> · <span class="c-ind">Indep. 1</span> · <span class="c-dpp">DPP 10</span></span>
          </div>
          <div class="seat-bar">${seatBlocks}</div>
          <div class="vote-bar">
            <div class="vb-left">Chiang (KMT) 53.7%</div>
            <div class="vb-right">Shen (DPP) 45.7%</div>
          </div>
        </div>
        <p class="hero-body">${escapeXml(hero.body)}</p>
        <div class="hero-bottom">
          <p class="hero-stat"><strong>${escapeXml(hero.statLead)}</strong> ${escapeXml(hero.statDetail)}</p>
          <span class="hero-src">— ${escapeXml(hero.sources)}</span>
        </div>
      </div>
    </article>

    <aside class="map-panel">
      <div class="map-head">
        <span class="map-title">WHERE IT HAPPENED</span>
        <span class="map-sub">${audit.sceneCount} SCENES · COORD PINS</span>
      </div>
      ${renderWorldMapSvg()}
      <div class="map-key">
        <div><b>1</b> Taipei · <b>2</b> Kunar · <b>3</b> Melbourne · <b>4</b> Moe Bye · <b>5</b> Moscow</div>
        <div><b>6</b> Riyadh · <b>7</b> Falklands · <b>8</b> L.A. · <b>9</b> Tbilisi · <b>10</b> Crete</div>
        <div><b>11</b> Montevideo · <b>12</b> E. Cape · <b>13</b> New York</div>
      </div>
    </aside>
  </section>

  <div class="sec-bar">
    <span class="sec-title">WORLD PICTURE DESK</span>
    <span class="sec-rule"></span>
  </div>

  <section class="grid-band">
    ${gridCardsHtml}
  </section>

  <div class="sec-bar">
    <span class="sec-title">ALSO ON SATURDAY — ${audit.digestCount} MORE STORIES</span>
    <span class="sec-rule"></span>
    <span class="sec-note">FULL OUTLETS CITED · VERIFIED UTC TIMES MARKED</span>
  </div>

  <section class="digest-band">
    <div class="digest-col left-col">${leftDigestHtml}</div>
    <div class="digest-col right-col">
      ${rightDigestHtml}
      <div class="d-note-row">
        <span>All ${audit.totalStories} stories dated Sat 28 Nov 2026 UTC · ${audit.regionCount} regions · ${audit.beatCount} beats</span>
        <span>Outlets cited per item</span>
      </div>
    </div>
  </section>

  <section class="date-check">
    <span class="dc-tag">DATE CHECK</span><strong>14 non-Sat excluded</strong> — Pre-28: Pacific Archer strike <strong>(Thu 26)</strong> · Germany budget <strong>(Fri 27)</strong> · Peru Mi-17 crash <strong>(Fri 27)</strong> · Kenya cult verdict <strong>(Fri 27)</strong> · Uganda Ebola trial <strong>(Fri 27)</strong> · Kuwait strike <strong>(Thu 26)</strong> · Gaza strikes <strong>(Thu 26)</strong> · EU budget collapse <strong>(Thu 26)</strong> · Kyiv truce bid <strong>(Fri 27)</strong> · OPEC+ audit row <strong>(25–27 Nov)</strong> · Aaronson blog <strong>(24–25 Nov)</strong> · Later: SpaceX USSF-380 <strong>(02:26 UTC Mon 30)</strong> · Spain election <strong>(Sun 29)</strong> · Davis Cup final <strong>(Sun 29)</strong>. <strong>Cutoff: end Sat 28 Nov UTC.</strong>
  </section>

  <footer class="footer-bar">
    <div class="footer-left"><strong>${audit.totalStories} stories · ${audit.regionCount} regions · ${audit.beatCount} beats · ${audit.sceneCount} scenes</strong> · All art drawn for this edition</div>
    <div class="footer-legend">${footerLegendHtml}</div>
  </footer>
</div>
</body>
</html>`;
}

// ============================================================================
// Pure Node stdlib PNG decoder + deterministic RGB8 encoder (Color Type 2)
// ============================================================================

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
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

function decodePngToRgb(png: Buffer): { width: number; height: number; rgb: Uint8Array } {
  if (!png.subarray(0, 8).equals(PNG_SIG)) throw new Error("Captured buffer is not a PNG");
  let off = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatParts: Buffer[] = [];

  while (off < png.length) {
    const len = png.readUInt32BE(off);
    const type = png.subarray(off + 4, off + 8).toString("ascii");
    const data = png.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === "IDAT") {
      idatParts.push(data);
    } else if (type === "IEND") {
      break;
    }
    off += 12 + len;
  }

  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported captured PNG format: bitDepth=${bitDepth} colorType=${colorType}`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatParts));
  if (raw.length !== height * (1 + stride)) {
    throw new Error(`Inflated size mismatch: got ${raw.length}, expected ${height * (1 + stride)}`);
  }

  const recon = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const ftype = raw[y * (1 + stride)];
    const srcRow = y * (1 + stride) + 1;
    const dstRow = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[srcRow + x];
      const a = x >= bpp ? recon[dstRow + x - bpp] : 0;
      const b = y > 0 ? recon[dstRow - stride + x] : 0;
      const c = x >= bpp && y > 0 ? recon[dstRow - stride + x - bpp] : 0;
      let out = val;
      if (ftype === 1) out = (val + a) & 0xff;
      else if (ftype === 2) out = (val + b) & 0xff;
      else if (ftype === 3) out = (val + ((a + b) >>> 1)) & 0xff;
      else if (ftype === 4) out = (val + paethPredictor(a, b, c)) & 0xff;
      recon[dstRow + x] = out;
    }
  }

  if (bpp === 3) return { width, height, rgb: recon };
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; i < recon.length; i += 4, j += 3) {
    rgb[j] = recon[i];
    rgb[j + 1] = recon[i + 1];
    rgb[j + 2] = recon[i + 2];
  }
  return { width, height, rgb };
}

function quantizeRgb(rgb: Uint8Array, step: number): Uint8Array {
  if (step <= 1) return rgb;
  const out = new Uint8Array(rgb.length);
  const half = step >> 1;
  for (let i = 0; i < rgb.length; i++) {
    const v = Math.floor((rgb[i] + half) / step) * step;
    out[i] = v > 255 ? 255 : v;
  }
  return out;
}

function filterScanlines(width: number, height: number, rgb: Uint8Array, mode: number | "adaptive"): Buffer {
  const stride = width * 3;
  const out = Buffer.allocUnsafe(height * (1 + stride));
  const scratch = new Uint8Array(stride);

  for (let y = 0; y < height; y++) {
    const rowOff = y * stride;
    const outOff = y * (1 + stride);

    if (mode !== "adaptive") {
      out[outOff] = mode;
      for (let x = 0; x < stride; x++) {
        const cur = rgb[rowOff + x];
        const a = x >= 3 ? rgb[rowOff + x - 3] : 0;
        const b = y > 0 ? rgb[rowOff - stride + x] : 0;
        const c = x >= 3 && y > 0 ? rgb[rowOff - stride + x - 3] : 0;
        let f = cur;
        if (mode === 1) f = (cur - a) & 0xff;
        else if (mode === 2) f = (cur - b) & 0xff;
        else if (mode === 3) f = (cur - ((a + b) >>> 1)) & 0xff;
        else if (mode === 4) f = (cur - paethPredictor(a, b, c)) & 0xff;
        out[outOff + 1 + x] = f;
      }
      continue;
    }

    let bestType = 0;
    let bestScore = Infinity;
    for (let ft = 0; ft <= 4; ft++) {
      let score = 0;
      for (let x = 0; x < stride; x++) {
        const cur = rgb[rowOff + x];
        const a = x >= 3 ? rgb[rowOff + x - 3] : 0;
        const b = y > 0 ? rgb[rowOff - stride + x] : 0;
        const c = x >= 3 && y > 0 ? rgb[rowOff - stride + x - 3] : 0;
        let f = cur;
        if (ft === 1) f = (cur - a) & 0xff;
        else if (ft === 2) f = (cur - b) & 0xff;
        else if (ft === 3) f = (cur - ((a + b) >>> 1)) & 0xff;
        else if (ft === 4) f = (cur - paethPredictor(a, b, c)) & 0xff;
        const signed = f < 128 ? f : 256 - f;
        score += signed;
        if (score >= bestScore) break;
      }
      if (score < bestScore) {
        bestScore = score;
        bestType = ft;
      }
    }

    out[outOff] = bestType;
    for (let x = 0; x < stride; x++) {
      const cur = rgb[rowOff + x];
      const a = x >= 3 ? rgb[rowOff + x - 3] : 0;
      const b = y > 0 ? rgb[rowOff - stride + x] : 0;
      const c = x >= 3 && y > 0 ? rgb[rowOff - stride + x - 3] : 0;
      let f = cur;
      if (bestType === 1) f = (cur - a) & 0xff;
      else if (bestType === 2) f = (cur - b) & 0xff;
      else if (bestType === 3) f = (cur - ((a + b) >>> 1)) & 0xff;
      else if (bestType === 4) f = (cur - paethPredictor(a, b, c)) & 0xff;
      scratch[x] = f;
    }
    out.set(scratch, outOff + 1);
  }

  return out;
}

function makePngChunk(tag: string, data: Buffer): Buffer {
  const tagBuf = Buffer.from(tag, "ascii");
  const lenBuf = Buffer.allocUnsafe(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcPayload = Buffer.concat([tagBuf, data]);
  const crcBuf = Buffer.allocUnsafe(4);
  crcBuf.writeUInt32BE(crc32(crcPayload), 0);
  return Buffer.concat([lenBuf, tagBuf, data, crcBuf]);
}

function encodeBestRgbPng(width: number, height: number, rgb: Uint8Array): Buffer {
  const modes: ReadonlyArray<number | "adaptive"> = ["adaptive", 1, 2, 3, 4, 0];
  let bestIdat: Buffer | null = null;
  for (const m of modes) {
    const filtered = filterScanlines(width, height, rgb, m);
    const compressed = zlib.deflateSync(filtered, { level: 9, memLevel: 9 });
    if (bestIdat === null || compressed.length < bestIdat.length) {
      bestIdat = compressed;
    }
  }
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 2; // Truecolor RGB
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // adaptive filter method
  ihdr[12] = 0; // non-interlaced

  return Buffer.concat([
    PNG_SIG,
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", bestIdat!),
    makePngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ============================================================================
// Headless Chromium CDP Client (Pure Node stdlib + global WebSocket)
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
  throw new Error("No headless Chromium binary found");
}

function httpGetJson(url: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (d: Buffer) => chunks.push(d));
        res.on("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on("error", reject);
  });
}

class CdpSession {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data)) as {
        id?: number;
        result?: unknown;
        error?: { message?: string };
      };
      if (typeof msg.id === "number") {
        const slot = this.pending.get(msg.id);
        if (slot) {
          this.pending.delete(msg.id);
          if (msg.error) slot.reject(new Error(msg.error.message || "CDP error"));
          else slot.resolve(msg.result);
        }
      }
    });
  }

  send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close(): void {
    this.ws.close();
  }
}

interface DomAuditReport {
  fonts: string[];
  heroHlMaxPx: number;
  heroColInnerPx: number;
  heroColOuterPx: number;
  heroHlInnerPct: number;
  heroHlOuterPct: number;
  heroBodyPx: number;
  gridBodyPx: number;
  gridStatPx: number;
  digestBodyPx: number;
  dateCheckPx: number;
  dateCheckLines: number;
  gridHeadlinePcts: string[];
  aspectRatios: string[];
  maxAspectErr: number;
  digest37GapPx: number;
  footerBottomPx: number;
  pageOverflowPx: number;
  clipped: string[];
  bannedCount: number;
}

async function renderViaCdp(htmlPath: string): Promise<{ png: Buffer; dom: DomAuditReport }> {
  const chrome = findChromeBinary();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ni28-cdp-"));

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
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      "--window-size=1024,1024",
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  try {
    const port = await new Promise<number>((resolve, reject) => {
      let stderr = "";
      const timer = setTimeout(() => reject(new Error(`Chromium startup timeout: ${stderr}`)), 15_000);
      proc.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
        const m = stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
        if (m) {
          clearTimeout(timer);
          resolve(Number(m[1]));
        }
      });
      proc.on("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Chromium exited early (${code}): ${stderr}`));
      });
    });

    const targets = (await httpGetJson(`http://127.0.0.1:${port}/json`)) as Array<{
      type: string;
      webSocketDebuggerUrl?: string;
    }>;
    const pageTarget = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error("No CDP page target found");
    }

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener("open", () => resolve(), { once: true });
      ws.addEventListener("error", () => reject(new Error("WebSocket connect failed")), { once: true });
    });

    const cdp = new CdpSession(ws);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1024,
      height: 1024,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const fileUrl = pathToFileURL(htmlPath).href;
    await cdp.send("Page.navigate", { url: fileUrl });

    // Wait for full load + all @font-face faces ready
    const readyEval = await cdp.send<{ result: { value: DomAuditReport } }>("Runtime.evaluate", {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        if (document.readyState !== 'complete') {
          await new Promise((r) => window.addEventListener('load', r, { once: true }));
        }
        await document.fonts.ready;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

        const fonts = [...document.fonts].map((f) => f.family.replace(/['"]/g, '') + ':' + f.weight + ':' + f.status);

        // Hero headline measurement
        const heroText = document.querySelector('.hero-text');
        const heroColOuterPx = heroText.getBoundingClientRect().width;
        const heroStyle = getComputedStyle(heroText);
        const heroColInnerPx = heroColOuterPx - parseFloat(heroStyle.paddingLeft) - parseFloat(heroStyle.paddingRight);
        const heroLines = [...document.querySelectorAll('.hero-hl-line')].map((el) => el.getBoundingClientRect().width);
        const heroHlMaxPx = Math.max(...heroLines);

        const heroBodyPx = parseFloat(getComputedStyle(document.querySelector('.hero-body')).fontSize);
        const gridBodyPx = parseFloat(getComputedStyle(document.querySelector('.card-dek')).fontSize);
        const gridStatPx = parseFloat(getComputedStyle(document.querySelector('.card-stat')).fontSize);
        const digestBodyPx = parseFloat(getComputedStyle(document.querySelector('.d-text')).fontSize);
        const dcEl = document.querySelector('.date-check');
        const dcStyle = getComputedStyle(dcEl);
        const dateCheckPx = parseFloat(dcStyle.fontSize);
        const dateCheckLines = Math.round((dcEl.getBoundingClientRect().height - parseFloat(dcStyle.paddingTop)) / parseFloat(dcStyle.lineHeight));

        // Grid headline fills
        const gridHeadlinePcts = [...document.querySelectorAll('.grid-card')].map((card) => {
          const id = card.getAttribute('data-id');
          const body = card.querySelector('.card-body');
          const st = getComputedStyle(body);
          const innerW = body.getBoundingClientRect().width - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
          const spans = [...card.querySelectorAll('.card-hl span')];
          // Measure actual inline text width via Range
          let maxW = 0;
          for (const sp of spans) {
            const range = document.createRange();
            range.selectNodeContents(sp);
            const w = range.getBoundingClientRect().width;
            if (w > maxW) maxW = w;
          }
          return '#' + id + ':' + ((maxW / innerW) * 100).toFixed(1) + '%';
        });

        // SVG native aspect ratio check (confirm 1.00x, zero squash)
        let maxAspectErr = 0;
        const aspectRatios = [...document.querySelectorAll('svg.grid-svg')].map((svg) => {
          const r = svg.getBoundingClientRect();
          const vb = svg.viewBox.baseVal;
          const domAr = r.width / r.height;
          const vbAr = vb.width / vb.height;
          const ratio = domAr / vbAr;
          const err = Math.abs(ratio - 1.0);
          if (err > maxAspectErr) maxAspectErr = err;
          return '#' + svg.getAttribute('data-story') + ':' + ratio.toFixed(3);
        });

        // Digest #37 source -> 16:40 UTC clearance
        const src37 = document.querySelector('[data-src-id="37"]').getBoundingClientRect();
        const utc37 = document.querySelector('[data-utc-id="37"]').getBoundingClientRect();
        const digest37GapPx = Number((utc37.left - src37.right).toFixed(1));

        // Clipping / overflow audit
        const clipped = [];
        for (const card of document.querySelectorAll('.grid-card')) {
          const cb = card.querySelector('.card-body');
          if (cb.scrollHeight > cb.clientHeight + 1 || cb.scrollWidth > cb.clientWidth + 1) {
            clipped.push('card#' + card.getAttribute('data-id') + '(' + cb.scrollHeight + '>' + cb.clientHeight + ')');
          }
        }
        for (const row of document.querySelectorAll('.d-row')) {
          if (row.scrollWidth > row.clientWidth + 1) {
            clipped.push('digest#' + row.getAttribute('data-digest-id') + '(' + row.scrollWidth + '>' + row.clientWidth + ')');
          }
        }
        if (heroText.scrollHeight > heroText.clientHeight + 1 || heroText.scrollWidth > heroText.clientWidth + 1) {
          clipped.push('hero(' + heroText.scrollHeight + '>' + heroText.clientHeight + ',' + heroText.scrollWidth + '>' + heroText.clientWidth + ')');
        }

        const page = document.querySelector('.page');
        const footer = document.querySelector('.footer-bar').getBoundingClientRect();
        const pageOverflowPx = Math.max(0, Math.round(page.scrollHeight - 1024), Math.round(page.scrollWidth - 1024));
        const bannedRe = new RegExp("jud" + "ge", "gi");
        const bannedMatches = (document.body.innerText.match(bannedRe) || []).length;

        return {
          fonts,
          heroHlMaxPx: Number(heroHlMaxPx.toFixed(1)),
          heroColInnerPx: Number(heroColInnerPx.toFixed(1)),
          heroColOuterPx: Number(heroColOuterPx.toFixed(1)),
          heroHlInnerPct: Number(((heroHlMaxPx / heroColInnerPx) * 100).toFixed(1)),
          heroHlOuterPct: Number(((heroHlMaxPx / heroColOuterPx) * 100).toFixed(1)),
          heroBodyPx,
          gridBodyPx,
          gridStatPx,
          digestBodyPx,
          dateCheckPx,
          dateCheckLines,
          gridHeadlinePcts,
          aspectRatios,
          maxAspectErr: Number(maxAspectErr.toFixed(4)),
          digest37GapPx,
          footerBottomPx: Number(footer.bottom.toFixed(1)),
          pageOverflowPx,
          clipped,
          bannedCount: bannedMatches,
        };
      })()`,
    });

    const shot = await cdp.send<{ data: string }>("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
    });
    cdp.close();

    return {
      png: Buffer.from(shot.data, "base64"),
      dom: readyEval.result.value,
    };
  } finally {
    proc.kill("SIGKILL");
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const repoDir = path.dirname(fileURLToPath(import.meta.url));
  const outPng = process.env.RENDER_OUT || path.join(repoDir, "entry.png");

  const audit = computeAudit();
  const mAudit = mapAudit();
  if (mAudit.collisions > 0 || mAudit.clipped > 0) {
    throw new Error(`Map audit failed: ${JSON.stringify(mAudit)}`);
  }

  const html = buildHtml(repoDir, audit);
  if (html.includes('preserveAspectRatio="none"')) {
    throw new Error('Forbidden preserveAspectRatio="none" found in HTML');
  }
  const bannedRe = new RegExp("jud" + "ge", "i");
  if (bannedRe.test(html)) {
    throw new Error("Forbidden word found in generated HTML");
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ni28-html-"));
  const htmlPath = path.join(tmpDir, "edition.html");
  fs.writeFileSync(htmlPath, html, "utf8");

  let captured: { png: Buffer; dom: DomAuditReport };
  try {
    captured = await renderViaCdp(htmlPath);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const { width, height, rgb } = decodePngToRgb(captured.png);
  if (width !== 1024 || height !== 1024) {
    throw new Error(`Expected 1024x1024 capture, got ${width}x${height}`);
  }

  // Deterministically encode pure 8-bit Truecolor RGB PNG (Color Type 2) inside 210-265 KB
  const MAX_TARGET = 264_500;
  let chosenStep = 1;
  let finalPng = encodeBestRgbPng(width, height, rgb);
  if (finalPng.length > MAX_TARGET) {
    for (const step of [4, 6, 8, 10, 12]) {
      const q = quantizeRgb(rgb, step);
      const cand = encodeBestRgbPng(width, height, q);
      chosenStep = step;
      finalPng = cand;
      if (cand.length <= MAX_TARGET) break;
    }
  }

  fs.mkdirSync(path.dirname(outPng), { recursive: true });
  fs.writeFileSync(outPng, finalPng);
  const sha256 = crypto.createHash("sha256").update(finalPng).digest("hex");

  const dom = captured.dom;
  const regLine = ALL_REGIONS.map((r) => `${r}=${audit.regions[r]}`).join(" ");
  const beatLine = ALL_BEATS.map((b) => `${b}=${audit.beats[b]}`).join(" ");

  process.stdout.write(
    [
      `FONTS: ${dom.fonts.join(",")}`,
      `COUNTS: stories=${audit.totalStories} regions=${audit.regionCount} scenes=${audit.sceneCount} sourced=${audit.totalStories} official=${audit.badges.OFFICIAL} confirmed=${audit.badges.CONFIRMED} reported=${audit.badges.REPORTED} claim=${audit.badges.CLAIM} clipped=${dom.clipped.length}`,
      `MATRIX: beats=${audit.beatCount} maxBeat=${audit.maxBeatPct.toFixed(1)}% bytes=${finalPng.length} step=${chosenStep} sha256=${sha256}`,
      `REGIONS: ${regLine}`,
      `BEATS: ${beatLine}`,
      `MAP_AUDIT: pins=${mAudit.pins} minDist=${mAudit.minDist}px minEdge=${mAudit.minEdge}px collisions=${mAudit.collisions} clipped=${mAudit.clipped}`,
      `TYPO_AUDIT: heroHl=${dom.heroHlMaxPx}px/${dom.heroColInnerPx}px(${dom.heroHlInnerPct}% inner, ${dom.heroHlOuterPct}% outer) heroBody=${dom.heroBodyPx}px gridBody=${dom.gridBodyPx}px gridStat=${dom.gridStatPx}px digestBody=${dom.digestBodyPx}px dateCheck=${dom.dateCheckPx}px(${dom.dateCheckLines}L)`,
      `GRID_HL_FILL: ${dom.gridHeadlinePcts.join(" ")}`,
      `ART_ASPECT: maxErr=${dom.maxAspectErr} ${dom.aspectRatios.join(" ")}`,
      `DOM_AUDIT: digest37Gap=${dom.digest37GapPx}px footerBottom=${dom.footerBottomPx}px pageOverflow=${dom.pageOverflowPx}px clipped=${JSON.stringify(dom.clipped)} banned=${dom.bannedCount}`,
    ].join("\n") + "\n"
  );
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
