'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
/* =============================================================================
   Lab.tsx — the Survey shell.

   ONE fixed grid: 44px top rail / 1fr stage / 64px time rail. No page scroll,
   no centred column, no cards, no lede paragraphs. The essay moved into the
   field-notes popover; the controls moved into floating panels over the canvas.

   HARD RULES this file obeys, because renderers in src/render/* are owned by
   other agents right now and resolve their DOM by querySelector exactly once:
     · every canvas id and every renderer init call site survives;
     · all ten views are MOUNTED AT BOOT — visibility is CSS only;
     · containers a renderer appendChild()s into (#catRow, #lensRow,
       #flowRegionRow) ship EMPTY;
     · legacy class names (.chip/.on, .btn/.hero, .card, .caption, .note …) are
       frozen vocabulary — re-skinned in globals.css, never renamed here.

   And the one that bites hardest: a display:none view has clientWidth 0, so
   fitCanvas() returns null and the renderer no-ops in silence. renderTab()
   below therefore covers all ten ids.
   ============================================================================= */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  catColor, clampDomain, fmtBig, fmtRange, fmtSpan, fmtYear, GEO, hideTip, initData, onAtlas, setGotoTab, setHidden, setLanes, setText, setVar, SelStore,
  TimeStore, tokens, tv, ty, warmAtlas, YMAX, YMIN, YNOW, YREF,
  type Datasets,
} from '@/render/shared';
import { buildRelIndex } from '@/render/relations';
import { FLOW_GLYPH, SelCard, type SelSource } from '@/render/selcard';
import { WorldMap, MAP_STEPS, MAP_H0, deepParts, fmtMapYear } from '@/render/map';
import { TL } from '@/render/timeline';
import { LayerPanel, resetEverything } from '@/render/layerpanel';
import { VT } from '@/render/vertical';
import { Flow, initFlow } from '@/render/flow';
import { regionOfPolity, regionOn, setRegion } from '@/render/regions';
import { mountFilterSet, mountRegionBar, type FilterSet } from '@/render/regionbar';
import { Cube } from '@/render/cube';
import { Globe } from '@/render/globe';
import { beliefSystemOf, braidHome, BRAID_IDS, Braids, initBraid } from '@/render/braid';
import { Horizon } from '@/render/horizon';
import { Pop, loadPopulation } from '@/render/population';
import { MapLayers, type LayerId } from '@/render/maplayers';
import { buildGallery } from '@/render/gallery';
import { Conn, initConn, loadRelations } from '@/render/connections';
import { searchCorpus, searchLayers, queryMatch, setSearchAliases, yearOf, type Haystack, type Hit, type LayerHit } from '@/render/search';
import { Layers, chooseContext, contextsOf, layerDef, openLaneAtTop, planReveal, reveal, type LaneCtx, type RevealPlan } from '@/render/layers';
import { kidsOf } from '@/render/pocket';
import { describe, interiorPoint, loadDerivedPolities, perspectiveSpan, placeOf, setPolityAliases, type Subject } from '@/render/subject';
import { bindRailWheel, bindReadingTooltip, Rail, railDragBegin, railDragEnd, railDragMove, railFollow, railMoved, railPaint, railPos, railWindow, railYear } from '@/render/timerail';
import { parseYear } from '@/render/yearparse';
import { Hints, resetTips, ViewNotes, VIEW_NOTES } from './Onboarding';
import { AnchoredMenu } from './TopMenu';

/** ONE SCALE ON EVERY VIEW (timerail.ts). The map's deep-time stub — eras,
 *  1 Ga, 250 Ma, 66 Ma squeezed into the left quarter — is gone: the bar is
 *  the board's own piecewise scale, and a map year before 3000 BCE slides the
 *  window back to it — to Rodinia on the Map, to the Big Bang on Timeline. */

// ── The information architecture ────────────────────────────────────────────
// Ten flat tabs do not fit a 44px rail: ten uppercase items is ~700px of
// switcher and .tl-rail__end alone is ~450px. So the IA is two levels — six
// groups in .tl-switch, and a .tl-seg sub-switcher for the two groups that
// still show one (the Timeline group's moved into its own panel). Views
// therefore sit behind a seg, which is why the search field's "Views" group —
// reached by typing, or by ⌘K — is load-bearing rather than a nicety.

type ViewId =
  | 'map' | 'pop' | 'horizon' | 'globe'
  | 'vertical' | 'zoom'
  | 'flow' | 'braid' | 'ideology'
  | 'conn' | 'cube' | 'concepts';

type RailMode = 'live' | 'span' | 'legend' | 'off';

// THE TIMELINE COMES FIRST, because the timeline is what this product IS. The
// map led the rail for as long as it was the only view with real data behind
// it; that stopped being true two rounds ago, and a rail that opens on MAP
// tells a first visitor the product is an atlas. Order here IS the reading
// order of the switcher, and the first group is where an empty localStorage
// and a bare URL land.
const GROUPS: { id: string; label: string; members: ViewId[] }[] = [
  // THE VERTICAL TIMELINE IS HIDDEN (Michal, 11. 12. 2026: "Remove the
  // vertical timeline (hide it)"). Hidden, not deleted: VT and its section
  // stay, but no switcher, mode control, search row or ?v= reaches it — ORDER
  // no longer validates 'vertical', so an old link lands on the horizontal one.
  // With one member the Timeline group shows no mode control at all.
  { id: 'g-time', label: 'Timeline', members: ['zoom'] },
  // ONE MAP, LAYERS ON IT: Habitation and Horizon are chips on the map's bar now,
  // and the Borders map runs back through deep time itself (LEGACY_MAP redirects).
  { id: 'g-map', label: 'Map', members: ['map'] },
  // EMPIRES · BELIEFS · IDEOLOGIES. "I think it should be Empires/Beliefs/
  // Ideologies." The two belief corpora used to be one member of this seg with
  // a preset chip inside its own panel — a view that offered to become another
  // view. They are peers here now, which is what they always were.
  { id: 'g-flow', label: 'Flow', members: ['flow', 'braid', 'ideology'] },
  // CONNECTIONS AND CUBE ARE OFF THE RAIL. "Hide connections, cube from top
  // menu." Hidden, not deleted — see HIDDEN below for what that means in
  // practice and which other doors were shut with the tabs.
];

// Per-group landing member. Timeline lands on 'zoom': the horizontal projection is
// the FLAGSHIP now — it carries the new spread-lane layout, the sharpness fades and
// the piecewise deep-time zoom. Vertical keeps its seat in the seg, and coming back
// to the group returns you to whichever you last used.
// It is the first member in GROUPS.
const GROUP_DEFAULT: Record<string, ViewId> = Object.fromEntries(GROUPS.map(g => [g.id, g.members[0]]));

// ROUND 3 · G — THE MODES ARE ICONS. "Not sure if showing tab group like this as
// menu is professional!" (owner, 10. 12. 2026). The active group's members sit
// right after the switcher as a small icon segmented control; the active one
// adds its short label. Drawn at 16px, one stroke weight, currentColor.
const MP = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const MODE_ICON: Partial<Record<ViewId, React.ReactNode>> = {
  zoom: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.5h7M5 8h8.5M3.5 11.5h6" {...MP} /></svg>,
  vertical: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.5v7M8 5v8.5M11.5 3.5v6" {...MP} /></svg>,
  map: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4.2l3.8-1.5 4.4 1.6L14 2.8v9l-3.8 1.5-4.4-1.6L2 13.2z" {...MP} /><path d="M5.8 2.7v9M10.2 4.3v9" {...MP} /></svg>,
  pop: <svg viewBox="0 0 16 16" aria-hidden="true"><g fill="currentColor"><circle cx="4" cy="5" r="1.3" /><circle cx="8" cy="4" r="1" /><circle cx="6.5" cy="8.5" r="1.6" /><circle cx="11.5" cy="7" r="1.2" /><circle cx="10" cy="11.5" r="1.4" /><circle cx="4" cy="12" r=".9" /><circle cx="13" cy="12" r=".8" /></g></svg>,
  horizon: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 11.5h13M4 11.5a4 4 0 0 1 8 0" {...MP} /><path d="M8 3.5v1.6M3.3 5.6l1.1 1.1M12.7 5.6l-1.1 1.1" {...MP} /></svg>,
  // deep time: a planet and its orbit, so it never reads as the mark's globe
  globe: <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4" {...MP} /><ellipse cx="8" cy="8" rx="7" ry="2.6" transform="rotate(-20 8 8)" {...MP} /></svg>,
  // the same branching nodes as the card's "Flow" button (selcard.ts FLOW_GLYPH)
  flow: <svg viewBox="0 0 16 16" aria-hidden="true" {...MP} dangerouslySetInnerHTML={{ __html: FLOW_GLYPH }} />,
  braid: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 4.5c4.5 0 8.5 7 13 7M1.5 11.5c4.5 0 8.5-7 13-7" {...MP} /></svg>,
  ideology: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8h4.5c2.5 0 3-4 6-4h2.5M6 8c2.5 0 3 4 6 4h2.5M6 8h8.5" {...MP} /></svg>,
};
// FLOW'S VIEWS (Dec 2026): "maybe we could also introduce some icons there and make it
// all have the same height". States a flag, Beliefs a flame, Ideologies a colonnade —
// 16px, one stroke, the MODE_ICON hand. They are the top bar's second Flow dropdown now.
// Markup, not JSX: the top bar's Flow dropdown (regionbar.ts) draws them itself.
const SEG_P = 'fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"';
const FLOW_SEG_SVG: Partial<Record<ViewId, string>> = {
  flow: `<path d="M3.5 14.5V2M3.5 2.8h8.7l-2 3.1 2 3.1H3.5" ${SEG_P}/>`,
  braid: `<path d="M8 14.2c-2.6 0-4.4-1.8-4.4-4.3 0-2.7 2.3-3.9 2.7-7.1 1.7 1.1 2.5 2.7 2.3 4.4.8-.4 1.4-1.2 1.6-2.1 1.4 1.2 2.3 2.9 2.3 4.8 0 2.5-1.8 4.3-4.5 4.3z" ${SEG_P}/>`,
  ideology: `<path d="M2 5.6L8 2.2l6 3.4zM2.5 13.8h11M4.5 6.6v5.6M8 6.6v5.6M11.5 6.6v5.6" ${SEG_P}/>`,
};
/** The group whose members switch from the filter dropdown (#topFilter), not the tabs. */
const UNDER_SEG = 'g-flow';
// The switcher's own icons: one per group, drawn from its first mode.
const GROUP_ICON: Record<string, React.ReactNode> = Object.fromEntries(GROUPS.map(g => [g.id, MODE_ICON[g.members[0]]]));
// A first-ever visitor — empty localStorage, no ?v= — lands on the horizontal
// timeline. Read off GROUP_DEFAULT via the first group so the landing view and
// the first tab in the rail can never drift apart.
const DEFAULT_VIEW: ViewId = GROUP_DEFAULT[GROUPS[0].id];

// "Reset view" on the timeline means the whole RECORDED span, not the Big Bang:
// timeline.ts boots on [-3000, 2026] and that is the framing the reader arrived
// on. Deep time is a place you go on purpose, never a place a reset drops you.
const TL_HOME: [number, number] = [-500, 2026];   // owner, 12. 12. 2026: "by default the zoom should be 500 bce up until now where most events is no matter the view"


// Concepts is deliberately NOT in the switcher: it is documentation about the
// tool — ten rated sketches of ways to see history — not a view of history, and
// a tab is a claim to be part of the product. It has a home instead: the
// wordmark's menu. "Hide concepts under the main Timeline brand view dropdown,
// make it hidden."
//
// It stays in ORDER, and ORDER is not the switcher — the switcher renders
// GROUPS, which has never contained it. ORDER is what validates ?v= (so the URL
// keeps working) and what the ⌘K view rows are built from (so its name still
// finds it). Its old third route, a "Concepts, rated →" footer on the field
// notes, is gone: "Remove the Concepts rated footer of fields notes."
const groupOf = (v: ViewId): string => GROUPS.find(g => g.members.includes(v))?.id || 'g-map';

/* THE VIEWS NO DOOR OFFERS. Concepts was the first; Connections and the Cube
   joined it — "Hide connections, cube from top menu." All three are HIDDEN,
   NOT DELETED, and the line between the two is drawn the same way for each:

     · SHUT — the rail tab, the ⌘K "Views" rows (a view that answers to its own
       name is the same door with a longer key — see buildRows), and the
       Concepts gallery card that used to open the Cube.
     · STILL OPEN — ?v=conn and ?v=cube. A link someone already shared must not
       land on a blank page, so ORDER keeps validating them and the view
       renders exactly as before; the switcher simply selects nothing while it
       is up (the same honesty Concepts gets — a rail that says MAP over a cube
       lies), and every tab is one press away. Nothing strands the reader.

   Concepts keeps its one door, the wordmark menu. The selection card's "Show
   this in" row is not shut here: selcard.ts owns that list and hides these two
   itself. */
const HIDDEN: ReadonlySet<ViewId> = new Set<ViewId>(['conn', 'cube', 'concepts']);

// The eight domain tokens, by the name tokens.css spells them. The chip's dot
// quotes one AS A CUSTOM PROPERTY (`var(--tl-cat-power)`) rather than as a
// resolved hex, which is the difference between a dot that follows a theme
// switch and one frozen in whichever theme was live when it mounted. This is
// the sanctioned crossing between the data palette and the chrome — DESIGN.md
// §3, "a legend key or chip dot quotes a data hue" — and the only one here.
const CAT_TOKENS = new Set(['power', 'war', 'belief', 'sci', 'art', 'nature', 'society', 'reach']);
const dotVar = (cat: string) => (CAT_TOKENS.has(cat) ? `var(--tl-cat-${cat})` : 'var(--tl-ink-3)');

interface ViewMeta { seg: string; name: string; gist: string; meta: string; rail: RailMode }

const VIEWS: Record<ViewId, ViewMeta> = {
  map: {
    seg: 'Map', name: 'World map + time dial', rail: 'live',
    gist: 'Fix a moment, show me everywhere — Shift-scroll to move the world through time.',
    meta: '18 snapshots · 3000 BCE – 1994 · continents back 1 billion years',
  },
  // HABITATION, NOT "PEOPLE". "People shuold be called something else, it seems
  // like it will show positions of people. instead it should be like people
  // density or habitation or something." The seg row reads Borders | Habitation
  // | Horizon — three concrete nouns of the same kind, which is why this and not
  // "Density": only the eight macro-region TOTALS are measured scholarship
  // (McEvedy & Jones · Biraben · UN), and the distribution inside a region is a
  // hand-written table of 101 centres plus a geography field — population.ts's
  // own words: "Nobody measured this." "Density" names a measured field this
  // view does not have; "Population" names the measured QUANTITY and hands the
  // honest word to the modelled half, which is the shape. Habitation claims only
  // "people lived here", which is exactly what the data will carry.
  //
  // `name` keeps the word "people" so a reader who types it still finds this
  // view (buildRows matches name + seg + gist), and drops the "not land"
  // contrast, which only ever made sense against a seg called People. `gist`
  // loses "actually are" for the file's own register — an illustration of
  // shape, not a census. `meta` stands: "density field · 2° cells" describes how
  // the picture is DRAWN, and beside a name that no longer promises measurement
  // it reads as the technique rather than as a claim.
  pop: {
    seg: 'Habitation', name: 'Where people lived', rail: 'live',
    gist: 'Where people concentrated — an illustration of shape, cell by cell, not a census.',
    meta: 'density field · 2° cells',
  },
  horizon: {
    seg: 'News reach', name: 'News reach', rail: 'live',
    gist: 'Not what happened — what a person standing here could have known yet.',
    meta: 'news at the speed of a horse',
  },
  // DEEP TIME. "Make the map go all the way to the joined continent a long
  // long time ago … going all the way to formation of the earth." A globe,
  // because what happened to the continents is that they moved over a sphere.
  // rail 'off': it carries its own 4.5-billion-year scrubber (render/globe.ts).
  globe: {
    seg: 'Deep time', name: 'Deep time globe', rail: 'off',
    gist: 'The Earth as a globe from today back through Pangaea to its molten formation.',
    meta: 'coastlines to 1 Ga · WebGL',
  },
  vertical: {
    seg: 'Vertical', name: 'Vertical timeline', rail: 'span',
    gist: 'Time runs down, past at top. Bands become columns; a label gets a full line, not a gap.',
    meta: 'drag ↕ time · ↔ columns',
  },
  zoom: {
    seg: 'Horizontal', name: 'Zoomable timeline', rail: 'span',
    gist: 'A map of time with level of detail — zoom from a decade to the Big Bang.',
    meta: 'spreads & events · colour = domain',
  },
  flow: {
    seg: 'States', name: 'Flow of empires', rail: 'span',
    gist: 'Ribbons whose thickness is weight in the world, forking along real lineage.',
    meta: 'lineage · 1200 BCE – 2026',
  },
  braid: {
    seg: 'Beliefs', name: 'Braided rivers of ideas', rail: 'span',
    gist: 'Beliefs as streams that fork at schisms and occasionally merge again.',
    meta: 'thickness is an estimate',
  },
  // The second belief corpus, as its own view rather than a preset inside the
  // first. `name` carries "ideologies" AND "isms" so both find it by typing;
  // `meta` prints the opening year, because 1848 is the one fact about this
  // view a reader could not guess from the seg (see braid.ts for why 1848).
  ideology: {
    seg: 'Ideologies', name: 'Braided rivers of ideologies', rail: 'span',
    gist: 'The isms as streams — liberalism, marxism, nationalism — forking out of one Enlightenment trunk.',
    meta: 'opens at 1848 · thickness is an estimate',
  },
  conn: {
    seg: 'Connections', name: 'Connections', rail: 'span',
    gist: 'Click anything — everything related stays lit in proportion to how related.',
    meta: 'four lanes · queries, overlapping',
  },
  cube: {
    seg: 'Cube', name: 'Space-time cube', rail: 'legend',
    gist: 'Latitude × longitude × time as one solid block — an empire is a volume you can cut.',
    meta: '18 sheets · WebGL · orbit what you look at',
  },
  concepts: {
    seg: 'Concepts', name: 'Concepts, rated', rail: 'off',
    gist: 'The divergent set, scored and pruned. Every good view is a slice of one block.',
    meta: '10 concepts · 5 axes',
  },
};

const ORDER: ViewId[] = ['zoom', 'map', 'flow', 'braid', 'ideology', 'conn', 'cube', 'concepts'];
// Old map views land on the one map, with their layer on (globe: the map's own deep time).
const LEGACY_MAP: Record<string, LayerId | null> = { pop: 'pop', horizon: null, globe: null };   // News reach removed 12. 12. 2026
const isLegacyMap = (v: string) => Object.prototype.hasOwnProperty.call(LEGACY_MAP, v);

/* A VIEW IS A HAYSTACK TOO. The three kinds of row in the dropdown used to be
   matched three different ways; they are all queryMatch() now, so "usa" cannot
   reach a view through a syllable buried in its gist any more than it can reach
   the First Crusade. Built once, at module level, because search.ts folds a
   haystack against the OBJECT and a fresh literal per keystroke would fold ten
   views on every letter. The seg is the word on the rail (matched like a tag,
   because that is what a reader types) and the gist is prose (matched like a
   note). No span: a view was never alive in 1776. */
const VIEW_HAY = Object.fromEntries(
  ORDER.map(v => [v, { name: VIEWS[v].name, tags: VIEWS[v].seg, note: VIEWS[v].gist }]),
) as Record<ViewId, Haystack>;

// ── Which views dock the panel column instead of floating it ────────────────
// A floating panel is honest over a MAP — it sits on ocean, and the map has no
// furniture under it. It is a lie over a CHART. Every view in the timeline
// family draws row furniture in a fixed left gutter of its own canvas that the
// renderer cannot move: timeline band names at x=20 (timeline.ts), connections
// lane names at x=22 (connections.ts), and Flow's earliest ribbons starting at
// x=0. The 264px panel sat exactly there, so the first sight of the primary
// timeline was six unlabelled bands.
//
// ── THE DOCK IS GONE, AND WITH IT THE LAST VIEW THAT WAS NOT FULL-BLEED ─────
// "Flow should span all the screen like others."
//
// Five views used to hand the panel COLUMN a strip of its own and let the
// canvas take what was left. That was the right trade for exactly as long as
// the column was a bordered panel standing on the canvas's own left gutter,
// where the renderers park furniture they cannot move: band names at x=20,
// lane names at x=22, the earliest ribbons in Flow at x=0. A 264px panel there
// did not cover "some chart", it covered the legend.
//
// Controls is a floating top-right panel on all ten views now, and there is no
// furniture at any of their right edges — so the strip was reserving 288px
// (264 + two gutters) for a column that had already left. Measured at 1440x900:
// stage 1440x791, flow's canvas 1152x791, short by exactly the reservation,
// while Map and Cube — never docked — had the whole 1440. That is the founder's
// complaint, and it was in this file rather than in flow.ts.
//
// CONNECTIONS GOES WITH THEM, and that is the one judgement call here. It kept
// a dock longer than the other two because it floated a SECOND panel, "Related",
// on the same chart. Related is not a panel any more — it is the disclosure at
// the head of the field notes — so what is left is one short Controls (a reset,
// a note and a folded legend) over the top-right corner of an 826px canvas.
// A corner, at last, is a thing a floating panel may have.
//
// The mechanism was `data-dock` on #stage plus a padding rule in shell.css §04;
// both are deleted. fitCanvas() reads canvas clientWidth, so every renderer
// re-fits to the new width by itself with no change on its side.


// ── Field notes ─────────────────────────────────────────────────────────────
// "Make the field notes way shorter, they should be 5s introduction what am I
// seeing, not in depth manual."
//
// THEY OPEN BY THEMSELVES ON A FIRST VISIT, and that is the whole argument. A
// popover a reader ASKED for may be a page; one that appears unbidden over the
// thing it is describing has about five seconds of goodwill, and 200 words spent
// them before the first line was read. So each view gets at most three short
// sentences, in a fixed order that is the same order on all ten:
//
//   1. WHAT THIS IS      — one clause naming the view
//   2. WHAT A MARK MEANS — the grammar, because nothing else on screen says it
//   3. ONE GESTURE       — the single move this view is operated with
//
// AND NOTHING ELSE. Everything cut was one of four things: the reasoning behind
// a design (which belongs in this file, and is in this file), a caveat about the
// data (the Habitation caption prints its own every frame; the cube's readout says
// "interpolated" while it is interpolating), a keyboard list (every cube camera
// move is also a button in its own Controls panel), or a sentence defending the
// view to a critic rather than introducing it to a newcomer.
//
// `src` SURVIVES IN ONE PLACE ONLY. It is now what the name always said it was —
// a source line — and the map's is an attribution to a GPL-3.0 dataset, which is
// an obligation rather than an explanation. Every other one was prose.
// THE COPY MOVED to Onboarding.tsx (VIEW_NOTES), in the same three-part order
// but drawn as a legend — one line, a key per mark, the one move — rather than
// sentences. The tips that replaced the welcome live there too.

// ── Boot ────────────────────────────────────────────────────────────────────
function boot() {
  // The shared link index + node directory first: TL.init() and initConn() both read
  // it (selection dimming, Related panels). Then VT.init() after TL.init(): the
  // vertical projection reads its state off TL and registers itself with TL.paint(),
  // and TL owns every shared control.
  buildRelIndex();
  SelCard.init();                    // before the renderers: they call SelCard.select()
  // LayerPanel.init() goes between the two timeline projections: it needs TL's
  // canvas bound (it subscribes to TL.onLayout) and VT reads the layer model
  // through TL, so the model has to be loaded before VT's first render.
  WorldMap.init(); TL.init(); LayerPanel.init(); VT.init(); initFlow(); Cube.init(); Globe.init(); initBraid(); Horizon.init(); Pop.init(); buildGallery(HIDDEN);
  initConn();
  WorldMap.render();
  // diagnostic handle for acceptance probes and console debugging — reads only
  // Flow and the braids are all Ribbons() instances and were the only canvas
  // views with no handle here, which made them the only ones a gesture probe
  // could not measure. `Braids` is the whole table — one probe reaches either
  // belief view by name. Reads only, like the rest.
  (window as any).__tl = { TL, VT, Conn, WorldMap, Cube, Flow, Braids, TimeStore, SelStore, SelCard, Layers, LayerPanel, Rail, railWindow };
}


const stageHeight = () => {
  const s = document.getElementById('stage');
  const h = s ? s.clientHeight : 0;
  return Math.max(420, Math.min(1200, h || 700));
};

// Five renderers expose a writable height, so they can fill the stage. WorldMap and
// Conn compute their own — never try to set those. TL is content-driven WITH a budget:
// sizeRenderers writes TL.HMAX (the stage height) and TL's layout() grows lanes to
// their content, trimming rows to fit under that budget. (The VERTICAL projection of
// the same state is viewport-driven instead, because down the page is the time axis
// there.)
//
// The flat maps (Borders, Habitation, Horizon) are not sized here: each measures
// the stage itself and frames the plate through render/frame.ts (audit D25).
function sizeRenderers() {
  const H = stageHeight();
  Flow.H = H; Cube.H = H; Globe.H = H;
  for (const id of BRAID_IDS) Braids[id].H = H;
  TL.HMAX = H;                     // the lane-trim budget, not a fixed height
  // Below 760px every panel becomes a bottom SHEET fixed over the canvas
  // (shell.css §13). Every full-height view loses its bottom strip to it, but only
  // the vertical timeline keeps a CONTROL down there — the pan rail that says which
  // columns you are looking at. So it alone gets a canvas short enough to clear the
  // sheet, measured rather than assumed so it also tracks the sheet being opened.
  let vH = H;
  // HOW TALL THE SHEET IS, PUBLISHED. Two things sit in the stage's bottom-left
  // corner on a phone and only one of them is fixed to the viewport: the
  // Controls sheet, and the layers switch at the foot of the layer bar. The
  // sheet is on the higher layer, so without this the switch — the ONLY evidence
  // on a phone that layers exist at all — was underneath it. Measured rather
  // than assumed, because the sheet's height changes when it is opened.
  let sheetH = 0;
  if (typeof matchMedia !== 'undefined' && matchMedia(NARROW).matches) {
    const sheet = document.querySelector<HTMLElement>('.tl-panel--tl:not([hidden])');
    if (sheet) {
      sheetH = Math.min(sheet.offsetHeight, Math.round(H * 0.45));
      vH = Math.max(320, H - (sheetH + 6));
    }
  }
  document.getElementById('app')?.style.setProperty('--tl-sheet-h', sheetH + 'px');
  VT.H = vH;
}

/**
 * ARRIVING ON THE TIMELINE FROM ANOTHER VIEW. The window belongs to the reader:
 *   · the moment unchanged since they left (map zoom and pan, a look at Flow)
 *    → nothing moves, at any span, deep or not;
 *   · the moment moved (Shift-scroll on the map) within its age → the window
 *     pans to centre it and keeps its span;
 *   · the moment moved across the ages, where the old span cannot show it →
 *     deep: the moment ±60% of its age (300 Ma frames 480–120 Ma, Pangaea's
 *     whole life) unless the window is already of that order; back in history:
 *     ±2,500 years, narrowed near the present so the domain clamp never shifts
 *     the centre off the moment.
 * The observer below seeds the centre on arrival rather than publishing it, so
 * an arrival never rewrites the moment either.
 */
/** The moment as it stood the last time the reader was ON the timeline —
 *  written by the centre-year observer every frame there. */
let tlSeenYear = NaN;
function arriveAcrossAges(): boolean {
  if (TL._holdYear) return false;                 // a deliberate framing outranks it
  const y = TimeStore.year, a = YREF - y;
  if (!Number.isFinite(y) || !(a > 0)) return false;
  // NOTHING MOVED, NOTHING MOVES. "timeline should stay persistent when i
  // click between map/timeline" (Michal, 10. 12. 2026): a round trip that did
  // not change the moment — zooming and panning the map, a look at Flow —
  // finds the window exactly as it was left, whatever its span.
  if (y === tlSeenYear) return true;
  const span = TL.d1 - TL.d0, inside = y >= TL.d0 && y <= TL.d1;
  const wasDeep = Number.isFinite(tlSeenYear) && YREF - tlSeenYear >= 1e6;
  // THE MOMENT MOVED (Shift-scroll on the map): only the centre follows, the
  // span stays — unless it moved across the ages, where the reader's span
  // cannot show it (a 300-year window at 300 Ma is a blank sliver).
  const pan = () => { const [p, q] = clampDomain(y - span / 2, y + span / 2); TL.d0 = p; TL.d1 = q; return true; };
  // h never exceeds a / 0.72: the domain clamp keeps the present within 15%
  // of the right edge, i.e. it SHIFTS any window reaching past y + 0.3·(2h)…
  // and a shifted window has a different centre. Narrowed instead, the centre
  // stays exactly on the moment — 1994 comes back as 1994, not 1991.
  let h = 0;
  if (a >= 1e6) {
    if (span >= a * 0.2 && span <= a * 4) return inside && !Number.isFinite(tlSeenYear) ? false : pan();
    h = a * 0.6;
  } else if (!wasDeep && span <= 1e5) {
    return inside && !Number.isFinite(tlSeenYear) ? false : pan();
  } else {
    h = Math.min(2500, a / 0.72);                 // back from deep time: history at a readable span
  }
  TL.frameTo(y - h, y + h);
  return true;
}

function renderTab(v: ViewId) {
  sizeRenderers();
  switch (v) {
    case 'map': WorldMap.render(); break;
    // THE STANDPOINT ADOPTS THE MOMENT. Horizon and Habitation draw ONE year, so
    // arriving with the app standing at 1621 and drawing 1776 is the same lie the
    // map was fixed of: syncToYear takes the moment (nearest it can serve) and
    // writes nothing back, exactly as WorldMap.syncToYear does. Idempotent, so
    // the resize and sheet-collapse calls into renderTab cost nothing and a
    // year the reader set HERE is never yanked back — the gesture published it,
    // so the store already agrees.
    case 'pop': Pop.syncToYear(TimeStore.year); Pop.render(); break;
    case 'horizon': Horizon.syncToYear(TimeStore.year); Horizon.render(); break;
    case 'zoom': if (!arriveAcrossAges()) TL.ensureYearVisible(); TL.render(); break;
    case 'vertical': if (!arriveAcrossAges()) TL.ensureYearVisible(); VT.render(); break;
    case 'flow': Flow.render(); break;
    case 'braid': Braids.religion.render(); break;
    case 'ideology': Braids.ideology.render(); break;
    case 'conn': Conn.dirty = true; Conn.render(); break;
    // NO ARRIVAL YEAR ON THE CUBE, and the answer is not "not yet". The block
    // IS every year at once — all eighteen sheets, `slice: false` — so it is
    // already showing 1621, and there is no window to pan. The one thing that
    // could take a year is the cutting plane, which is OFF by default and
    // hides seventeen sheets when it is on: switching it on to honour a moment
    // nobody pointed at here would throw away the view's whole proposition.
    case 'cube': Cube.render(); break;
    case 'globe': Globe.render(); break;
    case 'concepts': break;                       // no canvas
  }
}

const rerenderAll = () => {
  sizeRenderers();
  WorldMap.render(); TL.render(); VT.render(); Flow.render(); Cube.render(); Globe.render(); Horizon.render(); Pop.render();
  for (const id of BRAID_IDS) Braids[id].render();
  Conn.dirty = true; Conn.render();
};

// Panels become bottom sheets below 760px and start collapsed there, so the
// canvas keeps the screen. Read as an external store rather than set from an
// effect: that keeps the server snapshot honest (false) and lets React settle
// the real value during hydration instead of cascading an extra render.
const NARROW = '(max-width: 759px)';

/* ── THEME: SYSTEM → DARK → LIGHT, AND NO BUTTON IN THE RAIL ─────────────────
   "Make light/dark mode selection more hidden somehow." The moon used to stand
   at the far end of the rail beside the help button, one of three things a
   reader saw on every view — for a choice made once, if ever. It lives in the
   wordmark's menu now (a quiet three-way row under Concepts) and on the T key.

   THE ATTRIBUTE IS THE STORE. layout.tsx's boot script stamps data-theme from
   `tl-theme` before first paint, and the renderers already repaint off a
   MutationObserver on that same attribute — so the menu reads it as an external
   store rather than keeping a React copy that could disagree with the page.
   Server snapshot is 'system', which is what an unstamped document is. */
type Theme = 'system' | 'dark' | 'light';
const THEMES: Theme[] = ['system', 'dark', 'light'];
const readTheme = (): Theme => {
  const t = document.documentElement.getAttribute('data-theme');
  return t === 'dark' || t === 'light' ? t : 'system';
};
const subTheme = (cb: () => void) => {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => mo.disconnect();
};
function setTheme(t: Theme) {
  const el = document.documentElement;
  if (t !== 'system') { el.setAttribute('data-theme', t); try { localStorage.setItem('tl-theme', t); } catch { /* ignore */ } }
  else { el.removeAttribute('data-theme'); try { localStorage.removeItem('tl-theme'); } catch { /* ignore */ } }
}
const cycleTheme = () => setTheme(THEMES[(THEMES.indexOf(readTheme()) + 1) % THEMES.length]);

// THE SELECTION IS NO LONGER READ BY THE CHROME. subSel/selSnapshot existed so
// the rail could re-render its chip on every selection; with the chip gone the
// shell has nothing that names a selection, and SelStore is read where it is
// drawn — by the renderers and by the card. Dropping a selection is Escape
// (selcard.ts, "ESC CLEARS THE SELECTION") or a click on empty canvas, both of
// which live at the same level as the drawing they release.


/* ── THE URL REMEMBERS WHICH VIEW YOU WERE ON ─────────────────────────────────
   "when I refresh keep the browser on the same tab (probably by saving to the
   URL query?)" — yes, and it makes a link shareable rather than merely
   refresh-proof.

   replaceState, NEVER pushState: ten views one keystroke apart would turn
   the back button into a tab-history stepper, and the way out of the app would
   be forty presses deep.

   Three params, all optional and all independently ignorable:
     v — the view id, validated against ORDER; anything else falls back silently
     y — the global moment, which on the timeline IS the window's centre
     s — the timeline window's span in years, so y ± s/2 restores the framing

   Read once at mount and never again: the URL is an OUTPUT of app state after
   that, so nothing here can fight the centre-year observer for control of d0/d1. */
/* ── ONE SEARCH ───────────────────────────────────────────────────────────────
   "Keep only one search - one at the top."

   There were two: a thread-search in the timeline's control panel that dimmed
   the canvas and offered a dropdown of things in history, and a ⌘K palette that
   went to views. The panel one is gone, which left content search unreachable —
   so the field in the top bar takes both jobs.

   THREE kinds of row now, because there are three kinds of answer to a word:

     c  WHAT HAPPENED    Cubism, the Roman Republic, the Black Death.
                         Each one carries its RevealPlan — the verdict on
                         whether the layer that draws it is on the board — so
                         the row can say "not added" before it is chosen and
                         choosing it can put that right rather than framing an
                         empty span. (search.ts + layers.ts do the deciding.)
     l  WHERE IT LIVES   the lanes themselves: Literature, Religion, Czech
                         history. On the board → locate it; not on the board →
                         add it. The founder's second ask.
     v  WHERE TO LOOK    the ten views.
*/
type SRow =
  /* `to` is WHERE TAKING THIS ROW WOULD LAND YOU, decided against the view you
     are standing on (landingFor). null means nothing in the app can draw it, and
     that is now the only thing that makes a row dead — it used to be
     `p.need === 'never'`, which was the timeline's verdict standing in for the
     whole app and was wrong on exactly the views that could have helped: a
     belief stream is never on the timeline and is the entire subject of the
     Beliefs view. */
  | { k: 'c'; h: Hit; p: RevealPlan; to: ViewId | null }
  /* `story`: a national-history lane answering a PLACE ("czechia"): it leads
     the list and unfolds into actions like a subject does */
  | { k: 'l'; l: LayerHit; story?: true }
  | { k: 'v'; v: ViewId }
  /* AN ACTION OF THE UNFOLDED SUBJECT (Raycast-style): "Timeline · in Music",
     "in Europe · Art & culture", "expanded · 10 inside", "in their own lane",
     "Flow", "Map · Salzburg, 1756". `of` is its subject row's key. */
  | { k: 'a'; of: string; a: SAct };
interface SAct { key: string; label: string; meta?: string; glyph: 'tl' | 'lane' | 'expand' | 'own' | 'flow' | 'map' | 'view'; act: () => void }
/** The action rows' glyphs: 12px, currentColor, the card's own drawing language. */
const G = (d: string) => <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const ACT_GLYPH: Record<SAct['glyph'], React.ReactNode> = {
  tl: G('M2 3.5h5M2 6h8M2 8.5h4'),
  lane: G('M2 4h8M2 8h8M4 6h4'),
  expand: G('M2.5 3h7M3.5 6.5l2.5 2.5 2.5-2.5'),
  own: G('M2 2.5h8M3 5.5h6v3H3z'),
  flow: G('M1.5 4c3 0 3 4 9 4M1.5 8c3 0 3-4 9-4'),
  map: G('M1.5 3l3-1 3 1 3-1v7l-3 1-3-1-3 1z M4.5 2v7 M7.5 3v7'),
  view: G('M2 6h7M6.5 3.5L9 6 6.5 8.5'),
};
const rowKey = (r: SRow): string => r.k === 'c' ? 'c:' + r.h.id : r.k === 'l' ? 'l:' + r.l.id : r.k === 'v' ? 'v:' + r.v : 'a:' + r.of + ':' + r.a.key;
/** A row that unfolds into actions when the selection reaches it. */
const unfolds = (r: SRow | undefined): boolean => !!r && ((r.k === 'c' && r.to !== null) || (r.k === 'l' && !!r.story));

