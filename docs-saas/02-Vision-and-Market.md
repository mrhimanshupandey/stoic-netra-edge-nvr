# Stoic Netra — Vision & Market Opportunity

## Every business will have intelligent, sovereign surveillance. The only question is whose.

---

### The shift that cannot be stopped

Cameras are no longer a luxury purchase for banks and large factories. They are cheap, they are everywhere, and — this is the part that matters — **they are becoming intelligent**.

For forty years, a camera's job was to *record*. A human watched later, usually after the loss had already happened. That era is ending. The new job of a camera is to **notice**: a person at the gate at 2 a.m., a vehicle loitering by the shutter, a worker without protective gear, a customer who fell, a fire starting in the godown. Local AI — running on a small box inside your own premises — now does this noticing instantly, privately, and without sending your video to anyone's cloud.

This shift is not a trend we are betting on. It is arithmetic:

- Artificial intelligence that once needed a data centre now runs on a ₹30,000 mini-PC with no internet connection at all.
- Camera hardware has collapsed in price to the point where a kirana store, a clinic, a warehouse, and a farmhouse each carry four to sixteen cameras.
- Every one of those cameras generates a decision: *is this normal, or should someone be told right now?*

**Every business will run intelligent surveillance. If not us, now, then someone else, soon — it will happen to every business.** The only open questions are: whose software, whose cloud, and — most importantly — **who holds the keys to your footage.**

Stoic Netra exists to make sure the answer to that last question is: **you do.**

---

### The market, in numbers (with sources, because investors check)

Video surveillance is one of the largest physical-security markets on earth, and India is among its fastest-growing major markets.

**The world**

- Global video-surveillance equipment and software revenue was about **$35.5 billion in 2025, heading to $47.9 billion by 2030** (Memoori, factory-gate scope — cameras, storage, software, infrastructure).
- Broader estimates that include services and end-user deployments put the global market at **$56–84 billion in 2025** (MarketsandMarkets; Fortune Business Insights), growing at **6–13% CAGR** depending on scope. Analytics, AI and cloud-delivered surveillance (“VSaaS”) are the fastest-growing layers — hardware alone is the slowest part of the stack.
- Video-surveillance **storage** alone is a **$14–17B market growing ~12% a year** — evidence of the sheer volume of footage the world now records and must keep safe.

**India — our beachhead**

- The India video-surveillance market was valued at **~$1.74 billion in 2025 → $2.75 billion by 2030** (MarketsandMarkets, conservative hardware scope), with broader industry estimates reaching **$5–7 billion by 2030** at **8–11% CAGR** (Mordor Intelligence; U.S. International Trade Administration; IMARC Group).
- Volume tells the same story: roughly **40 million cameras were sold in India in FY2025, heading to ~75 million a year by FY2030** (Phoenix Research). Tens of millions of new eyes are being installed every year. Every one of them will need intelligence, storage, and trust.
- India is not buying surveillance for one reason — it is buying for election security, retail loss prevention, logistics and warehouse safety, schools, hospitals, housing societies, agriculture, and small-business security. Demand is broad, fragmented, and underserved by trustworthy local software.

**Why the timing is now:** camera prices fell, local-AI compute fell, and — critically — **trust collapsed**. Foreign cloud NVRs upload your premises to someone else's servers, often in another jurisdiction, under another country's laws. India's own DPDP Act (2023) now gives citizens and businesses legal expectations of data sovereignty. The market is not just buying cameras; it is buying *custody*.

---

### Our wedge: what Stoic Netra does differently

