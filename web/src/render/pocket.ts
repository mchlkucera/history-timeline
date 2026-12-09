/* eslint-disable @typescript-eslint/no-explicit-any */
/* =============================================================================
   pocket.ts — §6 EXPAND IN PLACE (X).

   The owner: "I like the expadn in place but improve it visually", "always keep
   only one expanded", "collapse button not needed, keep it simple", and "no
   need for stages, events and we coudl give some info about it in the left
   menu".

   So a block that HAS children carries a small chevron; the chevron opens a
   POCKET right under the block, inside its own lane, and the lanes below move
   down. The pocket is tinted with the block's colour, hangs from the block by
   a 2px coloured left edge, has rounded bottom corners and is only as wide as
   its content needs. It has no header and no Collapse button — the chevron
   folds it. Group names ("Rulers", "Events") are NOT drawn; the lane panel
   beside the pocket says what the thing is instead (layerpanel.ts).

   This file owns the DATA (children.json, else ≥2 `part-of` links) and the
   pocket's own geometry and paint. timeline.ts owns where it goes: it reserves
   the height under the block's row and calls paintPocket() in its plot clip.
   ============================================================================= */

import { REL } from './relations';
import { describe, registerSubject, type Subject } from './subject';
import { catColor, ellipsize, fontMono, fontUI, textW, withA, type Tokens } from './shared';
import {
  packEventTiers, paintEvLabel, paintEvLeader, paintEvTick, evTickH, evNameY,
  type EvPackItem, type EvPackSlot,
} from './timeline';

// ── the data ─────────────────────────────────────────────────────────────────
interface KidDef { name: string; start: number; end?: number; cat?: string; ref?: string; note?: string }
interface Entry { kind?: string; about?: string; groups?: { n?: string; items: KidDef[] }[] }
/** One child, resolved. `end === null` is a moment (drawn as a §5 tick). */
export interface Kid { id: string; name: string; start: number; end: number | null; cat: string; note: string; g: number }
export interface Kids { kind: string; about: string; kids: Kid[] }

const CUR = new Map<string, Entry>();
const MEMO = new Map<string, Kids | null>();
let _sig = '';
let _loading: Promise<void> | null = null;

/** Fetch children.json once. Tolerant: a miss leaves the part-of fallback. */
export function loadChildren(onReady: () => void): Promise<void> {
  if (_loading) return _loading;
  _loading = (async () => {
    try {
      const r = await fetch('/data/children.json');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      for (const k of Object.keys(j || {})) if (k !== '_' && j[k] && typeof j[k] === 'object') CUR.set(k, j[k]);
    } catch { /* no curated children: the part-of fallback still works */ }
    MEMO.clear();
    onReady();
  })();
  return _loading;
}

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');

/** The children of a block, or null when it has none (and so no chevron). */
export function kidsOf(id: string): Kids | null {
  const sig = CUR.size + '|' + REL.links.length;
  if (sig !== _sig) { _sig = sig; MEMO.clear(); }
  if (MEMO.has(id)) return MEMO.get(id)!;
  let out: Kids | null = null;
  const e = CUR.get(id);
  if (e && e.groups && e.groups.length) {
    const kids: Kid[] = [];
    e.groups.forEach((g, gi) => {
      for (const d of g.items || []) {
        if (!d || !d.name || !Number.isFinite(d.start)) continue;
        kids.push({
          id: d.ref || `kid:${id}:${slug(d.name)}`, name: d.name, start: d.start,
          end: Number.isFinite(d.end as number) && (d.end as number) > d.start ? d.end as number : null,
          cat: d.cat || 'power', note: d.note || '', g: gi,
        });
      }
    });
    if (kids.length) out = { kind: e.kind || '', about: e.about || '', kids };
  } else {
    // THE FALLBACK: what relations.json says is part of it — at least two.
    const kids: Kid[] = [];
    const seen = new Set<string>();
    for (const l of REL.links) {
      if (l.kind !== 'part-of' || l.b !== id || seen.has(l.a)) continue;
      const s = describe(l.a); if (!s) continue;
      seen.add(l.a);
      kids.push({
        id: s.id, name: s.name, start: s.start, end: s.end > s.start ? s.end : null,
        cat: s.cat, note: s.note || '', g: s.end > s.start ? 0 : 1,
      });
    }
    if (kids.length >= 2) {
      const p = describe(id);
      out = { kind: p ? kindWord(p) : '', about: p ? p.note : '', kids };
    }
  }
  MEMO.set(id, out);
  return out;
}

