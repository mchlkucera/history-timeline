'use client';
/* =============================================================================
   Onboarding.tsx — the welcome, and what the "?" button says about each view.

   TWO SURFACES, ONE GRAMMAR. Both are drawn as an atlas LEGEND: a small drawn
   key on the left, a few words on the right, hairlines between. A legend is the
   one piece of reading every map-reader already knows how to skim, and it is
   the opposite of the paragraph these used to be.

   · Hints     — one small tip at a time, shown when it becomes useful and
                 only once (`tl-tips`). They replaced the arrival strip; × stops
                 them all and pings "?", where help lives.
   · ViewNotes — the body of the field-notes popover. Each view keeps the
                 three-part order Lab.tsx's "Field notes" comment fixed — what
                 this is, what a mark means, the one gesture — but as one line,
                 a key, and a move, instead of sentences.

   Lab.tsx owns the state (open/closed, persistence, Esc). This file owns
   markup and copy only, so it can be re-worded without touching the shell.
   ============================================================================= */

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { SelStore, TimeStore } from '@/render/shared';
import { SelCard } from '@/render/selcard';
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


// ── Tips ────────────────────────────────────────────────────────────────────
// One small tip at a time, each at the moment it is useful and near what it
// is about, each shown once. They replace the arrival strip that listed every
// move before the reader had touched anything.

type TipId = 'drag' | 'click' | 'card' | 'search' | 'map' | 'flow';
const TIPS_KEY = 'tl-tips';            // JSON array of the tips already shown
const TIPS_OFF = 'tl-tips-off';        // '1' once the reader pressed ×
const OLD_WELCOME = 'tl-welcome-seen'; // the arrival strip's flag
const BASICS: TipId[] = ['drag', 'click', 'card', 'search'];
const RESET_EVT = 'tl-tips-reset';
const MAP_VIEWS = ['map', 'pop', 'globe'];
const FLOW_VIEWS = ['flow', 'braid', 'ideology'];
const LIFE = 6000;    // a tip nobody acts on fades after this
const GAP = 1000;     // quiet time between two tips

type Side = 'above' | 'below' | 'left' | 'right';
interface TipDef {
  text: (coarse: boolean) => ReactNode;
  key?: (coarse: boolean) => string | null;
  /** what it points at, and the box it must stay outside of; none = the stage */
  at?: () => { a: Element; box: Element } | null;
  sides?: Side[];
}

const shown = (el: Element | null): el is HTMLElement => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
};

const TIPS: Record<TipId, TipDef> = {
  drag: {
    text: c => (c ? 'Swipe to move through time' : 'Drag to move through time'),
    key: c => (c ? null : '← →'),
  },
  click: { text: c => (c ? 'Tap any bar for its card' : 'Click any bar for its card') },
  card: {
    text: () => 'See it on Map or Flow',
    at: () => {
      const box = document.querySelector('.tl-selcard:not([hidden])');
      const a = box?.querySelector('.tl-selcard__go');
      return shown(box ?? null) && shown(a ?? null) ? { a: a!, box: box! } : null;
    },
    sides: ['left', 'right', 'above', 'below'],
  },
  search: {
    text: c => (c ? 'Search finds any name' : 'finds any name'),
    key: c => (c ? null : '⌘K'),
    at: () => {
      const a = document.querySelector('.tl-rail .tl-search');
      const box = document.querySelector('.tl-rail');
      return shown(a) && box ? { a, box } : null;
    },
    sides: ['below'],
  },
  map: {
    text: () => 'Drag the bar or press play',
    key: c => (c ? null : 'Space'),
    at: () => {
      const rail = document.getElementById('timerail');
      const a = [...(rail?.querySelectorAll('[aria-label="Play through time"], .tl-play') ?? [])].find(shown);
      if (!a || !rail) return null;
      // ‹ ▶ › float in a pill above the year on a desktop (timerail.css
      // .tl-timectl): the tip stands above the pill, not on it. On a phone the
      // pill is part of the bar, and the bar is the box.
      const pill = a.closest('.tl-timectl');
      const box = pill && pill.getBoundingClientRect().top < rail.getBoundingClientRect().top ? pill : rail;
      return { a, box };
    },
    sides: ['above'],
  },
  flow: {
    text: c => (c ? 'Tap a ribbon for its lineage' : 'Hover a ribbon for its lineage'),
    key: c => (c ? 'pinch zooms' : 'scroll zooms'),
  },
};

/** "Show tips again" in the field notes: every tip, from the first. */
export function resetTips() {
  try { localStorage.setItem(TIPS_KEY, '[]'); localStorage.removeItem(TIPS_OFF); } catch { /* ignore */ }
  window.dispatchEvent(new Event(RESET_EVT));
}

