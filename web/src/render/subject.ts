/* eslint-disable @typescript-eslint/no-explicit-any */
/* =============================================================================
   subject.ts — WHAT IS THE SELECTED THING?

   SelStore holds a string. Six streams can mint one ('event:' 'entity:'
   'polity:' 'spread:' 'belief:' 'lane:KEY:id'), and every consumer of a
   selection — the card, the map highlight, the cube trace, the actions — needs
   the same five answers about it: what is it called, when was it, what domain,
   what kind of thing, and when did it MATTER MOST. relations.ts's relDir
   already answers the first three for the Related panel; this answers all of
   them, plus the two the actions need: the peak year and the territory.

   THE TERRITORY IS TIME-GATED, and that is the whole point. public/data/
   polities.json carries, per polity, a map from SNAPSHOT YEAR to the sovereign
   strings the border data uses in that snapshot — so "Egypt" means Ancient
   Egypt in 3000 BCE and nothing at all in 1994. The cube already joins through
   it (cube3d/engine.ts presenceOfIds); this is the same join, for the map,
   without dragging three.js into the first-paint bundle.
   ============================================================================= */

import { BELIEFS, EVENTS, atlasLoaded, geoExact, PLACES, POLITIES, evId, CATBY, LANES, fmtRange, fmtYear, pip, sharpnessOf, clamp } from './shared';
// The event corpus's note table, keyed by title. Not routed through shared.ts:
// nothing else needs it, and shared.ts re-exports EVENTS because every renderer
// draws them — this is read in exactly one place, by describe().
import { NOTES } from '@/data/events';
import { REGION_NAME } from './layers';
import { REL, SPREADCAT, lvlOfWeight, peakOf, relDir, relIndex } from './relations';

// ---------- the polity alias table ----------
// { id -> { match: { "<snapshotYear>": ["Sovereign", …] }, name, start, end } }
export interface PolityAlias {
  id: string; name: string; start: number; end: number; match: Record<string, string[]>;
  /** build-polities PRECEDENCE: inside [y0, y1] this polity beats every other claimant */
  wins?: [number, number];
  /** a record DERIVED from the map's own names (map-polities.json) — any curated claim beats it */
  derived?: boolean;
}
const ALIAS = new Map<string, PolityAlias>();
export function setPolityAliases(json: any) {
  ALIAS.clear();
  for (const p of ((json && json.polities) || [])) {
    ALIAS.set(p.id, {
      id: p.id, name: p.name, start: p.start, end: p.end, match: p.match || {},
      wins: Array.isArray(p.wins) && p.wins.length === 2 ? [p.wins[0], p.wins[1]] : undefined,
    });
  }
  // the map's own names follow, off the boot path (they join the same table)
  void loadDerivedPolities();
}
export const aliasCount = () => ALIAS.size;

// ---------- the map's own names ----------
/**
 * EVERY NAMED TERRITORY THE MAP DRAWS HAS A RECORD. The owner: "when I click
 * from map - all should be available on timeline - they exist on map already
 * anyways!" build-polities.mjs derives one record per run of consecutive
 * snapshots for every map name no curated polity claims, from the atlas alone:
 * its name as drawn, the snapshots it appears in, a region from its centroid,
 * and whether the name reads as a state or a peoples/culture zone. Nothing else
 * is known about them, so nothing else is said: the card prints "On our maps
 * 1 BCE – 1000" where a curated record prints founding and end dates.
 *
 * Fetched AFTER boot (it is ~1,700 rows nobody needs for first paint) and
 * joined into the same alias table the map resolves clicks through, ranked
 * below every curated claim, and into relDir so the search finds them.
 */
