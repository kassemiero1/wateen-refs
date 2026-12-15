# Thekr (ذكر) — Project handoff

_Last updated: 15 Dec 2026. Paste this file into a new chat or project to continue._

## 1. What Thekr is

A **mosque prayer-time display app** that runs **as an app on an LG TV**, the
way Prime Video does, with no extra box, PC or Raspberry Pi. Inspired by the
UX (not the UI) of SmartTik's "Shatrah Pro" (شطرة برو, Windows PC software).
Controlled from the admin's **phone browser** by scanning a QR code on the TV.
No phone app.

- **Owner use:** private, one mosque, **Saudi Arabia only**.
- **Calculation:** Umm al-Qura (Fajr 18°, Isha 90 min after Maghrib, 120 in
  Ramadan), time zone UTC+3, Hijri via Umm al-Qura calendar.
- **No adhan audio.**
- **Religious content:** a **sheikh reviews and approves everything** (adhkar,
  texts, sources). Nothing AI-written is shown as authoritative. The UI leaves
  empty, clearly marked slots until texts are approved.
- **Works fully offline.** Wi‑Fi is optional: when present, the admin's phone
  can change settings over the same Wi‑Fi.
- **Setup menu on the TV** too, usable with the remote (like Shatrah's settings
  screens: country/city, iqama offsets, display options, weather toggle…).
- **6 themes.** Colours and style are to be decided **together with the
  owner** (in progress, see §5).
- Arabic, right-to-left, Arabic-Indic numerals by default.

## 2. Working rules the owner set (keep them)

1. Understand → investigate → plan → review → **wait for explicit approval** →
   build in small phases, with a report after each.
2. Never present AI-generated religious rulings or texts as authoritative.
3. No cloud dependency for core functions. No phone app. No mock features
   presented as finished.
4. Don't imitate Shatrah's UI; improve on its UX.
5. Ask before installing anything or changing things on the owner's Mac
   outside the project. The owner types their own passwords; never ask for
   them.
6. Git: work on branch `claude/charming-fermi-i35dfu` of
   `kassemiero1/wateen-refs`. No pull requests unless asked.

## 3. Hardware and platform facts

| Item | Value |
|---|---|
| TV | LG **65QNED86A6A** (65QNED86A6A.DMVDLWE), **webOS 25**, SDK 10.3.2, firmware 33.31.75 |
| TV network | Wired **192.168.8.8** (wireless 192.168.8.7 not used) |
| TV power | Turns back on by itself after a power cut |
| Owner's Mac | MacBook Pro, macOS 15.8, project folder `~/Desktop/WATEEN` (not a git repo) |

webOS facts that shape the design:

- webOS can't run Android apps. Apps are **web apps (HTML/CSS/JS)** plus an
  optional **Node.js "JS service"** bundled with them, packaged as an `.ipk`.
- Installed privately through **LG Developer Mode** (no store needed).
  Developer Mode sessions last **999 hours** and must be **extended in the
  Developer Mode app on the TV** before they run out, or the TV removes the
  app. **Current session started 15 Dec 2026 → runs out ~26 Jan 2027.**
- **No auto-start:** webOS gives no way to open an app when the TV powers on.
  After a power cut someone presses one button on the remote.
- The JS service can run an HTTP server on the LAN, so the phone page is
  served by the TV itself (**proven in Phase 0**).
- Keep a reference to every `PalmServiceBridge` until its reply arrives
  (Phase 0 bug: the first reply was lost and the screen stayed on
  "starting…").

## 4. Status

### Phase 0: feasibility test — PASSED (15 Dec 2026)

Code: `thekr/phase0/` (see its `README.md`). A test app with 8 on-screen checks
plus a phone page.

| Question | Result |
|---|---|
| Developer Mode on webOS 25 | Yes |
| App installs, own icon, full screen | Yes |
| Phone on same Wi‑Fi controls TV via QR page | Yes, all 8 checks green (build 0.0.2) |
| Developer Mode renewal | To observe before ~26 Jan 2027 |

Test builds: `thekr/phase0/release/com.thekr.app_0.0.2_all.ipk` (installed on
the TV now; `requiredACG: []`) and `…-noacg.ipk` (same without that field;
not needed).

