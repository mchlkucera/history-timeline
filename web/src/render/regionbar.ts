// ================= THE FILTER — one folded button under the menu =================
// "Concept one" (owner, Dec 2026). By default the region filter (regions.ts), and on
// the Map its layers, fold into ONE summary button under the top menu, top-left:
//   All regions | [stacked layer thumbnails] States, Ideas ⌄
// A click opens it SIDEWAYS, "not vertically, because it's so large": one line of
// picture chips — regions | layers — with a ‹ at its end that folds it again; Esc and a
// click outside fold it too. The chips carry pictures, "like in Google Maps you just
// don't get list of text": a tiny world with the region lit, a thumbnail of what a
// layer draws. On a phone (≤ 600 px) the same chips open as a bottom sheet of big tiles.
//
// One renderer, mounted by any view into its canvas box. The row it sits in
// (.tl-under) may already hold the view's own lead control (Flow's States · Beliefs ·
// Ideologies segment, from Lab.tsx); the button follows it, at the same height.
import '../styles/regionbar.css';
import {
  REGIONS, allRegions, anyRegionOff, regionOn, soloRegion, subscribeRegions, toggleRegion, type RegionKey,
} from './regions';

/** A chip a view adds after the regions (the Map's layers). `pressed` is read on every sync. */
export interface BarChip {
  key: string; label: string; title?: string;
  /** a 28×16 inline-SVG picture of what it draws (markup of the svg's children) */
  pic?: string;
  /** legacy: a dot colour. Unused by the picture chips; kept so old callers compile. */
  dot?: string | null;
  pressed: () => boolean;
  toggle: () => void;
}

export interface RegionBarOpts {
  /** the regions this view draws (default: all of them) */
  regions?: readonly RegionKey[];
  /** the colour a region's land is lit in, per region (default: the ink) */
  dot?: (k: RegionKey) => string | null;
  /** the view's own chips (layers), after a divider */
  extra?: BarChip[];
  label?: string;
  /** the phone sheet's title */
  title?: string;
}

export interface RegionBar {
  /** the filter (button + strip) */
  el: HTMLElement;
  /** the row under the menu it sits in */
  row: HTMLElement;
  /** repaint the pressed states (call after an `extra` chip's state changed elsewhere) */
  sync(): void;
  fold(focus?: boolean): void;
  destroy(): void;
}

/* ONE WORLD, FOUR LIGHTS. A 28×16 equirectangular silhouette (180°W–180°E, 85°N–60°S),
   cut along the Timeline's lane groups; Oceania rides with the Americas, as the polity
   data files it. Hand-simplified so it stays crisp at 28 px. */
const WORLD: Record<string, string> = {
  EU: 'M13.2 5.4L13.3 4.5L13.8 4.1L13.6 3.0L14.4 2.5L15.2 1.7L16.3 1.5L17.5 1.9L18.7 1.9L18.7 4.4L17.5 4.7L16.3 5.0L16.0 5.2L15.6 5.0L15.2 5.2L14.8 4.5L14.2 4.7ZM13.5 3.9L14.2 3.8L13.8 3.0L13.5 3.2Z',
  ME: 'M12.7 7.1L13.2 6.1L13.6 5.4L14.8 5.3L16.5 6.0L16.7 6.3L17.3 8.1L18.0 8.1L17.1 9.9L17.1 11.0L16.6 12.4L15.6 13.2L15.0 11.6L14.9 9.9L14.7 8.9L13.4 8.8L12.7 7.8ZM16.7 6.1L16.8 5.3L17.5 5.0L18.7 4.7L18.8 6.6L18.4 7.0L18.0 7.6L17.3 7.9L16.7 6.3Z',
  AS: 'M18.7 4.4L18.7 1.7L20.2 1.3L22.6 0.9L24.9 1.4L28.0 1.9L27.2 2.8L26.1 3.0L25.0 3.6L24.5 4.6L23.5 5.0L23.4 6.1L22.6 7.2L22.2 8.3L21.8 7.9L21.6 8.5L21.2 7.0L20.8 7.0L20.2 8.5L19.7 7.2L19.1 6.6L18.8 6.6L18.7 4.7ZM21.4 8.8L23.3 9.2L24.9 9.8L24.1 10.4L22.2 10.2ZM24.1 6.0L25.0 4.4L25.0 5.5Z',
  AM: 'M1.2 1.9L3.1 1.7L6.6 1.4L7.8 2.2L9.3 3.3L8.9 4.4L7.8 6.1L7.6 6.6L6.5 7.4L7.2 7.7L7.8 8.5L5.8 7.0L4.8 5.7L4.3 4.1L3.1 2.8L1.2 2.8ZM9.7 0.3L12.1 0.6L12.4 1.7L10.5 2.8L9.7 1.4ZM7.8 8.3L9.3 8.3L11.3 10.0L10.9 11.8L9.5 13.6L8.7 15.4L8.2 14.3L8.4 11.4L7.7 9.9ZM22.9 11.8L24.1 10.7L25.0 10.6L25.9 12.4L25.4 13.7L24.5 13.2L22.9 13.1Z',
};
/** The world with one region lit, as an svg's inner markup. */
export function regionPic(k: string, lit?: string | null): string {
  let s = '<rect class="tl-pic__bg" width="28" height="16"/>';
  for (const r of Object.keys(WORLD)) {
    s += r === k
      ? `<path d="${WORLD[r]}" class="tl-pic__lit"${lit ? ` style="fill:${lit};stroke:${lit}"` : ''}/>`
      : `<path d="${WORLD[r]}" class="tl-pic__land"/>`;
  }
  return s;
}
const svg = (inner: string) =>
  `<svg viewBox="0 0 28 16" aria-hidden="true" focusable="false">${inner}</svg>`;

