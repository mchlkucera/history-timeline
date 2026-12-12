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
  EVENTS, POLITIES, SelStore, TimeStore, YREF, catColor, clamp, evId, fmtRange, fmtYear, fontUI, hexOklch, hideTip,
  maxChroma, mix, oklchHex, reduceMotion, showTip, sovColor, textW, tokens, type Tokens,
} from './shared';
import { anyRegionOff, regionOfPolity, regionOn, regionsOff, subscribeRegions, type RegionKey } from './regions';
import { derivedCount, derivedPolity, interiorPoint, polityForFeature } from './subject';
import { LAYERS_ICON, mountFilterSet, mountRegionBar, type RegionBar } from './regionbar';
import { LIFE_MIN, Life } from './life';
import { Pop } from './population';
import { Horizon } from './horizon';
import { REL, SPREADCAT } from './relations';
import { drawThumb, onThumbsReady } from './thumbs';
import { SelCard } from './selcard';

export type LayerId = 'borders' | 'pop' | 'horizon' | 'people' | 'ideas' | 'tech' | 'flows' | 'life';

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
  life: G + '<g fill="var(--tl-cat-belief)"><ellipse cx="8" cy="9" rx="6" ry="4.6" fill-opacity=".28"/><ellipse cx="8" cy="9" rx="3.4" ry="2.5" fill-opacity=".45"/></g>'
    + '<g fill="var(--tl-cat-sci)"><ellipse cx="20" cy="7" rx="6.5" ry="4.8" fill-opacity=".26"/><ellipse cx="20" cy="7" rx="3.6" ry="2.6" fill-opacity=".45"/></g>'
    + '<path d="M17.5 13.6c1.2-2.4 3.4-2.4 4.6 0" fill="none" stroke="var(--tl-ink)" stroke-width=".9" stroke-linecap="round"/><circle cx="19.8" cy="10.9" r=".9" fill="var(--tl-ink)"/>',
  flows: G + '<path d="M2 12.5C9 12.5 13 5 26 5" fill="none" stroke="var(--tl-cat-power)" stroke-opacity=".28" stroke-width="4.5" stroke-linecap="round"/>'
    + '<path d="M2 12.5C9 12.5 13 5 26 5" fill="none" stroke="var(--tl-cat-power)" stroke-width=".9"/>'
    + '<path d="M3 3.5C10 5 15 9 22.5 11.5" fill="none" stroke="var(--tl-cat-sci)" stroke-width="1.4" stroke-linecap="round"/>'
    + '<path d="M26 12.6L21.4 12.9L22.9 9.4Z" fill="var(--tl-cat-sci)"/><path d="M15.2 8.2L11.6 9.6L12 6.4Z" fill="var(--tl-cat-power)"/>',
};
interface Dim { cw: number; ch: number; s0: number }

// TWO GROUPS IN THE MENU (owner, 12. 12. 2026: "flows could be under ideas/technology"):
// who held and lived on the land, then what spread across it.
const LAYERS: { id: LayerId; label: string; title: string; sw: string; group: string }[] = [
  { id: 'borders', label: 'States', sw: 'var(--tl-cat-power)', title: 'States — empires, kingdoms and the lands of peoples, from the atlas', group: 'On the land' },
  { id: 'pop', label: 'Habitation', sw: 'var(--tl-cat-society)', title: 'Habitation — where people lived, as a modelled density wash', group: 'On the land' },
  { id: 'people', label: 'People', sw: 'var(--tl-ink-2)', title: 'People — who was alive in this year, where they lived and worked', group: 'On the land' },
  { id: 'life', label: 'Life', sw: 'var(--tl-cat-belief)', title: 'Life — where each major group of life lived, from the first cells to the first cities (fossil finds)', group: 'On the land' },
  { id: 'ideas', label: 'Ideas', sw: 'var(--tl-cat-belief)', title: 'Ideas — movements in belief, thought and the arts under way in this year', group: 'What spread' },
  { id: 'tech', label: 'Tech & trade', sw: 'var(--tl-cat-sci)', title: 'Tech & trade — how far key technologies and trade had spread by this year', group: 'What spread' },
  { id: 'flows', label: 'Flows', sw: 'var(--tl-cat-power)', title: 'Flows — trade, migration, forced migration, disease and beliefs on the move in this year', group: 'What spread' },
  // News reach is off the map (owner, 12. 12. 2026: "Remove news reach"); its code stays in horizon.ts, unreachable.
];
const KEY = 'tl-map-layers';
const DEFAULT: Record<LayerId, boolean> = { borders: true, pop: false, horizon: false, people: false, ideas: false, tech: false, flows: false, life: false };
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
/** How strongly the field picture is laid on the land: the modest contrast bump
 *  that came with the land clip (the sea no longer takes a share of the wash). */
