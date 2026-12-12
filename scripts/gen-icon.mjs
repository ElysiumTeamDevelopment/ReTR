// Генерация исходных и поставляемых значков ReTR (Carbon, последняя R из Wordmark)
// без внешних зависимостей.
// Единая геометрия с `frontend/src/components/brand/Wordmark.tsx`,
// `frontend/src/components/brand/RetrLogo.tsx` и `src-tauri/src/icon.rs`.
//
// Использование:
//   node scripts/gen-icon.mjs                      — генерирует app-icon.png, favicon.svg,
//                                                    src-tauri/icons/icon.svg и PNG/ICO ресурсы
//   node scripts/gen-icon.mjs [out.png]            — генерирует только указанный PNG 1024x1024
//   npm --prefix frontend exec -- tauri icon app-icon.png -o src-tauri/icons

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const VIEWBOX = 64;
const CORNER_RADIUS = 6;
const BORDER_WIDTH = 3;
const GLYPH_PAD_Y = 9; // ~14.06% от 64
const GLYPH_SCALE = (VIEWBOX - 2 * GLYPH_PAD_Y) / 112;
const GLYPH_OFFSET_X = (VIEWBOX - 105 * GLYPH_SCALE) / 2;

// Точные пути последней R из frontend/src/components/brand/Wordmark.tsx
const WORDMARK_LAST_R_MAIN_PATH =
  "M316 2H394L415 23V60L394 81H359V58H386V26H345V114H316Z";
const WORDMARK_LAST_R_LEG_PATH = "M359 88H396L421 114H383Z";

const WORDMARK_R_MAIN = [
  [316, 2],
  [394, 2],
  [415, 23],
  [415, 60],
  [394, 81],
  [359, 81],
  [359, 58],
  [386, 58],
  [386, 26],
  [345, 26],
  [345, 114],
  [316, 114],
];

const WORDMARK_R_LEG = [
  [359, 88],
  [396, 88],
  [421, 114],
  [383, 114],
];

const PALETTES = {
  carbon: {
    bgHex: "#151618",
    borderHex: "#43464f",
    letterHex: "#f5f5f3",
    legHex: "#ff6026",
    bg: [0x15, 0x16, 0x18, 255],
    border: [0x43, 0x46, 0x4f, 255],
    letter: [0xf5, 0xf5, 0xf3, 255],
    leg: [0xff, 0x60, 0x26, 255],
  },
  index: {
    bgHex: "#f5f5f1",
    borderHex: "#a6aab5",
    letterHex: "#12131c",
    legHex: "#233ef1",
    bg: [0xf5, 0xf5, 0xf1, 255],
    border: [0xa6, 0xaa, 0xb5, 255],
    letter: [0x12, 0x13, 0x1c, 255],
    leg: [0x23, 0x3e, 0xf1, 255],
  },
  obsidian: {
    bgHex: "#12151a",
    borderHex: "#3c485c",
    letterHex: "#c8cdd6",
    legHex: "#7f9cc0",
    bg: [0x12, 0x15, 0x1a, 255],
    border: [0x3c, 0x48, 0x5c, 255],
    letter: [0xc8, 0xcd, 0xd6, 255],
    leg: [0x7f, 0x9c, 0xc0, 255],
  },
};

function mapPt([x, y]) {
  return [GLYPH_OFFSET_X + (x - 316) * GLYPH_SCALE, GLYPH_PAD_Y + (y - 2) * GLYPH_SCALE];
}

const MAIN_POLY = WORDMARK_R_MAIN.map(mapPt);
const LEG_POLY = WORDMARK_R_LEG.map(mapPt);

function roundedRectSdf(x, y, half, radius) {
  const cx = Math.abs(x - VIEWBOX * 0.5) - (half - radius);
  const cy = Math.abs(y - VIEWBOX * 0.5) - (half - radius);
  const ox = Math.max(cx, 0);
  const oy = Math.max(cy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(cx, cy), 0) - radius;
}

function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const crosses = yi > py !== yj > py;
    if (crosses) {
      const xInt = ((xj - xi) * (py - yi)) / (yj - yi) + xi;
      if (px < xInt) inside = !inside;
    }
  }
  return inside;
}

