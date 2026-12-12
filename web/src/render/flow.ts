/* eslint-disable @typescript-eslint/no-explicit-any */
// ================= FLOW ENGINE (empires + braided rivers) + ③ FLOW OF EMPIRES =================
// Ported from prototypes/partB.html. Ribbons() is shared with ⑥a braid.ts, exactly as in
// the original. Only change: `cv` is resolved in init().
import {
  $, POLITIES, SelStore, clamp, clearTextCache, fitCanvas, fmtRange, fmtYear, fontUI, hideTip, mix, reduceMotion,
  repaintOnFonts, showTip, textW, TimeStore, contrast, tokens, yearPill, type Tokens,
} from './shared';
import { SelCard } from './selcard';
import { REGION_NAME } from './layers';
import {
  bindPinch, slopFor, armSafariGestureGuard, refuseSafariGestures,
} from './gesture';
import { onThumbsReady, thumbImage, thumbInfo } from './thumbs';
import { regionOfPolity, regionOn, subscribeRegions, type RegionKey } from './regions';
import { mountRegionBar } from './regionbar';

/** A polity's weight at one year: linear between the curve's control points, 0 outside
 *  its span, 1 for anything that carries no curve at all. Module-level because the
 *  absolute scale's reference (refMaxTotal) has to read the same curve flowLayout does. */
function wAt(p: any, y: number): number {
  if (y < p.start || y > p.end) return 0;
  const Wt = p.weight;
  if (!Wt || !Wt.length) return 1;
  if (y <= Wt[0][0]) return Wt[0][1];
  if (y >= Wt[Wt.length - 1][0]) return Wt[Wt.length - 1][1];
  for (let i = 1; i < Wt.length; i++) {
    if (y <= Wt[i][0]) {
      const [ya, wa] = Wt[i - 1], [yb, wb] = Wt[i]; const t = (y - ya) / ((yb - ya) || 1); return wa + (wb - wa) * t;
    }
  }
  return 0;
}

/* ── THE ABSOLUTE SCALE'S REFERENCE ────────────────────────────────────────────
   "I would like to keep the size same when panning left/right — now it normalizes so
   that the biggest piece of current view takes up 100%."

   It did: the absolute mode divided by the tallest stack IN THE WINDOW, so a pan
   re-scaled the whole picture. Rome at year 100 measured 128px in one 800-year window
   and 75px in the next one along — and Bronze Age Egypt, alone in its own window, drew
   as thick as Rome. That destroys the one thing this view is for.

   The reference is now the tallest stack the CORPUS ever reaches, so px-per-weight-unit
   is a constant: two polities of equal weight are equally thick in any century, at any
   pan, at any zoom. It is computed exactly rather than sampled — the total is a sum of
   piecewise-linear curves, so its maximum sits on one of their control points — and
   cached per item set, because it is the same number for every frame of a drag.

   It follows the VISIBLE set (region chips filter `items` before we get here). That is
   a click, not a pan, so the picture is allowed to re-scale there; and without it,
   isolating Africa would draw the continent as a 5%-tall sliver of empty plate. */
const REF_CACHE = new Map<string, number>();

export function refMaxTotal(items: any[], sig = itemsSig(items)): number {
  const hit = REF_CACHE.get(sig); if (hit !== undefined) return hit;
  const ys = new Set<number>();
  for (const p of items) {
    ys.add(p.start); ys.add(p.end);
    if (Array.isArray(p.weight)) for (const kv of p.weight) if (kv[0] > p.start && kv[0] < p.end) ys.add(kv[0]);
  }
  let max = 0;
  for (const y of ys) { let t = 0; for (const p of items) t += wAt(p, y); if (t > max) max = t; }
  if (REF_CACHE.size > 64) REF_CACHE.clear();          // region chips can only mint so many sets
  REF_CACHE.set(sig, max);
  return max;
}

/* THE MODERN TAIL, TAMED (audit D24). With 335 polities the corpus total runs from 9 at
   3000 BCE to 322 in 1991 — the post-1945 wave of nation-states — and one fixed ruler sized
   to that peak drew the whole ancient world as a 60px band in the middle of an 800px plate,
   then flared into a needle at 2000. So the ruler is set by the KNEE instead: the total
   that 95% of the corpus's last five thousand years stay under. Up to the knee the scale is exactly what it
   was, one constant for every year and every pan (equal weight, equal thickness); above
   it the excess is compressed so the very peak stands only 15% taller than the knee. For
   the empires that is about 155, so everything before the 1770s is drawn 1.8x thicker and
   the modern tail is a shoulder rather than a spike. Religions (knee 41, peak 50) barely
   move; ideologies (knee and peak both 31) do not move at all. Cached with the max. */
const KNEE_CACHE = new Map<string, number>();
function refKnee(items: any[], sig: string): number {
  const hit = KNEE_CACHE.get(sig); if (hit !== undefined) return hit;
  let lo = Infinity, hi = -Infinity;
  for (const p of items) { if (p.start < lo) lo = p.start; if (p.end > hi) hi = p.end; }
  // over the last five thousand years only: a corpus that reaches back into prehistory
  // (Aboriginal Australian nations, 65,000 years) would otherwise be measured mostly on
  // millennia of one or two thin ribbons, and its knee would sit at the Bronze Age
  lo = Math.max(lo, hi - 5000);
  const tots: number[] = [];
  const step = Math.max(1, (hi - lo) / 2000);
  for (let y = lo; y <= hi; y += step) { let t = 0; for (const p of items) t += wAt(p, y); if (t > 0) tots.push(t); }
  tots.sort((a, b) => a - b);
  const k = tots.length ? tots[Math.min(tots.length - 1, Math.floor(tots.length * 0.95))] : 0;
  if (KNEE_CACHE.size > 64) KNEE_CACHE.clear();
  KNEE_CACHE.set(sig, k);
  return k;
}
const itemsSig = (items: any[]) => {
  let sig = String(items.length);
  for (const it of items) { let h = 0; for (let i = 0; i < it.id.length; i++) h = (h * 31 + it.id.charCodeAt(i)) >>> 0; sig += ',' + h; }
  return sig;
};

/* THE STACK'S ORDER DOES NOT MOVE WITH THE WINDOW. Who sits next to whom is a function
   of the item set alone (lineage, region, start), so a pan or a pinch, which only moves
   d0 and d1, gets the same answer every frame. It is kept per items ARRAY and its length
   (POLITIES only ever grows by push), so a caller that hands the same list again (Flow
   keeps its filtered list while the region chips stand) skips the sorts, and one that
   builds a fresh list each time (Connections) simply computes it as before. */
const ORDER_CACHE = new WeakMap<any[], { n: number; sig: string; hi: number; set: Map<string, any>; kids: Map<string, string[]>; pars: Map<string, string[]>; order: Map<string, number>; ord: any[] }>();
function lineageOrder(items: any[]) {
  const hit = ORDER_CACHE.get(items);
  if (hit && hit.n === items.length) return hit;
  const set = new Map(items.map(i => [i.id, i]));
  const kids = new Map<string, string[]>(), pars = new Map<string, string[]>();
  for (const it of items) { kids.set(it.id, []); pars.set(it.id, []); }
  for (const it of items) {
    for (const t of (it.to || [])) if (set.has(t) && t !== it.id) kids.get(it.id)!.push(t);
    for (const f of (it.from || [])) if (set.has(f) && f !== it.id) pars.get(it.id)!.push(f);
  }
  /* WEST AT THE TOP, EAST AT THE BOTTOM — ROUGHLY, WHICH IS THE WORD HE USED.
     "Make sure roughly the Flow view is from West on top all the way to East on bottom
     (roughly) so that we can orient in it a little bit."

     The old sequence — EU, ME, AS, AM, AF — was a list, not a direction: measured against
     a west-to-east ranking it scored a correlation of −0.06, i.e. no geography at all, so
     a reader had nothing to hold. This one runs by the region's longitude on the map every
     atlas prints and this app draws (equirectangular, Greenwich in the middle, the Americas
     down the left edge): AM ≈ 90°W, EU ≈ 12°E, AF ≈ 19°E, ME ≈ 40°E, AS ≈ 100°E. Reading
     that map left to right IS this order top to bottom, which is the whole point — the two
     views agree about where things are.

     WHY REGION AND NOT LONGITUDE ITSELF, which is the more literal reading: the corpus has
     no longitude for about half of these — a polity gets one only where it matches a
     feature in the map's 18 snapshots, and the ancient half never does. Worse, the ones
     that would have it are the ones it fits least: a single number for the British Empire,
     the Mongols or Portugal-and-Brazil is a fiction, and it would MOVE as the territory
     moved, which is layout changing without a click. Region is on 147 of 147 polities, it
     never moves, and five bands are what a reader can actually hold.

     THE AMERICAS ARE THE DELIBERATE CHOICE. By raw longitude they run to 172°W, so a
     strict sort would put them above Europe — which is where they are on the map, and also
     where the Pacific ones (Australia, Aotearoa, Hawai'i, the Lapita expansion: 5 of the
     33) are NOT. The region is 85% American, the reader's mental map is the Atlantic-
     centred one, and the alternative — Europe on top and the Americas at the bottom,
     reached by going east across the Pacific — makes the fifth of the plate a reader
     recognises fastest the hardest to find. So: Americas first, Oceania travelling with
     them, stated rather than hidden.

     LINEAGE STILL OWNS EVERYTHING BELOW A ROOT. Only the ROOTS are sorted; each root's
     descendants are then visited depth-first, so a fork stays beside its parent even when
     the child sits in another region — a Portuguese Brazil stays under Portugal. That is
     the trade, and measured it is not a loss: mean parent-child distance in the stack
     falls from 18.75 to 13.97 rows and the worst from 108 to 77, because the colonial
     lineages that leap Europe→Americas now leap between neighbouring bands. Edges within
     three rows (56.2%) and component spread (1.183) are unchanged to three decimals. */
  const REG = ['AM', 'EU', 'AF', 'ME', 'AS'];
  const rank = (p: any) => { const r = REG.indexOf(p.region); return r < 0 ? REG.length : r; };
  const roots = items.filter(i => pars.get(i.id)!.length === 0)
    .sort((a, b) => rank(a) - rank(b) || a.start - b.start);
  const order = new Map<string, number>(); let n = 0;
  const visit = (id: string) => {
    if (order.has(id)) return; order.set(id, n++);
    // siblings go west to east as well, and only then by date. A fork costs nothing to
    // order this way — each child is visited with its whole subtree before the next one
    // starts, so adjacency to the parent is untouched — and it measurably tightens both
    // readings at once: mean parent-child distance 13.97 → 13.58 rows, edges landing
    // within three rows 56.2% → 58.4%, region blocks 31 → 28.
    const ks = kids.get(id)!.slice().sort((a, b) =>
      rank(set.get(a)) - rank(set.get(b)) || set.get(a).start - set.get(b).start);
    for (const k of ks) visit(k);
  };
  roots.forEach(r => visit(r.id));
  // whatever the roots could not reach — anything whose every parent is also its
  // descendant — lands in its own band too, rather than in a start-ordered tail that
  // would drop a European polity underneath Asia and undo the reading above.
  items.slice().sort((a, b) => rank(a) - rank(b) || a.start - b.start).forEach(i => visit(i.id));
  const ord = [...items].sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  let hi = -Infinity; for (const it of items) if (it.end > hi) hi = it.end;
  const r = { n: items.length, sig: '', hi, set, kids, pars, order, ord };
  ORDER_CACHE.set(items, r);
  return r;
}

// Lineage-ordered stacked ribbons: children sit next to their parent, so a split
// renders as a fork. Thickness = weight. This is the Histomap mechanic.
/** What a region change eases through: a weight factor per ribbon id, and the scale's
 *  reference and knee held between the two sets' so the plate does not jump at the end.
 *  `edges` adds a column on every birth and death (callers that hit-test by year only). */
export interface FlowLayoutOpt { fade?: Map<string, number>; ref?: number; knee?: number; edges?: boolean }

/** The scale's reference and knee for an item set, as flowLayout would read them. */
export function flowRef(items: any[]): { ref: number; knee: number } {
  const lo = lineageOrder(items);
  if (!lo.sig) lo.sig = itemsSig(items);
  const ref = refMaxTotal(items, lo.sig);
  return { ref, knee: Math.min(ref, refKnee(items, lo.sig)) };
}

