/* eslint-disable @typescript-eslint/no-explicit-any */
/* =============================================================================
   pocket.ts — §6 EXPAND IN PLACE (X).

   The owner: "I like the expadn in place but improve it visually", "always keep
   only one expanded", "collapse button not needed, keep it simple", and "no
   need for stages, events and we coudl give some info about it in the left
   menu".

   ROUND 2 (10. 12. 2026): "Make the expansion button look more slick, elegent,
   modern", "expansion could move it one row and keep the title on left", "I
   think expansion can be not on the timeline itself but maybe in the window
   instead". So the verb lives in the selection card's "Inside" row (inside.ts)
   and the canvas keeps only a hairline stacked edge under a block that has
   contents. Opened, the block moves onto a header row of its own and HEADS its
   pocket: one object, one rounded outline, one colour family (paintPocketShell).
   The lanes below move down. Group names ("Rulers", "Events") are NOT drawn;
   the lane panel beside the pocket says what the thing is (layerpanel.ts).

   This file owns the DATA (children.json, curated only) and the
   pocket's own geometry and paint. timeline.ts owns where it goes: it reserves
   the height under the block's row and calls paintPocket() in its plot clip.
   ============================================================================= */

import { REL, relIndex } from './relations';
import { layerDefs } from './layers';
import { describe, registerSubject } from './subject';
import { EVENTS, LANES, catColor, ellipsize, evId, fmtRange, fmtYear, fontUI, textW, withA, type Tokens } from './shared';
import {
  packEventTiers, paintEvLabel, paintEvLink, paintEvTick, evTickH, evNameY,
  type EvPackItem, type EvPackSlot,
} from './timeline';

// ── the data ─────────────────────────────────────────────────────────────────
interface KidDef { name: string; start: number; end?: number; cat?: string; ref?: string; note?: string; lvl?: number }
interface Entry { kind?: string; about?: string; groups?: { n?: string; items: KidDef[] }[] }
/** One child, resolved. `end === null` is a moment (drawn as a §5 tick). */
export interface Kid { id: string; name: string; start: number; end: number | null; cat: string; note: string; g: number; lvl: number }
export interface Kids { kind: string; about: string; kids: Kid[]; groups: { n: string; c: number }[] }

const CUR = new Map<string, Entry>();
const MEMO = new Map<string, Kids | null>();
let _sig = '';
let _loading: Promise<void> | null = null;

/** Fetch children.json once. Tolerant: a miss just means no chevrons. */
export function loadChildren(onReady: () => void): Promise<void> {
  if (_loading) return _loading;
  _loading = (async () => {
    try {
      const r = await fetch('/data/children.json');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      for (const k of Object.keys(j || {})) if (k !== '_' && j[k] && typeof j[k] === 'object') CUR.set(k, j[k]);
    } catch { /* no curated children: no block carries a chevron */ }
    MEMO.clear();
    onReady();
  })();
  return _loading;
}

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');

/** The children of a block, or null when it has none (and so no chevron).
 *  CURATED ONLY: children.json says what a block is made of. The old fallback —
 *  any two `part-of` links — put a chevron on blocks whose "children" were
 *  movements a century off its ends (the Enlightenment, the Renaissance), and a
 *  pocket that does not hang from its block reads as a bug. A child must also
 *  OVERLAP its block's years; one that runs past an end is clipped there. */
export function kidsOf(id: string): Kids | null {
  const sig = CUR.size + '|' + REL.links.length + '|' + EVENTS.length + '|' + relIndex.size;
  if (sig !== _sig) { _sig = sig; MEMO.clear(); }
  if (MEMO.has(id)) return MEMO.get(id)!;
  let out: Kids | null = null;
  const e = CUR.get(id);
  if (e && e.groups && e.groups.length) {
    const p = describe(id);
    const a = p ? p.start : -Infinity, b = p ? Math.max(p.start, p.end) : Infinity;
    const kids: Kid[] = [];
    const groups: { n: string; c: number }[] = [];
    e.groups.forEach((g, gi) => {
      const n0 = kids.length;
      for (const d of g.items || []) {
        if (!d || !d.name || !Number.isFinite(d.start)) continue;
        const end = Number.isFinite(d.end as number) && (d.end as number) > d.start ? d.end as number : null;
        if (d.start > b || (end ?? d.start) < a) continue;          // not inside its block at all
        const ref = d.ref ? describe(d.ref) : null;
        kids.push({
          id: d.ref || `kid:${id}:${slug(d.name)}`, name: d.name, start: d.start, end,
          cat: d.cat || 'power', note: d.note || '', g: gi,
          lvl: Number.isFinite(d.lvl as number) ? d.lvl as number : ref ? ref.lvl : 3,
        });
      }
      // the card's "Inside" row counts what is really in the pocket, by group
      if (kids.length > n0) groups.push({ n: g.n || 'items', c: kids.length - n0 });
    });
    if (kids.length) out = { kind: e.kind || '', about: e.about || '', kids, groups };
  }
  if (!out && !e) out = gathered(id);
  MEMO.set(id, out);
  return out;
}

