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
  EVENTS, SelStore, TimeStore, catColor, clamp, evId, fmtRange, fontUI, hexOklch, hideTip,
  maxChroma, mix, oklchHex, showTip, textW, tokens, type Tokens,
} from './shared';
import { anyRegionOff, regionOn, subscribeRegions, type RegionKey } from './regions';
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

/* WHERE A POINT IS, FOR THE REGION FILTER. The map greys ground, not polities: with
   Europe off, British India stays lit. Coarse lon/lat boxes in the Timeline's lane
   groups; Oceania rides with the Americas, as the polity data files it. */
export const MAP_REGIONS: readonly RegionKey[] = ['EU', 'ME', 'AS', 'AM'];
const REGION_BOX: Record<string, [number, number, number, number][]> = {
  AM: [[-180, -90, -25, 90], [110, -90, 180, -8]],
  EU: [[-25, 35, 26, 90], [26, 42.5, 60, 90]],
  ME: [[-25, -90, 26, 35], [26, -90, 63, 42.5]],
  AS: [[60, 42.5, 180, 90], [63, -90, 110, 42.5], [110, -8, 180, 42.5]],
};
export function geoRegion(lon: number, lat: number): RegionKey {
  if (lon < -25 || (lon >= 110 && lat < -8)) return 'AM';
  if (lon < 26) return lat >= 35 ? 'EU' : 'ME';
  if (lon < 60) return lat >= 42.5 ? 'EU' : 'ME';
  if (lon < 63) return lat >= 42.5 ? 'AS' : 'ME';
  return 'AS';
}
/** Is the ground at this point in a region the reader has on? */
export const geoOn = (lon: number, lat: number) => regionOn(geoRegion(lon, lat));
interface Dim { cw: number; ch: number; s0: number }