const kindWord = (s: Subject) => (s.type === 'zone' ? 'territory' : s.type === 'spread' ? 'movement' : s.type);

/** Make a curated child selectable: the card describes it like any subject. */
export function ensureKidSubject(k: Kid) {
  if (!k.id.startsWith('kid:') || describe(k.id)) return;
  registerSubject({
    id: k.id, name: k.name, start: k.start, end: k.end ?? k.start, cat: k.cat,
    type: k.end === null ? 'moment' : 'episode', note: k.note, lvl: 3,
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
const PK_PAD_R = 10;       // air after the furthest label

export interface PkBar { k: Kid; x0: number; x1: number; row: number; text: string; tx: number }
export interface PkEv { k: Kid; x0: number; xp: number; s: EvPackSlot }
export interface PocketGeom {
  id: string; h: number;          // the content's height (the target)
  x0: number; x1: number;         // the pocket's horizontal extent, live
  bars: PkBar[]; nRows: number;
  evs: PkEv[]; tiers: number; evTop: number;
  font: string; fontS: string;
}

/**
 * Lay a pocket out. `x` is the LIVE year → px map; `xl` the LATCHED one, which
 * the event tiers are packed against (so its height is frozen between rungs,
 * exactly like a lane's event stratum). `px0`/`px1` is the parent block.
 */
export function layoutPocket(ctx: CanvasRenderingContext2D, id: string, K: Kids,
  x: (y: number) => number, xl: (y: number) => number, px0: number, px1: number,
  G: number, right: number): PocketGeom {
  const font = fontUI(10.5), fontS = fontUI(9.5), fontB = fontUI(10.5, 500);
  // spans: first-fit rows, group by group, in the curated order
  const bars: PkBar[] = [];
  let nRows = 0;
  const groups = new Map<number, Kid[]>();
  for (const k of K.kids) if (k.end !== null) { const a = groups.get(k.g) || []; a.push(k); groups.set(k.g, a); }
  for (const g of [...groups.keys()].sort((a, b) => a - b)) {
    const ends: number[] = [];
    for (const k of groups.get(g)!) {
      let r = ends.findIndex(e => k.start >= e);
      if (r < 0) { r = ends.length; ends.push(0); }
      ends[r] = k.end!;
      bars.push({ k, x0: x(k.start), x1: x(k.end!), row: nRows + r, text: '', tx: 0 });
    }
    nRows += ends.length;
  }
  // "a child label runs past a short bar into free space up to the next block"
  let maxR = px1;
  ctx.font = fontB;
  for (const b of bars) {
    const next = bars.filter(o => o.row === b.row && o.x0 >= b.x1 - 0.5 && o !== b)
      .reduce((m, o) => Math.min(m, o.x0), Infinity);
    const tx = Math.max(b.x0, G) + 6;
    const room = Math.min(next, right + 400) - 6 - tx;
    b.tx = tx;
    b.text = b.x1 < G + 4 || room < 14 ? '' : ellipsize(ctx, b.k.name, room, fontB);
    const tw = b.text ? textW(ctx, b.text, fontB) : 0;
    maxR = Math.max(maxR, b.x1, b.text ? tx + tw : 0);
  }
  // moments: §5 ticks on one baseline, names in tiers — the lane's own packer
  const pts = K.kids.filter(k => k.end === null);
  const items: EvPackItem[] = pts.map(k => ({ xp: xl(k.start), lvl: 2, name: k.name }));
  const pk = packEventTiers(ctx, items, G, right, font, fontS, 4);
  const evs: PkEv[] = pts.map((k, i) => ({ k, x0: x(k.start), xp: items[i].xp, s: pk.slots[i] }));
  for (const e of evs) maxR = Math.max(maxR, e.x0 + 4, e.s.side !== 'none' ? e.s.x + (e.x0 - e.xp) + e.s.w : 0);
  const evTop = PK_TOP + nRows * KID_ROW + (nRows && pts.length ? 4 : 0);
  const evH = pts.length ? Math.max(1, pk.tiers) * EV_TIER + EV_FOOT : 0;
  const h = Math.max(PK_MIN, evTop + evH + PK_BOT);
  let x0 = px0;
  for (const k of K.kids) x0 = Math.min(x0, x(k.start));     // the edge stays under the block
  return {
    id, h, x0, x1: maxR + PK_PAD_R, bars, nRows, evs, tiers: pk.tiers, evTop,
    font, fontS,
  };
}

// ── the paint ────────────────────────────────────────────────────────────────
/**
 * Paint one pocket hanging from a block whose bar bottom is at `yTop`, `hD`
 * tall (the drawn, eased height — content below it is clipped, which is the
 * opening). Pushes hit boxes for its children. Returns nothing; leaves
 * globalAlpha at 1.
 */
export function paintPocket(ctx: CanvasRenderingContext2D, T: Tokens, P: PocketGeom, parentCat: string,
  yTop: number, hD: number, G: number, cw: number, sel: string | null, boxes: any[]) {
  if (hD < 1) return;
  const col = catColor(parentCat, T);
  const x0 = P.x0, x1 = Math.min(cw + 8, P.x1);
  const w = Math.max(40, x1 - x0);
  const r = 6;
  const open = Math.min(1, hD / Math.max(1, P.h));
  ctx.save();
  ctx.beginPath(); ctx.rect(G, yTop, cw - G, hD); ctx.clip();
  // the ground: ~9% of the colour over the sheet, a hairline of it round the
  // sides and bottom, the 2px edge down the left; no top edge — it hangs
  const shape = () => {
    ctx.beginPath();
    ctx.moveTo(x0, yTop); ctx.lineTo(x0 + w, yTop);
    ctx.lineTo(x0 + w, yTop + hD - r); ctx.arcTo(x0 + w, yTop + hD, x0 + w - r, yTop + hD, r);
    ctx.lineTo(x0 + r, yTop + hD); ctx.arcTo(x0, yTop + hD, x0, yTop + hD - r, r);
    ctx.closePath();
  };
  shape();
  ctx.globalAlpha = 1; ctx.fillStyle = withA(col, 0.09); ctx.fill();
  ctx.strokeStyle = withA(col, 0.28); ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = col; ctx.globalAlpha = 0.9;
  ctx.beginPath(); ctx.roundRect(x0, yTop, 2, hD, [0, 0, 0, 2]); ctx.fill();
  ctx.globalAlpha = 1;

  // ── the spans ──
  const fontB = fontUI(10.5, 500);
  for (const b of P.bars) {
    const y = yTop + PK_TOP + b.row * KID_ROW + (KID_ROW - KID_H) / 2;
    const c = catColor(b.k.cat, T);
    const bw = Math.max(3, b.x1 - b.x0 - 1);
    ctx.globalAlpha = 1; ctx.fillStyle = withA(c, 0.26);
    ctx.beginPath(); ctx.roundRect(b.x0, y, bw, KID_H, 2); ctx.fill();
    ctx.fillStyle = c; ctx.fillRect(b.x0, y, Math.min(2, bw), KID_H);
    if (b.k.id === sel) {
      ctx.strokeStyle = T.ink; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.roundRect(b.x0 - 1, y - 1, bw + 2, KID_H + 2, 3); ctx.stroke();
    }
    if (b.text) {
      ctx.font = fontB; ctx.fillStyle = T.ink; ctx.globalAlpha = open;
      ctx.fillText(b.text, b.tx, y + KID_H / 2 + 3.6);
      ctx.globalAlpha = 1;
    }
    const tw = b.text ? ctx.measureText(b.text).width : 0;
    const bx1 = Math.max(b.x0 + bw, b.text ? b.tx + tw : 0) + 2;
    if (y + KID_H <= yTop + hD) {
      boxes.push({ x: b.x0 - 2, y: y - 2, w: bx1 - b.x0 + 2, h: KID_H + 4, kind: 'kid', id: b.k.id, kid: b.k, isMatch: false });
    }
  }

  // ── the moments, §5: ticks on one baseline, names above ──
  if (P.evs.length) {
    const base = yTop + P.evTop + Math.max(1, P.tiers) * EV_TIER + EV_FOOT - 2;
    const tk = evTickH(1, 1);
    for (let pass = 0; pass < 2; pass++) for (const e of P.evs) {
      if (e.s.drop) continue;
      const c = catColor(e.k.cat, T);
      const yLab = evNameY(base, e.s.row * EV_TIER, tk);
      const lx = e.s.x + (e.x0 - e.xp);
      const named = e.s.side !== 'none' && lx >= G && lx + e.s.w <= cw - 2;
      if (pass === 0) {
        paintEvTick(ctx, e.x0, base, tk, c, 1);
        if (named && e.s.row > 0) paintEvLeader(ctx, e.x0, e.s.side === 'above' ? yLab + 4 : yLab - 4, base - tk - 1.5, c, 0.6 * open);
        if (e.k.id === sel) {
          ctx.globalAlpha = 1; ctx.strokeStyle = T.ink; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.roundRect(e.x0 - 4.5, base - tk - 4, 9, tk + 6, 4.5); ctx.stroke();
        }
        continue;
      }
      if (named) paintEvLabel(ctx, e.s.text, e.s.font, lx, yLab, T.ink2, open);
      ctx.globalAlpha = 1;
      if (base <= yTop + hD) {
        const ny = yLab - 10;
        const bx0 = Math.min(e.x0 - 6, named ? lx - 2 : e.x0 - 6);
        const bx1 = Math.max(e.x0 + 6, named ? lx + e.s.w + 2 : e.x0 + 6);
        if (named && e.s.row === 0) {
          boxes.push({ x: bx0, y: ny, w: bx1 - bx0, h: base + 2 - ny, kind: 'kid', id: e.k.id, kid: e.k, isMatch: false });
        } else {
          if (named) boxes.push({ x: lx - 2, y: ny, w: e.s.w + 4, h: EV_TIER, kind: 'kid', id: e.k.id, kid: e.k, isMatch: false });
          boxes.push({ x: e.x0 - 6, y: base - tk - 4, w: 12, h: tk + 6, kind: 'kid', id: e.k.id, kid: e.k, isMatch: false });
        }
      }
    }
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

/**
 * The chevron on a block that has children: a 13×12 key at the bar's right
 * end (or just past it when the bar is too short), ▸ shut, ▾ open. Returns
 * its hit box.
 */
export function paintChevron(ctx: CanvasRenderingContext2D, T: Tokens, cx: number, cy: number,
  open: boolean, a: number) {
  const w = 13, h = 12;
  ctx.globalAlpha = a;
  ctx.fillStyle = T.panel; ctx.strokeStyle = withA(T.ink, 0.35); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(Math.round(cx - w / 2) + 0.5, Math.round(cy - h / 2) + 0.5, w - 1, h - 1, 2.5);
  ctx.fill(); ctx.stroke();
  ctx.strokeStyle = T.ink2; ctx.lineWidth = 1.3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  if (open) { ctx.moveTo(cx - 2.5, cy - 1.2); ctx.lineTo(cx, cy + 1.5); ctx.lineTo(cx + 2.5, cy - 1.2); }
  else { ctx.moveTo(cx - 1.2, cy - 2.5); ctx.lineTo(cx + 1.5, cy); ctx.lineTo(cx - 1.2, cy + 2.5); }
  ctx.stroke();
  ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  ctx.globalAlpha = 1;
  return { x: cx - w / 2 - 2, y: cy - h / 2 - 3, w: w + 4, h: h + 6 };
}

/** "1526 – 1867 · dynasty" — the panel's quiet mono line. */
export function pocketYears(start: number, end: number, fmt: (y: number) => string): string {
  return end >= 2026 ? `${fmt(start)} – today` : end > start ? `${fmt(start)} – ${fmt(end)}` : fmt(start);
}

export { fontMono };
