# Installing Thekr 0.3.1 on the LG TV and the reliability test

You need the same computer setup as the Phase 0 test (`ares` CLI already registered
with the TV as `tv`). Nothing new to install.

## 1. Install (replaces the Phase 0 test app, same app id)

```sh
ares-install -d thekr-tv release/com.thekr.app_0.3.1_all.ipk
ares-launch -d thekr-tv com.thekr.app
```

If Developer Mode asks again for the key, run `ares-novacom --device tv --getkey`
and type the passphrase from the Developer Mode screen.

## 2. First setup (5 minutes)

1. On the TV the prayer screen appears at once (Riyadh, Umm al-Qura).
2. Press **OK** on the remote → a QR code and a menu appear.
3. Scan the QR with your phone (same Wi-Fi). Choose a PIN (4–8 digits).
4. In the phone panel: **المزيد** → "جدّدته اليوم" if you renewed Developer Mode today,
   or "اختر تاريخًا" with the real renewal date. The TV and phone then warn 7 days before expiry.
5. **الصلاة** tab: set the mosque's real iqama minutes (defaults are 25/20/20/10/20).
6. Check the times on the TV against the official Umm al-Qura timetable for a few days.
   If a prayer is consistently off by a minute, use its "تصحيح الأذان" field.

## 3. Reliability test (Phase 1) — please run for 7 days

The app records everything itself. On the TV: **OK → التشخيص والموثوقية**.
On the phone: **المزيد → الموثوقية**.

| Day | Do this | What to look at |
|---|---|---|
| 1 | Leave the app open overnight | "يعمل منذ" keeps growing; "انقطاعات" stays 0 |
| 2 | Turn the TV off with the remote and on again | Does the app come back by itself or do you open it from Home? (LG has no auto-start; if not, set TV startup to the last app if the menu offers it) |
| 3 | Pull the TV's power plug for 1 minute, then plug in | Clock correct after start? Settings kept? |
| 4 | Turn the router off for 10 minutes | Screen keeps running; weather line hides; phone reconnects after |
| 5–7 | Normal use, change something from the phone each day | "انقطاع الخدمة" low; no clock jumps |

Send a photo of the diagnostics screen on day 7. If anything misbehaves earlier, a photo of that screen is the most useful report.

## Known limits (honest list)

- **Developer Mode**: the app is removed if the 999-hour session expires. Renew in the Developer Mode app, then tell Thekr (OK menu or phone).
- **No auto-start**: LG does not let apps start themselves after power-on.
- **Official timetable check is pending**: our times use the same Umm al-Qura method, but they have not yet been compared with the official published table.
- **Weather** needs internet and is fetched by the TV directly from Open-Meteo.
- **No adhan audio** by design.
- Time-of-day photo backgrounds (سماء الرياض) are not in this version.
