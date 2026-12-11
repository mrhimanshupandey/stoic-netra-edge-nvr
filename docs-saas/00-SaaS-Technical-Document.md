# Stoic Netra — Multi-Tenant SaaS Platform (S1–S5) — Technical Document

**Development status:** S1–S5 **complete and verified locally on 2026-12-11**.
Production deployment to the Linode VPS is **pending** — the VPS was down
(Cloudflare 530 / origin unreachable) throughout this development cycle, so
everything was built and tested against a local stack on the developer
MacBook (netra-index :8010 + netra-gate :8020 + stub box :15001 + Vite :5173).

**Repos**

| Repo | Role | HEAD at writing |
|---|---|---|
| `~/smart-nvr` (`stoic_netra_v0.1`) | Backend: box stack, notifier, VPS `netra-index`, `netra-gate` | `2e48717` |
| `~/stoic-netra-edge-nvr` | Edge NVR (vendored Frigate 0.18 backend) + React web UI | `764cb18` |
| `~/hbrain` | Specs, runbooks, this document's source notes | `89411ab` (pre-doc) |

**How to read this document:** §1 summary → §2 architecture → §3–§7 one
section per phase (S1–S5) with contracts → §8 security model → §9 test
evidence → §10 screenshots → §11 deployment runbook (ready to execute) →
§12 limitations & follow-ups → §13 file/commit map.

---

## 1. Executive summary

Before this work, Stoic Netra was effectively single-tenant: one Frigate
box with its own cookie login, a separate old PWA with a shared-token
index API, and an Archive tab that stored the user's VPS password in
browser storage. Scaling to paying customers needed:

1. **One identity per user** (email + password, later TOTP) that works
   across **multiple sites/boxes** from a single URL.
2. A **gateway** that, given "user + site", proxies video/API traffic to
   the right box over WireGuard — without ever decrypting footage.
3. A UI that switches sites transparently and still works **directly on
   the LAN** ("This box" mode) with no cloud dependency.

S1–S5 deliver exactly that. Highlights:

- **Live-DB authorization (Option B):** JWTs carry identity only; roles
  are re-read from `user_sites` on *every* request, so grants/revocations
  apply instantly despite a 24h token TTL.
- **Temp-token purpose enforcement (S4):** a `purpose:"tfa"` token is
  rejected everywhere except the TOTP verify endpoint — at the index,
  `require_scope`/`require_read`, `/auth/verify`, and the gate (Bearer
  and cookie), with parity tests.
- **No password at rest in the browser:** the S3 session stores only
  `{token, email, indexBase, sites, siteId}`; the pre-S3 `vpsIndex.ts`
  password pattern was deleted. A unit test asserts temp tokens are
  never persisted either.
- **Heartbeat truth:** boxes now report liveness into the same DB the
  gateway reads (`POST /heartbeat` → `boxes.last_seen/cams_online` →
  `/boxes` `online`/`last_seen_ago_s` → header health chips).

## 2. Architecture

```text
┌──────────────────────────── Browser / edge-nvr web UI ───────────────────────────┐
│  Mode: Stoic cloud (remote)                        Mode: This box (local/LAN)    │
│  POST /index/auth/login → JWT (+TOTP step-2)       Frigate cookie session        │
│  Box APIs via /s/<site_id>/… (Bearer / cookie)     Box APIs via window.baseUrl   │
└──────────────┬───────────────────────────────────────────────┬───────────────────┘
               │ https://app.stoicdnc.in (Cloudflare Tunnel)   │ LAN / Tailscale direct
┌──────────────▼───────────────────────────────────────────────▼───────────────────┐
│ VPS (Linode)                                                                        │
│  Caddy (Docker, host-net)                                                           │
│    /            → static web build                                                  │
│    /index/*     → netra-index :8010  (auth, tenancy, events, archive index, TFA,   │
│                                      heartbeat ingest)                            │
│    /s/<site>/*  → netra-gate :8020   (JWT + live roles → streaming proxy)          │
│    /hls/* /clips/* → mediamtx relay (pre-existing)                                  │
└──────────────┬─────────────────────────────────────────────────────────────────────┘
               │ WireGuard 10.77.0.x (VPS = .1, boxes = .2, .3, …)
┌──────────────▼─────────────────────────────────────────────────────────────────────┐
│ Box (mini-PC, per site)                                                             │
│  edge-nvr :5000 (Frigate: detect/record/go2rtc) · notifier (MQTT→Telegram, E2EE    │
│  upload, heartbeat) · MinIO (local S3) · clip-server :8098                         │
└────────────────────────────────────────────────────────────────────────────────────┘
```

