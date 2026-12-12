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
import {
  EVENTS, SelStore, TimeStore, catColor, clamp, evId, fmtRange, fontUI, hexOklch, hideTip,
  maxChroma, mix, oklchHex, showTip, textW, tokens, type Tokens,
} from './shared';
import { anyRegionOff, regionOn, subscribeRegions, type RegionKey } from './regions';
import { mountRegionBar, type RegionBar } from './regionbar';
import { REL, SPREADCAT } from './relations';
import { drawThumb, onThumbsReady } from './thumbs';
import { SelCard } from './selcard';

export type LayerId = 'borders' | 'people' | 'ideas' | 'tech';

/** What map.ts hands over: its projection and its paths, nothing more. */
export interface MapHost {
  cv: HTMLCanvasElement;
  tx: number; ty: number; k: number; MW: number; MH: number;
  px(lon: number): number; py(lat: number): number;
  year(): number; deep(): boolean;
  buildPaths(y: number): { f: any; p: Path2D }[];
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
  { id: 'people', label: 'People', sw: 'var(--tl-ink-2)', title: 'People — who was alive in this year, where they lived and worked' },
  { id: 'ideas', label: 'Ideas', sw: 'var(--tl-cat-belief)', title: 'Ideas — movements in belief, thought and the arts under way in this year' },
  { id: 'tech', label: 'Tech & trade', sw: 'var(--tl-cat-sci)', title: 'Tech & trade — how far key technologies and trade had spread by this year' },
];
const KEY = 'tl-map-layers';
const DEFAULT: Record<LayerId, boolean> = { borders: true, people: false, ideas: false, tech: false };

interface Item {
  id: string; kind: 'person' | 'idea' | 'spread'; layer: LayerId;
  name: string; label: string; lat: number; lon: number; place: string;
  start: number; end: number; cat: string; lvl: number;
  r?: number; a?: number;                       // spreads: reach in km, intensity 0–1
}
interface Hit { id: string; b: number[]; it: Item }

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
      r: f.radius, a: clamp(f.intensity, 0, 1),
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

