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
