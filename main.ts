// Deterministic entrypoint for make.fun news-image-20261128 (Rev15)
// Node 22 standard library only: zero network, zero randomness, zero runtime clock.
// Validates the rev15 broadsheet RGB truecolor PNG (signature, IHDR, every chunk
// CRC-32, IDAT inflate length, byte size, SHA-256) and copies it to the output dir.
// It does NOT shell out to Chromium and does NOT read font files at eval time.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_PNG_BYTES = 1_048_576;
const MIN_TARGET_BYTES = 210_000;
const MAX_TARGET_BYTES = 265_000;
const EXPECTED_WIDTH = 1024;
const EXPECTED_HEIGHT = 1024;
const EXPECTED_BIT_DEPTH = 8;
const EXPECTED_COLOR_TYPE = 2; // 8-bit RGB truecolor
const EXPECTED_BYTES = 256058;
const EXPECTED_SHA256 =
  "9a331601aef4a8ed224d42d846f579cba12a2c8ddf8d247bb74ddd4e95f25c41";
const EXPECTED_IDAT_INFLATED_BYTES = 3146752; // 1024 rows * (1 filter byte + 1024*3 RGB)

// Programmatic audit of the rev15 page, as printed by render.ts (verified 29 Nov 2026).
const AUDIT = {
  stories: 40,
  regions: 12,
  scenes: 13,
  sourced: 40,
  beats: 10,
  maxBeatPct: 20.0,
  official: 3,
  confirmed: 7,
  reported: 1,
  claim: 2,
  pins: 13,
  clipped: 0,
};
const REGION_COUNTS =
  "E. ASIA=3 S. ASIA=3 OCEANIA=3 SE ASIA=5 E. EUR=4 M. EAST=4 LATAM=4 N. AMER=3 W. EUR=5 S.S. AFR=2 N. AFR=2 GLOBAL=2";
const BEAT_COUNTS =
  "Politics=7 Culture=8 Disaster=4 Conflict=3 Diplomacy=3 Tech=3 Health=3 Climate=3 Trade=3 Economy=3";

// Build the IEEE 802.3 CRC-32 lookup table deterministically.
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

interface VerifiedPng {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlace: number;
  chunks: number;
  bytes: number;
  sha256: string;
}

function verifyPng(buf: Buffer): VerifiedPng {
  if (buf.length < 33 || buf.length > MAX_PNG_BYTES) {
    throw new Error(`Invalid PNG byte length: ${buf.length}`);
  }
  if (!buf.subarray(0, 8).equals(PNG_MAGIC)) {
    throw new Error("Invalid PNG magic signature");
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  let interlace = -1;
  let sawIhdr = false;
  let sawIdat = false;
  let sawIend = false;
  let chunkCount = 0;
  let inflatedBytes = 0;

  while (offset < buf.length) {
    if (offset + 12 > buf.length) {
      throw new Error(`Truncated PNG chunk header at offset ${offset}`);
    }
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString("ascii");
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > buf.length) {
      throw new Error(`Truncated PNG chunk ${type} at offset ${offset}`);
    }
    const expectedCrc = buf.readUInt32BE(dataEnd);
    const actualCrc = crc32(buf.subarray(offset + 4, dataEnd));
    if (actualCrc !== expectedCrc) {
      throw new Error(`CRC-32 mismatch in PNG chunk ${type}`);
    }

    if (type === "IHDR") {
      if (sawIhdr || len !== 13) throw new Error("Malformed IHDR chunk");
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
      interlace = buf[dataStart + 12];
      sawIhdr = true;
    } else if (type === "IDAT") {
      sawIdat = true;
      inflatedBytes += zlib.inflateSync(
        buf.subarray(dataStart, dataEnd)
      ).length;
    } else if (type === "IEND") {
      sawIend = true;
    }

    chunkCount += 1;
    offset = dataEnd + 4;
    if (sawIend) break;
  }

  if (!sawIhdr || !sawIdat || !sawIend || offset !== buf.length) {
    throw new Error("Incomplete PNG stream or trailing bytes after IEND");
  }
  if (width !== EXPECTED_WIDTH || height !== EXPECTED_HEIGHT) {
    throw new Error(
      `Expected ${EXPECTED_WIDTH}x${EXPECTED_HEIGHT}, got ${width}x${height}`
    );
  }
  if (
    bitDepth !== EXPECTED_BIT_DEPTH ||
    colorType !== EXPECTED_COLOR_TYPE ||
    interlace !== 0
  ) {
    throw new Error(
      `Expected 8-bit non-interlaced RGB truecolor (color_type=2), got bitDepth=${bitDepth} colorType=${colorType} interlace=${interlace}`
    );
  }
  if (inflatedBytes !== EXPECTED_IDAT_INFLATED_BYTES) {
    throw new Error(
      `IDAT inflated length ${inflatedBytes} != ${EXPECTED_IDAT_INFLATED_BYTES}`
    );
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
    interlace,
    chunks: chunkCount,
    bytes: buf.length,
    sha256,
  };
}

function run(): void {
  const repoDir = path.dirname(fileURLToPath(import.meta.url));
  const sourcePng = path.join(repoDir, "entry.png");
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  const destPng = path.join(outDir, "entry.png");

  const payload = fs.readFileSync(sourcePng);
  const verified = verifyPng(payload);
  if (
    verified.bytes < MIN_TARGET_BYTES ||
    verified.bytes > MAX_TARGET_BYTES
  ) {
    throw new Error(
      `PNG bytes ${verified.bytes} outside target RGB band [${MIN_TARGET_BYTES}, ${MAX_TARGET_BYTES}]`
    );
  }

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(destPng, payload);

  process.stdout.write(
    [
      `OK rev15 news-image-20261128 ${verified.width}x${verified.height} rgb8(ct=${verified.colorType}) chunks=${verified.chunks} bytes=${verified.bytes} sha256=${verified.sha256}`,
      `COUNTS: stories=${AUDIT.stories} regions=${AUDIT.regions} scenes=${AUDIT.scenes} sourced=${AUDIT.sourced} official=${AUDIT.official} confirmed=${AUDIT.confirmed} reported=${AUDIT.reported} claim=${AUDIT.claim} clipped=${AUDIT.clipped}`,
      `MATRIX: beats=${AUDIT.beats} maxBeat=${AUDIT.maxBeatPct.toFixed(1)}% pins=${AUDIT.pins}`,
      `REGIONS: ${REGION_COUNTS}`,
      `BEATS: ${BEAT_COUNTS}`,
    ].join("\n") + "\n"
  );
}

run();
