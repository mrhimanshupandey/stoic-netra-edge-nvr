# S3 Demo Runbook — UI: VPS Login + Site Switcher (Mac, local)

Full S3 experience in the browser against local netra-index + netra-gate +
a stub box. No VPS, no backend changes. When done, stop every server
(Hermes starts the demo itself; leave nothing running).

## 0. Demo data

- User: `demo@stoic.test` / `correct-horse-demo`
- Sites: `demo-home` ("Home", role **owner**), `demo-office` ("Office",
  role **viewer** — destructive buttons hide there, server enforces)
- Boxes: both sites → stub box at `127.0.0.1:15001` (gate port override)
- Stub cameras: home = `front_door`, `backyard`;
  office = `warehouse_cam`, `office_entry`, `loading_dock`
  (the gate forwards `X-Netra-Site`; the stub answers per-site)

## 1. Stub box (terminal 1)

```bash
cd ~/stoic-netra-edge-nvr/web
node scripts/stub-box.mjs        # 127.0.0.1:15001, zero deps
```

Serves `/api/stats|config|events|review|profile|users|exports`,
`/api/<cam>/latest.jpg` (1×1 JPEG) and a minimal `/ws` that streams stats
frames (header WS dot can go green). Live MSE will fail over to snapshots —
expected with the stub.

## 2. netra-index (terminal 2)

```bash
mkdir -p /tmp/netra-s3-demo
cd ~/smart-nvr/index
INDEX_DB=/tmp/netra-s3-demo/index.db JWT_SECRET=demo-secret-change-me \
  AUTH_USER=demo@stoic.test AUTH_PASS=correct-horse-demo DEFAULT_SITE=demo-home \
  ../.venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8010
```

First boot creates the schema + bootstrap user (owner of `demo-home`).
Wait for `bootstrapped operator account`, then seed the second site + box
rows (terminal 3, once — `INSERT OR IGNORE`, safe to re-run):

```bash
~/smart-nvr/.venv/bin/python - <<'EOF'
import sqlite3, datetime
db = sqlite3.connect('/tmp/netra-s3-demo/index.db')
now = datetime.datetime.now(datetime.timezone.utc).isoformat()
for sid, name in [('demo-home','Home'), ('demo-office','Office')]:
    db.execute("INSERT OR IGNORE INTO sites(id,name,created_at) VALUES(?,?,?)", (sid,name,now))
    db.execute("INSERT OR IGNORE INTO boxes(id,site_id,wg_ip) VALUES(?,?,?)", (f'{sid}-stub', sid, '127.0.0.1'))
db.execute("UPDATE sites SET name=? WHERE id=?", (name, sid))  # bootstrap named demo-home after its id
db.execute("INSERT OR IGNORE INTO user_sites(user_id,site_id,role) VALUES(?,?,?)", ('demo@stoic.test','demo-home','owner'))
db.execute("INSERT OR IGNORE INTO user_sites(user_id,site_id,role) VALUES(?,?,?)", ('demo@stoic.test','demo-office','viewer'))
db.commit(); print("seeded")
EOF
```

## 3. netra-gate (terminal 3)

Same DB + secret; box port override points the gate at the stub:

```bash
cd ~/smart-nvr/index
INDEX_DB=/tmp/netra-s3-demo/index.db JWT_SECRET=demo-secret-change-me \
  NETRA_GATE_BOX_PORT=15001 \
  ../.venv/bin/python -m uvicorn gate:app --host 127.0.0.1 --port 8020
```

## 4. UI (terminal 4)

```bash
cd ~/stoic-netra-edge-nvr/web
npm run dev        # http://localhost:5173 — /index → :8010, /s → :8020 (vite.config.ts)
```

Open http://localhost:5173 → pick **Stoic cloud** tab → sign in with the
demo credentials above.

## 5. Manual demo checklist

- [ ] Remote login lands on Live with Home's cameras (`front_door`, `backyard`)
- [ ] Header **site switcher** visible (2 sites) with role badges; single-site
      accounts never see it
- [ ] Switch to Office → cameras flip (`warehouse_cam`…), WS dot reconnects,
      epoch remount refetches (no stale Home data)
- [ ] Office (viewer): event Delete + Archive export-create are hidden
- [ ] Events / Review / Record render empty states, no crash (stub returns [])
- [ ] Settings gauges populate from stub stats; kill the stub → box-offline
      error state names the site; restart stub → poll recovers
- [ ] Archive → Cloud vault lists with site scope; filter dropdown =
      All my sites / per-site with site badges (needs real `.enc` rows in
      the index DB to show items; empty state is fine for the UI demo)
- [ ] Sign out → back at login; reload → still signed out
- [ ] Session expiry: wait out / tamper `netra_token`+stored token → 401 →
      "Session expired, sign in again" (no silent re-login by design)
- [ ] No password anywhere: DevTools → Application → Local Storage has
      `netra.session.v1` {token,email,indexBase,sites,siteId} only — and any
      legacy `netra.vps` key from the old Archive form is purged on load
- [ ] Local mode intact: **This box** tab (or stop index/gate and run against
      a real Frigate on `PROXY_TARGET=http://localhost:15000 npm run dev`)

## 6. Teardown

Stop all four terminals. Optionally `rm -rf /tmp/netra-s3-demo`.
