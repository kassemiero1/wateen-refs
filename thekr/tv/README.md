# Thekr TV app (LG webOS) — version 0.1.0

The mosque screen, its local service, and the phone control panel. Built on the
shared engine in `../core` (Umm al-Qura times, Hijri table, screen states, settings rules).

| Path | What it is |
|---|---|
| `src/app/` | TV screen: side-panel layout (themes جدار / سجّاد / محراب / حجر), all states, OK-button menu, diagnostics, reliability log |
| `src/service/` | webOS JS service: phone panel server on ports 8730–8739, PIN, validates every change, backup file |
| `src/phone/` | Phone control panel (any phone browser, no app): اليوم، الإعلانات، المحتوى، الصلاة، المزيد |
| `src/laptop/` | Laptop copy: TV screen and phone panel in one offline HTML file (`npm run laptop`) |
| `src/shared/` | Arabic formatting, weather (Open-Meteo, optional) |
| `release/` | Built `.ipk` ready to install |

## Build and test

```sh
npm install
npm test                 # build + 13 service protocol tests
node tools/screens.mjs   # TV screenshots of every state → test/output/
node tools/e2e.mjs       # TV app + phone panel + service in a headless browser
npm run package          # → release/com.thekr.app_<version>_all.ipk
npm run preview          # desktop preview service on :8730; open dist/app/index.html
```

## How it stays safe

- The screen runs from the TV clock and its own saved settings; no internet or phone needed.
- Religious texts appear only after someone with the PIN approves them with a reviewer name; any edit sends them back to draft. Until then the screen shows a marked empty slot.
- The phone link (QR) carries a pairing token; the first phone sets a 4–8 digit PIN; 5 wrong tries lock for 5 minutes. PIN reset and a new link are on the TV's OK menu.
- Weather is optional and hides itself when off, offline or stale.

Install and on-TV test steps: see `TESTING.md`.