const FIELD_GAIN = 1.45;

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
/* ---------------------------------------------------------------------------
   THE SMOOTHED COLONY — one look for everything that SPREADS over the land.
   "lets do smoothed colonies … we can use this for all views right? (except
   states that are exact)" (owner, 12. 12. 2026). A scalar value per cell (how
   strongly the thing is there) becomes:
     · a soft organic core and a smooth fading edge — smoothstep on the value,
       with a gentle, fixed noise so the edge is not a compass circle;
     · faint contour rings at even steps of the value: the generations of the
       spread (or, for Habitation, the density isolines).
   Ideas and Tech & trade feed it one value per field; Habitation feeds it the
   modelled density. Same function, same rings, so the three read as one grammar.
--------------------------------------------------------------------------- */
const sstep = (a: number, b: number, t: number) => { t = (t - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
/** a smooth, fixed wobble on the ground, in degrees: the same at every year and pan */
const colonyNoise = (lon: number, lat: number) =>
  Math.sin(lon * 0.084 + lat * 0.052) * 0.5 + Math.sin(lon * 0.028 - lat * 0.076) * 0.5 + Math.sin(lon * 0.172 + lat * 0.124) * 0.25;
/** Value → alpha: the core/edge ramp plus the rings. `maxA` is the core's alpha,
 *  `lo`/`hi` where the edge starts and where the core is solid. */
function colonyAlpha(v: number, maxA: number, lo = 0.12, hi = 0.55, rings = 6, rw = 0.07, ra = 0.2): number {
  if (v <= lo) return 0;
  const a = sstep(lo, hi, v) * maxA;
  // `rings` rings across the value's range, each a smooth bump (no hard band to alias into dots)
  const c = Math.cos(2 * Math.PI * (v * rings - 0.5));
  const ring = v > lo + 0.08 && c > 0 ? Math.pow(c, 1 / (rw * rw * 25)) * ra * Math.min(1, maxA * 2.2) : 0;
  return Math.min(1, a + ring);
}
/** A field's rings and edge by its reach in km. "Gunpowder at 1500 across Asia" drew
 *  many faint rings over half a continent, which read as noise (owner, 12. 12. 2026):
 *  so a local colony keeps 4 generations, a regional one 3, a broad one 2, and once the
 *  reach is continental there are none — one soft tint with a clear core (a wider,
 *  earlier-starting core ramp) says "it is everywhere here, strongest there". */
const COLONY_CONTINENTAL = 2800;
function colonyShape(km: number): [number, number, number] {
  if (km >= COLONY_CONTINENTAL) return [0, 0.1, 0.75];
  return [km < 900 ? 4 : km < 1800 ? 3 : 2, 0.12, 0.55];
}
/** Fields drawn per area, at most: where more overlap (Europe c. 1900), only the
 *  strongest three show at that spot. A muddy five-hue blend tells nothing; three
 *  colonies with clear rings still do, and the key lists the rest. */
const COLONY_DEPTH = 3;
/** fields a colony render considers at most (keeps one sharp render near SHARP_BUDGET_MS) */
const COLONY_MAX = 18;
/** the colony grid, in cells across the world: fine enough for the rings, cheap
 *  enough to rebuild on every year step of a playback (~100k cells) */
const COLONY_NX = 540;
/** A colony grid's scratch, reused while its size holds. */
interface CBuf { nx: number; ny: number; v: Float32Array; acc: Float32Array; n: Uint8Array; noise: Float32Array; nk: string; cv: HTMLCanvasElement }
const _cbufs: Record<string, CBuf> = {};
function cbuf(slot: string, nx: number, ny: number): CBuf {
  let B = _cbufs[slot];
  if (!B || B.nx !== nx || B.ny !== ny) {
    const cv = B?.cv || document.createElement('canvas'); cv.width = nx; cv.height = ny;
    B = _cbufs[slot] = { nx, ny, v: new Float32Array(nx * ny), acc: new Float32Array(nx * ny * 4), n: new Uint8Array(nx * ny), noise: new Float32Array(nx * ny), nk: '', cv };
  }
  return B;
}
/**
 * THE COLONY RENDERER: every field into an nx × ny grid whose cell (i, j) has its
 * centre at world (x0 + (i + .5)·cx, y0 + (j + .5)·cy). The value is analytic (a
 * smooth falloff from each blob plus the fixed ground noise), so the same function
 * renders the whole world coarsely (the cache a pan stretches) or just the screen,
 * at screen resolution (what a settled view shows). Strongest first, front to back,
 * at most COLONY_DEPTH deep per cell. Returns the grid's canvas.
 */
export function colonyRender(slot: string, fields: Field[], nx: number, ny: number, x0: number, y0: number, cx: number, cy: number, MW: number, MH: number): HTMLCanvasElement {
  const B = cbuf(slot, nx, ny), { v, acc, n, noise } = B;
  const nk = `${x0}|${y0}|${cx}|${cy}|${MW}|${MH}`;
  if (B.nk !== nk) {
    for (let j = 0; j < ny; j++) {
      const lat = (y0 + (j + 0.5) * cy) / MH * 145;
      for (let i = 0; i < nx; i++) noise[j * nx + i] = colonyNoise((x0 + (i + 0.5) * cx) / MW * 360, lat);
    }
    B.nk = nk;
  }
  acc.fill(0); n.fill(0);
  // by strength, not size: a fresh local colony keeps its place over a world-wide old one
  // the strongest COLONY_MAX only: below them three colonies already fill every cell
  const order = [...fields].sort((p, q) => q.a - p.a).slice(0, COLONY_MAX);
  for (const f of order) {
    // the core's alpha follows the field's strength, which fieldsAt already thins for a
    // broad reach and old age: a world-wide old spread is a faint ground tint, a fresh
    // local one a clear colony. Broad fields also lose their solid core (×breadth).
    const breadth = clamp(2500 / Math.max(1, f.it.r || 1), 0.35, 1);
    const r = Math.max(f.r, 1.5), maxA = Math.min(0.78, (0.08 + 1.5 * f.a) * breadth);
    if (maxA < 0.02) continue;
    const [rings, lo, hi] = colonyShape(f.it.r || 0);
    const blobs: number[][] = [[f.x, f.y, r, f.sx, 1]];
    for (const [x, y, rr, sx, k] of f.trail) blobs.push([x, y, Math.max(rr, 1.5), sx, k ?? 0.5]);
    const cell = (wx: number) => (wx - x0) / cx, row = (wy: number) => (wy - y0) / cy;
    let i0 = nx, i1 = 0, j0 = ny, j1 = 0;
    for (const [x, y, rr, sx] of blobs) {
      const ex = rr * 1.6 * sx, ey = rr * 1.6;
      i0 = Math.min(i0, Math.floor(cell(x - ex))); i1 = Math.max(i1, Math.ceil(cell(x + ex)));
      j0 = Math.min(j0, Math.floor(row(y - ey))); j1 = Math.max(j1, Math.ceil(row(y + ey)));
    }
    i0 = Math.max(0, i0); j0 = Math.max(0, j0); i1 = Math.min(nx - 1, i1); j1 = Math.min(ny - 1, j1);
    if (i0 > i1 || j0 > j1) continue;
    for (let j = j0; j <= j1; j++) v.fill(0, j * nx + i0, j * nx + i1 + 1);
    for (const [x, y, rr, sx, k] of blobs) {
      const ex = rr * 1.6 * sx, ey = rr * 1.6, inv = 1 / rr;
      const a0 = Math.max(i0, Math.floor(cell(x - ex))), a1 = Math.min(i1, Math.ceil(cell(x + ex)));
      const b0 = Math.max(j0, Math.floor(row(y - ey))), b1 = Math.min(j1, Math.ceil(row(y + ey)));
      for (let j = b0; j <= b1; j++) {
        const dy = (y0 + (j + 0.5) * cy - y) * inv, dy2 = dy * dy;
        if (dy2 > 2.56) continue;
        for (let i = a0; i <= a1; i++) {
          const p = j * nx + i;
          if (n[p] >= COLONY_DEPTH) continue;          // three deep already: nothing more shows here
          const dx = (x0 + (i + 0.5) * cx - x) / sx * inv, d2 = dx * dx + dy2;
          if (d2 > 2.56) continue;
          const q = k * Math.exp(-d2 * 2.2) * (1 + 0.28 * noise[p]);
          if (q > v[p]) v[p] = q;
        }
      }
    }
    const m = /^#?([0-9a-f]{6})$/i.exec(f.col), c = m ? parseInt(m[1], 16) : 0x808080;
    const R = (c >> 16) & 255, G = (c >> 8) & 255, Bl = c & 255;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const p = j * nx + i;
        if (n[p] >= COLONY_DEPTH) continue;
        const a = colonyAlpha(v[p], maxA, lo, hi, rings);
        if (a <= 0.004) continue;
        const k4 = p * 4, t = (1 - acc[k4 + 3]) * a;      // front to back: the stronger stays on top
        acc[k4] += R * t; acc[k4 + 1] += G * t; acc[k4 + 2] += Bl * t; acc[k4 + 3] += t;
        if (a > 0.06) n[p]++;
      }
    }
  }
  const x = B.cv.getContext('2d')!, img = x.createImageData(nx, ny), px = img.data;
  for (let p = 0, k = 0; p < nx * ny; p++, k += 4) {
    const A = acc[k + 3]; if (A <= 0) continue;
    px[k] = acc[k] / A; px[k + 1] = acc[k + 1] / A; px[k + 2] = acc[k + 2] / A; px[k + 3] = Math.min(255, A * 255);
  }
  x.putImageData(img, 0, 0);
  return B.cv;
}

/** COLONY, as a field style: the whole world on the coarse grid (the cache a pan stretches). */
const colonyStyle: FieldStyle = (g, fields) => {
  const W = g.canvas.width, H = g.canvas.height, MW = W / FQ, MH = H / FQ;
  const nx = COLONY_NX, ny = Math.max(1, Math.round(nx * H / W));
  const cv = colonyRender('world', fields, nx, ny, 0, 0, MW / nx, MH / ny, MW, MH);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  g.imageSmoothingEnabled = true; (g as any).imageSmoothingQuality = 'high';
  g.drawImage(cv, 0, 0, W, H);
  g.restore();
};

/* ---------------------------------------------------------------------------
   CRISP AT ANY ZOOM. "when i zoom in its very not crisp" (owner, 12. 12. 2026):
   a world-space picture scaled up ×10 smears its coast and its edges. So:
     · the COAST is never a raster: the land Path2D clips in screen space, at the
       canvas's own resolution — a hard, anti-aliased edge at every zoom;
     · the FIELD is re-rendered for the visible area at screen resolution once a
       zoom or pan settles (SHARP_MS); during the gesture the cached world picture
       is stretched, then the sharp one swaps in. Its cell size follows the screen,
       capped by a budget of cells that adapts so one render stays near SHARP_BUDGET_MS;
     · the soft edge belongs to the field (smoothstep inside the land), not the coast.
--------------------------------------------------------------------------- */
const SHARP_MS = 120, SHARP_BUDGET_MS = 7;
/** cells per sharp render, adapted to the machine (starts at ~1 cell per 3×3 CSS px on a laptop) */
const _sharpCells: Record<string, number> = { fields: 110000, hab: 160000 };
interface Sharp { key: string; cv: HTMLCanvasElement; x: number; y: number; w: number; h: number }
/** Cell grid for a w × h CSS-px viewport under a cell budget. */
function sharpGrid(slot: string, w: number, h: number) {
  const c = Math.max(1, Math.sqrt(w * h / _sharpCells[slot]));
  return { c, nx: Math.max(1, Math.ceil(w / c)), ny: Math.max(1, Math.ceil(h / c)) };
}
function sharpTimed<T>(slot: string, fn: () => T): T {
  const t0 = performance.now(), out = fn(), ms = performance.now() - t0;
  _sharpCells[slot] = clamp(_sharpCells[slot] * clamp(SHARP_BUDGET_MS / Math.max(ms, 0.5), 0.5, 1.5), 30000, 250000);
  (globalThis as any).__sharpMs = { ...((globalThis as any).__sharpMs || {}), [slot]: +ms.toFixed(1), [slot + 'Cells']: Math.round(_sharpCells[slot]) };
  return out;
}
/** Clip to the year's land in SCREEN space (the vector path, so the coast stays crisp),
 *  leaving the context's transform as it was. */