### How to install a build on the TV (from the owner's Mac)

LG's CLI `@webos-tools/cli` 3.2.6 is installed **only** in
`~/Desktop/WATEEN/thekr-tv/` (run tools with `npx`). The TV is registered as
device **`thekr-tv`** (config in `~/.webos`, key in `~/.ssh/thekr-tv_webos`).

```sh
cd ~/Desktop/WATEEN/thekr-tv
npx ares-device -i -d thekr-tv                 # check connection
npx ares-install -d thekr-tv <file>.ipk        # install / update
npx ares-launch  -d thekr-tv com.thekr.app     # open
npx ares-install -d thekr-tv -r com.thekr.app  # remove
```

Getting a build onto the Mac: commit it under `thekr/phase0/release/`, push,
then fetch just that file into a temporary bare repo
(`git init --bare fetch.git; git --git-dir=fetch.git fetch --depth 1 <repo> <sha>; git --git-dir=fetch.git show <sha>:<path> > file.ipk`)
and check its sha256. If the TV's key ever stops working: turn on **Key
Server** in Developer Mode and re-run `npx ares-novacom --device thekr-tv --getkey`
with the passphrase shown on the TV.

macOS note: the Claude app needed **System Settings → Privacy & Security →
Local Network** turned on before the Mac could reach the TV.

## 5. Current step: design direction (owner to choose)

Design canvas: **https://claude.ai/artifact/GBCx8tL5y2kBuBydqxUCAe**
("Thekr design direction"). Three directions for the TV main screen, at
1920×1080:

| | Name | Look | Hero |
|---|---|---|---|
| A | سكينة (Sakina) | Dark ink-blue #0D141B, sand accent #E3B871, Noto Kufi Arabic | Big countdown to next prayer; 6 prayer cards along the bottom |
| B | حجر (Hajar) | Light limestone #F2EDE3, ink #1C2420, terracotta #A84A2A, Readex Pro | Large vertical list of today's times; big clock; next-prayer card |
| C | أفق (Ufuq) | Charcoal #121412, paper #F1EBDD, teal #7FC4B8, Amiri + IBM Plex Sans Arabic | The day as a sun arc with prayer markers |

Each screen's **Tweaks** switch numerals (Arabic-Indic / Western) and the
accent colour. Times shown are examples; adhkar slot is an empty placeholder.

**Agreed process:** owner picks or mixes a direction → design and approve
**every page** to a final look → then build.

Pages to design and approve:

1. Main screen (normal)
2. Adhan moment
3. Countdown to iqama
4. Iqama / prayer in progress (screen quiets)
5. After-prayer adhkar (sheikh-approved texts only)
6. On-TV setup menu (remote-friendly): location, iqama offsets, display, themes, weather, network/QR pairing
7. Phone control page (Android + iPhone browsers)
8. Six themes

## 6. Planned architecture (after design approval)

- TV web app = screen + setup menu; bundled JS service = local HTTP server for
  the phone, token-based pairing via QR, settings storage.
- TV is the source of truth. A state machine runs the prayer cycle: Normal →
  Adhan → iqama countdown → Prayer → post-prayer adhkar → Normal, restored
  after restarts.
- Prayer times computed on the TV (Umm al-Qura), no internet needed. Weather
  only if online (data source still to be decided).
- **Content gate:** only sheikh-approved content, with recorded sources, is
  displayed.

## 7. Reference: Shatrah Pro (what we learned)

SmartTik (smarttik.net, Saudi), Shatrah Pro 2.5.01 for Windows PCs; an imam
switch box ("SWITCH-MNO2021", COM3) that also reports inside temperature.
36 features + 15 more in update 6.12.2 (owner pasted the full Arabic list in
the original chat). Settings screens include country/city, weather toggle,
"connected to internet" indicator. Use only as a UX reference.

## 8. Open items

- Owner: choose the design direction on the canvas.
- Then: page-by-page designs and approvals; colour and style discussion; the 6 themes.
- Review sheet for the sheikh (format to agree).
- Renew Developer Mode before ~26 Jan 2027.
- Optional cleanup on the Mac: `/tmp/shatrah_frames`, `/tmp/shatrah_full`
  (video frames from the research; delete only with the owner's OK).
