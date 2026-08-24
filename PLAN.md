# Stoic Netra Edge NVR — Phased Implementation Plan

**Goal:** Fork Frigate (backend vendored, untouched through Phases 0–3) into a fresh repo
`~/stoic-netra-edge-nvr` and replace the entire React frontend (`frigate/web`) with a new
frontend cloned from the design of `~/stoic-netra-app` (macOS-Sequoia glass UI), speaking
directly to the existing Frigate `frigate/api` FastAPI endpoints.

**Screens (target IA, from AppShell):** LiveGrid · Review · Events · Recordings ·
Archive · Keys/Access · Settings · CameraDetail (overlay) · EventDetail (overlay) ·
Login/Landing/Onboarding.

---

## 0. Findings from source repos (what the plan is built on)

### 0.1 Frigate backend contract (`~/frigate`, branch `dev` @ `ad79e66`, VERSION 0.18.0)

| Concern | Fact | Source |
|---|---|---|
| Backend entry | `python3 -m frigate` → `frigate/app.py:FrigateApp`; FastAPI factory `create_fastapi_app()` mounts routers: auth, camera, chat, classification, review, app(main), preview, notification, export, event, media, motion_search, record, debug_replay | `frigate/api/fastapi_app.py:139-152` |
| Bind | uvicorn on **127.0.0.1:5001**; nginx is public face on **5000** (internal) and **8971** (external, TLS-optional) | `frigate/app.py:621-640`, `docker/main/rootfs/usr/local/nginx/conf/templates/listen.gotmpl` |
| Auth | JWT (`joserfc`) in **httpOnly cookie** or `Authorization: Bearer`; `POST /api/login`, `GET /api/logout`, `GET /api/profile`, `GET /api/auth/first_time_login`; roles admin/viewer/custom; secret auto-generated at `{CONFIG_DIR}/.jwt_secret` unless env `FRIGATE_JWT_SECRET` | `frigate/api/auth.py` |
| CSRF | Middleware rejects non-GET requests carrying an `Origin` header without `X-CSRF-TOKEN` (frontend sends `"X-CSRF-TOKEN": 1`) | `fastapi_app.py:50-56,100-106` |
| WebSocket | Single WS at **/ws** (proxies to 127.0.0.1:5002), JSON `{topic, payload}`; send `{"topic":"onConnect"}` on open; topics mirror MQTT (`{camera}/{feature}/state|set`, `reviews`, `events`, `stats`) | `frigate/comms/ws.py`, `nginx.conf:189-193` |
| Live media | go2rtc (127.0.0.1:1984) exposed via nginx: `GET /live/mse/api/ws?src=<stream>` (MSE), `GET /live/webrtc/api/ws?src=<stream>` (WebRTC), `/live/jsmpeg/{camera}` (:8082); plus MJPEG fallback `GET /api/{camera_name}` | `nginx.conf:195-238` |
| Recorded media | HLS VOD via nginx-vod-module at `/vod/...` (secure-token); static `/clips/`, `/recordings/`, `/exports/` off `/media/frigate` with `auth_request`; snapshots/previews/thumbnails under `/api/...` | `media.py`, `nginx.conf` |
| Serving the UI | Static SPA from **`/opt/frigate/web`**, `root` directive, `try_files $uri $uri.html $uri/ /index.html`; long-cache `/assets`,`/fonts`,`/locales`; gzip level 6; `sub_filter` rewrites literal `/BASE_PATH/` strings and injects `window.baseUrl` for ingress sub-path hosting | `nginx.conf:335-357` |
| Image build contract | `docker/main/Dockerfile:342-359`: stage `web-build` (node:20) does `npm install` → `npm run build` (= `tsc && vite build --base=/BASE_PATH/`) → moves `dist/BASE_PATH/monacoeditorwork/*` → final stage `COPY --from=web-build /work/dist/ web/` | `Dockerfile` |
| Other `web/` touchpoints | `Makefile:17` `version` target writes `web/.env` (`VITE_GIT_COMMIT_HASH`) and is a prerequisite of every docker target; `docker-compose.yml:34` binds `./web/dist:/opt/frigate/web`; `.github/workflows/pull_request.yml` jobs `web_lint/web_test/web_e2e`; `generate_config_translations.py` writes `web/public/locales/en/config/*.json`; `.devcontainer/post_create.sh` builds web | various |
| Config resolution | Env var **`CONFIG_FILE`** (not `FRIGATE_CONFIG_FILE`), default `{CONFIG_DIR}/config.yml`, `CONFIG_DIR=/config`; `.yml` tried before `.yaml` | `frigate/util/config.py:62-68`, `frigate/const.py:5` |
| Dev/test footage | No public RTSP streams endorsed in-repo. Documented approach: loop a local MP4 (`config/config.yml.example` uses `/media/frigate/car-stopping.mp4` with `-re -stream_loop -1 -fflags +genpts`); put clips in `./debug` (mapped to `/media/frigate`) | `config/config.yml.example:8-9`, `docs/docs/development/contributing.md:62-70` |
| License/trademark | Code is **MIT** ("Frigate, Inc."); `TRADEMARK.md` reserves "Frigate™/Frigate NVR™" marks | `LICENSE`, `TRADEMARK.md` |

Key endpoint groups (all behind nginx prefix `/api/`, rewritten to bare paths):

```
Auth/Users      POST /login · GET /logout · GET /profile · GET /auth/first_time_login
                GET|POST /users · DELETE /users/{u} · PUT /users/{u}/password · PUT /users/{u}/role
System/Config   GET /version · GET /stats · GET /stats/history · GET /config · GET /logs/{svc}
                POST /restart · GET /labels · GET /sub_labels
                GET /config/raw · POST /config/save · PUT /config/set   (admin)
Cameras         GET|PUT|DELETE /go2rtc/streams[/{name}] · GET /ffprobe · GET /onvif/probe
                PUT /camera/{cam}/set/{feature}/{sub_command}
Events          GET /events (?cameras=&labels=&after=&before=&limit=&favorites=)
                GET /events/summary · GET /events/{id} · POST /events/{id}/retain {days}
                PUT /events/{id}/false_positive · POST /events/{id}/sub_label {subLabel}
                DELETE /events/{id} · DELETE /events/ (bulk)
Review          GET /review (?after=&before=&severity=&cameras=&limit=) · GET /review/summary
                POST /reviews/viewed {ids} · GET /review/{id} · GET /review/activity/motion
Recordings      GET /{cam}/recordings (?after=&before=) · GET /{cam}/recordings/summary
                GET /recordings/storage · DELETE /recordings/start/{start}/end/{end}
Media           GET /events/{id}/snapshot.jpg · /thumbnail.jpg · /preview.gif · /clip.mp4
                GET /vod/event/{event_id} · GET /{cam}/start/{s}/end/{e}/clip.mp4
                GET /{cam}/latest.jpg · GET /{cam}/grid.jpg
Exports         GET /export(s) · POST /export/{cam}/start/{start_ts}/end/{end_ts}
                POST /exports/delete · GET /jobs/export[/{id}]  (files served at /exports/)
Notifications   GET /notifications/pubkey (VAPID) · POST /notifications/register
PTZ             ⚠ REST `POST /api/{cam}/ptz` used by stoic-netra-app is NOT in the 0.18
                router listing — 0.18 drives PTZ over the /ws topic `{cam}/ptz/set`.
                Verify with grep during Phase 2 and use the WS path.
```
*(Authoritative source of truth while implementing: `~/frigate/frigate/api/*.py`.)*

