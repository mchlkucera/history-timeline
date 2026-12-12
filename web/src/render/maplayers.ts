/* eslint-disable @typescript-eslint/no-explicit-any */
// ================= ①b MAP LAYERS — what else was there, in this year =================
//
// "Can you extend the map so that we have borders … and also people? … Maybe
// ideas? technology?" (owner, 11. 12. 2026). The Map drew one thing: the
// atlas's territories. These are LAYERS ON THAT ONE MAP, not new tabs — chips
// in its corner, any combination, every one following the map's year, zoom
// and pan:
//
//   · STATES — the atlas, exactly as map.ts draws it (on by default; id
//     'borders' so stored choices survive). Named as Flow names its ribbons, so
//     one word means one thing across the app. Off, the land goes one calm
//     neutral and a click on it selects nothing.
//   · PEOPLE — every life in the corpus (LIVES + the curated lanes' `life`
//     members) alive in the reader's year, at the place the corpus ties them
//     to (PLACEMAP / the lane member's lat-lon). Portrait chips, ringed in the
//     person's domain hue.
//   · IDEAS — the movements in belief, thought, the arts and economics under
//     way in that year (lane `movement` members), plus the idea spreads in
//     relations.json (the Renaissance, the Scientific Revolution, the
//     Enlightenment) as soft areas.
//   · TECH & TRADE — relations.json's technology and economy spreads (farming,
//     writing, iron, paper, printing, railways… the Silk Road, the Atlantic
//     trade) as soft areas whose centre and reach are interpolated between the
//     dated footprint samples, plus the technology and medicine lanes'
//     movements.
//
// Nothing here owns the map. map.ts calls paint() once at the end of a
// historical frame (handing over its projection) and asks click() first in its
// click path; everything else — the chips (on the shared region bar), the
// hover tip, the region veil — lives in this file.
import '../styles/maplayers.css';
import {
  EVENTS, POLITIES, SelStore, TimeStore, catColor, clamp, evId, fmtRange, fmtYear, fontUI, hexOklch, hideTip,
  maxChroma, mix, oklchHex, reduceMotion, showTip, textW, tokens, type Tokens,
} from './shared';
import { anyRegionOff, regionOfPolity, regionOn, regionsOff, subscribeRegions, type RegionKey } from './regions';
import { derivedCount, derivedPolity, interiorPoint, polityForFeature } from './subject';
import { mountRegionBar, type RegionBar } from './regionbar';
import { Pop } from './population';
import { Horizon } from './horizon';
import { REL, SPREADCAT } from './relations';
import { drawThumb, onThumbsReady } from './thumbs';
import { SelCard } from './selcard';

export type LayerId = 'borders' | 'pop' | 'horizon' | 'people' | 'ideas' | 'tech';

/** What map.ts hands over: its projection and its paths, nothing more. */
export interface MapHost {
  cv: HTMLCanvasElement;
  tx: number; ty: number; k: number; MW: number; MH: number;
  px(lon: number): number; py(lat: number): number;
  year(): number; deep(): boolean;
  buildPaths(y: number): { f: any; p: Path2D }[];
  landPath(y: number): Path2D | null;
  exactYear(): number;
  screenToLonLat(sx: number, sy: number): number[];
  render(): void;
}

/* WHERE A POINT IS, FOR THE REGION FILTER. A point (a person, a field's heart) is
   filed by a coarse lon/lat cut in the Timeline's lane groups; Oceania rides with the
   Americas, as the polity data files it. LAND IS NEVER CUT THIS WAY: a territory goes
   grey as a whole, by its own polity's region (featureRegion below), so switching
   Europe off greys Europe's states and leaves the rest of the ground untouched. */
export const MAP_REGIONS: readonly RegionKey[] = ['EU', 'ME', 'AS', 'AM'];
export function geoRegion(lon: number, lat: number): RegionKey {
  if (lon < -25 || (lon >= 110 && lat < -8)) return 'AM';
  if (lon < 26) return lat >= 35 ? 'EU' : 'ME';
  if (lon < 60) return lat >= 42.5 ? 'EU' : 'ME';
  if (lon < 63) return lat >= 42.5 ? 'AS' : 'ME';
  return 'AS';
}
/** Is the ground at this point in a region the reader has on? */
export const geoOn = (lon: number, lat: number) => regionOn(geoRegion(lon, lat));

/**
 * A TERRITORY'S REGION IS ITS POLITY'S. The feature resolves to its polity through the
 * same time-gated table a click uses (polityForFeature); the curated record's region
 * wins, then the derived one (the atlas's own names, filed by centroid). A dependency
 * drawn under a far sovereign (British India under the United Kingdom) is filed by
 * its own ground, so Europe off does not grey India. Memoised on the feature, keyed by
 * how much of the derived table has landed.
 */
const _polityRg = new Map<string, RegionKey | null>();
let _polityRgN = -1;
export function featureRegion(f: any, y: number): RegionKey {
  const n = derivedCount() * 100000 + POLITIES.length;
  if (f._rgN === n) return f._rg;
  if (_polityRgN !== n) { _polityRg.clear(); _polityRgN = n; }
  let rg: RegionKey | null = null;
  const own = !f.sov || !f.name || f.sov === f.name;
  if (own) {
    const pid = polityForFeature(f.sov, f.name, y);
    if (pid) {
      if (!_polityRg.has(pid)) {
        const cur = POLITIES.find((p: any) => p && p.id === pid);
        _polityRg.set(pid, regionOfPolity(cur || derivedPolity(pid)));
      }
      rg = _polityRg.get(pid) || null;
    }
  }
  if (!rg || !MAP_REGIONS.includes(rg)) {
    const c = interiorPoint(f) || (f.bb ? [(f.bb[0] + f.bb[2]) / 2, (f.bb[1] + f.bb[3]) / 2] : [0, 0]);
    rg = geoRegion(c[0], c[1]);
  }
  f._rgN = n; f._rg = rg;
  return rg;
}
/** Is this territory in a region the reader has on? */
export const featureOn = (f: any, y: number) => regionOn(featureRegion(f, y));

/* THE PICTURES ON THE FILTER'S CHIPS (regionbar.ts): what each layer draws, at 28×16,
   in the app's own inks (tokens.css), so they turn with the theme. */
const G = '<rect class="tl-pic__ground" width="28" height="16"/>';
const PIC: Record<LayerId, string> = {
  borders: '<rect class="tl-pic__bg" width="28" height="16"/>'
    + '<g stroke="var(--tl-surface)" stroke-width=".9" stroke-linejoin="round">'
    + '<path d="M0 3.5L9 1.5L12 7.5L7 12.5L0 10.5Z" fill="var(--tl-cat-power)" fill-opacity=".8"/>'
    + '<path d="M9 1.5L19.5 0L21 6.5L12 7.5Z" fill="var(--tl-cat-belief)" fill-opacity=".8"/>'
    + '<path d="M12 7.5L21 6.5L28 9.5V16H14L7 12.5Z" fill="var(--tl-cat-society)" fill-opacity=".8"/>'
    + '<path d="M19.5 0H28V9.5L21 6.5Z" fill="var(--tl-cat-sci)" fill-opacity=".8"/></g>',
  pop: G + '<g fill="var(--tl-cat-society)">'
    + '<circle cx="9" cy="8" r="4.5" fill-opacity=".22"/><circle cx="9" cy="8" r="2.6" fill-opacity=".45"/><circle cx="9" cy="8" r="1.2"/>'
    + '<circle cx="20" cy="6" r="3.4" fill-opacity=".25"/><circle cx="20" cy="6" r="1.5" fill-opacity=".6"/>'
    + '<circle cx="18" cy="12.5" r="1.1" fill-opacity=".5"/><circle cx="4" cy="13" r=".9" fill-opacity=".45"/><circle cx="24.5" cy="12" r=".9" fill-opacity=".4"/><circle cx="14" cy="3" r=".8" fill-opacity=".45"/></g>',
  horizon: G + '<g fill="none" stroke="var(--tl-cat-reach)" stroke-width=".9">'
    + '<path d="M1 14.5h26"/><path d="M10.5 14.5a3.5 3.5 0 0 1 7 0" />'
    + '<path d="M6.5 14.5a7.5 7.5 0 0 1 15 0" stroke-dasharray="1.6 1.2"/><path d="M2.5 14.5a11.5 11.5 0 0 1 23 0" stroke-dasharray="1.6 1.2" stroke-opacity=".6"/></g>'
    + '<circle cx="14" cy="14.5" r="1.3" fill="var(--tl-ink)"/>',
  people: G + '<g stroke="var(--tl-surface)" stroke-width="1">'
    + '<circle cx="7" cy="9" r="3" fill="var(--tl-cat-art)"/><circle cx="16" cy="5.5" r="3" fill="var(--tl-cat-power)"/><circle cx="21.5" cy="11" r="3" fill="var(--tl-cat-sci)"/></g>'
    + '<g fill="var(--tl-surface)" fill-opacity=".85"><circle cx="7" cy="8.2" r="1"/><circle cx="16" cy="4.7" r="1"/><circle cx="21.5" cy="10.2" r="1"/></g>',
  ideas: G + '<g>'
    + '<ellipse cx="9" cy="8" rx="7" ry="5.5" fill="var(--tl-cat-belief)" fill-opacity=".35"/>'
    + '<ellipse cx="18" cy="6" rx="6" ry="4.5" fill="var(--tl-cat-art)" fill-opacity=".35"/>'
    + '<ellipse cx="19" cy="11.5" rx="7" ry="4" fill="var(--tl-cat-society)" fill-opacity=".3"/></g>',
  tech: G + '<g fill="none" stroke="var(--tl-cat-sci)" stroke-width="1" stroke-linecap="round">'
    + '<path d="M3 12C8 4 15 13 25 4"/><path d="M5 4.5C10 7 16 8 23 13" stroke-dasharray="1.8 1.2" stroke-opacity=".7"/></g>'
    + '<g fill="var(--tl-cat-sci)"><circle cx="3" cy="12" r="1.4"/><circle cx="25" cy="4" r="1.4"/><circle cx="5" cy="4.5" r="1.1"/><circle cx="23" cy="13" r="1.1"/></g>',
};
interface Dim { cw: number; ch: number; s0: number }

