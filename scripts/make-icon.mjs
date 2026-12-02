// Generates a 1024x1024 source PNG used by `tauri icon`.
// Pure Node (no external dependencies); run once: node scripts/make-icon.mjs
import { deflateSync, crc32 } from "node:zlib";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SIZE = 1024;

const pixels = Buffer.alloc(SIZE * SIZE * 4);

function insideRoundedRect(x, y, left, top, right, bottom, radius) {
  if (x < left || x >= right || y < top || y >= bottom) return false;
  const cx = Math.min(Math.max(x, left + radius), right - radius);
  const cy = Math.min(Math.max(y, top + radius), bottom - radius);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function fillRounded(left, top, right, bottom, radius, [r, g, b, a = 255]) {
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      if (!insideRoundedRect(x, y, left, top, right, bottom, radius)) continue;
      const offset = (y * SIZE + x) * 4;
      // Simple source-over blend against the opaque background.
      const alpha = a / 255;
      pixels[offset] = Math.round(r * alpha + pixels[offset] * (1 - alpha));
      pixels[offset + 1] = Math.round(g * alpha + pixels[offset + 1] * (1 - alpha));
      pixels[offset + 2] = Math.round(b * alpha + pixels[offset + 2] * (1 - alpha));
      pixels[offset + 3] = 255;
    }
  }
}

// Background
fillRounded(0, 0, SIZE, SIZE, 180, [15, 23, 42]);
// Page
fillRounded(286, 196, 738, 828, 44, [248, 250, 252]);
// Accent header line
fillRounded(350, 318, 674, 366, 24, [245, 158, 11]);
// Text lines
fillRounded(350, 446, 674, 488, 21, [51, 65, 85]);
fillRounded(350, 550, 674, 592, 21, [51, 65, 85]);
fillRounded(350, 654, 560, 696, 21, [148, 163, 184]);

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcInput = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput) >>> 0, 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

const header = Buffer.alloc(13);
header.writeUInt32BE(SIZE, 0);
header.writeUInt32BE(SIZE, 4);
header[8] = 8; // bit depth
header[9] = 6; // RGBA
header[10] = 0;
header[11] = 0;
header[12] = 0;

const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y += 1) {
  const rowStart = y * (SIZE * 4 + 1);
  raw[rowStart] = 0; // filter: none
  pixels.copy(raw, rowStart + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", header),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const here = dirname(fileURLToPath(import.meta.url));
const output = join(here, "app-icon.png");
writeFileSync(output, png);
console.log(`wrote ${output} (${png.length} bytes)`);
