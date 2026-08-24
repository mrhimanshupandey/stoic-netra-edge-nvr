# Stoic Netra Edge NVR

A self-hosted network video recorder: Frigate's proven detection/recording engine
with a clean, fast glass UI. Everything runs on your hardware — no cloud.

![screens](docs/screens.png)

## Quickstart (development)

```bash
# 1. generate synthetic camera clips
./scripts/make-test-clips.sh

# 2. build + start the stack (mediamtx, mqtt, frigate)
docker compose -f docker-compose.local.yml up -d --build

# 3. frontend dev server
cd web && npm install && npm run dev
# open http://localhost:5173
```

First run asks you to create the admin account.

## Production image

```bash
make version
docker buildx build --load -f docker/main/Dockerfile -t stoic-netra-edge:dev .
docker compose -f docker-compose.local.yml up -d
```

- Internal (LAN-trusted) UI/API: `http://<host>:5000`
- External (password-always): `https://<host>:8971`

## Tests

```bash
cd web
npm run test                      # unit (vitest)
npx playwright test e2e/          # browser smoke against the running stack
../scripts/probe-api.sh           # endpoint contract probe -> docs/api-notes.md
```

## Documentation

- [`PLAN.md`](PLAN.md) — phased implementation plan
- [`UPSTREAM.md`](UPSTREAM.md) — Frigate provenance, license, re-sync procedure
- [`docs/DEVELOPER.md`](docs/DEVELOPER.md) — architecture & conventions
- [`docs/api-notes.md`](docs/api-notes.md) — probed API shapes

## Attribution

Built on the [Frigate NVR](https://github.com/blakeblackshear/frigate) backend
(MIT). Stoic Netra is an independent product, not affiliated with Frigate, Inc.
