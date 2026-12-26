import { host } from './host.js';

export function networkInterfaces() {
  const out: Record<string, { address: string; family: string; internal: boolean }[]> = {};
  for (const a of JSON.parse(host.addresses()) as { name: string; address: string }[]) {
    (out[a.name] = out[a.name] || []).push({ address: a.address, family: 'IPv4', internal: false });
  }
  return out;
}
