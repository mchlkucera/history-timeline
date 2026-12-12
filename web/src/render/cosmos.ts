/* =============================================================================
   BEFORE THE EARTH — the map past 4.54 Ga. three.js-free on purpose: the map
   reads the stages, the scene position and the card from here at every paint,
   and the WebGL half (./cosmos/engine.ts) is fetched by the one dynamic import
   below, the first time the year goes older than the Earth.

   "when we zoom out to the end we get rid of earth and we go to history of the
   space going all the way to the big bang - we coudl add in some 3d it might be
   easier to explain the whole thing" (owner, 12. 12. 2026)

   So scrubbing past the Earth's formation hands the flat early-Earth map over
   to a 3D scene, and the camera pulls back the further back you go: the young
   Solar System, the Milky Way, the first galaxies and stars, the dark ages, the
   first light, the Big Bang. One number drives it all, the STORY POSITION s
   (0 = the young Earth filling the frame … 9 = the Big Bang), so a scrub is a
   camera move and never a slideshow.

   THE AGES ARE THE STANDARD ONES: the Big Bang 13.787 ± 0.020 Ga (Planck 2018),
   the first atoms 380,000 years after it, the first stars by ~13.6 Ga, the
   oldest galaxies seen ~13.4 Ga, the Sun ~4.6 Ga (its oldest solids 4.567 Ga).
============================================================================= */
import { clamp, fontMono, fontUI, reduceMotion, textW, YREF, type Tokens } from './shared';
import type { CosmosEngine } from './cosmos/engine';

export const BIG_BANG_MA = 13787;
/** The Big Bang as a year on the app's one axis: nothing on the map is older. */
export const YBB = YREF - BIG_BANG_MA * 1e6;
/** The Earth's formation: older than this the map is the 3D scene. */
export const EARTH_MA = 4540;

export interface CosmicStage { name: string; ma: number; s: number; line: string }
/** The stages, oldest first. `ma` is the map's step for the stage (the slider
 *  and the arrow keys stop there); `s` its story position. One plain sentence each. */
export const COSMIC_STAGES: readonly CosmicStage[] = Object.freeze([
  { name: 'The Big Bang', ma: BIG_BANG_MA, s: 9,
    line: 'The universe begins hot and dense, and space itself starts to expand.' },
  { name: 'First nuclei', ma: BIG_BANG_MA - 0.01, s: 8,
    line: 'Hydrogen and helium nuclei, fused in the first minutes, glow in a hot, opaque plasma.' },
  { name: 'First atoms', ma: BIG_BANG_MA - 0.38, s: 7,
    line: 'Atoms form and light breaks free; we still see it as the cosmic microwave background.' },
  { name: 'Dark ages', ma: 13700, s: 6,
    line: 'A cooling gas of hydrogen and helium fills the universe, with no stars yet to light it.' },
  { name: 'First stars', ma: 13600, s: 5,
    line: 'The first stars ignite, huge and short-lived, and end the dark ages.' },
  { name: 'First galaxies', ma: 13400, s: 4,
    line: 'Gravity gathers gas and dark matter into the first small galaxies.' },
  { name: 'The galaxy assembles', ma: 11000, s: 3,
    line: 'The young Milky Way grows by drawing in gas and swallowing smaller galaxies.' },
  { name: 'The Milky Way', ma: 6500, s: 2,
    line: 'Our galaxy, a spinning disk of hundreds of billions of stars; the Sun will form in an outer arm.' },
  { name: 'The Solar System forms', ma: 4568, s: 1,
    line: 'The young Sun lights up inside a disk of gas and dust, and the planets gather out of it.' },
]);
export const COSMIC_STEP_MA: readonly number[] = COSMIC_STAGES.map(c => c.ma);

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const sstep = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** [age in Ma, s], youngest first: linear in age between them, holding on each stage */
const BY_AGE: [number, number][] = [
  [4540, 0], [4568, 1], [4585, 1], [5000, 2], [8500, 2], [10000, 3], [12500, 3], [13400, 4], [13600, 5], [13700, 6],
];
/** after 13.7 Ga the stages are minutes to millions of years apart, so time since
 *  the Big Bang is read on a log scale: [log10 years after it, s] */
const BY_LOG: [number, number][] = [[Math.log10(87e6), 6], [Math.log10(3.8e5), 7], [5, 8], [0, 8.5]];

