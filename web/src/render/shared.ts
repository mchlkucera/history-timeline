/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared helpers + the runtime data store.
// Ported from the "data plumbing" / "shared helpers" / "world geometry" sections of
// prototypes/partB.html. The only structural change vs the original: the big datasets
// arrive over the network instead of as <script> globals, so everything that used to be
// a top-level `const` is now a module-level binding filled in by initData().

import { EVENTS, CAPSULES } from '@/data/events';
export { EVENTS, CAPSULES };
export type { TLEvent } from '@/data/events';

// ---------- data plumbing ----------
// (in the prototype these read `typeof CATMAP !== 'undefined' ? CATMAP : {}` etc.)
export let CAT_MAP: Record<string, [string, string]> = {};
export let POLITIES: any[] = [];
export let BELIEFS: any = { systems: [] };
export let POPS: any = null;
export let PLACES: Record<string, any> = {};

export const WORLDS: Record<string, any[]> = {};

/**
 * THE EIGHTEEN SNAPSHOT YEARS, COMPILED IN — the one thing the atlas used to
 * hold hostage.
 *
 * These are 18 integers, and they were being derived from Object.keys() of a
 * 2.3 MB geometry file. That made the timeline wait on the map: the rail's
 * snapshot engraving and the selection card's `firstMapYear()` both need this
 * ladder, and neither of them draws a single polygon. So the ladder is a
 * constant and the geometry is a download.
 *
 * WHY A CONSTANT AND NOT A MANIFEST. A `atlas-years.json` would be honest but
 * costs a request on the critical path for 130 bytes; a head section of
 * worlds.json still costs the atlas. A constant costs nothing and is available
 * synchronously at module scope, which is what YEARS' callers assume — and the
 * app ALREADY compiles this in two other places (the "…/18" readout, the
 * slider's max of 17). The atlas is a build artefact of the same corpus, so the
 * file is checked against this list on arrival in dev.
 */
export const ATLAS_YEARS: readonly number[] = Object.freeze([
  -3000, -1000, -323, -1, 400, 800, 1000, 1279, 1492, 1600, 1715, 1783, 1815, 1880, 1914, 1938, 1960, 1994,
]);
/** The snapshot ladder every view indexes into. Full from module scope: it never
 *  waits for a fetch, and it is never empty. */
export const YEARS: number[] = ATLAS_YEARS.slice();

const _atlasSet = new Set<number>(ATLAS_YEARS);
/** Shared, frozen, and returned for a real snapshot whose geometry has not
 *  arrived — so `for (const f of GEO[y])` degrades to drawing nothing rather
 *  than throwing. Frozen because every reader of GEO only ever iterates it. */
const NO_GEOMETRY = Object.freeze([]) as unknown as any[];
const _geo: Record<number, any[]> = {};

/**
 * DELTA-DECODED WORLD GEOMETRY, ONE SNAPSHOT AT A TIME.
 *
 * Reads the same as it always did — `GEO[1492]` — but the decode now happens on
 * the first read of each year instead of in one synchronous 18-snapshot block
 * during boot. The proxy is deliberate: five files index this thing directly
 * (map, horizon, population, subject, featureAt below) and a lazy store that
 * needed a call site change in each of them would have been the same work
 * spread over five files that disagree about the guard.
 *
 * Three answers, in order: the decoded snapshot; a freshly decoded one if the
 * atlas is here; NO_GEOMETRY if it is a real snapshot year whose atlas has not
 * landed (or failed). Anything that is not a snapshot year is `undefined`,
 * exactly as it was when this was a plain object.
 */
export const GEO: Record<number, any[]> = new Proxy(_geo, {
  get(t, k, r) {
    if (typeof k === 'string') {
      const y = +k;
      if (Number.isInteger(y) && String(y) === k) return geoOrNearest(y);
    }
    return Reflect.get(t, k, r);
  },
});

/** The atlas arrives a year at a time, so a year still downloading answers with the
 *  nearest year that has arrived: a scrubbed map keeps borders instead of flashing an
 *  empty sea, and the arrival repaints through onAtlas. geoExact() never stands in. */
function geoOrNearest(y: number): any[] | undefined {
  const g = ensureGeo(y);
  if (g !== NO_GEOMETRY) { if (!_bordersSeen && g) { _bordersSeen = true; void loadAround(y); } return g; }
  wantYear(y);
  let best: number | null = null;
  for (const yy of YEARS) if (WORLDS[String(yy)] && (best === null || Math.abs(yy - y) < Math.abs(best - y))) best = yy;
  return best === null ? g : ensureGeo(best);
}

/** One snapshot's own geometry, or NO_GEOMETRY while it downloads (and asks for it).
 *  For readers that memoise what they build from it and must not latch a neighbour. */
export function geoExact(y: number): any[] | undefined {
  const g = ensureGeo(y);
  if (g === NO_GEOMETRY) wantYear(y);
  return g;
}
/** How many snapshot years have arrived (0–18); a memo keyed on it rebuilds as they land. */
export const atlasLoaded = () => YEARS.reduce((n, y) => n + (WORLDS[String(y)] ? 1 : 0), 0);

/** Decode one snapshot, memoised. The biggest of the eighteen (1600, 617
 *  features) measures 1.7 ms — which is why this can be done on demand. */
function ensureGeo(y: number): any[] | undefined {
  const hit = _geo[y]; if (hit) return hit;
  const raw = WORLDS[String(y)];
  if (!raw) return _atlasSet.has(y) ? NO_GEOMETRY : undefined;
  return (_geo[y] = decodeSnapshot(raw));
}

/** decimetre-degrees, delta-encoded -> degrees, absolute, as Float64Array rings,
 *  plus the bounding box / label centre / extent every renderer ranks by. */
function decodeSnapshot(features: any[]): any[] {
  return features.map((f: any) => {
    const rings = f[2].map((d: number[]) => {
      const out = new Float64Array(d.length);
      let x = d[0], yv = d[1]; out[0] = x / 10; out[1] = yv / 10;
      for (let i = 2; i < d.length; i += 2) { x += d[i]; yv += d[i + 1]; out[i] = x / 10; out[i + 1] = yv / 10; }
      return out;
    });
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, lc: number[] | null = null, lcArea = -1;
    for (const r of rings) {
      let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
      for (let i = 0; i < r.length; i += 2) {
        const x = r[i], y2 = r[i + 1];
        if (x < a0) a0 = x; if (x > a1) a1 = x; if (y2 < b0) b0 = y2; if (y2 > b1) b1 = y2;
      }
      if (a0 < x0) x0 = a0; if (a1 > x1) x1 = a1; if (b0 < y0) y0 = b0; if (b1 > y1) y1 = b1;
      const ra = (a1 - a0) * (b1 - b0);
      if (ra > lcArea) { lcArea = ra; lc = [(a0 + a1) / 2, (b0 + b1) / 2]; }
    }
    return { name: f[0], sov: f[1] === 0 ? f[0] : f[1], rings, bb: [x0, y0, x1, y1], lc, lw: lcArea ? Math.sqrt(lcArea) : 0, area: (x1 - x0) * (y1 - y0) };
  });
}

let dataReady = false;

export interface Datasets {
  LIVES: any[];
  CATMAP: Record<string, [string, string]>;
  POLIS: any[];
  BELIEF: any;
  POPDATA: any;
  PLACEMAP: Record<string, any>;
}

/**
 * THE CORPUS — everything the timeline draws, and nothing the map does.
 *
 * The atlas used to be the first argument here, which meant `ready` waited on
 * 599 KB of border geometry to show a view that draws no borders. It is fetched
 * separately now (ensureAtlas below) and decoded a snapshot at a time.
 */
export function initData(ds: Datasets) {
  if (dataReady) return;
  CAT_MAP = ds.CATMAP || {};
  POLITIES = ds.POLIS || [];
  BELIEFS = ds.BELIEF || { systems: [] };
  POPS = ds.POPDATA || null;
  PLACES = ds.PLACEMAP || {};

  // lifespans live in their own dataset so partA's EVENTS array stays hand-editable
  for (const L of ds.LIVES || []) EVENTS.push(L.slice());
  for (const ev of EVENTS) {
    const m = CAT_MAP[ev[2]];
    ev[6] = m ? m[0] : guessCat(ev);
    ev[7] = m ? m[1] : (ev[1] ? 'episode' : 'moment');
    const p = PLACES[ev[2]];
    ev[8] = p || null;                     // [lat, lon, place, scope]
  }
  dataReady = true;
  resetCatRanks();                         // the corpus just changed; so did every rank
}

