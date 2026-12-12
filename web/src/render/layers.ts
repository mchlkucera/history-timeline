/* eslint-disable @typescript-eslint/no-explicit-any */
/* =============================================================================
   layers.ts — THE LAYER MODEL.

   It replaces two older controls at once: the LANES chips (which turned whole
   curated bands on and off) and the DOMAIN chips (which hid a category across
   every band at the same time). Neither could say the thing a reader actually
   wants to say, which is "show me Europe's science but not its wars" — the
   first is a whole-band switch, the second is a global one.

     A LAYER IS A SUBJECT × A KIND.  eu-sci = Europe · Science.

   The subject is a region (EU/ME/AS/AM), deep time, or a curated lane (Mozart,
   Design…). The kind is what the marks in it ARE: a facet of the region's
   corpus, or the whole of a curated lane. Every layer has a stable id, so the
   whole arrangement — which layers exist, their order, their groups, how much
   detail each is asked for — survives a reload in localStorage.

   THE LIBRARY holds everything not currently on the board. "+ Add layer" takes
   from it, "×" gives back to it. Nothing is ever destroyed.

   THE SPINE is the fresh-load default: the four regions' Essentials plus deep
   time. Everything else — the wars, the sciences, the states, the arts, the
   curated studies — starts in the library, which is what makes the first sight
   of the timeline legible instead of a wall.

   WHAT THIS FILE DOES NOT DO: it does not know about the canvas. It is the
   model and the persistence, nothing else. timeline.ts reads visibleLanes()
   and asks membership questions of it; layerpanel.ts draws it.
   ============================================================================= */

import { BELIEFS, CATBY, EVENTS, LANES, POLITIES, clamp, evId } from './shared';
import { REL, SPREADCAT, lvlOfWeight, peakOf, regionOf, relDir } from './relations';
// The one fact about a belief stream this model needs that the raw corpus row
// does not carry: where the tradition actually ENDS once its schisms are
// followed. Same import relations.ts already makes; no cycle — subject.ts does
// not import this file.
import { beliefLifeEnd, derivedPolity, describe, placeOf } from './subject';

// ── detail: three named steps, and each word means something concrete ────────
// The founder's semantics, verbatim: LOW answers "when", NORMAL answers "what
// happened", DETAILED answers "everything we hold".
export type Detail = 0 | 1 | 2;
export const DETAIL_WORDS: readonly string[] = ['less', 'normal', 'detailed'];
export type LayerKind = 'region' | 'movements' | 'person';

export const DETAIL_TEXT: Record<LayerKind, [string, string][]> = {
  person: [
    ['less', 'Just when they lived — the lifespan bar, nothing else.'],
    ['normal', 'The lifespan plus the landmark moments: the works that matter.'],
    ['detailed', 'Everything — every premiere, every move, the minor business too.'],
  ],
  region: [
    ['less', 'Only the turning points — what a one-page history would name.'],
    ['normal', 'The turning points plus what a course would cover.'],
    ['detailed', 'Everything we hold, down to the local detail, at every zoom.'],
  ],
  movements: [
    ['less', 'The long dominant movements only — the periods you can name.'],
    ['normal', 'Every movement that shaped things, plus the moments that started them.'],
    ['detailed', 'Everything, including the short-lived and the marginal.'],
  ],
};

/**
 * DOES THIS MARK BELONG IN THIS LAYER AT THIS DETAIL?
 *
 * The dial is a statement of INTENT about content, not a density policy: it is
 * absolute, and it does not change when you zoom. Zoom still runs the level of
 * detail on top of it (alphaFor), so a layer at `normal` behaves exactly as the
 * old timeline did — that step is deliberately a no-op against today.
 *
 *   less      the kind's spine: a life's bar, a movement's long periods,
 *             a region's turning points.
 *   normal    the structure in full, but only the FIRST-RANK moments.
 *   detailed  everything — and timeline.ts ALSO drops the zoom gate for this
 *             layer, because "everything we hold" cannot mean "…once you have
 *             zoomed far enough in".
 *
 * WHY NORMAL TREATS A DOT DIFFERENTLY FROM A BAR. `normal` used to admit
 * importance 4 for everything, which sounded like a middle setting and was not
 * one: of the 179 event dots in the corpus, 170 are level 4 or better. Normal
 * was showing 95% of them, so the dial's middle notch was `detailed` wearing a
 * different name, and the event stratum — the densest thing on the board, and
 * the one whose labels compete hardest for horizontal room — never thinned out
 * until you turned the dial the whole way down to `less`.
 *
 * A dot at normal now needs level 3 or better: 97 dots rather than 170. What
 * that drops is the genuinely second-rank moment — Stonehenge raised, the first
 * Olympic games, the Defenestration of Prague — every one of which is still one
 * notch away at `detailed`, per layer. SPANS keep level 4, because a bar is
 * structure rather than incident: it says a thing EXISTED for a stretch, it
 * cannot pile up in a row the way dots do, and thinning it would take the shape
 * out of the board rather than the clutter.
 */
/** The importance a MOMENT must reach to survive `normal`. Spans keep 4. */
const NORMAL_MOMENT = 3;
export function passesDetail(
  d: Detail, kind: LayerKind, lvl: number, type: string, start: number, end: number,
): boolean {
  if (d === 2) return true;
  const isSpan = end !== 0 && end !== start;
  // Callers pass end === 0 for an event, so isSpan is the dot/bar split.
  const cap = isSpan ? 4 : NORMAL_MOMENT;
  if (kind === 'person') {
    if (type === 'life') return true;                    // the bar is the spine
    return d === 1 && lvl <= cap;
  }
  if (kind === 'movements') {
    if (d === 0) return isSpan && lvl <= 3;
    return lvl <= cap;
  }
  if (d === 0) return lvl <= 2 || (isSpan && (end - start) >= 200 && lvl <= 3);
  return lvl <= cap;
}

// ── the catalogue ────────────────────────────────────────────────────────────
export interface LayerDef {
  id: string;                 // 'eu-sci' — stable, and what localStorage stores
  subject: string;            // band key: 'EU' | 'CO' | 'MZ' …
  facet: string;              // 'ess' | 'sci' | 'war' | 'art' | 'pol' | 'all'
  name: string;               // 'Europe · Science'
  kind: LayerKind;
  si: number | null;          // swatch index for the dot
  n: number;                  // corpus size, shown in the library
  anchors?: string[];         // node ids adopted from ANOTHER band or facet (see MZ, and the big-wars adoption in build())
}

/* AUDIT D17 · ONE LABEL DICTIONARY. A region is called one thing on every
   surface: the gutter, the card, the Add lane list, the Flow tooltip and the
   screen reader. It was "Middle East & Africa" in the gutter (re-spelled by
   timeline.ts laneParts) and "MidEast & Africa" everywhere else. Every other
   file that names a region by its band key reads it from here. */
export const REGION_NAME: Readonly<Record<string, string>> = {
  CO: 'Deep time', EU: 'Europe', ME: 'Middle East & Africa', AS: 'Asia', AM: 'Americas',
};
export const regionName = (key: string): string => REGION_NAME[key] || key;
const REGIONS: [string, string][] = (['EU', 'ME', 'AS', 'AM'] as const).map(k => [k, REGION_NAME[k]]);
const FACET_NAME: Record<string, string> = {
  ess: 'Essentials', sci: 'Science', war: 'Wars', art: 'Art & culture', pol: 'States & empires',
};
// Per-region overrides of a facet's name. Asia's polity lane was "Dynasties"
// for screen readers while the gutter showed "States & empires" (audit D17);
// SPEC-2 E asks for parallel names across regions, so it has none now.
const FACET_NAME_BY: Record<string, Record<string, string>> = {};
const FACET_SI: Record<string, number> = { ess: 0, sci: 2, war: 7, art: 4, pol: 0 };
// A facet with fewer marks than this is not a topic, it is a footnote: Asia has
// one war event and the Americas one science event of their own. Those fold
// back into Essentials rather than shipping a layer you would never add.
const FACET_MIN = 4;

/** Which facet of its region does a mark belong to? The ONE place that decides. */
export function facetOf(cat: string, type: string): string {
  if (type === 'polity') return 'pol';
  if (cat === 'war') return 'war';
  if (cat === 'sci') return 'sci';
  if (cat === 'art') return 'art';
  return 'ess';
}

// Mozart's lifespan is banded MU (it is a composer's life, and Music is where a
// composer's life belongs). The Mozart layer is a STUDY OF HIM, so it adopts
// that one bar — a person layer without its person's lifespan cannot answer
// "when", which is exactly what its `less` step is for.
const MZ_ANCHOR = 'entity:Wolfgang Amadeus Mozart';

