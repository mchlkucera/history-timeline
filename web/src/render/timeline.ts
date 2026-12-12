/* eslint-disable @typescript-eslint/no-explicit-any */
// ================= ② ZOOMABLE TIMELINE =================
// The flagship projection. Two visual categories only, taken from the Connections
// vocabulary: SPREADS (anything with duration — era, polity, episode, life, movement)
// drawn as constant-height rectangles whose edges carry a per-item sharpness envelope,
// and EVENTS (moments) drawn as dots in their own stratum BELOW the spreads. Spreads
// pack into interval lanes biggest-first with no visual overlap — the founder's two
// old spreadsheets, live. One piecewise C1 scale (shared.ts tv/ty) runs the wheel from
// a decade to the Big Bang with no mode switch; the old log toggle is dead.
import {
  $, BELIEFS, EVENTS, POLITIES, canvasDpr, catColor, clamp, fmtRange, fmtSpan, fmtYear, fontUI,
  hideTip, reduceMotion, repaintOnFonts, showTip, tokens,
  tv, ty, VFULL, axisTicks, withA, hexHsl, varyColor, inkFor, clampV, clampDomain, mix, contrast,
  TimeStore, SelStore, evId, LANES, sharpnessOf,
  textW, ellipsize, clearTextCache, setText,
} from './shared';
import {
  REL, SPREADCAT, peakOf, lvlOfWeight, regionOf, relOf, dimAlpha, lit, renderRelatedPanel,
} from './relations';
import {
  bindPinch, slopFor, TAP_PAD, armSafariGestureGuard, refuseSafariGestures, coarsePointer,
} from './gesture';
import { FOLD } from './fold';
/* ONE MATCHER FOR THE WHOLE SEARCH. The canvas used to run its own raw
   substring test — name/tags/note for a spread, name/tags for a dot — while the
   dropdown ranked through search.ts. Two implementations of "does this word
   match" behind one box is two searches wearing one box, and the split had a
   visible edge: search.ts answers a YEAR ("1776" finds the things that started,
   ended or were alive then), a substring test cannot, so a year query filled the
   dropdown and lit nothing on the canvas while dimming everything else to 12%.
   queryMatch is the one answer now; this file asks it and reads it as a
   boolean, because the canvas dims, it does not rank. */
import { queryMatch } from './search';
import { SelCard } from './selcard';
import { registerInside, syncInside } from './inside';
import { drawThumb, onThumbsReady, thumbImage, thumbInfo } from './thumbs';
import {
  Layers, REGION_NAME, guestEntries, guestVer, layerDef, layerDefs, layerIdFor, layerIdOfEvent, lanesOf, passesDetail, pickedLane, polityLvl, regionName, shortName,
  type Detail, type GNode,
} from './layers';
import { beliefLifeEnd } from './subject';
import { regionOn, subscribeRegions } from './regions';
import { mountRegionBar } from './regionbar';
/** A region group's name in the gutter (layers.ts REGION_NAME) → its filter key. */
/** One row of the arrangement as laneDefs() hands it to layout(). */
type LaneDef = {
  key: string; label: string; si: number | null; kind: 'group' | 'region' | 'movements' | 'person';
  isCur: boolean; isRegion: boolean; dying?: boolean; layerId: string | null;
  detail: Detail; hidden: boolean; grp: GNode | null; fold: string; temp: boolean;
};
/** Sheet px painted above and below the window (see THE SHEET AND THE PAINT). */
const PAINT_OVERSCAN = 240;
const REGION_KEY_OF: Record<string, string> = Object.fromEntries(
  Object.entries(REGION_NAME).filter(([k]) => k !== 'CO').map(([k, n]) => [n, k]));
import {
  kidsOf, isKidOf, ensureKidSubject, layoutPocket, paintPocket, paintPocketShell, paintGlyph, loadChildren, pocketYears, clearPocketPlans,
  type PocketGeom, type Kid,
} from './pocket';

// ── projections of this state ───────────────────────────────────────────────
// The Timeline group is ONE instrument shown two ways. vertical.ts reads d0/d1, log,
// lens, off and q off THIS object rather than copying them, and the shared controls
// (#lensRow, #catRow) are bound here exactly once. So anything that WRITES that state
// has to repaint whichever projection is currently on screen — that is what paint() is
// for, and every state-changing handler below calls it instead of render().
const PROJECTIONS: Array<() => void> = [];
const REVEALS: Array<(bandKey: string) => void> = [];
// The layer panel subscribes here. It is handed the finished layout — drawn
// geometry, not target geometry — once per painted frame.
const LAYOUTS: Array<(lay: Layout) => void> = [];

// A spread in the lane corpus. `row` is its PERMANENT lane index within its band,
// assigned once per corpus from the canonical importance-first order, so zoom can
// never reshuffle: lane 0 goes to Rome and the defining eras by construction.
interface SpreadItem {
  id: string; name: string; start: number; end: number;
  cat: string; type: string; lvl: number; sharpness: number;
  note: string; tags: string; peak: number; row: number;
  ev: any[] | null;
  // the item's extent in v-space, computed ONCE with the corpus. Occupancy is
  // decided in v against the latched window, so this is on the hot path of
  // every frame and there is no reason to keep paying tv() for it.
  v0: number; v1: number;
}
interface LSpread {
  it: SpreadItem; row: number; x0: number; x1: number; lodA: number; isMatch: boolean;
  /** §6 round 2: lifted onto a HEADER ROW of its own (its pocket's) — drawn by
   *  the pocket painter as the object's head, never by the row loop. */
  head?: boolean;
}
/* `x0` is LIVE (where the dot is drawn this frame); `xp` is the LATCHED x the
   packer and the label plan were both decided against. A label is stored as the
   plan left it — text, font, and `dx`, its left edge IN LATCHED SPACE — and rides
   its dot at paint time by the one offset (x0 − xp). That is what keeps event
   labels bit-frozen between rungs while the dots slide under the wheel. */
interface LEvent {
  ev: any[]; id: string; x0: number; xp: number; row: number; lodA: number;
  mode: 'above' | 'right' | 'left' | 'none'; labelW: number; text: string; font: string; dx: number;
  isMatch: boolean; slot: EvPackSlot;
}
interface LaneLayout {
  key: string; label: string; si: number | null; isCur: boolean;
  // ── the layer this band draws ──────────────────────────────────────────────
  // `key` is the LAYER ID ('eu-sci'), or 'g:<groupId>' for a group's header
  // strip. Everything keyed by lane key elsewhere in this file — _dh,
  // expanded, dying — is therefore keyed by layer, which is what makes a
  // reorder move a band's followed height along with it.
  layerId: string | null; detail: Detail; grp: GNode | null; isGroupHead: boolean;
  // a FOLDED group's head reads what it folds away ("Music · Art · Literature");
  // '' for an open group and for every band. `temp`: a lane a landing opened
  // for now — hatched until the reader keeps or dismisses it.
  fold: string; temp: boolean;
  spreads: LSpread[]; events: LEvent[];
  ns: number; ne: number; more: number; exp: boolean;
  isRegion: boolean; era: LSpread[]; eraRow: number; eraOut: string[];
  top: number; h: number; evTop: number;
  // ── continuous geometry, one entry per PERMANENT row in permanent order ──
  // rowH is what is DRAWN this frame (slew-limited); rowG is what the content
  // ASKS for (0..1, the row's max LOD alpha). render() divides the two to know
  // how far a row is from where it is going, and fades it by exactly that much.
  rowY: number[]; rowH: number[]; rowG: number[];
  evY: number[]; evH: number[]; evG: number[];
  headH: number; gapH: number; dying: boolean;
  // §6 X: the pockets hanging under this band's blocks — the open one, and one
  // still folding away. `y` is below the block's row, relative to top + headH.
  pockets: LPocket[];
  // §6 round 2: the blocks standing on a header row of their own (see _hd)
  heads: LSpread[];
  // SPEC-2 E: first lane of a region group (it carries the group's name), and
  // a lane whose NEXT lane is in the same group (no rule between the two)
  gFirst: boolean; gCont: boolean;
}
/** Does this lane draw a mark (bar, moment, pocket, header bar) with this id? */
function laneHolds(L: LaneLayout, id: string): boolean {
  return L.spreads.some(s => s.it.id === id) || L.events.some(e => e.id === id)
    || L.pockets.some(p => p.id === id) || L.heads.some(s => s.it.id === id) || L.era.some(s => s.it.id === id);
}
/** A pocket as the panel and the painter see it: drawn height `h`, target `hT`. */
export interface LPocket {
  id: string; row: number; y: number; h: number; hT: number; geom: PocketGeom;
  cat: string; start: number; end: number; kind: string; about: string; name: string;
  /** the whole object's top — its header bar's top edge — on the same axis as
   *  `y` — and the header bar's height */
  yHead: number; hHead: number;
}
interface Layout {
  lanes: LaneLayout[]; H: number; G: number; Wp: number;
  sel: string | null; rels: Map<string, { w: number; kind: string }> | null; q: string;
  anim: boolean;                 // something is still converging — paint again next frame
}

/* ── CONTINUITY: HEIGHT AS A FUNCTION OF ZOOM ─────────────────────────────────

   The founder, on the old layout: "Right now it jumps the height on zooms,
   movements, we need a smoother way… Google earth smoothness. Just slowly,
   smoothing, discovering new ones without jumps in layout."

   The jumps had three sources and every one of them was a DISCRETE decision
   dressed as a continuous gesture: an item crossing its LOD threshold popped a
   whole 24px row into existence; panning culled an item out of the window and
   its row collapsed; the global height-budget trim redistributed rows in whole
   steps. None of that is fixable with an animation timer chasing a discrete
   layout — the layout itself has to be continuous.

   So: A ROW'S HEIGHT IS rowPitch × THE MAX LOD ALPHA OF ITS VISIBLE CONTENT.
   Every item already had a continuous alpha (alphaFor's fade ramp, now a
   smoothstep so the derivative is continuous too). An item fading in 0→1 grows
   its row 0→24px in lockstep with its own fade; zooming out closes the row the
   same way; a band's height is the sum of its rows plus its furniture. Nothing
   to ease, nothing to time, perfectly reversible: the same window always gives
   the same height.

   THREE THINGS GUARD IT.

   1. THE SOFT PAN WINDOW. Culling is against a window padded by 30% on each
      side, and the window alpha ramps 0→1 across that pad. The ramp lives
      ENTIRELY OFF-SCREEN: anything whose extent touches the viewport at all is
      window-alpha 1, so a spread crossing the whole screen can never dim from
      pan maths and the viewport edges never look permanently faded. Leaving the
      screen shrinks a row instead of deleting it.

   2. THE SLEW-RATE LIMITER. The continuous function defines the TARGET; the
      limiter bounds how fast the drawn height may converge on it — 2.5px per
      frame for any single row, 2.2px per frame for a whole band. That one clamp
      catches every remaining source of a jump, enumerated or not: a flick pan
      that blows through the pad in two frames, a preset teleport, a lane toggle,
      a rung crossing, a search that re-ranks the corpus. It is NOT an easing
      curve — there is no timer and no duration. When the input is idle the drawn
      height equals the target exactly, so nothing breathes.

   3. THERE IS NO TRIM LEFT TO OSCILLATE. This slot used to describe a hysteresis
      band around the global height budget. The budget is gone — see the long note
      where `budgetOf` used to live — because it was the mechanism that deleted
      marks on the way IN. A band's height is now its content's demand and nothing
      else, so there is no cap to chatter against and no third guard to keep.

   Together they replace the 180ms discrete-moment ease that was on the table:
   ONE mechanism, not two, and it covers cases an enumerated ease would miss. */
/* ── AND WHAT REPLACED IT: THE ZOOM LADDER ───────────────────────────────────

   The note above is the history. The founder reviewed three prototypes of the
   zoom and picked B: "Add in the zoom stepping that enlarges rectangles.
   include more then 5 steps."

   So the ZOOM is no longer a continuous layout input. It is a LADDER of 26
   rungs, geometric in v-space (shared.ts's one piecewise scale, which is
   literally years for the last ten thousand of them and log-of-years-ago before
   that), each rung about 1.456× the next. Standing on a rung fixes TWO things at
   once, and they are the two the old continuous ramp used to smear:

     · WHAT IS VISIBLE — one importance tier, 1..5, a hard gate. The old
       alphaFor() ramp faded a level in across a 1.6× band of spans, which is
       what made every wheel notch a layout event.
     · HOW BIG THE MARKS ARE — a pitch multiplier on the row height, the
       rectangle heights and the label sizes, 0.60 at the Big Bang to 2.27 at a
       few years. Zoomed out: many slim rows. Zoomed in: fewer, fatter, readable
       ones. TIER_H is scaled WHOLE, so the importance ratios inside a step are
       exactly the ratios outside it.

   WHY 26 AND NOT 13. The founder, zoomed in: "Add more enlargement steps on
   zoom, when I zoom in it looks squashed." A 2.12× rung is a big thing to cross
   — a fifth of a wheel flick lands you a whole tier and a whole pitch away — so
   the ladder was HALVED IN STRIDE rather than lengthened at one end: every one
   of the old thirteen doors is still a door (so a tier still opens at exactly
   the v-span it always did), with a new rung interposed between each pair, one
   more above the old top (the old `deep time` rung spanned 70000..VFULL=151522,
   which is a full rung's worth on its own) and one more below the old bottom
   (zoomBy clamps the v-span at 8, so 12..18 was likewise a whole unused rung).
   Twice as many crossings per gesture, each moving half as far: the same total
   travel, delivered in smaller pieces, which is what "less jumpy" means. The
   hysteresis below is re-sized to match.

   BETWEEN RUNGS THE LAYOUT IS BIT-FROZEN. Wheeling inside a rung moves the
   marks along x and changes nothing else: not a height, not a visibility, not
   a trim, not a label. That is not an aspiration, it is arithmetic — every
   layout input is either a constant of the rung or a function of the LATCHED
   WINDOW (see _lwV0 below), and neither moves while the span does.

   CROSSING a rung is ONE eased settle of SETTLE_MS, riding the same slew
   limiter as everything else, and each threshold carries ±HYST of hysteresis so
   wheeling back and forth over a boundary cannot chatter between two layouts.

   THE STEP IS A FUNCTION OF THE V-SPAN, NOT THE YEAR SPAN. Panning is a
   translation in v and preserves the v-span exactly; it does NOT preserve the
   year span, because ty() is nonlinear past the seam — a pan in deep time can
   double the years on screen without changing the zoom at all. Reading the
   ladder in v is what makes "pan never changes the step" true by construction
   rather than by luck. */
interface ZStep {
  v: number;                // enter this rung when the v-span falls to or below this
  tier: number;             // importance visible here, 1..5 (before the layer's detail offset)
  pitch: number;            // multiplier on row pitch, rectangle height and label size
  air: number;              // multiplier on the whitespace BETWEEN BANDS (see the note below)
  ev: number;               // how many rows the event stratum may open
  name: string;             // what this rung is, in words
}
/* ── THE THIRD THING A RUNG FIXES: HOW MUCH AIR THERE IS ─────────────────────

   The founder, zoomed in: "When I am zooming and rectangles are getting bigger
   so should whitespace — it looks very crowded upon zoom now."

   He is describing a real arithmetic hole. `pitch` scaled the MARKS (TIER_H, the
   dot radius, the label size) and the ROW PITCH, so the gutter INSIDE a row grew
   with them. Everything BETWEEN the marks was a bare constant: the pad above a
   band's first row (HEAD_PAD), the separation between the spread stratum and the
   event stratum (GAP_H), the pad under a band's last mark (GAP_H again) and
   therefore the whole distance from one band's last rectangle to the next band's
   first one, which sat at a flat 14px whether the rectangles either side of it
   were 12px tall or 32px tall. Measured on the default arrangement, the gap
   between two bands was 14px at EVERY one of the thirteen rungs.

   So a rung fixes a third number, and it is deliberately NOT `pitch`.

   ── AND WHY THE EXPONENT WAS RE-DERIVED ─────────────────────────────────────
   The first answer was ONE number for all whitespace, running AHEAD of pitch
   (roughly pitch^1.75: marks 1.62×, air 2.28× at the closest rung), on the
   argument that ink area grows as the square of a linear scale while gaps grow
   linearly. That argument was made when a lane's height was effectively FIXED —
   the global height budget clamped the plot to one viewport, so the only way to
   buy breathing room was to spend it on gaps. With the budget gone (see the note
   where `budgetOf` used to be) the picture is free to grow, and the founder's
   next word on it was the opposite complaint: "when I zoom in it looks squashed."

   Squashed is what pitch^1.75 produces once you look at where the air lands. A
   row's pitch is the MARK plus a GUTTER (SP_PITCH = 20 + 4). At air 2.28 the
   gutter is 9.1px of a 41.5px row — 22% of the row is nothing, against 16.7% at
   the reference. The rectangle got 1.62× taller and its row got 1.73× taller, so
   the mark's SHARE of its own row FELL as the reader zoomed in. That is the
   squash, and it is arithmetic, not taste.

   The two gaps are therefore split, because they are doing different jobs:

     · THE GUTTER INSIDE A ROW is not a separator between two ideas, it is the
       leading of a line of type — and leading is the standard case of a gap that
       must grow SUB-linearly: a 12px face wants 1.5× line height, a 48px face
       wants 1.2×. So it goes as sqrt(pitch). At the closest rung the mark takes
       88% of its row instead of 78%, and it takes MORE of it the further in you
       go, which is the direction "enlarge the rectangles" actually points.
     · THE WHITESPACE BETWEEN BANDS — HEAD_PAD, GRP_H, GAP_H — is a separator
       between subjects, and it should scale with the thing it separates, with a
       little ahead for the area argument, which is real but much weaker than
       ^1.75 made it: pitch^1.25. That is `air`, the number in this table.

   BELOW THE REFERENCE air is left exactly on the hand-tuned trail it was on
   (0.805 → 1.00, linear), because slim rows and many of them is the whole point
   out there and the founder has already signed off on how deep time looks.

   At `an era` — pitch 1.00, air 1.00 — the geometry is still bit-identical to
   what it was before any of this existed, so that rung stays the reference every
   other number in this file was tuned against. */
const STEPS: ZStep[] = [
  { v: Infinity, tier: 1, pitch: 0.60, air: 0.805, ev: 1, name: 'all of time' },
  { v: 103000, tier: 1, pitch: 0.64, air: 0.820, ev: 1, name: 'deep time' },
  { v: 70000, tier: 1, pitch: 0.68, air: 0.850, ev: 1, name: 'the ice' },
  { v: 48000, tier: 1, pitch: 0.71, air: 0.865, ev: 1, name: 'the last glaciation' },
  { v: 33000, tier: 2, pitch: 0.74, air: 0.880, ev: 2, name: 'prehistory' },
  { v: 22600, tier: 2, pitch: 0.77, air: 0.895, ev: 2, name: 'the first peoples' },
  { v: 15500, tier: 2, pitch: 0.80, air: 0.910, ev: 2, name: 'civilisations' },
  { v: 10600, tier: 2, pitch: 0.83, air: 0.925, ev: 2, name: 'the first cities' },
  { v: 7200, tier: 2, pitch: 0.87, air: 0.940, ev: 2, name: 'the long ages' },
  { v: 4900, tier: 2, pitch: 0.90, air: 0.955, ev: 2, name: 'millennia' },
  { v: 3400, tier: 3, pitch: 0.94, air: 0.970, ev: 3, name: 'an age' },
  { v: 2320, tier: 3, pitch: 0.97, air: 0.985, ev: 3, name: 'ages' },
  { v: 1600, tier: 3, pitch: 1.00, air: 1.000, ev: 3, name: 'an era' },
  { v: 1100, tier: 3, pitch: 1.065, air: 1.08, ev: 3, name: 'the long centuries' },
  { v: 760, tier: 4, pitch: 1.13, air: 1.17, ev: 3, name: 'centuries' },
  { v: 520, tier: 4, pitch: 1.21, air: 1.27, ev: 3, name: 'half a millennium' },
  { v: 360, tier: 4, pitch: 1.29, air: 1.38, ev: 4, name: 'a century' },
  { v: 247, tier: 4, pitch: 1.37, air: 1.48, ev: 4, name: 'three lifetimes' },
  { v: 170, tier: 5, pitch: 1.46, air: 1.60, ev: 4, name: 'a lifetime' },
  { v: 116, tier: 5, pitch: 1.55, air: 1.73, ev: 4, name: 'two generations' },
  { v: 80, tier: 5, pitch: 1.66, air: 1.88, ev: 4, name: 'a generation' },
  { v: 55, tier: 5, pitch: 1.76, air: 2.03, ev: 4, name: 'half a lifetime' },
  { v: 38, tier: 5, pitch: 1.88, air: 2.20, ev: 5, name: 'a career' },
  { v: 26, tier: 5, pitch: 2.00, air: 2.38, ev: 5, name: 'a quarter century' },
  { v: 18, tier: 5, pitch: 2.13, air: 2.57, ev: 5, name: 'a decade' },
  { v: 12, tier: 5, pitch: 2.27, air: 2.79, ev: 5, name: 'a few years' },
];
// The dead band at every threshold: enter the next rung at (1−HYST)× its door,
// leave it again only at (1+HYST)×. It used to be nine percent each way against
// a 2.12× rung; the rung is 1.456× now, so the same PROPORTION of a rung is
// 0.09 × ln(1.456)/ln(2.12) = 0.045. A wheel parked on a boundary still cannot
// oscillate, and a deliberate reversal still costs about a fifth of a rung.
const HYST = 0.045;
// One settle, and the same one whichever way the ladder is climbed.
const SETTLE_MS = 230;
/** ONE CLOCK FOR EVERY FOLD: a group, a region, a lane, a pocket, a lane added
 *  or removed. Eased out, so the board answers the click on the next frame;
 *  the walking pace (SLEW_LANE) took 0.8-3.5 s to close a tall band. */
export const FOLD_MS = 180;
/* HOW WIDE THE LIMITER OPENS FOR A SETTLE, and why it opens at all.
   The limiter's ordinary caps — 2.2px a frame for a band, 2.5 for a row — are
   sized for things with NO clock of their own: a pan, a lane toggle, a preset
   teleport, a search that re-ranks the corpus. Those have to be WALKED, because
   nothing else is timing them. A settle is timed: an eased ramp of known length
   between two known geometries. Holding it to the walking pace does not make it
   gentler, it makes it LONG — measured on the production build, the ordinary
   caps left a 2.2px/frame TAIL after the settle clock had run out and stretched
   the two tier-opening crossings to 678 and 680ms. That is no longer part of the
   gesture, which was the whole point of having a settle.

   So during a settle the cap is DERIVED rather than fixed: exactly the peak
   velocity of the eased path this particular band has to travel, and never less
   than the walking pace. A smoothstep's peak is 1.5× its average, and the little
   over that is headroom for a frame that arrives late. The result is a cap that
   is as wide as the settle needs and not one pixel wider — a one-row crossing
   still moves at the walking pace, because that is all a one-row crossing needs
   — and, because the path it is following starts and ends at rest, what the eye
   gets at the wide end is a fast movement rather than a jump. */
const SETTLE_PEAK = 1.6;
const PAD_FRAC = 0.30;      // soft window around the LATCHED window, each side
const SLEW_ROW = 2.5;       // px/frame a single row's drawn height may move
const SLEW_LANE = 2.2;      // px/frame a whole band's drawn height may move
const SETTLE = 0.05;        // closer than this and the follower snaps — idle ⇒ drawn === target
/** A picked mark is ringed twice over this long once it is on screen (flashMark). */
const FLASH_MS = 1100;
const IDLE_MS = 400;        // a gap this long is a new look, not a gesture: snap, don't ramp
const LAB_G0 = 0.60, LAB_G1 = 0.85;    // a row's text fades in between 60% and 85% grown
const HIT_FLOOR = 0.34;     // below this a row is drawn but NOT hoverable (see hitAt)
/* ── NO BAND HEADER ON THE CANVAS ANY MORE ───────────────────────────────────

   The band name used to be painted at x=20 inside a 118px left gutter, and the
   gutter existed to hold it. The LAYER PANEL is that label now: its row sits at
   the band's own y, at the band's own height, so the name is beside the lane
   rather than inside it. Painting it twice would be two labels for one band.

   What is left of it is therefore a PAD — the breathing space between a
   band's separator rule and its first row of marks. But it still has to be a
   HEIGHT, not a constant, for two reasons the old comment already gave: a lane
   being switched off walks its header to zero along with its rows, and a band
   with nothing in it at this zoom must not collapse to a hairline, because its
   panel row has to stay big enough to hold a name and an eye. So the target is
   MIN_LANE_H when the band is empty and HEAD_PAD when it has content, and it
   crosses between them CONTINUOUSLY with the first row's growth. */
/* EVERY NUMBER FROM HERE TO GAP_H IS QUOTED AT air = 1, i.e. at the `an era`
   rung, and is multiplied by the rung's air wherever it is used. MIN_LANE_H is
   the one exception and it is not decoration: it is the height a panel row needs
   to hold a name and an eye, which is what makes "hide this layer" reversible,
   so it is a FLOOR in real pixels and does not move with the zoom. */
const HEAD_PAD = 6;         // pad above the first row of a band that has content, at air 1
// SPEC-2 E · TWO LEVELS. The first lane of a group ("Europe") carries the
// group's name at its first row of marks, and the lane's own name ("Essentials")
// on the line under it — both in the gutter (layerpanel.ts bundle()), so the
// band spends no height on the group at all.
/** "Europe · States & empires" → group "Europe", lane "States & empires". The
 *  region is never repeated in a lane label, and the lanes read in parallel
 *  across regions (Asia's "Dynasties" is its states & empires). A name with no
 *  region ("Deep time") is a group of its own. Display only — the ids, the
 *  catalogue and the card's place path are untouched. */
export function laneParts(name: string): { group: string | null; lane: string } {
  const i = name.indexOf(' · ');
  if (i < 0) return { group: null, lane: name };
  // the names arrive parallel and whole from layers.ts REGION_NAME (audit D17)
  return { group: name.slice(0, i), lane: name.slice(i + 3) };
}
const MIN_LANE_H = 22;      // …and the floor for a band that is empty or hidden — NOT scaled
const FOLD_H = 24;          // a group's header row, folded or open — NOT scaled
// How many event rows the per-frame pixel packer may open. Not a cap on what is
// SHOWN — the global height budget below is the only thing that takes a row
// away — just the width of the packing table. Ten is more rows than a band ever
// gets to keep at a laptop height.
const EV_BOUND = 10;
const GUT = 12;             // the plot's left gutter WHEN THE PANEL IS SHOWING
const GUT_SOLO = 118;       // …and when it is not (see panelOn / the phone note)
const GAP_H = 6;            // spreads ↔ events separation, at air 1, faded in with both
/* HOW A ROW PITCH SPLITS. SP_PITCH is 24 and the tallest rectangle in it is
   TIER_H[1] = 20, so four of those pixels are the gutter between one row's
   rectangle and the next one's. Those four scale with AIR; the twenty scale with
   PITCH, because they are the mark. EV_PITCH splits the same way — thirteen for
   the label line, four for the air around it. Both splits are exact at air 1
   pitch 1, so the reference rung is untouched. */
const ROW_AIR = 4;          // of SP_PITCH's 24, the part that is whitespace
const EV_AIR = 4;           // …and of EV_PITCH's 16
// The tick-label strip. It used to run along the BOTTOM of the canvas, under the plot,
// with the set-year pill sliding about inside the lanes above it. His words: "Lets
// remove the in-canvas orange date shower (which is sliding) altogether… Lets move the
// grey dates to the top." So the grey scale is a masthead, the bottom 34px keeps only
// the accent stub and the cursor's own pill, and lanes start below AXIS_TOP.
export const AXIS_TOP = 22;

/* ── WHY THERE IS NO HOVER-DRIVEN LAYOUT HERE ─────────────────────────────────

   A cursor-directed fisheye was built and removed: the lane under the pointer grew,
   relaxed its level of detail and took the space from its neighbours. It worked, and
   the founder rejected it on sight — "The x moving is interesting, feels like jelly
   now, I would like it to work only on zoom. just like google earth. Stuff moves only
   on zoom or panning."

   So the rule this file now keeps: THE LAYOUT MOVES FOR ZOOM, PAN, OR A CLICK. Never
   for a hover. Pointing at something must be free — you can read a tooltip, aim at a
   rectangle, cross four bands on the way to a chip, and the page underneath does not
   answer. Anything that would make height or level of detail a function of the pointer
   belongs behind an explicit gesture, not under the cursor. */
// (A plateau used to be pre-mixed 12% toward the ground before being painted opaque.
// It is not any more: varyColor bakes that softening into the ladder it picks from, so
// the fill lands on exactly the colour that was asked for. See the render loop.)

/* ── THE ERA ROW ──────────────────────────────────────────────────────────────

   Biggest-first packing has one structural blind spot, and it is exactly the
   thing the founder asks for by name: "what did the world look like, WHAT WARS
   WERE THERE, what technology, what was going on in other spheres".

   Rows are assigned ONCE per corpus, in (level, peak, duration) order, and that
   last key is the trap: a four-year world war at level 1 is placed after
   Farming, Printing, Railways and Electrification — level 1 and centuries long —
   and lands in Europe's SEVENTH row, permanently. Promoting the wars to level 1
   does not help, because the burial happens inside the level. Neither would a
   peak proxy. Frame Cubism at 1875-1955 and Europe shows empires and technology
   and no war at all.

   So each REGION lane reserves at most one row for the window's own EPISODES.
   "Episode" is not a new idea invented for this: it is the grammar's own word
   for a bounded happening, and in the region lanes the hand-authored corpus is
   exactly two types — 11 zones (long, territorial, already deduped against the
   polities) and 17 episodes. The episodes ARE the buried class, and they are
   the wars, the revolutions and the plagues: World War I and II, the Punic and
   Thirty Years' Wars, the French, Haitian and Latin American revolutions, the
   Black Death, the Opium War, the US Civil War.

   An episode qualifies for the row when it is
     · mostly inside the window            (≥ 80% of ITSELF is on screen),
     · an episode OF this window, not the backdrop it sits on
                                           (3% ≤ its extent ≤ 50% of the span),
     · wide enough to read as a bar        (≥ 8px), and
     · not already drawn.
   The lowest level wins; ties go war-category first, then peak, then duration.

   THE ROW IS THE LANE'S LOWEST-PRIORITY VISIBLE ROW, given right of way rather
   than cleared: an episode takes only the space it actually collides with, so
   whatever else was in that row and does not overlap it simply stays. Nothing is
   added, so lane heights, the global height budget and the trim are all
   untouched, and a window with no qualifying episode gets no reserved row at all.

   AND IT MAY NOT OUTRANK ITS WAY IN. An episode evicts only things at its own
   level or below. Without that guard the rule cheerfully traded Asia's Silk Road
   (level 1, sixteen centuries) for Zheng He's treasure fleets (level 3, twenty-
   eight years) at an 800–1500 window — the importance ladder inverted in the name
   of surfacing an episode. World War I and II are level 1, so they still take the
   marginal row from Telegraph and telecommunications, which is level 1 too.

   Rows 0..n−2 never move, so zooming inside an era still cannot reshuffle what
   you were looking at — the stability rule survives intact. */
const ERA_MIN_PX = 8;          // narrower than this it is a tick, not a bar
const ERA_MIN_FRAC = 0.03;     // an episode OF this window…
const ERA_MAX_FRAC = 0.5;      // …not the backdrop it sits on
const ERA_INSIDE = 0.8;        // and mostly on screen, not clipped by an edge
const eraRank = (a: LSpread, b: LSpread) =>
  a.it.lvl - b.it.lvl
  || (a.it.cat === 'war' ? 0 : 1) - (b.it.cat === 'war' ? 0 : 1)
  || b.it.peak - a.it.peak
  || (b.it.end - b.it.start) - (a.it.end - a.it.start)
  || a.it.start - b.it.start;

// How dark the rest of the world goes when something is selected. NOT 0.1:
// selection here means "frame this thing AGAINST the lanes", and the relation
// links are secondary garnish — see the note on dimAlpha in relations.ts.
const DIM_FLOOR = 0.42;
/* ── THE FAINT END OF A SOFT SPREAD IS STILL INK ─────────────────────────────

   A spread's sharpness ramps its own edges toward transparent, and the canvas is
   painted on an opaque ground, so "toward transparent" IS "toward the page" — the
   fade composites onto T.panel and needs no second mechanism to know which way
   the ground goes. That part was always right. What was wrong was the FLOOR
   under it: the ramp bottomed out at s, and only s, with a token 0.06 guard.

   The corpus has spreads down there. The Silk Road carries sharpness 0.08 and The
   Enlightenment 0.15, which are honest numbers — neither has a dated end — but
   0.15 of a fill on a near-white page is a contrast ratio of 1.29:1 against the
   ground, and 1.29 is not a colour, it is the page. Measured on the light theme
   at 1500–2000, The Enlightenment's ramps cover 42.5% of its width on each side,
   so nearly half the bar and the whitespace its label sits on had faded out of
   existence: the founder's "soft" had become "absent", and the mark's right half
   simply was not there to read.

   So the floor is a FLOOR ON THE INK, not a token: the faintest end of any
   envelope is at least EDGE_A of the plateau's alpha. Measured against the light
   ground (#f5f7f6) the tip lands at 1.65:1 — the contrast of a hairline rule, so
   it reads as the quiet end of a mark rather than as paper — and in dark the same
   alpha over the dark ground gives the same reading, because both grounds are
   opaque and the fill is composited the same way onto either.

   WHY 0.30 AND NOT MORE. 0.42 puts the tip at 2.07:1, which is a visible EDGE —
   at that point a soft spread has ends, and "fades in and out" has stopped being
   the thing the legend says it is. WHY NOT LESS: 0.22 is 1.45:1, which is a tint
   you have to look for, and the whole complaint was that you could not see it.

   AND IT COSTS THE GRAMMAR NOTHING. The floor moves only the ALPHA at the tips;
   the ramp WIDTH R is still 0.5·(1−s)·W, so the Silk Road at 0.08 still ramps
   over 46% of its width and an era at 0.25 over 37.5% — soft still reads as soft,
   and every sharp spread (s ≥ 0.6, the ones that also get a stroke) is untouched,
   because max(s, 0.30) is s for all of them. */
const EDGE_A = 0.30;

// rectangle height by importance tier — the ONLY height variation permitted;
// never a weight curve (founder decision 2).
const TIER_H: Record<number, number> = { 1: 20, 2: 17, 3: 14, 4: 12, 5: 10 };

/* ══ A LABEL MAY SHORTEN. THE TOP TWO TIERS MAY NOT GO SILENT. ═══════════════

   THE FAILURE. At 1780–1960, Europe's first row read: a labelled World War I, a
   bare orange block, and a labelled Cold War. The bare block was World War II —
   importance 1, the highest the corpus has — and the only way to learn its name
   was to hover it. The same window turns 1848 and 1871 into anonymous dots. A
   reader looking at that picture cannot tell that the unnamed thing outranks
   both of its labelled neighbours; the whole promise of an importance ladder is
   that the eye can read the ranking off the page, and an anonymous block beside
   a named one says the opposite of the truth.

   The old rule was a four-rung fall with a trapdoor at the bottom: ellipsize
   INSIDE the bar → whole name to the RIGHT → whole name to the LEFT → nothing.
   Every rung was a hard fit test against one neighbour, and "nothing" was
   reachable from any of them. Worse, the third rung's guard was the reason the
   war lost: World War II's own left gap was clear, but it was measured against
   `prevEnd`, which already included World War I's right-hand label — so the
   LESS important mark had taken the space first, simply by being further left.

   THE CUT: lvl ≤ 2, both strata. It is the ladder's own cut, not a new one.
   STEPS admits tier 1 at `all of time` and tier 2 at `prehistory`, so a lvl ≤ 2
   mark is one that has been on screen since long before the reader zoomed in —
   the skeleton the picture is drawn on at nearly every rung. TIER_H says the
   same thing in pixels (20 and 17 against 14/12/10), and passesDetail's `less`
   dial keeps exactly these two when a reader asks for only the turning points.
   Three separate mechanisms already agree on where the top of the ladder ends;
   this one does not get to invent a fourth. It is also bounded: the corpus holds
   a few hundred lvl ≤ 2 spreads in total, so "never drop" can never mean "flood
   the row" — at any window a single row holds a handful of them.

   THE DEGRADATION ORDER, and why it is in this order:

     1. INSIDE THE BAR, ellipsized, at the rung's type (≥3 chars + "…").
        The strongest binding there is: the name is ON the thing.
     2. OUTSIDE, whole name, right then left, at the rung's type.
        The name is intact; only its position has moved, and a 7px gap still
        reads as "this belongs to that".
     3. OUTSIDE, whole name, ONE SIZE DOWN.                    [never-drop only]
        A WHOLE NAME AT SMALLER TYPE BEATS A CUT NAME AT FULL TYPE. The name is
        the information; the size is emphasis, and emphasis is what a crowded
        row can afford to spend. One step buys ~19% of the width back.
     4. INSIDE, one size down, cut to ≥2 chars.                [never-drop only]
        Once the name MUST be cut, cut it ON the mark rather than beside it: a
        truncation sitting on a bar is unambiguously that bar's, while one
        floating in a gap could belong to either neighbour.
     5. OUTSIDE, cut to ≥3 chars, at the rung's type.               [every mark]
        The founder's own rule for the inside of a bar — "as much of the name as
        fits plus an ellipsis, never a blank bar" — applied to the gap beside it.
        This is also what makes label presence CONTINUOUS in the available width
        rather than binary (see the layer-rail note below).
     6. OUTSIDE, cut to ≥2 chars, one size down.               [never-drop only]

   NOT ON THE LIST: STACKING A LINE. A row is a mark plus its leading — 20px of
   rectangle in a 24px slot at the reference rung — so a second line of type has
   to come out of the NEXT row. That is a mark printed through a mark, which is
   worse than the thing being fixed, and it would make the label a layout input,
   which is the one thing this file does not allow.

   AND THE GUARANTEE IS STRUCTURAL, NOT HEROIC. The rungs alone would not be
   enough — a tiny bar between two long ones can genuinely have nowhere to put a
   word. What makes the promise keepable is that A ROW'S LABELS ARE ALLOCATED IN
   IMPORTANCE ORDER (planLabels), so the contest for a gap is settled by rank
   before it is settled by geometry: the important mark claims first and the less
   important neighbour is the one that falls to a shorter rung. Where a
   never-drop mark still ends with nothing, everything blocking it outranks it —
   which is the one arrangement the reader is not misled by. */