/* =============================================================================
   THE ATLAS — 599 KB of border geometry, off the critical path.

   MEASURED, on a production build at localhost. The boot used to be one
   Promise.all over five files and `ready` waited on all of them:

     worlds.json    599.3 KB   finished 358 ms      <- 87% of the payload
     lanes.json      34.7 KB   finished 223 ms
     datasets.json   28.8 KB   finished 223 ms
     polities.json   14.3 KB   finished 221 ms
     relations.json   9.4 KB   finished 223 ms

   The default view is the TIMELINE, which draws no map. So the first-time
   reader waited for 599 KB they were not looking at — and then for the
   synchronous delta-decode of all eighteen snapshots on top of it.

   THE DECODE IS LAZY, NOT WORKERED, AND THAT IS A MEASUREMENT TOO. Decoding
   the whole atlas costs 8.2 ms and the worst single snapshot (1600, 617
   features) costs 1.7 ms; JSON.parse of the file costs another 10 ms. A worker
   would move ~20 ms off the main thread at the price of a second chunk, a
   second copy of the corpus and a structured clone of 2.3 MB — and it would
   still have to rebuild the per-feature objects that map.ts holds BY IDENTITY
   (soloFeature). Per-snapshot on demand plus an idle warm-up gets the same
   result with no task longer than 2 ms: whichever snapshot the reader opens is
   decoded in under two milliseconds if the warm-up has not reached it yet, and
   every year step after that is already in hand.

   WHAT TRIGGERS THE FETCH. warmAtlas() on the first idle after first paint —
   so the reader who never opens the map pays nothing before their timeline is
   on screen, and the reader who does opens it against a warm cache. Any view
   that actually needs borders forces it (WorldMap.render calls ensureAtlas
   once it knows it is visible), which is also what makes `?v=map&y=…` work: the
   restore lands on the right snapshot immediately, because YEARS never left.

   IF IT NEVER ARRIVES, the timeline is untouched. GEO answers NO_GEOMETRY for
   every real snapshot year, so nothing throws, the map says so in its own
   capsule, and the rail keeps its engraving because the engraving was never
   geometry in the first place.
============================================================================= */
export type AtlasState = 'idle' | 'loading' | 'ready' | 'failed';
let _atlas: AtlasState = 'idle';
const _atlasSubs = new Set<(ok: boolean) => void>();
/** how long a failure stands before the next ensureAtlas() is allowed to retry */
const ATLAS_RETRY_MS = 4000;

/** 'idle' | 'loading' | 'ready' | 'failed' — what a view can honestly say. */
export const atlasState = () => _atlas;
/** true once GEO can answer with real geometry (at least one snapshot year is here). */
export const hasAtlas = () => _atlas === 'ready';
/** Fires once per resolution, with whether it worked. Returns an unsubscribe. */
export function onAtlas(fn: (ok: boolean) => void) {
  _atlasSubs.add(fn);
  return () => { _atlasSubs.delete(fn); };
}
function announceAtlas(ok: boolean) {
  for (const f of [..._atlasSubs]) { try { f(ok); } catch (e) { console.error(e); } }
}
// Years landing in one burst repaint once, not once each.
let _annT: ReturnType<typeof setTimeout> | null = null;
let _annOk = false;
function queueAnnounce(ok: boolean) {
  _annOk = _annOk || ok;
  if (_annT) return;
  _annT = setTimeout(() => { const v = _annOk; _annT = null; _annOk = false; announceAtlas(v); }, 0);
}

type IdleDeadline = { timeRemaining(): number };
const idle = (fn: (d?: IdleDeadline) => void, timeout = 400) => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(fn as IdleRequestCallback, { timeout });
  else setTimeout(fn, 1);
};

// public/data/atlas/<year>.json, one per snapshot (build-data.mjs). worlds.json split:
// the map's first frame waits on ~30 KB instead of the whole atlas.
const _inflight = new Map<number, Promise<boolean>>();
const _failAt = new Map<number, number>();
/** years a reader asked for while missing: their arrival must repaint */
const _wanted = new Set<number>();
const recentlyFailed = (y: number) => Date.now() - (_failAt.get(y) ?? -Infinity) < ATLAS_RETRY_MS;

/** The snapshot nearest a year — what the map opens on for TimeStore.year. */
function nearestSnapshot(y: number) {
  let best = YEARS[0];
  for (const s of YEARS) if (Math.abs(s - y) < Math.abs(best - y)) best = s;
  return best;
}

/**
 * Fetch and hold one snapshot year. Idempotent: the in-flight promise is shared.
 * A failure stands for ATLAS_RETRY_MS before the next caller may try again, so a
 * permanently missing file cannot be hammered by a repainting view.
 */
function fetchYear(y: number): Promise<boolean> {
  if (WORLDS[String(y)]) return Promise.resolve(true);
  const p0 = _inflight.get(y); if (p0) return p0;
  if (recentlyFailed(y)) return Promise.resolve(false);
  if (_atlas !== 'ready') _atlas = 'loading';
  const p = (async () => {
    try {
      const r = await fetch(`/data/atlas/${y}.json`);
      if (!r.ok) throw new Error(`atlas/${y}.json → HTTP ${r.status}`);
      WORLDS[String(y)] = await r.json();
      _failAt.delete(y);
      const first = _atlas !== 'ready';
      _atlas = 'ready';
      if (first || _wanted.has(y)) queueAnnounce(true);
      else idle(() => { ensureGeo(y); });          // prefetched: decode before anyone asks
      _wanted.delete(y);
      return true;
    } catch (e) {
      console.error('[atlas] ' + String((e as Error)?.message || e));
      _failAt.set(y, Date.now());
      if (_atlas !== 'ready' && [..._inflight.keys()].every(k => k === y)) {
        _atlas = 'failed';
        queueAnnounce(false);
      }
      return false;
    } finally {
      _inflight.delete(y);
    }
  })();
  _inflight.set(y, p);
  return p;
}

/** A year first, then the two snapshots either side of it. Resolves with the year's own result. */
async function loadAround(y: number): Promise<boolean> {
  const ok = await fetchYear(y);
  const i = YEARS.indexOf(y);
  for (const j of [i - 1, i + 1, i - 2, i + 2]) if (j >= 0 && j < YEARS.length) void fetchYear(YEARS[j]);
  return ok;
}

/** set on the first border read: from then on the neighbours are worth fetching */
let _bordersSeen = false;

/** A reader looked at a year that has not arrived: fetch it first, then its neighbours.
 *  The rest stay unfetched: split files compress worse, so prefetching all costs ~3x the old single file. */
function wantYear(y: number) {
  if (!_atlasSet.has(y) || WORLDS[String(y)]) return;
  _wanted.add(y);
  _bordersSeen = true;
  if (!_inflight.has(y)) void loadAround(y);
}

/**
 * Make sure the atlas can answer: the snapshot nearest TimeStore.year and its
 * neighbours. Resolves true once any year is in hand. Idempotent and safe to call
 * on every paint; failures stand for ATLAS_RETRY_MS (see fetchYear).
 */
export function ensureAtlas(): Promise<boolean> {
  if (_atlas === 'ready') return Promise.resolve(true);
  // A microtask later, so a view that calls this and then reads GEO[y] in the same
  // paint gets ITS year first; TimeStore's nearest snapshot is only the fallback guess.
  return Promise.resolve().then(() => {
    const w = [..._wanted][0];
    return (w !== undefined ? fetchYear(w) : loadAround(nearestSnapshot(TimeStore.year))).then(() => hasAtlas());
  });
}

let _armed = false;
/**
 * THE PREFETCH. Call with no argument after first paint: the snapshot the map
 * would open on is fetched on the first idle the browser
 * has, so opening the map later is instant in practice rather than merely
 * correct. Call with `true` from something that is looking at borders RIGHT NOW.
 */
export function warmAtlas(now = false): void {
  if (now) { void ensureAtlas(); return; }
  if (_armed || _atlas === 'ready' || _atlas === 'loading') return;
  _armed = true;
  // Just the one year: split files lose brotli's cross-year matches, so neighbours
  // wait until the map is actually open (ensureAtlas / a GEO read).
  const go = () => idle(() => { if (_atlas !== 'ready') void fetchYear(nearestSnapshot(TimeStore.year)); }, 1500);
  // one frame first: rAF fires before paint, so the idle is queued from a
  // callback that is already past React's commit and lands after the pixels.
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go); else go();
}

// ---------- shared helpers ----------
export const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector(s) as T | null;
/** HTML-escape a string for innerHTML: safe between tags and inside a "…" attribute. */
export const esc = (s: string) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export interface Tokens {
  bg: string; panel: string; panel2: string; line: string; ink: string; ink2: string; ink3: string;
  accent: string; accent2: string; sea: string; stroke: string; s: string[];
}
export const tokens = (): Tokens => {
  const cs = getComputedStyle(document.documentElement); const g = (n: string) => cs.getPropertyValue(n).trim();
  return {
    bg: g('--bg'), panel: g('--panel'), panel2: g('--panel2'), line: g('--line'), ink: g('--ink'), ink2: g('--ink2'), ink3: g('--ink3'),
    accent: g('--accent'), accent2: g('--accent2'), sea: g('--sea'), stroke: g('--stroke'),
    s: [g('--s1'), g('--s2'), g('--s3'), g('--s4'), g('--s5'), g('--s6'), g('--s7'), g('--s8')],
  };
};
// ---------- canvas typography ----------
// A canvas has no cascade: ctx.font takes a fully-resolved CSS font shorthand, so the
// family list has to be read out of the document and pasted in by hand. That is why every
// renderer went to the system stack when the chrome moved to Instrument Sans / IBM Plex
// Mono — nothing was wrong, nothing was ever told.
//
// The doctrine, from DESIGN.md: A MEASUREMENT IS MONO, LANGUAGE IS SANS. Years, counts,
// distances, legend scales → fontMono(). Names, captions, band titles → fontUI().
//
// Read through the tokens, never by literal family name: app.css points --tl-font-ui /
// --tl-font-mono at whatever next/font minted for the three faces, and that name is not
// guaranteed to be the human one.
const FALLBACK_FONT = {
  ui: '"Instrument Sans", "Helvetica Neue", -apple-system, system-ui, sans-serif',
  mono: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
};
let _stacks: { ui: string; mono: string } | null = null;

