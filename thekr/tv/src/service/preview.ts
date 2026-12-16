// Desktop preview: runs the same service without webOS, on port 8730, app key "dev".
import * as path from 'path';
import { createThekrService, FIRST_PORT } from './server.js';

const host = process.env.THEKR_HOST || '0.0.0.0';
const thekr = createThekrService({
  publicDir: path.join(__dirname, 'public'),
  backupFile: process.env.THEKR_BACKUP || null,
  appKey: 'dev',
});
thekr.listen(FIRST_PORT, host, (err) => {
  if (err) { console.error(err.message); process.exit(1); }
  console.log('Thekr preview service on http://127.0.0.1:' + thekr.state.port + '  (app key: dev)');
});
