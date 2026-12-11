#!/usr/bin/env bash
set -euo pipefail
# Publishes MacBook FaceTime HD webcam -> RTSP into mediamtx.
# Run on HOST (macOS). Uses AVFoundation device 0. Video only (no audio) -
# stable for Frigate detect/record.
RTSP_URL="${RTSP_URL:-rtsp://127.0.0.1:8554/macbook_cam}"
exec ffmpeg -hide_banner -loglevel warning -nostdin \
  -f avfoundation -video_size 1280x720 -framerate 30 -i "0" \
  -c:v libx264 -preset veryfast -tune zerolatency -pix_fmt yuv420p \
  -g 30 -f rtsp -rtsp_transport tcp "$RTSP_URL"
