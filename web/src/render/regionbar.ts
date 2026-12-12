// ================= THE FILTERS — dropdowns in the top bar =================
// The owner (Dec 2026): "the filtering should open up horizontally when I select - two
// dropdown one for regions one for states"; "lets put all regions to the right of menu -
// now its pushing away the timeline". So the filters left the row under the menu and
// live IN THE TOP BAR, right of the Timeline · Map · Flow tabs (Lab.tsx #topFilter):
//   Regions ⌄           on Timeline, Map and Flow — "All regions", "Europe, Asia", "3 regions"
//   [thumbs] Layers ⌄   on the Map — "States, Ideas"
//   [flag] States ⌄     on Flow — States · Beliefs · Ideologies (Lab.tsx mounts it)
// The owner, then: "the picker at top should be the same as all other sites. one that
// shows whats all selected and vertical dropdown for the options". So a click opens a
// plain VERTICAL menu under the button, in the app menu's own style (TopMenu.tsx):
// one row per option with its picture — a tiny world with the region lit, a thumbnail
// of what a layer draws, a mode's icon — its name and a check. Regions and Layers are
// multi-select and stay open; a mode closes on its pick. It overlays the view, never
// moves it. One open at a time; Esc, a click outside or the button again closes it.
// On a phone (≤ 600 px) the dropdowns fold into ONE filter icon that opens a bottom
// sheet of big tiles with every group the view has.
//
// Any view mounts its set into the bar's host; the host's data-view (written by Lab)
// says which sets are on screen.
import '../styles/regionbar.css';
import {
  REGIONS, allRegions, anyRegionOff, regionOn, soloRegion, subscribeRegions, toggleRegion, type RegionKey,
} from './regions';

/** A chip in a dropdown (a region, a layer, a mode). `pressed` is read on every sync. */
export interface BarChip {
  key: string; label: string; title?: string;
  /** a 28×16 inline-SVG picture of what it draws (markup of the svg's children) */
  pic?: string;
  /** or a 16×16 icon (markup of the svg's children), for a mode */
  icon?: string;
  /** legacy: a dot colour. Unused by the picture chips; kept so old callers compile. */
  dot?: string | null;
  pressed: () => boolean;
  toggle: (e?: MouseEvent) => void;
  /** a small heading drawn above the first chip of each group in the menu */
  group?: string;
}

export interface DropSummary {
  text: string;
  /** the button's aria-label */
  aria: string;
  /** 16×16 icon markup before the text */
  icon?: string;
  /** 28×16 pictures, stacked before the text (the layers that are on) */
  stack?: string[];
}

export interface DropOpts {
  /** the menu's and the sheet group's name */
  label: string;
  chips: BarChip[];
  summary: () => DropSummary;
  /** one of many (a mode): picking one closes the menu */
  radio?: boolean;
  /** the icon the button keeps when the bar is too tight for its words */
  icon?: string;
  /** a quiet text verb after the chips ("Show all"), shown while `show()` */
  verb?: { label: string; title: string; show: () => boolean; act: () => void };
}

export interface Drop {
  btn: HTMLButtonElement;
  sync(): void;
  fold(focus?: boolean): void;
}

export interface FilterSet {
  /** the set's buttons in the bar */
  el: HTMLElement;
  /** repaint the labels and pressed states */
  sync(): void;
  fold(focus?: boolean): void;
  /** take the set off screen whatever the view (the Map before history) */
  setOff(off: boolean): void;
  destroy(): void;
}
/** Kept as a name: the Map and Flow still call their set "the bar". */
export type RegionBar = FilterSet;

export interface SetOpts {
  /** the views (Lab ViewIds) this set shows on */
  views: readonly string[];
  /** where it sits among the sets: lower first */
  order?: number;
}

