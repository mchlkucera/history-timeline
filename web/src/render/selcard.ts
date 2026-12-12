/* eslint-disable @typescript-eslint/no-explicit-any */
/* =============================================================================
   selcard.ts — THE SELECTION CARD.

   A small floating card beside the thing you clicked. NOT a modal: no backdrop,
   no focus trap, no scroll lock. The canvas stays live underneath — you can pan,
   zoom and hover while it is open, because the card's whole job is to be read
   AGAINST the timeline, not instead of it.

   THE ACTION MODEL (design/selcard/SELCARD.md §2). These are NOT four
   commands. They are ONE command — *look at this* — through four of the app's
   own views:

       Show this in
       [ TIMELINE ][ FLOW ][ MAP ][ CUBE ]

   so the subject's name can never appear in an action label ("Zoom to
   Polish-Lithuanian Commonwealth" is not shortened, it is structurally
   impossible), scanning drops from three phrases to three nouns, and the verb
   no longer flips per view. (CORE is gone: the founder cut the view.)

   FLOW IS THE FOURTH, and it went in SECOND rather than last. The row runs
   time then space: Timeline and Flow are the two projections onto a year axis,
   Map is the projection onto the ground, Cube fuses them — a line, a line with
   thickness, a surface, a solid. Flow draws polities as ribbons through time,
   so for anything with a polity it is a genuine perspective on the same
   subject, and it was the only one of the five views the card could not send
   you to. Founder: "Timeline / Map / Cube — i am missing Flow here".

   ONE SIGNAL, ONE MEANING. The inverted cell — a solid ink block with an
   inverted label — means WHERE YOU ARE, and nothing else. On the Map view the
   MAP cell is inverted; on the Timeline view the TIMELINE cell is; on a view
   that is not a destination at all (Braid, Connections, …) none of them is.
   Exactly one is ever lit.

   This replaces a strip that tried to carry two ideas at once: the ink block
   used to mean "do this first" and was hard-coded to TIMELINE on every view,
   while "you are standing here" was a 2px bottom bar. So Timeline permanently
   LOOKED active, and the real marker was the quieter of the two. Founder:
   "right now it looks like 'Timeline' is always active". The bottom bar and the
   whole primary concept are gone; Timeline is just the cell that is always
   first. The accent is still never spent on a button — minium means "where you
   are", and the focus ring is the card's only mark of it.

   DEGRADATION IS ONE RULE, AND IT IS ABOUT WHAT PRESSING DOES.

     · pressing it works, here and now        → a live cell
     · pressing it works but has to TRAVEL    → a live cell, and the title says
                                                where it will take you
     · pressing it can do nothing, and no act
       of the reader's could change that      → NO CELL AT ALL
     · pressing it can do nothing YET, and
       something outside the subject could
       change that                            → the hatched cell, reason on it

   A life can never have a territory and is not a polity, so Flow, Map and Cube
   are not rendered for it — a permanently dead cell on all thirty-three lives
   teaches the reader the app is broken. All three hang off the same test,
   `s.polity`, because that is the one join all three views are reached through.

   That same "permanently dead" reasoning had been quietly reversed in three
   later cells, which hatched a NEVER instead of dropping it: Timeline for a
   belief stream, Flow for a polity carrying no weight curve, Map for a polity
   drawn in none of the eighteen snapshots. The Buddhism card was the proof — a
   TIMELINE chip you could focus and press, that did nothing, whose whole
   explanation lived in a title attribute and a screen-reader span. The argument
   for hatching was that hiding would imply the subject is the wrong KIND of
   thing for the view; but the destination row is not a claim about kinds, it is
   a set of doors, and a door that opens onto nothing is not a door. Those three
   went un-rendered — and the first has since come BACK, live, because its
   premise ("on no lane, and no lane can be added that would draw one") stopped
   being true: factsOf grew a belief: branch, a stream resolves to its curated
   lane (Religion, Political ideologies), and the cell is a door again.

   THE TIMELINE CELL OPENS INTO LANES. On the timeline view — and only there,
   because a lane is a timeline concept — the strip grows a disclosure under
   itself: the lanes this subject belongs to, names only, on-your-board first,
   then "Add new lane" with a plus per row. Exactly one row is ever marked, and
   it means THE LANE YOU ARE SEEING IT IN — the switcher's own active idiom
   (ink step, surface-3 ground, 2px ink rule), never the accent, one level down
   from the tabs it quotes. Pressing an on-board row picks it, and planReveal
   answers for the pick from then on, so the next press of TIMELINE lands the
   subject in that lane; pressing an "Add new lane" row adds the lane through
   the same Layers.add the library uses — same notice, same panel flash — and
   marks it. See laneList() and chooseLane().

   ONE hatched state survives, and it is the recoverable one: the atlas is
   fetched lazily and can fail, so a polity with real territory can be
   temporarily unmappable through no fault of its own. Nothing about the subject
   opens that door and nothing about the subject is what shut it — which is
   exactly the "not now" the hatch was invented for.

   A polity that HAS territory is always reachable, whatever year you are on.
   Map used to hatch whenever the CURRENT year had no borders — Rome selected
   in 1783 — but with 18 atlas snapshots across five millennia that is the
   normal case for almost every polity almost all of the time, and it left the
   map unreachable for a subject that is very much on it. The cell travels
   instead: it goes to the first snapshot the thing is actually drawn in, and
   its title names that year before you press it. Order is never touched either
   way — the group is built in a fixed order and only ever FILTERED.

   NOTHING IN HERE WRITES TimeStore. "Timeline" moves the timeline's WINDOW, and
   the year follows the window's centre by the global centre-year rule that lives
   in Lab.tsx — so the moment moves as a CONSEQUENCE of the framing, in one
   place, rather than being written from three. Map and Cube move the VIEW
   and nothing else. ("Go to its peak" is gone: it was the one control that wrote
   the year, and the centre-year rule made it a second, contradictory way to say
   the same thing.)

   PLACEMENT DEPENDS ON WHETHER YOU POINTED AT ANYTHING.

   YOU POINTED (a click, a tap, a row in the card's own connections list): the
   card goes beside the thing, and may never cover it. The anchor rect comes
   from whichever renderer handled the click, in viewport coordinates, and the
   card goes right / left / below / above it, whichever fits, then clamps into
   the viewport.

   YOU DID NOT POINT (the search): the card PARKS at the top-right and stays
   there for the life of that selection. Anchoring after a search puts the card
   wherever the hit happens to have landed, which on the timeline is the left
   edge as often as not — a position the reader cannot predict and did not
   choose. Founder: "After search is done, show the card always on top right".
   The parked corner is shared with the control panels, so the card takes the
   slot BELOW them in the same right-hand column rather than the corner itself
   (see place()); it never covers chrome, and it never has to know which corner
   the chrome is in, because it measures.

   Below 760px CSS turns it into the bottom sheet the panels already use and
   placement is skipped entirely — both rules stop at that width.

   THIS FILE IMPORTS NO RENDERER. Everything it can DO arrives through wire() at
   boot, from Lab.tsx, which is the only module that already knows all eleven
   views — so there is no cycle back through timeline.ts, map.ts or cube.ts.
   ============================================================================= */

import { $, BELIEFS, CATBY, POLITIES, SelStore, TimeStore, YEARS, atlasState, fmtBig, fmtRange, fmtY, fmtYear } from './shared';
import { esc, relDir } from './relations';
import {
  bandLabel, catLabel, describe, perspectiveSpan, relCount, territoryAt,
  topRelations, typeLabel, type Place, type Subject,
} from './subject';
import { FOLD, roleWord } from './fold';
// The layer MODEL, not a renderer — it is the file that knows whether any lane
// on the board (or in the library) would draw a given id, and it knows nothing
// about the canvas. See "THIS FILE IMPORTS NO RENDERER" above.
// Layers/lanesOf/pickLane feed the Timeline disclosure: the ranked lanes a
// subject belongs to, which of them are on the board, and the reader's pick.
import { Layers, contextsOf, isOwnLane, lanesOf, layerDef, ownLaneId, pickLane, pickedLane, planReveal, reveal, type LaneCtx } from './layers';
// The card's picture — a glyph per kind of thing, a Wikipedia thumbnail over
// it when there is one. See selcard-icons.ts.
import { glyphFor, glyphKey } from './selcard-icons';
import { wantsWikiText, wikiFor, wikiKnown, wikiThumbFailed, type WikiInfo } from './selcard-wiki';
// §6 round 2: the "Inside" row — the Timeline registers its verbs there, so
// this file still imports no renderer.
import { insideRow } from './inside';

const TL_AXIS = 22;      // the Timeline's pinned year ruler (timeline.ts AXIS_TOP)
const GAP = 10;          // breathing room between the card and the thing it names
const MARGIN = 10;       // hard viewport inset
/** "Europe · States & empires" as unbreakable steps, joined by breakable " · ". */
// THE CARD'S SEPARATORS (Michal, 11. 12. 2026: "the dot separator is not good
// enough"). A place path is a breadcrumb — a small muted chevron with room
// around it; a dates line is two facts — a small drawn dot with room around it.
// Both are drawn, not typed, so the font's tight "·" never sets the spacing; a
// screen reader hears a comma.
const CRUMB = `<svg class="tl-selcard__crumb" viewBox="0 0 6 10" aria-hidden="true"><path d="M1.75 2l3 3-3 3"/></svg><span class="tl-sr">, </span>`;
const SEP = `<span class="tl-selcard__sep" aria-hidden="true"></span><span class="tl-sr">, </span>`;
const steps = (where: string) => where.split(' · ').map(t => `<span class="tl-selcard__step">${esc(t)}</span>`).join(CRUMB);
const NARROW = 760;

// NOTHING SUPPRESSES THE CARD ANY MORE. Connections used to, on the grounds
// that its docked "Related" panel is this card's content in more depth. But the
// TIMELINE renders its own relations panel AND opens the card — the identical
// duplication, accepted there — so the rule made one view behave differently
// from every other for a reason the reader could not have guessed. "One place
// can be viewed in different perspectives" is the whole brief; a perspective
// that silently withholds the card is not one of them. The docked panel stays
// as the deep list, exactly as on the timeline.
const SUPPRESS = new Set<string>();

/** Which view each destination lands you on — the aria-current join. */
const LANDS_ON: Record<string, string> = { persp: 'zoom', flow: 'flow', map: 'map', cube: 'cube', braid: 'braid', conn: 'conn' };

/**
 * DOORS THAT ARE BOARDED UP, NOT DEMOLISHED. Founder: "Hide connections, cube
 * from top menu and buttons". The top menu stops offering the two views, so a
 * cell here that still did would be a door into a room the app no longer
 * shows. dests() still BUILDS both cells — every test, every title, act('cube')
 * and act('conn') are untouched — and only this filter drops them at the very
 * end, so bringing either view back is deleting one word from this set.
 */
const HIDDEN_DESTS = new Set<string>(['cube', 'conn']);

/**
 * IS THIS POLITY A RIBBON AT ALL? Flow draws POLITIES and only POLITIES, so a
 * polity id that is not in that array carries no weight curve and can never be
 * a ribbon — whatever you do with the region chips or the pan.
 *
 * Such ids exist: describe() falls back to the map's ALIAS table for a polity
 * the flow corpus does not carry (subject.ts), and that subject still reports a
 * `polity`, so it still gets a Map cell. The two sets happen to coincide today
 * (147 = 147) but they are separate files with separate build scripts, and the
 * corpus grows on both sides independently.
 *
 * Read from the CORPUS, never from flow.ts — same rule, and same reason, as
 * firstMapYear() reading YEARS instead of asking map.ts: this file imports no
 * renderer, so there is no cycle back through it.
 */
function isRibbon(polity: string | null): boolean {
  return !!polity && POLITIES.some((p: any) => p.id === polity);
}

/**
 * THE FIRST SNAPSHOT THIS POLITY IS ACTUALLY DRAWN IN, or null if it is drawn
 * in none of them. This is what makes the MAP destination reachable from any
 * year: the atlas holds 18 snapshots across five millennia, so "no borders at
 * the year you happen to be standing on" is the normal case for almost every
 * polity almost all of the time, and it is not a reason to shut the door.
 *
 * The ascending scan is deliberate over "nearest snapshot": the founder asked
 * for the BEGINNING of the thing, and a fixed destination is predictable —
 * the same click from 3000 BCE and from 1994 lands you in the same place, and
 * the cell's title names that year before you press it. territoryAt is a lookup
 * into a table built at load, so 18 of them cost nothing per render.
 */
