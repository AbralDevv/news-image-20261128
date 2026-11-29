/**
 * THE SATURDAY WORLD — Saturday, 28 November 2026 (rev19)
 * Deterministic stdlib-only PNG verifier & publisher for news-image-20261128.
 *
 * Pure Node 22+ standard library (node:fs, node:path, node:crypto, node:zlib, node:url).
 * Zero external runtime dependencies, zero network calls, zero runtime clock/randomness.
 *
 * Usage:
 *   MAKEFUN_OUTPUT_DIR=out node main.ts
 */

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import * as zlib from "node:zlib";

// ============================================================================
// EXPECTED ARTIFACT FINGERPRINT (REV19)
// ============================================================================

const EXPECTED_WIDTH = 1024;
const EXPECTED_HEIGHT = 1024;
const EXPECTED_BIT_DEPTH = 8;
const EXPECTED_COLOR_TYPE = 2; // Truecolor RGB8 (non-indexed)
const EXPECTED_INFLATE_BYTES = (1 + EXPECTED_WIDTH * 3) * EXPECTED_HEIGHT; // 3,146,752
const EXPECTED_BYTES = 299751;
const EXPECTED_SHA256 =
  "14ad09480d1338b71fb8c355f482ff24fa05af8dcf019763ec90dd599209c890";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// ============================================================================
// EDITION MATRIX MANIFEST (39 STORIES: 1 HERO + 9 GRID SCENES + 29 DIGEST)
// ============================================================================

type RegionKey =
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

type BeatKey =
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

type SceneTier = "OFFICIAL" | "CONFIRMED" | "REPORTED" | "CLAIM";

interface StoryEntry {
  readonly num: number;
  readonly slot: "hero" | "grid" | "digest";
  readonly region: RegionKey;
  readonly beat: BeatKey;
  readonly tier?: SceneTier;
  readonly label: string;
}