// A bad family string does not throw — the assignment is silently dropped and the canvas
// keeps painting in 10px sans-serif. So the stack is parsed once, against a sentinel, and
// demoted to the literal fallback if the browser refuses it.
function usable(stack: string, fallback: string) {
  if (!stack) return fallback;
  try {
    const c = document.createElement('canvas').getContext('2d');
    if (!c) return stack;
    c.font = '17px monospace';                       // sentinel — survives a failed parse
    c.font = `400 12px ${stack}`;
    return c.font.startsWith('17px') ? fallback : stack;
  } catch { return fallback; }
}
export function fontStacks() {
  if (_stacks) return _stacks;
  if (typeof document === 'undefined') return FALLBACK_FONT;
  const cs = getComputedStyle(document.documentElement);
  return (_stacks = {
    ui: usable(cs.getPropertyValue('--tl-font-ui').trim(), FALLBACK_FONT.ui),
    mono: usable(cs.getPropertyValue('--tl-font-mono').trim(), FALLBACK_FONT.mono),
  });
}
/** language — names, captions, band titles */
export const fontUI = (px: number, weight: number | string = 400) => `${weight} ${px}px ${fontStacks().ui}`;
/** measurement — years, counts, distances, scales */
export const fontMono = (px: number, weight: number | string = 400) => `${weight} ${px}px ${fontStacks().mono}`;

// Canvas text does NOT trigger a webfont download and does NOT reflow when one lands, so a
// view painted during the swap keeps the fallback metrics until something else forces a
// repaint. Every renderer registers its render() here; the faces are requested explicitly
// and everyone repaints once, together, when they arrive.
const _fontCbs: Array<() => void> = [];
let _fontsPrimed = false;
const firstFamily = (stack: string) => (stack.split(',')[0] || '').trim();
export function primeFonts(): Promise<unknown> {
  const F = (document as any).fonts;
  if (!F || !F.load) return Promise.resolve();
  const st = fontStacks(); const jobs: Promise<unknown>[] = [];
  for (const stack of [st.ui, st.mono]) {
    const fam = firstFamily(stack); if (!fam) continue;
    for (const w of [400, 600]) jobs.push(F.load(`${w} 12px ${fam}`).catch(() => { }));
  }
  return Promise.all(jobs);
}
export function repaintOnFonts(fn: () => void) {
  if (typeof document === 'undefined') return;
  _fontCbs.push(fn);
  if (_fontsPrimed) return;
  _fontsPrimed = true;
  primeFonts().then(() => (document as any).fonts?.ready)
    .then(() => { for (const f of _fontCbs) { try { f(); } catch { /* a view that is not mounted yet */ } } })
    .catch(() => { });
}

// astronomical year 0 is 1 BCE — never print "0 BCE"
export const fmtY = (y: number) => { y = Math.round(y); return y < 0 ? (Math.abs(y) + ' BCE') : (y === 0 ? '1 BCE' : '' + y); };
export const fmtBig = (y: number) => {
  const a = YREF - y; if (a >= 1e9) return (a / 1e9).toFixed(1).replace(/\.0$/, '') + ' billion yrs ago';
  if (a >= 1e6) return (a / 1e6).toFixed(0) + ' million yrs ago'; if (a >= 20000) return Math.round(a / 1000) + ',000 yrs ago'; return fmtY(y);
};
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/* ── ONE YEAR FORMATTER (audit 10. 12. 2026, N20 / D16) ─────────────────────
   Every year a reader sees goes through these two, so the axis, the rail, the
   card and search cannot disagree ("1 BCE" vs "1 CE", "27 BCE – 395" vs
   "27 BCE–395", "313 CE" vs "117", "509 BCE–27 BCE" vs "312 BCE–476").

   fmtYear(y)          a year standing alone
     BCE always marked     "27 BCE"   (0 prints "1 BCE": there is no year 0)
     CE below 1000 marked  "313 CE"   — "117" alone is not obviously a year
     CE from 1000 bare     "1783"
     deep time             "300 million yrs ago" (fmtBig's ladder)
   fmtYear(y, 'axis')  a ruler label: CE bare except year 1 ("1 CE"), because
                       the ruler's neighbours already say which era it is
   fmtRange(a, b)      one en dash with spaces, the era said once
     both BCE              "509 – 27 BCE"
     BCE into CE           "27 BCE – 395"
     both CE               "77 – 157 CE" · "476 – 1453" · "1492 – 1776"
     still going           "500 BCE – today" · "1991 – today" — an end at or
                           after YREF is "today", never "2026". Pass
                           { ongoing: false } for a WINDOW (the rail readout),
                           whose right edge is a year, not a claim.        */
const DEEP_AGO = 20000;
export const fmtYear = (y: number, ctx?: 'axis'): string => {
  y = Math.round(y);
  if (YREF - y >= DEEP_AGO) return fmtBig(y);
  if (y <= 0) return (y === 0 ? 1 : -y) + ' BCE';
  if (ctx === 'axis') return y === 1 ? '1 CE' : String(y);
  return y < 1000 ? y + ' CE' : String(y);
};
export const fmtRange = (a: number, b: number, o: { ongoing?: boolean } = {}): string => {
  a = Math.round(a); b = Math.round(b);
  if (a > b) [a, b] = [b, a];
  if (a === b) return fmtYear(a);
  const ongoing = o.ongoing ?? b >= YREF;
  if (ongoing) return `${fmtYear(a)} – today`;
  const deepA = YREF - a >= DEEP_AGO;
  if (deepA) return `${fmtYear(a)} – ${fmtYear(b)}`;
  if (b <= 0) return `${a === 0 ? 1 : -a} – ${fmtYear(b)}`;          // 509 – 27 BCE
  if (a <= 0) return `${fmtYear(a)} – ${b}`;                          // 27 BCE – 395
  return b < 1000 ? `${a} – ${b} CE` : `${a} – ${b}`;                 // 77 – 157 CE · 476 – 1453
};

// ---------- the piecewise time scale ----------
// ONE C1 scale from a decade to the Big Bang. Linear in years for everything a person
// would call history (the last 10,000 years), morphing continuously into log-of-years-
// ago beyond the seam — ChronoZoom's two failure modes (pure linear starves deep time,
// pure log warps the familiar centuries) are both avoided by never being purely either.
// TL keeps d0/d1 in YEARS; this transform is how years become screen space.
export const YREF = 2026;                 // "now" for years-ago arithmetic (fmtBig too)
export const A0 = 10000;                  // seam: linear for the last 10,000 years
export const YMIN = -13.9e9;              // a hair before the Big Bang
export const YMAX = 2100;                 // the SCALE's far end (tv geometry), never a reachable year
/** THE LAST YEAR ANY VIEW CAN STAND IN: today's, read from the clock, not a
 *  constant ("we should be able to get to 2026 at max", owner, 12. 12. 2026).
 *  YMAX stays the time scale's anchor; every year a reader can reach — the Map,
 *  play, hold, step, keys, ?y= and the typed year — is clamped to this. */
export const YNOW = new Date().getFullYear();
const u = (a: number) => (a <= A0 ? a : A0 * (1 + Math.log(a / A0)));
const uinv = (uu: number) => (uu <= A0 ? uu : A0 * Math.exp(uu / A0 - 1));
/** year -> transformed coordinate (monotone increasing in y; C1 at the seam). */
export const tv = (y: number) => -u(YREF - y);
/** transformed coordinate -> year. The inverse of tv. */
export const ty = (v: number) => YREF - uinv(-v);
export const VFULL = tv(YMAX) - tv(YMIN);
// verify the computed anchors the whole scale hangs off (never hardcode them):
// tv(YMIN) ≈ −151448.14 · tv(YMAX) = +74 · VFULL ≈ 151522.14
if (Math.abs(tv(YMIN) + 151448.14) > 0.5 || tv(YMAX) !== 74) {
  // eslint-disable-next-line no-console
  console.warn('piecewise time scale anchors are off:', tv(YMIN), tv(YMAX), VFULL);
}

/* ── THE DOMAIN CLAMP — one source of truth for how far the window may travel ──

   It used to be the fixed year YMAX = 2100, i.e. a right margin of 74 years. At a
   five-thousand-year span that is 1.5% of the canvas: "now" sits welded to the
   right edge with nothing to scroll into. The founder: "keep some empty pixels on
   the right so that we can scroll there."

   So the margin is PROPORTIONAL — the window may travel until the present sits
   OVER of the width in from the right edge — and it is proportional IN V-SPACE,
   which is the only version that survives deep time. Fifteen percent of a
   5,026-YEAR span is 754 years (fine); fifteen percent of a 13.9-BILLION-year span
   would be two billion years of empty future, and since u() is the identity for
   future years (years-ago goes negative and never reaches the log seam) those two
   billion years are LINEAR in v — they would swallow the whole of history. Fifteen
   percent of the v-span is 15% of the canvas at every zoom by construction, and
   because tv(YREF) === 0 the rule is simply v1 ≤ OVER × (v1 − v0).

   The deep end keeps YMIN untouched. Both edges SHIFT, never squash: the v-span
   going in is the v-span coming out. At the absolute maximum zoom-out the v-span
   IS VFULL and the YMIN clamp binds first, so the whole of time still fills the
   canvas edge to edge — there is nothing to scroll to out there anyway. */