function firstMapYear(polity: string | null): number | null {
  if (!polity) return null;
  // NO ATLAS, NO DESTINATION. The atlas is lazy now, and it can fail. This
  // function reads polities.json and ATLAS_YEARS, neither of which needs the
  // geometry — so without the guard the card would keep offering "go to 1279,
  // where its borders first appear" for a map that cannot draw a border. It
  // would not crash; it would just promise a room with nothing in it.
  if (atlasState() === 'failed') return null;
  for (const y of YEARS) if (territoryAt(polity, y).size) return y;
  return null;
}

// FLOW IS CONNECTIONS: a line runs node to node and a branch leaves it, a
// lineage, not a wave (and not the share glyph's symmetric fork). Only the inner
// shapes, so the card's string and Lab's React <svg> share one drawing.
export const FLOW_GLYPH = '<circle cx="3.25" cy="11.5" r="1.75"/><circle cx="12.75" cy="11.5" r="1.75"/><circle cx="12.75" cy="4.5" r="1.75"/>' +
  '<path d="M5 11.5h6M5 11.5C8.5 11.5 7.5 4.5 11 4.5"/>';
/** Everything the card can do, injected by Lab.tsx at boot. */
/** 14px icons for the "Open in …" actions — one stroke, one weight. */
const VIEW_ICON: Record<string, string> = {
  persp: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2.5 4.5h7M5 8h8.5M3.5 11.5h6"/></svg>',
  map: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M2 8h12"/><ellipse cx="8" cy="8" rx="2.7" ry="6"/></svg>',
  // ONE FLOW ICON, shared with Lab.tsx's mode control (FLOW_GLYPH). The old
  // "><" read as close / shuffle (owner, 10. 12. 2026) — and every Flow door
  // wears it, Empires, Beliefs and Ideologies alike (braid maps to it below).
  flow: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${FLOW_GLYPH}</svg>`,
};
VIEW_ICON.braid = VIEW_ICON.flow;

/** Which Flow mode draws a belief stream: its system in the corpus. */
function beliefMode(id: string): string {
  for (const sys of (BELIEFS.systems || [])) {
    if ((sys.streams || []).some((t: any) => t && 'belief:' + t.id === id)) return sys.id === 'ideology' ? 'Ideologies' : 'Beliefs';
  }
  return 'Beliefs';
}

export interface CardWiring {
  /**
   * THE TIMELINE DESTINATION — show THIS subject on the horizontal timeline.
   *
   * It replaced `perspective(a, b)`, which took a SPAN and could therefore only
   * do half the job: frame two numbers and hope something was drawn between
   * them. A span cannot be asked whether a lane draws it; an id can. So Lab
   * plans the reveal, adds the lane and raises its dial, selects, frames, and
   * says what it took — the same call the search box makes, so
   * "Make sure its impossible to zoom in on something that does not exist"
   * finally holds for this cell too.
   */
  showOnTimeline(id: string): void;
  /** The context line's lane link: show the subject on the Timeline and light the lane. */
  showLane?(id: string, lane: string): void;
  /** The context line's menu: land the subject in THAT lane context (a guest, its own lane…). */
  landIn?(id: string, ctx: LaneCtx): void;
  locate?(id: string): void;
  /**
   * GO TO ANOTHER SUBJECT — a row in the Connections list.
   *
   * A DIFFERENT VERB FROM THE ONE ABOVE, because it is a different sentence.
   * The destination row says "show this subject in THAT view" and names the
   * view on the button. A connections row says "take me to that subject", full
   * stop — and the reader is standing somewhere. So Lab answers it from HERE:
   * on the map a related empire highlights on the map, on the timeline a
   * related event reveals its lane and frames. Only when the thing cannot be
   * drawn where the reader is standing does anything move, and then it asks
   * first rather than teleporting, because a row in a list gives no warning of
   * a view switch the way a search row's "shown on Beliefs" does.
   */
  goTo(id: string): void;
  /** show the map — at `year` when the subject is not drawn at the current one,
   *  otherwise (undefined) at the current global year, leaving it untouched */
  seeOnMap(year?: number): void;
  /**
   * show the flow of empires with this polity's ribbon lit — the FLOW
   * destination.
   *
   * Flow already lights the selection from its own SelStore subscription, so
   * this does NOT have to select anything: it has to make the ribbon VISIBLE.
   * Which means, exactly as seeOnMap() travels to the snapshot the thing is
   * actually drawn in, it must turn the polity's REGION chip back on when the
   * reader has that region hidden — landing on Flow with the ribbon filtered
   * out is the same broken promise as landing on the map at a year with no
   * borders. It writes no year: Flow spans the whole corpus and the ribbon is
   * lit along its entire length, so there is no moment to move to.
   *
   * Lab.tsx implements it — it is the module that knows the views. It must not
   * SELECT anything (flow lights the selection from its own SelStore
   * subscription); its job is to make the ribbon VISIBLE, which means pressing
   * the region chip back on when the reader has that region hidden, the same
   * way seeOnMap() travels to a snapshot. It writes no year.
   */
  showInFlow(polityId: string): void;
  /** show the cube with this polity id traced */
  traceInCube(polityId: string): void;
  /**
   * SHOW THIS BELIEF STREAM ON THE BRAIDED RIVERS — the BELIEFS destination.
   *
   * It exists because the founder asked for it twice: "Remove the 'Show in
   * Beliefs' - instead the card should be able to reach ALL the views." Beliefs
   * used to be reachable only through a button on the notice, which is a
   * control that appears for a moment, in a corner, for one class of subject —
   * while every other view had a permanent cell in this row. Now it is a cell
   * like the rest of them, and the notice carries no buttons at all.
   *
   * Lab.tsx implements it, and its implementation must also SWITCH THE SYSTEM:
   * braid draws religions OR ideologies, so landing on it with the other one up
   * is the same broken promise as landing on Flow with the region filtered out
   * or on the map at a year with no borders. Same shape, same contract.
   */
  showInBeliefs(id: string): void;
  /** show Connections with this subject selected and lit. Lab.tsx resolves the
   *  same-as twin on the way in, so a lane id and the spread it names land on
   *  the one mark Connections actually draws. */
  showInConnections(id: string): void;
  /** reveal the full ranked relation list in the docked panel */
  allConnections(): void;
  /** the snapshot year the map is actually showing right now */
  mapYear(): number;
  /** where this id is drawn on the CURRENT view, if it is drawn at all */
  anchorOf(id: string): DOMRect | null;
}

/**
 * WHERE THE SELECTION CAME FROM, which is the whole question of where the card
 * goes.
 *
 * 'point' — you touched the thing. A mark on the timeline, a ribbon, a country,
 *   a row in the card's own connections list. There is a place on screen you
 *   were looking at, and the card belongs beside it.
 *
 * 'search' — you typed a name and pressed a row in a dropdown. You pointed at
 *   NOTHING on the canvas, so anchoring the card to wherever the hit happens to
 *   have landed is a coincidence dressed up as an intention: on the timeline it
 *   parks the card at the left edge as often as not. Founder: "After search is
 *   done, show the card always on top right (not on left as currently on
 *   timeline it is)." So it parks, and it STAYS parked for the life of that
 *   selection — through a pan, through a view switch — because a card that
 *   silently jumps to the mark the first time the surface moves is worse than
 *   either rule on its own.
 *
 * The anchor argument could NOT carry this. `null` there already means
 * something else and has since the beginning: "I do not know where it is, ask
 * the renderer" — select() falls through to resolveAnchor() on null, which is
 * exactly how the search's own `select(id, null)` call gets an anchor today.
 * Overloading it would have made a null anchor mean two opposite things.
 */
export type SelSource = 'point' | 'search';

/** One cell of the destination group. Built in a fixed order and only filtered. */
interface Dest {
  act: string;
  label: string;
  title: string;
  mode?: string;          // the Flow mode it opens, in quiet type after "Flow"
  off?: boolean;          // rendered, hatched, reason on the button — "not now"
  current?: boolean;      // the view you are standing on — the inverted cell
}

/** relations.ts's esc() is a TEXT escaper — it leaves quotes alone, which is
 *  fine between tags and wrong inside title="…". Every attribute value on this
 *  card is composed from corpus strings, so they go through this instead. */
const attr = (s: string) => esc(s).replace(/"/g, '&quot;');
/** "the " before a name that reads as a title (the Swedish Empire, the British
 *  Raj, the Golden Horde), nothing before a country's own name (Belgium). */
const theFor = (name: string) =>
  /\b(empire|kingdom|republic|dynasty|caliphate|sultanate|khanate|khaganate|commonwealth|union|confederacy|confederation|horde|emirate|shogunate|states|civilization|culture|peoples|nations|regency|viceroyalty|monarchy|raj|principality|duchy|order|league|protectorate|colony|mandate|federation|company|crown|indies|knights)\b/i.test(name)
    && !/^the\b/i.test(name) ? 'the ' : '';

/** The field notes and the wordmark's menu own Escape while open. (The ⌘K
 *  palette used to as well; it is gone — the one search is an <input>, and the
 *  guard below already refuses to act on any input, so Escape there closes its
 *  own dropdown instead.)
 *
 *  #markMenu joined the list rather than becoming a fourth owner of the key:
 *  Lab.tsx closes both from its ONE Escape branch, and this is the one place
 *  that has to know the card stands down while either is up. */
const modalOpen = () =>
  !!document.querySelector('#fieldNotes:not([hidden]), #markMenu:not([hidden]), .tl-menu--at:not([hidden])');

/** The live article's lines and their credit (CC BY-SA asks for the source). */
function wikiBlock(w: WikiInfo): string {
  return `<div class="tl-selcard__wiki"><p class="tl-selcard__note">${esc(w.extract)}</p>` +
    `<a class="tl-selcard__src" href="${attr(w.url)}" target="_blank" rel="noopener noreferrer"` +
    ` title="${attr(`From the Wikipedia article “${w.title}”, CC BY-SA 4.0`)}">Wikipedia` +
    `<svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><path d="M3.5 2h4.5v4.5M8 2 2.5 7.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg></a></div>`;
}

