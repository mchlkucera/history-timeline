/* =============================================================================
   timerail.ts — THE BOTTOM BAR, ONE OF IT.

   "the whole bottom bar — the timeline should be exactly the same (except for
   on map it does not show a range but an exact point) — but all the spacings,
   the zoom, it should be persistent … get rid of most elements on map view of
   timeline." (founder, Dec 2026)

   So every view with a time rail draws the same footer: the same height, the
   same readout cell at the same x in the same type, the same scale with the
   same ticks. What differs is one thing — a view whose meaning is a single
   year (Borders, Habitation, Horizon) shows the needle and its year; a view
   whose meaning is a window (Timeline, Vertical, Flow, …) shows the band.

   The Reading cell that used to sit at the right end of the bar (the map's
   "Nearest snapshot to 1064 — The world in 1000 …") is not drawn any more: it
   made the scale a different width on the views that had one. The captions
   stay in the DOM — every renderer writes into its own id — and their text is
   mirrored into the readout's title, so hovering the year says what it used
   to say in the corner.
   ============================================================================= */
import '../styles/timerail.css';

/** Which caption belongs to which view. Ids the renderers write into. */
const READING_ID: Record<string, string> = {
  map: 'capsule', pop: 'popCap', horizon: 'hzCap', flow: 'flowCap',
  braid: 'braidNote', ideology: 'ideologyNote', conn: 'connCap', cube: 'cubeCap',
};

/**
 * Mirror the active view's Reading caption into the readout's tooltip. Watches
 * the captions (renderers rewrite them on every step) and re-reads on demand.
 * Returns the refresh function and a disposer.
 */
export function bindReadingTooltip(view: () => string): { refresh: () => void; dispose: () => void } {
  const refresh = () => {
    const cell = document.querySelector<HTMLElement>('#timerail .tl-timerail__year');
    if (!cell) return;
    const id = READING_ID[view()];
    const cap = id ? document.getElementById(id) : null;
    const text = (cap?.textContent ?? '').replace(/\s+/g, ' ').trim();
    // on the active railcell, not on the cell itself: the span views give the
    // cell React's own title ("Reset view  R"), and the two must not fight
    cell.querySelectorAll<HTMLElement>(':scope > [data-railcell]').forEach(rc => {
      const want = rc.dataset.on === 'true' && text ? text : '';
      if (want) { if (rc.title !== want) rc.title = want; }
      else if (rc.hasAttribute('title')) rc.removeAttribute('title');
    });
  };
  const host = document.querySelector('#timerail .tl-timerail__read');
  let raf = 0;
  const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(refresh); };
  const mo = host ? new MutationObserver(later) : null;
  if (host && mo) mo.observe(host, { subtree: true, childList: true, characterData: true });
  refresh();
  return { refresh, dispose: () => { mo?.disconnect(); cancelAnimationFrame(raf); } };
}