const ND_LVL = 2;
// One step down the type ladder is now a fixed 12 (fonts(), below): the label
// sizes are constants, so there is no ratio and no floor left to keep.
/** A bar under this drawn height names itself at 12/600 rather than 13/600. */
const EXP_MIN_H = 13;
const STUB_MIN = 5;
/** The axis ticks in the one shared year form — shared.ts axisTicks, which the
 *  bottom bar draws with too, so the board and the bar both say "1 CE". */
export { axisTicks };
/* ONE INK PER THEME, NOT PER BAR (audit D30). In dark both candidate inks are
   near-equal on the mid-bright fills, so inkFor's per-bar winner flipped from
   bar to bar along one lane ("Spanish E…" dark, "Portuguese Empire" light).
   In dark the dark ink now stands unless it is plainly unreadable there — below
   4.5:1 AND the light ink clearly better — so a lane reads in one voice. */
function barInk(fill: string, T: ReturnType<typeof tokens>, aLo: number, aHi: number): string {
  const pick = inkFor(fill, T.panel, aLo, aHi, T.ink, T.panel);
  if (pick === T.panel || contrast(T.panel, '#000000') > 2) return pick;   // light theme: as measured
  const at = (t: number) => (t >= 0.995 ? fill : mix(T.panel, fill, clamp(t, 0, 1)));
  const c0 = at(Math.min(aLo, aHi)), c1 = at(Math.max(aLo, aHi));
  const w = (ink: string) => Math.min(contrast(c0, ink), contrast(c1, ink));
  const d = w(T.panel), l = w(T.ink);
  return d >= 4.5 || d * 1.3 >= l ? T.panel : T.ink;
}                   // a cut name keeps at least this many letters
const THREAD_MAX = 12;                // related threads drawn at most (the nearest)                 // a bar this tall holds "⌄ 22" inside it
const BAR_TALL = 15;
const INSIDE_MIN_H = 11;
/** THE THUMBNAILS (thumbs.ts) — "some tiny images for each" (the owner,
 *  10. 12. 2026): a flag or arms for a state, a portrait for a person, at the
 *  bar's left before its name. 16px (radius 3) on a bar 20px or taller, 14px on
 *  16–19px, none below. The SLOT is reserved from the manifest (thumbInfo), not
 *  from the picture, so nothing moves when a picture arrives; a bar too narrow
 *  for the square and some air gets no slot. */
const THUMB_X = 4, THUMB_GAP = 5;
const RFOLD_KEY = 'tl.regionFold.v1';
const CUE_KEY = 'tl.moreCue.v1';      // "More below" has been shown once
// a glyph only where it can be read (audit D33): 16px on a bar 20px or taller,
// none below — the 14px tier on 16–19px bars made flags unreadable blocks
const thumbSize = (h: number) => (h >= 20 ? 16 : 0);
/** The inside label's extra indent for a bar's thumbnail, 0 when it has none. */
const thumbRoom = (h: number, id: string, vw: number) => {
  const z = thumbSize(h);
  if (!z || vw < z + THUMB_X * 2) return 0;
  const inf = thumbInfo(id);
  if (inf === undefined) { thumbImage(id); return 0; }        // manifest on its way: ask, so it repaints
  return inf ? THUMB_X + z + THUMB_GAP - 6 : 0;               // the name starts 6px in without one
};

/** A mark as the label planner sees it: a footprint, three anchors, a rank. */
interface LabMark {
  a: number; b: number;        // the mark's own extent — no label may print on it
  rx: number; lx: number;      // where a label to the RIGHT starts / one to the LEFT ends
  ix: number; iw: number;      // where an INSIDE label starts, and its room (≤0 ⇒ no inside)
  lvl: number; name: string;
  fi?: string; fo?: string;    // this mark's own fonts (a SHORT bar's 12), else the row's
}
/** …and what the planner decided. `x` is the left of the text, `w` its width. */
interface LabPlan { mode: 'in' | 'right' | 'left' | 'none'; text: string; font: string; x: number; w: number }
const NO_LAB: LabPlan = { mode: 'none', text: '', font: '', x: 0, w: 0 };

/* ══ §5 · A POINT EVENT IS A MOMENT ON A TIME AXIS, NOT A BULLET ══════════════

   The owner, looking at a coloured dot with its name to its right: "im not sure
   if this dot on left text on right is the right approach". He was right to be
   unsure. A dot-and-caption is how a LIST draws an item; what the strip draws is
   a YEAR, and a year is a position on the axis, not the start of a line of text.

   So the mark is a short vertical TICK (rounded, in the category colour, sized
   with the type) standing on the strip's BASELINE exactly at the year — every
   tick of a lane on one line, the way a ruler carries its graduations — and its
   name sits CENTRED ABOVE IT. The strip's rows are no longer rows of dots; they
   are LABEL TIERS: tier 0 sits right on top of the ticks.

   A NAME IS ONLY EVER READ AS THE NAME OF THE TICK UNDER IT. The first version
   let a name slide to start or end at its tick in a crowd, and the review read
   the result as wrong dates: "Berlin Wall falls · Velvet Revolution" (1989)
   printed over the nameless ticks of 1453, 1492 and 1517. So, as rules:
     · a name is CENTRED on its tick; only the plot's edge may push it aside, and
       then it starts (left edge) or ends (right edge) AT its tick;
     · on tier 0 — right on top of the ticks — a name may not lie over any other
       tick, named or not (± EV_TICK_CLEAR);
     · a name that cannot sit there STEPS UP A TIER, joined to its tick by a
       hairline LEADER — and only where that leader's way down is clear of every
       lower name (a leader through a word reads as a strike-through). A leader's
       column is claimed in every tier it passes, so no later name lands on it.
     · EVERY NAME ABOVE TIER 0 HAS ITS LEADER. Round two let a cluster's names
       (1453, 1492, 1517) stack straight up with no line, "the stack is the
       pointer" — and the review could not tell which word was whose. So a
       stepped-up name HANGS LIKE A FLAG: the leader runs up the tick's own
       column and the name starts just right of it (or ends just left of it, at
       the right edge or when the right is taken). A cluster then stairs up —
       the rightmost tick's name lowest, each name to its left one tier higher —
       and every leader passes to the LEFT of the names below it, never through
       one. That is why names are placed right to left within a rank — and,
       where flags must hang left (the right edge), left to right: both orders
       are packed and the one naming more, rank by rank, is kept. A centred
       name over its leader stays the last resort above tier 0.
     · On tier 0 a flag needs no leader — the tick is right under its first (or
       last) letter and no other tick is under the word — so a name that cannot
       be centred there may hang off its own tick before it climbs.
     · AT MOST EV_TIERS (3) TIERS of names per strip; more made the strip a
       wall of text. What does not fit keeps its tick (hover and click still
       work) and is counted into "+N more"; opening the lane by hand lifts the
       cap to EV_BOUND. Level 1–2 alone may open ONE more tier (packEventTiers'
       ndTiers): the whole-history cluster 1453/1492/1517 + 1989 needs four, and
       production names them.

   WHAT IS KEPT FROM THE OLD STRIP, rule for rule:
     · IMPORTANCE ORDER — names are placed by level first (then along x), so
       level 1–2 claim the low tiers before anything else is considered.
     · LEVEL 1–2 NEVER GO SILENT (ND_LVL) — one that finds no tier tries again one
       size down; because names are placed by rank, what can still block it is
       of its own rank or higher (the exception planLabels documents too).
     · A NAME IS SPENT BEFORE A MARK — a name with no tier keeps its tick and
       loses only the word; zoom on and the gaps widen back out.
     · "+N MORE" — counts every tick that lost its name, and a nameless tick
       that lands on another tick's pixel column is not drawn at all: that is
       two marks at one pixel.
     · NEVER HALF A NAME — the painter re-tests the live frame (see render).

   Exported, with the painters below it, so the expand pocket draws its child
   events with the same grammar instead of a second copy of it. */
// §6: the chevron's footprint on a block that has children, and the shortest
// bar that still carries it inside (below that it sits just past the bar's end)
const CHEV_W = 18;
const CHEV_MIN = 40;
/* §6 ROUND 2 · WHERE THE EXPANSION LIVES. The owner: "I think expansion can be
   not on the timeline itself but maybe in the window instead? not sure." So it
   lives in the card ("Inside", inside.ts) and the canvas keeps only a hairline
   stacked edge under a block that has contents. `true` brings back the
   on-canvas glyph, refined: no box, faint at rest, a 20px target. */
const POCKET_GLYPH = false;
const TICK_W = 2.5;         // the tick's width at pitch 1
const TICK_H = 10;          // …and its height
const TICK_LIFT = 3;        // tick top → the tier-0 name's baseline
const TICK_SAME = 3;        // two ticks closer than this share a pixel column
const EV_TICK_CLEAR = 4;    // a tier-0 name keeps this far off every other tick
const EV_LAB_PAD = 8;       // clear air between two names in one tier
const EV_LEAD_PAD = 3;      // …and between a name and a leader passing its tier
const EV_FLAG = 4;          // a flag's text starts (ends) this far from its leader
/** A strip names in at most this many tiers; the rest keep a nameless tick. */
export const EV_TIERS = 3;
// Names end this far inside the canvas's right edge: the sheet's scroll rail sits
// OVER the plot there (right 4px, 9px wide), and a name under it reads as clipped.
const EV_RIGHT = 16;

/** A point event as the packer sees it: a latched x, a rank, a name. */
export interface EvPackItem { xp: number; lvl: number; name: string }
/** …and where it went. `x` is the left of the text in the packer's (latched) space. */
export interface EvPackSlot {
  row: number;                                  // the label tier (0 = right above the ticks)
  side: 'above' | 'right' | 'left' | 'none';    // centred above / starts / ends at it (edges) / no name
  x: number; w: number; text: string; font: string;
  lead: boolean;                                // row > 0: a leader to the baseline (always, since round 3)
  drop: boolean;                                // true ⇒ not drawn at all (shares a tick's pixel column)
}
const EV_DROP: EvPackSlot = { row: 0, side: 'none', x: 0, w: 0, text: '', font: '', lead: false, drop: true };

/**
 * Pack point events into label tiers over one shared baseline (§5 above).
 * `items` is not mutated; ctx.font is (the caller resets it before drawing).
 * Returns one slot per item, in input order, and how many tiers hold a name.
 */
export function packEventTiers(ctx: CanvasRenderingContext2D, items: EvPackItem[],
  G: number, right: number, font: string, fontS: string, maxTiers: number,
  ndTiers = maxTiers): { slots: EvPackSlot[]; tiers: number } {
  // every tick in x order, for "does this span lie over another tick?"
  const byX: number[] = [];
  for (let i = 0; i < items.length; i++) byX.push(i);
  byX.sort((p, q) => items[p].xp - items[q].xp);
  // A STAIR CLIMBS ONE WAY. Right-hanging flags stair up leftwards and want the
  // names placed right to left; at the right edge every flag hangs left and the
  // stair wants left to right. Both are packed and the one that names more —
  // counted rank by rank, level 1 first — wins (fewer tiers on a tie).
  const a = packEvOnce(ctx, items, byX, G, right, font, fontS, maxTiers, ndTiers, -1);
  const b = packEvOnce(ctx, items, byX, G, right, font, fontS, maxTiers, ndTiers, 1);
  for (let lv = 1; lv <= 6; lv++) {
    let na = 0, nb = 0;
    for (let i = 0; i < items.length; i++) {
      if (Math.min(items[i].lvl, 6) !== lv) continue;
      if (a.slots[i].side !== 'none') na++;
      if (b.slots[i].side !== 'none') nb++;
    }
    if (na !== nb) return na > nb ? a : b;
  }
  return b.tiers < a.tiers ? b : a;
}
function packEvOnce(ctx: CanvasRenderingContext2D, items: EvPackItem[], byX: number[],
  G: number, right: number, font: string, fontS: string, maxTiers: number, ndTiers: number,
  dir: 1 | -1): { slots: EvPackSlot[]; tiers: number } {
  const n = items.length;
  const slots: EvPackSlot[] = new Array(n);
  const claims: number[][] = [];                 // per tier: flat [a0, b0, owner0, a1, b1, owner1, …]
  const ticks: number[] = [];
  let tiers = 0;
  /** Is [a, b] clear in tier r? Names and leader columns both count. */
  const free = (r: number, a: number, b: number) => {
    const c = claims[r]; if (!c) return true;
    for (let k = 0; k < c.length; k += 3) if (a < c[k + 1] && b > c[k]) return false;
    return true;
  };
  const claim = (r: number, a: number, b: number, own: number) => { (claims[r] || (claims[r] = [])).push(a, b, own); };
  /** Does [a, b] lie over any tick but `self`'s (or one on its pixel column)? */
  const overTick = (self: number, a: number, b: number) => {
    let lo = 0, hi = n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (items[byX[m]].xp < a) lo = m + 1; else hi = m; }
    for (let k = lo; k < n && items[byX[k]].xp <= b; k++) {
      if (byX[k] !== self && Math.abs(items[byX[k]].xp - items[self].xp) >= TICK_SAME) return true;
    }
    return false;
  };
  const fit = (i: number, f: string) => {
    const it = items[i], xp = it.xp;
    // a tick off the plot gets no name: a name with nothing under it is worse
    // than one you have to pan to (planLabels' rule for bars)
    if (xp < G || xp > right + EV_RIGHT) return false;
    ctx.font = f;
    const w = textW(ctx, it.name, f);
    if (w > right - G - 4) return false;
    // centred — or, at an edge, starting (ending) at the tick
    let cx = xp - w / 2, cs: EvPackSlot['side'] = 'above';
    if (cx < G + 2) { cx = Math.max(G + 2, xp - 2); cs = 'right'; }
    else if (cx + w > right) { cx = Math.min(right - w, xp + 2 - w); cs = 'left'; }
    // the two flags: the text just right (left) of the tick's column
    const fr = xp + EV_FLAG, fl = xp - EV_FLAG - w;
    const frOk = fr + w <= right, flOk = fl >= G + 2;
    const lim = it.lvl <= ND_LVL ? Math.max(maxTiers, ndTiers) : maxTiers;
    for (let r = 0; r < lim; r++) {
      // the leader's way down: every tier below must be clear at the tick
      if (r > 0 && !free(r - 1, xp - EV_LEAD_PAD, xp + EV_LEAD_PAD)) return false;
      // tier 0: centred first, then a flag; above it: flags first (THE STAIR), centred last
      for (let c = 0; c < 3; c++) {
        const k = r === 0 ? c : (c + 1) % 3;
        let x: number, side: EvPackSlot['side'];
        if (k === 0) { if (r > 0 && cs !== 'above') continue; x = cx; side = cs; }
        else if (k === 1) { if (!frOk) continue; x = fr; side = 'right'; }
        else { if (!flOk) continue; x = fl; side = 'left'; }
        // a flag's span includes its own leader's column in this tier
        const a = r > 0 && k === 1 ? xp - EV_LEAD_PAD : x;
        const b = r > 0 && k === 2 ? xp + EV_LEAD_PAD : x + w;
        if (!free(r, a - EV_LAB_PAD, b + EV_LAB_PAD)) continue;
        if (r === 0 && overTick(i, x - EV_TICK_CLEAR, x + w + EV_TICK_CLEAR)) continue;
        claim(r, a, b, i);
        for (let q = 0; q < r; q++) claim(q, xp - 1, xp + 1, i);   // the leader's column
        slots[i] = { row: r, side, x, w, text: it.name, font: f, lead: r > 0, drop: false };
        if (r + 1 > tiers) tiers = r + 1;
        return true;
      }
    }
    return false;
  };
  // by rank, and along x within a rank (dir -1: right to left, so the rightmost
  // name of a cluster takes the lowest tier and every leader passes beside it)
  const order = byX.slice();
  order.sort((p, q) => items[p].lvl - items[q].lvl || dir * (items[p].xp - items[q].xp));
  for (const i of order) {
    const it = items[i];
    const ok = fit(i, font) || (it.lvl <= ND_LVL && fit(i, fontS));
    if (!ok) {
      let same = false;
      for (const t of ticks) if (Math.abs(t - it.xp) < TICK_SAME) { same = true; break; }
      slots[i] = same ? EV_DROP
        : { row: 0, side: 'none', x: it.xp, w: 0, text: '', font, lead: false, drop: false };
    }
    if (!slots[i].drop) ticks.push(it.xp);
  }
  return { slots, tiers };
}

/** The tick: `w` wide, `h` tall, standing on `base` at `x`. Sets globalAlpha. */
export function paintEvTick(ctx: CanvasRenderingContext2D, x: number, base: number, h: number,
  color: string, a: number, w = TICK_W) {
  ctx.globalAlpha = a; ctx.fillStyle = color;
  ctx.beginPath(); ctx.roundRect(x - w / 2, base - h, w, h, w / 2); ctx.fill();
}
/** The hairline leader from a stepped-up name down to its tick's top. */
export function paintEvLeader(ctx: CanvasRenderingContext2D, x: number, yTop: number, yBot: number,
  color: string, a: number) {
  if (yBot - yTop < 1) return;
  const px = Math.round(x) + 0.5;
  ctx.globalAlpha = a; ctx.strokeStyle = color; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(px, yTop); ctx.lineTo(px, yBot); ctx.stroke();
}
/** What joins a stepped-up name (row > 0) to its year: the hairline leader down
 *  to its tick. A name stacked over its cluster (lead false) and a tier-0 name
 *  need nothing — they stand right over their tick. */
export function paintEvLink(ctx: CanvasRenderingContext2D, s: EvPackSlot, x: number, base: number,
  yLab: number, tickH: number, color: string, a: number) {
  if (s.row <= 0 || s.side === 'none' || !s.lead) return;
  paintEvLeader(ctx, x, s.side === 'above' ? yLab + 4 : yLab - 4, base - tickH - 1.5, color, a * 0.6);
}
/** The name, left-aligned at `x` on baseline `y`. */
export function paintEvLabel(ctx: CanvasRenderingContext2D, text: string, font: string,
  x: number, y: number, ink: string, a: number, halo?: string) {
  ctx.globalAlpha = a; ctx.font = font;
  if (halo) haloText(ctx, text, x, y, halo);
  ctx.fillStyle = ink; ctx.fillText(text, x, y);
}
/** A name on the bare ground gets a ground-coloured halo first (audit D6), so a
 *  gridline, the dashed today line, a thread or a neighbour's tick passes
 *  UNDER it instead of striking through it. */
export function haloText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, ground: string) {
  ctx.save(); ctx.strokeStyle = ground; ctx.lineWidth = 4; ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y); ctx.restore();
}
/** The tick's height at a drawn pitch and a row growth `g` (0..1): it grows
 *  with the type (fonts() scales type by clamp(pitch, 0.94, 1.34)). */
export const evTickH = (pD: number, g: number) => TICK_H * clamp(pD, 1, 1.34) * g;
/** …and its width, which grows the same way. */
export const evTickW = (pD: number) => TICK_W * clamp(pD, 1, 1.34);
/** The baseline of a name in the tier that starts `tierOff` px above the strip's
 *  baseline `base`, over ticks `tickH` tall. */
export const evNameY = (base: number, tierOff: number, tickH: number) => base - tierOff - tickH - TICK_LIFT;

