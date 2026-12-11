# Stoic Netra — User Guide

## Your cameras, everywhere. Your footage, yours alone.

**Stoic Netra** is a privacy-first smart NVR for Indian homes and businesses. Your cameras record on a small box at your premises. You watch them live from anywhere. And when something important happens, the clip is uploaded to the cloud **encrypted under a key only you hold** — so even if the box is stolen, even if our servers are compromised, nobody can watch your stored footage. Nobody but you.

This guide explains every feature, screen by screen. No technical background needed.

---

## 1. What Stoic Netra is (in 30 seconds)

- **A box at your site** (a small mini-PC we or your installer set up) records your cameras 24×7 and runs local AI detection — people, vehicles, animals — right there. **Your video is never sent to any cloud AI for analysis.**
- **You watch from anywhere** at `app.stoicdnc.in` — live view, recordings, alerts — on phone, tablet, or computer.
- **Important clips are backed up encrypted.** When the box detects something that matters, a copy is uploaded to cloud storage **end-to-end encrypted**: AES-256-GCM encryption with a per-clip key wrapped under *your* RSA public key. Only your private key — kept in your browser/device, backed up on your recovery sheet — can open it.
- **Instant alerts** land on Telegram the moment the box spots something (or a camera goes offline).

**The honest privacy split** (we believe in saying it plainly):

