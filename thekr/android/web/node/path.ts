export function normalize(p: string) {
  const out: string[] = [];
  for (const part of p.split(/[\/\\]+/)) {
    if (part === '..') { if (out.length && out[out.length - 1] !== '..') out.pop(); else out.push(part); }
    else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
}
export const join = (...parts: string[]) => normalize(parts.join('/'));
export const resolve = (p: string) => normalize(p);
export const dirname = (p: string) => normalize(p).split('/').slice(0, -1).join('/');
export function extname(p: string) { const m = /[^\/.](\.[^.\/]*)$/.exec(p); return m ? m[1]! : ''; }
