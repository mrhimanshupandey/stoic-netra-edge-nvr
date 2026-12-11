# MacBook webcam Edge NVR test — how the Mac NVR talks to the mlops VPS

Tested live 2026-12-11 (Mac stopped again the same day; resume with the
commands at the bottom). Full write-up: hbrain
`wiki/infrastructure/netra-mlops-vps.md`.

## Topology (Tailscale-only, Linode down)

```
MacBook webcam (AVFoundation)
  -> publish-webcam.sh (host ffmpeg, H.264)
  -> MediaMTX :8554/macbook_cam (loopback on Mac)
  -> Edge NVR `macbook_cam` (detect/record, CPU detector, 1280x720@5)
  -> gate on mlops proxies /s/mac-home/* -> Mac Frigate :15000
  -> browser: https://100.75.152.124:8443/ (Stoic cloud, site "MacBook Mac")
```

E2EE backup path: finished person events are encrypted on the Mac with
`~/smart-nvr/notifier/sne_crypto.py` under the existing client public key
(`~/stoic_client_keys/stoic_client_v2_public.pem`), uploaded as `.enc` to
MinIO on mlops (`stoic-footage` bucket, Tailscale IP only), and indexed via
`POST /index/events` (HB_TOKEN ingest) so the cloud Archive lists them.
Decryption happens only in the browser (WebCrypto) with the private key —
mlops only ever stores ciphertext.

## Files

| File | Purpose |
|---|---|
| `docker-compose.mac-test.yml` | Frigate (Tailscale-bound ports) + mqtt + mediamtx |
| `config/config.yml` | 1-camera test config (`live.streams` map — 0.18 rejects `stream_name`) |
| `publish-webcam.sh` | Host ffmpeg: FaceTime HD (device 0) -> RTSP |
| `mac-heartbeat.py` | 60s dead-man heartbeat to mlops index (`mac-home`) |
| `mac-e2ee-uploader.py` | Poll events -> encrypt -> MinIO upload -> index row |
| `.nvr_creds` (gitignored) | MinIO key/secret for uploads (600) |
| `.uploader_state.json` (gitignored) | Uploaded event ids (idempotency) |
| `media/` (gitignored) | Frigate recordings/clips (~1.2 GB from the test day) |

## Resume

```bash
cd ~/stoic-netra-edge-nvr/mac-test
docker compose -p edge-mac-test -f docker-compose.mac-test.yml up -d
./publish-webcam.sh &
~/stoic-netra-edge-nvr/mac-test/mac-heartbeat.py &
~/smart-nvr/.venv/bin/python mac-e2ee-uploader.py &
```

Stop: `docker compose -p edge-mac-test -f docker-compose.mac-test.yml down`
plus kill the three host processes.

## mlops-side pieces (already deployed 2026-12-11)

- `netra-caddy` :8443 HTTPS (self-signed, SAN IP+mlops DNS) -> PWA, `/index`
  -> index, `/s/*` -> gate. **HTTP on :8443 no longer works** (HTTPS-only).
- `netra-index` :8010, `netra-gate` :8020 (patched: per-box `boxes.port`,
  env fallback keeps the stub demo on 15001)
- `netra-minio` (cached 2019 image) on `100.75.152.124:9000`, bucket
  `stoic-footage`; index reads via `S3_*` env
- DB: site `mac-home`, box `mac-home-100.101.211.65` (wg_ip = Mac Tailscale
  IP, port 15000), demo user owner

## Gotchas hit while building

- Docker image store was empty after the Mac restart -> full rebuild;
  `docker/main/build_nginx.sh` rewritten (kaltura repos gone: vod now
  `dio-az/nginx-vod-module v1.11.3`, secure-token `woutd` master, nginx
  pinned 1.27.4). Build logs in `/tmp/edge-build*.log`.
- Mac disk hit 100% mid-build (Docker commit I/O errors) — freed browser/
  dev caches. Keep an eye on free space before rebuilding.
- Frigate 0.18 config rejects `live.stream_name` (use `live.streams` map).
- WebCrypto needs a secure context: plain HTTP on the Tailscale IP has no
  `crypto.subtle`, so Archive decrypt fails there — HTTPS (self-signed,
  Advanced -> Proceed) required.
- Gate/index/uploader/heartbeat must use **https** on :8443/caddy now.
- Frigate in safe mode if the camera stream is absent at boot — start the
  publisher before (or restart Frigate after) publishing.