export function flowLayout(items: any[], W: number, H: number, d0: number, d1: number, mode: string, opt: FlowLayoutOpt = {}) {
  const lo = lineageOrder(items), { set, kids, pars, order, ord } = lo;
  if (mode !== 'norm' && !lo.sig && opt.ref === undefined) lo.sig = itemsSig(items);
  const REF = mode === 'norm' ? 0 : (opt.ref !== undefined ? opt.ref : refMaxTotal(items, lo.sig));
  const KNEE = mode === 'norm' ? 0 : Math.min(REF, opt.knee !== undefined ? opt.knee : refKnee(items, lo.sig));
  const TOPD = KNEE > 0 ? Math.min(REF, KNEE * 1.15) : REF;      // the displayed peak
  /** a column's total as drawn: itself up to the knee, compressed above it */
  const shown = (t: number) => (t <= KNEE || REF <= KNEE ? t : KNEE + (t - KNEE) * (TOPD - KNEE) / (REF - KNEE));
  /* THE COLUMNS END ON THE WINDOW'S EDGE (audit N19). `y += STEP` stopped wherever the
     step ran out, up to a step short of d1, so the plate's right edge was whatever the
     last whole step happened to reach. N equal steps with the last one pinned to d1. */
  // The columns stop at the corpus's last year: past it every weight is 0, and the
  // zero-thickness end points pulled every living ribbon into one point at the stack's middle.
  const e1 = Math.max(d0 + 1e-6, Math.min(d1, lo.hi));
  const STEP = Math.max(2, (d1 - d0) / Math.max(W, 1) * 2);
  const N = Math.max(1, Math.ceil((e1 - d0) / STEP));
  // Only the ribbons whose span meets the window can weigh anything in it: wAt is exactly
  // 0 outside a span, so the rest add nothing to any column and draw no path. Walking just
  // these, in stack order, gives the same columns and paths as walking all of them.
  const live: number[] = [];
  for (let k = 0; k < ord.length; k++) if (!(ord[k].end < d0 || ord[k].start > e1)) live.push(k);
  const ys: number[] = [];
  for (let i = 0; i <= N; i++) ys.push(i === N ? e1 : d0 + (e1 - d0) * i / N);
  // Zoomed in, one step is many pixels and a birth or death tapered across all of it.
  // A column on each real start and end (and one a hair outside) puts the edge where it is.
  if (opt.edges && STEP / (e1 - d0) * W > 2.5) {
    const eps = Math.min(0.5, STEP / 4);
    for (const k of live) {
      const p = ord[k];
      if (p.start > d0 && p.start < e1) ys.push(p.start - eps, p.start);
      if (p.end > d0 && p.end < e1) ys.push(p.end, p.end + eps);
    }
    ys.sort((a, b) => a - b);
  }
  const fade = opt.fade;
  const cols: any[] = []; let maxTotal = 0;
  for (let i = 0; i < ys.length; i++) {
    const y = ys[i];
    if (i && y - ys[i - 1] < 1e-6) continue;
    const act: any[] = []; const ws = new Float64Array(ord.length); let tot = 0;
    for (const k of live) {
      let w = wAt(ord[k], y);
      if (fade && w > 0) { const f = fade.get(ord[k].id); if (f !== undefined) w *= f; }
      if (w > 0.001) { act.push([ord[k], w]); ws[k] = w; tot += w; }
    }
    if (tot > maxTotal) maxTotal = tot;
    cols.push({ y, act, tot, ws });
  }
  /* NO SEAMS (audit N19). A ribbon used to start on a vertical edge at its first column
     while the ribbons below it slid down by its thickness over the step before — a
     triangle that nothing covered, which drew as a pale streak at every birth and death
     and a wedge-shaped hole at every fork. Every ribbon now carries one zero-thickness
     point on each side of its span, at the exact place the stack gives it there, so a
     birth is a wedge opening from its neighbours' shared edge and the stack stays a
     partition: every pixel between its top and its bottom belongs to some ribbon. */
  const paths = new Map<string, any>();
  let ext0 = Infinity, ext1 = -Infinity;           // the stack's top and bottom over the window
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i], prev = cols[i - 1], next = cols[i + 1];
    const scale = mode === 'norm' ? (c.tot > 0 ? H / c.tot : 0)
      : (TOPD > 0 && c.tot > 0 ? H * 0.94 / TOPD * shown(c.tot) / c.tot : 0);
    let acc = mode === 'norm' ? 0 : (H - c.tot * scale) / 2;
    if (c.tot > 0) { if (acc < ext0) ext0 = acc; if (acc + c.tot * scale > ext1) ext1 = acc + c.tot * scale; }
    for (const k of live) {
      const w = c.ws[k], h = w * scale;
      if (w > 0 || (prev && prev.ws[k] > 0) || (next && next.ws[k] > 0)) {
        const p = ord[k];
        let a = paths.get(p.id); if (!a) { a = { p, top: [], bot: [] }; paths.set(p.id, a); }
        a.top.push([c.y, acc]); a.bot.push([c.y, acc + h]);
      }
      acc += h;
    }
  }
  if (!(ext1 > ext0)) { ext0 = H / 2; ext1 = H / 2; }
  return { paths, cols, order, kids, pars, set, maxTotal, ref: REF, ext: [ext0, ext1] as [number, number] };
}

// great traditions / ideological trunks → a stable hue each, matched against stream ids
export const TRUNKS: [RegExp, number][] = [
  [/christian|catholic|orthodox|protestant|luther|calvin|anglic|methodis|baptist|pentecost|mormon|anabapt|chalcedon/, 268],
  [/islam|sunni|shia|sufi|wahhab/, 145],
  [/buddh|theravada|mahayana|vajrayana|zen/, 38],
  [/hindu|vedic|jain|sikh|sramana/, 12],
  [/jud(a|e)|hebrew|israelite/, 205],
  [/chinese|confucian|dao|tao|shinto/, 325],
  [/zoroastr|manich|persia/, 186],
  [/secular|nonreligious|atheis|humanis/, 240],
  [/folk|indigenous|animism|shaman|pagan|norse|celtic|slavic|near-eastern|greco-roman/, 58],
  [/marx|commun|social|labour/, 355],
  [/liberal|enlightenment|classical-econom|neoliberal/, 212],
  [/conservat|reaction|monarch/, 28],
  [/fasci|nazi|authoritarian/, 275],
  [/anarch/, 0],
  [/national|populis/, 300],
  [/environment|green|ecolog/, 132]];

export interface RibbonCfg {
  canvas: string; d0: number; d1: number; height?: number; mode?: string; colorBy?: string;
  /** SelStore's namespace for what THIS instance draws: empires are polities, braids are beliefs. */
  selKind?: string;
  /** Read a selection as a LINEAGE: one generation each way lit and named, and the
   *  before → this → after strip over the plate. Flow sets it; Braid shares this engine
   *  and does not, so the beliefs view is untouched until someone asks for it there. */
  lineage?: boolean;
  onRender?: (r: any) => void;
}

/** One ribbon the lineage reading insists on naming — the selection itself or one
 *  generation either side of it. Collected during the fill, placed before every other
 *  name so the ordinary labeller has to go around them. */
/** The lineage strip as it stood the instant before a walk rebuilt it: the box and every
 *  chip on screen (transforms included), and the chips and connectors themselves, kept
 *  so the ones that leave can fade where they stood. */
interface StripSnap {
  box: DOMRect;
  chips: Map<string, { r: DOMRect; el: HTMLElement }>;
  joins: { el: Element; r: DOMRect } | null;
}

/** The card system's breathing room (selcard.ts GAP): card to strip, strip to edge. */
const STRIP_GAP = 10;

/** Where `position: fixed` puts 0,0 for this element: the viewport, unless an ancestor
 *  makes itself the containing block of fixed descendants (a transform, a filter, a
 *  backdrop filter, layout containment). The strip is fixed so that it can line up with
 *  the card, which is fixed to the viewport; this keeps that true whatever the shell does. */
function fixedOrigin(el: HTMLElement): { x: number; y: number } {
  for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
    const c = getComputedStyle(a) as CSSStyleDeclaration & { backdropFilter?: string; containerType?: string };
    if (c.transform !== 'none' || c.filter !== 'none' || c.perspective !== 'none'
      || (c.backdropFilter && c.backdropFilter !== 'none')
      || /paint|layout|strict|content/.test(c.contain || '')
      || /transform|filter|perspective/.test(c.willChange || '')
      || (c.containerType && c.containerType !== 'normal')) {
      const r = a.getBoundingClientRect();
      return { x: r.left + a.clientLeft, y: r.top + a.clientTop };
    }
  }
  return { x: 0, y: 0 };
}

interface ForcedName {
  role: 'look' | 'sel' | 'before' | 'after'; text: string; a: any; col: string; fill: string;
  bi: number; bt: number; x0: number; x1: number; bx: number; by: number;
}

