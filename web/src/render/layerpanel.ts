/* eslint-disable @typescript-eslint/no-explicit-any */
/* =============================================================================
   layerpanel.ts — the panel that is not a sidebar.

   THE GEOMETRY LOCK. The canvas layout is the source of truth for where a band
   is and how tall it is. Every row here is positioned and sized from THE VERY
   SAME NUMBERS, in the same frame, after the slew limiter has had its say — so
   a lane that packs six rows of rectangles gets a six-rows-tall row in the
   panel, at the same y, at every fractional state of every transition. Nothing
   here measures itself; nothing here has a height of its own.

   AND THEY SCROLL AS ONE SURFACE. This element is an ordinary flex item of
   .tl-view, which is the scroll container the canvas already lives in, so there
   is exactly ONE scroll offset and it is the browser's. Neither side can scroll
   independently because neither side has a scroller. (The earlier arrangement —
   an absolutely-positioned column with its own overflow — could not be made to
   agree with the canvas during a fling.)

   "MAKE THE LAYERS BLEND SEAMLESSLY TO THE WORKSPACE." The panel takes the
   colour the canvas paints itself (--tl-surface, what tokens() calls `panel`),
   carries no border, no radius and no shadow, and is separated from the plot by
   nothing at all. See the seam note in app.css.

   NO HOVER-DRIVEN LAYOUT. The detail word and the × appear on hover by OPACITY.
   Nothing moves, nothing reflows, nothing grows. The jelly rule stands.

   ── THE SWITCH ───────────────────────────────────────────────────────────────

   The founder, after an hour on a phone and an iPad: "The mobile works also,
   but theres not enough space on the screen, could we somehow show/hide the
   layers." That is ONE sentence about TWO different failures, and the switch
   below has to answer both with the same idea.

     · On a tablet the column is THERE and eating the plot — 232px of a 1024px
       iPad in landscape, permanently. He wants it gone and the space back.
     · On a phone the column was NOT there at all. app.css hid it under 760px,
       and with it went every route to adding a lane, removing one, grouping, or
       moving a layer's detail dial: those controls have no other home in the
       app. He wants it summoned.

   ONE CONTROL, ONE COMPOSITION, ONE CORNER. `.tl-lswitch` is the first thing
   on the layer bar — the strip that is already the panel's own chrome, already
   pinned to the bottom-left corner of the stage, and now the ONLY part of the
   panel that is on screen at every width in every state. Pressing it shows the
   column; pressing it again takes it away. Same glyph, same corner, same verb
   on a phone and on a desktop.

   THE WORD APPEARS EXACTLY WHEN THE THING IT NAMES DOES NOT. Open, the button
   is the glyph alone — the column is right there above it, saying what it is,
   and the bar's 232px will not seat a fourth worded control (the count already
   drops "shown" below 1181px to fit three). Closed, the glyph takes the word
   "Layers" and the chip treatment every other float-over-the-canvas element in
   this app uses, because then it is the only evidence the feature exists.

   AND IT DRIVES THE PATH THAT WAS ALREADY THERE. timeline.ts asks ONE question
   — does #layerPanel have any width (panelOn) — and paints the band names back
   into a 118px gutter when the answer is no. The switch does not answer that
   question and does not carry a second copy of it: it sets `display:none` on
   the panel, which makes clientWidth 0, which is the same answer the phone
   breakpoint used to give. There is exactly one notion of "is the panel there"
   and the canvas and the panel read it from the same element.

   BELOW 760px IT IS A DRAWER, NOT A COLUMN. app.css takes the panel out of
   flow there and floats it over the plot at the same left edge, which is the
   one arrangement that keeps the GEOMETRY LOCK literally true on a phone: the
   rows still sit at the lanes' own y, at the lanes' own heights, over the very
   lanes they name, and the one scroller is still the browser's. A bottom sheet
   — the app's other narrow idiom, and the obvious guess — cannot do that: a
   sheet has a geometry of its own, which is the one thing every row in this
   file is forbidden to have.

   WHERE THE STATE LIVES. localStorage, beside the arrangement itself (which
   layers, their order, their groups, every detail dial —
   layers.ts, same store, same reasoning). NOT the URL. `?v=&y=&s=` is a
   COORDINATE — the view, the year, the span — and it is meant to be shared:
   whether the person who sent you a link had their column open on a phone is
   not part of where they were standing, and inheriting it would be a stranger
   resizing your workspace. Unset means "whatever this screen's default is",
   so a first visit still gets a column on a desktop and a clear canvas on a
   phone; one press makes the choice this device's own and keeps it.
   ============================================================================= */

import { $, SelStore, clamp, fmtRange, fmtYear, setAttr, setHidden, setText } from './shared';
import { TAP_SLOP } from './gesture';
import {
  DETAIL_TEXT, DETAIL_WORDS, Layers, lanesOf, layerDef, planReveal, resetCatalogue, shortName,
  type Detail, type GNode, type LayerDef,
} from './layers';
import { SelCard } from './selcard';
import { AXIS_TOP, FOLD_MS, TL, laneParts } from './timeline';

const el2 = (t: string, c?: string, h?: string) => el(t, c, h);
const el = (t: string, c?: string, h?: string) => {
  const n = document.createElement(t);
  if (c) n.className = c;
  if (h != null) n.innerHTML = h;
  return n;
};

/* THE SWITCH'S GLYPH IS THE PANEL ITSELF: a frame, a column split off its left
   edge, and three rows in that column. It does not change between the two
   states — a glyph that flipped would read as two controls rather than one —
   so the state is carried by aria-pressed, by the word, and by whether the
   column it draws is standing beside it. */
const COLS = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true"><rect x="1.7" y="2.7" width="12.6" height="10.6" rx="1.6" stroke-width="1.3"/><path d="M6.5 2.7v10.6" stroke-width="1.3"/><path d="M3.5 5.9h1.6M3.5 8h1.6M3.5 10.1h1.6" stroke-width="1.1"/></svg>';


interface Row {
  el: HTMLElement;
  key: string;                       // matches the lane key: layer id, or 'g:<id>'
  type: 'layer' | 'group' | 'rest';
  g?: GNode;
}

/** Where the switch's answer is kept. See "WHERE THE STATE LIVES" above. */
const OPEN_KEY = 'tl-layers-open';
/** The width at or above which a column is the default. Same 760px seam every
 *  panel in this app turns into a sheet at — app.css and shell.css §13. */
const WIDE = '(min-width: 760px)';
/** Where a landing must not open the column by itself: a phone either way up,
 *  or a small touch tablet. */
const NARROW = '(max-width: 759px), (pointer: coarse) and (max-width: 1023px)';