/* A VIEW WORD PICKS THE VIEW. "'russian empire flow' in search should make it
   possible for me to quickly go to the right entity and view (in flow)"
   (Michal, 11. 12. 2026). A leading or trailing "flow", "map" or "timeline" —
   also "in flow", "on the map" — is taken off for matching, and the subject's
   action for that view leads its unfolded row, so ↵ lands there. `want` is the
   action's key. A word alone ("map") is still a query for the view itself. */
type Want = 'flow' | 'map' | 'tl';
const VIEW_WORD: Record<string, Want> = { flow: 'flow', map: 'map', timeline: 'tl' };
function viewWord(raw: string): { q: string; want: Want } | null {
  const s = raw.trim();
  let m = s.match(/^(.+?)\s+(?:(?:in|on)\s+(?:the\s+)?)?(flow|map|timeline)$/i);
  if (m && m[1].trim().length >= 2) return { q: m[1].trim(), want: VIEW_WORD[m[2].toLowerCase()] };
  m = s.match(/^(?:(?:in|on)\s+(?:the\s+)?)?(flow|map|timeline)\s+(.+)$/i);
  if (m && m[2].trim().length >= 2) return { q: m[2].trim(), want: VIEW_WORD[m[1].toLowerCase()] };
  return null;
}

/* ── WHERE DO YOU WANT TO SEE IT? ─────────────────────────────────────────────
   The owner (10. 12. 2026): "only one result for mozart is shown - and i can
   select in which context i want him - which lane i want to see him?"

   So one row per thing (search.ts folds his life into him), and on the
   SELECTED row a quiet trailing "in Music ▾" — also → or Tab — that opens the
   places that row can land: today's landing first (the default, what Enter
   does), then "on its own row" when the thing has curated contents, then the
   other lanes on the board that hold it, then Map and Flow when they can show
   it. Five at most. */
/** A lane's name, short enough to trail a row: the lane part when the region
 *  makes it long ("MidEast & Africa · States & empires" → "States & empires"). */
const laneShort = (name: string) => (name.length > 22 && name.includes(' · ') ? name.split(' · ').pop()! : name);

/**
 * THE ROW'S SECOND LINE — ONE GRAMMAR: WHERE THIS THING IS.
 *
 * It used to be four shapes in one list — "in Europe · Wars — not added",
 * "shown on Beliefs", "in Europe · States & empires — needs more detail", and
 * nothing — and the third was an editorial to-do ("needs more detail" is a note
 * to whoever curates the dial) printed under a reader's search result.
 *
 * So it answers one question now, always in the same shape: a prepositional
 * phrase naming the place. IN a lane, ON another view, or nowhere at all. What
 * pressing the row will TAKE — adding the lane, raising its dial — is not the
 * reader's problem: search reveals what it finds, that is what search is for,
 * and the row's title carries the whole sentence for anyone who hovers. Null
 * when the thing is already on the board in front of them, which is the common
 * case and draws no line at all.
 */
function needLine(r: { p: RevealPlan; to: ViewId | null; h: Hit }, here: ViewId): string | null {
  // A ROW THAT IS ABOUT TO MOVE YOU SAYS SO FIRST. It is the more surprising
  // fact of the two, and it is the one the reader can act on by pressing the
  // seg instead. The layer verdict below only ever applied to the timeline
  // family anyway, so on any other landing it would have been describing work
  // that is not going to happen.
  if (r.to === null) return 'not drawn anywhere in the app';
  if (r.to !== here) return `shown on ${destWord(r.to)}`;
  if (r.p.need === 'ready' || !r.p.layerName) return null;
  // AND NEVER THE SAME WORDS TWICE ON ONE ROW. The dates line already names the
  // band the mark lives in, and for a curated lane the band IS the layer —
  // "1620 · Czech history" over "in Czech history". When the second line would
  // only repeat the first it is not a second line.
  if (r.p.layerName === r.h.lane) return null;
  return `in ${r.p.layerName}`;
}

/** The same verdict as a whole sentence, for the row's title attribute. */
function needTitle(r: { p: RevealPlan; to: ViewId | null }, name: string, here: ViewId): string | null {
  const p = r.p;
  const raise = p.detailWord ? ` and sets it to “${p.detailWord}”` : '';
  if (r.to === null) return `${name} is ${p.why || 'not drawn on this timeline'}, and no other view draws it either — there is nothing to go to.`;
  // THE HONEST SENTENCE FOR A VIEW THAT CANNOT SHOW IT. Habitation and the
  // information horizon draw aggregates and cannot put one named thing on
  // screen at all; Beliefs can, but not a Roman polity. One sentence covers
  // both, because both are the same fact from the reader's side: this view does
  // not draw THIS. Taking the row travels, and it says where before it is
  // pressed rather than after.
  if (r.to !== here) {
    return `${destWord(here)} does not draw ${name}, `
      + `so this opens it on ${VIEWS[r.to].name}.`;
  }
  if (p.need === 'add') return `Opens “${p.layerName}” for now${raise}, then selects ${name} and frames it.`;
  if (p.need === 'show') return `Opens “${p.layerName}” in its folded group${raise}, then selects ${name} and frames it.`;
  if (p.need === 'detail') return `Raises “${p.layerName}” to “${p.detailWord}”, then selects ${name} and frames it.`;
  return null;
}

/* ── WHERE A SEARCH RESULT LANDS ──────────────────────────────────────────────
   "Search by default opens the entity there where you are — you're on timeline
   you see on timeline, you're on cube you see it on cube."

   Every hit used to land on the horizontal timeline. That is the right answer
   for one view out of ten and a teleport out of the other nine: search "Rome"
   while you are orbiting the cube and the cube vanished, taking the camera, the
   cut and the lineage chain with it, to show you a bar.

   THE VERDICT IS NOT INVENTED HERE. The selection card already had to answer
   exactly this question for its "Show this in" row, and it already distinguishes
   NEVER from NOT NOW — a life has no territory, so the map can never draw it,
   while a polity you are simply standing 900 years away from is one snapshot
   away. That verdict is SelCard.dests(), and this reads it rather than writing a
   second copy that could disagree with the card sitting on the same screen.

   Three sources of truth, each owned by the module that has the facts:
     · SelCard.dests(sub)  — map and cube: has it a territory at all
     · planReveal(id)      — the timeline family: is a layer drawing it
     · the renderer's own item list — flow and beliefs: is it in this corpus

   AND WHEN THE VIEW GENUINELY CANNOT: fall back to the horizontal timeline,
   which is the one destination that exists for everything with a span. Habitation,
   the information horizon and Concepts can never show one named thing — they
   draw aggregates and documentation — so a hit taken there always travels. The
   row says so before it is taken (needLine / needTitle below).
*/
interface Landing { view: ViewId; act: () => void }

/** Everything the card's "Show this in" row would offer for this subject. */
const destsOf = (sub: Subject): { act: string; off?: boolean }[] => {
  try { return SelCard.dests(sub); } catch { return []; }
};
const destOpen = (sub: Subject, act: string) =>
  destsOf(sub).some(d => d.act === act && !d.off);

/**
 * DOES CONNECTIONS DRAW THIS THING? — the view's own two answers, in order.
 *
 * anchorOf() is the LIVE one: a rect means the mark is on that canvas at this
 * instant, which is the only unarguable form of "yes". The corpus is the second,
 * and it is why this is not simply `nodes.has(id)`: a landing on Connections
 * FRAMES the subject before you look at it (animTo), so a thing the corpus
 * carries and a lane will take is a mark this view is about to draw, even though
 * the current window has scrolled past it. What the corpus cannot promise is the
 * lane: connections.ts scores every item against four lane queries and leaves
 * home = -1 when none of them wants it (a non-European `nature` event is the
 * live example), and an item with no lane is drawn at no span, no pan and no
 * zoom. Counting it would put the reader on a canvas with nothing lit.
 */
const connDraws = (id: string): boolean => {
  const C = Conn as unknown as {
    anchorOf?: (id: string) => DOMRect | null;
    nodes?: Map<string, { home?: number }>;
  };
  try { if (C?.anchorOf?.(id)) return true; } catch { /* mid-redraw: ask the corpus */ }
  const n = C?.nodes?.get?.(id);
  return !!n && (n.home ?? -1) >= 0;
};

/**
 * …AND UNDER WHICH NAME. Returns the id Connections would actually draw for this
 * subject, or null when it draws nothing for it at all.
 *
 * 'same-as' is the one relation kind that is not a relation: relations.ts defines
 * it as "the SAME thing seen through two lanes" — "Renaissance" as a timeline
 * lane item, "The Renaissance" as a spread, weight 1.00. Connections carries the
 * spread and not the lane id, and the lane id is the FIRST row of that spread's
 * own card. So the founder clicked "Renaissance" in a card he had opened by
 * clicking the Renaissance ribbon, and was told "Renaissance is not drawn on
 * Connections". Both sentences cannot be true of one thing, so when this view
 * does not carry the id itself, its same-as twin answers for it.
 */
const connShown = (id: string): string | null => {
  if (connDraws(id)) return id;
  const C = Conn as unknown as { relsOf?: (id: string) => { other: string; kind: string }[] };
  let twins: string[] = [];
  try { twins = (C?.relsOf?.(id) || []).filter(r => r.kind === 'same-as').map(r => r.other); } catch { twins = []; }
  return twins.find(connDraws) ?? null;
};

/**
 * PUT A SUBJECT ON THE CONNECTIONS CANVAS — the one implementation, shared by
 * the selection card's Connections cell and by a relation click taken while
 * already standing on Connections, exactly as showInFlow() is shared by the
 * search and the card's Flow cell.
 *
 * It does NOT navigate; the two callers decide that for themselves, because one
 * of them is already there. Selecting is the whole of the lighting: connections.ts
 * draws off the global selection, so a store write lights the mark, dims the rest
 * to context and threads the relations without this file knowing how. Framing is
 * a courtesy on top — a subject the current window has scrolled past is in the
 * corpus but not on the glass, and animTo brings it back.
 */
function showInConnections(id: string, from: SelSource = 'point') {
  const shown = connShown(id) ?? id;
  SelCard.select(shown, null, null, from);
  const sub = describe(shown);
  if (!sub) return;
  const [f0, f1] = padSpan(...perspectiveSpan(sub));
  holdSpan = 'conn';                           // a chosen framing outranks the arrival pan
  try { (Conn as unknown as { animTo?: (a: number, b: number) => void }).animTo?.(f0, f1); } catch { /* framing is a courtesy */ }
}

/* ribbonHas() lived here — "is this id one of the ribbons THIS engine is
   drawing?" — and it was only ever asked of Braid, to refuse a stream from the
   system not currently up. showInBeliefs() switches the system instead, so the
   question has no answer left that matters. */

/** A little air either side, so a framed ribbon is not flush with the edges. */
const padSpan = (a: number, b: number): [number, number] => {
  const pad = Math.max(40, Math.round((b - a) * 0.18));
  return [a - pad, Math.min(2026, b + pad)];
};

/* ── ARRIVING AT A MOMENT ─────────────────────────────────────────────────────
   "YEAR/ZOOM IS LOST ON EVERY VIEW SWITCH. Map @1621 → Flow = 1200 BCE–2026."

   TimeStore carries WHERE YOU ARE IN TIME for the whole app, and the timeline
   already consults it on arrival: TL.ensureYearVisible(), called from
   renderTab() for `zoom` and `vertical`, which are one window. The other four
   span views each keep a window of their own and never asked.

   THE RULE IS THE TIMELINE'S, WITH ONE CHANGE. ensureYearVisible re-CENTRES;
   this PANS THE LEAST IT CAN, because a re-centre throws away more of the
   reader's framing than an arrival is worth on a view the moment is not read
   off. The same restraint at both ends of it:

     · the moment ALREADY INSIDE the window → nothing happens. Not a nudge, not
       a re-centre. A reader who framed 1500–1600, stepped to the map and came
       back finds 1500–1600.
     · the span NEVER changes. This is a pan; the zoom belongs to the reader.
     · outside what this view can draw AT ALL → nothing happens either.
       Connections holds the last seven centuries; sliding it to 3000 BCE to
       honour a moment the map can show and it cannot would land the reader on
       an empty canvas, which is the phantom zoom the app already refuses to
       perform. The view's OPENING framing is that extent — read off the
       renderer itself at boot (spanHome below) rather than written down here as
       a second copy of numbers flow.ts, braid.ts and connections.ts own.

   AND A DELIBERATE FRAMING OUTRANKS IT. "Show this in Flow" animates the window
   onto a ribbon's own span and THEN navigates, so without a hold this would
   yank it back to a moment the reader never asked about — the argument
   TL._holdYear exists to settle, one view family along. It is set by the three
   showIn* helpers below, which is every route into a span view's framing, and
   consumed by the NEXT arrival whatever that is: a framing that did not
   navigate (the cell was pressed on the view it lands on) leaves the flag
   standing, and clearing it on any arrival is what stops it swallowing a later
   one. */
let holdSpan: ViewId | null = null;

/** The four views that keep a time window of their own. */
interface SpanWindow { d0: number; d1: number; animTo(a: number, b: number): void; receive?(a: number, b: number, y?: number): boolean }
/** The view arrived at last, so the next arrival knows whose window it is handed. */
let lastArrived: ViewId | null = null;
const spanWindow = (v: ViewId): SpanWindow | null =>
  v === 'flow' ? Flow
    : v === 'braid' ? Braids.religion
      : v === 'ideology' ? Braids.ideology
        : v === 'conn' ? Conn
          : null;

/** Pan `v`'s window the minimum it takes to hold the global moment. `home` is
 *  the framing that view opens on — everything it has to show. */
function arriveAtMoment(v: ViewId, home?: [number, number]) {
  const held = holdSpan; holdSpan = null;
  const from = lastArrived; lastArrived = v;
  const w = spanWindow(v);
  if (!w || held === v) return;
  const y = TimeStore.year, s = w.d1 - w.d0;
  if (!Number.isFinite(y) || !(s > 0)) return;
  // THE FLOW PLATES TAKE THE WINDOW THEY ARE HANDED (audit N15): the span view being
  // left, or the timeline's own. flow.ts's receive() owns the rules.
  const src = (from !== v && spanWindow(from as ViewId)) || TL;
  if (w.receive && w.receive(src.d0, src.d1, y)) return;
  if (y >= w.d0 && y <= w.d1) return;                     // the reader's framing stands
  if (home && (y < home[0] || y > home[1])) return;       // this view draws nothing there
  // A hair in from the edge rather than flush on it — "comfortable, not merely
  // visible", the same rule centreMark applies on the other axis.
  const pad = s * 0.12;
  const [a, b] = y < w.d0 ? [y - pad, y - pad + s] : [y + pad - s, y + pad];
  w.animTo(a, b);
}

/**
 * PUT A POLITY ON THE FLOW CANVAS — the one implementation, shared by the
 * card's "Show this in ▸ Flow" and by taking a search result while standing on
 * Flow. It does NOT navigate; both callers decide that for themselves.
 *
 * THE STORE IS THE TRACE. flow.ts's localSel() reads the global selection and
 * lights the matching ribbon and its whole lineage, so a 'polity:<id>' write is
 * the entire gesture — exactly as it is for the cube. Framing is a courtesy on
 * top: the flow window belongs to the reader and may be parked a millennium
 * from the thing they just asked for.
 *
 * AND A HIDDEN REGION COMES BACK ON. The region chips are a browsing filter,
 * not a verdict — but a hidden region is CULLED from flow's layout before
 * anything is drawn, so without this the destination lands on a canvas with
 * nothing on it. Done through the shared region set (regions.ts), which the
 * chip bar and Flow.off both follow.
 */
function showInFlow(pid: string) {
  const item = (Flow.items as any[]).find(p => p && p.id === pid);
  const rg = regionOfPolity(item);
  if (rg && !regionOn(rg)) setRegion(rg, true);
  SelStore.set('polity:' + pid);
  const sub = describe('polity:' + pid);
  if (sub) {
    const [f0, f1] = padSpan(...perspectiveSpan(sub));
    holdSpan = 'flow';                         // a chosen framing outranks the arrival pan
    Flow.animTo(f0, f1);
    TimeStore.set(Math.min(f1, Math.max(f0, item ? item.start : (f0 + f1) / 2)), 'ui');   // the needle lands too (N15)
  }
}

/**
 * WHICH VIEW DRAWS THIS BELIEF STREAM — 'braid' for a religion, 'ideology' for
 * an ideology, null when the id is not a stream at all.
 *
 * It used to answer a SYSTEM, because there was one canvas and the answer was
 * "which corpus does it have to be switched to". Now the two corpora are two
 * views, so the answer is a destination — and the routing is a lookup in the
 * data rather than a chip press with a guard around it.
 *
 * The corpus is the authority, not either instance's `items`: the question has
 * to be answerable before either canvas has ever rendered, and it must not
 * change when a reader filters or pans. beliefSystemOf() is braid.ts's, so the
 * table that says which streams a view holds and the routing that sends a
 * reader there cannot disagree.
 */
const BELIEF_VIEW_OF: Record<string, ViewId> = { religion: 'braid', ideology: 'ideology' };

function beliefView(id: string): ViewId | null {
  if (!id.startsWith('belief:')) return null;
  const sys = beliefSystemOf(id.slice(7));
  return sys ? (BELIEF_VIEW_OF[sys] ?? null) : null;
}

/**
 * PUT A BELIEF STREAM ON THE BRAIDED RIVERS — the one implementation, shared by
 * the search and by the selection card's offer, exactly as showInFlow() above
 * is shared by the search and the card's Flow cell.
 *
 * It does NOT navigate; it RETURNS WHERE IT PUT THE THING, and both callers
 * decide for themselves whether to travel there.
 *
 * THE SYSTEM SWITCH IS GONE, AND WITH IT THE THING THAT COULD GO WRONG. This
 * used to press a preset chip on braid's own panel — the item list, the pressed
 * state of the two switches, the note and the framing were one bundle kept in
 * step by initBraid()'s private pick(), and the guard that decided whether to
 * press read `aria-pressed` off the DOM. Every part of that was a way for a
 * reader arriving from search to land on the wrong corpus: rename the attribute
 * and the guard silently stops firing.
 *
 * Now the two corpora are two views, each holding its own items for the whole
 * life of the page, so there is nothing to switch and nothing to keep in step.
 * The routing is a table lookup against the corpus, the instance is picked by
 * the same lookup, and being on the wrong view is not a state the app can
 * reach — the caller navigates to the view this returns.
 */
function showInBeliefs(id: string): ViewId {
  const v = beliefView(id) ?? 'braid';
  const b = Braids[v === 'ideology' ? 'ideology' : 'religion'];
  b.setQuery('');                              // a leftover filter would dim the stream
  // 'search' rather than 'point': the braids draw no anchor this card could hang
  // off (Lab's anchorOf answers only for the timeline family and Connections),
  // and the parked corner is the one place the reader can predict.
  SelCard.select(id, null, null, 'search');
  const sub = describe(id);
  if (sub) {
    const [f0, f1] = padSpan(...perspectiveSpan(sub));
    holdSpan = v;                              // a chosen framing outranks the arrival pan
    b.animTo(f0, f1);
  }
  return v;
}

/* ── THE NOTICE ───────────────────────────────────────────────────────────────
   "when I click Confucius - Daoism and daoisms lane isnt showed up we need to
   somehow present that daoism is in lane that is not here."

   Going to a subject can quietly change the board — a lane arrives, a dial goes
   up — and a board that changed without being asked is only honest if it SAYS
   SO. One line, and nothing else:

     Added “Asia · Beliefs”
     Daoism is not drawn on this timeline

   IT SAYS; IT DOES NOT DO. It carried a button once — [Undo] on the first line,
   [Show in Beliefs] on the second — and both are gone, for the same reason in
   two shapes. The founder on the first: "get rid of the undo - you can just
   remove the lane if you like" — the lane the line names is flashed in the
   panel as the line appears, with its own × on it. And on the second: "Remove
   the 'Show in Beliefs' - instead the card should be able to reach ALL the
   views" — the selection card opens on the same gesture, a hand's width below,
   and its destination row now carries every view including Beliefs. Both
   buttons were a second control for a control already on screen.

   NOT A CONFIRMATION, EITHER. The search has revealed lanes silently since the
   phantom-zoom fix, and gating the identical move behind a dialog when it comes
   from a card would be one app doing one thing two ways.

   NOT THE ACCENT. Minium means WHERE YOU ARE IN TIME and nothing else, so the
   notice is ink on the same over-surface every panel uses. */
interface Notice {
  /** what changed, or why nothing could — one line, past tense, no jargon */
  text: string;
  /** a fresh id per notice, so an identical message re-plays its entry */
  n: number;
}
let noticeN = 0;

/* WHO IS SAYING IT. goToSubject announces its own reveal — it is the only
   caller that can see the DIAL move as well as the lane arrive ("Raised X to
   Y"), which a diff of the id list cannot — so it claims the lane for the
   duration of reveal() and the model-level announcer below stands down. Every
   other route into Layers lands there instead. Cleared the instant reveal()
   returns, so a plan that only raised a dial cannot swallow the next real add. */
let laneClaimed: string | null = null;
/** Which landing is current — centreMark's loop stands down when a newer one
 *  starts. Module-level like laneClaimed: a ref read in a callback the render
 *  passes down trips the compiler's refs-during-render rule. */
let landingGen = 0;

/* ── ARRIVING ON A VIEW LANDS ON THE SELECTION ────────────────────────────────
   "When I have something selected in map and go to timeline I should get zoomed
   in on it — even if I don't click through the window but through main window."
   And: "Same as going between map/timeline/flow — I always move the view to the
   currently selected entity." (Michal, 11. 12. 2026)

   So a switch by tab or key does what the card's own button for that view does
   (Lab's arriveRef) whenever the selection is not on screen there. No memory
   of what a view has already shown: a first version kept one, and the search
   that took Michal to Flow counted as the Timeline having shown it, so 1 went
   nowhere. A selection already in view is left alone, which is what keeps a
   1 → 2 → 1 flip still. */
type Seat = 'tl' | 'map' | 'flow';
const seatOf = (v: ViewId): Seat | null =>
  v === 'zoom' || v === 'vertical' ? 'tl' : v === 'map' ? 'map' : v === 'flow' ? 'flow' : null;

/** Is the selection's mark ON SCREEN on the timeline right now — inside the
 *  time window, its row inside the visible band (under the masthead, above a
 *  phone's bottom-sheet card), not hidden under a side card — and the window
 *  near its scale? "I should get ZOOMED IN on it": a 196-year empire on the
 *  5,000-year default window is a sliver, so a window more than four times its
 *  landing frame (perspectiveSpan) is not showing it. The mark itself, never
 *  the dock's copy at the edge: a docked mark is a mark whose row scrolled away. */
function tlShows(v: ViewId, id: string, sub: Subject): boolean {
  const [pa, pb] = perspectiveSpan(sub);
  if (pb > pa && TL.d1 - TL.d0 > (pb - pa) * 4) return false;
  if (v === 'vertical') {
    const r = VT.anchorOf(id), cv = VT.cv as HTMLCanvasElement | null;
    if (!r || !cv) return false;
    const c = cv.getBoundingClientRect();
    return r.right > c.left && r.left < c.right && r.bottom > c.top && r.top < c.bottom;
  }
  const sc = TL.scroller(), b = TL.cv && TL.cv.clientWidth ? TL.pickBox(id) : null;
  if (!sc || !sc.clientHeight || !b) return false;
  const r = TL.rectOf(b), port = sc.getBoundingClientRect();
  const top = port.top + TL.mastH;
  let bot = port.bottom;
  const card = document.querySelector('.tl-selcard:not([hidden])') as HTMLElement | null;
  if (card) {
    const c = card.getBoundingClientRect();
    if (c.left <= port.left + 8 && c.top > top + (bot - top) * 0.4) bot = Math.min(bot, c.top - 8);
    else {
      // a side card covering the mark's whole visible part (centreMark's test)
      const x0 = Math.max(r.left, port.left), x1 = Math.min(r.right, port.right);
      if (x1 > x0 && x0 >= c.left && x1 <= c.right && r.bottom > c.top && r.top < c.bottom) return false;
    }
  }
  const cy = r.top + r.height / 2;
  return cy > top && cy < bot && r.right > port.left && r.left < port.right;
}

/** Is it on the map as it stands? A polity or a clicked patch: its territory's
 *  interior point is on the canvas (map.ts anchorOf, which answers null when it
 *  is off-screen or not on this snapshot). A person or an event: the map is on
 *  the snapshot nearest the year it happened, which is where the card sends it. */
function mapShows(sub: Subject): boolean {
  const M = WorldMap as any;
  if (!sub.polity && !sub.minimal) return !Number.isFinite(sub.start) || M.ix === M.nearest(Math.round(sub.start));
  return !!M.anchorOf(sub.id);
}

/** Pan the map so the selection's territory sits in the middle of the canvas —
 *  its biggest patch's interior point, the same point anchorOf reports. */
function mapCentreOnSel() {
  const M = WorldMap as any;
  const d = M.size?.(); if (!d) return;
  let f = M.soloFeature();
  const hi = f ? null : M.highlight();
  if (!f && hi) for (const g of (GEO[M.year()] || [])) if ((hi.has(g.sov) || hi.has(g.name)) && (!f || g.area > f.area)) f = g;
  const lp = f ? (f._lp === undefined ? (f._lp = interiorPoint(f)) : f._lp) : null;
  if (!lp) return;
  M.tx = d.cw / 2 - M.px(lp[0]) * M.k * d.s0;
  M.ty = d.ch / 2 - M.py(lp[1]) * M.k * d.s0;
  M.clampPan();
  M.render();
}

/** Is its ribbon in Flow's window? Some of it comfortably inside — a fifth of
 *  the window, or half of its own life — and its region not switched off. */
function flowShows(pid: string): boolean {
  const it = (Flow.items as any[]).find(p => p && p.id === pid);
  if (!it) return true;                                  // Flow does not draw it: nothing to do
  if (it.region && Flow.off.has(it.region)) return false;
  const ov = Math.min(it.end, Flow.d1) - Math.max(it.start, Flow.d0);
  return ov > 0 && (ov >= (Flow.d1 - Flow.d0) * 0.2 || ov >= (it.end - it.start) * 0.5);
}

/** WHAT TO CALL A VIEW ON THE ONE BUTTON THAT GOES THERE. The rail's own word
 *  for it — except the horizontal timeline, where the rail says "Horizontal"
 *  because it is one of two projections in the Timeline group, and the card has
 *  called that destination "Timeline" since it had destinations. */
const destWord = (v: ViewId) => v === 'zoom' ? 'Timeline' : VIEWS[v].seg;

/* didLine() — the landing toast's sentence — is gone with the toast (round 2):
   the temporary lane's own gutter row says "for now · Keep ✕". */

/* A ROW THAT CANNOT ACT IS NOT IN THE ARROW ORDER. A content hit whose thing is
   not drawn on this timeline at all (a belief stream, a spread with no
   footprint) stays in the list because it is still a truthful answer to the
   word, but the cursor steps over it and Enter cannot land on it — the same
   rule the group headers have always followed. */
const canTake = (r: SRow) => !(r.k === 'c' && r.to === null);
const stepSel = (rows: SRow[], from: number, dir: number) => {
  for (let n = 1; n <= rows.length; n++) {
    const i = ((from + dir * n) % rows.length + rows.length) % rows.length;
    if (canTake(rows[i])) return i;
  }
  return from;
};
const firstSel = (rows: SRow[]) => {
  const i = rows.findIndex(canTake);
  return i < 0 ? 0 : i;
};

/* WHAT THE FRAME LOOP WOULD HAVE DONE. The rail readout and the URL are both
   written from the app's ONE rAF loop, so a browser that is not compositing
   leaves them on whatever they booted with — which is how a dropped framing
   shows up as "#railYear still says 1783" rather than as a still canvas.
   frameSettled is module-level and they are component state, so the component
   registers them here, exactly the way it already registers go() through
   shared.ts's setGotoTab. Null whenever no Lab is mounted. */
let settleChrome: (() => void) | null = null;

/**
 * FRAME IT — AND MAKE SURE THE FRAME ACTUALLY LANDS.
 *
 * TL.frameTo does its whole job inside requestAnimationFrame: a 650ms tween
 * whose every step writes d0/d1. A tab that is hidden, occluded, throttled or
 * otherwise not compositing never receives a frame, so the tween never takes a
 * single step and the window never moves at all.
 *
 * Everything else in this gesture is synchronous — the layer is added, the
 * thing is selected, the card opens — so the failure is silent and lopsided,
 * and it wears the exact shape of the bug this whole pass exists to kill: a
 * card open on Cubism over five thousand undisturbed years. Reproduced
 * deterministically by stubbing requestAnimationFrame to a no-op: lane added,
 * card open, selection set, span still [-3000, 2026], #railYear still on the
 * year it booted with.
 *
 * #railYear is stuck for the same reason and it is worth naming: the rail's
 * centre-year observer (and the URL's y=/s=, written from it) rides ONE rAF
 * loop for the whole app. No frames, no publication — so even a window that had
 * moved would not show it.
 *
 * Timers survive that state — clamped to about 1/s in a background tab, but
 * they do run — so one checks up on the tween after it should have finished and
 * lands the window by hand if no frame ever arrived. The by-hand landing is not
 * invented here: it is what animTo already does for itself under
 * prefers-reduced-motion (clamp, write, relatch, paint), plus the centre-year
 * publication the observer would have made a frame later — which is the same
 * thing the URL-restore path at mount already does for the same reason.
 */
/* A LANDING SETS THE MOMENT TO WHERE THE THING BEGINS (audit D2, 10. 12. 2026),
   not to the middle of the frame round it: Mozart read 1774, Ukraine 1986. The
   centre publisher below honours it until the reader's own hand moves the board. */
let landYear: { y: number; at: number } | null = null;
function frameSettled(a: number, b: number, at?: number) {
  const was0 = TL.d0, was1 = TL.d1;
  TL.frameTo(a, b);
  setTimeout(() => {
    if (TL.d0 !== was0 || TL.d1 !== was1) return;    // the tween ran; it owns the window
    const [ca, cb] = clampDomain(a, b);              // never skip the clamp frameTo applies
    TL.d0 = ca; TL.d1 = cb;
    TL._relatch = true;
    TL.paint();
    SelCard.reanchor();
    const c = at !== undefined && Number.isFinite(at) ? Math.round(at) : Math.round((ca + cb) / 2);
    if (Number.isFinite(c)) TimeStore.set(c, 'tl');
    // the rail and the URL ride the same dead loop — push them by hand too
    settleChrome?.();
  }, 900);                                           // animTo's tween is 650ms
}

interface UrlState { v: ViewId | null; y: number | null; s: number | null; sel: string | null; layer?: LayerId | null }

const subNever = () => () => {};
const readDebug = () => new URLSearchParams(location.search).has('debug');

function readUrl(): UrlState {
  const none: UrlState = { v: null, y: null, s: null, sel: null };
  if (typeof location === 'undefined') return none;
  try {
    const q = new URLSearchParams(location.search);
    const rv = q.get('v'), ry = q.get('y'), rs = q.get('s');
    const y = ry === null ? NaN : Number(ry);
    const sp = rs === null ? NaN : Number(rs);
    return {
      v: rv && isLegacyMap(rv) ? 'map' : rv && (ORDER as string[]).includes(rv) ? rv as ViewId : null,
      layer: rv && isLegacyMap(rv) ? LEGACY_MAP[rv] : null,
      y: Number.isFinite(y) && y >= YMIN ? Math.min(Math.round(y), YNOW) : null,   // ?y= past today lands on today
      s: Number.isFinite(sp) && sp > 0 ? sp : null,
      sel: (q.get('sel') || '').slice(0, 200) || null,
    };
  } catch { return none; }
}

// ── Icons ───────────────────────────────────────────────────────────────────
const I = {
  mark: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3"><circle cx="8" cy="8" r="6" /><path d="M8 2v12M2 8h12" /><ellipse cx="8" cy="8" rx="2.7" ry="6" /></svg>,
  search: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></svg>,
  // A QUESTION MARK, NOT AN i. "Turn it instead to help icon." The ⓘ said
  // "there is information about this" — true, and useless, because everything
  // on screen is information. The popover behind it answers "what am I looking
  // at and what can I do here", which is a question, and the keyboard route to
  // it has always been the ? key. Now the glyph, the shortcut and the footer
  // hint all spell the same character.
  help: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><circle cx="8" cy="8" r="6.2" /><path d="M6.15 6.1a1.95 1.95 0 1 1 2.15 2.72v1.05" strokeLinecap="round" /><path d="M8.3 11.9v.5" strokeLinecap="round" /></svg>,
  prev: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M10 3.5L5.5 8l4.5 4.5" /></svg>,
  next: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5" /></svg>,
  close: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>,
  plus: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" /></svg>,
  minus: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M3.5 8h9" /></svg>,
  // ROUND 3 · G — the rail's view controls are icons: reset, and play/pause
  // (both glyphs drawn; aria-pressed picks one in CSS, so the renderers that
  // own the toggle never have to touch the markup)
  reset: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.2 6.2A5 5 0 1 1 3 9.5" /><path d="M2.8 2.8v3.6h3.6" /></svg>,
  play: <svg className="tl-play__on" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.4v9.2a.5.5 0 0 0 .76.43l7.3-4.6a.5.5 0 0 0 0-.86l-7.3-4.6A.5.5 0 0 0 5 3.4z" fill="currentColor" /></svg>,
  pause: <svg className="tl-play__off" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="3.5" width="2.6" height="9" rx=".8" fill="currentColor" /><rect x="9.4" y="3.5" width="2.6" height="9" rx=".8" fill="currentColor" /></svg>,
  // The wordmark's one affordance. 1.5 rather than the 1.3 the mark's own glyph
  // uses, because it is drawn at 9px and a 1.3 stroke disappears there — and it
  // is painted --tl-ink-3 by shell.css, a step quieter than the word it follows,
  // so it announces the menu without making the mark loud again.
  chev: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M3.5 6L8 10.5 12.5 6" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  // ROUND 3 · G — the view's own settings, folded into one icon in the year rail
  // on a phone (the panel opens as a sheet from it instead of lying on the plot)
  tune: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true"><path d="M2.5 5h6M11.5 5h2M2.5 11h2M7.5 11h6" /><circle cx="10" cy="5" r="1.5" /><circle cx="6" cy="11" r="1.5" /></svg>,
  // THE TOP BAR, round 3 (Dec 2026): the app menu's trigger and its rows
  more: <svg viewBox="0 0 16 16" aria-hidden="true"><g fill="currentColor"><circle cx="3.5" cy="8" r="1.25" /><circle cx="8" cy="8" r="1.25" /><circle cx="12.5" cy="8" r="1.25" /></g></svg>,
  auto: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><circle cx="8" cy="8" r="5.5" /><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" stroke="none" /></svg>,
  sun: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true"><circle cx="8" cy="8" r="2.8" /><path d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M3.6 12.4l1-1M11.4 4.6l1-1" /></svg>,
  moon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true"><path d="M13 9.6A5.4 5.4 0 0 1 6.4 3a5.4 5.4 0 1 0 6.6 6.6z" /></svg>,
  book: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 3.2c2-.6 3.8-.4 5.5.8 1.7-1.2 3.5-1.4 5.5-.8v9.4c-2-.6-3.8-.4-5.5.8-1.7-1.2-3.5-1.4-5.5-.8zM8 4v9.4" /></svg>,
  keys: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true"><rect x="1.8" y="4" width="12.4" height="8" rx="1.6" /><path d="M4.5 6.8h.01M7 6.8h.01M9.5 6.8h.01M12 6.8h.01M5 9.4h6" /></svg>,
  check: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>,
  back: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9.5 3.5L5 8l4.5 4.5" /></svg>,
};

/* ONE RESET, SIX VIEWS. "Reset view" was implemented separately in six places
   — #tlReset, #btnReset, #flowAll, braid's re-press of the active preset,
   #connReset and the cube's [data-v=home] — with three different titles and two
   different label texts ("Whole span", "Home"). The act is identical everywhere:
   put the framing back. So there is one component that draws it, and a view
   supplies either a handler or the id its own renderer already binds. First
   child of WHERE YOU ARE, on every view that has one. */
function ResetBtn(o: { id?: string; dataV?: string; title: string; onClick?: () => void }) {
  // ROUND 3 · G: an icon in the year rail now; the act is in the label, the
  // view's own sense of "home" in the tooltip.
  return (
    <button type="button" className="tl-iconbtn" id={o.id} data-v={o.dataV} aria-label="Reset view"
      title={`Reset view — ${o.title}`} onClick={o.onClick}>{I.reset}</button>
  );
}

