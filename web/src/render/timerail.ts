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
import { A0, OVER, YMIN, YREF, axisTick, fmtBig, fmtY, fontUI, textW, timeTicks, tv, ty } from './shared';
import { COSMIC, EONS, ERAS, ERA_RGB, MARKS, PERIODS } from './globe/eras';
import { onRailEventsChange, railEvents } from './railevents';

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
  /** what is drawn, in v (shared.ts tv): the eased window (ea, eb) widened by
   *  the speed zoom k around the pivot — see THE SPEED ZOOM below */
  a: NaN, b: NaN,
  /** the window itself, easing toward the target; a, b are this at k = 1 */
  ea: NaN, eb: NaN,
  /** the speed zoom: 1 at rest, up to KMAX while the year moves fast */
  k: 1,
  /** what the zoom widens around: the needle, or the band's middle, in v */
  pivot: NaN,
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

/** Rail.a/b from the window and the speed zoom. Widened around the pivot, so
 *  the needle keeps its x while the ruler around it zooms out; then clamped
 *  like any window, so today never leaves its place at the right. */
function apply() {
  const k = Rail.k, ea = Rail.ea, eb = Rail.eb;
  if (k <= 1.0005 || !Number.isFinite(Rail.pivot)) { Rail.a = ea; Rail.b = eb; return; }
  const p = Math.max(ea, Math.min(eb, Rail.pivot));
  [Rail.a, Rail.b] = clampWin(p + (ea - p) * k, p + (eb - p) * k);
}
function setNow(a: number, b: number) {
  cancelAnimationFrame(Rail.raf); Rail.raf = 0;
  [Rail.ea, Rail.eb] = clampWin(a, b);
  Rail.ta = Rail.ea; Rail.tb = Rail.eb;
  apply();
  save();
}
function easeTo(a: number, b: number) {
  const [na, nb] = clampWin(a, b);
  const tol = (nb - na) * 1e-4;
  if (Math.abs(na - Rail.ta) < tol && Math.abs(nb - Rail.tb) < tol) return;
  Rail.ta = na; Rail.tb = nb;
  save();
  const fa = Rail.ea, fb = Rail.eb, t0 = performance.now();
  cancelAnimationFrame(Rail.raf);
  const step = (now: number) => {
    const t = Math.min(1, (now - t0) / EASE_MS), e = 1 - Math.pow(1 - t, 3);
    Rail.ea = fa + (Rail.ta - fa) * e; Rail.eb = fb + (Rail.tb - fb) * e;
    apply();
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
      const home = point ? homeFor(v0) : null;
      if (home) { setNow(home[0], home[1]); return; }
      const w = point ? DEFAULT_W : bw / FIT;
      setNow(mid - HOME * w, mid + (1 - HOME) * w);
      return;
    }
    setNow(back[0], back[1]);
    move = setNow;                 // a correction on the first frame is not a slide
  }
  sample(mid, point, bw);
  if (Rail.dragging) return;
  // the hand moved the bar (bindRailWheel): it stays where the hand put it
  // until the year itself moves
  const key = `${d0},${d1}`;
  if (handMoved && key === followKey) return;
  handMoved = false; followKey = key;
  const W = Rail.tb - Rail.ta;
  if (!point && (bw / W < NARROW || bw / W > WIDE)) {
    const w = Math.max(MIN_W, bw / FIT);
    move(mid - HOME * w, mid + (1 - HOME) * w);
    return;
  }
  // A NEEDLE HAS NO WIDTH OF ITS OWN, so it keeps the one it inherits — unless
  // that is a few years a tight Timeline zoom left behind: the Map's steps are
  // centuries apart and an edge drag there would crawl. Then it takes DEFAULT_W.
  if (point && W < MIN_POINT_W && !handW) {
    move(mid - HOME * DEFAULT_W, mid + (1 - HOME) * DEFAULT_W);
    return;
  }
  const l = (v0 - Rail.ta) / W, r = (v1 - Rail.ta) / W;
  if (l < EDGE || r > 1 - EDGE) move(mid - HOME * W, mid + (1 - HOME) * W);
}

