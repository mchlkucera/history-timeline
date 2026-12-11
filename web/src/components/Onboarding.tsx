'use client';
/* =============================================================================
   Onboarding.tsx — the welcome, and what the "?" button says about each view.

   TWO SURFACES, ONE GRAMMAR. Both are drawn as an atlas LEGEND: a small drawn
   key on the left, a few words on the right, hairlines between. A legend is the
   one piece of reading every map-reader already knows how to skim, and it is
   the opposite of the paragraph these used to be.

   · Welcome   — the very first visit only (`tl-welcome-seen`). What this is,
                 in one line, then the four moves that unlock everything. One
                 screen, no steps, skippable by Esc, × or its one button. When
                 it closes it folds INTO the "?" button, which then pings once:
                 the motion is the instruction "this is where help lives now".
   · ViewNotes — the body of the field-notes popover. Each view keeps the
                 three-part order Lab.tsx's "Field notes" comment fixed — what
                 this is, what a mark means, the one gesture — but as one line,
                 a key, and a move, instead of sentences.

   Lab.tsx owns the state (open/closed, persistence, Esc). This file owns
   markup and copy only, so it can be re-worded without touching the shell.
   ============================================================================= */

import { type ReactNode } from 'react';
import '../styles/onboarding.css';

// ── Glyphs ──────────────────────────────────────────────────────────────────
// Drawn for this legend at 32×20, one stroke weight, currentColor. Hue appears
// only where hue IS the meaning (domain colours), or for the index, which is
// the accent's one job.
type GlyphId =
  | 'bar' | 'dot' | 'tick' | 'domains' | 'pan' | 'click' | 'views' | 'search' | 'help'
  | 'down' | 'drag' | 'region' | 'rail' | 'cells' | 'rings' | 'pin' | 'play'
  | 'ribbon' | 'fork' | 'merge' | 'hover' | 'orbit' | 'stack' | 'slice' | 'lanes' | 'tap';

const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const CURSOR = 'M0 0v9.2l2.4-2.2 1.7 3.8 1.6-.7-1.7-3.7 3.3-.2z';

