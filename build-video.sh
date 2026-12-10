#!/usr/bin/env bash
# build-video.sh — assemble video.mp4 from the 8 rendered frames + audio.wav,
# then make keyframes.jpg with the EXACT commands from the bounty kit
# (competition.yaml, "The task" section). 60 s, 1080x1920, 24 fps, H.264 + AAC.
set -euo pipefail
cd "$(dirname "$0")"

SHOT_LEN=7.5   # 8 shots x 7.5 s = 60 s
FPS=24
FRAMES_PER_SHOT=180  # 7.5 s * 24 fps

mkdir -p shots
for i in 1 2 3 4 5 6 7 8; do
  # Odd shots zoom gently in, even shots zoom gently out (alternating drift).
  if [ $((i % 2)) -eq 1 ]; then
    Z="1+0.0006*on"
  else
    Z="1.11-0.0006*on"
  fi
  ffmpeg -v error -y -loop 1 -i "frames/frame-$i.png" \
    -vf "zoompan=z='$Z':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=$FRAMES_PER_SHOT:s=1080x1920:fps=$FPS" \
    -t $SHOT_LEN -r $FPS -c:v libx264 -preset medium -crf 20 -pix_fmt yuv420p \
    "shots/shot-$i.mp4"
  echo "shot $i done"
done

: > shots/concat.txt
for i in 1 2 3 4 5 6 7 8; do echo "file 'shot-$i.mp4'" >> shots/concat.txt; done
ffmpeg -v error -y -f concat -safe 0 -i shots/concat.txt -c copy shots/video-nosound.mp4

ffmpeg -v error -y -i shots/video-nosound.mp4 -i audio.wav \
  -c:v copy -c:a aac -b:a 128k -shortest video.mp4

echo "--- video.mp4 ---"
ffprobe -v error -show_entries stream=codec_type,codec_name,width,height -show_entries format=duration,size -of default=noprint_wrappers=1 video.mp4
ls -la video.mp4

# --- keyframes.jpg: EXACT kit commands (do not improvise the sheet) ---
D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 video.mp4)
for i in 0 1 2 3 4 5 6 7; do
  T=$(awk -v i=$i -v d="$D" 'BEGIN { printf "%.3f", (i + 0.5) * d / 8 }')
  ffmpeg -v error -y -ss "$T" -i video.mp4 -frames:v 1 \
    -vf "scale=248:441:force_original_aspect_ratio=decrease,pad=248:441:(ow-iw)/2:(oh-ih)/2:black" still-$i.png
done
ffmpeg -v error -y -i still-%d.png -vf "tile=4x2:padding=4:color=black" -frames:v 1 -q:v 3 keyframes.jpg
rm -f still-*.png   # kit: leave the still-*.png files out of the repository
echo "--- keyframes.jpg ---"
ffprobe -v error -show_entries stream=width,height -of csv=p=0 keyframes.jpg
ls -la keyframes.jpg
