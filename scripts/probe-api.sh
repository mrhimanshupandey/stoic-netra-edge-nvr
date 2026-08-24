#!/usr/bin/env bash
# Probe every Frigate endpoint the UI calls; write annotated results to docs/api-notes.md.
set -uo pipefail
FRIGATE="${FRIGATE:-http://127.0.0.1:15000}"
OUT="docs/api-notes.md"
mkdir -p docs

JAR=$(mktemp)
trap 'rm -f "$JAR"' EXIT

echo "# Frigate API notes (auto-probed $(date -u '+%Y-%m-%d %H:%M'))" > "$OUT"
echo >> "$OUT"
echo "Base: \`$FRIGATE\`. Auth: JWT cookie via POST /api/login." >> "$OUT"
echo >> "$OUT"

section() { echo "## $1" >> "$OUT"; echo '```' >> "$OUT"; }
endsec() { echo '```' >> "$OUT"; echo >> "$OUT"; }

# first-time admin bootstrap if needed
FTL=$(curl -sf "$FRIGATE/api/auth/first_time_login")
if echo "$FTL" | grep -q true; then
  echo "Bootstrapping admin user (first run)..."
  curl -sf -X POST "$FRIGATE/api/users" \
    -H 'Content-Type: application/json' -H 'X-CSRF-TOKEN: 1' \
    -d '{"username":"admin","password":"netra-dev-123","role":"admin"}' || true
fi

section "POST /api/login"
curl -s -c "$JAR" -X POST "$FRIGATE/api/login" \
  -H 'Content-Type: application/json' \
  -d '{"user":"admin","password":"netra-dev-123"}' -w '\n[HTTP %{http_code}]' >> "$OUT" 2>&1
endsec

probe() {
  local desc="$1" path="$2"
  section "GET $path — $desc"
  curl -s -b "$JAR" --max-time 10 "$FRIGATE/$path" -w '\n[HTTP %{http_code}]' >> "$OUT" 2>&1 | head -c 400
  endsec
}

probe "runtime stats incl. cameras/detectors" "api/stats"
probe "full resolved config" "api/config"
probe "recent events" "api/events?limit=3"
probe "review items" "api/review?limit=3"
probe "review summary" "api/review/summary"
probe "recordings summary cam_front" "api/cam_front/recordings/summary"
probe "recordings segments cam_front" "api/cam_front/recordings?after=0"
probe "latest frame jpeg" "api/cam_front/latest.jpg" 
probe "go2rtc streams (via frigate proxy)" "api/go2rtc/streams"
probe "users list" "api/users"
probe "exports list" "api/exports"
probe "notifications vapid pubkey" "api/notifications/pubkey"
probe "sub labels" "api/sub_labels"
probe "labels" "api/labels"

echo "Wrote $OUT — review shapes before wiring screens."