export function Ribbons(cfg: RibbonCfg) {
  return {
    cv: null as unknown as HTMLCanvasElement, items: [] as any[], lay: null as any, d0: cfg.d0, d1: cfg.d1, mode: cfg.mode || 'norm',
    hover: null as string | null, hoverX: null as number | null, q: '', off: new Set<string>(), H: cfg.height || 560, colorBy: cfg.colorBy || 'region',
    bands: null as any[] | null,
    /** every ribbon name on the plate this paint — what a short form must not be mistaken for */
    plateNames: [] as string[],
    selKind: cfg.selKind || 'polity',
    /** The before → this → after strip (Flow only — see RibbonCfg.lineage), the key of
     *  what it currently shows so a pointer-move repaint does not rebuild its DOM, and
     *  the chip under the pointer, which outlines its ribbon on the plate. */
    strip: null as HTMLElement | null, stripKey: '', stripHover: null as string | null,
    /** The selection the strip last showed (a change of it is a WALK, and animates), the
     *  key of the layout last measured and the height it measured, the FIRST positions of
     *  a walk waiting to be played (runFlip), and the frame a card move is coalesced to. */
    stripSel: '', stripLay: '', stripH: 0, stripFlip: null as StripSnap | null, stripRaf: 0,
    /** the tree's height at the card's width, kept so a card with no room around it is not
     *  re-measured on every paint before the fallback is taken */
    stripFitK: '', stripFitH: 0,
    /* ONE PAINT PER FRAME FOR THE GESTURES THAT ASK MORE OFTEN (timeline.ts TL.schedule
       is the same idea). A two-finger pinch is two pointermoves a frame, one per finger,
       and each used to paint the whole plate; a trackpad sends several wheels a frame.
       Those handlers now change the window and ASK, and the frame paints once. Input is
       dispatched at the top of the frame, before rAF callbacks, so the one paint lands in
       the frame the fingers moved in. A render() from anywhere else takes the slot over. */
    /** The visible list, kept while the items and the region chips stand, so the stack's
     *  order (flowLayout's lineageOrder) is worked out once and not on every frame. */
    _vis: { items: null as any[] | null, n: -1, off: '', list: [] as any[] },
    /** A region change in progress: the union drawn meanwhile, who leaves, who comes,
     *  and the two sets' scale references, eased between over a quarter second. */
    _ease: null as null | { t0: number; union: any[]; gone: string[]; come: string[]; a: { ref: number; knee: number }; b: { ref: number; knee: number } },
    /* VERTICAL ZOOM AND PAN. The stack is laid out vz times the plate's height, vz rising
       with the horizontal zoom but damped (vzFor), and `vc` is the layout fraction at the
       plate's middle. OY is where the layout's 0 landed on the last paint, after the clamp. */
    vc: 0.5, OY: 26, _PH: 1, _LH: 1, _Wp: 1, homeSpan: cfg.d1 - cfg.d0,
    /** The region bar's bottom edge in canvas px (0: no bar); the plate starts under it. */
    barB: 0,
    _raf: 0,
    schedule() {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => { this._raf = 0; this.render(); });
    },
    vzFor(span: number) { return clamp(Math.pow(this.homeSpan / Math.max(span, 1), 0.35), 1, 5); },
    /** Zooming to span `s` keeps the layout point under canvas y `my` where it is, then
     *  carries it by `dy` (a pinch's midpoint). Read off the last paint, so off a clamped view. */
    zoomV(my: number, s: number, dy: number) {
      const LH = this._LH, L2 = this._PH * this.vzFor(s);
      const f = (my - this.OY) / LH;
      this.vc = (this.TOP + this._PH / 2 - (my + dy - f * L2)) / L2;
    },
    /** Move the stack by `px` on screen (positive: down), from where the last paint put it. */
    panV(px: number) {
      this.vc = (this.TOP + this._PH / 2 - (this.OY + px)) / this._LH;
    },
    /** The items drawn: all of them but the switched-off regions, kept while neither changes. */
    visList(): any[] {
      const offK = this.off.size ? [...this.off].sort().join(',') : '';
      const V = this._vis;
      if (V.items !== this.items || V.n !== this.items.length || V.off !== offK) {
        V.items = this.items; V.n = this.items.length; V.off = offK;
        V.list = this.items.filter(i => !this.off.has(i.region));
      }
      return V.list;
    },
    /** Switch regions off (item region codes), the stack re-flowing with a quick ease. */
    setOff(next: Set<string>) {
      const prev = this.visList();
      this.off = next;
      const now = this.visList();
      if (prev !== now && this.cv && this.cv.clientWidth && !reduceMotion() && (prev.length || now.length)) {
        const was = new Set(prev.map(i => i.id)), is = new Set(now.map(i => i.id));
        const union = this.items.filter(i => was.has(i.id) || is.has(i.id));
        const a = prev.length ? flowRef(prev) : flowRef(now), b = now.length ? flowRef(now) : a;
        this._ease = { t0: performance.now(), union, a, b,
          gone: prev.filter(i => !is.has(i.id)).map(i => i.id), come: now.filter(i => !was.has(i.id)).map(i => i.id) };
      } else this._ease = null;
      this.render();
    },
    /** Where a ribbon's columns reach a year: the nearest index (the columns are not evenly spaced). */
    idxAt(a: any, y: number): number {
      const t = a.top; let lo = 0, hi = t.length - 1;
      if (y <= t[0][0]) return 0;
      if (y >= t[hi][0]) return hi;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m][0] <= y) lo = m; else hi = m; }
      return y - t[lo][0] <= t[hi][0] - y ? lo : hi;
    },
    // Side inset, in px. This used to be a bare 10 and the canvas used to sit inside a
    // padded card that supplied the rest; full-bleed, 10px put centred axis labels and
    // edge-most ribbon names half off the plate. Paint, hit-test, wheel and drag all read
    // it from here so they cannot drift apart again.
    PAD: 22,
    /** The plate's top inset, kept beside PAD for the same reason: rectOf() and at() read
     *  what the last paint used. A phone gets less of both (render()). */
    TOP: 26,
    /** A hovered tree chip whose ribbon was off the window panned it into view: the
     *  window to go back to when the pointer leaves, and the hover-intent timer. */
    peekFrom: null as [number, number] | null, peekT: 0 as any, _anim: 0,
    hues: { EU: 210, ME: 35, AS: 52, AM: 150, AF: 0 } as Record<string, number>,
    colorOf(p: any, T: Tokens) {
      void T;
      if (this.colorBy === 'region') {
        const h = this.hues[p.region] !== undefined ? this.hues[p.region] : 280;
        let s = 0; for (let i = 0; i < p.id.length; i++) s = (s * 31 + p.id.charCodeAt(i)) >>> 0;
        return `hsl(${(h + (s % 26) - 13 + 360) % 360} ${38 + s % 20}% ${46 + ((s >> 3) % 18)}%)`;
      }
      // Hue = the great tradition a stream belongs to, found by walking up the ancestry to the
      // first recognised trunk. Family-head alone is too coarse: Christianity, Islam and
      // Zoroastrianism all descend from Near Eastern polytheism and would share one colour.
      const chain = [p.id]; let q = p.id, guard = 0;
      while (this.lay && this.lay.pars.get(q) && this.lay.pars.get(q).length && guard++ < 40) {
        q = this.lay.pars.get(q)[0]; chain.push(q);
      }
      for (let d = 0; d < chain.length; d++) {
        for (const [re, hue] of TRUNKS) if (re.test(chain[d]))
          return `hsl(${hue} ${44 - Math.min(d, 4) * 3}% ${36 + Math.min(d, 5) * 7}%)`;
      }
      const fam = chain[chain.length - 1];
      let s = 0; for (let i = 0; i < fam.length; i++) s = (s * 31 + fam.charCodeAt(i)) >>> 0;
      return `hsl(${(s * 47) % 360} 30% ${44 + Math.min(chain.length, 5) * 5}%)`;
    },
    /** This instance's SelStore id for a ribbon — 'polity:rome', 'belief:sunni-islam'. */
    selIdOf(id: string) { return this.selKind + ':' + id; },
    /** The global selection, back as a LOCAL ribbon id — or null when what is selected
     *  app-wide is not a thing this canvas draws (an event, a person, a spread). */
    localSel(): string | null {
      const g = SelStore.id;
      if (!g) return null;
      const pre = this.selKind + ':';
      return g.startsWith(pre) ? g.slice(pre.length) : null;
    },
    /** Is a ribbon THIS canvas draws being held up for reading right now? The one switch
     *  behind the hover suspension, and deliberately not a flag of our own: it is read from
     *  SelStore every time it is asked, so a selection made on the map or the timeline
     *  suspends the hover here too, and clearing it anywhere restores the hover here.
     *
     *  THE CARD IS PART OF THE CONDITION, because the reader was told it is the way out:
     *  "if you dont want it highlighted you should just close it via cross, then you can
     *  hover as you like". The card's × dismisses the card and — today — leaves the
     *  selection standing in the store, so a suspension keyed to the store alone would
     *  answer that × with a picture that still refuses the pointer. Keyed to the card being
     *  ON SCREEN, the × is the exit he says it is, and Escape (which drops the selection as
     *  well) is the other one. Should the × ever clear the selection outright, `localSel()`
     *  goes null and this clause quietly stops mattering — it cannot go wrong in that
     *  direction.
     *
     *  It is also false while the selected ribbon is panned off the window or its region is
     *  switched off — nothing is lit then, and a view that answers neither the pointer nor
     *  the selection reads as broken rather than as focused. */
    selShown(): boolean {
      const s = this.localSel();
      return !!(s && SelCard.open && this.lay && this.lay.paths.has(s));
    },
    /** Where the plate must end on a phone, in canvas px: above the card sheet and the
     *  tree riding on it, so nothing drawn is hidden under them. The canvas's own height
     *  when the card is shut, or so tall (FULL) that a plate above it would be a sliver. */
    phoneBottom(vis: any[], H: number): number {
      const card = document.getElementById('selCard');
      if (!card || card.hidden || !SelCard.open || !this.cv) return H;
      const s = this.localSel(), it = s ? vis.find(i => i.id === s) : null;
      const tree = !!(cfg.lineage && it && it.end >= this.d0 && it.start <= this.d1);
      const b = card.getBoundingClientRect().top - this.cv.getBoundingClientRect().top
        - (tree ? STRIP_GAP + (this.stripH || 44) : 0) - 6;
      return b >= 220 && b < H ? b : H;
    },
    /** Where a ribbon is on screen — the rect the card is placed beside. A ribbon can be
     *  a metre wide, so the anchor is the slice UNDER THE POINTER when there was one, and
     *  the thickest slice otherwise (a selection arriving from another view). Anchoring a
     *  1500-year-long empire at its peak would open the card half a screen from the finger
     *  that asked for it. */
    rectOf(b: any, mx?: number): DOMRect {
      const r = this.cv.getBoundingClientRect();
      const G = this.PAD, Wp = this.cv.clientWidth - G * 2, TOP = this.OY, a = b.a, n = a.top.length;
      let bi = 0;
      if (mx !== undefined) {
        bi = this.idxAt(a, this.d0 + (mx - G) / Wp * (this.d1 - this.d0));
      } else {
        let bt = -1;
        for (let i = 0; i < n; i++) { const t = a.bot[i][1] - a.top[i][1]; if (t > bt) { bt = t; bi = i; } }
      }
      const x = G + (a.top[bi][0] - this.d0) / (this.d1 - this.d0) * Wp;
      return new DOMRect(r.left + x - 4, r.top + TOP + a.top[bi][1], 8, Math.max(a.bot[bi][1] - a.top[bi][1], 2));
    },
    kin(id: string) {
      const out = new Set([id]); if (!this.lay) return out;
      const up = [id], dn = [id];
      while (up.length) { const c = up.pop()!; for (const p of (this.lay.pars.get(c) || [])) if (!out.has(p)) { out.add(p); up.push(p); } }
      while (dn.length) { const c = dn.pop()!; for (const k of (this.lay.kids.get(c) || [])) if (!out.has(k)) { out.add(k); dn.push(k); } }
      return out;
    },
    /** ONE GENERATION EACH WAY — what came directly before a ribbon and what came directly
     *  after it, oldest first. `kin()` is the whole family tree and stays the thing that
     *  decides what is lit; this is the part of it a reader can actually say out loud, and
     *  it is what gets named on the plate and put in the strip. Read from the layout, so a
     *  region switched off drops out of both readings together. */
    gen1(id: string): { before: string[]; after: string[] } {
      const L = this.lay; if (!L) return { before: [], after: [] };
      const byStart = (a: string, b: string) => L.set.get(a).start - L.set.get(b).start;
      return {
        before: (L.pars.get(id) || []).slice().sort(byStart),
        after: (L.kids.get(id) || []).slice().sort(byStart),
      };
    },
    render() {
      if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }
      if (!this.cv) return;
      const d = fitCanvas(this.cv, this.H); if (!d) return;
      const { cw, ctx } = d; const T = tokens(); const H = this.H;
      ctx.fillStyle = T.panel; ctx.fillRect(0, 0, cw, H);
      // A PHONE'S PLATE IS THE SCREEN: no side inset (the ribbons run edge to edge), a thin
      // top, a short axis, and a bottom that stops above the card sheet and its tree.
      const phone = innerWidth < 760;
      this.PAD = phone ? 0 : 22; this.TOP = (phone ? 8 : 26) + this.barB;
      const G = this.PAD, Wp = cw - G * 2, PT = this.TOP;
      let BOT = H - 30;
      let vis = this.visList();
      const opt: FlowLayoutOpt = { edges: true };
      const E = this._ease;
      if (E) {
        const p = clamp((performance.now() - E.t0) / 280, 0, 1), e = 1 - Math.pow(1 - p, 3);
        if (p >= 1) this._ease = null;
        else {
          vis = E.union;
          opt.fade = new Map();
          for (const id of E.gone) opt.fade.set(id, 1 - e);
          for (const id of E.come) opt.fade.set(id, e);
          opt.ref = E.a.ref + (E.b.ref - E.a.ref) * e; opt.knee = E.a.knee + (E.b.knee - E.a.knee) * e;
          this.schedule();
        }
      }
      if (!vis.length) {
        // "None" is now a button, so an empty canvas is usually the reader's own doing —
        // saying "no data loaded" there would be a lie and a dead end.
        ctx.fillStyle = T.ink3; ctx.font = fontUI(13);
        ctx.fillText(this.items.length
          ? 'Every region is hidden. Press All, or pick one, to bring the ribbons back.'
          : 'No data loaded for this view.', G + 10, H / 2);
        this.lay = null; this.bands = [];
        this.paintStrip(null, null);
        return;
      }
      if (phone) BOT = this.phoneBottom(vis, H) - 20;
      const PH = BOT - PT, LH = PH * this.vzFor(this.d1 - this.d0);
      this.lay = flowLayout(vis, Wp, LH, this.d0, this.d1, this.mode, opt);
      // the layout's 0 on the canvas: the stack centred while it fits, else `vc` held inside it
      const [e0, e1] = this.lay.ext;
      const TOP = e1 - e0 <= PH ? PT + PH / 2 - (e0 + e1) / 2
        : clamp(PT + PH / 2 - this.vc * LH, PT + PH - e1 - 6, PT - e0 + 6);
      const tall = e1 - e0 > PH;
      this.OY = TOP; this._PH = PH; this._LH = LH; this._Wp = Wp;
      this.plateNames = [...this.lay.paths.values()].map((a: any) => String(a.p.name));
      const X = (y: number) => G + (y - this.d0) / (this.d1 - this.d0) * Wp;
      const q = this.q.toLowerCase();
      // THE SELECTION IS GLOBAL. A ribbon picked here, a mark picked on the timeline and a
      // country picked on the map are one act, so the ribbon lights up whichever view made
      // the choice. Emphasis is ink and alpha only — never the accent, which means "where
      // you are in time" and nothing else — and it never moves the layout.
      // ...but only while the selected ribbon is actually ON THIS SCREEN. Dimming the
      // whole picture for a polity that has been panned off the window, or whose region
      // is switched off, leaves a view where everything is faded and nothing is lit —
      // which reads as broken rather than as focused.
      const sel = this.localSel();
      const selId = sel && this.lay.paths.has(sel) ? sel : null;
      // AND WHILE A SELECTION IS LIVE, THE HOVER STANDS DOWN. "When I have something
      // selected, I shouldn't be able to hover over others. Just keep one selected with
      // all the connections. If I close it, go back to the hover to see view."
      // Two emphases at once is two answers to one question: the pointer kept re-lighting
      // a second lineage over the top of the chosen one, and the picture argued with
      // itself. So the selection wins outright for as long as it stands, and the moment it
      // is cleared the hover has it back — no timer, no easing and nothing to remember,
      // because `hover` goes on tracking the pointer the whole time and only its EFFECT is
      // withheld.
      // `hold` is the same switch the pointer handlers ask, so the paint and the tooltip can
      // never disagree about who owns the picture: while the card stands the selection owns
      // it outright; once the card is dismissed the pointer has it back and the selection
      // keeps only what it had before — its ribbon lit whenever nothing is being hovered.
      const hold = this.selShown();
      // WHO IS DRIVING THE EMPHASIS, named, because how loud it is allowed to be follows
      // from that and from nothing else.
      const from = hold ? 'sel' : (this.hover ? 'hover' : (selId ? 'sel' : null));
      const kin = from === 'sel' ? this.kin(selId!) : (from === 'hover' ? this.kin(this.hover!) : null);
      /* A HOVER IS A GLANCE AND MUST BE THE QUIETEST THING IN THE VIEW. "Make the hover
         highlight less aggressive, it's hard to use now." It was inverted: the involuntary
         gesture dropped everything else to 0.13 while the deliberate one — a selection —
         only went to 0.34, so a pointer crossing the plate on its way somewhere kept
         collapsing the picture to near-black without being asked. Worse than the alpha,
         `dim` was also suppressing the ribbon NAMES, so hovering to find something deleted
         the labels you were navigating by.
         Now: a hover leaves the rest of the plate at HOVER_DIM, which is a shading rather
         than a blackout, AND KEEPS EVERY NAME. What makes the hovered lineage read is the
         lift — full ink plus a crisper outline on the ribbon actually under the pointer —
         not the loss of everything around it. Lifting one is cheaper than pushing down
         forty and it cannot damage legibility anywhere else.
         A SELECTION KEEPS ITS FOCUS at 0.34 with the context names dropped: that is a
         decision the reader made and it has earned the right to quiet the rest. A search
         query dims at the same strength for the same reason — it is also asked for. */
      const HOVER_DIM = 0.62, FOCUS_DIM = 0.34;
      const kinDim = from === 'hover' ? HOVER_DIM : FOCUS_DIM;
      /* WHAT CAME BEFORE AND WHAT CAME AFTER. "when i am in flow would be good to show
         some selection whats before (and colors) and after this selected item?"

         The selection already lit its whole family tree, and that was the trouble: kin()
         is every ancestor and every descendant, so picking the Mongol Empire lit a dozen
         ribbons at one strength and named whichever happened to be thick enough — Kievan
         Rus' and the Yuan were usually the ones left unnamed. The question asked is
         narrower and it has an answer: the ribbons it came FROM and the ribbons it BECAME.

         So, while the card stands (the same `hold` that owns the hover suspension), a
         selection reads in three tiers, in ink and alpha only as ever, and every ribbon in
         its own colour so the strip's swatches can be matched to the plate by eye:
           · the selection itself — full ink, and the strongest outline on the plate, with
             a halo in the panel colour so it separates from neighbours of the same hue;
           · one generation each way — full ink, a firm outline, and NAMED whatever their
             thickness (see the forced labels below);
           · the rest of the family tree — stepped back to DEEP_KIN, still visibly part of
             the story, no longer competing with the answer;
         and everything else at the selection's usual FOCUS_DIM. Dismissing the card or
         pressing Escape drops all of it at once, because `hold` goes false. */
      const lin = cfg.lineage && hold && selId ? this.gen1(selId) : null;
      const near = new Set<string>(lin ? [...lin.before, ...lin.after] : []);
      const before = new Set<string>(lin ? lin.before : []);
      // A TREE CHIP UNDER THE POINTER (or a finger, or the keyboard's focus) PREVIEWS ITS
      // RIBBON: lit and named like a selection, everything else dimmed, the selection kept
      // at DEEP_KIN so the two read together. Transient: the store and the tree are untouched.
      const look = lin && this.stripHover && this.stripHover !== selId && this.lay.paths.has(this.stripHover) ? this.stripHover : null;
      if (look) { near.clear(); before.clear(); }
      const DEEP_KIN = 0.6;
      this.bands = [];
      const labels: { text: string; a: any; fill: string; bt: number; size: number }[] = [];
      const forced: ForcedName[] = [];
      /* OPAQUE FILLS, AND A HAIRLINE OF THE SAME COLOUR (audit N19). Each ribbon was a
         translucent fill, so the antialiased pixels along every shared edge let the
         ground through from both sides: a pale seam between every pair of neighbours in
         light, a dark one in dark. The dim is the same composite as before, worked out
         once against the panel instead of left to the GPU, so the colour on screen does
         not change; but the fill is now opaque, and a 0.8px stroke in that same colour
         closes the antialiasing seam without a darker overlap. The outlines that say
         WHICH ribbon go on in a second pass, so a neighbour filled later cannot cover
         half of one. */
      ctx.fillStyle = T.panel; const ground = String(ctx.fillStyle);
      const solid = (col: string, alpha: number) => {
        ctx.fillStyle = col; const hex = String(ctx.fillStyle);
        return alpha >= 0.995 ? hex : mix(ground, hex, alpha);
      };
      /* THE AXIS, FROM MEASURED WIDTHS (audit N4). The step used to be "about six ticks
         across", whatever the canvas, so at 390 "2000 BCE 1500 BCE 1000 BCE" ran into one
         another. Now each candidate step's labels are measured in the axis font and the
         finest step whose widest label still leaves 16px to its neighbour wins. Sans 12,
         one year format (fmtYear's axis form), 8px clear of the plate's edges. The grid
         lines go down BEFORE the ribbons: drawn over them they read as seams. */
      const span = this.d1 - this.d0;
      const fAxis = fontUI(phone ? 11 : 12);
      ctx.font = fAxis;
      let ticks: { y: number; text: string; w: number }[] = [];
      const STEPS = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2000, 5000];
      for (const st of STEPS) {
        // A step whose ticks stand under 16px apart can never pass the test below (no label
        // is narrower than 0), so it is not measured at all; the last step is the fallback
        // and always is. The step chosen is the one it always was.
        if (st / span * Wp < 16 && st !== STEPS[STEPS.length - 1]) continue;
        const ts: { y: number; text: string; w: number }[] = [];
        for (let y = Math.ceil(this.d0 / st) * st; y <= this.d1 && ts.length < 60; y += st) {
          // the zero tick is written "1 CE", as the rail writes it: there is no year 0
          const text = fmtYear(y === 0 ? 1 : y, 'axis'); ts.push({ y, text, w: textW(ctx, text, fAxis) });
        }
        ticks = ts;
        if (ts.length < 60 && st / span * Wp >= Math.max(0, ...ts.map(t => t.w)) + 16) break;
      }
      ctx.strokeStyle = T.line; ctx.lineWidth = 1; ctx.beginPath();
      for (const t of ticks) { const x = X(t.y); ctx.moveTo(x, PT - 6); ctx.lineTo(x, BOT + 4); }
      ctx.globalAlpha = .3; ctx.stroke(); ctx.globalAlpha = 1;
      const outlines: (() => void)[] = [];
      ctx.lineJoin = 'round';
      // a stack taller than the plate is cut at the plate's edges, and a ribbon wholly
      // above or below them is not drawn, hit-tested or named
      if (tall) { ctx.save(); ctx.beginPath(); ctx.rect(0, PT - 4, cw, PH + 8); ctx.clip(); }
      for (const [id, a] of this.lay.paths) {
        if (a.top.length < 2) continue;
        if (tall) {
          let y0 = Infinity, y1 = -Infinity;
          for (let i = 0; i < a.top.length; i++) { if (a.top[i][1] < y0) y0 = a.top[i][1]; if (a.bot[i][1] > y1) y1 = a.bot[i][1]; }
          if (TOP + y1 < PT - 4 || TOP + y0 > BOT + 4) continue;
        }
        const p = a.p, col = this.colorOf(p, T);
        const offKin = !!(kin && !kin.has(id));
        const offQuery = !!(q && !p.name.toLowerCase().includes(q));
        // …and a name survives a hover. It is only dropped by the two acts the reader
        // asked for: a selection being read, and a query filtering the plate.
        const mute = offQuery || (offKin && from === 'sel') || (!!look && id !== look);
        let alpha = offQuery ? FOCUS_DIM : (offKin ? kinDim : (kin && kin.has(id) ? 0.98 : 0.86));
        if (lin && !offQuery && !offKin && id !== selId && !near.has(id)) alpha = DEEP_KIN;
        if (look) alpha = id === look ? 1 : (id === selId ? DEEP_KIN : FOCUS_DIM);
        const fill = solid(col, alpha);
        const path = new Path2D();
        path.moveTo(X(a.top[0][0]), TOP + a.top[0][1]);
        for (let i = 1; i < a.top.length; i++) path.lineTo(X(a.top[i][0]), TOP + a.top[i][1]);
        for (let i = a.bot.length - 1; i >= 0; i--) path.lineTo(X(a.bot[i][0]), TOP + a.bot[i][1]);
        path.closePath();
        ctx.globalAlpha = 1; ctx.fillStyle = fill; ctx.fill(path);
        ctx.strokeStyle = fill; ctx.lineWidth = 0.8; ctx.stroke(path);
        // THE LIFT, in ink and alpha only — never the accent, which means "where you are in
        // time". The one under the pointer gets the crisp outline, its lineage a fainter
        // one: with the dim this gentle, the outline is what says WHICH, so it has to be
        // legible on a 6px ribbon at the full span.
        outlines.push(() => {
          if (lin && id === (look || selId)) {
            ctx.strokeStyle = T.panel; ctx.lineWidth = 4.5; ctx.globalAlpha = .9; ctx.stroke(path);
            ctx.strokeStyle = T.ink; ctx.lineWidth = 2.2; ctx.globalAlpha = 1; ctx.stroke(path);
          }
          else if (look && id === selId) { ctx.strokeStyle = T.ink; ctx.lineWidth = 1.2; ctx.globalAlpha = .6; ctx.stroke(path); }
          else if (id === selId) { ctx.strokeStyle = T.ink; ctx.lineWidth = 2; ctx.globalAlpha = .95; ctx.stroke(path); }
          else if (lin && near.has(id)) { ctx.strokeStyle = T.ink; ctx.lineWidth = 1.4; ctx.globalAlpha = .8; ctx.stroke(path); }
          else if (id === this.hover && from === 'hover') { ctx.strokeStyle = T.ink; ctx.lineWidth = 1.6; ctx.globalAlpha = .8; ctx.stroke(path); }
          else if (!look && kin && kin.has(id)) { ctx.strokeStyle = T.ink; ctx.lineWidth = 1.1; ctx.globalAlpha = lin ? .3 : .5; ctx.stroke(path); }
        });
        // label inside the ribbon at its thickest point
        let bi = 0, bt = 0;
        for (let i = 0; i < a.top.length; i++) { const t = a.bot[i][1] - a.top[i][1]; if (t > bt) { bt = t; bi = i; } }
        const bx = X(a.top[bi][0]), by = TOP + (a.top[bi][1] + a.bot[bi][1]) / 2;
        const x0 = X(a.top[0][0]), x1 = X(a.top[a.top.length - 1][0]);
        const role = !lin ? null : (id === look ? 'look' : (id === selId ? 'sel' : (before.has(id) ? 'before' : (near.has(id) ? 'after' : null))));
        if (role) forced.push({ role, text: p.name, a, col, fill, bi, bt, x0, x1, bx, by });
        else if (bt >= 13 && x1 - x0 > 30 && !mute)
          labels.push({ text: p.name, a, fill, bt, size: (bt >= 24 ? 13 : 12) - (phone ? 1 : 0) });
        this.bands.push({ id, a, p, col, fill });
        ctx.globalAlpha = 1;
      }
      for (const o of outlines) o();
      ctx.globalAlpha = 1; ctx.lineWidth = 1;
      // lineage links across gaps (conquests, revivals)
      ctx.setLineDash([3, 3]); ctx.lineWidth = 1.2;
      for (const b of this.bands) {
        for (const k of (this.lay.kids.get(b.id) || [])) {
          const kb = this.lay.paths.get(k); if (!kb || !kb.top.length) continue;
          const ax = X(b.a.top[b.a.top.length - 1][0]), ay = TOP + (b.a.top[b.a.top.length - 1][1] + b.a.bot[b.a.bot.length - 1][1]) / 2;
          const bx = X(kb.top[0][0]), by = TOP + (kb.top[0][1] + kb.bot[0][1]) / 2;
          if (Math.abs(bx - ax) < 3 && Math.abs(by - ay) < 26) continue;
          // the two hand-overs the reader is asking about — selection to its parents and
          // to its children — are the links drawn in full ink; the rest of the family's
          // links step back with the rest of the family
          const handover = !!lin && ((b.id === selId && near.has(k)) || (k === selId && near.has(b.id)));
          const inKin = !!(kin && kin.has(b.id) && kin.has(k));
          const peek = !!look && (b.id === look || k === look);
          ctx.globalAlpha = handover || peek ? .95 : (look ? .1 : (inKin ? (lin ? .4 : .75) : (lin ? .1 : .16)));
          ctx.lineWidth = handover || peek ? 2 : 1.2;
          ctx.strokeStyle = handover || peek ? T.ink : T.ink2; ctx.beginPath(); ctx.moveTo(ax, ay);
          ctx.bezierCurveTo((ax + bx) / 2, ay, (ax + bx) / 2, by, bx, by); ctx.stroke();
        }
      }
      ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.lineWidth = 1;
      if (tall) ctx.restore();
      // axis years, under the plate (the grid lines were drawn before the ribbons)
      ctx.font = fAxis; ctx.fillStyle = T.ink2; ctx.textAlign = 'center';
      for (const t of ticks) ctx.fillText(t.text, clamp(X(t.y), t.w / 2 + 8, cw - t.w / 2 - 8), BOT + (phone ? 14 : 20));
      ctx.textAlign = 'left';

      // ---- ribbon names, in one pass, on top of everything they name ----
      // Ribbons are filled in lineage order, so a name painted the instant its own ribbon
      // was filled got buried under every ribbon filled after it. That — not the canvas
      // edge — is where "Qing Dynast", "Portu…" and "Ancien(t Egypt)" came from. Same
      // two-pass shape connections.ts already uses for its labels.
      //
      // Thickest ribbon first, so when two names want the same patch of canvas the bigger
      // power keeps it, and the loser is simply absent rather than half-legible on top of
      // its neighbour.
      ctx.textAlign = 'center';
      const placed: number[][] = [];
      // names stay on the plate: what lies above and below it counts as taken
      if (tall) placed.push([-1e5, -1e5, 1e5, PT - 2], [-1e5, BOT + 2, 1e5, 1e5]);
      // The strip is a DOM element that may lie over the plate (under a card that stands
      // over it, or in its fallback spot). It is painted and placed first so that it has
      // its final box, and then it is an obstacle like any placed name: nothing is
      // labelled underneath it.
      this.paintStrip(lin, selId, T);
      if (lin && selId) this.placeStrip(selId, X, TOP, BOT, cw);
      if (lin && this.strip && this.strip.style.display !== 'none') {
        const r = this.strip.getBoundingClientRect(), c = this.cv.getBoundingClientRect();
        if (r.width) placed.push([r.left - c.left - 4, r.top - c.top - 4, r.right - c.left + 4, r.bottom - c.top + 4]);
      }
      this.placeForced(ctx, T, forced, placed, X, cw, G, PT, BOT, TOP);
      ctx.textAlign = 'center';
      const named: string[] = [];
      for (const L of labels.slice().sort((a, b) => b.bt - a.bt)) {
        const f = fontUI(L.size, 600);                     // a polity name is language
        ctx.font = f;
        const at = this.fitName(ctx, L.text, L.size, X, TOP, cw, placed, L.a, f);
        if (!at) continue;
        placed.push(at.box);
        this.nameIn(ctx, at.text, at.x, at.y, L.fill, at.tilt);
        named.push(at.text);
      }
      // what the plate names, on the canvas itself: a test (or a curious reader) can count it
      this.cv.dataset.named = named.join('|');
      ctx.textAlign = 'left';
      if (this.hoverX !== null && this.hoverX > G && this.hoverX < cw) {
        const yr = this.d0 + (this.hoverX - G) / Wp * span;
        ctx.strokeStyle = T.accent; ctx.globalAlpha = .5; ctx.beginPath();
        ctx.moveTo(this.hoverX, PT - 6); ctx.lineTo(this.hoverX, BOT + 2); ctx.stroke(); ctx.globalAlpha = 1;
        yearPill(ctx, T, this.hoverX, this.barB + 2, fmtYear(yr));
      }
      if (cfg.onRender) cfg.onRender(this);
    },
    at(mx: number, my: number) {
      const G = this.PAD, Wp = this.cv.clientWidth - G * 2, TOP = this.OY;
      if (!this.bands) return null;
      if (my < this.TOP - 4 || my > this.TOP + this._PH + 4) return null;
      const yr = this.d0 + (mx - G) / Wp * (this.d1 - this.d0);
      for (const b of this.bands) {
        const a = b.a; const n = a.top.length;
        const x0 = G + (a.top[0][0] - this.d0) / (this.d1 - this.d0) * Wp;
        const x1 = G + (a.top[n - 1][0] - this.d0) / (this.d1 - this.d0) * Wp;
        if (mx < x0 - 2 || mx > x1 + 2) continue;
        const t = this.idxAt(a, yr);
        if (my >= TOP + a.top[t][1] - 1 && my <= TOP + a.bot[t][1] + 1) return b;
      }
      return null;
    },
    /** The ribbon's whole story, as the tooltip body. One builder, two callers:
     *  the mouse's hover and the finger's tap. */
    tipFor(b: any): string {
      const p = b.p;
      const par = (this.lay.pars.get(p.id) || []).map((i: string) => this.lay.set.get(i).name);
      const kid = (this.lay.kids.get(p.id) || []).map((i: string) => this.lay.set.get(i).name);
      return `<div class=t>${p.name}</div><div class=m>${fmtRange(p.start, p.end)}${p.region ? ' · ' + (REGIONNAMES[p.region] || p.region) : ''}</div>` +
        (p.note ? `<div class=m>${p.note}</div>` : '') +
        (par.length ? `<div class=m>← from ${par.join(', ')}</div>` : '') +
        (kid.length ? `<div class=m>→ becomes ${kid.join(', ')}</div>` : '');
    },
    /** WHERE A NAME CAN SIT INSIDE ITS RIBBON (audit D23). The old labeller measured the
     *  ribbon at ONE column, its thickest, and wrote the name across whatever the ribbon
     *  did either side of it: a ribbon that narrowed or bent under the word let it spill
     *  onto the ground ("National Socialism", "United States" in light) or onto the
     *  neighbour ("Daoism" over "Confucianism"), and a fork beside the peak cut through it.
     *
     *  Now the whole visible span is searched. At up to 64 positions along the ribbon the
     *  word's own columns are sampled at nine points, and the corridor they all share (the
     *  lowest top, the highest bottom) must hold the body of the word: only the tops of
     *  capitals and the descenders, about 2px each, may run past it. That is tried flat
     *  and, where the ribbon climbs, along its slope (up to 18 degrees). The roomiest
     *  placement that collides with no name already placed wins, a flat one by a small
     *  margin, so the name lands where the ribbon is widest and calmest — away from
     *  forks — or is left out. 8px clear of the plate's edges. */
    spotFor(a: any, half: number, size: number, X: (y: number) => number, TOP: number, cw: number,
      placed: number[][]): { x: number; y: number; box: number[]; tilt: number } | null {
      const n = a.top.length; if (n < 2) return null;
      const x0 = X(a.top[0][0]), x1 = X(a.top[n - 1][0]);
      const lo = Math.max(x0 + 4, 8) + half, hi = Math.min(x1 - 4, cw - 8) - half;
      if (hi < lo) return null;
      const idx = (x: number) => {
        let lo = 0, hi = n - 1;
        if (x <= x0) return 0;
        if (x >= x1) return hi;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (X(a.top[m][0]) <= x) lo = m; else hi = m; }
        return x - X(a.top[lo][0]) <= X(a.top[hi][0]) - x ? lo : hi;
      };
      const up = size * 0.5, dn = size * 0.55, need = up + dn - 4;
      const mid = (k: number) => (a.top[k][1] + a.bot[k][1]) / 2;
      const steps = Math.min(64, Math.floor((hi - lo) / 6));
      const out: { x: number; y: number; box: number[]; tilt: number; score: number }[] = [];
      for (let j = 0; j <= steps; j++) {
        const lx = steps ? lo + (hi - lo) * j / steps : (lo + hi) / 2;
        const kc = idx(lx);
        if (a.bot[kc][1] - a.top[kc][1] < need) continue;
        const k0 = idx(lx - half), k1 = idx(lx + half);
        const ks: number[] = [];
        for (let q = 0; q <= 8; q++) ks.push(Math.round(k0 + (k1 - k0) * q / 8));
        const xa = X(a.top[k0][0]), xb = X(a.top[k1][0]);
        const climb = clamp(xb - xa > 1 ? (mid(k1) - mid(k0)) / (xb - xa) : 0, -0.32, 0.32);
        for (const slope of Math.abs(climb) > 0.03 ? [0, climb] : [0]) {
          let cT = -Infinity, cB = Infinity;
          for (const k of ks) {
            const o = slope * (X(a.top[k][0]) - lx);
            if (a.top[k][1] - o > cT) cT = a.top[k][1] - o;
            if (a.bot[k][1] - o < cB) cB = a.bot[k][1] - o;
          }
          const slack = cB - cT - need;
          if (slack < 0) continue;
          const cy = TOP + (cT + cB) / 2 - (dn - up) / 2, rise = Math.abs(slope) * half;
          out.push({ x: lx, y: cy, tilt: Math.atan(slope), score: slack + (slope ? 0 : 2),
            box: [lx - half - 2, cy - up - 1 - rise, lx + half + 2, cy + dn + 1 + rise] });
        }
      }
      out.sort((p, q) => q.score - p.score);
      for (const c of out)
        if (!placed.some(o => c.box[0] < o[2] && c.box[2] > o[0] && c.box[1] < o[3] && c.box[3] > o[1])) return c;
      return null;
    },
    /** A NAME TOO LONG FOR ITS RIBBON, SAID SHORTER: only the generic kind goes, the
     *  name stays. "Mongol Empire" is "Mongol", "Qing Dynasty" "Qing", "Kingdom of
     *  France" "France". "Republic" is never dropped: it is what tells the Roman Republic
     *  from the Roman Empire. Null when there is nothing generic to drop. */
    shortName(t: string): string | null {
      const s = t.replace(/^Kingdom of /, '').replace(/ (Empire|Dynasty|Caliphate|Sultanate)$/, '');
      return s !== t && s.length >= 3 ? s : null;
    },
    /** The labeller's one call: the full name where it fits, the short one where only that
     *  does — and only when the short one is unambiguous: it may not equal, or begin, the
     *  name of any other ribbon on the plate ("Roman" beside "Roman Republic" would name
     *  two ribbons at once). Otherwise the ribbon stays unnamed. */
    fitName(ctx: CanvasRenderingContext2D, text: string, size: number, X: (y: number) => number, TOP: number,
      cw: number, placed: number[][], a: any, font: string) {
      const sh = this.shortName(text);
      const clear = sh && !this.plateNames.some(n => n !== text && (n === sh || n.startsWith(sh + ' ')));   // whole words: "Song" is not "Songhai"
      for (const t of [text, clear ? sh : null]) {
        if (!t) continue;
        // a name's width only moves with its font: measured once, then a lookup (shared.ts
        // textW), where it was ~490 measureText calls on every paint of a pan
        const at = this.spotFor(a, textW(ctx, t, font) / 2, size, X, TOP, cw, placed);
        if (at) return { ...at, text: t };
      }
      return null;
    },
    /** A NAME IN ITS RIBBON, in whichever ink reads on that fill (audit D23): white with
     *  a soft shadow on a dark ribbon, the plate's own dark ink on a light one. White on
     *  the yellow ribbons (Zhou, Xiongnu, Khmer, Delhi) measured under 2:1. */
    nameIn(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, fill: string, tilt = 0) {
      const DARK = '#12181A';
      const light = contrast(fill, DARK) > contrast(fill, '#FFFFFF');
      ctx.save(); ctx.translate(x, y); if (tilt) ctx.rotate(tilt);
      ctx.textAlign = 'center'; ctx.globalAlpha = 1;
      const base = parseFloat(ctx.font.match(/(\d+(?:\.\d+)?)px/)?.[1] || '12') * 0.33;
      if (!light) { ctx.fillStyle = 'rgba(0,0,0,.34)'; ctx.fillText(text, 0.7, base + 0.6); }
      ctx.fillStyle = light ? DARK : '#fff'; ctx.fillText(text, 0, base);
      ctx.restore();
    },
    /** THE NAMES A LINEAGE INSISTS ON. The ordinary labeller only names a ribbon that is
     *  at least 11px thick and wide enough to hold its own name, which is right for a
     *  plate of 147 polities and wrong for the four or five the reader has just asked
     *  about — Khamag Mongol, a predecessor of the Mongol Empire, is a hairline at any
     *  zoom that shows both. So these go first, before any other name, and the labeller
     *  then has to go around them rather than the other way round.
     *
     *  A name that fits inside its ribbon is written there, exactly as the labeller would
     *  (white on the ribbon, at its thickest slice). One that does not becomes a TAG: a
     *  machined 3px plate in the panel colour, a swatch of the ribbon's own colour, and a
     *  dot on the ribbon where it is attached. A predecessor's tag hangs off its LAST
     *  visible slice and a successor's off its FIRST — the two ends that touch the
     *  selection — so the tags read left to right as the arrow of time does. When that
     *  spot is taken the tag steps up or down a row and a leader line goes back to the
     *  dot; when every row is taken it is drawn anyway, because these are the names the
     *  reader asked for and absence is the one wrong answer. */
    placeForced(ctx: CanvasRenderingContext2D, T: Tokens, forced: ForcedName[], placed: number[][],
      X: (y: number) => number, cw: number, G: number, TOP: number, BOT: number, OY = TOP) {
      if (!forced.length) return;
      const hit = (b: number[]) => placed.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
      const rank = { look: 0, sel: 1, before: 2, after: 3 };
      for (const F of forced.slice().sort((a, b) => rank[a.role] - rank[b.role])) {
        // 1. inside the ribbon, when it fits — the labeller's own grammar
        if (F.bt >= 13) {
          const size = F.bt >= 24 ? 13 : 12;
          const f = fontUI(size, F.role === 'sel' || F.role === 'look' ? 700 : 600);
          ctx.font = f;
          const at = this.fitName(ctx, F.text, size, X, OY, cw, placed, F.a, f);
          if (at) { placed.push(at.box); this.nameIn(ctx, at.text, at.x, at.y, F.fill, at.tilt); continue; }
        }
        // 2. a tag at the end that touches the selection
        const strong = F.role === 'sel' || F.role === 'look';
        const ft = fontUI(12, strong ? 700 : 600);
        ctx.font = ft;
        const TH = 18, PX = 6, SW = 8;
        const w = textW(ctx, F.text, ft) + PX * 2 + SW + 5;
        const n = F.a.top.length;
        const si = F.role === 'before' ? n - 1 : (F.role === 'after' ? 0 : F.bi);
        const ax = clamp(X(F.a.top[si][0]), G, cw - G);
        const ay = OY + (F.a.top[si][1] + F.a.bot[si][1]) / 2;
        let left = F.role === 'before' ? ax - 9 - w : (F.role === 'after' ? ax + 9 : ax - w / 2);
        left = clamp(left, 8, cw - w - 8);
        let top = ay - TH / 2;
        for (const k of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
          const t = ay - TH / 2 + k * (TH + 3);
          if (t < TOP - 4 || t + TH > BOT + 2) continue;
          if (!hit([left - 1, t - 1, left + w + 1, t + TH + 1])) { top = t; break; }
        }
        placed.push([left - 1, top - 1, left + w + 1, top + TH + 1]);
        ctx.globalAlpha = 1;
        // the leader, only when the tag had to step off its own row
        if (Math.abs(top + TH / 2 - ay) > 1) {
          const lx = clamp(ax, left + 3, left + w - 3);
          ctx.strokeStyle = T.ink2; ctx.lineWidth = 1; ctx.beginPath();
          ctx.moveTo(ax, ay); ctx.lineTo(lx, top + (top < ay ? TH : 0)); ctx.stroke();
        }
        ctx.fillStyle = T.ink; ctx.beginPath(); ctx.arc(ax, ay, 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.roundRect(left, top, w, TH, 3);
        ctx.fillStyle = T.panel; ctx.globalAlpha = .95; ctx.fill();
        ctx.globalAlpha = 1; ctx.strokeStyle = strong ? T.ink : T.line; ctx.lineWidth = strong ? 1.4 : 1; ctx.stroke();
        ctx.fillStyle = F.col; ctx.beginPath(); ctx.roundRect(left + PX, top + (TH - SW) / 2, SW, SW, 1.5); ctx.fill();
        ctx.fillStyle = T.ink; ctx.textAlign = 'left';
        ctx.fillText(F.text, left + PX + SW + 5, top + TH / 2 + 4);
      }
      ctx.textAlign = 'center'; ctx.globalAlpha = 1;
    },
    /** THE BEFORE → THIS → AFTER STRIP. The plate answers "what came before and after"
     *  in colour and position, which is the right answer for a glance and a poor one for
     *  READING — the predecessor may be a hairline 300px up the stack. So the same answer
     *  is also written out once, as words, over the top of the plate:
     *      Kievan Rus' · Abbasid Caliphate → Mongol Empire → Yuan Dynasty · Timurid Empire · Muscovy
     *  each chip carrying its ribbon's own colour as a swatch, so the strip is a legend
     *  for the plate as well as a sentence. A chip is a button: clicking it is the same act
     *  as clicking that ribbon — one SelCard.select() — so the reader can walk a lineage
     *  generation by generation without hunting for a 2px ribbon to hit.
     *
     *  It exists only while the lineage reading does (`lin` — a Flow selection with its
     *  card standing). Rebuilt only when what it says changes, because render() runs on
     *  every pointer move. */
    paintStrip(lin: { before: string[]; after: string[] } | null, selId: string | null, T?: Tokens) {
      const s = this.strip; if (!s) return;
      if (!lin || !selId || !T) {
        if (s.style.display !== 'none') { s.style.display = 'none'; s.replaceChildren(); }
        this.peekFrom = null;
        this.stripKey = ''; this.stripHover = null; this.stripSel = ''; this.stripLay = ''; this.stripFlip = null;
        return;
      }
      const L = this.lay;
      const inWin = (id: string) => (L.paths.has(id) ? '1' : '0');
      const key = [selId, ...lin.before.map(i => i + inWin(i)), '>', ...lin.after.map(i => i + inWin(i)), T.panel].join(',');
      if (key === this.stripKey && s.style.display !== 'none') return;
      const hadFocus = s.contains(document.activeElement);
      // A WALK IS A MOVE, NOT A SWAP. When the selection itself changed under a standing
      // tree, remember where every chip stood on screen before the rebuild; placeStrip()
      // plays the move once the new tree has its place (see runFlip).
      this.stripFlip = s.style.display !== 'none' && this.stripSel && this.stripSel !== selId ? this.snapStrip() : null;
      for (const a of s.getAnimations({ subtree: true })) a.cancel();
      this.stripKey = key; this.stripSel = selId; this.stripLay = '';
      s.replaceChildren();
      const chip = (id: string, role: 'sel' | 'before' | 'after') => {
        const p = L.set.get(id);
        const b = document.createElement('button');
        b.type = 'button'; b.dataset.id = id; b.className = 'flow-lineage__chip';
        const here = L.paths.has(id);
        b.title = `${p.name} · ${fmtRange(p.start, p.end)}` + (role === 'sel'
          ? ' — selected'
          : (here ? ' — click to select it and read its lineage' : ' — off this window; click to pan there and select it'));
        if (role === 'sel') b.setAttribute('aria-current', 'true');
        else if (!here) b.dataset.off = '';
        const sw = document.createElement('span');
        sw.setAttribute('aria-hidden', 'true');
        sw.className = 'flow-lineage__sw';
        sw.style.background = this.colorOf(p, T);
        const nm = document.createElement('span');
        nm.className = 'flow-lineage__nm';
        nm.textContent = p.name;
        b.append(sw, nm);
        this.chipFlag(b, id);
        return b;
      };
      const word = (t: string, title?: string) => {
        const w = document.createElement('span');
        w.className = 'flow-lineage__none';
        w.textContent = t;
        if (title) w.title = title;
        return w;
      };
      /* A TREE, NOT A SENTENCE (audit N18). The strip was one wrapping line of chips with
         "→" and "·" between them, so a long lineage broke into rows that began with a
         dangling arrow or a lone dot. Now it is three columns, what came before stacked on
         the left, the selection in the middle and what came after stacked on the right,
         joined by drawn connectors: every predecessor runs into the selection and the
         selection branches into every successor. The connectors are an SVG laid over the
         chips once they have their sizes (drawJoins). Under a card too narrow for three
         columns the same three blocks wrap into one (data-mode="stack"). */
      const column = (side: 'before' | 'after') => {
        const d = document.createElement('div');
        d.className = 'flow-lineage__col'; d.dataset.side = side;
        return d;
      };
      const group = (box: HTMLElement, ids: string[], role: 'before' | 'after') => {
        if (!ids.length) {
          box.append(word(role === 'before' ? 'nothing before' : 'nothing after',
            `No ${role === 'before' ? 'predecessor' : 'successor'} on the plate — regions switched off are not counted.`));
          return;
        }
        ids.forEach(id => box.append(chip(id, role)));
      };
      const left = column('before'), right = column('after'), mid = chip(selId, 'sel');
      group(left, lin.before, 'before'); group(right, lin.after, 'after');
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('class', 'flow-lineage__joins');
      s.append(left, mid, right, svg);
      s.style.display = '';
      // a chip click rebuilds the strip under the keyboard's focus — hand it to the new
      // selection's chip so a keyboard walk can keep going
      if (hadFocus) mid.focus({ preventScroll: true });
    },
    /** THE STATE'S OWN MARK BESIDE ITS COLOUR: the Timeline bars' flag or coat of arms
     *  (thumbs.ts, same manifest, loads and cache), drawn into a small canvas after the
     *  swatch. Nothing is added until the picture is ready, so a chip without one keeps no
     *  gap; one still loading is marked and filled in when it lands (mountStrip). */
    chipFlag(b: HTMLElement, id: string) {
      const tid = 'polity:' + id, inf = thumbInfo(tid);
      if (inf === null || (inf && inf.kind !== 'flag' && inf.kind !== 'coa')) { delete b.dataset.flag; return false; }
      const img = thumbImage(tid) as (ImageBitmap | HTMLImageElement | null);
      if (!img || !inf) { b.dataset.flag = 'wait'; return false; }
      const w = (img as ImageBitmap).width || (img as HTMLImageElement).naturalWidth;
      const h = (img as ImageBitmap).height || (img as HTMLImageElement).naturalHeight;
      if (!w || !h) { delete b.dataset.flag; return false; }
      const c = document.createElement('canvas');
      c.className = 'flow-lineage__flag'; c.setAttribute('aria-hidden', 'true');
      const CW = 42, CH = 28; c.width = CW; c.height = CH;
      const x = c.getContext('2d');
      if (!x) { delete b.dataset.flag; return false; }
      // a flag fills its 3:2 tile; arms are a shape, so they are fitted whole
      const k = inf.kind === 'flag' ? Math.max(CW / w, CH / h) : Math.min(CW / w, CH / h);
      x.drawImage(img, (CW - w * k) / 2, (CH - h * k) / 2, w * k, h * k);
      if (inf.kind === 'coa') c.dataset.kind = 'coa';
      b.querySelector('.flow-lineage__sw')?.after(c);
      delete b.dataset.flag;
      return true;
    },
    /** Where every chip of the standing tree is on screen, and the box — the FIRST of a
     *  FLIP. Read off the screen, transforms included, so a walk that interrupts a walk
     *  starts from where the chips visibly are. */
    snapStrip(): StripSnap {
      const s = this.strip!;
      const chips = new Map<string, { r: DOMRect; el: HTMLElement }>();
      s.querySelectorAll<HTMLElement>('.flow-lineage__chip[data-id]').forEach(el => chips.set(el.dataset.id!, { r: el.getBoundingClientRect(), el }));
      const j = s.querySelector<SVGSVGElement>(':scope > .flow-lineage__joins');
      return { box: s.getBoundingClientRect(), chips, joins: j ? { el: j, r: j.getBoundingClientRect() } : null };
    },
    /** THE TREE SITS UNDER THE CARD. "In flow I suggest we could move this under the
     *  window view?" (the owner). It stands on the card's left edge, at the card's width,
     *  the card system's 10px below it, so card and tree read as one unit and the tree
     *  goes wherever the card goes — a drag, a re-place, a resize (mountStrip watches the
     *  card). No room under the card: above it. Room for neither: back over the plate by
     *  its ribbon (audit N18's spot), and never on top of the card. A phone's card is the
     *  bottom sheet: the tree is one sideways-scrolling row just above it.
     *  Run on every paint; the measuring is done only when what it shows or the width
     *  it has changes, because render() runs on every pointer move. */
    placeStrip(selId: string, X: (y: number) => number, TOP: number, BOT: number, cw: number) {
      const s = this.strip;
      if (!s || s.style.display === 'none') return;
      const card = document.getElementById('selCard');
      const cr = card && !card.hidden ? card.getBoundingClientRect() : null;
      const st = document.getElementById('stage');
      const sr = st ? st.getBoundingClientRect() : null;
      // the card's own band (selcard.ts vBand): the stage, 8px in from top and bottom
      const bT = Math.max(STRIP_GAP, (sr && sr.height >= 160 ? sr.top : 0) + 8);
      const bB = Math.min(innerHeight - STRIP_GAP, (sr && sr.height >= 160 ? sr.bottom : innerHeight) - 8);
      const phone = innerWidth < 760;
      // WHAT IT SHOWS AND HOW WIDE: the layout, measured only when one of them changes
      const layout = (where: string, mode: 'row' | 'stack' | 'line', width: string, maxW: string) => {
        const k = `${this.stripKey}|${where}|${width}|${maxW}`;
        if (k === this.stripLay) return false;
        this.stripLay = k;
        s.dataset.mode = mode;
        if (where === 'plate' || where === 'sheet') s.dataset.where = where; else delete s.dataset.where;
        s.style.width = width; s.style.maxWidth = maxW; s.style.maxHeight = ''; delete s.dataset.clamp;
        // a row wider than the card wraps into the stacked tree
        if (mode === 'row' && where === 'card' && s.scrollWidth > s.clientWidth + 1) s.dataset.mode = 'stack';
        this.stripH = s.offsetHeight;
        this.drawJoins();
        // the sheet's row scrolls: the selection starts in the middle of it
        const mid = s.querySelector<HTMLElement>('[aria-current]');
        s.scrollLeft = where === 'sheet' && mid ? mid.offsetLeft + mid.offsetWidth / 2 - s.clientWidth / 2 : 0;
        return true;
      };
      let x = NaN, y = NaN, maxH = 0, where = '';
      if (cr && cr.width && phone) {
        layout('sheet', 'line', Math.round(cr.width - 16) + 'px', '');
        x = cr.left + 8; y = cr.top - 8 - this.stripH; where = 'sheet';
      } else if (cr && cr.width) {
        const width = Math.round(cr.width) + 'px', fk = `${this.stripKey}|${width}`;
        if (this.stripFitK !== fk) { layout('card', 'row', width, ''); this.stripFitK = fk; this.stripFitH = this.stripH; }
        const h = this.stripFitH, MIN = Math.min(h, 96);
        const below = bB - (cr.bottom + STRIP_GAP), above = cr.top - STRIP_GAP - bT;
        if (below >= h) { y = cr.bottom + STRIP_GAP; where = 'below'; }
        else if (above >= h) { y = cr.top - STRIP_GAP - h; where = 'above'; }
        else if (Math.max(below, above) >= MIN) {
          // the room that is there, and the list scrolls inside it
          if (below >= above) { maxH = below; y = cr.bottom + STRIP_GAP; where = 'below'; }
          else { maxH = above; y = cr.top - STRIP_GAP - above; where = 'above'; }
        }
        if (where) { layout('card', 'row', width, ''); x = cr.left; }
      }
      if (!where) {
        // TODAY'S SPOT, the fallback: by the selection's widest visible slice, over the plate
        layout('plate', 'row', '', Math.max(120, cw - 16) + 'px');
        const a = this.lay && this.lay.paths.get(selId), cv = this.cv.getBoundingClientRect();
        const w = s.offsetWidth, h = this.stripH;
        let bi = -1, bt = -1;
        if (a) for (let i = 0; i < a.top.length; i++) {
          const px = X(a.top[i][0]); if (px < 8 || px > cw - 8) continue;
          const t = a.bot[i][1] - a.top[i][1]; if (t > bt) { bt = t; bi = i; }
        }
        let left = 8, top = 8;
        if (bi >= 0) {
          const ax = X(a.top[bi][0]), aT = TOP + a.top[bi][1], aB = TOP + a.bot[bi][1];
          top = aT - 12 - h;
          if (top < 8) top = aB + 12 + h <= BOT ? aB + 12 : 8;
          left = clamp(ax - w / 2, 8, Math.max(8, cw - w - 8));
        }
        x = cv.left + left; y = cv.top + top; where = 'plate';
        // ...and never over the card: step to whichever side of it has the room
        if (cr && cr.width && x < cr.right + STRIP_GAP && x + w > cr.left - STRIP_GAP && y < cr.bottom && y + h > cr.top) {
          x = cr.left - STRIP_GAP - w >= cv.left + 8 ? cr.left - STRIP_GAP - w : Math.min(cr.right + STRIP_GAP, cv.right - w - 8);
        }
      }
      const clampV = maxH ? Math.floor(maxH) + 'px' : '';
      if (s.style.maxHeight !== clampV) {
        s.style.maxHeight = clampV;
        if (clampV) s.dataset.clamp = ''; else delete s.dataset.clamp;
      }
      if (s.dataset.at !== where) s.dataset.at = where;
      // fixed, but measured against whatever box fixed resolves to (an ancestor with a
      // transform or a filter would otherwise shift it)
      const o = fixedOrigin(s);
      const L = Math.round(x - o.x) + 'px', Tp = Math.round(y - o.y) + 'px';
      if (s.style.left !== L) s.style.left = L;
      if (s.style.top !== Tp) s.style.top = Tp;
      if (this.stripFlip) this.runFlip();
    },
    /** The tree's connectors, drawn from the chips' LAYOUT boxes (offsetLeft/Top — not
     *  their on-screen rects, which a walk in progress has transformed). Each connector is
     *  its own path, so a walk can draw each one on. */
    drawJoins() {
      const s = this.strip; if (!s) return;
      const svg = s.querySelector(':scope > .flow-lineage__joins');
      const mid = s.querySelector<HTMLElement>(':scope > [aria-current]');
      if (!svg || !mid) return;
      svg.replaceChildren();
      const bx = (el: HTMLElement) => ({
        l: el.offsetLeft, r: el.offsetLeft + el.offsetWidth, t: el.offsetTop,
        b: el.offsetTop + el.offsetHeight, m: el.offsetTop + el.offsetHeight / 2,
      });
      const f = (n: number) => n.toFixed(1);
      const add = (d: string) => {
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        p.setAttribute('d', d); p.setAttribute('pathLength', '1');
        svg.append(p);
      };
      const m = bx(mid);
      const side = (k: 'before' | 'after') => [...s.querySelectorAll<HTMLElement>(`:scope > [data-side="${k}"] > .flow-lineage__chip`)].map(bx);
      if (s.dataset.mode === 'line') {
        // one row: what came before, joined to the selection, joined to what came after
        const b = side('before'), a = side('after');
        if (b.length) add(`M${f(b[b.length - 1].r)} ${f(m.m)}H${f(m.l)}`);
        if (a.length) add(`M${f(m.r)} ${f(m.m)}H${f(a[0].l)}`);
        return;
      }
      if (s.dataset.mode === 'stack') {
        // a bracket on the left joins what came before to the selection; a branch under
        // the selection fans out to what came after
        const sx = m.l - 8, cx = m.l + 8;
        for (const c of side('before')) add(`M${f(c.l)} ${f(c.m)}H${f(sx)}V${f(m.m)}H${f(m.l)}`);
        for (const c of side('after')) add(`M${f(cx)} ${f(m.b)}V${f(c.m)}H${f(c.l)}`);
        return;
      }
      for (const c of side('before')) {
        const xm = (c.r + m.l) / 2;
        add(`M${f(c.r)} ${f(c.m)}H${f(xm)}V${f(m.m)}H${f(m.l)}`);
      }
      for (const c of side('after')) {
        const xm = (m.r + c.l) / 2;
        add(`M${f(m.r)} ${f(m.m)}H${f(xm)}V${f(c.m)}H${f(c.l)}`);
      }
    },
    /** THE WALK, ANIMATED — "When I click around the ancestors or children, nicely
     *  animate." A FLIP: snapStrip() took the FIRST positions, the rebuild and the
     *  placement made the LAST; each chip that is in both is put back where it was with
     *  a transform and let go. So the clicked chip slides into the middle, the old
     *  selection slides to the side it now belongs on, chips that leave the tree fade
     *  where they stood, new ones fade in, and the connectors draw themselves on once
     *  the chips have nearly landed. The box glides from its old size and place to the
     *  new with the same timing, so the chips inside it never drift.
     *  --tl-dur-slow and --tl-ease, the app's own. Reduced motion: no movement at all,
     *  the tree is simply swapped (the tokens would also be ~0 there). Nothing here
     *  touches focus, the DOM order or the chips' labels. */
    runFlip() {
      const f = this.stripFlip, s = this.strip;
      this.stripFlip = null;
      if (!f || !s || reduceMotion() || typeof s.animate !== 'function') return;
      const root = getComputedStyle(document.documentElement);
      // the token as served: "260ms" in the source, ".26s" once the CSS is minified
      const raw = root.getPropertyValue('--tl-dur-slow').trim(), n = parseFloat(raw);
      const dur = Number.isFinite(n) && n > 0 ? (/ms$/.test(raw) ? n : n * 1000) : 260;
      const easing = root.getPropertyValue('--tl-ease').trim() || 'ease-out';
      const nb = s.getBoundingClientRect(), o = fixedOrigin(s);
      const px = (n: number) => Math.round(n * 10) / 10 + 'px';
      s.animate([
        { left: px(f.box.left - o.x), top: px(f.box.top - o.y), width: px(f.box.width), height: px(f.box.height) },
        { left: px(nb.left - o.x), top: px(nb.top - o.y), width: px(nb.width), height: px(nb.height) },
      ], { duration: dur, easing });
      // this tree's own connectors, taken before the old ones are copied in to fade
      const paths = [...s.querySelectorAll(':scope > .flow-lineage__joins path')];
      const stay = new Set<string>();
      for (const el of s.querySelectorAll<HTMLElement>(':scope .flow-lineage__chip[data-id]')) {
        const was = f.chips.get(el.dataset.id!);
        if (!was) {
          el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur * .7, delay: dur * .3, easing, fill: 'backwards' });
          continue;
        }
        stay.add(el.dataset.id!);
        const r = el.getBoundingClientRect();
        // relative to the box, which is gliding on the same curve
        const dx = (was.r.left - f.box.left) - (r.left - nb.left), dy = (was.r.top - f.box.top) - (r.top - nb.top);
        if (Math.abs(dx) + Math.abs(dy) < .5) continue;
        el.animate([{ transform: `translate(${px(dx)}, ${px(dy)})` }, { transform: 'none' }], { duration: dur, easing });
      }
      // the chips that left, faded where they stood (inert copies: no focus, no reading)
      const ghost = (src: Element, r: DOMRect, ms: number) => {
        const g = src.cloneNode(true) as HTMLElement;
        g.removeAttribute('data-id'); g.removeAttribute('aria-current');
        g.setAttribute('aria-hidden', 'true'); g.setAttribute('inert', '');
        g.classList.add('flow-lineage__ghost');
        // a cloned canvas comes back blank: the fading chip keeps its flag
        const sc = src.querySelectorAll('canvas'), gc = g.querySelectorAll('canvas');
        sc.forEach((c, i) => gc[i]?.getContext('2d')?.drawImage(c, 0, 0));
        g.style.left = px(r.left - f.box.left - s.clientLeft + s.scrollLeft);
        g.style.top = px(r.top - f.box.top - s.clientTop + s.scrollTop);
        g.style.width = px(r.width); g.style.height = px(r.height);
        s.append(g);
        const a = g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing, fill: 'forwards' });
        a.finished.then(() => g.remove(), () => g.remove());
      };
      for (const [id, c] of f.chips) if (!stay.has(id)) ghost(c.el, c.r, dur * .6);
      if (f.joins) ghost(f.joins.el, f.joins.r, dur * .35);
      // the connectors redraw: drawn on once the chips have nearly landed
      paths.forEach(p => p.animate(
        [{ strokeDashoffset: '1' }, { strokeDashoffset: '0' }],
        { duration: dur * .55, delay: dur * .45, easing, fill: 'backwards' }));
    },
    /** A previewed chip whose ribbon is off the window brings it into view, and leaving
     *  the tree takes the window back. Held 220ms, so a pointer crossing the tree on its
     *  way somewhere does not swing the plate. The window grows to hold both the old view
     *  and the ribbon, so the selection stays on screen beside it. */
    peek(id: string | null) {
      clearTimeout(this.peekT);
      this.peekT = setTimeout(() => {
        if (this.stripHover !== id) return;
        const L = this.lay;
        if (!id) {
          const back = this.peekFrom; this.peekFrom = null;
          if (back && this.localSel()) this.animTo(back[0], back[1]);
          return;
        }
        const p = L && L.set.get(id);
        if (!p || L.paths.has(id)) return;
        if (!this.peekFrom) this.peekFrom = [this.d0, this.d1];
        const a = Math.min(this.peekFrom[0], p.start), b = Math.max(this.peekFrom[1], p.end);
        const s = clamp((b - a) * 1.08, 60, 16000), c = (a + b) / 2;
        this.animTo(c - s / 2, c + s / 2);
      }, 220);
    },
    /** Select a ribbon from the strip — the same SelCard.select() a click on the ribbon
     *  makes. A predecessor that ended before this window opened is still a predecessor,
     *  so a chip for one pans the window there first rather than selecting a ribbon the
     *  reader cannot see. */
    walkTo(id: string) {
      const L = this.lay; if (!L) return;
      const p = L.set.get(id); if (!p) return;
      if (!L.paths.has(id)) {
        const span = this.d1 - this.d0, mid = (p.start + p.end) / 2;
        const s = clamp(Math.max(span, (p.end - p.start) * 1.3), 60, 16000);
        this.animTo(mid - s / 2, mid + s / 2);
        // a landing moves the needle to what it landed on (audit N15)
        TimeStore.set(clamp(p.start, mid - s / 2, mid + s / 2), 'ui');
        SelCard.select(this.selIdOf(id), null);
        return;
      }
      const b = (this.bands || []).find((x: any) => x.id === id);
      SelCard.select(this.selIdOf(id), b ? this.rectOf(b) : null);
    },
    /** Mint the strip into the canvas's own box. Lab.tsx owns that markup and is not
     *  touched — this only appends. It lives there (and not beside the card) so it leaves
     *  with the view and keeps its place in the tab order; it is position:fixed (app.css
     *  § THE LINEAGE TREE) so it can stand under the card, which is fixed too. */
    mountStrip(cv: HTMLCanvasElement) {
      const box = cv.parentElement; if (!box) return;
      let s = box.querySelector<HTMLElement>(':scope > .flow-lineage');
      if (!s) {
        s = document.createElement('nav');
        s.className = 'flow-lineage';
        s.style.display = 'none';
        box.appendChild(s);
      }
      s.setAttribute('aria-label', 'Lineage of the selected polity: before, this, after');
      this.strip = s;
      const idOf = (e: Event) => ((e.target as HTMLElement | null)?.closest?.('[data-id]') as HTMLElement | null)?.dataset.id || null;
      s.addEventListener('click', e => {
        const id = idOf(e); if (!id || id === this.localSel()) return;
        clearTimeout(this.peekT); this.peekFrom = null;     // a click keeps the window it is in
        this.walkTo(id);
      });
      // deferred: a chip rebuild inside render() can fire focusout synchronously, and a
      // render nested inside a render paints its labels twice
      const hov = (id: string | null) => {
        if (id === this.stripHover) return;
        this.stripHover = id; queueMicrotask(() => this.render());
        this.peek(id);
      };
      s.addEventListener('pointerover', e => hov(idOf(e)));
      s.addEventListener('pointerleave', () => hov(null));
      s.addEventListener('focusin', e => hov(idOf(e)));
      s.addEventListener('focusout', () => hov(null));
      // THE STRIP LIVES EXACTLY AS LONG AS THE CARD DOES, AND WHERE IT IS. The card's x
      // can close it without touching the store, a drag moves it, place() re-places it, a
      // phone's sheet slides, and its content can change its height; nothing else would
      // repaint this canvas at those moments. So the card is watched (its `hidden`, its
      // inline position, its size, its entry animation) and any change repaints once, on
      // the next frame, and only while Flow is the view on screen.
      const card = document.getElementById('selCard');
      const follow = () => {
        if (this.stripRaf) return;
        this.stripRaf = requestAnimationFrame(() => {
          this.stripRaf = 0;
          if (this.cv && this.cv.clientWidth) this.render();
        });
      };
      if (card) {
        new MutationObserver(follow).observe(card, { attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
        if (typeof ResizeObserver !== 'undefined') new ResizeObserver(follow).observe(card);
        card.addEventListener('animationend', follow);
      }
      addEventListener('resize', follow);
      // flags that were still loading when the tree was built: in, then measure again
      onThumbsReady(() => {
        if (s.style.display === 'none') return;
        let added = false;
        s.querySelectorAll<HTMLElement>('.flow-lineage__chip[data-flag="wait"]').forEach(b => {
          if (this.chipFlag(b, b.dataset.id!)) added = true;
        });
        if (added) { this.stripLay = ''; this.stripFitK = ''; follow(); }
      });
    },
    init() {
      const cv = this.cv = $<HTMLCanvasElement>(cfg.canvas)!;
      if (cfg.lineage) this.mountStrip(cv);
      armSafariGestureGuard();
      // ── gesture ─────────────────────────────────────────────────────────────
      // Declared before every handler that reads them: bindPinch must own the
      // FIRST pointerdown listener on this canvas, so that by the time the view's
      // own pointerdown runs, a second finger has already set `multi`.
      let drag: any = null;
      const startDrag = (p: { clientX: number; clientY: number }) => {
        drag = { x: p.clientX, y: p.clientY, d0: this.d0, d1: this.d1, oy: this.OY, moved: false };
      };
      /** Is this move a PAN rather than a look? Asked of the event itself rather than read
       *  off `drag.moved`, because the hover listener runs BEFORE the pan listener on the
       *  same event — trusting the flag would leave the first slid frame lit. Same slop as
       *  the pan uses (3px mouse, 10px touch), so the two can never disagree about whether
       *  a gesture has begun. */
      const panning = (e: PointerEvent) => !!drag
        && (drag.moved || Math.abs(e.clientX - drag.x) > slopFor(e) || Math.abs(e.clientY - drag.y) > slopFor(e));
      refuseSafariGestures(cv);
      const P = bindPinch(cv, {
        onStart: () => { drag = null; hideTip(); this._anim++; },
        onPinch: (now, prev) => {
          const r = cv.getBoundingClientRect(); const G = this.PAD, Wp = cv.clientWidth - G * 2;
          // the wheel's arithmetic, with `pow(1.0018, deltaY)` swapped for the
          // finger ratio — the same span clamp, the same fixed-point rule
          const yc = this.d0 + (prev.cx - r.left - G) / Wp * (this.d1 - this.d0);
          const s = clamp((this.d1 - this.d0) * (prev.d / now.d), 60, 16000);
          const frac = (yc - this.d0) / (this.d1 - this.d0);
          this.zoomV(prev.cy - r.top, s, now.cy - prev.cy);
          this.d0 = yc - frac * s; this.d1 = this.d0 + s;
          const dy = (now.cx - prev.cx) / Wp * s;         // then carry it with the midpoint
          this.d0 -= dy; this.d1 -= dy;
          this.schedule();                                 // both fingers' moves are one frame: one paint
        },
        onRebase: p => startDrag(p),
      });
      cv.addEventListener('pointermove', e => {
        if (P.multi) { hideTip(); return; }
        const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
        this.hoverX = mx;
        // NO HOVER ON A FINGER: a tooltip pinned under the fingertip covers the
        // ribbon it describes. The tap path below opens the same tooltip, offset
        // from the touch, and the next tap on empty ground dismisses it.
        if (e.pointerType !== 'mouse') return;
        // AND NO HOVER WHILE THE WORLD IS MOVING UNDER THE POINTER. "When you have
        // something highlighted and you move/pan around you get all different entities
        // highlighted." The pointer is not looking during a drag — it is holding the sheet —
        // but every ribbon that slid past it was hit-tested, lit, and given a tooltip, so a
        // pan strobed through a dozen highlights and lost the one that was chosen. A drag is
        // navigation, not inspection, in either state: with a selection standing it would
        // fight the selection, and with none it is still noise. Emphasis resumes on the next
        // move after the button comes up, which is a look again.
        // No render() here: the pan listener below paints this same event, and clearing
        // `hover` first is what that paint reads.
        if (panning(e)) { this.hover = null; hideTip(); return; }
        const b = this.at(mx, my);
        const id = b ? b.id : null;
        // `hover` keeps tracking even while a selection holds the picture — render()
        // withholds the emphasis, and clearing the selection brings it straight back under
        // a pointer that never moved.
        this.hover = id;
        // THE TOOLTIP GOES WITH THE EMPHASIS. It is the same act read twice: describing the
        // ribbon under the pointer while the card describes the chosen one puts two answers
        // on screen to one question. The CURSOR does not go with it — this still says
        // `pointer` over every ribbon, because clicking another one must still pick it, and
        // the hit test underneath is untouched.
        if (this.selShown()) {
          hideTip();
          cv.style.cursor = b ? 'pointer' : 'crosshair';
          this.render();                                   // the year pill still follows the pointer
          return;
        }
        this.render();
        if (b) {
          showTip(e.clientX, e.clientY, this.tipFor(b));
          cv.style.cursor = 'pointer';
        } else { hideTip(); cv.style.cursor = 'crosshair'; }
      });
      cv.addEventListener('pointerleave', () => { hideTip(); this.hover = null; this.hoverX = null; this.render(); });
      cv.addEventListener('wheel', e => {
        e.preventDefault(); this._anim++;
        const r = cv.getBoundingClientRect(); const G = this.PAD, Wp = cv.clientWidth - G * 2;
        const u = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? cv.clientHeight : 1);
        // the Timeline's wheel grammar: shift is the second axis, alt or a sideways swipe
        // pans time, anything else zooms both axes about the pointer
        if (e.shiftKey) { this.panV(-(e.deltaY || e.deltaX) * u); this.schedule(); return; }
        if (e.altKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          const d = (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * u / Wp * (this.d1 - this.d0);
          this.d0 += d; this.d1 += d; this.schedule(); return;
        }
        const yc = this.d0 + (e.clientX - r.left - G) / Wp * (this.d1 - this.d0);
        const f = Math.pow(1.0018, e.deltaY * u); const s = clamp((this.d1 - this.d0) * f, 60, 16000);
        const frac = (yc - this.d0) / (this.d1 - this.d0);
        this.zoomV(e.clientY - r.top, s, 0);
        this.d0 = yc - frac * s; this.d1 = this.d0 + s; this.schedule();   // a trackpad sends several a frame
      }, { passive: false });
      cv.addEventListener('pointerdown', e => {
        if (P.multi) { drag = null; hideTip(); return; }
        this._anim++; this.peekFrom = null;
        startDrag(e);
        try { cv.setPointerCapture(e.pointerId); } catch { /* synthetic or already-lifted pointer */ }
      });
      /* THIS VIEW HAD NO TAP AT ALL. Every fact it holds — the polity's name, its
         dates, what it came from and what it became — lived in a hover tooltip,
         and there is no hover on a finger, so on an iPad the Flow was a picture
         with no readable content whatsoever. The tap opens the tooltip the mouse
         would have got, and a tap on empty ground dismisses it.

         AND NOW IT SELECTS, on a finger and on a mouse alike. "When we click one
         space across map/timeline/flow/connections/cube — this should be possible.
         All should have clickeable details — showing the card." A ribbon is a
         polity (a braid stream is a belief), both of which the card already knows
         how to describe, so a click here is the same act as a click on the
         timeline: write the global selection, and let the card open beside the
         thing that was clicked. Empty canvas clears it, exactly as the timeline
         and the map do. The tooltip stays for the finger only — the mouse has
         hover, and a tooltip AND a card for one mouse click is two answers to one
         question. */
      cv.addEventListener('pointerup', e => {
        const wasDrag = drag && drag.moved; drag = null;
        if (wasDrag || P.tapBlocked) return;
        const r = cv.getBoundingClientRect();
        const mx = e.clientX - r.left;
        const b = this.at(mx, e.clientY - r.top);
        if (e.pointerType !== 'mouse') {
          // ON A FINGER THE TAP IS BOTH: the tooltip AND the selection. There is no hover to
          // suspend here, and this tooltip describes the very ribbon being selected, so it
          // is one answer and not two — it is the only way a touch reader ever sees a
          // polity's dates and lineage.
          if (b) showTip(e.clientX, e.clientY, this.tipFor(b)); else hideTip();
        } else if (b) hideTip();      // ...whereas on a mouse the card is about to say it
        // the SelStore subscriber below repaints — no render() here, or the card
        // would be anchored against a canvas the store is about to redraw anyway
        SelCard.select(b ? this.selIdOf(b.id) : null, b ? this.rectOf(b, mx) : null);
      });
      cv.addEventListener('pointermove', e => {
        if (!drag || P.multi) return;
        const G = this.PAD, Wp = cv.clientWidth - G * 2;
        const dx = e.clientX - drag.x;
        if (Math.abs(dx) > slopFor(e) || Math.abs(e.clientY - drag.y) > slopFor(e)) drag.moved = true;
        const dy = dx / Wp * (drag.d1 - drag.d0);
        this.d0 = drag.d0 - dy; this.d1 = drag.d1 - dy;
        if (drag.moved) this.vc = (this.TOP + this._PH / 2 - (drag.oy + e.clientY - drag.y)) / this._LH;
        this.schedule();
      });
      // A selection made ANYWHERE — the timeline, the map, the cube, search — lights
      // up its ribbon here, and one made here survives leaving the view, because
      // both directions are the same one global store.
      SelStore.subscribe(() => this.render());
      // the webfont changes every name's width: the measured widths go with it (textW)
      repaintOnFonts(() => { clearTextCache(); this.render(); });
    },
    /** WHAT THE "Find a polity…" FIELD DROVE, now that the field is gone.
     *  A query DIMS every ribbon whose name does not contain it and leaves the
     *  matches at full ink — a filter over the whole picture, not a selection of
     *  one thing, which is why it could not simply become a SelStore write. The
     *  global "Search anything…" is the only search in the app now, so this is a
     *  method instead of an <input> listener. Returns how many ribbons it keeps,
     *  which is the number the old "N hits" readout showed. */
    setQuery(q: string): number {
      this.q = (q || '').trim();
      this.render();
      if (!this.q) return 0;
      const ql = this.q.toLowerCase();
      return this.items.filter((p: any) => String(p.name).toLowerCase().includes(ql)).length;
    },
    /** THE WINDOW IT IS HANDED, HONOURED (audit N15). "Timeline at 1734–1814 → Flow
     *  resets to 1200 BCE–2026": a view switch used to keep this plate's own window and
     *  only nudge it until the moment was somewhere on it, so the same moment arrived as a
     *  different picture. Release 25's rule is that a view switch moves nothing, and here
     *  that means the reader's span arrives as it was: the window of the view being left
     *  becomes this one, at once and without a tween, because nothing moved.
     *
     *  Two corrections, both stated. A window that lost the moment (the map stepped the
     *  year while the timeline was hidden) is slid, same span, until the moment is at its
     *  centre. And a window reaching past what this plate holds is clipped to it, so the
     *  whole of deep time arrives as the corpus rather than as a sliver at the right edge.
     *  The span keeps the wheel's limits. Returns false when this plate holds nothing in
     *  that window, so the caller can fall back to its own framing. */
    receive(a: number, b: number, year?: number): boolean {
      if (!(b > a) || !this.items.length) return false;
      if (year !== undefined && Number.isFinite(year) && (year < a || year > b)) {
        const s = b - a; a = year - s / 2; b = year + s / 2;
      }
      let lo = Infinity, hi = -Infinity;
      for (const p of this.items) { if (p.start < lo) lo = p.start; if (p.end > hi) hi = p.end; }
      a = Math.max(a, lo); b = Math.min(b, hi);
      if (!(b - a >= 1)) return false;
      const s = clamp(b - a, 60, 16000), c = (a + b) / 2;
      this.d0 = c - s / 2; this.d1 = c + s / 2;
      this.render();
      return true;
    },
    /** The vertical framing for window a–b: the selection's ribbon at the plate's middle,
     *  where it is thickest in that window; with nothing selected here, the stack's middle. */
    vcFor(a: number, b: number): number {
      const id = this.localSel(), vis = this.visList();
      if (!id || !this.cv || !vis.some(i => i.id === id)) return 0.5;
      const LH = this._PH * this.vzFor(b - a);
      const L = flowLayout(vis, this._Wp, LH, a, b, this.mode);
      const p = L.paths.get(id); if (!p) return 0.5;
      let bi = 0, bt = -1;
      for (let i = 0; i < p.top.length; i++) { const t = p.bot[i][1] - p.top[i][1]; if (t > bt) { bt = t; bi = i; } }
      return (p.top[bi][1] + p.bot[bi][1]) / 2 / LH;
    },
    animTo(a: number, b: number) {
      // one tween at a time: a newer one (or the reader's own drag, wheel or pinch) wins
      const run = ++this._anim;
      const V0 = this._LH ? (this.TOP + this._PH / 2 - this.OY) / this._LH : this.vc, V1 = this.vcFor(a, b);
      if (reduceMotion()) { this.d0 = a; this.d1 = b; this.vc = V1; this.render(); return; }
      const A = this.d0, B = this.d1, t0 = performance.now();
      const step = (t: number) => {
        if (run !== this._anim) return;
        const p = clamp((t - t0) / 620, 0, 1), e = p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        this.d0 = A + (a - A) * e; this.d1 = B + (b - B) * e; this.vc = V0 + (V1 - V0) * e;
        this.render(); if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    },
  };
}

// ================= ③ FLOW OF EMPIRES =================
// THE VIEW OPENS ON THE ABSOLUTE SCALE. "Flow is awesome! Keep it as-is and make the
// Absolute view the default." Share of world answers "who dominated THIS century", which
// is a second question; absolute answers the first one — how big, against everything else
// — and it is the one the ribbons are shaped to tell. Nothing remembers the reader's
// choice (no mode is written to localStorage anywhere in this app), so this constant is
// the whole of the default: every reload starts here, and the toggle is one click away.
export const Flow = Ribbons({
  canvas: '#flowCanvas', d0: -1200, d1: 2026, height: 600, mode: 'abs', colorBy: 'region', lineage: true,
  onRender(r) {
    const n = r.items.length;
    // WRITTEN ONLY WHEN IT CHANGES (shared.ts setText has the why): it says the same thing
    // on every frame of a pan, and rewriting it each paint dirtied the layout that the next
    // pointermove's getBoundingClientRect then had to recompute synchronously
    const key = n + r.mode, cap = $('#flowCap')!;
    if (cap.dataset.k === key) return;
    cap.dataset.k = key;
    cap.innerHTML = `<b>${n} polities, ${r.mode === 'norm' ? 'share of world weight' : 'absolute weight'}.</b> ` +
      `Thickness is an editorial estimate of scale and influence (10 = the dominant power on Earth of its era, 1 = a small local culture) — an argument, not a measurement. ` +
      `Dashed curves are lineage links that jump across the stack: a conquest, a partition, a revival.`;
  },
});

/** ONE VOCABULARY FOR THE TWO VIEWS THAT CARRY THIS TOGGLE. Empires and Beliefs draw the
 *  same two scales out of the same engine, so they must not describe them in two different
 *  sets of words — and neither of them may hardcode a resting label, because the label
 *  names the mode a click would GO TO, which is a function of the live mode and nothing
 *  else. Braid's button is minted in braid.ts and lands here for its wording. */
/* THE SCALE SWITCH — ONE IMPLEMENTATION, TWO VIEWS.
   "We should separate view control and toggling of the view (relative/absolute)."

   It used to be a single .btn whose label named the mode you were NOT in: the
   plate showed shares of the world and the button said "Absolute scale". That
   is a fine idiom for an action and a bad one for a STATE, and this is a state —
   it is the answer to "what does thickness mean here", which is the most
   important sentence on the view. A reader who wanted to know had to reason
   backwards from a verb.

   So it is a two-item .tl-seg, both readings on screen, aria-pressed carrying
   which one is live — the same shape as the Cube's Projection and Habitation's
   Detail, in the same spine group on both views that have it. This function
   binds and paints one; Flow and Braid each hand it their own mode accessor, so
   the pair cannot drift apart. Null-safe: a view may drop the control. */
export function bindModeSeg(sel: string, get: () => string, set: (m: string) => void) {
  const el = document.querySelector<HTMLElement>(sel); if (!el) return;
  const paint = () => el.querySelectorAll<HTMLElement>('[data-v]').forEach(b => {
    const on = b.dataset.v === get();
    b.setAttribute('aria-pressed', String(on));
    b.title = b.dataset.v === 'norm'
      ? 'Every year fills the plate — thickness is a share of that year’s world.'
      : 'One fixed scale for the whole span — equal weight, equal thickness in every year.';
  });
  el.querySelectorAll<HTMLElement>('[data-v]').forEach(b => {
    b.addEventListener('click', () => { set(b.dataset.v!); paint(); });
  });
  paint();
}

// ME is the Middle East alone (audit N22): Africa has its own chip, and the data files
// Ancient Egypt and Carthage under ME, modern Egypt under AF — so "MidEast & Africa" beside
// "Africa" named one continent twice and described neither set.
// The gutter's names are the source (layers.ts REGION_NAME); Flow adds the two regions the
// gutter has no lane for and keeps ME to the Middle East, because here Africa is a chip
// of its own.
export const REGIONNAMES: Record<string, string> = {
  ...REGION_NAME, ME: 'Middle East', AM: 'Americas & Oceania', AF: 'Africa',
};

// ================= region filter — the shared one (regions.ts) =================
// Flow.off holds the polities' own region codes; it is derived from the shared set, so
// "Middle East & Africa" off hides the ME and AF polities alike.
const FLOW_REGIONS: RegionKey[] = ['EU', 'ME', 'AS', 'AM'];
function offFromStore(): Set<string> {
  const out = new Set<string>();
  for (const p of POLITIES) if (p.region && !regionOn(regionOfPolity(p))) out.add(p.region);
  return out;
}

export function initFlow() {
  Flow.items = POLITIES;
  Flow.off = offFromStore();
  Flow.init();
  const box = Flow.cv && Flow.cv.parentElement;
  if (box && !box.querySelector(':scope > .tl-regionbar')) {
    const bar = mountRegionBar(box, {
      regions: FLOW_REGIONS, label: 'Regions shown in Flow',
      dot: k => `hsl(${Flow.hues[k] ?? 280} 45% 52%)`,
    }).el;
    // the plate starts under the bar, so no ribbon or name hides behind it
    const measure = () => {
      const b = bar.offsetHeight ? bar.offsetTop + bar.offsetHeight : 0;
      if (b !== Flow.barB) { Flow.barB = b; if (Flow.cv.clientWidth) Flow.render(); }
    };
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(measure).observe(bar);
    addEventListener('resize', measure);
    measure();
  }
  subscribeRegions(() => Flow.setOff(offFromStore()));
  /* #flowRome AND #flowSplit ARE GONE, HANDLERS AND MARKUP TOGETHER.
     "Follow rome and great split - remove." They were two hardcoded flights —
     to 300 BCE–900 and to 180–820 — kept from the prototype, when this view had
     no other way in. It has one now: search reaches all 147 polities, and taking
     one frames its ribbon and lights it. A button that can only ever mean one
     year cannot compete with a field that means any of them, and the pair were
     eating the top row of the instrument to say it.

     Reset survives them, because reset is the row that lets a reader get lost on
     purpose and come back — the one framing verb every view in the app has. */
  $('#flowAll')!.addEventListener('click', () => Flow.animTo(-1200, 2026));
  bindModeSeg('#flowMode', () => Flow.mode, m => { Flow.mode = m as any; Flow.render(); });
  /* THIS VIEW NO LONGER HAS A SEARCH FIELD OF ITS OWN. #flowSearch and #flowCnt
     were a second, weaker search sitting three inches from the global one: they
     could only match a substring of a polity NAME, only inside this one view,
     and only by dimming. "Search anything…" is the only search in the app now.
     What the field could do survives as Flow.setQuery(q) above — call that to
     filter the ribbons, or write the global selection to light exactly one. */
}
