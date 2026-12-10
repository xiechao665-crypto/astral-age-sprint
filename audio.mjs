// audio.mjs — original 80s New Age synth-pad soundtrack for Astral Age.
// Node 22+, standard library only, fully deterministic (no randomness at all).
// 60 s stereo 44.1 kHz 16-bit WAV: slow pad chords (Am9 - Fmaj7 - Cmaj7 - G6),
// a sparse A-minor-pentatonic pluck melody, gentle echo. No samples, no loops
// from anywhere else: every sample is computed here from sine partials.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SR = 44100;
const DUR = 60;
const N = SR * DUR;
const out = new Float32Array(N * 2);

// Chord progression: [root midi, chord tones in semitone offsets from root].
// Am9: A C E B | Fmaj7: F A C E | Cmaj7: C E G B | G6: G B D E
const CHORDS = [
  { root: 45, tones: [0, 3, 7, 14], dur: 15 }, // A2 Am9
  { root: 41, tones: [0, 4, 7, 11], dur: 15 }, // F2 Fmaj7
  { root: 48, tones: [0, 4, 7, 11], dur: 15 }, // C3 Cmaj7
  { root: 43, tones: [0, 4, 7, 9], dur: 15 }, // G2 G6
];
const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

// Pad: each chord tone = fundamental + octave + soft fifth partial, slow
// attack (4 s) and release (4 s), gentle 0.08 Hz swell LFO.
let t = 0;
for (const chord of CHORDS) {
  const start = Math.floor(t * SR);
  const len = Math.floor(chord.dur * SR);
  for (const off of chord.tones) {
    const f = midiToFreq(chord.root + off);
    const f2 = f * 2, f3 = f * 1.5;
    for (let i = 0; i < len; i++) {
      const tt = i / SR;
      const env = Math.min(1, tt / 4) * Math.min(1, (chord.dur - tt) / 4);
      const swell = 0.85 + 0.15 * Math.sin(2 * Math.PI * 0.08 * (t + tt) + off);
      const s =
        Math.sin(2 * Math.PI * f * tt) * 0.5 +
        Math.sin(2 * Math.PI * f2 * tt + 0.4) * 0.16 +
        Math.sin(2 * Math.PI * f3 * tt + 1.1) * 0.12;
      const v = s * env * swell * 0.055;
      const idx = (start + i) * 2;
      out[idx] += v;
      out[idx + 1] += v * 0.94;
    }
  }
  t += chord.dur;
}

// Pluck melody: A minor pentatonic (A C D E G) across two octaves, one note
// every 2.5 s starting at 5 s, sine with exponential decay + a touch of detune.
const PENTA = [69, 72, 74, 76, 79, 81, 84, 86, 88, 91];
const NOTES = [0, 2, 4, 7, 5, 8, 6, 9, 7, 5, 3, 6, 4, 8, 9, 7, 5, 2, 4, 6];
NOTES.forEach((n, k) => {
  const start = Math.floor((5 + k * 2.5) * SR);
  const len = Math.floor(2.2 * SR);
  const f = midiToFreq(PENTA[n]);
  for (let i = 0; i < len && start + i < N; i++) {
    const tt = i / SR;
    const env = Math.exp(-tt * 2.4);
    const s = Math.sin(2 * Math.PI * f * tt) + 0.3 * Math.sin(2 * Math.PI * f * 2.003 * tt);
    const v = s * env * 0.075;
    const idx = (start + i) * 2;
    const pan = k % 2 === 0 ? 1.0 : 0.85;
    out[idx] += v * pan;
    out[idx + 1] += v * (2 - pan);
  }
});

// Simple echo: 0.42 s feedback delay, wet 0.28 (spacey 80s pad feel).
const delay = Math.floor(0.42 * SR);
for (let i = delay; i < N; i++) {
  out[i * 2] += out[(i - delay) * 2] * 0.28;
  out[i * 2 + 1] += out[(i - delay) * 2 + 1] * 0.28;
}

// Master fade in/out (2 s) + normalize to -3 dBFS peak.
let peak = 0;
for (let i = 0; i < N * 2; i++) {
  const tt = i / 2 / SR;
  const env = Math.min(1, tt / 2) * Math.min(1, (DUR - tt) / 2);
  out[i] *= env;
  const a = Math.abs(out[i]);
  if (a > peak) peak = a;
}
const gain = 0.7079 / (peak || 1);

// Write 16-bit PCM WAV.
const wav = Buffer.alloc(44 + N * 4);
wav.write("RIFF", 0);
wav.writeUInt32LE(36 + N * 4, 4);
wav.write("WAVE", 8);
wav.write("fmt ", 12);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); // PCM
wav.writeUInt16LE(2, 22); // stereo
wav.writeUInt32LE(SR, 24);
wav.writeUInt32LE(SR * 4, 28);
wav.writeUInt16LE(4, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N * 2; i++) {
  const v = Math.max(-1, Math.min(1, out[i] * gain));
  wav.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
}
const outPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "audio.wav");
fs.writeFileSync(outPath, wav);
console.log(`${outPath} (${(wav.length / 1024 / 1024).toFixed(2)} MB, peak before norm ${peak.toFixed(3)})`);
