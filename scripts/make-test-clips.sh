#!/usr/bin/env bash
# Phase 1: generate four distinct synthetic H.264+AAC test clips into debug/media/.
# 60 s each, 1280x720 @10 fps, 1 s keyframe interval (crisp VOD seeking).
set -euo pipefail

OUT=debug/media
mkdir -p "$OUT"

gen() {
  # $1 = lavfi source, $2 = clip name, $3 = sine tone frequency (Hz)
  # NOTE: not every lavfi source accepts a `duration=` option (mandelbrot
  # doesn't), so cap length with the -t output flag instead.
  ffmpeg -y -hide_banner -loglevel error \
    -f lavfi -i "$1=size=1280x720:rate=10" \
    -f lavfi -i "sine=frequency=$3:duration=60" \
    -c:v libx264 -preset veryfast -g 10 -pix_fmt yuv420p \
    -c:a aac -t 60 -shortest "$OUT/$2.mp4"
}

gen testsrc2   cam_front 440
gen smptebars  cam_drive 550
gen mandelbrot cam_back 660
gen gradients  cam_gate 770

ls -lh "$OUT"