export const SelCard = {
  el: null as HTMLElement | null,
  wiring: null as CardWiring | null,
  anchor: null as DOMRect | null,
  view: '' as string,
  open: false,
  dismissed: false,        // × — sticky until the selection changes
  /** the exact spot the user pointed at, when the selection came from the map */
  point: null as Place | null,
  /** THE NAME THE READER CLICKED, kept for the life of the selection: a view
   *  switch or a landing re-selects without a point, and "Darfur" must not turn
   *  into "Sultanate of Darfur" on the way to the Timeline (visual review). */
  clicked: null as { id: string; label: string } | null,
  /** this selection came from the search box, so the card parks instead of
   *  anchoring — and keeps parking until the selection changes */
  parked: false,
  _hint: null as DOMRect | null,
  _pt: null as Place | null,
  _src: 'point' as SelSource,
  /**
   * WHERE THE READER PUT IT, once they have. Founder: "Would be great to be
   * able to drag around the [card] window". A dragged card is a decision the
   * reader made, so it beats every rule place() knows — anchoring, parking,
   * dodging panels — FOR THE SESSION. The owner's spec for the card: "remembers
   * its position for the session". It used to be dropped on close, so every new
   * selection after a × jumped back beside its mark; now the spot survives
   * closing and reopening (sessionStorage, so a reload in the same tab keeps it
   * and a new tab starts fresh). place() still clamps it into the window on
   * every call, so a resize can never strand it. Viewport px of the top-left.
   */
  dragged: readPos() as { x: number; y: number } | null,
  /**
   * WHERE THE CARD LAST STOOD for this selection (viewport px of its top-left),
   * and the spot it is HOLDING across a view switch. Owner: "the window of the
   * selected entity should be persistent (not jump around)". Switching Timeline
   * ↔ Map ↔ Flow used to re-anchor the card beside the subject's mark on the
   * new view, so it leapt across the screen on every tab. Now setView() hands
   * the last spot to place(), which keeps it until the card would cover the
   * selected thing (then it re-anchors) or the window shrinks under it (then it
   * is clamped back in). A new selection drops the hold and anchors afresh; a
   * dragged spot still beats both.
   */
  last: null as { x: number; y: number; id: string } | null,
  held: null as { x: number; y: number; id: string; h?: number } | null,
  /** The card's spot and height on screen now, as a hold (see `held`). */
  here(id: string) {
    const el = this.el; if (!el || el.hidden || !this.open) return null;
    const r = el.getBoundingClientRect();
    return r.width ? { x: r.left, y: r.top, id, h: r.height } : null;
  },
  _bound: false,
  _uiFor: '' as string,      // the subject the three toggles below belong to
  _relAll: false,
  _noteOpen: false,
  /** the context line's menu is open (Timeline only) */
  _ctxOpen: false,
  _kbdClick: false,
  _ro: null as ResizeObserver | null,
  _settle: 0,

  wire(w: CardWiring) { this.wiring = w; },

  init() {
    const el = this.el = $<HTMLElement>('#selCard');
    if (!el || this._bound) return;
    this._bound = true;

    el.addEventListener('click', (e: any) => {
      const t = e.target as HTMLElement | null;
      const act = t?.closest?.('[data-act]') as HTMLElement | null;
      if (act) {
        e.preventDefault();
        // A HATCHED CELL IS FOCUSABLE, NOT DEAD. It keeps aria-disabled rather
        // than [disabled] so its reason stays reachable by keyboard and by
        // pointer — which means the no-op has to live here, not in the DOM.
        if (act.getAttribute('aria-disabled') === 'true') return;
        this._kbdClick = e.detail === 0;              // Enter/Space synthesise a detail-0 click
        this.act(act.dataset.act!);
        return;
      }
      // A row in the context line's menu — see pickCtx().
      const cx = t?.closest?.('[data-ctx]') as HTMLElement | null;
      // e.detail is 0 for a click synthesised from Enter/Space: a keyboard pick
      if (cx) { e.preventDefault(); this.pickCtx(Number(cx.dataset.ctx), e.detail === 0); return; }
      const un = t?.closest?.('[data-unpin]') as HTMLElement | null;
      if (un) { e.preventDefault(); this.unpinCtx(Number(un.dataset.unpin), e.detail === 0); return; }
      // A row in the Timeline disclosure — see chooseLane().
      const lane = t?.closest?.('[data-lane]') as HTMLElement | null;
      if (lane) { e.preventDefault(); this.chooseLane(lane.dataset.lane!); return; }
      const row = t?.closest?.('[data-goid]') as HTMLElement | null;
      if (row) { e.preventDefault(); this.go(row.dataset.goid!); }
    });

    // THE CONTEXT MENU WALKS ON THE ARROWS (Enter is the button's own click).
    el.addEventListener('keydown', (e: KeyboardEvent) => {
      if (!this._ctxOpen) return;
      const items = [...el.querySelectorAll<HTMLElement>('.tl-selcard__ctxitem')];
      const at = items.indexOf(document.activeElement as HTMLElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = items.length; if (!n) return;
        const i = at < 0 ? 0 : (at + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
        items[i].focus();
      }
    });
    // …and closes on a press anywhere else
    addEventListener('pointerdown', (e) => {
      if (!this._ctxOpen) return;
      const t = e.target as HTMLElement | null;
      if (t && t.closest && t.closest('.tl-selcard__ctxmenu, .tl-selcard__ctxbtn')) return;
      this._ctxOpen = false; this.paint(); this.placeSoon();
    }, true);

    // THE HEADER IS THE HANDLE — see dragStart().
    el.addEventListener('pointerdown', (e: PointerEvent) => this.dragStart(e));

    // ESC CLEARS THE SELECTION, EVERYWHERE.
    //
    // It used to close the card and deliberately KEEP the selection — the
    // selection being application state and the card only one reading of it.
    // That reasoning left the founder with a highlighted empire on the map and
    // no way to un-highlight it: "Once I click see on map theres no way to
    // un-click the highlight." The old rule is revoked by that bug. One Escape
    // now closes the card AND drops the selection, which is the only reading
    // that means the same thing on all eleven views.
    //
    // Capture phase, and stopPropagation, so Lab's global handler does not also
    // close the field notes underneath — but the two things that own Escape
    // when they are open (⌘K, the field notes) are handed it first.
    // F — ZOOM TO SELECTION, the card's crosshair from the keyboard
    addEventListener('keydown', (e) => {
      if (e.code !== 'KeyF' || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (modalOpen() || !SelStore.id) return;
      e.preventDefault();
      this.locate();
    });
    addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (modalOpen()) return;
      if (!this.open && !SelStore.id) return;
      e.stopPropagation();
      // the menu is the smallest open thing: Escape closes it first
      if (this._ctxOpen) {
        this._ctxOpen = false; this.paint(); this.placeSoon();
        (this.el?.querySelector('.tl-selcard__ctxbtn') as HTMLElement | null)?.focus();
        return;
      }
      this.hide();
      SelStore.set(null);                         // the highlight goes with it
    }, true);

    addEventListener('resize', () => { if (this.open) this.place(); });

    SelStore.subscribe(() => {
      // A NEW SELECTION ON THE MAP, with the card already open and placed,
      // keeps the card where it is (Michal, 10. 12. 2026): territories are
      // clicked in runs, and a card leaping to each patch is a moving target.
      const stay = this.view === 'map' && SelStore.id ? this.here(SelStore.id) : null;
      this.dismissed = false;                     // a NEW selection un-dismisses
      this.held = stay ? { x: stay.x, y: stay.y, id: stay.id } : null;   // …and is placed afresh, beside its mark
      const r = this._hint; this._hint = null;
      const p = this._pt; this._pt = null;
      const src = this._src; this._src = 'point';
      this.point = p;                             // …and a new selection re-points
      this.clicked = p?.label && SelStore.id ? { id: SelStore.id, label: p.label } : null;
      this.parked = src === 'search';             // …and re-decides where it goes
      if (!SelStore.id) { this.hide(); return; }
      this.show(SelStore.id, r ?? this.resolveAnchor(SelStore.id));
    });
    // The card's span strip and presence line are about the YEAR, and the year
    // now moves on its own whenever the timeline is panned (the centre-year
    // rule), so the card has to re-read itself whenever the year moves.
    //
    // ON A MICROTASK, because the line also quotes the SNAPSHOT the map settled
    // on, and the map is another subscriber of the same store. The card is
    // initialised before the renderers (boot() needs it in place before anything
    // can call SelCard.select), so it is notified first — and repainting there
    // read the map's previous snapshot: a year move to 117 left the card saying
    // "not on the map in 117 (nearest snapshot 1783)" over a map that was, by
    // then, showing Rome at 1 BCE.
    TimeStore.subscribe(() => {
      if (!this.open) return;
      queueMicrotask(() => { if (this.open) this.paint(); });
    });
    // THE BOARD IS PART OF THE CARD NOW. The Timeline disclosure draws its two
    // groups from Layers.has, so a lane arriving or leaving — this card's own
    // add, the panel's ×, a library add — has to repaint the open card the way
    // a year move does. Same microtask, same reason: other subscribers of the
    // same emit may still be mid-move. placeSoon too, because the disclosure
    // changes the card's height and a parked card measures the column below it.
    Layers.subscribe(() => {
      if (!this.open) return;
      queueMicrotask(() => { if (this.open) { this.paint(); this.placeSoon(); } });
    });
  },

  /**
   * THE ONE ENTRY POINT FOR RENDERERS. Select this id and put the card beside
   * that rect. Passing null for the id clears the selection, which is what an
   * empty-canvas click — and an empty-OCEAN click — means.
   *
   * `pt` is the exact point on the globe the user pointed at, which only the
   * map can know. It is the coordinate the card prints for a nameless patch of
   * the atlas — the one thing that says WHERE such a patch is.
   *
   * `from` says whether the reader pointed at anything at all — see SelSource.
   * It defaults to 'point', so every renderer call site is unchanged and means
   * what it always meant; only the search passes 'search'.
   */
  select(id: string | null, rect: DOMRect | null, pt: Place | null = null, from: SelSource = 'point') {
    if (id === SelStore.id) {                     // re-click: the store will not fire
      this.dismissed = false;
      this.point = pt;
      if (pt?.label && id) this.clicked = { id, label: pt.label };
      // RE-SELECTING DECIDES AGAIN. Searching up the thing you already have
      // selected has to park it, or the one case where the founder is most
      // likely to look — search, glance, search the same name again — is the
      // one case that does not obey. And it runs the other way too: clicking
      // the mark of something you had searched for IS a point, so the card
      // comes off its park and opens beside your finger.
      this.parked = from === 'search';
      this.held = null;
      if (id) this.show(id, rect ?? this.resolveAnchor(id)); else this.hide();
      return;
    }
    this._hint = rect; this._pt = pt; this._src = from;
    SelStore.set(id);
    this._hint = null; this._pt = null; this._src = 'point';
  },

  /**
   * NAVIGATE TO ANOTHER SUBJECT — the Connections rows, and the docked "All N"
   * list, which Lab routes to the same place.
   *
   * It is deliberately NOT select(). select() writes the store and stops, which
   * is right for a renderer reporting a click on something it has already
   * drawn, and wrong for the card, because the card's list is the WHOLE
   * neighbourhood of a subject and most of that neighbourhood is not on the
   * board. Clicking Confucius ▸ Daoism used to select a belief stream no lane
   * anywhere draws, and light nothing. goTo() asks Lab, which owns the layer
   * model and the ten views, to make the thing visible or to say honestly that
   * it cannot — see CardWiring.goTo.
   *
   * The select() fallback is for the window between init() and wire(), where
   * there is no board to reveal against yet; nothing can click the card there.
   */
  go(id: string) {
    const w = this.wiring;
    if (w) w.goTo(id); else this.select(id, null);
  },

  /** Lab tells the card which view is on screen — aria-current depends on it. */
  setView(v: string) {
    if (this.view === v) return;
    this.view = v;
    if (!SelStore.id || this.dismissed) { this.hide(); return; }
    // THE CARD STAYS WHERE IT WAS, AT THE SIZE IT WAS — see `held`. "When
    // clicking between views the window and the timeline shold stay exactly
    // the same" (Michal, 10. 12. 2026): read off the card itself, so a default,
    // an anchored and a dragged card are all held the same way.
    const now = this.here(SelStore.id);
    if (now) this.held = now;
    else if (this.last && this.last.id === SelStore.id) this.held = this.last;
    this.show(SelStore.id, this.resolveAnchor(SelStore.id));
  },

  /**
   * The thing moved under the card. TIMELINE re-frames the window, so the mark
   * that was at the right edge when it was clicked is at the centre a heartbeat
   * later — and a card still parked at the old anchor is now covering a piece of
   * the very context the button just went and fetched.
   */
  reanchor() {
    if (!this.open || !SelStore.id) return;
    this.anchor = this.resolveAnchor(SelStore.id);
    this.place();
  },

  /** The right edge of the docked control column, or 0 when panels float. */
  dockRight(): number {
    const st = document.getElementById('stage');
    if (!st || st.dataset.dock !== 'left') return 0;
    const col = st.querySelector('.tl-col--l') as HTMLElement | null;
    if (!col) return 0;
    const r = col.getBoundingClientRect();
    return r.width ? r.right + 8 : 0;
  },

  /**
   * EVERY PIECE OF CHROME ACTUALLY ON SCREEN, as viewport rects.
   *
   * The card sits ABOVE panels in z-order (--tl-z-pop over --tl-z-panel), so
   * anything it lands on it HIDES — and a parked card lands somewhere nobody
   * pointed at, which is exactly where a corner panel likes to live. dockRight()
   * has always refused the left dock for this reason; this is the same refusal
   * generalised, and it is measured rather than assumed.
   *
   * BY GEOMETRY, NEVER BY CORNER CLASS. Which corner Controls occupies is a
   * shell decision that has changed before and will change again — it is being
   * moved to the top-right as this lands. Reading the rects means the card is
   * correct under every one of those arrangements without knowing about any of
   * them, and gains nothing to keep in sync.
   *
   * .tl-notice IS IN THE LIST for exactly the same reason, and it is the piece
   * this card is most likely to be opened AT THE SAME MOMENT AS: the notice
   * says which lane had to be added to show the thing this card is describing,
   * so one covering the other would hide half of one gesture behind the other
   * half. It is one line at the foot of the stage; the card gives way to it the
   * same way it gives way to Controls.
   */
  panelRects(): DOMRect[] {
    const st = document.getElementById('stage'); if (!st) return [];
    const out: DOMRect[] = [];
    st.querySelectorAll<HTMLElement>('.tl-panel, .tl-notice').forEach((p) => {
      if (p.hidden) return;
      const r = p.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push(r);         // display:none measures 0
    });
    return out;
  },

  /**
   * THE PARKED CARD FOLLOWS THE COLUMN.
   *
   * place() reads the panel rects ONCE, and on a view switch it runs before the
   * new view's panel has finished laying out — Cube's Controls is 584px tall
   * with six sections, and the card was placed against a stub of it and landed
   * 76px INSIDE it. A one-shot measurement of something that is still growing is
   * not a measurement.
   *
   * So the panels are watched instead of sampled. This also buys the case the
   * one-shot version could never have handled at all: the reader collapses
   * Controls with its chevron, and the card slides up to meet it, because "the
   * next thing down the column" is a relationship, not a coordinate.
   *
   * No loop is possible — the card is not observed, only the panels, and no
   * panel's size depends on where the card is. Coalesced to one place() per
   * frame, because a panel animating its collapse fires this on every frame.
   */
  /**
   * KEEP PLACING IT WHILE THE VIEW SETTLES — a few frames, then stop.
   *
   * One extra frame is not enough and a single measurement is not either. The
   * card is shown in the same tick that React begins committing the incoming
   * view's panel, and that panel keeps growing for several frames afterwards:
   * Cube's Controls gains its FOLLOW LINEAGE chips only once the polity is
   * selected, taking it from ~470px to 584px, and a card placed against the
   * first number lands well inside the last one.
   *
   * Bounded, so it is a settle and not a poll: six frames (~100ms), cancelled
   * the moment the card closes, and re-armed from the top on the next show().
   * place() is a handful of getBoundingClientRect calls against at most a few
   * panels, so this is far cheaper than the ResizeObserver it backs up — and
   * unlike that observer it cannot be defeated by React swapping the panel node
   * out from under it, which is exactly the failure it exists to cover.
   */
  placeSoon() {
    if (this._settle) cancelAnimationFrame(this._settle);
    let n = 0;
    const tick = () => {
      if (!this.open) { this._settle = 0; return; }
      this.place();
      this._settle = ++n < 6 ? requestAnimationFrame(tick) : 0;
    };
    this._settle = requestAnimationFrame(tick);
  },

  watchPanels() {
    if (typeof ResizeObserver === 'undefined') return;     // jsdom, older Safari
    if (!this._ro) this._ro = new ResizeObserver(() => this.placeSoon());
    this._ro.disconnect();
    const st = document.getElementById('stage'); if (!st) return;
    st.querySelectorAll<HTMLElement>('.tl-panel, .tl-notice').forEach(p => this._ro!.observe(p));
  },

  resolveAnchor(id: string): DOMRect | null {
    try { return this.wiring ? this.wiring.anchorOf(id) : null; } catch { return null; }
  },

  show(id: string, rect: DOMRect | null) {
    const el = this.el; if (!el) return;
    if (this.dismissed || SUPPRESS.has(this.view) || !describe(id)) { this.hide(); return; }
    this.anchor = rect;
    this.open = true;
    el.hidden = false;
    this.paint();
    this.place();
    this.watchPanels();          // …and keep placing it as the panels settle
    // AND ONCE MORE NEXT FRAME, unconditionally. A view switch shows this card
    // in the same tick that React is still committing the incoming view's
    // panel, so the first place() can only ever measure a stub of it — Cube's
    // Controls grows from ~470px to 584px as its lineage chips arrive, and the
    // card was landing 76px inside it. The observer above catches later growth,
    // but it cannot catch a panel that reached its size before it was observed,
    // and it is watching nodes React is free to replace. One extra frame is the
    // cheap, unconditional half of the pair.
    this.placeSoon();
  },

  hide(byUser = false) {
    if (byUser) this.dismissed = true;
    this.open = false;
    // the dragged spot is KEPT — "remembers its position for the session"
    this._ro?.disconnect();      // nothing to follow while it is shut
    if (this.el) this.el.hidden = true;
  },

  /**
   * THE SNAPSHOT THE MAP WOULD DRAW. On the map view that is whatever the map
   * is actually showing; anywhere else the map is STALE — nothing syncs it
   * until you arrive — and the honest answer is the snapshot pressing MAP would
   * land you on, which is `seeOnMap()`'s own `syncToYear(TimeStore.year)`.
   * Computed here from the corpus's own eighteen snapshot years rather than
   * asked of map.ts, which this file may not import.
   */
  snapYear(): number {
    const y = TimeStore.year;
    if (this.view === 'map' && this.wiring) {
      try { const m = this.wiring.mapYear(); if (Number.isFinite(m)) return m; } catch { /* stale map */ }
    }
    if (!YEARS.length) return y;
    let best = YEARS[0], bd = Infinity;
    for (const s of YEARS) { const d = Math.abs(s - y); if (d < bd) { bd = d; best = s; } }
    return best;
  },

  /** "1783", or "1776 (nearest snapshot 1783)" — the map draws one of eighteen. */
  whenOnMap(): string {
    const y = TimeStore.year, snap = this.snapYear();
    return snap === y ? fmtYear(y) : `${fmtYear(y)} (nearest snapshot ${fmtYear(snap)})`;
  },

  /**
   * AUDIT N5 · THE PHONE SHEET'S GRIP WORKS. "Swiping up doesn't expand, down
   * doesn't close" (audit, 10. 12. 2026). Four rests: FULL (up to the top bar),
   * PEEK (half the phone, where it opens), MINI and gone. The head is the
   * handle: up goes one rest up, down one rest down, a flick the same.
   *
   * MINI (Michal, 11. 12. 2026: "on a phone, to just hide the drawer window,
   * just keep the given entity selected, but just keep it smaller. So I can
   * still scroll around"). Only the identity row is left: the picture, the
   * name, the dates, the crosshair and the ×. The selection and its ring stay;
   * a tap on the row or a drag up brings the card back. Down from MINI
   * dismisses, like the ×.
   */
  sheetStart(e: PointerEvent) {
    const el = this.el; if (!el || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const t = e.target as HTMLElement | null;
    if (!t?.closest?.('.tl-selcard__grip, .tl-selcard__head')) return;
    if (t.closest('button, a, input, select, textarea, [data-act], [data-goid], [data-lane]')) return;
    const sy = e.clientY, pid = e.pointerId, t0 = performance.now();
    const from = el.dataset.snap === 'full' ? 'full' : el.dataset.snap === 'mini' ? 'mini' : 'peek';
    const h0 = el.offsetHeight;
    let cap = Math.min(el.scrollHeight + 1, innerHeight - 52);
    let dy = 0, moving = false, hPeek = 0;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      dy = ev.clientY - sy;
      if (!moving) {
        if (Math.abs(dy) < 4) return;
        moving = true; el.dataset.drag = '';
        try { el.setPointerCapture(pid); } catch { /* gone */ }
        // up from MINI: the card's body comes back at once, held down by the
        // height it gained, so its top still follows the finger
        if (from === 'mini' && dy < 0) { delete el.dataset.snap; hPeek = el.offsetHeight; }
      }
      ev.preventDefault();
      if (hPeek) { el.style.transform = `translateY(${Math.max(0, hPeek - h0 + dy)}px)`; return; }
      // up from the compact PEEK: the full card's rows come in under the finger
      if (dy < 0 && from === 'peek' && el.dataset.snap !== 'full') { el.dataset.snap = 'full'; cap = Math.min(el.scrollHeight + 1, innerHeight - 52); }
      if (dy < 0 && from !== 'mini') { el.style.transform = ''; el.style.maxHeight = Math.min(cap, h0 - dy) + 'px'; el.style.height = el.style.maxHeight; }
      else { el.style.height = ''; el.style.maxHeight = ''; el.style.transform = `translateY(${Math.max(0, dy)}px)`; }
    };
    const settle = (snap: '' | 'full' | 'mini') => {
      // the top stays where the finger left it, then eases to its rest
      const top0 = el.getBoundingClientRect().top;
      el.style.height = ''; el.style.maxHeight = ''; el.style.transform = '';
      if (snap) el.dataset.snap = snap; else delete el.dataset.snap;
      const top1 = el.getBoundingClientRect().top;
      el.style.transform = `translateY(${top0 - top1}px)`;
      void el.offsetHeight;
      el.dataset.snapping = '';
      el.style.transform = '';
      setTimeout(() => { delete el.dataset.snapping; }, 240);
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      delete el.dataset.drag;
      try { el.releasePointerCapture(pid); } catch { /* never captured */ }
      if (!moving) {                       // a tap on MINI's row opens it again
        if (from === 'mini' && ev.type === 'pointerup') settle('');
        // a tap on the grip opens the compact card to full, and back
        else if (ev.type === 'pointerup' && t.closest('.tl-selcard__grip')) { settle(from === 'full' ? '' : 'full'); this.paint(); }
        return;
      }
      const fast = Math.abs(dy) / Math.max(1, performance.now() - t0) > 0.5;   // a flick
      const up = dy < -40 || (dy < 0 && fast), down = dy > 40 || (dy > 0 && fast);
      if (from === 'mini' && down) {
        el.style.transform = `translateY(${el.offsetHeight + 20}px)`;
        el.dataset.snapping = '';
        setTimeout(() => {
          delete el.dataset.snapping; el.style.transform = '';
          SelStore.set(null); this.hide(true);
        }, 180);
        return;
      }
      if (from === 'mini') settle(up ? '' : 'mini');
      else if (from === 'peek') settle(up ? 'full' : down ? 'mini' : '');
      else settle(down ? '' : 'full');
    };
    addEventListener('pointermove', move, { passive: false });
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  },

  /**
   * ZOOM TO SELECTION — the crosshair and F. Brings the subject back into view
   * in the view you are on, whether or not it is already there: the reader
   * who presses it is lost. Lab answers it (wiring.locate); until it does, the
   * card's own door for the view you are on does the same landing.
   */
  locate() {
    const s = describe(SelStore.id); if (!s) return;
    const w = this.wiring;
    if (w?.locate) { w.locate(s.id); return; }
    const here = this.row(s).find(d => d.current);
    if (here) this.act(here.act);
    else if (this.view === 'zoom' || this.view === 'vertical') w?.showOnTimeline(s.id);
  },

  // ── the body ──────────────────────────────────────────────────────────────
  paint() {
    const el = this.el; if (!el) return;
    const s = describe(SelStore.id);
    if (!s) { this.hide(); return; }
    // THE NAME YOU CLICKED. A map label that resolves to a differently named
    // record keeps its own name as the title and says, in one quiet line, what
    // it is shown as ("Sweden" at 1715: "as the Swedish Empire, 1611–1721").
    // AUDIT N21 · ONE NAME EVERYWHERE: the record's, as the lane, the bar and
    // search say it. A map label that differs ("France" for the Kingdom of
    // France) is a quiet meta line, not the title.
    const shownAs = this.shownAs(s);
    const title = s.name;
    el.setAttribute('aria-label', title);

    // A record derived from the map's names knows only which maps draw it — so
    // that is what it says, instead of a founding date it does not have.
    // one formatter (shared.ts): "27 BCE – 395", and an end at today reads
    // "– today" ("Ukraine 1991 – today", audit D16)
    const dates = s.onMaps ?? fmtRange(s.start, Math.max(s.start, s.end));
    const band = bandLabel(s);
    const folded = foldedInto(s.id);
    const rels = topRelations(s.id, 99);
    const present = this.presence(s);
    if (this._uiFor !== s.id) { this._uiFor = s.id; this._relAll = false; this._noteOpen = false; this._ctxOpen = false; delete el.dataset.snap; }
    // the subject's own hue, for the one tinted control (Expand): never the
    // brand red, which the audit reads as an error everywhere
    el.style.setProperty('--tl-hue', CATBY[s.cat] ? `var(--tl-cat-${s.cat})` : 'var(--tl-ink-3)');

    // ── head: identity, then where it lives ─────────────────────────────────
    // The owner: "make this draggeable better looking more modern". So the head
    // is the drag handle and reads like one: a pill grip on top, then the 40px
    // picture, the name (two lines at most) and ONE quiet line of dates and
    // length, with the round × beside them. Under it the category as a small
    // chip — the card's ONE data hue, its legend key back to the mark you
    // clicked — and the place path in quiet ink. No mono uppercase kicker.
    //
    // THE PICTURE LEADS THE IDENTITY BLOCK. Founder: "these dialogs could be
    // made way better visually. They could use some simple icon or image when
    // possible?" A fixed square — the kind's glyph now, a Wikipedia thumbnail
    // laid over it if one arrives (mountThumb) — so the late image changes
    // nothing's position.
    // ROUND 2 · D — one level each, no boxes (Michal, 10. 12. 2026: "this is
    // still unmodern or not good enough visual hierarchy"). Header; one context
    // line in place of the chip, the breadcrumb and the lane box; the note;
    // the Inside row; the views you are NOT in; Related. Every fact once.
    const dot = CATBY[s.cat] ? ` style="--tl-dot: var(--tl-cat-${s.cat})"` : '';
    const len = s.onMaps ? '' : lengthOf(s.start, s.end);
    const lane = this.laneFor(s);
    // the lane contexts, on every view: off the Timeline a pick lands you there
    const ctxs: LaneCtx[] = lane ? contextsOf(s.id) : [];
    const pick = ctxs.some(c => c.lane !== lane);      // something else to choose
    if (!pick) this._ctxOpen = false;
    const where = lane ? (lane === ownLaneId(s.id) ? 'Own lane' : this.placePath(s)) : band;
    // ROUND 3 · HIERARCHY — "too many styles, indentations" (owner, 10. 12.
    // 2026). Every quiet fact is ONE meta style in the identity column, under
    // the dates and the place: "Shown as …", "Part of …", the map's presence
    // line, a folded founding. Below the head, one left edge: the note, Expand,
    // the views, Related.
    const meta =
      (shownAs ? `<div class="tl-selcard__present" data-as="">${esc(shownAs.line)}</div>` : '') +
      // A COLONY'S RULER, never its dates: "Part of the Portuguese Empire", the
      // ruler's name a link that selects it.
      (s.partOf && s.partOf.name ? `<div class="tl-selcard__present" data-part="">${esc(s.partOf.rel)} ${theFor(s.partOf.name)}` +
        (s.partOf.id ? `<a href="#" data-goid="${attr(s.partOf.id)}">${esc(s.partOf.name)}</a>` : esc(s.partOf.name)) + `</div>` : '') +
      (present ? `<div class="tl-selcard__present">${esc(present)}</div>` : '') +
      // A founding or dissolution event fold.ts swallowed into this spread.
      folded.map(f => `<div class="tl-selcard__present" data-fold="">${esc(roleWord(FOLD[f].role))}: ` +
        `${esc(f)}, <time>${esc(fmtYear(foldYear(f)))}</time></div>`).join('');
    let html =
      `<div class="tl-selcard__grip" aria-hidden="true" title="Drag to move"></div>` +
      `<div class="tl-selcard__head">` +
      `<div class="tl-selcard__id">` +
      `<div class="tl-selcard__media" data-glyph="${glyphKey(s)}" aria-hidden="true">${glyphFor(s)}</div>` +
      `<div class="tl-selcard__idtext">` +
      `<h3 class="tl-selcard__name">${esc(title)}</h3>` +
      // THE SUBJECT'S DATES, and only the subject's — never TimeStore.year.
      `<div class="tl-selcard__ends" data-kind="${s.end === s.start ? 'moment' : 'span'}">` +
      `${esc(dates)}${len ? `${SEP}${esc(len)}` : ''}</div>` +
      meta +
      `</div>` +                                        // /idtext
      // ZOOM TO SELECTION (Michal, 11. 12. 2026: "something like zoom into
      // view … so that when I get lost I can get to the currently selected
      // entity"). The canvas tools' name for it, the maps' crosshair for it,
      // and F, the 3D tools' "frame selected". It lives beside the × so the
      // phone's collapsed card still has it.
      `<button type="button" class="tl-selcard__x tl-selcard__loc" data-act="locate" aria-label="Zoom to ${attr(title)}" title="Zoom to selection  F">` +
      `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">` +
      `<circle cx="8" cy="8" r="4.25"/><path d="M8 1.5v2.5M8 12v2.5M1.5 8h2.5M12 8h2.5"/></svg></button>` +
      `<button type="button" class="tl-selcard__x" data-act="close" aria-label="Close" title="Close  Esc">` +
      `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">` +
      `<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg></button>` +
      `</div>` +                                        // /id
      // THE CONTEXT SITS UNDER THE IDENTITY, FULL WIDTH (Michal, 11. 12. 2026:
      // "a badge with dropdown and fullwidth? would make it possible to make
      // icon+name+secondary nicely aligned and the context shown under"). The
      // picture, the name and its dates stay one tight block; the place is its
      // own row on the card's edge: a one-line badge, the chevron on its right end.
      // ── context: domain dot, domain, then where it lives ──
      // With a place on the board, the place is the line and the domain is the
      // dot (named in its tooltip and to a screen reader). No place: the domain
      // is the line.
      // ONE BADGE ON EVERY VIEW, dressed like the view buttons: a picker when there
      // is another lane to choose (off the Timeline a pick lands there), else the
      // same badge without the chevron.
      `<div class="tl-selcard__ctx"${dot}>` +
      (pick
        ? `<button type="button" class="tl-selcard__ctxbtn" data-act="ctxmenu" aria-haspopup="menu" aria-expanded="${this._ctxOpen}"` +
          ` title="Where to see it on the Timeline">`
        : `<div class="tl-selcard__ctxbtn">`) +
      `<span class="tl-selcard__dot" aria-hidden="true" title="${attr(catLabel(s))}"></span>` +
      `<span class="tl-selcard__ctxtext">` +
      `<span class="tl-selcard__cat${where ? ' tl-sr' : ''}" title="${attr(typeLabel(s))}">${esc(catLabel(s))}${where ? ', ' : ''}</span>` +
      (where ? steps(where) : '') + `</span>` +
      (pick
        ? `<svg class="tl-selcard__ctxchev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2.5 3.75L5 6.25l2.5-2.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`
        : `</div>`) +
      `</div>` +
      (pick && lane && this._ctxOpen ? this.ctxMenu(s, ctxs, lane) : '') +
      `</div>`;                                         // /head

    // ── the note: four lines, then "More" — the body, the card's one prose ──
    // A missing or one-fact note is followed by the lead of the subject's Wikipedia
    // article once it has arrived (mountThumb asks); our own words still come first.
    const wiki = wantsWikiText(s) ? wikiKnown(s.id) : null;
    const wikiHtml = wiki && wiki.extract ? wikiBlock(wiki) : '';
    if (s.note) {
      html += `<div class="tl-selcard__body">`;
      const long = s.note.length > 170;
      html += `<div class="tl-selcard__notebox"${long && !this._noteOpen ? ' data-clamp' : ''}>` +
        `<p class="tl-selcard__note">${esc(s.note.charAt(0).toUpperCase() + s.note.slice(1))}</p>` +
        (long ? `<button type="button" class="tl-selcard__more" data-act="more">${this._noteOpen ? 'Less' : 'More'}</button>` : '') +
        `</div>${wikiHtml}</div>`;                      // /notebox /body
    } else if (wikiHtml) html += `<div class="tl-selcard__body">${wikiHtml}</div>`;

    // ── INSIDE: what the block is made of, opened as a pocket on the Timeline —
    //    "Inside · 4 lands · 9 rulers · 9 events". inside.ts builds, wires and syncs it.
    html += insideRow(s.id, this.view);

    // ── actions: only the views you are not in ──
    // AUDIT D15 · ONE ROW ON EVERY CARD: Timeline, Map, Flow — the top bar's
    // order (Michal, 11. 12. 2026: "the order of these should be the same as
    // menu") — and always three — the view you are on reads pressed, a door this
    // subject has no room behind reads off with its reason. Events and people
    // had no row at all; a map territory had one full-width button.
    const row = this.row(s);
    {
      html += `<div class="tl-selcard__go tl-selcard__acts">`;      // __go: keepH() measures it
      for (const d of row) {
        const state = d.current ? ' aria-current="true" disabled' : d.off ? ' disabled' : '';
        html += `<button type="button" class="tl-selcard__open"${state} data-act="${d.act}" title="${attr(d.title)}"` +
          ` aria-label="Open in ${attr(d.label)}${d.mode ? `, ${attr(d.mode)}` : ''}">${VIEW_ICON[d.act] ?? ''}<span>${esc(d.label)}</span>` +
          (d.mode ? `<span class="tl-selcard__open-m">${esc(d.mode)}</span>` : '') + `</button>`;
      }
      // the phone's compact card opens with this (selcard.css hides it on desktop)
      const full = el.dataset.snap === 'full';
      html += `<button type="button" class="tl-selcard__sheetmore" data-act="sheet" aria-expanded="${full}"` +
        ` aria-label="${full ? 'Show less' : 'Show more'}" title="${full ? 'Show less' : 'Show more'}">` +
        `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${full ? 'M4.5 6.5 8 10l3.5-3.5' : 'M4.5 9.5 8 6l3.5 3.5'}"/></svg></button>`;
      html += `</div>`;
    }

    // ── related: names and when, at most five ──
    // The index is undirected, so no kind word ("part of" which way?); the
    // counterpart's own date, with its era, is the one fact that always reads
    // right. Rows stay ranked by weight. Nothing curated → no section.
    if (rels.length) {
      const shown = this._relAll ? rels : rels.slice(0, 5);
      html += `<div class="tl-selcard__rels">` +
        `<div class="tl-selcard__relshd"><span class="tl-selcard__section">Related</span></div>` +
        `<ul class="tl-selcard__rellist">`;
      for (const r of shown) {
        const d = relDir.get(r.id);
        const when = d && Number.isFinite(d.start) ? fmtYear(d.start) : '';
        html += `<li><button type="button" class="tl-selcard__rel" data-goid="${attr(r.id)}">` +
          `<span class="tl-selcard__rel-n">${esc(r.name)}</span>` +
          (when ? `<span class="tl-selcard__rel-k">${esc(when)}</span>` : '') +
          `</button></li>`;
      }
      html += `</ul>`;
      if (rels.length > 5 && !this._relAll) {
        html += `<button type="button" class="tl-selcard__all" data-act="relall">Show all ${rels.length}</button>`;
      }
      html += `</div>`;
    }

    // paint() runs on every year move: keep the keyboard where it was in the menu
    const fx = (document.activeElement as HTMLElement | null)?.closest?.('#selCard [data-ctx], #selCard .tl-selcard__ctxbtn') as HTMLElement | null;
    const fKey = fx ? (fx.dataset.ctx ?? 'btn') : null;
    el.innerHTML = html;
    if (fKey !== null) {
      const back = fKey === 'btn' ? el.querySelector('.tl-selcard__ctxbtn') : el.querySelector(`[data-ctx="${fKey}"]`);
      (back as HTMLElement | null)?.focus();
    }
    this.mountThumb(s);
  },

  /**
   * WHERE IT LIVES ON THE BOARD, as a path: "Culture › Music", "Europe › States
   * & empires". The lane is the one the Timeline cell would land it in (the
   * reader's pick, else the plan's), the group is whatever folds that lane on
   * the board, and the lane's own "Region · Facet" name splits into steps.
   * Null when no lane can draw it — the band label stands in for those.
   */
  /** The lane the context line names: the reader's pick, else the one drawing it, else its first. */
  laneFor(s: Subject): string | null {
    if (s.minimal) return null;
    let lane = pickedLane(s.id);
    if (!lane || !Layers.has(lane)) lane = planReveal(s.id).layer;
    if (!lane) lane = lanesOf(s.id)[0]?.id ?? null;
    return lane;
  },

  /** THE CONTEXT MENU: the lanes it can be seen in (the usual one first, the current
   *  one ticked), then, after a rule, the one action — pin it to its own lane, or
   *  unpin it when that is where it is. Places are choices; the action reads as a verb. */
  ctxMenu(s: Subject, ctxs: LaneCtx[], lane: string): string {
    const TICK = `<svg class="tl-selcard__ctxtick" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.2l2.3 2.3 4.7-5"/></svg>`;
    const PIN = `<svg class="tl-selcard__ctxicon" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 2.5h4M7 2.5v3.5L4.5 9.5h7L9 6V2.5M8 9.5v4"/></svg>`;
    const UNPIN = `<svg class="tl-selcard__ctxicon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>`;
    let html = `<div class="tl-selcard__ctxmenu" role="menu" aria-label="${attr('Where to see ' + s.name)}">`;
    let own = -1;
    ctxs.forEach((c, i) => {
      if (c.kind === 'own') { own = i; return; }
      html += `<button type="button" class="tl-selcard__ctxitem" role="menuitemradio" aria-checked="${c.lane === lane}" data-ctx="${i}">` +
        TICK + `<span class="tl-selcard__ctxname">${steps(c.name)}</span></button>`;
    });
    if (own >= 0) {
      const c = ctxs[own], pinned = c.lane === lane;
      // unpinning needs somewhere to go back to: the usual place
      const back = ctxs.findIndex(x => x.kind !== 'own');
      if (!pinned || back >= 0) {
        html += `<div class="tl-selcard__ctxrule" role="separator"></div>` +
          `<button type="button" class="tl-selcard__ctxitem" role="menuitem" ${pinned ? `data-unpin="${back}"` : `data-ctx="${own}"`}>` +
          (pinned ? UNPIN : PIN) +
          `<span class="tl-selcard__ctxname">${pinned ? 'Remove its own lane' : Layers.has(c.lane) ? 'Move into its own lane' : 'Pin to its own lane at the top'}</span></button>`;
      }
    }
    return html + `</div>`;
  },
  /** Unpin: land it back in its usual lane, then take its own lane off the board. */
  unpinCtx(back: number, kbd = false) {
    const s = describe(SelStore.id); if (!s) return;
    const own = ownLaneId(s.id);
    this.pickCtx(back, kbd);
    // a minted or temporary lane goes; a lane the reader put on the board stays
    if (Layers.has(own) && (isOwnLane(own) || Layers.temp.get(own) === 'add')) Layers.remove(own);
  },
  /** A pick from the context menu: Lab lands it there; the line follows the pick. */
  pickCtx(i: number, kbd = false) {
    const s = describe(SelStore.id); if (!s) return;
    const c = contextsOf(s.id)[i]; if (!c) return;
    this._ctxOpen = false;
    if (this.wiring?.landIn) this.wiring.landIn(s.id, c);
    else { pickLane(s.id, c.lane); this.wiring?.showOnTimeline(s.id); }
    this.paint(); this.placeSoon();
    // the keyboard goes back to the line; a pointer pick leaves no focus behind
    if (kbd) (this.el?.querySelector('.tl-selcard__ctxbtn') as HTMLElement | null)?.focus();
    else (document.activeElement as HTMLElement | null)?.blur?.();
  },

  placePath(s: Subject): string | null {
    const lane = this.laneFor(s);
    if (!lane) return null;
    const name = layerDef(lane)?.name; if (!name) return null;
    const steps = name.split(' · ').map(t => t.trim()).filter(Boolean);
    const g = Layers.groupOf(lane);
    if (g && g.name && g.name !== steps[0]) steps.unshift(g.name);
    return steps.join(' · ');
  },

  /**
   * LAY THE PICTURE OVER THE GLYPH, if there is one. Called after every paint,
   * and paint runs on every year move — so a known thumbnail is put back
   * INSTANTLY (no fade, it was already there a frame ago), and only the first
   * arrival fades in. A miss of any kind leaves the glyph, which never left.
   */
  mountThumb(s: Subject) {
    if (s.minimal) return;
    const id = s.id;
    const put = (url: string | null) => {
      if (!url || !this.open || SelStore.id !== id) return;
      const box = this.el?.querySelector('.tl-selcard__media') as HTMLElement | null;
      if (!box || box.querySelector('img')) return;
      const img = new Image();
      img.className = 'tl-selcard__img';
      img.alt = '';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => {
        wikiThumbFailed(id); img.remove(); box.removeAttribute('data-img');
      }, { once: true });
      img.src = url;
      box.appendChild(img);
      // NO ENTRANCE (owner, 11. 12. 2026: "the initial animation of the image
      // of the window is useless"). The 44px slot is taken the moment we know
      // there is a picture, so the title never slides, and the picture simply
      // appears in it when it has loaded: no grow, no fade.
      img.dataset.instant = ''; box.dataset.img = '';
      if (img.complete && img.naturalWidth) img.dataset.on = '';
      else img.addEventListener('load', () => { img.dataset.on = ''; }, { once: true });
    };
    const known = wikiKnown(id);
    if (known !== undefined) { put(known?.thumb ?? null); return; }
    // One answer feeds both the picture and the text; the text arriving repaints.
    void wikiFor(s).then(info => {
      put(info?.thumb ?? null);
      if (info?.extract && wantsWikiText(s) && this.open && SelStore.id === id && !this.el?.querySelector('.tl-selcard__wiki')) { this.paint(); this.placeSoon(); }
    });
  },

  /**
   * THE DESTINATION GROUP. Built as [timeline, flow, map, cube, beliefs,
   * connections] and only ever FILTERED — never sorted, never re-ordered. If
   * Map is missing, Cube does not slide left into its slot; the group just gets
   * shorter and Timeline is still the first cell. Reordering by relevance makes
   * each card individually optimal and the set of cards unlearnable.
   */
  dests(s: Subject): Dest[] {
    const out: Dest[] = [];

    // TIMELINE — for everything the timeline could ever draw, which is all but
    // one kind of subject. A bare border feature has no span of its own worth
    // framing (its dates ARE one snapshot's stratum); everything else in the
    // corpus reaches it — a belief stream included, now that factsOf resolves
    // one to its curated lane (Religion, Political ideologies). "We know from
    // when it started and can draw a Lane of Religions!"
    //
    // NEVER IS NOT RENDERED. A subject whose lane is merely absent or
    // under-detailed is NOT NOW — pressing this adds it (see act('persp')), so
    // the cell stays live. `never` is left for the genuinely laneless, and a
    // dead cell is DROPPED rather than hatched: hatching printed a permanently
    // dead control whose only explanation was a title attribute and a screen-
    // reader span, on the one card where the row is otherwise all live.
    // (Without the guard this framed five thousand empty years, which is the
    // phantom zoom the search box was fixed for.)
    if (!s.minimal && planReveal(s.id).need !== 'never') {
      const [a0, a1] = perspectiveSpan(s);
      const deep = fmtBig(a0) !== fmtY(a0);            // beyond 20,000 years
      out.push({
        act: 'persp', label: 'Timeline',
        title: deep
          ? `Frame the timeline on the ${a1 - a0} years around it`
          : `Frame the timeline on ${fmtRange(a0, a1, { ongoing: false })} — what else was going on`,
      });
    }

    // FLOW — SECOND, because the row runs TIME then SPACE. Timeline and Flow
    // are the two projections onto a year axis (a bar on the line; a ribbon
    // whose thickness is weight); Map is the projection onto the ground; Cube
    // fuses the two. Splitting the pair around the two spatial views would put
    // the row's one real adjacency — the same span, drawn flat then drawn
    // thick — at opposite ends of the strip. It is also the increasing-
    // dimension reading the row already had: a line, a line with thickness, a
    // surface, a solid. The founder's own words put it in the same place:
    // "Timeline / Map / Cube — i am missing Flow here".
    //
    // This is the group's fixed order changing ONCE, deliberately, as a new
    // destination is added. It is not the per-card reordering the header
    // forbids: [timeline, flow, map, cube] is now the order on EVERY card, and
    // a card without a polity still shows Timeline alone in the first slot.
    // A polity the flow corpus does not carry has nothing behind this door at
    // any year, any pan, any region, and nothing the reader can do changes
    // that — so the cell is not rendered, by the same rule as Timeline above.
    // (A polity whose REGION chip is merely switched off is the other case
    // entirely: genuinely "not now", recoverable by the click itself, so the
    // wiring travels there and the cell is live. Nothing transient is hidden,
    // and nothing permanent is hatched.)
    if (!s.minimal && s.polity && isRibbon(s.polity)) {
      out.push({
        act: 'flow', label: 'Flow',
        title: 'Follow its ribbon through the flow of empires — how its weight rose and fell against every other power',
      });
    }

    // MAP — only for something that HAS a territory the atlas actually draws.
    //
    // THE ONE SURVIVING HATCH, and the only door on this card that is shut on
    // something a reader can wait out. The atlas is fetched lazily and can
    // fail; the territory is still in the corpus, and the next ensureAtlas()
    // may well bring it back — so the cell is rendered SHUT with the reason on
    // it. A polity drawn in none of the eighteen snapshots is the other case:
    // nothing opens that door, ever, so no cell is drawn for it at all.
    //
    // Neither of those is the ordinary case. Standing in the wrong century for
    // a polity is not a shut door — the click TRAVELS to the snapshot the thing
    // is actually drawn in (see act('map')), which is what keeps the map
    // reachable across 5,000 years and 18 snapshots.
    if (!s.minimal && s.polity) {
      const down = atlasState() === 'failed';
      const first = down ? null : firstMapYear(s.polity);
      if (down || first !== null) {
        const shown = down ? 0 : territoryAt(s.polity, this.snapYear()).size;
        out.push({
          act: 'map', label: 'Map',
          title: down
            ? `The atlas could not be loaded — the map is unavailable`
            : shown
              ? 'Highlight its territory on the map, at the year you are already on'
              : `Not drawn at ${this.whenOnMap()} — go to ${fmtYear(first as number)}, where its borders first appear`,
          off: down,
        });
      }
    }

    // CUBE — never disabled by the year: it traces the whole life as a solid.
    if (!s.minimal && s.polity) {
      out.push({ act: 'cube', label: 'Cube', title: 'Trace its territory through time as a solid' });
    }

    /* BELIEFS — for a belief stream, and there is no shut version of this door.
       The founder, twice: "Remove the 'Show in Beliefs' - instead the card
       should be able to reach ALL the views."

       THE TEST IS WHAT THE THING IS, which for once is the whole of the
       question. Flow has to ask whether a polity carries a weight curve and Map
       has to ask whether any of eighteen snapshots draws it, because those
       views draw a SUBSET of what they are handed. Braid draws the belief
       corpus entire — both systems, every stream in it — and describe() only
       ever answers type 'belief' for an id it found in that corpus. So a
       subject that is a stream is a subject braid draws, and the cell is live
       whenever it is offered at all. That is the same shape as `s.polity` for
       Flow/Map/Cube and relCount for Connections: a fact about the subject,
       read here, with no renderer imported to answer it.

       WHICH SYSTEM IS SHOWING IS NOT THIS CELL'S PROBLEM. It is a transient —
       recoverable by the click itself, because the wiring presses braid's own
       preset on the way in — and nothing transient is ever hatched in this row.

       The slot is after Cube and before Connections: the four cells above are
       the projections that draw the SUBJECT (a line, a line with thickness, a
       surface, a solid — and now a stream), and Connections, which draws its
       LINKS, stays last. */
    if (!s.minimal && s.type === 'belief') {
      out.push({
        act: 'braid', label: 'Flow', mode: beliefMode(s.id),
        title: 'Follow it as a river of ideas — where it forked, and what it ran alongside',
      });
    }

    // CONNECTIONS — for anything the relation corpus actually links. The
    // founder, with Leonardo open IN Connections: "I should be able to see
    // Connections are in active state and an option to view him in Timeline.
    // Now he just shows Timeline button in non-active state." He was standing
    // in a view the row did not contain, so the row could not say "you are
    // here" and the one cell it did show looked inert.
    //
    // The test is the CORPUS, not the renderer — this file imports none.
    // relCount is the same count the card already prints over the connections
    // list, so a card that shows relations can always reach the view that draws
    // them, and one with none never offers an empty room. Leonardo has two.
    if (!s.minimal && SelStore.id && relCount(SelStore.id) > 0) {
      out.push({ act: 'conn', label: 'Connections', title: 'See what it is linked to, and how strongly' });
    }

    // ONE SIGNAL, ONE MEANING: the inverted cell is the view you are standing
    // on, and nothing else. Timeline is not specially styled — it just keeps
    // the first slot. So exactly one cell is ever inverted, and on a view that
    // is not a destination at all (Flow, Braid, …) none of them is.
    for (const d of out) {
      // BELIEFS IS TWO VIEWS NOW. The Flow group's seg split into Empires ·
      // Beliefs · Ideologies, so one destination lands on whichever of the two
      // belief views holds this stream — Lab.tsx routes it by corpus, not by
      // chip. LANDS_ON is a static id-to-view map and cannot express "either",
      // so the Beliefs cell asks the pair. Without this it never inverted on
      // Ideologies: routing was right, but the row would not say "you are here"
      // for a view you were plainly standing on.
      d.current = d.act === 'braid'
        ? (this.view === 'braid' || this.view === 'ideology')
        : LANDS_ON[d.act] === this.view;
    }
    return out.filter(d => !HIDDEN_DESTS.has(d.act));
  },

  /**
   * THE TIMELINE DISCLOSURE — the lanes this subject belongs to, opened under
   * the destination strip. "The moment we have him open in Timeline we should
   * see an expanded view to specify which lanes in the Timeline it is a part
   * of. Just show their names, nothing else, no other explanations."
   *
   * ONLY UNDER TIMELINE — it renders exactly while the TIMELINE cell is the
   * current view. A lane is a timeline concept; on Map or Beliefs the block is
   * not there at all. Pressing the cell still means "go to Timeline" (it
   * frames and scrolls, exactly as shipped); arriving there is what opens the
   * list, so the disclosure costs no second affordance and no second tap.
   *
   * ROWS, NOT PILLS, in factsOf's rank: what is on your board first, then
   * "Add new lane" over what is not, a plus per row. No counts, no reasons,
   * no custom-lane row, and no Undo — removing a lane in the panel is the
   * undo. Exactly ONE row is ever marked, and it means THE LANE YOU ARE
   * SEEING IT IN: the reader's own pick while its lane is on the board,
   * otherwise the lane that is actually drawing the mark (planReveal's
   * `ready`), otherwise nothing — which is the truth for a subject no lane on
   * the board draws. The mark speaks the switcher's active idiom, one level
   * down from the tabs it quotes (selcard.css §06b); the accent stays spent
   * on time alone.
   */
  /** The card's one row: Timeline, Map, Flow (the top bar's order) — live, current or off. */
  row(s: Subject): Dest[] {
    const ds = this.dests(s);
    const pick = (acts: string[]) => ds.find(d => acts.includes(d.act));
    const yr = Math.round(s.start);
    const tl: Dest = pick(['persp']) ?? { act: 'persp', label: 'Timeline', title: 'Not drawn on the timeline', off: true };
    const fl: Dest = pick(['flow', 'braid']) ?? {
      act: 'flow', label: 'Flow', off: true,
      title: s.polity ? 'It carries no weight curve, so Flow has no ribbon for it' : 'Flow draws states, beliefs and ideologies — not this',
    };
    let mp = pick(['map']);
    if (!mp && !s.polity && !s.minimal && Number.isFinite(yr)) {
      // No territory of its own: the map can still show the world it happened
      // in — the snapshot nearest its year.
      mp = { act: 'map', label: 'Map', title: `See the world's borders nearest ${fmtYear(yr)}` };
      mp.current = this.view === 'map';
    }
    if (!mp) mp = { act: 'map', label: 'Map', title: s.minimal ? 'You are looking at it on the map' : 'Not drawn on any of our maps', off: true, current: s.minimal && this.view === 'map' };
    return [tl, mp, fl];
  },

  laneList(s: Subject, dests: Dest[]): string {
    const tl = dests.find(d => d.act === 'persp');
    if (!tl || !tl.current) return '';
    const lanes = lanesOf(s.id);
    if (!lanes.length) return '';
    const on = lanes.filter(l => Layers.has(l.id));
    const off = lanes.filter(l => !Layers.has(l.id));
    const pick = pickedLane(s.id);
    let mark: string | null = pick && on.some(l => l.id === pick) ? pick : null;
    if (!mark) { const p = planReveal(s.id); if (p.need === 'ready') mark = p.layer; }

    let html = `<div class="tl-selcard__lanes" role="group" aria-label="Timeline lanes">`;
    for (const l of on) {
      html += `<button type="button" class="tl-selcard__lane" data-lane="${attr(l.id)}"` +
        (l.id === mark ? ` aria-current="true"` : '') + `>` +
        `<span class="tl-selcard__lane-n">${esc(l.name)}</span></button>`;
    }
    if (off.length) {
      // The heading names the list of lanes you could add — not a create
      // action. There is no custom-lane row.
      html += `<div class="tl-selcard__laneshd">Add new lane</div>`;
      for (const l of off) {
        html += `<button type="button" class="tl-selcard__lane tl-selcard__lane--add" ` +
          `data-lane="${attr(l.id)}" aria-label="${attr('Add ' + l.name)}">` +
          `<span class="tl-selcard__lane-n">${esc(l.name)}</span>` +
          `<span class="tl-selcard__lane-plus" aria-hidden="true">+</span></button>`;
      }
    }
    return html + `</div>`;
  },

  /**
   * WHAT THE MAP IS ACTUALLY DRAWING — a measurement, never a warning.
   *
   * This used to also print the DISTANCE from the year you are standing on to
   * the subject's span ("ended 30 yrs before 1851"). The founder cut it, and he
   * was right: both dates and the current year are already on the line directly
   * above, so the sentence was arithmetic the reader had already done.
   *
   * What is left is the one fact the dates cannot give you. The map draws one
   * of eighteen atlas snapshots, so whether anything of this polity is on
   * screen — and at which snapshot — is not derivable from anything else on the
   * card. An absence there is DATA, not an error: Rome not being on the 1783
   * map is the most ordinary fact in the corpus, so it gets no box, no tint, no
   * icon and no accent. Mono, because it is a measurement.
   *
   * The other survivor is the coordinate of a bare border feature, which is the
   * only statement anywhere of WHERE a nameless patch of the atlas is. A
   * coordinate is not a name, so it lives here with the other measurements
   * rather than in the title.
   */
  /**
   * The map label the reader clicked, when it resolved to a record of another
   * name — "Rome" at 323 BCE is the Roman Republic, "Sweden" at 1715 the
   * Swedish Empire. Null when the names agree (case, accents and dashes aside)
   * or the selection did not come from a map label.
   */
  /** The title this selection wears on every surface (card, map's Reading line). */
  titleFor(s: Subject): string {
    return s.name;
  },

  shownAs(s: Subject): { label: string; line: string } | null {
    const raw = (this.point?.label ?? (this.clicked?.id === s.id ? this.clicked.label : ''))?.trim();
    if (!raw || s.type !== 'polity' || s.minimal) return null;
    // an index-style atlas name ("Tanzania, United Republic of") is never a title
    const m = /^(.+?),\s*(.+\bof)$/.exec(raw);
    const label = m ? `${m[2]} ${m[1]}` : raw;
    const k = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!k(label) || k(label) === k(s.name)) return null;
    // The title is the record's name (N21); the label the map drew is the aside.
    return { label, line: `On the map as ${label}` };
  },

  presence(s: Subject): string | null {
    if (s.minimal) {
      const p = this.point ?? s.place;
      return p ? `${Math.abs(p.lat).toFixed(2)}°${p.lat >= 0 ? 'N' : 'S'} · ${Math.abs(p.lon).toFixed(2)}°${p.lon >= 0 ? 'E' : 'W'}` : null;
    }
    if (s.polity && this.view === 'map') {
      const n = territoryAt(s.polity, this.snapYear()).size;
      const when = this.whenOnMap();
      return n ? `${n} ${n === 1 ? 'territory' : 'territories'} shown at ${when}`
        : `not on the map at ${when}`;
    }
    return null;
  },

  // ── the actions ───────────────────────────────────────────────────────────
  act(a: string) {
    const s = describe(SelStore.id); if (!s) return;
    const w = this.wiring;
    switch (a) {
      // THE × MEANS THE SAME THING AS ESCAPE. It used to hide the card and
      // LEAVE the selection in the store, so the highlight went on burning with
      // its explanation gone — the founder hit this from two directions on the
      // same day: "In Cube clicking X on card should be the same as getting rid
      // of highlight in map - should clean the map", and, of Flow, "If you dont
      // want it highlighted you should just close it via cross, then you can
      // hover as you like". Both describe a × that clears. The card is one
      // reading of the selection, but it is the only reading that carries a
      // dismiss control, so dismissing it has to mean dismissing the thing.
      case 'close': SelStore.set(null); this.hide(true); break;
      case 'locate': this.locate(); break;
      case 'sheet': {
        const el = this.el; if (!el) break;
        if (el.dataset.snap === 'full') delete el.dataset.snap; else el.dataset.snap = 'full';
        this.paint(); this.placeSoon();
        (el.querySelector('.tl-selcard__sheetmore') as HTMLElement | null)?.focus({ focusVisible: false } as FocusOptions);
        break;
      }
      case 'more': this._noteOpen = !this._noteOpen; this.paint(); this.placeSoon(); break;
      case 'relall': this._relAll = true; this.paint(); this.placeSoon(); break;
      case 'ctxmenu': {
        this._ctxOpen = !this._ctxOpen;
        this.paint(); this.placeSoon();
        const el = this.el;
        // focus moves into the menu (so the arrows walk it); the ring shows only
        // for keyboard focus — selcard.css :focus-visible
        if (this._ctxOpen && el) {
          const it = (el.querySelector('.tl-selcard__ctxitem[aria-checked="true"]') || el.querySelector('.tl-selcard__ctxitem')) as HTMLElement | null;
          it?.focus(this._kbdClick ? undefined : ({ focusVisible: false } as FocusOptions));
        }
        break;
      }
      case 'lane': {
        const lane = this.laneFor(s);
        if (!lane) break;
        pickLane(s.id, lane);
        if (w?.showLane) w.showLane(s.id, lane); else w?.showOnTimeline(s.id);
        break;
      }
      // THE SAME VERB AS A CONNECTIONS ROW. It used to hand over a SPAN, which
      // framed two numbers whether or not any lane drew anything between them —
      // "Make sure its impossible to zoom in on something that does not exist"
      // held for the search box and not for this cell. Now it hands over the
      // ID, and the reveal is earned before the frame. (The cell is hatched
      // outright for a subject no lane can ever draw; see dests().)
      case 'persp': w?.showOnTimeline(s.id); break;
      // IF IT IS NOT HERE, GO WHERE IT IS. Standing outside a polity's span —
      // or on one of the 5,000 years between two of the 18 atlas snapshots —
      // used to leave this cell hatched and the map unreachable. It now travels
      // to the first snapshot the thing is actually drawn in, so the click
      // always ends with the territory on screen rather than with an explanation
      // of why it is not. When it IS drawn here, the year does not move at all.
      case 'map': {
        if (!s.polity) { w?.seeOnMap(Math.round(s.start)); break; }   // the world it happened in
        const here = s.polity ? territoryAt(s.polity, this.snapYear()).size : 0;
        const first = here ? null : firstMapYear(s.polity);
        w?.seeOnMap(first ?? undefined);
        break;
      }
      // No year, no framing: the ribbon is lit along its whole length and Flow
      // already spans the corpus. All this has to do is get you there with the
      // region showing — see showInFlow's contract.
      case 'flow': if (s.polity) w?.showInFlow(s.polity); break;
      case 'cube': if (s.polity) w?.traceInCube(s.polity); break;
      // The system it belongs to may not be the one on the canvas, so this
      // hands over the ID and lets the wiring press braid's own preset — the
      // same shape as 'flow' turning a hidden region back on.
      case 'braid': w?.showInBeliefs(s.id); break;
      case 'conn': if (SelStore.id) w?.showInConnections(SelStore.id); break;
    }
  },

  /**
   * A ROW IN THE TIMELINE DISCLOSURE. Choosing an on-board lane moves the
   * mark — pickLane() makes planReveal answer for that lane from now on, so
   * the next press of TIMELINE lands the subject in it. Choosing one under
   * "Add new lane" adds it through Layers.add — the SAME route the library
   * uses, so Lab's arrival announcer fires the same notice and the same panel
   * flash, and this file stays free of chrome — and the fresh lane is marked.
   * The repaint arrives through the Layers subscription in init(); only the
   * board-untouched case repaints here.
   */
  chooseLane(laneId: string) {
    const id = SelStore.id; if (!id) return;
    pickLane(id, laneId);
    if (!Layers.has(laneId)) Layers.add(laneId);
    // on the board but folded inside a group: open it there for now, the
    // landing's way (Keep / ✕ in its row) — otherwise the pick draws nothing
    else if (!Layers.visible(laneId)) reveal(planReveal(id));
    else { this.paint(); this.placeSoon(); }
  },

  // ── dragging ──────────────────────────────────────────────────────────────
  /**
   * DRAG BY THE HEADER. Founder: "Would be great to be able to drag around the
   * [card] window and make it all a bit smaller."
   *
   * THE HANDLE IS THE IDENTITY BLOCK — picture, kicker, name, dates — because
   * that is the part that reads as the card's title bar, and the part with
   * nothing to press in it except the ×. Anything interactive inside it is
   * refused as a handle, so the × (and any control added later) still clicks.
   *
   * POINTER EVENTS, so a finger drags the same as a mouse; touch-action:none on
   * the handle (selcard.css §02) stops the browser claiming the gesture as a
   * scroll. A 4px dead zone before anything moves, so a plain click on the name
   * is still a click and not a 1px nudge that pins the card in place.
   *
   * Below 760px the card is the bottom sheet and has no position to move, so
   * nothing starts there.
   */
  dragStart(e: PointerEvent) {
    const el = this.el;
    if (el && innerWidth < NARROW) { this.sheetStart(e); return; }
    if (!el || innerWidth < NARROW || e.button !== 0 || !e.isPrimary) return;
    const t = e.target as HTMLElement | null;
    if (!t?.closest?.('.tl-selcard__grip, .tl-selcard__id, .tl-selcard__meta')) return;
    if (t.closest('button, a, input, select, textarea, [data-act], [data-goid], [data-lane]')) return;
    // ONLY THE GRIP refuses the press outright — it has no text. On the name and
    // the dates a press may still become a text selection (review 11: the
    // header had stopped copying), so nothing is prevented until the pointer has
    // actually travelled the dead zone and this has become a drag.
    if (t.closest('.tl-selcard__grip')) e.preventDefault();
    const r = el.getBoundingClientRect();
    const ox = e.clientX - r.left, oy = e.clientY - r.top;
    const sx = e.clientX, sy = e.clientY, pid = e.pointerId;
    let moving = false;
    // SMOOTH: the size is measured ONCE when the drag starts (it cannot change
    // mid-drag), and the write is coalesced to one per frame — a 120Hz mouse used
    // to force a layout read and two style writes per event, which juddered.
    let w = 0, h = 0, raf = 0, px = 0, py = 0, band = vBand();
    const write = () => {
      raf = 0;
      const x = clampN(px - ox, MARGIN, Math.max(MARGIN, innerWidth - MARGIN - w));
      const y = clampN(py - oy, band.top, Math.max(band.top, band.bottom - h));
      // a press that began as a text selection on the name does not drag a
      // highlight across the page once it has become a move
      getSelection()?.removeAllRanges();
      this.dragged = { x, y };
      el.style.left = Math.round(x) + 'px';
      el.style.top = Math.round(y) + 'px';
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      if (!moving) {
        if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 4) return;
        moving = true;
        this.held = null;                       // the reader takes over from the hold
        el.style.minHeight = '';
        el.dataset.drag = '';
        el.style.maxHeight = '';                // a REAL drag gives the card its full height back
        w = el.offsetWidth; h = el.offsetHeight; band = vBand();
        try { el.setPointerCapture(pid); } catch { /* the pointer already left */ }
        if (this._settle) { cancelAnimationFrame(this._settle); this._settle = 0; }
      }
      px = ev.clientX; py = ev.clientY;
      if (!raf) raf = requestAnimationFrame(write);
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      if (raf) { cancelAnimationFrame(raf); write(); }
      if (moving) savePos(this.dragged);
      delete el.dataset.drag;
      try { el.releasePointerCapture(pid); } catch { /* never captured */ }
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  },

  // ── placement ─────────────────────────────────────────────────────────────
  place() {
    const el = this.el; if (!el || el.hidden) return;
    // CSS owns the sheet below 760px — clear every inline override placement set
    if (innerWidth < NARROW) { el.style.left = ''; el.style.top = ''; el.style.maxHeight = ''; el.style.minHeight = ''; return; }
    // V9 — BETWEEN THE HEADER AND THE YEAR RAIL, ALWAYS. Every vertical clamp
    // below used the window's 10px margin, so a card anchored to a mark that had
    // scrolled up went up over the top bar, and a drag could park it on the
    // bottom rail. The stage (#stage) is exactly the grid row between the two.
    const { top: yMin, bottom: yMax } = vBand();

    // HELD ACROSS A VIEW SWITCH: the same spot and the same height, only ever
    // pulled back inside the window. It no longer gives way to the new view's
    // anchor or panels — a card that moves when you change views is the bug
    // (Michal, 10. 12. 2026). Released by a new selection or a drag.
    const held = this.held && this.held.id === SelStore.id ? this.held : null;
    el.style.minHeight = '';
    if (held) {
      el.style.maxHeight = '';
      const band = yMax - yMin;
      // the SAME height: never shrunk (min) and never grown (max — the list
      // gives up height first, and the head and actions are never squeezed:
      // keepH is the floor)
      if (held.h) {
        const want = Math.min(held.h, band);
        el.style.minHeight = Math.round(want) + 'px';
        el.style.maxHeight = Math.round(Math.max(this.keepH(), want)) + 'px';
      }
      let hh = el.offsetHeight;
      if (hh > band) { hh = Math.max(this.keepH(), band); el.style.maxHeight = hh + 'px'; }
      const hx = clampN(held.x, MARGIN, Math.max(MARGIN, innerWidth - MARGIN - el.offsetWidth));
      const hy = clampN(held.y, yMin, Math.max(yMin, yMax - hh));
      el.style.left = Math.round(hx) + 'px';
      el.style.top = Math.round(hy) + 'px';
      this.last = { x: hx, y: hy, id: held.id };
      return;
    }
    // THE READER'S SPOT WINS. Once dragged, the card stays where it was put —
    // through a pan, a view switch, a new selection — and is only pulled back
    // inside the window if a resize or a taller body would push it out.
    if (this.dragged) {
      el.style.maxHeight = '';
      const dw = el.offsetWidth, dh = el.offsetHeight;
      const dx = clampN(this.dragged.x, MARGIN, Math.max(MARGIN, innerWidth - MARGIN - dw));
      const dy = clampN(this.dragged.y, yMin, Math.max(yMin, yMax - dh));
      el.style.left = Math.round(dx) + 'px';
      el.style.top = Math.round(dy) + 'px';
      return;
    }

    // ── AUDIT D15 · ONE FIXED SLOT ────────────────────────────────────────────
    // "the card covers the selection … position varies (next to the bar,
    // top-right, mid-right)" (audit, 10. 12. 2026). The card no longer follows
    // the mark. It has ONE home: the stage's top-right corner, under any panel
    // stacked there. It leaves that home only to uncover its own subject — down
    // past it, else up over it, else to the stage's left — and never sideways
    // to chase a bar. (A view switch still never moves it: the hold above.)
    el.style.left = '0px'; el.style.top = '0px';        // measure at a known origin
    el.style.maxHeight = '';                            // …and at its natural height
    const w = el.offsetWidth;
    let h = el.offsetHeight;
    const vw = innerWidth;
    // THE LANE PANEL IS NOT FLOOR (owner via the pocket detail, 11. 12. 2026):
    // an expanded person's detail, with its collapse button, lives in that
    // column, and the card parked at the stage's left edge covered it.
    const lp = document.querySelector<HTMLElement>('.tl-layers');
    const lr = lp && lp.getBoundingClientRect();
    const minX = Math.max(MARGIN, this.dockRight(), lr && lr.width > 0 ? lr.right + 8 : 0);
    const maxX = Math.max(minX, vw - MARGIN - w);
    const st = document.getElementById('stage');
    const sr = st ? st.getBoundingClientRect() : null;
    let x = clampN((sr ? sr.right : vw) - 12 - w, minX, maxX);
    // On the Timeline the year ruler is pinned across the stage's top
    // (timeline.ts AXIS_TOP, 22px, mirrored here: this file imports no
    // renderer); home starts 8px under it so "2010 · 2020" stay readable.
    let top = Math.max(yMin, (sr ? sr.top : 60) + (this.view === 'zoom' ? TL_AXIS + 8 : 12));
    // panels stacked in the slot's column push the slot below them, or the
    // card steps inboard of them when there is no room under the stack
    const col = this.panelRects().filter(p => p.right > x && p.left < x + w && p.top < top + h);
    if (col.length) {
      const bot = Math.max(...col.map(p => p.bottom)) + GAP;
      const lft = Math.min(...col.map(p => p.left)) - GAP - w;
      if (yMax - bot >= Math.min(h, this.keepH() + 40) || lft < minX) top = bot;
      else x = lft;
    }
    let y = clampN(top, yMin, Math.max(yMin, yMax - h));
    let side = '';
    const a = this.anchor;
    // a subject the size of the stage (a territory, a whole era) cannot be
    // uncovered by moving a card; only a mark can
    const big = !a || (a.width * a.height) > 0.35 * (sr ? sr.width * sr.height : vw * innerHeight);
    if (a && !big && overlaps(x, y, w, h, a)) {
      const below = yMax - (a.bottom + GAP);
      const above = a.top - GAP - yMin;
      if (below >= h) y = a.bottom + GAP;
      else if (above >= h) y = a.top - GAP - h;
      else if (!overlaps(minX, y, w, h, a)) { x = minX; side = 'r'; }
      else {
        const room = Math.max(above, below);
        if (room >= this.keepH()) {
          h = room; el.style.maxHeight = h + 'px';
          y = below >= above ? a.bottom + GAP : yMin;
        }
      }
    }
    x = clampN(x, minX, maxX);
    // a card taller than the band shrinks into it (only the related list scrolls)
    if (h > yMax - yMin) { h = Math.max(this.keepH(), yMax - yMin); el.style.maxHeight = h + 'px'; }
    y = clampN(y, yMin, Math.max(yMin, yMax - h));
    el.style.left = Math.round(x) + 'px';
    el.style.top = Math.round(y) + 'px';
    if (SelStore.id) this.last = { x, y, id: SelStore.id };
    // THE CARD SLIDES OUT OF THE THING IT NAMES. Written only when it changes,
    // because animation-name is what the keyframe hangs off and rewriting it
    // would replay the entry on every resize and every re-anchor.
    if ((el.dataset.side || '') !== side) {
      if (side) el.dataset.side = side; else delete el.dataset.side;
    }
  },

  /** The height of the blocks that may never be scrolled or clipped away —
   *  every block but the Related list (the identity, the note, Expand, the
   *  views), plus Related's heading and first row, the card's padding and
   *  border. It used to count the head and the views only, so a held height
   *  squeezed the note and Expand out of an overflow:hidden card, and focus
   *  then scrolled the card itself: the picture's top went under the card's
   *  edge (11. 12. 2026). */
  keepH(): number {
    const el = this.el; if (!el) return 180;
    if (!el.querySelector('.tl-selcard__head') || !el.querySelector('.tl-selcard__go')) return 180;
    const cs = getComputedStyle(el);
    let h = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) +
      parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
    const gap = parseFloat(cs.rowGap) || 0;
    let n = 0;
    for (const k of Array.from(el.children) as HTMLElement[]) {
      if (!k.getClientRects().length) continue;            // display:none (the desktop grip)
      n++;
      const list = k.classList.contains('tl-selcard__rels') ? k.querySelector('.tl-selcard__rellist') as HTMLElement | null : null;
      if (list) {
        const row = list.querySelector('li') as HTMLElement | null;
        h += k.offsetHeight - list.offsetHeight + (row ? row.offsetHeight : 0);
      } else h += k.offsetHeight;
    }
    return Math.ceil(h + gap * Math.max(0, n - 1));
  },
};