### 0.2 Stoic Netra design system (`~/stoic-netra-app`)

Stack: **React 19 + TypeScript 6 (bundler mode, strict-ish flags) + Vite 8 + Tailwind CSS v4**
(`@tailwindcss/vite`), `hls.js`, `qrcode.react`, `jspdf`, `vite-plugin-pwa`, `oxlint`.
No router (state-driven tabs), no state library, no i18n, plain `fetch` clients.

Design language (`src/index.css`, to be copied verbatim then extended):

```css
--glass-bg: rgba(255,255,255,.52);   --glass-bg-strong: rgba(255,255,255,.68);
--glass-border: rgba(255,255,255,.42); --glass-highlight: rgba(255,255,255,.9);
--glass-shadow: 0 14px 40px rgba(0,0,0,.14), 0 2px 4px rgba(0,0,0,.06),
                inset 0 1px 1px rgba(255,255,255,.55);
--glass-blur: 22px; --glass-saturate: 170%;
--ink:#1d1d1f; --ink-muted:rgba(45,45,48,.62); --ink-faint:rgba(45,45,48,.42);
--accent:#0a7dff; --accent-soft:rgba(10,125,255,.14); --accent-ink:#0071e3;
--danger:#d70015; --success:#248a3d;
--r-sheet:18px; --r-control:9px; --r-pill:999px;
--mo-cubic:cubic-bezier(.25,.1,.25,1); --mo-dur:140ms; --mo-dur-slow:260ms;
body: SF Pro system stack, background #e8eaee;
utility classes: .glass .glass-strong .glass-panel .glass-chip .glass-btn
                 .glass-btn-secondary .glass-field .ink-muted .ink-faint
```

App chrome (`src/screens/AppShell.tsx`): fixed header (logo chip + product name + account),
left **glass sidebar** grouped "Watch" (Live/Review/Events/Record) and "Data"
(Archive/Settings/Keys), content pane `<main class="flex-1 min-w-0 min-h-0 p-2.5">`,
mobile bottom tab bar; tab switching is `useState<Tab>`, screens rendered in-place.

Screens inventory (all ≤ ~215 LOC each — cheap to port):
- `LiveGrid.tsx` — 2×2 aspect-video tiles, HLS via hls.js (Safari native fallback), per-tile LIVE/loading/no-signal chip, click opens `CameraDetail` overlay. **Hardcoded CAMS array + `/hls/<cam>/index.m3u8` (mediamtx)** → must be replaced by `/api/config`-driven cameras + Frigate go2rtc players.
- `CameraDetail.tsx` — fullscreen modal: live feed, PTZ pad (`frigate.ptz` REST — see warning above), per-camera config fetch.
- `Review.tsx` — recent review items grid (`GET /api/review?after&limit`), preview thumbs.
- `EventsFeed.tsx` / `EventDetail.tsx` — event list; detail overlay with clip `<video>` (clip.mp4), snapshot, Retain 30d, Mark false-positive, Sub-label.
- `Recordings.tsx` — per-camera/per-day timeline: day stepper (‹ today ›), segment bar, seek into clip; treats HTTP 404 as "empty day" (good pattern, keep).
- `Archive.tsx` — **depends on a separate "index API" (`/index`) + E2EE decryption** (`lib/crypto.ts`, RSA keypair in IndexedDB). Re-scoped for Edge NVR (see Phase 3).
- `Keys.tsx` / `Onboarding.tsx` — RSA keypair lifecycle (generate/import QR/PDF recovery sheet). Re-scoped likewise.
- `Settings.tsx` — engine stats gauges + per-camera toggles (detect/snapshots/record) applied via `PUT /api/config/set` with `{config_data:{cameras:{<cam>:patch}}}`; friendly handling of restart-required responses.
- `Login.tsx` / `Landing.tsx` — app-level auth against the *separate* index API → replaced by Frigate auth.
- `lib/format.ts` (30 LOC helpers) — port verbatim. `lib/frigate.ts` (217 LOC typed client) — port with adaptation deltas below.

Known lessons embedded in their comments (carry forward):
- hls.js fatal errors fire on the instance, **not** the `<video>` element (`LiveGrid.tsx:52-56`).
- Timezone bug: parse server ISO stamps and local-midnight boundaries the **same way** (`Timeline.tsx:20-33` — the +5:30 IST shift story).
- `/config/set` rejects some subtrees (e.g. `record.retain` on 0.17) → show "restart to apply"/failure notes honestly (`Settings.tsx:6-11`).

---

## 1. Target architecture

### 1.1 Repo layout (`~/stoic-netra-edge-nvr`, fresh git history)