const EDITION_ROSTER: readonly StoryEntry[] = [
  // Hero (#1)
  { num: 1, slot: "hero", region: "E. ASIA", beat: "Politics", tier: "CONFIRMED", label: "Taipei 9-in-1 polls & Prop. 22" },

  // 3x3 Picture-Story Grid (#2-#10)
  { num: 2, slot: "grid", region: "S. ASIA", beat: "Disaster", tier: "CONFIRMED", label: "Kunar school blast" },
  { num: 3, slot: "grid", region: "OCEANIA", beat: "Politics", tier: "CONFIRMED", label: "Victoria Liberals win" },
  { num: 4, slot: "grid", region: "SE ASIA", beat: "Conflict", tier: "REPORTED", label: "Myanmar Moe Bye wedding strike" },
  { num: 5, slot: "grid", region: "E. EUR", beat: "Conflict", tier: "CLAIM", label: "Russia 1,246 drones claim" },
  { num: 6, slot: "grid", region: "LATAM", beat: "Economy", tier: "OFFICIAL", label: "ITLOS Falklands Sea Lion ruling" },
  { num: 7, slot: "grid", region: "E. EUR", beat: "Diplomacy", tier: "CONFIRMED", label: "Tbilisi pro-EU rally" },
  { num: 8, slot: "grid", region: "W. EUR", beat: "Disaster", tier: "CONFIRMED", label: "Crete & Gavdos migrant arrivals" },
  { num: 9, slot: "grid", region: "S.S. AFR", beat: "Culture", tier: "OFFICIAL", label: "South Africa state funeral" },
  { num: 10, slot: "grid", region: "N. AMER", beat: "Culture", tier: "CONFIRMED", label: "Macy's 100th parade in NYC" },

  // 2-Column 29-Story Digest (#11-#39)
  { num: 11, slot: "digest", region: "N. AFR", beat: "Politics", label: "Algeria local polls" },
  { num: 12, slot: "digest", region: "M. EAST", beat: "Conflict", label: "Saudi Houthi missile intercept" },
  { num: 13, slot: "digest", region: "S. ASIA", beat: "Tech", label: "Pakistan PM Tiangong orbit call" },
  { num: 14, slot: "digest", region: "SE ASIA", beat: "Health", label: "Jakarta robotic cardiac tower" },
  { num: 15, slot: "digest", region: "SE ASIA", beat: "Trade", label: "Thailand mining chemical export ban" },
  { num: 16, slot: "digest", region: "S.S. AFR", beat: "Health", label: "Somalia 1.4M kids polio drive" },
  { num: 17, slot: "digest", region: "W. EUR", beat: "Trade", label: "EU hybrid CO2 delay proposal" },
  { num: 18, slot: "digest", region: "E. ASIA", beat: "Tech", label: "South Korea 2.4GW AI data hub" },
  { num: 19, slot: "digest", region: "N. AMER", beat: "Disaster", label: "Los Angeles M5.0 quake" },
  { num: 20, slot: "digest", region: "LATAM", beat: "Climate", label: "Peru/Ecuador El Nino Piura floods" },
  { num: 21, slot: "digest", region: "E. EUR", beat: "Politics", label: "Tirana violent protests" },
  { num: 22, slot: "digest", region: "E. ASIA", beat: "Disaster", label: "Kamchatka deep M6.7 quake" },
  { num: 23, slot: "digest", region: "M. EAST", beat: "Economy", label: "Iran rial record low ~2.99M/$1" },
  { num: 24, slot: "digest", region: "GLOBAL", beat: "Health", label: "WHO measles warning S. & SE Asia" },
  { num: 25, slot: "digest", region: "SE ASIA", beat: "Climate", label: "KL floods & Thai 14-province alert" },
  { num: 26, slot: "digest", region: "SE ASIA", beat: "Trade", label: "Vietnam Mekong Smart Dry Port" },
  { num: 27, slot: "digest", region: "LATAM", beat: "Culture", label: "Palmeiras Copa Libertadores 4th title" },
  { num: 28, slot: "digest", region: "N. AFR", beat: "Diplomacy", label: "Sudan army chief accuses 4 states" },
  { num: 29, slot: "digest", region: "LATAM", beat: "Diplomacy", label: "Albanese exits Costa Rica after 50h bar" },
  { num: 30, slot: "digest", region: "OCEANIA", beat: "Climate", label: "Flinders Island bushfire 16,134 ha" },
  { num: 31, slot: "digest", region: "OCEANIA", beat: "Culture", label: "All Blacks beat England 26-8" },
  { num: 32, slot: "digest", region: "E. EUR", beat: "Economy", label: "Kyiv sanctions 67 firms & grid leaks ban" },
  { num: 33, slot: "digest", region: "GLOBAL", beat: "Culture", label: "Geneva chess Gukesh-Sindarov 2-2" },
  { num: 34, slot: "digest", region: "W. EUR", beat: "Tech", label: "UK DWP confirms cyberattack" },
  { num: 35, slot: "digest", region: "W. EUR", beat: "Economy", label: "Saab EUR 450M Ukraine Giraffe 1X radar order" },
  { num: 36, slot: "digest", region: "M. EAST", beat: "Politics", label: "Israel Netanyahu offers Eisenkot 1st PM term" },
  { num: 37, slot: "digest", region: "S. ASIA", beat: "Politics", label: "India Gandhi slams 850-seat delimitation bill" },
  { num: 38, slot: "digest", region: "S.S. AFR", beat: "Politics", label: "South Sudan extends voter registration 7 days" },
  { num: 39, slot: "digest", region: "N. AMER", beat: "Culture", label: "Canada beats Panama 4-0 for World Cup & Olympics" },
];

// ============================================================================
// PURE IEEE 802.3 CRC-32 TABLE & PNG STRUCTURAL VERIFIER
// ============================================================================

const CRC32_LUT = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let bit = 0; bit < 8; bit++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_LUT[i] = c >>> 0;
}