/* ── THE FALLBACK: WHAT THE OLD QUERY LANE WOULD HAVE GATHERED (SPEC-2 F) ───
   The owner (10. 12. 2026): "add new lane mozart is shitty - instead it should
   be something like move to new line". The card no longer offers a lane per
   thing; the Inside row is the one way to see an item's contents. Curated
   children (children.json) win whenever they exist. Without them, a block's
   pocket holds what a lane about it used to hold:
     · its LIFE — the events of a curated lane that is a study of it (the
       Mozart lane is band MZ; its label is the last word of his name);
     · what is RELATED TO or ABOUT it, from the relation index, both ways;
   inside the block's own years (a pocket hangs under its block), time-ordered,
   at most POCKET_MAX of them — the most important first when it has to cut —
   and only when there are at least two (one item is not a set of contents).
   Memoised with everything else in MEMO; the lane table is built once. */
const POCKET_MAX = 24;
let _studyOf: Map<string, string> | null = null;
let _studySig = -1;
/** last word of a name, lowercased → the curated lane that studies it */
function studyLanes(): Map<string, string> {
  if (_studyOf && _studySig === LANES.length) return _studyOf;
  _studyOf = new Map(); _studySig = LANES.length;
  // only a lane that is a STUDY OF A PERSON ("Mozart") — never a theme lane
  // that happens to share a word with a name ("Technology", "Music")
  for (const d of layerDefs()) {
    if (d.kind !== 'person') continue;
    const L = LANES.find(x => x.key === d.subject); if (!L) continue;
    _studyOf.set(L.label.trim().toLowerCase(), L.key);
  }
  return _studyOf;
}
function gathered(id: string): Kids | null {
  const p = describe(id);
  if (!p || !(p.end > p.start)) return null;                   // a moment has no inside
  const a = p.start, b = p.end;
  const seen = new Set<string>([id]);
  const life: Kid[] = [], rel: Kid[] = [];
  const asKid = (kid: string, g: number): Kid | null => {
    if (seen.has(kid)) return null;
    const d = describe(kid);
    if (!d || !d.name || !Number.isFinite(d.start)) return null;
    if (d.start > b || Math.max(d.start, d.end) < a) return null;
    seen.add(kid);
    return { id: kid, name: d.name, start: d.start, end: d.end > d.start ? d.end : null, cat: d.cat || 'power', note: d.note || '', g, lvl: d.lvl || 3 };
  };
  const words = p.name.trim().toLowerCase().split(/\s+/);
  const band = studyLanes().get(words[words.length - 1]) ?? studyLanes().get(p.name.trim().toLowerCase());
  if (band) for (const ev of EVENTS as any[]) {
    if (ev[3] !== band) continue;
    const k = asKid(evId(ev), 0); if (k) life.push(k);
  }
  for (const r of relIndex.get(id) || []) {
    const k = asKid(r.other, 1); if (k) rel.push(k);
  }
  let all = [...life, ...rel];
  if (all.length < 2) return null;
  if (all.length > POCKET_MAX) {
    const keep = new Set([...all].sort((x, y) => x.lvl - y.lvl || x.start - y.start).slice(0, POCKET_MAX));
    all = all.filter(k => keep.has(k));
  }
  // groups in first-seen order, re-indexed so g is dense
  const gs: { n: string; c: number }[] = [];
  const gi = new Map<number, number>();
  for (const k of all) {
    if (!gi.has(k.g)) { gi.set(k.g, gs.length); gs.push({ n: k.g === 0 ? 'events' : 'related', c: 0 }); }
    k.g = gi.get(k.g)!; gs[k.g].c++;
  }
  all.sort((x, y) => x.start - y.start);
  return { kind: p.type === 'life' ? 'life' : p.type || '', about: p.note || '', kids: all, groups: gs };
}