/* ONE TRANSPORT, THREE VIEWS. Map's play, Habitation's play and the Cube's play
   were three separately-written buttons doing one thing, in two different orders,
   with two different initial labels ("▶ Play" on the map, which map.ts then
   rewrote to "Play" the first time you pressed it) and only two of the three
   carrying aria-pressed.

   The label of the middle button belongs to whichever renderer owns the clock —
   map.ts, population.ts and cube.ts all write its textContent — so it must stay a
   TEXT button and must never be given an <svg> child. That contract used to be
   stated in three separate comments in three files; it is stated once, here.

   `unit` is the noun the tooltips use (snapshot, slice); `data` is the cube,
   which reaches its three buttons through #cubeStep [data-a] and keys its
   tooltips to [ and ] rather than ← and →.

   THESE TWO ARE MODULE-LEVEL COMPONENTS, NOT CLOSURES IN THE BODY. A component
   declared inside a render gets a new identity every render, so React unmounts
   and remounts its subtree — which would throw away the label map.ts had written
   into #btnPlay on every state change in the shell. */
function Transport(o: {
  prevId?: string; playId?: string; nextId?: string; unit: string;
  onPrev?: () => void; onNext?: () => void; data?: boolean;
}) {
  return (
    <div className="tl-cluster tl-transport" id={o.data ? 'cubeStep' : undefined}>
      <button className="tl-iconbtn" id={o.prevId} data-a={o.data ? 'prev' : undefined}
        aria-label={`Previous ${o.unit}`} title={`Previous  ${o.data ? '[' : '←'}`}
        onClick={o.onPrev}>{I.prev}</button>
      {o.data
        ? <button className="btn" id={o.playId} data-a="play"
            aria-label="Play through time" aria-pressed="false">Play</button>
        : o.playId && <button type="button" className="tl-iconbtn tl-play" id={o.playId}
            aria-label="Play through time" title="Play / pause" aria-pressed="false">{I.play}{I.pause}</button>}
      <button className="tl-iconbtn" id={o.nextId} data-a={o.data ? 'next' : undefined}
        aria-label={`Next ${o.unit}`} title={`Next  ${o.data ? ']' : '→'}`}
        onClick={o.onNext}>{I.next}</button>
    </div>
  );
}

/** THE STEP FOLLOWS THE ZOOM (time controls, Dec 2026): "instead of having the
 *  10-year, 100-year, or one [year buttons] … when I hold the button, we can go
 *  faster." One ‹ and one ›, and what a tap moves is read off the bar's own
 *  window — about a fortieth of the years it shows, snapped down to a power of
 *  ten (1, 10, 100 … years; in deep time the same in My). The window is shared
 *  by every view (timerail.ts Rail), so Timeline and Map step alike. */
const STEP_PER_SPAN = 40;
const snapDecade = (x: number) => Math.pow(10, Math.floor(Math.log10(Math.max(1, x))));
/** "+10 y", "−1 My": what the pill's label says while stepping */
const fmtStep = (r: number) => r >= 1e9 ? `${r / 1e9} Gy` : r >= 1e6 ? `${r / 1e6} My`
  : `${r.toLocaleString('en')} y`;
const sayStep = (r: number) => r >= 1e9 ? `${r / 1e9} billion years` : r >= 1e6 ? `${r / 1e6} million years`
  : r === 1 ? '1 year' : `${r.toLocaleString('en')} years`;
/** a held ‹ › starts repeating after HOLD_MS, every REPEAT_MS, and goes up one
 *  decade for every DECADE_MS held (at most MAX_DECADES) */
const HOLD_MS = 400, REPEAT_MS = 140, DECADE_MS = 1500, MAX_DECADES = 1, LABEL_MS = 800;
/** a window view's Play: this many of today's steps a second */
const PLAY_STEPS_PER_S = 8;