export const OVER = 0.06; // audit N6/D16: ~75px of label room past today, not centuries of empty future
/** The clamp itself, in v-space — every pan and zoom path in the app routes here. */
export function clampV(v0: number, v1: number): [number, number] {
  const hi = OVER * Math.max(v1 - v0, 1e-6), lo = tv(YMIN);
  if (v1 > hi) { v0 -= (v1 - hi); v1 = hi; }
  if (v0 < lo) { v1 += (lo - v0); v0 = lo; if (v1 > hi) v1 = hi; }
  return [v0, v1];
}
/** The same clamp in years, for callers that hold d0/d1. */
export function clampDomain(d0: number, d1: number): [number, number] {
  const [a, b] = clampV(tv(d0), tv(d1));
  return [ty(a), ty(b)];
}

/** "10 kya" … "10 Gya" — the deep-time tick labels (a = years ago). */
export const fmtAgo = (a: number) => {
  const f = (x: number) => String(parseFloat(x.toPrecision(3)));
  if (a >= 1e9) return f(a / 1e9) + ' Gya';
  if (a >= 1e6) return f(a / 1e6) + ' Mya';
  return f(a / 1e3) + ' kya';
};
/** span readout: "5,026 yrs" · "3.2 Myr" · "13.9 Gyr" */
export const fmtSpan = (yrs: number) => {
  if (yrs < 1e6) return Math.round(yrs).toLocaleString('en-US') + ' yrs';
  if (yrs < 1e9) return (yrs / 1e6).toFixed(1) + ' Myr';
  return (yrs / 1e9).toFixed(1) + ' Gyr';
};

// Axis ticks for BOTH timeline projections. Bounded by construction (≤ ~26 ticks): the
// linear part obeys the existing ≤14 rule scaled by its pixel share, and the log part
// is at most seven decades with optional 2· / 5· subdivisions. NO unbounded
// year-stepping loop may ever come back — the old vertical axis iterated ~7 million
// times at the full span, which is the hang this function exists to kill.
export function timeTicks(d0: number, d1: number, Wpx: number): { y: number; label: string }[] {
  const out: { y: number; label: string }[] = [];
  const SEAM = YREF - A0;                              // year −7974
  const v0 = tv(d0), v1 = tv(d1), spanV = (v1 - v0) || 1;
  if (d0 < SEAM) {                                     // LOG PART: decades of years-ago
    const decadePx = Wpx * (A0 * Math.LN10) / spanV;   // px between 10^n and 10^(n+1)
    const hi = Math.min(d1, SEAM);
    const mults = decadePx >= 110 ? [1, 2, 5] : [1];
    const n0 = out.length;
    for (let n = 4; n <= 10; n++) {
      for (const m of mults) {
        const a = m * Math.pow(10, n), y = YREF - a;
        if (y < d0 || y > hi) continue;
        out.push({ y, label: fmtAgo(a) });
      }
    }
    // A NARROW DEEP WINDOW (under a decade of years-ago) holds one 1·2·5
    // decade tick or none — the bar on the Map at 250 Ma shows ~100–450 Ma,
    // between 200 and 500. Over a span that short the log scale is nearly
    // linear, so it is ticked in even steps of years-ago instead ("300 Mya",
    // "250 Mya", …). BOUNDED BY COUNT, not by `k * step <= aHi` alone: a deep
    // stretch that is a sliver of the axis (the window's edge just past the
    // seam) makes the step so small against aLo that k stops advancing in
    // floating point — that loop hung the page. A sliver keeps its decade tick.
    const aLo = YREF - hi, aHi = YREF - d0, spanA = aHi - aLo;
    const nl = Math.max(2, Math.floor(14 * (tv(hi) - v0) / spanV));
    if (aHi < 10 * aLo && spanA > aLo * 1e-6 && (tv(hi) - v0) / spanV > 0.02) {
      const p = Math.pow(10, Math.floor(Math.log10(spanA / nl)));
      const step = [1, 2, 5].map(m => m * p).find(s => spanA / s <= nl) ?? 10 * p;
      const unit = aHi >= 1e9 ? 1e9 : aHi >= 1e6 ? 1e6 : 1e3;
      const sig = Math.min(6, Math.max(3, Math.ceil(Math.log10(aHi / step)) + 1));
      const lab = (a: number) => a < unit ? fmtAgo(a)
        : String(parseFloat((a / unit).toPrecision(sig))) + (unit === 1e9 ? ' Gya' : unit === 1e6 ? ' Mya' : ' kya');
      out.length = n0;
      const k0 = Math.ceil(aLo / step);
      for (let i = 0; i <= nl + 1; i++) {
        const a = (k0 + i) * step;
        if (a > aHi) break;
        out.push({ y: YREF - a, label: lab(a) });
      }
    }
  }
  if (d1 > SEAM) {                                     // LINEAR PART: the existing rule
    const lin0 = Math.max(d0, SEAM);
    const wl = (tv(d1) - tv(lin0)) / spanV * Wpx;      // this part's share of the axis
    const nl = Math.max(2, Math.floor(14 * wl / Wpx));
    const linSpan = d1 - lin0;
    const steps = [5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1];
    const step = steps.filter(s => linSpan / s <= nl).pop() ?? steps[0];
    for (let y = Math.ceil(lin0 / step) * step; y <= d1; y += step) out.push({ y, label: fmtY(y) });
  }
  // collision cull, extent-aware: labels are 11px IBM Plex Mono (monospaced), so a
  // label's width is len × ~6.6px and two ticks collide when their half-widths meet.
  // A flat position gap is not enough — at the full 13.9 Gyr span decade ticks sit
  // 39.5px apart while "200 Mya" + "100 Mya" need ~50px between centres.
  const CH = 6.6, PAD = 8;
  out.sort((a, b) => a.y - b.y);
  const kept: { y: number; label: string }[] = [];
  let lastPx = -1e9, lastW = 0;
  for (const t of out) {
    const px = (tv(t.y) - v0) / spanV * Wpx;
    const w = t.label.length * CH;
    if (px - lastPx < (lastW + w) / 2 + PAD) continue;
    lastPx = px; lastW = w; kept.push(t);
  }
  return kept;
}

/** One tick in the one shared year form (fmtYear 'axis'): the era tick stands
 *  at year 1 — "1 CE" — not at a year 0 that never was. Deep-time ticks
 *  ("12 kya") keep their own form. */
export const axisTick = (t: { y: number; label: string }): { y: number; label: string } => {
  if (t.label !== fmtY(t.y)) return t;
  const y = t.y === 0 ? 1 : t.y;
  return { y, label: fmtYear(y, 'axis') };
};
/** The axis ticks every ruler draws — the board's top axis, the vertical
 *  gutter and the bottom bar (timerail.ts), so all of them say "1 CE". */
export function axisTicks(d0: number, d1: number, px: number): { y: number; label: string }[] {
  return timeTicks(d0, d1, px).map(axisTick);
}

// ---------- colour utilities shared by the timeline family ----------
// Canvas gradients interpolate in straight RGBA, so fading a hex to `transparent` runs
// it through grey — always fade to the colour's own zero-alpha form instead.
// MEMOISED. withA / mix / toRgb are regex parsers called per bar per frame (Flow alone
// calls them thousands of times a pan frame) with a small, repeating set of inputs. A
// Map per helper turns each into one lookup; the cap only guards against continuously
// varying alphas (fades), which would otherwise grow the map for ever.
const COLOR_CACHE_MAX = 4096;
function memo<V>(m: Map<string, V>, k: string, f: () => V): V {
  let v = m.get(k);
  if (v === undefined) { if (m.size >= COLOR_CACHE_MAX) m.clear(); v = f(); m.set(k, v); }
  return v;
}
const withACache = new Map<string, string>();
const toRgbCache = new Map<string, [number, number, number] | null>();
const mixCache = new Map<string, string>();
export function withA(c: string, a: number) { return memo(withACache, c + '|' + a, () => withAraw(c, a)); }
function withAraw(c: string, a: number) {
  let m = /^#([0-9a-f]{3,8})$/i.exec(c);
  if (m) {
    let h = m[1]; if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
  }
  m = /rgba?\(([^)]+)\)/.exec(c);
  if (m) { const p = m[1].split(',').map(s => s.trim()); return `rgba(${p[0]},${p[1]},${p[2]},${a})`; }
  m = /^hsl\(([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\)$/.exec(c);
  if (m) return `hsl(${m[1]} ${m[2]}% ${m[3]}% / ${a})`;
  return c;
}
export function hexHsl(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim()); if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l * 100];
  const d = mx - mn, sat = d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (mx === r) h = 60 * (((g - b) / d) % 6); else if (mx === g) h = 60 * ((b - r) / d + 2); else h = 60 * ((r - g) / d + 4);
  return [(h + 360) % 360, sat * 100, l * 100];
}
/** hsl → #rrggbb. Everything downstream (withA, mix, getImageData probes) is happier
 *  with one channel model, and hex is the form the tokens already arrive in. */