> Live video (what you're watching right now) goes through our relay just like a video call does. The protected *archive* is what nobody but you can ever read. Your stored footage is end-to-end encrypted. Stoic's server and any storage provider we use cannot decrypt it. Only your private key can.

That one sentence is the whole trust model. Everything below is designed around it.

---

## 2. Signing in

Open **https://app.stoicdnc.in** in any modern browser. There is nothing to install.

![Sign-in screen](screenshots/00-signin.png)
*The sign-in screen. Two ways in: “Stoic cloud” (your account — works from anywhere) and “This box” (direct to a box on your local network).*

### 2.1 Stoic cloud (recommended — works from anywhere)

1. Choose the **Stoic cloud** tab.
2. Enter the email and password for your Stoic Netra account.
3. Click **Sign in to Stoic cloud**.
4. If you have turned on two-factor authentication (see §9), you'll now be asked for a 6-digit code from your authenticator app. Enter it — you're in.
5. Your sites appear in the switcher at the top-right (see §3). If you have only one site, it is selected automatically and no switcher is shown.

Forgot your password? Click **Forgot password?** — we'll email you a secure reset link (valid 30 minutes). Your two-factor setting is unaffected.

### 2.2 This box (local network only)

On your premises Wi-Fi/LAN (or VPN), choose the **This box** tab and sign in with the box's own username/password. This talks directly to the box — no internet needed. Use it when you're on-site, or if the internet is down: recording and live view keep working locally regardless.

> **Tip:** You can switch modes any time from **Access → Connection** (§10). The choice applies at next sign-in.

---

## 3. One account, many sites

![Live view with site switcher and health chips](screenshots/01-live-home-health.png)
*Live view for the “Home” site. Note the SITE switcher (top-right) and the health chips under the header showing every site's last heartbeat.*

A **site** is one premises with one box — your home, your shop, your warehouse. One account can own many sites:

- **Site switcher** (top-right, shown only if you have more than one site): pick which site's cameras you're viewing. Role badges show your access — **owner** or **viewer**.
- **Health chips** (just under the header): one chip per site showing a live dot, when the box last checked in (“just now”, “8 min ago”, “never”), and how many cameras are online. Green = checked in within 3 minutes, amber = within 15 minutes, red = silent longer. Click a chip to jump to that site. If a box stops checking in, you know within minutes — the box also alerts separately (§11).

Owners can do everything (delete events, create exports, manage users). Viewers can watch and review, but destructive actions are hidden for them.

---

## 4. Live view

![Live grid](screenshots/01-live-home-health.png)
*The Live grid: every camera of the selected site, updating in real time. Tiles pause automatically when off-screen or the tab is hidden (saves battery/CPU).*

- **Real-time video** from every camera, transcoded on your box to a browser-friendly stream. If a camera is temporarily unreachable, the tile shows the last snapshot instead of breaking.
- **Click any tile** to open the camera detail view: full-screen live video, pan/tilt/zoom controls (for PTZ cameras), and quick links to that camera's recordings and events.
- The **status dot** in the header mirrors the WebSocket connection to the selected box — green means live updates (new events, stats) are flowing.
- Live view works the same on phone and desktop; the layout adapts (sidebar on desktop, tab bar on mobile).

*Honest note:* live video travels through our relay (like Zoom/Meet) so you can watch from anywhere. Your **stored** footage is the part that's end-to-end encrypted (§8).

---

## 5. Review — triage what just happened

The **Review** screen is your inbox: short clips the box flagged for your attention (person at the gate, vehicle in the yard), newest first. Play a clip, and with one tap you can:

- **Mark reviewed** — clears it from your attention queue.
- **Open the event** — jump to full detail (§6).
- **False positive** — teach the box: this kind of detection doesn't matter. Future similar detections are quietly filed away instead of alerting you.

Use Review daily for 30 seconds; use Events (§6) when you need the full history.

---

## 6. Events — the complete detection history

![Events, “This site” scope](screenshots/02-events-this-site.png)
*Events for the currently selected site only. Filter by camera above the list.*

![Events, “All my sites” scope](screenshots/03-events-all-sites.png)
*“All my sites” merges every site's events into one time-sorted feed. The small chip on each row (Home/Office) is the site badge; camera filters now span all sites.*

- **Two scopes:** *This site* (default) or *All my sites* (remote mode, more than one site). In All-my-sites, rows carry a **site badge**, the list is merged newest-first across sites, and clicking a row switches you to that row's site and opens its detail — media always loads from the correct site. A failure at one site never blanks the whole feed.
- **Filters:** by camera. In All-my-sites the camera filter lists every camera from every site.
- **Each event** shows what was detected (Person, Car, …), camera, site (in All mode), time, and severity chip (**Alert** = worth a look now; lower severities are routine detections).
- **Event detail:** the clip, snapshots, and actions —
  - **Download clip** (or export any time range from Record, §7),
  - **Retain / unretain** — pin this event so recording-retention cleanup never deletes it,
  - **False positive** toggle,
  - **Sub-label** — refine what was detected (e.g. “delivery person”),
  - **Delete** with confirmation (owners; hidden for viewers).

> **Retention in plain words:** routine footage rolls off the box after your retention window. Anything you **retain**, and anything backed up to the encrypted Archive (§8), stays.

---

## 7. Record — scrub through any moment

The **Record** screen is your timeline for the selected camera:

- Pick a **day** (calendar; days with recordings are enabled, future days disabled).
- **Continuous hour player:** drag the scrub bar across any hour — motion moments are marked as heat marks on the bar, so you jump straight to what moved. Keyboard arrows step frame-by-frame(ish); prev/next hour buttons walk the day.
- **View modes:** Single camera, **4-up synced multiview**, or an N-up wall — one master scrubber drives every tile together (with drift correction), so you can compare angles of the same moment.
- **Download** any hour as a file for sharing with police/insurers/your records.

Recordings live on your box. For the encrypted off-site backup of important clips, see Archive (§8).

---

## 8. Archive — your encrypted evidence vault

![Archive](screenshots/04-archive.png)
*The Archive: encrypted clips from the cloud vault, with site filter and per-item site badges.*

The Archive is Stoic Netra's defining feature — the reason the product exists.

**How it works, step by step:**

1. The box detects an event worth keeping and prepares a clip.
2. The clip is encrypted **on the box** with a fresh per-clip key; that key is wrapped (sealed) under **your** RSA public key.
3. Only the encrypted bundle (`.enc`) leaves your premises, to cloud storage.
4. In the Archive, you pick an item — your browser downloads the encrypted bundle and **decrypts it locally, on your device**, then plays it. At no point does the plaintext touch our servers.

**What this guarantees:** “After the clip leaves the box, only you hold the key. Even a server compromise at our side exposes only ciphertext.” Steal the box after the upload — the archive copy is already encrypted and still only opens with your key. Lose the box *and* the key — nobody can recover the footage. Not even us. That's the deal, and it's why the recovery sheet matters (§9.3).

**Using the Archive:**

- **Filter:** *All my sites* or one site (badges show each item's origin). Items decrypt and play in your browser.
- **Download** the `.enc` bundle itself if you want a sealed copy for your records (decrypt later with your key in any Stoic Netra browser session).

**Honest limits:** metadata (camera name, timestamps, clip pointers) is indexed server-side so the Archive can list your items — the *pixels* are what's operator-blind. And your browser/device is part of your security: a compromised device can read what you can read. Keep it clean, keep the key safe.

---

## 9. Staying secure: two-factor authentication & your recovery sheet

![Access screen with Two-factor authentication card](screenshots/05-access-tfa.png)
*Access → Two-factor authentication: status, setup, and disable controls (cloud accounts).*

### 9.1 Turning on two-factor authentication (recommended for every account)

Two-factor (2FA) means a stolen password alone can't get in — an attacker also needs your phone's authenticator app.

1. Go to **Access → Two-factor authentication → Set up**.
2. **Scan the QR code** with your authenticator app (Google/Microsoft Authenticator, Authy, 1Password, …) — or type the secret manually.
3. Enter the 6-digit code the app shows and click **Enable two-factor**.
4. **Save your 10 recovery codes** — download/print them now. They're shown exactly once. Each code opens the account once (use it if you lose your phone), and each is spent after one use.

From then on, cloud sign-in is two steps: password → 6-digit code (or a recovery code). Wrong codes get a few attempts, then you restart sign-in — a stolen password can't be brute-forced through step 2.

### 9.2 Turning it off

Access → Two-factor → enter a current code (or recovery code) → **Disable**. Only do this if you understand the trade-off.

### 9.3 Your recovery sheet (do not skip)

The first time you set up your encrypted Archive keys, print and sign your **recovery sheet** and store it somewhere safe (drawer, locker, with your property papers). **That sheet is your own responsibility — we can't decrypt for you.** Lose it and lose the keys, and the violence of that loss is total: the archive is mathematically sealed, for everyone, forever. This is the price of a system where *we* cannot read your footage — and it's worth it.

---

## 10. Access & Settings

**Access** (sidebar, key icon):
- **Users** — who can sign in to this system (admins manage the list).
- **Connection** — your current mode (Stoic cloud / This box) and preference for next sign-in.
- **Two-factor authentication** — §9.
- Your account email and **Sign out**.

**Settings** (gear icon): system/detector status and gauges (camera FPS, detection FPS, inference speed, storage), theme, and app preferences. Stats arrive live over the same connection as Events — if they freeze, check the header dot (§4).

**Search (⌘K / Ctrl+K):** the awesome-bar. Type to jump to any screen, camera, or action without hunting through menus. Keyboard shortcuts **1–7** jump between tabs (Live, Review, Events, Record, Archive, Settings, Access).

---

## 11. Alerts & watchdogs (automatic, no clicks needed)

- **Detection alerts (Telegram):** the moment the box flags an important event, your designated Telegram chat gets the clip/thumbnail. False-positive tuning (§5) keeps this signal clean.
- **Camera-down alerts:** if a camera goes offline, you get an alert within about a minute, a recovery alert when it returns, and an hourly reminder while it's down.
- **Dead-man heartbeat:** your box checks in with our server every minute. If it goes silent — power cut, ISP failure, theft — *we* get alerted off-box, from the silence itself. The health chips (§3) show you the same heartbeat from your side.
- **Nightly digest:** a daily summary (and a weekly rollup) of detections, camera health, disk and speed checks.

## 12. Privacy, stated plainly

| | What happens | Who can see it |
|---|---|---|
| **Detection (AI)** | Runs on your box. Video never leaves your site for analysis. | Nobody — it's local |
| **Live view** | Streamed through our relay, like a video call | You (anyone operating the relay could theoretically observe it — T2, documented honestly) |
| **Stored archive** | AES-256-GCM per-clip key, RSA-OAEP-wrapped under **your** key | **Only you.** Not Stoic, not the storage provider, not a server intruder |
| **Metadata** | Camera names, timestamps, clip pointers | Indexed server-side so lists/search work |

> “Stoic Netra trades universal live-privacy for an absolutely private *recorded* archive: same convenience as a cloud DVR for live view, but cryptographic custody over what gets written down.”

Zero-knowledge *live* streaming is a considered future upgrade, not a claim today. We'd rather lose a sale to honesty than gain one to a slogan.

## 13. Getting started checklist (new customers)

1. ☐ Box installed at the site; cameras added and recording (§7 timeline scrub works).
2. ☐ Your Stoic cloud account created; sign in at `app.stoicdnc.in` (§2).
3. ☐ Every site visible in the switcher; health chip green (§3).
4. ☐ Telegram alerts destination confirmed with a test event (§11).
5. ☐ Archive keys set up; **recovery sheet printed, signed, stored** (§8, §9.3).
6. ☐ Two-factor authentication ON; recovery codes saved (§9.1).
7. ☐ One real event played back from the Archive on your phone (§8).
8. ☐ Family/staff viewer accounts created with correct roles (§3, §10).

Welcome to cameras you can actually own. Questions: your installer, or us at Stoic Netra (Ramanagar → wherever you are).

---

*Stoic Netra — sovereign-India privacy: your keys, your footage, your box.*
*Companion documents: Technical Document (S1–S5) for installers/investors' due-diligence teams.*