/* A FRESH SESSION OPENS ON THE HOME WINDOW. "by default the zoom should be
   500 bce up until now where most events is no matter the view" (owner,
   12. 12. 2026). The span views get it from their own d0/d1 (Lab.tsx TL_HOME);
   a one-year view has no width of its own, so its first window is the same
   years: 500 BCE at the left edge, today OVER in from the right like every
   window. Only if the needle stands in that window — a ?y= deep in time
   frames around the needle instead. */
const HOME_Y: [number, number] = [-500, YREF];    // the same years as Lab.tsx TL_HOME
function homeFor(v: number): [number, number] | null {
  const a = tv(HOME_Y[0]), w = (tv(HOME_Y[1]) - a) / (1 - OVER);
  const f = (v - a) / w;
  return f >= EDGE && f <= 1 - EDGE ? [a, a + w] : null;
}

/* ═══ THE SPEED ZOOM ══════════════════════════════════════════════════════════
   "when i move more quickly the timeline should zoom out a bit" (owner, 12. 12.
   2026) — the speed-dependent zoom a map does: while the year runs fast across
   the ruler (a fast drag of the needle or the band, a held ‹ ›, the Map's
   Play), the ruler widens around the needle in proportion to the speed, so
   there is more ahead to aim at; when the movement slows it waits HOLD_MS and
   eases back to the window it had.

   Speed is measured ON SCREEN — widths of the drawn ruler a second, summed
   over the last WIN_MS — so a drag cannot feed itself: a hand moving at a
   steady pace asks for the same zoom however wide the ruler already is. It is
   a display transform only (apply above): the window, its target, its saved
   copy and the step ‹ › takes (Lab.tsx ctlStep reads ta/tb) never see it.

   Not speed: a jump (a click, a typed year, a view switch) — any one move of
   more than half the ruler, or a lone move with no second inside WIN_MS;
   on a span view anything but a live move of the hand (railMoved); a change of the band's own width (a pinch
   or wheel zoom on the board, which is the hand's, not ours); the window
   itself sliding under a held pointer at the edge. Reduced motion: none. */
/* The curve: nothing under S0 (a slow, reading scrub stays put), then the
   square root of the excess, so the first bit of speed already shows — a held
   ‹ › at full rate (~0.27 widths/s) is ~1.6×, the Map's Play in deep time
   (~0.15) ~1.35×, a flick across the bar in half a second ~3.2× — and KMAX
   only for a throw. */
const KMAX = 4, S0 = 0.1, GAIN = 1.6, WIN_MS = 300, HOLD_MS = 400, RISE_S = 0.12, FALL_S = 0.28;
const Zoom = { v: NaN, point: false, bw: NaN, samples: [] as { t: number; d: number }[], raf: 0, t: 0, fastT: 0, hand: -1e9 };
/** Lab.tsx scrubTo calls this on every live move (a drag, a held ‹ ›, span
 *  Play): on a span view only those count, so a click's eased glide or the
 *  board's own pan and pinch never widen the ruler. */