export function hslHex(h: number, s: number, l: number): string {
  h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
  const q = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return '#' + q(r) + q(g) + q(b);
}
/** Parse #rgb / #rrggbb / rgb() / rgba() to [r,g,b]. null on anything else. */
export function toRgb(c: string): [number, number, number] | null { return memo(toRgbCache, c, () => toRgbRaw(c)); }
function toRgbRaw(c: string): [number, number, number] | null {
  let m = /^#([0-9a-f]{3,8})$/i.exec(c.trim());
  if (m) {
    let h = m[1]; if (h.length === 3 || h.length === 4) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  m = /rgba?\(([^)]+)\)/.exec(c);
  if (m) { const p = m[1].split(/[,\s/]+/).map(Number); return [p[0] | 0, p[1] | 0, p[2] | 0]; }
  return null;
}
/**
 * Mix `a` toward `b` by t, in straight RGB, returning hex.
 *
 * THE COMPOSITE-AWARE FILL. A rectangle used to be painted at 0.75 alpha, which on the
 * light ground silently dragged every category token 25% of the way to near-white: the
 * indigo empires came out as grey-lavender and Byzantium, Assyria and the Ottomans landed
 * within ΔRGB 4 of one another. The plateau is now drawn OPAQUE in a colour pre-mixed a
 * little way toward the ground, so what lands on screen is the token — softened, not
 * drained — and the LOD / dim / edge fades still multiply on top exactly as before.
 */
export function mix(a: string, b: string, t: number): string { return memo(mixCache, a + '|' + b + '|' + t, () => mixRaw(a, b, t)); }
function mixRaw(a: string, b: string, t: number): string {
  const A = toRgb(a), B = toRgb(b);
  if (!A || !B) return a;
  const q = (i: number) => Math.round(A[i] + (B[i] - A[i]) * t).toString(16).padStart(2, '0');
  return '#' + q(0) + q(1) + q(2);
}

