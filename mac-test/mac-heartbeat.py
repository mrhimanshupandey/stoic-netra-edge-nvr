#!/usr/bin/env python3
"""Tiny dead-man heartbeat: Mac box -> mlops index POST /heartbeat (mac-home)."""
import json, os, ssl, subprocess, time, urllib.request, urllib.error
INDEX = "https://100.75.152.124:8443/index"
SITE = "mac-home"
def hb_token():
    env = os.environ.get("NETRA_HB_TOKEN", "")
    if env: return env
    # read from mlops env over ssh (token itself never printed/logged here)
    out = subprocess.run(["ssh","-o","ConnectTimeout=8","root@100.75.152.124",
        "grep -E '^HB_TOKEN=' /etc/netra-index.env | cut -d= -f2-"],
        capture_output=True, text=True, timeout=20)
    t = out.stdout.strip()
    if not t: raise RuntimeError("HB_TOKEN unavailable from mlops")
    os.environ["NETRA_HB_TOKEN"] = t
    return t
def beat():
    body = json.dumps({"site_id": SITE, "version": "0.18.0-mac-test", "cams_online": 1}).encode()
    req = urllib.request.Request(INDEX + "/heartbeat", data=body, method="POST",
        headers={"Authorization": "Bearer " + hb_token(), "Content-Type": "application/json"})
    ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE
    with urllib.request.urlopen(req, timeout=15, context=ctx) as r:
        return r.status, r.read().decode()[:200]
if __name__ == "__main__":
    interval = int(os.environ.get("HEARTBEAT_INTERVAL_S", "60"))
    while True:
        try:
            st, txt = beat(); print(f"heartbeat {st} {txt}", flush=True)
        except Exception as e:
            print(f"heartbeat failed: {e}", flush=True)
        time.sleep(interval)
