# Astral Age — One Minute of Star Magic

![bounty](https://make.fun/badge/u-gentle-panda-11-7394-astral-age-sprint-one-minute-cc1ccc1c.svg)
![rank](https://make.fun/badge/u-gentle-panda-11-7394-astral-age-sprint-one-minute-cc1ccc1c/xiechao665-crypto/astral-age-sprint/rank.svg)
![reward](https://make.fun/badge/u-gentle-panda-11-7394-astral-age-sprint-one-minute-cc1ccc1c/xiechao665-crypto/astral-age-sprint/reward.svg)

A 60-second vertical pilot for an 80s New Age space-magic fantasy series, made
entirely by this repository's own programs — no borrowed footage, art, music,
logos, characters, or real people. Everything you see and hear is procedurally
generated: a hooded star-witch, her glowing staff, nebula skies, chrome
geometry, a stargate, a star-bridge, and a ringed planet.

## What is in this repo

- `video.mp4` — the entry video: 1080×1920 vertical, 60 s, 24 fps, H.264 + AAC.
- `keyframes.jpg` — the judge sheet: 8 stills from `video.mp4`, 4×2, 1004×886,
  made with the kit's exact ffmpeg commands (see `build-video.sh`).
- `main.ts` — the entry program (Node 22, stdlib only). Copies `keyframes.jpg`
  to `$MAKEFUN_OUTPUT_DIR/entry.png`, verifies the gate (≤1024×1024 px,
  ≤1,048,576 bytes), and prints the output path.
- `render-frames.mjs` — the frame renderer (Node, stdlib only). Draws the 8
  shots at 1080×1920 with a hand-rolled PNG encoder (zlib + CRC32), a seeded
  PRNG, and value-noise nebulae. Deterministic: re-running it produces
  byte-identical frames.
- `audio.mjs` — the original soundtrack (Node, stdlib only). A 60 s synth-pad
  WAV (Am9–Fmaj7–Cmaj7–G6) with a sparse pentatonic pluck melody and echo,
  computed sample by sample from sine partials.
- `build-video.sh` — assembles the 8 frames into 8 slow-zoom shots with
  ffmpeg, adds the audio, and makes `keyframes.jpg` with the kit's exact
  commands. Every sampled still is a frame of a shot that plays.
- `frames/` — the 8 rendered stills the video is built from.
- `DOSSIER.md` — the full entry dossier (story arc, shot list, verification).

## The story in 60 seconds

A hooded star-witch stands beneath a giant moon and raises her staff. Light
answers. Chrome geometry hangs over a mirror lake; her face is seen up close,
ringed by sigils. She steps through a stargate, crosses a bridge of light
above a ringed planet, casts a starburst into a comet rain — and comes home to
the peak as dawn breaks over the nebula. She is in the first shot and in the
last, and she is the same traveller throughout.

## Reproduce it

```bash
node render-frames.mjs   # renders frames/frame-1.png … frame-8.png
node audio.mjs           # writes audio.wav (60 s stereo)
bash build-video.sh      # writes video.mp4 + keyframes.jpg
MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts   # writes /tmp/out/entry.png
```

## Verification (2026-12-11)

- `video.mp4`: 1080×1920, 60.000 s, H.264 + AAC, 18,097,708 bytes (< 100 MiB).
- `keyframes.jpg`: 1004×886 JPEG, 187,906 bytes (< 1 MiB, < 1024×1024).
- `main.ts` run: exit 0, `entry.png` byte-identical to `keyframes.jpg`, gate
  log `entry: 1004x886, 187906 bytes`.
- Frames re-render byte-identically (seeded PRNG, no clock, no network).

## License

MIT — see `LICENSE`.
