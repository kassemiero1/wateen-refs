// webOS entry point: registers the Luna methods the TV app calls, opens the
// HTTP server, and holds a keepAlive activity so webOS does not stop the service.
import * as path from 'path';
import { createThekrService, FIRST_PORT } from './server.js';

declare const require: (m: string) => any;
const SERVICE_ID = 'com.thekr.app.service';
const Service = require('webos-service');
const service = new Service(SERVICE_ID);

const dev = process.env.THEKR_DEV === '1';
const thekr = createThekrService({
  publicDir: path.join(__dirname, 'public'),
  backupFile: process.env.THEKR_BACKUP || ['/media/developer/temp/thekr/config.json', path.join(__dirname, 'data', 'config.json')],
  appKey: dev ? 'dev' : undefined,
});

let keepAlive: unknown = null;
let keepAliveAsked = false;
function requestKeepAlive() {
  if (keepAliveAsked) return;
  keepAliveAsked = true;
  try {
    if (service.activityManager && typeof service.activityManager.create === 'function') {
      service.activityManager.create('thekrKeepAlive', (activity: unknown) => { keepAlive = activity; });
    }
  } catch (e) {
    console.error('[thekr] keepAlive failed: ' + (e as Error).message);
  }
}

const subscribers: Record<string, any> = {};

service.register('start', (message: any) => {
  try {
    thekr.listen(FIRST_PORT, '0.0.0.0', (err) => {
      if (err) {
        thekr.state.listenError = err.message;
        message.respond({ returnValue: false, errorText: 'listen: ' + err.message });
      } else {
        message.respond({ ...thekr.info(), keepAlive: !!keepAlive });
      }
      requestKeepAlive();
    });
  } catch (e) {
    message.respond({ returnValue: false, errorText: 'start threw: ' + (e as Error).message });
  }
});

service.register('status', (message: any) => {
  message.respond({ ...thekr.info(), keepAlive: !!keepAlive });
});

// A Luna subscription from the app also keeps the service alive while the app runs.
service.register('heartbeat', (message: any) => {
  if (message.isSubscription) subscribers[message.uniqueToken] = message;
  message.respond({ returnValue: true, subscribed: !!message.isSubscription, uptimeMs: thekr.info().uptimeMs });
}, (message: any) => { delete subscribers[message.uniqueToken]; });

const beat = setInterval(() => {
  Object.keys(subscribers).forEach((k) => {
    try { subscribers[k].respond({ returnValue: true, subscribed: true, uptimeMs: thekr.info().uptimeMs }); } catch (e) { delete subscribers[k]; }
  });
}, 60000);
if (typeof beat.unref === 'function') beat.unref();

module.exports = thekr;