/**
 * THE CURATED LANE CATALOGUE — every short code the library can offer, and the
 * KIND its detail dial speaks. A lane arrives as data (data/lanes.json ships a
 * two-letter `key`; setLanes appends its members to EVENTS under that band), so
 * the entry itself is built from LANES below. This table says the one thing the
 * data cannot: which kind's words apply, because "less" means a different thing
 * for a life than for a set of movements than for a national corpus.
 *
 *   MZ  a STUDY OF A PERSON — `less` is the lifespan bar and nothing else.
 *   CZ  a national history — events, lives and periods together, so it reads
 *       like a region: `less` is the turning points a one-page history names.
 *   everything else  movements: `less` is the long periods you can name.
 *
 * Codes are listed here even when 'movements' is what a missing entry would
 * give anyway, so this is the one place to read what the library holds.
 */
const LANE_KIND: Record<string, LayerKind> = {
  MZ: 'person',                                     // Mozart
  CZ: 'region',                                     // Czech history
  AR: 'movements', DS: 'movements', MU: 'movements', SC: 'movements',
  LT: 'movements',                                  // Literature
  FM: 'movements',                                  // Film
  RL: 'movements',                                  // Religion
  PH: 'movements',                                  // Philosophy
  PI: 'movements',                                  // Political ideologies
  EC: 'movements',                                  // Economics
  TE: 'movements',                                  // Technology
  MD: 'movements',                                  // Medicine
  EX: 'movements',                                  // Exploration & voyages
};

let _defs: LayerDef[] | null = null;
let _byId: Map<string, LayerDef> | null = null;

/**
 * Build the catalogue. Runs once, AFTER initData() and setLanes() — the facet
 * split is measured against the real corpus, so a facet's existence is a fact
 * about the data rather than a guess written here.
 */
function build(): LayerDef[] {
  // count every mark the timeline can draw, by (band, facet) — and remember the
  // strongest (lowest) level seen per facet, which the fold rule below reads.
  const n = new Map<string, number>();
  const strongest = new Map<string, number>();
  const bump = (band: string, facet: string, lvl: number) => {
    const k = band + '/' + facet;
    n.set(k, (n.get(k) || 0) + 1);
    if (lvl < (strongest.get(k) ?? 9)) strongest.set(k, lvl);
  };
  for (const e of EVENTS) bump(e[3], facetOf(e[6] || 'power', e[7] || (e[1] ? 'episode' : 'moment')), e[4] || 3);
  for (const p of POLITIES) bump(p.region === 'AF' ? 'ME' : p.region, 'pol', polityLvl(p));
  for (const s of REL.spreads) {
    const fp = s.footprint && s.footprint.length ? s.footprint[0] : null;
    const r = fp ? regionOf(fp.lat, fp.lon) : null;
    if (r) bump(r, facetOf(SPREADCAT[s.kind] || 'society', 'spread'), lvlOfWeight(peakOf(s.weight)));
  }

  const defs: LayerDef[] = [];
  const co = n.get('CO/ess') || 0;
  defs.push({
    id: 'deep', subject: 'CO', facet: 'all', name: 'Deep time', kind: 'region',
    si: CATBY.nature.si, n: co + (n.get('CO/sci') || 0) + (n.get('CO/war') || 0) + (n.get('CO/art') || 0) + (n.get('CO/pol') || 0),
  });
  for (const [key, label] of REGIONS) {
    let essN = n.get(key + '/ess') || 0;
    const live: string[] = [];
    for (const f of ['sci', 'war', 'art', 'pol']) {
      const c = n.get(key + '/' + f) || 0;
      // A facet under FACET_MIN is a footnote and folds into the spine — EXCEPT
      // a science facet holding a level-1/2 mark. That exemption is the founder's
      // named miss ("writing is more of a technology topic"): a 5,000-year
      // level-1 Writing ribbon folding into MidEast Essentials is not a footnote,
      // it is a miscategorisation, so a sci facet that holds something that big
      // ships as a real (if thin) layer instead of folding.
      const keep = c >= FACET_MIN || (f === 'sci' && c > 0 && (strongest.get(key + '/sci') ?? 9) <= 2);
      if (keep) live.push(f); else essN += c;                // footnote folds into the spine
    }
    // THE FOUNDER BAR: "show the biggest changes and empires in NORMAL view."
    // facetOf() gives every cat=war mark to the Wars facet exclusively, which
    // starved a region's Essentials of its biggest changes — EU Essentials had
    // neither World War. So Essentials ADOPTS the region's importance-1/2 war
    // spans through the anchors mechanism timeline.ts already honours: they stay
    // in Wars, where they belong, and appear in Essentials too, which cannot
    // tell the region's story without them. Only needed while a live war facet
    // would otherwise own them exclusively — a folded one is in the spine already.
    const bigWars = live.includes('war')
      ? EVENTS.filter(e => e[3] === key && e[1] && (e[6] || 'power') === 'war' && (e[4] || 3) <= 2).map(evId)
      : [];
    defs.push({
      id: key.toLowerCase() + '-ess', subject: key, facet: 'ess',
      name: label + ' · ' + FACET_NAME.ess, kind: 'region', si: FACET_SI.ess,
      n: essN + bigWars.length,
      ...(bigWars.length ? { anchors: bigWars } : {}),
    });
    for (const f of live) defs.push({
      id: key.toLowerCase() + '-' + f, subject: key, facet: f,
      name: label + ' · ' + ((FACET_NAME_BY[key] && FACET_NAME_BY[key][f]) || FACET_NAME[f]),
      kind: f === 'pol' ? 'movements' : 'region', si: FACET_SI[f], n: n.get(key + '/' + f) || 0,
    });
  }
  for (const L of LANES) {
    const id = L.key.toLowerCase();
    let count = 0;
    for (const f of ['ess', 'sci', 'war', 'art', 'pol']) count += n.get(L.key + '/' + f) || 0;
    const kind = LANE_KIND[L.key] || 'movements';
    const person = kind === 'person';
    defs.push({
      id, subject: L.key, facet: 'all', name: L.label,
      kind, si: L.si, n: count + (person ? 1 : 0),
      ...(person ? { anchors: [MZ_ANCHOR] } : {}),
    });
  }
  return defs;
}

export function layerDefs(): LayerDef[] {
  if (!_defs) { _defs = [...build(), ...ownDefs()]; _byId = new Map(_defs.map(d => [d.id, d])); }
  return _defs;
}

/* ═══════════════════════════════════════════════════════════════════════════
   WHERE ELSE CAN IT BE DRAWN? — GUESTS AND OWN LANES (11. 12. 2026)

   The founder: "When the timeline is selected, we either view it in context X,
   Y, Z, expanded (in whatever context) or choose to move him in his own lane."

   A subject's lanes used to be the ones the data FILES it under (its band ×
   facet, plus anything that adopts it through `anchors`). Two more kinds of
   lane answer "in which context do I see him":

     GUEST     a lane that does not own the subject but is a true context for
               it — the region it happened in (Mozart, a composer banded Music,
               lived in Salzburg and Vienna: Europe · Art & culture), or the
               lane of a thing it is part of. Picking one puts the subject into
               that lane for the session, the way `anchors` does for good.
     OWN LANE  a lane holding just this subject, at the top of the board,
               temporary (Keep / × on its panel row) like any landing's lane.
               A person study that already anchors the subject IS its own lane
               (the Mozart study); anything else gets one minted here, which
               survives a reload once kept.
   ═══════════════════════════════════════════════════════════════════════════ */
const GUESTS = new Map<string, Set<string>>();       // lane id → subject ids drawn there as guests
let _gv = 0;
/** Bumped on every new guest: the renderer's corpus signature reads it. */
export const guestVer = () => _gv;
export function guestEntries(): [string, Set<string>][] { return [...GUESTS]; }
export function addGuest(lane: string, id: string) {
  let g = GUESTS.get(lane);
  if (!g) GUESTS.set(lane, g = new Set());
  if (!g.has(id)) { g.add(id); _gv++; }
}
const guestLanes = (id: string): string[] => [...GUESTS].filter(([, g]) => g.has(id)).map(([l]) => l);

const OWN_KEY = 'tl.own.v1';
const OWN = new Map<string, { sid: string; name: string }>();  // own lane id → its subject
let _ownLoaded = false;
function loadOwn() {
  if (_ownLoaded) return;
  _ownLoaded = true;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(OWN_KEY) : null;
    const j = raw ? JSON.parse(raw) : [];
    if (Array.isArray(j)) for (const r of j) if (Array.isArray(r) && typeof r[0] === 'string' && typeof r[1] === 'string') OWN.set(r[0], { sid: r[1], name: String(r[2] || r[1]) });
  } catch { /* private mode: own lanes last the session */ }
}
function saveOwn() {
  try { localStorage.setItem(OWN_KEY, JSON.stringify([...OWN].map(([l, o]) => [l, o.sid, o.name]))); } catch { /* session only */ }
}
const ownDef = (id: string, o: { sid: string; name: string }): LayerDef => ({
  id, subject: 'OWN', facet: 'all', name: o.name, kind: 'person', si: null, n: 1, anchors: [o.sid],
});
function ownDefs(): LayerDef[] { loadOwn(); return [...OWN].map(([id, o]) => ownDef(id, o)); }
/** Is this lane a minted own lane (not a curated one)? */
export const isOwnLane = (lane: string) => lane.startsWith('own-');

