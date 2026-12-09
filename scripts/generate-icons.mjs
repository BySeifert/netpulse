import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// Pure-Node PNG + multi-resolution Windows ICO generator for NetPulse.
// Renders a crisp anti-aliased geometric network telemetry emblem:
// Obsidian rounded square, 1px hairline border, concentric signal arcs (#38BDF8),
// precision emerald focal pulse node (#10B981).

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function blendPixel(dst, idx, r, g, b, a) {
  if (a <= 0) return;
  const srcA = clamp(a, 0, 1);
  const dstA = dst[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  dst[idx] = Math.round((r * srcA + dst[idx] * dstA * (1 - srcA)) / outA);
  dst[idx + 1] = Math.round((g * srcA + dst[idx + 1] * dstA * (1 - srcA)) / outA);
  dst[idx + 2] = Math.round((b * srcA + dst[idx + 2] * dstA * (1 - srcA)) / outA);
  dst[idx + 3] = Math.round(outA * 255);
}

function roundedRectSdf(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r);
  const qy = Math.abs(py - cy) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function renderNetPulseIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = 1.25 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Normalized coordinates 0..1
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const idx = (y * size + x) * 4;

      // 1. Rounded obsidian base square
      const dBox = roundedRectSdf(u, v, 0.5, 0.5, 0.45, 0.45, 0.16);
      const boxAlpha = 1 - smoothstep(-aa, aa, dBox);
      if (boxAlpha > 0) {
        // Subtle vertical architectural tonal shift (#151B24 -> #0C1016)
        const bgR = Math.round(21 - v * 9);
        const bgG = Math.round(27 - v * 11);
        const bgB = Math.round(36 - v * 14);
        blendPixel(rgba, idx, bgR, bgG, bgB, boxAlpha);

        // 1px-equivalent crisp hairline border
        const borderWidth = Math.max(0.018, 1.4 / size);
        const borderAlpha =
          (1 - smoothstep(-aa, aa, Math.abs(dBox + borderWidth * 0.5) - borderWidth * 0.5)) *
          boxAlpha;
        blendPixel(rgba, idx, 56, 71, 92, borderAlpha * 0.9);
      }

      // 2. Concentric Wi-Fi / radar signal arcs centered at (0.5, 0.72) pointing upward
      const ox = 0.5;
      const oy = 0.72;
      const dx = u - ox;
      const dy = v - oy;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx); // -PI/2 is straight up
      const angleDiff = Math.abs(angle - -Math.PI / 2);
      const halfCone = 0.78; // ~45 deg each side (90 deg total sector)

      const arcs = [
        { r: 0.19, w: 0.036, col: [56, 189, 248], op: 0.95 }, // inner cyan-steel
        { r: 0.32, w: 0.036, col: [56, 189, 248], op: 0.78 }, // mid
        { r: 0.45, w: 0.036, col: [148, 163, 184], op: 0.52 }, // outer slate
      ];

      for (const arc of arcs) {
        const radialDist = Math.abs(dist - arc.r) - arc.w;
        // Rounded arc caps
        let sdf = radialDist;
        if (angleDiff > halfCone) {
          const capX = ox + Math.cos(-Math.PI / 2 + Math.sign(dx || 1) * halfCone) * arc.r;
          const capY = oy + Math.sin(-Math.PI / 2 + Math.sign(dx || 1) * halfCone) * arc.r;
          sdf = Math.hypot(u - capX, v - capY) - arc.w;
        }
        const alpha = (1 - smoothstep(-aa, aa, sdf)) * boxAlpha * arc.op;
        if (alpha > 0) {
          blendPixel(rgba, idx, arc.col[0], arc.col[1], arc.col[2], alpha);
        }
      }

      // 3. Emerald focal pulse dot at (0.5, 0.72)
      const dotR = 0.072;
      const dotAlpha = (1 - smoothstep(-aa, aa, dist - dotR)) * boxAlpha;
      if (dotAlpha > 0) {
        blendPixel(rgba, idx, 16, 185, 129, dotAlpha);
      }

      // Subtle emerald glow halo around focal dot
      const halo = Math.exp(-Math.pow(dist / 0.14, 2)) * 0.22 * boxAlpha;
      if (halo > 0.005) {
        blendPixel(rgba, idx, 16, 185, 129, halo);
      }
    }
  }

  return encodePng(size, size, rgba);
}

function createIcoFromPngs(entries) {
  // ICONDIR header (6 bytes) + ICONDIRENTRY (16 bytes each) + PNG payloads
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;

  for (const { size, png } of entries) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0; // palette
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.png)]);
}

const buildDir = path.resolve(process.cwd(), 'build');
fs.mkdirSync(buildDir, { recursive: true });

const sizes = [16, 24, 32, 48, 64, 128, 256];
const rendered = sizes.map((size) => ({ size, png: renderNetPulseIcon(size) }));

const png256 = rendered.find((r) => r.size === 256).png;
const png32 = rendered.find((r) => r.size === 32).png;
const icoBuf = createIcoFromPngs(rendered);

fs.writeFileSync(path.join(buildDir, 'icon.png'), png256);
fs.writeFileSync(path.join(buildDir, 'tray.png'), png32);
fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuf);

console.log(`[NetPulse] Generated build/icon.png, build/tray.png, build/icon.ico (${icoBuf.length} bytes)`);
