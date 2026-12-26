// Node's http server, as far as server.ts uses it. Java owns the sockets (HttpServer.java)
// and calls window.__thekrHttp(id, 'request' | 'close').
import { Buffer } from './buffer.js';
import { AssetFile } from './fs.js';
import { host } from './host.js';

type Listener = (arg?: any) => void;

class IncomingMessage {
  private listeners: Record<string, Listener[]> = {};
  constructor(readonly method: string, readonly url: string, readonly headers: Record<string, string>) {}
  on(event: string, fn: Listener) { (this.listeners[event] = this.listeners[event] || []).push(fn); return this; }
  emit(event: string, arg?: unknown) { (this.listeners[event] || []).forEach((fn) => fn(arg)); }
  destroy() { /* the answer closes the connection */ }
}

class ServerResponse {
  constructor(private id: number) {}
  writeHead(status: number, headers: Record<string, string> = {}) { host.head(this.id, status, JSON.stringify(headers)); }
  write(text: string) { host.write(this.id, text); }
  end(data?: string | AssetFile) {
    if (data instanceof AssetFile) host.asset(this.id, data.path);
    else if (data) host.write(this.id, data);
    host.end(this.id);
  }
}

export function createServer(handler: (req: any, res: any) => void) {
  const open: Record<number, IncomingMessage> = {};
  let onError: Listener = () => undefined;
  (window as any).__thekrHttp = (id: number, event: 'request' | 'close') => {
    if (event === 'close') {
      const req = open[id];
      delete open[id];
      if (req) req.emit('close');
      return;
    }
    const raw = host.takeRequest(id);
    if (!raw) return;
    const r = JSON.parse(raw) as { method: string; url: string; headers: Record<string, string>; body: string };
    const req = open[id] = new IncomingMessage(r.method, r.url, r.headers);
    const res = new ServerResponse(id);
    try {
      handler(req, res);
      if (r.body) req.emit('data', Buffer.from(r.body, 'latin1'));
      req.emit('end');
    } catch (e) {
      res.writeHead(500);
      res.end();
    }
  };
  return {
    once(_event: 'error', fn: Listener) { onError = fn; },
    listen(port: number, _address: string, done: () => void) {
      const error = host.listen(port);
      if (error) onError({ code: error, message: error }); else done();
    },
    close() { /* lives as long as the page */ },
  };
}