export interface RegionBarOpts extends SetOpts {
  /** the regions this view draws (default: all of them) */
  regions?: readonly RegionKey[];
  /** the colour a region's land is lit in, per region (default: the ink) */
  dot?: (k: RegionKey) => string | null;
  /** the view's layers: a second dropdown */
  extra?: BarChip[];
  label?: string;
  /** legacy: the phone sheet's title */
  title?: string;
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
const pic = (inner: string) =>
  `<svg viewBox="0 0 28 16" aria-hidden="true" focusable="false">${inner}</svg>`;
const ico = (inner: string) =>
  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;

const CHEV = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3.5 6L8 10.5 12.5 6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHECK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>';
const CLOSE = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke-linecap="round"/></svg>';
/** a globe cut into regions: the Regions button's icon when it has no room for words */
export const REGIONS_ICON = '<circle cx="8" cy="8" r="5.9"/><path d="M2.3 6.4h11.4M2.3 9.6h11.4M8 2.1c-1.9 1.7-2.8 3.6-2.8 5.9s.9 4.2 2.8 5.9c1.9-1.7 2.8-3.6 2.8-5.9S9.9 3.8 8 2.1z"/>';
/** two sheets, one over the other: Layers */
export const LAYERS_ICON = '<path d="M8 2.5l6 3.2-6 3.2-6-3.2z"/><path d="M2 9.3l6 3.2 6-3.2"/>';
/** three sliders: the phone's one filter button */
const FILTER_ICON = '<path d="M2.5 4.5h11M4.5 8h7M6.5 11.5h3"/>';

let uid = 0;

/* ── THE REGISTRY: one open menu or sheet at a time, sets per host ─────────── */
interface SetRec { el: HTMLElement; views: readonly string[]; order: number; off: boolean; drops: DropRec[] }
/** a drop's tiles for the phone sheet, and the box they wait in while it is shut */
interface DropRec { group: HTMLElement; home: HTMLElement }
interface HostRec { sets: SetRec[]; phone: HTMLButtonElement }
const hosts = new Map<HTMLElement, HostRec>();
/** the open menu or sheet, folded by its own fold() */
let openFold: ((focus?: boolean) => void) | null = null;

/** Fold whatever menu or sheet is open. */
export function foldFilters(focus = false) { openFold?.(focus); }

/** Ask the bar to measure itself again (Lab.tsx fitRail listens): a label changed width. */
function refit() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('tl:railfit'));
}

function hostOf(host: HTMLElement): HostRec {
  let h = hosts.get(host);
  if (h) return h;
  const phone = document.createElement('button');
  phone.type = 'button';
  phone.className = 'tl-tf__phone';
  phone.innerHTML = ico(FILTER_ICON);
  phone.setAttribute('aria-label', 'Filters');
  phone.setAttribute('aria-expanded', 'false');
  phone.title = 'Filters';
  phone.hidden = true;
  phone.addEventListener('click', () => (phone.getAttribute('aria-expanded') === 'true' ? foldFilters(true) : openSheet(host)));
  host.prepend(phone);
  new MutationObserver(() => refresh(host)).observe(host, { attributes: true, attributeFilter: ['data-view'] });
  h = { sets: [], phone };
  hosts.set(host, h);
  return h;
}

/** Which sets are on screen for the host's view; the phone button only when one is. */
function refresh(host: HTMLElement) {
  const h = hosts.get(host);
  if (!h) return;
  const view = host.dataset.view || '';
  foldFilters(false);
  let any = false;
  for (const s of h.sets) {
    const on = !s.off && s.views.includes(view);
    s.el.hidden = !on;
    any ||= on;
  }
  h.phone.hidden = !any;
  host.dataset.empty = any ? 'false' : 'true';
  refit();
}

/* ── THE PHONE: one sheet of big tiles, every group the view has ───────────── */
function openSheet(host: HTMLElement) {
  const h = hosts.get(host);
  if (!h) return;
  foldFilters(false);
  const sets = h.sets.filter(s => !s.el.hidden).sort((a, b) => a.order - b.order);
  if (!sets.length) return;
  const sheet = document.createElement('div');
  sheet.className = 'tl-tfsheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', 'Filters');
  const head = document.createElement('div');
  head.className = 'tl-tfsheet__head';
  head.textContent = 'Filters';
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'tl-tfsheet__x';
  x.setAttribute('aria-label', 'Close');
  x.title = 'Close  Esc';
  x.innerHTML = CLOSE;
  sheet.append(head, x);
  const moved: DropRec[] = [];
  for (const s of sets) for (const d of s.drops) { sheet.append(d.group); moved.push(d); }
  const scrim = document.createElement('div');
  scrim.className = 'tl-tfsheet__scrim';
  for (const el of [sheet, scrim]) {
    el.addEventListener('pointerdown', e => e.stopPropagation());
    el.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
  }
  // the sheet lives on <body>: no ancestor's transform, blur or mask may trap a fixed box
  document.body.append(scrim, sheet);
  h.phone.setAttribute('aria-expanded', 'true');
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); fold(true); }
  };
  function fold(focus = true) {
    if (openFold !== fold) return;
    openFold = null;
    for (const d of moved) d.home.prepend(d.group);
    sheet.remove(); scrim.remove();
    h!.phone.setAttribute('aria-expanded', 'false');
    document.removeEventListener('keydown', onKey, true);
    if (focus) h!.phone.focus({ preventScroll: true });
  }
  openFold = fold;
  scrim.addEventListener('click', () => fold(true));
  x.addEventListener('click', () => fold(true));
  document.addEventListener('keydown', onKey, true);
  sheet.querySelector<HTMLElement>('.tl-fchip')?.focus({ preventScroll: true });
}