export interface DerivedPolity {
  id: string; name: string; region: string; kind: 'state' | 'peoples';
  start: number; end: number; seen: number[];
  /** who held it on those maps — a colony's or province's ruler (build-polities PART_OF / the atlas's sovereign) */
  partOf?: string; partName?: string; partRel?: string;
}
const DERIVED = new Map<string, DerivedPolity>();
let derivedLoad: Promise<void> | null = null;
export const derivedPolity = (pid: string): DerivedPolity | null => DERIVED.get(pid) || null;
export function setDerivedPolities(json: any) {
  for (const r of ((json && json.rows) || [])) {
    if (!Array.isArray(r) || r.length < 7) continue;
    const [id, name, region, kind, start, end, seen, x0] = r;
    const x = x0 && typeof x0 === 'object' && !Array.isArray(x0) ? x0 : { m: x0 };
    const strs = x.m;
    const d: DerivedPolity = {
      id, name, region, kind: kind === 'peoples' ? 'peoples' : 'state', start, end, seen,
      partOf: x.p || undefined, partName: x.pn || undefined, partRel: x.r || undefined,
    };
    DERIVED.set(id, d);
    const match: Record<string, string[]> = {};
    for (const y of seen) match[String(y)] = Array.isArray(strs) && strs.length ? strs : [name];
    ALIAS.set(id, { id, name, start, end, match, derived: true });
    relDir.set('polity:' + id, { name, kind: 'polity', start, end, note: '' });
  }
}
export function loadDerivedPolities(): Promise<void> {
  if (!derivedLoad) {
    derivedLoad = (typeof fetch === 'function' ? fetch('/data/map-polities.json') : Promise.reject(new Error('no fetch')))
      .then(r => (r.ok ? r.json() : { rows: [] }))
      .then(setDerivedPolities)
      .catch(() => { /* the map's names are a bonus; a miss leaves the curated table whole */ });
  }
  return derivedLoad;
}

/**
 * The sovereign strings this polity's territory is drawn under in ONE snapshot.
 * Empty means: it is honestly not on that map. Never widened to "any snapshot" —
 * that is exactly the time gate the table exists to keep.
 */
export function territoryAt(polityId: string | null, snapshotYear: number): Set<string> {
  const out = new Set<string>();
  if (!polityId) return out;
  const a = ALIAS.get(polityId);
  if (!a) return out;
  for (const s of (a.match[String(snapshotYear)] || [])) out.add(s);
  return out;
}

/**
 * THE REVERSE JOIN: the border feature the map just drew → the curated polity
 * it belongs to IN THAT SNAPSHOT. Same time-gated table as territoryAt, read
 * the other way, because a click on the map arrives as a sovereign STRING and
 * the card, the cube and the relation index all speak polity ids.
 *
 * Sixteen (year, sovereign) pairs in the table are claimed by more than one
 * polity — 1815 "France" is both the Kingdom and the First Empire, 1279
 * "Mongol Empire" is both the Mongol Empire and the Yuan Dynasty. They are
 * RANKED, never guessed: a sovereign string that IS the polity's name wins
 * outright, then a span that actually contains the snapshot year, then the
 * shorter span — the more specific claim. (1815 France → French Empire; 1279
 * Mongol Empire → Mongol Empire, not Yuan; 1938 Germany → Nazi Germany.)
 *
 * ONE RULE OUTRANKS THE NAME, and it is a date range, written down. When a
 * state and one phase of it share the map's label — "Sweden" is Sweden
 * (970–now) and the Swedish Empire (1611–1721) — the phase carries `wins`
 * (build-polities PRECEDENCE) and takes the string only inside those years.
 * 1715 Sweden → Swedish Empire; 1600 and 1783 Sweden → Sweden.
 *
 * A DERIVED record (the map's own name, see DERIVED) ranks below every curated
 * claim. build-polities only derives strings no curated row claims, so the two
 * should never meet — the penalty makes sure a later alias wins if they do.
 */