**Privacy invariant:** the VPS never terminates or decrypts footage.
Live/HLS/WebSocket streams proxy opaquely; archive clips are AES-GCM
encrypted with per-clip keys RSA-OAEP-wrapped to the *client's* public
key — decryption happens only in the browser (WebCrypto).

**Trust boundaries:** browser↔VPS (TLS via Cloudflare), VPS↔box
(WireGuard), box↔cameras (LAN RTSP). Secrets: `JWT_SECRET`,
`HB_TOKEN` (ingest/heartbeat), `INDEX_READ_TOKEN` (legacy read fallback,
rejected at the gate), per-client E2EE keys (never on the VPS).

### Request flows

**Remote login (no TFA):** `POST /index/auth/login` → argon2id verify →
live roles → `purpose:"access"` JWT → UI stores session → box calls go
to `/s/<site>/…` with Bearer (fetch) / `netra_token` cookie (img/video/WS).

**Remote login (TFA on):** password OK → `{tfa_required, temp_token}`
(5-min, `purpose:"tfa"`, memory-only in the UI) → `POST /auth/tfa/verify`
{TOTP|recovery code} → full access JWT.

**Video:** UI → Caddy `/s/<site>/live|vod|clips|ws…` → gate (authN/Z,
live roles, `boxes.wg_ip`) → `http://wg_ip:5000/…` streamed back
(WebSocket upgrade passthrough for go2rtc MSE).

**Heartbeat:** box notifier `POST /heartbeat {site_id, version,
cams_online}` (HB_TOKEN) → index upserts `boxes.last_seen` (server
time) → UI polls `GET /boxes` every 30s → health chips.

## 3. S1 — Identity & tenancy (netra-index)

File: `~/smart-nvr/index/app.py` (~1100 lines incl. S4/S5 additions).

### 3.1 Schema (SQLite, boot migration idempotent)

```sql
users(email PK, site_id NULL, pass_hash argon2id, created_at,
      totp_secret, totp_enabled DEFAULT 0)
user_sites(user_id → users.email, site_id → sites.id,
           role IN ('owner','viewer'), PK(user_id, site_id))
boxes(id PK, site_id, wg_ip NOT NULL, last_seen REAL epoch, version,
      cams_online INTEGER)              -- cams_online added in S5
sites(id PK, name, created_at)
events(review_id PK, site_id, cam, start_ts, end_ts, objects JSON,
       severity, duration_s, thumb, clip_kind, s3_object,
       live_latency_ms, end_latency_ms, ingested_at)
cameras(id, site_id, enabled) · reset_tokens(token_hash, email, expires_at)
recovery_codes(user_email, code_hash, used_at, created_at)   -- S4
```

Migration notes: pre-S1 DBs (`users.site_id NOT NULL`, no join tables)
migrate in place — `totp_*` columns added if missing, `site_id` relaxed
via table rebuild, existing users backfilled into `user_sites` as
`owner`, `foreign_keys` toggled OFF during rebuild then back ON, all in
one transaction with rollback on error. Verified against a synthesized
pre-S1 database (2 users, 2 sites, events on both): zero data loss.

### 3.2 Auth & authorization (Option B)