/* ── A SET: one view's dropdowns in the bar ─────────────────────────────────── */
export function mountFilterSet(host: HTMLElement, o: SetOpts, drops: DropOpts[]): FilterSet {
  const h = hostOf(host);
  const el = document.createElement('div');
  el.className = 'tl-tf__set';
  el.dataset.for = o.views.join(' ');
  el.style.order = String(o.order ?? 1);
  const rec: SetRec = { el, views: o.views, order: o.order ?? 1, off: false, drops: [] };
  const made = drops.map(d => mountDrop(el, d, rec));
  host.append(el);
  h.sets.push(rec);
  refresh(host);
  const sync = () => { for (const d of made) d.sync(); refit(); };
  return {
    el, sync,
    fold(focus = false) { for (const d of made) d.fold(focus); },
    setOff(off: boolean) {
      if (rec.off === off) return;
      rec.off = off;
      refresh(host);
    },
    destroy() {
      for (const d of made) d.fold(false);
      el.remove();
      h.sets = h.sets.filter(s => s !== rec);
      refresh(host);
    },
  };
}

function mountDrop(set: HTMLElement, o: DropOpts, rec: SetRec): Drop {
  const id = `tl-tf-${++uid}`;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = `${id}-btn`;
  btn.className = 'tl-tf__btn';
  btn.setAttribute('aria-haspopup', 'menu');
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', id);
  const bIcon = document.createElement('span');
  bIcon.className = 'tl-tf__icon';
  bIcon.setAttribute('aria-hidden', 'true');
  const bStack = document.createElement('span');
  bStack.className = 'tl-tf__stack';
  bStack.setAttribute('aria-hidden', 'true');
  const bTxt = document.createElement('span');
  bTxt.className = 'tl-tf__txt';
  const bChev = document.createElement('span');
  bChev.className = 'tl-tf__chev';
  bChev.innerHTML = CHEV;
  btn.append(bIcon, bStack, bTxt, bChev);
  set.append(btn);

  // ── the phone sheet's tiles (the sheet borrows this group while it is open) ──
  const group = document.createElement('div');
  group.className = 'tl-tfgrp';
  group.setAttribute('role', o.radio ? 'radiogroup' : 'group');
  group.setAttribute('aria-label', o.label);
  const h = document.createElement('div');
  h.className = 'tl-tfgrp__h';
  h.textContent = o.label;
  h.setAttribute('aria-hidden', 'true');
  const list = document.createElement('div');
  list.className = 'tl-tfgrp__list';
  group.append(h, list);
  const home = document.createElement('div');           // where the group waits, off screen
  home.append(group);
  rec.drops.push({ group, home });

  const tiles = new Map<BarChip, HTMLButtonElement>();
  for (const c of o.chips) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tl-fchip' + (c.icon && !c.pic ? ' tl-fchip--icon' : '');
    b.title = c.title || c.label;
    b.dataset.chip = c.key;
    if (o.radio) b.setAttribute('role', 'radio');
    const p = document.createElement('span');
    p.className = 'tl-fchip__pic';
    p.innerHTML = c.pic ? pic(c.pic) : ico(c.icon || '');
    const l = document.createElement('span');
    l.className = 'tl-fchip__lab';
    l.textContent = c.label;
    b.append(p, l);
    b.addEventListener('click', e => {
      if (o.radio) foldFilters(true);
      c.toggle(e);
      sync();
    });
    list.append(b);
    tiles.set(c, b);
  }
  let verbTile: HTMLButtonElement | null = null;
  if (o.verb) {
    verbTile = document.createElement('button');
    verbTile.type = 'button';
    verbTile.className = 'tl-tf__verb';
    verbTile.textContent = o.verb.label;
    verbTile.title = o.verb.title;
    verbTile.addEventListener('click', () => o.verb!.act());
    list.append(verbTile);
  }

  // ── the menu: a vertical dropdown in the app menu's own style (TopMenu.tsx) ──
  // One row per option — its picture, its name, a check — and "Show all" under a
  // rule. Multi-select stays open while you toggle; a mode closes on its pick.
  const menu = document.createElement('div');
  menu.className = 'tl-menu tl-menu--at tl-amenu tl-tfmenu';
  menu.id = id;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', o.label);
  menu.hidden = true;
  menu.addEventListener('pointerdown', e => e.stopPropagation());
  menu.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
  const rows = new Map<BarChip, HTMLButtonElement>();
  let lastGroup: string | undefined;
  for (const c of o.chips) {
    if (c.group && c.group !== lastGroup) {
      const h = document.createElement('div');
      h.className = 'tl-tfmenu__group';
      h.setAttribute('role', 'presentation');
      h.textContent = c.group;
      menu.append(h);
    }
    lastGroup = c.group;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tl-menu__item';
    b.setAttribute('role', o.radio ? 'menuitemradio' : 'menuitemcheckbox');
    b.title = c.title || c.label;
    b.dataset.chip = c.key;
    b.tabIndex = -1;
    b.innerHTML = `<span class="tl-menu__icon${c.pic ? ' tl-tfmenu__pic' : ''}" aria-hidden="true">${c.pic ? pic(c.pic) : ico(c.icon || '')}</span>`
      + `<span class="tl-menu__text"></span><span class="tl-menu__tick" aria-hidden="true">${CHECK}</span>`;
    b.querySelector('.tl-menu__text')!.textContent = c.label;
    b.addEventListener('click', e => {
      if (o.radio) fold(true);
      c.toggle(e);
      sync();
    });
    menu.append(b);
    rows.set(c, b);
  }
  let verbRow: HTMLButtonElement | null = null;
  if (o.verb) {
    const sep = document.createElement('div');
    sep.className = 'tl-menu__sep';
    sep.setAttribute('role', 'separator');
    verbRow = document.createElement('button');
    verbRow.type = 'button';
    verbRow.className = 'tl-menu__item tl-tfmenu__verb';
    verbRow.setAttribute('role', 'menuitem');
    verbRow.title = o.verb.title;
    verbRow.tabIndex = -1;
    verbRow.innerHTML = '<span class="tl-menu__icon" aria-hidden="true"></span><span class="tl-menu__text"></span>';
    verbRow.querySelector('.tl-menu__text')!.textContent = o.verb.label;
    verbRow.addEventListener('click', () => { o.verb!.act(); sync(); });
    menu.append(sep, verbRow);
  }

  // ── open and fold ─────────────────────────────────────────────────────────
  let open = false;
  const ITEMS = '.tl-menu__item:not([disabled])';
  const place = () => {
    if (!btn.offsetParent) { fold(false); return; }
    const r = btn.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const w = menu.offsetWidth;
    menu.style.top = Math.round(r.bottom + 8) + 'px';
    menu.style.left = Math.round(Math.max(8, Math.min(r.left, vw - w - 8))) + 'px';
  };
  const onDoc = (e: Event) => {
    const t = e.target as Node | null;
    if (!open || !t || btn.contains(t) || menu.contains(t)) return;
    fold(false);
  };
  // the keyboard of TopMenu.tsx: ↓ ↑ Home End walk, Esc closes to the trigger, Tab lets go
  menu.addEventListener('keydown', e => {
    const items = [...menu.querySelectorAll<HTMLElement>(ITEMS)];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => { const n = items.length; if (n) items[(i + n) % n].focus(); };
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fold(true); }
    else if (e.key === 'Tab') fold(false);
    else if (e.key === 'ArrowDown') { e.preventDefault(); go(at + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); go(at < 0 ? -1 : at - 1); }
    else if (e.key === 'Home') { e.preventDefault(); go(0); }
    else if (e.key === 'End') { e.preventDefault(); go(-1); }
  });
  const onKey = (e: KeyboardEvent) => {
    if (open && e.key === 'Escape' && !menu.contains(e.target as Node)) { e.stopPropagation(); e.preventDefault(); fold(true); }
  };
  btn.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' && !open) { e.preventDefault(); openUp(); }
  });
  function openUp() {
    if (open) return;
    foldFilters(false);
    open = true;
    openFold = fold;
    btn.setAttribute('aria-expanded', 'true');
    // on <body>: the bar's middle is a masked scroller that would clip it
    document.body.append(menu);
    menu.hidden = false;
    place();
    document.addEventListener('pointerdown', onDoc, true);
    document.addEventListener('keydown', onKey, true);
    addEventListener('resize', place);
    (menu.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]') || menu.querySelector<HTMLElement>(ITEMS))
      ?.focus({ preventScroll: true });
  }
  function fold(focus = true) {
    if (!open) return;
    open = false;
    if (openFold === fold) openFold = null;
    btn.setAttribute('aria-expanded', 'false');
    menu.hidden = true;
    menu.remove();
    document.removeEventListener('pointerdown', onDoc, true);
    document.removeEventListener('keydown', onKey, true);
    removeEventListener('resize', place);
    if (focus) btn.focus({ preventScroll: true });
  }
  btn.addEventListener('click', () => (open ? fold(true) : openUp()));

  function sync() {
    for (const [c, b] of tiles) b.setAttribute(o.radio ? 'aria-checked' : 'aria-pressed', String(c.pressed()));
    for (const [c, b] of rows) b.setAttribute('aria-checked', String(c.pressed()));
    if (o.verb) {
      const show = o.verb.show();
      if (verbTile) verbTile.hidden = !show;
      if (verbRow) verbRow.disabled = !show;
    }
    const s = o.summary();
    bIcon.innerHTML = ico(s.icon || o.icon || '');
    // a mode always wears its icon; regions and layers only when the bar is tight
    btn.dataset.icon = s.icon ? 'always' : 'tight';
    bStack.innerHTML = (s.stack || []).slice(0, 3).map(p => `<span class="tl-tf__thumb">${pic(p)}</span>`).join('');
    bTxt.textContent = s.text;
    btn.setAttribute('aria-label', s.aria);
    btn.title = `${s.aria}. Click to change.`;
    if (open) place();
  }
  sync();
  return { btn, sync, fold };
}