export function polityForFeature(sov: string, name: string, snapshotYear: number): string | null {
  // A NAME DRAWN UNDER ANOTHER SOVEREIGN IS ITS OWN THING. "Angola" under
  // Portugal in 1715, "Khanate of the Golden Horde" under the Mongol Empire in
  // 1279: the record for the NAME wins, curated or derived from the map, and
  // the ruler becomes its card's "Part of" line. Only a name nothing claims
  // falls back to its sovereign. (Visual review, 10. 12. 2026: "never the
  // ruler's dates or description under the colony's name".)
  const sub = !!(name && sov && name !== sov && name.trim() !== '?');
  return (sub ? bestClaim([name], snapshotYear) : null) ?? bestClaim([sov, name], snapshotYear);
}
function bestClaim(strs: string[], snapshotYear: number): string | null {
  const key = String(snapshotYear);
  let best: PolityAlias | null = null, bestScore = -Infinity, bestSpan = Infinity;
  for (const a of ALIAS.values()) {
    const list = a.match[key];
    if (!list || !list.length) continue;
    let hit = '';
    for (const s of list) if (s && strs.includes(s)) { hit = s; break; }
    if (!hit) continue;
    const score = (a.derived ? -16 : 0)
      + (a.wins && snapshotYear >= a.wins[0] && snapshotYear <= a.wins[1] ? 8 : 0)
      + (hit.toLowerCase() === a.name.toLowerCase() ? 4 : 0)
      + (snapshotYear >= a.start && snapshotYear <= a.end ? 2 : 0);
    const span = Math.max(1, a.end - a.start);
    if (score > bestScore || (score === bestScore && span < bestSpan)) {
      best = a; bestScore = score; bestSpan = span;
    }
  }
  return best ? best.id : null;
}

// ---------- naming a bare border feature ----------
/**
 * WHAT THE ATLAS ACTUALLY KNOWS ABOUT THIS PATCH OF GROUND.
 *
 * Most of the deep-time world is nameless. Counted over the shipped snapshots:
 * 51 of 75 features at 3000 BCE, 71 of 150 at 1 CE, 80 of 157 at 400, 91 of
 * 617 at 1600, 87 of 551 at 1715. The border data spells that as '?' (and once
 * as a run of spaces), and both the name slot and the sovereign slot carry it
 * — of the 566 nameless features in the corpus exactly 6 have a sovereign of
 * their own, so "no name" almost always means "nothing at all".
 *
 * Clicking one used to mint a subject called "5.4, 20.0", because the fallback
 * chain ended at the cursor's own coordinates. A coordinate is not a name; it
 * is where you were standing when you asked. So the chain now ends at the
 * honest sentence instead, and the coordinates go where a measurement goes —
 * the card's mono presence line, under the dates.
 *
 * Three answers, because three things want different words for it:
 *   · title — the subject's name, on the card and in the map's Reading capsule
 *   · where — the PLACE label, which the core sample prints as
 *             "Drilling at <where> (5.40°, 20.00°)", so it has to read as a
 *             place and never as a sentence
 *   · sovs  — the strings the map may join a highlight on; EMPTY for nameless
 *             ground, because '?' matches two thirds of the 3000 BCE map and
 *             dimming the world to highlight two thirds of it is not a
 *             highlight (map.ts falls back to object identity there)
 */
export interface FeatureNaming { title: string; where: string; sovs: string[]; named: boolean }
/** '' when the atlas is telling us it does not know. */
const known = (s: unknown): string => {
  const t = typeof s === 'string' ? s.trim() : '';
  return t && t !== '?' ? t : '';
};
/**
 * THE ATLAS'S NAME, AS A READER SHOULD SEE IT — keep in step with
 * build-polities readable(). Its typos ("Anglo-Egyption Sudan", "Neterlands"),
 * its index-style entries ("Tanzania, United Republic of"), and one
 * anachronism: the atlas calls the Habsburg lands "Austrian Empire" from 1715,
 * a name they took only in 1804.
 */