const LAYERS: { id: LayerId; label: string; title: string; sw: string }[] = [
  { id: 'borders', label: 'States', sw: 'var(--tl-cat-power)', title: 'States — empires, kingdoms and the lands of peoples, from the atlas' },
  { id: 'pop', label: 'Habitation', sw: 'var(--tl-cat-society)', title: 'Habitation — where people lived, as a modelled density wash' },
  { id: 'horizon', label: 'News reach', sw: 'var(--tl-cat-reach)', title: 'News reach — how far news from a city had travelled by this date' },
  { id: 'people', label: 'People', sw: 'var(--tl-ink-2)', title: 'People — who was alive in this year, where they lived and worked' },
  { id: 'ideas', label: 'Ideas', sw: 'var(--tl-cat-belief)', title: 'Ideas — movements in belief, thought and the arts under way in this year' },
  { id: 'tech', label: 'Tech & trade', sw: 'var(--tl-cat-sci)', title: 'Tech & trade — how far key technologies and trade had spread by this year' },
];
const KEY = 'tl-map-layers';
const DEFAULT: Record<LayerId, boolean> = { borders: true, pop: false, horizon: false, people: false, ideas: false, tech: false };
/** The two layers that colour the whole land. One at a time: two washes over each other read as mud. */
const WASHES: LayerId[] = ['pop', 'horizon'];

interface Item {
  id: string; kind: 'person' | 'idea' | 'spread'; layer: LayerId;
  name: string; label: string; lat: number; lon: number; place: string;
  start: number; end: number; cat: string; lvl: number;
  r?: number; a?: number;                       // spreads: reach in km, intensity 0–1
  fp?: { year: number; lat: number; lon: number; radius: number; intensity: number }[];
}
interface Hit { id: string; b: number[]; it?: Item; tip?: string; act?: (at: DOMRect) => void }

/* ---------------------------------------------------------------------------
   WHAT IS THERE IN A YEAR — one pass over the corpus, cached per year.

   ~700 tuples and 20 spreads: a few hundred microseconds, but a pan repaints
   sixty times a second, so the answer is memoised per (year, corpus size).
   The corpus size is in the key because EVENTS grows twice at boot (datasets,
   then lanes) and relations arrive on their own: a year asked before they land
   must not be remembered as empty.
--------------------------------------------------------------------------- */
const _items = new Map<string, Item[]>();
const shortName = (s: string) => s.replace(/\s*\([^)]*\)\s*$/, '').trim();

function laneOf(id: string): string | null { const m = /^lane:([A-Z]{2}):/.exec(id); return m ? m[1] : null; }

/** Where a spread stood in a year: its dated footprint samples, interpolated. */
function footAt(fp: { year: number; lat: number; lon: number; radius: number; intensity: number }[], y: number) {
  if (y <= fp[0].year) return fp[0];
  for (let i = 1; i < fp.length; i++) {
    const q = fp[i];
    if (y <= q.year) {
      const p = fp[i - 1], t = (y - p.year) / ((q.year - p.year) || 1);
      return {
        year: y, lat: p.lat + (q.lat - p.lat) * t, lon: p.lon + (q.lon - p.lon) * t,
        radius: p.radius + (q.radius - p.radius) * t, intensity: p.intensity + (q.intensity - p.intensity) * t,
      };
    }
  }
  return fp[fp.length - 1];
}

function itemsAt(year: number): Item[] {
  const key = `${year}|${EVENTS.length}|${REL.spreads.length}`;
  const hit = _items.get(key); if (hit) return hit;
  const out: Item[] = [];
  for (const ev of EVENTS) {
    const t = ev[7], pl = ev[8];
    if (t !== 'life' && t !== 'movement') continue;
    if (!pl || !Number.isFinite(pl[0]) || !Number.isFinite(pl[1])) continue;
    const s = ev[0], e = ev[1] || ev[0];
    if (year < s || year > e) continue;
    const id = evId(ev), cat = ev[6] || 'power';
    let layer: LayerId | null = null;
    if (t === 'life') layer = 'people';
    else {
      const ln = laneOf(id);
      if (ln === 'TE' || ln === 'MD' || cat === 'sci') layer = 'tech';
      else if (cat === 'belief' || cat === 'art' || cat === 'society') layer = 'ideas';
    }
    if (!layer) continue;
    out.push({
      id, kind: t === 'life' ? 'person' : 'idea', layer, name: ev[2], label: shortName(ev[2]),
      lat: pl[0], lon: pl[1], place: pl[2] || '', start: s, end: e, cat, lvl: ev[4] || 3,
    });
  }
  for (const sp of REL.spreads) {
    const fp = sp.footprint;
    if (!fp || !fp.length || year < sp.start || year > sp.end) continue;
    const f = footAt(fp, year);
    if (!Number.isFinite(f.lat) || !Number.isFinite(f.lon)) continue;
    out.push({
      id: 'spread:' + sp.id, kind: 'spread',
      layer: sp.kind === 'technology' || sp.kind === 'economy' ? 'tech' : 'ideas',
      name: sp.name, label: shortName(sp.name), lat: f.lat, lon: f.lon, place: '',
      start: sp.start, end: sp.end, cat: SPREADCAT[sp.kind] || 'society', lvl: 2,
      r: f.radius, a: clamp(f.intensity, 0, 1), fp,
    });
  }
  // most important first: the level the timeline's zoom already ranks by
  out.sort((a, b) => a.lvl - b.lvl || (b.end - b.start) - (a.end - a.start));
  if (_items.size > 48) _items.clear();
  _items.set(key, out);
  return out;
}