function clipLand(ctx: CanvasRenderingContext2D, land: Path2D | null, tx: number, ty: number, s: number) {
  if (!land) return;
  ctx.translate(tx, ty); ctx.scale(s, s);
  ctx.clip(land);
  ctx.scale(1 / s, 1 / s); ctx.translate(-tx, -ty);
}
/** HABITATION AS A COLONY: the smoothed density surface (population.ts § the map's
 *  surface, people per km², log scale) is the value; one neutral ink, on the grey land.
 *  The fill is the soft core/edge ramp; on it, a thin contour LINE at each decade of
 *  density (HAB_ISO: 1, 10, 100, 1,000 per km²), the same marks as the key's ramp.
 *  The line's width is held in screen pixels by dividing the distance to the level by
 *  the local gradient, so a steep valley side and a gentle plain draw the same hairline
 *  (a fixed band in value broke into dots on the steep sides and smeared on the flat). */
const HAB_LO = Math.log10(0.03), HAB_HI = Math.log10(1000);   // 0.03, not 0.2: the sparse world before the cities (5000 BCE) must still show (12. 12. 2026)
const habV = (d: number) => d > 0 ? Math.max(-0.3, (Math.log10(d) - HAB_LO) / (HAB_HI - HAB_LO)) : -0.3;
/** the core alpha and edge of Habitation's colony (value 0 = 0.2/km², 1 = 1,000/km²) */
const HAB_MAXA = 0.8, HAB_EDGE: [number, number] = [0.16, 0.95];
/** the contour levels, people per km²: decades, as the key labels them */
const HAB_ISO = [1, 10, 100, 1000];
const HAB_ISO0 = habV(1), HAB_ISOD = 1 / (HAB_HI - HAB_LO);       // the first level's value, a decade in value
/** a contour line's peak alpha and half-width in CSS px */
const HAB_LINE_A = 0.2, HAB_LINE_W = 0.75;
/** Value → alpha, given the value's gradient per CSS px and the line's half-width there. */
function habAlpha(v: number, g: number, lw: number): number {
  let a = v > HAB_EDGE[0] ? sstep(HAB_EDGE[0], HAB_EDGE[1], v) * HAB_MAXA : 0;
  const t = (v - HAB_ISO0) / HAB_ISOD, k = Math.round(t);
  if (k >= 0 && k < HAB_ISO.length) {
    const px = Math.abs(t - k) * HAB_ISOD / Math.max(g, 1e-5) / lw;
    if (px < 2.5) a += HAB_LINE_A * (k ? 1 : 0.6) * Math.exp(-px * px);     // the outermost (1/km²) the faintest
  }
  return a > 1 ? 1 : a;
}
/** One raster's values for the colony, cached per raster: the surface on the log scale. */
const _habV = new WeakMap<Float32Array, Float32Array>();
function habValues(S: Float32Array): Float32Array {
  let V = _habV.get(S);
  if (!V) { V = new Float32Array(S.length); for (let p = 0; p < S.length; p++) V[p] = habV(S[p]); _habV.set(S, V); }
  return V;
}
/** Habitation's value on a screen grid: the surface bilinearly sampled per cell, `cpd` cells per degree. */
function habitationSharp(h: { S: Float32Array; nx: number; ny: number; deg: number }, ink: string, nx: number, ny: number,
  lonOf: (i: number) => number, latOf: (j: number) => number, c: number): HTMLCanvasElement {
  const cv = cbuf('hab', nx, ny).cv;
  const m = /^#?([0-9a-f]{6})$/i.exec(ink), ci = m ? parseInt(m[1], 16) : 0x6b5a49;
  const R = (ci >> 16) & 255, G = (ci >> 8) & 255, Bl = ci & 255;
  const g = cv.getContext('2d')!, img = g.createImageData(nx, ny), px = img.data;
  const V = habValues(h.S), W = h.nx;
  // CSS px per raster cell, and the line's half-width: at least ~¾ of a grid cell, or it aliases into dots
  const pxPerCell = c * h.deg / Math.max(1e-9, Math.abs(lonOf(1) - lonOf(0))), lw = Math.max(HAB_LINE_W, 0.75 * c);
  for (let j = 0; j < ny; j++) {
    const lat = latOf(j), fy = (85 - lat) / h.deg - 0.5;
    if (fy < -0.5 || fy > h.ny - 0.5) continue;
    const jj = Math.max(0, Math.min(h.ny - 2, Math.floor(fy))), ty = Math.max(0, Math.min(1, fy - jj));
    for (let i = 0; i < nx; i++) {
      const lon = lonOf(i), fx = (lon + 180) / h.deg - 0.5;
      if (fx < -0.5 || fx > W - 0.5) continue;
      const ii = Math.max(0, Math.min(W - 2, Math.floor(fx))), tx = Math.max(0, Math.min(1, fx - ii));
      const p = jj * W + ii, v00 = V[p], v10 = V[p + 1], v01 = V[p + W], v11 = V[p + W + 1];
      const v = (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
      if (v <= HAB_ISO0 - 0.05 && v <= HAB_EDGE[0]) continue;
      const gx = (v10 - v00) * (1 - ty) + (v11 - v01) * ty, gy = (v01 - v00) * (1 - tx) + (v11 - v10) * tx;
      const a = habAlpha(v + 0.02 * colonyNoise(lon + 180, 85 - lat), Math.sqrt(gx * gx + gy * gy) / pxPerCell, lw);
      if (a <= 0.004) continue;
      const k = (j * nx + i) * 4;
      px[k] = R; px[k + 1] = G; px[k + 2] = Bl; px[k + 3] = a * 255;
    }
  }
  g.putImageData(img, 0, 0);
  return cv;
}
/** colonyNoise per pixel of a W × H Habitation picture (deg degrees per raster cell), once per size */
let _habNoise: { key: string; N: Float32Array } | null = null;
function habNoise(W: number, H: number, deg: number): Float32Array {
  const key = `${W}x${H}|${deg}`;
  if (_habNoise && _habNoise.key === key) return _habNoise.N;
  const N = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) N[y * W + x] = colonyNoise(x / HAB_UP * deg, y / HAB_UP * deg);
  _habNoise = { key, N };
  return N;
}
/** The world picture a gesture stretches: the raster upsampled ×HAB_UP, bilinear, so the
 *  contours are smooth lines, not 1° steps. */
