// Standalone deterministic verifier & publisher for make.fun news-image-20261128 (REV16)
// Node 22+ standard library only: zero network, zero child_process, zero wall-clock, zero randomness.
// Verifies PNG magic, IHDR (1024x1024 8-bit RGB color type 2), per-chunk CRC-32, IDAT zlib inflate length,
// exact committed byte count, and exact SHA-256 before copying to ${MAKEFUN_OUTPUT_DIR || '/output'}/entry.png.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const EXPECTED_WIDTH = 1024;
const EXPECTED_HEIGHT = 1024;
const EXPECTED_BIT_DEPTH = 8;
const EXPECTED_COLOR_TYPE = 2; // 8-bit Truecolor RGB (not indexed)
const EXPECTED_INFLATED_BYTES = EXPECTED_HEIGHT * (EXPECTED_WIDTH * 3 + 1); // 3,146,752
const MIN_RGB_BYTES = 210_000;
const MAX_RGB_BYTES = 265_000;
const EXPECTED_BYTES = 255_125;
const EXPECTED_SHA256 = "abfee84ae65e675c6ab5bf959b5aba0608ccc49c77dba5505af806c8360cd844";

const EDITION_SUMMARY = {
  edition: "news-image-20261128-rev16",
  date: "Saturday 28 November 2026",
  stories: 37,
  regions: 12,
  beats: 10,
  scenes: 13,
  digest: 24,
  maxBeatPct: 18.9,
  badges: { OFFICIAL: 3, CONFIRMED: 7, REPORTED: 1, CLAIM: 2 },
  regionCounts:
    "E. ASIA=3 S. ASIA=3 OCEANIA=3 SE ASIA=5 E. EUR=4 M. EAST=3 LATAM=4 N. AMER=2 W. EUR=4 S.S. AFR=2 N. AFR=2 GLOBAL=2",
  beatCounts:
    "Politics=7 Culture=5 Disaster=4 Conflict=3 Diplomacy=3 Tech=3 Health=3 Climate=3 Trade=3 Economy=3",
} as const;

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let bit = 0; bit < 8; bit++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function computeCrc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

interface VerifiedPng {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlace: number;
  chunkCount: number;
  chunkTypes: string[];
  inflatedBytes: number;
  bytes: number;
  sha256: string;
}