export function railMoved() { Zoom.hand = performance.now(); }
let rmq: MediaQueryList | null | undefined;
const reduced = () => {
  if (rmq === undefined) rmq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  return !!rmq?.matches;
};
function sample(mid: number, point: boolean, bw: number) {
  Rail.pivot = mid;
  const prev = Zoom.v;
  const swapped = point !== Zoom.point;
  const pinched = !point && Number.isFinite(Zoom.bw) && Math.abs(bw - Zoom.bw) > 0.002 * Math.max(bw, Zoom.bw, 1);
  Zoom.v = mid; Zoom.point = point; Zoom.bw = bw;
  if (swapped || pinched) { Zoom.samples.length = 0; return; }
  if (!Number.isFinite(prev) || mid === prev || Drag.edge || reduced()) return;
  if (!point && performance.now() - Zoom.hand > 120) return;
  const d = Math.abs(mid - prev) / (Rail.b - Rail.a);
  if (!(d <= 0.5)) { Zoom.samples.length = 0; return; }
  Zoom.samples.push({ t: performance.now(), d });
  if (!Zoom.raf) { Zoom.t = 0; Zoom.raf = requestAnimationFrame(zoomTick); }
}
function zoomTick(now: number) {
  const dt = Zoom.t ? Math.min(0.05, (now - Zoom.t) / 1000) : 1 / 60;
  Zoom.t = now;
  const S = Zoom.samples;
  while (S.length && now - S[0].t > WIN_MS) S.shift();
  // one move alone is a click or a single step, not speed: it takes two
  let sum = 0; for (const s of S) sum += s.d;
  const speed = S.length < 2 ? 0 : sum / (WIN_MS / 1000);   // drawn widths a second
  const want = reduced() || Rail.dragging && Drag.edge ? 1 : Math.min(KMAX, 1 + GAIN * Math.sqrt(Math.max(0, speed - S0)));
  const k0 = Rail.k;
  if (want >= Rail.k - 0.1) {                      // still fast: follow it out
    if (want > 1) Zoom.fastT = now;
    Rail.k += (want - Rail.k) * Math.min(1, dt / RISE_S);
  } else if (now - Zoom.fastT > HOLD_MS) {          // slowed: wait, then ease back
    Rail.k += (want - Rail.k) * Math.min(1, dt / FALL_S);
  }
  if (Rail.k < 1.002 && want === 1) Rail.k = 1;
  if (Rail.k !== k0) { apply(); Rail.onChange?.(); }
  Zoom.raf = Rail.k > 1 || S.length ? requestAnimationFrame(zoomTick) : 0;
}

/** The window as it stands, in years, for reports and for tests. */
export const railWindow = () => ({ a: Math.round(ty(Rail.a)), b: Math.round(ty(Rail.b)), k: +Rail.k.toFixed(3) });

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
  html += deepLayer(a, span, W);
  html += railEvents(a, span, W);          // the Map's essential events for the layers on (railevents.ts)
  const key = html + W;
  if (key === lastMarks) return;
  host.innerHTML = html; lastMarks = key;
  host.querySelectorAll<HTMLElement>('.tl-scale__label').forEach(l => {
    const x = parseFloat(l.style.left) / 100 * W, h = l.offsetWidth / 2;
    if (x - h < 0 || x + h > W) l.style.visibility = 'hidden';
  });
}

onRailEventsChange(() => { const s = document.getElementById('railScale'); if (s) railPaint(s); });

/* ═══ DEEP TIME ON THE RULER ══════════════════════════════════════════════════
   "the timeline here should instead show on the map down below" and "also we
   could mark some events and most basic deep time phases when we zoom out"
   (owner, 12. 12. 2026). The deep-time card's own little eon ribbon moved here:
   when the window reaches past the last 10,000 years (the scale's seam, where
   it turns log), the strip under the rule wears the eons and eras in the
   card's six tones (eras.ts ERAS / ERA_RGB — the one copy), and the row above
   the tick labels names the handful of moments in eras.ts MARKS.

   NAMES ONLY WHERE THEY FIT, COARSEST FIRST. A rung is named — the four eons,
   then the eras, then the periods — and an eon gives way to its eras only when
   every one of them that is more than a sliver on screen fits its name; the
   same for an era and its periods. So zoomed right out the strip says
   Hadean · Archean · Proterozoic · Phanerozoic (or as many as fit), and the
   Cretaceous only says so when it has the room.

   THE MARKS DO NOT COLLIDE: placed by rank, a name that would touch one
   already placed (or the bar's end, after trying the other side of its tick)
   keeps its tick and drops the name. A click on one goes to its year (Lab.tsx,
   the scale's pointerdown).

   Before the Earth formed the strip wears the cosmic phases (eras.ts COSMIC)
   the same way, back to the Big Bang, where the Map turns 3D (cosmos.ts). */