/** The story position at an age (Ma): 0 the young Earth … 9 the Big Bang. */
export function cosmicS(ma: number): number {
  if (ma <= BY_AGE[0][0]) return 0;
  for (let i = 1; i < BY_AGE.length; i++) {
    const [a1, s1] = BY_AGE[i], [a0, s0] = BY_AGE[i - 1];
    if (ma <= a1) return s0 + (s1 - s0) * (ma - a0) / (a1 - a0);
  }
  const yrs = Math.round((BIG_BANG_MA - ma) * 1e6);   // whole years, as TimeStore keeps them
  if (yrs <= 0) return 9;
  const L = Math.log10(yrs);
  for (let i = 1; i < BY_LOG.length; i++) {
    const [l1, s1] = BY_LOG[i], [l0, s0] = BY_LOG[i - 1];
    if (L >= l1) return s0 + (s1 - s0) * (l0 - L) / (l0 - l1);
  }
  return 8.5;
}
/** How much of the frame is the 3D scene (0 = the flat map, 1 = all 3D): the
 *  hand-over runs across the first 10 million years before the Earth formed. */
export const cosmicW = (ma: number) => sstep(EARTH_MA, EARTH_MA + 10, ma);
/** The stage an age is in, or null while the young Earth still holds the frame. */
export function cosmicStage(ma: number): CosmicStage | null {
  const s = cosmicS(ma);
  if (s < 0.5) return null;
  let best = COSMIC_STAGES[0], bd = Infinity;
  for (const c of COSMIC_STAGES) { const d = Math.abs(c.s - s); if (d < bd) { bd = d; best = c; } }
  return best;
}

const group = (n: number) => Math.round(n).toLocaleString('en-US');
/** "13.787 billion years ago · 380,000 years after the Big Bang" */
export function cosmicAge(ma: number): string {
  const yrs = Math.max(0, Math.round((BIG_BANG_MA - ma) * 1e6));
  const ago = yrs === 0 ? '13.787' : String(parseFloat((ma / 1000).toPrecision(ma > 13700 ? 5 : 3)));
  const head = `${ago} billion years ago`;
  if (yrs === 0) return head;
  if (yrs < 1e6) return `${head} · ${group(yrs)} years after the Big Bang`;
  if (yrs < 1e9) return `${head} · ${group(yrs / 1e6)} million years after the Big Bang`;
  return head;
}

/** Split `text` into lines no wider than `w` in `font`. */
function wrap(ctx: CanvasRenderingContext2D, text: string, font: string, w: number): string[] {
  ctx.font = font;
  const out: string[] = []; let cur = '';
  for (const word of text.split(' ')) {
    const t = cur ? cur + ' ' + word : word;
    if (cur && textW(ctx, t, font) > w) { out.push(cur); cur = word; } else cur = t;
  }
  if (cur) out.push(cur);
  return out;
}
/**
 * THE DEEP-TIME CARD, before the Earth: the stage, the age, the one sentence.
 * The same panel, place and type as the eras' card (earlyearth.ts geoClock),
 * in the app's own tokens, over the dark scene in either theme.
 */
export function cosmicCard(ctx: CanvasRenderingContext2D, T: Tokens, cw: number, st: CosmicStage, ma: number) {
  const fH = fontUI(13, 650), fA = fontMono(11, 500), fL = fontUI(12.5, 450);
  const pad = 10, x0 = 12, y0 = 12;
  const age = cosmicAge(ma);
  const maxW = Math.min(340, cw - x0 * 2 - pad * 2);
  const lines = wrap(ctx, st.line, fL, maxW);
  ctx.font = fA; const wA = textW(ctx, age, fA);
  ctx.font = fH; const wH = textW(ctx, st.name, fH);
  ctx.font = fL; const wL = Math.max(...lines.map(l => textW(ctx, l, fL)));
  const w = Math.min(Math.max(wH, wA, wL), maxW) + pad * 2, h = 48 + lines.length * 17 + 4;
  ctx.save();
  ctx.setLineDash([]);
  ctx.globalAlpha = 0.92; ctx.fillStyle = T.panel;
  ctx.beginPath(); ctx.roundRect(x0, y0, w, h, 6); ctx.fill();
  ctx.globalAlpha = 1; ctx.lineWidth = 1; ctx.strokeStyle = T.line; ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.font = fH; ctx.fillStyle = T.ink; ctx.fillText(st.name, x0 + pad, y0 + 9);
  ctx.font = fA; ctx.fillStyle = T.ink2; ctx.fillText(age, x0 + pad, y0 + 28, maxW);
  ctx.font = fL; ctx.fillStyle = T.ink;
  lines.forEach((l, i) => ctx.fillText(l, x0 + pad, y0 + 50 + i * 17));
  ctx.restore();
}