/** Make a curated child selectable: the card describes it like any subject. */
export function ensureKidSubject(k: Kid) {
  if (!k.id.startsWith('kid:') || describe(k.id)) return;
  registerSubject({
    id: k.id, name: k.name, start: k.start, end: k.end ?? k.start, cat: k.cat,
    type: k.end === null ? 'moment' : 'episode', note: k.note, lvl: k.lvl,
    peakYear: Math.round((k.start + (k.end ?? k.start)) / 2), hasCurve: false, polity: null, band: null,
  });
}

/** Is `sel` one of this parent's children? (Then the parent stays lit.) */
export function isKidOf(parent: string, sel: string | null): boolean {
  if (!sel) return false;
  const K = kidsOf(parent);
  return !!K && K.kids.some(k => k.id === sel);
}

// ── the geometry ─────────────────────────────────────────────────────────────
const PK_TOP = 7;          // block → first child row
const PK_BOT = 7;          // last row → the pocket's bottom edge
const KID_ROW = 19;        // a child bar row
const KID_H = 14;          // …and the bar in it
const EV_TIER = 14;        // a child-event name tier
const EV_FOOT = 13;        // the tick (9) + its lift (3) + a pixel
const PK_MIN = 66;         // tall enough for the panel's "what it is" beside it
const HEAD_H = 15;         // the phone's one quiet line (no panel beside it there)
// THE POCKET SPANS ITS BLOCK'S YEARS, and its edges are its viewport. The 2px
// line stands clear of a tick on the block's own first year (half a tick, 3px
// of air, the line) — Mohács in 1526 was hidden under it — and names are packed
// between the edges exactly as a lane packs them between the plot's, so a name
// sits beside its tick inside the pocket and never across the line ("First
// sieg|e of Vienna", "Hafr|sfjord").
const EDGE_L = 6.5;        // a child on the first year → the line's left side
const EDGE_R = 5.5;        // a tick on the last year → the right side
const NAME_IN = 4;         // a name keeps this far inside either edge
const FADE = 18;           // a span cut by the pocket's end fades out over this
const EV_RIGHT = 16;       // timeline.ts's own: names end clear of the scroll rail

export interface PkBar { k: Kid; x0: number; x1: number; row: number; text: string; tx: number; cut: boolean }
export interface PkEv { k: Kid; x0: number; xp: number; s: EvPackSlot }
export interface PocketGeom {
  id: string; h: number;          // the content's height (the target)
  x0: number; x1: number;         // the pocket's horizontal extent, live
  bars: PkBar[]; nRows: number;
  evs: PkEv[]; tiers: number; evTop: number;
  top: number; head: string;      // where the rows start; the phone's line, if any
  font: string; fontS: string;
}

/** The pocket's extent through the map `x`: its block's years [a, b], widened
 *  only so the edge lines stand clear of a child right on either end. */
function extent(K: Kids, x: (y: number) => number, a: number, b: number) {
  let x0 = x(a), x1 = x(b);
  for (const k of K.kids) {
    x0 = Math.min(x0, x(Math.max(a, k.start)) - EDGE_L);
    if (k.end === null) x1 = Math.max(x1, x(k.start) + EDGE_R);
  }
  return { x0, x1 };
}

/* THE PLAN — everything the pocket's HEIGHT depends on: which row each span
   takes and how the moments' names stack. It is measured on the LATCHED window,
   like the lane's own event packing, so it is bit-frozen between rungs, and it
   is CACHED per pocket on (kids, latched window, plot edges, faces): repacking
   every frame was the same answer sixty times a second. */
interface Plan { key: string; K: Kids; row: Map<Kid, number>; nRows: number; pts: Kid[]; xps: number[]; slots: EvPackSlot[]; tiers: number }
const PLAN = new Map<string, Plan>();
/** Webfonts arrived: names were measured in the fallback face — measure again. */
export function clearPocketPlans() { PLAN.clear(); }

