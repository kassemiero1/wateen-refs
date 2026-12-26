// Older webOS engines (before Chromium 84: webOS 5 and 6) ignore `gap` in flex
// boxes, so everything would stick together. There, the same spacing is added as
// margins. Newer engines never run this.

const supported = (() => {
  try {
    const box = document.createElement('div');
    box.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden';
    box.appendChild(document.createElement('div'));
    box.appendChild(document.createElement('div'));
    document.documentElement.appendChild(box);
    const ok = box.scrollHeight === 1;
    document.documentElement.removeChild(box);
    return ok;
  } catch (e) { return true; }
})();

const SIDES = ['marginTop', 'marginBottom', 'marginLeft', 'marginRight'] as const;
type Side = (typeof SIDES)[number];
type Marked = HTMLElement & { __gapSide?: Side };

// Lets app.css work around the grid sizing of the same older engines.
if (!supported) document.documentElement.classList.add('old-tv');

/** Applies flex gaps as margins inside `root` (and between its own children). */
export function fixFlexGaps(root: HTMLElement) {
  if (supported) return;
  const all = [root].concat(Array.prototype.slice.call(root.querySelectorAll('*')));
  for (const box of all) {
    if (!box.children || !box.children.length || !box.style) continue;
    const cs = getComputedStyle(box);
    if (cs.display !== 'flex' && cs.display !== 'inline-flex') {
      for (let i = 0; i < box.children.length; i++) clear(box.children[i] as Marked);
      continue;
    }
    const column = cs.flexDirection.indexOf('column') === 0;
    const gap = gapOf(cs, column);
    const reverse = cs.flexDirection.indexOf('reverse') > 0;
    let side: Side = column ? 'marginTop' : cs.direction === 'rtl' ? 'marginRight' : 'marginLeft';
    if (reverse) side = side === 'marginTop' ? 'marginBottom' : side === 'marginRight' ? 'marginLeft' : 'marginRight';
    let first = true;
    for (let i = 0; i < box.children.length; i++) {
      const el = box.children[i] as Marked;
      clear(el);
      if (!gap || !el.style) continue;
      const c = getComputedStyle(el);
      if (c.display === 'none' || c.position === 'absolute' || c.position === 'fixed') continue;
      if (first) { first = false; continue; }
      const zoom = parseFloat((c as any).zoom) || 1; // an element's own zoom also scales its margins
      el.style[side] = (parseFloat(c[side]) || 0) + gap / zoom + 'px';
      el.__gapSide = side;
    }
  }
}

/** Before Chromium 66 `gap` is not even parsed; the Android build repeats it as --gap (row, then column). */
function gapOf(cs: CSSStyleDeclaration, column: boolean): number {
  if (typeof (cs as any).rowGap === 'string') return parseFloat((cs as any)[column ? 'rowGap' : 'columnGap']) || 0;
  const side = parseFloat(cs.getPropertyValue(column ? '--row-gap' : '--column-gap'));
  if (side >= 0) return side;
  const both = cs.getPropertyValue('--gap').trim().split(/\s+/);
  return parseFloat(column ? both[0]! : both[1] || both[0]!) || 0;
}

function clear(el: Marked) {
  if (el.__gapSide) { el.style[el.__gapSide] = ''; el.__gapSide = undefined; }
}