const TYPOS: [RegExp, string][] = [[/\bEgyption\b/g, 'Egyptian'], [/\bNeterlands\b/g, 'Netherlands'], [/\bKingfom\b/g, 'Kingdom'],
  // audit D17, the twin of build-polities readable(): one spelling, a capital
  [/\bVice-Royalty\b/g, 'Viceroyalty'], [/^central Asian khanates$/, 'Central Asian khanates']];
export function atlasName(s0: string, snapshotYear?: number): string {
  let s = s0.trim();
  for (const [re, to] of TYPOS) s = s.replace(re, to);
  const m = /^(.+?),\s*(.+\bof|The)$/.exec(s);   // "Gambia, The" too
  if (m) s = `${m[2]} ${m[1]}`;
  if (s === 'Austrian Empire' && snapshotYear != null && snapshotYear < 1804) s = 'Habsburg Monarchy';
  return s;
}
export function featureLabel(f: any, snapshotYear: number): FeatureNaming {
  const n0 = known(f && f.name), s0 = known(f && f.sov);
  const name = n0 && atlasName(n0, snapshotYear), sov = s0 && atlasName(s0, snapshotYear);
  // (the join strings stay the atlas's own — `sovs` is compared, not read)
  if (name) return { title: name, where: name, sovs: [...new Set([s0, n0].filter(Boolean))], named: true };
  // No name, but somebody's ground: lead with whose. It is the more useful of
  // the two facts anyway, and it is joinable, so the highlight still works.
  if (sov) return { title: sov, where: sov, sovs: [s0], named: true };
  return { title: `Unclaimed or unnamed in the ${fmtYear(snapshotYear)} atlas`, where: 'this point', sovs: [], named: false };
}

// ---------- the subject ----------
/** A point on the globe, in the order Core.drill() takes it. */
export interface Place { lon: number; lat: number; label: string }

export interface Subject {
  id: string;
  name: string;
  start: number;
  end: number;                 // === start for a moment
  cat: string;                 // a CATS id
  type: string;                // polity | spread | era | life | movement | moment | episode | zone | belief
  note: string;
  lvl: number;                 // 1..5, the importance ladder
  peakYear: number;            // weight-curve peak, else the midpoint
  hasCurve: boolean;           // was the peak read off a curve, or guessed?
  polity: string | null;       // the id to join the map / cube through
  band: string | null;         // lane KEY it lives in, when it lives in one
  // ── only ever set on an AD-HOC subject minted from a map click ──
  place?: Place | null;        // the exact point that was clicked
  sovs?: string[];             // the sovereign strings the map draws it under
  minimal?: boolean;           // a border feature with no curated record
  /** a colony's / province's ruler on the maps that draw it: the card's quiet
   *  "Part of the Portuguese Empire" line; id null when the ruler is only a name */
  partOf?: { id: string | null; name: string; rel: string };
  /** set on a record derived from the map's names: "On our maps 1 BCE – 1000",
   *  printed INSTEAD of dates the atlas cannot vouch for */
  onMaps?: string;
  // NAMELESS GROUND has no joinable string, so the map holds the one polygon
  // that was clicked by object identity instead — GEO's feature arrays are
  // built once at boot and never replaced. Gated by the snapshot it came from,
  // so panning the years releases the highlight rather than dimming the world
  // for a feature that is not on it. (See map.ts soloFeature.)
  feat?: any;
  fyear?: number;
}

/**
 * A BORDER FEATURE WITH NO CURATED RECORD, so the map click still has a
 * subject to select. Held in a tiny ring rather than a cache: it is a click
 * log, and the ids embed the snapshot they were minted in.
 */
const ADHOC = new Map<string, Subject>();
export function registerSubject(s: Subject) {
  if (ADHOC.size > 24) ADHOC.clear();
  ADHOC.set(s.id, s);
}

/** argmax of a [[year, weight], …] curve; null when there is no curve. */
function curvePeak(w: any): number | null {
  if (!Array.isArray(w) || !w.length) return null;
  if (typeof w[0] === 'number') return null;          // polities.json's scalar weight
  let y = w[0][0], best = -Infinity;
  for (const p of w) if (p && p[1] > best) { best = p[1]; y = p[0]; }
  return y;
}

