import { Buffer } from './buffer.js';
import { host } from './host.js';

const hex = (s: string) => Buffer.from(s, 'hex');
export const randomBytes = (n: number) => hex(host.randomHex(n));
export const pbkdf2Sync = (password: string, salt: string, rounds: number, bytes: number, _digest: 'sha256') => hex(host.pbkdf2Hex(password, salt, rounds, bytes));
export function createHash(_name: 'sha256') {
  let text = '';
  const h = { update(s: string) { text += s; return h; }, digest: (_enc: 'hex') => host.sha256Hex(text) };
  return h;
}
export function timingSafeEqual(a: Buffer, b: Buffer) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.at(i) ^ b.at(i);
  return diff === 0;
}
