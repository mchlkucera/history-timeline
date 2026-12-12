/* =============================================================================
   timerail.ts — THE BOTTOM BAR, ONE OF IT.

   "the whole bottom bar — the timeline should be exactly the same (except for
   on map it does not show a range but an exact point) — but all the spacings,
   the zoom, it should be persistent … get rid of most elements on map view of
   timeline." (founder, Dec 2026)

   So every view with a time rail draws the same footer: the same height, the
   same readout cell at the same x in the same type, the same scale with the
   same ticks. What differs is one thing — a view whose meaning is a single
   year (Borders, Habitation, Horizon) shows the needle and its year; a view
   whose meaning is a window (Timeline, Vertical, Flow, …) shows the band.

   The Reading cell that used to sit at the right end of the bar (the map's
   "Nearest snapshot to 1064 — The world in 1000 …") is not drawn any more: it
   made the scale a different width on the views that had one. The captions
   stay in the DOM — every renderer writes into its own id — and their text is
   mirrored into the readout's title, so hovering the year says what it used
   to say in the corner.
   ============================================================================= */
import '../styles/timerail.css';
import { A0, OVER, YMIN, YREF, axisTick, fmtY, timeTicks, tv, ty } from './shared';

/** Which caption belongs to which view. Ids the renderers write into. */
const READING_ID: Record<string, string> = {
  map: 'capsule', pop: 'popCap', horizon: 'hzCap', flow: 'flowCap',
  braid: 'braidNote', ideology: 'ideologyNote', conn: 'connCap', cube: 'cubeCap',
};

/**
 * Mirror the active view's Reading caption into the readout's tooltip. Watches
 * the captions (renderers rewrite them on every step) and re-reads on demand.
 * Returns the refresh function and a disposer.
 */
export function bindReadingTooltip(view: () => string): { refresh: () => void; dispose: () => void } {
  const refresh = () => {
    const cell = document.querySelector<HTMLElement>('#timerail .tl-timerail__year');
    if (!cell) return;
    const id = READING_ID[view()];
    const cap = id ? document.getElementById(id) : null;
    const text = (cap?.textContent ?? '').replace(/\s+/g, ' ').trim();
    // on the active railcell, not on the cell itself: the span views give the
    // cell React's own title ("Reset view  R"), and the two must not fight
    cell.querySelectorAll<HTMLElement>(':scope > [data-railcell]').forEach(rc => {
      const want = rc.dataset.on === 'true' && text ? text : '';
      if (want) { if (rc.title !== want) rc.title = want; }
      else if (rc.hasAttribute('title')) rc.removeAttribute('title');
    });
  };
  const host = document.querySelector('#timerail .tl-timerail__read');
  let raf = 0;
  const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(refresh); };
  const mo = host ? new MutationObserver(later) : null;
  if (host && mo) mo.observe(host, { subtree: true, childList: true, characterData: true });
  refresh();
  return { refresh, dispose: () => { mo?.disconnect(); cancelAnimationFrame(raf); } };
}

/* ═══ A WINDOW, NOT ALL OF HISTORY ═══════════════════════════════════════════
   "better solution is like on oldmapsonline.org/en/history to show only a fixed
   portion of the timeline on bottom and when we go to edges we move it."

   The bar shows a WINDOW of time, ticked by the same generator the board's
   axis uses (shared.ts axisTicks). It is ONE piece of module state that every
   view reads, so switching views never moves a tick: Timeline → Map keeps the
   window and swaps the band for the needle.

   THE WINDOW LIVES ON THE BOARD'S OWN SCALE (shared.ts tv/ty). Inside the last
   10,000 years v is years, so a history window is linear in years exactly as
   before; beyond the seam it is log-of-years-ago, so the Map's needle at 250 Ma
   sits on a window of ~190–310 Ma with real ticks, not on an empty sliver of a
   few thousand years. Every width below (MIN_W, DEFAULT_W) is in v.

   It moves only when it has to:
     · the band or the needle comes within EDGE of either end → slide (eased
       ~200ms) so it sits back at HOME;
     · the band gets narrower than NARROW or wider than WIDE of the bar →
       rescale so it takes FIT. Between the two it stays put, so a wheel zoom
       does not make the ruler breathe on every frame;
     · while a hand drags on the bar nothing auto-follows; a pointer in the
       edge zone (or past it) scrolls the window continuously instead, faster
       the deeper it goes, and the year under it keeps changing.

   CLAMPED TO THE DATA, with room at both ends. Today sits OVER of the width in
   from the right (the board's own rule) and the deepest year any view has —
   the Timeline's Big Bang (YMIN), past the Map's billion years — sits OVER in
   from the left, so a needle at either end is inside the bar. ONE floor for
   every view, not one per view: a band that ends at today always sits in the
   right edge zone, so a per-view floor would re-clamp the window on a view
   switch and move every tick. A window wider than that shows all of it. */