const HAB_UP = 3;
const _habCache = new WeakMap<HTMLCanvasElement, { key: string; cv: HTMLCanvasElement }>();
function habitationColony(h: { cv: HTMLCanvasElement; S: Float32Array; nx: number; ny: number; deg: number }, ink: string): HTMLCanvasElement {
  const hit = _habCache.get(h.cv);
  if (hit && hit.key === ink) return hit.cv;
  const { nx, ny, deg } = h, W = nx * HAB_UP, H = ny * HAB_UP;
  const V = habValues(h.S);
  const cv = hit?.cv || document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!, img = g.createImageData(W, H), px = img.data;
  const m = /^#?([0-9a-f]{6})$/i.exec(ink), c = m ? parseInt(m[1], 16) : 0x6b5a49;
  const R = (c >> 16) & 255, G = (c >> 8) & 255, Bl = c & 255;
  // YEAR STEPS UNDER 8 ms (12. 12. 2026: a step with Habitation on cost ~27 ms, ~5 of
  // them the three sines of the ground noise per pixel): the noise is fixed per pixel,
  // so it is computed once per picture size; and a raster cell whose four corners are
  // all below the first level draws nothing, so its pixels are skipped without the lerp.
  const NZ = habNoise(W, H, deg), cut = Math.min(HAB_ISO0 - 0.05, HAB_EDGE[0]);
  for (let y = 0; y < H; y++) {
    const fy = (y + 0.5) / HAB_UP - 0.5, j = Math.max(0, Math.min(ny - 2, Math.floor(fy))), ty = Math.max(0, Math.min(1, fy - j));
    for (let x = 0; x < W; x++) {
      const fx = (x + 0.5) / HAB_UP - 0.5, i = Math.max(0, Math.min(nx - 2, Math.floor(fx))), tx = Math.max(0, Math.min(1, fx - i));
      const p = j * nx + i, v00 = V[p], v10 = V[p + 1], v01 = V[p + nx], v11 = V[p + nx + 1];
      if (v00 <= cut && v10 <= cut && v01 <= cut && v11 <= cut) continue;
      const val = (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
      if (val <= HAB_ISO0 - 0.05 && val <= HAB_EDGE[0]) continue;
      const gx = (v10 - v00) * (1 - ty) + (v11 - v01) * ty, gy = (v01 - v00) * (1 - tx) + (v11 - v10) * tx;
      const a = habAlpha(val + 0.02 * NZ[y * W + x], Math.sqrt(gx * gx + gy * gy) / HAB_UP, 0.8);
      if (a <= 0.004) continue;
      const k = (y * W + x) * 4;
      px[k] = R; px[k + 1] = G; px[k + 2] = Bl; px[k + 3] = a * 255;
    }
  }
  g.putImageData(img, 0, 0);
  _habCache.set(h.cv, { key: ink, cv });
  return cv;
}
/** Habitation's one ink: a warm dark brown on the light plate, a warm pale one on the dark. */
function habInk(T: Tokens, light: boolean): string { return mix(catColor('society', T), T.ink, light ? 0.55 : 0.45); }
/** The key's ramp for Habitation's colony: the grey land → the ink, as it is drawn. */
function habLut(T: Tokens, light: boolean): Uint8ClampedArray {
  const land = plainLand(T, light), ink = habInk(T, light), out = new Uint8ClampedArray(256 * 3);
  const p = (h: string) => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const L = p(land), I = p(ink);
  for (let i = 0; i < 256; i++) {
    const a = sstep(HAB_EDGE[0], HAB_EDGE[1], i / 255) * HAB_MAXA;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = L[c] + (I[c] - L[c]) * a;
  }
  return out;
}

/** The look in use. Swap here. */
const FIELD_STYLE: FieldStyle = colonyStyle;
void glowStyle;                                    // kept: the previous look, one line away

/* ---------------------------------------------------------------------------
   FLOWS — what moved across the map. "we could show flows of various kinds"
   (owner, 12. 12. 2026). A curated overview (public/data/flows.json, source in
   data/flows/): trade, people moving, forced migration, disease and beliefs,
   each a route of lon/lat waypoints with dates and a relative volume 1–5.
     · width = how much moved; arrowheads = direction;
     · people and forced migration are translucent ribbons tapering from where
       they left; trade a solid line; disease dotted; beliefs dashed;
     · only the flows under way in the year draw, fading in and out at their ends;
     · the ONLY thing on the map allowed over the sea.
   The routes are smoothed and projected ONCE per map size (world units); a year
   picks which are on and how strongly (cached per tenth of a year); a pan only
   re-transforms the cached points.
--------------------------------------------------------------------------- */
type FlowKind = 'trade' | 'people' | 'forced' | 'disease' | 'belief';
interface FlowRec { id: string; kind: FlowKind; name: string; start: number; end: number; volume: number; path: number[][]; subject?: string }
interface FlowGeo { f: FlowRec; pts: Float32Array; t: Float32Array; len: number; bb: number[]; shifts: number[] }
interface FlowDrawn { g: FlowGeo; a: number; sx: Float32Array; sy: Float32Array; w0: number; lw: number }
const FLOW_KINDS: FlowKind[] = ['trade', 'people', 'forced', 'disease', 'belief'];
const FLOW_LABEL: Record<FlowKind, string> = {
  trade: 'Trade', people: 'People moving', forced: 'Forced migration', disease: 'Disease', belief: 'Beliefs & ideas',
};
/** each kind its own data hue (tokens.css): no pure red, which belongs to the index */
const FLOW_CAT: Record<FlowKind, string> = { trade: 'sci', people: 'power', forced: 'war', disease: 'art', belief: 'belief' };
const flowColor = (k: FlowKind, T: Tokens) => catColor(FLOW_CAT[k], T);
const FLOW_INFO = 'Width = how much moved. Arrows = direction. Ribbons are people (darker: forced), solid lines goods, '
  + 'dots disease, dashes beliefs. A curated overview: routes, dates and volumes are modelled and approximate.';
let FLOWS: FlowRec[] | null = null;
let _flowsP: Promise<void> | null = null;
function loadFlows(): Promise<void> {
  if (!_flowsP) {
    _flowsP = fetch('/data/flows.json').then(r => (r.ok ? r.json() : { flows: [] })).then((j: any) => {
      FLOWS = ((j && j.flows) || []).filter((f: any) => f && FLOW_KINDS.includes(f.kind) && Array.isArray(f.path) && f.path.length > 1
        && Number.isFinite(f.start) && Number.isFinite(f.end));
    }).catch(() => { FLOWS = []; });
  }
  return _flowsP;
}
let _flowGeo: { key: string; geo: FlowGeo[] } | null = null;
/** Every route smoothed (Catmull-Rom) and projected, in world units, once per map size. */
function flowGeometry(host: MapHost): FlowGeo[] {
  const key = `${host.MW}x${host.MH}|${FLOWS ? FLOWS.length : 0}`;
  if (_flowGeo && _flowGeo.key === key) return _flowGeo.geo;
  const geo: FlowGeo[] = [];
  for (const f of FLOWS || []) {
    // unwrap the longitudes so a Pacific crossing runs across 180°, not back across the world
    const P: number[][] = [];
    let prev = f.path[0][0];
    for (const [lon0, lat] of f.path) {
      let lon = lon0;
      while (lon - prev > 180) lon -= 360;
      while (lon - prev < -180) lon += 360;
      prev = lon;
      P.push([(lon + 180) / 360 * host.MW, host.py(lat)]);
    }
    const out: number[] = [];
    for (let i = 0; i < P.length - 1; i++) {
      const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
      const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 3));
      for (let k = 0; k < n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t;
        for (let c = 0; c < 2; c++) {
          out.push(0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3));
        }
      }
    }
    out.push(P[P.length - 1][0], P[P.length - 1][1]);
    const pts = Float32Array.from(out), m = pts.length / 2, t = new Float32Array(m);
    let len = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < m; i++) {
      if (i) len += Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
      t[i] = len;
      x0 = Math.min(x0, pts[2 * i]); x1 = Math.max(x1, pts[2 * i]); y0 = Math.min(y0, pts[2 * i + 1]); y1 = Math.max(y1, pts[2 * i + 1]);
    }
    for (let i = 0; i < m; i++) t[i] /= len || 1;
    // a route that runs past the edge of the world is drawn a second time, a world over
    const shifts = [0];
    if (x0 < 0) shifts.push(host.MW);
    if (x1 > host.MW) shifts.push(-host.MW);
    geo.push({ f, pts, t, len, bb: [x0, y0, x1, y1], shifts });
  }
  _flowGeo = { key, geo };
  return geo;
}
/** How present a flow is in a (fractional) year: easing in around its start and out
 *  around its end, over 8% of its span (between ~1 and 20 years). */
function flowAlpha(f: FlowRec, y: number): number {
  const r = clamp((f.end - f.start) * 0.08, 0.8, 20) / 2;
  if (y < f.start - r || y > f.end + r) return 0;
  return sstep(f.start - r, f.start + r, y) * (1 - sstep(f.end - r, f.end + r, y));
}
let _flowYear: { key: string; list: { g: FlowGeo; a: number }[] } | null = null;
function flowsAt(host: MapHost, y: number): { g: FlowGeo; a: number }[] {
  const geo = flowGeometry(host), key = `${Math.round(y * 10)}|${_flowGeo!.key}`;
  if (_flowYear && _flowYear.key === key) return _flowYear.list;
  const list: { g: FlowGeo; a: number }[] = [];
  for (const g of geo) { const a = flowAlpha(g.f, y); if (a > 0.02) list.push({ g, a }); }
  _flowYear = { key, list };
  return list;
}
/** widths, in CSS px: a ribbon's width where it leaves; a line's stroke */
const flowW0 = (f: FlowRec) => 4 + 3.2 * f.volume;
const flowLW = (f: FlowRec) => f.kind === 'trade' ? 1.2 + 0.8 * f.volume
  : f.kind === 'disease' ? 1.8 + 0.5 * f.volume : f.kind === 'belief' ? 1.3 + 0.45 * f.volume : 1.5;
