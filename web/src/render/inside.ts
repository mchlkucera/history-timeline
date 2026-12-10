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
      b.title = open ? 'Fold it back' : 'Open it on the timeline, under the block';
      const k = b.querySelector('.tl-selcard__inside-k');
      if (k) k.textContent = open ? 'Collapse' : 'Expand';
    }
  });
}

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
  const what = names && names.length === total && total <= 3
    ? names.join(' · ')
    : g.map(x => counted(x.n, x.c)).join(' · ');
  // ROUND 3 · EXPAND — "the Insied currently is hard to udnerstand … on the
  // window make it more highlighted" (owner, 10. 12. 2026). The card's primary
  // act: one full-width button, the verb the bar chip ("⌄ 22") and search
  // ("Expand · 10 inside") already use, then what it holds. The parts sum to
  // the bar's number (both count kidsOf(id).kids).
  return `<button type="button" class="tl-selcard__inside" data-id="${esc(id)}" aria-expanded="${open}"` +
    ` title="${open ? 'Fold it back' : 'Open it on the timeline, under the block'}">` +
    `<svg class="tl-selcard__inside-i" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"` +
    ` stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 6.25 8 9.75l3.5-3.5"/></svg>` +
    `<span class="tl-selcard__inside-k">${open ? 'Collapse' : 'Expand'}</span>` +
    `<span class="tl-selcard__inside-v">${esc(what)}</span>` +
    `</button>`;
}