/** The lane that is this subject's own: a person study anchoring it, else a minted one. */
export function ownLaneId(id: string): string {
  for (const d of layerDefs()) if (d.kind === 'person' && d.subject !== 'OWN' && d.anchors && d.anchors.includes(id)) return d.id;
  return 'own-' + id.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase().replace(/^-|-$/g, '');
}

/**
 * PUT IT IN ITS OWN LANE, at the top of the board, for now. A lane that is
 * already on the board stays where it is (it is the reader's); one that is not
 * arrives first, temporary — Keep in its panel row makes it permanent.
 * Returns the lane id.
 */
export function openOwnLane(id: string, name: string): string {
  layerDefs();
  const lid = ownLaneId(id);
  if (isOwnLane(lid) && !_byId!.has(lid)) {
    const o = { sid: id, name };
    OWN.set(lid, o); saveOwn();
    const d = ownDef(lid, o);
    _defs!.push(d); _byId!.set(lid, d);
  }
  // it holds one thing: every detail step shows it
  if (isOwnLane(lid)) Layers.det[lid] = 2;
  openLaneAtTop(lid);
  return lid;
}

/** A lane off the board arrives FIRST, for now (Keep / × in its panel row); one
 *  already on the board is the reader's and stays where it is (opened if folded). */
export function openLaneAtTop(lane: string) {
  if (!Layers.has(lane)) {
    Layers.root.unshift({ t: 'L', id: lane });
    Layers.temp.set(lane, 'add');
  } else if (!Layers.visible(lane)) Layers.temp.set(lane, 'show');
  if (Layers.det[lane] === undefined) Layers.det[lane] = 1;
  Layers.emit();
}

/** One way to see a subject on the timeline: a lane, and what kind of context it is. */
export interface LaneCtx { lane: string; name: string; kind: 'home' | 'also' | 'guest' | 'own' }

/**
 * EVERY LANE CONTEXT THIS SUBJECT CAN BE DRAWN IN, derived from the data:
 * the lanes that file or adopt it (home first), the region lane of the place it
 * happened, the lanes of what it is part of, and last its own lane. Moments are
 * drawn by the event stratum, which has no guests, so they get their filed
 * lanes only. Empty for anything the timeline never draws.
 */
export function contextsOf(id: string): LaneCtx[] {
  const f = factsOf(id);
  if (!f || !f.lanes.length) return [];
  const own = ownLaneId(id);
  const out: LaneCtx[] = [];
  const add = (lane: string | null, kind: LaneCtx['kind']) => {
    if (!lane || lane === own || out.some(c => c.lane === lane)) return;
    const d = layerDef(lane); if (!d || d.subject === 'OWN') return;
    out.push({ lane, name: d.name, kind });
  };
  for (const l of f.lanes) add(l, l === f.own ? 'home' : 'also');
  const span = f.end !== 0 && f.end !== f.start;
  if (span) {
    // the region it happened in, under the facet it belongs to there
    const s = describe(id);
    const pl = s ? placeOf(s) : null;
    const band = pl ? regionOf(pl.lat, pl.lon) : null;
    if (band && band !== 'CO' && s) add(layerIdFor(band, s.cat, s.type === 'life' ? 'episode' : s.type), 'guest');
    // what it is part of, in that thing's own lane
    for (const L of REL.links) {
      if (L && L.a === id && L.kind === 'part-of' && L.b) { const g = factsOf(L.b); if (g && g.own) add(g.own, 'guest'); }
    }
    out.push({ lane: own, name: 'Own lane', kind: 'own' });
  }
  return out;
}

/**
 * LAND IT IN THAT CONTEXT: make the lane draw it (a guest joins, an own lane
 * opens at the top, a lane off the board arrives in its natural place for now),
 * and pick it, so planReveal — and with it the card's line and the landing —
 * answers for that lane. Returns the lane actually used.
 */
export function chooseContext(id: string, ctx: LaneCtx, name: string): string {
  if (ctx.kind === 'own') { const lid = openOwnLane(id, name); pickLane(id, lid); return lid; }
  const f = factsOf(id);
  if (f && !f.lanes.includes(ctx.lane)) addGuest(ctx.lane, id);
  const d = layerDef(ctx.lane);
  if (d && !Layers.has(ctx.lane)) reveal({ need: 'add', layer: ctx.lane, layerName: d.name, detail: null, detailWord: null, why: null });
  else if (d && !Layers.visible(ctx.lane)) reveal({ need: 'show', layer: ctx.lane, layerName: d.name, detail: null, detailWord: null, why: null });
  else if (f && !f.lanes.includes(ctx.lane)) Layers.emit();          // a guest joined: relayout
  pickLane(id, ctx.lane);
  return ctx.lane;
}
export function layerDef(id: string): LayerDef | undefined {
  layerDefs(); return _byId!.get(id);
}
/** Data arrived after the catalogue was first asked for (HMR, a late fetch). */
export function resetCatalogue() { _defs = null; _byId = null; }

// ── the tree: a FLAT list, with groups as optional nodes in the same list ────
// `show` — a lane KEPT open inside a folded group (Keep on its temporary row):
// the group stays folded for the rest of its lanes, this one stays drawn.
// `shut` — a lane folded to one thin row that still names it. Optional, so a
// v2 board saved before it existed loads unchanged.
export type LNode = { t: 'L'; id: string; show?: true; shut?: true };
export type GNode = { t: 'G'; id: string; name: string; collapsed: boolean; kids: LNode[] };
export type TNode = LNode | GNode;

interface Persisted {
  // v2: a group's `collapsed` hides its lanes on the canvas too. Under v1 it
  // only hid panel rows, so a v1 group is read back OPEN (load(), below).
  v: 1 | 2;
  root: TNode[];
  det: Record<string, Detail>;
}

const KEY = 'tl.layers.v1';
// THE SPINE — what a reader who has never been here gets. Deep time first (it
// is the backdrop everything else sits on), then, per region, its essentials
// AND its states & empires. The second half is the founder's order — "show the
// biggest changes and empires in NORMAL view" — made the default: a polity is
// routed to exactly one layer by timeline.ts, so the empires reach the default
// board as their own layer beside each region's essentials rather than by
// flooding the essentials corpus with every minor state. The zoom LOD keeps the
// first sight legible: zoomed out, a polity layer shows only its top empires.
const SPINE = ['deep', 'eu-ess', 'eu-pol', 'me-ess', 'me-pol', 'as-ess', 'as-pol', 'am-ess', 'am-pol'];
// what the spine was before the empires joined it — load() migrates an
// untouched old default forward, and nothing else.
const OLD_SPINE = ['deep', 'eu-ess', 'me-ess', 'as-ess', 'am-ess'];

/* REGIONS, THEN THEMES (pick R). The owner: "I think we shoudl have other
   broad topics. Music is a meaningful one, or it could be below Culture".
   Below the regions the board carries two broad themes, each FOLDED to one row
   until it is asked for: a theme spans every region, so it is the one place a
   Music or a Science thing has an obvious home, and folded it costs the first
   sight 24px instead of five bands. The ids are stable — the landing (below,
   homeGroup) finds a theme by its id first, by its name second. */
const THEMES: { id: string; name: string; kids: string[] }[] = [
  { id: 'culture', name: 'Culture', kids: ['mu', 'ar', 'lt'] },
  { id: 'ideas', name: 'Ideas', kids: ['rl', 'sc'] },
];
/** Which theme a curated lane that is NOT on the board belongs to, so a landing
 *  can open it in its natural place rather than bolting it on at the bottom. */
const THEME_OF: Record<string, string> = {
  mu: 'culture', ar: 'culture', lt: 'culture', fm: 'culture', ds: 'culture', mz: 'culture',
  rl: 'ideas', sc: 'ideas', ph: 'ideas', pi: 'ideas', ec: 'ideas', te: 'ideas', md: 'ideas', ex: 'ideas',
};
/** The word a folded row reads a lane by. A lane's own name is a shelf label
 *  ("Western art movements"); the folded row is a table of contents, which
 *  wants the one-word topic: "Music · Art · Literature". */
const SHORT: Record<string, string> = {
  mu: 'Music', ar: 'Art', lt: 'Literature', rl: 'Religion', sc: 'Science', fm: 'Film',
  ds: 'Design', mz: 'Mozart', ph: 'Philosophy', pi: 'Ideologies', ec: 'Economics',
  te: 'Technology', md: 'Medicine', ex: 'Exploration',
};
export function shortName(id: string): string { return SHORT[id] || layerDef(id)?.name || id; }

/** The fresh-profile board: the spine, then the folded themes. */
function defaultRoot(known: Set<string>): TNode[] {
  const root: TNode[] = SPINE.filter(id => known.has(id)).map(id => ({ t: 'L' as const, id }));
  for (const th of THEMES) {
    const kids = th.kids.filter(id => known.has(id)).map(id => ({ t: 'L' as const, id }));
    if (kids.length) root.push({ t: 'G', id: th.id, name: th.name, collapsed: true, kids });
  }
  return root;
}