const EDGE = 0.08, HOME = 0.4, NARROW = 1 / 6, WIDE = 1 / 2, FIT = 0.3;
const MIN_W = 12, MIN_POINT_W = 400, DEFAULT_W = 1600, EASE_MS = 200;
const KEY = 'tl-rail-window';

export const Rail = {
  /** what is drawn, in v (shared.ts tv) — it eases toward the target */
  a: NaN, b: NaN,
  /** where it is going — every decision is made against this, never mid-ease */
  ta: NaN, tb: NaN,
  /** the deepest v the window may show */
  lo: tv(YMIN),
  dragging: false,
  raf: 0,
  onChange: null as null | (() => void),
};

function clampWin(a: number, b: number): [number, number] {
  const lo = Rail.lo;
  let w = Math.max(MIN_W, b - a);
  const all = -lo / (1 - 2 * OVER);            // lo … today, each OVER in from its end
  if (w >= all) return [lo - OVER * all, lo + (1 - OVER) * all];
  if (a < lo - OVER * w) a = lo - OVER * w;
  const hi = OVER * w;                         // today is v = 0
  if (a + w > hi) a = hi - w;
  if (a < lo - OVER * w) { a = lo - OVER * w; w = hi - a; }
  return [a, a + w];
}

/** year → percentage along the bar, clamped to its ends. */
export function railPos(y: number): number {
  const p = (tv(y) - Rail.a) / (Rail.b - Rail.a) * 100;
  return Number.isFinite(p) ? Math.max(0, Math.min(100, p)) : 0;
}
/** percentage along the bar → year. The inverse of railPos. */
export function railYear(pct: number): number {
  return Math.round(ty(Rail.a + pct / 100 * (Rail.b - Rail.a)));
}

/* A RELOAD KEEPS THE WINDOW. The window is history-dependent — where it slid
   to, what it was framed for three views ago — so it cannot be rebuilt from
   ?y&s. It is kept per tab, the way a reload keeps the board's own framing,
   and validated on the way back in (railFollow still moves it if the restored
   band or needle would not sit on it). */
let savedKey = '';
function save() {
  if (typeof sessionStorage === 'undefined' || !Number.isFinite(Rail.ta)) return;
  const k = `${Rail.ta.toFixed(3)},${Rail.tb.toFixed(3)}`;
  if (k === savedKey) return;
  savedKey = k;
  try { sessionStorage.setItem(KEY, k); } catch { /* private mode: no memory */ }
}
function restore(): [number, number] | null {
  try {
    const [a, b] = (sessionStorage.getItem(KEY) ?? '').split(',').map(Number);
    return Number.isFinite(a) && Number.isFinite(b) && b > a ? [a, b] : null;
  } catch { return null; }
}