```
stoic-netra-edge-nvr/
├── frigate/                  # vendored backend — UNTOUCHED through Phase 3
├── migrations/               # vendored
├── docker/                   # vendored; Dockerfile web-build stage edited in Phase 4
├── docs/                     # vendored upstream docs (reference)
├── config/
│   ├── config.yml            # NEW: 4-camera synthetic local-dev config
│   ├── config.yml.example    # vendored (kept for reference)
│   └── mediamtx.yml          # NEW: RTSP test server config
├── debug/media/              # NEW: generated test clips (gitignored)
├── scripts/
│   ├── make-test-clips.sh    # NEW: ffmpeg lavfi clip generator
│   ├── publish-test-streams.sh  # NEW: loop clips → RTSP via ffmpeg
│   └── probe-api.sh          # NEW: curl every endpoint the UI calls; snapshot shapes
├── web/                      # ★ NEW FRONTEND (replaces upstream web/ entirely)
│   ├── package.json          # stoic-netra-app deps, name stoic-netra-edge-web
│   ├── vite.config.ts        # frigate-shaped proxy config (below)
│   ├── tsconfig.json / tsconfig.app.json / tsconfig.node.json
│   ├── index.html            # single entry (no login.html — SPA route /login)
│   ├── public/ (favicon.svg, icons.svg, manifest via PWA plugin)
│   └── src/
│       ├── main.tsx  App.tsx  index.css         # glass tokens verbatim + dark pass (P5)
│       ├── lib/
│       │   ├── api.ts        # fetch wrapper: baseUrl, X-CSRF-TOKEN, 401→/login, errors
│       │   ├── frigate.ts    # typed client (adapted from stoic lib/frigate.ts)
│       │   ├── ws.ts         # /ws topic store + useSyncExternalStore hooks
│       │   ├── auth.tsx      # FrigateAuthProvider (cookie JWT, profile, logout)
│       │   ├── format.ts     # ported verbatim
│       │   ├── storage.ts    # trimmed: prefs/theme (+ IndexedDB helpers dormant for P6)
│       │   └── crypto.ts     # kept dormant for Phase 6 E2EE archive
│       ├── components/
│       │   ├── Glass.tsx     # Panel/Chip/Button/Field/Toggle/Modal primitives (extracted)
│       │   ├── player/       # LivePlayer + MsePlayer + WebRTCPlayer + JSMpeg + StillImage
│       │   │                 # (thin adaptations of MIT-licensed upstream players,
│       │   │                 #  ~/frigate/web/src/components/player/*, attribution header)
│       │   ├── StatusBadge.tsx  EmptyState.tsx  ErrorState.tsx  Spinner.tsx
│       │   └── shell/        # Sidebar / AppHeader / TabBar (extracted from AppShell)
│       ├── hooks/            # useConfig useStats useEvents useReview useRecordings
│       │                     # useCameraLiveMode useWsTopic useVisibility
│       └── screens/          # LiveGrid Review EventsFeed EventDetail Recordings Archive
│                             # Access(Keys) Settings CameraDetail Login Landing Onboarding
├── docker-compose.local.yml  # NEW: mediamtx + mqtt + frigate (dev image)
├── docker-compose.prodlike.yml # NEW (Phase 4): runs the real built image exactly as prod
├── Makefile                  # trimmed fork: version/local/run/probe targets
├── UPSTREAM.md               # provenance: frigate dev @ ad79e66, date, vendoring method
├── LICENSE                   # MIT retained + Frigate attribution block
├── README.md                 # project readme (quickstart = Phase 1 commands)
├── netlify.toml              # vendored (docs site only; harmless) — or delete
└── .gitignore                # vendored + additions: debug/media/, web/dist, web/node_modules
```

### 1.2 Frontend data-flow (no backend changes, ever, in P1–P3)

```
Browser ── same-origin ──► nginx (container :5000 / :8971)
   ├─ /api/*            → FastAPI :5001   (REST; X-CSRF-TOKEN on mutations; JWT cookie)
   ├─ /ws               → ws4py  :5002    (topics: stats, reviews, events, {cam}/ptz/set …)
   ├─ /live/mse/api/ws  → go2rtc :1984    (MSE live)   ?src=<stream_name>
   ├─ /live/webrtc/api/ws → go2rtc        (WebRTC live, two-way audio capable)
   ├─ /live/jsmpeg/{cam}→ :8082           (fallback)
   ├─ /vod/*            → nginx-vod HLS   (recording playback; hls.js)
   └─ /clips /recordings /exports       → static media (JWT via auth_request)
Dev loop: vite :5173 proxies the SAME path map to localhost:5000 → identical code paths.
```

### 1.3 Adaptation deltas: stoic-netra-app → edge-nvr `web/src` (do these during ports)

| # | Delta | Why |
|---|---|---|
| A1 | `lib/frigate.ts` `BASE='/frigate'` → `''` (same-origin), keep override via `import.meta.env.VITE_FRIGATE_BASE` for pointing dev UI at a remote box | Edge NVR UI *is* the Frigate UI |
| A2 | Every mutating request sends `X-CSRF-TOKEN: 1` | fastapi_app CSRF middleware |
| A3 | 401/`Location: /login` interceptor → SPA route `/login`; call `GET /api/auth/first_time_login` to trigger first-run password creation flow | replaces stoic index-API auth |
| A4 | Auth provider swaps JWT-bearer-to-`/index` for Frigate cookie session (`POST /api/login {user,password}`, `GET /api/profile`, `GET /api/logout`) | same reason |
| A5 | All hardcoded `CAMS` arrays → derive from `GET /api/config` (`Object.keys(cfg.cameras)`) + friendly labels | dynamic cameras |
| A6 | LiveGrid/CameraDetail players: mediamtx `/hls/*` → `LivePlayer` component choosing **mse** (default) / **webrtc** (audio/2-way) / **jsmpeg** (non-restreamed) / still-image fallback against `/live/*` endpoints; keep hls.js only for VOD playback | play through Frigate's own go2rtc |
| A7 | PTZ: REST `POST /api/{cam}/ptz` → WS topic `{cam}/ptz/set` payload (verify exact shape in `frigate/comms/*` and mirror upstream `usePtzCommand`); keep pad UI identical | 0.18 API surface |
| A8 | Review thumbs: verify actual 0.18 URL (`thumb_path` under `/clips/…` vs `GET /api/review/{id}/preview.*`); implement per probe-api results | contract drift between 0.17 box API and 0.18 dev |
| A9 | `PUT /events/{id}/false_positive` (0.18) not POST (stoic client) | method drift |
| A10 | WS integration added: `onConnect` handshake + subscriptions feeding Review badge, Events prepend, Stats gauges (poll `/api/stats` as fallback at 10 s) | live UX parity |
| A11 | Tab state ↔ URL sync (`#/live` style hash routing or history.pushState) so refresh/deep-links survive nginx SPA fallback; no react-router dependency needed | deep-linking without new deps |
| A12 | Timezone discipline: single util `dayBoundsLocal(dateStr)` used by Recordings/Archive; never mix UTC-aware parses with naive-local midnights | Timeline.tsx lesson |
| A13 | Keys screen re-scoped to **Access**: Frigate users CRUD (`/api/users*`) + Web-Push registration (`/api/notifications/pubkey` + `/register`) + dormant keygen UI hidden behind feature flag until Phase 6 | no index-API backend in P1–P3 |
| A14 | Archive re-scoped to Frigate **Exports**: list/create/download/delete exports (API above); true off-box E2EE archive moves to Phase 6 | same |

