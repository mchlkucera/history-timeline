// ================= THE REGION BAR — one chip row under the menu =================
// One renderer for the region filter (regions.ts), mounted by any view into its canvas
// box. A view may pass its own chips (`extra`) to sit in the same row after a divider,
// so the Map's layers and the regions read as one bar in one chip style.
import '../styles/regionbar.css';
import {
  REGIONS, allRegions, anyRegionOff, regionOn, soloRegion, subscribeRegions, toggleRegion, type RegionKey,
} from './regions';

/** A chip a view adds after the regions. `pressed` is read on every sync. */
export interface BarChip {
  key: string; label: string; title?: string;
  /** CSS colour of the dot; none, no dot */
  dot?: string | null;
  pressed: () => boolean;
  toggle: () => void;
}

export interface RegionBarOpts {
  /** the regions this view draws (default: all of them) */
  regions?: readonly RegionKey[];
  /** a dot colour per region; none, no dots */
  dot?: (k: RegionKey) => string | null;
  /** the view's own chips, after a divider */
  extra?: BarChip[];
  label?: string;
}

export interface RegionBar {
  el: HTMLElement;
  /** repaint the pressed states (call after an `extra` chip's state changed elsewhere) */
  sync(): void;
  destroy(): void;
}

export function mountRegionBar(host: HTMLElement, o: RegionBarOpts = {}): RegionBar {
  const keys = o.regions ? [...o.regions] : REGIONS.map(r => r.key);
  const bar = document.createElement('div');
  bar.className = 'tl-regionbar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', o.label || 'Regions');
  // a press on the bar is not a press on the canvas under it
  bar.addEventListener('pointerdown', e => e.stopPropagation());
  bar.addEventListener('wheel', e => e.stopPropagation(), { passive: true });

  const chip = (label: string, dot: string | null | undefined, title: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tl-regionbar__chip';
    b.title = title;
    if (dot) {
      const d = document.createElement('span');
      d.className = 'tl-regionbar__dot'; d.setAttribute('aria-hidden', 'true');
      d.style.background = dot;
      b.append(d);
    }
    b.append(label);
    return b;
  };

  const all = chip('All', null, 'Show every region');
  all.classList.add('tl-regionbar__all');
  all.addEventListener('click', () => allRegions());

  const regionChips = new Map<RegionKey, HTMLButtonElement>();
  for (const k of keys) {
    const r = REGIONS.find(x => x.key === k)!;
    const b = chip(r.name, o.dot ? o.dot(k) : null,
      `${r.name}: click to show or hide. Alt-click shows only ${r.name}.`);
    b.dataset.region = k;
    b.addEventListener('click', e => (e.altKey || e.metaKey ? soloRegion(k, keys) : toggleRegion(k)));
    bar.append(b);
    regionChips.set(k, b);
  }
  // after the regions, not before: appearing there it shifts no chip under the pointer
  bar.append(all);

  const extra = new Map<BarChip, HTMLButtonElement>();
  if (o.extra && o.extra.length) {
    const div = document.createElement('span');
    div.className = 'tl-regionbar__div'; div.setAttribute('aria-hidden', 'true');
    bar.append(div);
    for (const c of o.extra) {
      const b = chip(c.label, c.dot, c.title || c.label);
      b.dataset.chip = c.key;
      b.addEventListener('click', () => { c.toggle(); sync(); });
      bar.append(b);
      extra.set(c, b);
    }
  }

  function sync() {
    for (const [k, b] of regionChips) b.setAttribute('aria-pressed', String(regionOn(k)));
    for (const [c, b] of extra) b.setAttribute('aria-pressed', String(c.pressed()));
    all.hidden = !anyRegionOff(keys);
  }
  sync();
  const unsub = subscribeRegions(sync);
  host.append(bar);
  return { el: bar, sync, destroy() { unsub(); bar.remove(); } };
}