function setNow(a: number, b: number) {
  cancelAnimationFrame(Rail.raf); Rail.raf = 0;
  [Rail.a, Rail.b] = clampWin(a, b);
  Rail.ta = Rail.a; Rail.tb = Rail.b;
  save();
}
function easeTo(a: number, b: number) {
  const [na, nb] = clampWin(a, b);
  const tol = (nb - na) * 1e-4;
  if (Math.abs(na - Rail.ta) < tol && Math.abs(nb - Rail.tb) < tol) return;
  Rail.ta = na; Rail.tb = nb;
  save();
  const fa = Rail.a, fb = Rail.b, t0 = performance.now();
  cancelAnimationFrame(Rail.raf);
  const step = (now: number) => {
    const t = Math.min(1, (now - t0) / EASE_MS), e = 1 - Math.pow(1 - t, 3);
    Rail.a = fa + (Rail.ta - fa) * e; Rail.b = fb + (Rail.tb - fb) * e;
    Rail.raf = t < 1 ? requestAnimationFrame(step) : 0;
    Rail.onChange?.();
  };
  Rail.raf = requestAnimationFrame(step);
}

/**
 * Keep the band [d0, d1] — or the needle, when d0 === d1 — comfortably on the
 * bar. The first call frames it outright (or puts back the window a reload
 * interrupted); later calls ease.
 */
export function railFollow(d0: number, d1: number) {
  if (!Number.isFinite(d0) || !Number.isFinite(d1)) return;
  if (d0 > d1) [d0, d1] = [d1, d0];
  const v0 = tv(d0), v1 = tv(d1);
  const point = v1 - v0 < 1e-6;
  const bw = v1 - v0, mid = (v0 + v1) / 2;
  let move = easeTo;
  if (!Number.isFinite(Rail.ta)) {
    const back = restore();
    if (!back) {
      const w = point ? DEFAULT_W : bw / FIT;
      setNow(mid - HOME * w, mid + (1 - HOME) * w);
      return;
    }
    setNow(back[0], back[1]);
    move = setNow;                 // a correction on the first frame is not a slide
  }
  if (Rail.dragging) return;
  const W = Rail.tb - Rail.ta;
  if (!point && (bw / W < NARROW || bw / W > WIDE)) {
    const w = Math.max(MIN_W, bw / FIT);
    move(mid - HOME * w, mid + (1 - HOME) * w);
    return;
  }
  // A NEEDLE HAS NO WIDTH OF ITS OWN, so it keeps the one it inherits — unless
  // that is a few years a tight Timeline zoom left behind: the Map's steps are
  // centuries apart and an edge drag there would crawl. Then it takes DEFAULT_W.
  if (point && W < MIN_POINT_W) {
    move(mid - HOME * DEFAULT_W, mid + (1 - HOME) * DEFAULT_W);
    return;
  }
  const l = (v0 - Rail.ta) / W, r = (v1 - Rail.ta) / W;
  if (l < EDGE || r > 1 - EDGE) move(mid - HOME * W, mid + (1 - HOME) * W);
}

/** The window as it stands, in years, for reports and for tests. */
export const railWindow = () => ({ a: Math.round(ty(Rail.a)), b: Math.round(ty(Rail.b)) });

/* ── the engraving ── ticks and labels from the shared generator, in % of the
   bar so a resize between paints cannot misplace them. A label the bar's edge
   would cut ("BCE" for 3000 BCE) is not drawn: its tick stays. */