export const LayerPanel = {
  host: null as HTMLElement | null,
  bar: null as HTMLElement | null,
  addBtn: null as HTMLButtonElement | null,
  swBtn: null as HTMLButtonElement | null,
  open: true,
  rows: [] as Row[],
  _lay: null as any,
  _pk: null as HTMLElement | null,
  _drag: null as null | { id: string; isG: boolean; x: number; y: number; live: boolean; slop: number },
  _dragEnd: 0,
  _built: false,
  _themes: null as HTMLButtonElement | null,
  _themesKey: '',
  _on: '',                           // the lane a touch reader chose (N12)

  init() {
    const host = this.host = $<HTMLElement>('#layerPanel');
    const bar = this.bar = $<HTMLElement>('#layerBar');
    if (!host) return;
    if (this._built) { this.build(); this.apply(); return; }
    this._built = true;
    this.open = this.readOpen();
    resetCatalogue();                   // the corpus is loaded by now — measure it
    Layers.load();

    host.addEventListener('click', e => this.onClick(e));
    host.addEventListener('pointerdown', e => this.onDown(e));
    window.addEventListener('pointermove', e => this.onMove(e));
    window.addEventListener('pointerup', () => this.onUp());
    /* POINTERCANCEL WAS MISSING, and on touch it is not an edge case — it is the
       ORDINARY ending. The browser fires it the moment it decides a touch belongs
       to a scroll or to iOS's selection magnifier, and this panel lives inside
       .tl-view's scroller, so that decision was being made a few pixels into
       every drag. With nothing listening, `_drag` stayed set and the ghost stayed
       parked on screen with no way to dismiss it. app.css §5 stops the browser
       claiming the gesture in the first place; this makes the failure survivable
       if anything ever claims it again. */
    window.addEventListener('pointercancel', () => this.onUp());
    document.addEventListener('pointerdown', e => {
      const t = e.target as HTMLElement;
      if (!t.closest('.tl-lpop') && !t.closest('[data-a="detail"]') && !t.closest('[data-lbar]')) closePops();
    }, true);

    /* THE TWO VERBS ARE BUTTONS THAT LOOK LIKE BUTTONS.
       The founder: "make add lane or add group more prominent — it's almost not
       seeable." They were borderless text in --tl-ink-2 on the panel's own
       surface, i.e. two words that read as a caption. The only way into the
       library was a label you had to already know was clickable.

       So each one is now a real bordered control with its own fill and a lead
       "+", built as ELEMENTS rather than a text label, because the glyph and
       the word carry different weight: the + is the affordance and stays quiet
       ink, the word is the language. app.css §THE BAR does the rest. */
    if (bar) {
      const mk = (verb: string, word: string) => {
        const b = el('button', 'tl-lbtn') as HTMLButtonElement;
        b.type = 'button';
        b.append(el('span', 'tl-lbtn__plus', verb), el('span', 'tl-lbtn__w', word));
        return b;
      };
      const add = this.addBtn = mk('+', 'Add lane');
      add.dataset.lbar = 'add';
      add.addEventListener('click', () => openLibrary(add));
      /* "+ GROUP IS HIDDEN, NOT GONE. "Also hide the + Group button for now" —
         and `for now` is load-bearing, so nothing behind it is touched. The
         button is still built, still titled and still wired to Layers.newGroup;
         it is only kept out of the reader's way. DELETE THE `grp.hidden` LINE
         AND IT IS BACK, with its place on the strip and its behaviour intact.

         WHAT A READER CAN STILL DO. Grouping is a whole feature and only its
         front door is shut: a group that already exists in a saved layout still
         draws its own row with its chevron, its count and its × to ungroup,
         and layers still drag into and out of it. The one thing that
         cannot be done is making a NEW empty group — which is exactly the verb
         on the button. So nothing anybody has can be stranded by this. */
      const grp = mk('+', 'Group');
      grp.dataset.lbar = 'group';
      grp.title = 'Make an empty group, then drag lanes into it';
      grp.addEventListener('click', () => { Layers.newGroup(); TL.ease(); });
      grp.hidden = true;
      const cnt = el('span', 'tl-lcount'); cnt.id = 'layerCount';
      /* THE SWITCH GOES FIRST, and it is the only member of this strip that
         survives the strip being closed — when the panel is away the bar keeps
         nothing but this one chip in the corner it always occupied. */
      const sw = this.swBtn = el('button', 'tl-lswitch') as HTMLButtonElement;
      sw.type = 'button';
      sw.dataset.lbar = 'switch';
      sw.append(el('span', 'tl-lswitch__g', COLS), el('span', 'tl-lswitch__w', 'Lanes'));
      sw.addEventListener('click', () => this.setOpen(!this.open, true, true));
      bar.append(sw, add, grp, cnt);
      /* THE THEMES ARE BELOW THE FOLD, SO THE FOLD SAYS SO. The default board
         is the prototype's "Top level": regions, then Themes — and at 1440×900
         the regions fill the window, so a first-time reader never learned that
         Culture and Ideas exist. One quiet line sits on the bar while (and only
         while) a group's row is under it, names what is down there, and takes
         the sheet to it. It is a signpost, not a control panel: no state, no
         settings, gone the moment the groups are on screen. */
      const th = this._themes = el('button', 'tl-lthemes') as HTMLButtonElement;
      th.type = 'button'; th.dataset.lbar = 'themes'; th.hidden = true;
      th.addEventListener('click', () => this.toThemes());
      bar.after(th);
      // the sheet moves without a new layout, so the signpost reads the scroll too
      let raf = 0;
      document.getElementById('tab-zoom')?.addEventListener('scroll', () => {
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = 0; if (this._lay) this.placeThemes(this._lay); });
      }, { passive: true });
    }
    /* The width can change under a stored answer — a rotation, a split view, a
       window dragged narrow — but only an UNSET answer follows the width. Once
       the reader has pressed the switch, that is this device's arrangement and
       a rotation is not a request to undo it. */
    if (typeof matchMedia !== 'undefined') {
      matchMedia(WIDE).addEventListener('change', () => {
        if (this.stored() === null) this.setOpen(this.readOpen(), false, true);
      });
    }
    this.apply();

    // Any change to the model rebuilds the rows and re-eases the workspace.
    Layers.subscribe(() => { this.build(); TL.fold(); TL.paint(); });
    TL.openGroup = openGroup;                         // the canvas's folded rows open through here
    TL.onLayout(lay => this.place(lay));
    this.build();
  },

  // ── the switch ────────────────────────────────────────────────────────────
  /** The reader's own answer, or null for "never asked". */
  stored(): boolean | null {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(OPEN_KEY) : null;
      if (raw === 'on') return true;
      if (raw === 'off') return false;
    } catch { /* private mode — the session still works, it just will not survive */ }
    return null;
  },
  /** …falling back to what this screen can afford: a column on anything at or
   *  above the sheet breakpoint, a clear canvas below it. That default is
   *  exactly the behaviour that shipped before the switch existed, so a first
   *  visit at any width sees no change at all. */
  readOpen(): boolean {
    const s = this.stored();
    if (s !== null) return s;
    return typeof matchMedia !== 'undefined' ? matchMedia(WIDE).matches : true;
  },
  /** Write the state onto the DOM. THIS IS THE WHOLE MECHANISM: `data-open` is
   *  a CSS hook and nothing more, and the one thing the CSS does with it is
   *  take the panel's width away — which is the same question timeline.ts's
   *  panelOn() was already asking of this element. No second flag, no second
   *  answer, no way for the canvas and the panel to disagree about who is
   *  naming the bands. */
  apply() {
    const on = this.open;
    if (this.host) this.host.dataset.open = String(on);
    if (this.bar) this.bar.dataset.open = String(on);
    const sw = this.swBtn;
    if (sw) {
      sw.setAttribute('aria-pressed', String(on));
      sw.setAttribute('aria-label', on ? 'Hide the lanes' : 'Show the lanes');
      sw.title = on
        ? 'Hide the lane names — they go back onto the chart'
        : 'Show the lane names — reorder, fold and add lanes';
    }
  },
  /**
   * Show or hide the column.
   *
   * THE CANVAS WIDTH JUST CHANGED, AND THAT IS A RESIZE, NOT A ZOOM. d0/d1 are
   * not touched here, so the v-span is not touched, so stepTick() cannot cross
   * a rung and the latched layout window cannot move: the year under any given
   * fraction of the plot is exactly where it was. What DOES change is `cw`, and
   * layout()'s own `_lastCw !== cw` test reads that as a new look and arrives
   * whole — the same treatment a window resize gets, and the reason this must
   * NOT call TL.ease(), which would ask for a ramp under a step change.
   *
   * One synchronous render is enough: size() reads clientWidth, which flushes
   * the style change above it, and render() ends by handing the finished lane
   * geometry to place() through TL.onLayout — so the rows land on the new
   * geometry in the SAME frame the canvas is drawn at it, which is what keeps
   * the lock at 0.000px across a collapse-and-expand.
   */
  setOpen(v: boolean, remember = true, reader = false) {
    /* A LANDING DOES NOT OPEN THE COLUMN ON A PHONE. Lab.tsx's flashLayer
       opens it to point at the row a search landed on; at 390px that column
       covered half the bar the reader had just landed on. Only the reader's
       own press (the switch, `reader`) opens it on a narrow or touch screen;
       there the canvas names the bands itself. */
    if (v && !this.open && !reader && typeof matchMedia !== 'undefined' && matchMedia(NARROW).matches) return;
    this.open = v;
    if (remember) {
      try { if (typeof localStorage !== 'undefined') localStorage.setItem(OPEN_KEY, v ? 'on' : 'off'); }
      catch { /* private mode, quota — the switch still works for this session */ }
    }
    closePops();
    this.apply();
    TL.render();
    // A mark's x moves with the gutter, so a card anchored to one is anchored
    // to where that mark USED to be. Same repair a pan makes (TL.onScroll).
    SelCard.reanchor();
  },

  /** AUDIT D20 · BRING A LANE INTO VIEW AND SAY WHICH. Once the fold clock
   *  has opened it (FOLD_MS), the sheet moves the least it can to show the
   *  lane whole, under the axis and over the bar — never past the top, so
   *  nothing above it is clipped by the move — and its row takes the found
   *  flash. Read off the canvas's lane geometry, so it works with the column
   *  closed too. */
  locate(id: string) {
    setTimeout(() => {
      const lay = this._lay, sc = TL.scroller(), cv = document.getElementById('zoomCanvas');
      if (!lay || !sc || !cv) return;
      const L = lay.lanes.find((x: any) => x.key === id); if (!L) return;
      const port = sc.getBoundingClientRect(), top = cv.getBoundingClientRect().top + L.top;
      const bar = this.bar && !this.bar.hidden ? this.bar.getBoundingClientRect().top : port.bottom;
      const lo = port.top + AXIS_TOP + 4, hi = Math.min(port.bottom, bar) - 8;
      const dy = top < lo ? top - lo : top + L.h > hi ? Math.min(top + L.h - hi, top - lo) : 0;
      if (Math.abs(dy) > 1) TL.scrollBy(dy);
      const row = this.host?.querySelector(`.tl-lrow[data-lid="${CSS.escape(id)}"]`) as HTMLElement | null;
      if (row) {
        row.classList.remove('is-found'); void row.offsetWidth; row.classList.add('is-found');
        setTimeout(() => row.classList.remove('is-found'), 1600);
      }
    }, FOLD_MS + 120);
  },

  /** Rebuild the rows. Structure only — never geometry; place() owns that. */
  build() {
    const host = this.host; if (!host) return;
    host.textContent = '';
    this.rows = [];
    for (const nd of Layers.root) {
      if (nd.t === 'L') { this.pushLayer(nd.id, false); continue; }
      const g = nd;
      // A GROUP SHOWING NOTHING IS ONE ROW (see app.css): the whole row opens
      // it. A group showing ANY lane reads as open — ▾, its lanes — and what it
      // still folds away follows as one quiet row below them ("+ Art ·
      // Literature"), which opens the rest.
      const folded = Layers.foldedKids(g);
      const isFold = folded.length > 0 && folded.length === g.kids.length;
      const gh = el('div', 'tl-lrow tl-lrow--group' + (isFold ? ' tl-lrow--fold' : ''));
      gh.dataset.gid = g.id;
      const chev = el('button', 'tl-lchev', isFold ? '›' : '⌄') as HTMLButtonElement;
      chev.type = 'button'; chev.dataset.a = 'collapse';
      chev.title = isFold ? `Open ${g.name}` : `Fold ${g.name} back to one row`;
      chev.setAttribute('aria-expanded', String(!isFold));
      const nm = el('div', 'tl-lname tl-lname--group'); nm.textContent = g.name; nm.dataset.a = 'gdrag';
      if (isFold) gh.title = `${g.name}: ${folded.map(shortName).join(' · ')} — click to open`;
      const ct = el('div', 'tl-lcnt'); ct.textContent = isFold ? String(g.kids.length) : '';
      const x = el('button', 'tl-lx tl-licon') as HTMLButtonElement;
      x.type = 'button'; x.dataset.a = 'ungroup'; x.title = 'Ungroup — the lanes stay, the group goes';
      x.innerHTML = ICON_X; x.setAttribute('aria-label', 'Ungroup ' + g.name);
      gh.append(chev, nm, ct, x);
      host.append(gh);
      this.rows.push({ el: gh, key: 'g:' + g.id, type: 'group', g });
      for (const k of g.kids) if (Layers.visible(k.id)) this.pushLayer(k.id, true);
      if (folded.length && !isFold) {
        // a BUTTON, not a div (review round 2, #5): it is the only way to the
        // rest of the group, so it has to take focus and answer Enter and Space
        const rest = el('button', 'tl-lrow tl-lrow--rest tl-lrow--in') as HTMLButtonElement;
        rest.type = 'button'; rest.dataset.gid = g.id; rest.dataset.a = 'open';
        rest.textContent = '+ ' + folded.map(shortName).join(' · ');
        rest.title = `Open the rest of ${g.name}`;
        host.append(rest);
        this.rows.push({ el: rest, key: 'r:' + g.id, type: 'rest', g });
      }
    }
    /* THE READOUT IS A COUNT, NOT A RATIO. It used to say "7/9 shown", which
       only ever had two different numbers in it because a lane could be present
       and hidden. With hiding gone every lane on the board is drawn, so the
       ratio could say nothing but "9/9" — a fraction whose halves are always
       equal is a fraction the reader has to read twice to learn nothing. */
    const cnt = document.getElementById('layerCount');
    if (cnt) {
      cnt.textContent = '';
      cnt.append(
        document.createTextNode(String(Layers.ids().length)),
        el('span', 'tl-lcount__w', ' lanes'),                // dropped when the panel narrows
      );
    }
    /* AN EMPTY LIBRARY IS A STATE, NOT AN ABSENCE. When everything is already
       on the board there is nothing to add — but a button that disappears at
       that moment takes the reader's only route to the library with it, and
       they have no way to learn it will come back the moment they remove a
       layer. So it stays, in the dashed + tertiary-ink treatment the cube's
       chain already uses for "this slot is empty", still clickable, and the
       popover it opens says so in words. */
    const add = this.addBtn;
    if (add) {
      const left = Layers.library().length;
      add.dataset.empty = String(left === 0);
      add.title = left
        ? `Add one of ${left} more lanes`
        : 'Every lane is already on the board — remove one and it comes back here';
      // SPEC-2 E: one quiet "+ Add lane"; the count lives in its tooltip
      add.title += ` · ${Layers.ids().length} lanes on the board`;
    }
    const cntEl = document.getElementById('layerCount'); if (cntEl) cntEl.hidden = true;
    this.bundle();
    if (this._lay) this.place(this._lay);
  },

  /* SPEC-2 E · TWO LEVELS, READ OFF THE BOARD. The owner: "Make the vertical
     hierarchy simple, and grouping clear". Consecutive top-level lanes that
     share a region ("Europe · Essentials", "Europe · States & empires") are one
     GROUP: the first carries the group's name (13/600, ink, its dot) on a line
     of its own, and every lane reads only its own part (12/500, ink-3,
     indented) — the region is said once. Only the last lane of a group keeps
     the rule under it; the canvas leaves the group line its room (GRP_LINE). */
  _groups: [] as { g: string; el: HTMLButtonElement; keys: string[] }[],
  bundle() {
    const rows = this.rows.filter(r => r.type === 'layer' && !r.el.classList.contains('tl-lrow--in'));
    let prev: string | null | undefined;
    // THE GROUP'S NAME IS A BUTTON OF ITS OWN, on the host rather than inside a
    // lane's row, so it can stick at the top of its band while any of its lanes
    // is on screen (a row clips) and so it stays when its lanes fold away
    this.host?.querySelectorAll('.tl-lgrp').forEach(n => n.remove());
    this._groups = [];
    rows.forEach((r, i) => {
      const d = layerDef(r.el.dataset.lid || r.key); if (!d) return;
      // a lane for now stands alone, so it keeps its whole name ("Europe · Science")
      const p = r.el.classList.contains('tl-lrow--temp') ? { group: null, lane: d.name } : laneParts(d.name);
      const nm = r.el.querySelector('.tl-lname') as HTMLElement | null;
      const first = p.group === null || p.group !== prev;
      const nx = rows[i + 1] && !rows[i + 1].el.classList.contains('tl-lrow--temp') ? layerDef(rows[i + 1].el.dataset.lid || rows[i + 1].key) : null;
      const cont = p.group !== null && !!nx && laneParts(nx.name).group === p.group;
      r.el.classList.toggle('tl-lrow--b', p.group !== null);
      r.el.classList.toggle('is-first', p.group !== null && first);
      r.el.classList.toggle('is-cont', cont);
      r.el.classList.toggle('tl-lrow--solo', p.group === null);
      if (nm) nm.textContent = p.lane;
      if (p.group !== null && first) {
        const gname = p.group;
        const b = el('button', 'tl-lgrp') as HTMLButtonElement;
        b.type = 'button';
        // AUDIT D19 · ONE ROW PATTERN: chevron · name · count, the same row a
        // theme group reads ("› Culture 3"), folded or open
        b.append(el('span', 'tl-lchev tl-lgrp__chev', '⌄'), el('span', 'tl-lgrp__n', gname), el('span', 'tl-lgrp__c', ''));
        // Enter and Space come with the element; the canvas's folded row is the
        // other half of the same button (timeline.ts foldAt)
        b.addEventListener('click', () => TL.toggleRegion(gname));
        this.host?.append(b);
        this._groups.push({ g: gname, el: b, keys: [r.key] });
        r.el.dataset.grp = gname;
      } else {
        delete r.el.dataset.grp;
        if (p.group !== null && this._groups.length && this._groups[this._groups.length - 1].g === p.group) {
          this._groups[this._groups.length - 1].keys.push(r.key);
        }
      }
      prev = p.group;
    });
  },

  /** SPEC-2 E: each region group's name — at its first lane's first row of
   *  marks, STUCK under the axis while the group runs on past the window's top,
   *  and on the folded row ("Europe · 2") when the group is folded. */
  placeGroups(byKey: Map<string, any>) {
    const st = TL.scrollState();
    // flush under the masthead strip, which follows the scroll (app.css .tl-layers::before)
    const winTop = st.top + AXIS_TOP + 1;
    this.host?.style.setProperty('--tl-lp-top', st.top + 'px');
    for (const G of this._groups) {
      const folded = TL.regionFolded(G.g);
      const head = byKey.get('rg:' + G.g);
      const n = G.keys.length;
      // every write below is guarded (shared.ts, setHidden): this runs on every
      // paint, and an unchanged attribute re-set re-styled the document root
      setAttr(G.el, 'aria-expanded', String(!folded));
      setAttr(G.el, 'title', folded ? `${G.g}: ${n} lanes — open` : `Fold ${G.g} to one row`);
      setText(G.el.querySelector('.tl-lgrp__c'), folded ? String(n) : '');
      setText(G.el.querySelector('.tl-lgrp__chev'), folded ? '›' : '⌄');
      let y: number | null = null, stuck = false;
      if (head) {
        // on its own header row; open, it sticks while its lanes run on
        const y0 = head.top + Math.max(0, (head.h - 20) / 2);
        const Ls = folded ? [] : G.keys.map(k => byKey.get(k)).filter(Boolean);
        const Ln = Ls[Ls.length - 1];
        const yy = Ln ? Math.max(y0, Math.min(winTop, Ln.top + Ln.h - 22)) : y0;
        y = yy; stuck = yy > y0 + 0.5;
      }
      setHidden(G.el, y === null);
      if (y !== null) G.el.style.top = y + 'px';
      G.el.classList.toggle('is-stuck', stuck);
    }
  },

  pushLayer(id: string, indent: boolean) {
    const host = this.host!;
    const d = layerDef(id); if (!d) return;
    const shut = Layers.isShut(id);
    const r = el('div', 'tl-lrow tl-lrow--layer' + (indent ? ' tl-lrow--in' : '') + (shut ? ' tl-lrow--shut' : ''));
    r.dataset.lid = id;
    if (id === this._on) r.classList.add('is-on');
    // THE SAME CHEVRON A GROUP HAS: every lane folds to one row that keeps its name
    const chev = el('button', 'tl-lchev', shut ? '›' : '⌄') as HTMLButtonElement;
    chev.type = 'button'; chev.dataset.a = 'lfold';
    chev.title = shut ? `Open ${d.name}` : `Fold ${d.name} to one row`;
    chev.setAttribute('aria-label', chev.title);
    chev.setAttribute('aria-expanded', String(!shut));
    const dot = el('span', 'tl-ldot');
    dot.style.background = d.si === null ? 'var(--tl-ink-3)' : `var(--s${d.si + 1})`;
    const nm = el('div', 'tl-lname'); nm.textContent = d.name; nm.dataset.a = 'drag';
    nm.title = d.name + ' — drag to reorder';
    /* QUIET ICON BUTTONS, NOT BOXED WORDS. The owner (10. 12. 2026) on the
       lane row's boxed "detail" chip and its ×: "these are horrible design".
       The two controls are 24px icons with no border and no fill at rest,
       shown on the row's hover or focus (on touch: always, at reduced weight),
       and the words live in their names and tooltips. */
    const lv = el('button', 'tl-ldetail tl-licon') as HTMLButtonElement;
    lv.type = 'button'; lv.dataset.a = 'detail';
    lv.innerHTML = ICON_DETAIL;
    lv.title = `How much of this lane to show (now: ${DETAIL_WORDS[Layers.detail(id)]}) — click to choose`;
    lv.setAttribute('aria-label', `${DIAL_WORDS[Layers.detail(id)]} — ${d.name}`);
    const x = el('button', 'tl-lx tl-licon') as HTMLButtonElement;
    x.type = 'button'; x.dataset.a = 'remove'; x.title = 'Remove — it goes back to the library';
    x.innerHTML = ICON_X; x.setAttribute('aria-label', 'Remove ' + d.name);
    if (Layers.tempOf(id)) {
      /* A TEMPORARY LANE CARRIES ITS OWN MESSAGE. The landing toast that used
         to say "Opened Music for now" is gone, so the row says it, on one line
         and in full view from the moment of the landing: "Music · for now",
         then a quiet Keep and a ✕. */
      /* AUDIT D19: a tint and a Keep pill say "for now" — the words went to
         the name's tooltip, the stripes went with the second pattern. */
      r.classList.add('tl-lrow--temp');
      nm.title = d.name + ' — opened for now. Keep it, or ✕ to let it go';
      const keep = el('button', 'tl-ltemp', 'Keep') as HTMLButtonElement;
      keep.type = 'button'; keep.dataset.a = 'keep'; keep.title = 'Opened for now — keep this lane on your board';
      const no = el('button', 'tl-ltemp--x tl-licon') as HTMLButtonElement;
      no.type = 'button'; no.dataset.a = 'dismiss'; no.title = 'Dismiss — the board goes back to what it was';
      no.innerHTML = ICON_X;
      no.setAttribute('aria-label', 'Dismiss ' + d.name);
      // the three travel together: when the name is long they wrap as one line
      const bar = el('span', 'tl-ltempbar'); bar.append(keep, no);
      r.append(chev, dot, nm, bar);
    } else r.append(chev, dot, nm, lv, x);
    host.append(r);
    this.rows.push({ el: r, key: shut ? 'c:' + id : id, type: 'layer' });
  },

  /* ── THE LOCK ─────────────────────────────────────────────────────────────
     top and height come straight off the lane, every frame, drawn geometry and
     not target geometry. A collapsed group stands in for the bands it is
     hiding, so its row is as tall as its header strip plus every child band. */
  place(lay: any) {
    this._lay = lay;
    const host = this.host; if (!host || !lay) return;
    host.style.height = lay.H + 'px';
    const byKey = new Map<string, any>();
    for (const L of lay.lanes) byKey.set(L.key, L);
    for (const r of this.rows) {
      const L = byKey.get(r.key);
      if (!L) { r.el.style.display = 'none'; continue; }
      r.el.style.display = '';
      // a folded group's lanes are not drawn any more, so its row is just its row
      const h = L.h;
      r.el.style.top = L.top + 'px';
      r.el.style.height = Math.max(0, h) + 'px';
      // the label line sits where the lane's FIRST row of marks sits, so the row
      // reads as that band's name rather than as a floating caption
      const shut = r.key.startsWith('c:');
      const pad = r.type !== 'layer' ? 0 : shut ? Math.max(0, (h - 20) / 2) : clamp(L.headH - 3, 0, Math.max(0, h - 20));
      // the group's name has its own header row now, so every lane is alike
      const padTop = pad;
      r.el.style.paddingTop = padTop + 'px';
      r.el.classList.toggle('is-thin', h < 26);
      /* AUDIT D7 · A SUB-LANE WITH NOTHING IN IT SAYS NOTHING. Zoomed to a
         century where Middle East & Africa has no Essentials, that lane is a
         22px sliver under its group's name, and its label was drawn over the
         heading. A lane of a group that holds no marks, or whose row has no
         room for its line under the group's name, hides its label (by
         visibility, so nothing reflows). Solo and temporary lanes keep theirs:
         they are their own heading. */
      if (r.type === 'layer' && !shut) {
        const empty = !(L.spreads?.length || L.events?.length || L.pockets?.length);
        const grouped = r.el.classList.contains('tl-lrow--b') && !r.el.classList.contains('tl-lrow--temp');
        r.el.classList.toggle('is-mute', grouped && (empty || h < padTop + 16));
      }
    }
    this.placePocket(lay, byKey);
    this.placeThemes(lay);
    this.placeGroups(byKey);
    this.placeSel(lay);
  },

  /** SPEC-2 E: the selected thing's GROUP header carries a small cue, so the
   *  reader knows where on the board they are. */
  _selG: '' as string,
  placeSel(lay: any) {
    const id = SelStore.id;
    let at = '';
    if (id) for (const L of lay.lanes) {
      if (L.isGroupHead || L.dying) continue;
      if (L.spreads.some((v: any) => v.it.id === id) || L.events.some((e: any) => e.id === id)) { at = L.key; break; }
    }
    let g = '';
    if (at) {
      const i = this.rows.findIndex(r => r.key === at);
      for (let j = i; j >= 0; j--) { const ds = this.rows[j].el.dataset.grp; if (ds) { g = this.rows[j].key; break; } if (!this.rows[j].el.classList.contains('tl-lrow--b')) break; }
      if (!g && i >= 0 && !this.rows[i].el.classList.contains('tl-lrow--b')) g = at;
    }
    if (g === this._selG) return;
    this._selG = g;
    for (const r of this.rows) r.el.classList.toggle('is-selgrp', r.key === g);
    for (const G of this._groups) G.el.classList.toggle('is-sel', G.keys[0] === g);
  },

  /** Which groups have their row under the fold (the bar's top edge), from the
   *  drawn geometry — so the signpost is right whether the column is open or
   *  the canvas is naming its own bands. */
  groupsBelow(lay: any): { L: any; g: GNode }[] {
    const sc = TL.scroller(), cv = document.getElementById('zoomCanvas');
    const bar = this.bar;
    if (!sc || !cv || !bar || bar.hidden || !sc.clientHeight) return [];
    // at the foot of the sheet nothing is below, whatever the bar is covering
    if (sc.scrollTop >= sc.scrollHeight - sc.clientHeight - 2) return [];
    // AUDIT D7: while the signpost is up its own top is the fold — a group
    // whose row sits behind it is as hidden as one below the bar
    const th = this._themes;
    const edge = th && !th.hidden && th.offsetParent ? th.getBoundingClientRect().top : bar.getBoundingClientRect().top;
    const fold = Math.min(sc.getBoundingClientRect().bottom, edge) - 6;
    const top = cv.getBoundingClientRect().top;
    const out: { L: any; g: GNode }[] = [];
    for (const L of lay.lanes) {
      if (!L.isGroupHead || !L.grp || L.key.startsWith('r:') || L.dying) continue;
      if (top + L.top + Math.min(L.h, 20) > fold) out.push({ L, g: L.grp });
    }
    return out;
  },
  placeThemes(lay: any) {
    const th = this._themes; if (!th) return;
    const below = this.groupsBelow(lay);
    const names = below.map(b => b.g.name);
    const key = names.join(', ');
    if (key === this._themesKey) return;            // nothing to write this frame
    this._themesKey = key;
    th.hidden = !names.length;
    if (!names.length) return;
    th.textContent = '';
    // SPEC-2 E: the groups under the fold, named — "Culture, Ideas ↓"
    th.append(el('span', 'tl-lthemes__n', key), el('span', 'tl-lthemes__a', '↓'));
    th.title = `Scroll down to ${key}`;
    th.setAttribute('aria-label', `Scroll down to ${key}`);
  },
  /** Bring the groups under the fold onto the screen, the last one just clear
   *  of the bar. Rows only — nothing opens; each folded row says what it holds. */
  toThemes() {
    const lay = this._lay, sc = TL.scroller(); if (!lay || !sc) return;
    const below = this.groupsBelow(lay); if (!below.length) return;
    const last = below[below.length - 1].L;
    const cv = document.getElementById('zoomCanvas'); if (!cv) return;
    const fold = Math.min(sc.getBoundingClientRect().bottom, this.bar!.getBoundingClientRect().top) - 12;
    TL.scrollBy(cv.getBoundingClientRect().top + last.top + last.h - fold);
  },

  /* §6 · BESIDE AN OPEN POCKET THE PANEL SAYS WHAT IT IS. The owner: "no need
     for stages, events and we coudl give some info about it in the left menu".
     So no group names — "1526 – 1867 · dynasty", then a one-line about
     (clamped to three), with a 2px stroke in the block's colour. Same lock as
     the rows: placed from the canvas's drawn object, every frame.
     ROUND 2: it starts at the OBJECT'S top — the header bar the block became —
     and its stroke ends at the pocket's foot, exactly; the first line sits
     level with the header's title. Never above the lane's own name. */
  placePocket(lay: any, byKey: Map<string, any>) {
    const host = this.host; if (!host) return;
    let P: any = null, L0: any = null;
    for (const L of lay.lanes) for (const p of (L.pockets || [])) if (p.id === TL.pocket && p.h > 0.5) { P = p; L0 = L; }
    const el = this._pk || (this._pk = this.makePocket());
    if (!P || !byKey.has(L0.key)) { setHidden(el, true); return; }   // every paint: guarded
    if (el.parentNode !== host) host.append(el);
    setHidden(el, false);
    const row = this.rows.find(r => r.key === L0.key);
    el.classList.toggle('tl-lpocket--in', !!row && row.el.classList.contains('tl-lrow--in'));
    const nameFoot = L0.top + Math.max(0, L0.headH - 3) + 20;  // the lane name row (place(): pad + 20px line)
    const top = Math.max(L0.top + L0.headH + P.yHead, nameFoot);
    const foot = L0.top + L0.headH + P.y + P.h;
    el.style.top = top + 'px';
    el.style.height = Math.max(0, foot - top) + 'px';
    el.style.setProperty('--hh', Math.max(14, P.hHead - (top - (L0.top + L0.headH + P.yHead))) + 'px');
    el.style.opacity = String(clamp(P.hT > 0 ? P.h / P.hT : 0, 0, 1));
    el.style.setProperty('--c', `var(--tl-cat-${P.cat})`);
    // years go through the one shared formatter (audit: one year format)
    const k = `${P.end > P.start ? fmtRange(P.start, P.end) : fmtYear(P.start)}${P.kind ? ' · ' + P.kind : ''}`;
    if (el.dataset.k !== P.id + k) {
      el.dataset.k = P.id + k;
      el.dataset.id = P.id;
      (el.querySelector('.tl-lpocket__n') as HTMLElement).textContent = P.name;
      (el.querySelector('.tl-lpocket__k') as HTMLElement).textContent = k;
      const open = el.querySelector('.tl-lpocket__open') as HTMLElement;
      open.title = P.about ? `${P.name} — ${P.about}` : P.name;
      open.setAttribute('aria-label', `Open the card for ${P.name}`);
      const x = el.querySelector('.tl-lpocket__x') as HTMLElement;
      x.setAttribute('aria-label', `Collapse ${P.name}`);
      x.title = `Collapse ${P.name}`;
    }
  },
  /* ROUND 3 · THE DETAIL NAMES IT, AND IT IS A HANDLE. The owner (11. 12.
     2026): "the heading on left should also say mozart and show minimal
     information, also a button to collapse him. i should be able to click the
     left detail to open the mozart window". So: the name, the quiet years and
     kind under it, no summary (that is the card's), and on the right of the
     name the card's own Collapse glyph — rows with the arrow turned back up
     into them — which folds the pocket exactly as the card's Collapse does
     (TL.togglePocket; the card's row follows through syncInside). Anywhere else
     on the detail is the bar: select it and open its card beside the bar, the
     way a click on the bar does, so a block already in view never moves. Built
     once; placePocket only writes its words. */
  makePocket(): HTMLElement {
    const el = el2('div', 'tl-lpocket');
    const hd = el2('div', 'tl-lpocket__hd');
    const open = el2('button', 'tl-lpocket__open') as HTMLButtonElement;
    open.type = 'button';
    open.append(el2('span', 'tl-lpocket__n', ''), el2('span', 'tl-lpocket__k', ''));
    const x = el2('button', 'tl-lpocket__x') as HTMLButtonElement;
    x.type = 'button';
    x.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"'
      + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
      + '<path d="M3 2.75h10M3 6.25h10"/><path d="M8 8.75v4.75M5.75 11 8 8.75l2.25 2.25"/></svg>';
    hd.append(open, x);
    el.append(hd);
    el.addEventListener('click', e => {
      e.stopPropagation();                       // not a row: the panel's own click has nothing here
      const id = el.dataset.id; if (!id) return;
      if ((e.target as HTMLElement).closest('.tl-lpocket__x')) {
        if (TL.pocket === id) TL.togglePocket(id);
        return;
      }
      const b = TL.markBox(id);
      // the bar's own path (timeline.ts pointerup): select, card beside the bar
      if (b) SelCard.select(id, TL.rectOf(b));
      else SelCard.go(id);                       // not drawn: the landing, which moves only if it must
    });
    return el;
  },

  // ── the five operations ───────────────────────────────────────────────────
  onClick(e: Event) {
    if (performance.now() - this._dragEnd < 250) return;     // the lift that ended a drag
    const t = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
    const row = (e.target as HTMLElement).closest('.tl-lrow') as HTMLElement | null;
    const lid = row?.dataset.lid, gid = row?.dataset.gid;
    // THE WHOLE FOLDED ROW OPENS IT — everywhere but its ungroup ×.
    if (gid && row!.classList.contains('tl-lrow--fold') && t?.dataset.a !== 'ungroup') {
      openGroup(gid); return;
    }
    // …and so does a folded lane's, everywhere but its own controls
    if (lid && row!.classList.contains('tl-lrow--shut') && !['remove', 'detail', 'dismiss', 'keep'].includes(t?.dataset.a || '')) {
      Layers.setShut(lid, false); return;
    }
    if (!t) return;
    switch (t.dataset.a) {
      case 'collapse': if (gid) foldOrOpen(gid); break;
      case 'lfold': if (lid) Layers.setShut(lid, true); break;
      case 'open': if (gid) {
        openGroup(gid);
        // the row that had focus was rebuilt away; from the keyboard (a click
        // with no pointer behind it), hand focus to the group's own chevron
        if ((e as MouseEvent).detail === 0) {
          (this.host?.querySelector(`.tl-lrow--group[data-gid="${CSS.escape(gid)}"] .tl-lchev`) as HTMLElement | null)?.focus();
        }
      } break;
      case 'keep': if (lid) Layers.keep(lid); break;
      case 'dismiss': if (lid) {
        if (Layers.tempOf(lid) === 'add') {
          TL.closeLayer(lid);
        }
        Layers.dismiss(lid);
        letGoIfUndrawn([lid]);
      } break;
      case 'ungroup': if (gid) Layers.ungroup(gid); break;
      case 'remove': if (lid) {
        // hand the lane to the slew limiter at the index it was standing in, so
        // it closes where it stood instead of disappearing between two frames
        TL.closeLayer(lid);
        Layers.remove(lid);
      } break;
      case 'detail': if (lid) openDetail(t, lid); break;
      // AUDIT N12: on touch a tap on a lane's name chooses it, and only the
      // chosen lane shows its controls (app.css §6); a second tap lets go
      case 'drag': if (lid && row && typeof matchMedia !== 'undefined' && matchMedia('(hover: none)').matches) {
        const on = !row.classList.contains('is-on');
        this.host?.querySelectorAll('.tl-lrow.is-on').forEach(n => n.classList.remove('is-on'));
        row.classList.toggle('is-on', on);
        this._on = on ? lid : '';                  // survives the next build()
      } break;
    }
  },

  // ── drag: live move, root ⇄ group, both directions ────────────────────────
  onDown(e: PointerEvent) {
    const t = (e.target as HTMLElement).closest('[data-a="drag"],[data-a="gdrag"]') as HTMLElement | null;
    if (!t || e.button !== 0) return;
    e.preventDefault();
    const isG = t.dataset.a === 'gdrag';
    const host = (e.target as HTMLElement).closest('.tl-lrow') as HTMLElement;
    const id = isG ? host.dataset.gid! : host.dataset.lid!;
    // CAPTURE THE POINTER. The move/up listeners are on `window`, which is enough
    // for a mouse; a finger that leaves the row mid-drag can have its events
    // retargeted or swallowed without one, and the drop lands nowhere.
    try { t.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    // 4px was this panel's own mouse threshold and it keeps it; a finger gets
    // the touch slop (see gesture.ts) because a fingertip's centroid rolls
    // several pixels just pressing down, and at 4px every tap on a layer name
    // became a reorder.
    this._drag = { id, isG, x: e.clientX, y: e.clientY, live: false, slop: e.pointerType === 'mouse' ? 4 : TAP_SLOP };
  },
  onMove(e: PointerEvent) {
    const d = this._drag; if (!d) return;
    if (!d.live) {
      if (Math.abs(e.clientY - d.y) + Math.abs(e.clientX - d.x) < d.slop) return;
      d.live = true; closePops();
      ghost().style.display = 'block';
      ghost().textContent = d.isG
        ? (Layers.root.find(n => n.t === 'G' && n.id === d.id) as GNode | undefined)?.name || ''
        : layerDef(d.id)?.name || '';
      document.body.classList.add('tl-dragging');
    }
    const gh = ghost();
    gh.style.left = (e.clientX + 12) + 'px';
    gh.style.top = (e.clientY - 10) + 'px';
    const slot = this.slotAt(e.clientY);
    if (slot && Layers.moveTo(d.id, d.isG, slot.list, slot.i)) {
      const sel = this.rows.find(r => r.key === (d.isG ? 'g:' + d.id : d.id));
      if (sel) sel.el.classList.add('is-dragging');
    }
  },
  onUp() {
    if (!this._drag) return;
    const live = this._drag.live;
    this._drag = null;
    // A PRESS THAT NEVER BECAME A DRAG IS A CLICK, and rebuilding here would
    // replace the row under the pointer before its click event fires — which is
    // why a folded group only ever opened from its 13px chevron.
    if (!live) return;
    this._dragEnd = performance.now();
    ghost().style.display = 'none';
    document.body.classList.remove('tl-dragging');
    this.build();
  },
  /** Every legal insertion point: over the root rows, and inside every open group. */
  slotAt(py: number): { list: any; i: number } | null {
    const cands: { list: any; i: number; y: number }[] = [];
    const push = (list: any, i: number, y: number) => cands.push({ list, i, y });
    for (const r of this.rows) {
      if (r.el.style.display === 'none') continue;
      const b = r.el.getBoundingClientRect();
      if (r.type === 'layer') {
        const w = Layers.walk().find(x => x.n.t === 'L' && x.n.id === (r.el.dataset.lid || r.key));
        if (!w) continue;
        push(w.list, w.i, b.top); push(w.list, w.i + 1, b.bottom);
      } else if (r.g) {
        const i = Layers.root.indexOf(r.g);
        push(Layers.root, i, b.top);
        if (r.g.collapsed) push(Layers.root, i + 1, b.bottom);
        else if (!r.g.kids.length) push(r.g.kids, 0, b.bottom);      // drop INTO an empty group
      }
    }
    const last = this.rows.filter(r => r.el.style.display !== 'none').pop();
    if (last) push(Layers.root, Layers.root.length, last.el.getBoundingClientRect().bottom);
    let best: any = null, bd = 1e9;
    for (const c of cands) { const d = Math.abs(py - c.y); if (d < bd) { bd = d; best = c; } }
    return best;
  },
};