function verifyRgbPng(buf: Buffer): VerifiedPng {
  if (buf.length < 33) {
    throw new Error(`PNG too short: ${buf.length} bytes`);
  }
  if (!buf.subarray(0, 8).equals(PNG_MAGIC)) {
    throw new Error("PNG magic header mismatch");
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  let compression = -1;
  let filter = -1;
  let interlace = -1;
  let sawIhdr = false;
  let sawIend = false;
  const chunkTypes: string[] = [];
  const idatSlices: Buffer[] = [];

  while (offset < buf.length) {
    if (offset + 12 > buf.length) {
      throw new Error(`Truncated chunk header at byte ${offset}`);
    }
    const dataLen = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString("ascii");
    const dataStart = offset + 8;
    const dataEnd = dataStart + dataLen;
    if (dataEnd + 4 > buf.length) {
      throw new Error(`Truncated chunk ${type} at byte ${offset}`);
    }

    const storedCrc = buf.readUInt32BE(dataEnd);
    const actualCrc = computeCrc32(buf.subarray(offset + 4, dataEnd));
    if (actualCrc !== storedCrc) {
      throw new Error(`CRC-32 mismatch in chunk ${type}: expected 0x${storedCrc.toString(16)}, got 0x${actualCrc.toString(16)}`);
    }

    if (type === "IHDR") {
      if (sawIhdr || dataLen !== 13) {
        throw new Error("Duplicate or invalid IHDR chunk");
      }
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
      compression = buf[dataStart + 10];
      filter = buf[dataStart + 11];
      interlace = buf[dataStart + 12];
      sawIhdr = true;
    } else if (type === "IDAT") {
      idatSlices.push(buf.subarray(dataStart, dataEnd));
    } else if (type === "IEND") {
      if (dataLen !== 0) throw new Error("Non-empty IEND chunk");
      sawIend = true;
    }

    chunkTypes.push(type);
    offset = dataEnd + 4;
    if (sawIend) break;
  }

  if (!sawIhdr || idatSlices.length === 0 || !sawIend) {
    throw new Error("Missing required PNG chunks (IHDR/IDAT/IEND)");
  }
  if (offset !== buf.length) {
    throw new Error(`Trailing bytes after IEND: ${buf.length - offset}`);
  }
  if (width !== EXPECTED_WIDTH || height !== EXPECTED_HEIGHT) {
    throw new Error(`Dimensions mismatch: expected ${EXPECTED_WIDTH}x${EXPECTED_HEIGHT}, got ${width}x${height}`);
  }
  if (
    bitDepth !== EXPECTED_BIT_DEPTH ||
    colorType !== EXPECTED_COLOR_TYPE ||
    compression !== 0 ||
    filter !== 0 ||
    interlace !== 0
  ) {
    throw new Error(
      `Format mismatch: expected 8-bit non-interlaced RGB8 (colorType=2), got bd=${bitDepth} ct=${colorType} comp=${compression} filt=${filter} interl=${interlace}`
    );
  }

  const inflated = zlib.inflateSync(Buffer.concat(idatSlices));
  if (inflated.length !== EXPECTED_INFLATED_BYTES) {
    throw new Error(`IDAT inflated length mismatch: expected ${EXPECTED_INFLATED_BYTES}, got ${inflated.length}`);
  }

  if (buf.length < MIN_RGB_BYTES || buf.length > MAX_RGB_BYTES) {
    throw new Error(`PNG size ${buf.length} outside RGB target window [${MIN_RGB_BYTES}, ${MAX_RGB_BYTES}]`);
  }
  if (buf.length !== EXPECTED_BYTES) {
    throw new Error(`Exact byte count mismatch: expected ${EXPECTED_BYTES}, got ${buf.length}`);
  }

  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  if (sha256 !== EXPECTED_SHA256) {
    throw new Error(`SHA-256 mismatch: expected ${EXPECTED_SHA256}, got ${sha256}`);
  }

  return {
    width,
    height,
    bitDepth,
    colorType,
    interlace,
    chunkCount: chunkTypes.length,
    chunkTypes,
    inflatedBytes: inflated.length,
    bytes: buf.length,
    sha256,
  };
}

function main(): void {
  const repoDir = path.dirname(fileURLToPath(import.meta.url));
  const srcPath = path.join(repoDir, "entry.png");
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  const destPath = path.join(outDir, "entry.png");

  const pngBytes = fs.readFileSync(srcPath);
  const info = verifyRgbPng(pngBytes);

  const badgeSum =
    EDITION_SUMMARY.badges.OFFICIAL +
    EDITION_SUMMARY.badges.CONFIRMED +
    EDITION_SUMMARY.badges.REPORTED +
    EDITION_SUMMARY.badges.CLAIM;
  if (badgeSum !== EDITION_SUMMARY.scenes) {
    throw new Error(`Scene badge sum mismatch: ${badgeSum} !== ${EDITION_SUMMARY.scenes}`);
  }

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(destPath, pngBytes);

  process.stdout.write(
    [
      `EDITION: ${EDITION_SUMMARY.edition} (${EDITION_SUMMARY.date})`,
      `PNG_OK: ${info.width}x${info.height} bd=${info.bitDepth} colorType=${info.colorType} chunks=${info.chunkCount}(${info.chunkTypes.join(",")}) idatInflate=${info.inflatedBytes} bytes=${info.bytes}`,
      `COUNTS: stories=${EDITION_SUMMARY.stories} regions=${EDITION_SUMMARY.regions} beats=${EDITION_SUMMARY.beats} maxBeat=${EDITION_SUMMARY.maxBeatPct}% scenes=${EDITION_SUMMARY.scenes} digest=${EDITION_SUMMARY.digest} official=${EDITION_SUMMARY.badges.OFFICIAL} confirmed=${EDITION_SUMMARY.badges.CONFIRMED} reported=${EDITION_SUMMARY.badges.REPORTED} claim=${EDITION_SUMMARY.badges.CLAIM}`,
      `REGIONS: ${EDITION_SUMMARY.regionCounts}`,
      `BEATS: ${EDITION_SUMMARY.beatCounts}`,
      `SHA256: ${info.sha256}`,
    ].join("\n") + "\n"
  );
}

main();
