// render-frames.mjs — Astral Age Sprint: procedural 80s New Age space-magic frames.
// Node 22+, standard library only, no network, fully deterministic (seeded PRNG).
// Renders 8 distinct 1080x1920 (9:16) frames: one per shot of the 60 s pilot.
// Frame order = shot order = sampling order of the judge's sheet (1/16 in, then
// every 1/8). Frame 1 is the opening hook: giant moon + the hooded star-witch.
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";

const W = 1080;
const H = 1920;
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "frames");
fs.mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------------------
// Deterministic PRNG (mulberry32) — no clock, no Math.random anywhere.
// ---------------------------------------------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Value noise (deterministic integer lattice hash + smoothstep interpolation)
// ---------------------------------------------------------------------------
function hash2(ix, iy, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function fbm(x, y, seed) {
  return (
    vnoise(x, y, seed) * 0.55 +
    vnoise(x * 2.13 + 11.7, y * 2.13 + 5.3, seed + 7) * 0.3 +
    vnoise(x * 4.31 + 3.1, y * 4.31 + 9.8, seed + 13) * 0.15
  );
}

// ---------------------------------------------------------------------------
// CRC32 (for the hand-rolled PNG encoder) + PNG writer (zlib.deflateSync)
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgb) {
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter: None
    rgb.copy(raw, y * (1 + w * 3) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Frame buffer + drawing primitives (all additive/clamped, no external deps)
// ---------------------------------------------------------------------------
const GLOW_SPRITE = (() => {
  const S = 96;
  const sp = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (x + 0.5) / S - 0.5, dy = (y + 0.5) / S - 0.5;
      const d = Math.sqrt(dx * dx + dy * dy) * 2; // 0..~1.41
      const f = d >= 1 ? 0 : (1 - d) * (1 - d) * (1 + 2 * d * 0.35);
      sp[y * S + x] = f;
    }
  }
  return { data: sp, size: S };
})();