let lastMarks = '';
const SEAM = YREF - A0;
export function railPaint(scale: HTMLElement) {
  const host = scale.querySelector<HTMLElement>('.tl-scale__marks');
  const W = scale.clientWidth;
  if (!host || !W || !Number.isFinite(Rail.a)) return;
  const a = Rail.a, span = Rail.b - a, y0 = ty(a), y1 = ty(Rail.b);
  const pct = (y: number) => ((tv(y) - a) / span * 100).toFixed(3);
  const raw = timeTicks(y0, y1, W);
  let html = '';
  /* minor ticks, per stretch: history in years, deep time in years-ago, each
     from the step between the first two majors there. Deep time gets them only
     where the window is under a decade of years-ago, i.e. evenly ticked. */
  const minor = (ticks: { y: number }[], from: number, to: number, at: (k: number) => number) => {
    if (ticks.length < 2) return;
    const s = Math.abs(ticks[1].y - ticks[0].y);
    const ms = s >= 5 && s % 5 === 0 ? s / 5 : s % 2 === 0 ? s / 2 : 0;
    if (!(ms > 0) || (to - from) / ms > 400) return;
    // counted, never `k += ms` until k > to: deep in time a small ms stops
    // moving k in floating point, and that loop never ends
    const k0 = Math.ceil(from / ms);
    for (let i = 0; i <= 401; i++) {
      const k = (k0 + i) * ms;
      if (k > to) break;
      html += `<i class="tl-scale__tick" data-minor style="left:${pct(at(k))}%"></i>`;
    }
  };
  const lin = raw.filter(t => t.label === fmtY(t.y));
  minor(lin, Math.max(y0, SEAM), y1, y => y);
  const aNear = YREF - Math.min(y1, SEAM), aFar = YREF - y0;
  if (y0 < SEAM && aFar < 10 * aNear) minor(raw.filter(t => t.label !== fmtY(t.y)), aNear, aFar, ago => YREF - ago);
  for (const t of raw.map(axisTick)) {
    html += `<i class="tl-scale__tick" style="left:${pct(t.y)}%"></i><span class="tl-scale__label" style="left:${pct(t.y)}%">${t.label}</span>`;
  }
  const key = html + W;
  if (key === lastMarks) return;
  host.innerHTML = html; lastMarks = key;
  host.querySelectorAll<HTMLElement>('.tl-scale__label').forEach(l => {
    const x = parseFloat(l.style.left) / 100 * W, h = l.offsetWidth / 2;
    if (x - h < 0 || x + h > W) l.style.visibility = 'hidden';
  });
}

/* ── dragging into an edge scrolls the bar ──
   While the pointer is held inside the EDGE zone or past it, the window keeps
   sliding — up to 3 × 0.6 widths a second, the deeper into the zone the faster
   — and the year under the pointer is scrubbed with it. Releasing stops. */
const Drag = { x: 0, scale: null as HTMLElement | null, scrub: null as null | ((y: number) => void), raf: 0, t: 0, held: 0 };
export function railDragBegin(scale: HTMLElement, clientX: number, scrub: (y: number) => void) {
  Rail.dragging = true; Drag.scale = scale; Drag.x = clientX; Drag.scrub = scrub; Drag.t = performance.now(); Drag.held = 0;
  // a slide still easing when the hand lands is finished where it was going,
  // so the year under the finger does not move by itself mid-drag
  if (Rail.raf) setNow(Rail.ta, Rail.tb);
  cancelAnimationFrame(Drag.raf);
  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - Drag.t) / 1000); Drag.t = now;
    const r = Drag.scale?.getBoundingClientRect();
    if (r && r.width) {
      const p = (Drag.x - r.left) / r.width;
      const k = p < EDGE ? -Math.min(3, (EDGE - p) / EDGE) : p > 1 - EDGE ? Math.min(3, (p - (1 - EDGE)) / EDGE) : 0;
      // held at the edge it speeds up, up to 6× after five seconds: the 70,000 v
      // from 3000 BCE to 10 Ma is a few seconds' hold, not half a minute
      Drag.held = k ? Drag.held + dt : 0;
      if (k) {
        const W = Rail.b - Rail.a, sh = k * W * 0.6 * dt * Math.min(6, 1 + Drag.held);
        const before = Rail.a;
        setNow(Rail.a + sh, Rail.b + sh);
        if (Rail.a !== before) {
          Drag.scrub?.(railYear(Math.max(0, Math.min(1, p)) * 100));
          Rail.onChange?.();
        }
      }
    }
    Drag.raf = requestAnimationFrame(loop);
  };
  Drag.raf = requestAnimationFrame(loop);
}
export function railDragMove(clientX: number) { Drag.x = clientX; }
export function railDragEnd() {
  cancelAnimationFrame(Drag.raf); Drag.raf = 0;
  Rail.dragging = false; Drag.scale = null; Drag.scrub = null;
  Rail.onChange?.();
}
