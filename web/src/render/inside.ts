/* =============================================================================
   inside.ts — §6 round 2 · THE CARD'S "INSIDE" ROW.

   The owner (10. 12. 2026): "I think expansion can be not on the timeline
   itself but maybe in the window instead? not sure." So the verb that opens a
   block's pocket lives in the selection card: one quiet row, "Inside · 4 lands
   · 9 rulers · 9 events", with a disclosure on the right. It reads open/closed
   and toggles the pocket on the Timeline.

   WHY A FILE OF ITS OWN. selcard.ts imports no renderer (its header says why),
   and pocket.ts imports timeline.ts. So the Timeline REGISTERS what the row
   needs here at boot, and the card asks this module — no cycle, and the card's
   block is one line long.
   ============================================================================= */

export interface InsidePort {
  /** The groups of a block's curated children, counted; null when it has none. */
  groups(id: string): { n: string; c: number }[] | null;
  /** Is this block's pocket the open one? */
  isOpen(id: string): boolean;
  /** Open it (scrolling it into view), or fold it if it is open. */
  toggle(id: string): void;
  /** Optional: the names of what opens, so a short pocket can say them. */
  names?(id: string): string[] | null;
}

let port: InsidePort | null = null;
let bound = false;

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/* WHAT A GROUP'S ITEMS ARE CALLED, one and many. children.json names a group
   by its heading ("Career", "Spans", "Travels"), which is not always a count
   noun — "6 career", "1 span" and "3 travels" were the result. Known headings
   get a reader's word; anything else is lower-cased and pluralised plainly. */
const NOUNS: Record<string, [string, string]> = {
  career: ['career stage', 'career stages'],
  spans: ['period', 'periods'],
  travels: ['journey', 'journeys'],
  eras: ['era', 'eras'],
  dynasties: ['dynasty', 'dynasties'],
  // the generic groups pocket.ts makes when nothing is curated: "2 related"
  // said nothing about what opens (audit, 10. 12. 2026)
  related: ['linked item', 'linked items'],
};
function counted(n: string, c: number): string {
  const key = n.trim().toLowerCase();
  const known = NOUNS[key];
  if (known) return `${c} ${known[c === 1 ? 0 : 1]}`;
  const many = key.endsWith('s') ? key : key.endsWith('y') ? key.slice(0, -1) + 'ies' : key + 's';
  const one = many.endsWith('ies') ? many.slice(0, -3) + 'y' : many.slice(0, -1);
  return `${c} ${c === 1 ? one : many}`;
}

/** The Timeline plugs itself in (timeline.ts init). */
export function registerInside(p: InsidePort) {
  port = p;
  if (bound || typeof document === 'undefined') return;
  bound = true;
  // ONE delegated listener, so the card's own click handler stays untouched:
  // the row carries none of the attributes that handler answers to.
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement | null)?.closest?.('.tl-selcard__inside') as HTMLButtonElement | null;
    if (!b || !port) return;
    e.preventDefault();
    port.toggle(b.dataset.id!);
    syncInside();
  });
}

/** The row's state follows the pocket, however it was opened or folded. */
export function syncInside() {
  if (typeof document === 'undefined' || !port) return;
  document.querySelectorAll<HTMLButtonElement>('.tl-selcard__inside').forEach(b => {
    const open = port!.isOpen(b.dataset.id!);
    if (b.getAttribute('aria-expanded') !== String(open)) {
      b.setAttribute('aria-expanded', String(open));
      const full = b.dataset.full ?? '';
      b.title = hint(open, full);
      b.setAttribute('aria-label', label(open, full));
      const k = b.querySelector('.tl-selcard__inside-k');
      if (k) k.textContent = open ? 'Collapse' : 'Expand';
    }
  });
}

/* WHERE IT HAPPENS, IN THE WORDS. The founder (11. 12. 2026): the control
   opens the group on the Timeline board, not something inside the card, so it
   says so — "Expand on the timeline · 8 inside" — and its glyph is the board
   chip's (timeline.ts paintExpand): two stacked rows with an arrow out under
   them; open, the same rows with the arrow turned back up into them. The
   whole breakdown and every name go in the tooltip and the accessible name,
   because the visible line is one line and ellipsizes. */
const hint = (open: boolean, full: string) =>
  `${open ? 'Fold it back on the timeline' : 'Open it on the timeline, under the block'}${full ? `: ${full}` : ''}`;
const label = (open: boolean, full: string) =>
  `${open ? 'Collapse' : 'Expand'} on the timeline${full ? `: ${full}` : ''}`;

/** The glyph: rows (the block), an arrow out under them. `.tl-selcard__inside-a` flips when open. */
const GLYPH =
  `<svg class="tl-selcard__inside-i" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"` +
  ` stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M3 2.75h10M3 6.25h10"/>` +
  `<g class="tl-selcard__inside-a"><path d="M8 8.75v4.75M5.75 11.25 8 13.5l2.25-2.25"/></g></svg>`;

/**
 * The card's row for subject `id`, or '' — only on the Timeline (`view` is
 * the card's own idea of the view on screen), and only for a block that has
 * curated children.
 */
export function insideRow(id: string, view: string): string {
  if (!port || view !== 'zoom') return '';
  const g = port.groups(id);
  if (!g || !g.length) return '';
  const open = port.isOpen(id);
  // A SHORT POCKET NAMES ITS CONTENTS: "Expand · Punic Wars · Founding of
  // Carthage" says what opens; a long one counts by kind.
  const names = port.names?.(id);
  const total = g.reduce((n, x) => n + x.c, 0);
  const named = !!names && names.length === total && total <= 3;
  const what = named ? names!.join(' · ') : g.map(x => counted(x.n, x.c)).join(' · ');
  // ONE QUIET LINE (11. 12. 2026): the verb and where it acts, then the count
  // alone — "Expand on the timeline · 3", the number the bar chip prints, the
  // same for every pocket. The founder: no names, no breakdown on the button;
  // those are the tooltip and the accessible name.
  const short = String(total);
  return `<button type="button" class="tl-selcard__inside" data-id="${esc(id)}" data-full="${esc(what)}"` +
    ` aria-expanded="${open}" title="${esc(hint(open, what))}" aria-label="${esc(label(open, what))}">` +
    GLYPH +
    `<span class="tl-selcard__inside-t"><span class="tl-selcard__inside-k">${open ? 'Collapse' : 'Expand'}</span>` +
    `<span class="tl-selcard__inside-w"> on the timeline</span></span>` +
    `<span class="tl-selcard__inside-v">${esc(short)}</span>` +
    `</button>`;
}