/** The detail dial's own label, said as a phrase. */
const DIAL_WORDS: readonly string[] = ['less detail', 'detail', 'more detail'];
const svgI = (d: string) => `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">${d}</svg>`;
/** three sliders: how much of the lane to show */
const ICON_DETAIL = svgI('<path d="M3 4.5h10M3 8h10M3 11.5h10"/><circle cx="6" cy="4.5" r="1.6" fill="currentColor" stroke="none"/><circle cx="10.5" cy="8" r="1.6" fill="currentColor" stroke="none"/><circle cx="7.5" cy="11.5" r="1.6" fill="currentColor" stroke="none"/>');
const ICON_X = svgI('<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>');

// ── opening and folding a group ─────────────────────────────────────────────
/** The selection does not outlive the only lane that was drawing it — the
 *  rule ✕ on a temporary lane has always followed, and folding now shares. */
function letGoIfUndrawn(ids: string[]) {
  const sel = SelStore.id;
  if (sel && planReveal(sel).need !== 'ready' && lanesOf(sel).some(l => ids.includes(l.id))) SelCard.select(null, null);
}
/** The chevron: fold a group that shows anything, open one that shows nothing.
 *  Lanes a landing added for now leave through the closing path, in place. */
export function foldOrOpen(gid: string) {
  const g = Layers.root.find(n => n.t === 'G' && n.id === gid) as GNode | undefined;
  if (!g) return;
  if (g.collapsed && Layers.foldedKids(g).length === g.kids.length) { openGroup(gid); return; }
  const added = g.kids.filter(k => Layers.tempOf(k.id) === 'add').map(k => k.id);
  for (const id of added) TL.closeLayer(id);
  const gone = Layers.collapse(gid);
  letGoIfUndrawn([...gone, ...g.kids.map(k => k.id)]);
}
/**
 * Open a group whole, and BRING IT INTO VIEW. The themes live at the foot of
 * the board, so opening one used to grow five bands below the fold and leave
 * the reader looking at the row they had just clicked. Once the bands have
 * grown in (one FOLD_MS), the sheet moves just far
 * enough to show them — the group's own header stays on screen.
 */