const isRibbon = (k: FlowKind) => k === 'people' || k === 'forced';
/** the vertex index at a fraction of a route's length */
function flowIdx(t: Float32Array, q: number): number {
  let lo = 0, hi = t.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (t[mid] < q) lo = mid; else hi = mid; }
  return lo;
}
/** One flow, in screen space. Returns false when it fell off the screen. */
function drawFlow(ctx: CanvasRenderingContext2D, d: FlowDrawn, T: Tokens, a: number, emph: boolean) {
  const { g, sx, sy } = d, f = g.f, m = sx.length, col = flowColor(f.kind, T);
  const lw = d.lw * (emph ? 1.3 : 1);
  ctx.setLineDash([]);
  if (isRibbon(f.kind)) {
    // the ribbon: offset either side of the route by half its width, tapering
    const w0 = d.w0 * (emph ? 1.15 : 1);
    ctx.beginPath();
    const side = (sgn: number, i: number) => {
      const i0 = Math.max(0, i - 1), i1 = Math.min(m - 1, i + 1);
      let tx = sx[i1] - sx[i0], ty = sy[i1] - sy[i0]; const L = Math.hypot(tx, ty) || 1; tx /= L; ty /= L;
      const w = w0 * (1 - 0.65 * g.t[i]) / 2 * sgn;
      return [sx[i] - ty * w, sy[i] + tx * w];
    };
    for (let i = 0; i < m; i++) { const [x, y] = side(1, i); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    for (let i = m - 1; i >= 0; i--) { const [x, y] = side(-1, i); ctx.lineTo(x, y); }
    ctx.closePath();
    ctx.globalAlpha = a * (f.kind === 'forced' ? 0.32 : 0.24) * (emph ? 1.4 : 1);
    ctx.fillStyle = col; ctx.fill();
  } else {
    // a casing in the ground's colour, so a line reads over a busy colony
    ctx.beginPath(); ctx.moveTo(sx[0], sy[0]);
    for (let i = 1; i < m; i++) ctx.lineTo(sx[i], sy[i]);
    if (f.kind === 'trade') { ctx.globalAlpha = a * 0.55; ctx.strokeStyle = T.bg; ctx.lineWidth = lw + 2.4; ctx.stroke(); }
    ctx.setLineDash(f.kind === 'disease' ? [0.01, lw * 2.4] : f.kind === 'belief' ? [3 * lw + 4, 2 * lw + 2] : []);
  }
  ctx.beginPath(); ctx.moveTo(sx[0], sy[0]);
  for (let i = 1; i < m; i++) ctx.lineTo(sx[i], sy[i]);
  ctx.globalAlpha = a * (isRibbon(f.kind) ? 0.85 : 0.92);
  ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke();
  ctx.setLineDash([]);
  // arrowheads along the way: direction, not a destination pin
  let L = 0;
  for (let i = 1; i < m; i++) L += Math.hypot(sx[i] - sx[i - 1], sy[i] - sy[i - 1]);
  const at = L < 70 ? [0.6] : L < 360 ? [0.36, 0.72] : [0.25, 0.5, 0.75];
  const sz = isRibbon(f.kind) ? 4.5 + f.volume * 0.9 : 3.5 + lw * 1.1;
  ctx.fillStyle = col; ctx.globalAlpha = a;
  for (const q of at) {
    const i = Math.min(m - 2, flowIdx(g.t, q));
    const dx = sx[i + 1] - sx[i], dy = sy[i + 1] - sy[i]; if (!dx && !dy) continue;
    ctx.save(); ctx.translate(sx[i], sy[i]); ctx.rotate(Math.atan2(dy, dx));
    ctx.beginPath(); ctx.moveTo(sz, 0); ctx.lineTo(-sz * 0.7, -sz * 0.62); ctx.lineTo(-sz * 0.35, 0); ctx.lineTo(-sz * 0.7, sz * 0.62); ctx.closePath();
    ctx.fill(); ctx.restore();
  }
  ctx.globalAlpha = 1;
}
/** A kind's line, as the key shows it: 22 px of the real thing. */
function flowSample(ctx: CanvasRenderingContext2D, k: FlowKind, x: number, y: number, T: Tokens) {
  const col = flowColor(k, T);
  ctx.save(); ctx.lineCap = 'round';
  if (isRibbon(k)) {
    ctx.globalAlpha = k === 'forced' ? 0.32 : 0.24; ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(x, y - 4.5); ctx.lineTo(x + 22, y - 1.8); ctx.lineTo(x + 22, y + 1.8); ctx.lineTo(x, y + 4.5); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 0.9; ctx.lineWidth = 1.4;
  } else ctx.lineWidth = k === 'trade' ? 3 : 2.2;
  ctx.setLineDash(k === 'disease' ? [0.01, 5] : k === 'belief' ? [7, 4] : []);
  ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(x + 1, y); ctx.lineTo(x + 21, y); ctx.stroke();
  ctx.restore();
}

/** What the Ideas / Tech & trade key calls the fields, and its ⓘ line. */
const FIELD_WHAT: Record<'ideas' | 'tech' | 'both', [string, string]> = {
  tech: ['Tech & trade', 'Where each technology began and how far it had spread by this year. Modelled.'],
  ideas: ['Ideas', 'Where each idea began and how far it had spread by this year. Modelled.'],
  both: ['Ideas, tech & trade', 'Where each idea and technology began and how far it had spread by this year. Modelled.'],
};
/** The key card: at most this wide, this many entries, this far in from the right
 *  (population.ts LEGEND_R, so it lines up with Habitation's and clears the zoom buttons). */
const KEY_W = 220, KEY_N = 6, KEY_R = 58;

/** A state's very light tint on the plain land: its identity hue (sovColor), 9% of the way. */
const _stTint = new Map<string, string>();
function stateTint(sov: string, ground: string): string {
  const k = ground + sov; let c = _stTint.get(k);
  if (!c) {
    const src = sovColor(sov), m = /^hsl\(([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\)$/.exec(src);
    let hex = src;
    if (m) {
      const h = +m[1], sa = +m[2] / 100, l = +m[3] / 100, a = sa * Math.min(l, 1 - l);
      const f = (n: number) => { const q = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(q - 3, 9 - q, 1)))); };
      hex = '#' + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join('');
    }
    _stTint.set(k, c = /^#[0-9a-f]{6}$/i.test(hex) ? mix(ground, hex, 0.09) : ground);
  }
  return c;
}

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
  /** the flows drawn on the last paint, in screen space (hover, labels, key) */
  _flows: [] as FlowDrawn[],
  /** the flow under the mouse: drawn emphasised, the others step back */
  _flowHot: null as string | null,
  /** the screen-resolution pictures of the last settled view (fields, Habitation) */
  _sharp: {} as Record<string, Sharp>,
  _sharpT: 0 as any,
  _sharpGo: false,
  /** The wash that is on, if any. Under one, map.ts draws States as outlines.
   *  IDEAS AND TECH COUNT AS ONE FOR THAT (owner, 12. 12. 2026: with States on the
   *  colonies "nearly vanish" into the full fills): the States step back to thin
   *  outlines over a very light tint (paintLand), so the colonies are the figure.
   *  With neither on, full fills come back. Habitation/Horizon keep precedence. */
  wash(): LayerId | null {
    if (this.host?.deep()) return null;
    return WASHES.find(w => this.on[w]) || (this.on.ideas ? 'ideas' : this.on.tech ? 'tech' : null);
  },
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
        if (typeof p.life === 'boolean') Life.explicit = p.life;   // missing: Life follows the age (life.ts)
      }
    } catch { /* defaults */ }
  },
  save() {
    try { localStorage.setItem(KEY, JSON.stringify({ ...this.on, life: Life.explicit ?? undefined })); } catch { /* session only */ }
  },
  set(id: LayerId, v: boolean) {
    this.load();                                     // a redirect may set one before the first paint
    this.on[id] = v;
    if (id === 'life') Life.explicit = v;
    if (v && WASHES.includes(id)) for (const w of WASHES) if (w !== id) this.on[w] = false;
    this.save();
    this.syncChips();
    if (!v && !this.on.borders) hideTip();
    this.host?.render();
    window.dispatchEvent(new Event('tl-layers'));   // the bottom rail's marks follow the layers (railevents.ts)
  },
  /** The layers on the map now, with their swatches, for the bottom rail (railevents.ts). */
  active(): { id: LayerId; sw: string; label: string }[] { this.load(); return LAYERS.filter(L => this.pressed(L.id)).map(L => ({ id: L.id, sw: L.sw, label: L.label })); },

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
          key: L.id, label: L.label, title: L.title, pic: PIC[L.id], group: L.group,
          pressed: () => this.pressed(L.id), toggle: () => this.set(L.id, !this.pressed(L.id)),
        })),
      });
      // BEFORE HISTORY THE ONE LAYER IS LIFE: its own small Layers menu while the main bar steps aside
      const life = LAYERS.find(L => L.id === 'life')!;
      this._deepBar = mountFilterSet(bar, { views: ['map'] }, [{
        label: 'Layers', icon: LAYERS_ICON,
        chips: [{ key: 'life', label: life.label, title: life.title, pic: PIC.life, group: life.group,
          pressed: () => this.pressed('life'), toggle: () => this.set('life', !this.pressed('life')) }],
        summary: () => { const on = this.pressed('life'); return { text: on ? 'Life' : 'No layers', stack: on ? [PIC.life] : [], aria: `Layers: ${on ? 'Life' : 'none'}` }; },
      }]);
      subscribeRegions(() => { if (host.cv.clientWidth) host.render(); });
    }
    host.cv.addEventListener('pointermove', e => this.onMove(e));
    TimeStore.subscribe(() => this.syncDeep());
    onThumbsReady(() => { if (this.on.people && host.cv.clientWidth && !host.deep()) host.render(); });
    this.syncDeep();
  },
  syncChips() { this._bar?.sync(); this._deepBar?.sync(); },
  _deepBar: null as RegionBar | null,
  /** Is a layer on? Life without the reader's own choice follows the age (life.ts). */
  pressed(id: LayerId): boolean { return id === 'life' ? Life.isOn() : this.on[id]; },
  /** Before history there is nothing to layer and no region to filter: the bar steps aside. */
  syncDeep() {
    if (this._bar && this.host) {
      const deep = this.host.deep();
      this._bar.setOff(deep);
      this._deepBar?.setOff(!deep);
      // the default flips at ~10,000 years ago: re-sync only when it does (a per-frame
      // sync cost ~2 ms of every Habitation year step, 12. 12. 2026)
      const lifeOn = Life.isOn();
      if (Life.explicit === null && lifeOn !== this._lifeOn) { this.syncChips(); window.dispatchEvent(new Event('tl-layers')); }
      this._lifeOn = lifeOn;
    }
  },
  _lifeOn: null as boolean | null,

  /**
   * Called by WorldMap.paint() at the end of a historical frame, with the world
   * transform already popped: everything here is drawn in CSS pixels, so a dot
   * is the same size at every zoom and a name never scales into a smear.
   */
  paint(ctx: CanvasRenderingContext2D, host: MapHost, dim: Dim) {
    try { this.bind(host); this._paint(ctx, host, dim); this.paintFlowNames(ctx, host, dim); } catch (e) { console.error(e); }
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
    // States under Ideas/Tech: each territory a VERY light tint of its own hue, so the
    // states still read as states while the colonies on top are the figure
    const w = this.wash(), host = this.host;
    if (this.on.borders && host && (w === 'ideas' || w === 'tech')) {
      for (const { f, p } of host.buildPaths(host.year())) {
        const sov = (f.sov || '').trim(); if (!sov || sov === '?') continue;
        ctx.fillStyle = stateTint(sov, fill); ctx.fill(p, 'evenodd');
      }
    }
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
    const h0 = this.hitAt(e.clientX - r.left, e.clientY - r.top, coarse ? 10 : 4);
    // a flow with a record behind it selects it, like any mark; one without lets the click through
    const fw = h0 ? null : this.flowAt(e.clientX - r.left, e.clientY - r.top, coarse ? 10 : 5);
    if (fw && fw.g.f.subject) { SelCard.select(fw.g.f.subject, new DOMRect(e.clientX - 7, e.clientY - 7, 14, 14)); return true; }
    const h = h0 || (fl ? { id: fl.it.id, b: [], it: fl.it } : null);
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
    const h0 = this.hitAt(e.clientX - r.left, e.clientY - r.top);
    const fw = h0 && !h0.id.startsWith('flow:') ? null : this.flowAt(e.clientX - r.left, e.clientY - r.top, 5)
      || (h0 ? this._flows.find(d => 'flow:' + d.g.f.id === h0.id) || null : null);
    const hot = fw ? fw.g.f.id : null;
    if (hot !== this._flowHot) { this._flowHot = hot; host.render(); }
    if (fw) {
      const f = fw.g.f;
      showTip(e.clientX, e.clientY, `<div class=t>${f.name}</div><div class=m>${FLOW_LABEL[f.kind]} · ${fmtRange(f.start, f.end)}`
        + `${f.subject ? ' · click to open' : ' · modelled route'}</div>`);
      host.cv.style.cursor = f.subject ? 'pointer' : ''; this._cursor = !!f.subject;
      return;
    }
    const h = h0 || (fl ? { id: fl.it.id, b: [], it: fl.it } : null);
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
      const extra = Life.tipAt(e.clientX - r.left, e.clientY - r.top) || this.hoverExtra(lon, lat);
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
    this._under = []; this._heat = null; this._fields = []; this._flows = [];
    if (host.deep()) return;
    try {
      this.bind(host);
      const T = tokens(), w = this.wash();
      // THE STORY OF LIFE, before history (life.ts); Habitation takes over from it at ~10,000 BCE
      const ago = (YREF - host.exactYear()) / 1e6;
      Life.habOn = w === 'pop';
      if (ago > LIFE_MIN) {
        Life.paint(ctx, { tx: host.tx, ty: host.ty, s: host.k * dim.s0, MW: host.MW, MH: host.MH, px: l => host.px(l), py: l => host.py(l),
          cw: dim.cw, ch: dim.ch, deep: false, rot: 0, t: ago, land: host.landPath(host.year()), T, light: (hexOklch(T.bg)[0] || 1) > 0.5 }, () => host.render());
      } else Life.clear(ago);
      const hA = Life.habitationAlpha(ago);
      if (w === 'pop' && hA > 0.01) { ctx.save(); ctx.globalAlpha = hA; this.paintPop(ctx, host, dim); ctx.restore(); }
      else if (w === 'horizon') this.paintHorizon(ctx, host, dim, T);
      this.paintFields(ctx, host, dim, T);
      this.paintFlows(ctx, host, dim, T);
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
      // on the land"): no raster mask any more — the land path clips on screen, below.
      _fcv = { cv, key, fields: this._fields };
    }
    const s = this._fs = host.k * dim.s0;
    ctx.save();
    clipLand(ctx, land, host.tx, host.ty, s);        // the coast: the vector path, crisp at any zoom
    ctx.globalAlpha = Math.min(1, FIELD_GAIN / FK);
    ctx.imageSmoothingEnabled = true;
    const sh = FIELD_STYLE === colonyStyle ? this.sharpView('fields', host, dim, key, (r, g) =>
      colonyRender('sharp', this._fields, g.nx, g.ny, (r.x - host.tx) / s, (r.y - host.ty) / s, g.c / s, g.c / s, host.MW, host.MH)) : null;
    if (sh) {
      (ctx as any).imageSmoothingQuality = 'high';
      ctx.drawImage(sh.cv, 0, 0, sh.cv.width, sh.cv.height, sh.x, sh.y, sh.w, sh.h);
    } else {
      // mid-gesture: the cached world picture, stretched, until the view settles
      (ctx as any).imageSmoothingQuality = 'low';   // 'high' costs a frame on software canvases
      ctx.translate(host.tx, host.ty); ctx.scale(s / FQ, s / FQ);
      ctx.drawImage(_fcv.cv, 0, 0);
    }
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

  /** FLOWS, under the names: the year's routes in screen space (see the block above FLOWS). */
  paintFlows(ctx: CanvasRenderingContext2D, host: MapHost, dim: Dim, T: Tokens) {
    if (!this.on.flows) return;
    if (!FLOWS) { void loadFlows().then(() => { if (this.on.flows && host.cv.clientWidth) host.render(); }); return; }
    const list = flowsAt(host, host.exactYear());
    if (!list.length) return;
    const s = host.k * dim.s0, { cw, ch } = dim, sel = SelStore.id;
    const out: FlowDrawn[] = [];
    for (const { g, a } of list) {
      // a flow whose both ends lie in regions the reader switched off steps back, whole
      const f = g.f, p0 = f.path[0], p1 = f.path[f.path.length - 1];
      const off = !geoOn(p0[0], p0[1]) && !geoOn(p1[0], p1[1]) && f.subject !== sel;
      for (const sh of g.shifts) {
        const x0 = host.tx + s * (g.bb[0] + sh), x1 = host.tx + s * (g.bb[2] + sh);
        const y0 = host.ty + s * g.bb[1], y1 = host.ty + s * g.bb[3];
        if (x1 < -30 || x0 > cw + 30 || y1 < -30 || y0 > ch + 30) continue;
        const m = g.pts.length / 2, sx = new Float32Array(m), sy = new Float32Array(m);
        for (let i = 0; i < m; i++) { sx[i] = host.tx + s * (g.pts[2 * i] + sh); sy[i] = host.ty + s * g.pts[2 * i + 1]; }
        out.push({ g, a: a * (off ? 0.3 : 1), sx, sy, w0: flowW0(f), lw: flowLW(f) });
      }
    }
    this._flows = out;
    const focus = this._flowHot || (sel && out.find(d => d.g.f.subject === sel)?.g.f.id) || null;
    // ribbons under lines; the one in focus last, the others a step back
    const rank = (d: FlowDrawn) => (d.g.f.id === focus ? 9 : isRibbon(d.g.f.kind) ? 0 : d.g.f.kind === 'trade' ? 1 : 2) * 10 - d.g.f.volume;
    ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const d of [...out].sort((p, q) => rank(p) - rank(q))) {
      const on = d.g.f.id === focus;
      drawFlow(ctx, d, T, on ? Math.max(d.a, 0.95) : focus ? d.a * 0.45 : d.a, on);
    }
    ctx.restore();
  },

  /** The flow under a canvas point, the nearest within its own half-width (+ slop). */
  flowAt(px: number, py: number, slop = 5): FlowDrawn | null {
    let best: FlowDrawn | null = null, bd = Infinity;
    for (const d of this._flows) {
      if (d.a < 0.15) continue;
      const half = (isRibbon(d.g.f.kind) ? d.w0 / 2 : d.lw / 2) + slop;
      const { sx, sy } = d;
      for (let i = 1; i < sx.length; i++) {
        const ax = sx[i - 1], ay = sy[i - 1], bx = sx[i] - ax, by = sy[i] - ay;
        if (Math.max(ax, sx[i]) < px - half || Math.min(ax, sx[i]) > px + half || Math.max(ay, sy[i]) < py - half || Math.min(ay, sy[i]) > py + half) continue;
        const L = bx * bx + by * by, t = L ? clamp(((px - ax) * bx + (py - ay) * by) / L, 0, 1) : 0;
        const dd = Math.hypot(ax + bx * t - px, ay + by * t - py);
        if (dd <= half && dd < bd) { bd = dd; best = d; }
      }
    }
    return best;
  },

  /**
   * FLOW NAMES, over everything, by the map's own collision rules: never on a mark
   * or a field's name already placed (this._hits), never on a state's name, inside
   * the frame; the biggest flows first, a handful only. A name sits beside its route
   * at the first free spot from the middle outwards.
   */
  paintFlowNames(ctx: CanvasRenderingContext2D, host: MapHost, dim: Dim) {
    if (!this.on.flows || !this._flows.length || host.deep()) return;
    const T = tokens(), { cw, ch } = dim, s = host.k * dim.s0, pad = 4;
    const taken: number[][] = this._hits.map(h => h.b);
    if (this.on.borders) for (const h of ((host as any)._lbl || []) as { b: number[] }[]) {
      taken.push([host.tx + s * h.b[0], host.ty + s * h.b[1], host.tx + s * h.b[2], host.ty + s * h.b[3]]);
    }
    const free = (b: number[]) => {
      if (b[0] < pad || b[1] < pad || b[2] > cw - pad || b[3] > ch - pad) return false;
      for (const o of taken) if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) return false;
      return true;
    };
    const sel = SelStore.id, focus = this._flowHot;
    const cap = clamp(Math.round(cw * ch / 110000), 3, 9);
    const font = 'italic ' + fontUI(12, 600);
    ctx.save(); ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    const seen = new Set<string>();
    const order = [...this._flows].filter(d => d.a >= 0.3)
      .sort((p, q) => +(q.g.f.id === focus || (!!sel && q.g.f.subject === sel)) - +(p.g.f.id === focus || (!!sel && p.g.f.subject === sel))
        || q.g.f.volume - p.g.f.volume || q.a - p.a);
    let n = 0;
    for (const d of order) {
      const f = d.g.f;
      if (seen.has(f.id) || (n >= cap && f.id !== focus)) continue;
      const w = ctx.measureText(f.name).width, m = d.sx.length;
      let done = false;
      for (const q of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
        const i = Math.min(m - 2, flowIdx(d.g.t, q));
        let tx = d.sx[i + 1] - d.sx[i], ty = d.sy[i + 1] - d.sy[i]; const L = Math.hypot(tx, ty) || 1; tx /= L; ty /= L;
        const off = (isRibbon(f.kind) ? d.w0 * (1 - 0.65 * q) / 2 : d.lw / 2) + 10;
        for (const sgn of [-1, 1]) {
          const cx = d.sx[i] - ty * off * sgn, cy = d.sy[i] + tx * off * sgn;
          // the box grows away from the route, so a steep route does not cross its own name
          const bx = cx + (Math.abs(ty) > 0.5 ? -ty * sgn * (w / 2) : 0);
          const b = [bx - w / 2 - 3, cy - 9, bx + w / 2 + 3, cy + 9];
          if (!free(b)) continue;
          taken.push(b); seen.add(f.id); n++; done = true;
          const ink = mix(flowColor(f.kind, T), T.ink, 0.35);
          ctx.globalAlpha = Math.min(1, d.a * 1.2);
          ctx.lineWidth = 3.6; ctx.strokeStyle = T.bg; ctx.strokeText(f.name, bx, cy);
          ctx.fillStyle = ink; ctx.fillText(f.name, bx, cy);
          const tip = `<div class=t>${f.name}</div><div class=m>${FLOW_LABEL[f.kind]} · ${fmtRange(f.start, f.end)}${f.subject ? ' · click to open' : ' · modelled route'}</div>`;
          this._hits.push({
            id: 'flow:' + f.id, b, tip,
            act: at => { if (f.subject) SelCard.select(f.subject, at); else showTip(at.x + at.width / 2, at.y + at.height / 2, tip); },
          });
          break;
        }
        if (done) break;
      }
    }
    ctx.restore();
  },

  /** The kinds of flow on the screen now, in the key's order. */
  flowKinds(): FlowKind[] {
    const on = new Set(this._flows.filter(d => d.a >= 0.1).map(d => d.g.f.kind));
    return FLOW_KINDS.filter(k => on.has(k));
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
    const t0 = performance.now();
    try { this.paintPopBody(ctx, host, dim); } finally {
      // read-only diagnostic, like __sharpMs: what the last Habitation paint cost (a year step rebuilds it)
      (globalThis as any).__habMs = +(performance.now() - t0).toFixed(2);
    }
  },
  paintPopBody(ctx: CanvasRenderingContext2D, host: MapHost, dim: Dim) {
    const h = Pop.heatLayer(host.exactYear());
    this._heat = h;
    if (!h) return;
    const s = host.k * dim.s0, y = host.year();
    const PQ = s > 2.5 ? 3 : 2;                      // sharper coasts once zoomed in
    // ON THE GREY MAP, NOT A RECOLOURED ONE (owner, 12. 12. 2026): the density is a
    // colony in one neutral ink over the plain land, transparent where nobody lived
    const T = tokens(), ink = habInk(T, (hexOklch(T.bg)[0] || 1) > 0.5);
    const key = `${y}|${host.MW}x${host.MH}|${PQ}|${ink}`;
    if (!_pcv || _pcv.key !== key || (_pcv.cv as any)._src !== h.cv) {
      const cv = _pcv?.cv || document.createElement('canvas');
      const W = Math.ceil(host.MW * PQ), H = Math.ceil(host.MH * PQ);
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      const g = cv.getContext('2d')!;
      g.setTransform(PQ, 0, 0, PQ, 0, 0); g.clearRect(0, 0, host.MW, host.MH);
      g.save();
      g.scale(host.MW / 360, host.MH / 145);         // the raster is in degrees from 180°W, 85°N
      g.imageSmoothingEnabled = true; (g as any).imageSmoothingQuality = 'high';
      g.drawImage(habitationColony(h, ink), 0, 0, h.nx * h.deg, h.ny * h.deg);
      g.restore();
      (cv as any)._src = h.cv;
      _pcv = { cv, key };
    }
    ctx.save();
    clipLand(ctx, host.landPath(y), host.tx, host.ty, s);   // nothing reaches the sea; the coast crisp
    ctx.imageSmoothingEnabled = true;
    const lonOf = (x: number) => ((x - host.tx) / s) / host.MW * 360 - 180;
    const latOf = (y2: number) => 85 - ((y2 - host.ty) / s) / host.MH * 145;
    const sh = this.sharpView('hab', host, dim, `${key}|${Pop.ixForYear(host.exactYear()).toFixed(3)}`, (r, g) =>
      habitationSharp(h, ink, g.nx, g.ny, i => lonOf(r.x + (i + 0.5) * g.c), j => latOf(r.y + (j + 0.5) * g.c), g.c));
    if (sh) {
      (ctx as any).imageSmoothingQuality = 'high';
      ctx.drawImage(sh.cv, 0, 0, sh.cv.width, sh.cv.height, sh.x, sh.y, sh.w, sh.h);
    } else {
      (ctx as any).imageSmoothingQuality = 'low';   // soft pictures; 'high' costs a frame on software canvases
      ctx.translate(host.tx, host.ty); ctx.scale(s / PQ, s / PQ);
      ctx.drawImage(_pcv.cv, 0, 0);
    }
    ctx.restore();
  },

  /**
   * THE SHARP PICTURE OF A SETTLED VIEW (see CRISP AT ANY ZOOM). Returns the screen-
   * resolution render for this exact view if there is one; otherwise null, and a
   * render is scheduled SHARP_MS after the view stops changing. `make` gets the
   * visible world rectangle in CSS px and its cell grid, and draws into a canvas.
   */
  sharpView(slot: 'fields' | 'hab', host: MapHost, dim: Dim, key: string,
    make: (r: { x: number; y: number }, g: { c: number; nx: number; ny: number }) => HTMLCanvasElement): Sharp | null {
    const s = host.k * dim.s0;
    const x0 = Math.max(0, Math.floor(host.tx)), y0 = Math.max(0, Math.floor(host.ty));
    const x1 = Math.min(dim.cw, Math.ceil(host.tx + s * host.MW)), y1 = Math.min(dim.ch, Math.ceil(host.ty + s * host.MH));
    if (x1 <= x0 || y1 <= y0) return null;
    const vk = `${key}|${host.tx.toFixed(1)},${host.ty.toFixed(1)},${s.toFixed(5)}|${dim.cw}x${dim.ch}`;
    const have = this._sharp[slot];
    if (have && have.key === vk) return have;
    if (!this._sharpGo) {
      clearTimeout(this._sharpT);
      this._sharpT = setTimeout(() => { this._sharpGo = true; try { host.render(); } finally { this._sharpGo = false; } }, SHARP_MS);
      return null;
    }
    const g = sharpGrid(slot, x1 - x0, y1 - y0);
    const src = sharpTimed(slot, () => make({ x: x0, y: y0 }, g));
    // keep a copy: the grid canvas is scratch, shared with the next render
    const cv = have?.cv || document.createElement('canvas');
    if (cv.width !== g.nx || cv.height !== g.ny) { cv.width = g.nx; cv.height = g.ny; }
    const cx = cv.getContext('2d')!; cx.clearRect(0, 0, g.nx, g.ny); cx.drawImage(src, 0, 0);
    return this._sharp[slot] = { key: vk, cv, x: x0, y: y0, w: g.nx * g.c, h: g.ny * g.c };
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

  /** Keys on top of everything: Habitation's ramp, the fields' swatches and the
   *  flows' line samples, as sections of ONE card. */
  paintKeys(ctx: CanvasRenderingContext2D, dim: Dim) {
    const heat = this.wash() === 'pop' && this._heat ? this._heat : null;
    const T = tokens(), lut = heat ? habLut(T, (hexOklch(T.bg)[0] || 1) > 0.5) : null;
    if (!this.legendFields(ctx, dim, lut) && lut) Pop.legendHeat(ctx, dim.cw, dim.ch, T, lut, HAB_ISO);
  },

  /**
   * THE KEY CARD. "Keep this window here professional and condensed" (owner,
   * 12. 12. 2026): per section a small caps title with the year and the one line on
   * what it is behind an ⓘ (hover, or a tap). Fields: the biggest drawn this year as
   * a tight swatch list (two columns past four). Flows: only the kinds on screen, a
   * line sample of each. Fits its content, at most KEY_W; Habitation's corner, type
   * scale and tokens; with Habitation on, its ramp is the first section. Returns
   * false when there is nothing to key but Habitation.
   */
  legendFields(ctx: CanvasRenderingContext2D, dim: Dim, lut: Uint8ClampedArray | null): boolean {
    const host = this.host;
    if (!host) return false;
    const shown = this.on.ideas || this.on.tech ? this._fields.filter(f => this.on[f.it.layer] && f.a >= 0.04) : [];
    const kinds = this.on.flows ? this.flowKinds() : [];
    const lifeRows = Life.keyRows().slice(0, KEY_N), lifeEx = Life.extinction();
    if (!shown.length && !kinds.length && !lifeRows.length) return false;
    const T = tokens();
    const P = 11, SW = 14, GAP = 10, LH = 16, FSW = 30;
    const yr = fmtYear(TimeStore.year);
    ctx.save();
    const capsW = (t: string) => { ctx.font = fontUI(11, 650); (ctx as any).letterSpacing = '0.6px'; const w = ctx.measureText(t).width + 18; (ctx as any).letterSpacing = '0px'; return w; };
    // ── the fields' section, measured ──
    let fHead = '', fInfo = '', fName = '', list: Field[] = [], more = 0, cols = 1, perCol = 0, fW = 0, hF = 0;
    if (shown.length) {
      const which = this.on.ideas && this.on.tech ? 'both' : this.on.tech ? 'tech' : 'ideas';
      [fName, fInfo] = FIELD_WHAT[which];
      fHead = `${fName} · ${yr}`.toUpperCase();
      // in the order they are drawn, top first: colonyRender lays the strongest on top
      const seen = new Set<string>();
      const rows = [...shown].sort((p, q) => q.a - p.a)
        .filter(f => !seen.has(f.it.label) && (seen.add(f.it.label), true));
      list = rows.slice(0, KEY_N); more = rows.length - list.length;
      cols = list.length > 4 ? 2 : 1; perCol = Math.ceil(list.length / cols);
      ctx.font = fontUI(12);
      const labW = Math.max(...list.map(f => ctx.measureText(f.it.label.replace(/^The /, '')).width));
      fW = Math.max(capsW(fHead), cols * (SW + labW) + (cols - 1) * GAP);
      hF = 24 + perCol * LH + (more ? 14 : 0) + 6;
    }
    // ── the flows' section, measured ──
    const flHead = `Flows · ${yr}`.toUpperCase();
    let flW = 0, hFl = 0;
    if (kinds.length) {
      ctx.font = fontUI(12);
      const labW = Math.max(...kinds.map(k => ctx.measureText(FLOW_LABEL[k]).width));
      flW = Math.max(capsW(flHead), FSW + labW);
      hFl = 24 + kinds.length * LH + 6;
    }
    // ── life's section, measured: the groups on the map now (life.ts) ──
    const lHead = lifeRows.length ? Life.keyHead() : '';
    let lW = 0, hL = 0;
    if (lifeRows.length) {
      ctx.font = fontUI(12);
      const labW = Math.max(...lifeRows.map(r => ctx.measureText(r.name).width), lifeEx ? ctx.measureText(lifeEx).width : 0);
      lW = Math.max(capsW(lHead), SW + labW);
      hL = 24 + (lifeRows.length + (lifeEx ? 1 : 0)) * LH + 6;
    }
    const w = Math.min(KEY_W, Math.max(fW, flW, lW, lut ? 196 - 2 * P : 0) + 2 * P);
    const hHeat = lut ? 52 : 0;
    const h = hHeat + hL + hF + hFl;
    const x = dim.cw - w - KEY_R, y = dim.ch - h - 12;
    ctx.fillStyle = T.panel; ctx.globalAlpha = .93; ctx.fillRect(x, y, w, h); ctx.globalAlpha = 1;
    ctx.strokeStyle = T.line; ctx.lineWidth = 1; ctx.strokeRect(x + .5, y + .5, w - 1, h - 1);
    const rule = (yy: number) => { ctx.strokeStyle = T.line; ctx.beginPath(); ctx.moveTo(x + P, yy + .5); ctx.lineTo(x + w - P, yy + .5); ctx.stroke(); };
    /** a section's caps title and its ⓘ */
    const head = (text: string, yy: number, id: string, tip: string) => {
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = T.ink2; ctx.font = fontUI(11, 650); (ctx as any).letterSpacing = '0.6px';
      const ht = fitText(ctx, text, w - 2 * P - 18);
      ctx.fillText(ht, x + P, yy + 16);
      const tw = ctx.measureText(ht).width;
      (ctx as any).letterSpacing = '0px';
      const ix = x + P + tw + 10, iy = yy + 12;
      ctx.strokeStyle = T.ink3; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(ix, iy, 5.5, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = T.ink3; ctx.font = fontUI(9, 700); ctx.textAlign = 'center';
      ctx.fillText('i', ix, iy + 3.2);
      ctx.textAlign = 'left';
      this._hits.push({ id, b: [ix - 8, iy - 8, ix + 8, iy + 8], tip, act: at => showTip(at.x + at.width / 2, at.y + at.height / 2, tip) });
    };
    if (lut) {
      Pop.heatKeyBody(ctx, x, y, w, T, lut, HAB_ISO);
      if (hL || hF || hFl) rule(y + hHeat);
    }
    if (hL) {
      const ly = y + hHeat;
      head(lHead, ly, 'key:life', Life.infoTip());
      ctx.font = fontUI(12); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      lifeRows.forEach((r, i) => {
        const cy = ly + 24 + i * LH;
        ctx.fillStyle = r.col; ctx.beginPath(); ctx.arc(x + P + 4, cy + 7, 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = T.ink2; ctx.fillText(fitText(ctx, r.name, w - 2 * P - SW), x + P + SW, cy + 11);
      });
      if (lifeEx) {
        ctx.fillStyle = T.ink3; ctx.font = 'italic ' + fontUI(12);
        ctx.fillText(fitText(ctx, lifeEx, w - 2 * P), x + P, ly + 24 + lifeRows.length * LH + 11);
      }
      if (hF || hFl) rule(ly + hL);
    }
    if (hF) {
      const fy = y + hHeat + hL, colW = (w - 2 * P - (cols - 1) * GAP) / cols;
      head(fHead, fy, 'key:fields', `<div class=t>${fName}</div><div class=m>${fInfo}</div>`);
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
      if (hFl) rule(fy + hF);
    }
    if (hFl) {
      const fy = y + hHeat + hL + hF;
      head(flHead, fy, 'key:flows', `<div class=t>Flows</div><div class=m>${FLOW_INFO}</div>`);
      kinds.forEach((k, i) => {
        const cy = fy + 24 + i * LH;
        flowSample(ctx, k, x + P, cy + 7, T);
        ctx.fillStyle = T.ink2; ctx.font = fontUI(12); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(fitText(ctx, FLOW_LABEL[k], w - 2 * P - FSW), x + P + FSW, cy + 11);
      });
    }
    ctx.restore();
    return true;
  },
};