/** TEMPORARY LANES — session state, never persisted. A landing whose home lane
 *  is not drawn opens it in its natural place as a temporary lane: hatched on
 *  the canvas, "Keep" and "✕" on its panel row. Two kinds, because there are
 *  two ways a home lane can be missing:
 *    'add'   it was not on the board at all — inserted, and dropped from save()
 *    'show'  it is on the board inside a FOLDED group — drawn anyway, the
 *            group "opening with just this lane" */
export type TempKind = 'add' | 'show';

let uid = 0;
const nid = () => 'g' + (++uid) + '-' + Math.random().toString(36).slice(2, 6);

/** Where a removed lane stood, so Undo can put it back in the same place. */
export interface Removed { id: string; gid: string | null; prev: string | null; i: number; det: Detail; node: LNode }

export const Layers = {
  root: [] as TNode[],
  det: {} as Record<string, Detail>,
  temp: new Map<string, TempKind>(),
  /** What the most recent landing brought the reader to (goToSubject keeps
   *  one). "A landed item stays in its row": timeline.ts keeps it drawn after
   *  the card closes, so letting go of the selection does not pull the mark
   *  out of its row. One, not one per landing: it is drawn at every zoom. */
  landed: new Set<string>(),
  /** The pick's neighbours: what else its region held in its years. A quiet
   *  polity's lane otherwise lands holding the pick and the one or two biggest
   *  states, which says nothing about the place (see nearOf). */
  near: new Set<string>(),
  /** Drawn whatever the dial and the zoom: the landed pick and its neighbours. */
  isLanded(id: string) { return this.landed.has(id) || this.near.has(id); },
  /** A landing: the pick, and its neighbours in its own lane. */
  land(id: string, lane: string | null) {
    this.landed.clear(); this.near.clear();
    this.landed.add(id);
    for (const n of nearOf(id, lane)) { admitPolity(n); this.near.add(n); }
  },
  _subs: new Set<() => void>(),
  _loaded: false,

  subscribe(f: () => void) { this._subs.add(f); return () => { this._subs.delete(f); }; },
  /** Something changed. The panel redraws, the renderer relayouts. */
  emit() { this.save(); for (const f of [...this._subs]) f(); },

  load() {
    if (this._loaded) return;
    this._loaded = true;
    const known = new Set(layerDefs().map(d => d.id));
    let p: Persisted | null = null;
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
      if (raw) { const j = JSON.parse(raw); if (j && (j.v === 1 || j.v === 2) && Array.isArray(j.root)) p = j; }
    } catch { /* private mode, quota, a hand-edited value — fall through to the spine */ }
    if (!p) { this.reset(); return; }
    // sanitise: drop ids the catalogue no longer has, and any duplicate
    const seen = new Set<string>();
    const keepL = (a: unknown): LNode[] => {
      const out: LNode[] = [];
      // a hand-edited `kids: {}` is not iterable, and this runs outside the try
      if (!Array.isArray(a)) return out;
      for (const k of a) {
        if (!k || k.t !== 'L' || typeof k.id !== 'string') continue;
        if (!known.has(k.id) || seen.has(k.id)) continue;
        seen.add(k.id);
        const n: LNode = k.show === true ? { t: 'L', id: k.id, show: true } : { t: 'L', id: k.id };
        if (k.shut === true) n.shut = true;
        out.push(n);
      }
      return out;
    };
    const root: TNode[] = [];
    for (const nd of p.root) {
      if (!nd || typeof nd !== 'object') continue;
      if ((nd as any).t === 'L') { root.push(...keepL([nd])); continue; }
      const g = nd as GNode;
      if (typeof g.id !== 'string') continue;
      // a v1 group's `collapsed` folded panel rows only — its lanes were drawn,
      // so it comes back open rather than suddenly hiding them
      root.push({ t: 'G', id: g.id, name: String(g.name || 'Group'), collapsed: p.v === 2 && !!g.collapsed, kids: keepL(g.kids) });
    }
    // MIGRATION: the default spine changed — it now ships each region's states
    // & empires layer ("show the biggest changes and empires in NORMAL view").
    // A stored board that is exactly the untouched OLD default (the five-lane
    // spine, nothing hidden, every dial at normal) adopts the new default; a
    // board with any customisation is the reader's own arrangement and keeps itself.
    // …and the same rule again for the regions-then-themes default: a board that
    // is exactly the previous default (the nine-lane spine, no groups, every dial
    // at normal) gets the new one, folded themes and all. Anything else is the
    // reader's own arrangement and is left exactly as it is.
    const flatIs = (want: string[]) => root.length === want.length
      && root.every(nd => nd.t === 'L')
      && want.every(id => seen.has(id))
      && [...seen].every(id => ((p!.det ? p!.det[id] ?? 1 : 1)) === 1);
    // ONLY FOR v1: a v2 board was written after the themes existed, so a flat
    // spine there is a reader who removed them, and they stay removed.
    const untouched = p.v === 1 && (flatIs(OLD_SPINE) || flatIs(SPINE));
    if (untouched) { this.reset(); return; }
    this.root = root;
    // MIGRATION, THE SECOND: `vis` and `gvis` are gone from the model, and a
    // blob written before they went may carry `vis: {"eu-war": false}`. It is
    // READ BY NOBODY — which means a lane the reader had hidden comes back
    // PRESENT AND DRAWN rather than being dropped. Deleting a lane off
    // somebody's board on an upgrade is the worse of the two mistakes: the
    // hidden lane was one they had chosen to put there, and showing it again is
    // recoverable with one click on its ×, while removing it is silent and
    // leaves them nothing to click. The keys stay in localStorage until the
    // next save(), which drops them.
    this.det = {};
    for (const id of seen) {
      const d = p.det ? p.det[id] : 1;
      this.det[id] = (d === 0 || d === 1 || d === 2) ? d : 1;
    }
    if (!root.length) this.reset();
  },
  reset() {
    const known = new Set(layerDefs().map(d => d.id));
    this.root = defaultRoot(known);
    this.det = {};
    this.temp.clear();
    for (const w of this.walk()) if (w.n.t === 'L') this.det[w.n.id] = 1;
    this.save();
  },
  save() {
    try {
      // A temporary lane that was ADDED is not part of the arrangement until it
      // is kept — a reload is one more way of dismissing it.
      const drop = (n: TNode) => n.t === 'L' && this.temp.get(n.id) === 'add';
      const root = this.root.filter(n => !drop(n)).map(n => n.t === 'G'
        ? { ...n, kids: n.kids.filter(k => !drop(k)) } : n);
      const p: Persisted = { v: 2, root, det: this.det };
      if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(p));
    } catch { /* nothing to do — the session still works, it just will not survive */ }
  },

  // ---- reading the tree ----------------------------------------------------
  /** Every node in draw order, with the list it lives in (for drag + remove). */
  walk(): { n: TNode; list: TNode[] | LNode[]; i: number; g?: GNode }[] {
    const out: { n: TNode; list: any; i: number; g?: GNode }[] = [];
    this.root.forEach((n, i) => {
      out.push({ n, list: this.root, i });
      if (n.t === 'G') n.kids.forEach((k, j) => out.push({ n: k, list: n.kids, i: j, g: n }));
    });
    return out;
  },
  /** Layer ids on the board, in draw order. */
  ids(): string[] { return this.walk().filter(x => x.n.t === 'L').map(x => x.n.id); },
  has(id: string) { return this.ids().includes(id); },
  /** Everything NOT on the board — the library. */
  library(): LayerDef[] {
    const on = new Set(this.ids());
    return layerDefs().filter(d => !on.has(d.id) && d.subject !== 'OWN');
  },
  groupOf(id: string): GNode | null {
    for (const nd of this.root) if (nd.t === 'G' && nd.kids.some(k => k.id === id)) return nd;
    return null;
  },
  detail(id: string): Detail { const d = this.det[id]; return d === 0 || d === 2 ? d : 1; },
  /**
   * IS IT DRAWN? On the board, and not folded away. "Hiding" as a per-lane eye
   * is still gone (the founder: "also remove the hiding/showing of lanes. You
   * can just add or remove."), but a FOLDED GROUP is a real second state: its
   * lanes are on the board and not on the canvas. A lane inside a folded group
   * is drawn only when it was kept open there (`show`) or a landing opened it
   * temporarily.
   */
  visible(id: string): boolean {
    for (const nd of this.root) {
      if (nd.t === 'L') { if (nd.id === id) return true; continue; }
      const k = nd.kids.find(x => x.id === id);
      if (k) return !nd.collapsed || !!k.show || this.temp.has(id);
    }
    return false;
  },
  /** Is this lane folded to its one thin row? */
  isShut(id: string): boolean {
    const w = this.walk().find(x => x.n.t === 'L' && x.n.id === id);
    return !!w && !!(w.n as LNode).shut;
  },
  /** Fold one lane to a thin row, or open it. Folding a lane that is here for
   *  now keeps it first: it stays on the board, folded, until opened. */
  setShut(id: string, v: boolean, quiet = false) {
    const w = this.walk().find(x => x.n.t === 'L' && x.n.id === id);
    if (!w) return;
    const n = w.n as LNode;
    if (v) {
      if (this.temp.has(id)) { this.temp.delete(id); if (w.g?.collapsed) n.show = true; }
      n.shut = true;
    } else delete n.shut;
    if (!quiet) this.emit();
  },
  /** Is this lane on the board only for now? */
  tempOf(id: string): TempKind | null { return this.temp.get(id) ?? null; },
  /** The lanes of a folded group that are NOT drawn — what its folded row reads. */
  foldedKids(g: GNode): string[] {
    if (!g.collapsed) return [];
    return g.kids.filter(k => !k.show && !this.temp.has(k.id)).map(k => k.id);
  },
  /** The draw order the renderer consumes: group heads and the layers that are
   *  DRAWN, interleaved. A folded group's undrawn lanes are not in it. */
  lanes(): ({ t: 'L'; id: string; group: GNode | null } | { t: 'G'; g: GNode })[] {
    const out: any[] = [];
    for (const nd of this.root) {
      if (nd.t === 'L') { out.push({ t: 'L', id: nd.id, group: null }); continue; }
      // a group with no lanes left is not on the board at all: its node stays
      // (a lane put back finds its home by it), but it draws nothing
      if (!nd.kids.length) continue;
      out.push({ t: 'G', g: nd });
      for (const k of nd.kids) if (this.visible(k.id)) out.push({ t: 'L', id: k.id, group: nd });
    }
    return out;
  },

  // ---- the operations ------------------------------------------------------
  setDetail(id: string, d: Detail) { this.det[id] = d; this.emit(); },
  /**
   * FOLD OR OPEN A GROUP — decided by what the reader SEES, not by the flag.
   * A folded group that is showing a lane (kept open, or opened for now by a
   * landing) reads as open — ▾, its lanes, then the rest as one quiet row — so
   * its chevron folds it. A group showing nothing opens whole. Folding is a
   * clean slate: kept lanes fold with it, and lanes a landing ADDED for now
   * leave the board (they were never the reader's). Returns the ids that left,
   * so the caller can close their bands (TL.closeLayer) and let go of a
   * selection that was only drawn there.
   */
  collapse(gid: string): string[] {
    const g = this.root.find(n => n.t === 'G' && n.id === gid) as GNode | undefined;
    if (!g) return [];
    const showing = g.kids.length - this.foldedKids(g).length;
    if (g.collapsed && showing === 0) { this.openGroup(gid); return []; }
    g.collapsed = true;
    for (const k of g.kids) delete k.show;
    const added = g.kids.filter(k => this.temp.get(k.id) === 'add').map(k => k.id);
    g.kids = g.kids.filter(k => !added.includes(k.id));
    for (const k of g.kids) this.temp.delete(k.id);
    for (const id of added) this.temp.delete(id);
    this.emit();
    return added;
  },
  /** Open a group whole: every lane drawn. The remainder row's verb. */
  openGroup(gid: string) {
    const g = this.root.find(n => n.t === 'G' && n.id === gid) as GNode | undefined;
    if (!g) return;
    g.collapsed = false;
    for (const k of g.kids) { delete k.show; if (this.temp.get(k.id) === 'show') this.temp.delete(k.id); }
    this.emit();
  },
  /** Keep a temporary lane: from now on it is an ordinary lane of the board —
   *  and inside a folded group that means kept open there, whichever way it
   *  arrived (a lane ADDED into a folded group would otherwise vanish). */
  keep(id: string) {
    if (!this.temp.has(id)) return;
    this.temp.delete(id);
    for (const nd of this.root) if (nd.t === 'G') { const k = nd.kids.find(x => x.id === id); if (k && nd.collapsed) k.show = true; }
    this.emit();
  },
  /** Dismiss a temporary lane: an added one leaves the board, a shown one folds back. */
  dismiss(id: string) {
    const kind = this.temp.get(id); if (!kind) return;
    this.temp.delete(id);
    this.near.clear();
    if (kind === 'add') { this.remove(id); return; }
    this.emit();
  },
  add(id: string) {
    if (this.has(id)) return;
    this.root.push({ t: 'L', id });
    if (this.det[id] === undefined) this.det[id] = 1;
    this.emit();
  },
  /** Put a lane back where it belongs (its region block or its theme group), and
   *  drawn: inside a folded group it is kept open, since the reader just asked for it. */
  addHome(id: string) {
    if (this.has(id)) { this.keep(id); return; }
    insertAtHome(id);
    const g = this.groupOf(id);
    if (g && g.collapsed) { const k = g.kids.find(x => x.id === id); if (k) k.show = true; }
    if (this.det[id] === undefined) this.det[id] = 1;
    this.emit();
  },
  /** Where a lane stands now — read before removing it, for Undo. */
  snapshot(id: string): Removed | null {
    const w = this.walk().find(x => x.n.t === 'L' && x.n.id === id);
    if (!w) return null;
    const p = w.i > 0 ? (w.list as TNode[])[w.i - 1] : null;
    return { id, gid: w.g?.id ?? null, prev: p ? p.id : null, i: w.i, det: this.detail(id), node: { ...(w.n as LNode) } };
  },
  /** Undo a removal: back after the lane it followed, in the group it was in. */
  restore(r: Removed) {
    if (this.has(r.id)) return;
    const g = r.gid ? this.root.find(n => n.t === 'G' && n.id === r.gid) as GNode | undefined : undefined;
    const list: TNode[] = g ? g.kids : this.root;
    const k = r.prev ? list.findIndex(n => n.id === r.prev) : -1;
    list.splice(k >= 0 ? k + 1 : Math.min(r.i, list.length), 0, { ...r.node });
    this.det[r.id] = r.det;
    this.emit();
  },
  remove(id: string) {
    this.temp.delete(id);
    if (OWN.delete(id)) saveOwn();               // an own lane removed is gone for good
    for (const w of this.walk()) {
      if (w.n.t === 'L' && w.n.id === id) { (w.list as any[]).splice(w.i, 1); break; }
    }
    this.emit();
  },
  // ---- bulk operations (the panel header's ⋯) ------------------------------
  /** The whole arrangement, for an Undo that puts back exactly what was there. */
  snapshotAll(): { root: TNode[]; det: Record<string, Detail> } {
    return { root: JSON.parse(JSON.stringify(this.root)), det: { ...this.det } };
  },
  restoreAll(s: { root: TNode[]; det: Record<string, Detail> }) {
    this.root = JSON.parse(JSON.stringify(s.root));
    this.det = { ...s.det };
    this.temp.clear();
    this.emit();
  },
  /** Every lane off the board. Theme groups keep their (now empty) nodes, so a
   *  lane ticked back in "+ More lanes" still lands in its theme. */
  removeAll() {
    this.temp.clear();
    this.root = this.root.filter(n => n.t === 'G').map(g => ({ ...(g as GNode), kids: [] }));
    this.emit();
  },
  /** The fresh-profile board, as an operation the reader can ask for. */
  restoreDefault() { this.reset(); this.emit(); },
  /** Every fold flag on the board — which theme groups are folded, which lanes
   *  are shut or kept open — so "Show only this" can put them all back. */
  foldState(): { g: Record<string, boolean>; shut: string[]; show: string[] } {
    const g: Record<string, boolean> = {}, shut: string[] = [], show: string[] = [];
    for (const w of this.walk()) {
      if (w.n.t === 'G') { g[w.n.id] = w.n.collapsed; continue; }
      if (w.n.shut) shut.push(w.n.id);
      if (w.n.show) show.push(w.n.id);
    }
    return { g, shut, show };
  },
  applyFoldState(s: { g: Record<string, boolean>; shut: string[]; show: string[] }) {
    for (const w of this.walk()) {
      if (w.n.t === 'G') { if (w.n.id in s.g) w.n.collapsed = s.g[w.n.id]; continue; }
      if (s.shut.includes(w.n.id)) w.n.shut = true; else delete w.n.shut;
      if (s.show.includes(w.n.id)) w.n.show = true; else delete w.n.show;
    }
    this.temp.clear();
    this.emit();
  },
  /** One dial for every lane. */
  setDetailAll(d: Detail) {
    for (const id of this.ids()) this.det[id] = d;
    this.emit();
  },
  /** Fold every theme group and every lane that stands alone (`solo`: not in a
   *  region block — the canvas folds those) to its row, or open them all. */
  foldAll(fold: boolean, solo: (id: string) => boolean) {
    for (const nd of this.root) {
      if (nd.t === 'L') { if (!fold) delete nd.shut; else if (solo(nd.id)) nd.shut = true; continue; }
      nd.collapsed = fold;
      for (const k of nd.kids) { delete k.show; if (!fold) delete k.shut; }
    }
    this.temp.clear();
    this.emit();
  },
  newGroup(name = 'New group') {
    const g: GNode = { t: 'G', id: nid(), name, collapsed: false, kids: [] };
    this.root.push(g); this.emit();
    return g.id;
  },
  /** Ungroup: the group node disappears, its layers stay in the list where it was. */
  ungroup(gid: string) {
    const i = this.root.findIndex(n => n.t === 'G' && n.id === gid);
    if (i < 0) return;
    const g = this.root[i] as GNode;
    this.root.splice(i, 1, ...g.kids);
    this.emit();
  },
  renameGroup(gid: string, name: string) {
    const g = this.root.find(n => n.t === 'G' && n.id === gid) as GNode | undefined;
    if (g) { g.name = name || 'Group'; this.emit(); }
  },
  /**
   * Move a node to (list, index). The one primitive under "drag to reorder and
   * between groups" — root ⇄ group, both directions, groups never nest.
   * Returns true when something actually moved, so the caller can skip a redraw.
   */
  moveTo(nodeId: string, isGroup: boolean, list: TNode[] | LNode[], at: number): boolean {
    const cur = this.walk().find(w => (w.n.t === 'G' ? w.n.id : w.n.id) === nodeId && (isGroup ? w.n.t === 'G' : w.n.t === 'L'));
    if (!cur) return false;
    if (isGroup && list !== (this.root as any)) return false;          // groups do not nest
    let i = at;
    if (cur.list === list) { if (cur.i < i) i--; if (i === cur.i) return false; }
    (cur.list as any[]).splice(cur.i, 1);
    (list as any[]).splice(clamp(i, 0, (list as any[]).length), 0, cur.n as any);
    this.emit();
    return true;
  },
};