export const MapLayers = {
  on: { ...DEFAULT } as Record<LayerId, boolean>,
  host: null as MapHost | null,
  _hits: [] as Hit[],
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
    this.on[id] = v;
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
    const items = all.filter(it => (this.on[it.layer] && (it.kind === 'spread' || geoOn(it.lon, it.lat))) || it.id === sel);
    if (!items.length) { ctx.restore(); return; }
    const X = (lon: number) => host.tx + s * host.px(lon);
    const Y = (lat: number) => host.ty + s * host.py(lat);
    const kmU = (host.MW / 360) / 111.32 * s;      // px per km at the equator

    // ── 1. AREAS: the spreads' reach, soft-edged, under everything else ──────
    const areas = items.filter(it => it.kind === 'spread');
    const crowd = Math.sqrt(Math.max(1, areas.length / 2));
    for (const it of areas) {
      const x = X(it.lon), y = Y(it.lat);
      const rr = Math.max(10, it.r! * kmU);
      // equirectangular stretch: a circle on the ground is wider on the map
      const sx = 1 / Math.max(0.35, Math.cos(it.lat * Math.PI / 180));
      if (x + rr * sx < 0 || x - rr * sx > cw || y + rr < 0 || y - rr > ch) continue;
      const hue = catColor(it.cat, T);
      // big reach is thin reach: a world-wide wash at full strength would
      // drown the borders under eight overlapping tints by 1900
      const a = clamp(0.34 * (0.35 + 0.65 * it.a!) * clamp(2600 / it.r!, 0.28, 1) / crowd, 0.04, 0.32)
        * (it.id === sel ? 1.6 : 1);
      ctx.save();
      ctx.translate(x, y); ctx.scale(sx, 1);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rr);
      g.addColorStop(0, rgba(hue, a)); g.addColorStop(0.6, rgba(hue, a * 0.7)); g.addColorStop(1, rgba(hue, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.fill();
      // THE REACH'S EDGE. A soft wash alone says "something here" but not how
      // far; a dashed hairline where the tint fades out says where it stops.
      ctx.setLineDash([5, 4]); ctx.lineWidth = 1.1 / sx;
      ctx.strokeStyle = rgba(hue, it.id === sel ? 0.9 : 0.5);
      ctx.beginPath(); ctx.arc(0, 0, rr * 0.82, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }

    // ── 2. MARKS: collision-avoided, capped by importance, on screen only ──────
    const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
    const area = cw * ch;
    const capPeople = clamp(Math.round(area / 30000), 6, 32);
    const capIdeas = clamp(Math.round(area / 42000), 4, 24);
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
    const fontP = fontUI(11.5, 600), fontI = 'italic ' + fontUI(11, 500), fontS = 'italic ' + fontUI(12, 600);
    ctx.textBaseline = 'middle';

    type Plan = { it: Item; ax: number; ay: number; cx: number; cy: number; D: number; lx: number; side: 1 | -1 | 0; w: number };
    const plans: Plan[] = [];

    // spreads: the name at the centre of the reach
    for (const it of areas) {
      const x = X(it.lon), y = Y(it.lat);
      if (x < 0 || x > cw || y < 0 || y > ch) continue;
      ctx.font = fontS;
      const w = textW(ctx, it.label, fontS);
      let done = false;
      for (const hard of [true, false]) {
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
    const capP = { n: 0, max: capPeople }, capI = { n: 0, max: capIdeas };
    const people = items.filter(it => it.kind === 'person');
    // "Renaissance" in the Arts lane and "The Renaissance" spread are the SAME
    // thing seen through two lenses (relations.ts 'same-as'): one name on the map
    const norm = (t: string) => t.toLowerCase().replace(/^the\s+/, '').trim();
    const spreadNames = new Set(areas.map(a => norm(a.name)));
    const ideas = items.filter(it => it.kind === 'idea' && (it.id === sel || !spreadNames.has(norm(it.name))));
    const selIt = items.find(it => it.id === sel && it.kind !== 'spread');
    if (selIt) placeMark(selIt, selIt.kind === 'person' ? (coarse ? 22 : 20) : 11, selIt.kind === 'person' ? fontP : fontI, selIt.kind === 'person' ? capP : capI);
    for (const it of people) if (it !== selIt) placeMark(it, coarse ? 22 : 20, fontP, capP);
    for (const it of ideas) if (it !== selIt) placeMark(it, 11, fontI, capI);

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
      if (it.kind === 'spread') {
        ctx.font = fontS; ctx.textAlign = 'center';
        halo(it.label, p.cx, p.cy, mix(hue, T.ink, 0.45));
        if (on) { ctx.fillStyle = T.ink; ctx.fillRect(p.cx - p.w / 2, p.cy + 8, p.w, 1.5); }
        this._hits.push({ id: it.id, b: [p.cx - p.w / 2 - 3, p.cy - 9, p.cx + p.w / 2 + 3, p.cy + 9], it });
        continue;
      }
      const r = p.D / 2;
      if (it.kind === 'person') {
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
      } else {
        // an idea: a small diamond in its domain's hue
        const q = r + (on ? 1.5 : 0);
        ctx.beginPath();
        ctx.moveTo(p.cx, p.cy - q); ctx.lineTo(p.cx + q, p.cy); ctx.lineTo(p.cx, p.cy + q); ctx.lineTo(p.cx - q, p.cy); ctx.closePath();
        ctx.lineWidth = 2.4; ctx.strokeStyle = T.bg; ctx.stroke();
        ctx.fillStyle = hue; ctx.fill();
        if (on) { ctx.lineWidth = 1.6; ctx.strokeStyle = T.ink; ctx.stroke(); }
      }
      let b = [p.cx - r - 3, p.cy - r - 3, p.cx + r + 3, p.cy + r + 3];
      if (p.side) {
        ctx.font = it.kind === 'person' ? fontP : fontI; ctx.textAlign = 'left';
        halo(it.label, p.lx, p.cy, it.kind === 'person' ? T.ink : mix(hue, T.ink, 0.4));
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
    // last drawn is on top
    for (let i = this._hits.length - 1; i >= 0; i--) {
      const h = this._hits[i];
      if (x >= h.b[0] - slop && x <= h.b[2] + slop && y >= h.b[1] - slop && y <= h.b[3] + slop) return h;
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
    const h = this.hitAt(e.clientX - r.left, e.clientY - r.top, coarse ? 10 : 4);
    if (h) {
      const it = h.it;
      const rect = new DOMRect(e.clientX - 7, e.clientY - 7, 14, 14);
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
    const h = this.hitAt(e.clientX - r.left, e.clientY - r.top);
    if (h) {
      const it = h.it;
      const when = it.kind === 'spread' ? `${fmtRange(it.start, it.end)} · reach about ${Math.round(it.r! / 100) * 100} km here`
        : fmtRange(it.start, it.end);
      const where = it.place ? ` · ${it.place}` : '';
      showTip(e.clientX, e.clientY, `<div class=t>${it.name}</div><div class=m>${when}${where} · click to open</div>`);
      host.cv.style.cursor = 'pointer'; this._cursor = true;
      return;
    }
    if (this._cursor) { host.cv.style.cursor = ''; this._cursor = false; }
    // borders off: the territory under the pointer is not on show, so neither is its name
    if (!this.on.borders) hideTip();
  },
};