const evById = new Map<string, any[]>();
let evSig = -1;
function eventFor(id: string): any[] | null {
  if (evSig !== EVENTS.length) {                      // EVENTS only ever grows (initData, setLanes)
    evSig = EVENTS.length; evById.clear();
    for (const e of EVENTS) { const k = evId(e); if (!evById.has(k)) evById.set(k, e); }
  }
  return evById.get(id) || null;
}

const laneLabel = (k: string) =>
  REGION_NAME[k]
  || LANES.find(l => l.key === k)?.label || k;

/* ---------------------------------------------------------------------------
   A FORK YEAR IS NOT AN END.

   The belief corpus models a religion as a LINEAGE TREE, and a stream's row
   ends where the tradition DIVIDES: Islam's stream runs 610–632 because at 632
   it becomes Sunni and Shia, Christianity's runs 30–451 because Chalcedon
   splits it three ways, Buddhism's runs −500–100. That is the right shape for
   the braid, which draws the division as a fork and carries the daughters on.

   It is a lie everywhere else. The card and the search row print `start – end`
   as the subject's dates, so the top hit for "islam" read **Islam 610 – 632**
   and the Buddhism card read **500 BCE – 100** — the product telling a reader
   that the two largest religions on Earth are over. `end` there is the end of
   the UNDIVIDED PHASE; the stream's own note says so ("undivided only while
   Muhammad lived"), but nothing carried that into what the card claimed.

   WHY THE RULE IS CURATED AND NOT STRUCTURAL. "Follow every child" is wrong:
   Ancient Near Eastern polytheism is a parent of Judaism and did genuinely end
   at 550, and Norse/Celtic/Slavic paganism hands its ground to Catholicism at
   1054 without surviving it. "Follow children that begin exactly where the
   parent stops" is also wrong — Vedic religion "dissolved into the questioning
   age of the Upanishads" at −500, Enlightenment rationalism "ended as a
   movement by becoming a revolution" in 1789, and both would be dragged to
   2026 by their heirs. Whether an end is a death or a division is a historical
   judgement, so it is stored as one: `"divides": true` in data/beliefs.json,
   on the seven streams whose row stops at a schism (Christianity, Chalcedonian
   Christianity, Catholicism, Islam, Buddhism, Socialism, Marxism).

   Only what the card and the search row CLAIM changes. The tree is untouched,
   `start` is untouched, and a stream without the flag keeps its honest end.
--------------------------------------------------------------------------- */
// Indexed by id so a fork can be followed without rescanning both systems.
// The signature is the BELIEFS OBJECT ITSELF, not a count: shared.ts exports it
// as a live `let` and initData() replaces it wholesale, so identity is exact and
// free, and a hot reload that hands over a same-sized corpus still invalidates.
let _streams: Map<string, any> | null = null;
let _streamsOf: unknown = null;
function streamIndex(): Map<string, any> {
  if (!_streams || _streamsOf !== BELIEFS) {
    _streamsOf = BELIEFS; _streams = new Map();
    for (const sys of (BELIEFS.systems || [])) for (const st of (sys.streams || [])) _streams.set(st.id, st);
  }
  return _streams;
}

/**
 * The last year this tradition is held to exist: its own `end` unless that end
 * is a division, in which case the latest end of what it divided INTO. Depth
 * first, with a seen-set, so a cycle in the corpus cannot hang the card.
 */
export function beliefLifeEnd(streamId: string, seen?: Set<string>): number {
  const st = streamIndex().get(streamId);
  if (!st) return 0;
  if (!st.divides) return st.end;
  const been = seen || new Set<string>();
  if (been.has(streamId)) return st.end;
  been.add(streamId);
  let end = st.end;
  for (const kid of (st.to || [])) {
    const e = beliefLifeEnd(kid, been);
    if (e > end) end = e;
  }
  return end;
}

