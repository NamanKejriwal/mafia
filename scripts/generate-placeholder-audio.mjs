import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const audioDir = path.join(rootDir, 'packages/client/public/audio');
const iconsDir = path.join(rootDir, 'packages/client/public/icons');

// Matches AUDIO_CLIP_MAP in packages/shared/src/constants.ts
const AUDIO_FILES = [
  'night_fall.mp3',
  'killers_wake.mp3',
  'killers_sleep.mp3',
  'doctor_wake.mp3',
  'doctor_sleep.mp3',
  'police_wake.mp3',
  'police_sleep.mp3',
  'dawn_wake.mp3',
  'nobody_died.mp3',
  'city_wins.mp3',
  'mafia_wins.mp3',
  'chime_soft.mp3',
];

/**
 * Generates a valid MPEG-1 Layer III (MP3) silent frame stream.
 * Header 0xFF 0xFB 0x90 0xC4 => MPEG-1, Layer III, 128 kbps, 44100 Hz, mono.
 * Frame size = floor(144 * 128000 / 44100) = 417 bytes.
 * 12 frames = ~313 ms (~5 KB per clip).
 */
function buildPlaceholderMp3(frameCount = 12) {
  const frameSize = 417;
  const header = Buffer.from([0xff, 0xfb, 0x90, 0xc4]);
  const frames = [];
  for (let i = 0; i < frameCount; i++) {
    const frame = Buffer.alloc(frameSize);
    header.copy(frame, 0);
    frames.push(frame);
  }
  return Buffer.concat(frames);
}

// CRC32 table for PNG chunk encoding
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  return Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
}

function createIconPng(size, maskable) {
  const bg = [0x11, 0x11, 0x10, 0xff]; // #111110 matte ink
  const hairline = [0x28, 0x26, 0x22, 0xff]; // #282622 border
  const bone = [0xf2, 0xed, 0xe4, 0xff]; // #f2ede4 newsprint bone
  const vermilion = [0xd4, 0x3b, 0x2c, 0xff]; // #d43b2c accent bar

  const raw = Buffer.alloc(size * (1 + size * 4));
  const pad = maskable ? size * 0.25 : size * 0.19;
  const left = pad;
  const right = size - pad;
  const top = maskable ? size * 0.28 : size * 0.22;
  const bottom = maskable ? size * 0.68 : size * 0.7;
  const midX = size / 2;
  const midY = top + (bottom - top) * 0.56;
  const stroke = Math.max(2, size * (maskable ? 0.042 : 0.048));
  const halfStroke = stroke / 2;

  const barY0 = maskable ? size * 0.74 : size * 0.77;
  const barY1 = barY0 + Math.max(3, size * 0.036);
  const barX0 = left + (right - left) * 0.12;
  const barX1 = right - (right - left) * 0.12;

  const borderInset = Math.round(size * 0.06);
  const borderWidth = Math.max(1, Math.round(size * 0.012));

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter type None
    for (let x = 0; x < size; x++) {
      let color = bg;

      // Subtle hairline frame on non-maskable icons
      if (!maskable) {
        const inOuter =
          x >= borderInset &&
          x < size - borderInset &&
          y >= borderInset &&
          y < size - borderInset;
        const inInner =
          x >= borderInset + borderWidth &&
          x < size - borderInset - borderWidth &&
          y >= borderInset + borderWidth &&
          y < size - borderInset - borderWidth;
        if (inOuter && !inInner) {
          color = hairline;
        }
      }

      // Vermilion editorial underline rule
      if (x >= barX0 && x <= barX1 && y >= barY0 && y <= barY1) {
        color = vermilion;
      }

      // Crisp geometric "M" monogram
      const d1 = distanceToSegment(x, y, left, bottom, left, top);
      const d2 = distanceToSegment(x, y, left, top, midX, midY);
      const d3 = distanceToSegment(x, y, midX, midY, right, top);
      const d4 = distanceToSegment(x, y, right, top, right, bottom);
      if (Math.min(d1, d2, d3, d4) <= halfStroke) {
        color = bone;
      }

      const off = rowStart + 1 + x * 4;
      raw[off] = color[0];
      raw[off + 1] = color[1];
      raw[off + 2] = color[2];
      raw[off + 3] = color[3];
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(audioDir, { recursive: true });
mkdirSync(iconsDir, { recursive: true });

const mp3Data = buildPlaceholderMp3(12);
for (const file of AUDIO_FILES) {
  writeFileSync(path.join(audioDir, file), mp3Data);
}

writeFileSync(path.join(iconsDir, 'icon-192.png'), createIconPng(192, false));
writeFileSync(path.join(iconsDir, 'icon-512.png'), createIconPng(512, false));
writeFileSync(path.join(iconsDir, 'icon-maskable-512.png'), createIconPng(512, true));

console.log(`Generated ${AUDIO_FILES.length} MP3 clips (${mp3Data.length} bytes each) and 3 PNG icons.`);