const LAYERS: { id: LayerId; label: string; title: string; sw: string }[] = [
  { id: 'borders', label: 'States', sw: 'var(--tl-cat-power)', title: 'States — empires, kingdoms and the lands of peoples, from the atlas' },
  { id: 'pop', label: 'Habitation', sw: 'var(--tl-cat-society)', title: 'Habitation — where people lived, as a modelled density wash' },
  { id: 'horizon', label: 'Horizon', sw: 'var(--tl-cat-reach)', title: 'Horizon — how far news from one city had got: click a city to stand there' },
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

/** '#rrggbb' at an alpha, for gradient stops. */
function rgba(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return `rgba(128,128,128,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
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
function fieldColor(id: string, light: boolean): string {
  const h = FIELD_HUES[hashOf(id) % FIELD_HUES.length], L = light ? 0.64 : 0.72;
  return oklchHex(L, Math.min(0.12, maxChroma(L, h) * 0.95), h);
}
const FQ = 1.25;                                   // offscreen pixels per world unit
const FK = 1.6;                                    // alpha headroom: faint wide fields band in 8 bits
let _fcv: { cv: HTMLCanvasElement; key: string; fields: Field[] } | null = null;
/** Habitation clipped to the land, in world units: a pan redraws one image, not a clip */
let _pcv: { cv: HTMLCanvasElement; key: string } | null = null;
let _ftmp: HTMLCanvasElement | null = null;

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
    const box = host.cv.parentElement;
    if (box && !this._bar) {
      // ONE ROW WITH THE REGIONS: the shared bar (regionbar.ts), the layers after its divider
      this._bar = mountRegionBar(box, {
        regions: MAP_REGIONS, label: 'What the map shows',
        extra: LAYERS.map(L => ({
          key: L.id, label: L.label, title: L.title, dot: L.sw,
          pressed: () => this.on[L.id], toggle: () => this.set(L.id, !this.on[L.id]),
        })),
      });
      this._bar.el.classList.add('tl-maplayers-bar');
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
    if (this._bar && this.host) this._bar.el.style.display = this.host.deep() ? 'none' : '';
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
    const people = items.filter(it => it.kind === 'person');
    const selIt = items.find(it => it.id === sel && it.kind === 'person');
    if (selIt) placeMark(selIt, coarse ? 22 : 20, fontP, capP);
    for (const it of people) if (it !== selIt) placeMark(it, coarse ? 22 : 20, fontP, capP);

    // ── 3. DRAW, back to front: leaders, marks, names ───────────────────────
    const halo = (text: string, x: number, y: number, ink: string) => {
      ctx.lineJoin = 'round';
      // an opaque halo: when there was no room but over an atlas name, the
      // mark's name has to read cleanly on top of it, not tangled through it
      ctx.lineWidth = 3.6; ctx.strokeStyle = T.bg; ctx.globalAlpha = 1;
      ctx.strokeText(text, x, y);
      ctx.globalAlpha = 1; ctx.fillStyle = ink;
      ctx.fillText(text, x, y);
    };
    for (const p of plans) {
      if (p.D && (p.cx !== p.ax || p.cy !== p.ay)) {
        const hue = catColor(p.it.cat, T);
        ctx.globalAlpha = 0.7; ctx.strokeStyle = T.ink2; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(p.ax, p.ay); ctx.lineTo(p.cx, p.cy); ctx.stroke();
        ctx.globalAlpha = 1; ctx.fillStyle = hue;
        ctx.beginPath(); ctx.arc(p.ax, p.ay, 2.4, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 1; ctx.strokeStyle = T.bg; ctx.stroke();
      }
    }
    for (const p of plans) {
      const it = p.it, on = it.id === sel, hue = catColor(it.cat, T);
      if (it.kind !== 'person') {
        const fl = fieldOf.get(it.id);
        ctx.font = fontS; ctx.textAlign = 'center';
        halo(it.label, p.cx, p.cy, mix(fl ? fl.col : hue, T.ink, 0.5));
        if (on) { ctx.fillStyle = T.ink; ctx.fillRect(p.cx - p.w / 2, p.cy + 8, p.w, 1.5); }
        this._hits.push({ id: it.id, b: [p.cx - p.w / 2 - 3, p.cy - 9, p.cx + p.w / 2 + 3, p.cy + 9], it });
        continue;
      }
      const r = p.D / 2;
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
        halo(it.label, p.lx, p.cy, T.ink);
        if (on) { ctx.fillStyle = T.ink; ctx.fillRect(p.lx, p.cy + 7.5, p.w, 1.5); }
        b = [Math.min(b[0], p.lx - 2), b[1], Math.max(b[2], p.lx + p.w + 2), b[3]];
      }
      this._hits.push({ id: it.id, b, it });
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

  /** THE REGIONS SWITCHED OFF GO GREY, NOT AWAY: a neutral veil over their land, with
   *  the borders faintly kept so the shapes still read. World transform up. */
  veil(ctx: CanvasRenderingContext2D, host: MapHost, land: Path2D, paths: { p: Path2D }[] | null, s: number, T: Tokens, light: boolean) {
    if (!anyRegionOff(MAP_REGIONS)) return;
    const clip = new Path2D();
    for (const k of MAP_REGIONS) {
      if (regionOn(k)) continue;
      for (const [x0, y0, x1, y1] of REGION_BOX[k]) {
        const X0 = host.px(x0), X1 = host.px(x1), Y0 = host.py(y1), Y1 = host.py(y0);
        clip.rect(X0, Y0, X1 - X0, Y1 - Y0);
      }
    }
    ctx.save();
    ctx.clip(clip);
    ctx.globalAlpha = 0.84; ctx.fillStyle = mix(plainLand(T, light), T.sea, 0.25); ctx.fill(land);
    if (paths) {
      ctx.globalAlpha = 0.28; ctx.lineWidth = 0.7 / s; ctx.strokeStyle = T.stroke;
      for (const { p } of paths) ctx.stroke(p);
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
      const it = { ...it0, lat, lon, r: km };
      out.push({
        it, x: host.px(lon), y: host.py(lat), r: km * wpk, sx: 1 / Math.max(0.35, Math.cos(lat * Math.PI / 180)),
        col: fieldColor(it.id, light), a: Math.min(a, 0.6), trail,
      });
    }
    return out;
  },

  paintFields(ctx: CanvasRenderingContext2D, host: MapHost, dim: Dim, T: Tokens) {
    const light = (hexOklch(T.bg)[0] || 1) > 0.5;
    const year = host.exactYear();
    const key = `${year.toFixed(1)}|${this.on.ideas}|${this.on.tech}|${SelStore.id}|${light}|${host.MW}x${host.MH}|${EVENTS.length}|${REL.spreads.length}`;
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
      // a field is a few overlapping lobes, not a disc: an organic edge, seeded per item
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
      for (const f of this._fields) {
        const seed = hashOf(f.it.id);
        for (const [x, y, r, sx] of f.trail) blob(x, y, Math.max(r, 1.5), sx, f.col, f.a * 0.3, seed);
        blob(f.x, f.y, Math.max(f.r, 1.5), f.sx, f.col, f.a, seed);
      }
      // one soft pass: the gradients' 8-bit dither otherwise shows as a fine grid once scaled up
      const out = cv.getContext('2d')!;
      out.clearRect(0, 0, W, H);
      out.filter = 'blur(1.5px)'; out.drawImage(tmp, 0, 0); out.filter = 'none';
      _fcv = { cv, key, fields: this._fields };
    }
    const s = this._fs = host.k * dim.s0;
    ctx.save();
    ctx.translate(host.tx, host.ty); ctx.scale(s / FQ, s / FQ);
    ctx.imageSmoothingEnabled = true; (ctx as any).imageSmoothingQuality = 'low';   // soft pictures; 'high' costs a frame on software canvases
    ctx.globalAlpha = 1 / FK;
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

  /** Keys on top of everything: Habitation's ramp. */
  paintKeys(ctx: CanvasRenderingContext2D, dim: Dim) {
    if (this.wash() === 'pop' && this._heat) Pop.legendHeat(ctx, dim.cw, dim.ch, tokens(), this._heat.lut);
  },
};
