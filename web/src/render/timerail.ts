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
import { OVER, YREF, timeTicks } from './shared';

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

   The bar shows a WINDOW of years [a, b], linear inside it, ticked by the same
   generator the board's axis uses (shared.ts timeTicks). It is ONE piece of
   module state that every view reads, so switching views never moves a tick:
   Timeline → Map keeps the window and swaps the band for the needle.

   It moves only when it has to:
     · the band or the needle comes within EDGE of either end → slide (eased
       ~200ms) so it sits back at HOME;
     · the band gets narrower than NARROW or wider than WIDE of the bar →
       rescale so it takes FIT. Between the two it stays put, so a wheel zoom
       does not make the ruler breathe on every frame;
     · while a hand drags on the bar nothing auto-follows; a pointer in the
       edge zone (or past it) scrolls the window continuously instead.
   Clamped to the data: 3000 BCE … today plus the board's OVER margin. A window
   wider than that shows all of it. */
export const RAIL_MIN = -3000;
const EDGE = 0.08, HOME = 0.4, NARROW = 1 / 6, WIDE = 1 / 2, FIT = 0.3;
const MIN_W = 12, DEFAULT_W = 1600, EASE_MS = 200;
const ALL_W = (YREF - RAIL_MIN) / (1 - OVER);

export const Rail = {
  /** what is drawn (eases toward the target) */
  a: NaN, b: NaN,
  /** where it is going — every decision is made against this, never mid-ease */
  ta: NaN, tb: NaN,
  dragging: false,
  raf: 0,
  onChange: null as null | (() => void),
};

function clampWin(a: number, b: number): [number, number] {
  let w = Math.max(MIN_W, b - a);
  if (w >= ALL_W) return [RAIL_MIN, RAIL_MIN + ALL_W];
  if (a < RAIL_MIN) a = RAIL_MIN;
  const hi = YREF + OVER * w;
  if (a + w > hi) a = hi - w;
  if (a < RAIL_MIN) { a = RAIL_MIN; w = hi - a; }
  return [a, a + w];
}

/** year → percentage along the bar, clamped to its ends. */
export function railPos(y: number): number {
  const p = (y - Rail.a) / (Rail.b - Rail.a) * 100;
  return Number.isFinite(p) ? Math.max(0, Math.min(100, p)) : 0;
}
/** percentage along the bar → year. The inverse of railPos. */
export function railYear(pct: number): number {
  return Math.round(Rail.a + pct / 100 * (Rail.b - Rail.a));
}

function setNow(a: number, b: number) {
  cancelAnimationFrame(Rail.raf); Rail.raf = 0;
  [Rail.a, Rail.b] = clampWin(a, b);
  Rail.ta = Rail.a; Rail.tb = Rail.b;
}
function easeTo(a: number, b: number) {
  const [na, nb] = clampWin(a, b);
  const tol = (nb - na) * 1e-4;
  if (Math.abs(na - Rail.ta) < tol && Math.abs(nb - Rail.tb) < tol) return;
  Rail.ta = na; Rail.tb = nb;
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
 * bar. The first call frames it outright; later calls ease.
 */
export function railFollow(d0: number, d1: number) {
  if (!Number.isFinite(d0) || !Number.isFinite(d1)) return;
  if (d0 > d1) [d0, d1] = [d1, d0];
  const point = d1 - d0 < 1e-6;
  const bw = d1 - d0, mid = (d0 + d1) / 2;
  if (!Number.isFinite(Rail.ta)) {
    const w = point ? DEFAULT_W : bw / FIT;
    setNow(mid - HOME * w, mid + (1 - HOME) * w);
    return;
  }
  if (Rail.dragging) return;
  const W = Rail.tb - Rail.ta;
  if (!point && (bw / W < NARROW || bw / W > WIDE)) {
    const w = Math.max(MIN_W, bw / FIT);
    easeTo(mid - HOME * w, mid + (1 - HOME) * w);
    return;
  }
  const l = (d0 - Rail.ta) / W, r = (d1 - Rail.ta) / W;
  if (l < EDGE || r > 1 - EDGE) easeTo(mid - HOME * W, mid + (1 - HOME) * W);
}

/** The window as it stands, for reports and for tests. */
export const railWindow = () => ({ a: Math.round(Rail.a), b: Math.round(Rail.b) });

/* ── the engraving ── ticks and labels from the shared generator, in % of the
   bar so a resize between paints cannot misplace them. */
let lastMarks = '';
export function railPaint(scale: HTMLElement) {
  const host = scale.querySelector<HTMLElement>('.tl-scale__marks');
  const W = scale.clientWidth;
  if (!host || !W || !Number.isFinite(Rail.a)) return;
  const a = Rail.a, b = Rail.b, span = b - a;
  const pct = (y: number) => ((y - a) / span * 100).toFixed(3);
  const ticks = timeTicks(a, b, W);
  let html = '';
  if (ticks.length >= 2) {
    const s = ticks[1].y - ticks[0].y;
    const ms = s >= 5 && s % 5 === 0 ? s / 5 : s % 2 === 0 ? s / 2 : 0;
    if (ms > 0 && span / ms <= 400) {
      for (let y = Math.ceil(a / ms) * ms; y <= b; y += ms) html += `<i class="tl-scale__tick" data-minor style="left:${pct(y)}%"></i>`;
    }
  }
  for (const t of ticks) {
    html += `<i class="tl-scale__tick" style="left:${pct(t.y)}%"></i><span class="tl-scale__label" style="left:${pct(t.y)}%">${t.label}</span>`;
  }
  if (html !== lastMarks) { host.innerHTML = html; lastMarks = html; }
}

/* ── dragging past an edge scrolls the bar ── */
const Drag = { x: 0, scale: null as HTMLElement | null, scrub: null as null | ((y: number) => void), raf: 0, t: 0 };
export function railDragBegin(scale: HTMLElement, clientX: number, scrub: (y: number) => void) {
  Rail.dragging = true; Drag.scale = scale; Drag.x = clientX; Drag.scrub = scrub; Drag.t = performance.now();
  cancelAnimationFrame(Drag.raf);
  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - Drag.t) / 1000); Drag.t = now;
    const r = Drag.scale?.getBoundingClientRect();
    if (r && r.width) {
      const p = (Drag.x - r.left) / r.width;
      const k = p < EDGE ? -Math.min(3, (EDGE - p) / EDGE) : p > 1 - EDGE ? Math.min(3, (p - (1 - EDGE)) / EDGE) : 0;
      if (k) {
        const W = Rail.b - Rail.a, sh = k * W * 0.6 * dt;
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