type Seg = { name: string; from: number; to: number };
const LEVELS: Seg[][] = [EONS, ERAS, PERIODS];
const BAND_FONT = () => fontUI(10, 500);
const MARK_FONT = () => fontUI(10, 500);
let _mctx: CanvasRenderingContext2D | null = null;
function measure(text: string, font: string): number {
  if (!_mctx) _mctx = document.createElement('canvas').getContext('2d');
  if (!_mctx) return text.length * 6;
  _mctx.font = font;
  return textW(_mctx, text, font);
}
/** The next rung below `s`: the segments inside it, skipping a rung that only
 *  repeats it (the Archean is an eon and a row of ERAS; its eras are PERIODS). */
function kidsOf(s: Seg, L: number): { c: Seg[]; n: number } | null {
  for (let n = L + 1; n < LEVELS.length; n++) {
    const c = LEVELS[n].filter(x => x.from <= s.from && x.to >= s.to && !(x.from === s.from && x.to === s.to));
    if (c.length) return { c, n };
  }
  return null;
}
const SLIVER = 24, PAD = 14;
function deepLayer(a: number, span: number, W: number): string {
  const seam = tv(YREF - A0), first = tv(YREF - COSMIC[0].from * 1e6);
  if (!(a < seam) || a + span < first) return '';
  const x = (ma: number) => (tv(YREF - ma * 1e6) - a) / span * W;   // px from the left
  const vis = (s: Seg): [number, number] => [Math.max(0, x(s.from)), Math.min(W, x(s.to))];
  const fits = (s: Seg) => { const [l, r] = vis(s); return r - l >= measure(s.name, BAND_FONT()) + PAD; };
  const p = (px: number) => (px / W * 100).toFixed(3);
  let html = '';
  // the tones, at the era rung always — the same six blocks the card had
  for (const e of ERAS) {
    const [l, r] = vis(e);
    if (r - l <= 0) continue;
    const [cr, cg, cb] = ERA_RGB[e.tone];
    html += `<i class="tl-scale__eon" style="left:${p(l)}%;width:${p(r - l)}%;--tl-eon:${cr},${cg},${cb}"></i>`;
  }
  // before the Earth: the cosmic phases, a tone and a name where it fits
  for (const c of COSMIC) {
    const [l, r] = vis(c);
    if (r - l <= 0) continue;
    html += `<i class="tl-scale__eon" style="left:${p(l)}%;width:${p(r - l)}%;--tl-eon:${c.rgb.join(',')}"></i>`;
    const edge = x(c.from) > 0.5 ? ' data-edge' : '';
    html += `<span class="tl-scale__eonname"${edge} style="left:${p(l)}%;width:${p(r - l)}%">${fits(c) ? c.name : ''}</span>`;
  }
  // the names, coarsest rung that fits
  const name = (s: Seg, L: number) => {
    const [l, r] = vis(s);
    if (r - l <= 0) return;
    const k = kidsOf(s, L);
    if (k) {
      const shown = k.c.filter(c => { const [cl, cr] = vis(c); return cr - cl > SLIVER; });
      if (shown.length && shown.every(fits)) { for (const c of k.c) name(c, k.n); return; }
    }
    // a boundary inside the bar gets a hairline, so neighbouring periods of one tone part
    const edge = x(s.from) > 0.5 ? ' data-edge' : '';
    const label = fits(s) ? s.name : '';
    html += `<span class="tl-scale__eonname"${edge} style="left:${p(l)}%;width:${p(r - l)}%">${label}</span>`;
  };
  for (const e of EONS) name(e, 0);
  // the marked moments: ticks always, names by rank where they fit
  const taken: [number, number][] = [];
  const free = (l: number, r: number) => l >= 0 && r <= W && taken.every(([tl, tr]) => r + 6 <= tl || l >= tr + 6);
  for (const m of [...MARKS].sort((p1, p2) => p1.rank - p2.rank)) {
    const mx = x(m.ma);
    if (mx < 0 || mx > W) continue;
    const w = measure(m.name, MARK_FONT()) + 5;
    let side = '';
    if (free(mx, mx + w)) { side = 'r'; taken.push([mx, mx + w]); }
    else if (free(mx - w, mx)) { side = 'l'; taken.push([mx - w, mx]); }
    const y = YREF - m.ma * 1e6;
    html += `<button type="button" tabindex="-1" class="tl-scale__ev" data-y="${y}" data-side="${side}" style="left:${p(mx)}%" title="${m.name} · ${fmtBig(y)}">${side ? m.name : ''}</button>`;
  }
  return html;
}