**1. Detection happens on your premises — period.**
The box (customer's own mini-PC, no lock-in appliance) runs Frigate-class detection locally: person/vehicle/animal classification, zones, alerts. Your video is never sent to a cloud AI for analysis. Internet down? Detection, recording, and local viewing continue.

**2. The archive is operator-blind — cryptographically, not contractually.**
When the box flags a clip worth keeping, it encrypts it on-site (AES-256-GCM, per-clip key wrapped under *your* RSA public key) and only the sealed bundle leaves the premises. Stoic's server and any storage provider cannot decrypt it. Steal the box after upload — the vault copy still opens only with your key. Lose the key — nobody recovers it, not even us, and we say so on the recovery sheet we make you print and sign.

> “Your stored footage is end-to-end encrypted. Stoic's server and any storage provider we use cannot decrypt it. Only your private key can.”
> “After the clip leaves the box, only you hold the key. Even a server compromise at our side exposes only ciphertext.”

**3. Live view from anywhere, honestly described.**
Live video relays through our infrastructure like a video call (the accepted trade-off for viewing-from-anywhere, documented in our trust model as T2). We do not hide this behind the word “zero-knowledge” — we reserve strong claims for what is cryptographically true: the **recorded archive** (T3). In a market full of vague privacy slogans, an honest split is itself a differentiator… and a liability shield.

**4. One account, every site.**
A shopkeeper with a home, a warehouse, and three outlets manages all of them from one login at `app.stoicdnc.in`, switches sites in one click, sees a health chip per site (last heartbeat, cameras online), and gets one merged “all my sites” event feed. Multi-tenancy, role-based access (owner/viewer), and authenticator-app two-factor authentication are built in — not bolted on.

**5. Alerts that respect attention.**
Telegram alerts within seconds of a detection; camera-down alerts within a minute, recovery alerts, hourly reminders while down, a dead-man heartbeat that catches a silent box, and a nightly digest. False-positive tuning (one tap: *this doesn't matter*) keeps the signal clean — the feature users actually judge a surveillance product by.

**6. Sovereign-India system.**
Indian company, Indian data residency path, customer-owned hardware, customer-held keys. Built for Bharat's businesses first — priced in rupees, supported in the customer's language mix, tolerant of the power cuts and ISP behaviour of real India (local-first recording, heartbeat-based silence detection).

---

### Where we are today (shipped, not sketched)

- **Pilot-proven:** a live box running 4 cameras, local detection, Telegram alerting, encrypted off-site archive with in-browser decryption proven end-to-end.
- **Platform complete (S1–S5):** multi-tenant identity, dynamic per-site gateway (WireGuard-proxied live/recordings with a one-line install story), site-switcher UI, TOTP two-factor with recovery codes, cross-site events, per-site health strip. Full automated evidence: 100+ backend tests and 46 frontend tests green; every phase browser-demonstrated with screenshots (companion Technical Document).
- **Business model validated at the sharp end:** **₹299 per camera per month**, customer provides the box (BYO hardware, no appliance lock-in before paid pilots) — deliberately aligned with what Indian SMBs already spend on cloud-camera subscriptions, minus the custody surrender.

### The roadmap: from software to a full sensing platform

Software is the wedge. Hardware is the moat-deepener. Our stated roadmap:

**Phase A — Platform (done):** multi-tenant SaaS control plane, edge NVR software, encrypted vault, alerting.

**Phase B — Our own cameras (next):** Stoic Netra cameras designed to pair natively with the box — secure boot, signed firmware, one-scan onboarding, WPA/WireGuard-provisioned, priced for Indian SMBs. Owning the endpoint eliminates the #1 support burden (mystery third-party camera quirks) and captures the fastest-growing hardware layer instead of renting it.

**Phase C — Sensors beyond cameras:** the same box ingests the rest of the premises-sensing world — door/shutter contacts, smoke and gas sensors, temperature/humidity, power-status, water-overflow, human-presence and fall detection. One alerting plane, one encrypted evidence vault, one app: *a camera event and a smoke alert arriving in the same Telegram thread is worth more than either alone.* Every sensor makes the box stickier; every box makes the sensor network smarter.

**Phase D — Sovereign cloud DVR, done right:** as VSaaS demand grows, we sell the thing foreign clouds sell — anywhere access, retention, multi-site dashboards — with the one property they structurally cannot offer: the archive is sealed under the customer's key before it ever reaches us.

Each phase compounds: more endpoints per site → more events per tenant → higher switching costs → recurring revenue per camera *and* per sensor.

---

### Why now, why us, why it compounds

- **Why now:** local-AI compute and cameras are cheap; DPDP-era customers actively distrust foreign footage clouds; 40M+ cameras a year are being installed into buildings that will need intelligent software for a decade.
- **Why us:** we chose cryptographic custody over convenience theatre at the architecture level, shipped the full stack (box → gateway → vault → app), and price for Indian SMBs — not enterprise security budgets.
- **Why it compounds:** surveillance is a *retention* business disguised as a hardware business. Footage history, tuned false-positive profiles, multi-site familiarity, and sensor installs all raise switching costs every month. Every new site strengthens the health/alerting plane for all sites.

The inevitability is not really in question — intelligent, always-on surveillance *will* reach every Indian business, the way accounting software and UPI reached every Indian business before it. The question is whether those businesses will own their footage, or rent it back from a foreign cloud.

**Stoic Netra is how they own it.**

---

*Market figures: Memoori (2025), MarketsandMarkets (2025), Mordor Intelligence (2025–26), U.S. ITA (2025), IMARC Group, Phoenix Research — scopes differ by source (hardware factory-gate vs. broader solutions/services); ranges are given deliberately. Product claims per Stoic Netra trust model (T1 transport / T2 live relay / T3 operator-blind archive). Pricing: ₹299/camera/month, BYO hardware.*