/** Which layer owns this EVENTS tuple (whether or not it is on the board)? */
export function layerIdOfEvent(ev: any[]): string | null {
  return layerIdFor(ev[3], ev[6] || 'power', ev[7] || (ev[1] ? 'episode' : 'moment'));
}

/** band + category + type → the layer id that owns it (whether on the board or not). */
export function layerIdFor(band: string, cat: string, type: string): string | null {
  layerDefs();
  if (band === 'CO') return 'deep';
  if (REGIONS.some(r => r[0] === band)) {
    const want = band.toLowerCase() + '-' + facetOf(cat, type);
    return _byId!.has(want) ? want : band.toLowerCase() + '-ess';       // folded footnote
  }
  const lane = band.toLowerCase();
  return _byId!.has(lane) ? lane : null;
}

/** The importance level a POLITY carries — shared by the catalogue and the corpus. */
export const polityLvl = (p: any) => lvlOfWeight(peakOf(p.weight));

/* ═══════════════════════════════════════════════════════════════════════════
   RELEVANCE DECIDES THE BOARD, NOT EXISTENCE.

   The owner (10. 12. 2026): "I'm not sure if all polities need to exist on map
   on some zoom - maybe some are not relevant enough to be only shown if we go to
   them from map. But when I click from map - all should be avialable on
   timeline - they exist on map already anyways!"

   So a polity is QUIET when it is not relevant enough to draw unasked:
     · its weight curve never reaches 3 — polityLvl 5, the level the `normal`
       dial already leaves out of every States & empires lane; or
     · it is DERIVED from the map's own names (subject.ts DERIVED) — nothing is
       known about it but that the map draws it.
   A quiet polity is never packed onto the board by the dial. It is drawn when
   the reader ARRIVES at it — Map → card → Timeline, a search row, a relation —
   through the same landing every other subject uses (goToSubject → reveal →
   Layers.landed), and planReveal never turns a dial up for one: landing on
   Kenya must not pour every minor state of Africa into the lane.
   ═══════════════════════════════════════════════════════════════════════════ */