const GLYPHS: Record<GlyphId, ReactNode> = {
  bar: <><path d="M3 15.5h26" {...S} opacity=".35" /><rect x="6" y="8" width="20" height="4.5" rx="1.2" fill="currentColor" /></>,
  dot: <><path d="M3 15.5h26" {...S} opacity=".35" /><circle cx="16" cy="10" r="3" fill="currentColor" /></>,
  // the timeline's moment (§5): a tick standing on the axis, its name above it
  tick: <><path d="M3 15.5h26" {...S} opacity=".35" /><rect x="14.75" y="9" width="2.5" height="6.5" rx="1.25" fill="currentColor" /><path d="M10 5.5h12" {...S} opacity=".6" /></>,
  domains: <>
    <circle cx="7" cy="10" r="3" fill="var(--tl-cat-power)" />
    <circle cx="13" cy="10" r="3" fill="var(--tl-cat-war)" />
    <circle cx="19" cy="10" r="3" fill="var(--tl-cat-belief)" />
    <circle cx="25" cy="10" r="3" fill="var(--tl-cat-sci)" />
  </>,
  pan: <>
    <path d="M5 10h22M8 6.5 4.5 10 8 13.5M24 6.5l3.5 3.5-3.5 3.5" {...S} />
    <path d="M12 4.5v2M16 3.5v3M20 4.5v2" {...S} opacity=".5" />
    <path d="M12 13.5v2M16 13.5v3M20 13.5v2" {...S} opacity=".5" />
  </>,
  click: <>
    <rect x="2.5" y="3" width="17" height="4.5" rx="1.2" fill="currentColor" opacity=".35" />
    <rect x="2.5" y="11" width="11" height="4.5" rx="1.2" fill="currentColor" opacity=".35" />
    <path d={CURSOR} transform="translate(15 5.5)" fill="currentColor" stroke="var(--tl-surface)" strokeWidth=".8" strokeLinejoin="round" />
  </>,
  views: <>
    <rect x="2.5" y="5" width="27" height="10" rx="2" {...S} opacity=".55" />
    <rect x="11.5" y="6.5" width="9" height="7" rx="1.2" fill="currentColor" />
    <path d="M5.5 10h3M23.5 10h3" {...S} opacity=".55" />
  </>,
  search: <>
    <rect x="2.5" y="4" width="27" height="12" rx="2.5" {...S} opacity=".55" />
    <circle cx="9" cy="9.6" r="2.6" {...S} /><path d="m11 11.6 1.8 1.8" {...S} />
    <path d="M16 10h9" {...S} opacity=".4" />
  </>,
  help: <><circle cx="16" cy="10" r="6.5" {...S} /><path d="M14 8.1a2 2 0 1 1 2.2 2.8v1" {...S} /><path d="M16.2 13.9v.2" {...S} /></>,
  down: <>
    <path d="M16 2.5v14M12.8 13.5 16 16.8l3.2-3.3" {...S} />
    <path d="M5 5h7M5 9h5M20 7h7M20 11h5" {...S} opacity=".5" />
  </>,
  drag: <>
    <path d="M16 2.5v15M8.5 10h15" {...S} />
    <path d="m13.6 4.8 2.4-2.3 2.4 2.3M13.6 15.2l2.4 2.3 2.4-2.3M10.8 7.6 8.5 10l2.3 2.4M21.2 7.6l2.3 2.4-2.3 2.4" {...S} />
  </>,
  region: <>
    <path d="M5 13.5c0-4 3-7.5 7-8 2.6-.3 3.4 1.6 6 1.2 3.4-.5 5.4.6 6.8 3 1.2 2.2-.2 5.2-3.2 5.6-3 .4-4.4-1-7.4-.4S5 17 5 13.5Z"
      fill="var(--tl-cat-power)" fillOpacity=".28" stroke="var(--tl-cat-power)" strokeWidth="1.2" />
    <path d="M18 6.6c-.6 2.6.4 5 2.2 8" stroke="var(--tl-cat-power)" strokeWidth="1" strokeDasharray="1.6 1.6" fill="none" />
  </>,
  rail: <>
    <path d="M3 13h26" {...S} />
    <path d="M6 13v-2.5M11 13v-2.5M16 13v-2.5M21 13v-2.5M26 13v-2.5" {...S} opacity=".5" />
    <path d="M19 4v12" stroke="var(--tl-accent)" strokeWidth="1.6" strokeLinecap="round" />
    <path d="m15.5 7-2 1.6 2 1.6M22.5 7l2 1.6-2 1.6" {...S} opacity=".7" />
  </>,
  cells: <>
    {[0, 1, 2, 3, 4, 5].map(c => [0, 1, 2].map(r => {
      const o = [[.15, .3, .55, .8, .45, .2], [.25, .6, .95, .7, .35, .15], [.1, .3, .5, .35, .2, .1]][r][c];
      return <rect key={`${c}${r}`} x={4 + c * 4.2} y={3.5 + r * 4.6} width="3.6" height="4" rx=".5" fill="currentColor" opacity={o} />;
    }))}
  </>,
  rings: <>
    <circle cx="10" cy="10" r="2" fill="currentColor" />
    <circle cx="10" cy="10" r="5" {...S} opacity=".8" />
    <circle cx="10" cy="10" r="8.2" {...S} opacity=".5" />
    <path d="M18.6 3.5a11.5 11.5 0 0 1 0 13" {...S} opacity=".3" strokeDasharray="1.5 2" />
  </>,
  pin: <>
    <path d="M16 17.5s-5-5.1-5-8.6a5 5 0 0 1 10 0c0 3.5-5 8.6-5 8.6Z" {...S} />
    <circle cx="16" cy="8.9" r="1.7" fill="currentColor" />
  </>,
  play: <><circle cx="16" cy="10" r="7" {...S} /><path d="M14.2 7.1v5.8l4.6-2.9z" fill="currentColor" /></>,
  ribbon: <path d="M3 4.5C12 4.5 14 7 20 8.4c3.2.8 6 .9 9 .9v1.4c-3 0-5.8.1-9 .9C14 13 12 15.5 3 15.5Z" fill="currentColor" opacity=".8" />,
  fork: <path d="M3 10h8c4 0 5-5.5 10-5.5h8M11 10c4 0 5 5.5 10 5.5h8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />,
  merge: <path d="M3 4.5h8c5 0 6 5.5 10 5.5h8M3 15.5h8c5 0 6-5.5 10-5.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />,
  hover: <>
    <path d="M2 7h7c4 0 5-3 10-3h6M9 7c4 0 5 4 10 4h6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity=".3" />
    <path d="M2 7h7c4 0 5 4 10 4h6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    <path d={CURSOR} transform="translate(20 9.5)" fill="currentColor" stroke="var(--tl-surface)" strokeWidth=".8" strokeLinejoin="round" />
  </>,
  orbit: <>
    <rect x="12" y="6" width="8" height="8" rx="1" {...S} />
    <path d="M12 6l2-2h8v8l-2 2M20 6l2-2" {...S} opacity=".6" />
    <path d="M4 12.5c0 2.3 5.4 4 12 4s12-1.7 12-4" {...S} opacity=".7" />
    <path d="m25.6 15.4 2.4-2.9 1.3 3.4" {...S} opacity=".7" />
  </>,
  stack: <>
    <path d="M6 15.5 12 13h16l-6 2.5z" {...S} />
    <path d="M6 11.5 12 9h16l-6 2.5z" {...S} opacity=".7" />
    <path d="M6 7.5 12 5h16l-6 2.5z" {...S} opacity=".45" />
  </>,
  slice: <>
    <path d="M7 6.5h13v10H7zM7 6.5l4-3.5h13l-4 3.5M24 3v10l-4 3.5" {...S} opacity=".55" />
    <path d="M13.5 6.5v10l4-3.5V3z" fill="var(--tl-accent)" fillOpacity=".22" stroke="var(--tl-accent)" strokeWidth="1.2" strokeLinejoin="round" />
  </>,
  // a fingertip and its ripple: the touch twin of `click` and `hover`, which
  // both draw a mouse pointer (audit N7: "a mouse icon for Tap")
  tap: <>
    <rect x="2.5" y="3" width="13" height="4.5" rx="1.2" fill="currentColor" opacity=".35" />
    <rect x="2.5" y="11" width="9" height="4.5" rx="1.2" fill="currentColor" opacity=".35" />
    <circle cx="22" cy="10" r="6" {...S} opacity=".45" />
    <circle cx="22" cy="10" r="2.8" fill="currentColor" />
  </>,
  lanes: <>
    <path d="M3 5h26M3 10h26M3 15h26" {...S} opacity=".3" />
    <rect x="6" y="3.6" width="12" height="2.8" rx="1" fill="currentColor" />
    <rect x="12" y="8.6" width="14" height="2.8" rx="1" fill="currentColor" opacity=".7" />
    <circle cx="20" cy="15" r="1.8" fill="currentColor" />
  </>,
};