export function describe(id: string | null): Subject | null {
  if (!id) return null;

  const ad = ADHOC.get(id);
  if (ad) return ad;

  if (id.startsWith('polity:')) {
    const pid = id.slice(7);
    const d = DERIVED.get(pid);
    if (d) {
      const a = d.seen[0], b = d.seen[d.seen.length - 1];
      return {
        id, name: d.name, start: d.start, end: d.end, cat: 'power',
        type: d.kind === 'peoples' ? 'zone' : 'polity', note: '', lvl: 5,
        peakYear: a, hasCurve: false, polity: pid, band: d.region,
        onMaps: a === b ? `On our maps in ${fmtYear(a)}` : `On our maps ${fmtRange(a, b, { ongoing: false })}`,
        partOf: d.partOf || d.partName ? {
          id: d.partOf ? 'polity:' + d.partOf : null,
          name: (d.partOf && (DERIVED.get(d.partOf)?.name || ALIAS.get(d.partOf)?.name)) || d.partName || '',
          rel: d.partRel || 'Part of',
        } : undefined,
      };
    }
    const p = POLITIES.find((x: any) => x.id === pid);
    if (p) {
      const pk = curvePeak(p.weight);
      return {
        id, name: p.name, start: p.start, end: p.end, cat: 'power', type: 'polity',
        note: p.note || '', lvl: lvlOfWeight(peakOf(p.weight)),
        peakYear: pk ?? Math.round((p.start + p.end) / 2), hasCurve: pk !== null,
        polity: pid, band: p.region === 'AF' ? 'ME' : p.region,
      };
    }
    const a = ALIAS.get(pid);
    if (a) return { id, name: a.name, start: a.start, end: a.end, cat: 'power', type: 'polity', note: '', lvl: 3, peakYear: Math.round((a.start + a.end) / 2), hasCurve: false, polity: pid, band: null };
  }

  if (id.startsWith('spread:')) {
    const s = REL.spreads.find(x => x.id === id.slice(7));
    if (s) {
      const pk = curvePeak(s.weight);
      return {
        id, name: s.name, start: s.start, end: s.end,
        cat: SPREADCAT[s.kind] || 'society', type: 'spread', note: s.note || '',
        lvl: lvlOfWeight(peakOf(s.weight)),
        peakYear: pk ?? Math.round((s.start + s.end) / 2), hasCurve: pk !== null,
        polity: null, band: null,
      };
    }
  }

  if (id.startsWith('belief:')) {
    for (const sys of (BELIEFS.systems || [])) for (const st of (sys.streams || [])) {
      if ('belief:' + st.id !== id) continue;
      const end = beliefLifeEnd(st.id);
      return {
        id, name: st.name, start: st.start, end, cat: 'belief', type: 'belief',
        note: st.note || '', lvl: 3, peakYear: curvePeak(st.weight) ?? Math.round((st.start + end) / 2),
        hasCurve: curvePeak(st.weight) !== null, polity: null, band: null,
      };
    }
  }

  const ev = eventFor(id);
  if (ev) {
    const isMoment = !ev[1];
    const start = ev[0], end = isMoment ? ev[0] : ev[1];
    // WHERE AN EVENT'S NOTE COMES FROM. A curated lane member carries one on the
    // registry, authored beside the row it belongs to, and that always wins. A
    // plain EVENTS row and a LIVES row have no note slot in their tuple at all —
    // which is why the card drew a blank gap under Mozart and under "Germany
    // unified" — so they are joined to NOTES by title, the same way this corpus
    // already joins its categories and its places. No entry means no note, and
    // the card omits the paragraph rather than reserving space for it.
    let note = '';
    if (id.startsWith('lane:')) {
      const [, k, mid] = id.split(':');
      note = LANES.find(l => l.key === k)?.members?.find(m => m.id === mid)?.note || '';
    }
    if (!note) note = NOTES[ev[2]] || '';
    return {
      id, name: ev[2], start, end, cat: ev[6] || 'power', type: ev[7] || (isMoment ? 'moment' : 'episode'),
      note, lvl: ev[4] || 3, peakYear: Math.round((start + end) / 2), hasCurve: false,
      polity: null, band: ev[3] || null,
    };
  }

  // last resort: the directory relations.ts built, so a link target is never nameless
  const d = relDir.get(id);
  if (d) {
    return {
      id, name: d.name, start: d.start, end: d.end, cat: 'power', type: d.kind, note: d.note || '',
      lvl: 3, peakYear: Math.round((d.start + d.end) / 2), hasCurve: false, polity: null, band: null,
    };
  }
  return null;
}