class Frame {
  constructor() {
    this.buf = Buffer.alloc(W * H * 3, 0);
  }
  px(x, y) {
    return (y * W + x) * 3;
  }
  // Vertical gradient through colour stops [[t, r, g, b], ...] (t in 0..1).
  gradient(stops) {
    for (let y = 0; y < H; y++) {
      const t = y / (H - 1);
      let i = 0;
      while (i < stops.length - 2 && t > stops[i + 1][0]) i++;
      const a = stops[i], b = stops[i + 1];
      const f = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0] || 1)));
      const r = a[1] + (b[1] - a[1]) * f;
      const g = a[2] + (b[2] - a[2]) * f;
      const bl = a[3] + (b[3] - a[3]) * f;
      let o = y * W * 3;
      for (let x = 0; x < W; x++, o += 3) {
        this.buf[o] = r; this.buf[o + 1] = g; this.buf[o + 2] = bl;
      }
    }
  }
  // Nebula: fbm clouds at half resolution, tinted between two palettes,
  // bilinear-upsampled and added into the frame.
  nebula(seed, colA, colB, colC, alpha, scale = 1) {
    const nw = 270, nh = 480;
    const neb = new Float32Array(nw * nh * 3);
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        const nx = (x / nw) * 6 * scale, ny = (y / nh) * 10.6 * scale;
        const n = fbm(nx, ny, seed);
        const m = fbm(nx * 0.6 + 40, ny * 0.6 + 17, seed + 31);
        const v = Math.pow(Math.max(0, n - 0.28) / 0.72, 1.4);
        const mix = Math.min(1, Math.max(0, m));
        let r = colA[0] + (colB[0] - colA[0]) * mix;
        let g = colA[1] + (colB[1] - colA[1]) * mix;
        let b = colA[2] + (colB[2] - colA[2]) * mix;
        // gold ember pockets where the second noise peaks
        const e = Math.pow(Math.max(0, fbm(nx * 0.8 + 80, ny * 0.8 + 3, seed + 57) - 0.62) / 0.38, 2);
        r += (colC[0] - r) * e; g += (colC[1] - g) * e; b += (colC[2] - b) * e;
        const o = (y * nw + x) * 3;
        neb[o] = r * v; neb[o + 1] = g * v; neb[o + 2] = b * v;
      }
    }
    // Bilinear upscale + add.
    for (let y = 0; y < H; y++) {
      const sy = (y / H) * (nh - 1);
      const y0 = Math.floor(sy), y1 = Math.min(nh - 1, y0 + 1), fy = sy - y0;
      for (let x = 0; x < W; x++) {
        const sx = (x / W) * (nw - 1);
        const x0 = Math.floor(sx), x1 = Math.min(nw - 1, x0 + 1), fx = sx - x0;
        const o00 = (y0 * nw + x0) * 3, o10 = (y0 * nw + x1) * 3;
        const o01 = (y1 * nw + x0) * 3, o11 = (y1 * nw + x1) * 3;
        const o = (y * W + x) * 3;
        for (let c = 0; c < 3; c++) {
          const v =
            (neb[o00 + c] * (1 - fx) + neb[o10 + c] * fx) * (1 - fy) +
            (neb[o01 + c] * (1 - fx) + neb[o11 + c] * fx) * fy;
          const nv = this.buf[o + c] + v * alpha;
          this.buf[o + c] = nv > 255 ? 255 : nv;
        }
      }
    }
  }
  // Additive radial glow stamp.
  glow(cx, cy, rad, r, g, b, strength = 1) {
    const S = GLOW_SPRITE.size, sp = GLOW_SPRITE.data;
    const x0 = Math.max(0, Math.floor(cx - rad)), x1 = Math.min(W - 1, Math.ceil(cx + rad));
    const y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(H - 1, Math.ceil(cy + rad));
    for (let y = y0; y <= y1; y++) {
      const sy = Math.floor(((y - (cy - rad)) / (2 * rad)) * S);
      if (sy < 0 || sy >= S) continue;
      for (let x = x0; x <= x1; x++) {
        const sx = Math.floor(((x - (cx - rad)) / (2 * rad)) * S);
        if (sx < 0 || sx >= S) continue;
        const f = sp[sy * S + sx] * strength;
        if (f <= 0.003) continue;
        const o = (y * W + x) * 3;
        let v = this.buf[o] + r * f; this.buf[o] = v > 255 ? 255 : v;
        v = this.buf[o + 1] + g * f; this.buf[o + 1] = v > 255 ? 255 : v;
        v = this.buf[o + 2] + b * f; this.buf[o + 2] = v > 255 ? 255 : v;
      }
    }
  }
  // Opaque (or alpha-blended) filled disc via row spans.
  disc(cx, cy, rad, col, alpha = 1) {
    const [r, g, b] = col;
    const y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(H - 1, Math.ceil(cy + rad));
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      const dx = Math.sqrt(Math.max(0, rad * rad - dy * dy));
      const x0 = Math.max(0, Math.floor(cx - dx)), x1 = Math.min(W - 1, Math.ceil(cx + dx));
      for (let x = x0; x <= x1; x++) {
        const o = (y * W + x) * 3;
        if (alpha >= 1) {
          this.buf[o] = r; this.buf[o + 1] = g; this.buf[o + 2] = b;
        } else {
          this.buf[o] += (r - this.buf[o]) * alpha;
          this.buf[o + 1] += (g - this.buf[o + 1]) * alpha;
          this.buf[o + 2] += (b - this.buf[o + 2]) * alpha;
        }
      }
    }
  }
  // Radially shaded disc (bright centre -> edge colour).
  discRadial(cx, cy, rad, inner, outer) {
    const y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(H - 1, Math.ceil(cy + rad));
    for (let y = y0; y <= y1; y++) {
      const dy = (y - cy) / rad;
      const dx = Math.sqrt(Math.max(0, 1 - dy * dy));
      const x0 = Math.max(0, Math.floor(cx - dx * rad)), x1 = Math.min(W - 1, Math.ceil(cx + dx * rad));
      for (let x = x0; x <= x1; x++) {
        const d = Math.sqrt(((x - cx) / rad) ** 2 + dy * dy);
        const f = Math.min(1, d);
        const o = (y * W + x) * 3;
        this.buf[o] = inner[0] + (outer[0] - inner[0]) * f;
        this.buf[o + 1] = inner[1] + (outer[1] - inner[1]) * f;
        this.buf[o + 2] = inner[2] + (outer[2] - inner[2]) * f;
      }
    }
  }
  // Crescent moon: shaded disc minus an offset disc (exact row-span subtraction).
  crescent(cx, cy, rad, offX, offY, inner, outer) {
    const y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(H - 1, Math.ceil(cy + rad));
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      const dx = Math.sqrt(Math.max(0, rad * rad - dy * dy));
      let x0 = cx - dx, x1 = cx + dx;
      const sdy = y - (cy + offY);
      if (Math.abs(sdy) < rad) {
        const sdx = Math.sqrt(Math.max(0, rad * rad - sdy * sdy));
        const sx0 = cx + offX - sdx, sx1 = cx + offX + sdx;
        // keep the part of [x0,x1] outside [sx0,sx1]; crescent opens to the left
        if (sx0 > x0 && sx0 < x1) x1 = Math.min(x1, sx0);
      }
      const d0 = Math.max(0, Math.floor(x0)), d1 = Math.min(W - 1, Math.ceil(x1));
      for (let x = d0; x <= d1; x++) {
        const d = Math.min(1, Math.sqrt(((x - cx) / rad) ** 2 + (dy / rad) ** 2));
        const o = (y * W + x) * 3;
        this.buf[o] = inner[0] + (outer[0] - inner[0]) * d;
        this.buf[o + 1] = inner[1] + (outer[1] - inner[1]) * d;
        this.buf[o + 2] = inner[2] + (outer[2] - inner[2]) * d;
      }
    }
  }
  // Scanline polygon fill.
  poly(points, col, alpha = 1) {
    const [r, g, b] = col;
    let minY = Infinity, maxY = -Infinity;
    for (const [, y] of points) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
    const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(H - 1, Math.ceil(maxY));
    for (let y = y0; y <= y1; y++) {
      const xs = [];
      for (let i = 0; i < points.length; i++) {
        const [x1, y1p] = points[i], [x2, y2p] = points[(i + 1) % points.length];
        if ((y1p <= y && y2p > y) || (y2p <= y && y1p > y)) {
          xs.push(x1 + ((y - y1p) / (y2p - y1p)) * (x2 - x1));
        }
      }
      xs.sort((a, c) => a - c);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xa = Math.max(0, Math.floor(xs[k])), xb = Math.min(W - 1, Math.ceil(xs[k + 1]));
        for (let x = xa; x <= xb; x++) {
          const o = (y * W + x) * 3;
          if (alpha >= 1) {
            this.buf[o] = r; this.buf[o + 1] = g; this.buf[o + 2] = b;
          } else {
            this.buf[o] += (r - this.buf[o]) * alpha;
            this.buf[o + 1] += (g - this.buf[o + 1]) * alpha;
            this.buf[o + 2] += (b - this.buf[o + 2]) * alpha;
          }
        }
      }
    }
  }
  // Polygon filled with a vertical gradient (top colour -> bottom colour).
  polyGrad(points, top, bot) {
    let minY = Infinity, maxY = -Infinity;
    for (const [, y] of points) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
    const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(H - 1, Math.ceil(maxY));
    for (let y = y0; y <= y1; y++) {
      const f = Math.min(1, Math.max(0, (y - minY) / (maxY - minY || 1)));
      const r = top[0] + (bot[0] - top[0]) * f;
      const g = top[1] + (bot[1] - top[1]) * f;
      const b = top[2] + (bot[2] - top[2]) * f;
      const xs = [];
      for (let i = 0; i < points.length; i++) {
        const [x1, y1p] = points[i], [x2, y2p] = points[(i + 1) % points.length];
        if ((y1p <= y && y2p > y) || (y2p <= y && y1p > y)) {
          xs.push(x1 + ((y - y1p) / (y2p - y1p)) * (x2 - x1));
        }
      }
      xs.sort((a, c) => a - c);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xa = Math.max(0, Math.floor(xs[k])), xb = Math.min(W - 1, Math.ceil(xs[k + 1]));
        for (let x = xa; x <= xb; x++) {
          const o = (y * W + x) * 3;
          this.buf[o] = r; this.buf[o + 1] = g; this.buf[o + 2] = b;
        }
      }
    }
  }
  // Thick line by stamping discs along the segment.
  line(x1, y1, x2, y2, width, col, alpha = 1) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(2, Math.ceil(len / Math.max(1, width * 0.4)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.disc(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, width / 2, col, alpha);
    }
  }
  // Star: bright core + 4-point sparkle (only for the brightest ones).
  star(x, y, size, col, sparkle = false) {
    this.disc(x, y, Math.max(1, size * 0.45), col);
    if (sparkle) {
      const L = size * 3.2;
      this.line(x - L, y, x + L, y, Math.max(1, size * 0.28), col, 0.85);
      this.line(x, y - L, x, y + L, Math.max(1, size * 0.28), col, 0.85);
      this.glow(x, y, size * 6, col[0], col[1], col[2], 0.5);
    } else if (size >= 2) {
      this.glow(x, y, size * 3.5, col[0], col[1], col[2], 0.35);
    }
  }
  starfield(rand, count, yMin, yMax, bright = 0.06) {
    for (let i = 0; i < count; i++) {
      const x = rand() * W, y = yMin + rand() * (yMax - yMin);
      const r = rand();
      const size = r < 0.5 ? 1 : r < 0.8 ? 1.6 : r < 0.95 ? 2.4 : 3.4;
      const warm = rand();
      const col =
        warm < 0.6 ? [255, 255, 255] :
        warm < 0.8 ? [255, 226, 170] :
        warm < 0.92 ? [190, 225, 255] : [255, 190, 225];
      this.star(x, y, size, col, r > 1 - bright);
    }
  }
  // Sine ridge across the bottom (ground / crystal ridge).
  ridge(baseY, amp, col, rand, phase, freq = 2.2) {
    const pts = [[-10, H + 10]];
    for (let x = 0; x <= W; x += 18) {
      pts.push([x, baseY + Math.sin(x / W * Math.PI * freq + phase) * amp + (rand() - 0.5) * amp * 0.35]);
    }
    pts.push([W + 10, H + 10]);
    this.poly(pts, col);
  }
  // Glowing ring (stroked circle) via small disc stamps.
  ring(cx, cy, rad, thick, col, alpha = 1) {
    const steps = Math.max(48, Math.floor(rad * 1.4));
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      this.disc(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, thick / 2, col, alpha);
    }
  }
  // Tilted ellipse ring (planet ring): back half, then caller draws planet, then front half.
  ellipseArc(cx, cy, rx, ry, rot, a0, a1, thick, col, alpha = 1) {
    const steps = Math.max(40, Math.floor(Math.abs(a1 - a0) * rx * 0.05));
    for (let i = 0; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps;
      const ex = Math.cos(a) * rx, ey = Math.sin(a) * ry;
      const x = cx + ex * Math.cos(rot) - ey * Math.sin(rot);
      const y = cy + ex * Math.sin(rot) + ey * Math.cos(rot);
      this.disc(x, y, thick / 2, col, alpha);
    }
  }
  // Small floating crystal (diamond) with light top facet.
  crystal(cx, cy, s, colTop, colBot, glowCol) {
    this.glow(cx, cy, s * 1.6, glowCol[0], glowCol[1], glowCol[2], 0.4);
    this.polyGrad(
      [[cx, cy - s], [cx + s * 0.55, cy], [cx, cy + s], [cx - s * 0.55, cy]],
      colTop, colBot
    );
    this.line(cx, cy - s, cx, cy + s, Math.max(1, s * 0.06), [255, 255, 255], 0.5);
  }
  // Comet: glowing head + fading tail along a direction.
  comet(x, y, ang, len, col) {
    const dx = Math.cos(ang), dy = Math.sin(ang);
    for (let i = 0; i < 26; i++) {
      const t = i / 26;
      const px = x - dx * len * t, py = y - dy * len * t;
      const s = 1 + (1 - t) * 3;
      this.glow(px, py, s * 7, col[0], col[1], col[2], (1 - t) * 0.55);
    }
    this.disc(x, y, 4.5, [255, 255, 255]);
    this.glow(x, y, 26, 255, 250, 230, 0.9);
  }
}