function plan(ctx: CanvasRenderingContext2D, id: string, K: Kids, xl: (y: number) => number,
  a: number, b: number, G: number, evRight: number, font: string, fontS: string, fontB: string, lkey: string): Plan {
  const key = `${lkey}|${G}|${evRight}|${font}|${fontS}`;
  const was = PLAN.get(id);
  if (was && was.K === K && was.key === key) return was;
  const E = extent(K, xl, a, b);
  // SPANS: first-fit rows, group by group, in the curated order — and a label is
  // part of its span's footprint, so a short reign whose name would be cut
  // ("Ferdinan…", "Maria The…") steps down a row and runs on past its bar into
  // the free space there. One row more than the years need, no more; past that a
  // name is ellipsized.
  ctx.font = fontB;
  const row = new Map<Kid, number>();
  let nRows = 0;
  const groups = new Map<number, Kid[]>();
  for (const k of K.kids) if (k.end !== null) { const g = groups.get(k.g) || []; g.push(k); groups.set(k.g, g); }
  for (const g of [...groups.keys()].sort((p, q) => p - q)) {
    const list = groups.get(g)!;
    const need: number[] = [];
    for (const k of list) { let r = need.findIndex(e => k.start >= e); if (r < 0) { r = need.length; need.push(0); } need[r] = k.end!; }
    const cap = need.length + 1;
    const yEnd: number[] = [], pEnd: number[] = [];
    for (const k of list) {
      const s = xl(k.start);
      const tx = Math.max(s, E.x0 + 2) + 6;
      // ellipsize() measures room in 8px buckets, so the footprint does too
      const foot = Math.max(xl(Math.min(k.end!, b)), tx + Math.ceil((textW(ctx, k.name, fontB) + 0.5) / 8) * 8 + 10);
      let r = -1;
      for (let i = 0; i < yEnd.length && r < 0; i++) if (k.start >= yEnd[i] && s >= pEnd[i]) r = i;
      if (r < 0 && yEnd.length < cap) { r = yEnd.length; yEnd.push(-Infinity); pEnd.push(-Infinity); }
      if (r < 0) {
        for (let i = 0; i < yEnd.length; i++) if (k.start >= yEnd[i] && (r < 0 || pEnd[i] < pEnd[r])) r = i;
        if (r < 0) { r = yEnd.length; yEnd.push(-Infinity); pEnd.push(-Infinity); }
      }
      yEnd[r] = k.end!; pEnd[r] = foot; row.set(k, nRows + r);
    }
    nRows += yEnd.length;
  }
  // MOMENTS: §5 ticks on one baseline, names in tiers — the lane's own packer,
  // at each child's own level (a ref's, else 3), so only true cluster-mates
  // stack and everything else steps up on a leader. Its edges are the pocket's.
  const pts = K.kids.filter(k => k.end === null);
  const items: EvPackItem[] = pts.map(k => ({ xp: xl(k.start), lvl: k.lvl, name: k.name }));
  const Gn = Math.max(G, E.x0 + 2 + NAME_IN), Rn = Math.min(evRight, E.x1 - NAME_IN);
  const pk = items.length && Rn > Gn ? packEventTiers(ctx, items, Gn, Rn, font, fontS, 4)
    : { slots: items.map(() => ({ row: 0, side: 'none' as const, x: 0, w: 0, text: '', font, lead: false, drop: false })), tiers: 0 };
  const p: Plan = { key, K, row, nRows, pts, xps: items.map(i => i.xp), slots: pk.slots, tiers: pk.tiers };
  PLAN.set(id, p);
  return p;
}

/**
 * Lay a pocket out under the block of years [a, b]. `x` is the LIVE year → px
 * map; `xl` the LATCHED one the plan is measured on; `lkey` names the latched
 * window. `head` is the phone's one line ('' when the panel says it instead).
 */