/** The band a subject sits in, spelled the way the canvas spells it. */
export const bandLabel = (s: Subject) => (s.band ? laneLabel(s.band) : null);
/** The domain a subject sits in, spelled the way the legend spells it. */
export const catLabel = (s: Subject) => (CATBY[s.cat] ? CATBY[s.cat].name : s.cat);
/** Type name for the chip line; lane members say "movement", not "spread". */
export const typeLabel = (s: Subject) => (s.type === 'zone' ? 'territory' : s.type);

/**
 * THE CORE-LOOP FRAME. The founder's "I want to see Cubism in perspective":
 * the item's own extent, then enough era around it that the neighbouring lanes
 * answer "what else was going on". A moment has no extent, so it gets the ~80
 * years a person means by "its era".
 *
 * THE ITEM FILLS ~70% OF THE WIDTH, and the frame never runs past today. At
 * 3× its extent a state running to today (Norway, before 1905 was its own record) was a third of the window framed 940 BCE to
 * 2545 — five centuries of future and a mark too short to read as the thing
 * you asked for. A frame that would cross the present slides back so its
 * right edge IS the present, keeping its width.
 */
export function perspectiveSpan(s: Subject): [number, number] {
  const ext = Math.max(0, s.end - s.start);
  const span = Math.max(80, ext / 0.7);
  const mid = (s.start + s.end) / 2;
  let a = mid - span / 2, b = mid + span / 2;
  const now = new Date().getFullYear();
  if (b > now) { a -= b - now; b = now; }
  return [Math.round(a), Math.round(b)];
}

/** Does this thing exist at all at the global moment? */
export const aliveAt = (s: Subject, year: number) => year >= s.start && year <= s.end;

/* ---------------------------------------------------------------------------
   WHERE IS IT? — the place the core sample drills.

   "Drill down" on the card means "fix THIS thing's place and show me every
   moment under it", so the point has to be the subject's own, and there are
   three honest sources for one, in this order of specificity:

     · a polity            → the centroid of its largest territory, in the
                             snapshot nearest the middle of its life, taken
                             from the same alias table the highlight uses;
     · an event or a life  → PLACEMAP, the hand-curated lat/lon the horizon
                             view already flies its news along;
     · a spread            → the footprint sample nearest its peak year.

   Anything with none of the three has no place, and the action is not offered
   rather than being offered at 0°, 0°. Memoised per id: the polity centroid
   costs up to 121 point-in-polygon tests, and only the first ask pays.
--------------------------------------------------------------------------- */
const placeMemo = new Map<string, Place | null>();
// The atlas lands a year at a time; a centroid taken before its year arrived is retaken.
let placeMemoAt = -1;

export function placeOf(s: Subject | null): Place | null {
  if (!s) return null;
  if (s.place) return s.place;                       // a map click carries its own
  if (placeMemoAt !== atlasLoaded()) { placeMemo.clear(); placeMemoAt = atlasLoaded(); }
  const seen = placeMemo.get(s.id);
  if (seen !== undefined) return seen;
  const p = computePlace(s);
  placeMemo.set(s.id, p);
  return p;
}