function computeCrc32(buf: Buffer, offset: number, length: number): number {
  let crc = 0xffffffff;
  const end = offset + length;
  for (let i = offset; i < end; i++) {
    crc = CRC32_LUT[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface PngAuditResult {
  readonly width: number;
  readonly height: number;
  readonly bitDepth: number;
  readonly colorType: number;
  readonly chunkTypes: readonly string[];
  readonly inflatedBytes: number;
  readonly fileBytes: number;
  readonly sha256: string;
}

function assertCondition(ok: boolean, message: string): void {
  if (!ok) {
    throw new Error(`VERIFICATION_FAILED: ${message}`);
  }
}

function verifyPngArtifact(pngData: Buffer): PngAuditResult {
  const fileBytes = pngData.length;
  assertCondition(
    fileBytes === EXPECTED_BYTES,
    `byte size mismatch: got ${fileBytes}, expected ${EXPECTED_BYTES}`
  );

  const sha256 = crypto.createHash("sha256").update(pngData).digest("hex");
  assertCondition(
    sha256 === EXPECTED_SHA256,
    `sha256 mismatch: got ${sha256}, expected ${EXPECTED_SHA256}`
  );

  assertCondition(
    fileBytes >= 33 && pngData.subarray(0, 8).equals(PNG_MAGIC),
    "invalid PNG signature magic bytes"
  );

  let cursor = 8;
  const chunkTypes: string[] = [];
  const idatSlices: Buffer[] = [];
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  let sawIend = false;

  while (cursor < fileBytes) {
    assertCondition(cursor + 12 <= fileBytes, `truncated chunk header at byte ${cursor}`);
    const chunkLen = pngData.readUInt32BE(cursor);
    const typeStart = cursor + 4;
    const dataStart = cursor + 8;
    const crcStart = dataStart + chunkLen;
    const nextCursor = crcStart + 4;

    assertCondition(nextCursor <= fileBytes, `chunk overflows EOF at byte ${cursor}`);

    const chunkType = pngData.subarray(typeStart, dataStart).toString("ascii");
    const recordedCrc = pngData.readUInt32BE(crcStart);
    const calculatedCrc = computeCrc32(pngData, typeStart, 4 + chunkLen);

    assertCondition(
      recordedCrc === calculatedCrc,
      `CRC-32 mismatch in ${chunkType} chunk: recorded=0x${recordedCrc.toString(16)} computed=0x${calculatedCrc.toString(16)}`
    );

    if (chunkTypes.length === 0) {
      assertCondition(chunkType === "IHDR", `first chunk must be IHDR, got ${chunkType}`);
      assertCondition(chunkLen === 13, `IHDR length must be 13, got ${chunkLen}`);
      width = pngData.readUInt32BE(dataStart);
      height = pngData.readUInt32BE(dataStart + 4);
      bitDepth = pngData[dataStart + 8];
      colorType = pngData[dataStart + 9];
      const compression = pngData[dataStart + 10];
      const filterMethod = pngData[dataStart + 11];
      const interlace = pngData[dataStart + 12];

      assertCondition(width === EXPECTED_WIDTH, `width ${width} !== ${EXPECTED_WIDTH}`);
      assertCondition(height === EXPECTED_HEIGHT, `height ${height} !== ${EXPECTED_HEIGHT}`);
      assertCondition(bitDepth === EXPECTED_BIT_DEPTH, `bitDepth ${bitDepth} !== ${EXPECTED_BIT_DEPTH}`);
      assertCondition(colorType === EXPECTED_COLOR_TYPE, `colorType ${colorType} !== ${EXPECTED_COLOR_TYPE} (RGB8)`);
      assertCondition(compression === 0, `unexpected compression method ${compression}`);
      assertCondition(filterMethod === 0, `unexpected filter method ${filterMethod}`);
      assertCondition(interlace === 0, `unexpected interlace method ${interlace}`);
    } else if (chunkType === "IDAT") {
      idatSlices.push(pngData.subarray(dataStart, crcStart));
    } else if (chunkType === "IEND") {
      assertCondition(chunkLen === 0, `IEND must have length 0, got ${chunkLen}`);
      sawIend = true;
      assertCondition(nextCursor === fileBytes, `unexpected ${fileBytes - nextCursor} trailing bytes after IEND`);
    }

    chunkTypes.push(chunkType);
    cursor = nextCursor;
  }

  assertCondition(sawIend, "missing IEND terminator chunk");
  assertCondition(idatSlices.length > 0, "missing IDAT image data chunk");

  const inflated = zlib.inflateSync(Buffer.concat(idatSlices));
  assertCondition(
    inflated.length === EXPECTED_INFLATE_BYTES,
    `IDAT inflate length ${inflated.length} !== ${EXPECTED_INFLATE_BYTES}`
  );

  return {
    width,
    height,
    bitDepth,
    colorType,
    chunkTypes,
    inflatedBytes: inflated.length,
    fileBytes,
    sha256,
  };
}

// ============================================================================
// EDITION MATRIX VERIFIER
// ============================================================================

interface MatrixAudit {
  readonly stories: number;
  readonly regions: number;
  readonly scenes: number;
  readonly digest: number;
  readonly beats: number;
  readonly maxBeatPct: number;
  readonly tiers: Record<SceneTier, number>;
}

function verifyEditionMatrix(roster: readonly StoryEntry[]): MatrixAudit {
  const regionMap = new Map<RegionKey, number>();
  const beatMap = new Map<BeatKey, number>();
  const tiers: Record<SceneTier, number> = {
    OFFICIAL: 0,
    CONFIRMED: 0,
    REPORTED: 0,
    CLAIM: 0,
  };

  let scenes = 0;
  let digest = 0;

  for (let i = 0; i < roster.length; i++) {
    const item = roster[i];
    assertCondition(item.num === i + 1, `non-sequential story number at index ${i}`);
    regionMap.set(item.region, (regionMap.get(item.region) ?? 0) + 1);
    beatMap.set(item.beat, (beatMap.get(item.beat) ?? 0) + 1);

    if (item.slot === "hero" || item.slot === "grid") {
      scenes++;
      assertCondition(item.tier !== undefined, `scene #${item.num} missing tier badge`);
      tiers[item.tier!]++;
    } else {
      digest++;
      assertCondition(item.tier === undefined, `digest #${item.num} must not carry a scene badge`);
    }
  }

  const stories = roster.length;
  assertCondition(stories === 39, `expected 39 stories, got ${stories}`);
  assertCondition(scenes === 10, `expected 10 scenes, got ${scenes}`);
  assertCondition(digest === 29, `expected 29 digest items, got ${digest}`);
  assertCondition(regionMap.size === 12, `expected 12 regions, got ${regionMap.size}`);
  assertCondition(beatMap.size === 10, `expected 10 beats, got ${beatMap.size}`);

  for (const [region, count] of regionMap.entries()) {
    assertCondition(count >= 2, `region ${region} has ${count} < 2 stories`);
  }

  let maxBeat = 0;
  for (const [beat, count] of beatMap.entries()) {
    assertCondition(count >= 3, `beat ${beat} has ${count} < 3 stories`);
    if (count > maxBeat) maxBeat = count;
  }

  const maxBeatPct = Number(((maxBeat / stories) * 100).toFixed(1));
  assertCondition(maxBeatPct <= 20.0, `max beat share ${maxBeatPct}% exceeds 20.0% cap`);

  const badgeSum = tiers.OFFICIAL + tiers.CONFIRMED + tiers.REPORTED + tiers.CLAIM;
  assertCondition(badgeSum === scenes, `scene badge sum ${badgeSum} !== scene count ${scenes}`);

  return {
    stories,
    regions: regionMap.size,
    scenes,
    digest,
    beats: beatMap.size,
    maxBeatPct,
    tiers,
  };
}

// ============================================================================
// MAIN ENTRYPOINT
// ============================================================================

function run(): void {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const sourcePngPath = path.join(scriptDir, "entry.png");
  assertCondition(fs.existsSync(sourcePngPath), `missing committed artifact at ${sourcePngPath}`);

  const pngBytes = fs.readFileSync(sourcePngPath);
  const pngAudit = verifyPngArtifact(pngBytes);
  const matrix = verifyEditionMatrix(EDITION_ROSTER);

  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  fs.mkdirSync(outputDir, { recursive: true });
  const destinationPngPath = path.join(outputDir, "entry.png");
  fs.writeFileSync(destinationPngPath, pngBytes);

  process.stdout.write(
    [
      `EDITION: THE SATURDAY WORLD — Saturday, 28 November 2026 (rev19)`,
      `COUNTS: stories=${matrix.stories} regions=${matrix.regions} scenes=${matrix.scenes} digest=${matrix.digest} official=${matrix.tiers.OFFICIAL} confirmed=${matrix.tiers.CONFIRMED} reported=${matrix.tiers.REPORTED} claim=${matrix.tiers.CLAIM}`,
      `MATRIX: beats=${matrix.beats} maxBeat=${matrix.maxBeatPct}%`,
      `PNG_AUDIT: ${pngAudit.width}x${pngAudit.height} depth=${pngAudit.bitDepth} colorType=${pngAudit.colorType}(RGB8) chunks=${pngAudit.chunkTypes.join(",")} inflate=${pngAudit.inflatedBytes} bytes=${pngAudit.fileBytes} sha256=${pngAudit.sha256}`,
      `PUBLISHED: ${destinationPngPath}`,
    ].join("\n") + "\n"
  );
}

run();
