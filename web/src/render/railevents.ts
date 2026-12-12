/* =============================================================================
   railevents.ts — THE MAP'S ESSENTIAL EVENTS ON THE BOTTOM RAIL.

   "Based on whats selected we could show the most essential events on the map
   on the bottom" (owner, 12. 12. 2026). On the Map, the rail carries a small
   dot for the most essential moments of each layer that is ON, in that layer's
   colour (the swatch of its chip in the Layers menu):
     · States       the political turning points (power and war, by importance);
     · Habitation   farming, the first towns and cities, the billions;
     · Life         its fossil milestones (life.json) — the mass extinctions are
                    already named on the rail by eras.ts MARKS, so not repeated;
     · Ideas, Tech  the breakthroughs (belief/art and science events, spreads);
     · Flows        the big migrations and trade routes (flows.json, by volume);
     · People       a handful of the most important lives, at mid-life.

   FEW WHEN ZOOMED OUT, MORE AS YOU ZOOM IN. Every candidate has a score (lower
   is more important: the corpus's `lvl`, or the layer's own ranking). The bar
   holds a count that grows as the rail's window narrows (a handful across
   3,000 years); the layers on take it in turns, each its best first, placed
   with a minimum gap — a dot that would crowd one already placed is dropped,
   never overlapped.

   Hover names it with its year; a click goes there (the dot is a
   `.tl-scale__ev` button with data-y, so Lab.tsx's rail handler takes it).
   timerail.ts railPaint appends railEvents() to its marks, and repaints when
   a layer is toggled (the 'tl-layers' window event).
============================================================================= */
import { EVENTS, YREF, evId, fmtBig, tv, ty } from './shared';
import { MapLayers, type LayerId } from './maplayers';
import { Life } from './life';
import { REL } from './relations';
import { MARKS } from './globe/eras';

interface Cand { y: number; name: string; layer: LayerId; score: number }

/** Habitation's own milestones: how people came to live where they do. [year, name, score] */
const HAB: [number, string, number][] = [
  [-10000, 'Farming begins', 1], [-7400, 'Çatalhöyük, an early town', 2.6], [-3500, 'First cities (Uruk)', 1],
  [-1, 'World: ~250 million people', 3], [1347, 'Black Death', 2], [1804, '1 billion people', 1.2],
  [1927, '2 billion people', 2.4], [1960, '3 billion people', 3.4], [1974, '4 billion people', 3.4],
  [1987, '5 billion people', 3.4], [1999, '6 billion people', 3], [2007, 'Half the world in cities', 2.2],
  [2011, '7 billion people', 3.4], [2022, '8 billion people', 2.2],
];
/** Life's milestones that rank above the rest (the household names) */
const LIFE_TOP = new Set(['Burgess Shale', 'Tiktaalik', 'Archaeopteryx', 'Lucy', 'Jebel Irhoud']);

let _flows: { name: string; kind: string; start: number; volume: number }[] | null = null;
let _flowsReq = false;
function flows() {
  if (!_flows && !_flowsReq && typeof fetch !== 'undefined') {
    _flowsReq = true;
    fetch('/data/flows.json').then(r => (r.ok ? r.json() : { flows: [] }))
      .then((j: any) => { _flows = (j?.flows || []).filter((f: any) => Number.isFinite(f?.start)); })
      .catch(() => { _flows = []; })
      .finally(() => window.dispatchEvent(new Event('tl-layers')));
  }
  return _flows || [];
}

const laneOf = (id: string) => { const m = /^lane:([A-Z]{2}):/.exec(id); return m ? m[1] : null; };
/** a deep-time MARK already names this moment (within 4% of its age) */
const marked = (ma: number) => MARKS.some(m => Math.abs(m.ma - ma) <= 0.04 * Math.max(m.ma, ma));

