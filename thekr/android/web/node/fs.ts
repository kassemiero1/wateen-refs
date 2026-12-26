// Settings backup in the app's own storage, and phone panel files from the APK.
import { host } from './host.js';

/** Stands for a file inside the APK; http.ts lets Java send it. */
export class AssetFile { constructor(public path: string) {} }

export const existsSync = (_path: string) => true;
export function mkdirSync(_path: string) { /* one flat folder */ }
export function readFileSync(name: string, _enc: string): string {
  const text = host.readFile(name);
  if (text === null || text === undefined) throw new Error('no file ' + name);
  return text;
}
const waiting: Record<string, string> = {};
/** server.ts writes a .tmp file and renames it; Java already replaces files atomically. */
export function writeFileSync(name: string, text: string) { waiting[name] = text; }
export function renameSync(from: string, to: string) {
  const error = host.writeFile(to, waiting[from]!);
  delete waiting[from];
  if (error) throw new Error(error);
}
export function readFile(path: string, done: (err: Error | null, data: AssetFile) => void) {
  const found = host.hasAsset(path);
  done(found ? null : new Error('not found'), new AssetFile(path));
}
