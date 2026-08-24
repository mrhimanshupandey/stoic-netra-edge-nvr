# Developer Docs — Stoic Netra Edge NVR

Quick orientation for engineers joining this codebase.

## Repo layout
```
frigate/            vendored Frigate 0.18 backend (DO NOT casually edit; see UPSTREAM.md)
web/                OUR frontend (React 19 + Vite + Tailwind v4, glass design system)
docker/main/        image build; web-build stage compiles web/ into /opt/frigate/web
config/             local Frigate config.yml + mediamtx.yml + runtime state (.db, .jwt_secret)
debug/media/        synthetic camera clips + recordings (gitignored)
scripts/            make-test-clips.sh | publish-test-streams.sh | probe-api.sh
docs/api-notes.md   probed endpoint shapes — read before wiring new screens
PLAN.md             the phased plan this repo is being built against
UPSTREAM.md         provenance + how to re-sync a newer Frigate backend
```

## Dev loop (Mac)
```bash
# stack: mediamtx + mqtt + frigate(+publisher sidecar)
docker compose -f docker-compose.local.yml up -d
# frigate internal API on http://127.0.0.1:15000 (host :5000 is AirPlay)

# frontend dev server with proxy to :15000
cd web && npm run dev     # -> http://localhost:5173

# quality gates
npm run build   # tsc strict + vite build --base=/BASE_PATH/
npm run test    # vitest
npm run lint    # oxlint
```

## Auth model (important)
- **Internal listener** (:5000/:15000): nginx injects `remote-user=anonymous`,
  `remote-role=admin` for every LAN request. JWT not required. `/api/profile`
  returning 200 = "can see everything".
- **External listener** (:8971, TLS): real JWT cookie auth. Login:
  `POST /api/login {"user","password"}` → httpOnly cookie `frigate_token`.
- **CSRF**: any non-GET with an Origin header must carry `X-CSRF-TOKEN: 1`.
  Our fetch wrapper (web/src/lib/api.ts) does this automatically.
- Users CRUD uses field `username`; login uses field `user`. Confirmed from source.

## Adding a screen
1. Create `web/src/screens/<Name>.tsx` using Glass primitives.
2. Add tab id to `Tab` type + `NAV` in components/shell/AppShell.tsx and TABS in App.tsx.
3. Render it in App.tsx's Shell switch; add data calls via lib/frigate.ts.
4. Cover data-layer logic in vitest; run `npm run build && npm run test`.

## Re-syncing a newer Frigate backend
See UPSTREAM.md — archive-import procedure, backend dir only.

## Known quirks
- Host port 5000 is AirPlay on macOS → mapped to 15000 locally.
- Docker VM can't reach GitHub CDNs (NAT64) → go2rtc binary vendored in
  docker/main/_local_assets/, proxy build-args used for other RUN downloads.
- CPU detector on Mac Docker is slow (~400ms/inf with busy scenes); production
  targets OpenVINO iGPU (~10ms). Don't tune detection thresholds based on Mac timings.