// ---------- OKLab / OKLCH — the perceptual space the variation is built in ----------
// HSL lies about distance: two blues 15 HSL-points apart can be a JND apart, and two
// yellows 5 points apart can be obvious. Every "are these two rectangles tellable
// apart" question below is answered in OKLab, where Euclidean distance ×100 (ΔE) is
// roughly perceptual — the same unit the data-viz palette gates are written in.
const srgbToLin = (u: number) => { u /= 255; return u <= 0.04045 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4); };
const linToSrgb = (u: number) => { u = clamp(u, 0, 1); return 255 * (u <= 0.0031308 ? 12.92 * u : 1.055 * Math.pow(u, 1 / 2.4) - 0.055); };
/** #rrggbb → OKLab [L, a, b]. */
export function oklab(hex: string): [number, number, number] {
  const c = toRgb(hex) || [0, 0, 0];
  const r = srgbToLin(c[0]), g = srgbToLin(c[1]), b = srgbToLin(c[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
/** Perceptual distance between two hexes, OKLab ×100. ~2 is a just-noticeable step on
 *  large flat fields; the data-viz gates talk in these units, so this file does too. */
export function deltaE(a: string, b: string): number {
  const A = oklab(a), B = oklab(b);
  return 100 * Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
}
function oklabToLinear(L: number, A: number, B: number): [number, number, number] {
  const l_ = L + 0.3963377774 * A + 0.2158037573 * B;
  const m_ = L - 0.1055613458 * A - 0.0638541728 * B;
  const s_ = L - 0.0894841775 * A - 1.2914855480 * B;
  const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
}
const inGamut = (L: number, A: number, B: number) => oklabToLinear(L, A, B).every(v => v >= -1e-4 && v <= 1.0001);
/** The most chroma sRGB will actually hold at this lightness and hue. This is not a
 *  nicety: a dark teal simply CANNOT be chromatic in sRGB (verdigris tops out near
 *  C 0.088), so the variation has to know where the wall is instead of asking for
 *  saturation the display will silently clip and hand back as mud. */
export function maxChroma(L: number, h: number): number {
  const rad = h * Math.PI / 180, cs = Math.cos(rad), sn = Math.sin(rad);
  let lo = 0, hi = 0.45;
  for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (inGamut(L, mid * cs, mid * sn)) lo = mid; else hi = mid; }
  return lo;
}
/** OKLCH → #rrggbb, chroma reduced until it fits sRGB rather than clipped per channel
 *  (clipping shifts hue, which is the one thing the category may never lose). */
export function oklchHex(L: number, C: number, h: number): string {
  const rad = h * Math.PI / 180, cs = Math.cos(rad), sn = Math.sin(rad);
  if (!inGamut(L, C * cs, C * sn)) {
    let lo = 0, hi = C;
    for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (inGamut(L, mid * cs, mid * sn)) lo = mid; else hi = mid; }
    C = lo;
  }
  const q = (v: number) => Math.round(clamp(linToSrgb(v), 0, 255)).toString(16).padStart(2, '0');
  const rgb = oklabToLinear(L, C * cs, C * sn);
  return '#' + q(rgb[0]) + q(rgb[1]) + q(rgb[2]);
}
/** #rrggbb → OKLCH [L, C, h°]. */
export function hexOklch(hex: string): [number, number, number] {
  const [L, A, B] = oklab(hex);
  return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360];
}
const relLum = (hex: string) => { const c = toRgb(hex) || [0, 0, 0]; return 0.2126 * srgbToLin(c[0]) + 0.7152 * srgbToLin(c[1]) + 0.0722 * srgbToLin(c[2]); };
/** WCAG contrast ratio between two opaque colours. */
export function contrast(a: string, b: string): number {
  const x = relLum(a), y = relLum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// ---------- the per-item variant ladder ----------
//
// WHAT WAS ACTUALLY WRONG, measured. Raw saturation was never the fault: sampled at a
// deep zoom the light canvas ran a median chroma of 0.47 over 169 distinct colours.
// The fault was DISCRIMINATION INSIDE ONE CATEGORY. Every polity in the corpus is cat
// 'power', so this ladder is the only thing separating Britain from Spain from the
// Ottomans — and the old HSL jitter spent its budget in a volume so small that the
// eight empires on screen at 1700 landed within ΔE 0.8 of each other (Qing #425d99 vs
// the United States #465f9a, measured off the canvas). Nine near-identical blues in
// one band is what "washed out" actually looks like.
//
// THREE THINGS FIX IT, and only together:
//   1. the ladder is built in OKLCH, so "far enough apart" is a number, not a guess;
//   2. it is a SET of K colours chosen farthest-point-first, so every pair in it is at
//      least ~2.5-4 ΔE apart BY CONSTRUCTION rather than by luck of a hash;
//   3. the index comes from the item's rank in the corpus SORTED BY START YEAR, so
//      things that sit near each other in time — which is what sits near each other on
//      screen — get ladder rungs that are far apart, never the same rung.
//
// The bounds are the discipline. Hue moves ±14°, which is under half the smallest gap
// between two category anchors (37° in OKLCH, reach→power), so a 'power' rectangle is
// always indigo and never wanders into sea blue: measured clearance from any variant to
// the nearest OTHER category's hue is 22°. Lightness moves −0.11/+0.09 around the token
// and never crosses a ground-relative clamp. Chroma may rise 0.070 but may fall only
// 10% of the token's own chroma, and only on variants that are also DARKER: a
// lighter-and-greyer rectangle is precisely the "same empire, faded" reading the
// founder rejected, and a rung far below its token's chroma is the "washed out" one.
// (An earlier pass let chroma fall a flat 0.028, which put an Enlightenment rung at
// C 0.065 against a 0.104 token — visibly greyer than the pigment it claims to be.)
//
// THE LADDER IS AS LONG AS THE PIGMENT ALLOWS, not a fixed count. A fixed K makes the
// gamut-poor pigments lie: sRGB will not hold a chromatic dark teal (verdigris tops out
// at C 0.088), so verdigris's volume fits 17 separable steps where indigo's fits 28.
// Asking for 28 everywhere would have handed verdigris rungs ΔE 1.7 apart — under a
// JND, i.e. two rectangles the reader is told are different and cannot tell apart.
// Growing until the next rung would fall under the floor keeps the promise honest:
// EVERY pair on a ladder is at least CAT_FLOOR apart, whichever category it is.
const CAT_FLOOR = 2.6;            // guaranteed minimum ΔE between any two rungs
const CAT_K_MAX = 28;             // and no more rungs than a busy band can use
const CAT_GRID = 6;               // candidate lattice per axis before selection
const CAT_HUE = 14;               // ± degrees, OKLCH
const CAT_L_DN = 0.11, CAT_L_UP = 0.09;
const CAT_C_UP = 0.070, CAT_C_DN_FRAC = 0.10;
const CAT_L_CLAMP = { light: [0.30, 0.64], dark: [0.55, 0.80] };
// THE INDEX'S COLOUR IS NOT AVAILABLE TO DATA. Minium means "where you are" and nothing
// else; iron oxide exists as `war` precisely so the data set has no red of its own. The
// war token already sits only ΔE 8.1 from the accent, so a ±14° hue swing with the
// chroma headroom above put a war variant at #bb3d28 — ΔE 1.9 from the accent, i.e. the
// index colour painted on a rectangle. Candidates inside this radius are dropped. It
// costs war 6 of its 28 light rungs, nothing in dark, and nothing at all to the other
// seven categories, whose nearest variant to the accent is ΔE 8–25 away regardless.
const CAT_ACCENT_KEEP = 8;

/** The chrome accent as a hex, read from the live tokens so a theme change moves it.
 *  Returns '' where there is no document (SSR) or the token is not a plain hex. */
function chromeAccent(): string {
  if (typeof document === 'undefined') return '';
  const v = getComputedStyle(document.documentElement).getPropertyValue('--tl-accent').trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v : '';
}

const _ladder = new Map<string, string[]>();
/** The K well-separated steps of one category token, ORDERED so that consecutive
 *  indices are as far apart as the set allows. Memoized per (token, ground). */
export function catLadder(token: string, light: boolean): string[] {
  const key = token + (light ? '|L' : '|D');
  const hit = _ladder.get(key); if (hit) return hit;
  const [L0, C0, h0] = hexOklch(token);
  const [lc, hc] = light ? CAT_L_CLAMP.light : CAT_L_CLAMP.dark;
  // The clamp may not INVERT the band. connections.ts calls varyColor without the ground
  // flag, so a light-theme token can arrive with the dark clamps; without these two
  // guards lo would land above hi and the ladder would be built backwards, out of a
  // sliver of volume, on the wrong side of the token.
  const lo = Math.min(Math.max(lc, L0 - CAT_L_DN), L0);
  const hi = Math.max(Math.min(hc, L0 + CAT_L_UP), L0);
  const cDn = CAT_C_DN_FRAC * C0;                 // a low-chroma pigment cannot spare much
  const accent = chromeAccent();                  // the one colour data may never take
  // Candidates are carried as hex PLUS their OKLab coordinates. The selection below is
  // ~10k distance tests; re-deriving OKLab from hex inside that loop meant three cbrt
  // per colour per test and turned a 2ms build into 20. Convert once.
  const hexes: string[] = [];
  const lab: number[] = [];                        // flat [L,a,b, L,a,b, …]
  for (let i = 0; i <= CAT_GRID; i++) {
    const L = lo + (hi - lo) * i / CAT_GRID;
    for (let j = 0; j <= CAT_GRID; j++) {
      const h = h0 + (-1 + 2 * j / CAT_GRID) * CAT_HUE;
      for (let k = 0; k <= CAT_GRID; k++) {
        const w = -1 + 2 * k / CAT_GRID;
        if (L > L0 && w < 0) continue;             // never lighter AND greyer
        const C = Math.min(Math.max(0.05, C0 + w * (w < 0 ? cDn : CAT_C_UP)), maxChroma(L, h) * 0.985);
        const hex = oklchHex(L, C, h);
        if (accent && deltaE(hex, accent) < CAT_ACCENT_KEEP) continue;   // that is the index
        const o = oklab(hex);                      // the CLAMPED colour, not the request
        hexes.push(hex); lab.push(o[0], o[1], o[2]);
      }
    }
  }
  // the unvaried token goes in LAST, so its index is known and it always seeds the set
  {
    const hex = oklchHex(L0, C0, h0), o = oklab(hex);
    hexes.push(hex); lab.push(o[0], o[1], o[2]);
  }
  const n = hexes.length;
  // FARTHEST-POINT SELECTION: each new rung is the candidate whose nearest already-
  // chosen rung is furthest away, so what is being maximised is the set's MINIMUM
  // pairwise distance — the exact number the plot is judged on. `near[]` carries each
  // candidate's distance to the nearest chosen rung, so a round costs one pass, not one
  // pass per rung already chosen.
  const near = new Float64Array(n).fill(Infinity);
  const chosen: number[] = [];
  const take = (idx: number) => {
    chosen.push(idx);
    const L = lab[3 * idx], A = lab[3 * idx + 1], B = lab[3 * idx + 2];
    for (let i = 0; i < n; i++) {
      const dl = lab[3 * i] - L, da = lab[3 * i + 1] - A, db = lab[3 * i + 2] - B;
      const d = 100 * Math.sqrt(dl * dl + da * da + db * db);
      if (d < near[i]) near[i] = d;
    }
  };
  take(n - 1);                                     // the token itself is always rung 0
  while (chosen.length < CAT_K_MAX) {
    let best = -1, bd = -1;
    for (let i = 0; i < n; i++) if (near[i] > bd) { bd = near[i]; best = i; }
    if (best < 0 || bd < CAT_FLOOR) break;         // the volume is spent; stop honestly
    take(best);
  }
  // then re-order into a serpentine, so rung i and rung i+1 are the two most different
  // colours still available: neighbours in time get neighbouring indices, and this is
  // what makes those neighbours look nothing like each other.
  const left = chosen.slice(1), order = [chosen[0]];
  while (left.length) {
    const p = order[order.length - 1];
    const L = lab[3 * p], A = lab[3 * p + 1], B = lab[3 * p + 2];
    let bi = 0, bd = -1;
    for (let i = 0; i < left.length; i++) {
      const q = left[i];
      const dl = lab[3 * q] - L, da = lab[3 * q + 1] - A, db = lab[3 * q + 2] - B;
      const d = dl * dl + da * da + db * db;
      if (d > bd) { bd = d; bi = i; }
    }
    order.push(left.splice(bi, 1)[0]);
  }
  const out = order.map(i => hexes[i]);
  _ladder.set(key, out);
  return out;
}

const strHash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
// murmur3's finaliser. strHash alone leaves the low bits highly structured (it is a
// ×31 polynomial), so `hash % K` clustered; this avalanches before the modulo.
const mixBits = (h: number) => {
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 2246822507) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 3266489909) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
};
// ---- rank in the corpus, by start year, within the item's own category ----------
// The point of ranking rather than hashing: two empires that overlap in time are the
// two that end up side by side on screen, and rank-adjacent items get serpentine-
// adjacent rungs, which are the FURTHEST apart the ladder has. A hash gives that pair
// a coin flip — 9% of time-adjacent pairs landed within ΔE 2 of each other in the
// corpus, and some landed on exactly the same colour.
//
// It is still a property of the ENTITY, not of what is on screen: the rank is taken
// over the whole corpus, so hiding a layer, filtering, or zooming never repaints the
// survivors. Only a data rebuild moves it, which is when colours are allowed to move.
let _rank: Map<string, number> | null = null;
/** Dropped whenever the corpus changes, so the ranks are never stale. */
export function resetCatRanks() { _rank = null; }
function catRank(id: string): number | undefined {
  if (!_rank) {
    const byCat = new Map<string, { id: string; t: number }[]>();
    const add = (cat: string, id: string, t: number) => {
      const a = byCat.get(cat) || []; a.push({ id, t }); byCat.set(cat, a);
    };
    for (const e of EVENTS) add(e[6] || 'power', evId(e), e[0]);
    for (const p of POLITIES) add('power', 'polity:' + p.id, p.start);
    _rank = new Map();
    for (const list of byCat.values()) {
      list.sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      list.forEach((it, i) => { if (!_rank!.has(it.id)) _rank!.set(it.id, i); });
    }
  }
  return _rank.get(id);
}