function computePlace(s: Subject): Place | null {
  if (s.polity) {
    const c = polityCentroid(s.polity);
    if (c) return c;
  }
  const pl = PLACES[s.name];                          // [lat, lon, place, scope]
  if (Array.isArray(pl) && Number.isFinite(pl[0]) && Number.isFinite(pl[1])) {
    return { lon: pl[1], lat: pl[0], label: pl[2] || s.name };
  }
  if (s.id.startsWith('spread:')) {
    const sp: any = REL.spreads.find(x => x.id === s.id.slice(7));
    const fp: any[] = sp && Array.isArray(sp.footprint) ? sp.footprint : [];
    if (fp.length) {
      let best = fp[0];
      for (const f of fp) if (Math.abs(f.year - s.peakYear) < Math.abs(best.year - s.peakYear)) best = f;
      if (Number.isFinite(best.lon) && Number.isFinite(best.lat)) {
        return { lon: best.lon, lat: best.lat, label: s.name };
      }
    }
  }
  return null;
}

/** The middle of the polity's biggest patch of ground, in the snapshot nearest
 *  the middle of its life — and a point that is actually INSIDE it. */
function polityCentroid(pid: string): Place | null {
  const a = ALIAS.get(pid);
  if (!a) return null;
  const years = Object.keys(a.match).map(Number)
    .filter(y => (a.match[String(y)] || []).length && geoExact(y)?.length);
  if (!years.length) return null;
  const mid = Math.round((a.start + a.end) / 2);
  years.sort((p, q) => Math.abs(p - mid) - Math.abs(q - mid));
  for (const y of years) {
    const want = new Set(a.match[String(y)]);
    let big: any = null;
    for (const f of geoExact(y)!) if (want.has(f.sov) || want.has(f.name)) if (!big || f.area > big.area) big = f;
    if (!big) continue;
    const pt = interiorPoint(big);
    if (pt) return { lon: pt[0], lat: pt[1], label: a.name };
  }
  return null;
}

/**
 * A bounding-box centre is not a place: for anything shaped like an archipelago
 * or a horseshoe it lands in the sea, and the core sample would then read
 * "beyond the mapped world" under an empire. So the label centre is TESTED, and
 * a miss falls back to a coarse grid scan for the interior point nearest the
 * middle.
 */
export function interiorPoint(f: any): [number, number] | null {
  if (f.lc && pip(f.lc[0], f.lc[1], f)) return [f.lc[0], f.lc[1]];
  const [x0, y0, x1, y1] = f.bb;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  let best: [number, number] | null = null, bd = Infinity;
  for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) {
    const lon = x0 + (x1 - x0) * i / 12, lat = y0 + (y1 - y0) * j / 12;
    if (!pip(lon, lat, f)) continue;
    const d = (lon - cx) * (lon - cx) + (lat - cy) * (lat - cy);
    if (d < bd) { bd = d; best = [lon, lat]; }
  }
  return best || (f.lc ? [f.lc[0], f.lc[1]] : null);
}

/** Its strongest relations, ranked, resolvable, deduped — the card shows 3–4. */
export function topRelations(id: string, n: number) {
  const seen = new Map<string, { id: string; name: string; kind: string; w: number }>();
  for (const r of (relIndex.get(id) || [])) {
    const t = relDir.get(r.other); if (!t) continue;
    const p = seen.get(r.other);
    if (!p || r.w > p.w) seen.set(r.other, { id: r.other, name: t.name, kind: r.kind, w: r.w });
  }
  return [...seen.values()].sort((a, b) => b.w - a.w || (a.name < b.name ? -1 : 1)).slice(0, n);
}
/** How many links it has in total, resolvable or not — the "All connections" count. */
export const relCount = (id: string) => new Set((relIndex.get(id) || []).map(r => r.other)).size;

// sharpnessOf and clamp are re-exported so the card can describe an edge without
// importing shared.ts twice; both are pure.
export { sharpnessOf, clamp };