export const TL = {
  cv: null as unknown as HTMLCanvasElement, d0: -3000, d1: 2026,
  // Frozen `false`, kept because Lab and the vertical projection still read it. The
  // deep-time MODE died: the one piecewise scale reaches the Big Bang by wheel alone.
  log: false,
  q: '', hoverX: null as number | null,
  /* The domain filter, kept as an EMPTY set. The chips that wrote it are gone —
     a layer is a subject x a kind, which says "Europe's science but not its
     wars", the thing "hide this category everywhere" never could. render() and
     the vertical projection still consult it, so a future global mute has a
     place to write and nothing downstream had to change. */
  off: new Set<string>(),
  THR: { 1: Infinity, 2: 40000, 3: 2400, 4: 650, 5: 170 } as Record<number, number>,
  LMAX: 10.2,                              // dead, but part of the compatibility surface
  // stage height budget — sizeRenderers() writes this; the canvas grows to its content
  // but never (except at the trim floor) past this.
  HMAX: 760,
  // SPREAD_CAP / EVENT_CAP are gone with the density policy they were: a lane's
  // ceiling is what its detail dial asked for, and only the global height budget
  // can lower it. See `asks` in layout().
  SP_PITCH: 24, EV_PITCH: 16,           // SPEC-2 E: 12px event names + 4 of air
  // Lanes the reader has opened past their row cap by pressing "+N more".
  // Pressing it used to zoom one level of detail in, which could RAISE the
  // number it had just named: more items pass the LOD threshold while the rows
  // stay capped, so "+7 more" answered a click by saying "+11 more". It now
  // does what it says — the lane keeps every row it has and the band grows.
  expanded: new Set<string>(),
  /* §6 EXPAND IN PLACE. "always keep only one expanded" — so this is ONE id,
     not a set: opening another block's pocket folds the first by construction.
     _pk is the drawn height of every pocket on screen (the open one, and one
     still folding away), walked toward its target a little each frame. */
  pocket: null as string | null,
  _pk: new Map<string, number>(),
  /** Where each pocket's block was last seen on screen: its band, and the row. */
  _pkAt: new Map<string, { lane: string; v: LSpread }>(),
  /* §6 ROUND 2 · THE BLOCK MOVES ONE ROW. The owner: "expansion could move it
     one row and keep the title on left". An open pocket's block is lifted onto
     a HEADER ROW of its own, inserted right under the row it packed into, so
     nothing shares it and it heads its pocket. id → the lane and the block's
     PERMANENT row. The entry outlives the pocket by the settle back: the row
     closes as the block's own row reopens, and only then is it spliced out. */
  _hd: new Map<string, { lane: string; r: number }>(),
  _pkSynced: null as string | null,
  /** The card's verb (and the flagged glyph's): open this block's pocket, or
   *  fold it if it is open. */
  togglePocket(id: string) {
    const was = this.pocket;
    this.pocket = this.pocket === id ? null : id;
    if (was && was !== this.pocket) this.pocketFolded(was);
    this._pkReveal = this.pocket;
    this.fold(); this.paint();
  },
  /** SPEC-2 F · LAND AN ENTITY WITH ITS CONTENTS OPEN — search's "with his
   *  life, on its own row". Today's landing (home lane, selected, card open),
   *  and the block's pocket opens the moment the block is drawn (a temporary
   *  lane may still be arriving; it waits up to 4 s). Returns false, and lands
   *  plainly, when the thing has no contents. `land` replaces the default
   *  landing (the card's showOnTimeline) — search passes its own, which says
   *  where the landing came from. */
  _pkWant: null as null | { id: string; at: number },
  /** the block under the mouse (a 'spread' or its 'chev'), for the affordance */
  _hovId: null as string | null,
  /* ── THE EXPAND AFFORDANCE (the owner, 10. 12. 2026: "when expansion is
     possible it shoudl be possible when i highlight it then i see the option
     to expand it") ────────────────────────────────────────────────────────
     A quiet chevron and the count — "⌄ 23" — at the bar's right inner edge,
     12px, in the ink that reads on the bar's own colour; beside the bar (after
     its name) when the bar is too short or too narrow. Only on the hovered or
     selected block. A 20px-tall hit box ('chev') that toggles the pocket, the
     same verb as the card's Inside row; the chevron points up when open. */
  /* ── THE RELATED THREADS (the owner, 10. 12. 2026: "the "related" highlights
     could be somehow connected by a very dim line") ──────────────────────
     One 1px thread from the selected mark to each lit related mark on screen,
     in the selection's own hue at about a fifth of its strength; a Related row
     under the pointer in the card firms its thread up. Capped at the nearest
     THREAD_MAX so a hub like Rome stays a fan, not a hairball; a related mark
     off the window gets nothing.
     UNDER THE MARKS, NEVER OVER TEXT: the threads are drawn on their own layer,
     every mark's box (bar, tick, and the name each box holds) is erased from
     that layer, and only then is it laid on the board — so a thread passes
     under every bar and name it crosses and ends just short of its two marks.
     The shape: between rows, a soft S with vertical ends at the facing edges;
     in one row, a low arc between the near ends. */
  _thCv: null as HTMLCanvasElement | null,
  _relHov: null as string | null,
  drawThreads(ctx: CanvasRenderingContext2D, T: any, sel: string, rels: Map<string, { w: number; kind: string }>,
    G: number, cw: number, vTop: number, vBot: number, dpr: number, isLight: boolean) {
    const top = vTop + AXIS_TOP, bot = vBot;
    // each mark's place: a bar's own box (the way markBox picks it), and for
    // a moment its tick AND its name together, so a thread arriving from above
    // ends on the name rather than threading down past it
    type R = { x0: number; x1: number; y0: number; y1: number; cx: number; cy: number; tick?: number };
    const pick = new Map<string, any>(), evR = new Map<string, R>();
    for (const b of this.boxes) {
      if (b.kind !== 'spread' && b.kind !== 'ev') continue;
      if (b.id !== sel && !rels.has(b.id)) continue;
      if (b.kind === 'ev') {
        const o = evR.get(b.id), t = b.w <= 8.5 ? b.x + 4 : undefined;
        if (!o) evR.set(b.id, { x0: b.x + (t !== undefined ? 4 : 2), x1: b.x + b.w - (t !== undefined ? 4 : 2), y0: b.y + 2, y1: b.y + b.h - 2, cx: 0, cy: 0, tick: t });
        else {
          o.x0 = Math.min(o.x0, b.x + 2); o.x1 = Math.max(o.x1, b.x + b.w - 2);
          o.y0 = Math.min(o.y0, b.y + 2); o.y1 = Math.max(o.y1, b.y + b.h - 2);
          if (t !== undefined) o.tick = t;
        }
        continue;
      }
      const o = pick.get(b.id);
      if (!o || b.y + b.h > o.y + o.h + 0.5 || (Math.abs(b.y + b.h - o.y - o.h) <= 0.5 && b.w < o.w)) pick.set(b.id, b);
    }
    const clip = (r: R): R | null => {
      const x0 = Math.max(r.x0, G), x1 = Math.min(r.x1, cw);
      if (x1 < x0 - 0.5 || r.y1 < top || r.y0 > bot) return null;
      return { ...r, x0, x1, cx: r.tick ?? (x0 + x1) / 2, cy: (r.y0 + r.y1) / 2 };
    };
    const rectOf = (id: string): R | null => {
      const b = pick.get(id);
      if (b) return clip({ x0: b.bx0 ?? b.x + 2, x1: b.bx1 ?? b.x + b.w - 2, y0: b.y + 2, y1: b.y + b.h - 2, cx: 0, cy: 0 });
      const e = evR.get(id);
      return e ? clip(e) : null;
    };
    const S = rectOf(sel);
    if (!S) return;
    const sb = pick.get(sel) || this.boxes.find((b: any) => b.id === sel && b.kind === 'ev');
    const cat = sb && sb.it ? sb.it.cat : sb && sb.ev ? sb.ev[6] : null;
    const col = catColor(cat || 'power', T);
    const cands: { id: string; r: R; d: number }[] = [];
    for (const id of new Set([...pick.keys(), ...evR.keys()])) {
      if (id === sel) continue;
      const r = rectOf(id); if (!r) continue;
      const dx = Math.max(0, r.x0 - S.x1, S.x0 - r.x1), dy = Math.max(0, r.y0 - S.y1, S.y0 - r.y1);
      cands.push({ id, r, d: Math.hypot(dx, dy) - (rels.get(id)?.w || 0) * 0.01 });
    }
    if (!cands.length) return;
    cands.sort((a, b) => a.d - b.d);
    const keep = cands.slice(0, THREAD_MAX);
    const hv = this._relHov && !keep.some(c => c.id === this._relHov) ? cands.find(c => c.id === this._relHov) : null;
    if (hv) keep.push(hv);
    // the layer: the window only, at device pixels
    const W = Math.max(1, Math.ceil(cw * dpr)), Hh = Math.max(1, Math.ceil((vBot - vTop) * dpr));
    const c = this._thCv || (this._thCv = document.createElement('canvas'));
    if (c.width !== W || c.height !== Hh) { c.width = W; c.height = Hh; }
    const x = c.getContext('2d')!;
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, Hh);
    x.setTransform(dpr, 0, 0, dpr, 0, -vTop * dpr);
    x.save();
    x.beginPath(); x.rect(G, top, cw - G, bot - top); x.clip();
    x.strokeStyle = col; x.lineWidth = 1; x.lineCap = 'round';
    const mid = (lo: number, hi: number, v: number) => (lo > hi ? (lo + hi) / 2 : clamp(v, lo, hi));
    for (const k of keep) {
      const R = k.r;
      x.globalAlpha = k.id === this._relHov ? 0.55 : isLight ? 0.18 : 0.22;
      x.beginPath();
      if (R.y1 < S.y0 - 1 || R.y0 > S.y1 + 1) {      // another row: a gentle bow, never a gridline
        const up = R.cy < S.cy;
        const sx = mid(S.x0 + 3, S.x1 - 3, R.cx), sy = up ? S.y0 : S.y1;
        const ex = R.tick ?? mid(R.x0 + 3, R.x1 - 3, sx), ey = up ? R.y1 : R.y0;
        const dy = ey - sy, bow = (ex >= S.cx ? 1 : -1) * Math.min(26, Math.abs(dy) * 0.22);
        x.moveTo(sx, sy); x.bezierCurveTo(sx + bow, sy + dy * 0.3, ex + bow, sy + dy * 0.7, ex, ey);
      } else {                                       // the same row: a low arc between the near ends
        const right = R.cx > S.cx;
        const sx = right ? S.x1 : S.x0, ex = right ? R.x0 : R.x1, y = Math.min(S.y0, R.y0);
        const lift = Math.min(14, Math.abs(ex - sx) * 0.25);
        x.moveTo(sx, y + 1); x.bezierCurveTo(sx, y - lift, ex, y - lift, ex, y + 1);
      }
      x.stroke();
    }
    x.restore();
    // under every mark and every name
    for (const b of this.boxes) {
      if (b.kind === 'dock' || b.y + b.h < vTop || b.y > vBot) continue;
      x.clearRect(b.x - 1, b.y - 1, b.w + 2, b.h + 2);
    }
    ctx.drawImage(c, 0, 0, W, Hh, 0, vTop, W / dpr, Hh / dpr);
  },
  /** the affordance's width: chevron, 4px of air, the count */
  expandW(ctx: CanvasRenderingContext2D, n: number) { return 12 + textW(ctx, String(n), fontUI(12, 500)); },
  paintExpand(ctx: CanvasRenderingContext2D, T: any, it: any, n: number, head: boolean,
    x0: number, x1: number, yC: number, h: number, col: string, fillA: number,
    P: LabPlan | null, G: number, cw: number, band: string, row: number) {
    const f = fontUI(12, 500);
    ctx.save();
    ctx.font = f;
    const txt = String(n);
    const aw = this.expandW(ctx, n);                         // chevron, air, count
    ctx.font = f;
    const vx0 = Math.max(x0, G), vx1 = Math.min(x1, cw - 6);
    const labEnd = P && P.mode === 'in' ? P.x + P.w : vx0 + 2;
    const inside = (head || h >= EXP_MIN_H) && vx1 - 8 - aw >= labEnd + 10;
    const open = this.pocket === it.id;
    let ax = inside ? vx1 - 8 - aw
      : P && P.mode === 'right' ? P.x + P.w + 8 : x1 + 8;
    if (ax + aw > cw - 6) ax = cw - 6 - aw;
    // never under the open card: step left of it, or leave the card's own
    // Inside row to do the job
    const card = SelCard.el;
    if (card && !card.hidden && this.cv) {
      const cr = card.getBoundingClientRect(), vr = this.cv.getBoundingClientRect();
      const cl = cr.left - vr.left, ct = cr.top - vr.top, cb = cr.bottom - vr.top;
      if (yC + 10 > ct && yC - 10 < cb && ax + aw + 4 > cl && ax - 4 < cr.right - vr.left) ax = cl - 8 - aw;
    }
    if (ax < G + 2 || (inside && ax < labEnd + 10)) { ctx.restore(); return; }
    // BESIDE THE BAR ONLY WHERE NOTHING ELSE IS: never over another mark or its
    // name (every mark's box holds its outside label). Otherwise nothing — the
    // card's Inside row still offers the same verb.
    if (!inside) {
      const x0b = ax - 4, x1b = ax + aw + 4, y0b = yC - 9, y1b = yC + 9;
      for (const b of this.boxes) {
        if (b.id === it.id || b.kind === 'dock') continue;
        if (b.x < x1b && b.x + b.w > x0b && b.y < y1b && b.y + b.h > y0b) { ctx.restore(); return; }
      }
    }
    // on the bar: the ink that reads on its colour; on the open header (no
    // fill) or beside the bar: the quiet second ink
    const ink = inside && !head ? inkFor(col, T.panel, fillA, fillA, T.ink, T.panel) : T.ink2;
    if (!inside) {                                           // a quiet backing, over neighbours
      ctx.globalAlpha = 0.92; ctx.fillStyle = T.panel;
      ctx.beginPath(); ctx.roundRect(ax - 4, yC - 9, aw + 8, 18, 5); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = ink; ctx.lineWidth = 1.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // THE UNFOLD GLYPH, the card's Expand glyph (inside.ts): two stacked rows,
    // the block, with an arrow out under them; open, the arrow turns back up.
    const cx = ax + 4, cy = yC + 0.5, tip = open ? cy + 0.5 : cy + 5, d = open ? 1 : -1;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - 3.75, cy - 4.5); ctx.lineTo(cx + 3.75, cy - 4.5);
    ctx.moveTo(cx - 3.75, cy - 1.5); ctx.lineTo(cx + 3.75, cy - 1.5);
    ctx.moveTo(cx, cy + 0.5); ctx.lineTo(cx, cy + 5);
    ctx.moveTo(cx - 2.25, tip + 2.25 * d); ctx.lineTo(cx, tip); ctx.lineTo(cx + 2.25, tip + 2.25 * d);
    ctx.stroke();
    ctx.fillStyle = ink; ctx.textAlign = 'left'; ctx.fillText(txt, ax + 12, yC + 4.5);
    ctx.restore();
    this.boxes.push({ x: ax - 4, y: yC - 10, w: Math.max(20, aw + 8), h: 20, kind: 'chev', id: it.id, it, band, isMatch: true, row });
  },
  _thumbsOff: null as null | (() => void),
  /* ── SPEC-2 E · A REGION GROUP FOLDS ─────────────────────────────────────
     "Fold or unfold a group with one click". A region group is not a node of
     the layer model (it is read off the board's order, laneParts), so its fold
     is a set of region names of its own, kept on this device. Folded, the
     group's lanes close through the dying path and the group is one 24px row
     ("Europe · 2" in the gutter) — the same row a folded theme group is. */
  _rFold: new Set<string>(),
  _rFoldSel: null as string | null,
  _shutSel: null as string | null,
  _rFoldG: new Map<string, GNode>(),
  regionFolded(g: string): boolean { return this._rFold.has(g); },
  toggleRegion(g: string) {
    if (this._rFold.has(g)) this._rFold.delete(g); else this._rFold.add(g);
    try { localStorage.setItem(RFOLD_KEY, JSON.stringify([...this._rFold])); } catch { /* private mode */ }
    this.fold(); this.paint();
  },
  /** Teardown for the thumbnail subscription (the page has no unmount path
   *  today; this is the one place to call if it ever gets one). */
  stopThumbs() { this._thumbsOff?.(); this._thumbsOff = null; },
  landWithPocket(id: string, land?: () => void): boolean {
    const w = SelCard.wiring;
    const go = land || (() => { if (w) w.showOnTimeline(id); });
    if (!kidsOf(id)) { go(); return false; }
    this._pkWant = { id, at: performance.now() };
    go();
    this.paint();
    return true;
  },
  /** Header rows in lane `lane`, ascending by permanent row. */
  splitsIn(lane: string) {
    const out: { id: string; r: number }[] = [];
    for (const [id, h] of this._hd) if (h.lane === lane) out.push({ id, r: h.r });
    return out.sort((a, b) => a.r - b.r);
  },
  /** Splice a header row into (or out of) a lane's followed heights, so every
   *  row keeps its own drawn height across the change of index. */
  spliceRow(lane: string, idx: number, add: boolean) {
    const st = this._dh.get(lane); if (!st) return;
    for (const a of [st.row, st.r0]) {
      if (add) { if (a.length >= idx) a.splice(idx, 0, 0); }
      else if (a.length > idx) a.splice(idx, 1);
    }
  },
  /** A pocket folded (its chevron, another opening, its band leaving). A child
   *  that exists only in it — a curated `kid:` — has nowhere left to be drawn:
   *  no row to dock, no mark to anchor the card to. So it is deselected rather
   *  than left as a card about something the sheet no longer shows. A child that
   *  is a real record (a ref) stays selected; it lives in its own lane too. */
  pocketFolded(id: string) {
    const s = SelStore.id;
    if (s && s.startsWith('kid:') && isKidOf(id, s)) queueMicrotask(() => { if (SelStore.id === s) SelCard.select(null, null); });
  },
  /* AN OPENED POCKET NEAR THE FOOT OF THE SHEET SCROLLS INTO VIEW — once it has
     opened (the sheet is only tall enough then), smoothly, and only when its
     bottom is not already visible; never so far that its block leaves the top. */
  _pkReveal: null as string | null,
  revealPocket(lay: Layout) {
    const id = this._pkReveal; if (!id) return;
    let L: LaneLayout | null = null, P: LPocket | null = null;
    for (const l of lay.lanes) { const p = l.pockets.find(q => q.id === id); if (p) { L = l; P = p; break; } }
    if (this.pocket !== id || !L || !P || P.hT <= 0) { this._pkReveal = null; return; }
    if (Math.abs(P.h - P.hT) > 0.5) return;                     // still opening
    this._pkReveal = null;
    const sc = this.scroller(), cv = this.cv; if (!sc || !cv) return;
    const cTop = cv.getBoundingClientRect().top, vr = sc.getBoundingClientRect();
    const bottom = cTop + L.top + L.headH + P.y + P.h;
    const blockTop = cTop + L.top + L.headH + (L.rowY[P.row] || 0);
    const dy = Math.min(bottom - (vr.bottom - this._foot - 8), blockTop - (vr.top + AXIS_TOP + 8));
    if (dy > 1) sc.scrollBy({ top: dy, behavior: reduceMotion() ? 'auto' : 'smooth' });
  },

  // ---- THE LANE REGISTRY IS NOW THE LAYER PANEL ---------------------------
  // It used to be: deep time, then whichever curated lanes the LANES chips had
  // switched on, then the four standing regions, in a fixed order nobody could
  // change. The reader's only two verbs were "turn this whole band on" and
  // "hide this category everywhere". Both are gone; layers.ts holds the order,
  // the grouping, the visibility and the per-layer detail, and this method is
  // just its projection into lanes.
  //
  // A layer that has just been REMOVED is not dropped from the layout on the
  // spot -- that is a whole band vanishing in one frame, the exact jump this
  // file exists to kill. It is remembered here with the index it was removed
  // from, put back in that slot as `dying`, and the slew limiter walks it out
  // at 2.2px/frame; layout() forgets it once it has actually closed.
  // Remembered by NEIGHBOUR, not by index (review round 2, #3): the index was
  // into Layers.lanes(), but laneDefs puts remainder rows and folded kids that
  // are still closing in between, so an index into one list landed the lane a
  // row too high in the other. `prev` is the key of the row it followed, `gid`
  // its group, `at` the old index — the order to re-insert in, and the
  // fallback when the neighbour has gone too.
  dying: new Map<string, { at: number; prev: string | null; gid: string | null }>(),
  laneDefs(): LaneDef[] {
    const out: any[] = [];
    // A NEW SELECTION WHOSE HOME LANE IS FOLDED OPENS IT, as a region does (below)
    const selS = SelStore.id;
    if (selS !== this._shutSel) {
      this._shutSel = selS;
      const shut = selS ? lanesOf(selS).map(l => l.id).filter(id => Layers.isShut(id)) : [];
      for (const id of shut) Layers.setShut(id, false, true);
      if (shut.length) queueMicrotask(() => Layers.emit());
    }
    const shutting: string[] = [];
    for (const row of Layers.lanes()) {
      if (row.t === 'G') {
        out.push({
          key: 'g:' + row.g.id, label: row.g.name, si: null, kind: 'group', isCur: false,
          isRegion: false, layerId: null, detail: 1 as Detail, hidden: false, grp: row.g,
          // one row reading its contents — only while the group shows NOTHING;
          // a group showing any lane reads as open (see the remainder row below)
          fold: groupShowsNothing(row.g) ? Layers.foldedKids(row.g).map(shortName).join(' · ') : '',
          temp: false,
        });
        // A FOLDED GROUP HIDES ITS LANES ON THE CANVAS TOO (it used to fold the
        // panel rows only). A lane that has just been folded away still has drawn
        // geometry, so it closes through the dying path, in place, and leaves
        // the layout when it is shut — the same walk a removed lane takes.
        for (const k of row.g.kids) {
          if (Layers.visible(k.id) || !this._dh.has(k.id)) continue;
          const d = layerDef(k.id); if (!d) continue;
          out.push({
            key: k.id, label: d.name, si: d.si, kind: d.kind,
            isCur: d.facet === 'all' && d.subject !== 'CO', isRegion: d.kind === 'region',
            dying: true, layerId: k.id, detail: Layers.detail(k.id), hidden: true, grp: row.g,
            fold: '', temp: false,
          });
        }
        continue;
      }
      const d = layerDef(row.id); if (!d) continue;
      // A FOLDED LANE is one thin row that still names it; its band closes in place
      if (Layers.isShut(row.id)) {
        out.push({
          key: 'c:' + row.id, label: d.name, si: d.si, kind: 'group', isCur: false, isRegion: false,
          layerId: null, detail: 1 as Detail, hidden: false, grp: row.group, temp: false,
          fold: laneParts(d.name).lane, shut: row.id,
        });
        if (this._dh.has(row.id)) shutting.push(row.id);
        continue;
      }
      out.push({
        key: row.id, label: d.name, si: d.si, kind: d.kind,
        isCur: d.facet === 'all' && d.subject !== 'CO',
        isRegion: d.kind === 'region', layerId: row.id,
        detail: Layers.detail(row.id), hidden: !Layers.visible(row.id), grp: row.group,
        fold: '', temp: !!Layers.tempOf(row.id),
      });
    }
    // A NEW SELECTION WHOSE HOME IS IN A FOLDED REGION OPENS THAT REGION — a
    // landing, a search, a Related row, Map or Flow → Timeline all select, so
    // this one place covers them. Only on the change of selection: a reader may
    // still fold a group while something in it stays selected.
    const selNow = SelStore.id;
    if (selNow !== this._rFoldSel) {
      this._rFoldSel = selNow;
      if (selNow && this._rFold.size) {
        const homes = new Set(lanesOf(selNow).map(l => l.id));
        let opened = false;
        for (const d of out) {
          if (!d.layerId || !homes.has(d.layerId) || d.grp) continue;
          const g = laneParts(d.label).group;
          if (g && this._rFold.delete(g)) opened = true;
        }
        if (opened) { try { localStorage.setItem(RFOLD_KEY, JSON.stringify([...this._rFold])); } catch { /* private mode */ } }
      }
    }
    // SPEC-2 E: A REGION GROUP HAS A HEADER ROW of its own, open or folded, so
    // its lanes sit under it as equal rows; folded, it is that one row and its
    // lanes close in place
    {
      // a lane opened for now joins its region's block, so it reads as one of its lanes
      const lone = (d: any) => !d.grp && !d.dying && ((!!d.layerId && d.kind !== 'group') || !!d.shut);
      const res: any[] = [];
      for (let i = 0; i < out.length;) {
        const d = out[i];
        const g = lone(d) ? laneParts(d.label).group : null;
        if (!g) { res.push(d); i++; continue; }
        const run: any[] = [];
        while (i < out.length && lone(out[i]) && laneParts(out[i].label).group === g) run.push(out[i++]);
        // A REGION SWITCHED OFF IN THE FILTER (regions.ts) is not folded but gone: no
        // header row, and its lanes close in place through the same dying walk
        const rk = REGION_KEY_OF[g];
        if (rk && !regionOn(rk)) {
          for (const r of run) if (this._dh.has(r.key)) res.push({ ...r, dying: true, hidden: true });
          continue;
        }
        const folded = this._rFold.has(g);
        let vg = this._rFoldG.get(g);
        if (!vg) { vg = { t: 'G', id: 'rg:' + g, name: g, collapsed: true, kids: [] }; this._rFoldG.set(g, vg); }
        res.push({
          key: 'rg:' + g, label: g, si: run[0].si, kind: 'group', isCur: false, isRegion: false,
          layerId: null, detail: 1 as Detail, hidden: false, grp: vg, temp: false,
          fold: folded ? run.map(r => laneParts(r.label).lane).join(' · ') : '',
        });
        if (!folded) { res.push(...run); continue; }
        for (const r of run) if (this._dh.has(r.key)) res.push({ ...r, dying: true, hidden: true, grp: vg });
      }
      out.splice(0, out.length, ...res);
    }
    // a lane just folded closes under its thin row
    for (const id of shutting) {
      const i = out.findIndex((r: any) => r.key === 'c:' + id), d = layerDef(id);
      if (i < 0 || !d) continue;
      out.splice(i + 1, 0, {
        key: id, label: d.name, si: d.si, kind: d.kind,
        isCur: d.facet === 'all' && d.subject !== 'CO', isRegion: d.kind === 'region',
        dying: true, layerId: id, detail: Layers.detail(id), hidden: true, grp: out[i].grp,
        fold: '', temp: false,
      });
    }
    // THE REMAINDER ROW. A folded group that shows some of its lanes reads as
    // open, and what it still folds away follows those lanes as one quiet row
    // — "+ Art · Literature" — that opens the rest (foldAt, below).
    for (const nd of Layers.root) {
      if (nd.t !== 'G' || !nd.collapsed || groupShowsNothing(nd)) continue;
      const rest = Layers.foldedKids(nd);
      if (!rest.length) continue;
      let at = -1;
      out.forEach((d: any, i: number) => { if (d.grp === nd) at = i; });
      out.splice(at + 1, 0, {
        key: 'r:' + nd.id, label: nd.name, si: null, kind: 'group', isCur: false,
        isRegion: false, layerId: null, detail: 1 as Detail, hidden: false, grp: nd,
        fold: '+ ' + rest.map(shortName).join(' · '), temp: false, rest: true,
      });
    }
    // ...and the ones on their way out, back where they were
    if (this.dying.size) {
      const pairs = [...this.dying.entries()].sort((a, b) => a[1].at - b[1].at);
      for (const [id, { at, prev, gid }] of pairs) {
        const d = layerDef(id); if (!d) { this.dying.delete(id); continue; }
        // straight after the row it followed — and when that row is in a group
        // this lane was not in, past the rest of that group (its remainder row,
        // its kids still closing), which were never between the two
        const k = prev === null ? 0 : out.findIndex((r: any) => r.key === prev) + 1;
        let i = prev !== null && k === 0 ? Math.min(at, out.length) : k;
        const pg = i > 0 ? out[i - 1].grp?.id ?? null : null;
        while (pg !== null && pg !== gid && i < out.length && out[i].grp?.id === pg) i++;
        out.splice(i, 0, {
          key: id, label: d.name, si: d.si, kind: d.kind,
          isCur: d.facet === 'all' && d.subject !== 'CO', isRegion: d.kind === 'region',
          dying: true, layerId: id, detail: Layers.detail(id), hidden: true, grp: null,
          fold: '', temp: false,
        });
      }
    }
    return out;
  },
  /* ── WHEN THERE IS NO PANEL, THE CANVAS NAMES ITS OWN BANDS ────────────────
     The panel can be away for two different reasons and this file deliberately
     cannot tell them apart:

       · the reader pressed the switch on the layer bar and put it away, to get
         the plot's width back on a tablet or to clear a phone screen; or
       · it was never up — below 760px a fresh visit starts with a clear canvas
         (layerpanel.ts, THE SWITCH), because a 232px drawer over a 390px phone
         is not a first sight of anything.

     Either way the canvas takes its own names back the moment it is not
     showing: the 118px gutter returns, each band draws its swatch and its
     label, and the header pad grows to a full strip to hold them.

     ONE TEST DECIDES IT — does the panel element have any width. Not a flag,
     not a media query read twice, not a copy of the switch's state: the panel
     is measured, here, on the frame that is being drawn. That is what makes it
     impossible for the two to disagree about who is labelling the bands, and it
     is why app.css closes the panel with `display:none` and nothing else —
     anything that left the element measurable would leave this test lying. */
  panelOn() {
    const el = $<HTMLElement>('#layerPanel');
    return !!(el && el.clientWidth > 0);
  },
  gutter() { return this.panelOn() ? GUT : GUT_SOLO; },
  /** A layer left the board -- close its band rather than deleting it. */
  closeLayer(id: string) {
    // read the board BEFORE the caller takes the lane off it
    const order = Layers.lanes();
    const at = order.findIndex(r => r.t === 'L' && r.id === id);
    this._noSnap = true;
    if (at < 0) return;                     // not drawn, so there is nothing to close
    const p = at > 0 ? order[at - 1] : null;
    const prev = !p ? null : p.t === 'G' ? 'g:' + p.g.id : p.id;
    this.dying.set(id, { at, prev, gid: Layers.groupOf(id)?.id ?? null });
  },
  /** Is this band key a curated lane? Kept for vertical.ts and the legend. */
  isCurated(key: string) { return LANES.some(L => L.key === key); },
  /**
   * Is this EVENTS tuple in a layer that is on the board, visible, and asked
   * for at its layer's detail? The vertical projection filters its columns
   * through this, so the two projections cannot disagree about what is showing
   * even though only one of them has the panel.
   */
  /** The detail its layer is set to, or `normal` when it has no layer at all. */
  detailOfEvent(ev: any[]): Detail {
    const id = layerIdOfEvent(ev);
    return id ? Layers.detail(id) : 1;
  },
  evVisible(ev: any[]): boolean {
    if (this.off.has(ev[6])) return false;
    const id = layerIdOfEvent(ev);
    if (!id || !Layers.has(id) || !Layers.visible(id)) return false;
    const d = layerDef(id); if (!d) return false;
    return passesDetail(Layers.detail(id), d.kind, ev[4] || 3,
      ev[7] || (ev[1] ? 'episode' : 'moment'), ev[0], ev[1] || 0);
  },
  // COMPAT SHIM for the vertical projection: same tuple shape as ever, but the
  // set of bands is now "every band with at least one visible layer" rather
  // than "the regions plus whichever lens chips are pressed". The bh numbers
  // are frozen constants consumed only by VT's railWidth.
  bands(): [string, string, number, number | null][] {
    const live = new Set<string>();
    for (const id of Layers.ids()) {
      if (!Layers.visible(id)) continue;
      const d = layerDef(id); if (d) live.add(d.subject);
    }
    const out: [string, string, number, number | null][] = [];
    if (live.has('CO')) out.push(['CO', 'Deep time', 34, null]);
    for (const L of LANES) if (live.has(L.key)) out.push([L.key, L.label, 88, L.si]);
    const REG: [string, string, number][] = [
      ['EU', 'Europe', 0], ['ME', regionName('ME'), 1], ['AS', 'Asia', 2], ['AM', 'Americas', 3]];
    for (const r of REG) if (live.has(r[0])) out.push([r[0], r[1], 86, r[2]]);
    return out.length ? out : [['CO', 'Deep time', 34, null]];
  },
  span() { return this.d1 - this.d0; },

  // ---- the piecewise screen mapping (shared tv/ty; d0/d1 stay in YEARS) ----
  x(y: number, G: number, Wp: number) {
    const v0 = tv(this.d0), v1 = tv(this.d1);
    return G + (tv(y) - v0) / ((v1 - v0) || 1) * Wp;
  },
  /** The same x, read off the LATCHED window instead of the live one. Anything a
   *  LAYOUT decision depends on has to be measured here or it is a per-frame
   *  input, which is the one thing the ladder exists to remove — see the event
   *  packing in layout(), whose row table this coordinate makes bit-frozen. */
  xLatch(v: number, G: number, Wp: number) {
    const v0 = this._lwV0, v1 = this._lwV1;
    return G + (v - v0) / ((v1 - v0) || 1) * Wp;
  },
  ix(x: number, G: number, Wp: number) {
    const v0 = tv(this.d0), v1 = tv(this.d1);
    return ty(v0 + (x - G) / Wp * (v1 - v0));
  },
  /**
   * Zoom about an anchor year by factor f, in v-space. INVARIANT: x is affine in tv
   * with x(anchor) = G + frac·Wp before and after by construction, so the year under
   * the cursor never moves — at the seam and in deep time alike.
   */
  zoomBy(anchorYear: number, f: number) {
    const v0 = tv(this.d0), v1 = tv(this.d1), vc = tv(anchorYear);
    const frac = (vc - v0) / ((v1 - v0) || 1);
    const spanV = clamp((v1 - v0) * f, 8, VFULL);
    const [nv0, nv1] = clampV(vc - frac * spanV, vc - frac * spanV + spanV);
    this.d0 = ty(nv0); this.d1 = ty(nv1);
  },
  /** The span→importance ladder in its old continuous form. NOT a layout driver
   *  any more — the rung is (see STEPS). Kept because the vertical projection
   *  and the zoom readout still speak it. */
  levelFor(S: number) { if (S <= this.THR[5]) return 5; if (S <= this.THR[4]) return 4; if (S <= this.THR[3]) return 3; if (S <= this.THR[2]) return 2; return 1; },
  /**
   * THE OLD FADE RAMP. It used to be the whole level-of-detail system: a
   * smoothstep over a 1.6× band of spans, multiplied into every row's height,
   * so every wheel notch was a layout event. The ladder replaced it — see the
   * note above STEPS — and nothing in this file calls it any more. It stays
   * because vertical.ts exposes it as TL.alphaFor and because the number it
   * returns is still the honest answer to "how close is this span to the
   * threshold for this level".
   */
  alphaFor(lvl: number, S: number, isLens: boolean) {
    const t = this.THR[lvl] * (isLens ? 2.5 : 1); if (!isFinite(t)) return 1;
    if (S <= t) return 1;
    const p = (S - t) / (t * 0.6);
    if (p >= 1) return 0;
    return 1 - p * p * (3 - 2 * p);
  },

  /* ══ THE LADDER ══════════════════════════════════════════════════════════
     Everything the rung decides, and the only place it is decided. */

  /** The window's width in v — the zoom coordinate. Pan-invariant by construction. */
  vspan() { return tv(this.d1) - tv(this.d0); },
  /** Which rung a v-span belongs on, ignoring hysteresis. Boot and reporting. */
  stepAt(vs: number) { let i = STEPS.length - 1; while (i > 0 && vs > STEPS[i].v) i--; return i; },
  step: -1,                    // the rung we are standing on; −1 until the first layout
  _stepFrom: -1,               // the rung the live settle is climbing FROM
  _sT0: 0,                     // when that settle started (0 = nothing settling)
  _sMs: SETTLE_MS,             // how long it runs: a rung's settle or a fold
  _sOut: false,                // a fold eases out; a rung's settle eases in and out
  _pk0: new Map<string, number>(),   // each pocket's drawn height when the fold began
  /**
   * Every threshold crossing, newest last, capped at 64. `ms` is what the settle
   * ACTUALLY cost, measured from the crossing to the frame the last band arrived
   * — not the nominal SETTLE_MS, because the slew limiter can and does stretch a
   * big one. It stays −1 when the next crossing arrived first and superseded it,
   * which is what a flick through six rungs looks like in here. Read it from the
   * console: __tl.TL.xlog.
   */
  xlog: [] as { step: number; from: number; span: number; vspan: number; pitch: number; tier: number; at: number; ms: number }[],
  _xPend: null as null | { step: number; from: number; span: number; vspan: number; pitch: number; tier: number; at: number; ms: number },
  /**
   * Read the ladder. Called once per layout, before anything else looks at the
   * rung. Returns true on the frame a threshold was crossed.
   *
   * HYSTERESIS, both ways: the next rung's door opens at 0.91× its threshold
   * and the one you are on closes at 1.09× of yours, so the two tests can never
   * both be true and a wheel parked on a boundary has nothing to chatter
   * between. A single frame may climb several rungs (a flick, a preset flight);
   * that is still ONE settle, to wherever it landed.
   */
  stepTick(now: number): boolean {
    const vs = this.vspan();
    if (this.step < 0) {                       // boot: arrive on a rung, do not climb to it
      this.step = this.stepAt(vs); this._stepFrom = this.step; return false;
    }
    let i = this.step;
    while (i + 1 < STEPS.length && vs <= STEPS[i + 1].v * (1 - HYST)) i++;
    while (i > 0 && vs > STEPS[i].v * (1 + HYST)) i--;
    if (i === this.step) return false;
    const from = this.step;
    this.step = i; this._stepFrom = from; this._sT0 = now; this._sMs = SETTLE_MS; this._sOut = false;
    // every drawn height becomes this settle's starting point, so the ease runs
    // from where the eye last saw the band rather than from the old target
    for (const st of this._dh.values()) { st.r0 = st.row.slice(); st.e0 = st.ev.slice(); st.h0 = st.head; }
    this._relatch = true;                      // the layout window follows the rung
    const e = {
      step: i, from, span: this.span(), vspan: vs,
      pitch: STEPS[i].pitch, tier: STEPS[i].tier, at: now, ms: -1,
    };
    this._xPend = e;
    this.xlog.push(e); if (this.xlog.length > 64) this.xlog.shift();
    return true;
  },
  /** How far through the settle, eased. 1 when nothing is settling. */
  settleP(now: number) {
    if (this._sT0 <= 0) return 1;
    const p = clamp((now - this._sT0) / this._sMs, 0, 1);
    if (p >= 1) { this._sT0 = 0; this._stepFrom = this.step; return 1; }
    return this._sOut ? 1 - (1 - p) * (1 - p) : p * p * (3 - 2 * p);
  },
  /** A FOLD: every band, row and pocket eases from where it is drawn now to
   *  its new target over FOLD_MS, on the settle's own machinery. Reduced
   *  motion snaps (layout()), so the clock is not started at all. */
  fold() {
    this._noSnap = true;
    if (reduceMotion()) return;
    this._sT0 = performance.now(); this._sMs = FOLD_MS; this._sOut = true; this._stepFrom = this.step;
    for (const st of this._dh.values()) { st.r0 = st.row.slice(); st.e0 = st.ev.slice(); st.h0 = st.head; }
    this._pk0 = new Map(this._pk);
  },
  /** The visible importance tier for a layer: the rung's, offset by its detail dial.
   *  `detailed` means "everything we hold", which cannot mean "…once you have zoomed
   *  far enough in"; a curated lane is worth one tier more, exactly as the old ×2.5
   *  on its threshold was. */
  tierOf(detail: Detail, isCur: boolean, i = -1) {
    if (detail === 2) return 5;
    // −1 means "the rung we are on", and before the first layout has run there is
    // not one yet — the vertical projection can ask through TL.lodOf at boot.
    const k = i >= 0 ? i : this.step >= 0 ? this.step : this.stepAt(this.vspan());
    return clamp(STEPS[k].tier + (isCur ? 1 : 0), 1, 5);
  },
  showsAt(lvl: number, detail: Detail, isCur: boolean, i = -1) {
    return lvl <= this.tierOf(detail, isCur, i);
  },
  /* ── THE ARRIVAL FADE, AND WHY IT IS A FUNCTION OF THE ZOOM ──────────────
     "Connections now have the nice fade-in that timeline had before,
     re-introduce this fade to Timeline. Make sure the fade in out is smoooth."

     ⑧ still runs the ORIGINAL ramp — alphaFor(lvl, span), a smoothstep spread
     across a 1.6× band of spans. That is what makes a mark there ARRIVE: it
     comes up under the hand, in proportion to how far the wheel has been turned,
     and turning the wheel back takes it away again along the identical curve.
     When the ladder replaced that ramp here it was lost. Qualification became
     the rung's hard `lvl <= tier` test, so a whole tier switched on at once,
     eased only by a 230ms settle clock fired at the crossing — and a clock is
     not the gesture. It cannot be reversed half way; a second crossing landing
     mid-fade restarted it from the wrong end, so a mark sitting at 0.5 JUMPED to
     1; and 230ms of a tier appearing reads as a blink, not as an arrival.

     So the fade is a pure function of the v-span again, and of nothing else:

       kOn(lvl)  the FIRST rung whose tier admits this mark. STEPS' tiers are
                 non-decreasing, so this is well defined, and being a property of
                 the mark and its lane rather than of the zoom, it is cached.
       vIn       that rung's door, hysteresis included: STEPS[kOn].v·(1−HYST).
       vTo       the NEXT rung's door — one rung of wheeling, ~25 notches.
       u         log(vIn/vs) / log(vIn/vTo), clamped, then smoothstepped.

     THE TWO ENDS ARE WHAT MAKE IT SMOOTH IN BOTH DIRECTIONS. Zooming in, the
     rung's door opens at exactly vs = vIn, where u = 0: the mark joins the
     layout at alpha ZERO and grows from there. Zooming out, alpha is back to
     zero at vIn, while the rung itself is not given up until vs exceeds
     STEPS[kOn].v·(1+HYST) — so the mark is already invisible across the whole
     width of the dead band before its membership lapses. It cannot pop in and it
     cannot pop out. Smoothstep has zero derivative at both ends, so there is no
     corner at either one, and because alpha is a function of the window and not
     of a clock, reversing the wheel retraces the curve exactly.

     AND IT MOVES NOTHING. This is alpha, and only alpha. A row's height is still
     `want`, the rung's binary demand; membership in `vis` and in the event
     packer is still the rung's binary `on`; the latched window still decides
     every x. Between rungs the layout stays bit-frozen exactly as it was — it is
     only the INK that is now a continuous function of the zoom.

     MONOTONICITY HOLDS BY CONSTRUCTION: alpha is non-decreasing as vs falls and
     `on` only ever opens, so a mark visible at rung N is visible at rung N+1 at
     greater-or-equal alpha. Zooming in can still only add. */
  _kOn: new Map<string, number>(),
  kOn(lvl: number, detail: Detail, isCur: boolean) {
    const key = lvl + '|' + detail + '|' + (isCur ? 1 : 0);
    const hit = this._kOn.get(key); if (hit !== undefined) return hit;
    let k = 0; while (k < STEPS.length - 1 && !this.showsAt(lvl, detail, isCur, k)) k++;
    this._kOn.set(key, k);
    return k;
  },
  /** How far this mark has ARRIVED, 0..1, read off the live v-span and nothing else. */
  lodFade(lvl: number, detail: Detail, isCur: boolean) {
    const k = this.kOn(lvl, detail, isCur);
    if (k <= 0) return 1;                    // admitted at the widest rung: it never arrives
    const vIn = STEPS[k].v * (1 - HYST);
    const vTo = (k + 1 < STEPS.length ? STEPS[k + 1].v : STEPS[k].v / 1.456) * (1 - HYST);
    const u = clamp(Math.log(vIn / Math.max(this.vspan(), 1e-6)) / Math.log(vIn / vTo), 0, 1);
    return u * u * (3 - 2 * u);
  },
  /* ── THE LATCHED LAYOUT WINDOW ───────────────────────────────────────────
     layout() decides occupancy against THIS window; render() draws at the live
     one. It is re-latched on exactly three things: the first frame, a rung
     crossing, and a PAN — a frame that moved the window without changing its
     v-span. A wheel changes the v-span every frame, so a wheel never re-latches,
     which is the whole of "bit-frozen between rungs": there is no per-frame
     input left for the span to move. */
  _lwV0: 0, _lwV1: 0, _lwOn: false,
  _pV0: 0, _pV1: 0,                            // last frame's live window, in v
  _relatch: false,
  /**
   * THE SOFT WINDOW, in v against the latch. How much of the padded window an
   * extent is inside: 1 for anything that touches it AT ALL — a spread crossing
   * the whole screen must never dim from pan maths, and the viewport edges must
   * never look permanently faded — then a smoothstep 1→0 across a pad 30% of
   * the window wide, which lives entirely off-screen. Panning something away
   * shrinks its row instead of deleting it.
   */
  winV(a: number, b: number) {
    const v0 = this._lwV0, v1 = this._lwV1, pad = (v1 - v0) * PAD_FRAC;
    const d = a > v1 ? a - v1 : (b < v0 ? v0 - b : 0);
    if (d <= 0) return 1;
    if (d >= pad) return 0;
    const p = d / pad;
    return 1 - p * p * (3 - 2 * p);
  },

  // ---- the spread corpus: membership + PERMANENT lane packing --------------
  // ONE CORPUS PER LAYER, not per band. A layer is a subject x a kind, so its
  // membership is a predicate over the same three sources as before -- EVENTS
  // durations, POLIS polities, REL.spreads -- routed through layers.ts's single
  // facetOf() decision, deduped by exact name so an EVENTS row does not shadow
  // the polity it duplicates. That dedupe is PER LAYER: an EVENTS span and a
  // polity land in different layers (Essentials vs States & empires), so it
  // cannot catch a state written twice — the corpus must not hold one (events.ts,
  // "A STATE IS DRAWN ONCE"). Packed ONCE per corpus in year space, zero-gap
  // (abutting spreads share a row -- the Gantt look), canonical order
  // (level asc, peak desc, type, duration desc, start asc, id asc).
  //
  // Packing per LAYER rather than per band is the whole reason a detail dial
  // can work: Europe's wars are packed against each other now instead of being
  // buried under fourteen level-1 empires, so "Europe . Wars" at `normal` is a
  // readable two rows rather than row seven of a region band.
  _corpus: null as null | { sig: string; byLayer: Map<string, SpreadItem[]> },
  ensureCorpus() {
    const defs = layerDefs();
    const nBel = (BELIEFS.systems || []).reduce((n: number, sy: any) => n + (sy.streams || []).length, 0);
    const sig = EVENTS.length + '|' + POLITIES.length + '|' + REL.spreads.length + '|' + defs.length + '|' + nBel + '|' + guestVer();
    if (this._corpus && this._corpus.sig === sig) return this._corpus.byLayer;
    const byLayer = new Map<string, SpreadItem[]>();
    for (const d of defs) byLayer.set(d.id, []);
    // anchors: a mark banded elsewhere that a layer adopts (Mozart's lifespan
    // is banded MU, because a composer's life belongs in Music -- and the
    // Mozart layer is a study OF him, so it needs the bar too).
    const anchor = new Map<string, string[]>();
    for (const d of defs) for (const a of d.anchors || []) {
      const arr = anchor.get(a) || []; arr.push(d.id); anchor.set(a, arr);
    }
    // …and a GUEST is an anchor for the session: a subject the reader asked to
    // see in a lane that does not file it (layers.ts contextsOf/chooseContext)
    for (const [lane, ids] of guestEntries()) for (const a of ids) {
      const arr = anchor.get(a) || []; if (!arr.includes(lane)) arr.push(lane); anchor.set(a, arr);
    }
    const push = (id: string | null, it: SpreadItem) => {
      if (!id) return; const arr = byLayer.get(id); if (arr) arr.push(it);
    };
    // anchors reach polities, spreads and belief streams too (an own lane can hold any span)
    const adopt = (it: SpreadItem) => { for (const id of anchor.get(it.id) || []) push(id, { ...it }); };
    for (const e of EVENTS) {
      if (!e[1]) continue;                             // moments belong to the event stratum
      const it: SpreadItem = {
        id: evId(e), name: e[2], start: e[0], end: e[1], cat: e[6] || 'power',
        type: e[7] || 'episode', lvl: e[4] || 3, sharpness: sharpnessOf(e[7], e[9]),
        // NOTE (not changed here, deliberately -- it is the founder's call): a
        // hand-authored spread has an importance LEVEL and no weight curve, so
        // peak is 0, and the packer breaks ties inside a level by peak.
        note: '', tags: e[5] || '', peak: 0, row: -1, ev: e,
        v0: tv(e[0]), v1: tv(e[1]),
      };
      push(layerIdFor(e[3], it.cat, it.type), it);
      for (const id of anchor.get(it.id) || []) push(id, { ...it });
    }
    for (const p of POLITIES) {
      const band = p.region === 'AF' ? 'ME' : p.region;
      const pit: SpreadItem = {
        id: 'polity:' + p.id, name: p.name, start: p.start, end: p.end, cat: 'power',
        type: 'polity', lvl: polityLvl(p), sharpness: 0.85,
        note: p.note || '', tags: '', peak: peakOf(p.weight), row: -1, ev: null,
        v0: tv(p.start), v1: tv(p.end),
      };
      push(layerIdFor(band, 'power', 'polity'), pit);
      adopt(pit);
    }
    for (const sp of REL.spreads) {
      const fp = sp.footprint && sp.footprint.length ? sp.footprint[0] : null;
      const band = fp ? regionOf(fp.lat, fp.lon) : null;
      if (!band) continue;
      const cat = SPREADCAT[sp.kind] || 'society';
      const sit: SpreadItem = {
        id: 'spread:' + sp.id, name: sp.name, start: sp.start, end: sp.end,
        cat, type: 'spread', lvl: lvlOfWeight(peakOf(sp.weight)), sharpness: sp.sharpness ?? 0.25,
        note: sp.note || '', tags: '', peak: peakOf(sp.weight), row: -1, ev: null,
        v0: tv(sp.start), v1: tv(sp.end),
      };
      push(layerIdFor(band, cat, 'spread'), sit);
      adopt(sit);
    }
    // THE BELIEF STREAMS. layers.ts has always said where one lives — the
    // ideology system's streams in Political ideologies, every other system's
    // in Religion (factsOf) — so a landing on Confucianism opened Religion and
    // then found nothing to show: the streams were never in the corpus. The
    // owner (10. 12. 2026): "when i click on confucianism i should be able to
    // see its line". They are spreads like any other: a start, the end the
    // card claims (a division is not a death), a weight curve for the level.
    for (const sys of (BELIEFS.systems || [])) for (const st of (sys.streams || [])) {
      if (!st || !st.id || !Number.isFinite(st.start)) continue;
      const end = beliefLifeEnd(st.id) || st.end;
      if (!(end > st.start)) continue;
      const bit: SpreadItem = {
        id: 'belief:' + st.id, name: st.name || st.id, start: st.start, end,
        cat: 'belief', type: 'belief', lvl: lvlOfWeight(peakOf(st.weight || [])), sharpness: 0.3,
        note: st.note || '', tags: '', peak: peakOf(st.weight || []), row: -1, ev: null,
        v0: tv(st.start), v1: tv(end),
      };
      push(sys.id === 'ideology' ? 'pi' : 'rl', bit);
      adopt(bit);
    }
    for (const entry of byLayer) {
      const items = entry[1];
      const names = new Set(items.filter(i => !i.ev).map(i => i.name.toLowerCase()));
      const kept = items.filter(i => !(i.ev && names.has(i.name.toLowerCase())));
      // DEVIATION from the architect's exact key (level, duration, peak): peak weight
      // outranks duration inside a level, so the top rows hold what actually loomed
      // largest (Rome, the big empires) rather than whatever merely lasted longest.
      // And at equal level/peak, collective phenomena outrank individual lives, or a
      // 90-year lifespan buries the 14-year Bauhaus.
      const typeRank = (t: SpreadItem) => (t.type === 'life' ? 1 : 0);
      kept.sort((a, b) => a.lvl - b.lvl
        || b.peak - a.peak
        || typeRank(a) - typeRank(b)
        || (b.end - b.start) - (a.end - a.start)
        || a.start - b.start
        || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const rows: SpreadItem[][] = [];
      for (const it of kept) {                          // zero-gap interval packing
        let r = 0;
        for (; r < rows.length; r++) if (!rows[r].some(o => it.start < o.end && o.start < it.end)) break;
        if (r === rows.length) rows.push([]);
        rows[r].push(it); it.row = r;
      }
      byLayer.set(entry[0], kept);
    }
    this._corpus = { sig, byLayer };
    return byLayer;
  },

  /* ══ THE REGION'S BARS, BEFORE ANY LANE IS LAID OUT (11. 12. 2026) ═══════
     Two rules used to be answered inside ONE lane, and the region stopped
     being one lane when it split into Essentials, States & empires and the
     library facets:
       · THE ZONE-CAP FOLD (fold.ts). "Qin unifies China" is a dot in Asia ·
         Essentials; the Qin dynasty it caps is a bar in Asia · States &
         empires. Asked of its own lane only, the fold never fired, so every
         curated founding stood as a dot beside the bar it is the edge of.
       · ESSENTIALS OWNS THE OVERVIEW (coordinator, 11. 12. 2026). "The
         Renaissance" is a spread in Europe · Essentials and an era row in
         Europe · Art & culture; "Industrial Revolution" the same with Science.
         With both lanes on the board the library copy goes; with Essentials
         folded or off, it shows.
     So this runs once per frame, before PHASE A, over every region lane on
     the board, with the SAME admission test PHASE A gives a bar (the dial,
     the window, the rung, the selection) — keep the two in step. Keyed by
     lane key; a region's lanes share one entry. */
  regionBars(defs: LaneDef[], byLane: Map<string, SpreadItem[]>, sel: string | null, rels: ReturnType<typeof relOf> | null, q: string) {
    type RB = { bars: Set<string>; essNames: Set<string>; matched: Set<string> };
    const byRegion = new Map<string, RB>();
    const out = new Map<string, { rb: RB; ess: boolean }>();
    for (const def of defs) {
      if (def.kind === 'group' || def.hidden || !def.layerId) continue;
      const ld = layerDef(def.layerId);
      if (!ld || !['EU', 'ME', 'AS', 'AM'].includes(ld.subject) || ld.facet === 'all') continue;
      let rb = byRegion.get(ld.subject);
      if (!rb) byRegion.set(ld.subject, rb = { bars: new Set(), essNames: new Set(), matched: new Set() });
      out.set(def.key, { rb, ess: ld.facet === 'ess' });
      for (const it of byLane.get(def.key) || []) {
        if (this.off.has(it.cat)) continue;
        const landed = Layers.isLanded(it.id);
        if (!passesDetail(def.detail, def.kind as any, it.lvl, it.type, it.start, it.end) && !landed) continue;
        if (this.winV(it.v0, it.v1) <= 0.02) continue;
        if (!this.showsAt(it.lvl, def.detail, def.isCur) && !landed && !lit(it.id, sel, rels)) continue;
        rb.bars.add(it.id);
        // only a record that is not an EVENTS row claims the name, as in
        // ensureCorpus's own per-layer dedupe — an adopted big war does not
        if (ld.facet === 'ess' && !it.ev) rb.essNames.add(it.name.toLowerCase());
      }
    }
    // a search for a folded founding lights its bar, in whichever lane it is
    if (q) for (const t in FOLD) {
      const ev = EVENTS.find(e => e[2] === t);
      if (ev && queryMatch({ name: t, tags: ev[5] || '', start: ev[0], end: ev[1] }, this.q) > 0) {
        for (const rb of byRegion.values()) rb.matched.add(FOLD[t].spread);
      }
    }
    return {
      /** the founding's bar is drawn somewhere in this lane's region */
      folds: (laneKey: string, spreadId: string) => !!out.get(laneKey)?.rb.bars.has(spreadId),
      /** a library lane's EVENTS copy of a bar its region's Essentials draws */
      shadowed: (laneKey: string, it: SpreadItem) => {
        const o = out.get(laneKey);
        return !!o && !o.ess && !!it.ev && it.id !== sel && !Layers.isLanded(it.id)
          && o.rb.essNames.has(it.name.toLowerCase());
      },
      matched: (laneKey: string, id: string) => !!out.get(laneKey)?.rb.matched.has(id),
    };
  },

  /**
   * THE DETAIL DIAL, WHERE THE RENDERER HONOURS IT.
   *
   * `normal` is deliberately a no-op against the old behaviour: the zoom LOD
   * decides, exactly as it always did. `less` never reaches here at all -- the
   * layer's membership was already cut by passesDetail(). `detailed` is the one
   * that changes the gate, and it removes it: "everything we hold" cannot mean
   * "...once you have zoomed far enough in", so a detailed layer draws every
   * mark it owns at every span, and the only thing that can still take one away
   * is the viewport physically running out of room.
   */
  lodOf(lvl: number, span: number, isCur: boolean, detail: Detail) {
    return this.showsAt(lvl, detail, isCur) ? 1 : 0;
  },

  /* ── ONE LABEL SIZE, EVERYWHERE (SPEC-2, the owner 10. 12. 2026: "i dont
     like the font change") ─────────────────────────────────────────────────
     The label fonts used to grow with the rung, so a decade's fat bar drew its
     name at ~15–20px while the docked chip above it said the same name at 11.
     Now a bar's name is the system's 13/600 on any bar, at any zoom, selected
     or not — 12/600 on a SHORT bar (under BAR_TALL px, where 13 would crowd the
     fill) and on the crowded rung of the never-drop ladder. A name beside its
     mark keeps the size at 500. Event names are 12. Selection is a ring, never
     type. Constant strings also keep ellipsize()'s cache warm for good. */
  _fStep: -1, _fIn: '', _fUi: '', _fInS: '', _fUiS: '', _fOut: '', _fOutS: '',
  fonts() {
    if (this._fStep === 0) return;
    this._fIn = fontUI(13, 600);
    this._fInS = fontUI(12, 600);
    this._fOut = fontUI(13, 500);
    this._fOutS = fontUI(12, 500);
    this._fUi = fontUI(12);                 // event names
    this._fUiS = fontUI(11);
    this._fStep = 0;
  },

  /**
   * PLAN ONE ROW'S LABELS, ALL OF THEM, BEFORE ANY OF THEM IS DRAWN.
   *
   * The read of the whole thing is in the never-drop note above TIER_H. What is
   * here is the mechanism, and it has exactly three moving parts:
   *
   *   · THE ORDER IS IMPORTANCE, NOT x. The old pass walked the row left to
   *     right and carried a single `prevEnd`, so the mark that happened to be
   *     further left took the space first whatever it was worth. Sorting by
   *     (level, then the wider footprint, then x) is what makes "degrade the
   *     LESS important neighbour first" true by construction rather than by a
   *     special case: by the time a lvl-4 mark asks for a gap, every lvl-1 and
   *     lvl-2 mark in the row has already been served.
   *   · A CLAIM IS AN INTERVAL, NOT A HIGH-WATER MARK. Every granted label
   *     reserves its own [x, x+w]; a candidate is tested against every mark's
   *     footprint AND every claim already granted. `prevEnd` could only ever
   *     describe the rightmost thing so far, which is why a mark's own clear
   *     left gap could be refused for a label a hundred pixels away.
   *   · THE FRAME IS AN OBSTACLE LIKE ANY OTHER. Nothing may be granted outside
   *     [G, right], so a label cannot be half-painted against the gutter — the
   *     map's rule ("a half-label is a collision with the frame"), which is what
   *     turned "Writing invented (Sumer)" into "g invented (Sumer)" and
   *     "Madagascar" into "adagascar" before it. A mark whose own footprint is
   *     entirely off the plot gets no label at all: a name with nothing under it
   *     is worse than a name you have to pan to.
   *
   * `marks` is not mutated. ctx.font IS — every caller sets its own font before
   * it next draws, because the planner has to change it to measure.
   */
  planLabels(ctx: CanvasRenderingContext2D, marks: LabMark[], G: number, right: number,
    inF: string, uiF: string, inS: string, uiS: string): LabPlan[] {
    const n = marks.length;
    const plan: LabPlan[] = new Array(n).fill(NO_LAB);
    if (!n) return plan;
    const claims: number[][] = [];
    // Marks are separated by 4px from any label, the same clearance the old
    // `nx - 4` test gave. A mark is never an obstacle to its OWN label: the ±7/9
    // anchors already put the text clear of it.
    const stopR = (self: number, from: number) => {
      let end = right;
      const hit = (a: number, b: number) => {
        if (b <= from) return;                       // entirely left of the run
        if (a <= from) { if (from < end) end = from; return; }   // straddles it: no run
        if (a < end) end = a;
      };
      for (let k = 0; k < n; k++) if (k !== self) hit(marks[k].a - 4, marks[k].b + 4);
      for (const c of claims) hit(c[0], c[1]);
      return end;
    };
    const stopL = (self: number, to: number) => {
      let start = G;
      const hit = (a: number, b: number) => {
        if (a >= to) return;
        if (b >= to) { if (to > start) start = to; return; }
        if (b > start) start = b;
      };
      for (let k = 0; k < n; k++) if (k !== self) hit(marks[k].a - 4, marks[k].b + 4);
      for (const c of claims) hit(c[0], c[1]);
      return start;
    };
    const grant = (i: number, mode: 'right' | 'left', text: string, font: string, x: number, w: number) => {
      claims.push([x, x + w]);
      plan[i] = { mode, text, font, x, w };
      return true;
    };
    /** An INSIDE label claims nothing: it sits on its own mark, and a mark is
     *  already an obstacle to everything else. `give` hands back some of the
     *  6px-a-side air the caller reserved: air is leading, and leading comes
     *  down with the type, so the reduced-size rung is allowed 4px a side. */
    const inside = (i: number, font: string, min: number, give = 0) => {
      const m = marks[i];
      if (!(m.iw + give > 0)) return false;
      ctx.font = font;
      const t = ellipsize(ctx, m.name, m.iw + give, font, min);
      if (!t) return false;
      plan[i] = { mode: 'in', text: t, font, x: m.ix - give / 2, w: textW(ctx, t, font) };
      return true;
    };
    /** Right first, then left — a name reads off its mark the way the page does.
     *  `min` 0 means "the whole name or nothing"; anything else lets it be cut
     *  into whatever run is actually there, and the side that keeps MORE of the
     *  name wins. */
    const outside = (i: number, font: string, min: number) => {
      const m = marks[i];
      ctx.font = font;
      const whole = textW(ctx, m.name, font);
      const eR = stopR(i, m.rx);
      if (m.rx + whole <= eR) return grant(i, 'right', m.name, font, m.rx, whole);
      const sL = stopL(i, m.lx);
      if (m.lx - whole >= sL) return grant(i, 'left', m.name, font, m.lx - whole, whole);
      if (min <= 0) return false;
      const tR = ellipsize(ctx, m.name, eR - m.rx, font, min);
      const tL = ellipsize(ctx, m.name, m.lx - sL, font, min);
      if (tR && tR.length >= tL.length) return grant(i, 'right', tR, font, m.rx, textW(ctx, tR, font));
      if (tL) { const w = textW(ctx, tL, font); return grant(i, 'left', tL, font, m.lx - w, w); }
      return false;
    };
    const order: number[] = [];
    for (let i = 0; i < n; i++) if (marks[i].b > G && marks[i].a < right) order.push(i);
    order.sort((p, q) => marks[p].lvl - marks[q].lvl
      || (marks[q].b - marks[q].a) - (marks[p].b - marks[p].a)
      || marks[p].a - marks[q].a);
    /* A STUB IS NOT A NAME — but only the top tiers get to say so. The founder's
       rule is that a bar too narrow for its name shows as much of it as fits and
       never sits blank, and for most of the corpus that is exactly right: the
       name is ON the thing and the reader can finish it. It stops being right
       when the truncation keeps less than half the word. "World War I" on a 57px
       bar at 1875–1955 becomes "Wor…", and "Wor…" beside "World…" is two marks
       the reader cannot tell apart — while three hundred pixels of empty row sat
       to the right of both, wide enough for either name whole.
       So for lvl ≤ 2 ONLY, a stub is held rather than accepted: the outside gap
       is tried first, and the stub comes back if the gap will not have it. Every
       other level keeps the founder's rule untouched. */
    const stub = (i: number) => {
      const t = plan[i].text;
      return t !== marks[i].name && (t.length - 1) * 2 < marks[i].name.length;
    };
    // NO STUBS (audit N13): "Th…", "Byza…", "Rom…" told nobody anything. A
    // cut name keeps at least STUB_MIN letters, and a stub of any level tries
    // the gap beside its bar before it is accepted.
    for (const i of order) {
      const nd = marks[i].lvl <= ND_LVL;
      const fi = marks[i].fi || inF, fo = marks[i].fo || uiF;
      const got = inside(i, fi, STUB_MIN);                   // 1
      if (got && !stub(i)) continue;
      if (outside(i, fo, 0)) continue;                       // 2
      if (nd && outside(i, uiS, 0)) continue;                // 3
      if (got) continue;                                     // …the stub stands
      if (nd && inside(i, inS, STUB_MIN, 4)) continue;       // 4
      if (outside(i, fo, STUB_MIN)) continue;                // 5
      if (nd) outside(i, uiS, STUB_MIN);                     // 6
    }
    return plan;
  },

  // ---- pure layout pass: filter, pack, measure → per-lane continuous rows ----
  // size() calls this before fitCanvas; render() paints from the SAME result, so the
  // canvas height and the painted content can never disagree. Read the CONTINUITY note
  // above the constants before touching anything below.
  //
  // _dh is the follower's state: what each lane's rows are DRAWN at right now. Keyed by
  // lane key and then by PERMANENT row index — never by a compacted index, or a row
  // opening above would shift every drawn height down one slot and pop the whole band.
  // Keying it permanently is also what makes the old "rows with nothing visible are
  // compacted out" step disappear: an empty row simply has target height 0.
  // r0/e0/h0 are the SETTLE'S ORIGIN: the drawn heights as they stood the frame
  // a rung was crossed. The follower eases from those to the rung's geometry,
  // and outside a settle they are ignored entirely.
  _dh: new Map<string, { row: number[]; ev: number[]; head: number; r0: number[]; e0: number[]; h0: number }>(),
  // the DRAWN pitch: the rung's pitch outside a settle, eased between two rungs
  // during one. render() reads it, so a rectangle grows with its row rather than
  // jumping to the new size and waiting for the slot to catch up. _aDraw is the
  // same thing for the rung's AIR, and the two are eased on the one settle clock,
  // so a row's mark and the space around it arrive together.
  _pDraw: 1, _aDraw: 1,
  /** The event packing per lane, and exactly what it was computed from (C12). */
  _evPk: new Map<string, {
    G: number; right: number; f: string; fs: string; mt: number; xs: number[]; ids: string[];
    pk: { slots: EvPackSlot[]; tiers: number };
  }>(),
  /** A spread row's pitch. THE MARK scales with the rung; THE GUTTER inside the
   *  row scales as sqrt(pitch) — leading, not separation. See the air note above
   *  STEPS. sqrt(1) === 1, so the reference rung is untouched. */
  spOf(p: number) { return (this.SP_PITCH - ROW_AIR) * p + ROW_AIR * Math.sqrt(p); },
  /** An event row's pitch, split the same way. */
  // never under 14: event names are a constant 12px now, at every rung
  epOf(p: number) { return Math.max(14, (this.EV_PITCH - EV_AIR) * p + EV_AIR * Math.sqrt(p)); },
  /* ── WHERE THE GLOBAL HEIGHT BUDGET USED TO BE, AND WHY IT IS GONE ────────
     There was a `budgetOf(air)` here and a pair of trim maps under it. The plot
     was held to a stage-height budget: every frame, the lane with the most rows
     gave one up until the total fitted, and what it gave up went into "+N more".

     THAT MECHANISM WAS THE BUG. A row costs spOf(pitch) pixels and the pitch
     grows with the rung, so the SAME budget buys FEWER ROWS the further in you
     zoom — and at the same time the rung's tier gate lets MORE marks qualify, so
     demand rises while capacity falls. Measured on the corpus at a fixed 1800–
     2000 window, the old ladder drew 67 marks at `centuries` and 58 nine rungs
     later; Europe's Essentials went from four spread rows to two, and Winston
     Churchill — permanently packed on row 2 — was evicted into "+3 more" at the
     `centuries` crossing and never came back. Twenty-six marks in all vanished
     ON THE WAY IN across the ladder. The founder, twice, in his own words:
     "when I zoom more he disappears… zoomed out I see more stuff than zoomed in.
     Remember? Google Earth, we should be zooming in to see more, adding the space
     as needed."

     So the budget is not tuned, it is retired. A lane's row cap is now exactly
     what its content asks for, and `asks` is a NON-DECREASING function of the
     rung (the tier gate only ever opens, the detail dial is zoom-independent and
     the window is latched), so the set of rows a lane shows — and therefore the
     set of marks, since a mark's row is permanent — can only ever GROW as the
     reader zooms in. That is the invariant, and it now holds by construction
     rather than by tuning: there is no longer any code path that can take a
     spread row away on the way in.

     WHAT PAYS FOR IT is the scroll FIX 2 already built. The sheet grows and the
     one shared scroller absorbs it; HMAX survives as the MINIMUM stage height
     (see size()), which is what keeps a short arrangement from floating as a slab
     in the middle of the ground. Measured on the default arrangement at the
     closest rung the plot is about 3.5 viewports tall, and the reader who zoomed
     that far in is asking for exactly that. */
  _snap: true,                              // next layout jumps straight to its target
  _noSnap: false,                           // …unless a user-initiated change wants the ramp
  _lastCw: 0,
  _lastLay: -1e9,
  _raf: 0,


  layout(cw: number): Layout {
    const G = this.gutter(), Wp = cw - G - 10;
    const solo = G !== GUT;                          // the canvas is naming its own bands
    const sel = SelStore.id;
    const rels = sel ? relOf(sel) : null;
    const q = this.q.toLowerCase();
    const ctx = this.cv.getContext('2d')!;
    const byLane = this.ensureCorpus();

    // ── the follower's clock. SNAP means "this is a new look, not a gesture": the
    // first paint, a resize, a return from another tab (nothing painted for
    // IDLE_MS), or prefers-reduced-motion. _noSnap is the one-shot the discrete
    // user actions set so their ramp survives an idle gap.
    const now = performance.now();
    const snap = (this._snap || this._lastCw !== cw || (now - this._lastLay) > IDLE_MS || reduceMotion())
      && !this._noSnap;
    const late = clamp((now - this._lastLay) / 16.7, 1, 4);   // a dropped frame owes the settle its distance
    this._snap = false; this._noSnap = false; this._lastCw = cw; this._lastLay = now;

    // ── THE RUNG, AND THE LATCH ────────────────────────────────────────────
    // Read the ladder FIRST: everything below is a function of the rung, and a
    // crossing has to have taken its snapshot before any of it is measured.
    this.stepTick(now);
    if (snap) { this._sT0 = 0; this._stepFrom = this.step; }   // a new look arrives whole
    const sp = this.settleP(now);
    const ST = STEPS[this.step], STF = STEPS[this._stepFrom < 0 ? this.step : this._stepFrom];
    const pT = ST.pitch;                                  // the rung's own pitch — the TARGET
    const pD = this._pDraw = STF.pitch + (pT - STF.pitch) * sp;   // …and the eased DRAWN one
    const aT = ST.air;                                    // the rung's air — the TARGET
    const aD = this._aDraw = STF.air + (aT - STF.air) * sp;       // …and the eased DRAWN one
    const SP = this.spOf(pT), EP = this.epOf(pT);
    const SPd = this.spOf(pD), EPd = this.epOf(pD);
    // the furniture between the BANDS, at this rung and at the drawn ease of it
    const GAP = GAP_H * aT, GAPd = GAP_H * aD;
    const HEAD = Math.min(MIN_LANE_H, HEAD_PAD * aT);     // never past the empty-lane floor
    this.fonts();
    const uiF = this._fUi;
    // The latch. A frame that moved the window without changing its v-span is a
    // PAN and the layout follows it, exactly as it always did; a frame that
    // changed the v-span is a ZOOM and the layout does not move at all.
    const lv0 = tv(this.d0), lv1 = tv(this.d1);
    const moved = lv0 !== this._pV0 || lv1 !== this._pV1;
    const sameSpan = Math.abs((lv1 - lv0) - (this._pV1 - this._pV0)) < 1e-9;
    // NOT on `snap`. Snapping is about the FOLLOWER — "do not ramp, arrive whole"
    // — and it must never change what the follower is arriving AT. It used to be
    // in this condition, and the effect was a layout that quietly re-fitted itself
    // whenever the reader wheeled half a rung in and then paused for IDLE_MS: a
    // jump with no gesture under it, which is precisely what the ladder is for.
    if (!this._lwOn || this._relatch || (moved && sameSpan)) {
      this._lwV0 = lv0; this._lwV1 = lv1; this._lwOn = true;
    }
    this._pV0 = lv0; this._pV1 = lv1; this._relatch = false;

    interface Draft {
      L: LaneLayout; vis: LSpread[]; gRaw: number[]; spare: boolean[];
      evRaw: number[]; evSpare: boolean[];
      gS: number[]; gE: number[]; cumS: number; cumE: number; hT: number;
      capS: number; capE: number;
    }
    const drafts: Draft[] = [];
    // ONE laneDefs() PER LAYOUT. regionBars and phase A used to call it once each —
    // it walks every layer and group, and the phone pan profile had the second walk
    // as the hottest self-time inside layout(). Its side effects (opening a newly
    // selected lane) are idempotent, so the second walk only ever returned the same rows.
    const defs = this.laneDefs();
    const region = this.regionBars(defs, byLane, sel, rels, q);   // the fold and Essentials' claim, across lanes

    // ══ PHASE A — what is visible, and how much height each row ASKS for ═════
    for (const def of defs) {
      const laneId = def.key;
      const isCur = def.isCur;
      const dying = !!def.dying;
      const detail = def.detail;
      const isExp = this.expanded.has(laneId);
      // THE EVENT STRATUM IS RATIONED BY THE RUNG. It used to pack into a flat
      // EVENT_CAP=3 for every band for ever (a density policy wearing the clothes
      // of a measurement), and then, briefly, into as many rows as physically
      // fitted — which made the stratum's height a per-frame number. The rung
      // says how many rows the stratum gets, the same way it says how tall a row
      // is; opening the lane by hand still overrides it.
      const eventCap = isExp ? EV_BOUND : ST.ev;
      // A GROUP'S HEADER STRIP is a lane with no content: a rule across the
      // plot, and a panel row whose height mirrors it (or, when the group is
      // collapsed, mirrors it plus every child band it is standing in for).
      const isGrp = def.kind === 'group';
      const corpus = isGrp || def.hidden ? [] : (byLane.get(laneId) || []);
      let nRows = 1;
      for (const it of corpus) if (it.row + 1 > nRows) nRows = it.row + 1;
      const gRaw = new Array<number>(nRows).fill(0);
      const spare = new Array<boolean>(nRows).fill(false);
      const vis: LSpread[] = [];
      const wants: number[] = [];
      for (const it of corpus) {
        if (this.off.has(it.cat)) continue;
        if (region.shadowed(laneId, it)) continue;            // Essentials draws it (regionBars)
        // THE DIAL IS ABSOLUTE AND COMES FIRST. It is a statement about content
        // ("only the turning points", "everything we hold"), so it is decided
        // before anything looks at the viewport or the zoom.
        // …except for the mark the reader was just BROUGHT to (Layers.landed): a
        // quiet polity lands without turning the dial up (layers.ts planReveal).
        if (!passesDetail(detail, def.kind as any, it.lvl, it.type, it.start, it.end) && !Layers.isLanded(it.id)) continue;
        const isMatch = !!q && queryMatch(it, this.q) > 0;      // a SpreadItem is a Haystack
        // SOFT WINDOW first, against the LATCH: the only cull is the pad, 30% of
        // the window away, so nothing can leave the layout in a single pan frame
        // — and nothing can leave it during a zoom at all.
        const wA = this.winV(it.v0, it.v1);
        if (wA <= 0.02) continue;
        // A LANDED ITEM KEEPS ITS PLACE (Layers.landed): the reader was brought
        // to it, so letting go of the card does not take it out of its row.
        const isLit = lit(it.id, sel, rels) || Layers.isLanded(it.id);
        const on = this.showsAt(it.lvl, detail, isCur);                 // at the rung we are ON
        // MEMBERSHIP IS THE RUNG'S. It is a boolean of the rung, the detail dial and
        // the selection — never of the live span — so it cannot change between rungs,
        // and the packing, the row demand and the fold set are all bit-frozen with it.
        // A SEARCH NEVER CHANGES IT (audit D8): every keystroke used to admit
        // the rung's hidden matches, so lanes moved ~13px and bars popped in and
        // out under the typing. A search dims what does not match; the board
        // keeps its shape, and the dropdown lands on what the rung leaves out.
        if (!on && !isLit) continue;
        // THE ROW'S HEIGHT IS THE RUNG'S DEMAND, never the fade. Heights are walked by
        // the limiter and alphas by the zoom; crossing the two over is what used to
        // make a fade and a growth fight each other.
        const want = (on || isLit) ? wA : 0.6 * wA;
        if (want > gRaw[it.row]) gRaw[it.row] = want;
        wants.push(want);
        // …and the alpha is the ARRIVAL FADE — see lodFade. The mark joins the layout
        // at zero on the frame the rung admits it and comes up over that rung; it is
        // back at zero before the rung is given up. Alpha only: nothing here moves.
        const lodA = (isLit ? 1 : on ? this.lodFade(it.lvl, detail, isCur) : 0.6) * wA;
        const x0 = this.x(it.start, G, Wp), x1 = this.x(it.end, G, Wp);   // LIVE — drawing only
        vis.push({ it, row: it.row, x0, x1, lodA, isMatch });
        if (it.id === sel) spare[it.row] = true;
      }
      /* §6 ROUND 2 · THE HEADER ROW. The open pocket's block, the first time a
         live band draws it, is lifted onto a row of its own right under the row
         it packed into; every later row moves one index down. The header row
         grows while the pocket is open and closes once it folds, and the block
         stands on its bottom edge — so it glides down one row as it opens and
         back up as it closes. */
      if (this.pocket && !this._hd.has(this.pocket) && !dying && !isGrp && !def.hidden) {
        const pv = vis.find(v => v.it.id === this.pocket);
        // another block's header row may still be folding on this very row: the
        // new one goes in under it (splitsIn keeps insertion order on a tie)
        if (pv && !this._pkAt.has(this.pocket) && kidsOf(this.pocket)) {
          const before = this.splitsIn(laneId).filter(x => x.r <= pv.it.row).length;
          this._hd.set(this.pocket, { lane: laneId, r: pv.it.row });
          this.spliceRow(laneId, pv.it.row + 1 + before, true);
        }
      }
      const splits = this.splitsIn(laneId);
      if (splits.length) {
        const nr = (q: number) => { let k = q; for (const x of splits) if (x.r < q) k++; return k; };
        const hdOf = new Map(splits.map((x, i) => [x.id, x.r + 1 + i]));
        const n2 = nRows + splits.length;
        gRaw.length = 0; for (let i = 0; i < n2; i++) gRaw.push(0);
        spare.length = 0; for (let i = 0; i < n2; i++) spare.push(false);
        vis.forEach((v, i) => {
          const h = hdOf.get(v.it.id);
          const own = nr(v.it.row);
          if (h !== undefined) { v.row = h; v.head = true; } else v.row = own;
          // open → the header row asks; folding → its own row asks again. Its
          // own row KEEPS asking while it is open, so the block always moves
          // exactly one row down and its header never lands on the band's top
          // edge, where the panel writes the lane's name
          if (wants[i] > gRaw[own]) gRaw[own] = wants[i];
          if (h !== undefined && v.it.id === this.pocket && wants[i] > gRaw[h]) gRaw[h] = wants[i];
          if (v.it.id === sel) spare[v.row] = true;
        });
      }

      // THE ZONE-CAP FOLD (fold.ts). A founding or dissolution event that
      // duplicates a spread's cap is not a second fact: "Qin unifies China, 221
      // BCE" IS the left edge of the Qin dynasty rectangle two rows above it.
      // Two marks, one fact, and the dot is the weaker of the two. So the dot
      // folds into the spread, which names it in its tooltip and its card.
      //
      // PER FRAME, and against what this lane can actually SHOW: zoom out until
      // the Qin's fifteen years fall below the level of detail and the dot
      // returns, because at that zoom it is the only mark carrying the fact.
      // Keyed to LOD visibility rather than to the row budget — the budget edge
      // is fractional now, and hanging a dot's existence on it would flicker.
      const drawn = new Set(vis.map(v => v.it.id));
      const foldedMatch = new Set<string>();
      // events: per-frame pixel packing, today's laneEnd algorithm, end==0 only;
      // when no row is free the event is DROPPED to the overflow count.
      ctx.font = uiF;
      const evs = (isGrp || def.hidden ? [] : EVENTS.filter(e =>
        !e[1] && !this.off.has(e[6])
        && layerIdFor(e[3], e[6] || 'power', e[7] || 'moment') === laneId
        && passesDetail(detail, def.kind as any, e[4] || 3, e[7] || 'moment', e[0], 0),
      )).sort((a, b) => a[0] - b[0]);
      /* ── WHAT QUALIFIES, BEFORE ANYTHING IS PACKED ─────────────────────────
         The stratum used to size itself from the packing: however many rows the
         pixel packer happened to need this frame WAS the stratum's height. That
         is a per-frame number — it moves with every pan and every wheel notch —
         and it is exactly the kind of input the ladder exists to remove. So
         existence is decided first, by the rung and the latch alone, and the
         packer is handed a fixed number of rows to fill. */
      const qual: { ev: any[]; id: string; title: string; x0: number; xp: number; a: number; on: boolean; isMatch: boolean }[] = [];
      let nOn = 0;
      for (const ev of evs) {
        const id = evId(ev);
        const title = ev[2];
        const isMatch = !!q && queryMatch({ name: title, tags: ev[5] || '', start: ev[0], end: ev[1] }, this.q) > 0;
        const fold = FOLD[title];
        if (fold && (drawn.has(fold.spread) || region.folds(laneId, fold.spread))) {
          if (isMatch) foldedMatch.add(fold.spread);   // a search for it lands on its parent
          continue;
        }
        const wA = this.winV(tv(ev[0]), tv(ev[0]));
        if (wA <= 0.02) continue;
        const isLit = lit(id, sel, rels) || Layers.isLanded(id);   // landed: see spreads
        const on = this.showsAt(ev[4], detail, isCur);
        // Membership is the rung's, so the packer is handed the SAME set for the whole
        // rung — a dot that is still fading in has already been given its slot, and no
        // dot moves sideways while another one arrives.
        if (!on && !isLit) continue;
        const a = (isLit ? 1 : this.lodFade(ev[4], detail, isCur)) * wA;
        nOn++;
        qual.push({
          ev, id, title, a, on: on || isLit, isMatch,
          x0: this.x(ev[0], G, Wp),                 // LIVE — drawing only
          xp: this.xLatch(tv(ev[0]), G, Wp),        // LATCHED — everything the packing decides
        });
      }
      /* ── THE PACKING: TICKS ON ONE BASELINE, NAMES IN TIERS (§5) ─────────
         The table used to be rows of DOTS, each name trailing to the right of its
         dot, packed greedily left to right and then re-planned by rank. A row is
         now a LABEL TIER over a baseline every tick shares, and packEventTiers
         places names by rank first — see the §5 note above it for the rules it
         keeps (importance order, level 1–2 never silent, a name is spent before a
         mark, "+N more" only for two ticks on one pixel column).

         AND IT IS STILL PACKED IN LATCHED COORDINATES. The stratum's height is
         read off the tier count, so the packing may not be a per-frame number: xp
         comes from the latched window, which moves on a pan and on a rung
         crossing and at no other time. Between rungs the tiers are bit-frozen,
         exactly as the spread rows have always been. */
      // AND IT IS CACHED PER LANE, IN WORLD COORDINATES. The inputs are each
      // qualifying event's id (which fixes its rank and name), the faces, the tier
      // cap, the plot's edges — and the latched xs only UP TO ONE SHIFT: a pan moves
      // every latched x by the same amount, and the packing is then the same answer
      // translated, so it is reused and moved by dX on paint. Keying on the raw
      // latched xs missed on every frame of a pan. The edges are the one thing a
      // shift can change, so a hit also needs every edge decision to still hold: a
      // tick on (off) the plot stays on (off) it, and every name stays inside it.
      // The test is exact up to float noise and allocation-free; only a miss builds.
      const evRight = cw - EV_RIGHT;
      // AT MOST EV_TIERS TIERS OF NAMES (§5); a lane opened by hand gets them all
      const maxT = isExp ? EV_BOUND : EV_TIERS;
      const offPlot = (x: number) => x < G || x > evRight + EV_RIGHT;
      let ce = this._evPk.get(laneId);
      let hit = !!ce && ce.G === G && ce.right === evRight && ce.f === uiF && ce.fs === this._fUiS
        && ce.mt === maxT && ce.xs.length === qual.length;
      let dX = hit && qual.length ? qual[0].xp - ce!.xs[0] : 0;
      for (let i = 0; hit && i < qual.length; i++) {
        const xp = qual[i].xp, x0 = ce!.xs[i], S = ce!.pk.slots[i];
        hit = ce!.ids[i] === qual[i].id && Math.abs(xp - x0 - dX) < 1e-6 && offPlot(xp) === offPlot(x0)
          && (S.side === 'none' || (S.x + dX >= G + 2 && S.x + dX + S.w <= evRight));
      }
      if (!hit) {
        dX = 0;
        const packIn: EvPackItem[] = new Array(qual.length);
        for (let i = 0; i < qual.length; i++) {
          packIn[i] = { xp: qual[i].xp, lvl: qual[i].ev[4] || 3, name: qual[i].title };
        }
        ce = {
          G, right: evRight, f: uiF, fs: this._fUiS, mt: maxT,
          xs: qual.map(Q => Q.xp), ids: qual.map(Q => Q.id),
          pk: packEventTiers(ctx, packIn, G, evRight, uiF, this._fUiS, maxT, isExp ? maxT : maxT + 1),
        };
        this._evPk.set(laneId, ce);
      }
      const pk = ce!.pk;
      const evSpare: boolean[] = [];
      const events: LEvent[] = [];
      let more = 0;
      for (let i = 0; i < qual.length; i++) {
        const Q = qual[i], S = pk.slots[i];
        if (S.drop) { more++; continue; }
        if (S.side === 'none') more++;      // a tick that lost its name: still drawn, still counted
        while (evSpare.length <= S.row) evSpare.push(false);
        if (Q.id === sel) evSpare[S.row] = true;
        events.push({
          ev: Q.ev, id: Q.id, x0: Q.x0, xp: Q.xp, row: S.row, lodA: Q.a,
          mode: S.side, labelW: S.w, text: S.text, font: S.font || uiF, dx: S.x + dX, isMatch: Q.isMatch, slot: S,
        });
      }
      ctx.font = uiF;                       // the packer measured in other faces
      // THE STRATUM'S HEIGHT is the rung's allowance or the packing's demand,
      // whichever is larger. The rung's floor is what keeps an empty-ish stratum
      // from collapsing as the reader wheels; the packing's demand is what keeps
      // every name it placed on a tier that has height to stand in.
      const evRows = Math.max(Math.min(eventCap, nOn, maxT), pk.tiers, events.length ? 1 : 0);
      const evRaw = new Array<number>(evRows).fill(1);
      while (evSpare.length < evRows) evSpare.push(false);
      for (const v of vis) if (foldedMatch.has(v.it.id) || region.matched(laneId, v.it.id)) v.isMatch = true;
      // era-row candidates, gathered from everything VISIBLE (not just what
      // survived the budget) — whether they are already drawn is decided after
      // the global trim, which is the only point at which that is finally known.
      const era = def.isRegion && !def.hidden
        ? (byLane.get(laneId) || [])
          .filter(it => it.type === 'episode')
          .map(it => vis.find(v => v.it.id === it.id))
          .filter((v): v is LSpread => !!v && this.isEraEpisode(v, Wp))
          .sort(eraRank)
        : [];
      // A LANE SWITCHED OFF HAS TO ACTUALLY CLOSE. `dying` zeroed the header height
      // and nothing else, so a lane the reader had just turned off kept every one of
      // its rows: the band lost its name and its dot and went on drawing its content
      // for ever — and because its height never fell under the 0.4px threshold, it
      // never left the `dying` set either, so switching it back on had nothing to
      // grow. The rows ARE the lane. They target zero with the header, and the slew
      // limiter walks the whole band out at 2.2px a frame, which is the close the
      // note above this file always described.
      if (dying) { gRaw.fill(0); evRaw.fill(0); }
      const L: LaneLayout = {
        key: laneId, label: def.label, si: def.si, isCur,
        layerId: def.layerId, detail, grp: def.grp, isGroupHead: isGrp,
        fold: def.fold || '', temp: !!def.temp,
        spreads: [], events,
        ns: 0, ne: evRows, more, exp: isExp,
        isRegion: def.isRegion, era, eraRow: -1, eraOut: [],
        top: 0, h: 0, evTop: 0,
        rowY: [], rowH: [], rowG: gRaw, evY: [], evH: [], evG: evRaw,
        headH: 0, gapH: 0, dying, pockets: [], heads: [], gFirst: false, gCont: false,
      };
      drafts.push({
        L, vis, gRaw, spare, evRaw, evSpare, gS: [], gE: [], cumS: 0, cumE: 0, hT: 0,
        capS: 0, capE: 0,
      });
    }

    // ══ PHASE B — how tall each band is. NOTHING IS TAKEN AWAY HERE ══════════
    // This used to be the global height budget: a trim loop that took a row off
    // the tallest band until the plot fitted a viewport. It is gone, and the note
    // where budgetOf() used to live says why in full. What is left is the
    // measurement — a band's height is its content's demand, and its cap IS that
    // demand, so the only number that can lower a row's height is the row's own
    // LOD alpha.
    //
    // WHY THAT MAKES THE ZOOM MONOTONE. `asks` counts the permanent rows holding
    // something visible. Every input to it is either zoom-independent (the detail
    // dial, the category mutes, the search) or NON-DECREASING in the rung (the
    // tier gate), and the window it is measured against is the LATCH. So
    // asks(rung N+1) >= asks(rung N) at a fixed window, a mark's row index is
    // permanent, and gS[row] > 0 for every row up to the cap. Zooming in can
    // therefore only ever ADD marks. There is no tuning constant in that sentence.
    //
    // A band's header height, as a continuous function of how much content it
    // holds. See the note on HEAD_PAD / MIN_LANE_H above the constants.
    // the groups, read off the board's order: consecutive top-level lanes that
    // share a region prefix are one group (no nesting in the data model)
    for (let i = 0; i < drafts.length; i++) {
      const L = drafts[i].L;
      if (L.isGroupHead || L.dying) continue;
      const prev = i > 0 ? drafts[i - 1].L : null, next = i + 1 < drafts.length ? drafts[i + 1].L : null;
      // a theme's lanes are one group too: no rule between them, as in a region
      if (L.grp) { L.gCont = !!next && !next.isGroupHead && !next.dying && next.grp === L.grp; continue; }
      const g = laneParts(L.label).group;
      const same = (o: LaneLayout | null) => !!o && !o.isGroupHead && !o.grp && !o.dying && g !== null && laneParts(o.label).group === g;
      L.gFirst = g !== null && !same(prev);
      L.gCont = same(next);
    }
    const headTarget = (L: LaneLayout, cum: number) =>
      L.dying ? 0
        : L.isGroupHead ? FOLD_H                     // a group's header is one ~24px row, folded or open
          : solo ? MIN_LANE_H                        // room for the name the canvas draws
            : MIN_LANE_H - (MIN_LANE_H - HEAD) * Math.min(1, cum);
    // Rows spend their demand in permanent order and nothing caps them. The
    // signature keeps its shape — the callers below still ask for the cumulative
    // height, and a future cap (an explicit per-lane one, say) has a place to go.
    const spend = (raw: number[]) => {
      const g = new Array<number>(raw.length).fill(0);
      let cum = 0;
      for (let r = 0; r < raw.length; r++) {
        const want = raw[r];
        if (want <= 0) continue;
        g[r] = want; cum += want;
      }
      return { g, cum };
    };
    const asks = (raw: number[]) => { let n = 0; for (const g of raw) if (g > 0.02) n++; return n; };
    const measure = (d: Draft) => {
      const L = d.L;
      d.capS = asks(d.gRaw);
      d.capE = asks(d.evRaw);
      const s = spend(d.gRaw); d.gS = s.g; d.cumS = s.cum;
      const e = spend(d.evRaw); d.gE = e.g; d.cumE = e.cum;
      // an empty lane is a bare MIN_LANE_H strip — big enough that its panel row
      // can still hold a name and an eye, which is what makes "hide" reversible —
      // and it narrows CONTINUOUSLY to HEAD_PAD as its first row grows in, so even
      // "this lane gets its very first item" has no step in it. A dying lane
      // targets zero and the limiter walks it out at 2.2px a frame.
      d.hT = headTarget(L, d.cumS + d.cumE)
        + d.cumS * SP + d.cumE * EP
        + GAP * Math.min(1, d.cumS) * Math.min(1, d.cumE)
        + GAP * Math.min(1, d.cumS + d.cumE);
      return d.hT;
    };
    for (const d of drafts) measure(d);

    // ══ PHASE C — the era row ═══════════════════════════════════════════════════════════════
    const clash = (c: LSpread, arr: LSpread[]) =>
      arr.filter(o => c.it.start < o.it.end && o.it.start < c.it.end);
    for (const d of drafts) {
      const L = d.L;
      // (a block on a header row stays while that row closes under it: its
      // demand has already gone back to its own row, and it glides there)
      for (const v of d.vis) { if (d.gS[v.row] > 0.02 || v.head) L.spreads.push(v); else L.more++; }
      L.events = L.events.filter(e => { if (d.gE[e.row] > 0.02) return true; L.more++; return false; });
      let nsSolid = 0, neSolid = 0, victim = -1;
      for (let r = 0; r < d.gS.length; r++) if (d.gS[r] >= 0.35) { nsSolid++; victim = r; }
      for (let r = 0; r < d.gE.length; r++) if (d.gE[r] >= 0.35) neSolid++;
      L.ns = nsSolid; L.ne = neSolid;
      /* ---- THE ERA ROW (see the note above the constants) ------------------
         IT NO LONGER FIRES, AND THAT IS THE POINT. The era row existed to rescue
         a world war that biggest-first packing had buried in row seven, BELOW THE
         ROW CAP. With the cap gone (Phase B) every visible mark is drawn on its
         own permanent row, so `already` contains the whole of `vis`, `era` is a
         subset of `vis`, and `fresh` is empty at every settled frame — the loop
         falls out two lines below without trading anything. It is kept, whole,
         because it is the ONLY thing standing between the reader and that burial
         if a row cap is ever reintroduced, and because during a settle a mark on
         its way out can still leave a row half-open. The victim is the lane's
         lowest row that is actually A ROW — a 5%-grown ghost is not somewhere to
         promote a world war into. */
      if (!L.isRegion || nsSolid < 2 || !L.era.length || victim < 0) continue;
      const already = new Set(L.spreads.map(v => v.it.id));
      const fresh = L.era.filter(v => !already.has(v.it.id));
      if (!fresh.length) continue;
      const best = fresh[0].it.lvl;                   // era is pre-sorted by level
      const row = L.spreads.filter(v => v.row === victim);
      // the same sparing the row budget already gives: a row holding the selection
      // or a search hit is never disturbed
      if (row.some(v => v.it.id === sel)) continue;
      let keep = row.slice();
      const placed: LSpread[] = [];
      const out: string[] = [];
      for (const c of fresh) {
        if (c.it.lvl !== best) break;
        if (clash(c, placed).length) continue;        // one row: no self-overlap
        const evict = clash(c, keep);
        if (evict.some(o => o.it.lvl < c.it.lvl)) continue;   // never outrank its way in
        keep = keep.filter(o => !evict.includes(o));
        out.push(...evict.map(o => o.it.name));
        placed.push(c);
      }
      if (!placed.length) continue;
      L.spreads = L.spreads.filter(v => v.row !== victim)
        .concat(keep, placed.map(p => ({ ...p, row: victim })));
      L.eraOut = out;                                  // the trade, kept inspectable
      L.more = Math.max(0, L.more + out.length - placed.length);
      L.eraRow = victim;
      // the promoted episode owns that row now, so the row's demand is ITS demand
      let g = 0; for (const v of L.spreads) if (v.row === victim && v.lodA > g) g = v.lodA;
      const before = d.cumS - d.gS[victim];
      d.gS[victim] = d.spare[victim] ? g : Math.min(g, Math.max(0, d.capS - before));
      d.gRaw[victim] = g; d.cumS = before + d.gS[victim];
    }

    // ══ PHASE D — the settle, the slew limiter, then the geometry ════════════
    // The rung's geometry above IS the target, and between rungs it does not move,
    // so nothing here has anything to do: drawn === target, every frame, exactly.
    //
    // ON A CROSSING there are two clocks, and they do different jobs.
    //   · THE SETTLE names a WAYPOINT — where the band should be `sp` of the way
    //     through SETTLE_MS, eased from wherever it stood when the rung changed.
    //     That is the ~230ms the founder asked for, and it is one settle per
    //     crossing however many rungs were climbed in the frame.
    //   · THE SLEW LIMITER still bounds the per-frame VELOCITY toward that
    //     waypoint — SLEW_ROW for a row, SLEW_LANE for the band, the band's bound
    //     on the signed sum so a row opening while another closes leaves the band
    //     still. A crossing that moves a band four rows therefore takes longer
    //     than the settle and never moves faster than the limiter allows; a
    //     crossing that moves it one row takes the settle exactly.
    // It is also still the whole answer for everything that is NOT a crossing: a
    // pan, a lane toggle, a preset teleport, a search that re-ranks the corpus.
    let anim = false;
    // ══ THE POCKET (§6 X) — which band holds the open pocket, and how tall ══
    // It hangs under its block's ROW, so every row below it in the band and
    // every band below it move down by its drawn height. Only the first band
    // drawing the block gets it (an anchored copy elsewhere does not). Its
    // target is zero while the block is not really on screen at this rung, so
    // zooming out folds it and zooming back in opens it again.
    // IT NEVER SNAPS TO ZERO. The first version skipped dying bands and forgot
    // any pocket it did not see this frame, so a band folding, a layer switched
    // off or a block panned past the pad dropped everything below it by the
    // pocket's height in one frame — and TL.pocket stayed set, so it sprang back.
    //   · a pocket in a DYING band folds with it (target 0), and the band
    //     leaving is the pocket leaving: TL.pocket clears;
    //   · a block merely CULLED by a pan keeps its pocket's height in the band
    //     it was last seen in, so nothing below jumps and panning back finds it
    //     open; the band itself leaving clears it.
    const pkBy = new Map<string, { id: string; v: LSpread; hT: number; geom: PocketGeom; K: NonNullable<ReturnType<typeof kidsOf>> }[]>();
    if (this.pocket || this._pk.size) {
      const live = (yr: number) => this.x(yr, G, Wp), latched = (yr: number) => this.xLatch(tv(yr), G, Wp);
      const lkey = this._lwV0 + '|' + this._lwV1;
      const phone = !this.panelOn();
      const seen = new Set<string>();
      const add = (lane: string, id: string, v: LSpread, K: NonNullable<ReturnType<typeof kidsOf>>, hT: (g: PocketGeom) => number) => {
        const head = phone ? `${pocketYears(v.it.start, v.it.end)}${K.kind ? ' · ' + K.kind : ''}${K.about ? ' — ' + K.about : ''}` : '';
        const geom = layoutPocket(ctx, id, K, live, latched, v.it.start, v.it.end, G, cw, lkey, head);
        const arr = pkBy.get(lane) || [];
        arr.push({ id, v, hT: hT(geom), geom, K });
        pkBy.set(lane, arr);
      };
      for (const d of drafts) {
        if (d.L.isGroupHead) continue;
        for (const v of d.L.spreads) {
          const id = v.it.id;
          if ((id !== this.pocket && !this._pk.has(id)) || seen.has(id)) continue;
          const K = kidsOf(id); if (!K) continue;
          seen.add(id);
          if (d.L.dying) {
            if (id === this.pocket) { this.pocket = null; this.pocketFolded(id); }
            add(d.L.key, id, v, K, () => 0);
            continue;
          }
          this._pkAt.set(id, { lane: d.L.key, v });
          const shown = (d.gS[v.row] || 0) >= 0.35 && v.lodA >= HIT_FLOOR;
          add(d.L.key, id, v, K, g => (id === this.pocket && shown ? g.h : 0));
        }
      }
      for (const id of new Set([...this._pk.keys(), ...(this.pocket ? [this.pocket] : [])])) {
        if (seen.has(id)) continue;
        const at = this._pkAt.get(id);
        const K = kidsOf(id);
        const d = at && K ? drafts.find(q => q.L.key === at.lane && !q.L.isGroupHead) : undefined;
        if (d && at && K && d.L.dying) {
          // a closing band no longer lists its blocks: the pocket folds with it
          if (id === this.pocket) { this.pocket = null; this.pocketFolded(id); }
          add(d.L.key, id, at.v, K, () => 0);
        } else if (d && at && K) {
          // its block is not drawn this frame (panned away, zoomed past its level,
          // the detail dial, a search that skips it): the pocket eases shut but stays
          // the open one, so it comes back when its block does — never a tinted box
          // hanging under an empty row, never a blank gap.
          add(d.L.key, id, at.v, K, () => 0);
        } else {
          // its band has left the board (folded into a group, switched off)
          if (id === this.pocket) { this.pocket = null; this.pocketFolded(id); }
          this._pk.delete(id); this._pkAt.delete(id);
        }
      }
    }
    let top = AXIS_TOP;
    for (const d of drafts) {
      const L = d.L;
      const tRow = d.gS.map(g => g * SP);
      const tEv = d.gE.map(g => g * EP);
      const tHead = headTarget(L, d.cumS + d.cumE);
      let st = this._dh.get(L.key);
      // a lane seen for the first time starts CLOSED and grows in, unless this frame
      // is a snap (boot, resize, reduced motion) in which case it arrives whole
      if (!st) {
        st = { row: [], ev: [], head: snap ? tHead : 0, r0: [], e0: [], h0: 0 };
        this._dh.set(L.key, st);
      }
      const n = tRow.length, m = tEv.length;
      while (st.row.length < n) st.row.push(0);
      while (st.ev.length < m) st.ev.push(0);
      const tOf = (a: number[], r: number, len: number) => (r < len ? a[r] : 0);
      // the waypoint: identical to the target unless a settle is running, so
      // outside a crossing this whole mechanism costs one comparison
      const way = (t: number, from: number) => (sp >= 1 ? t : from + (t - from) * sp);
      const wRow = (r: number) => way(tOf(tRow, r, n), tOf(st.r0, r, st.r0.length));
      const wEv = (r: number) => way(tOf(tEv, r, m), tOf(st.e0, r, st.e0.length));
      const wHead = way(tHead, st.h0);
      if (snap) {
        for (let r = 0; r < st.row.length; r++) st.row[r] = tOf(tRow, r, n);
        for (let r = 0; r < st.ev.length; r++) st.ev[r] = tOf(tEv, r, m);
        st.head = tHead;
      } else {
        const dr = new Array<number>(st.row.length).fill(0);
        const de = new Array<number>(st.ev.length).fill(0);
        let sum = 0;
        // The caps, each widened to the distance IT governs and to nothing else:
        // the band's cap to how far the BAND has to travel this settle, a row's to
        // the furthest any single ROW has to. They are different numbers and the
        // difference matters — a rung that opens one row while another closes
        // moves the band barely at all and moves two rows a long way.
        let kRow = SLEW_ROW, kLane = SLEW_LANE;
        if (sp < 1) {
          const add = (a: number[]) => { let t = 0; for (const v of a) t += v; return t; };
          const far = Math.abs(tHead - st.h0);
          let mr = far;
          for (let r = 0; r < st.row.length; r++) mr = Math.max(mr, Math.abs(tOf(tRow, r, n) - tOf(st.r0, r, st.r0.length)));
          for (let r = 0; r < st.ev.length; r++) mr = Math.max(mr, Math.abs(tOf(tEv, r, m) - tOf(st.e0, r, st.e0.length)));
          const band = Math.abs((tHead + add(tRow) + add(tEv)) - (st.h0 + add(st.r0) + add(st.e0)));
          // an eased-out fold peaks at 2x its average speed, a smoothstep at 1.5x
          const fr = this._sMs / 16.7, pk = (this._sOut ? 2 / 1.5 : 1) * SETTLE_PEAK * late;
          kRow = Math.max(kRow, mr / fr * pk);
          kLane = Math.max(kLane, band / fr * pk);
        }
        for (let r = 0; r < st.row.length; r++) { dr[r] = clamp(wRow(r) - st.row[r], -kRow, kRow); sum += dr[r]; }
        for (let r = 0; r < st.ev.length; r++) { de[r] = clamp(wEv(r) - st.ev[r], -kRow, kRow); sum += de[r]; }
        let dh = clamp(wHead - st.head, -kRow, kRow); sum += dh;
        const scale = (k: number) => {
          for (let r = 0; r < dr.length; r++) dr[r] *= k;
          for (let r = 0; r < de.length; r++) de[r] *= k;
          dh *= k;
        };
        if (Math.abs(sum) > kLane) scale(kLane / Math.abs(sum));
        // AND THEN ON THE BAND HEIGHT ITSELF, not merely on the row sum. L.h is the sum
        // PLUS two GAP_H terms that pass through a min(1, …) — derived furniture that a
        // row crossing that knee drags along faster than the sum reports. Measured, a
        // one-frame teleport moved a band 3.17px while every row obeyed its 2.5. So the
        // predicted height is computed from the candidate deltas and they are rescaled
        // against THAT: the number the eye actually sees is the number that is bounded.
        // Twice, because the min() makes the prediction piecewise-linear rather than
        // linear, and one pass can leave a little on the table.
        const hOf = (k: number) => {
          let s = 0, e = 0;
          for (let r = 0; r < st.row.length; r++) s += st.row[r] + dr[r] * k;
          for (let r = 0; r < st.ev.length; r++) e += st.ev[r] + de[r] * k;
          const nS = s / SPd, nE = e / EPd;
          return (st.head + dh * k) + s + GAPd * Math.min(1, nS) * Math.min(1, nE)
            + e + GAPd * Math.min(1, nS + nE);
        };
        for (let pass = 0; pass < 2; pass++) {
          const move = Math.abs(hOf(1) - hOf(0));
          if (move <= kLane) break;
          scale(kLane / move);
        }
        // the SNAP test is against the waypoint (that is where this frame is
        // going); `anim` is against the TARGET, so the loop keeps running until
        // the settle has finished delivering the band to the rung's geometry
        for (let r = 0; r < st.row.length; r++) {
          const w = wRow(r), t = tOf(tRow, r, n);
          st.row[r] = Math.abs(w - st.row[r]) < SETTLE ? w : st.row[r] + dr[r];
          if (st.row[r] !== t) anim = true;
        }
        for (let r = 0; r < st.ev.length; r++) {
          const w = wEv(r), t = tOf(tEv, r, m);
          st.ev[r] = Math.abs(w - st.ev[r]) < SETTLE ? w : st.ev[r] + de[r];
          if (st.ev[r] !== t) anim = true;
        }
        st.head = Math.abs(wHead - st.head) < SETTLE ? wHead : st.head + dh;
        if (st.head !== tHead) anim = true;
      }
      // ---- drawn geometry, in permanent row order ----
      L.rowH = st.row.slice(); L.evH = st.ev.slice();
      L.rowG = d.gRaw.slice(); L.evG = d.evRaw.slice();
      L.headH = st.head;
      let y = 0, sumS = 0;
      L.rowY = new Array<number>(L.rowH.length);
      for (let r = 0; r < L.rowH.length; r++) { L.rowY[r] = y; y += L.rowH[r]; sumS += L.rowH[r]; }
      let ye = 0, sumE = 0;
      L.evY = new Array<number>(L.evH.length);
      for (let r = 0; r < L.evH.length; r++) { L.evY[r] = ye; ye += L.evH[r]; sumE += L.evH[r]; }
      const nS = sumS / SPd, nE = sumE / EPd;
      L.gapH = GAPd * Math.min(1, nS) * Math.min(1, nE);
      // the pockets: each walks toward its target (open, or folding to zero),
      // then the rows under it are pushed down by what it is drawn at now
      let pkSum = 0;
      const pks = pkBy.get(L.key);
      if (pks) {
        const byRow = new Map<number, number>();
        const hds: number[] = [];
        for (const p of pks) {
          let hd = this._pk.get(p.id) ?? 0;
          const diff = p.hT - hd;
          if (snap || reduceMotion() || Math.abs(diff) < 0.5) hd = p.hT;
          else if (sp < 1 && this._sOut) { const f = this._pk0.get(p.id) ?? 0; hd = f + (p.hT - f) * sp; }
          else hd += Math.sign(diff) * Math.min(Math.abs(diff), Math.max(2, Math.abs(diff) * 0.24));
          if (hd !== p.hT) anim = true;
          if (hd <= 0 && p.id !== this.pocket) { this._pk.delete(p.id); this._pkAt.delete(p.id); } else this._pk.set(p.id, hd);
          hds.push(hd);
          byRow.set(p.v.row, Math.max(byRow.get(p.v.row) || 0, hd));
        }
        for (let r = 0; r < L.rowY.length; r++) {
          let add = 0;
          for (const [row, h] of byRow) if (row < r) add += h;
          L.rowY[r] += add;
        }
        for (const h of byRow.values()) pkSum += h;
        // (a held or closing pocket may name a row its band no longer has)
        const rowEnd = (r: number) => { const q = Math.min(r, L.rowY.length - 1); return q < 0 ? 0 : L.rowY[q] + L.rowH[q]; };
        // the object's top: a header row's block stands on the row's bottom at
        // full height (it glides with the row); a block in a shared row sits
        // centred in it, as the row loop draws it
        const hHead = (v: LSpread) => {
          const q = Math.min(v.row, L.rowY.length - 1);
          const full = (TIER_H[v.it.lvl] || 12) * pD;
          return v.head || q < 0 ? full : full * clamp(L.rowH[q] / SPd, 0, 1);
        };
        const yHead = (v: LSpread) => {
          const q = Math.min(v.row, L.rowY.length - 1); if (q < 0) return 0;
          const slot = L.rowH[q];
          return v.head ? L.rowY[q] + slot - SPd / 2 - hHead(v) / 2 : L.rowY[q] + slot / 2 - hHead(v) / 2;
        };
        L.pockets = pks.map((p, i) => ({
          id: p.id, row: p.v.row, y: rowEnd(p.v.row), h: hds[i], hT: p.hT,
          geom: p.geom, cat: p.v.it.cat, start: p.v.it.start, end: p.v.it.end,
          kind: p.K.kind, about: p.K.about, name: p.v.it.name, yHead: yHead(p.v), hHead: hHead(p.v),
        })).filter(p => p.h > 0.05);
      }
      L.heads = L.spreads.filter(v => v.head);
      // A HEADER ROW WHOSE POCKET HAS FOLDED AND WHOSE HEIGHT HAS GONE leaves:
      // the block is back on its own row, at its own height, this very frame
      const sps = this.splitsIn(L.key);
      sps.forEach((x, i) => {
        if (x.id === this.pocket || this._pk.has(x.id)) return;
        const idx = x.r + 1 + i;
        if ((st!.row[idx] || 0) > 0.05) { anim = true; return; }
        this._hd.delete(x.id); this.spliceRow(L.key, idx - (sps.length - this.splitsIn(L.key).length - 1), false);
        anim = true;                                    // one more frame, without the row
      });
      L.h = L.headH + sumS + pkSum + L.gapH + sumE + GAPd * Math.min(1, nS + nE);
      L.evTop = L.headH + sumS + pkSum + L.gapH;
      L.top = top; top += L.h;
    }
    // A SETTLE IS ITSELF A REASON TO PAINT AGAIN. The heights may already be at
    // the rung's geometry while the ALPHAS are still ramping — a rung that reveals
    // a level into rows that were open anyway moves no pixel of layout at all —
    // and without this the rAF loop would park half way through the reveal.
    if (sp < 1) anim = true;
    // a dying lane that has finished closing leaves for good
    for (const d of drafts) {
      if (!d.L.dying) continue;
      if (d.L.h < 0.4) { this.dying.delete(d.L.key); this._dh.delete(d.L.key); } else anim = true;
    }
    const lanes = drafts.map(d => d.L).filter(L => !(L.dying && L.h < 0.4));
    // a header row whose band has left the board leaves with it
    for (const [id, h] of this._hd) if (!lanes.some(L => L.key === h.lane) && id !== this.pocket) this._hd.delete(id);
    // the crossing is over when the last band has arrived. Measured, not assumed:
    // xlog carries what the settle actually cost, which is the number to argue with.
    if (this._xPend && !anim && sp >= 1) { this._xPend.ms = now - this._xPend.at; this._xPend = null; }
    return { lanes, H: top + this._foot, G, Wp, sel, rels, q, anim };
  },

  /**
   * Does this visible spread read as an EPISODE OF the LATCHED window? In v,
   * for the same reason the ladder is in v — and because "is this 3% of the
   * window" asked in years gives a different answer either side of the seam for
   * the same picture on screen. Its pixel width is derived from the latch too,
   * so the era row is decided by the rung and the pan and by nothing else.
   */
  isEraEpisode(v: LSpread, Wp: number): boolean {
    const a = v.it.v0, b = v.it.v1, ext = b - a;
    if (ext <= 0) return false;
    const w0 = this._lwV0, w1 = this._lwV1;
    const ov = Math.min(b, w1) - Math.max(a, w0);
    if (ov <= 0 || ov / ext < ERA_INSIDE) return false;   // clipped by an edge
    const f = ext / ((w1 - w0) || 1);
    if (f < ERA_MIN_FRAC || f > ERA_MAX_FRAC) return false;
    return f * Wp >= ERA_MIN_PX;                          // legible as a bar
  },

  _lay: null as Layout | null,
  size() {
    if (!this.cv) return null;
    const cw = this.cv.clientWidth || this.cv.parentElement?.clientWidth || 0;
    if (!cw) return null;
    const lay = this._lay = this.layout(cw);
    // THE SHEET ALWAYS COVERS THE STAGE. The canvas used to be exactly as tall as
    // its bands and app.css centred it, so a short arrangement floated as a slab
    // of film in the middle of the ground. That was survivable while the plot was
    // the only thing on the stage; it is not survivable next to a panel that has
    // to start at the plot's first pixel, because the panel would end where the
    // bands end and the seam would turn into a step. So the plot is laid out at
    // the top and the canvas is grown to the stage — the empty film below the
    // last band is the same film the panel is painted on, which is what makes
    // "no visible join" true at every arrangement rather than only at tall ones.
    lay.H = Math.max(lay.H, this.HMAX);
    const ctx = this.fitSheet(cw, lay.H);
    return ctx ? { cw, H: lay.H, ctx, lay } : null;
  },
  /* ══ THE SHEET AND THE PAINT ═════════════════════════════════════════════
     The phone audit: the plot was ONE canvas as tall as the whole board —
     1170×3607 backing pixels at DPR 3 on first load, up to 7.6 MP zoomed in —
     and every frame cleared, drew and composited all of it to show 844px.

     So the two jobs that canvas did are now two elements. #zoomCanvas is still
     the SHEET: board-tall in CSS, the thing the pointer lands on, the box every
     `clientY - cv.getBoundingClientRect().top` in this file and in
     layerpanel.ts measures from, and what gives .tl-view its scroll height. It
     has a 1×1 backing store and draws nothing. The PAINT is a second canvas laid
     over it (pointer-events: none), only as tall as the window plus OVERSCAN
     above and below, moved down the sheet with a transform, and drawn through a
     translated transform — so every draw call keeps working in sheet
     coordinates and nothing upstream had to learn a second y.

     Why overscan rather than sticky: the paint scrolls WITH the sheet between
     repaints (the compositor moves it, as it moved the tall canvas), and every
     real scroll repaints anyway (onScroll — the masthead is pinned to the window).
     So a fling only shows ground if one frame scrolls further than OVERSCAN. */
  _paint: null as HTMLCanvasElement | null,
  _drawTop: 0,
  _drawH: 0,
  fitSheet(cw: number, H: number): CanvasRenderingContext2D | null {
    const cv = this.cv; if (!cv || !cw) return null;
    const hpx = H + 'px';
    if (cv.style.height !== hpx) cv.style.height = hpx;
    if (cv.width !== 1 || cv.height !== 1) { cv.width = 1; cv.height = 1; }
    let pc = this._paint;
    if (!pc || pc.parentElement !== cv.parentElement) {
      pc = this._paint = pc || document.createElement('canvas');
      pc.id = 'zoomPaint';
      pc.setAttribute('aria-hidden', 'true');
      Object.assign(pc.style, { position: 'absolute', left: '0', top: '0', width: '100%', pointerEvents: 'none', willChange: 'transform' });
      cv.parentElement?.appendChild(pc);
    }
    const sc = this.scroller();
    const view = sc && sc.clientHeight ? sc.clientHeight : H;
    const top = sc ? sc.scrollTop : 0;
    const ch = Math.min(H, Math.ceil(view + 2 * PAINT_OVERSCAN));
    const t0 = Math.max(0, Math.min(H - ch, Math.round(top - PAINT_OVERSCAN)));
    const dpr = canvasDpr();
    const bw = Math.round(cw * dpr), bh = Math.round(ch * dpr);
    if (pc.width !== bw || pc.height !== bh) { pc.width = bw; pc.height = bh; pc.style.height = ch + 'px'; }
    const tf = `translateY(${t0}px)`;
    if (pc.style.transform !== tf) pc.style.transform = tf;
    this._drawTop = t0; this._drawH = ch;
    const ctx = pc.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, -t0 * dpr);
    return ctx;
  },
  /** The window has left the painted strip (an anchor's echo that no paint follows). */
  paintStale(): boolean {
    const sc = this.scroller(); if (!sc || !this._paint) return false;
    return sc.scrollTop < this._drawTop || sc.scrollTop + sc.clientHeight > this._drawTop + this._drawH;
  },
  boxes: [] as any[],
  /**
   * What is under the cursor — LAST box wins, except that a SEARCH MATCH wins
   * over everything. At a five-thousand-year span, Cubism (1907-22) is seven
   * pixels wide and Surrealism (1924-66) starts three pixels into it: search
   * for "cubism", get one hit, click the one thing lit on screen, and the plain
   * last-wins test hands you Surrealism. If you searched for it, you meant it.
   *
   * SUB-GROWN ROWS. Boxes are pushed at the DRAWN geometry, never the target — a
   * row caught 30% of the way in is hit-tested exactly where it is on screen, not
   * where it is going. Below HIT_FLOOR (34% grown, an 8px slot at 30% opacity) a
   * row is drawn but registers no box at all: a mark that faint is scenery, and
   * making it clickable only means the pointer catches ghosts on the way past.
   */
  /**
   * `pad` grows every box by the same margin BEFORE the containment test. Zero
   * for a mouse, which lands where it is pointed; TAP_PAD for a finger, because
   * an event dot is a few pixels tall and a fingertip is nine millimetres wide.
   * findLast still decides, so the topmost mark under the tap keeps winning and
   * the pad only ever adds candidates at the edges of what was already there.
   */
  /** The folded group whose one row is under this canvas y — the whole row opens it. */
  /** Set by layerpanel.ts: open a group whole AND bring it into view. */
  openGroup: null as null | ((gid: string) => void),
  foldAt(my: number): GNode | null {
    const lay = this._lay; if (!lay) return null;
    const L = lay.lanes.find(l => l.isGroupHead && l.fold && my >= l.top && my < l.top + l.h);
    if (L && L.key.startsWith('c:')) return { t: 'G', id: L.key, name: L.label, collapsed: true, kids: [] };
    return L ? L.grp : null;
  },
  hitAt(mx: number, my: number, pad = 0) {
    if (my < this._mastTop + AXIS_TOP) return null;  // under the masthead: nothing to hit
    const inside = (b: any) => mx >= b.x - pad && mx <= b.x + b.w + pad && my >= b.y - pad && my <= b.y + b.h + pad;
    if (this.q) { const m = this.boxes.findLast((b: any) => b.isMatch && inside(b)); if (m) return m; }
    return this.boxes.findLast(inside);
  },
  /* ══ SCROLLING DOWN THE SHEET ═══════════════════════════════════════════
     The founder: "Add some way to scroll on Y (maybe with shift?)"

     WHOSE OFFSET IT IS. Not this file's. The panel and the canvas are two flex
     items of ONE element — .tl-view, which app.css already gives overflow-y —
     so the browser has been holding a single scroll offset for both of them
     since the panel was built, and layerpanel.ts's header note says so in as
     many words. A this.scrollY of my own would have been a SECOND offset, and
     the two would have had to be kept in step by hand through every settle, every
     fling and every resize; the panel's own history records that exact
     arrangement being tried and abandoned. So there is nothing here that scrolls.
     There is only something that MOVES THE ONE SCROLLER THE READER ALREADY HAS,
     and the lock survives by construction rather than by care: neither side can
     desync from the other because neither side has an offset of its own.

     It also means hit-testing needed no change at all. Boxes are in canvas
     coordinates and every pointer handler already converts through
     getBoundingClientRect(), which moves with the scroll — so a mark 400px below
     the fold hit-tests exactly where it is drawn, at any offset.

     THE GESTURE, AND WHY. Plain wheel is the time zoom and cannot be shared;
     that rules out both the mouse wheel and the trackpad's two-finger drag,
     which arrive as the same event and cannot be told apart with any test worth
     shipping. (A SIDEWAYS wheel was free, and since board-nav it pans time —
     see A SIDEWAYS SWIPE PANS TIME in init(); it never touches this offset.)
     So: SHIFT + WHEEL, the founder's own suggestion, reading deltaX as
     well as deltaY because Chrome and Safari swap the two axes while shift is
     held. And because a modifier gesture nobody told you about is not a feature,
     it comes with two things that are not the gesture. A RAIL — a slim,
     permanently visible scrollbar down the right edge of the plot, present only
     when there IS something below, draggable, and carrying the sentence that
     names the gesture in its tooltip; and a CUE beside it that says the gesture
     in words, until the first time the reader scrolls, after which they know and
     it goes. (#zoomReadout would have been the obvious place for the words, and
     the line below still writes them there — but that panel was deleted with the
     rest of the Timeline controls, so today nothing reads it. The cue is what the
     reader actually sees.) */
  /** The one scroller the panel and the canvas share. */
  scroller(): HTMLElement | null {
    return this.cv ? this.cv.closest('.tl-view') as HTMLElement | null : null;
  },
  /** Pan time by `px` plot pixels at the current scale: the drag's arithmetic,
   *  in v-space, with the sign of a page scroll (positive brings later years
   *  in from the right). The sideways swipe, ⌥+wheel and ← → all land here. */
  panPx(px: number) {
    if (!this.cv || !px) return;
    const Wp = this.cv.clientWidth - this.gutter() - 10; if (Wp <= 0) return;
    const v0 = tv(this.d0), v1 = tv(this.d1), dv = px / Wp * (v1 - v0);
    const [nv0, nv1] = clampV(v0 + dv, v1 + dv);
    this.d0 = ty(nv0); this.d1 = ty(nv1);
    this.paint();
  },
  /** Pan time by a fraction of the window (← → 10%, ⇧← ⇧→ 50%). */
  panFrac(f: number) {
    if (!this.cv) return;
    this.panPx(f * (this.cv.clientWidth - this.gutter() - 10));
  },
  /** Move down the sheet. The browser clamps at both ends; nothing here needs to. */
  scrollBy(dy: number) {
    const sc = this.scroller(); if (!sc) return;
    // the reader is driving. A zoom anchor still settling from a moment ago would
    // pull this straight back, so it yields — same rule as the touch drag.
    this._yAnchor = null;
    const was = sc.scrollTop;
    sc.scrollTop = was + dy;
    if (sc.scrollTop !== was) this.onScroll();
  },
  /** How far down the sheet we are, and how far it goes. */
  scrollState() {
    const sc = this.scroller();
    if (!sc || !sc.clientHeight) return { top: 0, view: 0, all: 0, over: 0 };
    const over = Math.max(0, sc.scrollHeight - sc.clientHeight);
    return { top: sc.scrollTop, view: sc.clientHeight, all: sc.scrollHeight, over };
  },
  /* ══ THE SECOND ANCHOR — Y, THE ONE THE X ANCHOR ALWAYS IMPLIED ═════════
     The founder: "when I zoom in it also scrolls to where my cursor is (when
     cursor is on bottom of screen i see the bottom lane widening), now it just
     widens the top lane and i have to shift scroll to get there."

     WHY IT ONLY BECAME WRONG RECENTLY. zoomBy() has always held the YEAR under
     the cursor still — x is affine in tv with x(anchor) fixed, so the X anchor
     is exact by construction. There was no Y counterpart because there was
     nothing for one to do: the plot was held to a stage-height budget and the
     sheet never grew. 47e4edf retired that budget so that zooming in can only
     ADD marks, and the sheet grows instead — measured on the default arrangement
     at 1440x900, 791px at rung 21 to 1005px at rung 25 against a 791px window,
     and far more than that on a fuller board. ALL of that new height lands BELOW
     the reader's scroll position, so the top band visibly widens and the band
     they were pointing at slides off the bottom: measured, a three-rung zoom with
     the cursor over `Americas · States & empires` low on the screen moved that
     band 155px down and put a different band under the cursor. This is the
     missing half of the anchor, not a new idea: hold under the cursor what was
     under the cursor, on both axes.

     WHAT IS ANCHORED, AND WHY NOT A PROPORTIONAL RESCALE. The obvious cheap
     answer — scrollTop × Hafter / Hbefore — is wrong here and wrong worst where
     the board is densest. Bands do NOT grow by a common factor: `asks()` is a
     per-band count of the rows holding something the rung's tier gate now lets
     through, so a band that gained three rows and a band that gained none move
     by completely different amounts, and the error is the sum of every band
     ABOVE the cursor. So the anchor is the BAND (its permanent key) plus the
     FRACTION down that band, which is a statement about content and survives
     any amount of growth anywhere else on the sheet.

     WHERE THE CURSOR CAN BE, all four cases, none left undefined:
       · INSIDE A BAND — anywhere in it, header, spread stratum, the GAP_H
         furniture, the event stratum, the pad under the last mark. All of it is
         one band's [top, top+h) and all of it anchors by fraction. There is no
         separate rule for the event stratum: it is part of its band's height and
         it moves with it.
       · IN THE LEFT GUTTER — x plays no part in this. The 118px gutter and the
         panel column are at the same y as the band they name (the geometry lock),
         so the band under the cursor is the same band either side of the seam.
       · BETWEEN TWO BANDS — there is no between. Bands are contiguous by
         construction: layout()'s `L.top = top; top += L.h`, so one band's last
         pixel is the next band's first. The air the eye reads as a gap is
         GAP_H *inside* a band. Nothing can fall down the crack.
       · OFF THE BANDS ENTIRELY — above the first (the axis masthead's 22px) or
         below the last (the empty film that pads the sheet to HMAX, and the year
         strip drawn on it). NEAREST BAND, and the leftover pixels are kept in
         `off` so the anchor is still exact: "18px above the top of Europe" holds
         as precisely as "0.6 of the way down Asia · Dynasties".

     AND IT IS EXACTLY A SCROLL ADJUSTMENT. Nothing here touches the ladder. The
     26 rungs, the bit-frozen layout between them, the hysteresis and the slew
     limiter decide what the sheet looks like exactly as before; this reads the
     answer they gave and moves the ONE shared scroller so the reader is still
     looking at the same thing. Y does not scale with zoom, no camera, no
     continuous relayout — "we dont want the 2d render, keep this one". */
  _yAnchor: null as null | { key: string; frac: number; off: number; vy: number },
  /** Which band owns this canvas y — or the nearest one, when none does. */
  bandAt(cy: number, lay: Layout): LaneLayout | null {
    const ls = lay.lanes;
    if (!ls.length) return null;
    for (const L of ls) if (L.h > 0.5 && cy >= L.top && cy < L.top + L.h) return L;
    return cy < ls[0].top ? ls[0] : ls[ls.length - 1];
  },
  /**
   * REMEMBER WHAT IS UNDER THE CURSOR, in client coordinates, from the layout
   * that is ON SCREEN RIGHT NOW. Called by the wheel and by every pinch frame,
   * BEFORE zoomBy — the same ordering the X anchor uses, and for the same
   * reason: the anchor is the state of the world the reader is looking at.
   *
   * Re-latching on every notch is deliberate and is what makes the whole thing
   * compose. Mid-settle the drawn geometry is part way between two rungs, and
   * measuring against THAT is self-consistent: whatever is under the cursor at
   * this instant is what has to be under it at the next.
   */
  markYAnchor(clientY: number) {
    const lay = this._lay, cv = this.cv;
    if (!lay || !cv || !this.scroller()) { this._yAnchor = null; return; }
    /* A CURSOR THAT HAS NOT MOVED HAS NOT CHANGED ITS MIND. Re-latching on a
       notch that arrived at the same pixel would re-quantise the anchor against
       the scroll grid (0.5px at DPR 2) once per notch, and a flick is six or
       eight notches: measured, that alone walked the held point 1.85px off over
       four rungs. Holding the ORIGINAL latch for the length of one flick makes
       the target absolute for the whole gesture, so the error cannot accumulate
       — it is the same 0.5px at the end as at the start. The latch is still
       taken fresh the moment the cursor moves, and dropped altogether when the
       sheet stops moving, so a flick is exactly as far as one anchor reaches. */
    if (this._yAnchor && Math.abs(clientY - this._yAnchor.vy) < 0.5) return;
    const cy = clientY - cv.getBoundingClientRect().top;    // canvas y — moves with the scroll
    const L = this.bandAt(cy, lay);
    if (!L) { this._yAnchor = null; return; }
    const frac = L.h > 0.5 ? clamp((cy - L.top) / L.h, 0, 1) : 0;
    this._yAnchor = { key: L.key, frac, off: cy - (L.top + frac * L.h), vy: clientY };
  },
  /** Set by applyYAnchor; the native scroll event it provokes is not news. */
  _yEcho: -1,
  /**
   * PUT IT BACK. Called once per painted frame, after the panel has been placed
   * from the same layout, so the sheet the scroller measures is the finished one.
   *
   * IT RUNS FOR THE WHOLE SETTLE, not once at the crossing, and it has to: the
   * slew limiter delivers a band's new height over ~230ms and more when it has
   * far to travel, so a single correction taken on the crossing frame would
   * correct for growth that has not happened yet — it would measure zero. Each
   * frame asks the same absolute question of the CURRENT geometry, which is why
   * this cannot drift and cannot accumulate.
   *
   * THE CLAMP. The target is absolute, never incremental, so a frame that cannot
   * be honoured costs nothing. At scrollTop 0 (zooming out with the sheet's top
   * already against the window's) or at the bottom, the browser clamps the write,
   * `sc.scrollTop !== was` is false, and the frame simply does what it can — the
   * reader sees the ordinary un-anchored behaviour, which is the graceful
   * degradation. There is no loop to fight: the next frame recomputes the same
   * absolute target from scratch, so nothing is stored up, nothing oscillates,
   * and the instant the sheet is tall enough for the target to be reachable it is
   * hit exactly.
   *
   * AND THEN IT LETS GO. The anchor is a correction for a layout that is MOVING.
   * Once `lay.anim` is false the sheet has arrived and there is nothing left to
   * correct — holding on past that would mean the reader's own next scroll had to
   * argue with it.
   */
  applyYAnchor(lay: Layout) {
    const a = this._yAnchor; if (!a) return;
    const sc = this.scroller(), cv = this.cv;
    if (!sc || !cv) { this._yAnchor = null; return; }
    const L = lay.lanes.find(l => l.key === a.key);
    // the band left the board (a layer switched off mid-zoom): no anchor rather
    // than a wrong one
    if (!L) { this._yAnchor = null; return; }
    const want = L.top + a.frac * L.h + a.off;              // where it is NOW, in canvas y
    const dy = (cv.getBoundingClientRect().top + want) - a.vy;
    if (Math.abs(dy) >= 0.5) {
      const was = sc.scrollTop;
      sc.scrollTop = was + dy;
      if (sc.scrollTop !== was) { this._yEcho = sc.scrollTop; SelCard.reanchor(); }
    }
    if (!lay.anim) this._yAnchor = null;
  },
  _rail: null as HTMLElement | null,
  _track: null as HTMLElement | null,
  _thumb: null as HTMLElement | null,
  _cue: null as HTMLElement | null,
  _cueT: 0,
  _cueDone: false,
  /** The sheet's foot: room under the last row for whatever sits over the
   *  bottom of the scroller — the layer bar (34px), or on a phone the Controls
   *  sheet too. Measured in updateRail(), so the last group is reachable. */
  _foot: 34,
  _railDrag: null as null | { y: number; top: number },
  _railHold: null as null | { y: number; t: number; raf: number },
  /* THE RAIL IS A STICKY FLEX ITEM, and both halves of that matter. STICKY
     because an absolutely-positioned child of a scroll container is part of the
     scrolled content and would travel away with the plot it is supposed to be
     measuring. A FLEX ITEM of zero width because the section is a flex row —
     panel, then canvas at flex:1 — so a zero-width third item lands exactly on
     the canvas's right edge without being given a millimetre of it, and it is
     hidden with the whole view by app.css when another projection is showing,
     which no element parked on the stage could manage. */
  ensureRail(): HTMLElement | null {
    const sc = this.scroller(); if (!sc) return null;
    let r = this._rail;
    if (!r) {
      r = this._rail = document.createElement('div');
      r.id = 'tlScrollRail';
      // height is written every frame from the scroller; width stays 0 so the
      // flex row gives it no space at all and it lands on the canvas's right edge
      r.style.cssText = 'position:sticky;top:0;width:0;flex:0 0 0;'
        + 'align-self:flex-start;z-index:4;pointer-events:none;';
      /* WHAT THE AFFORDANCE SAYS DEPENDS ON WHAT THE READER HAS. "hold ⇧ and
         scroll" is a sentence about a keyboard, and the founder was reading it on
         an iPad, where it named a key that is not there and a wheel that is not
         there either. The gesture underneath it is different too: on touch the
         canvas's own drag carries Y (see the pointermove handler), so the true
         instruction is "drag". Branch on the POINTER, not on the viewport — a
         Magic-Keyboard iPad is a coarse pointer with a real Shift key, and "drag
         up" is still true for it, whereas "hold ⇧" is not true for a finger. */
      const coarse = coarsePointer();
      // THE HIT AREA IS WIDER THAN THE BAR. The bar reads as a 9px hairline
      // because that is all a scroll position needs to say; the thing you grab is
      // 20px, which is a finger — on a mouse-driven page. On a tablet it is half
      // of one. iOS's floor is 44 and this cannot be 44: the rail sits OVER the
      // right-hand end of the plot, so 44px of grab is 44px of marks that can no
      // longer be tapped. 32px is as far as that trade goes, and the plot-drag
      // above means the rail is no longer the ONLY way down the sheet on touch,
      // which is what made 20px untenable rather than merely tight.
      const trackW = coarse ? 32 : 20;
      const track = this._track = document.createElement('div');
      track.style.cssText = 'position:absolute;right:0;top:30px;bottom:34px;'
        + `width:${trackW}px;`
        + 'opacity:0;transition:opacity .16s ease;cursor:pointer;touch-action:none;'
        + 'pointer-events:none;';
      track.title = coarse
        ? 'The plot is taller than the window — drag this, press and hold to travel, or drag the plot itself up.'
        : 'The plot is taller than the window — drag this, press and hold to travel, or hold Shift and scroll.';
      const bar = document.createElement('div');
      bar.style.cssText = 'position:absolute;right:4px;top:0;bottom:0;width:9px;'
        + 'border-radius:5px;background:var(--tl-surface-2);';
      const thumb = this._thumb = document.createElement('div');
      thumb.style.cssText = 'position:absolute;left:1.5px;width:6px;border-radius:3px;'
        + 'background:var(--tl-ink-3);opacity:.5;';
      bar.appendChild(thumb);
      track.appendChild(bar);
      const cue = this._cue = document.createElement('div');
      cue.textContent = coarse ? 'More below — drag up' : 'More below — hold ⇧ and scroll';
      cue.className = 'tl-morecue';
      cue.style.cssText = 'position:absolute;right:20px;bottom:12px;white-space:nowrap;'
        + 'font:500 12px/1 var(--tl-font-ui);'
        + 'color:var(--tl-ink-2);background:var(--tl-surface);'
        + 'box-shadow:var(--tl-shadow-panel);border-radius:var(--tl-radius-control);'
        + 'padding:6px 8px;opacity:0;transition:opacity .4s ease;pointer-events:none;';
      r.append(track, cue);
      const to = (e: PointerEvent) => {
        const st = this.scrollState(); if (!st.over) return;
        const tb = track.getBoundingClientRect();
        const th = thumb.offsetHeight;
        const run = Math.max(1, tb.height - th);
        const at = clamp((e.clientY - tb.top - this._railDrag!.top) / run, 0, 1);
        this._yAnchor = null;                  // the reader is driving; the anchor yields
        const scr = this.scroller(); if (scr) scr.scrollTop = at * st.over;
        this.onScroll();
      };
      /* PRESS AND HOLD TO TRAVEL. The founder: "Make it possible to go up and
         down by click and holding." Pressing the track away from the thumb used
         to TELEPORT the thumb under the pointer — one press, one jump, and to
         cross a 3,800px sheet you pressed repeatedly and guessed. Now it walks:
         hold and the sheet travels at a screenful a second, in the direction the
         thumb has to go to reach your finger, and it STOPS THE MOMENT IT
         ARRIVES. That last part is what makes it a control rather than a fling —
         the finger is a destination, not a throttle, so holding past the arrival
         does nothing and you can steer by sliding rather than re-pressing.
         Direction is recomputed every frame from the live thumb, so dragging
         across the thumb mid-hold reverses without a second press.
         A screenful a second is the rate: fast enough to cross the deepest sheet
         in about four seconds, slow enough that the band names stay readable
         while it moves, which is the whole point of travelling rather than
         jumping. */
      const stopHold = () => {
        if (!this._railHold) return;
        cancelAnimationFrame(this._railHold.raf);
        this._railHold = null;
        if (!this._railDrag) thumb.style.opacity = '.5';
      };
      const holdStep = () => {
        const h = this._railHold; if (!h) return;
        const scr = this.scroller(), st = this.scrollState();
        if (!scr || !st.over) { stopHold(); return; }
        const tb = thumb.getBoundingClientRect();
        const dir = h.y > tb.bottom ? 1 : h.y < tb.top ? -1 : 0;
        if (!dir) { stopHold(); return; }          // the thumb is under the finger: arrived
        const now = performance.now();
        const dt = Math.min(64, now - h.t); h.t = now;   // a backgrounded tab may hand back seconds
        const was = scr.scrollTop;
        this._yAnchor = null;                      // the reader is driving; the anchor yields
        scr.scrollTop = was + dir * st.view * 1.1 * (dt / 1000);
        if (scr.scrollTop === was) { stopHold(); return; }   // clamped at an end
        this.onScroll();
        h.raf = requestAnimationFrame(holdStep);
      };
      track.addEventListener('pointerdown', e => {
        hideTip();                    // see THE TOOLTIP'S LIFE
        const tb = thumb.getBoundingClientRect();
        const inside = e.clientY >= tb.top && e.clientY <= tb.bottom;
        thumb.style.opacity = '.85';
        try { track.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
        e.preventDefault();
        if (inside) {                              // grabbing the thumb: drag, as before
          this._railDrag = { y: e.clientY, top: e.clientY - tb.top };
          to(e);
          return;
        }
        stopHold();
        this._railHold = { y: e.clientY, t: performance.now(), raf: 0 };
        this._railHold.raf = requestAnimationFrame(holdStep);
      });
      track.addEventListener('pointermove', e => {
        if (this._railDrag) { to(e); return; }
        if (this._railHold) this._railHold.y = e.clientY;   // the destination follows the finger
      });
      const up = () => {
        stopHold();
        if (this._railDrag) { this._railDrag = null; thumb.style.opacity = '.5'; }
      };
      track.addEventListener('pointerup', up);
      track.addEventListener('pointercancel', up);
      track.addEventListener('mouseenter', () => { thumb.style.opacity = '.8'; });
      track.addEventListener('mouseleave', () => { if (!this._railDrag) thumb.style.opacity = '.5'; });
    }
    if (r.parentElement !== sc) sc.appendChild(r);
    return r;
  },
  measureFoot() {
    const sc = this.scroller(); if (!sc || !sc.clientHeight) return;
    const sr = sc.getBoundingClientRect();
    let edge = sr.bottom - 34;
    const bar = document.getElementById('layerBar');
    if (bar && !bar.hidden) edge = Math.min(edge, bar.getBoundingClientRect().top);
    // a Controls panel that runs the full width is a bottom sheet over the plot
    const ctl = document.querySelector('.tl-panel[data-panel="views"]:not([hidden])') as HTMLElement | null;
    if (ctl && ctl.offsetParent) {
      const cr = ctl.getBoundingClientRect();
      if (cr.left <= sr.left + 8 && cr.top < sr.bottom) edge = Math.min(edge, cr.top);
    }
    // THE CARD AS A BOTTOM SHEET (a phone) covers the sheet's last rows: they
    // get the same room to scroll up above it (audit N1)
    const card = SelCard.el;
    if (card && !card.hidden) {
      const cr = card.getBoundingClientRect();
      if (cr.left <= sr.left + 8 && cr.top > sr.top + sr.height * 0.4 && cr.top < sr.bottom) edge = Math.min(edge, cr.top - 8);
    }
    const foot = Math.max(34, Math.round(sr.bottom - edge + 6));
    if (Math.abs(foot - this._foot) > 1) { this._foot = foot; requestAnimationFrame(() => this.render()); }
  },
  /** Size and place the rail from the scroller. Called once per painted frame. */
  updateRail() {
    this.measureFoot();
    const st = this.scrollState();
    if (st.over <= 2) {                       // nothing below the fold — no affordance
      if (this._track) { this._track.style.opacity = '0'; this._track.style.pointerEvents = 'none'; }
      if (this._cue) this._cue.style.opacity = '0';
      return;
    }
    if (!this.ensureRail()) return;
    const track = this._track!, thumb = this._thumb!;
    // the rail is exactly as tall as the WINDOW, inset clear of the axis masthead
    // at the top and the year strip at the bottom
    this._rail!.style.height = st.view + 'px';
    track.style.opacity = '1'; track.style.pointerEvents = 'auto';
    const h = Math.max(30, track.clientHeight || st.view - 64);
    const th = Math.max(26, Math.round(h * st.view / st.all));
    thumb.style.height = th + 'px';
    thumb.style.top = Math.round((h - th) * (st.top / st.over)) + 'px';
    // …and the words go the moment the reader has used them once
    // ROUND 2 · D: the hint may never cover content, so it says itself ONCE —
    // shown for a few seconds the first time there is more below, then gone
    // for the rest of the visit (the rail on the right stays the affordance).
    // ONCE PER READER, NOT PER VISIT (audit N24): the first scroll or the end
    // of its few seconds stores the flag, and it never returns. It also stands
    // down while a popover is over the board.
    if (!this._cueDone) { try { this._cueDone = localStorage.getItem(CUE_KEY) === '1'; } catch { /* private mode */ } }
    const done = () => { this._cueDone = true; try { localStorage.setItem(CUE_KEY, '1'); } catch { /* private mode */ } };
    if (st.top >= 8 && !this._cueDone && this._cueT) done();
    // the selector runs only while the cue could still show: once it is done (or
    // the sheet is scrolled) the answer cannot change anything, and this runs every frame
    const cueOn = st.top < 8 && !this._cueDone
      && !document.querySelector('#fieldNotes:not([hidden]), .tl-menu--at:not([hidden]), #searchSugg:not([hidden])');
    if (cueOn && !this._cueT) this._cueT = window.setTimeout(() => { done(); if (this._cue) this._cue.style.opacity = '0'; }, 3500);
    this._cue!.style.opacity = cueOn ? '1' : '0';
    // CLEAR OF CONTROLS. The panel shares this bottom-right corner, and the cue
    // sat half under it. It now stands just above the panel's top edge when the
    // two would meet — measured, because Controls folds and unfolds.
    if (st.top < 8) {
      const ctl = document.querySelector('.tl-panel[data-panel="views"]:not([hidden])') as HTMLElement | null;
      const rr = this._rail!.getBoundingClientRect();
      const cr = ctl && ctl.offsetParent ? ctl.getBoundingClientRect() : null;
      const lift = cr && cr.left < rr.right - 20 && cr.top < rr.bottom ? rr.bottom - cr.top + 8 : 12;
      this._cue!.style.bottom = Math.max(12, Math.round(lift)) + 'px';
    }
  },
  /* The sheet moved under the reader. The canvas itself needs no repositioning —
     it IS the sheet — but three things are pinned to the WINDOW rather than to
     the plot and have to be told: the rail, the cursor's year pill (drawn at the
     visible bottom edge, because a cursor readout that scrolled out of sight
     would be a readout you cannot read), and a selection card anchored to a mark
     that has just moved. */
  onScroll() {
    /* THE ANCHOR'S OWN WRITE IS NOT NEWS. Setting scrollTop queues a native
       `scroll` event, which lands here, which repaints — and applyYAnchor writes
       scrollTop on EVERY frame of a settle, so without this the settle would run
       two layouts per frame. That is not merely wasted work: layout() advances the
       slew limiter once per call, so the limiter would be stepped twice per frame
       and the eased crossing the founder asked for would run at double speed. The
       frame that caused the scroll has already painted at that offset, so the echo
       needs nothing but the rail (done below) and the card. */
    const sc = this.scroller();
    const echo = !!sc && this._yEcho >= 0 && Math.abs(sc.scrollTop - this._yEcho) < 0.5;
    this._yEcho = -1;
    // the rail now, only when no paint follows: render() places it itself
    if (echo) this.updateRail();
    // …unless the echo carried the window off the painted strip (see THE SHEET AND THE PAINT)
    if (echo && this.paintStale()) { this.schedule(false); return; }
    // THE SELECTION RIDES THE WINDOW TOO (see drawDock), so a scroll with
    // something selected is a repaint even when the pointer is not over the plot.
    // …and THE MASTHEAD is pinned to the window (drawMast), so every real
    // scroll repaints. The thing under a still pointer has changed as well: the
    // old hover goes (audit D9) rather than keep describing a mark that left.
    // ASKED, NOT PAINTED (see schedule): a drag's scrollTop write, the
    // browser's echo of it and the drag's own paint are one frame's work
    if (!echo) { hideTip(); this._hovId = null; this._reanchor = true; this.schedule(false); return; }
    // no repaint, but the gutter still follows the window: its group names stick
    // under the axis (layerpanel.ts placeGroups) — the same geometry, re-placed
    else if (this._lay) for (const f of LAYOUTS) f(this._lay);
    SelCard.reanchor();
  },
  /** Register another projection of this state (vertical.ts). Repainted by paint(). */
  onProjection(fn: () => void) { PROJECTIONS.push(fn); },
  /** Register a projection that has to bring a named band into view (vertical.ts). */
  onReveal(fn: (bandKey: string) => void) { REVEALS.push(fn); },
  /** Register something that mirrors the lane geometry (the layer panel). */
  onLayout(fn: (lay: Layout) => void) { LAYOUTS.push(fn); },
  reveal(bandKey: string) { for (const f of REVEALS) f(bandKey); },
  /** The state changed — repaint every projection of it, not just this one. */
  paint() { this.render(); for (const f of PROJECTIONS) f(); },
  /* ── ONE PAINT PER FRAME, WHATEVER ASKED FOR IT ─────────────────────────────
     The owner: "on phone it's pretty laggy to move around". Measured (390x844,
     DPR 3, 4x CPU throttle, a diagonal one-finger drag): 3.1 full renders per
     input frame. One pointermove wrote scrollTop and called onScroll() (render
     #1), then paint() (render #2); the browser's own `scroll` event for that
     write landed in onScroll() again (render #3). A pinch was the same story
     with two fingers: two pointermoves a frame, a paint each. Every one of those
     renders lays out and draws the whole sheet, and only the last is ever seen.

     So the gesture paths (drag, pinch, wheel, a real scroll) no longer paint;
     they ASK, and the frame paints once. Input in both engines is dispatched
     at the top of the frame, before rAF callbacks, so the one paint lands in the
     same frame the finger moved in: no added latency, two thirds less work.
     It rides the follower's own rAF slot (render()'s tail), so a settle that is
     already ticking and a gesture that wants a frame share one render too.
     `proj` is sticky for the frame: if anything in it asked for the
     projections, they are painted.
     Before → after, same bench: 3.1 → 1.0 renders per input frame.  */
  _wantProj: false,
  schedule(proj = true) {
    if (proj) this._wantProj = true;
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      const p = this._wantProj; this._wantProj = false;
      if (p) this.paint(); else this.render();
      if (this._reanchor) { this._reanchor = false; SelCard.reanchor(); }
    });
  },
  _reanchor: false,
  /**
   * "Do not snap the next frame." The continuous height function needs no help
   * during a gesture, because a gesture paints every frame and the slew limiter is
   * already following it. A one-off CLICK is the exception: lane toggles, "+N more",
   * the domain chips. Those can land after seconds of stillness, and layout() reads
   * a long silence as "a new look — arrive whole", which is right when you come back
   * to the tab and wrong when you have just pressed a button. Pressing a button
   * means ramp, so the button says so.
   */
  ease() { this._noSnap = true; },

  // ---- one spread rectangle with its sharpness envelope --------------------
  // The envelope is ALPHA/EDGE only — never geometry, never height. Per-edge ramp
  // width R = min(0.5·(1−s)·W, 96): s=0.85 polity → crisp and stroked; s=0.25 era →
  // long ramps with a 25% plateau; s→0 near-triangular. All alpha is baked into the
  // gradient stops — globalAlpha stays 1, no double multiply.
  drawSpread(ctx: CanvasRenderingContext2D, x0: number, x1: number, yC: number, h: number, col: string, alpha: number, s: number, W = Math.max(x1 - x0, 2)) {
    const R = Math.min(0.5 * (1 - s) * W, 96);
    const lo = alpha * Math.max(s, EDGE_A);
    const g = ctx.createLinearGradient(x0, 0, x0 + W, 0);
    g.addColorStop(0, withA(col, lo));
    g.addColorStop(R / W, withA(col, alpha));
    g.addColorStop(1 - R / W, withA(col, alpha));
    g.addColorStop(1, withA(col, lo));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(x0, yC - h / 2, W, h, 3); ctx.fill();
  },
  /** The envelope's alpha at x — the same ramp drawSpread paints. A label uses it to ask
   *  what it is ACTUALLY sitting on: an era at sharpness 0.1 ramps over 45% of its width
   *  each side, so its name starts far out on the fade where the composite is nearly the
   *  page, not on the plateau. Deciding the ink from the plateau put white on "The
   *  Atlantic slave trade" at 2.6:1 where its own ink would have given 6.5:1. */
  spreadAlphaAt(x: number, x0: number, W: number, s: number, alpha: number) {
    const R = Math.min(0.5 * (1 - s) * W, 96);
    if (!(R > 0)) return alpha;
    const d = Math.min(x - x0, x0 + W - x);
    if (d >= R) return alpha;
    const lo = alpha * Math.max(s, EDGE_A);
    return lo + (alpha - lo) * clamp(d / R, 0, 1);
  },

  /* ══ THE SELECTION WAITS AT THE EDGE — "instead of pinning this is just 'selected'" ══
     The owner, retiring the pin: "instead of pinning this is just 'selected'",
     and "we dont need to show background under it when pinned and the left side
     - we just keep the dialogue open". So there is no second store and no strip
     any more. The ONE selected mark (SelStore) is the thing that sticks: when
     its row scrolls out of the window above or below, the mark itself is drawn
     at that edge of the plot, at its true time-span, lifted (accent ring, soft
     shadow) — no strip ground, no name pill, no panel label. Clicking it scrolls
     back to its row; back in view, it simply sits in its row again. The card is
     the handle: its × deselects, and the dock goes with the selection.

     STICKY IN Y, NOT IN X. The copy is drawn through this.x() exactly like the
     real mark, so it pans and zooms with everything else frame for frame; only
     its ROW is held to the window. And it is CSS-sticky rather than
     off-screen-only: the moment the bar's natural y passes the edge line, it
     stops there, so leaving and coming back is one continuous movement.

     IT IS MET BY SCROLLING AWAY, NEVER ARRIVED AT. The owner: "when we enter
     timeline we should first see the thing in its right place - now we see it
     directly pinned". A landing (search, map → Timeline, a card row) frames the
     window and then centreMark walks the sheet for ~2.4s — through all of that
     the mark is somewhere off-screen, and docking it would be exactly the
     complaint. So the dock is ARMED, not automatic. It arms only when both have
     happened since the selection (or the last deliberate framing, frameTo):
       · the mark has been SEEN in its own row, with no flight in progress, and
       · the reader has put a hand on the sheet (wheel, press, key, touch on
         the scroller) — the programmatic scrolls (centreMark's scrollBy,
         flashLayer's scrollIntoView, the Y anchor) never stamp that clock.
     A flight already in progress may carry an existing dock, but never start one.

     WHY IT IS PAINTED HERE AND NOT AS DOM: same reason the rail and the year pill
     are — the window is only known once the Y anchor has made its write, and a
     DOM copy would need its own x(), its own theme and its own idea of the frame.
     Its hit box is pushed LAST, isMatch, so it wins over the marks it covers. */
  _dock: { id: null as string | null, at: 0, seen: false, side: '' as '' | 'top' | 'bot' },
  _userAt: 0,
  _flying: 0,
  /** A deliberate framing (a landing) starts over: seen again, touched again. */
  disarmDock() { this._dock.at = performance.now(); this._dock.seen = false; },
  /** Stamps the reader's hand on the sheet. One stable function, so binding it
   *  again on a re-init (remount, HMR) is a no-op rather than a second listener. */
  _stamp: null as null | (() => void),
  /* ── ONLY WHAT CAN BE SEEN IS PAINTED (perf, 11. 12. 2026) ──────────────
     The sheet is one canvas as tall as the whole board — 7.6 MP at DPR 3 when
     zoomed in — and every frame used to paint all of it, the ~60% a screen or
     more away included. render() now skips any lane wholly outside the window
     plus one screen above and below (the margin a fast scroll lands in before
     the next frame paints). A skipped lane pushes no hit boxes, so a question
     about a mark in one ("is it on the board?", "where is it?") paints one
     frame whole and answers from that: the answer is what it always was. The
     selection, the open pocket, a ring and a waiting landing are never
     skipped — the dock lifts the selected row's own pixels from the sheet. */
  _culled: [] as LaneLayout[],
  _noCull: false,
  _unculling: false,
  /** a mark in a lane the last frame skipped: paint that frame whole. True if it did. */
  uncull(id: string): boolean {
    if (this._unculling || !this._culled.some(L => laneHolds(L, id))) return false;
    this._unculling = true; this._noCull = true;
    try { this.render(); } finally { this._noCull = false; this._unculling = false; }
    return true;
  },
  /**
   * THE MARK ITSELF, not its name. A spread has one box; a point event whose
   * name stepped up a tier has two — the name's, pushed FIRST, and the tick's —
   * so "the first box with this id" was the name, and the dock's thresholds,
   * undock's centring and the card's anchor all measured a word floating a tier
   * above the thing. The tick's box is always the LOWEST of an event's boxes
   * (it stands on the strip's baseline; every name is above it), so the mark is
   * the box whose bottom is lowest. Pocket children (kind 'kid') never qualify:
   * the pocket builder keeps them out of docking, and this keeps that.
   */
  markBox(id: string): any {
    let best: any = null;
    // A SUBJECT DRAWN IN TWO LANES (its home and a guest or own lane) is found
    // in the one the reader picked: that is where the landing scrolls and rings.
    const pick = pickedLane(id);
    const want = pick && Layers.has(pick) ? layerDef(pick)?.name : null;
    const inWant = want ? this.boxes.some((b: any) => b.id === id && b.band === want && (b.kind === 'spread' || b.kind === 'ev')) : false;
    for (const b of this.boxes) {
      if (b.id !== id || (b.kind !== 'spread' && b.kind !== 'ev')) continue;
      if (inWant && b.band !== want) continue;
      if (!best || b.y + b.h > best.y + best.h + 0.5 || (Math.abs(b.y + b.h - best.y - best.h) <= 0.5 && b.w < best.w)) best = b;
    }
    if (!best && this.uncull(id)) return this.markBox(id);
    return best;
  },
  /* ── THE MASTHEAD STAYS (audit D1, 10. 12. 2026) ──────────────────────
     The year scale used to be printed at the top of the SHEET, so scrolling
     the board — or a landing that scrolled it — took the ruler away and left
     the first bar half under the top bar. It is pinned to the window now: an
     opaque strip at the scroller's top, drawn after the anchor has written
     (the same moment the dock reads the window), over whatever has scrolled
     beneath it. The gridlines stay on the sheet; only the labels and the
     rule ride along. */
  _mastTop: 0,
  /** the masthead's height: what a landing must stay below (Lab's centreMark) */
  mastH: AXIS_TOP,
  drawMast(ctx: CanvasRenderingContext2D, T: any, cw: number, G: number, Wp: number) {
    const sc = this.scroller();
    const top = sc && sc.clientHeight ? sc.scrollTop : 0;
    this._mastTop = top;
    ctx.save();
    ctx.fillStyle = T.panel; ctx.fillRect(0, top, cw, AXIS_TOP);
    // a name half under the strip fades out instead of being sliced by its edge
    if (top > 0) {
      const g = ctx.createLinearGradient(0, top + AXIS_TOP, 0, top + AXIS_TOP + 10);
      g.addColorStop(0, withA(T.panel, 1)); g.addColorStop(1, withA(T.panel, 0));
      ctx.fillStyle = g; ctx.fillRect(G, top + AXIS_TOP, cw - G, 10);
    }
    ctx.font = fontUI(11); ctx.fillStyle = T.ink2; ctx.textAlign = 'center';
    for (const t of axisTicks(this.d0, this.d1, Wp)) {
      const x = this.x(t.y, G, Wp);
      if (x < G - 1 || x > cw - 4) continue;
      const tw = ctx.measureText(t.label).width;
      if (x - tw / 2 >= 2 && x + tw / 2 <= cw - 4) ctx.fillText(t.label, x, top + AXIS_TOP - 7);
    }
    ctx.strokeStyle = T.line; ctx.lineWidth = 1; ctx.globalAlpha = .8;
    ctx.beginPath(); ctx.moveTo(0, top + AXIS_TOP - 0.5); ctx.lineTo(cw, top + AXIS_TOP - 0.5); ctx.stroke();
    ctx.restore();
  },
  drawDock(ctx: CanvasRenderingContext2D, T: any, cw: number, H: number, G: number, Wp: number) {
    const id = SelStore.id, D = this._dock;
    if (id !== D.id) { D.id = id; D.at = performance.now(); D.seen = false; D.side = ''; }
    if (!id) return;
    const real = this.markBox(id);
    if (!real) { D.side = ''; return; }       // culled at this rung or panned away — nothing to hold
    const st = this.scrollState();
    const vt = st.view ? st.top : 0;
    const vb = st.view ? Math.min(H, st.top + st.view) : H;
    const BOT_PAD = 30;                       // the bottom 30px are the cursor pill's
    // UNDER THE MASTHEAD, which is pinned to the window now (audit D1): a bar
    // behind it is out of view, and a docked copy over it hid the year scale
    const topEdge = vt + AXIS_TOP + 1;
    // the mark's own footprint, without the hit box's 2px margin or its label;
    // a docked event is a tick standing in a 14px line, the size of its row's
    const isEv = real.kind === 'ev';
    const bh = isEv ? Math.max(14, Math.ceil(evTickH(this._pDraw, 1)) + 4) : Math.max(6, real.h - 4);
    const by = isEv ? real.y + real.h - 2 - bh : real.y + (real.h - bh) / 2;
    const PAD = 5;                            // the cut-out's margin round mark and name
    const yTop = topEdge + PAD + 2, yBot = vb - BOT_PAD - PAD - 2 - bh;
    if (!this._flying && by + bh > topEdge && by < vb - BOT_PAD) D.seen = true;
    const armed = D.seen && this._userAt > D.at && (!this._flying || !!D.side);
    // ONLY WHEN THE MARK IS (MOSTLY) OUT OF VIEW. It used to dock as soon as the
    // bar's top edge crossed the margin, so a bar sitting whole just under the
    // axis got a second copy of its name stacked on top of it. Now more than
    // half of it has to be gone past the window's edge.
    const mid = by + bh / 2;
    const side: '' | 'top' | 'bot' = !armed || yBot <= yTop ? ''
      : mid < topEdge ? 'top' : mid > vb - BOT_PAD ? 'bot' : '';
    const was = D.side;
    D.side = side;
    if (!side) return;
    const y = side === 'top' ? yTop : yBot;
    // the first docked frame painted the row before it knew: one more, with the picture
    if (side !== was && !isEv) requestAnimationFrame(() => this.render());
    /* V11 — THE ROW ITSELF, STUCK TO THE EDGE. The founder (11. 12. 2026):
       "there should be no white background and no disappearing of picture —
       should be like the exact lane just got sticked." V10a lifted a redrawn
       copy onto a panel-coloured cut-out with a shadow, an outline and an
       accent ring, and redrew it without the picture (rows off the window ask
       for none). Now there is nothing to redraw: the row has already painted
       the bar — rows off the window are painted too, the sheet scrolls — and,
       while it is docked, with its picture (see `docked` above). So a BAR's
       dock is those pixels, clipped to the bar's ring and its name, moved to
       the edge: the same fill, height, radius, name, picture and ink ring as
       in the lane. No plate, no shadow, no outline. An EVENT has no picture;
       its tick, ring and name are drawn as its strip draws them. */
    ctx.save();
    ctx.beginPath(); ctx.rect(G, Math.max(vt, AXIS_TOP), cw - G, Math.max(0, vb - Math.max(vt, AXIS_TOP))); ctx.clip();
    let hx0: number, hx1: number, hy: number, hh: number;
    if (!isEv) {
      const bx0 = real.bx0 ?? real.x + 2, bx1 = real.bx1 ?? real.x + real.w - 2;
      const S = this._dockSnap, dy = y - (real.y + 2);
      const mid = y + bh / 2;
      hx0 = Math.max(G, real.x - 2); hx1 = Math.max(hx0 + 8, Math.min(cw, real.x + real.w + 2)); hy = y - 3; hh = bh + 6;
      if (S && S.id === id) {
        ctx.beginPath();
        ctx.roundRect(bx0 - 3, y - 3, bx1 - bx0 + 6, bh + 6, 5);           // the bar and its ring
        if (real.x < bx0 - 3) ctx.rect(real.x, mid - 9, bx0 - 3 - real.x, 17);                  // a name to its left
        if (real.x + real.w > bx1 + 3) ctx.rect(bx1 + 3, mid - 9, real.x + real.w - bx1 - 3, 17); // …or right
        ctx.clip();
        ctx.drawImage(S.c, 0, 0, S.c.width, S.c.height, S.x, S.y + dy, S.w, S.h);
      }
    } else {
      const ev = real.ev;
      const x0 = this.x(ev[0], G, Wp), col = catColor(ev[6], T);
      const W = evTickW(this._pDraw);
      this.fonts();
      const f = fontUI(12, 600);
      ctx.font = f;
      let label = ellipsize(ctx, String(ev[2]), 220, f);
      const labW = ctx.measureText(label).width;
      let tx = x0 + 10 + labW <= cw - 24 ? x0 + 10 : Math.max(G + 7, x0 - 10 - labW);
      if (x0 + 5 < G) { label = '◂ ' + label; tx = G + 7; }
      else if (x0 - 5 > cw) { label = label + ' ▸'; tx = cw - 24 - ctx.measureText(label).width; }
      const lw = ctx.measureText(label).width;
      // the SAME tick the strip paints (paintEvTick), on the line's baseline,
      // with the row's own selection ring round it, in the row's own ink
      const tk = evTickH(this._pDraw, 1), base = y + bh - 2;
      paintEvTick(ctx, x0, base, tk, col, 1, W);
      ctx.globalAlpha = 1; ctx.strokeStyle = T.ink; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.roundRect(x0 - 4.5, base - tk - 3, 9, tk + 5, 4.5); ctx.stroke();
      ctx.textAlign = 'left';
      haloText(ctx, label, tx, y + bh / 2 + 4, T.panel);
      ctx.fillStyle = T.ink; ctx.fillText(label, tx, y + bh / 2 + 4);
      hx0 = Math.max(G + 1, Math.min(x0 - 5, tx) - 2); hx1 = Math.min(cw - 1, Math.max(x0 + 5, tx + lw) + 2);
      hy = y - 3; hh = bh + 6;
    }
    ctx.restore();
    // LAST IN, FIRST HIT — the copy over whatever it covers. isMatch so a live
    // search's match-first rule cannot reach under it.
    this.boxes.push({ x: hx0, y: hy, w: Math.max(8, hx1 - hx0), h: hh, kind: 'dock', id, side, isMatch: true, it: real.it, ev: real.ev, band: real.band });
  },
  /** The selected bar's row pixels, taken BEFORE the masthead, the flash ring
   *  and the dock paint over the sheet — a bar half under the masthead would
   *  otherwise lift the masthead with it. drawDock lays this down at the edge. */
  _dockSnap: null as null | { c: HTMLCanvasElement; x: number; y: number; w: number; h: number; id: string },
  grabDock(G: number, cw: number) {
    const id = SelStore.id, real = id ? this.markBox(id) : null;
    const pc = this._paint;
    if (!id || !real || real.kind !== 'spread' || !pc) { if (this._dockSnap) this._dockSnap.id = ''; return; }
    const k = pc.width / (pc.clientWidth || 1);
    const x = Math.max(G, real.x - 2), x1 = Math.min(cw, real.x + real.w + 2), y = real.y - 2, h = real.h + 4;
    if (x1 <= x || h <= 0) { if (this._dockSnap) this._dockSnap.id = ''; return; }
    const c = this._dockSnap?.c || document.createElement('canvas');
    const pw = Math.ceil((x1 - x) * k), ph = Math.ceil(h * k);
    if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
    const g = c.getContext('2d'); if (!g) return;
    g.clearRect(0, 0, pw, ph);
    g.drawImage(pc, x * k, (y - this._drawTop) * k, pw, ph, 0, 0, pw, ph);   // paint y = sheet y − its top
    this._dockSnap = { c, x, y, w: pw / k, h: ph / k, id };
  },
  /** Back to its row: the sheet scrolls until the real mark sits mid-window. */
  undock(id: string) {
    const sc = this.scroller();
    const real = this.markBox(id);
    if (!sc || !real) {
      const w = SelCard.wiring;                // not drawn at all — the full landing
      if (w) w.showOnTimeline(id);
      return;
    }
    this._yAnchor = null;
    const r = this.rectOf(real), port = sc.getBoundingClientRect();
    const dy = (r.top + r.height / 2) - (port.top + port.height / 2);
    sc.scrollTo({ top: sc.scrollTop + dy, behavior: reduceMotion() ? 'auto' : 'smooth' });
  },

  render() {
    const dim = this.size();
    if (!dim) { this.updateRail(); return; }        // no width ⇒ not on screen ⇒ no rail
    const { cw, H, ctx, lay } = dim; const T = tokens();
    // ONE read of the scroller per frame. Both of the things that are pinned to
    // the window rather than to the sheet — the cursor's year pill and the
    // readout's hint — ask the same question, and asking it three times forces
    // three synchronous layouts for one answer. (updateRail keeps its own read:
    // it runs after the panel has been placed, which invalidates this one.)
    const sst = this.scrollState();
    // the window onto the sheet, for what may ask for a picture (thumbnails)
    const vTop = sst.view ? sst.top : 0, vBot = sst.view ? sst.top + sst.view : H;
    const dpr = canvasDpr();                         // the paint's own scale (capped, shared.ts)
    ctx.fillStyle = T.panel; ctx.fillRect(0, 0, cw, H);
    const { G, Wp, lanes, sel, rels, q } = lay;
    this.boxes = [];
    let hitCount = 0;

    // ---- shared time axis: THE SCALE IS A MASTHEAD ----------------------------
    // The grey year labels used to sit in a strip along the BOTTOM, sharing that
    // strip with the accent stub and the cursor's pill — three things claiming one
    // edge. They read along the top now, above everything, and the gridlines start
    // BELOW them: a rule that struck through its own label was never worth the
    // "full height" it bought. What stays full height is the cursor crosshair, which
    // is the only accent in the plot and the only vertical the reader is steering.
    ctx.strokeStyle = T.line; ctx.lineWidth = 1;
    ctx.font = fontUI(11); ctx.fillStyle = T.ink2; ctx.textAlign = 'center';     // one family, the UI sans (round 2)
    ctx.beginPath();
    for (const t of axisTicks(this.d0, this.d1, Wp)) {
      const x = this.x(t.y, G, Wp);
      if (x < G - 1 || x > cw - 4) continue;
      ctx.moveTo(x, AXIS_TOP); ctx.lineTo(x, H - 30);
      // The gutter is 12px now, not 118 — the panel took the band names with it.
      // A centred year label at the very left edge would be sliced in half, so the
      // RULE always draws and the LABEL only draws where it fits whole.
      // (the year LABELS are the masthead's now — drawMast, pinned to the window)
    }
    ctx.globalAlpha = .35; ctx.stroke(); ctx.globalAlpha = 1;
    const xn = this.x(2026, G, Wp);
    if (xn >= G && xn <= cw) { ctx.strokeStyle = T.accent2; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(xn, AXIS_TOP); ctx.lineTo(xn, H - 30); ctx.stroke(); ctx.setLineDash([]); }

    // TEXT ALIGNMENT IS CANVAS STATE, AND THE TICK LOOP ABOVE LEAVES IT 'center'.
    // It used to be put back by the band-header block ("a band name is language"),
    // which is gone now that the layer panel names the bands — so every label in
    // every lane was silently drawn CENTRED ON its x instead of starting there,
    // half a word to the left of where it belonged. Reset it here, where the tick
    // loop ends, rather than in whichever block happens to draw text next.
    ctx.textAlign = 'left';

    const bgHsl = hexHsl(T.panel); const bgL = bgHsl ? bgHsl[2] : 92;
    // Which way the ground goes decides how the per-item colour jitter spends
    // itself (see varyColor in shared.ts) and which way the plateau is mixed.
    const isLight = bgL > 50;
    // THE DRAWN PITCH AND THE RUNG'S FONTS. layout() has just run (size() called
    // it), so both are this frame's — the pitch eased if a settle is in flight,
    // the fonts fixed by the rung so a name's truncation is computed once per rung
    // and re-used for every frame spent on it.
    // (_aDraw is not read here any more: the row gutter is a function of pitch
    // alone now — see spOf — and the only air left is BETWEEN bands, which
    // layout() has already baked into the geometry it hands over.)
    const pD = this._pDraw;
    const SPd = this.spOf(pD), EPd = this.epOf(pD);
    const uiF = this._fUi, inF = this._fIn;
    // the expand affordances paint AFTER every lane, so a neighbour drawn later
    // never covers one, and their hit boxes are the last pushed (they win)
    const expQ: (() => void)[] = [];
    // every name drawn this frame, for the cursor line to pass under (audit D6)
    const txt: [number, number, number, number][] = [];
    // THE WINDOW PLUS A SCREEN EACH SIDE (see _culled): nothing further is painted
    const cull = !this._noCull && sst.view > 0;
    const cTop = vTop - sst.view, cBot = vBot + sst.view;
    const keep = [sel, SelStore.id, this.pocket, this._pkWant?.id, this._flash?.id].filter((x): x is string => !!x);
    this._culled = [];

    for (const L of lanes) {
      if (cull && (L.top + L.h < cTop || L.top > cBot) && !keep.some(id => laneHolds(L, id))) { this._culled.push(L); continue; }
      // BAND FURNITURE, WITH THE NAME TAKEN OUT OF IT.
      //
      // The band used to paint its own name and swatch at x=10/20 inside a 118px
      // gutter. The layer panel sits at the band's exact y and its exact height
      // now, so painting the name here as well would be the same label twice,
      // eight pixels apart. What is left is the separator rule, and — for a
      // layer whose eye is shut — a dashed rule in the empty slot it is keeping,
      // which is the difference between "hidden" and "removed".
      // HOW MUCH OF THIS BAND IS REALLY THERE. It used to be headH/HEAD_H, which
      // read 1 for every live lane back when the header was a fixed 22px strip
      // holding the band name. The header is a PAD now — 8px when the band has
      // content — so that ratio silently fell to 0.36 and took the "+N more"
      // affordance and the hidden-layer rule down with it (both gate on > 0.5).
      // The honest measure is the band's own height against the minimum a band
      // can have: 1 for anything standing, a ramp while one grows in, 0 for a
      // lane on its way out, whose furniture should go first.
      const hs = L.dying ? 0 : clamp(L.h / MIN_LANE_H, 0, 1);
      const solo = G !== GUT;
      if (L.isGroupHead) {
        if (L.fold) {
          // A FOLDED GROUP: one row that reads its contents in quiet italic —
          // "Music · Art · Literature" — the whole of it a button (pointerup
          // below, foldAt). Its rule is the ordinary band separator.
          const fa = clamp(L.h / FOLD_H, 0, 1);
          // the remainder row ("+ Art · Literature") is worded by its panel row;
          // the canvas words it only when there is no panel to do it
          const isRest = L.key.startsWith('r:') || L.key.startsWith('c:');
          let x = isRest ? (L.key.startsWith('c:') && laneParts(L.label).group ? 32 : 20) : G + 6;
          ctx.globalAlpha = fa; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
          if (solo && !isRest) {
            ctx.fillStyle = T.ink2; ctx.font = fontUI(12, 600);
            const nm = L.label;
            ctx.fillText(nm, 20, L.top + 16);
            x = Math.max(x, 20 + ctx.measureText(nm).width + 12);
          }
          ctx.fillStyle = T.ink3; ctx.font = fontUI(12, 400);      // no italics (audit D19)
          if (!isRest || solo) ctx.fillText(L.fold, x, L.top + 16);
          ctx.strokeStyle = T.line; ctx.globalAlpha = .8 * fa; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(0, Math.round(L.top + L.h) - .5); ctx.lineTo(cw, Math.round(L.top + L.h) - .5); ctx.stroke();
          ctx.globalAlpha = 1;
          continue;
        }
        if (solo && hs > 0.02) {
          ctx.globalAlpha = hs; ctx.fillStyle = T.ink;
          ctx.font = fontUI(12, 600); ctx.textAlign = 'left';
          ctx.fillText(L.label, 20, L.top + 16); ctx.globalAlpha = 1;
        }
        // no rule under an open group's name: the only line is the one between
        // groups, so the board has one even rhythm
        continue;
      }
      // A TEMPORARY LANE IS A FLAT TINT: it is on the board for now, because a
      // landing put it there, until Keep or ✕. The gutter row carries the same
      // tint and a Keep pill (audit D19: one pattern, no stripes).
      if (L.temp && hs > 0.02) {
        ctx.save();
        ctx.globalAlpha = .06 * hs; ctx.fillStyle = T.ink;
        ctx.fillRect(0, L.top, cw, L.h);
        ctx.restore();
      }
      // THE BAND SEPARATOR, ON A WHOLE PIXEL. It used to be stroked at the exact
      // fractional boundary, which antialiases a 1px line across two rows — fine
      // on its own, and not fine now that the SAME rule is continued through the
      // layer panel by CSS (app.css, .tl-lrow). Both have to land on the band's
      // last pixel row or the seam grows a two-pixel smudge.
      // SPEC-2 E: the only line on the board is the one BETWEEN GROUPS — two
      // lanes of one group are parted by their own air, not by a rule
      if (!L.gCont) {
        ctx.strokeStyle = T.line; ctx.globalAlpha = .8; ctx.beginPath();
        ctx.moveTo(0, Math.round(L.top + L.h) - .5); ctx.lineTo(cw, Math.round(L.top + L.h) - .5);
        ctx.stroke(); ctx.globalAlpha = 1;
      }
      if (solo && hs > 0.02) {
        const g2 = clamp(L.headH / MIN_LANE_H, 0, 1);
        ctx.globalAlpha = hs;
        ctx.fillStyle = L.si === null ? T.ink2 : T.s[L.si];
        // no dot: a lane standing alone (Deep time) is named like a group, nothing more
        // the phone's tags: the group in 600 ink, the lane after it in ink-3 —
        // the region is said once per group, not on every lane
        const pp = laneParts(L.label);
        // audit D7: an empty sub-lane of a group draws no tag
        const mute = !!pp.group && !L.spreads.length && !L.events.length;
        let tx = pp.group ? 32 : 20;                   // a group's lanes sit inside its header
        ctx.textAlign = 'left';
        if (!pp.group) {
          ctx.fillStyle = T.ink; ctx.font = fontUI(12, 600);
          const gname = pp.group || pp.lane;
          ctx.fillText(gname, tx, L.top + 17 * g2);
          tx += ctx.measureText(gname).width + 6;
        }
        if (pp.group && !mute) { ctx.fillStyle = T.ink3; ctx.font = fontUI(12, 500); ctx.fillText(pp.lane, tx, L.top + 17 * g2); }
        ctx.globalAlpha = 1;
      }
      if (L.layerId && !L.dying && !Layers.visible(L.layerId) && hs > 0.5) {
        ctx.strokeStyle = T.line; ctx.globalAlpha = .5; ctx.setLineDash([2, 5]);
        ctx.beginPath(); ctx.moveTo(0, Math.round(L.top + L.h / 2) + .5); ctx.lineTo(cw, Math.round(L.top + L.h / 2) + .5); ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 1;
      }

      /* ── THE PLOT IS CLIPPED TO THE PLOT ─────────────────────────────────
         The 118px gutter used to hide a whole class of overspill: the soft pan
         window keeps drawing anything within 30% of the viewport, so a spread
         or an event whose year is just off the left edge lands at a negative x,
         and its label was drawn into the gutter where the band name lived. It
         looked like a slightly crowded gutter. With the gutter down to 12px
         those same labels run off the canvas and arrive as half-words at the
         seam — "onze Age", "Sumer)" — which reads as a broken panel rather than
         as a mark that is off-window.

         So the marks are clipped to the plot rectangle, which is what should
         always have been true: content lives between the gutter and the right
         edge. The furniture ABOVE this line — the band separator, the hidden
         layer's dashed rule — is drawn from x=0 on purpose, because those are
         the rules the layer panel continues. */
      ctx.save();
      ctx.beginPath(); ctx.rect(G, AXIS_TOP, cw - G, H - AXIS_TOP - 26); ctx.clip();

      // ---- SPREAD STRATUM: rows at CONTINUOUS pitch, rectangles with envelopes ----
      // Row r owns the slot [rowY[r], rowY[r] + rowH[r]] and nothing else, at every
      // fractional state — that is what keeps "zero pairwise overlap" structural
      // rather than something to re-check. The rectangle keeps its share of that
      // slot (TIER_H is 20/24 of the pitch at most, so the 2px gutter scales too),
      // which is why a half-grown row is a half-height rectangle and not a full one
      // spilling into its neighbour.
      const byRow: LSpread[][] = [];
      for (const s of L.spreads) (byRow[s.row] ||= []).push(s);
      const top0 = L.top + L.headH;
      for (let r = 0; r < L.rowH.length; r++) {
        const slot = L.rowH[r];
        if (slot <= 0.05) continue;
        // a block heading its open pocket is drawn with it, below — not here
        const rowItems = (byRow[r] || []).filter(s => !s.head).sort((a, b) => a.x0 - b.x0);
        if (!rowItems.length) continue;
        const g = clamp(slot / SPd, 0, 1);
        // how far this row is from the height its content asked for: a row being
        // squeezed out by the budget, or still catching up to the slew limiter,
        // fades by exactly the fraction of its demand it is being given
        const fade = clamp(g / Math.max(L.rowG[r] || g, 1e-3), 0, 1);
        const textGate = clamp((g - LAB_G0) / (LAB_G1 - LAB_G0), 0, 1);
        const yC = top0 + L.rowY[r] + slot / 2;
        /* ── THE WHOLE ROW'S LABELS ARE DECIDED BEFORE ANY MARK IS PAINTED ──
           They used to be decided one at a time inside the draw loop, against a
           single running `prevEnd`, which is why the row's leftmost mark took
           the space whatever it was worth. planLabels settles the row by RANK
           first and geometry second, so a level-1 war can no longer lose its
           name to a level-3 neighbour that merely started earlier — and its own
           clear left gap can no longer be refused because something a hundred
           pixels away was measured into `prevEnd`. See the never-drop note above
           TIER_H for the ladder each mark falls down.
           IT MOVES NOTHING. Every input here is already-decided drawn geometry;
           the output is text, a font and an x. */
        // §6: with POCKET_GLYPH on, a block with children carries the glyph —
        // inside its right end when the bar is long enough, else just past it —
        // and the label plan keeps clear of it either way
        const chevIn = rowItems.map(s => (POCKET_GLYPH && kidsOf(s.it.id)
          ? ((Math.min(s.x1, cw) - Math.max(s.x0, G)) >= CHEV_MIN ? 1 : 2) : 0));
        const thumbRm: number[] = new Array(rowItems.length).fill(0);
        const plan = this.planLabels(ctx, rowItems.map((s, i) => {
          const vx0 = Math.max(s.x0, G);
          const ci = chevIn[i];
          const bh = (TIER_H[s.it.lvl] || 12) * pD;      // the settled height, so the size never flickers
          // a thumbnail only for a bar that is on screen (rows off the window are
          // painted too — the sheet scrolls — but ask for no picture)
          // …and for the SELECTED bar while it waits docked at the edge: the dock
          // is this row's own pixels lifted (drawDock), so the picture must be in them
          const docked = s.it.id === sel && !!this._dock.side;
          const onScr = (docked || (yC + bh / 2 > vTop && yC - bh / 2 < vBot)) && s.x1 > G && s.x0 < cw;
          const tr = thumbRm[i] = onScr ? thumbRoom(bh, s.it.id, Math.min(s.x1, cw) - vx0) : 0;
          // a bar under INSIDE_MIN_H cannot hold 12px type: its name goes beside it
          let iw = bh < INSIDE_MIN_H ? 0 : (s.x1 - vx0) - 12 - tr - (ci === 1 ? CHEV_W : 0);
          // THE EXPAND AFFORDANCE'S SLOT: on the hovered or selected block the
          // name gives up the room "⌄ 22" needs at the right inner edge
          // ("Roman E… ⌄ 22") — unless that would leave too little of it, and
          // then the affordance looks for free space beside the bar instead
          if (iw > 0 && bh >= EXP_MIN_H && !POCKET_GLYPH && (s.it.id === sel || s.it.id === this._hovId)) {
            const K = kidsOf(s.it.id);
            if (K) {
              const cut = Math.min(iw, Math.min(s.x1, cw - 6) - vx0 - 12 - tr - this.expandW(ctx, K.kids.length) - 14);
              if (cut >= 56) iw = cut;              // room for a STUB_MIN-letter name
            }
          }
          return {
            a: s.x0, b: s.x1 + (ci === 2 ? CHEV_W : 0), rx: s.x1 + 7 + (ci === 2 ? CHEV_W : 0), lx: s.x0 - 9,
            ix: vx0 + 6 + tr,
            iw,
            lvl: s.it.lvl, name: s.it.name,
            ...(bh < BAR_TALL ? { fi: this._fInS, fo: this._fOutS } : {}),
          };
        }), G, cw - 4, inF, this._fOut, this._fInS, this._fOutS);
        for (let i = 0; i < rowItems.length; i++) {
          const s = rowItems[i], it = s.it;
          const searchDim = q ? (s.isMatch ? 1 : 0.12) : 1;
          if (q && s.isMatch) hitCount++;
          // a block whose open pocket holds the selection stays lit: it is the
          // context the reader opened, not one of the things being dimmed
          const dimA = (this.pocket === it.id && isKidOf(it.id, sel) ? 1 : dimAlpha(it.id, sel, rels, DIM_FLOOR)) * searchDim;
          // THE RECTANGLE ENLARGES WITH THE RUNG. One multiplier across the whole
          // of TIER_H, so importance still reads as 20:17:14:12:10 at every rung —
          // the sizing ladder is scaled, never re-tuned.
          const h = (TIER_H[it.lvl] || 12) * pD * g;
          const [col, , edge] = varyColor(catColor(it.cat, T), it.id, isLight);
          // THE PLATEAU *IS* THE INTENDED COLOUR. It used to be pre-mixed 12% toward
          // the ground before being painted, which cost 10-14% of the fill's chroma
          // and put every rectangle ΔE 5-7 from what varyColor asked for — the
          // "softened" that reads as drained. varyColor now bakes the softening into
          // the ladder's own lightness band, so the fill goes down unmixed and the
          // per-channel error against the intended colour is ZERO. The LOD, dim and
          // search fades still multiply on top, exactly as before.
          const fillA = clamp(s.lodA * dimA * fade, 0, 1);
          // a rectangle narrower than 2px is widened to stay visible — but never
          // past its neighbour's left edge, or two ticks in one row overlap
          const nextX0 = i + 1 < rowItems.length ? rowItems[i + 1].x0 : 1e18;
          const W = Math.max(0.5, Math.min(Math.max(s.x1 - s.x0, 2), nextX0 - s.x0));
          this.drawSpread(ctx, s.x0, s.x1, yC, h, col, fillA, it.sharpness, W);
          if (it.sharpness >= 0.6) {                   // the stroke is what makes "founded on a date" read
            ctx.globalAlpha = clamp(0.9 * s.lodA * dimA * fade, 0, 1);
            // one OKLCH step AWAY from the ground, same hue: with the fill no longer
            // pre-mixed, stroking it in its own colour would be no edge at all
            ctx.strokeStyle = edge; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.roundRect(s.x0, yC - h / 2, W, h, 3); ctx.stroke();
            ctx.globalAlpha = 1;
          }
          if (it.id === sel) {                          // the selection ring, Conn's exact idea
            ctx.globalAlpha = 1; ctx.strokeStyle = T.ink; ctx.lineWidth = 1.6;
            ctx.beginPath(); ctx.roundRect(s.x0 - 1, yC - h / 2 - 1, W + 2, h + 2, 4); ctx.stroke();
          } else if (s.isMatch) {
            ctx.globalAlpha = 1; ctx.strokeStyle = T.accent2; ctx.lineWidth = 1.6;
            ctx.beginPath(); ctx.roundRect(s.x0 - 1, yC - h / 2 - 1, W + 2, h + 2, 4); ctx.stroke();
          }
          // ---- THE LABEL: paint what the row's plan decided --------------------
          const P = plan[i];
          // text fades in with the row (60%→85% grown) and with its own alpha,
          // continuously — the old hard cutoff at 0.25 popped every label
          const textA = clamp((s.lodA * dimA * fade - 0.10) / 0.15, 0, 1) * textGate;
          // ---- THE THUMBNAIL, in the slot the plan left for it -----------------
          if (thumbRm[i] && textA > 0.02) {
            const z = thumbSize((TIER_H[it.lvl] || 12) * pD);
            // on the device-pixel grid, so a 16px square is 32 crisp pixels on retina
            const tx = Math.round((Math.max(s.x0, G) + THUMB_X) * dpr) / dpr;
            const ty = Math.round((yC - z / 2) * dpr) / dpr;
            ctx.globalAlpha = textA * Math.min(1, fillA + 0.3);
            ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
            drawThumb(ctx, it.id, tx, ty, z, 3);
            ctx.globalAlpha = 1;
          }
          if (textA > 0.02 && P.mode !== 'none') {
            ctx.font = P.font;
            if (P.mode === 'in') {
              // INK BY MEASURED CONTRAST on the real composite, not by a lightness
              // threshold. The old `effL > 50 ? ink : white` test picked the WORSE of
              // the two on 23/160 light variants and 108/160 dark ones — in dark BOTH
              // candidates are pale, and no lightness threshold can say "this fill is
              // too bright for either, use the panel colour". inkFor composites the
              // fill over the ground at its own alpha and takes the higher ratio.
              ctx.globalAlpha = Math.min(1, fillA + 0.2) * textA;
              // the word spans a stretch of the envelope, so ask what the fill is doing
              // at BOTH of its ends and take the ink whose worst end is still legible
              ctx.fillStyle = barInk(col, T,
                this.spreadAlphaAt(P.x, s.x0, W, it.sharpness, fillA),
                this.spreadAlphaAt(P.x + P.w, s.x0, W, it.sharpness, fillA));
              ctx.fillText(P.text, P.x, yC + (P.font === inF ? 4.5 : 4));
            } else {
              ctx.globalAlpha = textA;
              haloText(ctx, P.text, P.x, yC + (P.font === this._fOut ? 4.5 : 4), T.panel);
              ctx.fillStyle = T.ink;
              ctx.fillText(P.text, P.x, yC + (P.font === this._fOut ? 4.5 : 4));
            }
            if (textA > 0.3) txt.push([P.x - 2, yC - 9, P.x + P.w + 2, yC + 7]);
          }
          ctx.globalAlpha = 1;
          // A MARK STILL ARRIVING IS NOT YET A TARGET. The row floor asks "is this row
          // tall enough to aim at"; the mark's own fade asks "is this thing actually
          // there yet" — without the second test a rectangle at 4% alpha, one wheel
          // notch past the rung that admitted it, answered a click on empty canvas.
          //
          // THE BOX IS THE UNION OF THE MARK AND ITS LABEL, taken from the plan
          // rather than re-derived from a mode: an outside label may now be
          // ellipsized, so its width is not the name's width and the old
          // `10 + labelW` arithmetic would aim at the wrong rectangle.
          if (g >= HIT_FLOOR && s.lodA >= HIT_FLOOR) {
            const bx0 = P.mode === 'left' ? Math.min(s.x0 - 2, P.x - 2) : s.x0 - 2;
            const bx1 = P.mode === 'right' ? Math.max(s.x1 + 2, P.x + P.w + 2) : s.x1 + 2;
            this.boxes.push({
              x: bx0, y: yC - h / 2 - 2, w: bx1 - bx0,
              h: h + 4, kind: 'spread', id: it.id, it, band: L.label, isMatch: s.isMatch, row: r,
              bx0: s.x0, bx1: s.x1,                    // the bar itself, without its name
            });
          }
          // THE GLYPH (flagged), after the block's own box so it wins the click
          // there: the ink it sits on, faint at rest
          if (chevIn[i] && textGate > 0.5 && fillA > 0.2) {
            const cx = chevIn[i] === 1 ? Math.min(s.x1, cw - 16) - 10 : s.x1 + 10;   // clear of the scroll rail
            if (cx > G + 6 && cx < cw - 6) {
              const ink = chevIn[i] === 1 ? inkFor(col, T.panel, fillA, fillA, T.ink, T.panel) : T.ink2;
              const hb = paintGlyph(ctx, ink, cx, yC, this.pocket === it.id, 0.6 * Math.min(1, fillA + 0.35) * textGate);
              if (g >= HIT_FLOOR) this.boxes.push({ ...hb, kind: 'chev', id: it.id, it, band: L.label, isMatch: true });
            }
          } else if (!POCKET_GLYPH && W >= 14 && fillA > 0.2 && textGate > 0.5 && kidsOf(it.id)) {
            // THE CUE: a hairline stacked edge under the bar — a second card
            // just showing under the first — so a block with contents reads as
            // one, and the card's "Inside" row says what they are
            const ya = Math.round(yC + h / 2) + 2.5;     // one clear pixel, then the edge
            const xa = Math.max(s.x0 + 5, G), xb = Math.min(s.x0 + W - 5, cw);
            if (xb - xa > 6) {
              ctx.globalAlpha = 0.5 * fillA * textGate; ctx.strokeStyle = col; ctx.lineWidth = 1;
              ctx.beginPath(); ctx.moveTo(xa, ya); ctx.lineTo(xb, ya); ctx.stroke();
              ctx.globalAlpha = 1;
            }
          }
          // THE EXPAND AFFORDANCE — only on the bar under the pointer or the
          // selected one, so the board stays calm
          if (!POCKET_GLYPH && (it.id === sel || it.id === this._hovId) && fillA > 0.2 && textGate > 0.5) {
            const K = kidsOf(it.id);
            if (K) { const n = K.kids.length, x0 = s.x0, x1 = s.x1, band = L.label; expQ.push(() => this.paintExpand(ctx, T, it, n, false, x0, x1, yC, h, col, fillA, P, G, cw, band, r)); }
          }
        }
      }

      // ---- §6 THE OPEN OBJECT: the block on its header row, heading its pocket ----
      // It stands on its row's BOTTOM at full height, so it glides with the row
      // as it opens (down into its own row) and folds (back up into its old
      // one); the title keeps to the left, sticky at the plot's edge.
      for (const v of L.heads) {
        const it = v.it;
        const p = L.pockets.find(q => q.id === it.id) || null;
        const rowBot = top0 + L.rowY[v.row] + (L.rowH[v.row] || 0);
        const hBar = (TIER_H[it.lvl] || 12) * pD;
        const yC = rowBot - SPd / 2, yT = yC - hBar / 2, yBar = yC + hBar / 2;
        const body = p ? (rowBot - yBar) + p.h : 0;
        const k = p ? clamp(p.h / Math.max(1, p.geom.h), 0, 1) : 0;
        const searchDim = q ? (v.isMatch ? 1 : 0.12) : 1;
        const dimA = (isKidOf(it.id, sel) ? 1 : dimAlpha(it.id, sel, rels, DIM_FLOOR)) * searchDim;
        const a = clamp(v.lodA * dimA, 0, 1);
        const [col] = varyColor(catColor(it.cat, T), it.id, isLight);
        const x0 = p ? v.x0 + (Math.min(v.x0, p.geom.x0) - v.x0) * k : v.x0;
        const x1 = p ? v.x1 + (Math.max(v.x1, Math.min(cw + 8, p.geom.x1)) - v.x1) * k : v.x1;
        // selected and open: a 1px ACCENT ring round the whole object (the
        // closed bar's 1.6px ink ring would make it the heaviest thing on screen)
        const ring = it.id === sel ? T.accent : v.isMatch && q ? T.accent2 : null;
        paintPocketShell(ctx, T, col, x0, Math.max(x0 + 2, x1), yT, hBar, body, k, a, ring);
        // THE HEADER: the title keeps to the left, sticky at the plot's edge.
        // Closed it is the bar's own label; open, a 6px colour dot, the title at
        // 13/600 in ink and the dates at 12 in ink-3, on no fill at all — the
        // two cross-fade as the object opens.
        const gl = POCKET_GLYPH ? 18 : 0;
        const xl = Math.max(x0, G) + 8, xr = Math.min(x1, cw - 4) - 8 - gl;
        const kt = clamp((k - 0.3) / 0.4, 0, 1);
        if (kt < 1) {                                   // the closed bar's label
          ctx.font = inF;
          const room = xr - xl;
          const txt = room >= 36 ? ellipsize(ctx, it.name, room, inF) : '';
          if (txt) {
            ctx.globalAlpha = Math.min(1, a + 0.2) * (1 - kt);
            ctx.fillStyle = inkFor(col, T.panel, a, a, T.ink, T.panel); ctx.fillText(txt, xl, yC + 3.5);
          }
        }
        if (kt > 0) {                                   // the open object's header
          const fT = fontUI(13, 600), fD = fontUI(12);
          const tx = xl + 11, room = xr - tx;
          ctx.globalAlpha = kt * Math.max(a, 0.6);
          if (room >= 30) {
            ctx.fillStyle = col;
            ctx.beginPath(); ctx.arc(xl + 3, yC, 3, 0, Math.PI * 2); ctx.fill();
            const name = ellipsize(ctx, it.name, room, fT);
            ctx.font = fT; ctx.fillStyle = T.ink; ctx.fillText(name, tx, yC + 4.5);
            const nw = ctx.measureText(name).width;
            const dates = pocketYears(it.start, it.end);
            ctx.font = fD;
            const dw = ctx.measureText(dates).width;
            if (name === it.name && nw + 8 + dw <= room) {
              ctx.font = fD; ctx.fillStyle = T.ink3; ctx.fillText(dates, tx + nw + 8, yC + 4.5);
            }
          } else {
            // too narrow for a header: the name runs on just past the object
            const t2 = ellipsize(ctx, it.name, Math.max(0, cw - 8 - (x1 + 7)), this._fOut);
            ctx.font = this._fOut; ctx.fillStyle = T.ink; if (t2) ctx.fillText(t2, x1 + 7, yC + 4.5);
          }
        }
        ctx.globalAlpha = 1;
        this.boxes.push({
          x: x0 - 2, y: yT - 2, w: x1 - x0 + 4, h: hBar + 4,
          kind: 'spread', id: it.id, it, band: L.label, isMatch: v.isMatch, row: v.row,
        });
        // the open object folds from the same place it opened: "⌃ 23" at the
        // header's right inner edge, while selected or under the pointer
        if (!POCKET_GLYPH && (it.id === sel || it.id === this._hovId) && kt > 0.5 && a > 0.2) {
          const K = kidsOf(it.id);
          if (K) {
            ctx.font = fontUI(13, 600);
            const head: LabPlan = { mode: 'in', text: '', font: '', x: xl + 11, w: Math.min(ctx.measureText(it.name).width, xr - xl - 11) };
            const n = K.kids.length, x1h = Math.max(x0 + 2, x1), band = L.label, row = v.row;
            expQ.push(() => this.paintExpand(ctx, T, it, n, true, x0, x1h, yC, hBar, col, a, head, G, cw, band, row));
          }
        }
        if (POCKET_GLYPH) {
          const cx = Math.min(x1, cw - 16) - 10;
          if (cx > G + 6) {
            const hb = paintGlyph(ctx, kt > 0.5 ? T.ink2 : inkFor(col, T.panel, a, a, T.ink, T.panel), cx, yC, this.pocket === it.id, 0.7 * a);
            this.boxes.push({ ...hb, kind: 'chev', id: it.id, it, band: L.label, isMatch: true });
          }
        }
        if (p) paintPocket(ctx, T, p.geom, p.cat, yBar, body, G, cw, sel, this.boxes);
      }
      // a pocket whose block could not take a header row of its own (another
      // block's is folding on that very row) hangs under its row as a body only
      for (const p of L.pockets) {
        if (L.heads.some(v => v.it.id === p.id)) continue;
        const slot = L.rowH[p.row] || 0;
        const rowTop = top0 + p.y - slot;                 // p.y is the row's bottom
        const host = L.spreads.find(s => s.it.id === p.id);
        const hBar = host ? (TIER_H[host.it.lvl] || 12) * pD * clamp(slot / SPd, 0, 1) : 0;
        const yBar = rowTop + slot / 2 + hBar / 2;
        const body = (rowTop + slot - yBar) + p.h;
        paintPocketShell(ctx, T, catColor(p.cat, T), p.geom.x0, Math.min(cw + 8, p.geom.x1), yBar, 0, body,
          clamp(p.h / Math.max(1, p.geom.h), 0, 1), 1, null);
        paintPocket(ctx, T, p.geom, p.cat, yBar, body, G, cw, sel, this.boxes);
      }

      // ---- EVENT STRATUM: strictly below the spread block (decision 4) ----
      // §5: every tick stands on the strip's BASELINE — its bottom edge — and the
      // names sit in tiers above it, tier 0 nearest. A tier is one of the follower's
      // rows, so it opens and closes as smoothly as the spreads above it; tiers are
      // just counted UP from the baseline instead of down from the top. Three
      // passes: ticks and their links, then names (so no line is painted over a
      // word), then the ticks' hit boxes (see C5 below).
      ctx.font = uiF;
      const evTop = L.top + L.evTop;
      let evSum = 0;
      for (let r = 0; r < L.evH.length; r++) evSum += L.evH[r];
      const evBase = evTop + evSum;
      const g0 = clamp((L.evH[0] || 0) / EPd, 0, 1);
      const tkW = evTickW(pD);
      for (let pass = 0; pass < 3; pass++) for (const E of L.events) {
        const slot = L.evH[E.row] || 0;
        if (slot <= 0.05) continue;
        const g = clamp(slot / EPd, 0, 1);
        const tk = evTickH(pD, Math.max(g0, g));
        if (pass === 2) {
          // C5 — A TICK OUTRANKS ANY NAME AT ITS OWN X. hitAt takes the LAST box
          // that contains the pointer, and these are pushed after every name, so
          // a nameless tick under a stepped-up name still answers for itself.
          if (g0 >= HIT_FLOOR && E.lodA >= HIT_FLOOR) {
            this.boxes.push({
              x: E.x0 - 4, y: evBase - tk - 3, w: 8, h: tk + 5, kind: 'ev', id: E.id, ev: E.ev,
              band: L.label, isMatch: E.isMatch,
            });
          }
          continue;
        }
        const fade = clamp(g / Math.max(L.evG[E.row] || g, 1e-3), 0, 1);
        const searchDim = q ? (E.isMatch ? 1 : 0.12) : 1;
        const a = clamp(E.lodA * dimAlpha(E.id, sel, rels, DIM_FLOOR) * searchDim * fade, 0, 1);
        const yLab = evNameY(evBase, L.evY[E.row] || 0, tk);          // the name's baseline
        const textA = clamp((a - 0.10) / 0.15, 0, 1) * clamp((g - LAB_G0) / (LAB_G1 - LAB_G0), 0, 1);
        // THE NAME RIDES ITS TICK. The plan is in latched space; the tick is drawn
        // at the live x; the offset between them is the whole of the difference.
        const lx = E.dx + (E.x0 - E.xp);
        const named = textA > 0.02 && E.mode !== 'none'
          // …AND IT IS NEVER PAINTED HALF. The plan put it inside the plot when
          // it was made, but a wheel moves the live x while the latch stands
          // still, so the frame is re-tested here — a name sliced by the gutter
          // (or slid under the scroll rail) is worse than a name that waits for
          // the next rung. (map.ts: "a half-label is a collision with the frame".)
          && lx >= G && lx + E.labelW <= cw - 13;
        if (pass === 0) {
          if (q && E.isMatch) hitCount++;
          const col = catColor(E.ev[6], T);
          paintEvTick(ctx, E.x0, evBase, tk, col, a, tkW);
          if (named) paintEvLink(ctx, E.slot, E.x0, evBase, yLab, tk, col, textA);
          if (E.id === sel || E.isMatch) {
            ctx.globalAlpha = 1; ctx.strokeStyle = E.id === sel ? T.ink : T.accent2; ctx.lineWidth = 1.6;
            // round the tick's FOOT, so it never reaches its own name (audit D6)
            ctx.beginPath(); ctx.roundRect(E.x0 - 4.5, evBase - Math.max(4, tk * 0.6), 9, Math.max(4, tk * 0.6) + 4, 4.5); ctx.stroke();
          }
          continue;
        }
        if (named) {
          paintEvLabel(ctx, E.text, E.font, lx, yLab, T.ink, textA, T.panel);
          if (textA > 0.3) txt.push([lx - 2, yLab - 11, lx + E.labelW + 2, yLab + 4]);
        }
        ctx.globalAlpha = 1;
        if (named && g >= HIT_FLOOR && E.lodA >= HIT_FLOOR) {
          // the NAME's own box — never the union with its tick, which used to
          // shadow every nameless tick under a tier-0 name (C5)
          const ny = yLab - slot + 5;
          const nb = yLab + 4;
          this.boxes.push({
            x: lx - 2, y: ny, w: E.labelW + 4, h: nb - ny, kind: 'ev', id: E.id, ev: E.ev,
            band: L.label, isMatch: E.isMatch,
          });
        }
      }

      // ---- the row-cap affordance: it OPENS the lane, it does not zoom ----
      if ((L.more > 0 || L.exp) && hs > 0.5) {
        ctx.font = fontUI(11, 500); ctx.fillStyle = T.ink3; ctx.textAlign = 'right';
        const txt = L.exp ? '− less' : `+${L.more} more`;
        const tw = ctx.measureText(txt).width;
        // IT SITS ON THE TICK BASELINE, so it steps left into the first gap between
        // ticks: over a tick it struck the mark through and, its box being pushed
        // last, it stole the tick's click (Berlin Wall, 1989, at the right edge).
        let xr = cw - 12;
        const py = L.top + L.h - 22;
        // …and clear of every name and bar at its height (audit D29)
        const obst = this.boxes.filter((b: any) => (b.kind === 'ev' || b.kind === 'spread') && b.w > 8.5 && b.y < py + 20 && b.y + b.h > py);
        for (let moved = true, n = 0; moved && n < 64 && xr - tw > G + 8; n++) {
          moved = false;
          for (const E of L.events) {
            if (E.x0 > xr - tw - 7 && E.x0 < xr + 11) { xr = E.x0 - 11; moved = true; }
          }
          for (const b of obst) {
            if (b.x < xr + 10 && b.x + b.w > xr - tw - 10) { xr = b.x - 12; moved = true; }
          }
        }
        // A REAL CONTROL, NOT GREY SMALL PRINT (audit D29): a 20px pill, radius 6
        ctx.fillStyle = T.panel2; ctx.globalAlpha = 0.95;
        ctx.beginPath(); ctx.roundRect(xr - tw - 8, py, tw + 16, 20, 6); ctx.fill(); ctx.globalAlpha = 1;
        ctx.fillStyle = T.ink2; ctx.fillText(txt, xr, py + 14);
        this.boxes.push({
          x: xr - tw - 8, y: py, w: tw + 16, h: 20,
          kind: 'more', lane: L.key, band: L.label, exp: L.exp, more: L.more,
        });
        ctx.textAlign = 'left';
      }
      ctx.restore();                                   // …end of the plot clip
    }
    // THE RELATED THREADS, under the marks: before the affordances and the dock
    if (sel && rels && rels.size) this.drawThreads(ctx, T, sel, rels, G, cw, vTop, vBot, dpr, isLight);
    if (expQ.length) {
      ctx.save();
      ctx.beginPath(); ctx.rect(G, AXIS_TOP, cw - G, H - AXIS_TOP - 26); ctx.clip();
      for (const f of expQ) f();
      ctx.restore();
    }

    const baseL = this.tierOf(1, false);
    // both readouts are optional chrome now — the panel search box that carried
    // #searchCnt has been removed, and render() must not care. The rung is named
    // as well as measured: "step 7/13 · centuries" is the thing that changed when
    // the layout last moved, and the reader should be able to see which rung a
    // given picture belongs to.
    const rd = $('#zoomReadout');
    /* ONE HINT FOR ONE GESTURE, AND IT IS THE RAIL'S CUE.
       This line used to append "⇧ + scroll to move down" (or, on a coarse
       pointer, "drag up to move down the sheet") whenever there was sheet below
       the fold. The rail's cue says the same sentence, pointer-aware in exactly
       the same way, two hundred pixels away and pointing at the affordance it
       names — so a reader with a tall plot was told how to scroll twice, in two
       different wordings, in one view. Two sentences for one gesture is not
       twice as helpful; it reads as two gestures.

       The cue is the one that survives, because it is the one that is ATTACHED:
       it sits at the fold, beside the rail it describes, and it goes the moment
       the reader has scrolled once. This strip is a measurement of the rung and
       stays one. */
    // guarded (shared.ts setText): a same-text write is still a DOM mutation
    if (rd) setText(rd, `importance ≤ ${baseL} of 5 · span ${fmtSpan(this.span())}`
      + ` · step ${this.step + 1}/${STEPS.length} · ${STEPS[this.step].name}`);
    setText($('#searchCnt'), q ? `${hitCount} hits` : '');
    /* ── THE SET YEAR HAS NO LINE ON THIS CANVAS ─────────────────────────────
       There used to be a minium stub rising off the axis at x(TimeStore.year).
       It was honest when the set year was something you set — a click on the
       axis, a drag of the rail. It is not any more: the global moment IS the
       centre of this viewport now (Lab's centre-year observer publishes it on a
       throttle), so the stub was an accent vertical inside the plot chasing the
       middle of the plot a tenth of a second behind the hand. Panning it looked
       like a line on a rubber band. His verdict was the short one: delete it.

       So the set year's home is the rail underneath the canvas — its readout,
       its flag and its own 22px stub at the very bottom edge of the stage, all
       of which are instant because they are positioned from the number itself.
       NOTHING EASED AND VERTICAL LIVES IN THE PLOT. The only vertical left in
       here is the cursor's, and a cursor does not lag: it goes where the hand
       goes, this frame.

       ── AND THE CURSOR PAINTS LAST ────────────────────────────────────────
       Last in the frame, after every band, every rectangle, every label and
       every piece of lane furniture, and outside the plot clip. Where you are
       pointing is not a layer of the chart — it is the one thing that must be
       legible over the densest lane in it, which is exactly where a reader
       needs to read a year off. The line is drawn twice: a hairline of the
       page's own ground first, so the accent never has to fight a rectangle's
       fill for contrast, then the accent itself. */
    if (this.hoverX !== null && this.hoverX > G && this.hoverX < cw) {
      const hx = Math.round(this.hoverX) + .5;
      // THE PILL RIDES THE WINDOW. The crosshair is the sheet's — full height,
      // scrolling with the marks it is measuring — but the pill under it is the
      // cursor's own readout, and a readout that has scrolled 400px off the
      // bottom of the window is not one. It sits on the last visible 26px of the
      // sheet, which is exactly where it always sat when the sheet fitted.
      // IT PASSES UNDER EVERY NAME (audit D6): the line is drawn in the gaps
      // between the names it would strike through
      const gaps: number[][] = [];
      let y0 = AXIS_TOP;
      const cuts = txt.filter(r => hx >= r[0] && hx <= r[2]).sort((a, b) => a[1] - b[1]);
      for (const r of cuts) { if (r[1] > y0) gaps.push([y0, r[1]]); y0 = Math.max(y0, r[3]); }
      if (H - 30 > y0) gaps.push([y0, H - 30]);
      const seg = () => { ctx.beginPath(); for (const g of gaps) { ctx.moveTo(hx, g[0]); ctx.lineTo(hx, g[1]); } ctx.stroke(); };
      ctx.globalAlpha = .55; ctx.strokeStyle = T.panel; ctx.lineWidth = 3; seg();
      ctx.globalAlpha = .9; ctx.strokeStyle = T.accent; ctx.lineWidth = 1; seg();
      ctx.globalAlpha = 1;
      // ONE YEAR FLAG, THE RAIL'S (audit D28): the board shows only the line
    }
    // THE GEOMETRY LOCK. The canvas layout is the ONLY source of lane geometry,
    // and the panel is positioned from the very same numbers, in the same frame,
    // after the slew limiter has had its say — so a row and its lane agree at
    // every fractional state of every transition, not just at the ends.
    for (const f of LAYOUTS) f(lay);
    // …and NOW the Y anchor, because "now" is the only moment it can be right:
    // the canvas has been resized to lay.H and the panel has been placed from the
    // same numbers, so the sheet the scroller is about to be measured against is
    // the finished one. Before the panel is placed, scrollHeight is a stale answer
    // and every correction taken from it would be one frame behind.
    this.applyYAnchor(lay);
    this.revealPocket(lay);
    // the card's row reads the pocket however it was opened or folded
    if (this._pkSynced !== this.pocket) { this._pkSynced = this.pocket; syncInside(); }
    // …and the SELECTION'S DOCK, after the anchor and for the same reason: it is
    // held to the WINDOW, and the window is only known once the anchor has written.
    this.grabDock(G, cw);                             // the selected bar, before anything covers it
    const flashing = this.drawFlash(ctx, T, G, cw);   // under the masthead and the dock
    this.drawMast(ctx, T, cw, G, Wp);
    this.drawDock(ctx, T, cw, H, G, Wp);
    // …and the rail, which measures the finished sheet against the window
    this.updateRail();
    // THE FOLLOWER'S ONLY CLOCK. layout() reports `anim` while any drawn height is
    // still short of its target; one rAF per frame walks it the rest of the way and
    // then stops. this.render(), never this.paint(): the vertical projection has its
    // own layout and must not be dragged through 60 repaints for a band it does not
    // draw. A canvas with no width paints nothing, so a hidden tab parks the loop.
    // a landing waiting to open its pocket (landWithPocket) keeps the frames coming
    let want = false;
    const pw = this._pkWant;
    if (pw) {
      if (performance.now() - pw.at > 4000) this._pkWant = null;
      else if (this.markBox(pw.id)) {
        this._pkWant = null;
        if (this.pocket !== pw.id) requestAnimationFrame(() => { if (this.pocket !== pw.id) this.togglePocket(pw.id); });
      } else want = true;
    }
    // the follower's tick and a gesture's request share one slot (schedule)
    if (lay.anim || want || flashing) this.schedule(false);
    else if (this._raf && !this._wantProj) {
      // this render IS the frame that was asked for: drop the duplicate, keep its card move
      cancelAnimationFrame(this._raf); this._raf = 0;
      if (this._reanchor) { this._reanchor = false; SelCard.reanchor(); }
    }
  },

  // eased in V-SPACE: year-space easing would spend 99.9% of the Big Bang preset's run
  // outside human history.
  // A FLIGHT IS NOT A WHEEL. Every frame of one changes the v-span, which is the
  // test layout() uses to know that a zoom is in progress and the layout window
  // must not move — right for a wheel, wrong for a teleport, which is going
  // somewhere else entirely and has to take the layout with it. So the flight
  // says so, one frame at a time.
  animTo(a: number, b: number, done?: () => void) {
    if (reduceMotion()) { this.d0 = a; this.d1 = b; this._relatch = true; this.paint(); done?.(); return; }
    const va0 = tv(this.d0), vb0 = tv(this.d1), va1 = tv(a), vb1 = tv(b), t0 = performance.now();
    this._flying++;                    // a flight never STARTS a dock (see drawDock)
    const step = (t: number) => {
      const p = clamp((t - t0) / 650, 0, 1), e = p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      this.d0 = ty(va0 + (va1 - va0) * e); this.d1 = ty(vb0 + (vb1 - vb0) * e);
      if (p >= 1) this._flying = Math.max(0, this._flying - 1);
      this._relatch = true; this.paint();
      if (p < 1) requestAnimationFrame(step); else done?.();
    };
    requestAnimationFrame(step);
  },
  /** If the global moment is outside the window, centre the window on it. */
  ensureYearVisible() {
    // …unless a deliberate framing is in flight. "In perspective" on Cubism
    // asks for 1874-1954 while the global moment is still 1783, and this would
    // otherwise yank the window straight back to 1783 the instant the tab
    // switch repaints — the framing losing an argument with a courtesy.
    if (this._holdYear) { this._holdYear = false; return; }   // one-shot: consumed here
    const y = TimeStore.year;
    if (y >= this.d0 && y <= this.d1) return;
    const s = this.span();
    const [ca, cb] = clampDomain(y - s / 2, y + s / 2);
    this.animTo(ca, cb);
  },
  _holdYear: false,
  /**
   * THE CORE LOOP'S ONE MOVE: frame the window on something, WITHOUT touching
   * the moment. animTo writes d0/d1 and nothing else, which is the whole
   * contract — "In perspective" changes what you can see, never where you are.
   */
  frameTo(a: number, b: number) {
    this._holdYear = true;
    // A FRAMING IS A LANDING: the reader must see the mark in its row again
    // before it may wait at the edge (drawDock's arming rule).
    this.disarmDock();
    // Cleared on a macrotask, never synchronously: with prefers-reduced-motion
    // animTo calls done() in the same tick as the click, which is BEFORE React
    // has flushed the tab switch — so a synchronous clear would hand the flag
    // back just in time for renderTab() to undo the framing.
    const [ca, cb] = clampDomain(a, b);
    this.animTo(ca, cb, () => {
      SelCard.reanchor();
      setTimeout(() => { this._holdYear = false; }, 0);
    });
  },

  /**
   * WHICH ELEMENT IS THE SEARCH FIELD.
   *
   * One selector list, read at the moment it is needed rather than captured at
   * boot, because the field is React's markup and this file is not: caching a
   * node here is how a listener ends up bound to an element that has since been
   * replaced. '#cmdk' is the single top-bar field ("Keep only one search - one
   * at the top."); '#searchBox' is the timeline panel's old box, kept in the
   * list so this file stays correct for whichever input owns the search rather
   * than for one particular id — losing THAT bet is what silently took the
   * canvas dim away when the panel box was deleted and nothing rebound.
   */
  searchInput(): HTMLInputElement | null {
    return $<HTMLInputElement>('#cmdk') || $<HTMLInputElement>('#searchBox');
  },
  /** The query changed. The only writer of this.q — every input path lands here. */
  setQuery(v: string) {
    const q = v.trim();
    if (q === this.q) return;
    this.q = q;
    this.paint();                       // paint() also drives the vertical projection
  },
  /**
   * Empty the search. Pressing "In perspective" means "now show me its world",
   * and a live query dims everything that is not a hit to 12% — which is the
   * exact opposite. You searched to FIND the thing; you found it; the box
   * visibly empties and the world comes back.
   */
  clearSearch() {
    if (!this.q) return;
    this.q = '';
    const box = this.searchInput(); if (box) box.value = '';
    const cnt = $('#searchCnt'); if (cnt) cnt.textContent = '';
    this.paint();
  },
  /** A hit box in canvas CSS pixels, as a viewport rect the card can dodge. */
  rectOf(b: { x: number; y: number; w: number; h: number }): DOMRect {
    const r = this.cv.getBoundingClientRect();
    return new DOMRect(r.left + b.x, r.top + b.y, b.w, b.h);
  },
  /* ══ A PICK LANDS WHERE THE EYE CAN FIND IT ═════════════════════════════
     The founder: "When I go Bach → Expand → Lutheranism I expect Lutheranism
     to appear sticky somewhere or be scrolled to where Lutheranism is. Now I
     get only a window (the card) and no idea where it is."

     Three small pieces, and Lab's landing (goHere / centreMark) is the one
     that moves anything:
       · inPocket / pickBox — a child of the OPEN pocket is found IN the
         pocket, where the reader was looking, not in its own lane a screen
         away (markBox prefers the lane, and the dock still does);
       · panFor — the window that brings a span into view at the CURRENT
         scale, or null when enough of it is already in the window, so a pick
         never moves a board that is already showing it;
       · flashMark — two quick rings round the mark once it is on screen. */
  inPocket(id: string): boolean { return !!this.pocket && isKidOf(this.pocket, id); },
  pickBox(id: string): any {
    if (this.inPocket(id)) {
      const k = this.boxes.find((b: any) => b.id === id && b.kind === 'kid');
      if (k) return k;
    }
    return this.markBox(id) || this.boxes.find((b: any) => b.id === id && b.kind !== 'dock') || null;
  },
  panFor(a: number, b: number): [number, number] | null {
    const v0 = tv(this.d0), v1 = tv(this.d1), span = v1 - v0;
    const va = tv(a), vb = tv(Math.max(a, b)), m = span * 0.06;
    if (Math.min(vb, v1 - m) >= Math.max(va, v0 + m)) return null;   // some of it is comfortably in
    // the middle when it fits; else its nearer end a fifth in from that edge
    const c = vb - va <= span * 0.8 ? (va + vb) / 2 : vb < v0 + m ? vb - span * 0.3 : va + span * 0.3;
    const [n0, n1] = clampV(c - span / 2, c + span / 2);
    return [ty(n0), ty(n1)];
  },
  _flash: null as null | { id: string; at: number; seen: number },
  flashMark(id: string) { this._flash = { id, at: performance.now(), seen: 0 }; this.render(); },
  /** The ring. Its clock starts the first frame the mark is inside the window
   *  (a landing may still be gliding there); it gives up after 4s unseen. */
  drawFlash(ctx: CanvasRenderingContext2D, T: any, G: number, cw: number): boolean {
    const f = this._flash; if (!f) return false;
    const now = performance.now();
    if (SelStore.id !== f.id || (!f.seen && now - f.at > 4000)) { this._flash = null; return false; }
    const b = this.pickBox(f.id);
    const st = this.scrollState();
    const vt = st.view ? st.top : 0, vb = st.view ? st.top + st.view : (this.cv?.clientHeight ?? 0);
    // a pocket child is drawn clipped to its block's years, so the ring is too
    const blk = b && b.kind === 'kid' && this.pocket ? this.markBox(this.pocket) : null;
    const x0 = b ? Math.max(b.x, G - 2, blk ? blk.x : -Infinity) : 0;
    const x1 = b ? Math.min(b.x + b.w, cw - 2, blk ? blk.x + blk.w : Infinity) : 0;
    const on = b && x1 > x0 && b.y + b.h > vt + AXIS_TOP && b.y < vb;
    if (!f.seen) { if (!on) return true; f.seen = now; }
    const t = (now - f.seen) / FLASH_MS;
    if (t >= 1) { this._flash = null; return false; }
    if (!on) return true;
    const e = (t * 2) % 1, pad = 2 + 7 * e;          // two pulses
    ctx.save();
    ctx.strokeStyle = T.ink; ctx.lineWidth = 2;
    ctx.globalAlpha = (1 - e) * (t < 0.5 ? 0.9 : 0.6);
    ctx.beginPath(); ctx.roundRect(x0 - pad, b.y - pad, x1 - x0 + pad * 2, b.h + pad * 2, 4 + pad); ctx.stroke();
    ctx.restore();
    return true;
  },
  /** Where a selected id is on screen right now, or null if it is not drawn. */
  anchorOf(id: string): DOMRect | null {
    if (!this.cv || !this.cv.clientWidth) return null;
    // the dock's box carries the selection's id too — it is a copy, not the mark,
    // and "is it drawn?" (Lab's landing test) must not be answered by the copy
    // …and it is the MARK, not a stepped-up name (see markBox); anything else
    // carrying the id (a chevron) answers only when no mark does — EXCEPT a
    // child of the open pocket, which is answered by the pocket (pickBox)
    const b = this.pickBox(id);
    if (!b) return null;
    // WHILE IT WAITS AT THE EDGE, the docked copy is where the reader sees it, so
    // that is what the card sits beside (and never covers). The copy only exists
    // when the mark itself is drawn, so "is it drawn?" is still answered by the
    // mark — and a landing never has a dock (drawDock's arming rule).
    const d = this._dock.side ? this.boxes.find(bx => bx.id === id && bx.kind === 'dock') : null;
    return this.rectOf(d || b);
  },
  /** An OPEN id's whole block on screen: its head bar down to the pocket's
   *  settled bottom (hT, not the height it has reached mid-opening). Null when
   *  the id is not the open pocket. A landing that opens a life centres this,
   *  not the head bar: centring the bar alone left the life's lower half under
   *  a phone's bottom sheet (11. 12. 2026). */
  blockOf(id: string): DOMRect | null {
    if (this.pocket !== id || !this._lay || !this.cv || !this.cv.clientWidth) return null;
    const a = this.anchorOf(id); if (!a) return null;
    for (const L of this._lay.lanes) {
      const P = L.pockets.find(q => q.id === id); if (!P || P.hT <= 0) continue;
      const cTop = this.cv.getBoundingClientRect().top;
      const top = Math.min(a.top, cTop + L.top + L.headH + P.yHead);
      const bottom = Math.max(a.bottom, cTop + L.top + L.headH + P.y + P.hT);
      return new DOMRect(a.left, top, a.width, bottom - top);
    }
    return null;
  },

  _storesBound: false,
  /* ── THE TOOLTIP'S LIFE ──────────────────────────────────────────────────
     A TOOLTIP IS A HOVER ARTEFACT. It exists because the pointer is resting on
     something and for no other reason, so ANY COMMITTED GESTURE ENDS IT: the
     hand has stopped pointing and started doing.

     It used to end on exactly one thing — the pointer leaving a mark, i.e.
     another hover. Every other gesture left it standing, and #tip is a fixed,
     high-stacking element positioned from the cursor, so what the reader got
     was a caption that had come loose: measured, the World War II tip survived
     seven consecutive drag-pans, still naming a rectangle that was by then two
     bands and a thousand years away, and a click on a dot opened the selection
     card UNDERNEATH it — the summary sitting on top of the fuller answer it was
     a summary of.

     So it is hidden at the START of each gesture rather than at the end of the
     hover, in the four places a gesture can begin, and each one is the earliest
     moment that gesture is knowable:
       · the WHEEL — both what it does, the time zoom and ⇧-scroll;
       · a PRESS ON THE PLOT — startDrag(), which is also where a pinch that
         loses a finger rebases, so pan, tap and pinch are all one door;
       · a PRESS ON THE RAIL — the drag and the press-and-hold transport;
       · the CARD OPENING — pointerup, before SelCard.select.
     bindPinch's own onStart hides it too, for the two-finger case that never
     reaches startDrag. Nothing needs to put it back: the next pointermove over
     a mark writes it afresh. */
  init() {
    const cv = this.cv = $<HTMLCanvasElement>('#zoomCanvas')!;
    armSafariGestureGuard();          // idempotent; whichever view boots first arms it
    // WHICH LAYERS ARE ON IS NOT DECIDED HERE ANY MORE. It used to be the
    // registry's `default` flag, re-read on every boot. It is the reader's own
    // arrangement now, restored from localStorage by LayerPanel.init(), and the
    // spine (region essentials + deep time) is what a fresh profile gets.
    // THE PRESET BUTTONS AND THE PANEL SEARCH BOX ARE GONE — "Remove the random
    // controls!" and "Keep only one search - one at the top." Mozart's world, 1776 in
    // context, Deep time and Reset were four canned framings occupying the top of the
    // panel; the wheel reaches every one of them and the rail transport reaches the
    // rest. animTo/frameTo stay — they are the core loop's move, and the card's "In
    // perspective" and Lab's search dropdown both call them.
    //
    // The QUERY state stays too: this.q, clearSearch() and the #searchCnt readout are
    // all still here for whichever input owns the search. Only the duplicate box in
    // this panel went. Everything below is bound defensively so this file cannot care
    // whether a given piece of chrome is still in the markup.
    //
    // THE DIM IS BOUND TO WHATEVER FIELD EXISTS, not to one id. This listener used
    // to name '#searchBox' — the panel's own box — and when that box was deleted in
    // favour of the single top-bar field the binding simply found nothing, so this.q
    // was never written again and the canvas stopped dimming. Nothing threw and
    // nothing logged; the behaviour just left. searchInput() resolves the field by a
    // list, and this listener rides ALONGSIDE Lab's own dropdown listener on the same
    // element (two listeners, one input, no coordination needed).
    const box = this.searchInput();
    if (box) box.addEventListener('input', (e: any) => this.setQuery(e.target.value));
    buildGrammarLegend();
    // the webfonts change every name's width: drop the measured widths AND every
    // lane's event packing (keyed on the face's name, which did not change), repack
    repaintOnFonts(() => { this._evPk.clear(); clearPocketPlans(); clearTextCache(); this.render(); });
    // §6: the curated children arrive after the corpus; the cues (and the
    // card's "Inside" row) appear with them
    loadChildren(() => { this.paint(); if (SelCard.open) { SelCard.paint(); SelCard.placeSoon(); } });
    // §6 round 2: the card's "Inside" row drives the pocket (inside.ts)
    // a picture that arrives repaints the board (at most once a frame); boot is
    // once per page, but a second init must not double the subscription
    this._thumbsOff?.();
    this._thumbsOff = onThumbsReady(() => this.paint());
    // a Related row in the card under the pointer (or focus) firms up its thread
    const relHov = (e: Event) => {
      const t = e.target as Element | null;
      const row = t && t.closest ? t.closest('.tl-selcard__rel[data-goid]') as HTMLElement | null : null;
      const id = e.type === 'pointerout' || e.type === 'focusout' ? null : row ? row.dataset.goid || null : null;
      if (id !== this._relHov) { this._relHov = id; if (SelStore.id) this.paint(); }
    };
    for (const ev of ['pointerover', 'pointerout', 'focusin', 'focusout']) document.addEventListener(ev, relHov);
    try {
      const rf = JSON.parse(localStorage.getItem(RFOLD_KEY) || '[]');
      if (Array.isArray(rf)) for (const g of rf) if (typeof g === 'string') this._rFold.add(g);
    } catch { /* a hand-edited value: nothing folded */ }
    registerInside({
      groups: id => kidsOf(id)?.groups ?? null,
      names: id => kidsOf(id)?.kids.map(k => k.name) ?? null,
      isOpen: id => this.pocket === id,
      toggle: id => this.togglePocket(id),
    });
    if (!this._storesBound) {
      this._storesBound = true;
      // ASKED, NOT PAINTED (schedule): during a pan Lab's rAF loop publishes the
      // centre year every 90 ms, and a synchronous paint here was a SECOND full
      // render inside a frame that was already painting the drag
      TimeStore.subscribe(() => this.schedule());
      // the shared region filter: an off region's lanes close, an on one's open
      subscribeRegions(() => { this.fold(); this.paint(); });
      // its folded button sits in the stage's row under the menu (Lab.tsx #zoomUnder)
      const ur = document.getElementById('zoomUnder');
      if (ur && !ur.querySelector('.tl-filter')) {
        mountRegionBar(ur, { regions: ['EU', 'ME', 'AS', 'AM'], label: 'Regions shown on the Timeline', title: 'Regions' });
      }
      SelStore.subscribe(() => {
        // A CLOSED CARD TAKES THE CURSOR WITH IT (audit D2): the line came back
        // from a pointer that had not moved; the next move draws it again
        if (!SelStore.id) { this.hoverX = null; this._hovId = null; hideTip(); }
        this.paint();
        renderRelatedPanel($('#tlRelPanel'), SelStore.id);
      });
      renderRelatedPanel($('#tlRelPanel'), SelStore.id);
    }
    /* A SIDEWAYS SWIPE PANS TIME. The founder: "I'm missing a way to scroll
       left/right on the timeline." A vertical wheel stays the zoom (see
       SCROLLING DOWN THE SHEET for why it cannot be shared), but a horizontal
       one was doing nothing useful — zoomBy only ever read deltaY — and the
       trackpad's two-finger sideways swipe and a mouse's tilt wheel both arrive
       as exactly that. So |deltaX| > |deltaY| now moves the window by deltaX
       pixels at the current scale, the way a horizontally scrolling page moves:
       fingers left, later years come in from the right — the same direction a
       drag of the content gives.

       ONE AXIS PER GESTURE. A trackpad never swipes straight; its stream mixes
       both deltas, and deciding per event would flick the board between zoom
       and pan on a diagonal. So the first few events of a gesture vote (their
       summed |dx| against their summed |dy|), the winner is then held until the
       wheel has been quiet for WHEEL_QUIET ms, and only a fresh gesture can
       choose again. A mouse notch carries 100px on one axis, so it locks on its
       first event and zooms exactly as it always did. */
    const WHEEL_QUIET = 150;
    // line- and page-mode wheels (Firefox, some mice) speak in rows, not pixels
    const unit = (e: WheelEvent, Wp: number) => e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? Wp : 1;
    const wg = { axis: null as 'x' | 'y' | null, sx: 0, sy: 0, n: 0, at: 0, locked: false };
    cv.addEventListener('wheel', e => {
      e.preventDefault();
      hideTip();                      // a wheel is a committed gesture — see THE TOOLTIP'S LIFE
      // SHIFT IS THE SECOND AXIS. Chrome and Safari move a shifted wheel's
      // magnitude onto deltaX (the horizontal-scroll convention), Firefox leaves
      // it on deltaY, and a trackpad sends both — so take whichever is carrying
      // it. Shift is its own gesture: it neither reads nor sets the lock below.
      if (e.shiftKey) { wg.axis = null; this.scrollBy(e.deltaY || e.deltaX); return; }
      // OPTION / ALT IS THE SIDEWAYS SWIPE FOR A MOUSE WITHOUT A TILT WHEEL: its
      // ordinary vertical wheel pans time, through the same arithmetic. deltaY
      // drives it; deltaX only when a browser has moved the magnitude there.
      if (e.altKey) {
        wg.axis = null;
        const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        this.panPx(d * unit(e, cv.clientWidth - this.gutter() - 10)); return;
      }
      const now = performance.now();
      if (!wg.axis || now - wg.at > WHEEL_QUIET) { wg.sx = 0; wg.sy = 0; wg.n = 0; wg.locked = false; }
      wg.at = now;
      if (!wg.locked) {
        wg.sx += Math.abs(e.deltaX); wg.sy += Math.abs(e.deltaY); wg.n++;
        wg.axis = wg.sx > wg.sy ? 'x' : 'y';
        // three events or 12px of travel is a vote; before that the leader acts
        if (wg.n >= 3 || wg.sx + wg.sy >= 12) wg.locked = true;
      }
      const r = cv.getBoundingClientRect(); const G = this.gutter(), Wp = cv.clientWidth - G - 10;
      if (wg.axis === 'x') { this.panPx(e.deltaX * unit(e, Wp)); return; }
      const yc = this.ix(e.clientX - r.left, G, Wp);
      // BOTH AXES ARE LATCHED BEFORE THE ZOOM, off the same event, off the layout
      // that is on screen. `yc` is the year under the cursor and zoomBy holds it;
      // markYAnchor is the band under the cursor and applyYAnchor holds that.
      this.markYAnchor(e.clientY);
      this.zoomBy(yc, Math.pow(1.0018, e.deltaY));
      this.schedule();                  // a trackpad sends several per frame
    }, { passive: false });
    // The reader may also reach the scroller by every ordinary route the browser
    // already gives them — the rail, a two-finger scroll over the PANEL, a
    // keyboard once it has focus. All of them land here.
    const sc = this.scroller();
    if (sc) sc.addEventListener('scroll', () => this.onScroll(), { passive: true });
    // THE READER'S HAND ON THE SHEET — the one clock that arms the dock (see
    // drawDock). Capture, passive: it only stamps the time, it decides nothing.
    // The scroller holds the canvas, the panel and the rail, so a wheel, a press
    // or a touch anywhere on the board counts, and nothing programmatic does.
    // Bound per init(), beside the scroll listener, so a remount re-arms it; the
    // handler is one stable function, so a second init() on the same element adds
    // nothing (addEventListener ignores an identical listener).
    if (sc) {
      const stamp = this._stamp ||= () => { this._userAt = performance.now(); };
      for (const t of ['wheel', 'pointerdown', 'touchstart', 'keydown']) {
        sc.addEventListener(t, stamp, { capture: true, passive: true });
      }
    }
    /* ══ TOUCH ═══════════════════════════════════════════════════════════════
       ONE FINGER pans time and, because the plot is taller than the window and
       a finger has no Shift key, scrolls the sheet on the same drag. TWO
       FINGERS zoom about their midpoint and carry the window with it.

       THE PINCH IS NOT A SECOND ZOOM ROUTE. It computes a factor and hands it
       to zoomBy() — the identical call the wheel makes one screenful above,
       with the identical argument shape. The wheel's factor is
       pow(1.0018, deltaY); the pinch's is prev.d / now.d, which is the same
       quantity written in the other currency (a pinch that halves the finger
       separation IS ln(2)/ln(1.0018) ≈ 385 notches of wheel). So the v-span is
       the only thing either gesture touches, the LADDER still decides the rung
       from that span, and the hysteresis and the slew limiter downstream cannot
       tell a pinch from a wheel — which is the point. Layout stays bit-frozen
       between rungs for exactly the same reason it does under the wheel:
       layout()'s re-latch test is `moved && sameSpan`, and a pinch changes the
       span on every frame it fires. */
    let drag: any = null;
    const startDrag = (p: { clientX: number; clientY: number }) => {
      hideTip();                      // see THE TOOLTIP'S LIFE, above init()
      const sc0 = this.scroller();
      /* A FINGER ON THE PLOT OUTRANKS THE ANCHOR. b84f9fa gave the one-finger
         drag both axes — X through time, Y down the sheet — and it does Y by
         latching `top` at pointerdown and writing `top - dy` on every move. An
         anchor still running from the pinch that just ended would be moving
         scrollTop between those writes, and each write would snap it straight
         back to the stale latch: the two would fight for the rest of the settle.
         So the anchor lets go the moment a drag is seeded. This also covers
         onRebase (two fingers become one) and an ordinary mouse press, where the
         drag never writes scrollTop but the press is still a new intent. */
      this._yAnchor = null;
      drag = {
        x: p.clientX, y: p.clientY, v0: tv(this.d0), v1: tv(this.d1),
        top: sc0 ? sc0.scrollTop : 0, moved: false,
      };
    };
    refuseSafariGestures(cv);
    const P = bindPinch(cv, {
      onStart: () => { drag = null; hideTip(); },
      onPinch: (now, prev) => {
        const r = cv.getBoundingClientRect(); const G = this.gutter(), Wp = cv.clientWidth - G - 10;
        // (1) ZOOM ABOUT THE MIDPOINT. The anchor is where the midpoint WAS, so
        // the year the two fingers were holding is the year that stays put —
        // the same invariant zoomBy's own docblock states for the cursor.
        // AND ITS Y IS THE ANCHOR THE SAME WAY. gesture.ts hands the midpoint as
        // one point, cx and cy of the same two contacts, so a pinch needs no
        // second mechanism: prev.cy is to the sheet exactly what prev.cx is to
        // time, and both are read from where the fingers WERE.
        this.markYAnchor(prev.cy);
        this.zoomBy(this.ix(prev.cx - r.left, G, Wp), prev.d / now.d);
        // (2) THEN CARRY IT. The midpoint itself may have travelled; without
        // this the fingers scale the sheet but do not hold it, which reads as
        // slipping. Panning uses the POST-zoom span, so the two compose exactly.
        const dv = (now.cx - prev.cx) / Wp * (tv(this.d1) - tv(this.d0));
        const [nv0, nv1] = clampV(tv(this.d0) - dv, tv(this.d1) - dv);
        this.d0 = ty(nv0); this.d1 = ty(nv1);
        this.schedule();                  // both fingers' moves are one frame: one paint
      },
      onRebase: p => startDrag(p),      // second finger left; the survivor keeps panning
    });
    cv.addEventListener('pointerdown', e => {
      if (P.multi) { drag = null; hideTip(); return; }   // a second finger is a pinch, never a pan
      startDrag(e);
      try { cv.setPointerCapture(e.pointerId); } catch { /* synthetic or already-lifted pointer */ }
    });
    cv.addEventListener('pointermove', e => {
      if (P.multi) { drag = null; return; }              // the pinch owns the gesture
      const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      this.hoverX = mx;
      if (drag) {
        // pan in v-space, or deep-time panning is wildly nonuniform
        const G = this.gutter(), Wp = cv.clientWidth - G - 10;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        const dv = dx / Wp * (drag.v1 - drag.v0);
        const slop = slopFor(e);
        // ONE SLOP, BOTH AXES, EITHER POINTER. dy used to count only for a finger,
        // because only a finger moved the sheet; now that a mouse drag moves it too,
        // a drag STRAIGHT DOWN has to read as a drag rather than as a click that
        // happened to travel 200px. slopFor still supplies the number — 3px for a
        // mouse, 10px for a fingertip — so drag-vs-click is decided in exactly one
        // place, as it was before.
        if (Math.abs(dx) > slop || Math.abs(dy) > slop) drag.moved = true;
        const [nv0, nv1] = clampV(drag.v0 - dv, drag.v1 - dv);
        this.d0 = ty(nv0); this.d1 = ty(nv1);
        /* THE SECOND AXIS, AND IT IS NOT ONLY FOR A HAND ANY MORE.
           "Make sure you can pan up down on timeline by dragging."

           b84f9fa gave this to a finger, and gated it on pointerType because a
           finger has no Shift key and the canvas takes touch-action:none, so a
           touch drag was the only way the sheet could move at all. That reasoning
           said nothing about the mouse — it only said the mouse ALREADY had two
           other routes. Having a route is not the same as the direct manipulation
           being there, and a reader who grabs a plot taller than its window
           expects it to come with the hand. The wheel, Shift+scroll and the rail
           all still work; this is a fourth door onto the same scrollTop, not a
           replacement for any of them.

           Y IS LATCHED, NOT ACCUMULATED: `top` is read once at pointerdown and
           every move writes `top - dy`, so the sheet tracks the hand exactly —
           drag 200px down and scrollTop falls by 200 — and a clamp at either end
           cannot drift the gesture out of registration. Same arithmetic as X,
           which latches v0/v1 the same way.

           THE ZOOM ANCHOR HAS ALREADY YIELDED: startDrag() nulls _yAnchor on
           every press, mouse included, so a settle still running from an earlier
           wheel cannot fight these writes — the same rule scrollBy() and the
           rail's press-and-hold follow. */
        // ONE PAINT FOR THE FRAME (schedule): the scroll this write causes
        // arrives as the browser's own `scroll` event and joins the same frame
        const sc2 = this.scroller();
        if (sc2) { const was = sc2.scrollTop; sc2.scrollTop = drag.top - dy; if (sc2.scrollTop !== was) { hideTip(); this._hovId = null; this._reanchor = true; } }
        this.schedule(); return;
      }
      // NO HOVER ON A FINGER. A touch pointermove that reaches here is the tail
      // of a tap, and a tooltip pinned under the fingertip covers the thing it
      // describes and then has nothing to dismiss it. Tap opens the card, which
      // says more and can be closed.
      if (e.pointerType !== 'mouse') return;
      // THE DOCK FLOATS OVER EVERYTHING, a folded group's row included — so it is
      // asked first, or a docked mark over a folded row reads "click to open".
      const b = this.hitAt(mx, my);
      this._hovId = b && (b.kind === 'spread' || b.kind === 'chev') ? b.id : null;
      const fg = b && b.kind === 'dock' ? null : this.foldAt(my);
      if (fg) {
        this.render();
        showTip(e.clientX, e.clientY, `<div class=t>${fg.name}</div><div class=m>Folded — click to open it.</div>`);
        cv.style.cursor = 'pointer'; return;
      }
      this.render();
      if (b && b.kind === 'dock') {
        const nm = b.it ? b.it.name : b.ev ? b.ev[2] : '';
        showTip(e.clientX, e.clientY, `<div class=t>${nm}</div>` +
          `<div class=m>Selected · its row is ${b.side === 'top' ? 'above' : 'below'}. Click to scroll back to it.</div>`);
        cv.style.cursor = 'pointer'; return;
      }
      if (b && b.kind === 'chev') {
        const open = this.pocket === b.id;
        showTip(e.clientX, e.clientY, `<div class=t>${b.it.name}</div><div class=m>${open
          ? 'Fold it back' : 'Open it here — what it is made of, under the block'}</div>`);
        cv.style.cursor = 'pointer'; return;
      }
      if (b && b.kind === 'kid') {
        const k: Kid = b.kid;
        showTip(e.clientX, e.clientY, `<div class=t>${k.name}</div><div class=m>${k.end !== null ? fmtRange(k.start, k.end) : fmtYear(k.start)}</div>`);
        cv.style.cursor = 'pointer'; return;
      }
      if (b && b.kind === 'more') {
        showTip(e.clientX, e.clientY, b.exp
          ? `<div class=t>${b.band}</div><div class=m>Collapse this lane back to its row cap.</div>`
          : `<div class=t>${b.band}</div><div class=m>${b.more} more in this lane. Click to open the lane — the band grows, the zoom does not move.</div>`);
        cv.style.cursor = 'pointer'; return;
      }
      if (b && b.kind === 'spread') {
        // A TOOLTIP, NOT A SECOND CARD (audit D22): name, dates, one line
        const it = b.it;
        showTip(e.clientX, e.clientY, `<div class=t>${it.name}</div><div class=m>${fmtRange(it.start, it.end)}</div>` +
          (it.note ? `<div class=m>${it.note.length > 64 ? it.note.slice(0, 62).replace(/\s+\S*$/, '') + '…' : it.note}</div>` : ''));
        cv.style.cursor = 'pointer';
      } else if (b) {
        const [y0, y1, t] = b.ev; const pl = b.ev[8];
        showTip(e.clientX, e.clientY, `<div class=t>${t}</div><div class=m>${y1 ? fmtRange(y0, y1) : fmtYear(y0)}${pl ? ' · ' + pl[2] : ''}</div>`);
        cv.style.cursor = 'pointer';
      } else { hideTip(); cv.style.cursor = 'crosshair'; }
    });
    cv.addEventListener('pointerup', e => {
      // tapBlocked: this gesture was a pinch, so the lift that ended it is not a
      // click on whatever happens to be under the last finger.
      const wasDrag = drag && drag.moved; drag = null; if (wasDrag || P.tapBlocked) return;
      const pad = e.pointerType === 'mouse' ? 0 : TAP_PAD;
      const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const G = this.gutter(), Wp = cv.clientWidth - G - 10;
      const H = cv.clientHeight;
      // EITHER axis strip sets the global moment — the grey scale reads along the
      // top now, and the strip you can read the year off is the strip you expect to
      // be able to point at. The bottom 30px keeps the same job it always had.
      if (my > H - 30 || my < this._mastTop + AXIS_TOP) {
        TimeStore.set(Math.round(this.ix(mx, G, Wp)), 'tl');
        return;
      }
      const b = this.hitAt(mx, my, pad);
      // A FOLDED GROUP'S ROW OPENS IT — the canvas half of the same button —
      // unless the docked selection is floating over that row (it wins, below).
      const fg = b && b.kind === 'dock' ? null : this.foldAt(my);
      if (fg && fg.id.startsWith('rg:')) { hideTip(); this.toggleRegion(fg.name); return; }
      if (fg && fg.id.startsWith('c:')) { hideTip(); Layers.setShut(fg.id.slice(2), false); return; }
      if (fg) { hideTip(); if (this.openGroup) this.openGroup(fg.id); else Layers.openGroup(fg.id); return; }
      // THE DOCK. "Clicking it scrolls back to its row" — the selection is
      // already this one, so nothing is re-selected and nothing is re-framed.
      if (b && b.kind === 'dock') { hideTip(); this.undock(b.id); return; }
      // §6: the chevron opens or folds the pocket; the block body still selects
      if (b && b.kind === 'chev') { hideTip(); this.togglePocket(b.id); return; }
      // a child picked in the pocket is already under the hand: ring it, move nothing
      if (b && b.kind === 'kid') { hideTip(); ensureKidSubject(b.kid); SelCard.select(b.id, this.rectOf(b)); this.flashMark(b.id); return; }
      if (b && b.kind === 'more') {                    // open (or close) the lane — never zoom
        if (b.lane) {
          if (this.expanded.has(b.lane)) this.expanded.delete(b.lane); else this.expanded.add(b.lane);
        }
        hideTip();
        this.ease(); this.paint();
        return;
      }
      // Click means select, and the card appears BESIDE the mark — never over
      // it. Empty canvas clears the selection, exactly as before. THE TIP GOES
      // FIRST: the card says everything the tip said and more, and #tip has the
      // higher stacking order, so leaving it up puts the summary on top of the
      // answer it was summarising.
      hideTip();
      SelCard.select(b ? b.id : null, b ? this.rectOf(b) : null);
    });
    cv.addEventListener('pointerleave', () => { hideTip(); this.hoverX = null; this._hovId = null; this.render(); });
    // THE KEYBOARD HALF: with a block selected, Enter or Space opens or folds
    // its contents — unless focus is on something that answers those keys itself
    addEventListener('keydown', e => {
      if ((e.key !== 'Enter' && e.key !== ' ') || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && t !== document.body && t !== cv && t.closest('button, a, input, textarea, select, [contenteditable], [role=button], [role=menu], [role=dialog]')) return;
      const id = SelStore.id;
      if (!id || !cv.clientWidth || !kidsOf(id) || !this.markBox(id)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      this.togglePocket(id);
    }, true);
  },
  /* ── THE LANE CHIPS AND THE DOMAIN CHIPS ARE GONE ───────────────────────────

     Both were replaced by ONE thing rather than moved. "Lanes" turned a whole
     curated band on and off; "Domain" hid a category across every band at once.
     Neither could say "Europe's science but not its wars", which is the ordinary
     request — the first is a whole-band switch, the second a global one. A LAYER
     is a subject x a kind, so it says exactly that, and the panel says it eight
     times over, in an order the reader chose.

     `off` survives as an empty Set. It is still the one filter render() and the
     vertical projection consult, so anything that ever wants to hide a category
     globally again has a place to write, and nothing downstream had to change. */
};