---

## 2. Environment prerequisites (this Mac — verified present)

- Node v26.7.0, npm 11.19.0 (Vite 8 needs Node ≥20.19/≥22.12 — fine)
- Docker 29.2.1 + Compose v5.1.0 (Apple Silicon → use arm64-native paths where possible)
- ffmpeg 8.1.2 on PATH (clip generation + RTSP publishing from host)
- git 2.50.1; `~/frigate` clean at `ad79e66`
- Browsers for QA: Safari (native HLS/MSE quirks) + Chrome/Chromium

Detector note: run with CPU detector (`detect: {device: cpu}` default) — no Coral/GPU needed
for development; expect low FPS but full pipeline behavior.

---

## PHASE 0 — Repo scaffold: vendor Frigate, zero functional changes (≈½ day)

**Goal:** Fresh git repo at `~/stoic-netra-edge-nvr` containing the Frigate backend with **no
upstream history**, old `web/` removed, provenance recorded. Nothing runs yet.

Tasks:
1. Export tree without history (guarantees no `.git`, no LFS surprises):
   ```bash
   mkdir ~/stoic-netra-edge-nvr
   git -C ~/frigate archive HEAD | tar -x -C ~/stoic-netra-edge-nvr
   ```
2. Strip frontend + frontend-coupled CI/dev surfaces (keep list in UPSTREAM.md):
   ```bash
   cd ~/stoic-netra-edge-nvr
   rm -rf web .devcontainer
   rm -rf .github/workflows   # replaced by our minimal ci.yml in Phase 4
   rm -f CLAUDE.md AGENTS.md AI_POLICY.md CODEOWNERS netlify.toml   # optional trims; keep LICENSE, TRADEMARK.md, README.md→move to docs/upstream-readme.md
   mkdir -p config debug/media scripts
   mv README.md docs/upstream-readme.md
   ```
3. Write `UPSTREAM.md`: upstream repo URL, branch `dev`, commit `ad79e66` (2026-08-22),
   vendoring method (`git archive HEAD`), MIT license notice + Frigate™ trademark notice
   ("Stoic Netra Edge NVR is an independent product; not affiliated with Frigate, Inc.").
4. Write `.env.example`-style notes? Not needed — instead extend `.gitignore`:
   append `debug/media/`, `config/.jwt_secret`, `config/*.db`, `web/node_modules/`,
   `web/dist/`, `.DS_Store`.
5. Sanity-check vendored backend integrity:
   ```bash
   python3 -m compileall -q stoic-netra-edge-nvr/frigate | head   # syntax-level only
   diff <(cd ~/frigate && git ls-files | sort) \
        <(cd ~/stoic-netra-edge-nvr && find . -type f -not -path './.git/*' | sed 's|^\./||' | sort) \
        | grep '^<' | grep -v -E 'web/|.github|.devcontainer'    # expect EMPTY
   ```
6. `git init -b main && git add -A && git commit -m "chore: vendor Frigate dev@ad79e66 backend (no upstream history)"`.

**Acceptance tests**
- [ ] `git log --oneline` shows exactly 1 commit; `ls ~/stoic-netra-edge-nvr/web` fails.
- [ ] Diff-vs-upstream check above shows no unexpected deletions outside the stripped dirs.
- [ ] `grep -r "ad79e66" UPSTREAM.md` non-empty; `LICENSE` still MIT.

---

## PHASE 1 — Mac-first backend bring-up with synthetic cameras (≈1 day)

**Goal:** `docker compose -f docker-compose.local.yml up` yields a healthy Frigate with 4
synthetic H.264 cameras flowing through **detect → record → events → go2rtc live**, verifiable
entirely with curl/ffplay (UI comes in Phase 2).

Tasks:
1. **Stub frontend so the Dockerfile contract holds** (real app starts Phase 2):
   ```bash
   cd ~/stoic-netra-edge-nvr
   npm create vite@latest web -- --template react-ts   # then: trim to hello-world
   # ensure web/package.json has "build": "tsc && vite build --base=/BASE_PATH/"
   # NOTE: Phase 4 edits the Dockerfile's monaco lines; for now create the dir the
   # build expects: mkdir -p web/public && echo x > web/public/monacoeditorwork.txt
   ```
   *(Alternative accepted: temporarily build with `--build-context` trick or comment the two
   monaco lines now — record whichever you did in UPSTREAM.md.)*
2. **Test clips** — `scripts/make-test-clips.sh` (4 distinct moving scenes, 60 s, 1280×720@10fps,
   H.264 + AAC silent track, keyframe interval 1 s so VOD seeking is crisp):
   ```bash
   #!/usr/bin/env bash
   set -euo pipefail; OUT=debug/media; mkdir -p "$OUT"
   gen() { ffmpeg -y -f lavfi -i "$1=duration=60:size=1280x720:rate=10" \
             -f lavfi -i "sine=frequency=$4:duration=60" \
             -c:v libx264 -preset veryfast -g 10 -pix_fmt yuv420p -c:a aac "$OUT/$2.mp4"; }
   gen testsrc2  cam_front 440
   gen smptebars cam_drive 550
   gen mandelbrot cam_back 660
   gen gradients cam_gate 770
   ```
3. **RTSP test server** — `config/mediamtx.yml`:
   ```yaml
   paths:
     cam_front: {}   # publish-only; no source pull
     cam_drive: {}
     cam_back: {}
     cam_gate: {}
   ```
   `scripts/publish-test-streams.sh` (run on host; ffmpeg already installed):
   ```bash
   #!/usr/bin/env bash
   set -euo pipefail
   for c in front drive back gate; do
     ffmpeg -hide_banner -loglevel error -re -stream_loop -1 -i "debug/media/cam_${c}.mp4" \
       -c copy -f rtsp "rtsp://127.0.0.1:8554/cam_${c}" &
   done; wait
   ```
4. **`docker-compose.local.yml`** (new file):
   ```yaml
   services:
     mediamtx:
       image: bluenviron/mediamtx:latest
       ports: ["8554:8554"]
       volumes: ["./config/mediamtx.yml:/mediamtx.yml"]
     mqtt:
       image: eclipse-mosquitto:2
       command: mosquitto -c /mosquitto-no-auth.conf
     frigate:
       build: { context: ., dockerfile: docker/main/Dockerfile }
       # (swap to image: stoic-netra-edge:dev once built once)
       shm_size: 256mb
       depends_on: [mediamtx, mqtt]
       ports: ["5000:5000", "8971:8971", "1984:1984"]  # 1984 = go2rtc debug API
       volumes:
         - ./config:/config
         - ./debug/media:/media/frigate
       environment:
         CONFIG_FILE: /config/config.yml
   ```
