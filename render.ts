import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PAGE_W = 1024;
const PAGE_H = 1024;
const TARGET_MIN_BYTES = 250_000;
const TARGET_MAX_BYTES = 340_000;

type RegionId =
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

type BeatId =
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

type BadgeTier = "OFFICIAL" | "CONFIRMED" | "REPORTED" | "CLAIM";

interface GridCardItem {
  num: number;
  region: RegionId;
  displayRegion?: string;
  beat: BeatId;
  badge: BadgeTier;
  headline: string;
  body: string;
  statLead: string;
  statDetail: string;
  timeStamp: string;
  timeIsUtc: boolean;
  source: string;
  lat: number;
  lon: number;
  pinCity: string;
  badgeDx: number;
  badgeDy: number;
  svg: string;
}

interface DigestRowItem {
  num: number;
  region: RegionId;
  beat: BeatId;
  place: string;
  summary: string;
  outlet: string;
  utcBadge?: string;
  checkKey?: string;
}

const REGION_LIST: RegionId[] = [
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

const BEAT_LIST: BeatId[] = [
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

const BADGE_STYLE: Record<BadgeTier, { bg: string; fg: string; desc: string }> = {
  OFFICIAL: { bg: "#1D3E6A", fg: "#FFFFFF", desc: "govt/court" },
  CONFIRMED: { bg: "#14532D", fg: "#FFFFFF", desc: "2 sources" },
  REPORTED: { bg: "#9A3412", fg: "#FFFFFF", desc: "1 source" },
  CLAIM: { bg: "#991B1B", fg: "#FFFFFF", desc: "hedged" },
};

function escHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// ============================================================================
// EDITORIAL SVG SCENES (NATIVE ASPECT 1.000, ZERO SQUASH, UNOBSTRUCTED ART)
// ============================================================================

function svgHeroTaiwan(): string {
  // Native viewBox 256 x 152 — Taipei 101 + foreground ballot box + hand casting ballot + PLA jets
  return `<svg class="scene-svg" viewBox="0 0 256 152" width="256" height="152" xmlns="http://www.w3.org/2000/svg">
    <rect width="256" height="152" fill="#CBE0EE"/>
    <rect x="0" y="52" width="256" height="44" fill="#DCEAF4"/>
    <rect x="0" y="92" width="256" height="42" fill="#BFD4E4"/>
    <!-- Distant Yangmingshan ridge -->
    <path d="M0,120 Q42,95 92,110 T188,103 L256,115 L256,152 L0,152 Z" fill="#8AA9BE"/>
    <!-- Subtle Taipei skyline silhouettes -->
    <rect x="86" y="99" width="18" height="35" fill="#4E6F88"/>
    <rect x="110" y="89" width="14" height="45" fill="#3D5D76"/>
    <rect x="178" y="93" width="20" height="41" fill="#4E6F88"/>
    <rect x="204" y="103" width="24" height="31" fill="#5D7D95"/>
    <!-- Iconic Taipei 101 segmented pagoda tower -->
    <g transform="translate(128, 4)">
      <line x1="20" y1="2" x2="20" y2="20" stroke="#1E3A58" stroke-width="2.4"/>
      <rect x="16" y="18" width="8" height="9" fill="#183450"/>
      <polygon points="10,27 30,27 28,39 12,39" fill="#1F4A6E" stroke="#9CC4DC" stroke-width="0.9"/>
      <polygon points="9,39 31,39 29,51 11,51" fill="#1F4A6E" stroke="#9CC4DC" stroke-width="0.9"/>
      <polygon points="8,51 32,51 30,63 10,63" fill="#1F4A6E" stroke="#9CC4DC" stroke-width="0.9"/>
      <polygon points="7,63 33,63 31,75 9,75" fill="#1F4A6E" stroke="#9CC4DC" stroke-width="0.9"/>
      <polygon points="6,75 34,75 32,87 8,87" fill="#1F4A6E" stroke="#9CC4DC" stroke-width="0.9"/>
      <polygon points="5,87 35,87 33,101 7,101" fill="#183C5A" stroke="#9CC4DC" stroke-width="0.9"/>
      <polygon points="4,101 36,101 38,132 2,132" fill="#122B42"/>
      <!-- Warm sunlit center window marks -->
      <rect x="17" y="31" width="6" height="4" fill="#FDE68A"/>
      <rect x="16" y="43" width="8" height="4" fill="#FDE68A"/>
      <rect x="16" y="55" width="8" height="4" fill="#FDE68A"/>
      <rect x="16" y="67" width="8" height="4" fill="#FDE68A"/>
      <rect x="16" y="79" width="8" height="4" fill="#FDE68A"/>
      <rect x="16" y="92" width="8" height="4" fill="#FDE68A"/>
    </g>
    <!-- 3 PLA jet silhouettes in upper right sky (representing 33 aircraft reported) -->
    <g fill="#1E3A58">
      <polygon points="196,24 212,19 206,25 210,28 202,27 199,30"/>
      <polygon points="218,14 234,9 228,15 232,18 224,17 221,20"/>
      <polygon points="224,36 240,31 234,37 238,40 230,39 227,42"/>
    </g>
    <!-- Foreground civic ballot box & hand casting ballot -->
    <g transform="translate(0, 44)">
      <!-- Coat sleeve & forearm reaching in from left -->
      <polygon points="0,12 46,24 42,40 0,30" fill="#1E293B"/>
      <ellipse cx="48" cy="34" rx="9" ry="6" fill="#E8B998" stroke="#1E293B" stroke-width="1.2"/>
      <!-- Ballot slip with crimson stamp -->
      <g transform="translate(51, 22) rotate(12)">
        <rect x="0" y="0" width="26" height="32" rx="1.5" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.6"/>
        <circle cx="13" cy="13" r="6" fill="none" stroke="#B91C1C" stroke-width="1.8"/>
        <path d="M10,13 L12.5,15.5 L16.5,10" fill="none" stroke="#B91C1C" stroke-width="1.8" stroke-linecap="round"/>
        <line x1="5" y1="23" x2="21" y2="23" stroke="#94A3B8" stroke-width="1.4"/>
      </g>
      <!-- Ballot box -->
      <rect x="14" y="48" width="98" height="44" rx="3" fill="#22374E" stroke="#0F172A" stroke-width="1.8"/>
      <rect x="34" y="51" width="58" height="4.5" rx="2" fill="#09131F"/>
      <rect x="28" y="61" width="70" height="23" rx="2.5" fill="#FFFDF8" stroke="#94A3B8" stroke-width="1"/>
      <text x="63" y="77.5" text-anchor="middle" font-family="'Noto Sans Local', sans-serif" font-size="13.5" font-weight="700" letter-spacing="1.2" fill="#0F172A">VOTE</text>
    </g>
    <!-- Bottom caption bar (sized cleanly inside 256px) -->
    <rect x="0" y="134" width="256" height="18" fill="#132334"/>
    <text x="128" y="146" text-anchor="middle" font-family="'Noto Sans Local', sans-serif" font-size="8.3" font-weight="700" fill="#F1F5F9">Taipei 101 &amp; local polls · Taipei says 33 PLA aircraft &amp; 8 ships</text>
    <!-- Pin badge #1 -->
    <circle cx="15" cy="15" r="9.5" fill="#B91C1C" stroke="#FFFFFF" stroke-width="1.5"/>
    <text x="15" y="19" text-anchor="middle" font-family="'Noto Sans Local', sans-serif" font-size="10.5" font-weight="700" fill="#FFFFFF">1</text>
  </svg>`;
}

function cardHeaderOverlays(num: number, regionLabel: string): string {
  const pillW = Math.max(46, Math.round(regionLabel.length * 6.0 + 12));
  const pillX = 326 - pillW - 5;
  return `
    <circle cx="14" cy="13" r="8.5" fill="#B91C1C" stroke="#FFFFFF" stroke-width="1.3"/>
    <text x="14" y="16.5" text-anchor="middle" font-family="'Noto Sans Local', sans-serif" font-size="9.6" font-weight="700" fill="#FFFFFF">${num}</text>
    <rect x="${pillX}" y="5" width="${pillW}" height="14.5" rx="2.5" fill="#132334" stroke="#E2E8F0" stroke-width="0.7"/>
    <text x="${pillX + pillW / 2}" y="15.0" text-anchor="middle" font-family="'Noto Sans Local', sans-serif" font-size="8.0" font-weight="700" letter-spacing="0.4" fill="#FFFFFF">${escHtml(regionLabel)}</text>
  `;
}

function svgSceneKunar(): string {
  // 326 x 38 — Afghan ridges, schoolhouse, jagged multi-tongue blast flare inside smoke plume, red-crescent ambulance
  return `<svg class="scene-svg" viewBox="0 0 326 38" width="326" height="38" xmlns="http://www.w3.org/2000/svg">
    <rect width="326" height="22" fill="#E8D8C3"/>
    <rect x="0" y="22" width="326" height="16" fill="#C7AD8E"/>
    <!-- Kunar valley mountain ridge -->
    <polygon points="0,28 32,12 72,22 118,8 164,20 214,10 264,20 326,11 326,28" fill="#A68A6B"/>
    <!-- Smoke plume -->
    <circle cx="136" cy="16" r="13" fill="#475569"/>
    <circle cx="152" cy="12" r="11" fill="#64748B"/>
    <circle cx="122" cy="19" r="9.5" fill="#334155"/>
    <!-- Jagged multi-tongue blast flare (NO flat oval) -->
    <polygon points="122,30 116,19 125,21 128,8 135,18 143,6 146,19 156,14 150,24 159,28 142,30" fill="#DC2626"/>
    <polygon points="126,30 124,21 131,22 134,13 139,21 144,14 146,23 152,22 145,30" fill="#F97316"/>
    <polygon points="131,30 133,22 138,24 140,18 143,25 147,26 142,30" fill="#FDE047"/>
    <!-- School building beside depot -->
    <rect x="46" y="18" width="62" height="17" fill="#EFE4D2" stroke="#5C4735" stroke-width="1"/>
    <rect x="44" y="15" width="66" height="3.5" fill="#7C5E44"/>
    <rect x="52" y="22" width="8" height="7" fill="#334155"/>
    <rect x="65" y="22" width="8" height="7" fill="#334155"/>
    <rect x="78" y="22" width="8" height="7" fill="#334155"/>
    <rect x="92" y="22" width="9" height="13" fill="#5C4735"/>
    <!-- Ambulance with red crescent -->
    <g transform="translate(194, 17)">
      <rect x="0" y="3" width="44" height="14" rx="2" fill="#FFFFFF" stroke="#1E293B" stroke-width="1.1"/>
      <polygon points="44,6 54,6 58,12 58,17 44,17" fill="#E2E8F0" stroke="#1E293B" stroke-width="1.1"/>
      <rect x="46" y="8" width="8" height="4.5" fill="#38BDF8"/>
      <rect x="14" y="0" width="8" height="3" rx="1" fill="#DC2626"/>
      <path d="M22,6.5 A4.5,4.5 0 1,0 22,14 A3.5,3.5 0 1,1 22,6.5 Z" fill="#DC2626"/>
      <circle cx="11" cy="17.5" r="3.6" fill="#0F172A"/>
      <circle cx="48" cy="17.5" r="3.6" fill="#0F172A"/>
    </g>
    <rect x="0" y="35" width="326" height="3" fill="#7C634B"/>
    ${cardHeaderOverlays(2, "S. ASIA")}
  </svg>`;
}

function svgSceneVictoria(): string {
  // 326 x 38 — Neoclassical Victorian Parliament colonnade + Southern Cross ballot box
  return `<svg class="scene-svg" viewBox="0 0 326 38" width="326" height="38" xmlns="http://www.w3.org/2000/svg">
    <rect width="326" height="25" fill="#C9DDF0"/>
    <rect x="0" y="25" width="326" height="13" fill="#8FA8BD"/>
    <!-- Neoclassical Parliament House colonnade -->
    <g transform="translate(36, 5)">
      <rect x="6" y="4" width="136" height="4" fill="#64748B"/>
      <polygon points="12,4 74,0 136,4" fill="#94A3B8"/>
      <rect x="10" y="8" width="128" height="20" fill="#F1ECE1" stroke="#64748B" stroke-width="0.9"/>
      <rect x="16" y="8" width="5" height="20" fill="#CBD5E1"/>
      <rect x="29" y="8" width="5" height="20" fill="#CBD5E1"/>
      <rect x="42" y="8" width="5" height="20" fill="#CBD5E1"/>
      <rect x="55" y="8" width="5" height="20" fill="#CBD5E1"/>
      <rect x="68" y="8" width="5" height="20" fill="#CBD5E1"/>
      <rect x="81" y="8" width="5" height="20" fill="#CBD5E1"/>
      <rect x="94" y="8" width="5" height="20" fill="#CBD5E1"/>
      <rect x="107" y="8" width="5" height="20" fill="#CBD5E1"/>
      <rect x="120" y="8" width="5" height="20" fill="#CBD5E1"/>
      <rect x="2" y="28" width="144" height="4" fill="#475569"/>
    </g>
    <!-- Cobalt Liberal-swing ballot box with Southern Cross stars + ballot slip -->
    <g transform="translate(198, 6)">
      <rect x="0" y="8" width="54" height="23" rx="2" fill="#1D4ED8" stroke="#0F172A" stroke-width="1.2"/>
      <rect x="11" y="10.5" width="32" height="2.8" fill="#0F172A"/>
      <!-- Ballot paper -->
      <rect x="17" y="-2" width="18" height="14" rx="1" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.1"/>
      <path d="M21,5 L24.5,8.5 L31,1.5" fill="none" stroke="#1D4ED8" stroke-width="2" stroke-linecap="round"/>
      <!-- Southern Cross stars -->
      <circle cx="11" cy="21" r="1.4" fill="#FFFFFF"/>
      <circle cx="16" cy="17.5" r="1.3" fill="#FFFFFF"/>
      <circle cx="16" cy="26" r="1.5" fill="#FFFFFF"/>
      <circle cx="21" cy="21" r="1.3" fill="#FFFFFF"/>
      <circle cx="19" cy="23.5" r="0.9" fill="#FFFFFF"/>
      <text x="39" y="25.5" text-anchor="middle" font-family="'Noto Sans Local', sans-serif" font-size="8.5" font-weight="700" fill="#FFFFFF">VIC</text>
    </g>
    ${cardHeaderOverlays(3, "OCEANIA")}
  </svg>`;
}

function svgSceneMyanmar(): string {
  // 326 x 38 — Brightened warm saffron twilight sky, sunlit timber wedding pavilion, vivid bunting, lanterns, jet overhead
  return `<svg class="scene-svg" viewBox="0 0 326 38" width="326" height="38" xmlns="http://www.w3.org/2000/svg">
    <rect width="326" height="15" fill="#F59E0B"/>
    <rect x="0" y="15" width="326" height="12" fill="#FBBF24"/>
    <rect x="0" y="27" width="326" height="11" fill="#92400E"/>
    <!-- Shan hills -->
    <path d="M0,29 Q54,18 110,26 T230,22 L326,28 L326,38 L0,38 Z" fill="#B45309"/>
    <!-- Sunlit timber wedding pavilion -->
    <g transform="translate(64, 11)">
      <polygon points="0,10 68,1 136,10" fill="#7C2D12" stroke="#451A03" stroke-width="0.9"/>
      <rect x="8" y="10" width="120" height="16" fill="#FEF3C7" stroke="#92400E" stroke-width="0.9"/>
      <rect x="12" y="10" width="5" height="16" fill="#B45309"/>
      <rect x="65" y="10" width="5" height="16" fill="#B45309"/>
      <rect x="119" y="10" width="5" height="16" fill="#B45309"/>
      <!-- Vivid festive bunting garlands -->
      <path d="M14,12 Q40,18 66,12 Q93,18 121,12" fill="none" stroke="#7C2D12" stroke-width="0.8"/>
      <polygon points="20,13 26,14 23,19" fill="#DC2626"/>
      <polygon points="32,15 38,15 35,20" fill="#0D9488"/>
      <polygon points="45,15 51,14 48,20" fill="#DB2777"/>
      <polygon points="56,13 62,12 59,18" fill="#2563EB"/>
      <polygon points="73,13 79,14 76,19" fill="#DC2626"/>
      <polygon points="85,15 91,15 88,20" fill="#0D9488"/>
      <polygon points="98,15 104,14 101,20" fill="#DB2777"/>
      <polygon points="109,13 115,12 112,18" fill="#F59E0B"/>
      <!-- Glowing yellow lanterns -->
      <circle cx="38" cy="11" r="2.2" fill="#FEF08A" stroke="#D97706" stroke-width="0.6"/>
      <circle cx="94" cy="11" r="2.2" fill="#FEF08A" stroke="#D97706" stroke-width="0.6"/>
    </g>
    <!-- Military jet silhouette approaching upper right -->
    <g transform="translate(216, 4)" fill="#1E293B">
      <polygon points="0,9 24,2 16,10 22,14 11,12 5,15"/>
      <line x1="25" y1="6" x2="42" y2="3" stroke="#FEF3C7" stroke-width="1.2" stroke-dasharray="3,2"/>
    </g>
    ${cardHeaderOverlays(4, "SE ASIA")}
  </svg>`;
}

function svgSceneRussia(): string {
  // 326 x 38 — Night air-defense radar arcs + Moscow Kremlin skyline + drone streaks
  return `<svg class="scene-svg" viewBox="0 0 326 38" width="326" height="38" xmlns="http://www.w3.org/2000/svg">
    <rect width="326" height="38" fill="#0F1B2E"/>
    <!-- Radar range rings on left-center -->
    <g stroke="#38BDF8" fill="none" opacity="0.45">
      <circle cx="110" cy="34" r="14" stroke-width="0.8"/>
      <circle cx="110" cy="34" r="24" stroke-width="0.8"/>
      <circle cx="110" cy="34" r="34" stroke-width="0.8"/>
      <line x1="110" y1="34" x2="140" y2="10" stroke="#7DD3FC" stroke-width="1.2"/>
    </g>
    <!-- Drone tracks + intercept sparks -->
    <line x1="38" y1="9" x2="84" y2="18" stroke="#EF4444" stroke-width="1.3" stroke-dasharray="3,2"/>
    <circle cx="84" cy="18" r="2.4" fill="#FACC15"/>
    <line x1="58" y1="24" x2="102" y2="14" stroke="#EF4444" stroke-width="1.3" stroke-dasharray="3,2"/>
    <circle cx="102" cy="14" r="2.2" fill="#FDE047"/>
    <line x1="158" y1="8" x2="196" y2="17" stroke="#EF4444" stroke-width="1.3" stroke-dasharray="3,2"/>
    <circle cx="196" cy="17" r="2.5" fill="#FACC15"/>
    <!-- Stylized Kremlin towers & domes silhouette on right -->
    <g fill="#1E293B" stroke="#475569" stroke-width="0.7">
      <rect x="206" y="22" width="66" height="16"/>
      <polygon points="214,22 220,10 226,22"/>
      <polygon points="248,22 254,8 260,22"/>
      <circle cx="237" cy="19" r="5" fill="#334155"/>
    </g>
    <circle cx="220" cy="9" r="1.5" fill="#EF4444"/>
    <circle cx="254" cy="7" r="1.5" fill="#EF4444"/>
    ${cardHeaderOverlays(5, "E. EUR")}
  </svg>`;
}

function svgSceneFalklands(): string {
  // 326 x 38 — South Atlantic waters, Sea Lion offshore oil rig, ITLOS scales of justice, S. ATLANTIC display pill
  return `<svg class="scene-svg" viewBox="0 0 326 38" width="326" height="38" xmlns="http://www.w3.org/2000/svg">
    <rect width="326" height="22" fill="#BFD7EA"/>
    <rect x="0" y="22" width="326" height="16" fill="#1D4E7A"/>
    <!-- Wave highlights -->
    <path d="M8,28 Q26,25 44,28 T80,28 T116,28 T152,28 T188,28 T224,28 T260,28 T296,28" fill="none" stroke="#7DD3FC" stroke-width="1.1" opacity="0.65"/>
    <!-- Offshore Sea Lion oil platform -->
    <g transform="translate(152, 5)">
      <rect x="8" y="13" width="50" height="4.5" fill="#1E293B"/>
      <line x1="15" y1="17.5" x2="15" y2="30" stroke="#0F172A" stroke-width="2.4"/>
      <line x1="51" y1="17.5" x2="51" y2="30" stroke="#0F172A" stroke-width="2.4"/>
      <line x1="15" y1="22" x2="51" y2="28" stroke="#334155" stroke-width="1.1"/>
      <line x1="51" y1="22" x2="15" y2="28" stroke="#334155" stroke-width="1.1"/>
      <!-- Derrick tower -->
      <polygon points="28,13 33,1 38,13" fill="none" stroke="#0F172A" stroke-width="1.5"/>
      <rect x="42" y="8" width="12" height="5" fill="#B91C1C"/>
      <!-- Flare tip -->
      <line x1="11" y1="13" x2="4" y2="5" stroke="#334155" stroke-width="1.2"/>
      <circle cx="3" cy="4" r="2.2" fill="#F97316"/>
    </g>
    <!-- ITLOS Scales of Justice emblem on left -->
    <g transform="translate(66, 6)" stroke="#1E3A5F" fill="none" stroke-width="1.4">
      <line x1="20" y1="2" x2="20" y2="22"/>
      <line x1="11" y1="22" x2="29" y2="22" stroke-width="2"/>
      <line x1="6" y1="6" x2="34" y2="6"/>
      <path d="M6,6 L2,14 L10,14 Z" fill="#FDE047" stroke-width="1"/>
      <path d="M34,6 L30,14 L38,14 Z" fill="#FDE047" stroke-width="1"/>
    </g>
    ${cardHeaderOverlays(6, "S. ATLANTIC")}
  </svg>`;
}

function svgSceneTbilisi(): string {
  // 326 x 38 — Complete UNCLIPPED 5-cross Georgian flag + 12-star EU flag + varied crowd silhouettes
  const euStars: string[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI * 2) / 12;
    const sx = (206 + Math.cos(a) * 8.2).toFixed(1);
    const sy = (15.5 + Math.sin(a) * 8.2).toFixed(1);
    euStars.push(`<circle cx="${sx}" cy="${sy}" r="1.2" fill="#FACC15"/>`);
  }
  // Helper for Bolnisi mini-cross inside each quadrant of Georgia flag
  const miniCross = (cx: number, cy: number) =>
    `<rect x="${cx - 1.2}" y="${cy - 3.6}" width="2.4" height="7.2" fill="#D91E2A"/>` +
    `<rect x="${cx - 3.6}" y="${cy - 1.2}" width="7.2" height="2.4" fill="#D91E2A"/>`;

  return `<svg class="scene-svg" viewBox="0 0 326 38" width="326" height="38" xmlns="http://www.w3.org/2000/svg">
    <rect width="326" height="26" fill="#DCE6F2"/>
    <rect x="0" y="26" width="326" height="12" fill="#B8C7D9"/>
    <!-- COMPLETE UNCLIPPED 5-cross Georgian flag (x=76..140, y=3..28 — well clear of all edges & overlays!) -->
    <g>
      <rect x="76" y="3" width="64" height="25" fill="#FFFFFF" stroke="#475569" stroke-width="0.9"/>
      <!-- Main St. George cross -->
      <rect x="104.5" y="3" width="7" height="25" fill="#D91E2A"/>
      <rect x="76" y="12.5" width="64" height="6" fill="#D91E2A"/>
      <!-- 4 Bolnisi quadrant crosses (all 5 crosses complete and unclipped!) -->
      ${miniCross(90, 7.8)}
      ${miniCross(126, 7.8)}
      ${miniCross(90, 23.2)}
      ${miniCross(126, 23.2)}
    </g>
    <!-- EU 12-star flag (x=174..238, y=3..28) -->
    <g>
      <rect x="174" y="3" width="64" height="25" fill="#003399" stroke="#1E3A5F" stroke-width="0.9"/>
      ${euStars.join("")}
    </g>
    <!-- Varied crowd foreground silhouettes along bottom -->
    <g fill="#1E293B">
      <circle cx="48" cy="31" r="2.8"/><path d="M43,38 Q48,33 53,38 Z"/>
      <circle cx="62" cy="30" r="3.0"/><path d="M56,38 Q62,32 68,38 Z"/>
      <circle cx="80" cy="31.5" r="2.6"/><path d="M75,38 Q80,33.5 85,38 Z"/>
      <circle cx="96" cy="30.5" r="2.9"/><path d="M91,38 Q96,32.5 101,38 Z"/>
      <circle cx="114" cy="31" r="2.7"/><path d="M109,38 Q114,33 119,38 Z"/>
      <circle cx="132" cy="29.8" r="3.1"/><path d="M126,38 Q132,32 138,38 Z"/>
      <circle cx="152" cy="31" r="2.8"/><path d="M147,38 Q152,33 157,38 Z"/>
      <circle cx="170" cy="30.2" r="2.9"/><path d="M164,38 Q170,32.5 176,38 Z"/>
      <circle cx="188" cy="31.2" r="2.6"/><path d="M183,38 Q188,33.5 193,38 Z"/>
      <circle cx="206" cy="30" r="3.0"/><path d="M200,38 Q206,32 212,38 Z"/>
      <circle cx="224" cy="31" r="2.8"/><path d="M219,38 Q224,33 229,38 Z"/>
      <circle cx="242" cy="30.5" r="2.9"/><path d="M236,38 Q242,32.5 248,38 Z"/>
      <circle cx="260" cy="31.5" r="2.6"/><path d="M255,38 Q260,33.5 265,38 Z"/>
    </g>
    ${cardHeaderOverlays(7, "E. EUR")}
  </svg>`;
}

function svgSceneCrete(): string {
  // 326 x 38 — Inflatable dinghy with 6 orange-vested passengers + Greek Coast Guard rescue cutter + round 20x20 lifebuoy
  return `<svg class="scene-svg" viewBox="0 0 326 38" width="326" height="38" xmlns="http://www.w3.org/2000/svg">
    <rect width="326" height="19" fill="#C7E2F4"/>
    <rect x="0" y="19" width="326" height="19" fill="#1D5B8C"/>
    <!-- Sea swell -->
    <path d="M0,25 Q24,22 48,25 T96,25 T144,25 T192,25 T240,25 T288,25 T326,25" fill="none" stroke="#60A5FA" stroke-width="1.1" opacity="0.65"/>
    <!-- Inflatable dinghy with 6 visible orange-vested passengers (one waving) -->
    <g transform="translate(52, 14)">
      <!-- 6 passengers in rescue-orange life vests -->
      <circle cx="12" cy="7" r="2.4" fill="#1E293B"/><rect x="9.5" y="9.5" width="5" height="5.5" rx="1" fill="#F97316"/>
      <circle cx="23" cy="6.5" r="2.4" fill="#1E293B"/><rect x="20.5" y="9" width="5" height="6" rx="1" fill="#F97316"/>
      <!-- Waving figure #3 -->
      <line x1="36" y1="10" x2="40" y2="3" stroke="#1E293B" stroke-width="1.4"/>
      <circle cx="34" cy="6" r="2.4" fill="#1E293B"/><rect x="31.5" y="8.5" width="5" height="6.5" rx="1" fill="#F97316"/>
      <circle cx="45" cy="6.8" r="2.4" fill="#1E293B"/><rect x="42.5" y="9.2" width="5" height="5.8" rx="1" fill="#F97316"/>
      <circle cx="56" cy="6.5" r="2.4" fill="#1E293B"/><rect x="53.5" y="9" width="5" height="6" rx="1" fill="#F97316"/>
      <circle cx="67" cy="7" r="2.4" fill="#1E293B"/><rect x="64.5" y="9.5" width="5" height="5.5" rx="1" fill="#F97316"/>
      <!-- Dark grey rubber hull -->
      <rect x="2" y="13.5" width="76" height="7" rx="3.5" fill="#334155" stroke="#0F172A" stroke-width="1"/>
    </g>
    <!-- Greek Coast Guard rescue cutter -->
    <g transform="translate(154, 9)">
      <rect x="14" y="5" width="26" height="9" fill="#FFFFFF" stroke="#1E293B" stroke-width="0.9"/>
      <rect x="18" y="7" width="16" height="3.5" fill="#0EA5E9"/>
      <polygon points="4,14 66,14 58,23 10,23" fill="#FFFFFF" stroke="#1E293B" stroke-width="1"/>
      <line x1="16" y1="14" x2="22" y2="23" stroke="#1D4ED8" stroke-width="2.6"/>
      <line x1="23" y1="14" x2="29" y2="23" stroke="#DC2626" stroke-width="2.6"/>
    </g>
    <!-- True circular 20x20 rescue lifebuoy (r=10 -> 20x20 px, ratio 1.000) -->
    <g transform="translate(248, 22)">
      <circle cx="0" cy="0" r="10" fill="#FFFFFF" stroke="#0F172A" stroke-width="0.8"/>
      <path d="M-9.5,-3 L-3,-9.5 L3,-9.5 L9.5,-3 L9.5,3 L3,9.5 L-3,9.5 L-9.5,3 Z" fill="none"/>
      <rect x="-10" y="-2.6" width="5" height="5.2" fill="#EA580C"/>
      <rect x="5" y="-2.6" width="5" height="5.2" fill="#EA580C"/>
      <rect x="-2.6" y="-10" width="5.2" height="5" fill="#EA580C"/>
      <rect x="-2.6" y="5" width="5.2" height="5" fill="#EA580C"/>
      <circle cx="0" cy="0" r="4.8" fill="#1D5B8C" stroke="#0F172A" stroke-width="0.8"/>
    </g>
    ${cardHeaderOverlays(8, "W. EUR")}
  </svg>`;
}

function svgSceneSouthAfrica(): string {
  // 326 x 38 — Unobstructed 6-color South African flag at half-mast over Eastern Cape hills
  return `<svg class="scene-svg" viewBox="0 0 326 38" width="326" height="38" xmlns="http://www.w3.org/2000/svg">
    <rect width="326" height="25" fill="#D6E4EE"/>
    <path d="M0,31 Q68,20 144,27 T280,22 L326,27 L326,38 L0,38 Z" fill="#5A7A59"/>
    <rect x="0" y="33" width="326" height="5" fill="#3B533B"/>
    <!-- Half-mast flagpole -->
    <line x1="126" y1="3" x2="126" y2="35" stroke="#1E293B" stroke-width="2"/>
    <circle cx="126" cy="3" r="1.8" fill="#D97706"/>
    <!-- 6-color South African flag flying cleanly at half-mast (x=127..181, y=10..32) -->
    <g transform="translate(127, 10)">
      <rect x="0" y="0" width="54" height="22" fill="#FFFFFF" stroke="#1E293B" stroke-width="0.7"/>
      <!-- Red top, Blue bottom -->
      <rect x="12" y="0" width="42" height="7.5" fill="#DE3831"/>
      <rect x="12" y="14.5" width="42" height="7.5" fill="#002395"/>
      <!-- Green Y-band with white fimbriation -->
      <polygon points="0,0 7,0 22,8.5 54,8.5 54,13.5 22,13.5 7,22 0,22 0,18 14,11 0,4" fill="#007A4D"/>
      <!-- Gold inner chevron + Black hoist triangle -->
      <polygon points="0,2.5 14.5,11 0,19.5" fill="#FFB612"/>
      <polygon points="0,4.8 10.8,11 0,17.2" fill="#000000"/>
    </g>
    <!-- State funeral floral wreath / dais on right -->
    <g transform="translate(216, 20)">
      <rect x="0" y="9" width="46" height="7" fill="#334155"/>
      <circle cx="23" cy="8" r="5.5" fill="none" stroke="#15803D" stroke-width="2.2"/>
      <circle cx="23" cy="3.5" r="1.5" fill="#FACC15"/>
      <circle cx="27" cy="8" r="1.4" fill="#FFFFFF"/>
      <circle cx="19" cy="8" r="1.4" fill="#FFFFFF"/>
    </g>
    ${cardHeaderOverlays(9, "S.S. AFR")}
  </svg>`;
}

function svgSceneMacys(): string {
  // 326 x 38 — NYC Midtown skyline, 3 large proportional parade balloons: yellow (r=10.5, 21px), red centennial "100" (r=13.2, 26.4px) with gold ribbon collar & strings, blue (r=10, 20px), confetti
  return `<svg class="scene-svg" viewBox="0 0 326 38" width="326" height="38" xmlns="http://www.w3.org/2000/svg">
    <rect width="326" height="33" fill="#B9D9F2"/>
    <!-- Distant avenue skyline -->
    <rect x="96" y="24" width="134" height="9" fill="#94A3B8" opacity="0.45"/>
    <!-- Midtown Manhattan skyline (left & right of balloon corridor, clear of badges) -->
    <rect x="28" y="14" width="15" height="19" fill="#64748B"/>
    <rect x="46" y="7" width="17" height="26" fill="#475569"/>
    <rect x="53" y="3" width="3" height="4" fill="#475569"/>
    <rect x="66" y="15" width="13" height="18" fill="#64748B"/>
    <rect x="82" y="11" width="13" height="22" fill="#52657A"/>
    <rect x="232" y="12" width="14" height="21" fill="#64748B"/>
    <rect x="249" y="7" width="15" height="26" fill="#475569"/>
    <rect x="267" y="21" width="16" height="12" fill="#64748B"/>
    <rect x="286" y="22" width="18" height="11" fill="#52657A"/>
    <rect x="307" y="23" width="15" height="10" fill="#64748B"/>
    <!-- Confetti in sky gaps -->
    <circle cx="136" cy="8" r="1.5" fill="#F59E0B"/>
    <circle cx="143" cy="21" r="1.4" fill="#10B981"/>
    <circle cx="138" cy="27" r="1.3" fill="#EC4899"/>
    <circle cx="184" cy="9" r="1.5" fill="#2563EB"/>
    <circle cx="192" cy="20" r="1.4" fill="#F59E0B"/>
    <circle cx="187" cy="27" r="1.3" fill="#10B981"/>
    <!-- Large Yellow Parade Balloon (left, r=10.5 -> 21x21 px) with knot & handler tether strings -->
    <line x1="113" y1="26.5" x2="106" y2="34.5" stroke="#1E293B" stroke-width="1.05"/>
    <line x1="117" y1="26.5" x2="122" y2="34.5" stroke="#1E293B" stroke-width="1.05"/>
    <polygon points="113,24.8 117,24.8 115,27.6" fill="#B45309"/>
    <circle cx="115" cy="14.5" r="10.5" fill="#FACC15" stroke="#B45309" stroke-width="1.1"/>
    <ellipse cx="111.2" cy="10.6" rx="3.4" ry="2.0" transform="rotate(-32 111.2 10.6)" fill="#FEF9C3" opacity="0.85"/>
    <!-- Large Red Centennial "100" Balloon (center, r=12.8 -> 25.6x25.6 px) with gold ribbon collar, tails & handler strings -->
    <line x1="158.5" y1="30.4" x2="148" y2="35.5" stroke="#1E293B" stroke-width="1.15"/>
    <line x1="167.5" y1="30.4" x2="178" y2="35.5" stroke="#1E293B" stroke-width="1.15"/>
    <line x1="161" y1="30.5" x2="157.5" y2="33.5" stroke="#F59E0B" stroke-width="1.1"/>
    <line x1="165" y1="30.5" x2="168.5" y2="33.5" stroke="#F59E0B" stroke-width="1.1"/>
    <rect x="158.2" y="27.7" width="9.6" height="2.9" rx="0.8" fill="#F59E0B" stroke="#92400E" stroke-width="0.75"/>
    <circle cx="163" cy="15.1" r="12.8" fill="#DC2626" stroke="#991B1B" stroke-width="1.0"/>
    <path d="M154.0 9.6 A 10.2 10.2 0 0 1 162.4 5.2" fill="none" stroke="#FCA5A5" stroke-width="1.6" stroke-linecap="round" opacity="0.7"/>
    <text x="163" y="19.3" text-anchor="middle" font-family="'Noto Sans Local', sans-serif" font-size="11.2" font-weight="700" fill="#FFFFFF">100</text>
    <!-- Large Blue Parade Balloon (right, r=10.0 -> 20x20 px) with knot & handler tether strings -->
    <line x1="209" y1="26.5" x2="203" y2="34.5" stroke="#1E293B" stroke-width="1.05"/>
    <line x1="213" y1="26.5" x2="219" y2="34.5" stroke="#1E293B" stroke-width="1.05"/>
    <polygon points="209,24.8 213,24.8 211,27.5" fill="#1E3A8A"/>
    <circle cx="211" cy="15.0" r="10.0" fill="#2563EB" stroke="#1E3A8A" stroke-width="1.1"/>
    <ellipse cx="207.4" cy="11.2" rx="3.2" ry="1.9" transform="rotate(-32 207.4 11.2)" fill="#BFDBFE" opacity="0.85"/>
    <!-- Parade avenue & handler markers -->
    <rect x="0" y="33" width="326" height="5" fill="#1E293B"/>
    <circle cx="106" cy="34.2" r="1.3" fill="#F8FAFC"/>
    <circle cx="122" cy="34.2" r="1.3" fill="#F8FAFC"/>
    <circle cx="148" cy="34.2" r="1.4" fill="#FDE68A"/>
    <circle cx="178" cy="34.2" r="1.4" fill="#FDE68A"/>
    <circle cx="203" cy="34.2" r="1.3" fill="#F8FAFC"/>
    <circle cx="219" cy="34.2" r="1.3" fill="#F8FAFC"/>
    ${cardHeaderOverlays(10, "N. AMER")}
  </svg>`;
}

// ============================================================================
// VERIFIED SATURDAY 28 NOVEMBER 2026 DATASET — 39 STORIES (1 HERO + 9 GRID + 29 DIGEST)
// ============================================================================

const HERO_STORY = {
  num: 1,
  region: "E. ASIA" as RegionId,
  beat: "Politics" as BeatId,
  badge: "CONFIRMED" as BadgeTier,
  lat: 25.03,
  lon: 121.56,
  pinCity: "Taipei",
  badgeDx: 12,
  badgeDy: 2,
  headlineLine1: "KMT keeps Taipei",
  headlineLine2: "as Taiwan votes",
  source: "Focus Taiwan/CNA · AP",
  utcLabel: "08:00 UTC (polls close)",
};

const GRID_CARDS: GridCardItem[] = [
  {
    num: 2,
    region: "S. ASIA",
    beat: "Disaster",
    badge: "CONFIRMED",
    headline: "Afghan school blast kills 10",
    body: "Officials say explosives depot blew beside Asadabad school; mostly kids hit.",
    statLead: "10 dead, 110 hurt:",
    statDetail: "Classrooms fell; officials blame depot neglect & open probe.",
    timeStamp: "~05:30 UTC",
    timeIsUtc: true,
    source: "AP · SCMP",
    lat: 34.87,
    lon: 71.15,
    pinCity: "Kunar",
    badgeDx: 8,
    badgeDy: -11,
    svg: svgSceneKunar(),
  },
  {
    num: 3,
    region: "OCEANIA",
    beat: "Politics",
    badge: "CONFIRMED",
    headline: "Victoria Liberals end Labor rule",
    body: "Coalition wins landslide; Jess Wilson set to lead as first elected woman premier.",
    statLead: "12-year Labor end:",
    statDetail: "Deputy Premier Ben Carroll loses Niddrie in state swing.",
    timeStamp: "09:30 UTC",
    timeIsUtc: true,
    source: "The Guardian · ABC",
    lat: -37.81,
    lon: 144.96,
    pinCity: "Melbourne",
    badgeDx: 6,
    badgeDy: 2,
    svg: svgSceneVictoria(),
  },
  {
    num: 4,
    region: "SE ASIA",
    beat: "Conflict",
    badge: "REPORTED",
    headline: "Myanmar wedding strike kills ~20",
    body: "Group says airstrike hits displaced families' wedding at Moe Bye; 40+ hurt.",
    statLead: "40+ wounded:",
    statDetail: "Witnesses say displaced civilians & kids hit in southern Shan.",
    timeStamp: "SAT 28 NOV",
    timeIsUtc: false,
    source: "The Guardian",
    lat: 19.74,
    lon: 97.02,
    pinCity: "Moe Bye",
    badgeDx: -4,
    badgeDy: 13,
    svg: svgSceneMyanmar(),
  },
  {
    num: 5,
    region: "E. EUR",
    beat: "Conflict",
    badge: "CLAIM",
    headline: "Russia claims 1,246 drones downed",
    body: "123 near Moscow; Moscow calls it a record. Strikes also hit Ukraine.",
    statLead: "1,246 drones:",
    statDetail: "Kyiv has not confirmed count; reports hits on Russian oil sites.",
    timeStamp: "SAT 28 NOV",
    timeIsUtc: false,
    source: "CBS News",
    lat: 55.75,
    lon: 37.62,
    pinCity: "Moscow",
    badgeDx: -14,
    badgeDy: -4,
    svg: svgSceneRussia(),
  },
  {
    num: 6,
    region: "LATAM",
    displayRegion: "S. ATLANTIC",
    beat: "Economy",
    badge: "OFFICIAL",
    headline: "ITLOS rejects Falklands oil halt",
    body: "Sea tribunal rejects Argentina bid to halt UK Sea Lion offshore oil project.",
    statLead: "18-3 ruling:",
    statDetail: "Cites UNCLOS sovereignty limit; Sea Lion drilling proceeds.",
    timeStamp: "SAT 28 NOV",
    timeIsUtc: false,
    source: "ITLOS",
    lat: -51.79,
    lon: -59.0,
    pinCity: "Falklands",
    badgeDx: 12,
    badgeDy: -8,
    svg: svgSceneFalklands(),
  },
  {
    num: 7,
    region: "E. EUR",
    beat: "Diplomacy",
    badge: "CONFIRMED",
    headline: "Tens of thousands rally in Tbilisi",
    body: "Pro-EU march marks 2 yrs since Georgia shelved EU accession talks.",
    statLead: "3 march columns:",
    statDetail: "Opposition faces court ban bid; Zourabichvili backed rally.",
    timeStamp: "SAT 28 NOV",
    timeIsUtc: false,
    source: "AFP · Arab News",
    lat: 41.72,
    lon: 44.79,
    pinCity: "Tbilisi",
    badgeDx: 10,
    badgeDy: 4,
    svg: svgSceneTbilisi(),
  },
  {
    num: 8,
    region: "W. EUR",
    beat: "Disaster",
    badge: "CONFIRMED",
    headline: "1,200+ migrants arrive on Crete",
    body: "Arrivals from Libya land on Crete & Gavdos; 2 dead in sea crossings.",
    statLead: "41 rescued off Gavdos:",
    statDetail: "Frontex & Greek crews aided boats; shelters strained.",
    timeStamp: "SAT 28 NOV",
    timeIsUtc: false,
    source: "AP · AFP",
    lat: 35.24,
    lon: 24.89,
    pinCity: "Crete",
    badgeDx: -16,
    badgeDy: 7,
    svg: svgSceneCrete(),
  },
  {
    num: 9,
    region: "S.S. AFR",
    beat: "Culture",
    badge: "OFFICIAL",
    headline: "South Africa holds state funeral",
    body: "Mlambo-Ngcuka honoured in Eastern Cape; Ramaphosa gives eulogy.",
    statLead: "Aged 71, 1st woman DP:",
    statDetail: "Ex-UN Women chief buried with Category 2 state rites.",
    timeStamp: "SAT 28 NOV",
    timeIsUtc: false,
    source: "The Presidency SA",
    lat: -32.29,
    lon: 26.42,
    pinCity: "E. Cape",
    badgeDx: 12,
    badgeDy: 3,
    svg: svgSceneSouthAfrica(),
  },
  {
    num: 10,
    region: "N. AMER",
    beat: "Culture",
    badge: "CONFIRMED",
    headline: "Macy's 100th rolls 2 days late",
    body: "First storm delay in 100 yrs; NYC 2.5-mile centennial route runs clear.",
    statLead: "28 floats, 100 balloons:",
    statDetail: "Clear skies after delay; Gaynor & LL Cool J on route.",
    timeStamp: "13:30 UTC",
    timeIsUtc: true,
    source: "AP · CBS",
    lat: 40.75,
    lon: -73.98,
    pinCity: "New York",
    badgeDx: 10,
    badgeDy: -10,
    svg: svgSceneMacys(),
  },
];

// 29 Digest Stories (15 Left #11..#25, 14 Right #26..#39) — Single crisp full outlet at 12.8px+
const DIGEST_ROWS: DigestRowItem[] = [
  { num: 11, region: "N. AFR", beat: "Politics", place: "Algeria", summary: "Local polls: 24M eligible; 34.5% turnout", outlet: "Africanews" },
  { num: 12, region: "M. EAST", beat: "Conflict", place: "Saudi", summary: "Says Houthi Riyadh missile downed; strikes Sanaa", outlet: "Xinhua" },
  { num: 13, region: "S. ASIA", beat: "Tech", place: "Tiangong", summary: "Pakistan PM calls Zeeshan Ali in orbit", outlet: "AP" },
  { num: 14, region: "SE ASIA", beat: "Health", place: "Jakarta", summary: "Prabowo opens robotic cardiac tower", outlet: "Kompas" },
  { num: 15, region: "SE ASIA", beat: "Trade", place: "Thailand", summary: "Plans mining chemical export ban", outlet: "Bangkok Post" },
  { num: 16, region: "S.S. AFR", beat: "Health", place: "Somalia", summary: "1.4M kids polio drive in 30 districts", outlet: "Somalia MoH" },
  { num: 17, region: "W. EUR", beat: "Trade", place: "EU Trade", summary: "Proposes hybrid CO2 delay to 2030", outlet: "Reuters" },
  { num: 18, region: "E. ASIA", beat: "Tech", place: "S. Korea", summary: "Starts 2.4GW AI data hub", outlet: "Korea Herald" },
  { num: 19, region: "N. AMER", beat: "Disaster", place: "Los Angeles", summary: "M5.0 off Manhattan Beach; no tsunami", outlet: "USGS", utcBadge: "17:30 UTC", checkKey: "la" },
  { num: 20, region: "LATAM", beat: "Climate", place: "Peru/Ecuador", summary: "El Niño floods Piura; red alert", outlet: "AP" },
  { num: 21, region: "E. EUR", beat: "Politics", place: "Tirana", summary: "Protests turn violent; 30+ hurt", outlet: "Washington Post" },
  { num: 22, region: "E. ASIA", beat: "Disaster", place: "Kamchatka", summary: "Deep M6.7 quake hits Russia", outlet: "USGS", utcBadge: "13:15 UTC", checkKey: "kamchatka" },
  { num: 23, region: "M. EAST", beat: "Economy", place: "Iran", summary: "Rial hits record low ~2.99M/$1", outlet: "Reuters" },
  { num: 24, region: "GLOBAL", beat: "Health", place: "WHO", summary: "Urges measles action in S. & SE Asia", outlet: "WHO" },
  { num: 25, region: "SE ASIA", beat: "Climate", place: "SE Asia", summary: "KL floods; Thai 14-province alert", outlet: "Malay Mail" },
  { num: 26, region: "SE ASIA", beat: "Trade", place: "Vietnam", summary: "Mekong summits back Smart Dry Port", outlet: "VietnamNet" },
  { num: 27, region: "LATAM", beat: "Culture", place: "Palmeiras", summary: "Beat Estudiantes 1-0 (Sosa 52'), 4th", outlet: "CONMEBOL", utcBadge: "20:00 UTC", checkKey: "palmeiras" },
  { num: 28, region: "N. AFR", beat: "Diplomacy", place: "Sudan", summary: "Army chief accuses 4 states on RSF", outlet: "Sudan Tribune" },
  { num: 29, region: "LATAM", beat: "Diplomacy", place: "Albanese", summary: "Exits Costa Rica after 50h entry bar", outlet: "AP" },
  { num: 30, region: "OCEANIA", beat: "Climate", place: "Flinders", summary: "Fire burns Sat: 16,134 ha; rain hits", outlet: "The Guardian" },
  { num: 31, region: "OCEANIA", beat: "Culture", place: "All Blacks", summary: "Beat England 26-8 at Twickenham, 3rd", outlet: "CNA", utcBadge: "16:40 UTC", checkKey: "allBlacks" },
  { num: 32, region: "E. EUR", beat: "Economy", place: "Kyiv", summary: "Sanctions 67 firms; bars grid leaks", outlet: "Ukrinform" },
  { num: 33, region: "GLOBAL", beat: "Culture", place: "Chess", summary: "Gukesh & Sindarov level 2-2, Geneva", outlet: "The Guardian" },
  { num: 34, region: "W. EUR", beat: "Tech", place: "UK DWP", summary: "Confirms cyberattack Sat; pay intact", outlet: "UK DWP" },
  { num: 35, region: "W. EUR", beat: "Economy", place: "Saab", summary: "€450M Ukraine Giraffe 1X radar order", outlet: "Saab" },
  { num: 36, region: "M. EAST", beat: "Politics", place: "Israel", summary: "Netanyahu offers Eisenkot 1st PM term", outlet: "The Guardian" },
  { num: 37, region: "S. ASIA", beat: "Politics", place: "India", summary: "Gandhi slams 850-seat delimitation bill", outlet: "The Hindu" },
  { num: 38, region: "S.S. AFR", beat: "Politics", place: "S. Sudan", summary: "Extends voter registration 7 days (1.3M)", outlet: "Radio Tamazuj" },
  { num: 39, region: "N. AMER", beat: "Culture", place: "Canada", summary: "Beats Panama 4-0 for World Cup & Olympics", outlet: "Concacaf" },
];

// ============================================================================
// COORDINATE-PROJECTED WORLD MAP (10 SCENES = 10 PINS, LEADER LINES, 0 COLLISIONS)
// ============================================================================

interface MapAudit {
  pinCount: number;
  minDist: number;
  minEdge: number;
  collisions: number;
  clipped: number;
}

function buildWorldMapSvg(): { svg: string; audit: MapAudit } {
  const mw = 310;
  const mh = 108;
  const lonMin = -168;
  const lonMax = 178;
  const latMin = -58;
  const latMax = 76;

  const proj = (lon: number, lat: number): [number, number] => {
    const x = ((lon - lonMin) / (lonMax - lonMin)) * (mw - 14) + 7;
    const y = ((latMax - lat) / (latMax - latMin)) * (mh - 12) + 6;
    return [x, y];
  };

  const poly = (pts: [number, number][]): string =>
    pts
      .map(([lon, lat]) => {
        const [x, y] = proj(lon, lat);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

  // Clean simplified landmasses
  const landmasses: [number, number][][] = [
    // North America
    [[-164,62],[-140,68],[-96,70],[-64,60],[-54,48],[-70,41],[-81,25],[-98,26],[-105,19],[-84,9],[-79,10],[-90,15],[-110,24],[-124,42],[-136,56],[-152,58]],
    // Greenland
    [[-52,61],[-42,60],[-20,72],[-30,76],[-54,74]],
    // South America
    [[-79,9],[-62,10],[-50,0],[-35,-8],[-40,-22],[-56,-36],[-68,-54],[-74,-48],[-72,-18],[-81,-4]],
    // Europe
    [[-9,37],[-9,43],[2,49],[8,54],[14,56],[10,60],[26,70],[44,68],[56,54],[42,44],[29,41],[22,38],[14,41],[6,43],[-4,36]],
    // UK / Ireland
    [[-6,50],[2,51],[0,58],[-6,57]],
    // Africa
    [[-17,15],[-6,36],[11,37],[32,31],[43,12],[51,11],[40,-10],[35,-24],[20,-35],[12,-18],[9,4],[-8,5],[-17,12]],
    // Madagascar
    [[44,-25],[49,-14],[50,-18],[46,-25]],
    // Asia
    [[27,41],[44,44],[58,56],[72,70],[112,72],[162,66],[160,55],[141,53],[130,40],[121,31],[114,22],[108,12],[100,14],[98,20],[88,22],[77,8],[67,24],[56,26],[48,30],[36,36]],
    // Japan
    [[130,31],[141,38],[145,44],[140,41],[135,35]],
    // Indonesia / Philippines
    [[96,5],[106,-6],[118,-8],[115,-2],[104,1]],
    [[120,18],[125,8],[123,7],[120,14]],
    // Australia
    [[114,-22],[130,-12],[142,-11],[153,-26],[149,-38],[138,-35],[115,-34]],
    // New Zealand
    [[167,-46],[174,-41],[178,-37],[172,-43]],
  ];

  const pins = [
    { num: HERO_STORY.num, lat: HERO_STORY.lat, lon: HERO_STORY.lon, dx: HERO_STORY.badgeDx, dy: HERO_STORY.badgeDy },
    ...GRID_CARDS.map((c) => ({ num: c.num, lat: c.lat, lon: c.lon, dx: c.badgeDx, dy: c.badgeDy })),
  ];

  const r = 6.2;
  const placed = pins.map((p) => {
    const [tx, ty] = proj(p.lon, p.lat);
    const bx = Math.max(r + 8, Math.min(mw - r - 8, tx + p.dx));
    const by = Math.max(r + 8, Math.min(mh - r - 8, ty + p.dy));
    return { num: p.num, tx, ty, bx, by };
  });

  let minDist = Infinity;
  let collisions = 0;
  let minEdge = Infinity;
  let clipped = 0;

  for (let i = 0; i < placed.length; i++) {
    const a = placed[i];
    const edge = Math.min(a.bx - r, mw - (a.bx + r), a.by - r, mh - (a.by + r));
    if (edge < minEdge) minEdge = edge;
    if (edge < 0) clipped += 1;
    for (let j = i + 1; j < placed.length; j++) {
      const b = placed[j];
      const d = Math.hypot(a.bx - b.bx, a.by - b.by);
      if (d < minDist) minDist = d;
      if (d < r * 2 + 1) collisions += 1;
    }
  }

  const landSvg = landmasses
    .map((pts) => `<polygon points="${poly(pts)}" fill="#D5CBB7" stroke="#AFA38E" stroke-width="0.6"/>`)
    .join("");

  const leadersSvg = placed
    .map(
      (p) =>
        `<line x1="${p.tx.toFixed(1)}" y1="${p.ty.toFixed(1)}" x2="${p.bx.toFixed(1)}" y2="${p.by.toFixed(1)}" stroke="#475569" stroke-width="0.9"/>` +
        `<circle cx="${p.tx.toFixed(1)}" cy="${p.ty.toFixed(1)}" r="2.0" fill="#0F172A"/>`
    )
    .join("");

  const badgesSvg = placed
    .map(
      (p) =>
        `<circle cx="${p.bx.toFixed(1)}" cy="${p.by.toFixed(1)}" r="${r}" fill="#B91C1C" stroke="#FFFFFF" stroke-width="1.1"/>` +
        `<text x="${p.bx.toFixed(1)}" y="${(p.by + 3.1).toFixed(1)}" text-anchor="middle" font-family="'Noto Sans Local', sans-serif" font-size="8.4" font-weight="700" fill="#FFFFFF">${p.num}</text>`
    )
    .join("");

  const eqY = proj(0, 0)[1].toFixed(1);
  const svg = `<svg class="map-svg" viewBox="0 0 ${mw} ${mh}" width="${mw}" height="${mh}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${mw}" height="${mh}" fill="#EAF1F6"/>
    <line x1="0" y1="${eqY}" x2="${mw}" y2="${eqY}" stroke="#CBD5E1" stroke-width="0.6" stroke-dasharray="3,3"/>
    ${landSvg}
    ${leadersSvg}
    ${badgesSvg}
  </svg>`;

  return {
    svg,
    audit: {
      pinCount: placed.length,
      minDist: Number(minDist.toFixed(1)),
      minEdge: Number(minEdge.toFixed(1)),
      collisions,
      clipped,
    },
  };
}

// ============================================================================
// MATRIX & BADGE COMPUTATION
// ============================================================================

interface MatrixStats {
  totalStories: number;
  sceneCount: number;
  digestCount: number;
  regions: Record<RegionId, number>;
  beats: Record<BeatId, number>;
  maxBeatCount: number;
  maxBeatPct: number;
  badges: Record<BadgeTier, number>;
}

function computeMatrix(): MatrixStats {
  const regions = Object.fromEntries(REGION_LIST.map((r) => [r, 0])) as Record<RegionId, number>;
  const beats = Object.fromEntries(BEAT_LIST.map((b) => [b, 0])) as Record<BeatId, number>;
  const badges: Record<BadgeTier, number> = { OFFICIAL: 0, CONFIRMED: 0, REPORTED: 0, CLAIM: 0 };

  regions[HERO_STORY.region] += 1;
  beats[HERO_STORY.beat] += 1;
  badges[HERO_STORY.badge] += 1;

  for (const g of GRID_CARDS) {
    regions[g.region] += 1;
    beats[g.beat] += 1;
    badges[g.badge] += 1;
  }
  for (const d of DIGEST_ROWS) {
    regions[d.region] += 1;
    beats[d.beat] += 1;
  }

  const totalStories = 1 + GRID_CARDS.length + DIGEST_ROWS.length;
  const maxBeatCount = Math.max(...Object.values(beats));
  const maxBeatPct = Number(((maxBeatCount / totalStories) * 100).toFixed(1));

  // Enforce matrix invariants hard
  for (const r of REGION_LIST) {
    if (regions[r] < 2) throw new Error(`Matrix violation: region ${r} has ${regions[r]} < 2`);
  }
  for (const b of BEAT_LIST) {
    if (beats[b] < 3) throw new Error(`Matrix violation: beat ${b} has ${beats[b]} < 3`);
  }
  if (maxBeatPct > 20.0) {
    throw new Error(`Matrix violation: max beat ${maxBeatPct}% > 20.0%`);
  }

  return {
    totalStories,
    sceneCount: 1 + GRID_CARDS.length,
    digestCount: DIGEST_ROWS.length,
    regions,
    beats,
    maxBeatCount,
    maxBeatPct,
    badges,
  };
}

// ============================================================================
// HTML DOCUMENT BUILDER (LOCAL file:// FONTS, ZERO NETWORK, ZERO RANDOM)
// ============================================================================

function buildHtml(stats: MatrixStats, mapSvg: string): string {
  const fontUrl = (name: string) => pathToFileURL(path.join(__dirname, "fonts", name)).href;

  const seatBlocks = [
    ...Array.from({ length: 11 }, () => `<span class="sb kmt"></span>`),
    `<span class="sb ind"></span>`,
    ...Array.from({ length: 10 }, () => `<span class="sb dpp"></span>`),
  ].join("");

  const gridHtml = GRID_CARDS.map((card) => {
    const bStyle = BADGE_STYLE[card.badge];
    const timeCls = card.timeIsUtc ? "card-time utc" : "card-time";
    return `<article class="g-card" data-num="${card.num}">
      <div class="g-art">${card.svg}</div>
      <div class="g-content">
        <h3 class="g-hl" data-num="${card.num}">${escHtml(card.headline)}</h3>
        <p class="g-body">${escHtml(card.body)}</p>
        <p class="g-stat"><span class="stat-lead">${escHtml(card.statLead)}</span> ${escHtml(card.statDetail)}</p>
        <div class="g-foot">
          <div class="g-meta"><span class="${timeCls}">${escHtml(card.timeStamp)}</span><span class="meta-dot"> · </span><span class="g-src">${escHtml(card.source)}</span></div>
          <span class="tier-pill" style="background:${bStyle.bg};color:${bStyle.fg}">${card.badge}</span>
        </div>
      </div>
    </article>`;
  }).join("\n");

  const renderDigestCol = (items: DigestRowItem[]) =>
    items
      .map((item) => {
        const utcHtml = item.utcBadge
          ? `<span class="d-utc" data-key="${item.checkKey || ""}">${escHtml(item.utcBadge)}</span>`
          : "";
        return `<li class="d-row" data-num="${item.num}" data-key="${item.checkKey || ""}">
          <span class="d-num">${item.num}</span><span class="d-text"><strong class="d-place">${escHtml(item.place)}</strong> ${escHtml(item.summary)} <span class="d-out">${escHtml(item.outlet)}</span>${utcHtml}</span>
        </li>`;
      })
      .join("\n");

  const leftDigest = DIGEST_ROWS.slice(0, 15);
  const rightDigest = DIGEST_ROWS.slice(15);

  const badgeLegendHtml = (["OFFICIAL", "CONFIRMED", "REPORTED", "CLAIM"] as BadgeTier[])
    .map((tier) => {
      const s = BADGE_STYLE[tier];
      return `<span class="leg-item"><span class="leg-pill" style="background:${s.bg};color:${s.fg}">${tier}</span> <strong>${stats.badges[tier]}</strong> : ${s.desc}</span>`;
    })
    .join("");

  const heroBadge = BADGE_STYLE[HERO_STORY.badge];

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  @font-face {
    font-family: 'Noto Serif Local';
    src: url('${fontUrl("NotoSerif-Regular.ttf")}') format('truetype');
    font-weight: 400;
    font-style: normal;
  }
  @font-face {
    font-family: 'Noto Serif Local';
    src: url('${fontUrl("NotoSerif-Bold.ttf")}') format('truetype');
    font-weight: 700;
    font-style: normal;
  }
  @font-face {
    font-family: 'Noto Sans Local';
    src: url('${fontUrl("NotoSans-Regular.ttf")}') format('truetype');
    font-weight: 400;
    font-style: normal;
  }
  @font-face {
    font-family: 'Noto Sans Local';
    src: url('${fontUrl("NotoSans-Bold.ttf")}') format('truetype');
    font-weight: 700;
    font-style: normal;
  }

  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1024px;
    height: 1024px;
    overflow: hidden;
    background: #F6F2E8;
    color: #070B14;
    font-family: 'Noto Sans Local', sans-serif;
    font-synthesis: none;
  }
  .page {
    width: 1024px;
    height: 1024px;
    padding: 3px 12px 2px 12px;
    display: flex;
    flex-direction: column;
  }

  /* Band 1: Nameplate */
  .nameplate {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    border-bottom: 2px solid #0F172A;
    padding-bottom: 1.5px;
  }
  .brand {
    font-family: 'Noto Serif Local', serif;
    font-size: 21.5px;
    font-weight: 700;
    letter-spacing: 0.02em;
    color: #070B14;
    line-height: 1.02;
  }
  .edition-meta {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: #1E293B;
  }

  /* Band 2: Giant Date + Crimson Deck */
  .date-band {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 1px;
  }
  .date-rule {
    flex: 1;
    height: 4px;
    border-top: 1.5px solid #0F172A;
    border-bottom: 1px solid #0F172A;
  }
  .date-title {
    font-family: 'Noto Serif Local', serif;
    font-size: 32px;
    font-weight: 700;
    line-height: 1.02;
    letter-spacing: 0.015em;
    color: #070B14;
    white-space: nowrap;
  }
  .deck {
    text-align: center;
    font-family: 'Noto Serif Local', serif;
    font-size: 12.6px;
    font-weight: 700;
    color: #991B1B;
    line-height: 1.12;
    margin-top: 0;
  }

  /* Band 3: UTC Strip */
  .utc-strip {
    display: flex;
    align-items: center;
    background: #EBE4D4;
    border-top: 1px solid #C8C0B2;
    border-bottom: 1px solid #C8C0B2;
    margin-top: 2px;
    height: 18px;
  }
  .utc-tag {
    background: #991B1B;
    color: #FFFFFF;
    font-size: 9.6px;
    font-weight: 700;
    letter-spacing: 0.04em;
    padding: 0 7px;
    height: 100%;
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }
  .utc-items {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: space-around;
    padding: 0 6px;
    font-size: 12px;
    color: #0F172A;
    white-space: nowrap;
  }
  .utc-items b { color: #991B1B; font-weight: 700; }
  .utc-sep { color: #94A3B8; font-weight: 700; }

  /* Band 4: Hero + Coordinate Map */
  .hero-band {
    display: grid;
    grid-template-columns: 672px 320px;
    gap: 8px;
    margin-top: 2px;
    height: 156px;
    flex-shrink: 0;
  }
  .hero-card {
    background: #FFFDF8;
    border: 1px solid #C8C0B2;
    display: grid;
    grid-template-columns: 256px 1fr;
    gap: 10px;
    padding: 1px 10px 1px 1px;
    overflow: hidden;
  }
  .hero-art {
    width: 256px;
    height: 152px;
    overflow: hidden;
  }
  .hero-art svg { display: block; width: 256px; height: 152px; }
  .hero-copy {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 1px 0 1px 0;
    min-width: 0;
    overflow: hidden;
  }
  .hero-kicker-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
  }
  .hero-kicker {
    font-size: 9.8px;
    font-weight: 700;
    color: #991B1B;
    letter-spacing: 0.02em;
  }
  .hero-kicker span { color: #1E293B; }
  .hero-hl {
    font-family: 'Noto Serif Local', serif;
    font-size: 43.2px;
    font-weight: 700;
    line-height: 0.90;
    color: #070B14;
    letter-spacing: -0.002em;
    margin: 0;
    flex-shrink: 0;
  }
  .hero-hl .hl-line {
    display: inline-block;
    white-space: nowrap;
  }
  #hero-l2 {
    letter-spacing: 0.038em;
    word-spacing: 0.10em;
  }
  .seat-meta {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    font-size: 9.6px;
    font-weight: 700;
    color: #1E293B;
    line-height: 1.05;
    flex-shrink: 0;
  }
  .seat-meta .kmt-t { color: #1D4ED8; }
  .seat-meta .dpp-t { color: #15803D; }
  .seat-bar {
    display: grid;
    grid-template-columns: repeat(22, 1fr);
    gap: 2px;
    height: 5px;
    flex-shrink: 0;
  }
  .sb { display: block; border-radius: 1px; }
  .sb.kmt { background: #1D4ED8; }
  .sb.ind { background: #64748B; }
  .sb.dpp { background: #15803D; }
  .vote-bar {
    display: flex;
    height: 19px;
    border-radius: 2px;
    overflow: hidden;
    font-size: 12px;
    font-weight: 700;
    color: #FFFFFF;
    line-height: 19px;
    flex-shrink: 0;
  }
  .vb-kmt {
    width: 54%;
    background: #1D4ED8;
    padding-left: 7px;
  }
  .vb-dpp {
    width: 46%;
    background: #15803D;
    text-align: right;
    padding-right: 7px;
  }
  .hero-body {
    font-size: 12.8px;
    line-height: 1.12;
    color: #000000;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .hero-stat-row {
    font-size: 10.2px;
    line-height: 1.14;
    color: #0F172A;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .hero-stat-row .stat-lead { color: #991B1B; font-weight: 700; }
  .hero-src { font-size: 9.4px; font-weight: 700; color: #334155; }

  /* Map Card */
  .map-card {
    background: #FFFDF8;
    border: 1px solid #C8C0B2;
    padding: 2px 4px 2px 4px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    overflow: hidden;
  }
  .map-hdr {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    border-bottom: 1px solid #D6CFC1;
    padding-bottom: 1px;
  }
  .map-title { font-size: 10px; font-weight: 700; color: #991B1B; letter-spacing: 0.03em; }
  .map-sub { font-size: 8.6px; font-weight: 700; color: #334155; }
  .map-wrap { width: 310px; height: 108px; overflow: hidden; border: 0.8px solid #CBD5E1; flex-shrink: 0; }
  .map-wrap svg { display: block; width: 310px; height: 108px; }
  .map-key {
    font-size: 9.2px;
    line-height: 1.18;
    color: #0F172A;
    padding-top: 1px;
  }
  .map-key b { color: #991B1B; font-weight: 700; }

  /* Band 5: World Picture Desk (3x3 = 9 Cards, 13.0px Hinted Body!) */
  .sec-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 2px;
    margin-bottom: 1.5px;
    border-bottom: 1.4px solid #991B1B;
    padding-bottom: 0.5px;
    flex-shrink: 0;
  }
  .sec-title {
    font-size: 10.2px;
    font-weight: 700;
    color: #991B1B;
    letter-spacing: 0.05em;
  }
  .sec-note {
    font-size: 9.2px;
    font-weight: 700;
    color: #334155;
    letter-spacing: 0.02em;
  }
  .grid-desk {
    display: grid;
    grid-template-columns: repeat(3, 328px);
    grid-template-rows: repeat(3, 140px);
    gap: 3.5px 8px;
    flex-shrink: 0;
  }
  .g-card {
    background: #FFFDF8;
    border: 1px solid #C8C0B2;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .g-art {
    width: 326px;
    height: 38px;
    flex-shrink: 0;
    border-bottom: 1px solid #1E293B;
    overflow: hidden;
  }
  .g-art svg { display: block; width: 326px; height: 38px; }
  .g-content {
    flex: 1;
    padding: 2px 7px 2px 7px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    overflow: hidden;
  }
  .g-hl {
    font-family: 'Noto Serif Local', serif;
    font-size: 17.6px;
    font-weight: 700;
    line-height: 1.06;
    color: #070B14;
    letter-spacing: -0.012em;
    white-space: nowrap;
  }
  .g-body {
    font-family: 'Noto Sans Local', sans-serif;
    font-size: 13px;
    font-weight: 400;
    line-height: 1.15;
    color: #070B14;
    letter-spacing: 0;
  }
  .g-stat {
    font-family: 'Noto Sans Local', sans-serif;
    font-size: 12.6px;
    font-weight: 400;
    line-height: 1.14;
    color: #070B14;
    letter-spacing: 0;
  }
  .g-stat .stat-lead {
    color: #991B1B;
    font-weight: 700;
  }
  .g-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-top: 0.7px solid #E2DBD0;
    padding-top: 1.5px;
    gap: 4px;
  }
  .g-meta {
    font-size: 9.8px;
    font-weight: 700;
    color: #1E293B;
    white-space: nowrap;
    overflow: hidden;
  }
  .card-time { color: #334155; }
  .card-time.utc { color: #991B1B; }
  .meta-dot { color: #64748B; }
  .g-src { color: #1E293B; }
  .tier-pill {
    font-size: 8.1px;
    font-weight: 700;
    letter-spacing: 0.04em;
    padding: 1.2px 5px;
    border-radius: 2px;
    line-height: 1.15;
    flex-shrink: 0;
  }

  /* Band 6: Digest (29 More Stories, 15+14, 13.8px Hinted Body + 13.0px Single Outlets) */
  .digest-wrap {
    background: #FFFDF8;
    border: 1px solid #C8C0B2;
    padding: 2px 6px 2px 6px;
    height: 263px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    overflow: hidden;
    flex-shrink: 0;
  }
  .d-col {
    list-style: none;
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    min-width: 0;
    height: 100%;
  }
  .d-col.right {
    border-left: 1px solid #D6CFC1;
    padding-left: 8px;
  }
  .d-row {
    display: flex;
    align-items: baseline;
    gap: 4px;
    height: 17.07px;
    line-height: 17.07px;
    white-space: nowrap;
    overflow: hidden;
  }
  .d-num {
    font-size: 13px;
    font-weight: 700;
    color: #991B1B;
    min-width: 17px;
    text-align: right;
    flex-shrink: 0;
  }
  .d-text {
    font-size: 13.8px;
    font-weight: 400;
    color: #000000;
    letter-spacing: 0;
  }
  .d-place {
    font-size: 13.8px;
    font-weight: 700;
    color: #000000;
  }
  .d-out {
    font-size: 13px;
    font-weight: 700;
    color: #0F172A;
    margin-left: 3px;
  }
  .d-utc {
    display: inline-block;
    font-size: 11px;
    font-weight: 700;
    color: #8B1111;
    background: #FFF5F5;
    border: 1px solid #D49291;
    border-radius: 2px;
    padding: 0 4px;
    line-height: 13px;
    margin-left: 13px;
    vertical-align: 0.5px;
  }

  /* Band 7: 1-Line DATE CHECK + Colophon Footer */
  .datecheck-bar {
    display: flex;
    align-items: center;
    gap: 7px;
    margin-top: 2px;
    background: #FFFDF8;
    border-top: 1.5px solid #0F172A;
    border-bottom: 1px solid #C8C0B2;
    padding: 0 6px;
    height: 20px;
    overflow: hidden;
    flex-shrink: 0;
  }
  .dc-pill {
    background: #991B1B;
    color: #FFFFFF;
    font-size: 9.2px;
    font-weight: 700;
    letter-spacing: 0.04em;
    padding: 1.2px 5px;
    border-radius: 2px;
    flex-shrink: 0;
  }
  .dc-text {
    font-size: 12px;
    line-height: 1.12;
    color: #000000;
    letter-spacing: 0;
    white-space: nowrap;
  }
  .dc-text b { font-weight: 700; color: #070B14; }
  .dc-cutoff { font-weight: 700; color: #991B1B; }

  .footer {
    margin-top: 2px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 10px;
    color: #0F172A;
    height: 15px;
    flex-shrink: 0;
  }
  .footer-left { font-weight: 700; }
  .footer-left span { font-family: 'Noto Serif Local', serif; font-weight: 400; color: #334155; }
  .footer-right {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 9.5px;
  }
  .leg-item { display: inline-flex; align-items: center; gap: 3px; }
  .leg-pill {
    font-size: 8px;
    font-weight: 700;
    padding: 1px 4px;
    border-radius: 2px;
    letter-spacing: 0.03em;
  }
</style>
</head>
<body>
<div class="page">
  <header class="nameplate">
    <div class="brand">THE SATURDAY WORLD</div>
    <div class="edition-meta">${stats.totalStories} STORIES · ${REGION_LIST.length} REGIONS · ${stats.sceneCount} SCENES</div>
  </header>

  <div class="date-band">
    <div class="date-rule"></div>
    <h1 class="date-title">SATURDAY 28 NOVEMBER 2026</h1>
    <div class="date-rule"></div>
  </div>
  <div class="deck">KMT retains Taipei as nuclear revival passes · Afghan school blast kills 10 · Liberals end Labor rule in Victoria</div>

  <div class="utc-strip">
    <div class="utc-tag">SATURDAY UTC</div>
    <div class="utc-items">
      <span><b>~05:30</b> Kunar blast</span><span class="utc-sep">·</span>
      <span><b>08:00</b> Taiwan polls close</span><span class="utc-sep">·</span>
      <span><b>09:30</b> Victoria concession</span><span class="utc-sep">·</span>
      <span><b>13:30</b> Macy's parade</span><span class="utc-sep">·</span>
      <span><b>17:30</b> LA quake</span><span class="utc-sep">·</span>
      <span><b>20:00</b> Libertadores kick-off</span>
    </div>
  </div>

  <section class="hero-band">
    <article class="hero-card">
      <div class="hero-art">${svgHeroTaiwan()}</div>
      <div class="hero-copy">
        <div class="hero-kicker-row">
          <div class="hero-kicker">E. ASIA · POLITICS · <span>${escHtml(HERO_STORY.utcLabel)}</span></div>
          <span class="tier-pill" style="background:${heroBadge.bg};color:${heroBadge.fg}">${HERO_STORY.badge}</span>
        </div>
        <h2 class="hero-hl">
          <span class="hl-line" id="hero-l1">${escHtml(HERO_STORY.headlineLine1)}</span><br/>
          <span class="hl-line" id="hero-l2">${escHtml(HERO_STORY.headlineLine2)}</span>
        </h2>
        <div class="seat-meta">
          <span>22 RACES · UNOFFICIAL COUNT</span>
          <span><span class="kmt-t">KMT 11</span> · Indep. 1 · <span class="dpp-t">DPP 10</span></span>
        </div>
        <div class="seat-bar">${seatBlocks}</div>
        <div class="vote-bar">
          <div class="vb-kmt">Chiang (KMT) 53.7%</div>
          <div class="vb-dpp">Shen (DPP) 45.7%</div>
        </div>
        <div class="hero-body">Nuclear revival passes (~62%); 33 PLA aircraft, 8 ships tracked.</div>
        <div class="hero-stat-row">
          <span class="stat-lead">DPP doubles 2022 tally:</span> Flips Taichung; nuclear ban ends · <span class="hero-src">${escHtml(HERO_STORY.source)}</span>
        </div>
      </div>
    </article>

    <aside class="map-card">
      <div class="map-hdr">
        <span class="map-title">WHERE IT HAPPENED</span>
        <span class="map-sub">${stats.sceneCount} SCENES · COORD PINS</span>
      </div>
      <div class="map-wrap">${mapSvg}</div>
      <div class="map-key">
        <div><b>1</b> Taipei · <b>2</b> Kunar · <b>3</b> Melbourne · <b>4</b> Moe Bye · <b>5</b> Moscow</div>
        <div><b>6</b> Falklands · <b>7</b> Tbilisi · <b>8</b> Crete · <b>9</b> E. Cape · <b>10</b> New York</div>
      </div>
    </aside>
  </section>

  <div class="sec-bar">
    <span class="sec-title">WORLD PICTURE DESK</span>
    <span class="sec-note">9 ILLUSTRATED SCENES · ALL DATED SAT 28 NOV UTC</span>
  </div>
  <section class="grid-desk">
    ${gridHtml}
  </section>

  <div class="sec-bar">
    <span class="sec-title">ALSO ON SATURDAY — ${stats.digestCount} MORE STORIES</span>
    <span class="sec-note">ALL ${stats.totalStories} STORIES DATED SAT 28 NOV UTC · PRIMARY OUTLETS CITED · VERIFIED UTC TIMES</span>
  </div>
  <section class="digest-wrap">
    <ul class="d-col left">${renderDigestCol(leftDigest)}</ul>
    <ul class="d-col right">${renderDigestCol(rightDigest)}</ul>
  </section>

  <div class="datecheck-bar">
    <span class="dc-pill">DATE CHECK</span>
    <div class="dc-text" id="dc-text"><b>14 excluded:</b> <b>Fri 27</b> Germany, Peru, Kenya; <b>Thu 26</b> Pacific Archer, Gaza; <b>Sun 29</b> Spain, Davis Cup; <b>Mon 30</b> SpaceX; +6 pre-28. <span class="dc-cutoff">Cutoff: end Sat 28 Nov UTC.</span></div>
  </div>

  <footer class="footer">
    <div class="footer-left">${stats.totalStories} stories · ${REGION_LIST.length} regions · ${BEAT_LIST.length} beats · ${stats.sceneCount} scenes · <span>All art drawn for this edition</span></div>
    <div class="footer-right">${badgeLegendHtml}</div>
  </footer>
</div>
</body>
</html>`;
}

// ============================================================================
// HEADLESS CHROMIUM CDP DRIVER (ZERO EXTERNAL DEPS)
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

function httpGetJson(url: string): Promise<any> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (d) => chunks.push(d));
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
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private eventWaiters = new Map<string, Array<(p: any) => void>>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (typeof msg.id === "number") {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(`CDP error ${msg.error.code}: ${msg.error.message}`));
          else p.resolve(msg.result);
        }
      } else if (msg.method) {
        const list = this.eventWaiters.get(msg.method);
        if (list && list.length > 0) {
          this.eventWaiters.delete(msg.method);
          for (const fn of list) fn(msg.params);
        }
      }
    });
  }

  static connect(wsUrl: string): Promise<CdpSession> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      ws.addEventListener("open", () => resolve(new CdpSession(ws)));
      ws.addEventListener("error", (e) => reject(new Error(`WebSocket connect error: ${String(e)}`)));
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
  fonts: string[];
  heroColW: number;
  heroL1W: number;
  heroL2W: number;
  heroL1Pct: number;
  heroL2Pct: number;
  heroHlPx: number;
  heroBodyPx: number;
  gridBodyPx: number;
  gridStatPx: number;
  gridHlPx: number;
  gridHlAudit: Array<{ num: number; w: number; maxW: number; pct: number; lines: number }>;
  digestBodyPx: number;
  digestPlacePx: number;
  digestOutletPx: number;
  dateCheckPx: number;
  dateCheckLines: number;
  dateCheckW: number;
  dateCheckMaxW: number;
  utcGaps: Record<string, { gap: number; sameRow: boolean }>;
  digestOverflows: number[];
  clipped: string[];
  artMaxErr: number;
  footerBottom: number;
  pageOverflow: number;
  bannedHits: number;
}

async function renderViaChromium(htmlPath: string): Promise<{ pngBuf: Buffer; dom: DomAuditResult }> {
  const chrome = findChromeBinary();
  const isHeadlessShell = chrome.includes("headless-shell");
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "ni28-prof-"));

  const args = [
    ...(isHeadlessShell ? [] : ["--headless=new"]),
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--hide-scrollbars",
    "--font-render-hinting=full",
    "--disable-lcd-text",
    "--disable-background-networking",
    "--disable-default-apps",
    "--disable-extensions",
    "--disable-sync",
    "--no-first-run",
    "--remote-debugging-port=0",
    `--user-data-dir=${profileDir}`,
    "about:blank",
  ];

  const proc = spawn(chrome, args, { stdio: ["ignore", "pipe", "pipe"] });
  let stderrText = "";

  try {
    const wsBrowserUrl = await new Promise<string>((resolve, reject) => {
      const onChunk = (chunk: Buffer) => {
        stderrText += chunk.toString("utf8");
        const m = stderrText.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) resolve(m[1]);
      };
      proc.stderr.on("data", onChunk);
      proc.on("exit", (code) => reject(new Error(`Chrome exited early (${code}): ${stderrText}`)));
    });

    const parsed = new URL(wsBrowserUrl);
    const listUrl = `http://${parsed.host}/json/list`;
    let pageWs = "";
    for (let attempt = 0; attempt < 25; attempt++) {
      const targets = await httpGetJson(listUrl);
      const pageTarget = targets.find((t: any) => t.type === "page" && t.webSocketDebuggerUrl);
      if (pageTarget) {
        pageWs = pageTarget.webSocketDebuggerUrl;
        break;
      }
      await new Promise((r) => setTimeout(r, 80));
    }
    if (!pageWs) throw new Error("Could not find page target in Chromium DevTools");

    const cdp = await CdpSession.connect(pageWs);
    try {
      await cdp.send("Page.enable");
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: PAGE_W,
        height: PAGE_H,
        deviceScaleFactor: 1,
        mobile: false,
      });

      const loadDone = cdp.waitForEvent("Page.loadEventFired");
      await cdp.send("Page.navigate", { url: pathToFileURL(htmlPath).href });
      await loadDone;

      const evalExpr = `(async () => {
        await document.fonts.ready;
        const fonts = [...document.fonts].map(f => f.family.replace(/['"]/g, '') + ':' + f.weight + ':' + f.status);
        const heroCopy = document.querySelector('.hero-copy');
        const heroColW = heroCopy.clientWidth;
        const l1 = document.getElementById('hero-l1');
        const l2 = document.getElementById('hero-l2');
        const heroL1W = Number(l1.getBoundingClientRect().width.toFixed(1));
        const heroL2W = Number(l2.getBoundingClientRect().width.toFixed(1));
        const heroHlPx = parseFloat(getComputedStyle(document.querySelector('.hero-hl')).fontSize);
        const heroBodyPx = parseFloat(getComputedStyle(document.querySelector('.hero-body')).fontSize);
        const gridBodyPx = parseFloat(getComputedStyle(document.querySelector('.g-body')).fontSize);
        const gridStatPx = parseFloat(getComputedStyle(document.querySelector('.g-stat')).fontSize);
        const gridHlPx = parseFloat(getComputedStyle(document.querySelector('.g-hl')).fontSize);
        const digestBodyPx = parseFloat(getComputedStyle(document.querySelector('.d-text')).fontSize);
        const digestPlacePx = parseFloat(getComputedStyle(document.querySelector('.d-place')).fontSize);
        const digestOutletPx = parseFloat(getComputedStyle(document.querySelector('.d-out')).fontSize);

        const dcEl = document.getElementById('dc-text');
        const dcBar = document.querySelector('.datecheck-bar');
        const dcPill = document.querySelector('.dc-pill');
        const dcRect = dcEl.getBoundingClientRect();
        const dcRange = document.createRange();
        dcRange.selectNodeContents(dcEl);
        const dcYs = new Set([...dcRange.getClientRects()].filter(r => r.width > 1 && r.height > 1).map(r => Math.round(r.top)));
        const dcLines = dcYs.size;
        const dateCheckPx = parseFloat(getComputedStyle(dcEl).fontSize);
        const dateCheckW = Number(dcRect.width.toFixed(1));
        const dateCheckMaxW = Number((dcBar.clientWidth - dcPill.getBoundingClientRect().width - 20).toFixed(1));

        const gridHlAudit = [...document.querySelectorAll('.g-hl')].map(el => {
          const parent = el.parentElement;
          const maxW = parent.clientWidth - 14;
          const r = document.createRange();
          r.selectNodeContents(el);
          const rects = [...r.getClientRects()];
          const w = rects.reduce((m, rc) => Math.max(m, rc.width), 0);
          return {
            num: Number(el.dataset.num),
            w: Number(w.toFixed(1)),
            maxW: Number(maxW.toFixed(1)),
            pct: Number(((w / maxW) * 100).toFixed(1)),
            lines: new Set(rects.map(rc => Math.round(rc.top))).size
          };
        });

        const clipped = [];
        for (const el of document.querySelectorAll('.hero-copy, .g-card, .g-content, .digest-wrap, .datecheck-bar, .map-card')) {
          if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) {
            clipped.push((el.className || el.tagName) + '#' + (el.dataset.num || '') + '(' + el.scrollWidth + 'x' + el.scrollHeight + '>' + el.clientWidth + 'x' + el.clientHeight + ')');
          }
        }
        const voteBarH = document.querySelector('.vote-bar').getBoundingClientRect().height;
        if (voteBarH < 18.5) clipped.push('vote-bar(h=' + voteBarH.toFixed(1) + ')');
        const digWrapRect = document.querySelector('.digest-wrap').getBoundingClientRect();
        for (const row of document.querySelectorAll('.d-row')) {
          const rr = row.getBoundingClientRect();
          if (rr.bottom > digWrapRect.bottom - 1) clipped.push('d-row-bot#' + row.dataset.num);
        }
        const digestOverflows = [];
        for (const row of document.querySelectorAll('.d-row')) {
          if (row.scrollWidth > row.clientWidth + 1) {
            digestOverflows.push(Number(row.dataset.num));
          }
        }

        const utcGaps = {};
        for (const badge of document.querySelectorAll('.d-utc')) {
          const key = badge.dataset.key;
          const row = badge.closest('.d-row');
          const out = row.querySelector('.d-out');
          const br = badge.getBoundingClientRect();
          const or = out.getBoundingClientRect();
          const gap = Number((br.left - or.right).toFixed(1));
          const sameRow = Math.abs((br.top + br.height / 2) - (or.top + or.height / 2)) < 5;
          utcGaps[key] = { gap, sameRow };
        }

        let artMaxErr = 0;
        for (const svg of document.querySelectorAll('svg.scene-svg')) {
          const vb = svg.viewBox.baseVal;
          const rc = svg.getBoundingClientRect();
          const err = Math.abs((rc.width / rc.height) - (vb.width / vb.height));
          if (err > artMaxErr) artMaxErr = err;
        }

        const footer = document.querySelector('.footer');
        const footerBottom = Number(footer.getBoundingClientRect().bottom.toFixed(1));
        const page = document.querySelector('.page');
        const pageOverflow = Math.max(0, page.scrollHeight - page.clientHeight, page.scrollWidth - page.clientWidth);
        const forbidden = String.fromCharCode(74, 85, 68, 71, 69);
        const textUp = (document.body.innerText || '').toUpperCase();
        const bannedHits = textUp.split(forbidden).length - 1;

        return {
          fonts,
          heroColW,
          heroL1W,
          heroL2W,
          heroL1Pct: Number(((heroL1W / heroColW) * 100).toFixed(1)),
          heroL2Pct: Number(((heroL2W / heroColW) * 100).toFixed(1)),
          heroHlPx,
          heroBodyPx,
          gridBodyPx,
          gridStatPx,
          gridHlPx,
          gridHlAudit,
          digestBodyPx,
          digestPlacePx,
          digestOutletPx,
          dateCheckPx,
          dateCheckLines: dcLines,
          dateCheckW,
          dateCheckMaxW,
          utcGaps,
          digestOverflows,
          clipped,
          artMaxErr: Number(artMaxErr.toFixed(4)),
          footerBottom,
          pageOverflow,
          bannedHits
        };
      })()`;

      const evalRes = await cdp.send("Runtime.evaluate", {
        expression: evalExpr,
        awaitPromise: true,
        returnByValue: true,
      });
      if (evalRes.exceptionDetails) {
        throw new Error(`DOM eval error: ${JSON.stringify(evalRes.exceptionDetails)}`);
      }
      const dom = evalRes.result.value as DomAuditResult;

      const shot = await cdp.send("Page.captureScreenshot", {
        format: "png",
        fromSurface: true,
      });
      const pngBuf = Buffer.from(shot.data, "base64");
      return { pngBuf, dom };
    } finally {
      cdp.close();
    }
  } finally {
    proc.kill("SIGKILL");
    fs.rmSync(profileDir, { recursive: true, force: true });
  }
}

// ============================================================================
// PURE NODE STDLIB PNG DECODER & DETERMINISTIC RGB8 RE-ENCODER (COLOR TYPE 2)
// ============================================================================

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, "ascii");
  data.copy(out, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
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

function decodePngToRgb(png: Buffer): { width: number; height: number; rgb: Uint8Array } {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!png.subarray(0, 8).equals(sig)) throw new Error("Invalid PNG magic from Chromium");

  let off = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idats: Buffer[] = [];

  while (off < png.length) {
    const len = png.readUInt32BE(off);
    const type = png.subarray(off + 4, off + 8).toString("ascii");
    const body = png.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      bitDepth = body[8];
      colorType = body[9];
    } else if (type === "IDAT") {
      idats.push(body);
    } else if (type === "IEND") {
      break;
    }
    off += 12 + len;
  }

  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported Chromium PNG format: bitDepth=${bitDepth}, colorType=${colorType}`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idats));
  const recon = new Uint8Array(height * stride);

  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    const ftype = raw[rowOff];
    const dstOff = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[rowOff + 1 + x];
      const a = x >= bpp ? recon[dstOff + x - bpp] : 0;
      const b = y > 0 ? recon[dstOff - stride + x] : 0;
      const c = x >= bpp && y > 0 ? recon[dstOff - stride + x - bpp] : 0;
      let u = val;
      if (ftype === 1) u = (val + a) & 0xff;
      else if (ftype === 2) u = (val + b) & 0xff;
      else if (ftype === 3) u = (val + ((a + b) >> 1)) & 0xff;
      else if (ftype === 4) u = (val + paeth(a, b, c)) & 0xff;
      recon[dstOff + x] = u;
    }
  }

  const rgb = new Uint8Array(width * height * 3);
  if (bpp === 3) {
    rgb.set(recon);
  } else {
    for (let i = 0, j = 0; i < width * height; i++, j += 3) {
      const k = i * 4;
      rgb[j] = recon[k];
      rgb[j + 1] = recon[k + 1];
      rgb[j + 2] = recon[k + 2];
    }
  }
  return { width, height, rgb };
}

function quantizeRgb(src: Uint8Array, step: number): Uint8Array {
  if (step <= 1) return src;
  const out = new Uint8Array(src.length);
  for (let i = 0; i < src.length; i++) {
    const v = src[i];
    if (v <= 8 || v >= 247) {
      out[i] = v;
    } else {
      const q = Math.round(v / step) * step;
      out[i] = q > 255 ? 255 : q;
    }
  }
  return out;
}

function encodeRgbPng(width: number, height: number, rgb: Uint8Array): { png: Buffer; filterName: string } {
  const stride = width * 3;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 2; // Color Type 2: Truecolor RGB8
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const filterModes: Array<{ name: string; build: () => Buffer }> = [
    {
      name: "None",
      build: () => {
        const out = Buffer.alloc(height * (stride + 1));
        for (let y = 0; y < height; y++) {
          const ro = y * (stride + 1);
          out[ro] = 0;
          out.set(rgb.subarray(y * stride, (y + 1) * stride), ro + 1);
        }
        return out;
      },
    },
    {
      name: "Sub",
      build: () => {
        const out = Buffer.alloc(height * (stride + 1));
        for (let y = 0; y < height; y++) {
          const ro = y * (stride + 1);
          const so = y * stride;
          out[ro] = 1;
          for (let x = 0; x < stride; x++) {
            const a = x >= 3 ? rgb[so + x - 3] : 0;
            out[ro + 1 + x] = (rgb[so + x] - a) & 0xff;
          }
        }
        return out;
      },
    },
    {
      name: "Up",
      build: () => {
        const out = Buffer.alloc(height * (stride + 1));
        for (let y = 0; y < height; y++) {
          const ro = y * (stride + 1);
          const so = y * stride;
          out[ro] = 2;
          for (let x = 0; x < stride; x++) {
            const b = y > 0 ? rgb[so - stride + x] : 0;
            out[ro + 1 + x] = (rgb[so + x] - b) & 0xff;
          }
        }
        return out;
      },
    },
    {
      name: "Paeth",
      build: () => {
        const out = Buffer.alloc(height * (stride + 1));
        for (let y = 0; y < height; y++) {
          const ro = y * (stride + 1);
          const so = y * stride;
          out[ro] = 4;
          for (let x = 0; x < stride; x++) {
            const a = x >= 3 ? rgb[so + x - 3] : 0;
            const b = y > 0 ? rgb[so - stride + x] : 0;
            const c = x >= 3 && y > 0 ? rgb[so - stride + x - 3] : 0;
            out[ro + 1 + x] = (rgb[so + x] - paeth(a, b, c)) & 0xff;
          }
        }
        return out;
      },
    },
  ];

  let bestBuf: Buffer | null = null;
  let bestName = "";
  for (const mode of filterModes) {
    const filtered = mode.build();
    const idat = zlib.deflateSync(filtered, { level: 9, memLevel: 9 });
    const full = Buffer.concat([sig, makeChunk("IHDR", ihdr), makeChunk("IDAT", idat), makeChunk("IEND", Buffer.alloc(0))]);
    if (!bestBuf || full.length < bestBuf.length) {
      bestBuf = full;
      bestName = mode.name;
    }
  }
  return { png: bestBuf!, filterName: bestName };
}

async function run(): Promise<void> {
  const stats = computeMatrix();
  const { svg: mapSvg, audit: mapAudit } = buildWorldMapSvg();
  const html = buildHtml(stats, mapSvg);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ni28-rev19-"));
  const htmlPath = path.join(tmpDir, "edition.html");
  fs.writeFileSync(htmlPath, html, "utf8");

  let pngBuf: Buffer;
  let dom: DomAuditResult;
  try {
    const res = await renderViaChromium(htmlPath);
    pngBuf = res.pngBuf;
    dom = res.dom;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const decoded = decodePngToRgb(pngBuf);
  if (decoded.width !== PAGE_W || decoded.height !== PAGE_H) {
    throw new Error(`Unexpected screenshot dimensions: ${decoded.width}x${decoded.height}`);
  }

  // Deterministic RGB8 re-encode targeting 210–265 KB (no indexed color, zero noise)
  let chosenPng: Buffer | null = null;
  let chosenFilter = "";
  let chosenQ = 1;
  for (const q of [1, 4, 6, 8, 10, 12]) {
    const qRgb = quantizeRgb(decoded.rgb, q);
    const enc = encodeRgbPng(decoded.width, decoded.height, qRgb);
    chosenPng = enc.png;
    chosenFilter = enc.filterName;
    chosenQ = q;
    if (enc.png.length <= TARGET_MAX_BYTES) break;
  }

  const outPath = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, "entry.png");
  fs.writeFileSync(outPath, chosenPng!);
  const sha = crypto.createHash("sha256").update(chosenPng!).digest("hex");

  const regStr = REGION_LIST.map((r) => `${r}=${stats.regions[r]}`).join(" ");
  const beatStr = BEAT_LIST.map((b) => `${b}=${stats.beats[b]}`).join(" ");
  const hlStr = dom.gridHlAudit.map((h) => `#${h.num}:${h.pct}%(${h.lines}L)`).join(" ");
  const utcStr = Object.entries(dom.utcGaps)
    .map(([k, v]) => `${k}Gap=${v.gap}px(sameRow=${v.sameRow})`)
    .join(" ");

  console.log(`FONTS: ${dom.fonts.join(",")}`);
  console.log(
    `COUNTS: stories=${stats.totalStories} regions=${REGION_LIST.length} scenes=${stats.sceneCount} digest=${stats.digestCount} official=${stats.badges.OFFICIAL} confirmed=${stats.badges.CONFIRMED} reported=${stats.badges.REPORTED} claim=${stats.badges.CLAIM} clipped=${dom.clipped.length}`
  );
  console.log(`REGIONS: ${regStr}`);
  console.log(`BEATS: ${beatStr}`);
  console.log(
    `MATRIX: beats=${BEAT_LIST.length} maxBeat=${stats.maxBeatPct}% bytes=${chosenPng!.length} filter=${chosenFilter} qStep=${chosenQ} sha256=${sha}`
  );
  console.log(
    `MAP_AUDIT: pins=${mapAudit.pinCount} minDist=${mapAudit.minDist}px minEdge=${mapAudit.minEdge}px collisions=${mapAudit.collisions} clipped=${mapAudit.clipped}`
  );
  console.log(
    `TYPO_AUDIT: heroHl=${dom.heroL1W}px/${dom.heroColW}px(L1=${dom.heroL1Pct}% L2=${dom.heroL2Pct}% @${dom.heroHlPx}px) heroBody=${dom.heroBodyPx}px gridHl=${dom.gridHlPx}px gridBody=${dom.gridBodyPx}px gridStat=${dom.gridStatPx}px digestBody=${dom.digestBodyPx}px digestPlace=${dom.digestPlacePx}px digestOutlet=${dom.digestOutletPx}px dateCheck=${dom.dateCheckPx}px(${dom.dateCheckLines}L ${dom.dateCheckW}px/${dom.dateCheckMaxW}px)`
  );
  console.log(`GRID_HL_FILL: ${hlStr}`);
  console.log(`ART_ASPECT: maxErr=${dom.artMaxErr}`);
  console.log(
    `DOM_AUDIT: ${utcStr} digestOverflows=[${dom.digestOverflows.join(",")}] footerBottom=${dom.footerBottom}px pageOverflow=${dom.pageOverflow}px clipped=[${dom.clipped.join(",")}] banned=${dom.bannedHits}`
  );

  if (chosenPng!.length < TARGET_MIN_BYTES || chosenPng!.length > TARGET_MAX_BYTES) {
    console.log(`SIZE_NOTE: ${chosenPng!.length} bytes (target window ${TARGET_MIN_BYTES}-${TARGET_MAX_BYTES})`);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
