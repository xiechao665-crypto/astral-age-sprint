// main.ts — Astral Age Sprint entry program (make.fun, Node 22, stdlib only).
//
// The video itself (video.mp4, 60 s vertical 1080x1920) and its judge sheet
// (keyframes.jpg, 1004x886) were made before entry by the repository's own
// programs (render-frames.mjs + audio.mjs + build-video.sh, ffmpeg per the
// kit's exact commands). This program does exactly what the kit requires:
// copy keyframes.jpg to $MAKEFUN_OUTPUT_DIR/entry.png, verify it passes the
// gate (PNG/JPEG, at most 1024x1024 px, at most 1,048,576 bytes), and print
// the output path. No network, no dependencies, no randomness.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_BYTES = 1048576;
const MAX_DIM = 1024;

// Read JPEG dimensions from the SOF0/SOF2 marker (keyframes.jpg is a JPEG).
function jpegDimensions(buf: Buffer): { width: number; height: number } {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error("not a JPEG file");
  let off = 2;
  while (off + 9 < buf.length) {
    if (buf[off] !== 0xff) throw new Error("corrupt JPEG marker stream");
    const marker = buf[off + 1];
    const len = buf.readUInt16BE(off + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buf.readUInt16BE(off + 5), width: buf.readUInt16BE(off + 7) };
    }
    off += 2 + len;
  }
  throw new Error("no JPEG SOF marker found");
}

const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
const src = join(dirname(fileURLToPath(import.meta.url)), "keyframes.jpg");
const out = join(outDir, "entry.png");

if (!existsSync(src)) throw new Error(`missing sheet: ${src} (run build-video.sh first)`);
mkdirSync(outDir, { recursive: true });
copyFileSync(src, out);

// Gate: at most 1024x1024 px and at most 1,048,576 bytes, else never judged.
const bytes = statSync(out).size;
if (bytes > MAX_BYTES) throw new Error(`gate fail: entry.png is ${bytes} bytes (> ${MAX_BYTES})`);
const { width, height } = jpegDimensions(readFileSync(out));
if (width > MAX_DIM || height > MAX_DIM) {
  throw new Error(`gate fail: entry.png is ${width}x${height} (> ${MAX_DIM}x${MAX_DIM})`);
}
console.error(`entry: ${width}x${height}, ${bytes} bytes (gate: <=1024x1024, <=1048576 bytes)`);
console.log(out);