5. **`config/config.yml`** (new):
   ```yaml
   mqtt:
     enabled: true
     host: mqtt
   detectors: { cpu0: { type: cpu } }
   go2rtc:
     streams:
       cam_front: - rtsp://mediamtx:8554/cam_front
       cam_drive: - rtsp://mediamtx:8554/cam_drive
       cam_back:  - rtsp://mediamtx:8554/cam_back
       cam_gate:  - rtsp://mediamtx:8554/cam_gate
   cameras:
     cam_front: &camtpl
       enabled: true
       ffmpeg: { inputs: [{ path: rtsp://mediamtx:8554/cam_front, roles: [detect, record] }] }
       detect:  { width: 1280, height: 720, fps: 5, enabled: true }
       record:  { enabled: true, retain: { days: 2 }, events: { retain: { days: 2 } } }
       snapshots: { enabled: true, retain: { days: 2 } }
       live: { stream_name: cam_front }
     cam_drive: { <<: *camtpl, ffmpeg: { inputs: [{ path: rtsp://mediamtx:8554/cam_drive, roles: [detect, record] }] }, live: { stream_name: cam_drive } }
     cam_back:  { <<: *camtpl, ffmpeg: { inputs: [{ path: rtsp://mediamtx:8554/cam_back,  roles: [detect, record] }] }, live: { stream_name: cam_back  } }
     cam_gate:  { <<: *camtpl, ffmpeg: { inputs: [{ path: rtsp://mediamtx:8554/cam_gate,  roles: [detect, record] }] }, live: { stream_name: cam_gate  } }
   ```
   *(Validate YAML merge-keys render correctly for Frigate's Pydantic loader; if `<<:` causes
   trouble, write all four blocks longhand — 10 extra lines, zero risk.)*
6. Build + boot:
   ```bash
   ./scripts/make-test-clips.sh
   docker compose -f docker-compose.local.yml build frigate
   docker compose -f docker-compose.local.yml up -d
   ./scripts/publish-test-streams.sh   # separate terminal (host ffmpeg)
   ```

**Acceptance tests (all curl-able)**
- [ ] Health: `curl -sf localhost:5000/api/version` → `0.18.0-…`
- [ ] First-run flag: `curl -sf localhost:5000/api/auth/first_time_login` → `true`
- [ ] Cameras present: `curl -sf localhost:5000/api/config | jq '.cameras | keys'` → 4 cams
- [ ] Detection alive: `curl -sf localhost:5000/api/stats | jq '.cameras.cam_front.detection_fps > 0'`
- [ ] Streams registered: `curl -sf localhost:1984/api/streams | jq 'keys'` → 4 names
- [ ] go2rtc pulling: same endpoint shows `consumers`/producers active per stream
- [ ] Recordings appear within ~1 min: `curl -sf "localhost:5000/api/cam_front/recordings/summary"`
- [ ] RTSP sanity from host: `ffplay -rtsp_transport tcp rtsp://127.0.0.1:8554/cam_front`
- [ ] Restart-resilience: `docker compose restart frigate` → health returns, `.jwt_secret`
      persisted in `./config/`
- [ ] External port auth wall: `curl -i localhost:8971/api/version` → **401/redirect to login**
      (unauthenticated), while `:5000` answers — proves the two-listener split works.

**Exit gate:** all boxes checked ⇒ freeze `config/` + compose files; commit.

---

## PHASE 2 — Frontend scaffold: glass shell, auth, API/WS layers, live players (≈2–3 days)

**Goal:** `npm run dev` in `web/` (proxying `localhost:5000`) renders the macOS-Sequoia glass
app shell; Frigate login works; typed client + WS store + players exist with story-level
verification; screens still mostly placeholders.