/* A POINTER GLYPH HAS A TOUCH TWIN. Under `pointer: coarse` the mouse arrow is
   swapped for a fingertip by CSS (.tl-ob-fine / .tl-ob-coarse), not by a
   width guess: a narrow desktop window still has a mouse. */
const TOUCH: Partial<Record<GlyphId, GlyphId>> = { click: 'tap', hover: 'tap' };
function Glyph({ g }: { g: GlyphId }) {
  const svg = (id: GlyphId, cls = '') =>
    <svg className={'tl-ob-glyph' + cls} viewBox="0 0 32 20" aria-hidden="true">{GLYPHS[id]}</svg>;
  const t = TOUCH[g];
  return t ? <>{svg(g, ' tl-ob-fine')}{svg(t, ' tl-ob-coarse')}</> : svg(g);
}

// ── Per-view notes ──────────────────────────────────────────────────────────
// Same three parts on every view, in the same order, so a reader learns where
// to look once: `gist` (what this is, one line), `keys` (what a mark means, as
// a legend), `act` (the one gesture). `src` survives only where it is an
// obligation — the map's GPL attribution.
interface ViewNote { gist: ReactNode; keys: [GlyphId, ReactNode][]; act?: [GlyphId, ReactNode]; src?: ReactNode }

// Copy swaps by pointer, not width: a narrow desktop window still has a wheel
// and ⌘K, a tablet in landscape still has neither. (Defined above the notes,
// which use them too: audit N7, "Scroll to zoom · Shift-scroll…" and "Hover
// one…" were said to fingers.)
const Fine = ({ children }: { children: ReactNode }) => <span className="tl-ob-fine">{children}</span>;
const Coarse = ({ children }: { children: ReactNode }) => <span className="tl-ob-coarse">{children}</span>;
const HoverTap = () => <><Fine>Hover</Fine><Coarse>Tap</Coarse></>;
const ClickTap = () => <><Fine>Click</Fine><Coarse>Tap</Coarse></>;

