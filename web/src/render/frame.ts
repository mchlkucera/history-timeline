/* =============================================================================
   ONE FRAMING FOR EVERY MAP MODE.

   "Habitation, Horizon and Deep time sit on graph paper with the map in a
   ~580px band; Borders fills the screen. One framing for all modes."
   (audit D25, 10. 12. 2026). And on a phone: "the Americas and Russia are cut
   and the bottom ~20% is ocean. Fit the land's bounding box to the visible
   stage." (audit N25, same day).

   So every flat world — Borders (./map.ts), Habitation (./population.ts) and
   Horizon (./horizon.ts) — takes the whole stage height and asks these two
   functions for its scale. They all draw the same equirectangular plate,
   180°W–180°E by 85°N–60°S, which is 1000 × 403 in the atlas's own units.

   - A wide stage is COVERED: the plate fills it and whichever axis has spare
     world runs off the edge, reached with the pan. Never graph paper.
   - A portrait phone FITS THE LAND: the land runs from Alaska to Chukotka, i.e.
     the plate's whole width, so the width decides, and the plate is centred
     in the stage with sea above and below. Every continent is on screen.
   ============================================================================= */

/** The atlas plate in its own units: 360° × 145° at 1000 × 403. */
export const PLATE_W = 1000, PLATE_H = 403;

/** A portrait phone: the land is fitted, not covered. */
export const fitsLand = (cw: number, ch: number) => cw < 640 && ch > cw;

/** Pixels per plate unit at the home view (k = 1). `mh` is the plate height
 *  in the same units — 403 for history, taller for the deep-time plate. */
export const plateScale = (cw: number, ch: number, mw = PLATE_W, mh = PLATE_H) =>
  fitsLand(cw, ch) ? cw / mw : Math.max(cw / mw, ch / mh);

/**
 * The stage height a map canvas may take. Read off .tl-view — the stage-sized
 * box the section fills — and NOT off the canvas's own box, whose height is the
 * canvas's own and would be circular. A hidden view measures 0 and the caller
 * falls back to the plate's aspect.
 */
export function stageHeight(cv: HTMLCanvasElement, cw: number, mw = PLATE_W, mh = PLATE_H) {
  const view = cv.closest('.tl-view') as HTMLElement | null;
  const st = document.getElementById('stage');
  const h = (view && view.clientHeight) || (st && st.clientHeight) || 0;
  return h ? Math.max(200, h) : Math.round(cw * mh / mw);
}

/** The plate's home placement on a cw × ch canvas: its size and its offset,
 *  centred on both axes (a negative offset is world running off the edge). */
export function plateFrame(cw: number, ch: number) {
  const s = plateScale(cw, ch);
  const mw = PLATE_W * s, mh = PLATE_H * s;
  return { s, mw, mh, ox: Math.round((cw - mw) / 2), oy: Math.round((ch - mh) / 2) };
}