- `POST /auth/login {email,password}` — rate-limited (10/min/email,
  30/min/IP, sliding window), argon2id verify, live `user_sites` roles.
  Response `{token, email, expires_in, site, sites:[{site_id,name,role}]}`;
  JWT claims `{sub, site, roles, purpose:"access", iat, exp}` (86400s).
  The `roles` claim is informational only.
- `require_scope(?site_id=)`: decode JWT for `sub` → **live SELECT**
  `site_id, role FROM user_sites WHERE user_id=?` → requested site ∉
  roles ⇒ 403; no site requested ⇒ first (sorted) owned site. Legacy
  single-site tokens (no `roles`) work via the same DB lookup; a token
  whose `sub` has **no users row at all** falls back to its `site`
  claim (keeps pre-DB synthetic tokens working), while a real user with
  zero live roles scopes to *nothing* (no claims leak — revocation is
  airtight). `purpose:"tfa"` ⇒ 401 (S4).
- `require_read`: same purpose check; shared `INDEX_READ_TOKEN` maps
  to `DEFAULT_SITE` only.
- `POST /auth/register-site {site_id, wg_ip, name}` — full JWT with
  owner role required, 5/hr/IP; idempotent site+box+owner inserts.
- `GET /sites` (my sites only), `GET /boxes`, `GET /health`
  (`tenancy:true`, site/box counts).
- Data endpoints `/events`, `/archive`, `/timeline/{cam}/{day}`,
  `/s3/{key}` all scope by `require_scope`; ingest `POST /events`
  requires Bearer `HB_TOKEN` (`require_ingest`), idempotent upsert on
  `review_id`, auto-creates site/camera rows.

### 3.3 Password reset (pre-existing, preserved)

Transport-abstract mailer (`mailer.py`: console now, SMTP via env when
the VPS ISP allows it), 30-min tokens, hashed at rest, rate-limited.
Reset works across sites because identity is global.

## 4. S2 — Dynamic gateway (`index/gate.py`, 387 lines)

New file + systemd unit `netra-gate.service` (uvicorn `gate:app` on
`127.0.0.1:8020`, same venv/env as the index) + Caddy route script.

- **Routing:** Caddy `handle /s/* { reverse_proxy 127.0.0.1:8020 }`
  inserted before the catch-all (existing `/index/*` strip-prefix,
  PWA root, `/hls`, `/clips` routes untouched). The gate strips
  `/s/<site_id>` and proxies the remainder to `http://<wg_ip>:5000/…` —
  box path shapes (`/api`, `/vod`, `/clips`, `/live`, `/ws`,
  `/recordings`, `/exports`, …) are unchanged, so the Frigate UI needs
  no per-endpoint rewrites.