export function openGroup(gid: string) {
  Layers.openGroup(gid);
  setTimeout(() => {
    const sc = TL.scroller(); if (!sc || !sc.clientHeight) return;
    const head = document.querySelector(`#layerPanel .tl-lrow[data-gid="${CSS.escape(gid)}"]`) as HTMLElement | null;
    const g = Layers.root.find(n => n.t === 'G' && n.id === gid) as GNode | undefined;
    if (!head || !g) return;
    const last = g.kids.length
      ? document.querySelector(`#layerPanel .tl-lrow[data-lid="${CSS.escape(g.kids[g.kids.length - 1].id)}"]`) as HTMLElement | null
      : null;
    const port = sc.getBoundingClientRect();
    const top = head.getBoundingClientRect().top, bottom = (last || head).getBoundingClientRect().bottom;
    const over = bottom - (port.bottom - 40);
    if (over <= 0) return;
    TL.scrollBy(Math.min(over, top - port.top - 40));
  }, FOLD_MS + 120);
}

// ── the two popovers ─────────────────────────────────────────────────────────
// Fixed to the viewport and parented to <body>: a popover inside the scrolling
// surface would travel with the surface while the reader is reading it.
let _ghost: HTMLElement | null = null;
function ghost() {
  if (!_ghost) { _ghost = el('div', 'tl-lghost'); document.body.appendChild(_ghost); }
  return _ghost;
}
let _pop: HTMLElement | null = null;
function pop() {
  if (!_pop) { _pop = el('div', 'tl-lpop'); document.body.appendChild(_pop); }
  return _pop;
}
export function closePops() {
  if (_pop) _pop.style.display = 'none';
  document.querySelectorAll('.tl-ldetail.is-open').forEach(n => n.classList.remove('is-open'));
}
function place(anchor: HTMLElement) {
  const p = pop();
  p.style.display = 'block';
  p.style.top = '-9999px';                       // measure before deciding which way to open
  const r = anchor.getBoundingClientRect();
  const h = p.offsetHeight;
  p.style.left = Math.max(8, Math.min(r.left, innerWidth - p.offsetWidth - 10)) + 'px';
  // FLIP RATHER THAN SLIDE. "+ Add layer" lives on the bar at the bottom of the
  // panel, so a popover that always opens downward would be shoved back up over
  // its own button and end under the time rail. Below when it fits, above when
  // it does not; sliding it up until it fitted covered the anchor every time.
  const below = r.bottom + 4;
  p.style.top = (below + h <= innerHeight - 10 ? below : Math.max(8, r.top - 4 - h)) + 'px';
}