const HOVER_LINEAGE: [GlyphId, ReactNode] = ['hover', <><strong><HoverTap /> one</strong> to light its lineage.</>];

export const VIEW_NOTES: Record<string, ViewNote> = {
  zoom: {
    gist: 'A map of time. Zoom in and smaller things fade in.',
    keys: [['bar', 'A bar lasted'], ['tick', 'A tick is a moment, its name above it'], ['domains', 'Colour is the domain: power, war, belief, science…']],
    act: ['click', <><strong><ClickTap /> anything</strong>: what is related stays lit.</>],
    src: <>Pictures: Wikimedia Commons via Wikipedia and Wikidata, each under its own free licence.</>,
  },
  vertical: {
    gist: 'The same timeline read downward, past at the top.',
    keys: [['down', 'Time runs down, so every mark gets a full line for its name']],
    act: ['drag', <><strong>Drag it like a map</strong>, through time and across the world.</>],
  },
  map: {
    gist: 'Every border on Earth at eighteen real dates, 3000 BCE to 1994 — and before that, the continents back to Pangaea and a billion years.',
    keys: [['region', 'Land is coloured by whoever ruled it'], ['slice', 'Before history, plain land and sea: the plates as reconstructed']],
    act: ['rail', <><Fine><strong>Scroll to zoom · Shift-scroll to move through time · drag to pan.</strong></Fine><Coarse><strong>Pinch to zoom, drag to pan</strong>, and drag the time rail to move through time.</Coarse></>],
    src: <>Borders: aourednik/historical-basemaps (GPL-3.0) &mdash; a scholarly approximation, since historical borders are fuzzy and contested by nature. Continents: Merdith et al. 2021 via GPlates Web Service (EarthByte), CC BY 4.0.</>,
  },
  globe: {
    gist: 'The Earth before history: continents drifting back through Pangaea to a molten world.',
    keys: [['region', 'Land from plate reconstructions, back to 1 billion years'], ['slice', 'Older worlds are illustrative, not measured']],
    act: ['rail', <><strong>Drag the scrubber</strong> through 4.5 billion years; drag the globe to turn it.</>],
    src: <>Coastlines: Merdith et al. 2021 via GPlates Web Service (EarthByte), CC BY 4.0. Before 1 billion years the land is illustrative.</>,
  },
  pop: {
    gist: 'Where people concentrated, not who owned the ground.',
    keys: [['cells', 'Each cell is a 2° patch: an illustration of shape, not a census']],
    act: ['play', <><strong>Press play</strong> and watch it change.</>],
  },
  horizon: {
    gist: 'Not what happened, but what word had reached you yet.',
    keys: [['rings', 'Rings: how far news had travelled in a week, a month, six months']],
    act: ['pin', <><strong>Pick a city and a year.</strong></>],
  },
  flow: {
    gist: 'Empires as ribbons, forking and merging as they inherit one another.',
    keys: [['ribbon', 'Thickness is weight in the world'], ['fork', 'A fork is real lineage']],
    act: ['hover', <><strong><HoverTap /> one</strong> to light its whole ancestry.</>],
  },
  braid: {
    gist: 'Beliefs as streams: Christianity splits at 1054 and 1517, Islam at 632.',
    keys: [['fork', 'A fork is a schism'], ['merge', 'A merge is two traditions joining'], ['ribbon', 'Thickness is reach, an estimate']],
    act: HOVER_LINEAGE,
  },
  ideology: {
    gist: 'The isms, two centuries wide, forking out of one Enlightenment trunk.',
    keys: [['fork', 'A fork is a split'], ['ribbon', 'Thickness is reach, an estimate']],
    act: HOVER_LINEAGE,
  },
  conn: {
    gist: 'What is linked to what.',
    keys: [['bar', 'A ribbon lasted'], ['dot', 'A dot is a moment inside it'], ['lanes', 'Four lanes, overlapping on purpose']],
    act: ['click', <><strong><ClickTap /> anything</strong>: its relations stay lit, the rest dims.</>],
  },
  cube: {
    gist: 'Latitude × longitude × time as one solid block.',
    keys: [['stack', 'Eighteen world maps, stacked'], ['region', 'A traced empire is a volume through them']],
    act: ['orbit', <><strong>Drag to orbit</strong>, <Fine>scroll</Fine><Coarse>pinch</Coarse> to zoom.</>],
  },
  concepts: {
    gist: 'The divergent ideas, scored and pruned.',
    keys: [['slice', 'History is one 3-D block, and every good view is a slice of it']],
  },
};