// ---------------------------------------------------------------------------
// The star-witch — original hooded traveller, drawn as a dark silhouette with
// a violet rim light and glowing eyes. Local coords: origin at feet, y up.
// Poses: 'staff' | 'raise' | 'cast' | 'walk'.
// ---------------------------------------------------------------------------
function drawWitch(f, cx, feetY, s, pose, rim = [150, 110, 255]) {
  const P = (pts, dx = 0, dy = 0) => pts.map(([x, y]) => [cx + (x + dx) * s, feetY + (y + dy) * s]);
  const SIL = [10, 6, 24]; // near-black violet silhouette
  const draw = (off) => {
    // trailing cloak
    f.poly(P([[-0.30, -1.55], [-0.62, -0.35], [-0.86, 0.02], [-0.55, 0.06], [-0.34, -0.75]], off, 0), off === 0 ? SIL : rim);
    // robe
    f.poly(P([
      [-0.30, -2.10], [0.30, -2.10], [0.27, -1.35], [0.40, -0.60], [0.58, -0.02],
      [0.34, 0.03], [0.12, -0.05], [-0.10, 0.04], [-0.34, 0.0], [-0.56, -0.02],
      [-0.42, -0.62], [-0.28, -1.35],
    ], off, 0), off === 0 ? SIL : rim);
    // hood
    f.poly(P([
      [-0.36, -2.26], [-0.20, -2.86], [0, -3.06], [0.20, -2.86], [0.36, -2.26],
      [0.24, -2.02], [-0.24, -2.02],
    ], off, 0), off === 0 ? SIL : rim);
    // face shadow inside the hood
    f.disc(cx + off * s, feetY - 2.52 * s, 0.17 * s, [4, 2, 12]);
    // arms per pose
    if (pose === "raise" || pose === "cast") {
      f.poly(P([[0.24, -2.10], [0.72, -2.82], [0.80, -2.70], [0.34, -1.92]], off, 0), off === 0 ? SIL : rim);
      f.poly(P([[-0.24, -2.10], [-0.72, -2.82], [-0.80, -2.70], [-0.34, -1.92]], off, 0), off === 0 ? SIL : rim);
    } else if (pose === "walk") {
      f.poly(P([[0.24, -2.05], [0.52, -1.55], [0.58, -1.42], [0.32, -1.85]], off, 0), off === 0 ? SIL : rim);
      f.poly(P([[-0.24, -2.05], [-0.44, -1.60], [-0.38, -1.48], [-0.30, -1.88]], off, 0), off === 0 ? SIL : rim);
    } else { // staff
      f.poly(P([[0.24, -2.05], [0.55, -1.62], [0.60, -1.50], [0.32, -1.86]], off, 0), off === 0 ? SIL : rim);
      f.poly(P([[-0.24, -2.05], [-0.40, -1.62], [-0.34, -1.50], [-0.30, -1.86]], off, 0), off === 0 ? SIL : rim);
    }
  };
  draw(-0.018); // rim light, offset to the left
  draw(0);
  // glowing eyes
  const eyeY = feetY - 2.52 * s, eyeDx = 0.068 * s;
  f.glow(cx - eyeDx, eyeY, s * 0.075, 140, 240, 255, 0.95);
  f.glow(cx + eyeDx, eyeY, s * 0.075, 140, 240, 255, 0.95);
  f.disc(cx - eyeDx, eyeY, Math.max(1.5, s * 0.016), [190, 250, 255]);
  f.disc(cx + eyeDx, eyeY, Math.max(1.5, s * 0.016), [190, 250, 255]);
  // staff + orb (not for 'cast', which raises both hands to a starburst)
  if (pose === "staff" || pose === "walk" || pose === "raise") {
    const hx = pose === "raise" ? 0.78 : 0.60;
    const hy = pose === "raise" ? -2.78 : -1.56;
    const tx = cx + hx * s, ty = feetY + hy * s;
    const bx = cx + (hx - 0.10) * s, by = feetY - 0.10 * s;
    f.line(bx, by, tx, ty - 0.35 * s, Math.max(3, s * 0.02), [26, 16, 48]);
    f.line(bx, by, tx, ty - 0.35 * s, Math.max(1, s * 0.008), [190, 160, 255], 0.7);
    const orbR = pose === "raise" ? 0.16 * s : 0.11 * s;
    f.glow(tx, ty - 0.38 * s, orbR * 3.2, 255, 210, 130, 0.95);
    f.glow(tx, ty - 0.38 * s, orbR * 1.4, 160, 220, 255, 0.8);
    f.disc(tx, ty - 0.38 * s, orbR, [255, 240, 200]);
  }
  if (pose === "cast") {
    // starburst between the raised hands
    const bx = cx, by = feetY - 3.15 * s;
    f.glow(bx, by, s * 0.9, 255, 220, 150, 1.0);
    f.glow(bx, by, s * 0.45, 170, 230, 255, 0.9);
    f.disc(bx, by, s * 0.10, [255, 255, 255]);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      f.line(bx, by, bx + Math.cos(a) * s * 0.75, by + Math.sin(a) * s * 0.75, 3, [255, 230, 170], 0.8);
    }
  }
  return { headX: cx, headY: feetY - 2.55 * s };
}

