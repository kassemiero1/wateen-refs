# Storage survival test

Which saved data survives when a webOS TV app package is updated? A separate app
(`com.thekr.storagetest`); it never touches Thekr or its settings.

1. Install and open 1.0.0. It writes a marker in five places. Photograph the screen.
2. Install 1.0.1 over it (do not remove 1.0.0), close and reopen. It only reads: KEPT or LOST.
3. Remove the app.

`./build.sh` makes both packages (needs `npm install` in `../tv`).
Limit: this tests a Developer Mode update, which may differ from an LG store update.