/**
 * THE DETAIL PICKER. Three named steps, each with the sentence that says what
 * the word means for THIS kind of layer — the founder's requirement that the
 * dial be worded, not numbered: "hover shows the current level as a word; click
 * opens a compact named-step picker".
 */
function openDetail(anchor: HTMLElement, id: string) {
  closePops();
  const d = layerDef(id); if (!d) return;
  anchor.classList.add('is-open');
  const p = pop();
  p.textContent = '';
  p.append(el('h4', undefined, 'How much of “' + d.name + '”'));
  const cur = Layers.detail(id);
  DETAIL_TEXT[d.kind].forEach(([word, desc], i) => {
    const o = el('button', 'tl-lopt' + (i === cur ? ' is-on' : '')) as HTMLButtonElement;
    o.type = 'button';
    o.append(el('b', undefined, word), el('span', undefined, desc));
    o.addEventListener('click', () => { Layers.setDetail(id, i as Detail); closePops(); });
    p.append(o);
  });
  place(anchor);
}

/** THE LIBRARY. Everything not on the board; clicking one puts it back.
 *  AUDIT D20: grouped (Regions, Topics, People), with a filter, and the lane
 *  it adds is brought into view and flashed — it used to land off-screen. */
const LIB_GROUPS: [LayerDef['kind'], string][] = [['region', 'Regions'], ['movements', 'Topics'], ['person', 'People']];
function openLibrary(anchor: HTMLElement) {
  const p = pop();
  if (p.style.display === 'block' && p.dataset.kind === 'lib') { closePops(); return; }
  closePops();
  p.textContent = ''; p.dataset.kind = 'lib';
  p.append(el('h4', undefined, 'Add a lane'));
  const lib: LayerDef[] = Layers.library();
  if (!lib.length) { p.append(el('div', 'tl-lempty', 'Every lane is already on the board.')); place(anchor); return; }
  const q = el('input', 'tl-lfilter') as HTMLInputElement;
  q.type = 'search'; q.placeholder = 'Filter lanes'; q.setAttribute('aria-label', 'Filter lanes');
  p.append(q);
  const take = (id: string) => { Layers.add(id); closePops(); LayerPanel.locate(id); };
  const secs: { head: HTMLElement; items: { b: HTMLButtonElement; name: string; id: string }[] }[] = [];
  for (const [kind, word] of LIB_GROUPS) {
    const ds = lib.filter(d => d.kind === kind);
    if (!ds.length) continue;
    const head = el('div', 'tl-lsec', word);
    p.append(head);
    const items = ds.map(d => {
      const it = el('button', 'tl-litem') as HTMLButtonElement;
      it.type = 'button';
      const dot = el('span', 'tl-ldot');
      dot.style.background = d.si === null ? 'var(--tl-ink-3)' : `var(--s${d.si + 1})`;
      const n = el('span', 'tl-ln'); n.textContent = String(d.n);
      const t = el('span', 'tl-lt'); t.textContent = d.name;
      it.append(dot, t, n);
      it.addEventListener('click', () => take(d.id));
      p.append(it);
      return { b: it, name: d.name.toLowerCase(), id: d.id };
    });
    secs.push({ head, items });
  }
  const none = el('div', 'tl-lempty', 'No lane by that name.'); none.hidden = true; p.append(none);
  q.addEventListener('input', () => {
    const w = q.value.trim().toLowerCase();
    let any = false;
    for (const S of secs) {
      let n = 0;
      for (const I of S.items) { const ok = !w || I.name.includes(w); I.b.hidden = !ok; if (ok) n++; }
      S.head.hidden = !n; any = any || n > 0;
    }
    none.hidden = any;
  });
  // Enter takes the first lane the filter leaves
  q.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    for (const S of secs) for (const I of S.items) if (!I.b.hidden) { e.preventDefault(); take(I.id); return; }
  });
  place(anchor);
  p.dataset.kind = 'lib';
  // a keyboard is there to type into; a phone's would cover the list
  if (typeof matchMedia === 'undefined' || !matchMedia('(pointer: coarse)').matches) q.focus({ preventScroll: true });
}
