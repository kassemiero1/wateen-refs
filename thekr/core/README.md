# Thekr shared core

The rules every Thekr screen uses, written once in TypeScript and compiled to plain
ES2020 JavaScript so the same code runs on the LG webOS app, its Node service, the
phone panel and (later) other TV systems.

| File | What it does |
|---|---|
| `src/hijri.ts` | Umm al-Qura Hijri dates from the official month-start table (1343–1500 AH, data from hijri-converter, MIT) with a ±2-day manual offset |
| `src/schedule.ts` | Daily prayer times: `adhan` library, Umm al-Qura method (Fajr 18.5°, Isha 90 min after Maghrib, 120 in Ramadan), per-prayer minute corrections, iqama offsets or fixed times, Friday Jumu'ah, one-day overrides |
| `src/state.ts` | The prayer-state engine: normal → adhan → iqama countdown (or khutbah) → iqama → prayer → adhkar → normal, as a pure function of settings + overrides + clock |
| `src/settings.ts` | Settings schema, Riyadh defaults, validation, one-day overrides |
| `src/content.ts` | Content gate: only approved religious items with a source and reviewer can be shown |

## Commands

```sh
npm install
npm test          # build + all tests
npm run test:tz   # the same tests under three device time zones
```

## Verified so far (16 Dec 2026)

- Hijri: matches the Umm al-Qura reference table on 11,785 sampled days from 1924 to 2077, round trip included.
  For comparison, the JavaScript `Intl` Umm al-Qura calendar in Node 22 differed on 1,920 of 7,671 days (2024–2044), which is why the table is used.
- Prayer order and same-day checks pass for every day of a full Hijri year in Riyadh.
- Results are identical whatever the device time zone (Riyadh, Los Angeles, UTC+14).

## Not verified yet

- Minute-by-minute agreement with the official Umm al-Qura timetable for Riyadh.
  The official site could not be reached from the build machine; add a year of official
  times to `test/fixtures/` and a comparison test before release (Phase 3 acceptance).
- Older Hijri years (before 1365 AH) contain a few 28/31-day months in the source data; they are historical and outside any date the TV will show.