export function layoutPocket(ctx: CanvasRenderingContext2D, id: string, K: Kids,
  x: (y: number) => number, xl: (y: number) => number, a: number, b: number,
  G: number, cw: number, lkey: string, head: string): PocketGeom {
  const font = fontUI(10.5), fontS = fontUI(9.5), fontB = fontUI(10.5, 500);
  const P = plan(ctx, id, K, xl, a, b, G, cw - EV_RIGHT, font, fontS, fontB, lkey);
  const E = extent(K, x, a, b);
  const top = PK_TOP + (head ? HEAD_H : 0);
  const bars: PkBar[] = [];
  for (const k of K.kids) if (k.end !== null) {
    const bx1 = x(k.end);
    bars.push({ k, x0: x(k.start), x1: Math.min(bx1, E.x1), row: P.row.get(k) ?? 0, text: '', tx: 0, cut: bx1 > E.x1 + 0.5 });
  }
  // a label runs inside its bar and on past a short one into the free row, up
  // to the next bar or the pocket's end (a cut bar keeps clear of its arrow)
  ctx.font = fontB;
  const R = Math.min(E.x1, cw - 4);
  for (const bb of bars) {
    let next = bb.cut ? Math.min(R, bb.x1 - 10) : R;
    for (const o of bars) if (o !== bb && o.row === bb.row && o.x0 >= bb.x1 - 0.5 && o.x0 < next) next = o.x0;
    const tx = Math.max(bb.x0, E.x0 + 2, G) + 6;
    const room = next - 6 - tx;
    bb.tx = tx;
    bb.text = bb.x1 < G + 4 || room < 14 ? '' : ellipsize(ctx, bb.k.name, room, fontB);
  }
  const evs: PkEv[] = P.pts.map((k, i) => ({ k, x0: x(k.start), xp: P.xps[i], s: P.slots[i] }));
  const evTop = top + P.nRows * KID_ROW + (P.nRows && P.pts.length ? 4 : 0);
  const evH = P.pts.length ? Math.max(1, P.tiers) * EV_TIER + EV_FOOT : 0;
  const h = Math.max(head ? 0 : PK_MIN, evTop + evH + PK_BOT);
  return { id, h, x0: E.x0, x1: E.x1, bars, nRows: P.nRows, evs, tiers: P.tiers, evTop, top, head, font, fontS };
}

// ── the paint ────────────────────────────────────────────────────────────────
/**
 * Paint one pocket hanging from a block whose bar bottom is at `yTop`, `hD`
 * tall (the drawn, eased height — content below it is clipped, which is the
 * opening). Pushes hit boxes for its children. Leaves globalAlpha at 1.
 */