/* ── dragging into an edge scrolls the bar ──
   While the pointer is held inside the EDGE zone or past it, the window keeps
   sliding — up to 3 × 0.6 widths a second, the deeper into the zone the faster
   — and the year under the pointer is scrubbed with it. Releasing stops. */
const Drag = { x: 0, scale: null as HTMLElement | null, scrub: null as null | ((y: number) => void), raf: 0, t: 0, held: 0, edge: false };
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
      Drag.edge = !!k;                    // the window slides under the hand: not speed
      if (k) {
        const W = Rail.b - Rail.a, sh = k * W * 0.6 * dt * Math.min(6, 1 + Drag.held);
        const before = Rail.a;
        setNow(Rail.ea + sh, Rail.eb + sh);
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
  Rail.dragging = false; Drag.scale = null; Drag.scrub = null; Drag.edge = false;
  Rail.onChange?.();
}

/* ═══ THE HAND ZOOMS THE BAR ══════════════════════════════════════════════════
   "just like i can zoom the timeline out on the timeline - when i hover on the
   timeline at the bottom i should be able to do the same to navigate quickly"
   (owner, 12. 12. 2026).

   Over the bar, the board's own wheel grammar: the vertical wheel zooms the
   window about the pointer (the board's factor, pow(1.0018, deltaY); a
   trackpad pinch arrives as a ctrl-wheel and gets a stronger one), a sideways
   swipe or Shift+wheel slides it. Only the ruler moves — the year and the
   needle stay — so a click or a drag then lands anywhere quickly. Once the
   hand has set the width, a needle keeps it (railFollow's MIN_POINT_W rule
   stands aside), so a zoom-in on the Map is not undone by the next step. */
let handW = false, handMoved = false, followKey = '';
export function bindRailWheel(scale: HTMLElement): () => void {
  const onWheel = (e: WheelEvent) => {
    if (scale.dataset.inert === 'true' || !Number.isFinite(Rail.ta)) return;
    e.preventDefault();
    const r = scale.getBoundingClientRect();
    if (!r.width) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.width : 1;
    const dx = e.deltaX * unit, dy = e.deltaY * unit;
    const a = Rail.ea, W = Rail.eb - Rail.ea;
    handW = true; handMoved = true;
    if (e.shiftKey || Math.abs(dx) > Math.abs(dy)) {
      const d = (e.shiftKey ? dy || dx : dx) / r.width * W;
      setNow(a + d, a + d + W);
    } else {
      const f = Math.pow(e.ctrlKey ? 1.01 : 1.0018, dy);
      const p = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const at = a + p * W, nw = Math.max(MIN_W, W * f);
      setNow(at - p * nw, at + (1 - p) * nw);
    }
    Rail.onChange?.();
  };
  scale.addEventListener('wheel', onWheel, { passive: false });
  return () => scale.removeEventListener('wheel', onWheel);
}