- **Auth:** Bearer wins over `netra_token` cookie; JWT decode (expiry
  enforced by PyJWT); `purpose` enforcement (§6); live-role check
  (shared-code copy of the index semantics + parity tests); read-token
  rejected. WS auth is cookie-based (browsers can't set WS headers) —
  closes with code 4401/4403/4502/4503.
- **Proxying:** httpx streaming (no buffering — HLS/MP4-safe),
  query/body/header forwarding, hop-by-hop + `Authorization`/`Cookie`
  stripped upstream, `X-Netra-Site`/`X-Netra-Box` response headers,
  connect timeout 5s (box-down conn → 502 quickly, never a hang).
- **Errors:** 401 unauthorized/tfa_required · 403 site_not_allowed ·
  502 box_not_registered/box_offline/box_misconfigured · 503
  gate_db_unavailable/gate_unavailable · 429 too_many_attempts.
- **SSRF guard:** upstream host comes only from `boxes.wg_ip` and must
  parse as a bare IP (`ipaddress.ip_address`); httpx `trust_env=False`.
  One log line per request: `ts sub site path status ms` (no tokens).
- **Deploy/rollback:** `deploy_gate.sh` (rsync app+mailer+gate+
  requirements+units, backup-first ordering in the runbook §11);
  rollback = stop/disable `netra-gate` + remove the Caddy handle —
  index and PWA unaffected.

Design alternative rejected: regenerated static Caddy upstream blocks
per box (reload churn, races, still needs an auth front door).

## 5. S3 — UI remote login + site switcher

Files: `web/src/lib/transport.ts` (221 lines, new),
`web/src/lib/session.tsx` (451 lines, new), `lib/auth.tsx` → shim,
`lib/vpsIndex.ts` rewritten, `lib/api.ts`, `lib/ws.ts`,
`components/player/LivePlayer.tsx`, `components/shell/AppShell.tsx`,
screens (Archive/EventDetail/Recordings/Review/EventsFeed/CameraDetail/
Access/PasswordReset), `App.tsx`, `vite.config.ts`.

- **Transport resolver:** `detectMode()` (stored preference → URL/base
  signals → default by host), `boxUrl()` (local: `baseUrl` prefix;
  remote: `/s/<site_id>/…`), `wsUrl()` (same-origin WS with prefix),
  `indexUrl()` (remote `/index/…`), cookie helpers. Every box URL in
  the app (fetch, `<img>`, HLS src, download href, MSE/WS) goes through
  it — the S3 diff touched all of them.
- **Session:** remote login → token persisted (`netra.session.v1` =
  `{token,email,indexBase,sites,siteId}`), cookie set, `/auth/verify`
  on load (revoked ⇒ `sites:[]` no-sites screen; 401 ⇒ clear +
  “Session expired”), **no password anywhere**, legacy `netra.vps`
  password config purged on load. 401 never silently re-logins.
  `useFrigateAuth()` shape preserved so screens compiled unchanged.
- **Site switcher:** header dropdown, remote + >1 sites only, role
  badge; switch = `setSite` + WS reconnect (payload cache cleared) +
  `siteEpoch` remount + config/health invalidation. Viewer cosmetic
  hides (EventDetail delete, Archive export-create).
- **Archive:** session-token client, `?site_id=` scoping,
  `fetchArchiveAll` fan-out for “All my sites”, site filter + badges,
  `.enc` via `indexUrl`+cookie, E2EE decrypt untouched.
- **Dev/demo wiring:** Vite proxies `/index`→:8010 (strip) and
  `^/s/<site>/`→:8020 (WS on). The `^/s/<site>/` anchor matters: a
  plain `/s` prefix also matches Vite’s own `/src/*` module requests
  and returned gate 404 JSON (blank page) — caught in the first
  browser demo and fixed in `ac06822`. `web/S3-DEMO.md` +
  `web/scripts/stub-box.mjs` (zero-dep stub box) reproduce the demo.

## 6. S4 — TOTP two-factor authentication

Backend (`index/app.py`, `pyotp>=2.9`): endpoints `POST /auth/tfa/setup|
enable|verify|disable|recover` per the S4 spec. Key mechanics:

- **Temp-token invariant:** login with TFA enabled returns only
  `{tfa_required:true, temp_token}` — `purpose:"tfa"`, 5-min TTL.
  `_reject_non_access_purpose()` in the index (`require_scope`,
  `require_read`, `/auth/verify`) and the identical check in
  `gate._authenticate` reject any non-`access` purpose with
  401 `tfa_required`. Missing purpose (pre-S4 tokens) = access.
- **Verify:** TOTP (±1 step window) or a recovery code (argon2-verify
  over ≤10 unused rows, mark `used_at` single-use). 5 fails/5min →
  429 burn. Success mints the identical shape as login with
  `purpose:"access"`.
- **Recover:** `{email, recovery_code}` → generic 401 for every
  failure mode (no oracle), hard rate limits, success = full token
  directly (possession of a recovery code *is* the second factor).
- **Enable** mints exactly 10 codes, argon2-hashed at rest, returned
  once with a save-them warning; **disable** requires a live TOTP or
  recovery code and wipes secret+codes.

Frontend: `session.tsx` TFA branch (`loginRemote` →
`{tfaRequired}`, `verifyTfa`, `recoverWithCode`; temp token in a ref
only — unit test walks all storage keys asserting no `"temp"`);
step-2 screen (auto-submit at 6 digits, recovery toggle via
`/auth/tfa/recover`, attempts-left, expiry → step 1); Access-screen
enroll card (lazy `react-qr-code` chunk: 24.4kB min / 9.1kB gzip,
fetched only on Setup — zero main-bundle impact; manual secret;
confirm-to-enable; Download .txt/Copy; two-step disable). Known gap:
no `GET /auth/tfa/status` — the card tracks last-known state (Setup
409 doubles as the check); listed as follow-up §12.

## 7. S5 — Aggregation polish

Backend: `POST /heartbeat` (`require_ingest`) — upserts the site's
lowest-id box row (preserving `wg_ip`), sets `last_seen` to **server**
time (box clocks can't fake liveness), stores `version`/`cams_online`
(omitted fields preserve prior values), creates `id=<site>-hb` +
site rows when absent. `GET /boxes` adds `online` (last_seen <180s)
and `last_seen_ago_s` (clamped ≥0), scoped to live roles.
`heartbeatd.py` (:8099) is untouched and remains the fallback until
the box `hb_url` is repointed at deploy time.

Frontend: Events/Review scope toggle (remote, >1 site) — All-my-sites
fans out `GET /events?site_id=` per site, merge-sorts by `start_ts`
desc (cap 200, de-duped), site badge per row, per-site failures
tolerated, click-through `setSite`s first and pins media URLs to the
item's site (cross-site thumbnails fall back to
`api/events/<review_id>/thumbnail.jpg` under `/s/<item-site>/`);
`markReviewed` deliberately skipped cross-site (would write to the
still-current box). Header health strip: per-site chip (dot buckets
<3min green / <15min amber / older red / never grey-red, “x min ago”,
cams count), polls `/boxes` every 30s keeping last-known on failure,
click → switch site. Archive cross-site (S3) re-verified, unchanged.

## 8. Security model

| Control | Mechanism |
|---|---|
| Passwords | argon2id everywhere (users + recovery codes) |
| Session tokens | HS256 JWT, `purpose` claim, live-DB authz (revocation instant) |
| Temp tokens | 5-min, single-purpose, rejected at index+gate, memory-only in UI |
| Rate limits | login 10/min/email + 30/min/IP; register-site 5/hr/IP; TFA fails 5/5min burn; recover 5/hr/IP+email; gate auth-fails 30/min/IP |
| SSRF | gate upstream only from DB `wg_ip`, bare-IP validated, `trust_env=False` |
| Header hygiene | gate strips `Authorization`/`Cookie` upstream; logs carry no tokens/codes |
| Browser storage | token+metadata only; **no passwords, no temp tokens** (tested) |
| Footage privacy | VPS proxies ciphertext/opaque streams only; E2EE keys client-side |
| Ingest | HB_TOKEN Bearer only for `/events` + `/heartbeat` (never JWT/read-token) |

Residual risks (accepted/documented): 24h access TTL mitigated by
live authz; JS-set (non-HttpOnly) `netra_token` cookie — HttpOnly
cookie issued by the index is the S3.1 follow-up; single shared
`HB_TOKEN` for all boxes (per-box tokens would be future hardening).

## 9. Test evidence (2026-12-11, fresh processes, this Mac)

Backend (`~/smart-nvr/.venv`, Python 3.9):

| Suite | Result |
|---|---|
| `tests/test_s5_health.py` (new) | **8/8** |
| `tests/test_s4_tfa.py` | **13/13** |
| `tests/test_s1_acceptance.py` + `tests/test_s2_gate.py` | **26/26** (10+16) |
| legacy `deploy/index_api/test_app.py` (standalone) | **10/10** |
| `tests/test_notifier.py` + `test_watchdog.py` | **38/38** |

Frontend (`~/stoic-netra-edge-nvr/web`, vitest + tsc + oxlint):

| Suite | Result |
|---|---|
| `npm test` (api 4 + transport 12 + session 16 + crossSite 14) | **46/46** |
| `npm run build` | clean (pre-existing chunk-size warning only) |
| `npx oxlint src` | clean |

Gotchas recorded for future runners: (a) the legacy suite fails 3
tests if imported in the same process as the other suites (shared
in-memory DB/event pollution — pre-existing baseline, identical before
S1); run suites per-process. (b) `python3 -m py_compile` passing does
**not** prove an app boots — S1's `Depends(require_scope())` bug
crashed at import (caught by actually importing under TestClient).

Browser-verified demos (local stack, stub box, seeded demo user):
S3 remote login + site flip; S4 enroll (QR → enable → 10 codes shown
once) + step-2 re-login (temp token absent from storage, wrong-code
attempts-left shown); S5 health chips (fresh vs 8-min-stale) +
All-my-sites merged Events with badges. See §10.

## 10. Screenshots

Captured 2026-12-11 from the local demo stack (index :8010, gate
:8020, stub box :15001, Vite :5173) as `demo@stoic.test` (TFA enabled)
with sites Home (owner, 2 cams) and Office (viewer, 3 cams). Video
tiles are black — the stub serves no real stream (MSE falls back to
snapshots; expected in demo only).

![Live + health strip](screenshots/01-live-home-health.png)
*Figure 1 — Live (Home). Health chips under the header: Home fresh, Office stale/amber. Site switcher: Home (owner).*

![Events this site](screenshots/02-events-this-site.png)
*Figure 2 — Events in default “This site” scope.*

![Events all sites](screenshots/03-events-all-sites.png)
*Figure 3 — Events “All my sites”: merged, time-sorted cross-site feed with Home/Office badges and Alert chips; camera filters span both sites.*

![Archive](screenshots/04-archive.png)
*Figure 4 — Archive (E2EE cloud vault) with site filter/badges (shipped in S3, re-verified in S5).*

![Access + TFA](screenshots/05-access-tfa.png)
*Figure 5 — Access: Connection mode (Stoic cloud / This box) and Two-factor authentication card (Status: On) with setup/disable controls.*

## 11. Deployment runbook (execute when Linode returns)

Prereqs: confirm host state in Linode Cloud Manager (Powered Off →
power on; Running but unreachable → LISH console: `df -h`, `ss -tlnp`,
`systemctl status`). Then, in order:

1. **Backup:** `cp /var/lib/netra-index/index.db{,.bak-$(date +%F)}`
2. **Index (S1+S4+S5):** `deploy/index_api/deploy.sh` — rsyncs
   `app.py + mailer.py + requirements.txt (incl. pyotp, httpx,
   websockets) + netra-index.service`; boot migration adds
   `user_sites/boxes/recovery_codes/cams_online`. Verify:
   `curl localhost:8010/health` → `tenancy:true`; login → sites;
   foreign `?site_id=` → 403.
3. **Gate (S2):** `deploy/index_api/deploy_gate.sh` — adds `gate.py` +
   `netra-gate.service`; verify `curl 127.0.0.1:8020/health` and a
   proxied `/s/netra-pilot/api/stats` with a real JWT.
4. **Caddy (S2):** `deploy/index_api/caddy_s2_route.sh` (backs up the
   Caddyfile, adds the `/s/*` handle, restarts the container);
   verify `/index/*` and `/` still serve.
5. **Web:** deploy the edge-nvr web build (`npm run build` output) to
   the PWA origin; off-LAN smoke at https://app.stoicdnc.in — login
   (password, then TOTP if enrolled), site switch, Live HLS + WS,
   Events all-sites, health chip turn green after a box heartbeat.
6. **Heartbeat repoint (decision point):** point box `hb_url` at the
   index `/heartbeat` (HB_TOKEN), watch `boxes.last_seen` advance,
   keep `heartbeatd.py` running as fallback until the silence-alert
   cron (`heartbeat-check.py`) is migrated to the index DB.
7. **Queue hygiene:** action `agents/queue/2026-08-26-any-ufw-8099-heartbeat.md`
   (ufw allow 8099 + verify receiver) while on the box; tick S1–S5
   fully in `stoic-netra-saas-plan.md`.

Rollback at any step: restore DB backup + previous `app.py` from git
(`smart-nvr` history is linear and pushed), `systemctl restart
netra-index`; gate rollback = stop unit + remove Caddy handle.

## 12. Limitations & follow-ups

1. **Production deploy pending** (VPS down) — incl. real-camera proof
   (all browser evidence above uses the stub box) and the off-LAN
   acceptance test from the original plan.
2. No authoritative `GET /auth/tfa/status` — card tracks last-known
   state (Setup 409 doubles as the check).
3. `netra_token` cookie is JS-set (not HttpOnly) — S3.1: index sets
   HttpOnly cookie at login.
4. One box per site (gate resolves lowest-id box row); multi-box
   sites need a routing design (box selector in URL or sticky site→box).
5. 24h access TTL (live authz makes revocation instant; short-TTL +
   refresh rotation is future hardening). Single shared `HB_TOKEN`
   for all boxes (per-box ingest tokens = future hardening).
6. `heartbeat-check.py` still reads `heartbeatd.py`'s JSON store —
   migrate to index DB after the `hb_url` repoint proves out.
7. Old PWA retirement (plan: end of S3) — edge-nvr web is now the
   single UI in both modes; retire the standalone PWA origin after
   the live deploy stabilizes.
8. Local mode has no TFA (Frigate auth is box-local by design).

## 13. File & commit map

**smart-nvr** (`stoic_netra_v0.1`): `5a28a95` S1 multi-tenant ·
`a51ca76` S1 bootfix (`Depends(require_scope)`, dedup params, legacy
`site` field) · `c3805dc` Option B live-DB authz · `bd28331` deploy
sync (+boto3) · `08884b6` S2 gate+verify · `9f90944` deploy-copy
`gate.py` sync · `db6958c` S4 backend · `2e48717` S5 heartbeat.
Key files: `index/app.py`, `index/gate.py`, `index/mailer.py`,
`deploy/index_api/{app.py,gate.py,mailer.py,deploy.sh,deploy_gate.sh,caddy_s2_route.sh,netra-index.service,netra-gate.service,requirements.txt}`,
`tests/test_s{1_acceptance,2_gate,4_tfa,5_health}.py`.

**stoic-netra-edge-nvr**: `08741d5` base sync · `04da560` S3 ·
`ac06822` Vite `/s` anchor fix · `9a5dcfb` S4 frontend · `764cb18`
S5 frontend. Key files: `web/src/lib/{transport,session,api,ws,vpsIndex}.ts(x)`,
`web/src/components/shell/AppShell.tsx`, `web/src/screens/*`,
`web/vite.config.ts`, `web/S3-DEMO.md`, `web/scripts/stub-box.mjs`.

**hbrain**: `wiki/infrastructure/stoic-netra-saas-plan.md` (phases),
`stoic-netra-s{1,2,3,4,5}-spec-for-pi.md` (exact build specs),
`stoic-netra-s2-gate.md` (gate runbook),
`stoic-netra-saas-technical-document.md` (this document's source),
`stoic-netra-saas-screenshots/` (same five screenshots).
This expanded copy lives in the development repo at
`stoic-netra-edge-nvr/docs-saas/` so it travels with the code.