const CHEV = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3.5 6L8 10.5 12.5 6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const FOLD = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M10 3.5L5.5 8l4.5 4.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CLOSE = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke-linecap="round"/></svg>';

const PHONE = '(max-width: 600px)';
let uid = 0;

/** The row under the menu in a canvas box: found, or made first in it. */
export function underRow(host: HTMLElement): HTMLElement {
  if (host.classList.contains('tl-under')) return host;
  let row = host.querySelector<HTMLElement>(':scope > .tl-under');
  if (!row) {
    row = document.createElement('div');
    row.className = 'tl-under';
    host.prepend(row);
  }
  return row;
}

export function mountRegionBar(host: HTMLElement, o: RegionBarOpts = {}): RegionBar {
  const keys = o.regions ? [...o.regions] : REGIONS.map(r => r.key);
  const extraList = o.extra || [];
  const id = `tl-filter-${++uid}`;
  const row = underRow(host);

  const wrap = document.createElement('div');
  wrap.className = 'tl-filter';
  wrap.dataset.open = 'false';
  // a press on the filter is not a press on the canvas under it
  wrap.addEventListener('pointerdown', e => e.stopPropagation());
  wrap.addEventListener('wheel', e => e.stopPropagation(), { passive: true });

  // ── the folded button ───────────────────────────────────────────────────────
  const sum = document.createElement('button');
  sum.type = 'button';
  sum.className = 'tl-filter__sum';
  sum.setAttribute('aria-expanded', 'false');
  sum.setAttribute('aria-controls', id);
  const sumRegions = document.createElement('span');
  sumRegions.className = 'tl-filter__txt';
  sum.append(sumRegions);
  let sumStack: HTMLElement | null = null, sumLayers: HTMLElement | null = null;
  if (extraList.length) {
    const sep = document.createElement('span');
    sep.className = 'tl-filter__sep'; sep.setAttribute('aria-hidden', 'true');
    sumStack = document.createElement('span');
    sumStack.className = 'tl-filter__stack'; sumStack.setAttribute('aria-hidden', 'true');
    sumLayers = document.createElement('span');
    sumLayers.className = 'tl-filter__txt tl-filter__txt--layers';
    sum.append(sep, sumStack, sumLayers);
  }
  const chev = document.createElement('span');
  chev.className = 'tl-filter__chev'; chev.innerHTML = CHEV;
  sum.append(chev);

  // ── the strip: one line of picture chips (a bottom sheet on a phone) ────────
  const strip = document.createElement('div');
  strip.className = 'tl-filter__strip';
  strip.id = id;
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', o.label || 'Filter');
  strip.hidden = true;
  strip.addEventListener('pointerdown', e => e.stopPropagation());
  strip.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
  const head = document.createElement('div');
  head.className = 'tl-filter__head';
  head.textContent = o.title || 'Regions';
  strip.append(head);

  const chip = (label: string, pic: string, title: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tl-fchip';
    b.title = title;
    const p = document.createElement('span');
    p.className = 'tl-fchip__pic';
    p.innerHTML = svg(pic);
    const l = document.createElement('span');
    l.className = 'tl-fchip__lab';
    l.textContent = label;
    b.append(p, l);
    return b;
  };
  const group = (name: string) => {
    const g = document.createElement('div');
    g.className = 'tl-filter__grp';
    g.setAttribute('role', 'group');
    g.setAttribute('aria-label', name);
    const h = document.createElement('div');
    h.className = 'tl-filter__h'; h.textContent = name; h.setAttribute('aria-hidden', 'true');
    const list = document.createElement('div');
    list.className = 'tl-filter__list';
    g.append(h, list);
    strip.append(g);
    return list;
  };

  const regionList = group('Regions');
  const regionChips = new Map<RegionKey, HTMLButtonElement>();
  const short = (k: RegionKey) => (k === 'AM' ? 'Americas' : REGIONS.find(r => r.key === k)!.name);
  for (const k of keys) {
    const name = short(k);
    const b = chip(name, regionPic(k, o.dot ? o.dot(k) : null),
      `${name}${k === 'AM' ? ' (with Oceania)' : ''}: click to show or hide. Alt-click shows only ${name}.`);
    b.dataset.region = k;
    b.addEventListener('click', e => (e.altKey || e.metaKey ? soloRegion(k, keys) : toggleRegion(k)));
    regionList.append(b);
    regionChips.set(k, b);
  }
  // All is a verb, not a filter: a quiet text button after the regions, while one is off
  const all = document.createElement('button');
  all.type = 'button';
  all.className = 'tl-filter__all';
  all.textContent = 'Show all';
  all.title = 'Show every region';
  all.addEventListener('click', () => allRegions());
  regionList.append(all);

  const extra = new Map<BarChip, HTMLButtonElement>();
  if (extraList.length) {
    const div = document.createElement('span');
    div.className = 'tl-filter__div'; div.setAttribute('aria-hidden', 'true');
    strip.append(div);
    const layerList = group('Layers');
    for (const c of extraList) {
      const b = chip(c.label, c.pic || '', c.title || c.label);
      b.dataset.chip = c.key;
      b.addEventListener('click', () => { c.toggle(); sync(); });
      layerList.append(b);
      extra.set(c, b);
    }
  }
  const foldBtn = document.createElement('button');
  foldBtn.type = 'button';
  foldBtn.className = 'tl-filter__fold';
  foldBtn.setAttribute('aria-label', 'Fold the filter');
  foldBtn.title = 'Fold  Esc';
  foldBtn.innerHTML = `<span class="tl-filter__fold-l">${FOLD}</span><span class="tl-filter__fold-x">${CLOSE}</span>`;
  foldBtn.addEventListener('click', () => fold(true));
  strip.append(foldBtn);

  const scrim = document.createElement('div');
  scrim.className = 'tl-filter__scrim';
  scrim.addEventListener('pointerdown', e => e.stopPropagation());
  scrim.addEventListener('click', () => fold(true));

  wrap.append(sum, strip);
  row.append(wrap);

  // ── open and fold ───────────────────────────────────────────────────────────
  let open = false, sheet = false;
  const onDoc = (e: Event) => {
    const t = e.target as Node | null;
    if (!open || !t || wrap.contains(t) || strip.contains(t) || t === scrim) return;
    fold(false);
  };
  const onKey = (e: KeyboardEvent) => {
    if (open && e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); fold(true); }
  };
  function openUp() {
    if (open) return;
    open = true;
    sheet = typeof matchMedia !== 'undefined' && matchMedia(PHONE).matches;
    wrap.dataset.open = 'true';
    sum.setAttribute('aria-expanded', 'true');
    strip.hidden = false;
    if (sheet) {
      // the sheet lives on <body>: no ancestor's transform or blur may trap a fixed box
      strip.classList.add('tl-filter__strip--sheet');
      strip.setAttribute('role', 'dialog');
      strip.setAttribute('aria-modal', 'true');
      document.body.append(scrim, strip);
    }
    document.addEventListener('pointerdown', onDoc, true);
    document.addEventListener('keydown', onKey, true);
    strip.querySelector<HTMLElement>('.tl-fchip')?.focus({ preventScroll: true });
  }
  function fold(focus = true) {
    if (!open) return;
    open = false;
    wrap.dataset.open = 'false';
    sum.setAttribute('aria-expanded', 'false');
    strip.hidden = true;
    if (sheet) {
      strip.classList.remove('tl-filter__strip--sheet');
      strip.setAttribute('role', 'group');
      strip.removeAttribute('aria-modal');
      scrim.remove();
      wrap.append(strip);
      sheet = false;
    }
    document.removeEventListener('pointerdown', onDoc, true);
    document.removeEventListener('keydown', onKey, true);
    if (focus) sum.focus({ preventScroll: true });
  }
  sum.addEventListener('click', () => (open ? fold(true) : openUp()));

  // ── the summary's words ─────────────────────────────────────────────────────
  function regionWords(): string {
    const on = keys.filter(k => regionOn(k));
    if (on.length === keys.length) return 'All regions';
    if (!on.length) return 'No regions';
    const nm = (k: RegionKey) => (k === 'ME' ? 'Middle East' : short(k));
    return on.length <= 2 ? on.map(nm).join(', ') : `${on.length} regions`;
  }

  function sync() {
    for (const [k, b] of regionChips) b.setAttribute('aria-pressed', String(regionOn(k)));
    for (const [c, b] of extra) b.setAttribute('aria-pressed', String(c.pressed()));
    all.hidden = !anyRegionOff(keys);
    const rw = regionWords();
    sumRegions.textContent = rw;
    let label = `Filter: ${rw}`;
    if (sumStack && sumLayers) {
      const on = extraList.filter(c => c.pressed());
      sumStack.innerHTML = on.slice(0, 3).map(c => `<span class="tl-filter__thumb">${svg(c.pic || '')}</span>`).join('');
      const words = on.map(c => c.label);
      sumLayers.textContent = !words.length ? 'No layers' : words.length <= 2 ? words.join(', ') : `${words[0]}, ${words[1]} +${words.length - 2}`;
      label += `; layers: ${words.length ? words.join(', ') : 'none'}`;
    }
    sum.setAttribute('aria-label', label);
    sum.title = `${label}. Click to change.`;
  }
  sync();
  const unsub = subscribeRegions(sync);
  return {
    el: wrap, row, sync, fold,
    destroy() {
      fold(false); unsub(); wrap.remove(); strip.remove(); scrim.remove();
    },
  };
}