// returns [fill hex, its HSL lightness 0-100, edge hex]. The FILL is what the plateau
// is painted with, opaque and unmixed — see drawSpread in timeline.ts. The EDGE is one
// step deeper along the same hue, which is what makes "founded on a date" read as a
// crisp rectangle rather than a smudge. colL stays HSL-lightness because connections.ts
// composites with it. Memoized: the timeline calls this for every rectangle every frame.
const _varyCache = new Map<string, [string, number, string]>();
export function varyColor(hex: string, id: string, light = false): [string, number, string] {
  const key = hex + '|' + id + (light ? '|L' : '');
  const hit = _varyCache.get(key); if (hit) return hit;
  let out: [string, number, string];
  if (!/^#[0-9a-f]{6}$/i.test(hex.trim())) out = [hex, 50, hex];
  else {
    const set = catLadder(hex, light);
    const r = catRank(id);
    const fill = set[(r === undefined ? mixBits(strHash(id)) : r) % set.length];
    const [L, C, h] = hexOklch(fill);
    // the edge steps AWAY from the ground, so it reads as an edge in either theme
    const eL = clamp(light ? L - 0.075 : L + 0.075, 0.06, 0.96);
    const edge = oklchHex(eL, Math.min(C * 1.05, maxChroma(eL, h) * 0.985), h);
    const hsl = hexHsl(fill);
    out = [fill, hsl ? hsl[2] : 50, edge];
  }
  if (_varyCache.size > 4000) _varyCache.clear();
  _varyCache.set(key, out);
  return out;
}

/** Which of two inks to write over `fill` composited on `ground`, where the word spans a
 *  range of fill alphas (a sharpness envelope ramps, so a long name starts out on the
 *  fade and ends on the plateau). Returns the ink with the better WORST-CASE contrast
 *  across that range — maximising the least legible glyph rather than the average one.
 *
 *  Measured, not guessed. The rule this replaces compared HSL lightness against a flat
 *  50, which picked the worse of the two inks on 23 of 160 light variants and on 108 of
 *  160 dark ones — in dark BOTH candidates are pale, and no lightness threshold can say
 *  "this fill is too bright for either, use the panel colour". Memoized on the pair of
 *  composites, which is what actually decides the answer. */
const _inkCache = new Map<string, string>();
export function inkFor(fill: string, ground: string, aLo: number, aHi: number, a: string, b: string): string {
  const at = (t: number) => (t >= 0.995 ? fill : mix(ground, fill, clamp(t, 0, 1)));
  const c0 = at(Math.min(aLo, aHi)), c1 = at(Math.max(aLo, aHi));
  const key = c0 + c1 + a + b;
  const hit = _inkCache.get(key); if (hit) return hit;
  const worst = (ink: string) => Math.min(contrast(c0, ink), contrast(c1, ink));
  const pick = worst(a) >= worst(b) ? a : b;
  if (_inkCache.size > 2000) _inkCache.clear();
  _inkCache.set(key, pick);
  return pick;
}

// ---------- canvas text measurement, cached ----------
// The timeline asks "does this name fit inside its rectangle" for every visible mark on
// every frame, and then asks again for the ellipsis fit. measureText at 300 marks × 60fps
// is a real cost and the answer only moves when the FONT moves — so the font string is
// part of the key, and a webfont swap (which rewrites that string) cannot leave a stale
// metric behind. Callers must have already assigned the same string to ctx.font.
const _twCache = new Map<string, number>();
export function textW(ctx: CanvasRenderingContext2D, text: string, font: string): number {
  const k = font + ' ' + text;
  const hit = _twCache.get(k); if (hit !== undefined) return hit;
  const w = ctx.measureText(text).width;
  if (_twCache.size > 20000) _twCache.clear();
  _twCache.set(k, w);
  return w;
}
/**
 * The founder's rule: a rectangle too narrow for its full name shows as much of the name
 * as fits plus an ellipsis, never a blank bar. Returns the full text when it fits, the
 * truncation when at least `min` characters plus "…" fit, and '' when even that does not
 * (the caller then falls back to the outside-label algorithm, and only then to nothing).
 *
 * Cached per (font, text, ~8px width bucket) and measured against the bucket FLOOR, so a
 * continuous zoom re-uses one answer across an 8px band of widths — the result always
 * fits the real width, and the cache turns a measureText storm into a Map lookup.
 */
const _elCache = new Map<string, string>();
export function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxW: number, font: string, min = 3): string {
  if (!(maxW > 0) || !text) return '';
  const bucket = Math.floor(maxW / 8);
  const k = font + '\u0000' + text + '\u0000' + bucket;
  const hit = _elCache.get(k); if (hit !== undefined) return hit;
  const w = bucket * 8;
  let out = '';
  if (w > 0) {
    if (textW(ctx, text, font) <= w) out = text;
    else if (text.length > min && textW(ctx, text.slice(0, min) + '…', font) <= w) {
      let lo = min, hi = text.length - 1;
      while (lo < hi) {
        const m = (lo + hi + 1) >> 1;
        if (textW(ctx, text.slice(0, m) + '…', font) <= w) lo = m; else hi = m - 1;
      }
      const cut = text.slice(0, lo), trimmed = cut.replace(/[\s,;:·-]+$/, '');
      out = (trimmed.length >= min ? trimmed : cut) + '…';
    }
  }
  if (_elCache.size > 8000) _elCache.clear();
  _elCache.set(k, out);
  return out;
}
export function clearTextCache() { _twCache.clear(); _elCache.clear(); _varyCache.clear(); }

// ---------- the two global stores ----------
// Framework-free, mirroring the PROJECTIONS callback pattern. THE ANTI-LOOP CONTRACT:
// stores are WRITTEN only from user-input handlers (pointerup, input, click) — never
// from render(), never from inside a subscriber. Subscribers only repaint/refresh. The
// source tag lets a writer's own subscriber no-op (the map ignores source==='map').
export type TimeSource = 'map' | 'pop' | 'tl' | 'vt' | 'ui' | 'boot';
export const TimeStore = {
  year: 1783,
  source: 'boot' as TimeSource,
  _subs: new Set<() => void>(),
  set(year: number, source: TimeSource) {
    year = Math.min(Math.round(year), YNOW);        // nothing stands past today
    if (year === this.year) return;
    this.year = year; this.source = source;
    for (const f of [...this._subs]) f();
  },
  subscribe(f: () => void) { this._subs.add(f); return () => { this._subs.delete(f); }; },
};
// Selection vocabulary: 'event:<title>' | 'entity:<title>' | 'polity:<id>' |
// 'spread:<id>' | 'belief:<id>' | 'lane:<KEY>:<id>' (curated lane members).
export const SelStore = {
  id: null as string | null,
  _subs: new Set<() => void>(),
  set(id: string | null) {
    if (id === this.id) return;
    this.id = id;
    for (const f of [...this._subs]) f();
  },
  subscribe(f: () => void) { this._subs.add(f); return () => { this._subs.delete(f); }; },
};
/** The node id of an EVENTS tuple. Slot 10 (curated lane members) overrides. */
export const evId = (ev: any[]): string => (ev[10] ?? ((ev[7] === 'life' ? 'entity:' : 'event:') + ev[2]));

// ---------- curated lanes ----------
// The lane registry: bands and lenses unified. Region lanes and deep time are always
// on; curated lanes toggle via chips and arrive as data (public/data/lanes.json).
export interface LaneMember {
  id: string; name: string; start: number; end: number; type: string; cat: string;
  lvl: number; sharpness: number; note?: string; tags?: string;
  lat?: number; lon?: number; place?: string;
}
export interface LaneDef {
  key: string; label: string; si: number | null;
  kind: 'deep' | 'curated' | 'region';
  default?: boolean; members?: LaneMember[];
}
const BUILTIN_LANES: LaneDef[] = [
  { key: 'MU', label: 'Music', si: 4, kind: 'curated', default: false, members: [] },
  { key: 'SC', label: 'Science & ideas', si: 5, kind: 'curated', default: false, members: [] },
  { key: 'MZ', label: 'Mozart', si: 6, kind: 'curated', default: false, members: [] },
];
export let LANES: LaneDef[] = BUILTIN_LANES.slice();
let lanesApplied = false;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
/**
 * Install the curated lane registry and append every member to EVENTS as a fully
 * populated tuple — slots 6/7 pre-filled (so initData's classifier never touches
 * them), slot 9 = sharpness, slot 10 = the 'lane:KEY:id' node id. Because members
 * live in EVENTS with band = lane key, both timeline projections see them with zero
 * further plumbing. Call AFTER initData().
 */
export function setLanes(json: any) {
  if (lanesApplied) return;
  lanesApplied = true;
  const raw: any[] = (json && json.lanes) || [];
  if (!raw.length) { LANES = BUILTIN_LANES.slice(); return; }
  const KEYFALL: Record<string, [string, string, number | null, boolean]> = {
    arts: ['AR', 'Arts', 4, true], design: ['DS', 'Design', 3, false],
  };
  const seen = new Set<string>();
  const lanes: LaneDef[] = [];
  for (const L of raw) {
    const fall = KEYFALL[L.id] || null;
    const key = String(L.key || (fall ? fall[0] : (L.id || '??').slice(0, 2).toUpperCase())).toUpperCase();
    if (seen.has(key) || ['CO', 'EU', 'ME', 'AS', 'AM'].includes(key)) continue;
    seen.add(key);
    const members: LaneMember[] = ((L.members || []) as any[]).map((m: any) => ({
      id: m.id || slug(m.name),
      name: m.name,
      start: m.start, end: m.end,
      type: m.type === 'spread' ? 'movement' : (m.type || 'movement'),
      cat: m.cat || 'art',
      lvl: clamp(Math.round(m.lvl ?? m.imp ?? 3), 1, 5),
      sharpness: clamp(Number(m.sharpness ?? 0.5), 0, 1),
      note: m.note || '', tags: m.tags || '',
      lat: m.lat, lon: m.lon, place: m.place,
    }));
    lanes.push({
      key, label: L.label || (fall ? fall[1] : key), si: (L.si ?? (fall ? fall[2] : null)),
      kind: 'curated', default: !!(L.default ?? (fall ? fall[3] : false)), members,
    });
  }
  for (const b of BUILTIN_LANES) if (!lanes.some(l => l.key === b.key)) lanes.unshift({ ...b });
  LANES = lanes;
  for (const lane of LANES) {
    for (const m of lane.members || []) {
      EVENTS.push([
        m.start, m.end, m.name, lane.key, m.lvl, m.tags || '', m.cat, m.type,
        (m.lat != null && m.lon != null) ? [m.lat, m.lon, m.place || '', ''] : null,
        m.sharpness, 'lane:' + lane.key + ':' + m.id,
      ]);
    }
  }
  resetCatRanks();                          // lane members are corpus too
}
/** Default sharpness by semantic type; ev9 (slot 9) wins when it is a number. */
export function sharpnessOf(type: string | undefined, ev9: any): number {
  if (typeof ev9 === 'number') return clamp(ev9, 0, 1);
  switch (type) {
    case 'era': return 0.25;
    case 'zone': return 0.85;
    case 'episode': return 0.9;
    case 'life': return 1.0;
    default: return 0.5;
  }
}
// was a module-level const in the prototype; a function here so nothing touches
// `matchMedia` while the client component is being server-rendered.
export const reduceMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const getTip = () => $<HTMLElement>('#tip');
export function showTip(x: number, y: number, html: string) {
  const tip = getTip(); if (!tip) return;
  tip.innerHTML = html; tip.style.display = 'block';
  const r = tip.getBoundingClientRect();
  tip.style.left = clamp(x + 14, 8, innerWidth - r.width - 8) + 'px';
  tip.style.top = clamp(y + 14, 8, innerHeight - r.height - 8) + 'px';
}
export function hideTip() { const tip = getTip(); if (tip) tip.style.display = 'none'; }

