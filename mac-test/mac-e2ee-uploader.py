#!/usr/bin/env python3
"""Mac Edge NVR -> mlops: E2EE encrypted backup + index event.

Polls the local Frigate (mac-test stack) for finished person events, encrypts
the corresponding recording clip with sne_crypto (client RSA public key, so
neither this Mac box process nor mlops can read it), uploads the .enc bundle
to MinIO on mlops (bucket stoic-footage), then POSTs a metadata row to the
mlops index (/events, HB_TOKEN ingest) so the cloud Archive lists it.

Idempotent: an event id already in state.json is never re-uploaded.
State lives next to this script (.uploader_state.json). Secrets: HB_TOKEN is
fetched from mlops env over ssh (same pattern as mac-heartbeat.py);
MinIO creds are read from .nvr_creds (600) in this directory.
Run with: ~/smart-nvr/.venv/bin/python mac-e2ee-uploader.py [--test-one]
"""
import json, os, ssl, subprocess, sys, time, urllib.request, urllib.error
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(Path.home() / "smart-nvr" / "notifier"))
import sne_crypto  # noqa: E402

FRIGATE = "http://100.101.211.65:15000"
RECORDINGS = HERE / "media" / "recordings"
INDEX_EVENTS = "https://100.75.152.124:8443/index/events"
S3_ENDPOINT = "http://100.75.152.124:9000"
S3_BUCKET = "stoic-footage"
SITE_ID = "mac-home"
CAMERA = "macbook_cam"
CLIENT_PUB = Path.home() / "stoic_client_keys" / "stoic_client_v2_public.pem"
STATE_FILE = HERE / ".uploader_state.json"
POLL_S = 30


def load_state():
    try:
        return json.loads(STATE_FILE.read_text())
    except Exception:
        return {"done": []}


def save_state(st):
    STATE_FILE.write_text(json.dumps(st, indent=1))


def hb_token():
    env = os.environ.get("NETRA_HB_TOKEN", "")
    if env:
        return env
    out = subprocess.run(
        ["ssh", "-o", "ConnectTimeout=8", "root@100.75.152.124",
         "grep -E '^HB_TOKEN=' /etc/netra-index.env | cut -d= -f2-"],
        capture_output=True, text=True, timeout=20)
    t = out.stdout.strip()
    if not t:
        raise RuntimeError("HB_TOKEN unavailable from mlops")
    os.environ["NETRA_HB_TOKEN"] = t
    return t


def s3_client():
    import boto3
    from botocore.client import Config
    lines = (HERE / ".nvr_creds").read_text().strip().splitlines()
    key, secret = lines[0].strip(), lines[1].strip()
    return boto3.client(
        "s3", endpoint_url=S3_ENDPOINT, region_name="us-east-1",
        aws_access_key_id=key, aws_secret_access_key=secret,
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}))


def get_json(url):
    with urllib.request.urlopen(url, timeout=15) as r:
        return json.loads(r.read().decode())


def clip_for_event(ev):
    """Find the recording segment covering the event start. Frigate writes
    10s segments named MM.SS.mp4 (start minute.second) under
    recordings/YYYY-MM-DD/HH/<cam>/. Pick the latest segment whose filename
    time is <= start and within the same hour (events straddling an hour
    boundary fall back to the start-time segment)."""
    start = float(ev["start_time"])
    dt = datetime.fromtimestamp(start, tz=timezone.utc)
    d = RECORDINGS / dt.strftime("%Y-%m-%d") / dt.strftime("%H") / CAMERA
    if not d.exists():
        return None
    start_in_hour = dt.minute * 60 + dt.second
    best = None
    for f in d.glob("*.mp4"):
        parts = f.stem.split(".")
        if len(parts) != 2:
            continue
        try:
            t = int(parts[0]) * 60 + int(float(parts[1]))
        except ValueError:
            continue
        if t <= start_in_hour and (best is None or t > best[0]):
            best = (t, f)
    return best[1] if best else None


def post_event(ev, s3_object, clip_path, size):
    def iso(ts):
        return datetime.fromtimestamp(float(ts), tz=timezone.utc).isoformat() if ts else None
    payload = {
        "review_id": ev["id"],
        "camera": CAMERA,
        "objects": [ev.get("label") or "person"],
        "severity": "alert",
        "start_time": iso(ev["start_time"]),
        "end_time": iso(ev.get("end_time")),
        "duration_s": round(float(ev.get("end_time") or ev["start_time"]) - float(ev["start_time"]), 1),
        "clip": str(clip_path),
        "clip_kind": "review",
        "s3_object": s3_object,
        "site_id": SITE_ID,
    }
    body = json.dumps(payload).encode()
    req = urllib.request.Request(
        INDEX_EVENTS, data=body, method="POST",
        headers={"Authorization": "Bearer " + hb_token(), "Content-Type": "application/json"})
    ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE
    with urllib.request.urlopen(req, timeout=15, context=ctx) as r:
        return r.status, r.read().decode()[:200]


def process_event(ev, client):
    clip = clip_for_event(ev)
    if not clip:
        print(f"  no clip segment for {ev['id']}", flush=True)
        return False
    raw = clip.read_bytes()
    pub = CLIENT_PUB.read_bytes()
    ct = sne_crypto.encrypt_clip_to_bundle(raw, pub)
    day = datetime.fromtimestamp(float(ev["start_time"]), tz=timezone.utc).strftime("%Y/%m/%d")
    obj_key = f"{CAMERA}/{day}/{ev['id']}.mp4.enc"
    client.upload_fileobj(__import__("io").BytesIO(ct), S3_BUCKET, obj_key,
                          ExtraArgs={"ContentType": "application/octet-stream"})
    st, txt = post_event(ev, obj_key, clip, len(ct))
    print(f"  uploaded {obj_key} ({len(ct)}B, plain {len(raw)}B) -> index {st} {txt}", flush=True)
    return True


def main():
    test_one = "--test-one" in sys.argv
    client = s3_client()
    state = load_state()
    done = set(state.get("done", []))
    while True:
        try:
            events = get_json(f"{FRIGATE}/api/events?camera={CAMERA}&label=person&limit=20")
        except Exception as e:
            print(f"frigate poll failed: {e}", flush=True)
            events = []
        # oldest first so backups stay in order
        for ev in sorted(events, key=lambda e: float(e.get("start_time") or 0)):
            eid = ev.get("id")
            if not eid or eid in done:
                continue
            if not ev.get("end_time"):
                continue  # still in progress; pick it up next poll
            # grace period: segment file may still be flushing
            if float(ev["end_time"]) > time.time() - 20:
                continue
            print(f"event {eid} label={ev.get('label')}", flush=True)
            try:
                if process_event(ev, client):
                    done.add(eid)
                    state["done"] = sorted(done)
                    save_state(state)
                if test_one:
                    return
            except Exception as e:
                print(f"  FAILED {eid}: {e}", flush=True)
        if test_one:
            print("test-one: no finished event uploaded")
            return
        time.sleep(POLL_S)


if __name__ == "__main__":
    main()
