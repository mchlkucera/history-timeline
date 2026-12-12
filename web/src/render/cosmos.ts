/* =============================================================================
   BEFORE THE EARTH — what the main bundle knows about it: the Big Bang, the
   map's steps past 4.54 Ga, the hand-over weight, and the one dynamic import.
   The stages, the card and the three.js scene live in ./cosmos/scene.ts and
   ./cosmos/engine.ts, fetched the first time the year goes older than the
   Earth, so a reader who stays in history never downloads them.
============================================================================= */
import { YREF } from './shared';
import type * as Scene from './cosmos/scene';

/** The Big Bang, 13.787 ± 0.020 Ga (Planck 2018). */
export const BIG_BANG_MA = 13787;
/** The Big Bang as a year on the app's one axis: nothing on the map is older. */
export const YBB = YREF - BIG_BANG_MA * 1e6;
/** The Earth's formation: older than this the map is the 3D scene. */
export const EARTH_MA = 4540;
/** The map's steps before the Earth, oldest first (scene.ts COSMIC_STAGES,
 *  same order): the Big Bang, 10,000 and 380,000 years after it, then Ma. */
export const COSMIC_STEP_MA: readonly number[] = Object.freeze([
  BIG_BANG_MA, BIG_BANG_MA - 0.01, BIG_BANG_MA - 0.38, 13700, 13600, 13400, 11000, 6500, 4568,
]);
/** How much of the frame is the 3D scene (0 = the flat map, 1 = all 3D): the
 *  hand-over runs across the first 10 million years before the Earth formed. */
export function cosmicW(ma: number): number {
  const t = Math.max(0, Math.min(1, (ma - EARTH_MA) / 10));
  return t * t * (3 - 2 * t);
}

let mod: typeof Scene | null = null, loading: Promise<void> | null = null, failed = false;
/** The scene module if it is in hand; otherwise starts fetching it and calls
 *  `onReady` when it lands. null for good if it cannot be had. */
export function loadCosmos(onReady: () => void): typeof Scene | null {
  if (mod || failed) return mod;
  if (!loading) {
    loading = import('./cosmos/scene')
      .then(m => { mod = m; })
      .catch(e => { console.warn('cosmos: scene could not be loaded', e); failed = true; })
      .finally(() => { loading = null; onReady(); });
  }
  return null;
}
/** The scene module if it was ever loaded (to hide it on the way back to history). */
export const cosmosLoaded = () => mod;