/** A derived record, in the shape POLITIES rows have (the corpus reads these). */
function derivedRow(pid: string): any | null {
  const d = derivedPolity(pid);
  if (!d) return null;
  return {
    id: d.id, name: d.name, start: d.start, end: d.end, region: d.region,
    weight: [[d.start, 1], [d.end, 1]], from: [], to: [], note: '', derived: true,
  };
}

/** ARRIVAL. A derived record joins POLITIES the first time the reader lands on
 *  it, so the timeline's corpus — which is built from POLITIES — can draw it.
 *  At level 5 it stays out of every dial; Layers.landed is what draws it. */
export function admitPolity(id: string): boolean {
  if (!id.startsWith('polity:')) return false;
  const pid = id.slice(7);
  if (POLITIES.some((p: any) => p.id === pid)) return false;
  const row = derivedRow(pid);
  if (!row) return false;
  POLITIES.push(row);
  return true;
}

/* ═══════════════════════════════════════════════════════════════════════════
   CAN THIS THING ACTUALLY BE DRAWN? — the phantom-zoom guard.

   The founder: "if I search for something thats not shown its going to zoom on
   not existing piece. […] Make sure its impossible to zoom in on something that
   does not exist."

   The search corpus is the WHOLE corpus; the board is a subset of it. Cubism is
   a real, selectable, framable id whether or not "Arts & movements" is on the
   board — so choosing it used to move the window to 1875–1955 and land on a
   lane that is not there. The span was right and the screen was empty, which
   reads as a broken app rather than as a missing layer.

   The cure is not a warning, it is a RESOLUTION: before anything is framed, the
   id is resolved to the layer that would draw it, and that layer is asked the
   three questions that decide whether the mark reaches the canvas —

     is it ON THE BOARD?          Layers.has
     does its DETAIL DIAL ask for something this unimportant?   passesDetail

   planReveal() answers both as one verdict, and reveal() is the single
   operation that makes the verdict true. Framing is allowed only afterwards.

   NOTHING HERE GUESSES. The two questions are asked with the same functions
   timeline.ts asks them with (Layers.has / passesDetail), on the same numbers
   the renderer passes (a moment's `end` is 0, exactly as in the event
   stratum), so this file and the canvas cannot drift into disagreeing about
   whether something is on screen.
   ═══════════════════════════════════════════════════════════════════════════ */

// EVENTS only ever grows (initData, then setLanes), so a length check is a
// sufficient signature — the same trick subject.ts uses for its own index.
let _evIx: Map<string, any[]> | null = null;
let _evIxN = -1;
function eventById(id: string): any[] | null {
  if (_evIxN !== EVENTS.length) {
    _evIxN = EVENTS.length;
    _evIx = new Map();
    for (const e of EVENTS) { const k = evId(e); if (!_evIx.has(k)) _evIx.set(k, e); }
  }
  return _evIx!.get(id) || null;
}

/** The numbers the renderer's own gates are fed, for one selectable id. */
interface MarkFacts {
  own: string | null;      // the layer that OWNS it
  adopted: string[];       // layers that ALSO draw it, through `anchors`
  /** THE RANKED LANE LIST — every lane this subject belongs to, deduped.
   *  Curated lanes first, then derived region lanes; within a tier the owning
   *  lane leads its adopters. First is the main lane: the one a bare press of
   *  TIMELINE lands in when nothing is on the board and the reader has picked
   *  nothing. This is what the card's Timeline disclosure draws. */
  lanes: string[];
  lvl: number;
  type: string;
  start: number;
  end: number;             // 0 for a moment — what the event stratum passes
}

/** Rank a subject's lanes: curated membership first, then derived. A lane
 *  built from LANES (a hand-made list — Religion, Mozart, Czech history) says
 *  more about what a thing IS than the region × facet coordinate the model
 *  computes, so it leads. Within a tier the owning lane stays ahead of its
 *  adopters, which keeps planReveal's tie-break exactly what it always was. */
function rankLanes(own: string | null, adopted: string[]): string[] {
  const out: string[] = [];
  for (const c of [own, ...adopted]) if (c && !out.includes(c) && layerDef(c)) out.push(c);
  const curated = (lid: string) => {
    const d = layerDef(lid)!;
    return d.facet === 'all' && d.subject !== 'CO';        // deep time is derived, not curated
  };
  return [...out.filter(curated), ...out.filter(l => !curated(l))];
}

/** The lanes that adopt an id through `anchors` (an own lane among them). */
function anchorLanes(id: string): string[] {
  const out: string[] = [];
  for (const d of _defs!) if (d.anchors && d.anchors.indexOf(id) >= 0) out.push(d.id);
  return out;
}
/** …and the lanes it has been asked into as a guest. */
const extraLanes = (id: string): string[] => [...anchorLanes(id), ...guestLanes(id)];

