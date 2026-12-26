# Thekr for Android TV boxes

A full-screen WebView around the TV screen from `../tv`, for Android 5 and newer with a WebView of
Chromium 51 or newer. The phone panel and its service are the same code as on LG:

- `web/service.ts` runs `../tv/src/service/server.ts` inside the page; `web/node/*.ts` stand in for Node's modules.
- `HttpServer.java` owns the sockets, `Host.java` gives the page storage, crypto and network addresses.
- `BootReceiver.java` opens Thekr when the box starts. From Android 10 this needs the
  "display over other apps" permission, which the app asks for once and offers again in its menu.

Build: `node build.mjs "<mosque name>"` (see the top of the file). The mosque name is only the starting
value; the phone panel changes it. Every update must be signed with the same key and have a higher
version in `../tv/package.json`. The key is not in this repository.

## Online updates

Boxes look for `box-updates/update.json` on the branch named in `res/values/values.xml` (never delete that
branch) two minutes after start and every six hours.
It is signed with the app's key; anything unsigned, damaged or older is refused.

- **Pages** (screens, texts, phone panel and its service) install by themselves. `Site.java` starts a
  downloaded copy when the box starts, or between 1 and 4 AM away from prayer times (`../tv/src/app/updates.ts`).
  The new copy must run well for 40 seconds, otherwise the box returns to the previous copy and its settings.
- **The app** (`java/`, `res/`, `AndroidManifest.xml`) is only offered in the TV menu, because Android wants
  somebody to press Install.

To publish: raise the version in `../tv/package.json`, run `node publish.mjs` with the same signing
variables as `build.mjs`, and push the changed `box-updates/` folder to that branch in one commit.