export function paintPocket(ctx: CanvasRenderingContext2D, T: Tokens, P: PocketGeom, parentCat: string,
  yTop: number, hD: number, G: number, cw: number, sel: string | null, boxes: any[]) {
  if (hD < 1) return;
  void parentCat;
  const x0 = P.x0, x1 = Math.min(cw + 8, P.x1);
  const w = Math.max(12, x1 - x0);
  const open = Math.min(1, hD / Math.max(1, P.h));
  // everything stays inside the pocket: a span cut by its end, a name near it.
  // The ground, the outline and the header are paintPocketShell's (one object).
  const c0 = Math.max(G, x0 - 1), c1 = Math.min(cw, x0 + w + 1);
  if (c1 <= c0) return;
  ctx.save();
  ctx.beginPath(); ctx.rect(c0, yTop, c1 - c0, hD); ctx.clip();

  // ── the phone's one line: no panel beside the pocket to say what it is ──
  if (P.head) {
    const f = fontUI(10);
    const hx = Math.max(x0 + 2, G) + 7;
    const room = Math.min(x0 + w, cw - 4) - 6 - hx;
    if (room > 30) {
      ctx.font = f; ctx.fillStyle = T.ink2; ctx.globalAlpha = open;
      ctx.fillText(ellipsize(ctx, P.head, room, f), hx, yTop + PK_TOP + 9);
      ctx.globalAlpha = 1;
    }
  }

  // ── the spans ──
  const fontB = fontUI(10.5, 500);
  for (const b of P.bars) {
    const y = yTop + P.top + b.row * KID_ROW + (KID_ROW - KID_H) / 2;
    const c = catColor(b.k.cat, T);
    const bw = Math.max(3, b.x1 - b.x0 - (b.cut ? 0 : 1));
    ctx.globalAlpha = 1;
    if (b.cut && bw > FADE * 1.5) {
      // IT GOES ON PAST ITS BLOCK: a quiet fade into the pocket's end and a small
      // arrow; the full dates are in the tooltip and the card
      const gr = ctx.createLinearGradient(b.x0 + bw - FADE, 0, b.x0 + bw, 0);
      gr.addColorStop(0, withA(c, 0.26)); gr.addColorStop(1, withA(c, 0.04));
      ctx.fillStyle = gr;
    } else ctx.fillStyle = withA(c, 0.26);
    ctx.beginPath(); ctx.roundRect(b.x0, y, bw, KID_H, b.cut ? [2, 0, 0, 2] : 2); ctx.fill();
    ctx.fillStyle = c; ctx.fillRect(b.x0, y, Math.min(2, bw), KID_H);
    if (b.cut) {
      const ax = b.x0 + bw - 5, ay = y + KID_H / 2;
      ctx.strokeStyle = c; ctx.lineWidth = 1.3; ctx.globalAlpha = 0.9;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(ax - 2, ay - 3); ctx.lineTo(ax + 1, ay); ctx.lineTo(ax - 2, ay + 3); ctx.stroke();
      ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'; ctx.globalAlpha = 1;
    }
    if (b.k.id === sel) {
      ctx.strokeStyle = T.ink; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.roundRect(b.x0 - 1, y - 1, bw + 2, KID_H + 2, 3); ctx.stroke();
    }
    let tw = 0;
    if (b.text) {
      ctx.font = fontB; ctx.fillStyle = T.ink; ctx.globalAlpha = open;
      ctx.fillText(b.text, b.tx, y + KID_H / 2 + 3.6);
      ctx.globalAlpha = 1;
      tw = ctx.measureText(b.text).width;
    }
    const bx1 = Math.max(b.x0 + bw, b.text ? b.tx + tw : 0) + 2;
    if (y + KID_H <= yTop + hD) {
      boxes.push({ x: b.x0 - 2, y: y - 2, w: bx1 - b.x0 + 2, h: KID_H + 4, kind: 'kid', id: b.k.id, kid: b.k, isMatch: false });
    }
  }

  // ── the moments, §5: ticks on one baseline, names above ──
  if (P.evs.length) {
    const base = yTop + P.evTop + Math.max(1, P.tiers) * EV_TIER + EV_FOOT - 2;
    const tk = evTickH(1, 1);
    // NEVER HALF A NAME, against the pocket's edges as against the plot's: the
    // plan is latched, so mid-zoom a name is re-tested on the live frame
    const nL = Math.max(G, x0 + 2) - 0.5, nR = Math.min(cw - 2, x0 + w) + 0.5;
    for (let pass = 0; pass < 3; pass++) for (const e of P.evs) {
      if (e.s.drop) continue;
      if (pass === 2) {
        // ticks last, so a tick under a stepped-up name answers for itself (hitAt
        // takes the last box that contains the pointer)
        if (base <= yTop + hD) boxes.push({ x: e.x0 - 4, y: base - tk - 3, w: 8, h: tk + 5, kind: 'kid', id: e.k.id, kid: e.k, isMatch: false });
        continue;
      }
      const c = catColor(e.k.cat, T);
      const yLab = evNameY(base, e.s.row * EV_TIER, tk);
      const lx = e.s.x + (e.x0 - e.xp);
      const named = e.s.side !== 'none' && lx >= nL && lx + e.s.w <= nR;
      if (pass === 0) {
        paintEvTick(ctx, e.x0, base, tk, c, 1);
        if (named) paintEvLink(ctx, e.s, e.x0, base, yLab, tk, c, open);
        if (e.k.id === sel) {
          ctx.globalAlpha = 1; ctx.strokeStyle = T.ink; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.roundRect(e.x0 - 4.5, base - tk - 4, 9, tk + 6, 4.5); ctx.stroke();
        }
        continue;
      }
      // the lane's own ink: a pocket's names are as legible as the lane's
      if (named) paintEvLabel(ctx, e.s.text, e.s.font, lx, yLab, T.ink, open);
      ctx.globalAlpha = 1;
      if (named && base <= yTop + hD) {
        const ny = yLab - 10;
        boxes.push({ x: lx - 2, y: ny, w: e.s.w + 4, h: yLab + 4 - ny, kind: 'kid', id: e.k.id, kid: e.k, isMatch: false });
      }
    }
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

/**
 * §6 ROUND 2 · ONE OBJECT, AND A LIGHT ONE. The owner, on the first pass's
 * solid indigo header: "this is still unmodern or not good enough visual
 * hierarchy". So the open block and its pocket are one LIGHT CONTAINER: the
 * sheet's ground, the block's colour at 7% over it, a 1px border of that colour
 * at ~35%, radius 10 — lighter than a closed bar, never heavier. The block is
 * its header row (`hHead` tall from `yHead`): no fill behind the title once it
 * is open; timeline.ts writes the title, the dot and the dates on it.
 * `k` is how open it is (0..1): the closed bar's solid fill fades out as the
 * container comes in and the corners round from 3px to 10, so opening and
 * folding both start and end on the plain bar. `ring` is the selection's (or
 * a search hit's) colour: a 1px ring round the whole object. hHead 0 = a body
 * only (a pocket whose block could not take a header row).
 */
export function paintPocketShell(ctx: CanvasRenderingContext2D, T: Tokens, col: string,
  x0: number, x1: number, yHead: number, hHead: number, hBody: number, k: number, a: number, ring: string | null) {
  const w = x1 - x0, h = hHead + Math.max(0, hBody);
  if (w < 1 || h < 0.5) return;
  const r = Math.max(0, Math.min(3 + 7 * k, w / 2, h / 2));
  const rr = hHead > 0 ? r : [0, 0, r, r];
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x0, yHead, w, h, rr);
  // SOLID UNDER THE TINT: a hatched temporary lane or a gridline never shows
  // through the object
  ctx.globalAlpha = 1; ctx.fillStyle = T.panel; ctx.fill();
  ctx.fillStyle = withA(col, 0.07 * Math.max(a, 0.5)); ctx.fill();
  const solid = a * Math.pow(1 - k, 1.6);              // the closed bar, fading out
  if (hHead > 0 && solid > 0.01) {
    ctx.save(); ctx.clip();
    ctx.globalAlpha = solid; ctx.fillStyle = col;
    ctx.fillRect(x0, yHead, w, hHead);
    ctx.restore();
  }
  ctx.beginPath(); ctx.roundRect(x0 + 0.5, yHead + 0.5, w - 1, h - 1, rr);
  ctx.lineWidth = 1;
  if (ring) { ctx.globalAlpha = 1; ctx.strokeStyle = ring; ctx.stroke(); }
  else if (k > 0.01) { ctx.globalAlpha = Math.min(1, k * 1.5) * Math.max(a, 0.5); ctx.strokeStyle = withA(col, 0.35); ctx.stroke(); }
  ctx.restore();
}

/**
 * THE GLYPH, behind POCKET_GLYPH in timeline.ts (the card's "Inside" row is
 * what ships). The system's icon button, drawn: no box, a 1.4px chevron in the
 * ink it sits on, faint at rest; ⌄ shut, ⌃ open. Returns a 20px target.
 */
export function paintGlyph(ctx: CanvasRenderingContext2D, ink: string, cx: number, cy: number,
  open: boolean, a: number) {
  ctx.save();
  ctx.globalAlpha = a; ctx.strokeStyle = ink; ctx.lineWidth = 1.4;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  if (open) { ctx.moveTo(cx - 3.5, cy + 1.75); ctx.lineTo(cx, cy - 1.75); ctx.lineTo(cx + 3.5, cy + 1.75); }
  else { ctx.moveTo(cx - 3.5, cy - 1.75); ctx.lineTo(cx, cy + 1.75); ctx.lineTo(cx + 3.5, cy - 1.75); }
  ctx.stroke();
  ctx.restore();
  return { x: cx - 10, y: cy - 10, w: 20, h: 20 };
}

/** "1526 – 1867 · dynasty" — the panel's quiet first line. */
/** A pocket's years in the one shared form. `fmt` is kept so old callers still
 *  type-check; the shared fmtRange is the only formatter now. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function pocketYears(start: number, end: number, fmt?: (y: number) => string): string {
  return end > start ? fmtRange(start, end) : fmtYear(start);
}

