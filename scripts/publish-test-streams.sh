#!/usr/bin/env bash
# Phase 1: publish 4 synthetic RTSP streams generated live by lavfi.
# No file looping = no timestamp discontinuities = stable sessions.
set -uo pipefail

publish() {
  local name="$1" src="$2"
  while true; do
    ffmpeg -hide_banner -loglevel error \
      -f lavfi -i "${src}=size=1280x720:rate=10" \
      -c:v libx264 -preset veryfast -g 25 -pix_fmt yuv420p -an \
      -f rtsp "rtsp://127.0.0.1:8554/cam_${name}" 2>&1 | grep -v "Broken pipe" || true
    echo "[publisher] cam_${name} died - restarting" >&2
    sleep 2
  done
}

publish front testsrc2 &
publish drive smptebars &
publish back mandelbrot &
publish gate gradients &
wait