/* ---------------------------------------------------------------------------
   WHO GETS A FACE AT THIS ZOOM. "If I'm zoomed out just showing the few core
   ones that shaped the world, as I zoom in more are shown" (owner, 12. 12. 2026).

   THE SCORE — lower is more important; the corpus's `lvl` (1..5) is coarse (of
   121 lives, 81 are 3 or 4), so it is refined, never overruled:
     · lvl                      the importance the Timeline already ranks by
     · −0.6 on the spine        a life from the hand-curated corpus (LIVES /
                                events.ts) outranks one from a specialist lane
                                (Design, Film…) at the same level
     · +0…1 before their prime  a person under 25 in the shown year has not
                                shaped anything yet: +1 at birth, 0 from 25 on —
                                Hitchcock aged one does not take Tolstoy's place
     · id                       a fixed tiebreak, so equal scores never trade places
   No picture or note term: every lane member has a note, and the portrait
   manifest lands after the first paint, which would reshuffle the names once.

   THE GATE — two thresholds that both drop as the reader zooms in (k = the
   map's zoom, 1 = the whole world):
     · score ≤ 3 + 1.2·log2 k   at the world view only the lvl-2/3 lives pass;
                                at ×2 the adult lvl 4s, at ×5 everyone
     · rank < base · k          base 4..8 by the canvas's area, so a phone shows
                                ~4 and a desktop ~7 world-shapers; the budget
                                grows with the zoom. Linear, not with the area
                                seen (k²): the lives crowd into Europe, and k^1.5
                                put 28 faces on a ×3 Europe in 1900
   Both depend on the year and the zoom only, never on the pan: panning at one
   zoom shows the same people. The two gates give each person the zoom at which
   they come in; one already shown stays until the zoom falls 15% below it
   (hysteresis), so a pinch hovering on a boundary does not flicker. Label collision decides the rest, in score order: the more
   important wins.
--------------------------------------------------------------------------- */
/** A person's chip as last placed, relative to their place, so it can fade out where it stood. */
interface PFade { a: number; it: Item; dx: number; dy: number; lxo: number; side: 1 | -1 | 0; w: number; D: number }
function personScore(it: Item, year: number): number {
  const spine = it.id.startsWith('lane:') ? 0 : 0.6;
  const age = year - it.start;
  return it.lvl - spine + (age < 25 ? (25 - Math.max(0, age)) / 25 : 0);
}
// read-only diagnostic, like mapnav's window.__mapnav: who has a face on the last paint
if (typeof window !== 'undefined') {
  (window as any).__mapPeople = () => MapLayers._hits.filter(h => h.it?.kind === 'person').map(h => h.it!.label);
}