/** "35 years", "1 year", "4,600 years", "13.8 billion years" — or '' for a moment.
 *  An open end (still going) counts to now, which is what fmtY already prints. */
function lengthOf(a: number, b: number): string {
  const n = Math.round(b - a);
  if (!(n > 0)) return '';
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, '')} billion years`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')} million years`;
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'year' : 'years'}`;
}

/** The vertical band the card may occupy: the stage, i.e. below the top bar and
 *  above the year rail, inset 8px. Falls back to the window's margins when the
 *  stage is not laid out (a host that mounts the card elsewhere). */
function vBand(): { top: number; bottom: number } {
  const vh = innerHeight;
  const st = document.getElementById('stage');
  const r = st ? st.getBoundingClientRect() : null;
  if (!r || r.height < 160) return { top: MARGIN, bottom: vh - MARGIN };
  return { top: Math.max(MARGIN, r.top + 8), bottom: Math.min(vh - MARGIN, r.bottom - 8) };
}

/** The card's dragged spot, for this tab's session (see SelCard.dragged). A
 *  literal key, not a const: readPos() runs while SelCard's literal is being
 *  built, above any const declared down here (temporal dead zone). */
function readPos(): { x: number; y: number } | null {
  try {
    const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('tl.card.pos.v1') : null;
    const j = raw ? JSON.parse(raw) : null;
    return j && Number.isFinite(j.x) && Number.isFinite(j.y) ? { x: j.x, y: j.y } : null;
  } catch { return null; }
}
function savePos(p: { x: number; y: number } | null) {
  try { if (p && typeof sessionStorage !== 'undefined') sessionStorage.setItem('tl.card.pos.v1', JSON.stringify(p)); } catch { /* private mode */ }
}

/** The founding/dissolution events this spread has swallowed. */
function foldedInto(id: string): string[] {
  const out: string[] = [];
  for (const t in FOLD) if (FOLD[t].spread === id) out.push(t);
  return out;
}
function foldYear(title: string): number {
  const d = relDir.get('event:' + title);
  return d ? d.start : 0;
}
function clampN(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)); }
function overlaps(x: number, y: number, w: number, h: number, a: DOMRect) {
  return x < a.right && x + w > a.left && y < a.bottom && y + h > a.top;
}