function factsOf(id: string): MarkFacts | null {
  layerDefs();
  if (id.startsWith('polity:')) {
    const p = POLITIES.find((x: any) => x.id === id.slice(7)) || derivedRow(id.slice(7));
    if (!p) return null;
    const band = p.region === 'AF' ? 'ME' : p.region;
    const own = layerIdFor(band, 'power', 'polity');
    const adopted = extraLanes(id);
    return {
      own, adopted, lanes: rankLanes(own, adopted),
      lvl: polityLvl(p), type: 'polity', start: p.start, end: p.end,
    };
  }
  if (id.startsWith('spread:')) {
    const s = REL.spreads.find(x => x.id === id.slice(7));
    if (!s) return null;
    const fp = s.footprint && s.footprint.length ? s.footprint[0] : null;
    const band = fp ? regionOf(fp.lat, fp.lon) : null;
    if (!band) return null;                    // no footprint, no band, no lane
    const own = layerIdFor(band, SPREADCAT[s.kind] || 'society', 'spread');
    const adopted = extraLanes(id);
    return {
      own, adopted, lanes: rankLanes(own, adopted),
      lvl: lvlOfWeight(peakOf(s.weight)), type: 'spread', start: s.start, end: s.end,
    };
  }
  // A BELIEF STREAM LIVES IN A CURATED LANE. It carries no band and no
  // coordinate, so the derived region × facet axis cannot place it — but it
  // has a start, an end and a weight curve, which is everything a spread has,
  // and the corpus that holds it says which shelf it is from: the religion
  // system's streams belong to the Religion lane, the ideology system's to
  // Political ideologies. The founder, on "beliefs can't be drawn": "We know
  // from when it started and can draw a Lane of Religions!" This branch is
  // what turns planReveal's `never` into an answer for all 61 streams; it
  // used to fall through to eventById below and miss.
  if (id.startsWith('belief:')) {
    const sid = id.slice(7);
    for (const sys of (BELIEFS.systems || [])) for (const st of (sys.streams || [])) {
      if (st.id !== sid) continue;
      const lane = sys.id === 'ideology' ? 'pi' : 'rl';
      const own = layerDef(lane) ? lane : null;
      const adopted = extraLanes(id);
      return {
        own, adopted, lanes: rankLanes(own, adopted),
        lvl: lvlOfWeight(peakOf(st.weight)), type: 'belief',
        // the end the card claims: a division is not a death (subject.ts)
        start: st.start, end: beliefLifeEnd(st.id),
      };
    }
    return null;
  }
  const e = eventById(id);
  if (!e) return null;                         // anything else the timeline never draws
  const adopted = e[1] ? extraLanes(id) : anchorLanes(id);   // a moment cannot be a guest
  const own = layerIdOfEvent(e);
  return {
    own, adopted, lanes: rankLanes(own, adopted),
    lvl: e[4] || 3, type: e[7] || (e[1] ? 'episode' : 'moment'),
    start: e[0], end: e[1] || 0,
  };
}

/* ── the reader's lane pick ──────────────────────────────────────────────────
   THE MARKED ROW IN THE CARD'S TIMELINE DISCLOSURE. A subject can belong to
   several lanes; the pick is the reader saying which one the subject means to
   them, and from then on planReveal answers for THAT lane — so "view in
   Timeline" lands where the marked row says it will.

   SESSION STATE, DELIBERATELY NOT PERSISTED. The board is the durable
   arrangement and it already survives (tl.layers.v1); the pick is only ever a
   choice AMONG lanes that are on it, and a pick whose lane has left the board
   is simply ignored — removing the lane is the undo, exactly as it is for a
   reveal. Nothing here re-adds a lane nobody asked for. */
const LANE_PICK = new Map<string, string>();
export function pickLane(id: string, laneId: string) { LANE_PICK.set(id, laneId); }
export function pickedLane(id: string): string | null { return LANE_PICK.get(id) ?? null; }

/** The ranked lanes a subject belongs to, named — what the card's Timeline
 *  disclosure draws. Empty for anything the timeline can never draw. */
export function lanesOf(id: string): { id: string; name: string }[] {
  const f = factsOf(id);
  if (!f) return [];
  return f.lanes.map(l => ({ id: l, name: layerDef(l)?.name ?? l }));
}

/** The lowest detail step at or above `from` that lets this mark through. */
function detailFor(f: MarkFacts, kind: LayerKind, from: Detail): Detail {
  for (let d = from; d <= 2; d++) {
    if (passesDetail(d as Detail, kind, f.lvl, f.type, f.start, f.end)) return d as Detail;
  }
  return 2;                                    // `detailed` is "everything we hold" — it always passes
}

/**
 * What stands between this id and the canvas. The per-lane eye is gone, but a
 * FOLDED GROUP is a real "on the board, not drawn" state, and that is `show`:
 * reveal() opens the lane temporarily where it stands. `add` is a lane that is
 * not on the board at all; reveal() puts it in its natural place, temporarily.
 */
export type RevealNeed = 'ready' | 'add' | 'show' | 'detail' | 'never';

export interface RevealPlan {
  need: RevealNeed;
  layer: string | null;          // the layer to act on
  layerName: string | null;
  detail: Detail | null;         // the dial reveal() will set, when it has to raise one
  detailWord: string | null;     // that dial, spelled the way the panel spells it
  why: string | null;            // set only for `never`: what kind of thing this is
  /** the subject planned for — set on polity plans, so reveal() can admit a derived record */
  id?: string;
}

/**
 * WHAT WOULD IT TAKE TO SEE THIS? Read-only — it decides, it never acts.
 *
 * A mark can have more than one candidate lane: Mozart's lifespan is banded MU
 * and ADOPTED by the Mozart study, the big wars sit in a region's Wars facet and
 * are adopted by its Essentials. The candidates are factsOf's ranked lane list.
 *
 * THE READER'S PICK WINS. The card's Timeline disclosure lets a reader say
 * which lane a subject means to them (pickLane); while that lane is on the
 * board, this answers for it and nothing else — ready when it draws the mark,
 * a dial raise when it does not — so the marked row and the landing can never
 * disagree. A pick whose lane has left the board is ignored, not obeyed:
 * removing the lane is the undo, and a stale pick must never re-add one.
 *
 * Otherwise: if any candidate already draws it, the answer is `ready` and
 * nothing is touched — a reader who has Europe · Essentials open should not
 * have Europe · Wars added underneath them for a mark that is already on their
 * screen. Failing that the CHEAPEST candidate wins, in the order of how much
 * of the reader's arrangement it disturbs: raising a dial < adding a lane.
 * Ties go to the first in rank, which is the owning layer for everything that
 * has one — where the mark actually belongs.
 */
export function planReveal(id: string): RevealPlan {
  // THIS FILE DOES NOT KNOW ABOUT THE CANVAS, and it certainly does not know
  // about the OTHER canvases. `why` used to answer a belief stream with "the
  // Beliefs view draws these", which was a routing hint smuggled into the layer
  // model — and it is no longer needed anywhere: the selection card carries a
  // live Beliefs cell in its destination row for exactly these ids, which is a
  // button rather than a sentence about a button. One verdict for everything
  // the timeline cannot draw, and it is the true one.
  const none: RevealPlan = {
    need: 'never', layer: null, layerName: null, detail: null, detailWord: null,
    why: 'not drawn on this timeline',
  };
  const f = factsOf(id);
  if (!f || !f.lanes.length) return none;

  // A QUIET POLITY (see "RELEVANCE DECIDES THE BOARD") is drawn by landing on
  // it, never by a dial: only its lane has to be on the board and open.
  if (f.type === 'polity' && f.lvl >= 5) {
    const lane = f.lanes[0];
    const def = layerDef(lane);
    if (!def) return none;
    const on = Layers.has(lane);
    return {
      need: on && Layers.visible(lane) ? 'ready' : on ? 'show' : 'add',
      layer: lane, layerName: def.name, detail: null, detailWord: null, why: null, id,
    };
  }

  const pick = LANE_PICK.get(id);
  if (pick && f.lanes.includes(pick) && Layers.has(pick)) {
    const def = layerDef(pick);
    if (def) {
      const drawn = Layers.visible(pick);
      if (drawn && passesDetail(Layers.detail(pick), def.kind, f.lvl, f.type, f.start, f.end)) {
        return { need: 'ready', layer: pick, layerName: def.name, detail: null, detailWord: null, why: null };
      }
      const want = detailFor(f, def.kind, Layers.detail(pick));
      const raises = want !== Layers.detail(pick);
      return {
        need: drawn ? 'detail' : 'show', layer: pick, layerName: def.name,
        detail: raises ? want : null, detailWord: raises ? DETAIL_WORDS[want] : null, why: null,
      };
    }
  }

  const cands = f.lanes;
  // already drawn by one of them? then there is nothing to do.
  for (const c of cands) {
    const def = layerDef(c); if (!def) continue;
    if (Layers.visible(c)
      && passesDetail(Layers.detail(c), def.kind, f.lvl, f.type, f.start, f.end)) {
      return { need: 'ready', layer: c, layerName: def.name, detail: null, detailWord: null, why: null };
    }
  }

  let best: RevealPlan | null = null;
  let bestCost = 99;
  for (const c of cands) {
    const def = layerDef(c); if (!def) continue;
    const on = Layers.has(c);
    const drawn = on && Layers.visible(c);       // on the board but folded away is not drawn
    const cur = Layers.detail(c);                 // a layer off the board still remembers its dial
    const want = detailFor(f, def.kind, cur);
    const raises = want !== cur;
    // a folded lane costs the same as a dial: it is already the reader's, it
    // only has to be opened (temporarily) where it already stands
    const cost = on ? 1 : 2;
    if (cost >= bestCost) continue;
    bestCost = cost;
    best = {
      need: drawn ? 'detail' : on ? 'show' : 'add',
      layer: c, layerName: def.name,
      detail: raises ? want : null,
      detailWord: raises ? DETAIL_WORDS[want] : null,
      why: null,
    };
  }
  return best || none;
}