function renderRgba(palette, size, ss = size <= 64 ? 8 : 4) {
  const px = Buffer.alloc(size * size * 4);
  const scale = VIEWBOX / size;
  const invTotal = 1 / (ss * ss);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let sy = 0; sy < ss; sy++) {
        const vy = (y + (sy + 0.5) / ss) * scale;
        for (let sx = 0; sx < ss; sx++) {
          const vx = (x + (sx + 0.5) / ss) * scale;
          const d = roundedRectSdf(vx, vy, VIEWBOX * 0.5, CORNER_RADIUS);
          if (d > 0) continue;
          const c =
            d > -BORDER_WIDTH
              ? palette.border
              : pointInPoly(vx, vy, MAIN_POLY)
                ? palette.letter
                : pointInPoly(vx, vy, LEG_POLY)
                  ? palette.leg
                  : palette.bg;
          r += c[0];
          g += c[1];
          b += c[2];
          a += 1;
        }
      }

      if (a > 0) {
        const idx = (y * size + x) * 4;
        px[idx] = Math.round(r / a);
        px[idx + 1] = Math.round(g / a);
        px[idx + 2] = Math.round(b / a);
        px[idx + 3] = Math.round(a * invTotal * 255);
      }
    }
  }
  return px;
}

const crcTable = (() => {
  const t = new Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

function encodePng(rgba, size) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * size * 4, (y + 1) * size * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function encodeIco(frames) {
  const count = frames.length;
  const header = Buffer.alloc(6 + count * 16);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: ICO
  header.writeUInt16LE(count, 4);

  let offset = header.length;
  const payloads = [];
  for (let i = 0; i < count; i++) {
    const { size, png } = frames[i];
    const o = 6 + i * 16;
    header[o] = size >= 256 ? 0 : size;
    header[o + 1] = size >= 256 ? 0 : size;
    header[o + 2] = 0;
    header[o + 3] = 0;
    header.writeUInt16LE(1, o + 4); // planes
    header.writeUInt16LE(32, o + 6); // bpp
    header.writeUInt32LE(png.length, o + 8);
    header.writeUInt32LE(offset, o + 12);
    offset += png.length;
    payloads.push(png);
  }
  return Buffer.concat([header, ...payloads]);
}

function buildSvg(palette, sizeAttr = "") {
  const transform = `translate(${GLYPH_OFFSET_X} ${GLYPH_PAD_Y}) scale(${GLYPH_SCALE.toFixed(10)}) translate(-316 -2)`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg"${sizeAttr} viewBox="0 0 64 64">`,
    `  <rect x="1.5" y="1.5" width="61" height="61" rx="5.5" fill="${palette.bgHex}" stroke="${palette.borderHex}" stroke-width="3"/>`,
    `  <g transform="${transform}">`,
    `    <path d="${WORDMARK_LAST_R_MAIN_PATH}" fill="${palette.letterHex}"/>`,
    `    <path d="${WORDMARK_LAST_R_LEG_PATH}" fill="${palette.legHex}"/>`,
    `  </g>`,
    `</svg>`,
    "",
  ].join("\n");
}

function writeOut(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
  console.log(`wrote ${path} (${data.length} bytes)`);
}

const palette = PALETTES.carbon;
const customOut = process.argv[2];

if (customOut && !customOut.startsWith("--")) {
  const png1024 = encodePng(renderRgba(palette, 1024, 4), 1024);
  writeOut(customOut, png1024);
} else {
  const png1024 = encodePng(renderRgba(palette, 1024, 4), 1024);
  writeOut("app-icon.png", png1024);
  writeOut("frontend/public/favicon.svg", buildSvg(palette));
  writeOut("src-tauri/icons/icon.svg", buildSvg(palette, ' width="1024" height="1024"'));

  if (process.argv.includes("--write-tauri-rasters")) {
    const iconsDir = "src-tauri/icons";
    writeOut(join(iconsDir, "icon.png"), png1024);
    writeOut(join(iconsDir, "32x32.png"), encodePng(renderRgba(palette, 32, 8), 32));
    writeOut(join(iconsDir, "64x64.png"), encodePng(renderRgba(palette, 64, 8), 64));
    writeOut(join(iconsDir, "128x128.png"), encodePng(renderRgba(palette, 128, 4), 128));
    writeOut(join(iconsDir, "128x128@2x.png"), encodePng(renderRgba(palette, 256, 4), 256));

    const icoSizes = [16, 24, 32, 48, 64, 256];
    const frames = icoSizes.map((s) => ({
      size: s,
      png: encodePng(renderRgba(palette, s, s <= 64 ? 8 : 4), s),
    }));
    writeOut(join(iconsDir, "icon.ico"), encodeIco(frames));
  }
}