/* ── WRITE THE DOM ONLY WHEN IT CHANGES ─────────────────────────────────────
   Things placed from the canvas's geometry every frame (the layer panel's group
   heads and pocket detail) used to re-set the same `hidden`, `aria-*`, `title`
   and text on every paint. An attribute write is a mutation even when the value
   is the same, and this app has `:has()` rules anchored on html, body and
   .tl-app whose arguments name `[hidden]` — so each of those no-op writes
   re-matched the document root and re-styled every panel under it, and the
   next layout read in the paint (drawMast's scrollTop) paid for it
   synchronously. Measured at 390x844 DPR 3, 4x CPU throttle, diagonal one-finger
   pan: 764 forced style recalcs over 120 input frames, ~1.9 s of 7 s. Inline
   style writes need no guard (both engines skip an unchanged declaration).
   TEXT THAT REALLY CHANGES goes into the existing text node (nodeValue): the
   rail's year and range change on every frame of a pan, and `textContent =`
   swaps the child node, which is a structural change those same :has() rules
   re-match on — measured, it was the last root restyle left per pan frame
   (120 of 120 frames → 0).  */
export function setHidden(el: HTMLElement, v: boolean) { if (el.hidden !== v) el.hidden = v; }
export function setAttr(el: Element, name: string, v: string) { if (el.getAttribute(name) !== v) el.setAttribute(name, v); }
/** an inline custom property, written only when it changes (a same-value write still re-styles) */
export function setVar(el: HTMLElement, name: string, v: string) { if (el.style.getPropertyValue(name) !== v) el.style.setProperty(name, v); }
export function setText(el: Element | null, v: string) {
  if (!el || el.textContent === v) return;
  const c = el.firstChild;
  if (v && c && c === el.lastChild && c.nodeType === 3) c.nodeValue = v;
  else el.textContent = v;
}

/** The backing-store scale every 2D canvas uses. CAPPED AT 2: a DPR-3 phone paints 2.25x
 *  the pixels of DPR 2 for text that reads the same at arm's length — measured on the map,
 *  the cap took load TBT 673 -> 250 ms and scrub long tasks 550 -> 119 ms. */
export const MAX_CANVAS_DPR = 2;
export function canvasDpr() {
  const d = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  return Math.min(d, MAX_CANVAS_DPR);
}
export function fitCanvas(cv: HTMLCanvasElement, h: number) {
  const cw = cv.clientWidth || cv.parentElement!.clientWidth; if (!cw) return null;
  const dpr = canvasDpr();
  if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(cw * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + 'px';
  }
  const ctx = cv.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { cw, ch: h, ctx };
}
// year pill drawn at the cursor — "what year am I hovering on".
// THE CORNERS ARE MACHINED, NOT ROUNDED. It was a 10px radius on a 20px box, i.e. a
// stadium — a bubble, and the house language is instrument-like. 3px reads as a tag
// stamped out of metal. Every caller (both timeline projections, flow, connections)
// wants the same tag, so the radius lives here and nothing overrides it.
export function yearPill(ctx: CanvasRenderingContext2D, T: Tokens, x: number, y: number, text: string, accent?: string) {
  ctx.font = fontMono(12, 600);                    // a year is a measurement
  const w = ctx.measureText(text).width + 14;
  ctx.fillStyle = accent || T.accent; ctx.beginPath(); ctx.roundRect(x - w / 2, y, w, 20, 3); ctx.fill();
  ctx.fillStyle = T.bg; ctx.textAlign = 'center'; ctx.fillText(text, x, y + 14); ctx.textAlign = 'left';
}

// ---------- the visual grammar ----------
// si indexes the validated categorical palette. 'reach' was added after a review found
// exploration/migration/colonisation scattered across nature/power/society by four
// independent classifiers — for an atlas, movement across the map is the native verb.
export const CATS = [
  { id: 'power', name: 'Power & states', si: 0 },
  { id: 'war', name: 'War & conflict', si: 7 },
  { id: 'belief', name: 'Ideas & belief', si: 6 },
  { id: 'sci', name: 'Science & tech', si: 2 },
  { id: 'art', name: 'Art & culture', si: 4 },
  { id: 'nature', name: 'Nature & catastrophe', si: 5 },
  { id: 'society', name: 'Society & economy', si: 3 },
  { id: 'reach', name: 'Exploration & movement', si: 1 }];
export const CATBY: Record<string, { id: string; name: string; si: number }> = {}; CATS.forEach(c => { CATBY[c.id] = c; });
export const catColor = (id: string, T: Tokens) => { const c = CATBY[id]; return c ? T.s[c.si] : T.ink2; };
export const TYPES = [
  { id: 'moment', name: 'moment' }, { id: 'episode', name: 'episode' }, { id: 'life', name: 'a life' },
  { id: 'zone', name: 'territory' }, { id: 'era', name: 'era' }];
// fallback classifier so the lab works even before the curated map is merged in
export function guessCat(ev: any[]) {
  const t = (ev[5] + ' ' + ev[2]).toLowerCase();
  if (/war|battle|conquest|siege|invade|invasion|armada|crusade|revolt/.test(t)) return 'war';
  if (/religio|christian|islam|buddh|philosoph|reformation|schism|communism|enlighten/.test(t)) return 'belief';
  if (/science|physics|math|astronom|medicine|technolog|invention|computing|printing|space|internet|dna|electricity/.test(t)) return 'sci';
  if (/music|opera|art|literature|jazz|rock|symphon|mozart|beethoven/.test(t)) return 'art';
  if (/cosmos|life|extinction|plague|pandemic|volcano|earth|human|climate/.test(t)) return 'nature';
  if (/exploration|migration|colony|colonialism|voyage|route/.test(t)) return 'reach';
  if (/trade|economy|slavery|university|law|gold|money|independence/.test(t)) return 'society';
  return 'power';
}

// ---------- point-in-polygon / feature lookup ----------
export function pip(lon: number, lat: number, f: any) {
  if (lon < f.bb[0] || lon > f.bb[2] || lat < f.bb[1] || lat > f.bb[3]) return false;
  let inside = false;
  for (const r of f.rings) {
    const n = r.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = r[2 * i], yi = r[2 * i + 1], xj = r[2 * j], yj = r[2 * j + 1];
      if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi)) inside = !inside;
    }
  }
  return inside;
}
export function featureAt(year: number, lon: number, lat: number) {
  let best: any = null;
  for (const f of (GEO[year] || [])) if (pip(lon, lat, f)) if (!best || f.area < best.area) best = f;
  return best;
}

export const FAMOUS: [RegExp, string][] = [
  [/brit|england|united kingdom/i, '#D585A0'], [/france|french/i, '#5E8FCC'], [/spain|castil|aragon/i, '#D9A441'],
  [/portug/i, '#6FA96B'], [/ottoman|turkey/i, '#C25B4E'], [/russia|soviet|ussr|muscovy/i, '#4F9E8C'],
  [/qing|ming|song|china|chinese|yuan|han |^han$|tang/i, '#D9C25A'], [/mongol/i, '#D98B4A'],
  [/roman|rome/i, '#B05A78'], [/byzant/i, '#8E6FB8'], [/habsburg|austria/i, '#C9B45C'],
  [/united states|usa/i, '#5FA3A8'], [/caliphate|umayyad|abbasid|arab/i, '#4E8F5E'],
  [/persia|achaemenid|safavid|iran/i, '#67A0B8'], [/egypt/i, '#C9A45C'], [/netherlands|dutch/i, '#D98B60'],
  [/denmark|norway|sweden/i, '#7C9BC4'], [/prussia|germany|german/i, '#8FA0A8'], [/japan/i, '#D57F7F'],
  [/mughal|maurya|gupta|india/i, '#B88FC4']];
const sovCache: Record<string, string> = {};
export function sovColor(s: string) {
  if (sovCache[s]) return sovCache[s];
  let c: string | null = null;
  for (const [re, col] of FAMOUS) if (re.test(s)) { c = col; break; }
  if (!c) {
    let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    c = `hsl(${h % 360} ${34 + h % 18}% ${52 + ((h >> 4) % 14)}%)`;
  }
  return sovCache[s] = c;
}

// ---------- tab bridge ----------
// The prototype's gotoTab() clicked a <button>; here the tab lives in React state, so the
// client component hands us a setter and the renderers call it exactly as before.
let _gotoTab: (name: string) => void = () => { };
export function setGotoTab(fn: (name: string) => void) { _gotoTab = fn; }
export function gotoTab(name: string) { _gotoTab(name); }