/** Every candidate for the layers on, cached per (layers, corpus size). */
let _cands: { key: string; list: Cand[] } | null = null;
function candidates(on: Set<LayerId>): Cand[] {
  const fl = flows(), ms = on.has('life') ? Life.milestones() : [];
  const key = `${[...on].sort().join()}|${EVENTS.length}|${REL.spreads.length}|${fl.length}|${ms.length}`;
  if (_cands && _cands.key === key) return _cands.list;
  const out: Cand[] = [];
  for (const ev of EVENTS) {
    const s = ev[0], e = ev[1] || ev[0], lvl = ev[4] || 3, cat = ev[6], t = ev[7], name = String(ev[2]);
    if (!Number.isFinite(s)) continue;
    if (t === 'life') {
      // a life at its middle: the year the People layer surely shows them
      if (on.has('people') && lvl <= 3) out.push({ y: Math.round(s + Math.min(40, (e - s) / 2)), name, layer: 'people', score: lvl - (laneOf(evId(ev)) ? 0 : 0.6) + 0.4 });
      continue;
    }
    if (t === 'zone' || t === 'era' || s < -12000) continue;      // territories are the map itself; deep time is Life's
    const lane = laneOf(evId(ev));
    if (on.has('borders') && (cat === 'power' || cat === 'war') && !lane) out.push({ y: s, name, layer: 'borders', score: lvl });
    else if (on.has('tech') && (cat === 'sci' || lane === 'TE' || lane === 'MD')) out.push({ y: s, name, layer: 'tech', score: lvl + (lane ? 0.5 : 0) });
    else if (on.has('ideas') && (cat === 'belief' || cat === 'art')) out.push({ y: s, name, layer: 'ideas', score: lvl + (lane ? 0.5 : 0) });
  }
  for (const sp of REL.spreads) {
    const L: LayerId = sp.kind === 'technology' || sp.kind === 'economy' ? 'tech' : 'ideas';
    if (on.has(L) && Number.isFinite(sp.start)) out.push({ y: sp.start, name: sp.name, layer: L, score: 2.2 });
  }
  if (on.has('pop')) for (const [y, name, score] of HAB) out.push({ y, name, layer: 'pop', score });
  if (on.has('flows')) for (const f of fl) out.push({ y: f.start, name: f.name, layer: 'flows', score: 4.4 - 0.8 * (f.volume || 1) });
  for (const [name, ma] of ms) {
    if (marked(ma)) continue;
    out.push({ y: YREF - ma * 1e6, name, layer: 'life', score: LIFE_TOP.has(name) ? 1 : 1.8 });
  }
  // best first; a fixed tiebreak (older first, then name) so equal scores never trade places
  out.sort((a, b) => a.score - b.score || a.y - b.y || (a.name < b.name ? -1 : 1));
  _cands = { key, list: out };
  return out;
}

/** min gap between dots, CSS px, and the most dots a bar of W px can hold */
const GAP = 14;
const capFor = (W: number) => Math.max(4, Math.round(W / 40));
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** True while the Map is the view on screen (the top filter carries the view). */
const onMap = () => typeof document !== 'undefined' && document.getElementById('topFilter')?.dataset.view === 'map';

/**
 * The rail's event dots for the window [a, a + span] (v units, shared.ts tv) on a
 * W px bar, as HTML for railPaint. '' off the Map or with no layer on.
 */
export function railEvents(a: number, span: number, W: number): string {
  if (!onMap() || !(span > 0) || !W) return '';
  let act: { id: LayerId; sw: string }[];
  try { act = MapLayers.active(); } catch { return ''; }
  if (!act.length) return '';
  const sw = new Map(act.map(L => [L.id, L.sw]));
  const list = candidates(new Set(act.map(L => L.id)));
  if (!list.length) return '';
  // HOW MANY: by the years the window spans. A history window of 3,000+ years gets a
  // handful (5); each tenfold narrowing adds ~7 more, up to what the bar's width holds.
  // Before history (past 12,000 BCE) the candidates are few and far apart — Life's
  // milestones, the first migrations — so up to 10, and the gap does the rest.
  const y0 = ty(a), y1 = ty(a + span), deep = y0 < -12000;
  const z = Math.max(0, Math.log10(3000 / Math.max(y1 - y0, 1)));      // decades zoomed in past 3,000 years
  const cap = Math.min(capFor(W), deep ? 10 : Math.round(5 + 7 * z));
  // EVERY LAYER ON GETS ITS SHARE: each layer's own list, best first; taken in rounds
  // (each layer's best, then each one's second …), so a layer with many top-ranked rows
  // (Flows' volumes, a war-heavy century) cannot fill the bar alone
  const per = new Map<LayerId, Cand[]>();
  for (const c of list) {
    if (c.y < y0 || c.y > y1) continue;
    const q = per.get(c.layer); if (q) q.push(c); else per.set(c.layer, [c]);
  }
  const queues = [...per.values()].sort((p, q) => p[0].score - q[0].score);
  const placed: number[] = [], at = queues.map(() => 0);
  let html = '';
  for (let round = 0, any = true; any && placed.length < cap; round++) {
    any = false;
    for (let k = 0; k < queues.length && placed.length < cap; k++) {
      // the next one of this layer that finds room (a crowded one is skipped, not overlapped)
      while (at[k] < queues[k].length) {
        const c = queues[k][at[k]++]; any = true;
        const x = (tv(c.y) - a) / span * W;
        if (x < 4 || x > W - 4 || placed.some(p => Math.abs(p - x) < GAP)) continue;
        placed.push(x);
        const tip = `${c.name} · ${fmtBig(c.y)}`;
        html += `<button type="button" tabindex="-1" class="tl-scale__ev tl-scale__lev" data-y="${c.y}" data-layer="${c.layer}" `
          + `style="left:${(x / W * 100).toFixed(3)}%;--tl-lev:${sw.get(c.layer)}" aria-label="${esc(tip)}" data-tip="${esc(tip)}"></button>`;
        break;
      }
    }
    if (round > 400) break;
  }
  return html;
}

/** Repaint the rail when the layers (or the data the marks need) change. */
export function onRailEventsChange(fn: () => void): void {
  if (typeof window !== 'undefined') window.addEventListener('tl-layers', fn);
}
