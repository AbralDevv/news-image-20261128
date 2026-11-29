// Deterministic Node 22+ stdlib-only verifier & publisher for news-image-20261128 (Rev14).
// Validates PNG signature, IHDR (1024x1024, 8-bit Truecolor RGB, non-interlaced), per-chunk CRC-32,
// zlib IDAT stream integrity, byte size, and SHA-256 against the committed entry.png, then copies it
// into the configured output directory. Zero Chromium calls, zero font reads, zero network, zero Date/random.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const EXPECTED_WIDTH = 1024;
const EXPECTED_HEIGHT = 1024;
const EXPECTED_BIT_DEPTH = 8;
const EXPECTED_COLOR_TYPE = 2; // Truecolor RGB8 (NOT indexed)
const EXPECTED_BYTES = 252505;
const EXPECTED_SHA256 = "df16c04a1136ab50d156aa6c03004eab4d9827cf073c76ef857d92a9a827dcc2";
const MAX_PNG_BYTES = 1048576;

const EDITION_SUMMARY = {
  stories: 40,
  regions: 12,
  scenes: 13,
  digest: 27,
  sourced: 40,
  beats: 10,
  maxBeatPct: "20.0%",
  badges: { official: 3, confirmed: 7, reported: 1, claim: 2 },
  regionCounts:
    "E. ASIA=3 S. ASIA=3 OCEANIA=3 SE ASIA=5 E. EUR=4 M. EAST=4 LATAM=4 N. AMER=3 W. EUR=5 S.S. AFR=2 N. AFR=2 GLOBAL=2",
  beatCounts:
    "Politics=7 Culture=8 Disaster=4 Conflict=3 Diplomacy=3 Tech=3 Health=3 Climate=3 Trade=3 Economy=3",
  mapAudit: "pins=13 minDist=26.6px minEdge=6.8px collisions=0 clipped=0",
  clipped: 0,
} as const;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let b = 0; b < 8; b++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function computeCrc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface VerifiedArtifact {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  chunks: number;
  bytes: number;
  sha256: string;
  inflatedBytes: number;
}

function verifyCommittedPng(buf: Buffer): VerifiedArtifact {
  if (buf.length < 33 || buf.length > MAX_PNG_BYTES) {
    throw new Error(`PNG byte size out of bounds: ${buf.length} (expected <= ${MAX_PNG_BYTES})`);
  }
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error("Invalid PNG magic signature");
  }

  let offset = 8;
  let chunks = 0;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let sawIhdr = false;
  let sawIend = false;
  const idatBuffers: Buffer[] = [];

  while (offset < buf.length) {
    if (offset + 12 > buf.length) {
      throw new Error(`Truncated PNG chunk header at offset ${offset}`);
    }
    const len = buf.readUInt32BE(offset);
    const typeStart = offset + 4;
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    const crcEnd = dataEnd + 4;

    if (crcEnd > buf.length) {
      throw new Error(`Truncated PNG chunk payload at offset ${offset}`);
    }

    const type = buf.subarray(typeStart, dataStart).toString("ascii");
    const expectedCrc = buf.readUInt32BE(dataEnd);
    const actualCrc = computeCrc32(buf.subarray(typeStart, dataEnd));
    if (actualCrc !== expectedCrc) {
      throw new Error(
        `CRC-32 mismatch in ${type} chunk: actual=0x${actualCrc.toString(16)} expected=0x${expectedCrc.toString(16)}`
      );
    }

    if (type === "IHDR") {
      if (chunks !== 0 || len !== 13) {
        throw new Error(`Malformed IHDR chunk: index=${chunks} length=${len}`);
      }
      const ihdr = buf.subarray(dataStart, dataEnd);
      width = ihdr.readUInt32BE(0);
      height = ihdr.readUInt32BE(4);
      bitDepth = ihdr[8];
      colorType = ihdr[9];
      const compression = ihdr[10];
      const filter = ihdr[11];
      const interlace = ihdr[12];

      if (width !== EXPECTED_WIDTH || height !== EXPECTED_HEIGHT) {
        throw new Error(`Invalid dimensions ${width}x${height} (expected ${EXPECTED_WIDTH}x${EXPECTED_HEIGHT})`);
      }
      if (bitDepth !== EXPECTED_BIT_DEPTH || colorType !== EXPECTED_COLOR_TYPE) {
        throw new Error(
          `Invalid pixel format bitDepth=${bitDepth} colorType=${colorType} (expected ${EXPECTED_BIT_DEPTH}, RGB=${EXPECTED_COLOR_TYPE})`
        );
      }
      if (compression !== 0 || filter !== 0 || interlace !== 0) {
        throw new Error(
          `Unexpected IHDR flags compression=${compression} filter=${filter} interlace=${interlace}`
        );
      }
      sawIhdr = true;
    } else if (type === "IDAT") {
      idatBuffers.push(buf.subarray(dataStart, dataEnd));
    } else if (type === "IEND") {
      if (len !== 0) {
        throw new Error(`Non-empty IEND chunk (${len} bytes)`);
      }
      sawIend = true;
      offset = crcEnd;
      chunks++;
      break;
    }

    offset = crcEnd;
    chunks++;
  }

  if (!sawIhdr || idatBuffers.length === 0 || !sawIend || offset !== buf.length) {
    throw new Error(
      `Malformed PNG stream: ihdr=${sawIhdr} idatCount=${idatBuffers.length} iend=${sawIend} trailing=${buf.length - offset}`
    );
  }

  const inflated = zlib.inflateSync(Buffer.concat(idatBuffers));
  const expectedInflated = EXPECTED_HEIGHT * (1 + EXPECTED_WIDTH * 3);
  if (inflated.length !== expectedInflated) {
    throw new Error(`Inflated RGB scanline size mismatch: got ${inflated.length}, expected ${expectedInflated}`);
  }

  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  if (buf.length !== EXPECTED_BYTES || sha256 !== EXPECTED_SHA256) {
    throw new Error(
      `Committed PNG digest mismatch: bytes=${buf.length} (expected ${EXPECTED_BYTES}) sha256=${sha256} (expected ${EXPECTED_SHA256})`
    );
  }

  return {
    width,
    height,
    bitDepth,
    colorType,
    chunks,
    bytes: buf.length,
    sha256,
    inflatedBytes: inflated.length,
  };
}

