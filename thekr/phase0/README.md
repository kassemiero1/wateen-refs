# Thekr — Phase 0 (LG webOS feasibility test)

This is **not** the Thekr product. It is a small test app that answers four
go / no-go questions on the real TV (LG 65QNED86A6A, webOS 25) before any real
work starts:

1. Does LG Developer Mode work on this TV?
2. Does our own app install, appear as an icon, and run full screen?
3. Can a phone on the same Wi-Fi reach a small server running inside the app
   (scan QR → send message → it appears on the TV)?
4. How does the Developer Mode session timer / renewal behave in practice?

No prayer times, no religious content, no settings — on purpose.

## What is inside

| Path | What it is |
|---|---|
| `app/` | The TV screen (HTML/CSS/JS). Shows 8 checks, a clock, Hijri date, a QR code, and the last phone message. |
| `service/` | A background Node.js service bundled with the app. Runs a tiny HTTP server on the LAN (ports 8730–8739), serves the phone page, and forwards phone messages to the TV screen. Every API call needs a random token that is only shown in the QR code. |
| `service/phone.html` | The page the phone opens after scanning. Arabic, works in any phone browser (Android and iPhone). No app to install. |
| `test/` | Automated tests that run without a TV (a mock of the webOS service API plus a headless browser). |
| `tools/` | Copies the QR library into the app; draws the placeholder icons. |

The 8 checks on the TV screen:

1. App fills the screen (1920×1080)
2. Storage survives restart (launch counter)
3. webOS system bridge available
4. Background service starts
5. TV has a LAN address
6. Service can push events to the screen
7. Screen can reach the service over HTTP
8. A message arrived from the phone

## Build and test (developer machine)

```sh
npm install
npm test          # service + browser tests, screenshots in test/output/
npm run package   # → dist/com.thekr.app_0.0.1_all.ipk
```

## Installing on the TV

### On the TV (owner does this, once)

1. Create a free account at LG Developer (webostv.developer.lge.com) — you enter your own password; nobody else needs it.
2. On the TV open **LG Content Store**, search **Developer Mode**, install it.
3. Open Developer Mode, sign in with that account, turn **Dev Mode Status** on. The TV restarts.
4. Open Developer Mode again, turn **Key Server** on.
5. Note the **IP address** and the **Passphrase** shown on that screen, and the
   remaining session time.

The computer and the TV must be on the same network.

### On the computer

```sh
npm install -g @webos-tools/cli

# register the TV (use the IP from the Developer Mode screen)
ares-setup-device -a tv -i "username=prisoner" -i "host=TV_IP" -i "port=9922" -i "default=true"

# fetch the TV's key — it asks for the Passphrase from the Developer Mode screen
ares-novacom --device tv --getkey

# check the connection
ares-device -i -d tv

# install and launch
ares-install -d tv dist/com.thekr.app_0.0.1_all.ipk
ares-launch -d tv com.thekr.app
```

Thekr then appears in the TV's app list and can be launched with the remote
like any other app. To debug: `ares-inspect -d tv com.thekr.app --open`
(app) or `ares-inspect -d tv -s com.thekr.app.service --open` (service).

To remove: `ares-install -d tv -r com.thekr.app`.

## Known webOS limits (decided before Phase 0)

- **No auto-start.** webOS gives apps no way to launch themselves when the TV
  turns on after a power cut. After a power cut someone has to open Thekr once
  with the remote.
- **Developer Mode expires** (the TV shows the remaining time; reported around
  1000 hours). It must be extended from the Developer Mode app before it runs
  out, otherwise webOS removes the app. Phase 0 measures how this behaves.
- **LAN server on webOS 25 is unproven.** Community apps do it on older webOS;
  check 7 + 8 on the real TV are the proof.
- `requiredACG` is declared empty: the app calls only its own bundled service.
  If the TV refuses that call, check 4 shows ✗ and we add the needed group.

## Security notes

- The phone API needs a 16‑hex random token (compared in constant time); it is
  shown only in the QR code on the TV. A new token is made each time the
  service starts.
- Messages are limited to 200 characters, request bodies to 16 KB.
- Plain HTTP on the local network only — nothing is sent to the internet.

## Results on the real TV (15 Dec 2026)

TV: LG 65QNED86A6A, webOS 25 (SDK 10.3.2, firmware 33.31.75), wired LAN.

| Question | Result |
|---|---|
| 1. Developer Mode on webOS 25 | **Yes.** Key fetched, `ares-device -i` connects. Session started at 999 h. |
| 2. App installs, icon, full screen | **Yes.** Installed with `ares-install`, launches full screen. |
| 3. Phone reaches the in-app server over Wi‑Fi | **Yes.** QR scanned on the phone, messages appear on the TV. All 8 checks green on build 0.0.2. |
| 4. Developer Mode renewal | Open — session expires around 26 Jan 2027 unless extended in the Developer Mode app. |

Lesson: on webOS, keep a reference to every `PalmServiceBridge` until its
reply arrives. Build 0.0.1 dropped the first service reply and stayed on
"starting…". `requiredACG: []` did not block calls to the app's own service.