// ---------------------------------------------------------------------------
// Shared sky: gradient + nebula + stars (palette shifts per shot for the arc)
// ---------------------------------------------------------------------------
function sky(f, rand, seed, top, mid, bot, nebA, nebB, nebC, starCount = 650) {
  f.gradient([[0, ...top], [0.55, ...mid], [1, ...bot]]);
  f.nebula(seed, nebA, nebB, nebC, 0.85);
  f.starfield(rand, starCount, 0, H * 0.92);
}

// ---------------------------------------------------------------------------
// The 8 shots — a visual arc: hook -> wonder -> mystery -> intimacy ->
// threshold -> journey -> power -> homecoming.
// ---------------------------------------------------------------------------
const SHOTS = [
  // 1 — HOOK: giant full moon, witch on a crystal ridge, comet overhead.
  (f, rand) => {
    sky(f, rand, 101, [8, 4, 26], [38, 16, 74], [10, 6, 30],
      [120, 60, 190], [40, 140, 170], [255, 200, 110]);
    f.glow(540, 700, 560, 255, 210, 130, 0.55);
    f.glow(540, 700, 330, 255, 230, 170, 0.7);
    f.discRadial(540, 700, 300, [255, 246, 220], [238, 200, 140]);
    // moon craters (soft darker patches)
    const craters = [[470, 620, 42], [610, 760, 55], [540, 830, 30], [660, 600, 26], [430, 780, 22]];
    for (const [x, y, r] of craters) f.disc(x, y, r, [226, 192, 132], 0.55);
    f.comet(880, 260, Math.PI * 0.78, 300, [180, 220, 255]);
    // crystal ridge + witch
    f.ridge(1560, 90, [16, 8, 36], rand, 1.2);
    f.ridge(1680, 70, [10, 5, 24], rand, 4.1);
    f.crystal(180, 1520, 46, [200, 170, 255], [60, 30, 110], [170, 130, 255]);
    f.crystal(930, 1560, 34, [170, 240, 255], [30, 70, 110], [120, 220, 255]);
    drawWitch(f, 540, 1560, 210, "staff", [255, 200, 120]);
    f.glow(540, 1560 - 2.5 * 210, 200, 255, 210, 140, 0.25);
  },
  // 2 — The staff rises: beam of light, comet rain, rune ring around the orb.
  (f, rand) => {
    sky(f, rand, 202, [6, 6, 32], [52, 22, 96], [12, 8, 34],
      [150, 70, 210], [50, 160, 190], [255, 190, 120]);
    f.comet(240, 300, Math.PI * 0.72, 260, [200, 230, 255]);
    f.comet(900, 180, Math.PI * 0.85, 220, [255, 210, 160]);
    const w = drawWitch(f, 540, 1620, 230, "raise", [140, 220, 255]);
    // light beam from the orb up through the sky
    const ox = 540 + 0.78 * 230, oy = 1620 - 2.78 * 230 - 0.38 * 230;
    f.glow(ox, oy, 260, 255, 220, 150, 0.9);
    for (let i = 0; i < 40; i++) {
      const t = i / 40;
      const bx = ox + (rand() - 0.5) * 26 * (1 + t * 3);
      const by = oy - t * 1050;
      f.glow(bx, by, 60 * (1 - t * 0.6), 255, 220, 150, 0.5 * (1 - t));
    }
    f.line(ox, oy, ox, 60, 10, [255, 235, 180], 0.55);
    // rune ring circling the orb
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const rx = ox + Math.cos(a) * 150, ry = oy + Math.sin(a) * 150;
      f.glow(rx, ry, 22, 150, 230, 255, 0.8);
      f.disc(rx, ry, 5, [200, 245, 255]);
    }
    f.ring(ox, oy, 150, 4, [170, 230, 255], 0.8);
    f.ridge(1660, 80, [12, 6, 30], rand, 2.6);
    f.crystal(140, 1620, 40, [190, 160, 255], [50, 26, 100], [170, 130, 255]);
    f.crystal(960, 1660, 30, [160, 235, 255], [26, 66, 104], [120, 220, 255]);
  },
  // 3 — Chrome geometry over a mirror lake: floating pyramid + torus, runes.
  (f, rand) => {
    sky(f, rand, 303, [8, 10, 34], [20, 70, 96], [10, 14, 40],
      [60, 180, 200], [190, 80, 200], [255, 210, 130]);
    // lake: dark mirror band with reflected light
    f.poly([[0, 1420], [1080, 1420], [1080, 1920], [0, 1920]], [8, 14, 34]);
    f.glow(540, 1420, 420, 90, 170, 200, 0.5);
    // chrome pyramid (gradient facets + specular edge)
    f.polyGrad([[540, 560], [300, 1080], [780, 1080]], [235, 240, 255], [120, 90, 190]);
    f.polyGrad([[540, 560], [780, 1080], [540, 1080]], [190, 200, 255], [70, 50, 130]);
    f.line(540, 560, 300, 1080, 4, [255, 255, 255], 0.9);
    f.line(540, 560, 780, 1080, 4, [255, 255, 255], 0.9);
    f.line(300, 1080, 780, 1080, 4, [200, 220, 255], 0.7);
    // chrome torus floating above the pyramid
    f.glow(540, 420, 200, 160, 220, 255, 0.7);
    f.ring(540, 420, 130, 34, [210, 220, 255]);
    f.ring(540, 420, 130, 14, [140, 120, 220], 0.8);
    // reflection in the lake
    f.polyGrad([[540, 1420], [340, 1680], [740, 1680]], [90, 130, 200], [20, 30, 70]);
    f.line(340, 1420, 740, 1420, 3, [150, 200, 255], 0.6);
    // rune stones along the shore
    for (let i = 0; i < 7; i++) {
      const x = 90 + i * 150 + (rand() - 0.5) * 40;
      const y = 1400 + Math.sin(i * 1.3) * 14;
      f.glow(x, y, 26, 140, 230, 255, 0.7);
      f.disc(x, y, 6, [210, 245, 255]);
    }
    drawWitch(f, 180, 1420, 120, "staff", [150, 220, 255]);
  },
  // 4 — CLOSE-UP: the hooded face, glowing eyes, sigil ring, nebula bokeh.
  (f, rand) => {
    sky(f, rand, 404, [10, 4, 30], [64, 24, 96], [14, 8, 36],
      [170, 80, 210], [60, 150, 190], [255, 190, 120]);
    // soft bokeh orbs
    for (let i = 0; i < 14; i++) {
      const x = rand() * W, y = 200 + rand() * 1400;
      const r = 26 + rand() * 70;
      const c = rand() < 0.5 ? [150, 110, 255] : [90, 200, 220];
      f.glow(x, y, r, c[0], c[1], c[2], 0.35);
    }
    // big hooded figure, close
    const w = drawWitch(f, 540, 1750, 430, "staff", [190, 160, 255]);
    // sigil ring circling the head
    const hx = 540, hy = 1750 - 2.55 * 430;
    f.glow(hx, hy, 340, 170, 220, 255, 0.35);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.26;
      const rx = hx + Math.cos(a) * 300, ry = hy + Math.sin(a) * 300;
      f.glow(rx, ry, 30, 160, 230, 255, 0.85);
      f.disc(rx, ry, 7, [220, 248, 255]);
    }
    f.ring(hx, hy, 300, 5, [180, 235, 255], 0.85);
    f.ring(hx, hy, 340, 3, [200, 180, 255], 0.5);
    f.ridge(1800, 60, [10, 5, 24], rand, 0.6);
  },
  // 5 — THE THRESHOLD: glowing stargate ring, crescent moon inside, witch walks in.
  (f, rand) => {
    sky(f, rand, 505, [8, 5, 30], [44, 20, 88], [10, 6, 32],
      [130, 70, 200], [50, 150, 180], [255, 205, 120]);
    // portal ring
    const px = 540, py = 880, pr = 400;
    f.glow(px, py, pr * 1.5, 150, 200, 255, 0.6);
    f.glow(px, py, pr * 1.1, 255, 200, 130, 0.4);
    f.disc(px, py, pr, [16, 10, 44]);
    f.crescent(px + 40, py - 60, 210, 95, 55, [255, 244, 214], [232, 196, 138]);
    f.glow(px + 40, py - 60, 320, 255, 225, 160, 0.5);
    // stars visible through the portal
    for (let i = 0; i < 60; i++) {
      const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * (pr - 30);
      f.disc(px + Math.cos(a) * rr, py + Math.sin(a) * rr, rand() < 0.8 ? 1.6 : 2.6, [255, 255, 255]);
    }
    f.ring(px, py, pr, 26, [210, 225, 255]);
    f.ring(px, py, pr, 10, [150, 190, 255], 0.9);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const rx = px + Math.cos(a) * pr, ry = py + Math.sin(a) * pr;
      f.glow(rx, ry, 26, 255, 215, 150, 0.8);
      f.disc(rx, ry, 5, [255, 240, 200]);
    }
    // light spilling from the portal onto the ground
    f.glow(px, 1560, 420, 160, 200, 255, 0.45);
    f.ridge(1620, 80, [14, 7, 32], rand, 3.3);
    drawWitch(f, 540, 1620, 150, "walk", [170, 210, 255]);
    f.comet(150, 240, Math.PI * 0.7, 240, [200, 230, 255]);
  },
  // 6 — STAR-BRIDGE: witch crosses a bridge of light above a ringed planet.
  (f, rand) => {
    sky(f, rand, 606, [10, 8, 34], [70, 40, 90], [16, 10, 40],
      [220, 140, 90], [60, 160, 180], [255, 210, 130]);
    // ringed planet low in frame (centre high enough that its tilted ring
    // crosses the planet's face inside the frame, front arc in front)
    const pcx = 540, pcy = 1750, pr = 560;
    f.ellipseArc(pcx, pcy, 800, 150, -0.28, Math.PI * 1.05, Math.PI * 1.95, 26, [220, 200, 255], 0.85);
    f.discRadial(pcx, pcy, pr, [255, 214, 150], [150, 90, 60]);
    // planet bands
    for (let i = 0; i < 5; i++) {
      const by = pcy - pr + 130 + i * 130;
      const dy = by - pcy;
      if (Math.abs(dy) >= pr) continue;
      const dx = Math.sqrt(pr * pr - dy * dy);
      f.line(pcx - dx, by, pcx + dx, by, 16 + (i % 2) * 10, [200 - i * 18, 140 - i * 10, 90], 0.35);
    }
    f.ellipseArc(pcx, pcy, 800, 150, -0.28, Math.PI * 0.05, Math.PI * 0.95, 26, [240, 225, 255], 0.95);
    f.glow(pcx, pcy - pr, 300, 255, 210, 140, 0.4);
    // bridge of light, rising left -> right
    for (let i = 0; i < 60; i++) {
      const t = i / 60;
      const bx = 60 + t * 960;
      const by = 1420 - t * 260 + Math.sin(t * Math.PI) * 30;
      f.glow(bx, by, 34 * (1 - t * 0.3), 255, 220, 150, 0.6);
    }
    f.line(60, 1420, 1020, 1160, 8, [255, 235, 180], 0.8);
    f.line(60, 1432, 1020, 1172, 3, [255, 255, 255], 0.7);
    // bridge sparkles
    for (let i = 0; i < 26; i++) {
      const t = rand();
      const bx = 60 + t * 960, by = 1420 - t * 260 + (rand() - 0.5) * 26;
      f.star(bx, by, 2.2, [255, 240, 200], rand() < 0.4);
    }
    drawWitch(f, 620, 1270, 150, "walk", [255, 215, 150]); // feet on the bridge line
    f.comet(880, 220, Math.PI * 0.8, 260, [255, 220, 170]);
  },
  // 7 — THE CASTING: arms raised, starburst, crystals and comet rain.
  (f, rand) => {
    sky(f, rand, 707, [8, 4, 30], [80, 26, 110], [12, 6, 34],
      [210, 80, 200], [60, 170, 200], [255, 200, 120]);
    for (let i = 0; i < 5; i++) {
      f.comet(140 + i * 190 + (rand() - 0.5) * 60, 200 + rand() * 260, Math.PI * (0.72 + rand() * 0.1), 200 + rand() * 120, [200, 230, 255]);
    }
    const w = drawWitch(f, 540, 1640, 240, "cast", [255, 200, 150]);
    // shockwave rings from the starburst
    const bx = 540, by = 1640 - 3.15 * 240;
    f.ring(bx, by, 260, 8, [255, 225, 160], 0.7);
    f.ring(bx, by, 420, 5, [170, 225, 255], 0.55);
    f.ring(bx, by, 580, 3, [220, 180, 255], 0.4);
    // floating crystals catching the light
    f.crystal(170, 900, 52, [255, 220, 170], [120, 60, 40], [255, 200, 120]);
    f.crystal(920, 780, 44, [200, 230, 255], [50, 60, 130], [160, 210, 255]);
    f.crystal(860, 1180, 30, [255, 190, 220], [110, 40, 100], [255, 170, 220]);
    f.crystal(210, 1250, 34, [180, 250, 230], [40, 100, 90], [140, 240, 220]);
    f.ridge(1680, 80, [14, 7, 32], rand, 5.2);
  },
  // 8 — HOMECOMING: witch on the peak, ringed planet + dawn nebula, staff raised.
  (f, rand) => {
    sky(f, rand, 808, [12, 6, 32], [96, 44, 96], [20, 10, 40],
      [255, 150, 110], [80, 140, 200], [255, 215, 140]);
    // dawn glow + ringed planet high
    f.glow(540, 420, 520, 255, 170, 110, 0.5);
    const pcx = 820, pcy = 330, pr = 190;
    f.ellipseArc(pcx, pcy, 300, 58, -0.3, Math.PI * 1.05, Math.PI * 1.95, 12, [255, 220, 190], 0.8);
    f.discRadial(pcx, pcy, pr, [255, 220, 170], [190, 120, 90]);
    f.ellipseArc(pcx, pcy, 300, 58, -0.3, Math.PI * 0.05, Math.PI * 0.95, 12, [255, 235, 210], 0.95);
    f.comet(180, 300, Math.PI * 0.75, 280, [255, 225, 180]);
    // peak + witch, staff raised, echoing frame 1
    f.ridge(1500, 110, [18, 9, 40], rand, 0.9);
    f.ridge(1640, 80, [11, 6, 26], rand, 2.2);
    drawWitch(f, 540, 1560, 215, "raise", [255, 205, 140]);
    // rising star motes
    for (let i = 0; i < 46; i++) {
      const x = 120 + rand() * 840, y = 900 + rand() * 700;
      f.star(x, y, 1.4 + rand() * 1.6, [255, 230, 180], rand() < 0.3);
    }
    f.glow(540, 700, 420, 255, 205, 140, 0.3);
  },
];

// ---------------------------------------------------------------------------
function main() {
  const t0 = Date.now();
  SHOTS.forEach((shot, i) => {
    const f = new Frame();
    const rand = mulberry32(1000 + i * 97);
    shot(f, rand);
    const png = encodePNG(W, H, f.buf);
    const out = path.join(OUT, `frame-${i + 1}.png`);
    fs.writeFileSync(out, png);
    console.log(`frame ${i + 1}: ${out} (${(png.length / 1024).toFixed(0)} KB)`);
  });
  console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
main();