/**
 * THE SCENE, BEHIND THE MAP. A WebGL canvas under #mapCanvas in the same box:
 * the map clears itself where the scene shows (destination-out by the hand-over
 * weight), so the cross-fade is the flat magma ocean dissolving into the same
 * texture on a sphere, and the card, keys and controls stay on top in the
 * app's own tokens. The scene runs its own frame loop only while it is shown.
 */
type Engine = CosmosEngine;
export const Cosmos = {
  cv: null as HTMLCanvasElement | null,
  eng: null as Engine | null,
  loading: null as Promise<void> | null,
  failed: false,
  /** the story position the map last asked for, and the one on screen (eased) */
  target: 0, cur: NaN,
  shown: false,
  raf: 0, t0: 0, last: 0,
  onReady: null as null | (() => void),
  tex: null as HTMLCanvasElement | null,
  /** Is the scene ready to be drawn under the map? Starts the load if not. */
  ready(onReady: () => void): boolean {
    if (this.eng) return true;
    if (this.failed) return false;
    this.onReady = onReady;
    if (!this.loading) {
      this.loading = import('./cosmos/engine').then(mod => {
        const cv = this.canvas();
        if (!cv) throw new Error('no map box');
        this.eng = new mod.CosmosEngine(cv, reduceMotion());
        if (this.tex) this.eng.setEarth(this.tex);
      }).catch(e => { console.warn('cosmos: 3D scene unavailable', e); this.failed = true; })
        .finally(() => { this.loading = null; this.onReady?.(); });
    }
    return false;
  },
  canvas(): HTMLCanvasElement | null {
    if (this.cv) return this.cv;
    const map = document.getElementById('mapCanvas');
    const box = map?.parentElement; if (!map || !box) return null;
    const cv = document.createElement('canvas');
    cv.className = 'tl-cosmos'; cv.setAttribute('aria-hidden', 'true');
    // under the map canvas, the same box: the map stays the thing you touch
    Object.assign(cv.style, { position: 'absolute', left: '0', top: '0', width: '100%', pointerEvents: 'none', display: 'none' });
    map.style.position = 'relative';
    box.insertBefore(cv, map);
    return this.cv = cv;
  },
  /** Show the scene at an age (Ma), behind a map canvas `h` css px tall. */
  show(ma: number, h: number, earthTex: HTMLCanvasElement) {
    const cv = this.canvas(), eng = this.eng; if (!cv || !eng) return;
    this.tex = earthTex; eng.setEarth(earthTex);
    this.target = cosmicS(ma);
    if (!Number.isFinite(this.cur) || !this.shown || reduceMotion()) this.cur = this.target;
    if (!this.shown) { cv.style.display = 'block'; this.shown = true; }
    cv.style.height = h + 'px';
    const w = cv.clientWidth; if (w) eng.resize(w, h);
    if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); }
  },
  hide() {
    if (!this.shown) return;
    this.shown = false;
    if (this.cv) this.cv.style.display = 'none';
    cancelAnimationFrame(this.raf); this.raf = 0;
  },
  /** One frame: ease toward the target (a jump of several stages is a short
   *  camera move, not a cut), paint, and keep going while anything moves. */
  tick: (now: number) => {
    const C = Cosmos; C.raf = 0;
    if (!C.shown || !C.eng || !C.cv || !C.cv.clientWidth) { if (C.shown && C.cv && !C.cv.clientWidth) C.hide(); return; }
    if (!C.t0) C.t0 = now;
    const dt = Math.min(0.1, (now - C.last) / 1000); C.last = now;
    const reduced = reduceMotion();
    const d = C.target - C.cur;
    C.cur = reduced || Math.abs(d) < 1e-4 ? C.target : C.cur + d * (1 - Math.exp(-dt / 0.16));
    C.eng.frame(clamp(C.cur, 0, 9), (now - C.t0) / 1000);
    // reduced motion: paint only while catching up, never idle-animate
    if (!reduced || C.cur !== C.target) C.raf = requestAnimationFrame(C.tick);
  },
};