export function ViewNotes({ view }: { view: string }) {
  const n = VIEW_NOTES[view];
  if (!n) return null;
  return (
    <>
      <p className="tl-ob-gist">{n.gist}</p>
      {n.keys.length > 0 && (
        <ul className="tl-ob-legend" aria-label="How to read it">
          {n.keys.map(([g, t], i) => (
            <li key={i}><Glyph g={g} /><span>{t}</span></li>
          ))}
        </ul>
      )}
      {n.act && (
        <p className="tl-ob-act"><Glyph g={n.act[0]} /><span>{n.act[1]}</span></p>
      )}
      {n.src && <p className="tl-pop__src">{n.src}</p>}
    </>
  );
}

// ── Welcome ─────────────────────────────────────────────────────────────────

// ROUND 3 · G — "this is too big! All UI should be condensed, image/icon-first,
// easy to understand, keeping place for the actual information" (owner,
// 10. 12. 2026). Each move is an icon and one or two words; the sentence that
// used to sit under it is its tooltip (and the screen reader's description).
// AUDIT D26/N7 (10. 12. 2026): four bare words ("Drag", "Tap", "Views",
// "Search") did not say enough, and the sentence was a tooltip a finger never
// sees. Each verb now carries one short visible line; the full sentence stays
// as the tooltip and the screen reader's text.
const MOVES: { g: GlyphId; verb: ReactNode; short: ReactNode; what: string }[] = [
  { g: 'pan', verb: 'Drag', short: 'through time', what: 'Drag, swipe sideways, ⌥ + scroll or ← → to move through time; scroll or pinch to zoom from a decade to deep time' },
  { g: 'click', verb: <ClickTap />, short: 'opens its card', what: 'Click anything — its card opens, with what it touches' },
  { g: 'views', verb: 'Views', short: 'timeline, map, flow', what: 'The same moment as a timeline, a map or a flow' },
  { g: 'search', verb: <><Fine><kbd className="tl-kbd">⌘K</kbd> Search</Fine><Coarse>Search</Coarse></>, short: 'any name', what: 'Find any person, place or empire' },
];

export type WelcomeState = 'off' | 'in' | 'out';

/** The first-run strip. Lab.tsx drives `state`; `onClose` is every way out.
 *  NOT A DIALOG ANY MORE: it takes no focus and blocks nothing. DOCKED IN THE
 *  YEAR RAIL (audit D26): it sat on the board's bottom edge and covered bars
 *  and labels, so it now lies inside the rail's own height instead. */
export function Welcome({ state, onClose }: { state: WelcomeState; onClose: () => void }) {
  if (state === 'off') return null;
  return (
    <section className="tl-ob" role="region" aria-label="How to explore" data-anim={state}>
      <ul className="tl-ob__moves">
        {MOVES.map((m, i) => (
          <li key={i} title={m.what}>
            <Glyph g={m.g} />
            <span className="tl-ob__txt" aria-hidden="true">
              <span className="tl-ob__verb">{m.verb}</span>
              <span className="tl-ob__short">{m.short}</span>
            </span>
            <span className="tl-sr">{m.what}</span>
          </li>
        ))}
      </ul>
      <button type="button" className="tl-btn tl-btn--primary tl-ob__go" title="Got it  Esc" onClick={onClose}>Got it</button>
    </section>
  );
}