/** '#rrggbb' at an alpha, for gradient stops. */
function rgba(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return `rgba(128,128,128,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** `t` cut with an ellipsis to fit `w` px in the context's current font. */
function fitText(ctx: CanvasRenderingContext2D, t: string, w: number): string {
  if (ctx.measureText(t).width <= w) return t;
  while (t.length > 1 && ctx.measureText(t + '…').width > w) t = t.slice(0, -1);
  return t.trimEnd() + '…';
}

/** The land with no borders on it: the atlas's own "nobody named" ground
 *  (map.ts TINT.neutral, NEUTRAL_C), so switching Borders off reads as the same
 *  world with the claims lifted, not as a different map. */
export function plainLand(T: Tokens, light: boolean): string {
  const h = hexOklch(T.sea)[2], L = light ? 0.83 : 0.375;
  return oklchHex(L, Math.min(0.010, maxChroma(L, h) * 0.97), h);
}

/* ---------------------------------------------------------------------------
   IDEAS AND TECH AS SPREADING FIELDS. Each idea or technology is a soft glow
   from where it started, growing over the years it was under way: a spread
   follows its dated footprint (and keeps a fainter trail where it had already
   been), a movement grows from its one place. Colour per item from one calm
   palette, so neighbours tell apart; overlaps simply blend.

   Drawn in WORLD units to an offscreen canvas, rebuilt only when the year or
   the set changes: a pan or a zoom is one drawImage.
--------------------------------------------------------------------------- */
interface Field { it: Item; x: number; y: number; r: number; sx: number; col: string; a: number; trail: number[][] }
const FIELD_HUES = [28, 62, 100, 148, 186, 220, 256, 290, 322, 352];
const hashOf = (t: string) => { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619) >>> 0; return h; };
function fieldColor(id: string, light: boolean, hi = hashOf(id) % FIELD_HUES.length): string {
  // a step deeper and more saturated than before (owner, 12. 12. 2026: "very hard
  // to see"): on the pale light ground a 0.64 wash read as grey
  const h = FIELD_HUES[hi % FIELD_HUES.length], L = light ? 0.60 : 0.74;
  return oklchHex(L, Math.min(0.15, maxChroma(L, h) * 0.95), h);
}
const FQ = 1.25;                                   // offscreen pixels per world unit
const FK = 1.6;                                    // alpha headroom: faint wide fields band in 8 bits
let _fcv: { cv: HTMLCanvasElement; key: string; fields: Field[] } | null = null;
/** Habitation clipped to the land, in world units: a pan redraws one image, not a clip */
let _pcv: { cv: HTMLCanvasElement; key: string } | null = null;
let _ftmp: HTMLCanvasElement | null = null;
let _fmask: HTMLCanvasElement | null = null;
/** How strongly the field picture is laid on the land: the modest contrast bump
 *  that came with the land clip (the sea no longer takes a share of the wash). */
const FIELD_GAIN = 1.45;
/** How far past the coast a field may reach, in degrees: a thin allowance so a
 *  port's glow does not stop dead at the waterline. */
const COAST_DEG = 0.2;

/* THE FIELD STYLES. One function per look, each painting every field into a
   world-unit canvas (already scaled by FQ). paintFields owns everything around
   it — the cache, the land clip, the blur, the key — so a new look (from the
   design variants the owner is choosing between) is one more function here and
   one line in FIELD_STYLE. Alpha is in FK headroom units: drawn at 1/FK later. */
type FieldStyle = (g: CanvasRenderingContext2D, fields: Field[]) => void;

/** GLOW: a few overlapping soft lobes per field, an organic edge seeded per item;
 *  a spread's earlier footprint stays as a fainter trail. */
const glowStyle: FieldStyle = (g, fields) => {
  const blob = (x: number, y: number, r: number, sx: number, col: string, a: number, seed: number) => {
    g.save(); g.translate(x, y); g.scale(sx, 1);
    const lobes: number[][] = [[0, 0, r * 0.85, a]];
    for (let i = 0; i < 5; i++) {
      const t = (seed % 628) / 100 + i * 1.2566, rnd = ((seed >>> (i * 3)) & 7) / 7;
      lobes.push([Math.cos(t) * r * 0.42, Math.sin(t) * r * 0.42, r * (0.48 + 0.25 * rnd), a * 0.55]);
    }
    for (const [ox, oy, rr, aa] of lobes) {
      const gr = g.createRadialGradient(ox, oy, 0, ox, oy, rr);
      const ak = Math.min(1, aa * FK);
      gr.addColorStop(0, rgba(col, ak)); gr.addColorStop(0.45, rgba(col, ak * 0.7)); gr.addColorStop(1, rgba(col, 0));
      g.fillStyle = gr; g.fillRect(ox - rr, oy - rr, rr * 2, rr * 2);
    }
    g.restore();
  };
  for (const f of fields) {
    const seed = hashOf(f.it.id);
    for (const [x, y, r, sx] of f.trail) blob(x, y, Math.max(r, 1.5), sx, f.col, f.a * 0.3, seed);
    blob(f.x, f.y, Math.max(f.r, 1.5), f.sx, f.col, f.a, seed);
  }
};
/** The look in use. Swap here. */
const FIELD_STYLE: FieldStyle = glowStyle;

/** What the Ideas / Tech & trade key calls the fields, and its ⓘ line. */
const FIELD_WHAT: Record<'ideas' | 'tech' | 'both', [string, string]> = {
  tech: ['Tech & trade', 'Where each technology began and how far it had spread by this year. Modelled.'],
  ideas: ['Ideas', 'Where each idea began and how far it had spread by this year. Modelled.'],
  both: ['Ideas, tech & trade', 'Where each idea and technology began and how far it had spread by this year. Modelled.'],
};
/** The key card: at most this wide, this many entries, this far in from the right
 *  (population.ts LEGEND_R, so it lines up with Habitation's and clears the zoom buttons). */
const KEY_W = 220, KEY_N = 6, KEY_R = 58;

export const MapLayers = {
  on: { ...DEFAULT } as Record<LayerId, boolean>,
  host: null as MapHost | null,
  _hits: [] as Hit[],
  /** hits from the washes (Horizon's cities and news), drawn under the marks */
  _under: [] as Hit[],
  _heat: null as ReturnType<typeof Pop.heatLayer>,
  /** the Ideas/Tech fields on the last paint, in world units */
  _fields: [] as Field[],
  _fs: 1,
  /** The wash that is on, if any. Under one, map.ts draws States as outlines. */
  wash(): LayerId | null { return this.host?.deep() ? null : WASHES.find(w => this.on[w]) || null; },
  _bar: null as RegionBar | null,
  _cursor: false,
  _loaded: false,
  /** People past the zoom gate on the last paint (personScore): the hysteresis memory */
  _pIn: new Set<string>(),
  /** Each person's fade, 0..1, and where their chip last stood relative to its place */
  _pFade: new Map<string, PFade>(),
  _pT: 0,
  _pRaf: 0,

  load() {
    if (this._loaded) return;
    this._loaded = true;
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
      if (raw) {
        const p = JSON.parse(raw);
        for (const L of LAYERS) if (typeof p[L.id] === 'boolean') this.on[L.id] = p[L.id];
      }
    } catch { /* defaults */ }
  },
  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.on)); } catch { /* session only */ }
  },
  set(id: LayerId, v: boolean) {
    this.load();                                     // a redirect may set one before the first paint
    this.on[id] = v;
    if (v && WASHES.includes(id)) for (const w of WASHES) if (w !== id) this.on[w] = false;
    this.save();
    this.syncChips();
    if (!v && !this.on.borders) hideTip();
    this.host?.render();
  },

  /** First paint: the chips, the hover and the repaint hooks — once per canvas. */
  bind(host: MapHost) {
    if (this.host === host && this._bar) return;
    this.host = host;
    this.load();
    const bar = document.getElementById('topFilter');
    if (bar && !this._bar) {
      // THE TOP BAR'S TWO DROPDOWNS: Regions ⌄ and Layers ⌄ (regionbar.ts, Lab.tsx #topFilter)
      this._bar = mountRegionBar(bar, {
        views: ['map'], regions: MAP_REGIONS, label: 'What the map shows', title: 'Map',
        extra: LAYERS.map(L => ({
          key: L.id, label: L.label, title: L.title, pic: PIC[L.id],
          pressed: () => this.on[L.id], toggle: () => this.set(L.id, !this.on[L.id]),
        })),
      });
      subscribeRegions(() => { if (host.cv.clientWidth) host.render(); });
    }
    host.cv.addEventListener('pointermove', e => this.onMove(e));
    TimeStore.subscribe(() => this.syncDeep());
    onThumbsReady(() => { if (this.on.people && host.cv.clientWidth && !host.deep()) host.render(); });
    this.syncDeep();
  },
  syncChips() { this._bar?.sync(); },
  /** Before history there is nothing to layer and no region to filter: the bar steps aside. */
  syncDeep() {
    if (this._bar && this.host) {
      const deep = this.host.deep();
      this._bar.setOff(deep);
    }
  },

  /**
   * Called by WorldMap.paint() at the end of a historical frame, with the world
   * transform already popped: everything here is drawn in CSS pixels, so a dot
   * is the same size at every zoom and a name never scales into a smear.
   */
  paint(ctx: CanvasRenderingContext2D, host: MapHost, dim: Dim) {
    try { this.bind(host); this._paint(ctx, host, dim); } catch (e) { console.error(e); }
  },
  _paint(ctx: CanvasRenderingContext2D, host: MapHost, dim: Dim) {
    this._hits = [];
    this.syncDeep();
    if (host.deep()) return;
    if (!this.on.people) { this._pIn.clear(); this._pFade.clear(); }
    const T = tokens();
    const { cw, ch, s0 } = dim, s = host.k * s0;
    const year = TimeStore.year;
    const all = itemsAt(year);
    ctx.save();
    const sel = SelStore.id;
    // the selected thing is shown even with its layer off — "where is it" is
    // the one question a selection always gets answered on a map; a region the
    // reader switched off keeps its marks off, unless one is that selection
    const items = all.filter(it => (this.on[it.layer] && (it.kind !== 'person' || geoOn(it.lon, it.lat))) || it.id === sel);
    if (!items.length && !this._fields.length) { ctx.restore(); return; }
    const X = (lon: number) => host.tx + s * host.px(lon);
    const Y = (lat: number) => host.ty + s * host.py(lat);

    // ── 1. FIELDS are painted under the names (paintUnder); here only their names ──
    const areas = this._fields.filter(f => f.it.kind === 'spread' || f.it.kind === 'idea')
      .sort((p, q) => q.a * q.r - p.a * p.r).map(f => f.it);
    const fieldOf = new Map(this._fields.map(f => [f.it.id, f]));

    // ── 2. MARKS: collision-avoided, capped by importance, on screen only ──────
    const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
    const area = cw * ch;
    const capPeople = clamp(Math.round(area / 30000), 6, 32);
    const capNames = clamp(Math.round(area / 120000), 2, 10);
    const placed: number[][] = [];
    // the territory names already on the frame are SOFT obstacles: a mark
    // avoids them if it can, and sits over one only when there is no room
    const soft: number[][] = [];
    if (this.on.borders) {
      for (const h of ((host as any)._lbl || []) as { b: number[] }[]) {
        soft.push([host.tx + s * h.b[0], host.ty + s * h.b[1], host.tx + s * h.b[2], host.ty + s * h.b[3]]);
      }
    }
    const pad = 4;
    const free = (b: number[], hard: boolean) => {
      if (b[0] < pad || b[1] < pad || b[2] > cw - pad || b[3] > ch - pad) return false;
      for (const o of placed) if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) return false;
      if (hard) for (const o of soft) if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) return false;
      return true;
    };
    const ringAt = (r: number, n: number) => {
      const out: number[][] = [];
      for (let i = 0; i < n; i++) { const t = -Math.PI / 4 + i * Math.PI * 2 / n; out.push([Math.cos(t) * r, Math.sin(t) * r]); }
      return out;
    };

    // An idea's name is ITALIC and in its domain's ink: on a map full of
    // upright territory names it must not read as one more place.
    const fontP = fontUI(11.5, 600), fontS = 'italic ' + fontUI(12, 600);
    ctx.textBaseline = 'middle';

    type Plan = { it: Item; ax: number; ay: number; cx: number; cy: number; D: number; lx: number; side: 1 | -1 | 0; w: number };
    const plans: Plan[] = [];

    // fields: the name at the centre of the glow, the biggest first, a handful only
    let nNames = 0;
    for (const it of areas) {
      if ((nNames >= capNames || fieldOf.get(it.id)!.a < 0.1) && it.id !== sel) continue;
      const fl = fieldOf.get(it.id)!;
      const x = host.tx + s * fl.x, y = host.ty + s * fl.y;
      if (x < 0 || x > cw || y < 0 || y > ch) continue;
      nNames++;
      ctx.font = fontS;
      const w = textW(ctx, it.label, fontS);
      let done = false;
      // a field's name never sits on a state's name: the field itself still shows, unnamed
      for (const hard of it.id === sel ? [true, false] : [true]) {
        for (const [dx, dy] of [[0, 0], [0, -16], [0, 16], [0, -32], [0, 32], [0, -48], [0, 48]]) {
          const b = [x + dx - w / 2 - 3, y + dy - 9, x + dx + w / 2 + 3, y + dy + 9];
          if (free(b, hard)) { placed.push(b); plans.push({ it, ax: x, ay: y, cx: x + dx, cy: y + dy, D: 0, lx: x + dx, side: 0, w }); done = true; break; }
        }
        if (done) break;
      }
    }

    const placeMark = (it: Item, D: number, font: string, cap: { n: number; max: number }) => {
      if (cap.n >= cap.max && it.id !== sel) return;
      const ax = X(it.lon), ay = Y(it.lat);
      if (ax < 0 || ax > cw || ay < 0 || ay > ch) return;
      ctx.font = font;
      const w = textW(ctx, it.label, font);
      const r = D / 2 + 2;
      const cands = [[0, 0], ...ringAt(D + 4, 8), ...ringAt(2 * D + 8, 12)];
      for (const hard of [true, false]) {
        for (const [dx, dy] of cands) {
          const cx = ax + dx, cy = ay + dy;
          const mark = [cx - r, cy - r, cx + r, cy + r];
          if (!free(mark, hard)) continue;
          for (const side of [1, -1] as const) {
            const lx = side > 0 ? cx + r + 3 : cx - r - 3 - w;
            const lab = [lx - 2, cy - 8, lx + w + 2, cy + 8];
            if (!free(lab, hard)) continue;
            placed.push(mark, lab);
            plans.push({ it, ax, ay, cx, cy, D, lx, side, w });
            cap.n++;
            return;
          }
        }
      }
      // no room for a name anywhere near: the mark alone, if it fits where it stands
      const mark = [ax - r, ay - r, ax + r, ay + r];
      if (free(mark, false)) { placed.push(mark); plans.push({ it, ax, ay, cx: ax, cy: ay, D, lx: ax, side: 0, w: 0 }); cap.n++; }
    };
    const capP = { n: 0, max: capPeople };
    // the zoom gate (personScore): who is eligible at this zoom, most important first
    const kz = Math.max(1, host.k), base = clamp(Math.round(area / 170000), 4, 8);
    const ranked = items.filter(it => it.kind === 'person')
      .map(it => ({ it, sc: personScore(it, year) }))
      .sort((p, q) => p.sc - q.sc || (p.it.id < q.it.id ? -1 : p.it.id > q.it.id ? 1 : 0));
    const pIn = new Set<string>();
    ranked.forEach(({ it, sc }, i) => {
      // the zoom at which this person earns a face: both gates passed
      const kIn = Math.max(1, Math.pow(2, (sc - 3) / 1.2), (i + 1) / base);
      if (it.id === sel || kz >= kIn || (this._pIn.has(it.id) && kz >= kIn / 1.15)) pIn.add(it.id);
    });
    this._pIn = pIn;
    const people = ranked.filter(p => pIn.has(p.it.id)).map(p => p.it);
    const selIt = items.find(it => it.id === sel && it.kind === 'person');
    if (selIt) placeMark(selIt, coarse ? 22 : 20, fontP, capP);
    for (const it of people) if (it !== selIt) placeMark(it, coarse ? 22 : 20, fontP, capP);

    // FADES: a face that enters or leaves the gate (or loses its room) fades over
    // ~0.2 s instead of popping; one that leaves keeps its last spot while it goes
    const now = performance.now();
    const step = reduceMotion() ? 1 : Math.min(now - (this._pT || now - 34), 34) / 220;
    this._pT = now;
    const fadeOf = new Map<string, number>();
    for (const p of plans) {
      if (p.it.kind !== 'person') continue;
      const id = p.it.id, f = this._pFade.get(id);
      const a = id === sel ? 1 : Math.min(1, (f ? f.a : 0) + step);
      this._pFade.set(id, { a, it: p.it, dx: p.cx - p.ax, dy: p.cy - p.ay, lxo: p.lx - p.ax, side: p.side, w: p.w, D: p.D });
      fadeOf.set(id, a);
    }
    let moving = false;
    const ghosts: Plan[] = [];
    for (const [id, f] of this._pFade) {
      if (fadeOf.has(id)) { if (f.a < 1) moving = true; continue; }
      f.a -= step;
      if (f.a <= 0) { this._pFade.delete(id); continue; }
      moving = true;
      const ax = X(f.it.lon), ay = Y(f.it.lat);
      ghosts.push({ it: f.it, ax, ay, cx: ax + f.dx, cy: ay + f.dy, D: f.D, lx: ax + f.lxo, side: f.side, w: f.w });
      fadeOf.set(id, f.a);
    }
    if (moving && !this._pRaf && typeof requestAnimationFrame !== 'undefined') {
      this._pRaf = requestAnimationFrame(() => { this._pRaf = 0; if (host.cv.clientWidth && !host.deep()) host.render(); });
    }
    const ghostSet = new Set(ghosts);
    const drawList = ghosts.length ? [...ghosts, ...plans] : plans;

    // ── 3. DRAW, back to front: leaders, marks, names ───────────────────────
    const halo = (text: string, x: number, y: number, ink: string, fa = 1) => {
      ctx.lineJoin = 'round';
      // an opaque halo: when there was no room but over an atlas name, the
      // mark's name has to read cleanly on top of it, not tangled through it
      ctx.lineWidth = 3.6; ctx.strokeStyle = T.bg; ctx.globalAlpha = fa;
      ctx.strokeText(text, x, y);
      ctx.globalAlpha = fa; ctx.fillStyle = ink;
      ctx.fillText(text, x, y);
    };
    for (const p of drawList) {
      if (p.D && (p.cx !== p.ax || p.cy !== p.ay)) {
        const hue = catColor(p.it.cat, T), fa = fadeOf.get(p.it.id) ?? 1;
        ctx.globalAlpha = 0.7 * fa; ctx.strokeStyle = T.ink2; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(p.ax, p.ay); ctx.lineTo(p.cx, p.cy); ctx.stroke();
        ctx.globalAlpha = fa; ctx.fillStyle = hue;
        ctx.beginPath(); ctx.arc(p.ax, p.ay, 2.4, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 1; ctx.strokeStyle = T.bg; ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    for (const p of drawList) {
      const it = p.it, on = it.id === sel, hue = catColor(it.cat, T);
      if (it.kind !== 'person') {
        const fl = fieldOf.get(it.id);
        ctx.font = fontS; ctx.textAlign = 'center';
        halo(it.label, p.cx, p.cy, mix(fl ? fl.col : hue, T.ink, 0.62));   // the name reads first, the hue second
        if (on) { ctx.fillStyle = T.ink; ctx.fillRect(p.cx - p.w / 2, p.cy + 8, p.w, 1.5); }
        this._hits.push({ id: it.id, b: [p.cx - p.w / 2 - 3, p.cy - 9, p.cx + p.w / 2 + 3, p.cy + 9], it });
        continue;
      }
      const r = p.D / 2, fa = fadeOf.get(it.id) ?? 1;
      ctx.globalAlpha = fa;
      {
        ctx.fillStyle = T.bg;
        ctx.beginPath(); ctx.arc(p.cx, p.cy, r + 2.5, 0, Math.PI * 2); ctx.fill();
        // the domain hue goes down first: a portrait covers it, and the
        // fallback glyph thumbs.ts draws for a missing one is white — on the
        // bare ground it would vanish
        ctx.fillStyle = hue;
        ctx.beginPath(); ctx.arc(p.cx, p.cy, r, 0, Math.PI * 2); ctx.fill();
        if (!drawThumb(ctx, it.id, p.cx - r, p.cy - r, p.D, r)) {
          ctx.fillStyle = '#fff'; ctx.font = fontUI(10, 700); ctx.textAlign = 'center';
          ctx.fillText(it.label.charAt(0), p.cx, p.cy + 0.5);
        }
        ctx.lineWidth = on ? 2.6 : 1.8; ctx.strokeStyle = on ? T.ink : hue;
        ctx.beginPath(); ctx.arc(p.cx, p.cy, r + 0.5, 0, Math.PI * 2); ctx.stroke();
      }
      let b = [p.cx - r - 3, p.cy - r - 3, p.cx + r + 3, p.cy + r + 3];
      if (p.side) {
        ctx.font = fontP; ctx.textAlign = 'left';
        halo(it.label, p.lx, p.cy, T.ink, fa);
        if (on) { ctx.fillStyle = T.ink; ctx.fillRect(p.lx, p.cy + 7.5, p.w, 1.5); }
        b = [Math.min(b[0], p.lx - 2), b[1], Math.max(b[2], p.lx + p.w + 2), b[3]];
      }
      ctx.globalAlpha = 1;
      if (!ghostSet.has(p)) this._hits.push({ id: it.id, b, it });
    }
    ctx.restore();
  },

  /** STATES OFF, or under a wash: one ground for all the land, with a soft coast.
   *  Called by map.ts with the world transform up (`s` = world-to-screen scale). */
  paintLand(ctx: CanvasRenderingContext2D, land: Path2D, s: number, T: Tokens, light: boolean) {
    const fill = plainLand(T, light);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.2 / s; ctx.strokeStyle = mix(T.sea, fill, 0.45); ctx.stroke(land);
    ctx.fillStyle = fill; ctx.fill(land);
  },

  /** THE GREY OF A SWITCHED-OFF REGION's land: the plain ground, a step toward the sea. */
  offFill(T: Tokens, light: boolean): string { return mix(plainLand(T, light), T.sea, 0.25); },

  /** THE REGIONS SWITCHED OFF GO GREY, NOT AWAY — state by state, never by a box. With
   *  States drawn, map.ts greys them in its own fill pass; this is the veil for the
   *  other grounds (States off, or under a wash): each off territory's own shape, with
   *  its edge faintly kept so the shapes still read. World transform up. */
  veil(ctx: CanvasRenderingContext2D, paths: { f: any; p: Path2D }[], y: number, s: number, T: Tokens, light: boolean, edges: boolean) {
    if (!anyRegionOff(MAP_REGIONS) || !paths.length) return;
    const fill = this.offFill(T, light);
    ctx.save();
    for (const { f, p } of paths) {
      if (featureOn(f, y)) continue;
      ctx.globalAlpha = 0.9; ctx.fillStyle = fill; ctx.fill(p, 'evenodd');
      if (edges) { ctx.globalAlpha = 0.3; ctx.lineWidth = 0.7 / s; ctx.strokeStyle = T.stroke; ctx.stroke(p); }
    }
    ctx.restore();
  },

  hitAt(x: number, y: number, slop = 4): Hit | null {
    // last drawn is on top; the marks over the washes
    for (const hs of [this._hits, this._under]) {
      for (let i = hs.length - 1; i >= 0; i--) {
        const h = hs[i];
        if (x >= h.b[0] - slop && x <= h.b[2] + slop && y >= h.b[1] - slop && y <= h.b[3] + slop) return h;
      }
    }
    return null;
  },

  /**
   * map.ts asks this FIRST on a click. A mark selects its record, through the
   * same SelCard.select every view uses, so the card opens beside the click.
   * With Borders off, the land under the click is not a choice the map is
   * showing, so a click that misses every mark clears — like open ocean.
   */
  click(host: MapHost, e: { clientX: number; clientY: number }): boolean {
    if (host.deep()) return false;
    const r = host.cv.getBoundingClientRect();
    const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
    const fl = this.fieldAt(e.clientX - r.left, e.clientY - r.top);
    const h = this.hitAt(e.clientX - r.left, e.clientY - r.top, coarse ? 10 : 4) || (fl ? { id: fl.it.id, b: [], it: fl.it } : null);
    if (h) {
      const it = h.it!;
      const rect = new DOMRect(e.clientX - 7, e.clientY - 7, 14, 14);
      if (h.act) { h.act(rect); return true; }
      SelCard.select(it.id, rect, it.kind === 'spread' ? null : { lon: it.lon, lat: it.lat, label: it.place || it.name });
      return true;
    }
    if (!this.on.borders) { SelCard.select(null, null); return true; }
    return false;
  },

  onMove(e: PointerEvent) {
    const host = this.host; if (!host) return;
    if (e.pointerType !== 'mouse' || e.buttons) return;
    if (host.deep()) { if (this._cursor) { host.cv.style.cursor = ''; this._cursor = false; } return; }
    const r = host.cv.getBoundingClientRect();
    const fl = this.fieldAt(e.clientX - r.left, e.clientY - r.top);
    const h = this.hitAt(e.clientX - r.left, e.clientY - r.top) || (fl ? { id: fl.it.id, b: [], it: fl.it } : null);
    if (h) {
      if (h.tip) showTip(e.clientX, e.clientY, h.tip);
      else {
        const it = h.it!;
        const when = it.kind !== 'person' ? `${fmtRange(it.start, it.end)} · reach about ${Math.round(it.r! / 100) * 100} km here`
          : fmtRange(it.start, it.end);
        const where = it.place ? ` · ${it.place}` : '';
        showTip(e.clientX, e.clientY, `<div class=t>${it.name}</div><div class=m>${when}${where} · click to open</div>`);
      }
      host.cv.style.cursor = 'pointer'; this._cursor = true;
      return;
    }
    if (this._cursor) { host.cv.style.cursor = ''; this._cursor = false; }
    // states off: the territory under the pointer is not on show, so neither is its name —
    // but under Habitation the ground still has something to say
    if (!this.on.borders) {
      const [lon, lat] = host.screenToLonLat(e.clientX - r.left, e.clientY - r.top);
      const extra = this.hoverExtra(lon, lat);
      if (extra) showTip(e.clientX, e.clientY, extra); else hideTip();
    }
  },

  /** The Habitation line for a hover tip at a point ('' with the layer off or off the land). */
  hoverExtra(lon: number, lat: number): string {
    if (this.wash() !== 'pop' || !this._heat) return '';
    const d = Pop.densityIn(this._heat, lon, lat);
    if (d == null) return '';
    const per = d >= 100 ? Math.round(d).toLocaleString() : d >= 1 ? d.toFixed(1) : d.toFixed(2);
    return `<div class=m>≈ ${per} people per km² · modelled</div>`;
  },

  /** A sentence for the Reading capsule about the wash that is on ('' for none). */
  note(): string {
    const w = this.wash();
    if (w === 'pop') {
      return ' <b>Habitation is modelled, not measured:</b> the regional totals are scholarly estimates; where people sit inside a region is an illustration.';
    }
    if (w === 'horizon') {
      const c = Horizon.city || Horizon.CITIES[0], y = Math.round(this.host ? this.host.exactYear() : TimeStore.year);
      const sp = Horizon.speed(y);
      return ` <b>Standing in ${c[0]}:</b> news moves ~${sp >= 1e6 ? 'instantly' : Math.round(sp) + ' km a day'} (${Horizon.speedLabel(y)}). `
        + 'Rings show how far word got in a week, a month, six months; bold spokes are news still on the road. Click a city to stand there.';
    }
    return '';
  },

  /**
   * UNDER THE NAMES: the wash (Habitation or Horizon) and the Ideas/Tech fields.
   * map.ts calls this in screen space after the land and before the outlines,
   * the region veil and the names, so all three sit on top of it.
   */
  paintUnder(ctx: CanvasRenderingContext2D, host: MapHost, dim: Dim) {
    this._under = []; this._heat = null; this._fields = [];
    if (host.deep()) return;
    try {
      this.bind(host);
      const T = tokens(), w = this.wash();
      if (w === 'pop') this.paintPop(ctx, host, dim);
      else if (w === 'horizon') this.paintHorizon(ctx, host, dim, T);
      this.paintFields(ctx, host, dim, T);
    } catch (e) { console.error(e); }
  },

  /** The fields in a (fractional) year: what is on, where it had got, how strong. */
  fieldsAt(host: MapHost, year: number, light: boolean): Field[] {
    const sel = SelStore.id;
    const all = itemsAt(Math.round(year)).filter(it => it.kind !== 'person' && (this.on[it.layer] || it.id === sel));
    // "Renaissance" in the Arts lane and "The Renaissance" spread are the SAME
    // thing seen through two lenses (relations.ts 'same-as'): one field on the map
    const norm = (t: string) => t.toLowerCase().replace(/^the\s+/, '').trim();
    const spreads = new Set(all.filter(it => it.kind === 'spread').map(it => norm(it.name)));
    const list = all.filter(it => it.kind === 'spread' || it.id === sel || !spreads.has(norm(it.name))).slice(0, 60);
    const wpk = (host.MH / 145) / 111.32;          // world units per km
    const crowd = Math.sqrt(Math.min(1, 14 / Math.max(1, list.length)));
    const out: Field[] = [];
    for (const it0 of list) {
      let lat = it0.lat, lon = it0.lon, km: number, a: number;
      const trail: number[][] = [];
      if (it0.kind === 'spread' && it0.fp && it0.fp.length) {
        const f = footAt(it0.fp, year);
        lat = f.lat; lon = f.lon; km = f.radius;
        // big reach is thin reach: a world-wide wash at full strength would drown the map by 1900
        a = 0.5 * (0.4 + 0.6 * clamp(f.intensity, 0, 1)) * clamp(2000 / Math.max(1, km), 0.2, 1);
        for (const q of it0.fp) {
          if (q.year >= year || !Number.isFinite(q.lat)) continue;
          trail.push([host.px(q.lon), host.py(q.lat), q.radius * wpk, 1 / Math.max(0.35, Math.cos(q.lat * Math.PI / 180))]);
        }
      } else {
        const age = Math.max(0, year - it0.start), life = clamp(age / Math.max(1, it0.end - it0.start), 0, 1);
        km = 250 + 1400 * (1 - Math.exp(-age / 150));
        a = 0.6 * Math.min(1, 0.35 + age / 20) * (1 - 0.5 * life);
      }
      // faded by age: what is new burns bright, writing five thousand years on is a faint ground tint
      a *= clamp(1 - (year - it0.start) / 1400, 0.12, 1) * crowd * (it0.id === sel ? 1.5 : 1);
      // A FIELD FROM A REGION THAT IS OFF DIMS, WHOLE: never cut along a line on the ground
      const dim = !geoOn(lon, lat) && it0.id !== sel;
      if (dim) a *= 0.3;
      const it = { ...it0, lat, lon, r: km };
      out.push({
        it, x: host.px(lon), y: host.py(lat), r: km * wpk, sx: 1 / Math.max(0.35, Math.cos(lat * Math.PI / 180)),
        col: '', a: Math.min(a, 0.6), trail,
      });
    }
    // NO TWO FIELDS IN ONE YEAR SHARE A HUE while there are hues to go round, so
    // the key's swatches can be told apart: each keeps its own (hashed) hue unless
    // a bigger field already has it, then takes the next free one
    const used = new Set<number>(), ground = plainLand(tokens(), light);
    for (const f of [...out].sort((p, q) => q.a * q.r - p.a * p.r)) {
      let hi = hashOf(f.it.id) % FIELD_HUES.length;
      if (used.size < FIELD_HUES.length) while (used.has(hi)) hi = (hi + 1) % FIELD_HUES.length;
      used.add(hi);
      const c = fieldColor(f.it.id, light, hi);
      f.col = !geoOn(f.it.lon, f.it.lat) && f.it.id !== sel ? mix(c, ground, 0.6) : c;
    }
    return out;
  },

  paintFields(ctx: CanvasRenderingContext2D, host: MapHost, dim: Dim, T: Tokens) {
    const light = (hexOklch(T.bg)[0] || 1) > 0.5;
    const year = host.exactYear();
    // the land is in the key: at boot the atlas is not in yet, and a picture
    // cached unclipped then would keep its sea until the year changed
    const land = host.landPath(host.year());
    const key = `${year.toFixed(1)}|${host.year()}|${land ? 1 : 0}|${[...regionsOff()].join('')}|${this.on.ideas}|${this.on.tech}|${SelStore.id}|${light}|${host.MW}x${host.MH}|${EVENTS.length}|${REL.spreads.length}`;
    // a pan keeps the year: the fields, and their picture, are the last ones
    this._fields = _fcv && _fcv.key === key ? _fcv.fields : this.fieldsAt(host, year, light);
    if (!this._fields.length) return;
    if (!_fcv || _fcv.key !== key) {
      const cv = _fcv?.cv || document.createElement('canvas');
      const tmp = _ftmp || (_ftmp = document.createElement('canvas'));
      const W = Math.ceil(host.MW * FQ), H = Math.ceil(host.MH * FQ);
      for (const c of [cv, tmp]) if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      const g = tmp.getContext('2d')!;
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
      g.scale(FQ, FQ);
      FIELD_STYLE(g, this._fields);
      // one soft pass: the gradients' 8-bit dither otherwise shows as a fine grid once scaled up
      const out = cv.getContext('2d')!;
      out.setTransform(1, 0, 0, 1, 0, 0);
      out.globalCompositeOperation = 'source-over';
      out.clearRect(0, 0, W, H);
      out.filter = 'blur(1.5px)'; out.drawImage(tmp, 0, 0); out.filter = 'none';
      // ON THE LAND, NOT THE SEA (owner, 12. 12. 2026: "it should mostly show up
      // on the land"): the picture is cut to the year's land, plus a thin coast.
      if (land) {
        // one mask, land plus a thin coast, then kept where the mask is
        const m = _fmask || (_fmask = document.createElement('canvas'));
        if (m.width !== W || m.height !== H) { m.width = W; m.height = H; }
        const mg = m.getContext('2d')!;
        mg.setTransform(1, 0, 0, 1, 0, 0); mg.clearRect(0, 0, W, H);
        mg.setTransform(FQ, 0, 0, FQ, 0, 0);
        mg.fillStyle = '#000'; mg.fill(land);
        mg.lineJoin = 'round'; mg.strokeStyle = '#000';
        mg.lineWidth = 2 * COAST_DEG * host.MH / 145; mg.stroke(land);
        out.globalCompositeOperation = 'destination-in';
        out.drawImage(m, 0, 0);
        out.globalCompositeOperation = 'source-over';
      }
      _fcv = { cv, key, fields: this._fields };
    }
    const s = this._fs = host.k * dim.s0;
    ctx.save();
    ctx.translate(host.tx, host.ty); ctx.scale(s / FQ, s / FQ);
    ctx.imageSmoothingEnabled = true; (ctx as any).imageSmoothingQuality = 'low';   // soft pictures; 'high' costs a frame on software canvases
    ctx.globalAlpha = Math.min(1, FIELD_GAIN / FK);
    ctx.drawImage(_fcv.cv, 0, 0);
    ctx.restore();
    // the selected field gets its edge, so "where did it get" has an answer
    const selF = this._fields.find(f => f.it.id === SelStore.id);
    if (selF) {
      ctx.save();
      ctx.translate(host.tx + s * selF.x, host.ty + s * selF.y); ctx.scale(selF.sx, 1);
      ctx.setLineDash([5, 4]); ctx.lineWidth = 1.3 / selF.sx; ctx.strokeStyle = mix(selF.col, T.ink, 0.4);
      ctx.beginPath(); ctx.arc(0, 0, selF.r * s * 0.8, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  },

  /** The strongest field whose heart is under a canvas point. Only the heart: a field
   *  reaches over whole countries, and a click there still means the country. */
  fieldAt(sx: number, sy: number): Field | null {
    const host = this.host; if (!host || !this._fields.length) return null;
    const wx = (sx - host.tx) / this._fs, wy = (sy - host.ty) / this._fs;
    let best: Field | null = null, bs = 0;
    for (const f of this._fields) {
      const d = Math.hypot((wx - f.x) / f.sx, wy - f.y) / Math.max(f.r, 1.5);
      if (d >= 0.4) continue;
      const sc = f.a * (1 - d);
      if (sc > bs) { bs = sc; best = f; }
    }
    return best;
  },

  paintPop(ctx: CanvasRenderingContext2D, host: MapHost, dim: Dim) {
    const h = Pop.heatLayer(host.exactYear());
    this._heat = h;
    if (!h) return;
    const s = host.k * dim.s0, y = host.year();
    const PQ = s > 2.5 ? 3 : 2;                      // sharper coasts once zoomed in
    const key = `${y}|${host.MW}x${host.MH}|${PQ}`;
    if (!_pcv || _pcv.key !== key || (_pcv.cv as any)._src !== h.cv) {
      const land = host.landPath(y);
      const cv = _pcv?.cv || document.createElement('canvas');
      const W = Math.ceil(host.MW * PQ), H = Math.ceil(host.MH * PQ);
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      const g = cv.getContext('2d')!;
      g.setTransform(PQ, 0, 0, PQ, 0, 0); g.clearRect(0, 0, host.MW, host.MH);
      g.save();
      if (land) g.clip(land);                        // nothing reaches the sea
      g.scale(host.MW / 360, host.MH / 145);         // the raster is in degrees from 180°W, 85°N
      g.imageSmoothingEnabled = true; (g as any).imageSmoothingQuality = 'high';
      g.drawImage(h.cv, 0, 0, h.nx * h.deg, h.ny * h.deg);
      g.restore();
      (cv as any)._src = h.cv;
      _pcv = { cv, key };
    }
    ctx.save();
    ctx.translate(host.tx, host.ty); ctx.scale(s / PQ, s / PQ);
    ctx.imageSmoothingEnabled = true; (ctx as any).imageSmoothingQuality = 'low';   // soft pictures; 'high' costs a frame on software canvases
    ctx.globalAlpha = 0.94;
    ctx.drawImage(_pcv.cv, 0, 0);
    ctx.restore();
  },

  /**
   * HORIZON ON THE MAP: one city's reach in the reader's year. Beyond each ring
   * (a week, a month, six months of travel) the known world is tinted one step
   * less, so the edge of what could be known reads as a horizon, not as three circles.
   */
  paintHorizon(ctx: CanvasRenderingContext2D, host: MapHost, dim: Dim, T: Tokens) {
    const H = Horizon, c = H.city || H.CITIES[0];
    const { cw, ch, s0 } = dim, s = host.k * s0;
    const yr = Math.round(host.exactYear()), sp = H.speed(yr);
    const X = (lon: number) => host.tx + s * host.px(lon), Y = (lat: number) => host.ty + s * host.py(lat);
    const kmY = (host.MH / 145) / 111.32 * s;        // px per km, north–south
    const cx = X(c[2]), cy = Y(c[1]), cosl = Math.max(Math.cos(c[1] * Math.PI / 180), 0.25);
    const rings: [number, string][] = [[7, '1 week'], [30, '1 month'], [182, '6 months']];
    const reach = T.s[1];
    ctx.save();
    ctx.fillStyle = reach;
    for (const [days] of rings) {
      const km = sp * days; if (km / 111 > 210) continue;
      const ry = km * kmY, rx = Math.min(ry / cosl, host.MW * s / 2);
      ctx.globalAlpha = 0.09;
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    for (const [days, lab] of rings) {
      const km = sp * days; if (km / 111 > 210) continue;
      const ry = km * kmY, rx = Math.min(ry / cosl, host.MW * s / 2);
      ctx.strokeStyle = reach; ctx.globalAlpha = .6; ctx.setLineDash([4, 4]); ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = .9; ctx.fillStyle = reach; ctx.font = fontUI(12, 500);
      ctx.fillText(lab, cx, cy - ry - 4);
    }
    ctx.globalAlpha = 1;
    // news in flight: the last twelve years of located events, each a spoke home
    for (const ev of EVENTS) {
      const pl = ev[8]; if (!pl || !Number.isFinite(pl[0])) continue;
      const y0 = ev[0]; if (y0 > yr || y0 < yr - 12) continue;
      const km = H.dist(c[1], c[2], pl[0], pl[1]), days = km / sp, known = y0 + days / 365 <= yr;
      const px = X(pl[1]), py = Y(pl[0]);
      ctx.strokeStyle = known ? T.ink3 : T.ink; ctx.globalAlpha = known ? .28 : .7; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(px, py); ctx.stroke();
      ctx.globalAlpha = 1; ctx.fillStyle = catColor(ev[6], T);
      ctx.beginPath(); ctx.arc(px, py, 3, 0, Math.PI * 2); ctx.fill();
      const lag = days < 1.5 ? 'the same day' : days < 45 ? `${Math.round(days)} days` : `${(days / 30.4).toFixed(1)} months`;
      const id = evId(ev);
      this._under.push({
        id, b: [px - 4, py - 4, px + 4, py + 4],
        tip: `<div class=t>${ev[2]}</div><div class=m>${pl[2] || ''} · ${Math.round(km).toLocaleString()} km from ${c[0]}</div>`
          + `<div class=m>${known ? `News took ${lag}; already known here.` : `Still on the road: ${lag} away.`} · click to open</div>`,
        act: at => SelCard.select(id, at, { lon: pl[1], lat: pl[0], label: pl[2] || ev[2] }),
      });
    }
    // the cities one can stand in: the chosen one named, the others a click away
    ctx.font = fontUI(12, 600); ctx.textAlign = 'center';
    for (const q of H.CITIES) {
      const x = X(q[2]), y = Y(q[1]), here = q === c;
      if (x < -20 || x > cw + 20 || y < -20 || y > ch + 20) continue;
      ctx.fillStyle = here ? T.ink : T.bg; ctx.strokeStyle = T.ink; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, here ? 5 : 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (here) {
        ctx.globalAlpha = .6; ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
        ctx.lineJoin = 'round'; ctx.lineWidth = 3.6; ctx.strokeStyle = T.bg; ctx.strokeText(q[0], x, y + 22);
        ctx.fillStyle = T.ink; ctx.fillText(q[0], x, y + 22);
      }
      this._under.push({
        id: 'city:' + q[0], b: [x - 7, y - 7, x + 7, y + 7],
        tip: here ? `<div class=t>${q[0]}</div><div class=m>You are standing here</div>`
          : `<div class=t>${q[0]}</div><div class=m>click to stand here</div>`,
        act: () => { H.city = q; host.render(); },
      });
    }
    ctx.restore();
    ctx.textAlign = 'left';
  },

  /** Keys on top of everything: Habitation's ramp and the fields' swatches, as
   *  sections of ONE card when both are on. */
  paintKeys(ctx: CanvasRenderingContext2D, dim: Dim) {
    const heat = this.wash() === 'pop' && this._heat ? this._heat : null;
    if (!this.legendFields(ctx, dim, heat) && heat) Pop.legendHeat(ctx, dim.cw, dim.ch, tokens(), heat.lut);
  },

  /**
   * THE FIELDS' KEY. "Keep this window here professional and condensed" (owner,
   * 12. 12. 2026): a small caps title with the year, the biggest fields drawn in
   * this year as a tight swatch list (two columns past four), and the one line on
   * what it is behind an ⓘ (hover, or a tap). Fits its content, at most KEY_W;
   * Habitation's corner, type scale and tokens. With Habitation on, its ramp is
   * the card's first section. Returns false when there is nothing to key.
   */
  legendFields(ctx: CanvasRenderingContext2D, dim: Dim, heat: { lut: Uint8ClampedArray } | null): boolean {
    const host = this.host;
    if (!host || host.deep() || !(this.on.ideas || this.on.tech)) return false;
    const shown = this._fields.filter(f => this.on[f.it.layer] && f.a >= 0.04);
    if (!shown.length) return false;
    const T = tokens();
    const which = this.on.ideas && this.on.tech ? 'both' : this.on.tech ? 'tech' : 'ideas';
    const [name, info] = FIELD_WHAT[which];
    const head = `${name} · ${fmtYear(TimeStore.year)}`.toUpperCase();
    // the biggest on the ground first: reach times strength, one entry per name
    const seen = new Set<string>();
    const rows = [...shown].sort((p, q) => q.a * q.r - p.a * p.r)
      .filter(f => !seen.has(f.it.label) && (seen.add(f.it.label), true));
    const list = rows.slice(0, KEY_N), more = rows.length - list.length;
    const cols = list.length > 4 ? 2 : 1, perCol = Math.ceil(list.length / cols);
    const P = 11, SW = 14, GAP = 10, LH = 16;
    // width from the content: the title, or the widest entry per column, capped
    ctx.save();
    ctx.font = fontUI(11, 650); (ctx as any).letterSpacing = '0.6px';
    const headW = ctx.measureText(head).width + 18;          // + the ⓘ
    (ctx as any).letterSpacing = '0px';
    ctx.font = fontUI(12);
    const labW = Math.max(...list.map(f => ctx.measureText(f.it.label.replace(/^The /, '')).width));
    const w = Math.min(KEY_W, Math.max(headW, cols * (SW + labW) + (cols - 1) * GAP, heat ? 196 : 0) + 2 * P);
    const colW = (w - 2 * P - (cols - 1) * GAP) / cols;
    const hHeat = heat ? 52 : 0;
    const hF = 24 + perCol * LH + (more ? 14 : 0) + 6;
    const h = hHeat + hF;
    const x = dim.cw - w - KEY_R, y = dim.ch - h - 12;
    ctx.fillStyle = T.panel; ctx.globalAlpha = .93; ctx.fillRect(x, y, w, h); ctx.globalAlpha = 1;
    ctx.strokeStyle = T.line; ctx.lineWidth = 1; ctx.strokeRect(x + .5, y + .5, w - 1, h - 1);
    if (heat) {
      Pop.heatKeyBody(ctx, x, y, w, T, heat.lut);
      ctx.strokeStyle = T.line; ctx.beginPath(); ctx.moveTo(x + P, y + hHeat + .5); ctx.lineTo(x + w - P, y + hHeat + .5); ctx.stroke();
    }
    const fy = y + hHeat;
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = T.ink2; ctx.font = fontUI(11, 650); (ctx as any).letterSpacing = '0.6px';
    const ht = fitText(ctx, head, w - 2 * P - 18);
    ctx.fillText(ht, x + P, fy + 16);
    const tw = ctx.measureText(ht).width;
    (ctx as any).letterSpacing = '0px';
    // the ⓘ: what the layer is, on hover or a tap
    const ix = x + P + tw + 10, iy = fy + 12;
    ctx.strokeStyle = T.ink3; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(ix, iy, 5.5, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = T.ink3; ctx.font = fontUI(9, 700); ctx.textAlign = 'center';
    ctx.fillText('i', ix, iy + 3.2);
    ctx.textAlign = 'left';
    const tip = `<div class=t>${name}</div><div class=m>${info}</div>`;
    this._hits.push({ id: 'key:fields', b: [ix - 8, iy - 8, ix + 8, iy + 8], tip, act: at => showTip(at.x + at.width / 2, at.y + at.height / 2, tip) });
    ctx.font = fontUI(12);
    list.forEach((f, i) => {
      const c = Math.floor(i / perCol), r = i % perCol;
      const cx = x + P + c * (colW + GAP), cy = fy + 24 + r * LH;
      ctx.fillStyle = f.col;
      ctx.beginPath(); ctx.arc(cx + 4, cy + 7, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = T.ink2;
      const lab = f.it.label.replace(/^The /, '');               // "The" buys nothing in a key
      ctx.fillText(fitText(ctx, lab, colW - SW), cx + SW, cy + 11);
      // a cut name gives its whole self on hover
      this._hits.push({ id: 'key:' + f.it.id, b: [cx, cy, cx + colW, cy + LH], tip: `<div class=t>${f.it.label}</div>` });
    });
    if (more) { ctx.fillStyle = T.ink3; ctx.font = fontUI(11); ctx.fillText(`+${more} more on the map`, x + P, fy + 24 + perCol * LH + 9); }
    ctx.restore();
    return true;
  },
};