/* ── THE REGIONS (and a view's layers): the set most views mount ─────────── */
export function mountRegionBar(host: HTMLElement, o: RegionBarOpts): FilterSet {
  const keys = o.regions ? [...o.regions] : REGIONS.map(r => r.key);
  const short = (k: RegionKey) => (k === 'AM' ? 'Americas' : REGIONS.find(r => r.key === k)!.name);
  function regionWords(): string {
    const on = keys.filter(k => regionOn(k));
    if (on.length === keys.length) return 'All regions';
    if (!on.length) return 'No regions';
    const nm = (k: RegionKey) => (k === 'ME' ? 'Middle East' : short(k));
    return on.length <= 2 ? on.map(nm).join(', ') : `${on.length} regions`;
  }
  const drops: DropOpts[] = [{
    label: 'Regions',
    icon: REGIONS_ICON,
    chips: keys.map(k => {
      const name = short(k);
      return {
        key: k, label: name, pic: regionPic(k, o.dot ? o.dot(k) : null),
        title: `${name}${k === 'AM' ? ' (with Oceania)' : ''}: click to show or hide. Alt-click shows only ${name}.`,
        pressed: () => regionOn(k),
        toggle: (e?: MouseEvent) => (e && (e.altKey || e.metaKey) ? soloRegion(k, keys) : toggleRegion(k)),
      };
    }),
    verb: { label: 'Show all', title: 'Show every region', show: () => anyRegionOff(keys), act: () => allRegions() },
    summary: () => { const w = regionWords(); return { text: w, aria: `Regions: ${w}` }; },
  }];
  const layers = o.extra || [];
  if (layers.length) {
    drops.push({
      label: 'Layers',
      icon: LAYERS_ICON,
      chips: layers,
      summary: () => {
        const on = layers.filter(c => c.pressed());
        const words = on.map(c => c.label);
        const text = !words.length ? 'No layers' : words.length <= 2 ? words.join(', ') : `${words[0]}, ${words[1]} +${words.length - 2}`;
        return { text, stack: on.map(c => c.pic || ''), aria: `Layers: ${words.length ? words.join(', ') : 'none'}` };
      },
    });
  }
  const set = mountFilterSet(host, o, drops);
  const unsub = subscribeRegions(set.sync);
  return { ...set, destroy() { unsub(); set.destroy(); } };
}