export default function Lab() {
  const [view, setView] = useState<ViewId>(DEFAULT_VIEW);
  /* A TOUCH SCREEN HAS NO WHEEL, so the Map's help names the rail instead. */
  const coarse = useSyncExternalStore(
    cb => { const m = matchMedia('(pointer: coarse)'); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); },
    () => matchMedia('(pointer: coarse)').matches,
    () => false,
  );
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  /* THE TOP BAR'S ONE POPOVER (round 3, Dec 2026). "this is still not modern,
     find a better way to do this top meanu" (Michal, 10. 12. 2026). The globe is
     the brand and nothing hangs off it; the app menu (theme, notes, sources,
     reset, shortcuts) sits on the right, and the narrow-width modes menu is the
     same AnchoredMenu. One flag, because two open at once is not a state. */
  const [menu, setMenu] = useState<null | 'app' | 'modes'>(null);
  const [menuPage, setMenuPage] = useState<'main' | 'sources' | 'keys'>('main');
  const closeMenu = useCallback((refocus: boolean) => {
    setMenu(m => {
      if (refocus && m) document.getElementById(m === 'app' ? 'appMenuBtn' : 'subBtn')?.focus();
      return null;
    });
    setMenuPage('main');
  }, []);
  /* TWO FLAGS FOR ONE POPOVER, because it has to be seen LEAVING.
     `notesOpen` is what the reader asked for; `notesVis` is whether the element
     is still in the layout. Opening sets both; closing drops `notesOpen` at
     once — so aria-expanded, the ? key and Escape are all instantly honest —
     and holds `notesVis` until the exit animation has actually run
     (onAnimationEnd below). Without the second flag `hidden` lands on the same
     frame as the close and there is nothing left on screen to animate. */
  const [notesVis, setNotesVis] = useState(false);
  // TWO PANELS, TWO ANSWERS. "you might want to hide/show both" — so Controls
  // and Reading each keep their own, and each wears the same chevron in the
  // same corner of its own header. Null means "nobody has said", which resolves
  // to the width: a column on a desktop, a folded sheet on a phone.
  const [collapsedBy, setCollapsedBy] = useState<boolean | null>(null);
  const [readCollapsedBy, setReadCollapsedBy] = useState<boolean | null>(null);
  // THE DOCKED "RELATED" PANEL IS CLOSED BY DEFAULT. The selection card carries
  // the top three or four relations already; the dock exists for the moment you
  // want the whole ranked list, and it is reached from the card's
  // "All connections →". Opening it costs 92px of a shared column otherwise.
  const [relOpen, setRelOpen] = useState(false);
  // What the last navigation had to change about the board, and how to take it
  // back. Null almost always — the common case is that nothing had to change.
  const [notice, setNotice] = useState<Notice | null>(null);
  const booted = useRef(false);
  // WHERE EACH SPAN VIEW OPENS. Conn computes its default span from the corpus
  // (connections.ts, "default span: everything the spreads cover") and the other
  // three carry theirs in their own config, so the only honest reset — and the
  // only honest answer to "what can this view show at all" — is the framing each
  // one actually arrived at. Read once, after init, rather than four copies of
  // those numbers written down here. Feeds two things: the Connections panel's
  // Reset, and arriveAtMoment's refusal to pan a view onto a moment it has
  // nothing to draw at.
  const spanHome = useRef<Partial<Record<ViewId, [number, number]>>>({});
  // Coming back to a group should return you to where you were in it. Seeded
  // from GROUP_DEFAULT; the vertical port flips that seed, not this.
  const lastMember = useRef<Record<string, ViewId>>({ ...GROUP_DEFAULT });
  // Which views' field notes have been read. Deliberately NOT React state: the
  // markup ships with the dot on (correct for a first visit, and identical on
  // the server), and an effect clears it once localStorage has been consulted.
  const seen = useRef<Set<string>>(new Set());
  /* ?debug=1 shows the internal and experimental doors (round 2: "some look
     like a demo features"). Read once; a URL flag never changes under a page. */
  const debug = useSyncExternalStore(subNever, readDebug, () => false);
  // ROUND 3 · G: the Controls panel is a sheet you open from the rail's View
  // options at every width now, so "nobody has said" means closed.
  const collapsed = collapsedBy ?? true;
  const readCollapsed = readCollapsedBy ?? true;   // round 3 · G: one rail line until asked
  const viewRef = useRef<ViewId>(view);
  // Declared FIRST so it is up to date before any effect below reads it.
  useEffect(() => { viewRef.current = view; });
  // The card is wired ONCE, at boot, and its two navigation verbs are defined
  // far below (they need go() and flashLayer()). Same shape as viewRef: the
  // wiring closure reads the ref, so it can never be holding a stale copy.
  const goToRef = useRef<((id: string) => void) | null>(null);
  const showTlRef = useRef<((id: string) => void) | null>(null);
  /** The arrival landing (set where goToSubject exists, called by the view effect). */
  const arriveRef = useRef<((v: ViewId) => void) | null>(null);
  /** The card's zoom to selection (SelCard wiring.locate) — landHere, forced. */
  const locateRef = useRef<((id: string) => void) | null>(null);
  const flashRef = useRef<((lane: string) => void) | null>(null);
  /** the card's context menu: land a subject in one lane context (see landIn) */
  const landInRef = useRef<((id: string, ctx: LaneCtx) => void) | null>(null);

  const meta = VIEWS[view];
  // A HIDDEN view (Concepts, and a deep link to Connections or the Cube) is
  // outside the switcher, so NOTHING in the switcher is selected while it is
  // open — a rail that says MAP over a page of concept cards lies.
  // (No `members`/`groupLabel` derivation any more: the group's word and its
  // members are read straight off the GROUPS entry the tab is being built from,
  // so the menu under MAP can never be Flow's list — which a derivation off the
  // ACTIVE view would have made possible the moment a tab could open a group it
  // is not standing in.)
  const group = HIDDEN.has(view) ? '' : groupOf(view);

  // ── view state ────────────────────────────────────────────────────────────
  // Tolerates unknown ids, and maps the legacy alias 'sketch' -> 'braid'.
  // gallery.ts still emits data-goto="sketch" on three cards (SHELL does not own
  // that file in this pass), so all three land on Beliefs rather than on Beliefs,
  // Horizon and Habitation respectively. Logged as a follow-up.
  // ── field notes ───────────────────────────────────────────────────────────
  // Declared HERE, above go(), because the first-visit auto-open below has to
  // run from inside the navigation itself rather than from an effect on `view`.
  // `at` is passed explicitly on that path: viewRef is synced by an effect, so
  // during the click that changes the view it still holds the OLD one.
  const openNotes = useCallback((open: boolean, at?: ViewId) => {
    const v = at ?? viewRef.current;
    setNotesOpen(open);
    if (open) setNotesVis(true);           // unhide NOW; the exit is what waits
    if (!open) return;
    if (!seen.current.has(v)) {
      seen.current.add(v);
      try { localStorage.setItem('tl-notes-seen', JSON.stringify([...seen.current])); } catch { /* ignore */ }
    }
  }, []);

  /* THE NOTES NO LONGER OPEN THEMSELVES. The first-visit panel was another
     everything-at-once window; a view's first visit now gets one short tip
     (Onboarding.tsx, Hints), and the dot on "?" still says a view has notes. */

  const go = useCallback((id: string) => {
    if (isLegacyMap(id)) { const l = LEGACY_MAP[id]; if (l) MapLayers.set(l, true); setView('map'); return; }
    const v = (id === 'sketch' ? 'braid' : id) as ViewId;
    if (!VIEWS[v]) return;
    setView(v);
  }, []);
  useEffect(() => { setGotoTab(go); }, [go]);


  /**
   * The URL, written from state. Every route into a view goes through setView
   * — the switcher, the seg, ⌘K, the gallery's data-goto, the card's actions —
   * so writing it from the view EFFECT covers all of them at once instead of
   * from five call sites.
   *
   * Throttled at 500ms rather than the 300 you would guess: Safari rate-limits
   * replaceState to 100 calls per 30 seconds and starts throwing after that,
   * and 300ms of continuous panning sits exactly on that limit. The string is
   * compared first, so a still app writes nothing at all.
   *
   * IT REPORTS WHETHER THE URL IS NOW THE STATE. The old note here claimed
   * there was no trailing-edge problem, "the rAF loop this rides keeps running
   * after a gesture ends — so the last state always lands". The loop does keep
   * running, but it only CALLS this when its key changes, and the key stops
   * changing the instant a tween finishes. So the final write of any gesture
   * that settled inside the 500ms window was refused and never asked for again:
   * a frame to 1875–1955 left ?y=1543&s=338 in the bar, a mid-tween state,
   * permanently. Returning false for "deferred, ask me again" is what lets the
   * loop below close that edge.
   */
  const urlRef = useRef({ t: 0, q: '' });
  const writeUrl = useCallback((force = false): boolean => {
    if (typeof history === 'undefined' || !history.replaceState) return true;
    try {
      const p = new URLSearchParams(location.search);
      p.set('v', viewRef.current);
      // ON A FLOW PLATE THE URL IS THAT PLATE'S WINDOW (audit N15), with the moment as y
      // while it is on screen and the plate's centre when it is not
      const fv = viewRef.current, fw = fv === 'flow' || fv === 'braid' || fv === 'ideology' ? spanWindow(fv) : null;
      const yr = fw && !(TimeStore.year >= fw.d0 && TimeStore.year <= fw.d1) ? (fw.d0 + fw.d1) / 2 : TimeStore.year;
      p.set('y', String(Math.round(yr)));
      const span = Math.round(fw ? fw.d1 - fw.d0 : TL.d1 - TL.d0);
      if (Number.isFinite(span) && span > 0) p.set('s', String(span));
      // the selection rides along so a shared link opens on the same card
      if (SelStore.id) p.set('sel', SelStore.id); else p.delete('sel');
      const q = p.toString();
      if (q === urlRef.current.q) return true;                      // already the state
      const now = performance.now();
      if (!force && now - urlRef.current.t < 500) return false;     // deferred — ask again
      urlRef.current = { t: now, q };
      history.replaceState(history.state, '', location.pathname + '?' + q + location.hash);
      return true;
    } catch { return true; /* a URL is a convenience; it may never break the app */ }
  }, []);
  useEffect(() => {
    const base = document.title;
    // the tab and the browser history name the selection; the page stays static
    return SelStore.subscribe(() => {
      writeUrl(true);
      const s = describe(SelStore.id);
      document.title = s ? `${s.name} · ${base}` : base;
    });
  }, [writeUrl]);

  // READ ONCE, DURING THE FIRST RENDER, and never again — because writeUrl()
  // starts overwriting these params from the view effect on the very same
  // commit, and the boot fetches only land several hundred milliseconds later.
  // Reading the URL again inside boot() would read our own default state back.
  // Populating a ref during render is safe here: it is not rendered output, so
  // there is nothing for hydration to mismatch on.
  const url0 = useRef<UrlState | undefined>(undefined);
  if (url0.current == null) url0.current = readUrl();

  // Restoring the VIEW is a mount effect rather than a lazy useState initial
  // value, because the page is prerendered: reading location during the first
  // render would be a hydration mismatch. It costs one extra render, which is
  // invisible — the data has not landed yet, so the loading overlay is still up
  // and no canvas has painted.
  useEffect(() => {
    const v0 = url0.current?.v, l0 = url0.current?.layer;
    if (l0) MapLayers.set(l0, true);
    if (v0) setView(v0);
  }, []);

  // ── boot ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    try {
      const raw = localStorage.getItem('tl-notes-seen');
      if (raw) seen.current = new Set(JSON.parse(raw) as string[]);
    } catch { /* private mode — the dot just stays on */ }
    (async () => {
      try {
        const grab = async (u: string) => {
          const r = await fetch(u); if (!r.ok) throw new Error(`${u} → HTTP ${r.status}`); return r.json();
        };
        // THE ATLAS IS NOT HERE. worlds.json is 599 KB of border geometry — 87%
        // of what this Promise.all used to weigh — and the default view draws no
        // map. It is fetched after first paint instead (warmAtlas below), and
        // forced early by any view that actually needs borders.
        const [datasets, lanes, polities] = await Promise.all([
          grab('/data/datasets.json') as Promise<Datasets>,
          grab('/data/lanes.json').catch(() => ({ lanes: [] })),   // curated lanes; tolerant
          // The time-gated polity → sovereign alias table. The cube already
          // fetches this from inside its own chunk; the map's territory
          // highlight needs it WITHOUT paying for three.js, so it is loaded
          // here and handed to subject.ts. Same posture as the rest: tolerant.
          grab('/data/polities.json').catch(() => ({ polities: [] })),
          loadRelations(),                       // Connections; a miss must not stop the boot
          loadPopulation(),                      // Map · Habitation; same posture
        ]);
        initData(datasets);
        setLanes(lanes);                         // AFTER initData: lane members append to EVENTS pre-classified
        setPolityAliases(polities);
        setSearchAliases(polities);
        boot();
        // THE TIME STATE, restored before the first paint. Both halves matter:
        // the window WITHOUT the moment would be undone the instant the tab
        // renders, because ensureYearVisible() re-centres the window on a
        // moment that falls outside it — the restored framing would lose an
        // argument with a courtesy. Setting the moment to the window's centre
        // is exactly what the centre-year observer would do a frame later, so
        // the two agree from the start and nothing moves.
        const u0 = url0.current ?? readUrl();
        if (u0.y !== null) {
          // CLAMPED, like every other path that writes the window: a Map link
          // at 1994 carrying a 5,000-year span would otherwise centre the
          // timeline on 1994 and hand the reader 2,500 years of empty future.
          //
          // A LINK FROM ANY OTHER VIEW KEEPS ITS MOMENT AT THE CENTRE. The
          // clamp SHIFTS a window, so `?v=map&y=1783&s=5026` became
          // −2246…2780, whose centre is 267 — and the timeline then handed the
          // map back 400 CE. Off the timeline the span was never the reader's
          // choice, so it is narrowed near the present (h ≤ ago/0.72, the
          // arrival rule) and, in deep time, sized to the moment: a few
          // thousand years centred on 300 Ma is an empty sliver. A timeline
          // link's window IS the reader's framing, and is only clamped.
          if (u0.s !== null) {
            const ago = YREF - u0.y, onTl = u0.v === 'zoom' || u0.v === 'vertical';
            const h = onTl || !(ago > 0) ? u0.s / 2 : ago >= 1e6 ? ago * 0.6 : Math.min(u0.s / 2, ago / 0.72);
            const [a, b] = clampDomain(u0.y - h, u0.y + h); TL.d0 = a; TL.d1 = b;
          }
          WorldMap.syncToYear(u0.y);
          TimeStore.set(u0.y, 'ui');
        }
        // A LINK THAT NAMES A SELECTION opens on it. Map-only peoples are known
        // only once the derived polities load, so an unknown id waits for them.
        if (u0.sel) {
          const sel = u0.sel;
          const land = () => { if (describe(sel)) { goToRef.current?.(sel); return true; } return false; };
          setTimeout(() => { if (!land()) loadDerivedPolities().then(() => { land(); }, () => {}); }, 0);
        }
        // WHAT THE SELECTION CARD CAN DO. Lab is the only module that knows all
        // ten views, so the card's verbs are injected from here rather than
        // imported — which is also why selcard.ts can be imported BY the
        // renderers without a cycle.
        SelCard.wire({
          // THE CORE LOOP. "Zoom to X" on the timeline, "See on timeline" on
          // the map and a row in the card's own Connections list are all the
          // same move — put that subject on the timeline — so they are all one
          // call now. goToSubject() earns the frame first (plan, reveal, then
          // select and frame) exactly as the search box does, and says what the
          // board had to give up. It writes no year of its own: the centre-year
          // observer below turns the new window into the new moment, once, in
          // one place.
          showOnTimeline: (id) => { showTlRef.current?.(id); },
          // the card's context line: land on the subject, then light its lane
          showLane: (id, lane) => { showTlRef.current?.(id); flashRef.current?.(lane); },
          landIn: (id, ctx) => { landInRef.current?.(id, ctx); },
          // ZOOM TO SELECTION: the view you are on, framed on it, always
          locate: (id) => { locateRef.current?.(id); },
          goTo: (id) => { goToRef.current?.(id); },
          // AT THE CURRENT GLOBAL YEAR — syncToYear moves the map to the nearest
          // snapshot without writing TimeStore back, so the rail keeps reading
          // where YOU are while the map draws the nearest atlas it has.
          //
          // WITH A YEAR, the card has decided the subject is not drawn at the
          // current one and is sending you to where it is. That IS a move
          // through time, not a projection of the year you are on, so the store
          // is written and the whole app follows — rail, URL, timeline cursor.
          // The two cases differ exactly in whether the year was your choice.
          seeOnMap: (year) => {
            if (year != null && Number.isFinite(year)) {
              // stop(), then repaint BY HAND. syncToYear only moves the index —
              // it does not draw — and go('map') is a no-op when the card was
              // pressed FROM the map, which is the common case for this branch.
              // Without the explicit render the borders changed underneath a
              // headline still reading the year you left. Same order the rail's
              // own map scrub uses: store first, then paint.
              WorldMap.stop();
              WorldMap.syncToYear(year);
              TimeStore.set((WorldMap as any).year(), 'map');
              WorldMap.render();
              // the card's jump is not the reader moving time on the map: the
              // timeline does not chase it on the way back
              tlSeenYear = TimeStore.year;
            } else {
              WorldMap.syncToYear(TimeStore.year);
            }
            go('map');
          },
          /* SHOW THIS IN FLOW. "Timeline / Map / Cube — i am missing Flow here!"
             The card knows the destination exists; this file is the only module
             that knows what to do about it. The doing is showInFlow() above —
             shared with the search, so one polity cannot be revealed two
             different ways depending on which control asked. */
          showInFlow: (pid) => { showInFlow(pid); go('flow'); },
          /* SHOW THIS IN CONNECTIONS. "I should be able to see Connections are
             in active state and an option to view him in Timeline. Now he just
             shows Timeline button in non-active state." Standing on Connections
             with Leonardo open, the card's destination row did not contain
             Connections at all, so it could not mark "you are here" and its one
             Timeline cell read as inert.

             THE SAME CALL landingFor MAKES. A relation clicked while already on
             this view and this cell pressed from another one are the same act
             with two triggers, so they are one function — showInConnections()
             above, which also resolves the same-as twin. go() is the only part
             that belongs here, and it is a no-op when you are already on conn,
             which is exactly when the cell is drawn inverted. */
          showInConnections: (id) => { showInConnections(id); go('conn'); },
          traceInCube: (pid) => { Cube.select(pid); go('cube'); },
          /* SHOW THIS IN BELIEFS. "Remove the 'Show in Beliefs' - instead the
             card should be able to reach ALL the views." The doing did not
             change at all — showInBeliefs() above is the same function that
             used to hang off the notice's button. Only the control it hangs off
             did: it is a cell in the card's destination row now, beside Timeline
             and Cube, permanent rather than a button that appears for twelve
             seconds.

             AND IT IS ONE CELL LANDING ON TWO VIEWS. The card offers "Beliefs"
             for anything describe() calls a stream, and half those streams are
             ideologies — so where the cell goes is a fact about the SUBJECT, not
             a constant. showInBeliefs() answers with the view it put the stream
             on and go() takes that, which is why the card can keep one cell and
             one label while the app has two belief views. */
          showInBeliefs: (id) => go(showInBeliefs(id)),
          allConnections: () => setRelOpen(true),
          mapYear: () => (WorldMap as any).year(),
          anchorOf: (id) => {
            const v = viewRef.current;
            if (v === 'zoom') return TL.anchorOf(id);
            if (v === 'vertical') return VT.anchorOf(id);
            // Connections draws the same marks as the timeline now, so it can
            // say where they are — without this the card opened there but had
            // nowhere to point, and fell back to its parked corner.
            if (v === 'conn') return Conn.anchorOf(id);
            if (v === 'map') return (WorldMap as any).anchorOf(id);   // the territory's interior point
            return null;
          },
        });
        spanHome.current = {
          flow: [Flow.d0, Flow.d1],
          braid: [Braids.religion.d0, Braids.religion.d1],
          ideology: [Braids.ideology.d0, Braids.ideology.d1],
          conn: [Conn.d0, Conn.d1],
        };
        SelCard.setView(viewRef.current);
        setReady(true);
        // THE ATLAS, AFTER THE PIXELS. warmAtlas() waits for the first idle after
        // this paint, so a reader who never opens the map pays nothing for it and
        // a reader who does finds it already in hand; a view that needs it sooner
        // (?v=map) forces it from its own render. The repaint is for the views
        // that read GEO without asking for it — Borders repaints itself, Horizon
        // and Habitation do not.
        warmAtlas();
        onAtlas(() => rerenderAll());
      } catch (e: any) {
        console.error(e);
        setError(String(e?.message || e));
      }
    })();
    // `go` is a useCallback([]) — stable, so listing it cannot re-run the boot
    // (and booted.current would refuse a second run anyway). It is listed
    // because the card's wiring closes over it.
  }, [go]);

  // ═══ THE TIME RAIL ═══════════════════════════════════════════════════════
  // One scale mapping (timerail.ts) drives the index, the ticks and the
  // span bracket. Both runtime inputs are set every time the index moves and on
  // resize: --tl-index-pos is a percentage of the SCALE, --tl-index-x is that
  // same point in stage pixels (the scale is inset by the readout and the
  // transport, the canvas is not). Driving both from the percentage alone puts
  // them about 9% apart at 1440px.
  //
  // EACH IS WRITTEN ON THE ONE ELEMENT THAT READS IT, never on #app. A custom
  // property on the app root re-styles the whole tree, and the index moves on
  // every frame of a pan: with the old offsetLeft read straight after it, that
  // was a forced ~10ms restyle of everything per frame at 4x throttle (perf
  // trace, 11. 12. 2026). The scale's box is cached for the same reason and
  // dropped when the scale or the window resizes (railBox below).
  /**
   * WHERE THE READER IS POINTING, IN YEARS — asked of the renderer, in the
   * renderer's own coordinates, and null when the pointer is not on the canvas.
   *
   * "Where you're in cursor is the specific date where you are in time." On a
   * span view the window's CENTRE is an artefact of the arithmetic — the
   * founder's "the middle orange line in timeline is pretty arbitrary" — and
   * the cursor is the one moment on a span view that a person actually chose.
   * So minium keeps its single sanctioned meaning, "where you are in TIME", and
   * points at the thing the reader is pointing at.
   *
   * EACH RENDERER IS ASKED IN ITS OWN LANGUAGE, because each one has its own
   * plot inset and its own axis. Two of them publish a real inverse — TL.ix()
   * and VT.it() — and those are called rather than reimplemented; flow and
   * connections are linear in years across their plot, so the window and the
   * inset are the whole mapping. Every constant here is the renderer's own
   * public property (TL.gutter(), VT.GY/PAD/H, Flow.PAD) except the 12px
   * connections gutter, which that file writes as a literal in every one of its
   * own handlers and has no accessor for. Braid draws no cursor year at all, so
   * it answers null and the index falls back below.
   */
  const cursorYear = (v: ViewId): number | null => {
    try {
      if (v === 'zoom') {
        const cv = TL.cv; if (!cv || TL.hoverX == null) return null;
        const G = TL.gutter();
        return TL.ix(TL.hoverX, G, cv.clientWidth - G - 10);
      }
      if (v === 'vertical') {
        const cv = VT.cv; if (!cv || VT.hoverY == null) return null;
        return VT.it(VT.hoverY, VT.GY, VT.H - VT.GY - VT.PAD);
      }
      if (v === 'flow') {
        const cv = Flow.cv; if (!cv || Flow.hoverX == null) return null;
        const G = Flow.PAD;
        return Flow.d0 + (Flow.hoverX - G) / (cv.clientWidth - G * 2) * (Flow.d1 - Flow.d0);
      }
      if (v === 'conn') {
        const cv = Conn.cv; if (!cv || Conn.hoverX == null) return null;
        return Conn.d0 + (Conn.hoverX - 12) / (cv.clientWidth - 24) * (Conn.d1 - Conn.d0);
      }
    } catch { /* a renderer mid-boot has no canvas — the fallback covers it */ }
    return null;
  };
  /* THE POINTER LEAVES; THE MOMENT DOES NOT. A cursor that took the index with
     it off the canvas would blank the one mark that says where you are every
     time the hand went to a panel. So the last place pointed at is held, and
     only a reader who has not pointed at this canvas at all falls back to the
     global moment — which is what the rest of the app means by "where you are"
     and, on the timeline, is the window's centre. */
  const heldCursor = useRef<number | null>(null);
  /** #railScale's offsetLeft/offsetWidth, read once and kept until it resizes */
  const railBox = useRef<{ left: number; width: number } | null>(null);

  /* RAIL LABELS NEVER TOUCH: the bar's labels come from shared.ts timeTicks,
     which culls by measured label width before anything is drawn (timerail.ts
     railPaint), so the old after-the-fact thinning pass is gone with the fixed
     labels it thinned. */

  /** Where the bar stands for its step buttons: the moment on a one-year view,
   *  the window's centre and span (in the scrub's own terms) on a window view. */
  const railNow = (): { year: number; span: number | null } | null => {
    const v = viewRef.current, mode = VIEWS[v].rail;
    if (mode === 'live') return { year: v === 'map' ? WorldMap.exactYear() : v === 'pop' ? Pop.year() : Horizon.year, span: null };
    if (mode !== 'span') return null;
    const s: any = v === 'flow' ? Flow : v === 'braid' ? Braids.religion
      : v === 'ideology' ? Braids.ideology : v === 'conn' ? Conn : TL;
    const d0 = Number(s.d0), d1 = Number(s.d1);
    return { year: v === 'zoom' || v === 'vertical' ? ty((tv(d0) + tv(d1)) / 2) : (d0 + d1) / 2, span: d1 - d0 };
  };
  /* ═══ THE TIME CONTROLS: ‹ ▶ › ABOVE THE YEAR ═══════════════════════════════
     "the play button and the year jumps could be on the left, right above the
     year … when I hold the button, we can go faster." One back, one forward,
     one play. A tap moves one step (ctlStep: a fortieth of the bar's window,
     snapped to a decade); a hold repeats after HOLD_MS and climbs a decade for
     every DECADE_MS held, and a small label says what each step is. */

  /** What one tap moves right now, in years, measured AT the moment: the bar's
   *  window in v (timerail.ts) over STEP_PER_SPAN, turned into years where you
   *  stand — so a window straddling the 10,000-year seam does not hand 1783 CE
   *  a step sized for 8 Ma.
   *  `mult` scales the step ON THE RULER (in v), not in years: in deep time a
   *  held ×100 is a hundred times the distance you see move, where ×100 in
   *  years would compound into a jump past the Big Bang. In history the two
   *  are the same thing. */
  const ctlStep = (mult = 1): number => {
    const here = railNow(); if (!here) return mult;
    const a = Number.isFinite(Rail.ta) ? Rail.ta : Rail.a, b = Number.isFinite(Rail.tb) ? Rail.tb : Rail.b;
    const dv = mult * (Number.isFinite(a) && Number.isFinite(b) && b > a ? b - a : 1600) / STEP_PER_SPAN;
    return snapDecade(Math.abs(here.year - ty(tv(here.year) - dv)));
  };
  /** one move of `r` years; it pauses whatever is playing (scrubTo stops the
   *  Map's and Habitation's clocks, stopSpanPlay the window views') */
  const railStep = (dir: number, r = ctlStep()) => {
    const here = railNow(); if (!here) return;
    stopSpanPlay();
    scrubTo(Math.max(YMIN, Math.min(YNOW, here.year + dir * r)), true);
  };

  /* THE STEP LABEL: "+100 y" by the pill while stepping, gone LABEL_MS after
     the last one. Written straight into the DOM — a hold re-renders nothing. */
  const stepLabelT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showStep = (dir: number, r: number) => {
    const el = document.getElementById('timectlStep'); if (!el) return;
    setText(el, `${dir < 0 ? '\u2212' : '+'}${fmtStep(r)}`);
    el.dataset.side = dir < 0 ? 'back' : 'fwd';
    el.dataset.show = 'true';
    clearTimeout(stepLabelT.current);
  };
  const fadeStep = () => {
    clearTimeout(stepLabelT.current);
    stepLabelT.current = setTimeout(() => {
      const el = document.getElementById('timectlStep'); if (el) el.dataset.show = 'false';
    }, LABEL_MS);
  };
  const keyStep = (dir: number, mult: number) => {
    const r = ctlStep(mult);
    railStep(dir, r); showStep(dir, r); fadeStep();
  };

  /* THE HOLD. Pointer events only, so mouse, pen and touch are one path: the
     first step lands on pointerdown, the click that follows is ignored (no
     ghost step), and capture keeps the hold alive if the finger slides off. */
  const hold = useRef<{ dir: number; t0: number; timer: ReturnType<typeof setTimeout> | undefined } | null>(null);
  const holdTick = () => {
    const h = hold.current; if (!h) return;
    const dec = Math.min(MAX_DECADES, Math.floor((performance.now() - h.t0) / DECADE_MS));
    const r = ctlStep(Math.pow(10, dec));
    railStep(h.dir, r); showStep(h.dir, r);
  };
  const holdEnd = () => {
    const h = hold.current; if (!h) return;
    clearTimeout(h.timer); hold.current = null; fadeStep();
  };
  const holdStart = (dir: number, e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();                 // no text selection, no focus ring from a press
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    holdEnd();
    const h = { dir, t0: performance.now(), timer: undefined as ReturnType<typeof setTimeout> | undefined };
    hold.current = h;
    holdTick();
    const rep = () => { if (hold.current !== h) return; holdTick(); h.timer = setTimeout(rep, REPEAT_MS); };
    h.timer = setTimeout(rep, HOLD_MS);
  };
  const ctlBtn = (dir: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => holdStart(dir, e),
    onPointerUp: holdEnd, onPointerCancel: holdEnd, onLostPointerCapture: holdEnd,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    // a pointer already stepped on pointerdown; only the keyboard's click (detail 0) steps here
    onClick: (e: React.MouseEvent) => { if (e.detail === 0) keyStep(dir, 1); },
  });

  /* PLAY ON A WINDOW VIEW (Timeline, Flow…). The Map and Habitation keep their
     own clocks (map.ts / population.ts bind #btnPlay / #popPlay); here the
     window glides forward PLAY_STEPS_PER_S steps a second, so it follows the
     zoom the way a tap does, and stops when the window reaches today. */
  const spanPlay = useRef<{ raf: number; at: number; t: number } | null>(null);
  const markSpanPlay = (on: boolean) => {
    const b = document.getElementById('spanPlay');
    if (b && b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', String(on));
  };
  function stopSpanPlay() {
    const p = spanPlay.current; if (!p) return;
    cancelAnimationFrame(p.raf); spanPlay.current = null; markSpanPlay(false);
  }
  const startSpanPlay = () => {
    stopSpanPlay();
    const here = railNow(); if (!here) return;
    const p = { raf: 0, at: here.year, t: performance.now() };
    const tick = (now: number) => {
      if (spanPlay.current !== p) return;
      const cur = railNow(); if (!cur) { stopSpanPlay(); return; }
      const r = ctlStep();
      if (Math.abs(cur.year - p.at) > r) p.at = cur.year;      // a wheel or drag moved it: go on from there
      const dt = Math.min(0.1, (now - p.t) / 1000); p.t = now;
      const want = p.at + r * PLAY_STEPS_PER_S * dt;
      scrubTo(Math.min(YNOW, want), true);
      const got = railNow()?.year ?? want;
      if (got < want - r / 2) { stopSpanPlay(); return; }     // the window is up against today
      p.at = want;
      p.raf = requestAnimationFrame(tick);
    };
    spanPlay.current = p; markSpanPlay(true);
    p.raf = requestAnimationFrame(tick);
  };
  const toggleSpanPlay = () => { if (spanPlay.current) stopSpanPlay(); else startSpanPlay(); };
  useEffect(() => () => { stopSpanPlay(); holdEnd(); }, [view]);   // a view switch drops the clock and the hold

  const syncRail = useCallback(() => {
    const scale = document.getElementById('railScale');
    if (!scale) return;
    const v = viewRef.current;
    const mode = VIEWS[v].rail;
    const rp = railPos;

    const txt = (id: string, s: string) => setText(document.getElementById(id), s);   // per frame: shared.ts setText

    const span = document.getElementById('railSpan');
    const index = document.getElementById('railIndex');
    const line = document.getElementById('indexLine');
    const generic = document.getElementById('railRange') as HTMLInputElement | null;
    // on the index and on the stub themselves, not on #app (see THE TIME RAIL)
    const setIndex = (pct: number) => {
      if (index) setVar(index, '--tl-index-pos', pct + '%');
      if (line) {
        const b = railBox.current ??= { left: scale.offsetLeft, width: scale.offsetWidth };
        setVar(line, '--tl-index-x', (b.left + pct / 100 * b.width) + 'px');
      }
    };

    /* THE BAR'S WINDOW (timerail.ts). One window for every view: follow what
       this view means — the board's band, or the one year — then engrave the
       ticks. Everything below places itself with railPos, i.e. in that window. */
    if (mode !== 'off') {
      if (mode === 'legend') railFollow(-3000, 1994);
      else if (mode === 'live') {
        const y = v === 'map' ? TimeStore.year : v === 'pop' ? Pop.year() : Horizon.year;
        railFollow(y, y);
      } else {
        const s0: any = v === 'flow' ? Flow : v === 'braid' ? Braids.religion
          : v === 'ideology' ? Braids.ideology : v === 'conn' ? Conn : TL;
        railFollow(Number(s0.d0), Number(s0.d1));
      }
      railPaint(scale);
    }

    /* THE SELECTED THING'S SPAN. Runs before every mode branch below, because
       it is true in all of them: the map has no time axis of its own and the
       cube's rail is a legend, but "when did this exist" has the same answer on
       both. Clamped to the scale's extent, and a subject that begins before
       3000 BCE says so with an open edge rather than by pretending to start
       exactly where the ruler does. */
    const selEl = document.getElementById('railSel');
    if (selEl) {
      const sub = SelStore.id ? describe(SelStore.id) : null;
      // syncRail runs on every frame the window moves; an unchanged `hidden` or
      // data-open re-set still re-matches this app's root :has() rules and
      // re-styles every panel (shared.ts setHidden) — so every write is guarded
      if (!sub || !Number.isFinite(sub.start) || !Number.isFinite(sub.end)) setHidden(selEl, true);
      else {
        const a0 = rp(Math.min(sub.start, sub.end));
        const b0 = rp(Math.max(sub.start, sub.end));
        setHidden(selEl, false);
        selEl.style.left = a0 + '%';
        // A MOMENT IS NOT A ZERO-WIDTH SPAN ON A 5,000-YEAR RULER. Anything
        // narrower than this is invisible, so an event gets a mark rather than
        // nothing at all — the same floor #railSpan uses.
        selEl.style.width = Math.max(0.5, b0 - a0) + '%';
        selEl.style.setProperty('--tl-sel-hue', dotVar(sub.cat));
        const open = (tv(Math.min(sub.start, sub.end)) < Rail.a ? 'l' : '') + (tv(Math.max(sub.start, sub.end)) > Rail.b ? 'r' : '');
        if (selEl.dataset.open !== open) selEl.dataset.open = open;
      }
    }

    if (mode === 'off') return;

    if (mode === 'legend') {                     // cube: read-only. No index, no thumb.
      if (span) setHidden(span, true);
      if (index) setHidden(index, true);
      if (line) setHidden(line, true);
      txt('railYear', fmtRange(-3000, 1994)); txt('railEra', 'the block’s third axis');
      return;
    }
    if (index) setHidden(index, false);
    if (line) setHidden(line, false);

    // ‹ › say what a tap moves from here ("Back 100 years"): the step follows the window
    const st = sayStep(ctlStep());
    for (const [id, word] of [['railBack', 'Back'], ['railFwd', 'Forward']] as const) {
      const b = document.getElementById(id);
      const say = `${word} ${st}`;
      if (b && b.getAttribute('aria-label') !== say) { b.setAttribute('aria-label', say); b.title = `${say}  ${word === 'Back' ? '\u2190' : '\u2192'} \u00b7 hold to go faster`; }
    }

    if (mode === 'live') {
      if (span) setHidden(span, true);
      let year = 0, era = '';
      if (v === 'map') {
        // The index sits at the GLOBAL moment, the same rule spelled out for
        // the span views below — and #yearLabel now reads TimeStore too. The
        // atlas year only earns a mention when it is NOT the year you are at,
        // which happens exactly when a card sent you here off-snapshot.
        year = TimeStore.year;
        const shot = WorldMap.year();
        // BEFORE HISTORY the numeral is millions of years and the caption says
        // so: "300" over "million years ago". The snapshot only earns a mention
        // when it is not the moment — fmtMapYear, not the bare numeral, because
        // the era decides the meaning there ("1 BCE" is not "1"). In history
        // #yearLabel already reads "500 CE" (fmtYear), so there is no caption.
        const dp = deepParts(year);
        const eraWord = dp ? dp[1] : '';
        // by STEP before history: the moment and its snapshot are never the
        // same number to the year there, and "million years ago · map of 250
        // million years ago" repeats itself
        const same = dp ? WorldMap.nearest(year) === WorldMap.ix : shot === year;
        era = WorldMap.eraNote(year) ?? (same ? eraWord : [eraWord, `map of ${fmtMapYear(shot)}`].filter(Boolean).join(' · '));
      } else if (v === 'pop') {
        year = Pop.year();
        era = '';                      // #popYear reads "500 CE" itself (fmtYear)
      } else {
        year = Horizon.year;
        era = 'standing still';
      }
      const pct = rp(year);
      setIndex(pct);
      const flag = document.getElementById('railFlag');
      // before history the flag carries the deep numeral ("300 million years
      // ago" reads "300 Ma"); the Map's stub gives the index a place there
      const deepHere = v === 'map' && !!deepParts(year);
      if (flag) flag.textContent = deepHere ? fmtBig(year) : fmtYear(year);
      if (v !== 'map' && v !== 'pop') { txt('railYear', fmtYear(year)); txt('railEra', era); }
      else { txt(v === 'map' ? 'mapEra' : 'popEra', era); }
      if (v === 'horizon' && generic && document.activeElement !== generic) generic.value = String(Math.round(pct * 10));
      return;
    }

    /* mode === 'span': the canvas axis IS time, but the view is a zoom WINDOW,
       not a moment — and the readout now says so.

       "Lets instead of keeping the middle year in the counter keep FROM-TO
       years, the middle orange line in timeline is pretty arbitrary." He is
       right, and structurally so: on a LIVE view the canvas draws one snapshot,
       so one year is the truth; on a SPAN view the truth is the window, and the
       single year the counter used to show was that window's centre — arithmetic,
       not a fact anyone chose. So the counter holds the window's two ends, in the
       slot the counter already occupies at the bottom of the view, and the index
       goes to the cursor (see cursorYear above).

       fmtBig ON BOTH ENDS, and this is not a nicety. The timeline's window
       reaches the Big Bang, and a raw d0 printed there is -13797812398: "make
       sure on timeline the years get clever, like when you zoom all the way,
       show truncated readable number not 13797812398123". fmtBig is the app's
       own ladder — billions, millions, thousands, then ordinary years with their
       era — and it already prints every deep-time year on both canvases, so the
       rail now says exactly what the plot says. Same reason the flag and the
       span caption use fmtBig and fmtSpan: those are the other two places in
       this rail where a year or a count of years reaches the screen. */
    const src: any = v === 'flow' ? Flow : v === 'braid' ? Braids.religion
      : v === 'ideology' ? Braids.ideology : v === 'conn' ? Conn : TL;
    const d0 = Number(src.d0), d1 = Number(src.d1);
    const a = railPos(d0), b = railPos(d1);
    const cur = cursorYear(v);
    if (cur !== null && Number.isFinite(cur)) heldCursor.current = cur;
    const at = heldCursor.current ?? TimeStore.year;
    const pct = railPos(at);
    setIndex(pct);
    if (span) { setHidden(span, false); span.style.left = a + '%'; span.style.width = Math.max(0.4, b - a) + '%'; }
    txt('railFlag', fmtYear(at));
    txt('railYear', fmtRange(d0, d1, { ongoing: false }));
    // The era word is gone from this caption: the range above carries BCE/CE on
    // each end already, and the one it used to print was the CENTRE's — the very
    // year this pass exists to stop reporting. What is left is the fact the
    // range cannot state on its own, how much time is on screen, and fmtSpan is
    // the app's own formatter for it (13.8 Gyr, not 13,797,812,398 yrs).
    txt('railEra', fmtSpan(Math.max(0, d1 - d0)).replace(/ yrs$/, ' years').replace(/ Myr$/, ' million years').replace(/ Gyr$/, ' billion years'));
    if (generic && document.activeElement !== generic) generic.value = String(Math.round(pct * 10));
  }, []);

  // ── resize + theme, exactly as the prototype wired them ───────────────────
  // Both listeners repaint the canvases on a theme change and must stay.
  useEffect(() => {
    if (!ready) return;
    const onResize = () => { railBox.current = null; rerenderAll(); syncRail(); };
    addEventListener('resize', onResize);
    // the scale also changes width without the window doing so (the readout's
    // text, the rail cells a view swaps in): drop its cached box then too
    const scaleEl = document.getElementById('railScale');
    const ro = scaleEl ? new ResizeObserver(() => { railBox.current = null; }) : null;
    if (ro && scaleEl) ro.observe(scaleEl);
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', rerenderAll);
    const mo = new MutationObserver(rerenderAll);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => { removeEventListener('resize', onResize); mq.removeEventListener('change', rerenderAll); mo.disconnect(); ro?.disconnect(); };
  }, [ready, syncRail]);

  // the bar's own easing and edge-scroll repaint through the same function
  useEffect(() => { Rail.onChange = syncRail; return () => { Rail.onChange = null; }; }, [syncRail]);
  // the wheel over the bar zooms and slides it, like the board (timerail.ts bindRailWheel)
  useEffect(() => { const el = document.getElementById('railScale'); return el ? bindRailWheel(el) : undefined; }, [ready]);

  // THE READING, MOVED INTO THE READOUT'S TOOLTIP (timerail.ts). The right
  // cell of the bar is gone; its one line is the hover text of the year.
  useEffect(() => {
    if (!ready) return;
    const b = bindReadingTooltip(() => viewRef.current);
    return b.dispose;
  }, [ready, view]);

  // Opening or closing the bottom sheet changes how much canvas is left under it,
  // which sizeRenderers() measures — so the canvases have to re-fit when it moves.
  useEffect(() => { if (ready) renderTab(viewRef.current); }, [collapsed, readCollapsed, ready]);

  // (The selection used to force a re-fit here too: below 760px the chip took a
  // rail row of its own, so selecting something changed the height of the stage.
  // The chip is gone and a selection now costs no chrome, so there is nothing to
  // re-fit — the panels above are the only thing left that moves.)

  useEffect(() => {
    const g = groupOf(view);
    // A HIDDEN view belongs to no group, and groupOf() files it under 'g-map'
    // by default — so without this guard a deep link to the Cube taught the Map
    // tab that the Cube was its last member, and pressing MAP went nowhere.
    if (!HIDDEN.has(view)) lastMember.current[g] = view;
    writeUrl(true);                       // the view is a deliberate move: write it now
    // renderTab FIRST — arriveAtMoment reads d0/d1 and hands the pan to the
    // renderer's own animTo, which paints; a canvas that has not been sized yet
    // would tween against a stale window. The two timeline projections are not
    // in it: TL.ensureYearVisible() inside renderTab is their version of this,
    // with its own _holdYear, and calling both would be two courtesies arguing.
    // Arriving on a map that stands in deep time closes a polity's card the
    // same way stepping into it does (WorldMap.dropMapSelection).
    // (a selection is never dropped by a view switch, not even onto a map in
    // deep time: the map clears it only when IT steps into deep time)
    heldCursor.current = null;            // a hover only previews: it never follows the reader to another view (N15)
    if (ready) { renderTab(view); arriveAtMoment(view, spanHome.current[view]); syncRail(); SelCard.setView(view); arriveRef.current?.(view); }
  }, [view, ready, syncRail, writeUrl]);
  // …nor outlives a new moment: a landing moves the needle even under a held hover (N15)
  useEffect(() => TimeStore.subscribe(() => { heldCursor.current = null; }), []);

  // Selecting something else closes the full list again — the dock is a place
  // you go on purpose, not a panel that latches open for the rest of the session.
  useEffect(() => SelStore.subscribe(() => setRelOpen(false)), []);

  // Below 1024 the switcher takes its own scrolling row (shell.css §13), and on
  // a phone that row is still wider than the screen. So after a deliberate move,
  // park the tab you are now on inside it.
  // It used to park the .tl-seg instead, when there was one in this row and it
  // was the payload; the seg is a row of Controls now, so the ACTIVE TAB is the
  // only contextual thing left up here and it is what has to be in view.
  // Skipped on first paint: yanking the row sideways before the user has
  // touched anything would just hide the switcher they arrived on.
  // Compares the previous view rather than "have I run before", because Strict
  // Mode double-invokes effects in dev and a run-once flag would fire the
  // scroll on the very first paint in dev and not in production.
  const prevView = useRef<ViewId | null>(null);
  useEffect(() => {
    const prev = prevView.current;
    prevView.current = view;
    if (prev === null || prev === view) return;
    const mid = document.querySelector<HTMLElement>('.tl-rail__mid');
    if (!mid || mid.scrollWidth <= mid.clientWidth + 1) return;
    mid.querySelector<HTMLElement>('.tl-switch__item[aria-selected="true"]')
      ?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [view]);

  /* ═══ THE SWITCHER ROW'S OVERFLOW, SAID OUT LOUD ═══════════════════════════

     At 390px the row wants 623px: six group names are 377 of it and the Map
     group's seg — Borders / Habitation / Horizon — is another 190, so the seg sits
     entirely past the right edge. It cannot be made to fit: shortening the
     padding buys single-digit pixels against a 233px deficit, and the two real
     alternatives (hiding the seg, or hiding the group names behind icons) each
     delete a control to avoid admitting the row scrolls.

     So the row scrolls — and now it SAYS SO. It said nothing before: shell.css
     put an unconditional fade on the right edge, which on the Map view lands on
     22px of empty rail past "CORE" and is therefore invisible, and there was no
     other cue anywhere. A reader had no way to learn that three more controls
     existed 3px past the edge.

     Two changes, and this effect is the first: the row's real scroll state is
     published as `data-ovf` ("l", "r", or "l r"), which app.css uses to fade
     only the sides that actually run on and to reveal a chevron the reader can
     press. Measured rather than assumed — the widths move with the group (a
     one-member group has no seg at all), with the font, and with the viewport,
     so a media query could not know this. */
  const midRef = useRef<HTMLDivElement | null>(null);
  /* THE SWITCHER'S THUMB (round 2 · D). One raised plate that slides under the
     active word. Written straight to the DOM — it is geometry, not state — and
     re-measured when the group changes, on resize and once the face lands. */
  const switchRef = useRef<HTMLElement | null>(null);
  const railRef = useRef<HTMLElement | null>(null);
  /* THE THUMBS. The switcher and the modes are the same tab control, each with
     one plate that slides under its active item. Geometry, so it is written to
     the DOM rather than kept as state. */
  const placeThumbs = useCallback(() => {
    railRef.current?.querySelectorAll<HTMLElement>('.tl-tabs').forEach(nav => {
      const on = nav.querySelector<HTMLElement>('.tl-tabs__item:is([aria-selected="true"], [aria-checked="true"])');
      nav.style.setProperty('--tl-thumb-x', on ? on.offsetLeft + 'px' : '0px');
      nav.style.setProperty('--tl-thumb-w', on ? on.offsetWidth + 'px' : '0px');
      nav.dataset.thumb = on ? 'on' : 'off';
    });
  }, []);
  /* THE BAR FITS ITSELF, ONE STEP AT A TIME (round 3, Dec 2026). "search that
     jumps from one icon to entire row is janky" (Michal, 10. 12. 2026). The
     content of the middle depends on the group (Map has four modes, Timeline
     two), so a breakpoint cannot know when the bar is full — it is measured.
     Each step gives up the least useful pixels first:
       f1 the switcher's icons        f5 search becomes the ⌘K palette's icon
       f2 search shrinks              f6 the modes button drops its label
       f3 the modes fold into a menu  f7 tighter tabs
       f4 search shrinks again        f8 "?" goes (it is in the app menu too)
                                      f9 the filter dropdowns keep only icons
     Synchronous: every step is applied and measured before the next paint. */
  const fitRail = useCallback(() => {
    const rail = railRef.current, mid = midRef.current;
    if (!rail || !mid) return;
    const steps: string[] = [];
    rail.dataset.fit = '';
    const over = () => mid.scrollWidth > mid.clientWidth + 1;
    for (let i = 1; i <= 9 && over(); i++) { steps.push('f' + i); rail.dataset.fit = steps.join(' '); }
    placeThumbs();
  }, [placeThumbs]);
  useLayoutEffect(() => { fitRail(); }, [view, group, fitRail]);
  // f9: the filter dropdowns (#topFilter) keep their icons and drop their words. They
  // mount after the first fit and change width with their labels, so they ask for a refit.
  useEffect(() => {
    const f = () => fitRail();
    addEventListener('tl:railfit', f);
    return () => removeEventListener('tl:railfit', f);
  }, [fitRail]);
  useEffect(() => {
    const rail = railRef.current; if (!rail) return;
    let w = rail.clientWidth;
    const ro = new ResizeObserver(() => { if (rail.clientWidth !== w) { w = rail.clientWidth; fitRail(); } });
    ro.observe(rail);
    document.fonts?.ready.then(fitRail).catch(() => {});
    return () => ro.disconnect();
  }, [fitRail]);
  const [ovf, setOvf] = useState('');
  const readOvf = useCallback(() => {
    const el = midRef.current;
    if (!el) return;
    /* MEASURED AGAINST THE CONTENT, NOT THE SCROLL BOX. The naive test —
       scrollLeft > 0 — is wrong here, and visibly so: the row carries 12px of
       inline padding and `scroll-snap-align: start` on every switcher item, so
       the browser snaps the resting position to the FIRST ITEM'S left edge,
       which is scrollLeft 12 with nothing whatever hidden. Reading that as
       "scrolled" put a left chevron over the M of MAP on a freshly loaded page.
       So both ends are measured as how much CONTENT the padding boxes are
       hiding, which is zero at either rest position by construction. 2px of
       slack absorbs sub-pixel layout. */
    const cs = getComputedStyle(el);
    const padL = parseFloat(cs.paddingLeft) || 0;
    const padR = parseFloat(cs.paddingRight) || 0;
    const l = el.scrollLeft - padL > 2;
    const r = (el.scrollWidth - padR) - (el.scrollLeft + el.clientWidth) > 2;
    setOvf(l && r ? 'l r' : l ? 'l' : r ? 'r' : '');
  }, []);
  useEffect(() => {
    const el = midRef.current;
    if (!el) return;
    readOvf();
    el.addEventListener('scroll', readOvf, { passive: true });
    // The row's own width AND its children's: the seg appears and disappears
    // with the group, which changes the overflow without resizing anything else.
    const ro = new ResizeObserver(readOvf);
    ro.observe(el);
    for (const kid of Array.from(el.children)) ro.observe(kid);
    return () => { el.removeEventListener('scroll', readOvf); ro.disconnect(); };
  }, [readOvf]);
  useEffect(() => { readOvf(); }, [view, readOvf]);

  /** The chevron's move: a screenful-ish of the row, in the direction pressed. */
  const nudgeRow = useCallback((dir: 1 | -1) => {
    const el = midRef.current;
    if (!el) return;
    el.scrollBy({
      left: dir * Math.max(140, el.clientWidth * 0.6),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, []);

  // ═══ THE CENTRE-YEAR RULE ════════════════════════════════════════════════
  //
  // "when I move on the timeline the time changes always to be that at the
  // center of screen — when I move right or left the time (year) changes."
  //
  // So on the timeline the global moment IS the centre of the viewport, and it
  // follows the pan continuously rather than waiting for a click on the axis.
  // Implemented HERE, as an observer, for two reasons: timeline.ts is owned by
  // another agent this round, and — more permanently — the timeline should not
  // have to know that a global moment exists in order to be panned.
  //
  // NO FEEDBACK LOOP, by construction:
  //   · the flow is one-way, d0/d1 → TimeStore, and never back. Nothing that
  //     subscribes to TimeStore writes d0/d1: timeline.ts's subscriber is
  //     `() => this.paint()`, the map re-indexes its own snapshot, the card
  //     repaints. The one thing that CAN move the window from the year —
  //     ensureYearVisible() — runs on tab entry only, and cannot fire from a
  //     pan anyway: the centre of the window is by definition inside it.
  //   · TimeStore.set is a no-op when the rounded year is unchanged, so a
  //     still timeline publishes nothing at all;
  //   · and every publication is stamped 'tl' — the timeline's own source tag,
  //     the one the axis click already uses — so any future subscriber can
  //     recognise its own echo the way the map already does with 'map'.
  //     (shared.ts belongs to another agent this round, so the observer reuses
  //     the existing tag rather than minting a sixth one.)
  //
  // THROTTLE: at most one publication every CENTRE_MS, and only when the centre
  // has moved a whole year. The floor exists because each publication fans out
  // to a full TL.paint(), which the drag is already doing — 11/s of overlap is
  // invisible, 60/s would double the paint cost of every pan. There is no
  // trailing-edge problem: the loop keeps running after the gesture ends, so
  // the last centre is published within CENTRE_MS of the pan stopping.
  const CENTRE_MS = 90;
  const centreRef = useRef({ t: 0, y: NaN });

  useEffect(() => {
    settleChrome = () => { syncRail(); writeUrl(true); };
    return () => { settleChrome = null; };
  }, [syncRail, writeUrl]);

  // Renderers own their own state and emit no events, so the rail follows them
  // by watching. One rAF loop, four number reads, DOM touched only on change.
  useEffect(() => {
    if (!ready) return;
    let raf = 0, last = '', urlPending = false;
    const tick = () => {
      const v = viewRef.current;
      // the centre-year observer rides the rail's loop: same cadence, same
      // reads, and one rAF for the app instead of two
      if (v === 'zoom' || v === 'vertical') {
        const c = Math.round((TL.d0 + TL.d1) / 2);
        const st = centreRef.current;
        const now = performance.now();
        // ARRIVAL SEEDS, IT DOES NOT PUBLISH. The first frame on the timeline
        // records the centre as already known; only a centre that then MOVES
        // (the reader pans or zooms, or an arrival framing slides onto the
        // moment) becomes the moment. Publishing it on arrival turned a map
        // at 1783 into 267 — or 323 BCE — on a round trip nobody panned.
        if (!Number.isFinite(st.y)) { if (Number.isFinite(c)) { st.y = c; st.t = now; } }
        else if (c !== st.y && now - st.t >= CENTRE_MS && Number.isFinite(c)) {
          st.t = now; st.y = c;
          // a landing's start year holds while its framing glides in, until a hand moves the board
          if (landYear && (TL._userAt > landYear.at || now - landYear.at > 4000)) landYear = null;
          TimeStore.set(landYear ? landYear.y : c, 'tl');
        }
        tlSeenYear = TimeStore.year;
      } else {
        centreRef.current.y = NaN;     // off the timeline: forget the last centre
      }
      const key = (v === 'map' ? `m${WorldMap.ix}`
        : v === 'pop' ? `p${Pop.ix.toFixed(3)}`
          : v === 'horizon' ? `h${Horizon.year}`
            : v === 'flow' ? `f${Flow.d0}|${Flow.d1}`
              : v === 'braid' ? `b${Braids.religion.d0}|${Braids.religion.d1}`
                : v === 'ideology' ? `i${Braids.ideology.d0}|${Braids.ideology.d1}`
                  : v === 'conn' ? `c${Conn.d0}|${Conn.d1}`
                    : `t${TL.d0}|${TL.d1}|${TL.log}`)
        + `|${TimeStore.year}|${SelStore.id ?? ''}`   // the global stores nudge the rail too
        // …and so does the CURSOR, on the four span views whose index follows it.
        // Without this the rail would only notice the pointer when the window or
        // the selection happened to change underneath it, and the index would
        // lag a gesture behind the crosshair the canvas is already drawing.
        + `|${TL.hoverX ?? ''}|${VT.hoverY ?? ''}|${Flow.hoverX ?? ''}|${Conn.hoverX ?? ''}`;
      // THE TRAILING EDGE. writeUrl's throttle refuses a write inside 500ms of
      // the last one, and `key` goes still the moment a tween lands — so the
      // final state of every gesture that finished inside that window used to
      // be dropped. Now a refusal leaves the loop asking on each frame until it
      // is taken, which costs one URLSearchParams for the half-second after a
      // gesture and nothing at all while the app is still.
      if (key !== last) { last = key; syncRail(); urlPending = !writeUrl(); }
      else if (urlPending) urlPending = !writeUrl();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ready, syncRail, writeUrl]);

  /* ═══ THE RAIL IS A DRAG SURFACE ═════════════════════════════════════════

     "make it possible to drag bottom line. Cursor changes now but you cant
     drag."

     It really was only a cursor. The scale's drag surface was a transparent
     <input type=range> stretched over it, and on the three window views every
     one of its `input` events called TL.animTo() — a 650ms eased tween. Held
     down, that is sixty tweens a second, each starting from wherever the
     previous one had got to and re-targeting: they damp each other almost to a
     standstill, so the window creeps a few years and stops. What looked like a
     dead control was a control fighting itself.

     So the gesture is taken over properly. The whole scale is the surface, the
     pointer is CAPTURED on press, and every move writes the window DIRECTLY and
     repaints — no tween in the loop. A press that never moves still eases, via
     the same animTo: a jump of four millennia that teleports is unreadable,
     while a drag that eases is broken.

     The <input>s stay for the keyboard (they are the only reason the rail is
     operable without a mouse) but give up their pointer events in app.css, so
     there is exactly ONE thing handling the gesture. That also fixes a quieter
     lie: the map slider was a linear 0..17 index laid over a NON-linear scale,
     so dragging to the engraved 1492 stop landed on 1279. Everything now goes
     through railYear(), which is the same mapping the engraving is drawn with.
  */
  const railDrag = useRef<{ down: boolean; moved: boolean; y: number; off: number }>({ down: false, moved: false, y: 0, off: 0 });
  /** The year a drag means: the pointer's, shifted by where the hand took hold
   *  (in v), so grabbing the band by a grip or the needle by its ring carries it
   *  from there instead of jumping it under the finger. */
  const railGrabbed = (y: number) => railDrag.current.off ? ty(tv(y) + railDrag.current.off) : y;

  /** The year under a client x on the scale, clamped to the scale's extent. */
  const railYearAt = (clientX: number): number | null => {
    const scale = document.getElementById('railScale');
    if (!scale) return null;
    const r = scale.getBoundingClientRect();
    if (!r.width) return null;
    const pct = Math.max(0, Math.min(100, (clientX - r.left) / r.width * 100));
    return railYear(pct);
  };

  /**
   * Move to a year. `live` is true while the pointer is down: the window is
   * written and painted directly, so it tracks the finger frame for frame.
   */
  const scrubTo = (y: number, live: boolean) => {
    const v = viewRef.current;
    if (live) railMoved();                 // the hand is moving the year: the rail's speed zoom may follow
    y = Math.min(y, YNOW);                 // no view stands past today (shared.ts YNOW)
    if (v === 'map') { WorldMap.stop(); WorldMap.goYear(y); return; }   // the year, not the nearest snapshot's
    if (v === 'pop') {
      if (!Pop.slices().length) return;
      Pop.stop(); Pop.syncToYear(y); Pop.render();
      TimeStore.set(Math.round(Pop.year()), 'pop'); return;
    }
    if (v === 'horizon') {
      const inp = document.getElementById('hzYear') as HTMLInputElement | null;
      if (inp) { inp.value = String(y); inp.dispatchEvent(new Event('input', { bubbles: true })); }
      return;
    }
    const src: any = v === 'flow' ? Flow : v === 'braid' ? Braids.religion
      : v === 'ideology' ? Braids.ideology : v === 'conn' ? Conn : TL;
    const half = (Number(src.d1) - Number(src.d0)) / 2;
    // the same domain clamp-shift the wheel enforces — a rail grab near the
    // edge must not centre the window past YMIN/YMAX (defect: d1 landed at 4464)
    let a = y - half, b = y + half;
    if (b > YMAX) { a -= b - YMAX; b = YMAX; }
    if (a < YMIN) { b += YMIN - a; a = YMIN; }
    b = Math.min(b, YMAX);
    if (v === 'zoom' || v === 'vertical') {
      // THE BOARD'S SCALE IS PIECEWISE, AND SO IS THE BAR (timerail.ts): a band
      // dragged into deep time keeps its width on that scale, not in years —
      // a 1,000-year window carried to 10 Gya is a sliver no one asked for.
      const hv = (tv(TL.d1) - tv(TL.d0)) / 2;
      [a, b] = clampDomain(ty(tv(y) - hv), ty(tv(y) + hv));
      if (live) { TL.d0 = a; TL.d1 = b; TL.paint(); }   // paint() also drives the vertical projection
      else TL.animTo(a, b);
      return;
    }
    src.d0 = a; src.d1 = b;
    if (v === 'conn') Conn.dirty = true;
    src.render();
  };

  /* THE YEAR READOUT TAKES A TYPED YEAR on the one-year views: click it, type
     "500 BC" or "10 Ma" (yearparse.ts), Enter goes there through scrubTo like
     any other move. A year it cannot read shakes and says what it can. */
  const [yearEdit, setYearEdit] = useState<null | { text: string; bad: number }>(null);
  const openYearEdit = () => {
    if (yearEdit || VIEWS[viewRef.current].rail !== 'live') return;
    const v = viewRef.current;
    setYearEdit({ text: fmtYear(v === 'map' ? TimeStore.year : v === 'pop' ? Pop.year() : Horizon.year), bad: 0 });
  };
  const closeYearEdit = (refocus: boolean) => {
    setYearEdit(null);
    if (refocus) requestAnimationFrame(() => document.querySelector<HTMLElement>('#timerail .tl-timerail__year')?.focus());
  };
  const commitYearEdit = () => {
    if (!yearEdit) return;
    const y = parseYear(yearEdit.text, YREF);
    if (y === null) { setYearEdit({ text: yearEdit.text, bad: yearEdit.bad + 1 }); return; }
    closeYearEdit(false);
    scrubTo(Math.max(YMIN, Math.min(YNOW, y)), false);
  };

  /* ═══ THE SEARCH DROPDOWN ════════════════════════════════════════════════

     "When searching add a dropdown with the listed options so that I can click
     them."

     The box has always dimmed the canvas to 12% and left you to FIND the lit
     ones — on a surface that at a five-thousand-year span is wider than the
     window. Dimming answers "how many"; it never answered "which", and it can
     never be clicked.

     So the same keystrokes now also fill a list. It is chrome, not canvas: it
     is drawn here, from search.ts, and timeline.ts is untouched — the box keeps
     its own input listener and its own dimming, and this one rides alongside on
     the same element. Two listeners, one input, no coordination needed.

     Choosing a row does the whole gesture at once: select it, clear the query
     (so the framing lands on a full world rather than on 12% of one), and frame
     it — the same frameTo path as the card's "Zoom to view", so the two ways of
     arriving at a thing agree about where they leave you.

     The list is FIXED-positioned against the box's rect rather than absolutely
     positioned inside the panel: .tl-panel__bd scrolls, and an absolute child
     of a scroll container is clipped by it. Same reasoning as the card and the
     tooltip, which are both out at document level for exactly this. */
  const SEARCH_CAP = 10;
  const LAYER_CAP = 4;
  const VIEW_CAP = 5;
  const [sRows, setSRows] = useState<SRow[]>([]);
  /** The view a word in the query named ("rome map"), or null (viewWord). */
  const [sWant, setSWant] = useState<Want | null>(null);
  /* RECENTS (audit D18): an empty ⌘K showed nothing. The last five things taken
     from the list are kept by id and name, and rebuilt through buildRows so a
     recent row is exactly the row the word would give. */
  const [sRecent, setSRecent] = useState(false);
  const [sTotal, setSTotal] = useState(0);          // content matches BEYOND the cap
  const [sSel, setSSel] = useState(0);
  const [sBox, setSBox] = useState<{ left: number; top: number; width: number; maxH: number } | null>(null);
  /* THE WORDS THE OPEN LIST IS ANSWERING. A list with rows explains itself; a
     list with NONE cannot, and "graz" used to close the dropdown, print
     nothing, and leave the board at 12% — indistinguishable from a hang. So the
     query is kept, and an empty answer is still an answer that gets drawn. */
  const [sQ, setSQ] = useState('');
  const sOpen = (sRows.length > 0 || sQ.length >= 2) && !!sBox;
  const sRowsRef = useRef<SRow[]>([]);
  const sSelRef = useRef(0);
  useEffect(() => { sRowsRef.current = sRows; sSelRef.current = sSel; });

  const placeSearch = useCallback(() => {
    const box = document.getElementById('cmdk');
    if (!box) { setSBox(null); return; }
    const r = box.getBoundingClientRect();
    if (!r.width) { setSBox(null); return; }
    // hung off the FIELD, not the input inside it, so the list lines up with the
    // control the user can see
    const field = box.closest('.tl-field') as HTMLElement | null;
    const fr = field ? field.getBoundingClientRect() : r;
    // The list has a 320px floor, so on a phone — where the field is narrower
    // than that — hanging it off the field's left edge would push it off the
    // right of the screen. Clamp it into the window, the way the tooltip and
    // the layer popovers already do.
    // 380, not 320: one row now carries a name, its years and its place ("in
    // Music ▾"), and at 320 the name was the thing that gave way.
    // AUDIT D18 (10. 12. 2026): the list's RIGHT edge is the field's right edge
    // (it was 110px off on both sides), and it may use all the free space
    // below the field instead of a 46vh cap that cut rows in half.
    const w = Math.min(Math.max(fr.width, 400), innerWidth - 16);
    const top = fr.bottom + 6;
    setSBox({
      left: Math.round(Math.max(8, Math.min(fr.right - w, innerWidth - w - 8))),
      top: Math.round(top), width: Math.round(w),
      maxH: Math.max(160, Math.round(innerHeight - top - 12)),
    });
  }, []);

  const closeSearch = useCallback(() => { setSRows([]); setSTotal(0); setSSel(0); setSQ(''); }, [setSRows, setSTotal, setSSel, setSQ]);

  /* ── EMPTYING THE FIELD IS ONE ACT, AND IT IS THIS ONE ─────────────────────
     "Search bar is missing X to remove contents of search."

     The ✕ and Escape-in-an-empty-list are the same gesture with two triggers,
     so they are one function rather than two that will drift. And it is three
     things, not one: a search leaves TEXT in the field, a LIST hanging under
     it, and a DIM on every canvas that matched nothing. Blanking only the input
     is the bug this exists to avoid — the founder's board would stay dimmed to
     12% by a query no longer written anywhere on screen.

     WHERE THEY DIFFER IS FOCUS, and only because the two gestures mean opposite
     things about the field: Escape is "I am done here", so it hands the field
     back to the page; pressing ✕ is "wrong words", so the caret stays where the
     right ones go. Nothing else about the two paths is allowed to differ.

     hasQ is the one piece of React state the uncontrolled input needs: the ✕
     may only exist while there is something to clear. timeline.ts still owns
     the input's own listener, so this reads box.value rather than holding it. */
  const [hasQ, setHasQ] = useState(false);
  const clearField = useCallback((keepFocus: boolean) => {
    const box = document.getElementById('cmdk') as HTMLInputElement | null;
    if (box) { box.value = ''; if (keepFocus) box.focus(); else box.blur(); }
    setHasQ(false);
    closeSearch();
    /* AND ON EVERY CANVAS THAT DIMS, not just the timeline. Two views hold a
       query of their own and both learn it from the field's `input` EVENT —
       which an assignment to `.value` does not fire. So blanking the box left
       Conn.q holding the old words with nothing on screen to explain them, and
       Connections sat at 12% until the reader typed a character and deleted it.
       Reproduced with "venice": clear the field, cross to Connections, the whole
       view is dark. A cleared field clears the dim everywhere. */
    TL.clearSearch();
    Conn.setQuery('');
  }, [closeSearch]);


  /* THE LANE ROW'S GESTURE. Add-or-locate, and the difference is only whether
     the lane is already on the board — the founder's "I could also search for
     existing lane, which would just highlight it."

     The flash has to happen AFTER the panel has rebuilt: Layers.emit() runs
     LayerPanel.build(), which replaces every row element, so a class set before
     the add would be thrown away with the node it was on. And the panel only
     exists on the horizontal timeline, so a lane row also navigates there —
     locating a lane on a view that has no lanes is not locating anything. */
  const flashLayer = useCallback((id: string, scroll = true) => {
    // AND A CLOSED PANEL HAS NO ROWS AT ALL. "Locate it in the panel" has to
    // put the panel back first, or the loop below spends 40 frames looking for
    // a row with no height and gives up without a word — which is exactly what
    // this did on a phone before the switch existed, every time.
    LayerPanel.setOpen(true);
    // A COLLAPSED GROUP HAS NO ROW TO FLASH. layerpanel.ts skips a collapsed
    // group's children entirely (the lanes still draw — collapsing is a panel
    // gesture, not a visibility one), so "find it in the panel" has to open the
    // group first or there is nothing in the panel to find.
    // …unless the lane is drawn inside it anyway (kept open, or opened for now
    // by a landing): "opening that group with just this lane" must not unfold
    // the rest of it behind the reader's back.
    // openGroup, never collapse: collapse() is the chevron's toggle and FOLDS a
    // group that shows any lane, which would wipe its kept lanes and drop the
    // lanes a landing added (review round 2, #1).
    const g = Layers.groupOf(id);
    if (g && g.collapsed && !Layers.visible(id)) Layers.openGroup(g.id);
    const find = () => document.querySelector(`.tl-lrow[data-lid="${CSS.escape(id)}"]`) as HTMLElement | null;
    // `scroll` false: a landing's centreMark owns the sheet (see goToSubject).
    const bring = () => { const r = find(); if (r && scroll) r.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
    let tries = 0;
    const tick = () => {
      const row = find();
      // the panel is React's to mount and layerpanel.ts's to fill; on a view
      // change neither has happened yet, so give it a few frames before giving up
      if (!row || !row.clientHeight) { if (tries++ < 40) requestAnimationFrame(tick); return; }
      bring();
      row.classList.remove('is-found');
      void row.offsetWidth;                        // restart the animation on a re-locate
      row.classList.add('is-found');
      // AND AGAIN WHEN IT HAS FINISHED OPENING. A lane does not arrive at its
      // full height — the slew limiter walks it open over about half a second,
      // so the row we just scrolled to was 20px tall and grew to 90 underneath
      // us, back off the bottom of the window. `nearest` moves the least it can,
      // which means the first call did nothing at all once the lane was taller.
      // The second call is against the settled geometry.
      setTimeout(bring, 750);
      setTimeout(() => { const r = find(); if (r) r.classList.remove('is-found'); }, 1600);
    };
    requestAnimationFrame(tick);
  }, []);

  /* ═══ A LANE THAT ARRIVES ON THE BOARD SAYS SO, WHOEVER PUT IT THERE ══════
   *
   * "clicking 'Technology' changed a counter from 13 to 14 and nothing else;
   * ~10 drag-pans to find the lane."
   *
   * Taking a lane out of the library is the same act as revealing one from a
   * search — the board changed while the reader was looking somewhere else —
   * and only the search half of it said anything. So the two are one behaviour
   * now: the same line, in the same words, and the same locate gesture.
   *
   * IT HANGS OFF THE MODEL, NOT OFF THE CONTROL, and that is the whole reason
   * it is here rather than in the library popover. Layers.emit() is the one
   * thing every route to the board goes through — Layers.add for the library
   * and for the search's lane row, a direct push for reveal() — so watching the
   * id list is watching every route there is, including any control added
   * later. layerpanel.ts subscribed first (at init), so by the time this runs
   * the panel has already rebuilt and the row flashLayer wants exists.
   *
   * ONE LINE PER ARRIVAL, IN ONE VOICE. didLine() is the search's own sentence
   * — "Added “Technology”" — called rather than copied, so the two can never
   * drift into two wordings of one event. goToSubject speaks for its own reveal
   * (it can see a dial move; a diff of ids cannot) and claims the lane while
   * reveal() runs, which is the only case this stands down for.
   *
   * ONE lane, deliberately: a bulk change is a restore or a reset, not a
   * gesture anyone made, and naming one arbitrary member of it would be a
   * sentence about nothing the reader did.
   */
  useEffect(() => {
    if (!ready) return;
    let on = new Set(Layers.ids());
    return Layers.subscribe(() => {
      const now = Layers.ids();
      const fresh = now.filter(id => !on.has(id));
      on = new Set(now);
      if (fresh.length !== 1) return;
      const id = fresh[0];
      if (id === laneClaimed) return;                  // goToSubject is announcing this one
      // A PERMANENT ADD IS NOT "FOR NOW". The library, the card's "Add new
      // lane" and a restore put a lane on the board for good; only a landing's
      // temporary lane (Layers.tempOf) is the one with Keep / ✕ in its row.
      // ROUND 2: no toast for a landing's temporary lane — its own gutter row
      // carries "for now · Keep ✕" (canvas builder). A permanent add still says
      // so, in the year-rail strip (app.css §Notice), never over the board.
      const name = layerDef(id)?.name ?? id;
      if (!Layers.tempOf(id)) setNotice({ text: `Added “${name}”`, n: ++noticeN });
      // The panel with the row in it only exists on the horizontal timeline —
      // flashLayer's own precondition, and the reason the search's lane row has
      // always navigated before locating.
      go('zoom');
      flashLayer(id);
    });
  }, [ready, go, flashLayer]);

  /* ═══ AND DOWN THE SHEET TO IT — THE OTHER HALF OF "SHOW ME THIS" ════════
   *
   * The founder: "Clicking 'timeline' on a card should scroll me on X on it but
   * also on Y"
   *
   * Framing has always been an X-only act, and that was right while the plot
   * was held to a stage-height budget: there was no Y to be wrong about. 47e4edf
   * retired the budget so zooming in can only ADD marks and the sheet grows
   * instead — about four viewports at the deep end — and the same gesture that
   * used to land you on the thing now lands you on the right YEARS with the
   * thing itself several hundred pixels below the fold. Asia · Dynasties is the
   * standing reproduction: press TIMELINE on a Chinese polity from the map and
   * the window is exactly right and the screen is empty.
   *
   * IT MOVES THE ONE SCROLLER, and by TL.scrollBy rather than by writing
   * scrollTop: scrollBy nulls _yAnchor first, so a zoom anchor still settling
   * from a moment ago yields instead of dragging the sheet straight back. Same
   * rule the touch drag and the rail hold already obey — the reader (or, here,
   * the reader's own gesture) is driving.
   *
   * THE TIMING IS THE WHOLE DIFFICULTY, and it is measured rather than guessed.
   * Three things are moving after goToSubject() returns: frameTo's 650ms tween,
   * which changes which marks are drawn and therefore how tall every band is;
   * the slew limiter, which delivers a new band height over ~230ms and longer
   * when it has far to travel; and flashLayer's own scrollIntoView, which fires
   * immediately and AGAIN at 750ms. A rect measured before all three have
   * finished is a rect from a layout that no longer exists — so this does not
   * measure once, or twice. It follows the settle, and the loop below carries
   * the numbers that proved two passes were not enough.
   *
   * IT IS NEVER A SECOND JUMP. Every tick asks the same absolute question and
   * returns early while the mark is inside a generous middle band, so the only
   * ticks that move anything are the ones where the layout genuinely carried the
   * mark back out of view — the "absolute target, never incremental" property
   * applyYAnchor is built on, for the same reason.
   *
   * HORIZONTAL ONLY, deliberately. The vertical projection has no sheet to
   * scroll: vertical.ts fits its canvas to the stage every frame, so everything
   * it draws is on screen by construction and there is nothing for this to do.
   */
  const centreMark = useCallback((id: string, first = 780) => {
    /* THE READER'S HAND ENDS IT, and only the reader's hand. This used to tell
       its own scroll from the reader's by remembering the offset it last wrote,
       and that was wrong twice (review round 2, #2): nothing was remembered
       until the landing first moved, so a mark already in the band let the
       reader scroll away and the next tick pulled them back; and an offset that
       moved without us is not proof of a hand — the browser's scroll anchoring
       moves it too when lanes above grow, which is exactly when this is needed.
       So it asks the one clock that only a hand can set: TL._userAt, stamped
       on a wheel, press, touch or key anywhere on the board (the same clock
       that arms the dock). Anything after this landing began stands it down.
       A NEWER LANDING ENDS IT TOO: two loops centring two marks on one
       scroller would take turns undoing each other. */
    const gen = ++landingGen;
    const began = performance.now();
    let done = false;
    const bring = () => {
      // NO "AM I STILL ON ZOOM" TEST, because the geometry already is one: an
      // inactive .tl-view is display:none, so its clientHeight is 0 and the
      // canvas anchorOf measures has no width either. A reader who leaves mid
      // flight simply runs the window out and nothing moves; a reader who comes
      // back inside it gets the landing they asked for.
      const sc = TL.scroller();
      if (!sc || !sc.clientHeight) return;
      if (gen !== landingGen || TL._userAt > began) { done = true; return; }
      const r = TL.anchorOf(id);
      if (!r) return;                                   // not drawn yet — ask again
      const port = sc.getBoundingClientRect();
      // THE VISIBLE BAND, not the scroller (audit N1): under the pinned year
      // masthead, and above the card when it is a bottom sheet (a phone)
      const pTop = port.top + TL.mastH;
      let pBot = port.bottom;
      const card = document.querySelector('.tl-selcard:not([hidden])') as HTMLElement | null;
      let under = false;
      if (card) {
        const c = card.getBoundingClientRect();
        if (c.left <= port.left + 8 && c.top > pTop + (pBot - pTop) * 0.4) pBot = Math.min(pBot, c.top - 8);
        // A SIDE CARD HIDES A MARK WHOSE VISIBLE PART IT COVERS WHOLE (board-nav):
        // in the band and still unseen. It goes just below the card instead.
        else {
          const x0 = Math.max(r.left, port.left), x1 = Math.min(r.right, port.right);
          under = x1 > x0 && x0 >= c.left && x1 <= c.right && r.bottom > c.top && r.top < c.bottom;
          if (under) { const dy = r.top - (c.bottom + 16); if (Math.abs(dy) >= 1) TL.scrollBy(dy); return; }
        }
      }
      const ph = pBot - pTop;
      // COMFORTABLE, NOT MERELY VISIBLE. A mark 8px off the bottom edge is on
      // screen and unreadable; the band is inset by 15% of the window, capped so
      // a tall screen does not demand half of itself.
      const pad = Math.min(96, ph * 0.15);
      // AN OPEN LIFE IS ONE THING: its head and everything inside it. Centring
      // the head alone put Mozart's opened life under a phone's bottom sheet
      // (11. 12. 2026). A block taller than the band shows from its head down.
      const blk = TL.blockOf(id);
      if (blk) {
        const fits = blk.height <= ph - pad * 2;
        if (fits ? blk.top >= pTop + pad && blk.bottom <= pBot - pad : Math.abs(blk.top - (pTop + 12)) < 1) return;
        TL.scrollBy(fits ? (blk.top + blk.height / 2) - (pTop + ph / 2) : blk.top - (pTop + 12));
        return;
      }
      if (r.top >= pTop + pad && r.bottom <= pBot - pad) return;
      const dy = (r.top + r.height / 2) - (pTop + ph / 2);
      if (Math.abs(dy) < 1) return;
      TL.scrollBy(dy);                                  // browser clamps at both ends
    };
    /* IT RUNS FOR THE WHOLE SETTLE, NOT ONCE — the same reason applyYAnchor
       does, and it was measured the hard way. Two one-shot passes (820ms and
       1250ms) landed the mark dead centre at 850ms and then WATCHED IT LEAVE:
       the reveal had added lanes above it, the slew limiter walked the sheet
       from 887px to 1474px over the next 850ms, and by 1400ms the mark was at
       y=805 against a 692px fold again — with both passes already spent. Each
       tick asks the same ABSOLUTE question of the current geometry, so nothing
       accumulates and nothing oscillates: once the sheet stops growing the mark
       is inside the band and every remaining tick is a no-op.

       ON A TIMER, NOT requestAnimationFrame, and that is frameSettled's argument
       one screen up: a hidden, occluded or throttled tab never receives a frame.
       Reproduced by taking a search row in a background tab — the sheet grew
       from 890px to 1829px, TL.anchorOf answered throughout, and an rAF-driven
       version left scrollTop at 0 for the full two seconds. Timers are clamped
       to about 1/s in that state but they do run.

       780ms in (just past frameTo's 650ms tween, and past flashLayer's own
       750ms re-bring so the two never argue over the same scroller) to 2400ms,
       which is a second clear of the longest settle measured. */
    /* …AND UNTIL THE SHEET HAS STOPPED GROWING. 2400ms covered a landing at
       an era's zoom; a moment framed at 80 years grows every lane above it by
       hundreds of pixels, and the slew limiter was still walking them out when
       the window closed — Beethoven's Ninth settled 1,400px below the fold.
       So past 2400ms it keeps asking while the sheet's height is still
       changing, until it has held still for 600ms — 12s at most, because a
       pane that paints slowly (a background tab) was measured still growing
       at 6s, and a hand on the wheel stands the landing down anyway. */
    const t0 = Date.now();
    let lastH = -1, still = 0;
    const tick = () => {
      if (done) return;
      bring();
      const h = TL.scroller()?.scrollHeight ?? 0;
      still = h === lastH ? still + 80 : 0; lastH = h;
      const age = Date.now() - t0;
      if (age < 2400 || (still < 600 && age < 12000)) setTimeout(tick, 80);
    };
    setTimeout(tick, first);
  }, []);

  /**
   * ═══ GO TO A SUBJECT — THE ONE IMPLEMENTATION ═══════════════════════════
   *
   * Three controls used to answer "put that thing on the timeline" and only one
   * of them was right. The SEARCH earned its frame first — planReveal, then
   * reveal, then select and frame — while the selection card's Connections rows
   * and its own Timeline cell just wrote the selection and hoped. Click
   * Confucius ▸ Daoism and you got a card for Daoism with nothing lit anywhere:
   * a selection pointing at something invisible. Founder: "when I click
   * Confucius - Daoism and daoisms lane isnt showed up we need to somehow
   * present that daoism is in lane that is not here."
   *
   * So there is now one function and every one of them calls it. In order:
   *
   *   1. PLAN against the board as it is now (never against a stale plan).
   *   2. REVEAL — add the lane and raise its dial, in one emit.
   *   3. only then select, frame and go.
   *   4. and if the board moved, SAY SO. Saying so is the whole of step 4:
   *      the founder — "get rid of the undo - you can just remove the lane if
   *      you like" — and he is right, because the lane the notice names is
   *      flashed in the panel a few pixels away with its own × on it.
   *
   * `to` is which timeline projection to land on: the vertical one when the
   * reader is already standing there, horizontal otherwise. `from` is the
   * card's own placement question — did the reader point at anything.
   *
   * A `never` plan cannot arrive here, and it is neither caller's afterthought:
   * the search plans first and routes a belief stream to Beliefs instead, and
   * the card's Timeline cell is drawn SHUT for a subject no lane can draw. If
   * one ever did arrive, the guard below frames nothing — the phantom zoom
   * stays impossible whichever way the mistake is made.
   */
  const goToSubject = useCallback((id: string, to: ViewId = 'zoom', from: SelSource = 'point', keepMoment = false) => {
    const sub = describe(id);
    if (!sub) return;
    const plan = planReveal(id);
    if (plan.need === 'never') return;                 // frame nothing
    laneClaimed = plan.layer;                          // this one is mine to announce
    const moved = reveal(plan);
    laneClaimed = null;
    // it stays in its row after the card closes — the LAST landing only: each
    // landed item is drawn whatever the zoom, so keeping every one for the
    // session piled their names over whole-history zoom (review round 2, #4)
    // …with its region's other states of those years (layers.ts nearOf)
    Layers.land(id, plan.layer);
    TL.clearSearch();                                  // frame a full world, never 12% of one
    // A REVEAL MEANS YOU POINTED AT NOTHING. selcard.ts's two placements ask
    // one question — was the reader LOOKING at the thing? — and when the lane
    // had to be added or turned up, the answer is no: a moment ago
    // there was nothing on the canvas to look at. So the card parks in its one
    // learnable corner, exactly as it does after a search, instead of appearing
    // beside a mark that has just this instant been drawn somewhere the reader
    // was not looking. It also keeps the card out of the notice explaining it.
    SelCard.select(id, null, null, moved ? 'search' : from);
    const [a, b] = perspectiveSpan(sub);
    // A TAB ARRIVAL KEEPS THE MOMENT when the thing was alive in it: the reader
    // chose that year on the map or in Flow, and the way back must find it
    // there, not at the year the thing began. Otherwise its start, as ever.
    const y0 = TimeStore.year, end = Number.isFinite(sub.end) ? sub.end : sub.start;
    const keep = keepMoment && Number.isFinite(y0) && y0 >= sub.start && y0 <= end;
    landYear = keep ? { y: Math.round(y0), at: performance.now() }
      : Number.isFinite(sub.start) ? { y: Math.round(sub.start), at: performance.now() } : null;
    frameSettled(a, b, landYear ? landYear.y : undefined);
    if (landYear) TimeStore.set(landYear.y, 'tl');
    go(to);
    // …AND ON Y. The frame above is the window in TIME; this is the window on
    // the SHEET, which is four viewports tall at the deep end. Both routes into
    // this function get it because there is only this function: the card's
    // TIMELINE cell arrives through showOnTimeline, a search landing through
    // landingFor's toTimeline, and a relation row through the same. It runs
    // whether or not the board moved — a lane that was already up is exactly the
    // case flashLayer never covered, and the case the founder hit.
    if (to === 'zoom') { centreMark(id); TL.flashMark(id); }
    if (moved && plan.layer) {
      // …and locate the lane it took. ON THE ZOOM VIEW THE FLASH DOES NOT SCROLL:
      // the mark's row IS that lane's row, and centreMark is already bringing it
      // in. Two scrollers raced here — flashLayer's smooth scrollIntoView was
      // still gliding when centreMark's first tick wrote, centreMark read the
      // glide as the reader's own hand and stood down, and the landing stopped
      // wherever the glide did (a temporary Europe · Wars lane, 900px down,
      // never reached the window).
      flashLayer(plan.layer, to !== 'zoom');
    }
    // ROUND 2 — NO LANDING TOAST. "This toast is uuugly and overlapping mozart"
    // (Michal, 10. 12. 2026). The lane it opened says so in its own row.
    setNotice(null);
  }, [go, flashLayer, centreMark]);
  useEffect(() => { showTlRef.current = (id: string) => goToSubject(id, 'zoom', 'point'); }, [goToSubject]);

  /* LAND ON THE SELECTION WHEN THE READER ARRIVES. Called by the
     view effect after the arrival's own courtesies (renderTab's moment pan,
     arriveAtMoment) have run, so "is it on screen?" is asked of the window the
     reader is about to see. Each branch is the card's own button for that view:
     goToSubject for the Timeline, the card's Map and Flow cells (SelCard.act),
     which travel to the snapshot or window where the thing is drawn. */
  /* `force` is the card's ZOOM TO SELECTION (the crosshair, F): the reader
     pressed it because they are lost, so it lands even on a thing already in
     view — re-framed and ringed — and remembers nothing. */
  const landHere = useCallback((v: ViewId, id: string, force: boolean) => {
    const seat = seatOf(v);
    if (!seat) return;
    const sub = describe(id);
    if (!sub) return;
    if (seat === 'tl') {
      if (planReveal(id).need === 'never') return;     // no lane can draw it
      // a courtesy tween in flight (deep time) is a window still moving: land
      if (!force && !TL._flying && tlShows(v, id, sub)) return;
      goToSubject(id, v, 'point', true);
    } else if (seat === 'map') {
      if (!force && mapShows(sub)) return;
      SelCard.act('map');                              // to the snapshot it is drawn in
      if (force || !(WorldMap as any).anchorOf(id)) mapCentreOnSel();
    } else {
      if (!sub.polity || (!force && flowShows(sub.polity))) return;
      SelCard.act('flow');                             // showInFlow: region on, window on its life
      holdSpan = null;                                 // the arrival pan already ran; hold nothing over
    }
  }, [goToSubject]);
  useEffect(() => {
    arriveRef.current = (v: ViewId) => { const id = SelStore.id; if (id) landHere(v, id, false); };
    locateRef.current = (id: string) => landHere(viewRef.current, id, true);
  }, [landHere]);

  /**
   * LAND IT IN THAT CONTEXT — the card's context menu and the search's action
   * rows both mean this. The founder: "When the timeline is selected, we either
   * view it in context X, Y, Z, expanded (in whatever context) or choose to move
   * him in his own lane." layers.ts makes the lane draw it (a guest joins, an
   * own lane opens at the top, a lane off the board arrives for now) and picks
   * it; then the ordinary landing runs, so planReveal, the scroll and the ring
   * all answer for the picked lane — the same card, re-landed.
   */
  const landIn = useCallback((id: string, ctx: LaneCtx) => {
    const sub = describe(id); if (!sub) return;
    const lane = chooseContext(id, ctx, sub.name);
    const to: ViewId = viewRef.current === 'vertical' ? 'vertical' : 'zoom';
    goToSubject(id, to, 'search');
    flashLayer(lane, to !== 'zoom');
  }, [goToSubject, flashLayer]);
  useEffect(() => { landInRef.current = landIn; }, [landIn]);


  /* THE NOTICE LEAVES ON ITS OWN. Twelve seconds, restarted by each new one —
     long enough to read a line and look at what changed on the board, short
     enough that it is not furniture. The × is the way out before then; there is
     no way to bring it back, because it is a remark about a change you just
     watched happen, not a history. */
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 12000);
    return () => clearTimeout(t);
  }, [notice]);

  /* AND THE CARD RE-MEASURES WHEN IT ARRIVES OR LEAVES. The card is shown by
     the same call that sets the notice, so it is placed one React commit before
     the notice exists — and the notice is one of the rects it refuses to cover
     (selcard.ts panelRects). Its ResizeObserver cannot help: it observes nodes,
     and this node was not there to observe. placeSoon() is the settle the card
     already runs after a view switch, for the identical reason. */
  useEffect(() => { if (SelCard.open) SelCard.placeSoon(); }, [notice]);

  /**
   * REVEAL IT WHERE THE READER IS STANDING, or say where it had to go.
   *
   * Returns the landing for a content hit taken from `here`, or null when
   * nothing anywhere can draw the thing (a belief stream searched from Habitation:
   * the timeline does not draw beliefs and Habitation does not draw one thing).
   *
   * READ TOP TO BOTTOM AS "CAN HERE DO IT?", then the fallback. Every branch
   * ends in the same two acts in the same order — put the selection in the
   * store, then move the view's own window onto it — because the selection is
   * global and every renderer in the app already lights whatever is selected.
   * That is why flow and the cube need no new API at all: cube.ts traces on a
   * 'polity:*' store write, flow.ts's localSel() lights the matching ribbon.
   */
  const landingFor = useCallback((here: ViewId, sub: Subject, plan: RevealPlan,
    from: SelSource = 'search'): Landing | null => {
    const id = sub.id;
    // (The span used to be read here for the Connections branch's own framing.
    // That framing moved into showInConnections(), which the card's cell shares,
    // so this function no longer measures anything itself.)
    const pid = sub.polity;
    const onTimeline = plan.need !== 'never';

    /* THE FALLBACK, AND A DESTINATION IN ITS OWN RIGHT — and not one line of
       its own any more. Earn the frame first (reveal() adds the layer and
       raises its dial), only then select and frame, and scroll the
       panel row into view when the board actually changed: that is
       goToSubject(), which the selection card now calls for the identical
       move. One behaviour, one implementation, so the search and a relation
       click cannot drift apart again. */
    const toTimeline = (to: ViewId): Landing => ({
      view: to,
      act: () => goToSubject(id, to, from),
    });

    switch (here) {
      // THE MAP travels through time to reach it — the card's own act, so the
      // "not drawn at 1783, go to 500 BCE where its borders first appear" rule
      // is the identical rule in both places rather than a second one here.
      case 'map':
        if (destOpen(sub, 'map')) {
          return { view: 'map', act: () => { SelCard.select(id, null, null, from); SelCard.act('map'); } };
        }
        break;
      // THE CUBE never has a "not now": it traces the whole life as a solid.
      case 'cube':
        if (destOpen(sub, 'cube')) {
          return { view: 'cube', act: () => { SelCard.select(id, null, null, from); SelCard.act('cube'); } };
        }
        break;
      // FLOW lights the ribbon off the global selection and frames its span.
      // setQuery('') first: a leftover filter would dim the very ribbon this
      // gesture exists to show.
      case 'flow':
        // The card's own "is there a ribbon behind this door" verdict, so the
        // search row and the card's Flow cell can never disagree about the same
        // polity on the same screen. showInFlow carries the rest of the
        // contract, including turning a hidden region back on.
        if (pid && destOpen(sub, 'flow')) {
          return { view: 'flow', act: () => { Flow.setQuery(''); showInFlow(pid); } };
        }
        break;
      // BELIEFS is not a case any more. It used to answer only for the system
      // currently showing, which made "the Beliefs view draws these" true of
      // the app and false of the canvas — a stream from the other system fell
      // through to a dead row. The fallback below answers for BOTH systems and
      // for every view, so the one place that knows where a belief goes is the
      // one place, and standing on Beliefs is no longer a precondition.
      // CONNECTIONS DRAWS THINGS, and this case is the whole of that admission.
      // It used to be missing, which is why a relation clicked on Connections
      // offered to show it in the Timeline — over the very ribbon it was named
      // after. connShown() decides whether this canvas has the subject and under
      // which name (see it, above), and showInConnections() is the same call the
      // card's own Connections cell makes, so the two can never drift.
      case 'conn':
        if (connShown(id)) return { view: 'conn', act: () => showInConnections(id, from) };
        break;
      // THE VERTICAL PROJECTION is the same timeline and the same window, so it
      // stays where it is rather than being flipped to horizontal underneath
      // the reader.
      case 'vertical':
        if (onTimeline) return toTimeline('vertical');
        break;
      case 'zoom':
        if (onTimeline) return toTimeline('zoom');
        break;
      // Habitation, the information horizon and Concepts draw no single named
      // thing. Nothing to try — fall through to the timeline.
      default: break;
    }
    // A BELIEF STREAM IS NOT A DEAD END. This USED to call showInBeliefs()
    // itself — a route hand-wired here, past the card, for one class of
    // subject. It goes through the card's own destination now, exactly as the
    // map and cube cases above do (select, then act), so there is one
    // implementation of "put this stream on braid" and the search row and the
    // card's Beliefs cell cannot disagree about the same stream. destOpen is
    // the card's verdict, and the card's verdict is that a stream is drawn.
    // It navigates on its own, unlike the cases above: those only ever fire
    // when the landing IS the view you are standing on, and this one fires from
    // anywhere — including the timeline, where the row would otherwise be dead.
    // The card's one Beliefs act lands on whichever of the two belief views
    // holds the stream, so the view named here is read the same way the act
    // itself reads it — never assumed to be the religions one.
    if (destOpen(sub, 'braid')) {
      return {
        view: beliefView(id) ?? 'braid',
        act: () => { SelCard.select(id, null, null, from); SelCard.act('braid'); },
      };
    }
    return onTimeline ? toTimeline('zoom') : null;
  }, [goToSubject]);

  /**
   * ═══ TAKE ME TO THAT SUBJECT — answered from where the reader is standing ═══
   *
   * The card's Connections list and the docked "All N" list both mean this, and
   * both used to mean SelStore.set() and nothing else: a card for Daoism with
   * nothing lit anywhere. This routes them through landingFor() — the same
   * function that decides where a search result lands — so a related empire
   * clicked on the map highlights ON THE MAP, a related event clicked on the
   * timeline reveals its lane and frames, and one rule covers both lists.
   *
   * WITH ONE RULE OF ITS OWN: IT NEVER TELEPORTS. A search row says "shown on
   * Beliefs" in its own second line before you press it; a row in a list of
   * names says nothing, so a view switch out of it would be a surprise. When
   * the landing is not the view you are on, this SELECTS and SAYS SO, and the
   * going is left to the card — which opens on the same call, and whose
   * destination row now reaches every view there is. The notice used to carry
   * its own [Show in …] button; the founder: "Remove the 'Show in Beliefs' -
   * instead the card should be able to reach ALL the views." One control, in
   * the place the reader already looks for controls, for both of the ways a
   * subject can be missing from the screen they are looking at:
   *
   *   NOT DRAWN HERE     an event on the map, an empire on Connections
   *   NOT DRAWN AT ALL   a belief stream on the timeline — planReveal says
   *                      `never`, and the card's Beliefs cell is lit
   */
  const goHere = useCallback((id: string) => {
    const sub = describe(id); if (!sub) return;
    const here = viewRef.current;
    /* ALREADY ON THIS BOARD? THEN LAND THERE, AND MOVE ONLY WHAT MUST MOVE.
       "Bach → Expand → Lutheranism": Lutheranism was drawn in Bach's open
       pocket, and the full landing below re-framed the window round its whole
       five centuries, added a Beliefs lane and centred THAT, a screen away from
       the pocket the reader was looking at. A pick of something the board
       already draws (a child of the open pocket, or a mark in the window) now
       selects it, pans time only if it is out of the window (TL.panFor), lets
       centreMark scroll only if it is outside the comfortable band or under
       the card, and rings it (TL.flashMark). The pocket stays open. Anything
       not drawn here takes the search's landing, unchanged. */
    if (here === 'zoom') {
      const pocket = TL.inPocket(id);
      if (pocket || TL.anchorOf(id)) {
        SelCard.select(id, null, null, 'point');
        // a child of the pocket is drawn inside its block's years only
        const blk = pocket && TL.pocket ? describe(TL.pocket) : null;
        const a = blk ? Math.max(sub.start, blk.start) : sub.start;
        const b = blk ? Math.min(Math.max(sub.start, sub.end), Math.max(blk.start, blk.end)) : Math.max(sub.start, sub.end);
        const pan = TL.panFor(a, Math.max(a, b));
        if (pan) frameSettled(pan[0], pan[1]);
        centreMark(id, pan ? 780 : 40);
        TL.flashMark(id);
        return;
      }
    }
    const plan = planReveal(id);
    const land = landingFor(here, sub, plan, 'point');
    if (land && land.view === here) { land.act(); return; }

    // Selected either way: the card is the reader's answer to "what is that",
    // and it is a true answer whether or not this canvas can draw the thing.
    SelCard.select(id, null, null, 'point');
    const why = plan.need === 'never' && plan.why ? plan.why : `not drawn on ${VIEWS[here].seg}`;
    setNotice({
      text: land
        ? `${sub.name} is ${why} — the card can show it in ${destWord(land.view)}`
        : `${sub.name} is ${why}, and no other view draws it either`,
      n: ++noticeN,
    });
  }, [landingFor, centreMark]);
  useEffect(() => { goToRef.current = goHere; }, [goHere]);
  useEffect(() => { flashRef.current = (lane: string) => flashLayer(lane, false); }, [flashLayer]);

  /* ── "ALL N →" IS THE SAME LIST, SO IT IS THE SAME GESTURE ─────────────────
     The card shows the top four connections; "All 23 →" opens the docked
     Related panel with the whole ranked list. Same neighbourhood, same click,
     same reader — but the panel is drawn by relations.ts, which is shared with
     the Connections view and whose row handler writes SelStore directly. So a
     row in the card's four revealed the lane and a row in the same subject's
     full list did not, which is the bug this pass exists to kill, one control
     further along.

     Intercepted rather than reimplemented: relations.ts binds its handler on
     this same element in the BUBBLE phase, so a CAPTURE listener here sees the
     click first and stopPropagation() keeps the old one from also firing. The
     panel keeps its markup, its ranking and its Wikipedia link; only what a row
     MEANS changes, and it now means what a row in the card means. */
  useEffect(() => {
    const el = document.getElementById('tlRelPanel');
    if (!el) return;
    const onDown = (e: MouseEvent) => {
      const row = (e.target as HTMLElement | null)?.closest?.('.relrow') as HTMLElement | null;
      const id = row?.dataset.id;
      if (!id) return;
      e.stopPropagation();
      goHere(id);
    };
    el.addEventListener('click', onDown, true);
    return () => el.removeEventListener('click', onDown, true);
  }, [goHere]);

  /**
   * ONE QUERY, TWO KINDS OF ANSWER.
   *
   * Content comes from search.ts (the same corpus the canvas dims); views come
   * from the VIEWS table, which only this file has. They are ranked as one list
   * with content first — because "what happened" is the question this app is
   * for, and the ten views are a fixed set the user learns once.
   *
   * The exception is a query that NAMES a view outright — "cube", "connections",
   * "horizon", whatever is written on the rail. Someone who typed the whole word
   * is navigating, and making them arrow past ten empires to reach the view they
   * just named would be the wrong default.
   *
   * It has to be the WHOLE word, not a prefix. "empire" is a prefix of the
   * Empires seg, and it also matches sixty-six empires in history — putting the
   * view above them because of a shared stem gets the common case backwards.
   * "cubism" is not a view at all, and leads with the movement either way.
   */
  const buildRows = useCallback((raw: string, want: Want | null = null): { rows: SRow[]; total: number } => {
    const q = raw.trim().toLowerCase();
    if (q.length < 2) return { rows: [], total: 0 };
    const { hits, total } = searchCorpus(raw, SEARCH_CAP, id => (kidsOf(id)?.kids || []).map(k => k.id));
    const layers = searchLayers(raw, LAYER_CAP);
    /* CONCEPTS IS NOT AN ANSWER TO A WORD. It is the founder's own design deck
       — ten rated sketches of ways to see history — and he ordered it hidden
       under the wordmark ("Hide concepts under the main Timeline brand view
       dropdown, make it hidden"). A view row that hands it to anyone who types
       "concepts" is not hidden; it is the same door with a longer key. The
       wordmark menu keeps it, ?v=concepts keeps working, and ORDER still holds
       it for exactly that — this list does not. The same now goes for
       Connections and the Cube ("Hide connections, cube from top menu"): typing
       "cube" finds the cubism movement, not a door the rail no longer has.

       And the match is queryMatch now, like every other row: the old test read
       name+seg+gist as one string and asked for a substring, which is how "usa"
       used to reach a view through the middle of a word. */
    const views = ORDER
      .filter(v => !HIDDEN.has(v))
      .map(v => ({ v, s: queryMatch(VIEW_HAY[v], raw) }))
      .filter(x => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, VIEW_CAP)
      .map(x => x.v);
    const navFirst = views.some(v => {
      const g = GROUPS.find(gr => gr.members.includes(v));
      return VIEWS[v].seg.toLowerCase() === q
        || VIEWS[v].name.toLowerCase() === q
        || (g ? g.label.toLowerCase() === q : false);       // the word on the rail
    });
    // A LANE'S OWN NAME LEADS. "Literature" is not an ambiguous word in this
    // app — it is a lane, and one of the four literary movements inside it is
    // not what was asked for. Anything softer than an exact-ish name match
    // (search.ts's tier 0) is a hint, and hints go under the content.
    const laneFirst = layers.some(l => l.lead);
    /* EACH HIT IS PLANNED AGAINST THE VIEW YOU ARE ON, here, once per keystroke.
       The row has to know its destination before it is pressed — that is what
       lets it say "shown on Cube" and what decides whether it is a choice at
       all — and the answer is cheap: describe() and planReveal() are table
       lookups, and the card's dests() is only consulted on the two views that
       ask for it. takeRow re-plans from scratch when the row is actually taken,
       because the board may have moved since. */
    const cRows: SRow[] = hits.map(h => {
      const p = planReveal(h.id);
      const sub = describe(h.id);
      return { k: 'c', h, p, to: sub ? (landingFor(view, sub, p)?.view ?? null) : null };
    });
    /* A PLACE'S STORY LEADS. "czechia" asks about a country, and the answer is
       its history lane (Great Moravia … today), not the 1993 Czech Republic bar,
       which stays one row down under "Also". A national-history lane is a
       region-kind lane of its own subject (layers.ts LANE_KIND: CZ). */
    const story = layers.find(l => { const d = layerDef(l.id); return !!d && d.kind === 'region' && d.facet === 'all' && d.subject !== 'CO'; });
    const lRows: SRow[] = layers.filter(l => l !== story).map(l => ({ k: 'l', l }));
    const vRows: SRow[] = views.map(v => ({ k: 'v', v }));
    // a named view asks for a thing to see there: the place's story lane steps behind it
    const body: SRow[] = story ? (want ? [...cRows, { k: 'l', l: story, story: true }, ...lRows] : [{ k: 'l', l: story, story: true }, ...cRows, ...lRows])
      : laneFirst ? [...lRows, ...cRows] : [...cRows, ...lRows];
    return {
      rows: navFirst ? [...vRows, ...body] : [...body, ...vRows],
      total: total - hits.length,
    };
  }, [landingFor, view]);


  /**
   * TAKE A ROW — and on the content branch, EARN THE FRAME FIRST.
   *
   * The founder: "Make sure its impossible to zoom in on something that does
   * not exist." So the order here is not decoration, it is the whole fix:
   *
   *   1. re-plan against the board AS IT IS NOW (the row was built a few
   *      keystrokes ago, and the reader may have changed the board since), and
   *      against the view as it is now;
   *   2. if nothing anywhere can draw it, do nothing at all — no selection, no
   *      frame. The row is disabled in the markup too, so this is a second lock
   *      on a door that is already bolted;
   *   3. inside the timeline branch, reveal() — add the layer, raise its
   *      dial, whatever the verdict said, in ONE emit;
   *   4. only now select and frame.
   *
   * Nothing between 3 and 4 can fail: reveal() has already made Layers.has and
   * passesDetail both true for the layer that draws it.
   */
  const leaveField = useCallback(() => {
    closeSearch();
    const box = document.getElementById('cmdk') as HTMLInputElement | null;
    if (box) { box.value = ''; box.blur(); }
    // …AND THE ✕ GOES WITH THE WORDS. Same root as the line below: `hasQ` is
    // written from the field's input event, which an assignment does not fire,
    // so taking a row left the "clear search" button standing over an empty box
    // where the ⌘K hint belongs. It is the third thing clearField already knew
    // to do and this path did not.
    setHasQ(false);
    // Any dim comes off BEFORE anything else happens, on every branch: the
    // framing has to land on a full world rather than on 12% of one, and a row
    // that navigates to a VIEW would otherwise leave the timeline dimmed by a
    // query the reader can no longer see in the (now empty) field. BOTH canvases
    // that dim, for the reason spelled out in clearField: the assignment above
    // fires no input event, so Connections would never hear that the words are
    // gone and would sit at 12% on a view the reader had not even reached yet.
    TL.clearSearch();
    Conn.setQuery('');
  }, [closeSearch]);
  const takeRow = useCallback((r: SRow) => {
    if (r.k === 'c' && r.to === null) return;            // the door is bolted here too
    if (r.k === 'a') { leaveField(); r.a.act(); return; }
    if (r.k === 'c') {
      try {
        const prev = JSON.parse(localStorage.getItem('tl-recent') || '[]') as [string, string][];
        const next = [[r.h.id, r.h.name] as [string, string], ...prev.filter(([id]) => id !== r.h.id)].slice(0, 5);
        localStorage.setItem('tl-recent', JSON.stringify(next));
      } catch { /* private mode: no recents */ }
    }
    leaveField();

    if (r.k === 'v') { go(r.v); return; }

    if (r.k === 'l') {
      // ADD-AS-A-LANE, OR LOCATE ONE ALREADY UP — and the two halves are no
      // longer one call. An add now goes through the model-level announcer
      // above (the line AND the locate, the same pair the library gets), so
      // repeating flashLayer here would run two scroll loops at one row. A lane
      // already on the board changed nothing, so there is nothing to say and
      // locating it is the whole of the gesture — goToSubject's own rule.
      if (Layers.has(r.l.id)) { go('zoom'); setNotice(null); flashLayer(r.l.id); return; }
      Layers.add(r.l.id);
      go('zoom');                                        // the lanes live here
      return;
    }

    // WHERE IT LANDS IS DECIDED AGAINST THE VIEW YOU ARE ON, not against the
    // timeline. landingFor() carries the whole rule and the whole fallback; the
    // layer work, the framing and the panel-row flash all live inside the
    // branch that needs them (only the timeline family does).
    const sub = describe(r.h.id);
    const land = sub ? landingFor(view, sub, planReveal(r.h.id)) : null;
    if (!land) return;                                   // drawable nowhere — do nothing
    land.act();
  }, [leaveField, landingFor, view, go, flashLayer]);

  /**
   * ONE ROW PER SUBJECT, UNFOLDED INTO ITS ACTIONS (Raycast-style).
   *
   * The founder (11. 12. 2026): "one main search result in the search, under
   * it per-line like in raycast i can open it in which view i like … so we have
   * only one window for mozart, and I just choose where I view him" — and,
   * correcting the first sketch: "We have three main views: timeline, flow, or
   * map. When the timeline is selected, we either view it in context X, Y, Z,
   * expanded (in whatever context) or choose to move him in his own lane."
   *
   * So the selected subject unfolds into: Timeline in its landing lane (the
   * default, ↵), its other lane contexts (layers.ts contextsOf — the same list
   * the card's context line opens), expanded when it has a pocket, its own
   * lane, then Flow and Map when they can show it. Every action ends in the
   * same single card. On Map or Flow, the view you are on leads instead, when
   * it can show the subject: Enter never throws you out of the view you chose.
   */
  const remember = (h: Hit) => {
    try {
      const prev = JSON.parse(localStorage.getItem('tl-recent') || '[]') as [string, string][];
      const next = [[h.id, h.name] as [string, string], ...prev.filter(([id]) => id !== h.id)].slice(0, 5);
      localStorage.setItem('tl-recent', JSON.stringify(next));
    } catch { /* private mode: no recents */ }
  };
  /** A lane's whole span, read off the corpus that draws it (Great Moravia … today). */
  const laneSpan = (lane: string): [number, number] | null => {
    const items = TL.ensureCorpus().get(lane) || [];
    if (!items.length) return null;
    let a = Infinity, b = -Infinity;
    for (const it of items) { if (it.start < a) a = it.start; if (it.end > b) b = it.end; }
    return Number.isFinite(a) && b > a ? [a, b] : null;
  };
  /** A PLACE'S STORY ON THE TIMELINE: its lane drawn (for now if it was not on
   *  the board, or first when `top`), the window framed round all of it. */
  const landStory = useCallback((lane: string, top: boolean) => {
    const d = layerDef(lane); if (!d) return;
    if (top) openLaneAtTop(lane);
    else if (!Layers.has(lane)) reveal({ need: 'add', layer: lane, layerName: d.name, detail: null, detailWord: null, why: null });
    else if (!Layers.visible(lane)) reveal({ need: 'show', layer: lane, layerName: d.name, detail: null, detailWord: null, why: null });
    go('zoom');
    const span = laneSpan(lane);
    if (span) frameSettled(span[0], span[1]);
    setNotice(null);
    flashLayer(lane, true);
  }, [go, flashLayer]);

  const actionsOf = useCallback((r: SRow | undefined): SAct[] => {
    if (!r) return [];
    if (r.k === 'l') {
      if (!r.story) return [];
      const lane = r.l.id;
      const span = laneSpan(lane);
      return [
        { key: 'tl', glyph: 'tl', label: `Timeline · ${r.l.name}`, meta: span ? fmtRange(span[0], span[1]) : undefined,
          act: () => landStory(lane, false) },
        { key: 'own', glyph: 'own', label: 'in its own lane', meta: Layers.has(lane) ? undefined : 'at the top',
          act: () => landStory(lane, true) },
      ];
    }
    if (r.k !== 'c' || r.to === null) return [];
    const h = r.h, id = h.id;
    const sub = describe(id);
    if (!sub) return [];
    const plan = planReveal(id);
    const onTl = plan.need !== 'never';
    const tlTo: ViewId = view === 'vertical' ? 'vertical' : 'zoom';
    const out: SAct[] = [];
    const ctxs: LaneCtx[] = onTl ? contextsOf(id) : [];
    const cur = plan.layer;
    const own = ctxs.find(c => c.kind === 'own');
    if (onTl) {
      const curName = cur && own && cur === own.lane ? 'own lane' : laneShort((cur && layerDef(cur)?.name) || h.lane || 'its lane');
      out.push({ key: 'tl', glyph: 'tl', label: `Timeline · in ${curName}`, act: () => { remember(h); goToSubject(id, tlTo, 'search'); } });
      for (const c of ctxs) {
        if (c.kind === 'own' || c.lane === cur) continue;
        out.push({ key: 'ctx:' + c.lane, glyph: 'lane', label: `in ${laneShort(c.name)}`, act: () => { remember(h); landIn(id, c); } });
      }
      const K = kidsOf(id);
      if (K) {
        out.push({ key: 'expand', glyph: 'expand', label: 'expanded', meta: `${K.kids.length} inside`,
          act: () => { remember(h); TL.landWithPocket(id, () => goToSubject(id, tlTo, 'search')); } });
      }
      if (own && cur !== own.lane) {
        out.push({ key: 'own', glyph: 'own', label: `in ${sub.type === 'life' ? 'their' : 'its'} own lane`,
          meta: Layers.has(own.lane) ? undefined : 'at the top', act: () => { remember(h); landIn(id, own); } });
      }
    } else {
      // NOT ON THE TIMELINE AT ALL (a belief stream): the landing the search
      // has always made, named for where it goes
      const land = landingFor(view, sub, plan);
      if (land) out.push({ key: 'here', glyph: 'view', label: destWord(land.view).replace(/^the /, '').replace(/^./, c => c.toUpperCase()), act: () => { remember(h); land.act(); } });
    }
    if (sub.polity && destOpen(sub, 'flow')) {
      out.push({ key: 'flow', glyph: 'flow', label: 'Flow', act: () => { remember(h); SelCard.select(id, null, null, 'search'); SelCard.act('flow'); } });
    }
    if (destOpen(sub, 'map') || (!sub.polity && !sub.minimal && Number.isFinite(sub.start))) {
      const pl = placeOf(sub);
      const meta = [pl && pl.label && pl.label !== sub.name ? pl.label : '', sub.polity ? '' : fmtYear(Math.round(sub.start))].filter(Boolean).join(', ');
      out.push({ key: 'map', glyph: 'map', label: 'Map', meta: meta || undefined, act: () => { remember(h); SelCard.select(id, null, null, 'search'); SelCard.act('map'); } });
    }
    // THE VIEW THE QUERY NAMED LEADS ("russian empire flow"), else THE VIEW
    // YOU ARE ON when it can show it
    const hereKey = sWant ?? (view === 'map' ? 'map' : view === 'flow' ? 'flow' : null);
    const hi = hereKey ? out.findIndex(x => x.key === hereKey) : -1;
    if (hi > 0) out.unshift(...out.splice(hi, 1));
    return out;
  }, [view, sWant, goToSubject, landIn, landingFor, landStory]);

  /** The rows on screen: the base list with the unfolded row's actions under it. */
  const [sUnfold, setSUnfold] = useState<string | null>(null);
  const expandRows = useCallback((base: SRow[], unfold: string | null): SRow[] => {
    if (!unfold) return base;
    const i = base.findIndex(r => rowKey(r) === unfold);
    if (i < 0 || !unfolds(base[i])) return base;
    const acts: SRow[] = actionsOf(base[i]).map(a => ({ k: 'a', of: unfold, a }));
    return [...base.slice(0, i + 1), ...acts, ...base.slice(i + 1)];
  }, [actionsOf]);
  const sFlat = useMemo(() => expandRows(sRows, sUnfold), [sRows, sUnfold, expandRows]);
  const sFlatRef = useRef<SRow[]>([]);
  const sUnfoldRef = useRef<string | null>(null);
  useEffect(() => { sFlatRef.current = sFlat; sUnfoldRef.current = sUnfold; });

  /** RUN A ROW: an action runs; a subject runs its default (first) action; lanes and views as ever. */
  const runRow = useCallback((r: SRow | undefined) => {
    if (!r || !canTake(r)) return;
    if (r.k === 'a') { leaveField(); r.a.act(); return; }
    if (unfolds(r)) {
      const first = actionsOf(r)[0];
      if (first) { leaveField(); first.act(); return; }
    }
    takeRow(r);
  }, [actionsOf, leaveField, takeRow]);

  /** WALK THE ROWS. Reaching a subject unfolds it and folds the one before. */
  const walk = useCallback((dir: number) => {
    const base = sRowsRef.current, flat = sFlatRef.current;
    if (!flat.length) return;
    const i = stepSel(flat, sSelRef.current, dir);
    const t = flat[i];
    const k = t ? rowKey(t) : null;
    if (t && unfolds(t) && k !== sUnfoldRef.current) {
      const next = expandRows(base, k);
      setSUnfold(k);
      setSSel(Math.max(0, next.findIndex(r => rowKey(r) === k)));
      return;
    }
    setSSel(i);
  }, [expandRows]);

  /* THE FIELD SAYS WHICH OPTION IS ACTIVE. The cursor never leaves the input,
     so a screen reader learns the highlighted row — or the highlighted place in
     the open context menu — through aria-activedescendant, set here on the
     field the top bar renders (one attribute, no markup of theirs touched). */
  useEffect(() => {
    const box = document.getElementById('cmdk');
    if (!box) return;
    const act = !sFlat.length ? '' : `searchRow-${sSel}`;
    if (act) box.setAttribute('aria-activedescendant', act); else box.removeAttribute('aria-activedescendant');
  }, [sFlat, sSel]);

  // The box is markup this file owns but timeline.ts wires; these listeners are
  // additional, never replacements, so nothing about the dimming changes.
  useEffect(() => {
    if (!ready) return;
    const box = document.getElementById('cmdk') as HTMLInputElement | null;
    if (!box) return;

    const onInput = () => {
      const q = box.value.trim();
      setHasQ(!!box.value);
      // A VIEW WORD is matched without the word; if nothing is left to find
      // that way, the words were a name after all ("Hudson's Bay map"?) and
      // the whole query is matched as today
      const vw = viewWord(box.value);
      let want: Want | null = vw ? vw.want : null;
      let { rows, total } = buildRows(vw ? vw.q : box.value, want);
      if (vw && !rows.some(r => r.k === 'c' && r.to !== null)) { ({ rows, total } = buildRows(box.value)); want = null; }
      const recent = !q;
      if (recent) want = null;
      setSWant(want);
      if (recent) {
        let saved: [string, string][] = [];
        try { saved = JSON.parse(localStorage.getItem('tl-recent') || '[]'); } catch { /* none */ }
        rows = saved.map(([id, name]) => buildRows(name).rows.find(x => x.k === 'c' && x.h.id === id))
          .filter((x): x is SRow => !!x);
        total = 0;
      }
      setSRecent(recent);
      // THE TOP RESULT ARRIVES UNFOLDED: its actions sit under it, ↵ on the default
      const top = rows[firstSel(rows)];
      setSRows(rows); setSTotal(total); setSSel(firstSel(rows));
      setSUnfold(top && unfolds(top) ? rowKey(top) : null);
      setSQ(q);
      // Two characters is where a query begins — under that there is nothing to
      // answer and nothing to say about it, which is why the list stays shut
      // rather than offering three rows nobody asked for.
      if (rows.length || q.length >= 2) placeSearch(); else setSBox(null);
      /* A DIM OF EVERYTHING IS A CLAIM THAT SOMETHING MATCHED SOMEWHERE.
         timeline.ts drops every mark that is not a hit to 12%, so a query with
         no hits at all dimmed the whole board to make exactly nothing stand
         out — the founder's own board, greyed by the word "graz". The canvas
         reads the same corpus through the same matcher this list does, so no
         content row means no lit mark, and the honest picture is the full one.
         TL.setQuery rather than TL.clearSearch: the reader's words stay in the
         field (clearSearch blanks the input), only the dim goes. This runs
         after timeline.ts's own listener on the same event — it is bound at
         boot, this one on ready — so it has the last word. */
      /* AND A DIM WITH NOTHING LIT IS THE SAME LIE (audit D18): "mozart" with
         his lane hidden dimmed the whole board and lit nothing. Dim only when
         something matched is drawn here; the row says where the rest is. */
      if (recent || !rows.some(r => r.k === 'c' && r.p.need === 'ready')) TL.setQuery('');
      else if (vw && want) TL.setQuery(vw.q);           // dim by the name, not by "flow"
    };
    const onKey = (ev: KeyboardEvent) => {
      const k = ev.key;
      if ((k === 'k' || k === 'K') && (ev.metaKey || ev.ctrlKey)) return;   // ⌘K refocuses
      const rows = sRowsRef.current;
      if (k === 'Escape') {
        // Escape in the field closes the LIST first and gives the field up
        // second — two meanings, in the order a person expects them. The
        // selcard's global handler refuses to act on an input either way, so
        // the selection and the map highlight are never collateral.
        ev.stopPropagation();
        if (rows.length) { ev.preventDefault(); closeSearch(); }
        // Emptying the field has to empty the QUERY as well, or the canvas is
        // left dimmed to 12% by a search whose text is no longer anywhere on
        // screen — a dim with nothing to explain it. Same path as the ✕, which
        // is the whole reason clearField() exists.
        else clearField(false);
        return;
      }
      if (!rows.length) return;
      // ↑ ↓ WALK EVERY ROW, actions included; reaching a subject unfolds it
      if (k === 'ArrowDown') { ev.preventDefault(); walk(1); }
      else if (k === 'ArrowUp') { ev.preventDefault(); walk(-1); }
      else if (k === 'Enter') {
        ev.preventDefault();
        const flat = sFlatRef.current;
        runRow(flat[sSelRef.current] || flat[firstSel(flat)]);
      }
    };
    const onFocus = () => onInput();
    const onBlurOut = (ev: FocusEvent) => {
      // a click on a row is a mousedown that never blurs (the row prevents it),
      // so any real blur means the field has genuinely been left
      const to = ev.relatedTarget as HTMLElement | null;
      if (to && to.closest('.tl-sugg')) return;
      closeSearch();
    };
    box.addEventListener('input', onInput);
    box.addEventListener('keydown', onKey);
    box.addEventListener('focus', onFocus);
    box.addEventListener('blur', onBlurOut);
    return () => {
      box.removeEventListener('input', onInput);
      box.removeEventListener('keydown', onKey);
      box.removeEventListener('focus', onFocus);
      box.removeEventListener('blur', onBlurOut);
    };
  }, [ready, placeSearch, closeSearch, buildRows, clearField, walk, runRow]);

  // The list hangs off a rect, so anything that moves the rect moves it too.
  useEffect(() => {
    if (!sOpen) return;
    const onMove = () => placeSearch();
    addEventListener('resize', onMove);
    return () => removeEventListener('resize', onMove);
  }, [sOpen, placeSearch]);

  /* THE LIST DOES NOT SURVIVE A NAVIGATION. The field is global chrome, but a
     dropdown hanging under it after the view has changed underneath is a list
     of answers to a question the reader has moved on from.

     Closed at the three places a view can change while the list is up, rather
     than in an effect on `view`: takeRow closes it before it navigates, the
     header's switch and seg close it below, and any click outside the list
     blurs the field, which closes it too. (An effect that calls setState
     synchronously on every view change is a cascading render for a state that
     is empty 99% of the time — and React's own lint rule says so.) */
  const leaveSearch = useCallback((v: ViewId) => { closeSearch(); setView(v); }, [closeSearch]);

  /* THE TOP BAR'S FILTERS that belong to no single renderer (regionbar.ts): the
     Timeline's Regions ⌄ and Flow's States · Beliefs · Ideologies ⌄. The Map and Flow
     mount their own Regions (maplayers.ts, flow.ts) into the same #topFilter. */
  const tfRef = useRef<HTMLDivElement | null>(null);
  const viewNow = useRef(view);
  viewNow.current = view;
  const pickView = useRef<(v: ViewId) => void>(() => {});
  pickView.current = (v: ViewId) => { closeMenu(false); if (v !== viewNow.current) leaveSearch(v); };
  const modeDrop = useRef<FilterSet | null>(null);
  useEffect(() => {
    const host = tfRef.current;
    const g = GROUPS.find(x => x.id === UNDER_SEG);
    if (!host || !g) return;
    const time = mountRegionBar(host, {
      views: ['zoom'], regions: ['EU', 'ME', 'AS', 'AM'], label: 'Regions shown on the Timeline',
    });
    const cur = () => (g.members.includes(viewNow.current) ? viewNow.current : g.members[0]);
    const modes = mountFilterSet(host, { views: g.members, order: 2 }, [{
      label: `${g.label} views`, radio: true,
      chips: g.members.map(m => ({
        key: m, label: VIEWS[m].seg, title: VIEWS[m].name, icon: FLOW_SEG_SVG[m],
        pressed: () => viewNow.current === m, toggle: () => pickView.current(m),
      })),
      summary: () => ({ text: VIEWS[cur()].seg, icon: FLOW_SEG_SVG[cur()], aria: `${g.label} view: ${VIEWS[cur()].seg}` }),
    }]);
    modeDrop.current = modes;
    return () => { time.destroy(); modes.destroy(); modeDrop.current = null; };
  }, []);
  useEffect(() => { modeDrop.current?.sync(); }, [view]);

  const railMode = () => VIEWS[viewRef.current].rail;

  const onRailDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const m = railMode();
    if (m === 'off' || m === 'legend') return;          // the cube's rail is a legend
    const y = railYearAt(e.clientX); if (y === null) return;
    e.preventDefault();
    // took hold of the band (span) or within a ring's width of the needle (live)?
    // then the drag carries it from there; anywhere else it jumps to the pointer
    let off = 0;
    const here = railNow();
    if (here) {
      const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left;
      const at = (yy: number) => railPos(yy) / 100 * r.width;
      const span = here.span === null ? null : (() => {
        const s: any = viewRef.current === 'flow' ? Flow : viewRef.current === 'braid' ? Braids.religion
          : viewRef.current === 'ideology' ? Braids.ideology : viewRef.current === 'conn' ? Conn : TL;
        return [at(Number(s.d0)), at(Number(s.d1))];
      })();
      const held = span ? x >= span[0] - 8 && x <= span[1] + 8 : Math.abs(x - at(here.year)) <= (e.pointerType === 'touch' ? 24 : 14);
      if (held) off = tv(here.year) - tv(y);
    }
    railDrag.current = { down: true, moved: false, y, off };
    e.currentTarget.dataset.grabbing = '';
    // capture so the gesture survives the pointer leaving the 64px rail — which
    // it does constantly, because the useful direction is horizontal and the
    // hand drifts. try/catch: a synthetic or already-released pointer id throws
    // InvalidStateError, and losing the capture must not lose the drag.
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* uncaptured, still dragging */ }
    // NOTHING MOVES ON THE PRESS. The eased jump belongs to a CLICK, and a
    // click is not known to be one until the pointer comes up without having
    // travelled — start the tween here and the next 650ms of a drag are spent
    // fighting it. (Measured: a drag that ended at 1500 settled at 1538 as the
    // press's tween finished on top of it.)
  };
  const onRailMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = railDrag.current;
    if (!g.down) return;
    const y = railYearAt(e.clientX); if (y === null) return;
    if (!g.moved && y === g.y) return;                  // jitter inside one year is not a drag
    g.moved = true;
    scrubTo(railGrabbed(y), true);                      // continuous, written straight through
  };
  const onRailUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = railDrag.current;
    if (!g.down) return;
    railDrag.current = { down: false, moved: false, y: 0, off: 0 };
    delete e.currentTarget.dataset.grabbing;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } catch { /* never captured */ }
    if (!g.moved) {
      const y = railYearAt(e.clientX);                  // a click: now it can ease
      // (a click on the needle's own ring stays where it is)
      if (y !== null) scrubTo(g.off && railMode() === 'live' ? ty(tv(y) + g.off) : y, false);
    }
  };

  // The keyboard path. The range inputs keep their arrow keys — they are the
  // only way to operate the rail without a pointer — and land on the same code.
  const onRailRange = (e: React.FormEvent<HTMLInputElement>) => {
    if (railDrag.current.down) return;                  // the pointer owns the gesture
    const y = railYear(+(e.currentTarget.value) / 10);
    scrubTo(y, false);
  };

  const step = (d: number) => {
    const v = viewRef.current;
    if (v === 'map') { WorldMap.stop(); WorldMap.go(WorldMap.ix + d); }
    else if (v === 'pop') {
      const n = Pop.slices().length;
      if (!n) return;
      Pop.stop(); Pop.ix = Math.max(0, Math.min(n - 1, Math.round(Pop.ix) + d)); Pop.render();
      TimeStore.set(Math.round(Pop.year()), 'pop');
    } else if (v === 'horizon') {
      const inp = document.getElementById('hzYear') as HTMLInputElement | null;
      if (inp) { inp.value = String(Horizon.year + d); inp.dispatchEvent(new Event('input', { bubbles: true })); }
    }
  };


  /* THE EXIT, LANDED — TWICE, AND THE SECOND ONE IS NOT BELT AND BRACES.
     data-anim flips to "out" on the same frame the reader closes it, shell.css
     §10 plays the 120ms leave, and something then has to take the element out
     of the layout.

     animationend is the precise answer and it is not a reliable one. A CSS
     animation only runs while the page is being RENDERED: in a background tab,
     an occluded window or a throttled one it never starts, so its end event
     never arrives — the same class of failure frameSettled() exists to survive,
     and it was reproduced here in a browser pane that had been hidden. The
     popover then sits at opacity 0 with fill-mode `both`, invisible and still
     mounted, holding pointer events over the top-right corner of the stage —
     which is where Controls now lives. An animation that did not run must not
     be able to eat the instrument.

     So a timer is the authority and animationend is the early-out. Timers are
     clamped in a background tab but they do run, which is exactly the property
     that is wanted. 240ms is the 120ms leave with room to spare; landing late
     costs nothing, because the thing is already invisible by then.
     (shell.css also takes the pointer events away for the same duration, so
     even a stuck exit cannot block a click.) */
  const onNotesAnimEnd = useCallback(() => { setNotesVis(o => (notesOpen ? o : false)); }, [notesOpen]);
  useEffect(() => {
    if (notesOpen || !notesVis) return;
    const t = setTimeout(() => setNotesVis(false), 240);
    return () => clearTimeout(t);
  }, [notesOpen, notesVis]);

  // ── theme: read for the wordmark menu's row (setTheme/cycleTheme are module-level)
  const theme = useSyncExternalStore(subTheme, readTheme, () => 'system' as Theme);

  /* THE PLACEHOLDER IS SHORTER ON A FINGER, because the type is bigger there.
     iOS zooms the whole page in when a sub-16px field takes focus, so app.css
     §1 forces 16px on coarse pointers — and 16px "Search anything…" measures
     130px inside an 89px input at an iPad's portrait width, which renders as
     "Search anytl" and reads as a broken layout rather than as a hint. The
     field itself cannot simply grow: .tl-app's one grid column is max-content
     and a rigid field pushes the right-hand end of the rail off the clip (see
     the note beside the markup). So the WORDS step down instead of the box.

     Set from an effect rather than in the JSX: matchMedia does not exist during
     the server render, and a placeholder that differs between the two passes is
     a hydration mismatch. */
  useEffect(() => {
    const box = document.getElementById('cmdk') as HTMLInputElement | null;
    if (!box) return;
    // …AND ON ANY NARROW WINDOW, not only a coarse one. Below 760px the field is
    // 124px wide whatever is pointing at it, and "Search anything…" renders as
    // "Search anytl" — which reads as a broken layout rather than as a hint.
    // Re-read on resize, because the field crosses that width by being dragged
    // as often as by being loaded.
    const set = () => {
      box.placeholder = matchMedia('(pointer: coarse), (max-width: 759px)').matches
        ? 'Search…' : 'Search anything…';
    };
    set();
    addEventListener('resize', set);
    return () => removeEventListener('resize', set);
  }, []);

  // ── ⌘K ────────────────────────────────────────────────────────────────────
  // It used to open a modal palette. There is no modal any more — the shortcut
  // puts the cursor in the one field, selecting whatever is already there so a
  // second query replaces the first without a trip to the delete key.
  const focusSearch = () => {
    const box = document.getElementById('cmdk') as HTMLInputElement | null;
    if (!box) return;
    box.focus(); box.select();
    // UNCONDITIONALLY, so what is on screen is always the answer to what is in
    // the field: the guard that used to sit here (only re-run for two
    // characters or more) is how ⌘K could put a stale list under an empty box.
    box.dispatchEvent(new Event('input', { bubbles: true }));
  };

  /* ONE RESET, THREE DOORS (round 3, Dec 2026): the range readout, the app
     menu and R. Each view's own reset button stays in the DOM, with its id and
     its renderer's binding, so all three doors press that one button. False
     when this view has no framing to put back (Habitation, Horizon…). */
  const resetView = (): boolean => {
    const b = document.querySelector<HTMLButtonElement>('.tl-railctl:not([hidden]) button[aria-label="Reset view"], .tl-panel[data-panel="views"]:not([hidden]) button[aria-label="Reset view"], .tl-view[data-active="true"] .tl-mapnav button[aria-label="Reset view"]');
    if (!b) return false;
    b.click();
    return true;
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) { e.preventDefault(); focusSearch(); return; }
      /* ONE ESCAPE OWNER IN THIS FILE, NOT TWO. The card takes Escape in the
         capture phase and stands down while a modal is open (selcard.ts
         modalOpen, which now names the mark menu as well as the field notes),
         so this branch is the whole of "close the thing that is open" — and it
         closes the SMALLEST thing first. The menu is a popover over the notes,
         never under them, so a reader with both open means the menu. Focus goes
         back to whatever was pressed to open it, in both cases. */
      if (e.key === 'Escape') {
        if (menu) closeMenu(true);
        else if (notesOpen) { setNotesOpen(false); document.getElementById('appMenuBtn')?.focus(); }
        return;
      }
      if (typing) return;
      if (e.key === '?') { e.preventDefault(); openNotes(true); return; }
      // "⌘K and / open it at every width" — / is the bare-key door to search
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); focusSearch(); return; }
      // R puts the framing back — the readout and the app menu say so
      if ((e.key === 'r' || e.key === 'R') && !e.metaKey && !e.ctrlKey && !e.altKey) { if (resetView()) e.preventDefault(); return; }
      // T cycles the theme — the keyboard half of taking its button off the rail.
      // Bare key only: ⌘T / Ctrl+T are the browser's and must stay the browser's.
      if ((e.key === 't' || e.key === 'T') && !e.metaKey && !e.ctrlKey && !e.altKey) { cycleTheme(); return; }
      /* 1 · 2 · 3 SWITCH THE VIEW — Timeline, Map, Flow, the tabs' own order
         (owner, 11. 12. 2026: "hotkeys to swap between timeline map and flow?
         shift+1/2/3?"). Read off e.code, not e.key, so ⇧ is optional: on a
         Czech keyboard the digits ARE ⇧+the top row, on a US one ⇧1 is "!".
         It presses the tab itself, so it is the click's path, nothing new. */
      const dig = /^Digit([1-3])$/.exec(e.code);
      if (dig && !e.metaKey && !e.ctrlKey && !e.altKey && !menu && !(t && t.isContentEditable)) {
        const g = GROUPS[Number(dig[1]) - 1];
        const b = g && document.getElementById(`tab-btn-${g.id}`);
        if (b) { e.preventDefault(); b.click(); }
        return;
      }
      /* ← → STEP TIME, ⇧ ten steps — the keyboard half of ‹ ›, on every view
         with a time rail, by the same step a tap moves (ctlStep), with the same
         label. Never in a field (typing returned above; contenteditable too),
         and never while the search list or a menu is open — the list walks its
         rows on the arrows. On the Map ⇧+arrows stay the map's pan: mapnav.ts
         takes them in the capture phase and stops them before they get here. */
      const m = VIEWS[viewRef.current].rail;
      if (m !== 'live' && m !== 'span') return;
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        && !e.metaKey && !e.ctrlKey && !e.altKey && !sOpen && !menu && !(t && t.isContentEditable)) {
        e.preventDefault();
        keyStep(e.key === 'ArrowLeft' ? -1 : 1, e.shiftKey ? 10 : 1);
        return;
      }
      if (e.key === ' ' && !e.metaKey && !e.ctrlKey && !e.altKey && !menu && !(t && t.isContentEditable)) {
        // a focused button takes its own Space (it clicks); the page's Space plays
        if (t && t.tagName === 'BUTTON' && t.id !== 'btnPlay' && t.id !== 'popPlay' && t.id !== 'spanPlay') return;
        e.preventDefault();
        const v = viewRef.current;
        if (v === 'map') { if (WorldMap.playing) WorldMap.stop(); else WorldMap.play(); }
        else if (v === 'pop') { if (Pop.playing) Pop.stop(); else Pop.play(); }
        else if (m === 'span') toggleSpanPlay();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  /* A PRESS HIDES THE CANVAS TOOLTIP (audit D3): after a click on the map,
     "Hausa States · click to select" stayed over the card it had opened. */
  useEffect(() => {
    const h = () => hideTip();
    addEventListener('pointerdown', h, true);
    return () => removeEventListener('pointerdown', h, true);
  }, []);

  // ── derived flags ─────────────────────────────────────────────────────────
  const railOn = meta.rail !== 'off';
  const scaleCell = meta.rail === 'live'
    ? (view === 'map' ? 'yearSlider' : view === 'pop' ? 'popSlider' : 'railRange')
    : meta.rail === 'span' ? 'railRange' : 'none';
  const yearCell = view === 'map' ? 'map' : view === 'pop' ? 'pop' : 'rail';

  /* ═══ THE SECOND LEVEL OF THE SWITCH — A DISCLOSURE ON ITS OWN TAB ═══════
   *
   * "Put the main controls: Map / Borders / Habitation / Horizon and Timeline /
   * Vertical / Horizontal to somewhere else. either a dropdown right where the
   * tab is. or like in figma to center top on the screen right under header"
   *
   * This control has now moved three times, so the reasoning is written down
   * rather than re-derived. It began in the TOP RAIL beside the group tabs
   * ("Flow still has the ugly Empires - Beliefs"), went into Controls, then
   * became the Controls MASTHEAD — and the third position is where the mistake
   * became legible. Borders → Habitation is not a setting. It does not adjust
   * the picture you are looking at; it replaces it. Filed with scale modes and
   * region filters, at the top of a collapsible panel pinned bottom-right, the
   * app's second most important navigation move was the one thing on screen you
   * had to open a drawer to reach.
   *
   * THE FIGMA-STYLE FLOATING BAR WAS BUILT FIRST, AND MEASURED, AND FAILED.
   * Top centre of the stage is free of every PANEL — the card parks top-right,
   * Controls bottom-right, Reading bottom-left, the notice runs the bottom
   * strip — which is what made it look like free ground. It is not free of the
   * CANVAS. Every view here draws from its top edge down, and the top edge is
   * the first thing a reader looks at: at 1440 the bar sat across the Deep time
   * lane, over the Bronze/Iron Age boundary, on the default board. Reserving a
   * band under the header instead would cost 40-64px of stage — and a band that
   * exists on Map, Timeline and Flow but not on Cube, Connections and Concepts
   * re-fits every canvas in the app each time the reader crosses between them,
   * which is exactly the "chrome moves when you navigate" the rail was cleaned
   * up to stop. So: the founder's other shape.
   *
   * THE TAB IS TWO CONTROLS IN ONE SILHOUETTE, and the rule is one sentence.
   * The word takes you to the group, as it always has. The chevron opens the
   * group's members. And once you ARE in the group the word opens them too,
   * because going to the view you are already on is a no-op and the whole tab is
   * a better target than 9px of glyph — which is what makes this reachable with
   * a thumb without inventing a long-press nobody would find. The chevron turns
   * over while the list is up, so the tab says which of its two jobs it is
   * currently offering.
   *
   * ONE MENU SYSTEM, TWO TRIGGERS. This is the wordmark's popover (commit
   * 177bc6e, Concepts under the mark), renamed .tl-menu and shared rather than
   * copied: same plate, same radius, same tap floor, same dismissal rules. The
   * member you are on is marked with the SWITCHER'S active idiom rather than a
   * fourth one — the --tl-surface-3 ground and the same 2px ink rule, turned a
   * quarter turn onto the leading edge because a rule under a row of a vertical
   * list is a separator and reads as one. No accent: minium is where you are in
   * TIME.
   *
   * NOT THE TOP OF THE LAYER PANEL, the candidate rejected last round and still
   * rejected: every row in that panel is positioned from the canvas's own lane
   * geometry, every frame, and a control row would be the one element in it with
   * a height of its own — against the 0.000px lock the panel is built on. It is
   * also absent in the vertical projection, which would make the switch a
   * one-way door.
   *
   * ABSENT IS A SHAPE TOO. Cube, Connections and Concepts have no members, so
   * their tabs render no chevron and no menu and are byte-for-byte the tabs they
   * were. An empty group never shows an empty affordance.
   */
  const memberList = (): React.ReactNode => {
    const g = GROUPS.find(x => x.id === group);
    const modes = g?.members;
    // Flow's members are a dropdown in #topFilter now, not the modes menu
    if (!g || !modes || modes.length < 2 || g.id === UNDER_SEG) return null;
    const timeline = g.id === 'g-time';
    return (
      <AnchoredMenu open={menu === 'modes'} anchorId="subBtn" align="start" width={200}
        id="modesMenu" label={`${g.label} views`} onClose={closeMenu}>
        {modes.map(m => (
          <button key={m} type="button" role="menuitemradio" className="tl-menu__item"
            aria-checked={m === view}
            title={timeline
              ? `Draw the same timeline ${m === 'vertical' ? 'down the page' : 'across the page'}`
              : VIEWS[m].gist}
            onClick={() => { closeMenu(true); if (m !== view) leaveSearch(m); }}>
            <span className="tl-menu__icon" aria-hidden="true">{MODE_ICON[m]}</span>
            <span className="tl-menu__text">{VIEWS[m].seg}</span>
            {m === view && <span className="tl-menu__tick" aria-hidden="true">{I.check}</span>}
          </button>
        ))}
      </AnchoredMenu>
    );
  };
  /* THE APP MENU. Everything that is about the app rather than the picture:
     appearance, this view's notes, where the data comes from, reset, and the
     keys. Two sub-pages (sources, shortcuts) open in place with a way back, so
     the menu never grows a second popover. */
  // every Map mode zooms now, so every one has a framing to put back (render/mapnav.ts)
  const canReset = view !== 'concepts';
  const appMenu = (): React.ReactNode => {
    const row = (icon: React.ReactNode, text: string, act: () => void, extra?: React.ReactNode, dis?: boolean) => (
      <button type="button" role="menuitem" className="tl-menu__item" disabled={dis} onClick={act}>
        <span className="tl-menu__icon" aria-hidden="true">{icon}</span>
        <span className="tl-menu__text">{text}</span>
        {extra}
      </button>
    );
    const back = (title: string) => (
      <button type="button" role="menuitem" className="tl-menu__item tl-menu__back" onClick={() => setMenuPage('main')}>
        <span className="tl-menu__icon" aria-hidden="true">{I.back}</span>
        <span className="tl-menu__text">{title}</span>
      </button>
    );
    const kbd = (k: string) => <kbd className="tl-kbd tl-menu__kbd">{k}</kbd>;
    const sources = [...new Set(Object.values(VIEW_NOTES).map(n => n.src).filter(Boolean))];
    return (
      <AnchoredMenu key={menuPage} open={menu === 'app'} anchorId="appMenuBtn" align="start" width={248}
        id="appMenu" label="Menu" onClose={closeMenu}>
        {menuPage === 'main' && (
          <>
            <div className="tl-menu__appearance" role="group" aria-label="Appearance">
              <span className="tl-menu__label">Appearance</span>
              <span className="tl-iseg">
                {(['system', 'light', 'dark'] as Theme[]).map(t => {
                  const name = t === 'system' ? 'Auto' : t === 'dark' ? 'Dark' : 'Light';
                  return (
                    <button key={t} type="button" role="menuitemradio" className="tl-iseg__item"
                      aria-checked={theme === t} aria-label={name}
                      title={`${name}${t === 'system' ? ' — follow the system' : ''} · T cycles`}
                      onClick={() => setTheme(t)}>
                      {t === 'system' ? I.auto : t === 'dark' ? I.moon : I.sun}
                    </button>
                  );
                })}
              </span>
            </div>
            <div className="tl-menu__sep" role="separator" />
            {row(I.help, 'Help for this view', () => { closeMenu(false); openNotes(true); }, kbd('?'))}
            {row(I.book, 'Sources & credits', () => setMenuPage('sources'),
              <span className="tl-menu__go" aria-hidden="true">{I.next}</span>)}
            <div className="tl-menu__sep" role="separator" />
            {row(I.reset, 'Reset view', () => { closeMenu(true); resetView(); }, kbd('R'), !canReset)}
            {/* the whole app back to a first visit's: default lanes, every region,
                default map layers, the Timeline at its home framing. Appearance,
                tips and recent searches stay (layerpanel.ts resetEverything). */}
            {row(I.reset, 'Reset to default', () => { closeMenu(false); resetEverything(); })}
            {row(I.keys, 'Keyboard shortcuts', () => setMenuPage('keys'),
              <span className="tl-menu__go" aria-hidden="true">{I.next}</span>)}
            {debug && (
              <>
                <div className="tl-menu__sep" role="separator" />
                <button type="button" role="menuitem" className="tl-menu__item"
                  aria-current={view === 'concepts' || undefined}
                  onClick={() => { closeMenu(false); leaveSearch('concepts'); }}>
                  <span className="tl-menu__icon" aria-hidden="true" />
                  <span className="tl-menu__text">Concepts, rated</span>
                </button>
              </>
            )}
          </>
        )}
        {menuPage === 'sources' && (
          <>
            {back('Sources & credits')}
            <div className="tl-menu__prose">
              {sources.map((src, i) => <p key={i}>{src}</p>)}
            </div>
          </>
        )}
        {menuPage === 'keys' && (
          <>
            {back('Keyboard shortcuts')}
            <dl className="tl-menu__keys">
              {([['⌘K', 'Search'], ['/', 'Search'], ['?', 'Notes for this view'], ['R', 'Reset view'],
                ['T', 'Cycle appearance'], ['← →', 'Step through time (Map)'], ['Space', 'Play (Map)'],
                ['Esc', 'Close']] as [string, string][]).map(([k, t]) => (
                <div key={k} className="tl-menu__keyrow"><dt>{t}</dt><dd>{kbd(k)}</dd></div>
              ))}
            </dl>
          </>
        )}
      </AnchoredMenu>
    );
  };
  const sect = (id: ViewId) => ({
    className: 'tl-view', id: `tab-${id}`, 'data-view': id,
    'data-active': String(view === id), role: 'tabpanel' as const,
  });
  const panel = (corner: string, forViews: ViewId[], title: string, extra?: string) => ({
    className: `tl-panel tl-panel--${corner}${extra ? ' ' + extra : ''}`,
    'data-panelfor': forViews.join(' '),
    // WHICH PANEL THIS CHEVRON OWNS — read off the TITLE, not off the corner.
    // Controls and Reading are the only two collapsible objects in the app and
    // each answers to its own switch; every other panel in either column
    // ("Related", "In transit") is furniture that opens and closes by its own
    // rules. Keying on the corner was only ever a proxy for "is this Controls",
    // and it stopped being true the moment Controls moved to the right column
    // and started sharing it with "Related".
    'data-collapsed': (title === 'Reading' ? readCollapsed
      : title === 'View options' && collapsed) ? 'true' : undefined,
    // a stable hook for code that finds a panel: the title is copy, not an API
    'data-panel': title === 'View options' ? 'views' : title === 'Reading' ? 'reading' : undefined,
    hidden: !forViews.includes(view),
    'aria-label': title,
    onClick: title === 'Reading' && readCollapsed ? () => setReadCollapsedBy(false) : undefined,
  });

  /* ONE HEADER, ONE AFFORDANCE, BOTH PANELS.
     Controls and Reading are the same object in two roles, so they wear the
     same 30px header, the same caps title and the same chevron in the same
     corner — the reader learns the gesture once and it works on every panel of
     every view. Collapsed, .tl-panel keeps its glass, its rule and its shadow
     and shrinks to that header, which is the same "the thing is here, folded
     into a chip" shape the layers switch takes when its column is away. */
  const hd = (title: string, extra?: React.ReactNode, help?: string) => {
    const reading = title === 'Reading';
    const off = reading ? readCollapsed : collapsed;
    const set = reading ? setReadCollapsedBy : setCollapsedBy;
    return (
      <div className="tl-panel__hd">
        <span className="tl-panel__title">{title}</span>
        {extra}
        {/* The help sentence that used to sit under the controls, repeating
            them, is a "?" with a tooltip now (round 2). */}
        {help && (
          <span className="tl-iconbtn tl-panel__help" role="img" tabIndex={0}
            aria-label={help} title={help}>{I.help}</span>
        )}
        <button className="tl-iconbtn"
          aria-label={`${off ? 'Show' : 'Hide'} ${title.toLowerCase()}`} aria-expanded={!off}
          onClick={() => set(!off)}>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"
            style={off ? { transform: 'rotate(180deg)' } : undefined}><path d="M4 6.5L8 10.5L12 6.5" /></svg>
        </button>
      </div>
    );
  };

  /* ══ ONE CONTROL SYSTEM ═══════════════════════════════════════════════════
     "There should be one agent unifying the system of all controls of all
     views, they're a bit fragmented now."

     They were fragmented in two ways at once, and only one of them was visible.

     THE VISIBLE ONE: within a single panel, unrelated ideas sat as peers. Flow's
     first row read [Reset view] [Absolute scale] [Follow Rome] [The great split]
     — a navigation verb, a statement about what the DATA MEANS, and two saved
     camera positions, in one undifferentiated cluster. A reader could not learn
     the row, because the row was not about anything.

     THE INVISIBLE ONE: there was no single place that knew what controls a view
     has. Sixty-six of them stood in this file's markup and four renderers
     appended more of their own at runtime, so "what is on the Habitation panel"
     was a question you answered by reading two files and guessing the order they
     ran in.

     THE SPINE. Every Controls panel now answers three questions, always in this
     order, and a view that has no answer to one of them OMITS the row rather
     than reshuffling the rest:

       1. WHERE YOU ARE   — reset, play/step, framing. Navigation.
       2. HOW IT IS DRAWN — projection, scale mode, detail. The picture.
       3. WHAT IS IN IT   — regions, systems, filters. The contents.

     Omitting rather than reshuffling is the whole property: the reader who
     crosses from Borders to Empires to Cube finds Reset view in the same place
     on all three, because nothing above it ever changes and nothing below it can
     push it down. `ctrlPanel` is the only way a Controls panel is built in this
     file, so that order is a fact about the code and not a habit.

     AND THE MASTHEAD IS GONE, which is the spine's own argument finally applied
     to the one row that was exempt from it. The group's view switch used to
     stand above all three, on the far side of a rule, marked "not a control of
     this view — it chooses WHICH VIEW". That was the correct reading of what it
     is and the wrong conclusion about where it goes: a thing that is not a
     control of this view does not belong in this view's control panel at all.
     It hangs off its own group tab now (memberList above), so every Controls
     panel in the app opens on WHERE YOU ARE — the same first row on all ten
     views, with nothing above it that some views have and others do not. */
  /* ROUND 3 · G — WHERE YOU ARE MOVES INTO THE YEAR RAIL. "Only the card may
     float over the plot." Each ctrlPanel call hands its first row (reset,
     ‹ ▶ ›, the map's − +) to the rail's left cluster below; the elements keep
     their ids and handlers, they are only drawn somewhere else. What is left
     (HOW IT IS DRAWN, WHAT IS IN IT) stays a panel, opened from View options.
     Filled during this render, read by the footer further down the same tree. */
  const railTools: { views: ViewId[]; where?: React.ReactNode; help?: string; opts: boolean }[] = [];
  const ctrlPanel = (views: ViewId[], g: {
    where?: React.ReactNode;
    how?: React.ReactNode;
    what?: React.ReactNode;
    /** the one-line "scroll to zoom" register, always last */
    note?: React.ReactNode;
    /** how to drive the view — a "?" tooltip in the header, not a sentence */
    help?: string;
  }) => {
    const opts = !!(g.how || g.what || g.note);
    railTools.push({ views, where: g.where, help: g.help, opts });
    if (!opts) return null;
    return (
      <aside {...panel('br', views, 'View options')}>
        <div className="tl-panel__grip" aria-hidden="true" />
        {hd('View options')}
        <div className="tl-panel__bd">
          {g.how && <div className="tl-group" data-g="how">{g.how}</div>}
          {g.what && <div className="tl-group" data-g="what">{g.what}</div>}
          {g.note}
        </div>
      </aside>
    );
  };

  /* A LABELLED ROW. Every "here is a name, here is the switch under it" in the
     app was hand-rolled; three of them were hand-rolled at RUNTIME with inline
     flexbox instead of .tl-field-group, which is why Habitation's rows sat 6px
     out of step with everything above them. */
  const field = (label: string, body: React.ReactNode, extra?: React.ReactNode) => (
    <div className="tl-field-group">
      <span className="tl-label">{label}{extra}</span>
      {body}
    </div>
  );

  return (
    <>
      <div className="tl-app" id="app" data-rail={railOn ? 'on' : 'off'}>

        {/* ══ TOP RAIL ═════════════════════════════════════════════════════ */}
        <header className="tl-rail" ref={railRef}>
          {/* The globe opens the app menu: help, appearance, sources, reset, keys.
              The chevron says it is a menu, the same mark as the view picker. */}
          <button type="button" className="tl-mark tl-iconbtn" id="appMenuBtn"
            aria-haspopup="menu" aria-expanded={menu === 'app'} aria-controls="appMenu"
            aria-label="Menu: help, appearance, sources" title="Help & menu"
            onClick={() => { setMenuPage('main'); setMenu(m => m === 'app' ? null : 'app'); }}>
            {I.mark}
            <span className="tl-subview__chev" aria-hidden="true">{I.chev}</span>
          </button>

          <div className="tl-rail__mid" ref={midRef} data-ovf={ovf || undefined}>
            {/* THE SWITCHER: three tabs, icon + label, one thumb that slides
                under the active one. The modes after it speak the same language a
                step quieter: text tabs on a softer thumb. When the bar runs out of
                room, fitRail() drops the tab icons, then shrinks search, then folds
                the modes into one menu button (the same AnchoredMenu as the app
                menu) — measured, not guessed by breakpoint. */}
            <nav className="tl-switch tl-tabs" role="tablist" aria-label="View" ref={switchRef}>
              <span className="tl-tabs__thumb" aria-hidden="true" />
              {GROUPS.map(g => {
                const here = g.id === group;
                return (
                  <button key={g.id} id={`tab-btn-${g.id}`} className="tl-switch__item tl-tabs__item" role="tab"
                    title={`${g.label} · ${GROUPS.indexOf(g) + 1}`} aria-keyshortcuts={String(GROUPS.indexOf(g) + 1)}
                    aria-selected={here} aria-controls={`tab-${here ? view : GROUP_DEFAULT[g.id]}`}
                    onClick={() => {
                      closeMenu(false);
                      leaveSearch(g.members.includes(view) ? view : lastMember.current[g.id]);
                    }}>
                    <span className="tl-tabs__icon" aria-hidden="true">{GROUP_ICON[g.id]}</span>
                    <span className="tl-tabs__label">{g.label}</span>
                  </button>
                );
              })}
            </nav>
            {(() => {
              const g = GROUPS.find(x => x.id === group);
              const modes = g?.members;
              // Flow's States · Beliefs · Ideologies are a dropdown in #topFilter below
              if (!g || !modes || modes.length < 2 || g.id === UNDER_SEG) return null;
              return (
                <>
                  <div className="tl-modes tl-tabs tl-tabs--quiet" role="radiogroup" aria-label={`${g.label} views`}>
                    <span className="tl-tabs__thumb" aria-hidden="true" />
                    {modes.map(m => (
                      <button key={m} type="button" role="radio" className="tl-modes__item tl-tabs__item"
                        aria-checked={m === view} title={VIEWS[m].name}
                        onClick={() => { closeMenu(false); if (m !== view) leaveSearch(m); }}>
                        {VIEWS[m].seg}
                      </button>
                    ))}
                  </div>
                  <button type="button" id="subBtn" className="tl-subview"
                    aria-haspopup="menu" aria-expanded={menu === 'modes'} aria-controls="modesMenu"
                    aria-label={`${g.label} view: ${VIEWS[view].seg}`} title={`${g.label}: choose a view`}
                    onClick={() => { setMenuPage('main'); setMenu(m => m === 'modes' ? null : 'modes'); }}>
                    <span className="tl-subview__label">{VIEWS[view].seg}</span>
                    <span className="tl-subview__chev" aria-hidden="true">{I.chev}</span>
                  </button>
                </>
              );
            })()}
            {/* THE FILTERS, IN THE BAR (Dec 2026): "lets put all regions to the right of
                menu - now its pushing away the timeline". Regions ⌄ on Timeline, Map and
                Flow; Layers ⌄ on the Map; States ⌄ on Flow. Each view mounts its set
                (regionbar.ts); data-view says which one is on screen. Ships EMPTY. */}
            <div className="tl-tf" id="topFilter" ref={tfRef} data-view={view} />
          </div>

          {/* THE SCROLL AFFORDANCE — the second half of the data-ovf work above.
              Absolutely positioned against the rail rather than placed in its
              grid, so adding them cannot invent a track of their own; app.css shows
              each one only while the row is actually scrolled away from that
              edge, and only on the widths where the row is a scroller at all.

              OUT OF THE TAB ORDER ON PURPOSE. They do nothing a keyboard reader
              needs — tabbing into the switcher scrolls each item into view by
              itself — so a focus stop here would be two extra stops that only
              move pixels. They are a pointer affordance, and a pointer is the
              only thing that cannot already reach past the edge. */}
          <button type="button" className="tl-rail__more tl-rail__more--l"
            tabIndex={-1} aria-hidden="true" onClick={() => nudgeRow(-1)}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M10 3.5L5.5 8L10 12.5" /></svg>
          </button>
          <button type="button" className="tl-rail__more tl-rail__more--r"
            tabIndex={-1} aria-hidden="true" onClick={() => nudgeRow(1)}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M6 3.5L10.5 8L6 12.5" /></svg>
          </button>

          {/* THE SELECTION CHIP IS GONE. "There should be no 'Currently
              selected' pill on top. This should be only in the form of the
              Selected Card."

              It was built to answer "we should clearly see I'm in Roman Empire"
              with something that outlives a dismissed card — and it answered it
              twice. Two objects naming one selection is two things to read, two
              ✕ buttons that mean the same act, and a rail that changes shape the
              moment you click a ribbon. The card is the answer; it carries the
              name, the span, the note, the destinations and its own way out.
              What the chip owned and did not hand back: a fourth grid track in
              the rail (shell.css §02b), a third rail row below 760px, and the
              stage re-fit that row's arrival forced. All three are gone with it,
              so a selection no longer moves one pixel of chrome. */}

          <div className="tl-rail__end">
            {/* THE ONE SEARCH. A real input, not a button that opens a modal:
                the founder asked for one search at the top, and a field you can
                type into on sight is the whole point of putting it there.
                .tl-field already styles an input, an icon and a kbd hint as one
                control (shell.css §Field), so this is the design system's own
                shape rather than a new one.

                ITS WIDTH IS IN app.css NOW, not an inline 232px, because it has
                to be able to shrink: .tl-app's one grid column is max-content,
                so a rigid field made the whole shell 428px wide inside a 390px
                phone — and .tl-app clips. Everything at the right-hand end of
                the time rail lived in that clipped 38px. */}
            {/* THE SLOT keeps the field's place in the bar when, with no room,
                the field opens as the centred ⌘K palette (fixed, so it leaves
                the row): nothing beside it moves. Same #cmdk, same logic. */}
            <div className="tl-search">
            <div className="tl-field tl-field--cmdk" title="Search  ⌘K or /">
              {I.search}
              <input id="cmdk" type="text" autoComplete="off" spellCheck={false}
                aria-label="Search history and views" aria-autocomplete="list"
                aria-expanded={sOpen} aria-controls="searchSugg" role="combobox"
                placeholder="Search anything…" />
              {/* THE WAY OUT OF A SEARCH, and it appears only when there is one
                  to leave. "Search bar is missing X to remove contents of
                  search." It trades places with the ⌘K hint rather than sitting
                  beside it: the hint answers "how do I get into this field",
                  which is a question nobody typing has, and two glyphs at one
                  end of a 232px field is a crowd. A real <button> after the
                  input, so Tab reaches it from the caret with no tabIndex of
                  its own; its title carries Esc, which is the same act. */}
              {hasQ
                ? (
                  <button type="button" className="tl-field__x"
                    aria-label="Clear search" title="Clear search  Esc"
                    onClick={() => clearField(true)}>
                    {I.close}
                  </button>
                )
                : <kbd className="tl-kbd">⌘K</kbd>}
            </div>
            </div>
          </div>
        </header>

        {/* ══ STAGE ════════════════════════════════════════════════════════ */}
        <main className="tl-stage" id="stage">
          <div className="tl-graticule" aria-hidden="true" />

          {/* ── Map · Borders ─────────────────────────────────────────────── */}
          <section {...sect('map')}>
            <div className="tl-canvasbox"><canvas id="mapCanvas" height={520} /></div>
          </section>

          {/* ── Map · Habitation ──────────────────────────────────────────────── */}
          <section {...sect('pop')}>
            <div className="tl-canvasbox"><canvas id="popCanvas" height={440} /></div>
          </section>

          {/* ── Map · Horizon ─────────────────────────────────────────────── */}
          <section {...sect('horizon')}>
            <div className="tl-canvasbox"><canvas id="hzCanvas" height={420} /></div>
          </section>

          {/* ── Timeline · Vertical — THE PRIMARY TIMELINE ────────────────────
              Viewport-driven: sizeRenderers() writes VT.H from the stage, and
              vertical.ts's fitCanvas() writes the real style.height on the
              first paint. The width/height attributes only set the intrinsic
              ratio for the single frame before that — without them a
              width:100% canvas keeps the default 300×150 aspect. */}
          <section {...sect('vertical')}>
            <div className="tl-canvasbox"><canvas id="vertCanvas" width={1200} height={760} /></div>
          </section>

          {/* ── Timeline · Horizontal ───────────────────────────────────────
              THE LAYER PANEL IS INSIDE THE VIEW, not floating over the stage and
              not in the dock. Two things follow from that and both are the point:
              it shares .tl-view's scroller with the canvas, so the two can only
              ever move together; and it sits in normal flow beside the canvas,
              so there is no gutter, no hairline and no glass between them.
              layerpanel.ts fills #layerPanel — it MUST ship EMPTY, like #catRow
              did before it. #layerBar is stage-level below, because "+ Add layer"
              must stay reachable when the surface is taller than the window. */}
          <section {...sect('zoom')}>
            <div className="tl-layers" id="layerPanel" />
            <div className="tl-canvasbox"><canvas id="zoomCanvas" height={560} /></div>
          </section>

          {/* ── Flow · Empires ────────────────────────────────────────────── */}
          <section {...sect('flow')}>
            <div className="tl-canvasbox"><canvas id="flowCanvas" height={600} /></div>
          </section>

          {/* ── Flow · Beliefs ────────────────────────────────────────────── */}
          <section {...sect('braid')}>
            <div className="tl-canvasbox"><canvas id="braidCanvas" height={440} /></div>
          </section>

          {/* ── Flow · Ideologies ─────────────────────────────────────────
              ITS OWN CANVAS, WHICH IS THE WHOLE SPLIT. The two belief corpora
              shared #braidCanvas and took turns on it, so they also shared one
              window, one hover, one selection and one pan: panning the isms
              moved the religions. Two elements, two Ribbons instances, and
              neither view can move the other. */}
          <section {...sect('ideology')}>
            <div className="tl-canvasbox"><canvas id="ideologyCanvas" height={440} /></div>
          </section>

          {/* ── Connections ───────────────────────────────────────────────── */}
          <section {...sect('conn')}>
            <div className="tl-canvasbox"><canvas id="connCanvas" height={826} /></div>
          </section>

          {/* ── Cube — the one WebGL view ──────────────────────────────────
              three.js owns this canvas: cube.ts writes style.height from the
              stage and hands the element to a WebGLRenderer, so there is no
              fitCanvas() here and the width/height attributes only set the
              intrinsic ratio for the single frame before the chunk lands.
              The two overlays are readouts, never controls — pointer-events
              are off so the whole box stays draggable. */}
          <section {...sect('cube')}>
            <div className="tl-canvasbox tl-canvasbox--gl">
              <canvas id="cubeCanvas" width={1200} height={760} />
              <div className="tl-cube-readout" id="cubeYear" hidden>
                <span className="tl-cube-readout__y" id="cubeYearBig" />
                <span className="tl-cube-readout__s" id="cubeYearSub" />
              </div>
              <div className="tl-cube-busy" id="cubeBusy" role="status" hidden />
            </div>
          </section>

          {/* ── Map · Deep time — render/globe.ts builds everything inside ──── */}
          <section {...sect('globe')}>
            <div className="tl-canvasbox tl-canvasbox--gl" id="globeBox" />
          </section>

          {/* ── Concepts — documentation about the tool ───────────────────── */}
          <section {...sect('concepts')}>
            <div className="tl-doc">
              <div className="gallery" id="gallery" />
            </div>
          </section>

          {/* ══ FLOATING PANELS ═══════════════════════════════════════════════
              Stage-level, not inside the sections: Connections is 826px tall so
              its section scrolls, and an abspos child of a scroll container
              scrolls away with the content. Stage level also lets the Timeline
              group share ONE control panel across both projections. */}

          {/* Two columns, not four free-floating corners. Corner-anchored
              panels cannot see each other, so on a short viewport the tall
              bottom-left "Reading" grew up under "Controls" and ate its last
              row: at 900x700 the Habitation view's Names toggle was covered, not
              merely ugly. One flex column per side gives the pair a shared
              height budget they cannot exceed. Corner classes stay — they are
              what the column reads to decide which panel hugs the bottom.

              THE LEFT COLUMN IS READING'S, AND ONLY READING'S. "Put the
              controls to top right … to be in same position as other tabs."
              Controls used to head this column, and on the flagship view that
              put it exactly where the LAYER PANEL is — the one instrument the
              whole board is steered with. The reader had to fold the controls
              away to steer, or steer around the controls. So Controls left,
              and what stays here is the prose: bottom-left on every view, the
              corner a reading has always had. */}
          {/* ROUND 3 · G — THE LEFT COLUMN IS EMPTY NOW: Reading moved into the
              year rail (see .tl-timerail__read in the footer). */}

          {/* ══ THE RIGHT COLUMN IS CONTROLS' COLUMN, ON ALL TEN VIEWS ═══════
              "Put the controls to top right to where layers are — to be in same
              position as other tabs."

              ONE CORNER, EVERY VIEW. Controls is the first child here and it is
              the first child for map, people, horizon, both timeline
              projections, flow, beliefs, connections and the cube alike. A
              reader who learns where the instrument is on the map knows where
              it is on the cube, and never has to look for it again — which is
              the entire content of "same position as other tabs".

              WHY THE RIGHT AND NOT THE LEFT. Every left-hand corner in this app
              is already spoken for by the DRAWING: the layer column on the
              horizontal timeline, the year axis on the vertical one, band names
              on Connections, the earliest ribbons in Flow. The right-hand side
              is the one edge no renderer parks furniture against — which is why
              the three docked views now hand their strip to this side instead
              (shell.css §04).

              WHAT ELSE USED TO LIVE HERE, AND WHERE IT WENT. Nothing was
              evicted: "Related" (timeline) and "In transit" (horizon) are both
              secondary panels, so the column's own rule already applies —
              Controls keeps its height and the prose yields — and they simply
              stack below it. The field-notes popover still hangs off its button
              in the rail and covers this column while it is open; it is a
              popover, not a resident, and Escape gives the corner back. */}
          <div className="tl-col tl-col--r">
            {/* THE TIMELINE GROUP'S CONTROLS — one panel for both projections,
                because vertical and horizontal are two drawings of ONE state:
                the same span, the same lanes, the same selection, the same
                search. The PROJECTION switch came back up from the time rail,
                where it was the odd occupant of a strip that is otherwise about
                the moment rather than about the view. It is the first row here
                for the same reason Play is the first row on the map: the top of
                Controls is where a view says how it is being drawn. */}
            {ctrlPanel(['zoom', 'vertical'], {
              where: (
                <div className="tl-cluster">
                  <ResetBtn id="tlReset" title="Frame the whole recorded span"
                    onClick={() => { TL.clearSearch(); frameSettled(TL_HOME[0], TL_HOME[1]); }} />
                </div>
              ),
              /* NO "HOW" AND NO "WHAT" ROW HERE, and both absences are the rule
                 working. The timeline's projection choice IS the group switch in
                 the masthead, and its contents are the layer board — a whole
                 instrument in its own column, which a duplicate filter row in
                 this panel could only disagree with. */
              help: 'Scroll to zoom · drag, swipe sideways, ⌥ + scroll or ← → to move through time · click anything to select it',
            })}
            {/* map */}
            {ctrlPanel(['map'], {
              /* ONE RAIL LAYOUT (audit 10 Dec, D12): the rail's left cluster is
                 the same fixed slots on every view — ‹ ▶ › then View options —
                 so the readout and the track never move. The zoom pair and the
                 reset are framing, not time: they are the stage's own cluster
                 now, the same on all four Map modes (render/mapnav.ts). */
              where: <Transport prevId="railPrev" nextId="railNext" unit="snapshot"
                onPrev={() => step(-1)} onNext={() => step(1)} />,
              help: coarse
                ? 'Pinch to zoom · drag the time rail to move through time · drag to pan · tap a territory to select it'
                : 'Scroll to zoom · Shift-scroll to move through time · drag to pan · click a territory to select it',
            })}
            {/* pop */}
            {/* HABITATION'S THREE SETTINGS CAME IN OFF THE STREET.
                population.ts used to appendChild() Detail, Style and Names into
                this body at runtime, built out of inline `display:flex;gap:6px`
                rather than .tl-field-group — so they sat six pixels out of step
                with every row above them, in a font of their own, in an order
                nothing declared. They are ordinary declared controls now, in the
                two groups they always belonged to: Detail and Style say HOW the
                field is drawn, Names says WHAT is on it. population.ts binds
                them and paints them, exactly as cube.ts has always done. */}
            {ctrlPanel(['pop'], {
              /* Zoom, pan and reset are the stage's cluster (render/mapnav.ts). */
              where: <Transport prevId="railPrevP" nextId="railNextP" unit="slice"
                onPrev={() => step(-1)} onNext={() => step(1)} />,
              how: (
                <>
                  {field('Detail', (
                    <div className="tl-seg" id="popDetail" role="group" aria-label="Cell size">
                      <button className="tl-seg__item" data-v="4" title="4° cells">Coarse</button>
                      <button className="tl-seg__item" data-v="2" title="2° cells">Medium</button>
                      <button className="tl-seg__item" data-v="1" title="1° cells">Fine</button>
                    </div>
                  ))}
                  {field('Style', (
                    <div className="tl-seg" id="popStyle" role="group" aria-label="How the field is drawn">
                      <button className="tl-seg__item" data-v="heat"
                        title="People per km², smoothed into a heatmap">Heat</button>
                      <button className="tl-seg__item" data-v="plate"
                        title="One square per cell — the resolution of the claim is visible">Grid</button>
                    </div>
                  ))}
                </>
              ),
              what: (
                <label className="tl-toggle">
                  <input type="checkbox" id="popNames" defaultChecked />
                  <span className="tl-toggle__track" /><span className="tl-toggle__label">Place names</span>
                </label>
              ),
            })}
            {/* horizon */}
            {/* HORIZON'S WHOLE PANEL IS "WHERE YOU ARE", and for once that is
                literal: a city and a year ARE the standpoint the view answers
                from. The three year chips stay where Flow's two framing presets
                went, because they are not the same kind of thing — Follow Rome
                was a camera position on a plate the reader could already reach
                by searching, while 1776 / 1492 / 1889 are the SUBJECT of this
                view, and there is no other route to a year here. */}
            {ctrlPanel(['horizon'], {
              /* ONE ROW (audit 10 Dec, D4): city · year (64px) · presets in a
                 menu. It spilled out of the rail as a two-row form; it lives in
                 View options now, beside the speed note. The rail drives the
                 same #hzYear field, so dragging time still moves the standpoint.
                 The presets dispatch `input` on #hzYear, the route horizon.ts
                 already listens to. */
              how: (
                <div className="tl-hzrow">
                  <select id="hzCity" aria-label="Standing in" title="Standing in" defaultValue="" />
                  <input type="number" id="hzYear" aria-label="In the year" title="In the year" defaultValue="1776" />
                  <select className="tl-hzrow__presets" aria-label="Jump to a year" title="Jump to a year" value=""
                    onChange={e => {
                      const inp = document.getElementById('hzYear') as HTMLInputElement | null;
                      if (inp && e.currentTarget.value) { inp.value = e.currentTarget.value; inp.dispatchEvent(new Event('input', { bubbles: true })); }
                    }}>
                    <option value="" disabled>Jump to</option>
                    <option value="1492">1492</option>
                    <option value="1776">1776</option>
                    <option value="1889">1889</option>
                  </select>
                </div>
              ),
              note: <span className="note" id="hzSpeed" />,
            })}
            {/* THE TIMELINE GROUP'S "CONTROLS" PANEL IS GONE.
                It held four things. PROJECTION moved DOWN, to the time rail's
                control cluster — never back into the header.
                LANES and DOMAIN were replaced outright by the layer model —
                a layer is a subject × a kind, which is the thing both of those
                chips were failing to say. GRAMMAR and the importance readout
                were standing explanation for a grammar the panel now states in
                words on every row ("less / normal / detailed") and in a coloured
                dot beside every name. #catRow, #lensRow, #grammarRowV and
                #zoomReadout are all resolved defensively in timeline.ts, so
                their absence costs nothing. The vertical projection loses the
                panel too and takes the full stage width. */}
            {/* flow */}
            {/* FLOW IS THE VIEW THAT NAMED THE PROBLEM. "The controls of Flow
                should be better, follow rome and great split - remove, we
                should separate view control and toggling of the view
                (relative/absolute)."

                The first row read [Reset view] [Absolute scale] [Follow Rome]
                [The great split]: a navigation verb, a statement about what the
                DATA MEANS, and two saved camera positions — three different
                kinds of thing, all wearing .btn, all in one cluster.

                FOLLOW ROME AND THE GREAT SPLIT ARE GONE. They were demo
                bookmarks from prototype days: a hardcoded fly to 300 BCE and
                another to 180–820. Search reaches every subject in the corpus
                and taking one frames its ribbon, so a button that can only ever
                mean one year does not earn a row in the instrument.

                THE SCALE IS SEPARATED, and it stopped being a button. #flowMode
                was a button whose label named the mode you were NOT in — press
                "Absolute scale" and it becomes "Share of world" — so the panel
                could never be read as a statement of the picture's state. It is
                a two-item .tl-seg now, in HOW IT IS DRAWN, where both readings
                are on screen at once and aria-pressed says which is live. Same
                control, same words, same corner on Beliefs. */}
            {ctrlPanel(['flow'], {
              where: (
                <div className="tl-cluster">
                  <ResetBtn id="flowAll" title="Frame the whole span" />
                </div>
              ),
              how: field('Scale', (
                <div className="tl-seg" id="flowMode" role="group" aria-label="Scale">
                  <button className="tl-seg__item" data-v="norm">Share of world</button>
                  <button className="tl-seg__item" data-v="abs">Absolute</button>
                </div>
              )),
              /* "Find a polity…" IS GONE — ONE SEARCH. It was a second box three
                 inches below the first, weaker in every direction: it matched a
                 substring of a polity name and nothing else, it only dimmed, and
                 it existed on this one view. The global field ranks the same 147
                 polities among everything else, and taking one of them while you
                 are standing here now frames the ribbon and lights it (takeRow →
                 landingFor). flow.ts kept the behaviour as Flow.setQuery() for
                 the callers that still want a filter rather than a selection. */
              // the regions are the shared chip bar under the menu (regionbar.ts)
            })}
            {/* braid + ideology */}
            {/* BELIEFS WEARS EMPIRES' PANEL, ROW FOR ROW, AND SO DOES ITS NEW
                SIBLING. The three views are one engine (Ribbons) and they were
                reading as two products: Flow had a scale switch and Braid did
                not, so braid.ts minted itself one at runtime and appended it into
                whatever .tl-cluster it found first. Both are declared here now,
                identical to Flow's, in the same spine group.

                AND "WHAT IS IN IT" IS EMPTY ON BOTH, WHICH IS THE SPLIT. That
                group used to hold a System seg — Religions | Ideologies — the
                one control this pair of views replaces. A view that IS the
                ideologies should not also offer to become the religions; that
                is the seg's job, and the seg is in the masthead above. So the
                row is OMITTED rather than filled with something else, exactly as
                the spine says: Connections has no HOW and no WHAT and its panel
                is simply short. These two are now short in the same way, and
                Empires keeps its Regions row because Empires genuinely has
                contents to filter.

                The two panels are one call each rather than one call for both,
                because the ids differ (#braidMode / #ideologyMode) and each seg
                must drive its own instance — a shared id would give the pair one
                scale between them, which is the bug the split exists to end. */}
            {ctrlPanel(['braid'], {
              where: (
                <div className="tl-cluster">
                  {/* The framing belongs to the VIEW now — religions open on
                      1000 BCE — so the reset states that year through braid.ts's
                      own table instead of re-pressing a preset and inheriting
                      whatever it happened to set. */}
                  <ResetBtn title="Frame the whole span of the religions"
                    onClick={() => braidHome('religion')} />
                </div>
              ),
              how: field('Scale', (
                <div className="tl-seg" id="braidMode" role="group" aria-label="Scale">
                  <button className="tl-seg__item" data-v="norm">Share of world</button>
                  <button className="tl-seg__item" data-v="abs">Absolute</button>
                </div>
              )),
            })}
            {ctrlPanel(['ideology'], {
              where: (
                <div className="tl-cluster">
                  <ResetBtn title="Frame the whole span of the ideologies"
                    onClick={() => braidHome('ideology')} />
                </div>
              ),
              how: field('Scale', (
                <div className="tl-seg" id="ideologyMode" role="group" aria-label="Scale">
                  <button className="tl-seg__item" data-v="norm">Share of world</button>
                  <button className="tl-seg__item" data-v="abs">Absolute</button>
                </div>
              )),
            })}
            {/* conn — every id and class from the old #tab-conn subtree, intact.
                THE GRAMMAR LEGEND IS FOLDED IN HERE rather than floating at the
                bottom right of the canvas: see the note on .tl-col--r below for
                why Connections has no right-hand panels any more.
                buildConnLegend() fills #connGrammar by id, so it does not care
                that the element now lives inside a <details>. */}
            {/* CONNECTIONS HAS ONE GROUP AND THAT IS THE POINT. The five
                random controls went two rounds ago (two guided-tour jumps, a
                zoom preset, a share-of-lane normaliser with no ribbons left to
                normalise, and a clear-selection button nothing else in the app
                carries). What is left is the one row every view has, and under
                the spine that absence now READS: there is no HOW row and no WHAT
                row here, so the panel is short — it does not promote the Grammar
                legend up into the space to look busy. */}
            {ctrlPanel(['conn'], {
              where: (
                <div className="tl-cluster">
                  {/* Wired from this file — a NEW id, so the hiding loop in
                      connections.ts cannot mistake it for the "Whole span"
                      preset it retired. */}
                  <ResetBtn id="connReset" title="Back to the framing this view opens on"
                    onClick={() => { const h = spanHome.current.conn; if (h) Conn.animTo(h[0], h[1]); }} />
                </div>
              ),
              /* THE LEGEND IS NOT A CONTROL, so it sits below all three groups
                 with the note, in the register the panel uses for things it is
                 telling you rather than things you can press. */
              note: (
                <>
                  <span className="note">scroll to zoom · drag to pan</span>
                  <details className="tl-disc">
                    <summary>Grammar<span className="tl-disc__v">shape &amp; weight</span></summary>
                    <div className="tl-disc__bd"><div className="grammar" id="connGrammar" /></div>
                  </details>
                </>
              ),
            })}
            {/* ══ THE CUBE: TWENTY-FIVE CONTROLS, RE-READ ══════════════════════
                One panel held projection, six camera presets, sovereign,
                lineage, chain, solid mode, a cut range, cut lo/hi, caps, a slice
                toggle, a slice transport, a slice index, mesh resolution, time
                spacing, a ghost opacity slider, snapshot outlines, ghost
                coastlines and auto-orbit — twenty-five things, split into three
                folds that were organised by ENGINE FEATURE ("cut & slice",
                "view & detail") rather than by what a reader is trying to do.

                FIVE ARE GONE. Each was a setting with a sane default that no
                reader was ever going to change twice:
                  · "Low" — a fourth camera angle beside Top/Front/Side, which
                    are the three axes of the block and mean something. Low was a
                    nice screenshot.
                  · "Cap the cut" — whether the cut face is filled. On by
                    default, and a hollow cut is a rendering artefact, not a
                    reading.
                  · "Ghost coastlines" — a sub-setting of the ghost world, on by
                    default. The ghost world is one thing; it does not need two
                    switches and an opacity dial.
                  · "Auto-orbit" — a screensaver. Same family as Follow Rome.
                  · the ghost OPACITY SLIDER, which became the ghost toggle: a
                    continuous 0–0.55 dial for how faint the background world is
                    was a preference, and the only two values anyone wanted were
                    "there" and "not there".
                Every one of them keeps its default in CubeState, so the block
                draws exactly as it does today; what is gone is the invitation to
                fiddle. None had a keyboard route, so nothing is orphaned.

                THE REST ARE UNDER THE SPINE. WHERE YOU ARE is the camera and
                the position in time — and the transport came UP out of the slice
                fold to get there, which is why Play now sits at the same height
                on the Cube as it does on Borders and Habitation. HOW IT IS DRAWN
                is the one folded group in the app, and it is folded on the
                founder's own test — every control in it has a sane default. WHAT
                IS IN IT is the subject: which polity, how much of its lineage,
                how the volume is built, and which part of the block you kept.

                Every id below is resolved once by cube.ts and every one of its
                helpers is null-safe, so a cut costs nothing. #cubeChain ships
                EMPTY — cube.ts writes the lineage chips into it. */}
            {ctrlPanel(['cube'], {
              where: (
                <>
                  <div className="tl-cluster" id="cubeViews">
                    <ResetBtn dataV="home" title="Fly the camera home" />
                    <button className="chip" data-v="focus">Frame the trace</button>
                    <button className="chip" data-v="top">Top</button>
                    <button className="chip" data-v="front">Front</button>
                    <button className="chip" data-v="side">Side</button>
                  </div>
                  {/* THE TRANSPORT LEFT THE FOLD. It used to live inside "Cut &
                      slice", dimmed and pointer-events:none until Single slice
                      was ticked — so the one control that TURNS SLICE ON could
                      not be clicked until slice was on. It is the same component
                      the map and Habitation use now, in the same group, and
                      pressing it enables slice mode the way it always meant to. */}
                  <Transport playId="cubePlay" unit="snapshot" data />
                </>
              ),
              how: (
                /* THE ONE FOLDED GROUP IN THE APP, and its summary names the
                   spine group rather than an engine feature, so folding it
                   teaches the structure instead of hiding it. The rule for a
                   folded control is unchanged: it may be out of sight only while
                   it is at rest, and cube.ts opens this group the moment
                   anything in it leaves its default. */
                <details className="tl-disc" id="cubeDiscView">
                  <summary>How it is drawn<span className="tl-disc__v" id="cubeDiscViewV" /></summary>
                  <div className="tl-disc__bd">
                    {field('Projection', (
                      <div className="tl-seg" id="cubeProj" role="group" aria-label="Projection">
                        <button className="tl-seg__item" data-v="persp">Perspective</button>
                        <button className="tl-seg__item" data-v="ortho">Isometric</button>
                      </div>
                    ))}
                    {field('Detail', (
                      <div className="tl-seg" id="cubeRes" role="group" aria-label="Mesh detail">
                        <button className="tl-seg__item" data-v="draft">Draft</button>
                        <button className="tl-seg__item" data-v="normal">Normal</button>
                        <button className="tl-seg__item" data-v="fine">Fine</button>
                      </div>
                    ))}
                    {field('Time axis', (
                      <div className="tl-seg" id="cubeSpacing" role="group" aria-label="Time axis spacing">
                        <button className="tl-seg__item" data-v="even">Even</button>
                        <button className="tl-seg__item" data-v="true">True years</button>
                      </div>
                    ))}
                    <label className="tl-toggle">
                      <input type="checkbox" id="cubeGhost" defaultChecked />
                      <span className="tl-toggle__track" /><span className="tl-toggle__label">Ghost world</span>
                    </label>
                    <label className="tl-toggle">
                      <input type="checkbox" id="cubeOutlines" />
                      <span className="tl-toggle__track" /><span className="tl-toggle__label">Snapshot outlines</span>
                    </label>
                  </div>
                </details>
              ),
              what: (
                <>
                  {/* TRACE A POLITY — THE BOX IS GONE, THE BROWSE STAYS.
                      "Search anything should be the same as 'Trace a polity
                      search'." #cubeFilter ranked the same 147 polities the
                      global field already ranks. The <select> is not a search: it
                      is the alphabetical BROWSE, and the readout of which polity
                      the block is traced from, whichever direction the trace
                      arrived from. */}
                  {field('Trace a polity', (
                    <>
                      <select id="cubeSov" aria-label="Polity to trace" defaultValue="" style={{ width: '100%' }} />
                      <span className="note" id="cubeNote" />
                    </>
                  ))}
                  {field('Follow lineage', (
                    /* MUST ship EMPTY — cube.ts appendChild()s the chain. */
                    <>
                      <div className="tl-seg" id="cubeLineage" role="group" aria-label="Lineage depth">
                        <button className="tl-seg__item" data-v="0">Off</button>
                        <button className="tl-seg__item" data-v="1">1</button>
                        <button className="tl-seg__item" data-v="2">2</button>
                        <button className="tl-seg__item" data-v="3">3</button>
                      </div>
                      <div className="tl-cluster" id="cubeChain" />
                    </>
                  ), <span className="tl-label__v" id="cubeLineageV" />)}
                  {field('Solid', (
                    <div className="tl-seg" id="cubeMode" role="group" aria-label="How the trace is built">
                      <button className="tl-seg__item" data-v="lofted">Volume</button>
                      <button className="tl-seg__item" data-v="prisms">Prisms</button>
                      <button className="tl-seg__item" data-v="off">Off</button>
                    </div>
                  ))}
                  {/* THE TWO VERBS, still folded and still for the same reason:
                      both are off at rest, and cube.ts opens the group the moment
                      either one stops being — including when the A or P shortcut
                      is what turned it on. */}
                  <details className="tl-disc" id="cubeDiscCut">
                    <summary>Cut &amp; slice<span className="tl-disc__v" id="cubeDiscCutV" /></summary>
                    <div className="tl-disc__bd">
                      <div className="tl-field-group" id="cubeCutRow">
                        <span className="tl-label">Cut through time<span className="tl-label__v" id="cubeCutV" /></span>
                        {/* Two handles, one track. Not two overlaid <input type=range>:
                            they fight over pointer capture at the ends. cube.ts does
                            the pointer maths; the engine snaps to slab faces. */}
                        <div className="tl-cutrange" id="cubeCut" data-cutting="false">
                          <div className="tl-cutrange__track" />
                          <div className="tl-cutrange__fill" id="cubeCutFill" />
                          <div className="tl-cutrange__h" id="cubeCutLo" title="from" />
                          <div className="tl-cutrange__h" id="cubeCutHi" title="to" />
                        </div>
                      </div>
                      <div className="tl-field-group" id="cubeSliceRow" data-off="true">
                        <span className="tl-label">Single slice<span className="tl-label__v" id="cubeSliceV">off</span></span>
                        <label className="tl-toggle">
                          <input type="checkbox" id="cubeSlice" />
                          <span className="tl-toggle__track" /><span className="tl-toggle__label">One snapshot at a time</span>
                        </label>
                        <input type="range" id="cubeSliceIdx" min="0" max="17" step="1" defaultValue="0"
                          aria-label="Which snapshot" />
                      </div>
                    </div>
                  </details>
                </>
              ),
            })}
            {/* THE TIMELINE'S "RELATED" PANEL — the same pattern as Connections'.
                Click a spread or an event on either projection and relations.ts
                renders the ranked, grouped relation list (plus the Wikipedia link,
                which moved here from the old click-through) into #tlRelPanel.

                IT MOVED TO THE RIGHT. On the left it would land exactly on top of
                the layer panel, which is permanent chrome the reader steers with;
                a panel that answers a click may cover some plot, but it may never
                cover the instrument. */}
            <aside {...panel('tr', ['zoom', 'vertical'], 'Related', 'tl-panel--secondary tl-panel--request')}
              hidden={!(view === 'zoom' || view === 'vertical') || !relOpen}>
              <div className="tl-panel__hd">
                <span className="tl-panel__title">Related</span>
                <button className="tl-iconbtn" style={{ width: 20, height: 20 }}
                  aria-label="Close the full connection list" onClick={() => setRelOpen(false)}>
                  {I.close}
                </button>
              </div>
              <div className="tl-panel__bd"><div className="relpanel" id="tlRelPanel" /></div>
            </aside>
            <aside {...panel('tr', ['horizon'], 'In transit', 'tl-panel--secondary')}>
              <div className="tl-panel__hd"><span className="tl-panel__title">In transit</span></div>
              <div className="tl-panel__bd"><div className="newsfeed" id="hzFeed" /></div>
            </aside>
          </div>


          {/* THE LAYER BAR. Stage-level and pinned to the bottom-left corner of
              the panel column, because the panel itself has no scroller of its
              own — it is one surface with the canvas — so a footer in flow would
              be under the fold on a tall arrangement. Two verbs and a count; the
              panel's chrome budget is this row and nothing else.
              layerpanel.ts fills it, so it MUST ship EMPTY.

              AND IT IS NOW ALSO THE SWITCH'S HOME, which is why it no longer
              hides at 760px the way the panel used to. It is the one piece of
              the layer panel that is on screen at every width in every state —
              closed, the strip drops its ground and its two verbs and keeps a
              single "Layers" chip in the corner it always had. `hidden` still
              belongs to the view, because none of this means anything on the
              ten projections that have no lanes. */}
          <div className="tl-layers__bar" id="layerBar" hidden={view !== 'zoom'} />

          {/* THE INDEX IS A STUB. ALWAYS.

              It used to run the full height of the stage on the time-axis views,
              and there it was one of THREE red verticals: this line (positioned
              on the RAIL's scale), the canvas's own set-year line (positioned on
              the CANVAS's scale, so at a different x for the same year), and the
              hover crosshair. His words: "let's not make the red line from the
              bottom go all the way to top — there's two lines battling now."

              So it keeps the 22px stub the map views always used, which reads as
              part of the rail rather than as a claim about the canvas. The
              crosshair is now the only full-height vertical anywhere. */}
          <div className="tl-index-line" id="indexLine" aria-hidden="true" />

          {/* ══ FIELD NOTES ═══════════════════════════════════════════════ */}
          <aside className="tl-pop" id="fieldNotes" role="dialog" aria-label="Field notes"
            hidden={!notesVis} data-anim={notesOpen ? 'in' : 'out'}
            onAnimationEnd={onNotesAnimEnd} style={{ top: 12, left: 12 }}>
            <span className="tl-pop__arrow" style={{ left: 14 }} aria-hidden="true" />
            <div className="tl-pop__hd">
              <h2 className="tl-pop__title" style={{ flex: 1, minWidth: 0 }}>{meta.name}</h2>
              <button type="button" className="tl-btn tl-btn--quiet tl-ob-basics"
                onClick={() => { setNotesOpen(false); resetTips(); }}
                title="Show the tips from the first one">Show tips again</button>
              {/* VIEW OPTIONS, OUT OF THE BAR (ONE BAR, Dec 2026). The bottom bar
                  is the same on every view now, so the tune icon that opened
                  this view's options moved here — next to the other things a
                  reader asks of a view rather than of time. */}
              {railTools.some(t => t.opts && t.views.includes(view)) && (
                <button type="button" className="tl-btn tl-btn--quiet" aria-expanded={!collapsed}
                  title="View options" onClick={() => { setNotesOpen(false); setCollapsedBy(!collapsed); }}>
                  View options
                </button>
              )}
              <button className="tl-iconbtn" id="notesClose" aria-label="Close field notes"
                onClick={() => { setNotesOpen(false); document.getElementById('appMenuBtn')?.focus(); }}>
                {I.close}
              </button>
            </div>
            <div className="tl-pop__bd">
              {/* CONNECTIONS' "RELATED" LIST, WHERE THE FOUNDER PUT IT.
                  "Connections > Related should be in the info icon."

                  It is a <details> rather than a fourth paragraph because it is
                  empty until something is selected, and an empty box under a
                  read-once explanation is worse than no box. Closed, it is one
                  summary line; open, it is the whole ranked list.

                  RENDERED ON EVERY VIEW AND HIDDEN OFF CONNECTIONS, never
                  conditionally mounted: connections.ts resolves #connPanel by
                  id and writes into it, and this file's oldest rule is that a
                  container a renderer writes into is in the DOM from boot. It
                  keeps the id and the .relpanel class exactly, so nothing on
                  the other side of that boundary changed at all.

                  AND IT LEADS. The prose in this popover is read once; this
                  list changes with every click and is the reason a reader opens
                  the panel again. Under three paragraphs and a sources note it
                  was below the fold of a 46vh scroller, which is the same
                  burial the docked panel was rescued from. */}
              <details className="tl-disc" id="connRelDisc" hidden={view !== 'conn'} open>
                <summary>Related<span className="tl-disc__v">what is linked to the selection</span></summary>
                <div className="tl-disc__bd"><div className="relpanel" id="connPanel" /></div>
              </details>
              <ViewNotes view={view} />
            </div>
            {/* THE HOTKEY STRIP IS GONE. "Dont show the hotkeys info in field
                notes lets make it real small." Four shortcuts under a
                three-line introduction was a reference table stapled to a
                greeting, and every one of them is already reachable where a
                person would look for it: ← → and Space are the step and play
                buttons in Controls, ⌘K is printed inside the search field
                itself while it is empty, and ? is in the notes button's own
                title. Nothing was lost by cutting them; a newcomer just stops
                being handed a keyboard map before they have seen the picture.

                AND SO IS THE LINK. "Remove the Concepts rated footer of fields
                notes." It was kept on the grounds that it was the only route to
                a view that is not on the switcher — but Concepts is
                documentation about the tool, not a view of history, and a
                permanent footer on every view, on every open, pointing at a
                design document is not the product. It has a home of its own
                now — the wordmark's menu, top left — and ⌘K still finds it by
                name, and ?v=concepts still opens it. With the strip and the link
                both gone the notes have no footer at all, so the element goes
                with them. */}
          </aside>

          {/* ══ THE NOTICE ═══════════════════════════════════════════════════
              What going to a subject had to change about the board, or why it
              could change nothing. One line, one action, and it lives at the
              BOTTOM of the stage between the two panel columns — the one strip
              of canvas that no panel, and no parked card, is ever in. (Below
              760px the columns are gone and every surface is a bottom sheet,
              so app.css moves it to the top instead; see §Notice.)

              role="status" and not an alert: it reports something the reader
              just asked for. `key` on the id restarts the entry animation when
              two reveals in a row happen to say the same thing. */}
          {notice && (
            <div className="tl-notice" role="status" aria-live="polite" key={notice.n}>
              <span className="tl-notice__msg">{notice.text}</span>
              <button type="button" className="tl-notice__x" aria-label="Dismiss"
                title="Dismiss" onClick={() => setNotice(null)}>{I.close}</button>
            </div>
          )}
        </main>

        {/* ══ TIPS — one at a time, as each becomes useful; see Onboarding.tsx.
            Fixed-position, placed clear of the card, both bars and search. ══ */}
        <Hints view={view} ready={ready} />

        {/* ══ TIME RAIL ════════════════════════════════════════════════════
            Shared chrome, but "time" means three things across ten views, so
            each cell holds a stack of per-view children, all present from boot.
            That is what lets #yearLabel, #yearSlider and #btnPlay keep working
            untouched while other views drive the same rail differently. */}
        <footer className="tl-timerail" id="timerail" data-mode={meta.rail}>
          {/* ROUND 3 · G — THE RAIL'S LEFT CLUSTER. "On phone the controls are
              horrible and overlapping the content!" Nothing but the card may lie
              on the plot, so on a phone the Controls panel is no longer a folded
              bar above this rail: it is this one icon, and the panel opens from
              it as a sheet when asked for. */}
          {/* ONE BAR (Dec 2026): the left cluster is out of the bar on every
              view. "get rid of most elements on map view of timeline." ‹ ▶ ›
              stay in the DOM because map.ts and population.ts bind #btnPlay,
              #railPrev, #popPlay by id — the keyboard drives them (← → step,
              Space plays). View options opens from the field notes. */}
          <div className="tl-timerail__tools" hidden>
            {railTools.map(t => (
              <div key={t.views.join(' ')} className="tl-railctl" role="group" aria-label="View controls"
                hidden={!t.views.includes(view)}
                data-readout-reset={t.views.every(v => VIEWS[v].rail === 'span') || undefined}>
                {t.where}
              </div>
            ))}
          </div>
          {/* data-range says the counter is holding a WINDOW, not a moment, and
              the two are not the same typographic object: one year is four
              numerals and a range is up to "13.8 billion yrs ago – 2026". The
              flag is read off VIEWS[v].rail, the same classification syncRail
              switches on, so the shell and the readout can never disagree about
              which kind of view this is. */}
          {/* THE RANGE IS THE RESET (round 3, Dec 2026). On the span views the
              readout ("3000 BCE – 2026 / 5,026 years") is the reset target: hover
              says "Reset view", a click or Enter puts the framing back. The
              view's own reset button stays in the DOM (renderers bind it by id)
              and this presses it — see resetView(). */}
          {/* THE TIME CONTROLS (Dec 2026): "the play button and the year jumps
              could be on the left, right above the year." So the bar itself is
              only the year and the ruler, the same on every view, and ‹ ▶ ›
              float in a small pill just above the year (on a phone they sit in
              the bar, between the year and the ruler). ‹ › step by the zoom and
              go faster held (railStep / holdStart); play is the view's own
              clock — map.ts binds #btnPlay, population.ts #popPlay — or, on a
              window view, the window gliding forward (#spanPlay). */}
          <div className="tl-timectl" role="group" aria-label="Move through time">
            <button type="button" className="tl-timectl__btn" id="railBack" aria-label="Step back" {...ctlBtn(-1)}>{I.prev}</button>
            <span className="tl-railplay">
              <button type="button" className="tl-iconbtn tl-play" id="btnPlay" hidden={view !== 'map'}
                aria-label="Play through time" title="Play / pause  Space" aria-pressed="false">{I.play}{I.pause}</button>
              <button type="button" className="tl-iconbtn tl-play" id="popPlay" hidden={view !== 'pop'}
                aria-label="Play through time" title="Play / pause  Space" aria-pressed="false">{I.play}{I.pause}</button>
              <button type="button" className="tl-iconbtn tl-play" id="spanPlay" hidden={meta.rail !== 'span'}
                aria-label="Play through time" title="Play / pause  Space" aria-pressed="false"
                onClick={toggleSpanPlay}>{I.play}{I.pause}</button>
            </span>
            <button type="button" className="tl-timectl__btn" id="railFwd" aria-label="Step forward" {...ctlBtn(1)}>{I.next}</button>
            <span className="tl-timectl__step" id="timectlStep" aria-hidden="true" />
          </div>
          <div className="tl-timerail__year" data-legend={String(meta.rail === 'legend')}
            data-range={String(meta.rail === 'span')}
            {...(meta.rail === 'span' && canReset ? {
              'data-reset': '', role: 'button', tabIndex: 0, 'aria-label': 'Reset view', title: 'Reset view  R',
              onClick: () => { resetView(); },
              onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); resetView(); } },
            } : {})}
            {...(meta.rail === 'live' ? {
              'data-edit': yearEdit ? 'open' : '', ...(yearEdit ? {} : { role: 'button', tabIndex: 0 }),
              'aria-label': 'Go to a year', onClick: openYearEdit,
              onKeyDown: (e: React.KeyboardEvent) => { if (!yearEdit && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openYearEdit(); } },
            } : {})}>
            <div data-railcell="year-map" data-on={String(yearCell === 'map')}>
              <span className="tl-year" id="yearLabel">1783</span>
              <span className="tl-year__era" id="mapEra">CE</span>
            </div>
            <div data-railcell="year-pop" data-on={String(yearCell === 'pop')}>
              <span className="tl-year" id="popYear">1700</span>
              <span className="tl-year__era" id="popEra">CE</span>
            </div>
            <div data-railcell="year-rail" data-on={String(yearCell === 'rail')}>
              <span className="tl-year" id="railYear">—</span>
              <span className="tl-year__era" id="railEra" />
              <span className="tl-year__reset" aria-hidden="true">{I.reset}Reset view</span>
            </div>
            {meta.rail === 'live' && <span className="tl-year__edit" aria-hidden="true">Type a year</span>}
            {yearEdit && (
              <span className="tl-yearedit" data-bad={yearEdit.bad ? (yearEdit.bad % 2 ? 'a' : 'b') : undefined}>
                <input className="tl-yearedit__in" autoFocus value={yearEdit.text} aria-label="Go to year"
                  placeholder="1850, 500 BC, 10 Ma" spellCheck={false} autoComplete="off" enterKeyHint="go"
                  onFocus={e => e.currentTarget.select()}
                  onChange={e => setYearEdit({ text: e.target.value, bad: 0 })}
                  onKeyDown={e => {
                    if (e.key === 'Enter') { e.preventDefault(); commitYearEdit(); }
                    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeYearEdit(true); }
                  }}
                  onBlur={() => closeYearEdit(false)} />
                {yearEdit.bad > 0 && <span className="tl-yearedit__hint" role="status">Try 1850, 500 BC, 10 Ma or 4.5 Ga</span>}
              </span>
            )}
          </div>
          {/* THE DRAG SURFACE. The pointer gesture is handled here, not by the
              range inputs stacked on top of it — see scrubTo() above. They keep
              the keyboard; app.css takes their pointer events away. */}
          <div className="tl-scale" id="railScale" data-inert={String(meta.rail === 'legend')}
            onPointerDown={e => {
              // a marked deep-time moment (timerail.ts deepLayer) goes to its year
              const ev = (e.target as HTMLElement).closest?.<HTMLElement>('.tl-scale__ev');
              if (ev && railMode() !== 'legend') { e.preventDefault(); scrubTo(Number(ev.dataset.y), false); return; }
              onRailDown(e);
              if (railDrag.current.down) railDragBegin(e.currentTarget, e.clientX, y => scrubTo(railGrabbed(y), true));
            }}
            onPointerMove={e => { railDragMove(e.clientX); onRailMove(e); }}
            onPointerUp={e => { onRailUp(e); railDragEnd(); }}
            onPointerCancel={e => { onRailUp(e); railDragEnd(); }}>
            {/* The era bands are gone. They shaded the scale at a FIXED
                32/58/78% of its width regardless of what years those positions
                actually held, so the stripes claimed era boundaries they had no
                knowledge of — decoration wearing the costume of data. The ticks
                and the labels below carry the structure, and they are true. */}
            {/* A WINDOW, NOT ALL OF HISTORY: the ticks and labels are drawn by
                timerail.ts railPaint() from the shared tick generator, into
                this one layer, for whatever window the bar is showing. */}
            <div className="tl-scale__marks" id="railMarks" aria-hidden="true" />

            {/* TWO BRACKETS, TWO DIFFERENT FACTS, AND THEY MUST NOT BE THE SAME
                INK. #railSpan is the WINDOW — how much of time the canvas is
                showing — and it exists only where the canvas axis is time.
                #railSel is the SELECTED THING'S OWN LIFE: "When an entity is
                selected in Map, show its span on the timeline down below so
                that we can know when it existed." It is drawn on EVERY view,
                because the selection is global and "one place, many
                perspectives" means the rail answers the same question wherever
                you are standing.

                Neither of them spends the accent. Minium means WHERE YOU ARE IN
                TIME and belongs to the index alone; a span is a different fact,
                so this one quotes the subject's own domain hue — the same
                crossing the selection chip's dot already makes, and the same
                one it makes right above this. */}
            <div className="tl-scale__span" id="railSpan" aria-hidden="true" hidden />
            <div className="tl-scale__sel" id="railSel" aria-hidden="true" hidden />
            <div className="tl-index" id="railIndex" aria-hidden="true"><span className="tl-index__knob" /><span className="tl-index__flag" id="railFlag" /></div>

            <input className="tl-range" type="range" id="yearSlider" min="0" max={MAP_STEPS.length - 1} step="1" defaultValue={MAP_H0 + 11}
              aria-label="Year" data-railcell="scale-map" data-on={String(scaleCell === 'yearSlider')} />
            <input className="tl-range" type="range" id="popSlider" min="0" max="15" step="1" defaultValue="10"
              aria-label="Year" data-railcell="scale-pop" data-on={String(scaleCell === 'popSlider')} />
            <input className="tl-range" type="range" id="railRange" min="0" max="1000" step="1" defaultValue="745"
              aria-label="Year" data-railcell="scale-generic" data-on={String(scaleCell === 'railRange')}
              onInput={onRailRange} />
          </div>

          {/* ROUND 3 · G — READING IS ONE LINE OF THE YEAR RAIL. "It never floats
              over the map." Folded, each view's Reading is its caption clamped
              to the rail's right cell; a click opens the same panel upward as a
              sheet. The captions keep their ids (renderers write into them). */}
          <div className="tl-timerail__read" hidden>
              <aside {...panel('bl', ['map'], 'Reading', 'tl-panel--secondary')}>
                {hd('Reading')}
                <div className="tl-panel__bd"><div className="caption" id="capsule" /></div>
              </aside>
              <aside {...panel('bl', ['pop'], 'Reading', 'tl-panel--secondary')}>
                {hd('Reading')}
                <div className="tl-panel__bd"><div className="caption" id="popCap" /></div>
              </aside>
              <aside {...panel('bl', ['horizon'], 'Reading', 'tl-panel--secondary')}>
                {hd('Reading')}
                <div className="tl-panel__bd"><div className="caption" id="hzCap" /></div>
              </aside>
              <aside {...panel('bl', ['flow'], 'Reading', 'tl-panel--secondary')}>
                {hd('Reading')}
                <div className="tl-panel__bd"><div className="caption" id="flowCap" /></div>
              </aside>
              {/* braid.ts writes #braidNote with a non-null assertion, so the id
                  has to exist — it just stopped being a stray .note at the foot
                  of Controls and became this view's reading, in the corner every
                  other view keeps its reading in. */}
              <aside {...panel('bl', ['braid'], 'Reading', 'tl-panel--secondary')}>
                {hd('Reading')}
                <div className="tl-panel__bd"><div className="caption" id="braidNote" /></div>
              </aside>
              {/* Same shape for the second belief corpus: braid.ts writes one note
                  per view from its own row of BELIEF_VIEWS, so neither caption is
                  ever describing the other view's contents. */}
              <aside {...panel('bl', ['ideology'], 'Reading', 'tl-panel--secondary')}>
                {hd('Reading')}
                <div className="tl-panel__bd"><div className="caption" id="ideologyNote" /></div>
              </aside>

              {/* CONNECTIONS' "RELATED" LIST IS NOT A PANEL ANY MORE.
                  "Connections > Related should be in the info icon."
                  #connPanel moved into the field-notes popover, under the help
                  button — see the disclosure at the foot of #fieldNotes. It kept
                  its id and its class, so connections.ts writes into exactly the
                  element it always wrote into. What it gave up is a permanent
                  third of a shared column for a list that is empty until you
                  click something. */}
              <aside {...panel('bl', ['conn'], 'Reading', 'tl-panel--secondary')}>
                {hd('Reading')}
                <div className="tl-panel__bd"><div className="caption" id="connCap" /></div>
              </aside>
              {/* The frame meter lives in the HEADER, not the body. shell.css §
                  .tl-col gives a secondary panel a floor of "a header plus two
                  lines" and lets the controls take the rest — so anything in the
                  body below the first two lines needs a scroll, and a panel
                  called Reading must lead with the reading. .tl-panel__title
                  carries margin-right:auto, so a second header child sits flush
                  right without a new rule. Full build detail is in its title. */}
              <aside {...panel('bl', ['cube'], 'Reading', 'tl-panel--secondary')}>
                {hd('Reading', <span className="tl-cube-stats" id="cubeStats" />)}
                <div className="tl-panel__bd"><div className="caption" id="cubeCap" /></div>
              </aside>
          </div>

          {/* THE TRANSPORT TRACK IS GONE, and its three occupants with it.

              "I am thinking we have Controls (unify projection settings,
              play/go forward/backward, reset view) / Reading / Card on all
              pages, to keep it unified."

              Play and the two steppers were the map's and Habitation's; the
              PROJECTION switch was the two timeline projections'. All three
              were the same kind of thing — a control of the VIEW — parked in
              the one strip that is not about the view but about the MOMENT.
              They are all in Controls now, in the same two rows, on every view
              that has them. The rail is the time index and nothing else, which
              is why it can look identical on all ten. */}
        </footer>
      </div>

      {/* #tip stays OUTSIDE .tl-app: shared.ts showTip clamps against
          innerWidth / innerHeight, so it must not be reparented into a
          positioned ancestor. */}
      <div className="tooltip" id="tip" />

      {/* THE SELECTION CARD. Ships EMPTY — selcard.ts fills and positions it —
          and lives out here for the same reason as #tip: it is placed in
          viewport coordinates against the anchor the renderer measured, so a
          positioned ancestor would silently shift every one of them. */}
      <div className="tl-selcard" id="selCard" role="dialog" aria-label="Selection" hidden />

      {/* A GROUP TAB'S MEMBERS. Out here for the third version of the same
          reason: the tabs live in .tl-rail__mid, which is a horizontal scroller
          with overflow-y:hidden and an edge mask at every width, so a popover
          anchored inside it is clipped to the 44px row. Placed against the
          tab's own rect (see the placement effect) exactly as #tip and #selCard
          are placed against theirs. */}
      {memberList()}
      {appMenu()}

      {/* THE SEARCH SUGGESTIONS. Out here with #tip and #selCard, for the same
          reason: it is positioned in VIEWPORT coordinates against the box's
          rect, so a positioned ancestor would silently shift it — and
          .tl-panel__bd scrolls, which would clip it. */}
      {sOpen && sBox && (
        <div className="tl-sugg" id="searchSugg" aria-label="Search results"
          /* A listbox with no options is not a listbox. With nothing to choose
             it is a message, and a status is what a screen reader should be
             told it just heard. */
          role={sRows.length ? 'listbox' : 'status'}
          style={{ left: sBox.left, top: sBox.top, width: sBox.width, maxHeight: sBox.maxH }}>
          {/* NOTHING IS AN ANSWER. One quiet line, in the reader's own words,
              instead of a dropdown that vanishes and a board that dims. */}
          {!sRows.length && (
            <div className="tl-sugg__miss">
              No results for “{sQ}”
              <small>Try a person, a place, an empire or a year</small>
            </div>
          )}
          {sFlat.map((r, i) => {
            // HEADERS: the top result stands alone; the other subjects go under
            // "Also", then "Lanes" and "Views". Recents are one "Recent" group.
            const prev = i > 0 ? sFlat[i - 1] : null;
            const firstC = sFlat.findIndex(x => x.k === 'c' || (x.k === 'l' && x.story));
            const head = sRecent ? (i === 0 ? 'Recent' : null)
              : r.k === 'a' ? null
                : r.k === 'c' || (r.k === 'l' && r.story)
                  ? (i !== firstC && !sFlat.slice(firstC + 1, i).some(x => x.k === 'c' || (x.k === 'l' && x.story)) ? 'Also' : null)
                  : prev && (prev.k === r.k || (prev.k === 'l' && !prev.story && r.k === 'l')) ? null
                    : r.k === 'l' ? 'Lanes' : r.k === 'v' ? 'Views' : null;
            const sel = i === sSel;
            const key = rowKey(r);
            const pick = () => { if (i !== sSel) setSSel(i); };
            if (r.k === 'a') {
              // ↵ sits on the selected action, or on the default while its subject is selected
              const parentSel = sFlat[sSel] && rowKey(sFlat[sSel]) === r.of;
              const isFirst = prev !== null && prev.k !== 'a';
              const enter = sel || (parentSel && isFirst);
              return (
                <button key={key} id={`searchRow-${i}`} type="button" className="tl-sugg__row tl-sugg__act" role="option"
                  aria-selected={sel} data-sel={String(sel)} data-default={isFirst ? 'true' : undefined}
                  onMouseDown={e => e.preventDefault()} onMouseEnter={pick} onClick={() => runRow(r)}>
                  <span className="tl-sugg__glyph" data-g={r.a.glyph} aria-hidden="true">{ACT_GLYPH[r.a.glyph]}</span>
                  <span className="tl-sugg__actl">{r.a.label}</span>
                  {r.a.meta && <span className="tl-sugg__actm">{r.a.meta}</span>}
                  {enter && <span className="tl-sugg__enter" aria-hidden="true">↵</span>}
                </button>
              );
            }
            return (
              <div key={key}>
                {head && <div className="tl-sugg__group">{head}</div>}
                {r.k === 'c' ? (() => {
                  // A HIT WHOSE LAYER CANNOT BE MADE TO DRAW IT IS NOT A
                  // CHOICE. It stays in the list (it is a truthful answer to
                  // the word) and says why, but it cannot be clicked, cannot
                  // be arrowed onto and cannot frame anything.
                  const dead = r.to === null;
                  const open = sUnfold === key;
                  const note = open ? null : needLine(r, view);
                  const yrs = r.h.end > r.h.start ? fmtRange(r.h.start, r.h.end) : fmtYear(r.h.start);
                  return (
                    <button id={`searchRow-${i}`} className="tl-sugg__row" role="option" aria-selected={sel} data-sel={String(sel)}
                      aria-expanded={dead ? undefined : open}
                      /* THE STYLING FOLLOWS THE LANDING, NOT THE TIMELINE'S
                         PLAN. `p.need === 'never'` only ever meant "no layer on
                         the timeline draws this", and on the Beliefs view — the
                         one view whose entire subject is belief streams — that
                         verdict was greying out a row that works perfectly.
                         Once the row lands HERE, the layer plan has nothing
                         left to say about it. */
                      data-need={dead ? 'never'
                        : r.to !== view ? 'elsewhere'
                          : r.p.need === 'never' ? 'ready' : r.p.need}
                      data-open={open ? 'true' : undefined}
                      disabled={dead} aria-disabled={dead || undefined}
                      title={needTitle(r, r.h.name, view) || undefined}
                      onMouseDown={e => e.preventDefault()}
                      onMouseEnter={() => { if (!dead) pick(); }}
                      onClick={() => runRow(r)}>
                      <i className="tl-sugg__dot" style={{ background: catColor(r.h.cat, tokens()) }} aria-hidden="true" />
                      <span className="tl-sugg__name">{r.h.name}</span>
                      <span className="tl-sugg__meta">
                        {yrs}{r.h.lane ? ` · ${r.h.lane}` : ''}
                      </span>
                      {note && <span className="tl-sugg__need">{note}</span>}
                    </button>
                  );
                })() : r.k === 'l' ? (
                  <button id={`searchRow-${i}`} className="tl-sugg__row tl-sugg__row--lane" role="option" aria-selected={sel} data-sel={String(sel)}
                    data-open={r.story && sUnfold === key ? 'true' : undefined}
                    title={r.story ? `The story of ${r.l.name.replace(/ history$/i, '')}: its lane, ${r.l.n} things.`
                      : r.l.on
                        ? `“${r.l.name}” is on the board — find it in the panel.`
                        : `Shows the “${r.l.name}” lane: ${r.l.n} things.`}
                    onMouseDown={e => e.preventDefault()}
                    onMouseEnter={pick}
                    onClick={() => runRow(r)}>
                    <i className="tl-sugg__dot" aria-hidden="true"
                      style={{ background: r.l.si === null ? 'var(--tl-ink-3)' : `var(--s${r.l.si + 1})` }} />
                    <span className="tl-sugg__name">{r.l.name}</span>
                    <span className="tl-sugg__meta">
                      {/* `r.l.hidden` is gone from this line, not from search.ts's
                          tuple: a lane on the board is drawn, so the third
                          state it named cannot happen any more. */}
                      {r.story ? `lane · ${r.l.n}` : r.l.on ? 'on the board' : `lane · ${r.l.n}`}
                    </span>
                  </button>
                ) : (
                  <button id={`searchRow-${i}`} className="tl-sugg__row tl-sugg__row--view" role="option" aria-selected={sel} data-sel={String(sel)}
                    onMouseDown={e => e.preventDefault()}
                    onMouseEnter={pick}
                    onClick={() => runRow(r)}>
                    <i className="tl-sugg__dot tl-sugg__dot--view" aria-hidden="true" />
                    <span className="tl-sugg__name">{VIEWS[r.v].name}</span>
                    <span className="tl-sugg__meta">
                      {GROUPS.find(g => g.members.includes(r.v))?.label || 'Views'}
                    </span>
                  </button>
                )}
              </div>
            );
          })}
          {sTotal > 0 && (
            /* "Keep typing" is advice, and it is only good advice for words. A
               year is already the whole question — there is no third character
               that narrows 1776 — so it gets the count and no instruction. */
            <div className="tl-sugg__more">
              +{sTotal} more in history{yearOf(sQ) === null ? ' — keep typing' : ''}
            </div>
          )}
        </div>
      )}

      {!ready && (
        <div className="bootstate" role="status">
          {error ? <><b>Could not load the data.</b> {error}</> : <>Loading the corpus — events, lanes and connections…</>}
        </div>
      )}
    </>
  );
}