/**
 * MAKE THE VERDICT TRUE. One emit, whatever it took: adding a lane and raising
 * its dial in two emits would rebuild the panel twice and hand the slew limiter
 * two separate relayouts for one gesture.
 *
 * Returns whether the board actually MOVED, which is the only thing the caller
 * still needs to know — a `ready` plan touches nothing, and a caller that
 * changed nothing has nothing to announce. A `never` plan never reaches here:
 * the caller checks `plan.need` before framing anything, and this returns false
 * for one anyway.
 *
 * THERE IS NO UNDO. The founder: "get rid of the undo - you can just remove the
 * lane if you like." Removing a lane is one click on its × in the layer panel,
 * which is the same gesture whether the lane arrived by hand or by a reveal — a
 * second, differently-shaped reversal that only exists for twelve seconds after
 * one particular way of adding was one mechanism too many.
 */
export function reveal(plan: RevealPlan): boolean {
  if (plan.need === 'never' || !plan.layer) return false;
  if (plan.id) admitPolity(plan.id);           // a derived record joins the corpus on arrival
  const id = plan.layer;
  let touched = false;
  // "No new lanes for things that have a home on the board. If the home lane is
  // not on the board, it appears in its natural place (its region block or its
  // theme group, opening that group with just this lane) as a temporary lane."
  // — the build spec, pick A. It used to be appended at the END of the board.
  if (!Layers.has(id)) {
    insertAtHome(id);
    Layers.temp.set(id, 'add');
    // a lane opened for now opens at normal, whatever dial it last had
    Layers.det[id] = 1;
    touched = true;
  } else if (!Layers.visible(id)) {
    Layers.temp.set(id, 'show');                 // its folded group opens with just this lane
    touched = true;
  }
  if (plan.detail !== null && Layers.det[id] !== plan.detail) { Layers.det[id] = plan.detail; touched = true; }
  if (touched) Layers.emit();
  return touched;
}

const REGION_KEYS = REGIONS.map(r => r[0]);
const FACET_ORDER = ['ess', 'pol', 'war', 'sci', 'art'];

/** The group a lane would naturally live in, if the board has it. */
function homeGroup(id: string): GNode | null {
  const th = THEME_OF[id]; if (!th) return null;
  const name = THEMES.find(t => t.id === th)?.name;
  const gs = Layers.root.filter((n): n is GNode => n.t === 'G');
  return gs.find(g => g.id === th) || gs.find(g => g.name === name) || null;
}

/**
 * WHERE A LANE THAT IS NOT ON THE BOARD GOES. Three homes, tried in order:
 *   · deep time leads the board;
 *   · a region facet joins its REGION BLOCK — after its own region's lanes, in
 *     facet order — or, when the region has none on the board, before the
 *     first lane of a region that comes after it;
 *   · a curated lane joins its THEME GROUP's lanes (folded or not — a folded
 *     group then opens with just this lane, because the lane is temporary).
 * Anything with no home left is appended, which is what every lane used to get.
 */
function insertAtHome(id: string) {
  const d = layerDef(id);
  const root = Layers.root;
  if (!d) { root.push({ t: 'L', id }); return; }
  if (id === 'deep') { root.unshift({ t: 'L', id }); return; }
  const ri = REGION_KEYS.indexOf(d.subject);
  if (ri >= 0 && d.facet !== 'all') {
    const regionOfNode = (n: TNode) => {
      if (n.t !== 'L') return -1;
      const nd = layerDef(n.id);
      return nd && nd.facet !== 'all' ? REGION_KEYS.indexOf(nd.subject) : -1;
    };
    let at = -1;
    root.forEach((n, i) => {
      if (regionOfNode(n) !== ri) return;
      const nf = FACET_ORDER.indexOf(layerDef((n as LNode).id)!.facet);
      if (nf <= FACET_ORDER.indexOf(d.facet)) at = i + 1;
      else if (at < 0) at = i;
    });
    if (at < 0) {
      const later = root.findIndex(n => regionOfNode(n) > ri || n.t === 'G');
      at = later < 0 ? root.length : later;
    }
    root.splice(at, 0, { t: 'L', id });
    return;
  }
  const g = homeGroup(id);
  if (g) { g.kids.push({ t: 'L', id }); return; }
  // no theme group on this board: before the first group, so the regions stay together
  const firstG = root.findIndex(n => n.t === 'G');
  root.splice(firstG < 0 ? root.length : firstG, 0, { t: 'L', id });
}

/** Every lane a reader can put on the board, by where it lives: deep time, each
 *  region's lanes, each theme's lanes, then whatever has no home. The "+ More
 *  lanes" list is drawn from this, so the list and insertAtHome agree. */
export function laneCatalogue(): { title: string; ids: string[] }[] {
  const defs = layerDefs().filter(d => d.subject !== 'OWN');
  const out: { title: string; ids: string[] }[] = [];
  const used = new Set<string>();
  const take = (title: string, ids: string[]) => {
    const left = ids.filter(id => !used.has(id) && _byId!.has(id));
    for (const id of left) used.add(id);
    if (left.length) out.push({ title, ids: left });
  };
  take('', ['deep']);
  for (const [k, name] of REGIONS) {
    take(name, defs.filter(d => d.subject === k && d.facet !== 'all')
      .sort((a, b) => FACET_ORDER.indexOf(a.facet) - FACET_ORDER.indexOf(b.facet)).map(d => d.id));
  }
  for (const th of THEMES) take(th.name, [...th.kids, ...defs.filter(d => THEME_OF[d.id] === th.id).map(d => d.id)]);
  take('More', defs.map(d => d.id));
  return out;
}

/* WHAT ELSE WAS THERE THEN. A landing on a polity brings its region's other
   states of the same years into its lane, so Amazon hunter-gatherers lands among
   Olmec, Maya, Moche and Tiwanaku rather than beside only the United States:
   those are level 3–5 and the rung a 2,000-year frame stands on draws only 1–2. */
const NEAR_CUR = 12, NEAR_MAX = 16;   // curated records first, then the map's own names
export function nearOf(id: string, lane: string | null): string[] {
  if (!lane || !id.startsWith('polity:')) return [];
  const d = layerDef(lane);
  const f = d && d.facet === 'pol' ? factsOf(id) : null;
  if (!d || !f) return [];
  const lo = f.start, hi = f.end, span = Math.max(1, hi - lo);
  const band = (r: string) => (r === 'AF' ? 'ME' : r);
  // overlapping the pick's years, and not a 50,000-year backdrop that overlaps everything
  const fits = (s: number, e: number) => e > lo && s < hi && e - s <= 3 * span;
  const ov = (s: number, e: number) => Math.min(hi, e) - Math.max(lo, s);
  const cur: { id: string; lvl: number; ov: number }[] = [];
  const names: string[] = [];
  for (const p of POLITIES as any[]) {
    if (p.derived || band(p.region) !== d.subject || 'polity:' + p.id === id || !fits(p.start, p.end)) continue;
    cur.push({ id: 'polity:' + p.id, lvl: polityLvl(p), ov: ov(p.start, p.end) });
    names.push(String(p.name).toLowerCase());
  }
  cur.sort((a, b) => a.lvl - b.lvl || b.ov - a.ov);
  const out = cur.slice(0, NEAR_CUR).map(c => c.id);
  // then the states only the map names (no curated record), one per name,
  // nearest the pick first: the map holds dozens of small ones per region
  const at = placeOf(describe(id));
  const far = (k: string) => {
    const q = at ? placeOf(describe(k)) : null;
    return at && q ? Math.hypot(q.lat - at.lat, q.lon - at.lon) : 999;
  };
  const der: { id: string; ov: number; d: number }[] = [];
  for (const k of relDir.keys()) {
    if (!k.startsWith('polity:') || k === id) continue;
    const dp = derivedPolity(k.slice(7));
    if (!dp || dp.kind !== 'state' || band(dp.region) !== d.subject || !fits(dp.start, dp.end)) continue;
    const w = dp.name.toLowerCase().replace(/[^a-z]+/g, ' ').trim().split(' ')[0] || '';
    if (w.length < 3 || names.some(n => n.includes(w))) continue;
    names.push(dp.name.toLowerCase());
    der.push({ id: k, ov: ov(dp.start, dp.end), d: far(k) });
  }
  der.sort((a, b) => a.d - b.d || b.ov - a.ov);
  return [...out, ...der.slice(0, NEAR_MAX - out.length).map(x => x.id)];
}