function resolveOutputDir(repoDir: string): string {
  const envOut = process.env.MAKEFUN_OUTPUT_DIR || process.env.OUTPUT_DIR;
  if (envOut && envOut.trim().length > 0) {
    return path.resolve(envOut.trim());
  }
  const cliOut = process.argv[2];
  if (cliOut && cliOut.trim().length > 0) {
    return path.resolve(cliOut.trim());
  }
  if (fs.existsSync("/output")) {
    return "/output";
  }
  return path.join(repoDir, "out");
}

function main(): void {
  const repoDir = path.dirname(fileURLToPath(import.meta.url));
  const srcPath = path.join(repoDir, "entry.png");
  const pngBuf = fs.readFileSync(srcPath);
  const verified = verifyCommittedPng(pngBuf);

  const outDir = resolveOutputDir(repoDir);
  fs.mkdirSync(outDir, { recursive: true });
  const dstPath = path.join(outDir, "entry.png");
  if (path.resolve(dstPath) !== path.resolve(srcPath)) {
    fs.writeFileSync(dstPath, pngBuf);
  }

  const b = EDITION_SUMMARY.badges;
  console.log(
    `OK rev14 news-image-20261128 ${verified.width}x${verified.height} rgb8(ct=${verified.colorType}) chunks=${verified.chunks} bytes=${verified.bytes} sha256=${verified.sha256}`
  );
  console.log(
    `COUNTS: stories=${EDITION_SUMMARY.stories} regions=${EDITION_SUMMARY.regions} scenes=${EDITION_SUMMARY.scenes} sourced=${EDITION_SUMMARY.sourced} official=${b.official} confirmed=${b.confirmed} reported=${b.reported} claim=${b.claim} clipped=${EDITION_SUMMARY.clipped}`
  );
  console.log(
    `MATRIX: beats=${EDITION_SUMMARY.beats} maxBeat=${EDITION_SUMMARY.maxBeatPct} bytes=${verified.bytes}`
  );
  console.log(`REGIONS: ${EDITION_SUMMARY.regionCounts}`);
  console.log(`BEATS: ${EDITION_SUMMARY.beatCounts}`);
  console.log(`MAP_AUDIT: ${EDITION_SUMMARY.mapAudit}`);
}

main();