function loadDone(): Set<TipId> {
  try {
    const raw = localStorage.getItem(TIPS_KEY);
    if (raw) return new Set(JSON.parse(raw) as TipId[]);
    // Readers who saw the old arrival strip know the basics already.
    if (localStorage.getItem(OLD_WELCOME)) return new Set(BASICS);
  } catch { /* private mode: tips repeat per visit */ }
  return new Set();
}

type Rect = { left: number; top: number; right: number; bottom: number };
const hits = (a: Rect, b: Rect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** Things a tip must never lie over: the card, both bars, search results, open popovers. */
function avoidRects(): Rect[] {
  const sel = ['.tl-selcard:not([hidden])', '#timerail', '.tl-rail', '#searchSugg', '#fieldNotes:not([hidden])', '.tl-notice'];
  return sel.flatMap(q => [...document.querySelectorAll(q)].filter(shown).map(e => e.getBoundingClientRect()));
}

/** Where a w×h tip fits now, or null if nowhere clean. `tail` is px along the edge facing the anchor. */
function placeTip(def: TipDef, w: number, h: number): { x: number; y: number; side: Side | null; tail: number } | null {
  const M = 8, G = 10, vw = innerWidth, vh = innerHeight;
  const avoid = avoidRects();
  const fits = (x: number, y: number) => {
    if (x < M || y < M || x + w > vw - M || y + h > vh - M) return false;
    const r = { left: x, top: y, right: x + w, bottom: y + h };
    if (avoid.some(b => hits(r, b))) return false;
    // …nor on a control the board floats (chips, zoom buttons, tabs).
    const pts = [[x + 2, y + 2], [x + w - 2, y + 2], [x + 2, y + h - 2], [x + w - 2, y + h - 2], [x + w / 2, y + h / 2]];
    return !pts.some(([px, py]) => document.elementsFromPoint(px, py)
      .some(e => !e.closest('.tl-tip') && !!e.closest('button, a[href], input, select, [role="tab"], [role="button"]')));
  };
  const clampX = (x: number) => Math.min(Math.max(x, M), vw - w - M);
  const clampY = (y: number) => Math.min(Math.max(y, M), vh - h - M);
  if (def.at) {
    const t = def.at(); if (!t) return null;
    const a = t.a.getBoundingClientRect(), b = t.box.getBoundingClientRect();
    const ax = (a.left + a.right) / 2, ay = (a.top + a.bottom) / 2;
    for (const side of def.sides ?? ['above']) {
      const flat = side === 'above' || side === 'below';
      // Above or below, it may slide along the anchor (an open card often sits
      // under the search field); the tail still lands on the anchor.
      const xs = side === 'left' ? [b.left - G - w] : side === 'right' ? [b.right + G]
        : [ax - w / 2, a.right - w, a.left - w + 28, a.left - 28].map(clampX);
      let y = side === 'above' ? b.top - G - h : side === 'below' ? b.bottom + G : clampY(ay - h / 2);
      let x: number | undefined;
      // Blocked: slide left of what is in the way, then stack past whatever
      // sits flush on the box (a phone's card sheet on the rail).
      for (let pass = 0; pass < 2 && x === undefined; pass++) {
        if (pass === 1) {
          const on = avoid.filter(r => side === 'above' ? r.bottom >= b.top - 4 && r.top < b.top : side === 'below' ? r.top <= b.bottom + 4 && r.bottom > b.bottom : false);
          if (!on.length) break;
          y = side === 'above' ? Math.min(...on.map(r => r.top)) - G - h : Math.max(...on.map(r => r.bottom)) + G;
        }
        const cand = [...xs];
        if (flat) for (const r of avoid) if (r.top < y + h && r.bottom > y) cand.push(clampX(r.left - G - w));
        x = cand.find(c => fits(c, y));
      }
      if (x === undefined) continue;
      const tail = flat ? ax - x : ay - y;
      return { x, y, side, tail: Math.min(Math.max(tail, 14), (flat ? w : h) - 14) };
    }
    return null;
  }
  // The stage: low and centred over the board, else above a phone's card sheet, else high.
  const s = document.getElementById('stage')?.getBoundingClientRect();
  if (!s || !s.width) return null;
  const rail = document.getElementById('timerail');
  const floor = Math.min(s.bottom, shown(rail) ? rail.getBoundingClientRect().top : s.bottom);
  const card = document.querySelector('.tl-selcard:not([hidden])');
  const cx = clampX((s.left + s.right) / 2 - w / 2);
  const ys = [floor - G - h - 24];   // clear of a view's own year axis
  if (shown(card)) ys.push(card.getBoundingClientRect().top - G - h);
  ys.push(s.top + G + 8, (s.top + s.bottom) / 2 - h / 2);
  for (const y of ys) for (const x of [cx, clampX(s.left + 24), clampX(s.right - w - 24)]) {
    if (fits(x, y)) return { x, y, side: null, tail: 0 };
  }
  return null;
}

/** The progressive tips. Lab.tsx passes the view and whether the data has landed. */
export function Hints({ view, ready }: { view: string; ready: boolean }) {
  const [cur, setCur] = useState<{ id: TipId; n: number } | null>(null);
  const [out, setOut] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const viewR = useRef(view);
  // Everything the scheduler reads. A ref, not state: events write it many
  // times a second and only a tip appearing or leaving should re-render.
  const s = useRef({
    done: new Set<TipId>(), off: false, loaded: false, cur: null as TipId | null, n: 0,
    shownAt: 0, placed: false, hiddenAt: 0, readyAt: 0, viewAt: 0, switches: 0, acts: 0,
    lastAct: 0, lastMove: 0, moved: false, cardAt: 0, timeAt: 0, searchAt: 0,
  });

  const save = useCallback(() => {
    try { localStorage.setItem(TIPS_KEY, JSON.stringify([...s.current.done])); } catch { /* ignore */ }
  }, []);
  const learn = useCallback((id: TipId) => {
    if (s.current.done.has(id)) return;
    s.current.done.add(id); save();
  }, [save]);
  const hide = useCallback(() => {
    const st = s.current; if (!st.cur) return;
    st.cur = null; st.hiddenAt = performance.now();
    setOut(true);
    setTimeout(() => setCur(c => (s.current.cur ? c : null)), 220);
  }, []);
  const stopAll = useCallback(() => {
    s.current.off = true;
    try { localStorage.setItem(TIPS_OFF, '1'); } catch { /* ignore */ }
    hide();
    // Help lives in the globe menu: ping it once as the tips leave.
    const b = document.getElementById('appMenuBtn');
    if (b) { b.removeAttribute('data-ping'); void b.offsetWidth; b.setAttribute('data-ping', ''); setTimeout(() => b.removeAttribute('data-ping'), 2200); }
  }, [hide]);

  // Boot, and the reset from the field notes.
  useEffect(() => {
    const st = s.current;
    st.done = loadDone();
    try { st.off = localStorage.getItem(TIPS_OFF) === '1'; } catch { /* ignore */ }
    st.loaded = true;
    const reset = () => {
      Object.assign(st, { done: new Set(), off: false, moved: false, acts: 0, switches: 0, lastAct: 0, hiddenAt: 0 });
      st.readyAt = st.viewAt = performance.now();
      if (st.cur) hide();
    };
    window.addEventListener(RESET_EVT, reset);
    return () => window.removeEventListener(RESET_EVT, reset);
  }, [hide]);

  useEffect(() => { if (ready) s.current.readyAt = performance.now(); }, [ready]);
  useEffect(() => {
    const st = s.current;
    if (viewR.current !== view) { st.switches++; st.acts++; }
    viewR.current = view; st.viewAt = performance.now();
  }, [view]);

  // What the reader does, read from the stores and the stage — nothing is wired into other modules.
  useEffect(() => {
    const st = s.current;
    let down: { x: number; y: number } | null = null;
    const now = () => performance.now();
    const onStage = (e: Event) => !!(e.target as Element | null)?.closest?.('#stage');
    const move = () => { st.moved = true; st.lastMove = st.lastAct = now(); };
    const pd = (e: PointerEvent) => { if (onStage(e)) { down = { x: e.clientX, y: e.clientY }; st.lastAct = now(); } };
    const pm = (e: PointerEvent) => { if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) move(); };
    const pu = () => { if (down) { st.acts++; st.lastAct = now(); } down = null; };
    const wh = (e: WheelEvent) => { if (onStage(e)) move(); };
    const kd = (e: KeyboardEvent) => {
      const t = e.target as Element | null;
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !t?.closest?.('input, textarea, select, [contenteditable]')) move();
    };
    const fi = (e: FocusEvent) => { if ((e.target as Element | null)?.id === 'cmdk') st.searchAt = now(); };
    addEventListener('pointerdown', pd, true);
    addEventListener('pointermove', pm, true);
    addEventListener('pointerup', pu, true);
    addEventListener('pointercancel', pu, true);
    addEventListener('wheel', wh, { capture: true, passive: true });
    addEventListener('keydown', kd, true);
    addEventListener('focusin', fi, true);
    const u1 = SelStore.subscribe(() => { if (SelStore.id) { st.cardAt = now(); st.acts++; } });
    const u2 = TimeStore.subscribe(() => { if (TimeStore.source !== 'boot') st.timeAt = now(); });
    return () => {
      removeEventListener('pointerdown', pd, true);
      removeEventListener('pointermove', pm, true);
      removeEventListener('pointerup', pu, true);
      removeEventListener('pointercancel', pu, true);
      removeEventListener('wheel', wh, true);
      removeEventListener('keydown', kd, true);
      removeEventListener('focusin', fi, true);
      u1(); u2();
    };
  }, []);

  // The scheduler: a slow tick decides when a tip starts and when it ends.
  useEffect(() => {
    if (!ready) return;
    const tick = () => {
      const st = s.current, t = performance.now(), v = viewR.current;
      if (!st.loaded) return;
      const cardUp = SelCard.open && shown(document.querySelector('.tl-selcard:not([hidden])'));
      // Doing the thing teaches it as well as being told.
      if (st.moved && st.cur !== 'drag') learn('drag');
      if (cardUp && st.cur !== 'click') learn('click');
      if (st.searchAt && st.cur !== 'search') learn('search');
      if (st.off) return;
      if (st.cur) {
        const since = st.shownAt;
        const ended =
          t - since > LIFE ||
          (st.cur === 'drag' && st.lastMove > since) ||
          (st.cur === 'click' && cardUp) ||
          (st.cur === 'card' && (!cardUp || st.viewAt > since)) ||
          (st.cur === 'search' && st.searchAt > since) ||
          (st.cur === 'map' && (st.timeAt > since + 300 || !MAP_VIEWS.includes(v))) ||
          (st.cur === 'flow' && (st.lastAct > since || !FLOW_VIEWS.includes(v))) ||
          (st.cur !== 'card' && st.cardAt > since && st.cur !== 'click');
        if (ended) hide();
        return;
      }
      if (t - st.hiddenAt < GAP) return;
      if (document.activeElement?.id === 'cmdk') return;            // mid-search
      if (shown(document.querySelector('#fieldNotes:not([hidden])'))) return;
      const quiet = (ms: number) => t - st.lastAct > ms;
      let next: TipId | null = null;
      if (cardUp && !st.done.has('card') && t - st.cardAt > 700) next = 'card';
      else if (MAP_VIEWS.includes(v) && !st.done.has('map') && t - st.viewAt > 1000 && quiet(800)) next = 'map';
      else if (FLOW_VIEWS.includes(v) && !st.done.has('flow') && t - st.viewAt > 1000 && quiet(800)) next = 'flow';
      else if (v === 'zoom' && !st.done.has('drag') && !cardUp && t - Math.max(st.readyAt, st.viewAt) > 2500 && quiet(2500)) next = 'drag';
      else if (v === 'zoom' && !st.done.has('click') && st.done.has('drag') && st.moved && !cardUp && quiet(1200)) next = 'click';
      else if (!st.done.has('search') && st.done.has('click') && (st.switches > 0 || st.acts >= 6) && quiet(1500)) next = 'search';
      if (!next) return;
      if (TIPS[next].at && !TIPS[next].at!()) return;               // its target is not on screen
      st.cur = next; st.shownAt = t; st.placed = false; st.n++;
      setOut(false); setCur({ id: next, n: st.n });
    };
    const iv = setInterval(tick, 250);
    return () => clearInterval(iv);
  }, [ready, hide, learn]);

  // Position every frame while a tip is up: the card can be dragged and the window resized.
  useEffect(() => {
    if (!cur) return;
    let raf = 0;
    const frame = () => {
      const e = el.current, st = s.current;
      if (e && st.cur === cur.id) {
        const p = placeTip(TIPS[cur.id], e.offsetWidth, e.offsetHeight);
        if (p) {
          e.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
          e.style.setProperty('--tail', `${Math.round(p.tail)}px`);
          if (p.side) e.dataset.side = p.side; else delete e.dataset.side;
          e.style.visibility = '';
          if (!st.placed) { st.placed = true; st.shownAt = performance.now(); learn(cur.id); }
        } else if (!st.placed || TIPS[cur.id].at) {
          // Nowhere clean to stand (or its target went away): step aside, try later.
          e.style.visibility = 'hidden';
          if (!st.placed) { st.cur = null; st.hiddenAt = performance.now(); setCur(null); return; }
          hide(); return;
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [cur, hide, learn]);

  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const def = cur ? TIPS[cur.id] : null;
  const k = def?.key?.(coarse);
  return (
    <div className="tl-tips" aria-live="polite">
      {cur && def && (
        <div ref={el} key={cur.n} className="tl-tip" data-state={out ? 'out' : 'in'} style={{ visibility: 'hidden' }}>
          {cur.id === 'search' && k
            ? <><kbd className="tl-kbd">{k}</kbd><span className="tl-tip__txt">{def.text(coarse)}</span></>
            : <><span className="tl-tip__txt">{def.text(coarse)}</span>{k && <kbd className="tl-kbd">{k}</kbd>}</>}
          <button type="button" className="tl-tip__x" aria-label="No more tips" title="No more tips" onClick={stopAll}>
            <svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true"><path d="M2 2l6 6M8 2 2 8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
          </button>
        </div>
      )}
    </div>
  );
}