Tasks:
1. **Scaffold from stoic-netra-app** (copy, don't reference):
   ```bash
   cp ~/stoic-netra-app/src/index.css            web/src/index.css       # tokens verbatim
   cp ~/stoic-netra-app/src/lib/format.ts        web/src/lib/format.ts
   cp ~/stoic-netra-app/tsconfig*.json           web/                    # then align include/paths
   cp ~/stoic-netra-app/public/favicon.svg ~/stoic-netra-app/public/icons.svg web/public/ 2>/dev/null || true
   ```
   Recreate `package.json` merging stoic deps (react 19, vite 8, @tailwindcss/vite,
   typescript ~6, hls.js, vite-plugin-pwa, qrcode.react+jspdf **commented-out until Phase 6**,
   oxlint) with test tooling (`vitest`, `@testing-library/react`, `msw`);
   scripts: `dev`(vite --host) · `build`(tsc -b && vite build --base=/BASE_PATH/) · `lint`(oxlint) · `test`(vitest run).
2. **`web/vite.config.ts`** — frigate-shaped proxy (mirrors upstream `~/frigate/web/vite.config.ts:14-38`,
   adapted to our single-entry app):
   ```ts
   const PROXY_HOST = process.env.PROXY_HOST || 'localhost:5000'
   const target = `http://${PROXY_HOST}`
   // server.proxy:  /api /vod /clips /recordings /exports  → target (changeOrigin)
   //                /ws /live                              → target ws:true
   plugins: [react(), tailwindcss(), VitePWA({...})]
   ```
3. **Core libs** (apply deltas A1–A4, A10, A11):
   - `web/src/lib/api.ts` — fetch wrapper: base `window.baseUrl ?? '/'` (keep ingress
     compat), auto `X-CSRF-TOKEN: 1` on non-GET, JSON errors → `ApiError{status}`,
     401 → redirect `/login`.
   - `web/src/lib/frigate.ts` — port stoic client; expand interfaces from upstream TS mirror
     `~/frigate/web/src/types/frigateConfig.ts` where richer (config schema); add:
     `reviewSummary`, `markReviewed(ids)`, `createExport(cam,start,end)`, `listExports`,
     `deleteExport`, `users()` CRUD wrappers, `notificationsPubkey/register`,
     `retainedToggle`, `deleteEvents(ids)`; fix A9 (`PUT false_positive`); remove `ptz()`
     REST (A7).
   - `web/src/lib/ws.ts` — connect `${base}ws`, exponential backoff reconnect, send
     `{"topic":"onConnect"}` on open; `useWsTopic<T>(topic)` via `useSyncExternalStore`;
     convenience: `useFrigateStats()`, `useReviewItems(filter)`, `useEventUpdates()`.
   - `web/src/lib/auth.tsx` — `FrigateAuthProvider`: on mount `GET /api/profile` (200 ⇒ authed);
     `login(user,pass)` posts `/api/login` (cookie lands httpOnly); `logout()` GET `/api/logout`;
     expose `firstTimeSetupDone` from `/api/auth/first_time_login` to route to a
     **first-run password screen** (POST `/api/users` admin bootstrap per auth.py semantics —
     confirm exact bootstrap endpoint from `frigate/api/auth.py` during implementation).
   - `web/src/hooks/useConfig.ts` — SWR-less simple cache: `useConfig()` → `/api/config`,
     memoized module singleton + invalidation fn.
4. **Players** (`web/src/components/player/`) — apply A6; port-and-adapt (MIT, same lineage)
   from `~/frigate/web/src/components/player/{MsePlayer,WebRTCPlayer,JSMpegPlayer,LivePlayer}.tsx`
   into lean versions (<150 LOC each) styled with glass chrome:
   - `MsePlayer.tsx`: WebSocket `/live/mse/api/ws?src=` → MediaSource feed (copy logic core).
   - `WebRTCPlayer.tsx`: same WS → RTCPeerConnection SDP exchange.
   - `JSMpegPlayer.tsx`: `/live/jsmpeg/{cam}` canvas fallback.
   - `StillImage.tsx`: polling `/api/{cam}/latest.jpg?t=` fallback tile.
   - `LivePlayer.tsx`: mode selection = `useCameraLiveMode(cam, cfg)`: go2rtc-restreamed ⇒ mse
     (webrtc if `audio`/two-way requested), else jsmpeg; error ⇒ StillImage; visibility-gated
     (pause/unmount when tab/tile hidden — port `useVisibilityChange` idea).
5. **Shell + primitives** (`web/src/components/`): extract from `AppShell.tsx` into
   `shell/{Sidebar,AppHeader,TabBar}.tsx` (identical look: groups Watch/Data, mobile bottom
   bar); `Glass.tsx` exporting `Panel Chip Button SecondaryButton Field Toggle Modal Spinner
   StatusBadge EmptyState ErrorState` (lift implementations already inline in stoic screens —
   e.g. `Toggle` from `Settings.tsx:59-67`); `App.tsx` = `AuthProvider → Shell` with tab↔URL
   hash sync (A11); placeholder bodies per tab showing `EmptyState`.
6. **Login + Landing screens**: port visuals; wire to new auth provider; first-run setup
   screen (set admin password) shown when `/api/auth/first_time_login` is true.
7. **Contract probe** — `scripts/probe-api.sh`: logs in (`POST /api/login`), then curls every
   endpoint the UI will call (events list/detail/actions, review list/viewed, recordings
   list/summary, vod manifest HEAD, exports CRUD, users CRUD, notifications pubkey, go2rtc
   ws upgrade check) and saves annotated outputs to `docs/api-notes.md`. Resolve every
   "verify" flag from §0.1/§1.3 (esp. A7 PTZ transport, A8 review thumb URL, export list path).
8. Unit tests (vitest+msw): `lib/frigate.ts` (happy + 401 + 502-restart cases), `ws.ts`
   (connect/backoff/topic fanout with mocked WebSocket), `format.ts` golden tests,
   `dayBoundsLocal` TZ tests (A12).

**Acceptance tests**
- [ ] `npm run lint && npm run test` green; `tsc -b` strict clean.
- [ ] Browser: `localhost:5173` → Landing → Login (admin created in first-run) → glass shell;
      refresh on any tab restores it (hash sync).
- [ ] Kill backend: UI shows connection-lost banner; restart backend ⇒ WS auto-reconnects.
- [ ] `curl -i -X POST localhost:5000/api/login -H 'Origin: http://localhost:5173' …` without
      CSRF header fails; with `X-CSRF-TOKEN: 1` succeeds (validates A2 necessity).
- [ ] Storybook-free smoke: temporary route renders `LivePlayer` for `cam_front` — video plays
      via MSE in Chrome **and** Safari (Safari = the risky one; record outcome in api-notes).

---

## PHASE 3 — Screen-by-screen implementation against the live stack (≈5–8 days)

**Goal:** All eight target screens fully functional against the Phase-1 stack, zero backend
changes. Order chosen to front-load risk (players) and reuse momentum (shared components).

For every screen: implement → wire WS/polling → handle loading/empty/error/offline states →
unit-test the data layer → manual checklist below. Shared acceptance bar for ALL screens:
loading skeleton ≤300 ms perceived, empty state explains why, errors show actionable text
(never raw "HTTP 500"), no console warnings, keyboard reachable, looks right in Safari+Chrome.

### 3.1 LiveGrid (`web/src/screens/LiveGrid.tsx`)
- Grid driven by `useConfig()` (A5); responsive 1→2→3 cols; tile = glass panel + `LivePlayer`
  + `StatusBadge` (LIVE / … / no signal — port stoic chip styling) + label; click →
  `CameraDetail` overlay; birdseye optional (defer; note as backlog).
- Per-tile `IntersectionObserver`: offscreen tiles unmount players (CPU guard for 4+ cams).
- **Test:** 4 tiles playing simultaneously ≤ ~80% of one CPU core total; kill one mediamtx
  publisher → its tile flips to "no signal", others unaffected; restore → recovers without
  page reload; Safari + Chrome.

### 3.2 CameraDetail (overlay, `web/src/screens/CameraDetail.tsx`)
- Mode switcher chips (MSE / WebRTC / JSMPEG / Snapshot) persisted per camera
  (`localStorage`); fullscreen button (`nosleep.js` optional); PTZ pad (port stoic UI) sending
  WS `{cam}/ptz/set` payloads (shape confirmed in Phase 2.7; pan/tilt/zoom presets from
  `/api/{cam}/ptz/info`); snapshot button hits `GET /api/{cam}/latest.jpg` download.
- **Test:** pad press-and-hold repeats; camera without PTZ hides pad (cfg.ptz absent);
  mode switch tears down previous player cleanly (no leaked WS — assert via devtools).

### 3.3 Review (`web/src/screens/Review.tsx`)
- Date-range + severity filter pills (alert/detection/significant/continuous), camera filter
  from config; infinite scroll pages (`after` cursor); live prepend via `useReviewItems`;
  card = preview thumb (URL resolved per A8) + camera + time + object chips; click →
  EventDetail overlay; bulk "Mark viewed" (`POST /api/reviews/viewed`), unread count badge in
  sidebar (from `/api/review/summary` refreshed on WS `reviews` topic).
- **Test:** seed activity by waving hand/lavfi motion in front of nothing (motion events fire
  on synthetic streams — verify; if synthetic scenes produce no review items, temporarily
  raise `motion.threshold` sensitivity or add `objects: person` with a moving-pattern clip);
  viewed items dim; filters compose.

### 3.4 EventsFeed + EventDetail (`screens/EventsFeed.tsx`, `screens/EventDetail.tsx`)
- List with label/camera/zone filters + text search (`GET /api/events/search` if wired in
  0.18 — verify; else client-side filter); infinite scroll; thumbnail lazy-load.
- Detail overlay: clip `<video src=/api/events/{id}/clip.mp4>` (fallback snapshot when
  `has_clip=false`), metadata card (score, zones, sub_label), actions: Retain toggle
  (`POST/DELETE /api/events/{id}/retain`), false-positive (**PUT**, A9) with optimistic UI +
  rollback, sub-label edit (`POST …/sub_label`), delete (confirm modal), Download clip.
- **Test:** each action round-trips (verify DB/state via repeat `GET /api/events/{id}`);
  404 clip case renders snapshot gracefully.

### 3.5 Recordings (`screens/Recordings.tsx`)
- Port stoic day-stepper UI verbatim; camera select from config; segment bar from
  `/api/{cam}/recordings?after&before` colored by motion/object density; playback pane =
  hls.js on `/vod/{cam}/start/{start}/end/{end}/master.m3u8` (confirm exact manifest shape
  returned by nginx-vod via probe — upstream uses `/vod/...` with secure-token args);
  hover-tooltip timestamps; "jump to event" from EventDetail (cross-screen link, hash-nav).
- Apply A12: all day-boundary math through `dayBoundsLocal`.
- **Test:** scrub across hour boundary; DST-irrelevant but TZ test = set Mac TZ to UTC vs
  IST and assert bar positions match labels; empty day (tomorrow) shows empty-state not
  error (404 tolerance preserved from stoic impl).

### 3.6 Archive = Exports manager (A14) (`screens/Archive.tsx`)
- Two-pane: "Create export" (camera, start/end pickers constrained to recording coverage,
  playback-preview link) → `POST /api/export/{cam}/start/{start}/end/{end}`; "Library":
  `GET /api/export(s)` cards with size/date, Download (points at `/exports/…` static route),
  Delete (`POST /exports/delete`). Poll job status `GET /jobs/export/{id}` while rendering
  progress row.
- **Test:** export 2-min slice → appears with progress → downloads playable mp4; delete
  removes file (verify `./debug/media/exports/` on disk).

### 3.7 Access (Keys re-scope, A13) (`screens/Access.tsx`; keep `Keys.tsx` name if preferred)
- Users table (username, role) via `/api/users`; create-user dialog (role viewer/admin),
  reset-password, delete (never allow deleting self — client-side guard + rely on backend
  rejection); Push-notification section: show VAPID pubkey fingerprint, subscribe browser
  (`POST /api/notifications/register`) with graceful unsupported-browser state.
- Dormant crypto scaffolding (`lib/crypto.ts`, `storage.ts` IDB helpers) kept compiled but
  unreferenced except behind `import.meta.env.VITE_FEATURE_E2EE_ARCHIVE === '1'`.
- **Test:** create viewer → log-in as viewer in private window → verify Settings writes and
  Access screen are denied (matches `require_role(["admin"])`); delete user works.

### 3.8 Settings (`screens/Settings.tsx`)
- Section 1 System: stats gauges (uptime, fps per camera, detector inference speed, disk
  usage buckets from `/api/stats` + `/api/recordings/storage`) fed by WS `stats` topic with
  10 s poll fallback; Service controls: Restart (`POST /api/restart`, confirm modal),
  Logs viewer lite (`GET /api/logs/{service}` tail view for `frigate/nginx/go2rtc`).
- Section 2 Cameras (port `CamEditor` + `Toggle` from stoic `Settings.tsx:13-67`): toggles
  detect/snapshots/record per camera → `PUT /api/config/set {config_data:{cameras:{…}}}`;
  honest messaging for restart-required/failed writes (preserve stoic's hard-won copy);
  read-only display of resolution/fps/retention; Zones/Masks editing **explicitly deferred**
  (needs konva editor — backlog item, note dependency).
- **Test:** toggle record off on `cam_gate` → `/api/config` reflects it → Recordings screen
  stops growing for that camera after restart prompt honored; Restart button bounces WS
  connections and UI recovers.

**Phase exit gate:** run full manual matrix (each screen × {empty, loaded, erroring-backend,
slow-network-throttled, Safari, Chrome, iPhone-width viewport}); `probe-api.sh` re-run green;
tag `v0.1.0-frontend-parity`.

---

## PHASE 4 — Production packaging: our image ships the new UI (≈1–2 days)

**Goal:** `docker build -f docker/main/Dockerfile` produces `stoic-netra-edge:dev` whose
nginx serves the glass UI; whole stack exercised through the production-like compose.

Tasks:
1. **Edit `docker/main/Dockerfile`** web-build stage (only backend-adjacent file touched):
   - bump `node:20` → `node:22` (Vite 8 comfort);
   - keep `COPY web/package.json web/package-lock.json ./` + `npm install` + `COPY web/ ./`;
   - `RUN npm run build` then **replace** the monaco `mv/rm` lines with plain
     `mv dist/BASE_PATH/* dist/ && rmdir dist/BASE_PATH` — wait: upstream keeps
     `--base=/BASE_PATH/` assets intentionally for the nginx `sub_filter` ingress rewriting;
     correct move is to KEEP base-flattening exactly as upstream does minus the monaco line:
     `RUN npm run build && mv dist/BASE_PATH/monacoeditorwork dist/assets/monacoeditorwork || true && cp -r dist/BASE_PATH/. dist/ && rm -rf dist/BASE_PATH`
     (final decision after inspecting how upstream's post-build flatten actually reads —
     replicate it verbatim minus monaco).
2. **Makefile:** prune to `version` (keep writing `web/.env`; make `VITE_GIT_COMMIT_HASH`
   optional in our vite config via `define`), `image` (docker build), `run-local` (compose
   wrapper), `probe` (probe-api.sh against :5000), `clean`.
3. **CI:** new `.github/workflows/ci.yml` — lint + tsc + vitest on PR (paths web/**), and a
   nightly job building the image (self-hosted runner optional). No upstream web jobs remain.
4. **`generate_config_translations.py`**: delete or neuter (our app doesn't consume
   `/locales/en/config/*.json`); note in UPSTREAM.md.
5. **`docker-compose.prodlike.yml`**: same services as local but frigate runs the freshly
   built image with **external port 8971** exercised (TLS off), no bind-mounted `web/dist`.
6. Docs: rewrite top-level `README.md` — quickstart (Phases 1/4 commands), architecture
   diagram (§1.2), screenshots placeholder, upstream attribution.

**Acceptance tests**
- [ ] Clean-room build: `rm -rf web/node_modules && docker build …` succeeds; image contains
      `/opt/frigate/web/index.html` + hashed assets; no `monaco` references.
- [ ] Prod-like stack: `https?-less` flow — visit `http://localhost:8971` → redirected to
      `/login` → authenticate → all 8 screens function (spot-matrix).
- [ ] SPA deep-link: paste `http://localhost:8971/recordings` after auth → loads app on
      Recordings (nginx `try_files` fallback working with OUR build).
- [ ] Asset caching: `/assets/*` responses carry `Cache-Control` long max-age; HTML no-store.
- [ ] gzip: `curl -H 'Accept-Encoding: gzip' -I localhost:8971/assets/<js>` shows gzip.
- [ ] Ingress base-path spot-check (optional): run nginx template with
      `FRIGATE_BASE_PATH=/netra` and verify UI loads under sub-path or document unsupported.

---

## PHASE 5 — Hardening, QA, polish, release (≈2–3 days)

Tasks:
1. **Dark mode:** extend `index.css` with `@media (prefers-color-scheme: dark)` token set
   (dark glass: `--glass-bg: rgba(30,30,32,.55)`, ink inversion, accent unchanged) + manual
   toggle persisted in `storage.ts`; audit every screen for contrast (WCAG AA text).
2. **Performance budget:** 4-tile grid idle CPU < ~25% on this Mac (visibility gating,
   requestIdleCallback for thumbnails, `content-visibility:auto` on cards); Lighthouse
   perf ≥ 85 desktop.
3. **A11y pass:** focus rings visible (glass-friendly), aria-labels on icon buttons, PTZ pad
   arrow-key operability, modals trap focus + Esc closes, `prefers-reduced-motion` already
   honored (tokens carry it — verify).
4. **Resilience drills:** backend restart mid-playback on every screen; network flap
   (Network Link Conditioner 3G) — skeletons, retries, no zombie WS sockets; clock skew
   display test (TZ change).
5. **E2E smoke (Playwright):** login → LiveGrid plays (assert `<video>` playing state) →
   create export → appears in Archive → logout. Runs against prod-like compose in CI
   (chromium project only; Safari manual due to licensing).
6. **Security review checklist:** no secrets in repo (`gitleaks` run), CSP meta review,
   cookie flags observed (Secure only when TLS on — acceptable for LAN), CSRF coverage on
   all mutations (grep our client for non-GET without header), dependency audit `npm audit`.
7. **Docs:** `docs/architecture.md`, `docs/development.md` (dev loop, adding cameras,
   troubleshooting table incl. mediamtx/ffmpeg gotchas), `docs/upstream-notes.md` (how to
   re-sync future Frigate backend releases: `git archive` diff-import procedure).
8. Release: `v0.1.0` tag, changelog, GitHub release artifact = image build recipe.

**Acceptance:** full regression matrix green; two fresh-machine cold-starts from README
commands succeed end-to-end.

---

## PHASE 6 — Future scope (NOT started in this plan; recorded for direction)

- **True E2EE off-box Archive** (original stoic vision): separate index/archive service +
  `crypto.ts` activation, Keys screen full RSA lifecycle (generate/import/QR/PDF recovery),
  Onboarding wizard revival. Requires new backend component ⇒ breaks the "no backend changes"
  constraint deliberately at that point.
- Native push notifications surface, Birdseye view, Zones/Masks konva editors, Explore/
  semantic-search UI, Motion search jobs UI, Chat/VLM screens, face library — all available
  behind the existing API when product wants them.
- Periodic upstream backend re-sync cadence (quarterly) via documented import procedure.

---

## 3. Risk register

| Risk | Impact | Mitigation |
|---|---|---|
| 0.18-dev API drift vs stoic's 0.17 box client (methods/paths/shapes) | broken screens discovered late | Phase 2.7 probe script freezes REAL contract into `docs/api-notes.md` before screens are built; every "verify" flag resolved there |
| PTZ transport mismatch (A7) | dead PTZ pad | confirmed early in probe; WS topic implemented with fallback no-op + feature detect via `/api/{cam}/ptz/info` |
| Safari MSE/WS quirks | primary Mac browser broken | Safari is a first-class Phase 2 acceptance target, not an afterthought; StillImage fallback always available |
| Synthetic streams produce no motion/review items | Review screen untestable | tune `motion` config; use high-motion lavfi scenes (mandelbrot/gradients); worst case lower thresholds or add real webcam via phone app RTSP |
| Apple Silicon image build issues (board .mk includes) | blocked Phase 1/4 | build plain `linux/arm64` via default target; fall back to `ghcr.io/blakeblackshear/frigate:0.18.*` base validation then re-apply web stage |
| `<<:` YAML merge rejected by Pydantic config loader | config boot failure | write four longhand camera blocks (trivial cost) |
| Cookie host mismatch (127.0.0.1 vs localhost) | mysterious 401 loops | standardize on `http://localhost:5000` everywhere (compose, vite proxy, docs) |
| Vendored-tree drift from upstream | hard future merges | UPSTREAM.md pins exact commit; re-sync doc in Phase 5.7 |
| Trademark exposure | legal | "Frigate" never used in product branding; attribution + TRADEMARK.md retained; MIT notices intact |
| Scope creep (zones editor, explore, chat…) | missed parity deadline | explicit backlog list (§PHASE 6); each deferral noted in the owning screen section |

## 4. Effort summary

| Phase | Focus | Est. |
|---|---|---|
| 0 | Vendor repo, strip web, provenance | ½ d |
| 1 | Local stack + 4 synthetic cameras green | 1 d |
| 2 | Glass shell, auth, API/WS, players, probe | 2–3 d |
| 3 | Eight screens × live stack | 5–8 d |
| 4 | Image ships our UI; prod-like validation | 1–2 d |
| 5 | Hardening, a11y, perf, e2e, docs, v0.1.0 | 2–3 d |
| **Total** | | **≈ 11–17 focused days** |
