// Small drawings of the TV screen, so colours and layouts are chosen by eye and not by name.
// Colours come from the TV's own theme classes (tools/build.mjs copies them into phone.css).
import type { LayoutId, ThemeId } from '../../../core/src/index.js';

/** [x, y, width, height] on a 160×90 (or upright 90×160) screen, measured from the real layouts. */
type Box = [number, number, number, number];
interface Parts { name: Box; clock: Box; next: Box; main: Box; times?: Box }

const PARTS: Record<LayoutId, Parts> = {
  a: { name: [109, 5, 47, 7], clock: [119, 18, 27, 13], next: [109, 41, 47, 12], main: [4, 4, 100, 62], times: [4, 72, 152, 14] },
  b: { name: [110, 5, 46, 6], clock: [70, 4, 20, 8], next: [4, 3, 36, 9], main: [4, 16, 152, 51], times: [4, 72, 152, 14] },
  c: { name: [106, 6, 42, 7], clock: [34, 5, 28, 14], next: [4, 24, 86, 10], main: [4, 38, 86, 48], times: [95, 22, 61, 64] },
  d: { name: [56, 3, 48, 5], clock: [60, 10, 40, 14], next: [56, 27, 48, 6], main: [4, 36, 152, 36], times: [4, 76, 152, 11] },
  h: { name: [110, 82, 46, 6], clock: [4, 81, 20, 8], next: [56, 81, 44, 7], main: [4, 4, 152, 73] },
  v1: { name: [21, 5, 48, 6], clock: [25, 15, 40, 18], next: [4, 38, 82, 12], main: [4, 54, 82, 52], times: [4, 110, 82, 46] },
  v2: { name: [21, 81, 48, 6], clock: [25, 90, 40, 18], next: [6, 115, 78, 10], main: [4, 4, 82, 73], times: [4, 130, 82, 26] },
  v3: { name: [21, 5, 48, 6], clock: [15, 15, 60, 26], next: [4, 46, 82, 10], main: [4, 60, 82, 66], times: [4, 130, 82, 26] },
  v4: { name: [21, 122, 48, 5], clock: [27, 129, 36, 15], next: [4, 147, 82, 9], main: [4, 4, 82, 114] },
  v5: { name: [21, 5, 48, 6], clock: [20, 14, 50, 24], next: [29, 48, 32, 12], main: [6, 44, 78, 82], times: [4, 130, 82, 26] },
  v6: { name: [21, 4, 48, 5], clock: [28, 51, 34, 14], next: [26, 12, 38, 38], main: [4, 109, 82, 47], times: [4, 67, 82, 39] },
  v7: { name: [21, 5, 48, 6], clock: [25, 13, 40, 18], next: [6, 36, 78, 10], main: [4, 50, 82, 76], times: [4, 130, 82, 26] },
};

const rect = (b: Box, fill: string, r: number, extra = '') => '<rect x="' + b[0] + '" y="' + b[1] + '" width="' + b[2] + '" height="' + b[3] + '" rx="' + r + '" fill="' + fill + '"' + extra + '/>';
const LINE = ' stroke="var(--line)" stroke-width=".7"';

/** Lines standing for a text, centred in the main panel. */
function text([x, y, w, h]: Box) {
  const n = h > 60 ? 5 : 3;
  const gap = Math.min(9, h / (n + 1.5));
  const top = y + (h - gap * (n - 1)) / 2;
  let out = '';
  for (let i = 0; i < n; i++) {
    const lw = w * (i === n - 1 ? 0.3 : i % 2 ? 0.7 : 0.62);
    out += rect([x + (w - lw) / 2, top + i * gap - 1.5, lw, i === n - 1 ? 2 : 3], i === n - 1 ? 'var(--accent)' : 'var(--text)', 1.2, ' opacity=".8"');
  }
  return out;
}

/** The prayer times: a row, a list, or two rows, with the next prayer lit. */
function times([x, y, w, h]: Box) {
  const cols = w > 100 ? 6 : h > w ? 1 : h > 34 ? 2 : 3;
  const rows = 6 / cols;
  const cw = w / cols;
  const ch = h / rows;
  let out = '';
  for (let i = 0; i < 6; i++) {
    const cx = x + (cols - 1 - (i % cols)) * cw; // right to left
    const cy = y + Math.floor(i / cols) * ch;
    const on = i === 3;
    out += rect([cx + 0.8, cy + 0.8, cw - 1.6, ch - 1.6], on ? 'var(--accent)' : 'var(--panel)', 1.8, on ? '' : LINE) +
      rect([cx + cw * 0.28, cy + ch / 2 - 1.1, cw * 0.44, 2.2], on ? 'var(--on-accent)' : 'var(--soft)', 1);
  }
  return out;
}

export function tvPicture(layout: LayoutId, theme: ThemeId, clock: string) {
  const p = PARTS[layout];
  const upright = layout[0] === 'v';
  const [cx, cy, cw, ch] = p.clock;
  const [nx, ny, nw, nh] = p.next;
  return '<span class="tvpic theme-' + theme + (upright ? ' up' : '') + '"><svg viewBox="0 0 ' + (upright ? '90 160' : '160 90') + '" aria-hidden="true">' +
    rect(p.name, 'var(--accent)', 1.5) +
    '<text x="' + (cx + cw / 2) + '" y="' + (cy + ch * 0.82) + '" text-anchor="middle" font-size="' + Math.min(ch * 1.05, cw * 0.5) + '" fill="var(--text)">' + clock + '</text>' +
    rect(p.main, 'var(--panel)', layout === 'v5' ? 30 : 3, LINE) + text(p.main) +
    rect(p.next, 'var(--panel)', layout === 'v6' ? 19 : 2.5, LINE) + rect([nx + nw * 0.25, ny + nh / 2 - 1.3, nw * 0.5, 2.6], 'var(--accent)', 1.2) +
    (p.times ? times(p.times) : '') + '</svg></span>';
}