/** A group whose lanes are all folded away is ONE row; anything less reads as open. */
function groupShowsNothing(g: GNode): boolean {
  return g.kids.length > 0 && Layers.foldedKids(g).length === g.kids.length;
}


// ONE container, shared by both projections (#grammarRowV, in the disclosure at the
// foot of the Timeline panel). Two visual categories now: spreads (rectangles, sharp
// or soft per their sharpness) and events (dots). Height carries importance; colour
// still carries domain.
export function buildGrammarLegend() {
  const rows = [$('#grammarRow'), $('#grammarRowV')].filter(Boolean) as HTMLElement[];
  if (!rows.length) return;
  const g = (svg: string, label: string) => `<span class="g"><svg width="30" height="14" viewBox="0 0 30 14">${svg}</svg>${label}</span>`;
  const c = 'var(--ink2)';
  rows.forEach((r, i) => {
    const gid = 'tlfade' + i;                          // per-container gradient id — never duplicated
    r.innerHTML = `<span class="note" style="font-weight:600">Mark =</span>` +
      g(`<rect x="3" y="3.5" width="24" height="7" rx="2" fill="${c}" opacity=".75"/><rect x="3" y="3.5" width="24" height="7" rx="2" fill="none" stroke="${c}" stroke-width="1"/>`, 'spread, sharp — dated ends') +
      g(`<defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="0">` +
        `<stop offset="0" stop-color="${c}" stop-opacity=".22"/><stop offset=".38" stop-color="${c}" stop-opacity=".75"/>` +
        `<stop offset=".62" stop-color="${c}" stop-opacity=".75"/><stop offset="1" stop-color="${c}" stop-opacity=".22"/>` +
        `</linearGradient></defs><rect x="2" y="3.5" width="26" height="7" rx="2" fill="url(#${gid})"/>`, 'spread, soft — fades in and out') +
      g(`<circle cx="15" cy="7" r="3.2" fill="${c}"/>`, 'event — a moment') +
      `<span class="note" style="margin-left:6px">taller = more important</span>` +
      `<span class="note" style="font-weight:600;margin-left:6px">Colour = domain</span>`;
  });
}
