// Runs the same service as on LG (thekr/tv/src/service/server.ts) inside the TV page.
// build.mjs maps Node's modules to ./node/*.ts. main.ts finds it as window.ThekrLocalService.
import { createThekrService, FIRST_PORT } from '../../tv/src/service/server.js';
import { host } from './node/host.js';

(window as any).ThekrDevice = host.device(); // what server.ts reports as process.version
const thekr = createThekrService({ publicDir: 'phone', backupFile: 'config.json' });

(window as any).ThekrLocalService = {
  start(done: (reply: unknown) => void) {
    thekr.listen(FIRST_PORT, '0.0.0.0', (err) => {
      done(err ? { returnValue: false, errorText: 'listen: ' + err.message } : thekr.info());
    });
  },
  autoStartNeedsPermission: () => host.autoStartNeedsPermission(),
  openAutoStartSettings: () => host.openAutoStartSettings(),
  updateStatus: () => JSON.parse(host.updateStatus()),
  checkUpdate: () => host.checkUpdate(),
  startUpdate: () => host.startUpdate(),
  installApp: () => host.installApp(),
  working: () => host.working(),
};
