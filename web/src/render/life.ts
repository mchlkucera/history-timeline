/* =============================================================================
   LIFE — one story on the map, from the first cells to the first cities.

   "we could add in biology! so that something is happening on the map between
   the old ages and modern history" (owner, 12. 12. 2026)

   Each major group of life is ONE continuous surface (§ THE LIFE SURFACE below,
   the approach Habitation's map surface took) placed where its fossils are found, on the continents of that time, growing, spreading and
   shrinking as the reader scrubs. public/data/life.json (scripts/build-life.mjs)
   holds per group a few density centres per time step, each in TODAY's lon/lat
   with the index of the MERDITH2021 plate under it; here every centre is turned
   by its plate's rotation at the exact age (paleomotion.ts plateMatrixAt), so a
   colony rides its continent as it glides. Older than the oldest reconstruction
   (1000 Ma) only microbial mats exist, and they sit on the drawn early Earth's
   shallows (earlyearth.ts shallowSites) — the one group allowed off the land.

   The story hands over to Habitation at the end: Homo sapiens fades out between
   12,000 and 9,000 years ago while Habitation (modelled density, from 10,000
   BCE) fades in, so with both on there is no gap.

   On by default only while the map is before ~10,000 years ago; a reader's own
   toggle is remembered (maplayers.ts stores it under tl-map-layers).
============================================================================= */
import { TimeStore, catColor, clamp, fmtYear, fontUI, maxChroma, mix, oklchHex, textW, YREF, type Tokens } from './shared';
import { plateMatrixAt, motionReady } from './paleomotion';
import { shallowSites } from './earlyearth';

interface Group { id: string; name: string; start: number; end: number; where: string; bins: number[][] }
interface LifeData { groups: Group[]; milestones: [string, number, number, number, number, string][]; note: string }

/** What the frame the map is drawing looks like, handed over by map.ts / maplayers.ts. */
export interface LifeFrame {
  tx: number; ty: number; s: number; MW: number; MH: number;
  px(lon: number): number; py(lat: number): number;
  cw: number; ch: number;
  /** deep: a plate reconstruction frame (pole to pole, turned by `rot`); else today's coasts */
  deep: boolean; rot: number;
  /** the age drawn, in Ma */
  t: number;
  /** the land to clip the colonies to (the reconstruction's, or today's) */
  land: Path2D | null;
  T: Tokens; light: boolean;
}

const INFO = 'From fossil finds — where life is known to have lived, not every place it did.';
/** The five great mass extinctions (Ma): a brief pulse on the map near each. */
const EXTINCTIONS: [number, string][] = [[445, 'End-Ordovician'], [372, 'Late Devonian'], [252, 'End-Permian'], [201, 'End-Triassic'], [66, 'End-Cretaceous']];
/** each group's hue (OKLCH h), chosen so neighbours in time never share one */
const HUE: Record<string, number> = {
  mats: 186, ediacaran: 300, cambrian: 232, landlife: 140, tetrapods: 70, coal: 160, reptiles: 30,
  dinosaurs: 352, flowers: 322, mammals: 62, hominins: 40, erectus: 262, sapiens: -1,
};
/** how fast a group fades out at its end, in Ma (an extinction is abrupt) */
const FADE_OUT: Record<string, number> = { dinosaurs: 0.7, ediacaran: 3, sapiens: 0.0015, coal: 3, mammals: 1.1, hominins: 0.25, erectus: 0.015 };
/** Homo sapiens hands over to Habitation between these ages (Ma). */
export const HANDOFF: [number, number] = [0.012, 0.009];
/** …and, with Habitation on, it lingers until about 5000 BCE: the model's early densities are faint */
const HAB_LONG = 0.0068;
/** the youngest age Life ever draws (Ma) */
export const LIFE_MIN = HAB_LONG * 0.95;
const sstep = (a: number, b: number, x: number) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const D = Math.PI / 180;
/** a fossil cluster's spread is where finds are, not where the group lived: drawn wider */
const R_GAIN = 1.55;
const wrap180 = (x: number) => ((x + 180) % 360 + 360) % 360 - 180;

let DATA: LifeData | null = null;
let _req: Promise<void> | null = null;
let _failAt = -Infinity;
const _waiting = new Set<() => void>();
const _railPing = () => window.dispatchEvent(new Event('tl-layers'));

/** How present a group is at `t` (0..1): in over its first few percent, out at its end. */
function envelope(g: Group, t: number): number {
  if (g.id === 'sapiens') {
    // with Habitation on, the colony stays on under it until Habitation's own density shows (~5000 BCE)
    const end = Life.habOn ? HAB_LONG : HANDOFF[1];
    return sstep(g.start * 1.06, g.start * 0.94, t) * sstep(end, HANDOFF[0], t);
  }
  const fi = Math.max(0.04 * g.start, 0.05), fo = FADE_OUT[g.id] ?? Math.max(0.05 * g.end, 0.06 * (g.start - g.end));
  return sstep(g.start + fi, g.start - fi, t) * sstep(g.end - fo, g.end + fo, t);
}
/** 0..1: how close `t` is to a mass extinction */
function extinctionAt(t: number): { k: number; name: string } {
  let k = 0, name = '';
  for (const [e, nm] of EXTINCTIONS) {
    const w = 0.012 * e + 0.25, v = Math.exp(-(((t - e) / w) ** 2));
    if (v > k) { k = v; name = nm; }
  }
  return { k, name };
}

/** A centre at age t: [lon, lat, weight, radiusKm] in the frame's own coordinates, or null. */
type C = [number, number, number, number];
const _mats = new Map<string, Float32Array | null>();
function place(plate: number, lon: number, lat: number, fr: LifeFrame): [number, number] | null {
  if (!fr.deep || fr.t < 0.05) return [lon, lat];
  if (!motionReady()) return null;
  const key = `${plate}|${fr.t}`;
  let m = _mats.get(key);
  if (m === undefined) { if (_mats.size > 400) _mats.clear(); m = plateMatrixAt(plate, Math.min(fr.t, 1000)); _mats.set(key, m); }
  if (!m) return null;
  const cl = Math.cos(lat * D), x = cl * Math.cos(lon * D), y = cl * Math.sin(lon * D), z = Math.sin(lat * D);
  const X = m[0] * x + m[1] * y + m[2] * z, Y = m[3] * x + m[4] * y + m[5] * z, Z = m[6] * x + m[7] * y + m[8] * z;
  return [Math.atan2(Y, X) / D, Math.asin(clamp(Z, -1, 1)) / D];
}
/** The early-Earth sketch's keyframes and their shallows (for mats older than 1000 Ma). */
const SKETCH = [3700, 2400, 1800];
function sketchCentres(t: number, rot: number): C[] {
  const out: C[] = [];
  // the sketch is drawn in its own frame, never turned: undo the frame's turn here
  const add = (ma: number, k: number) => { if (k > 0.01) for (const [lon, lat] of shallowSites(ma, 7)) out.push([lon + rot, lat, 0.75 * k, 650]); };
  if (t >= 3700) add(3700, 1);
  else if (t >= 2400) { const f = (3700 - t) / 1300; add(3700, 1 - f); add(2400, f); }
  else if (t >= 1800) { const f = (2400 - t) / 600; add(2400, 1 - f); add(1800, f); }
  else add(1800, 1);
  return out;
}
function centresAt(g: Group, t: number, fr: LifeFrame): C[] {
  const B = g.bins; if (!B.length) return [];
  const out: C[] = [];
  const push = (row: number[], k: number) => {
    if (k <= 0.01) return;
    for (let i = 1; i + 4 < row.length + 1; i += 5) {
      const p = place(row[i], row[i + 1] / 10, row[i + 2] / 10, fr); if (!p) continue;
      out.push([p[0], p[1], row[i + 3] / 100 * k, row[i + 4] * 10]);
    }
  };
  if (g.id === 'mats' && t > 1000) {
    // the plates fade into the sketch between 1000 and 1500 Ma (map.ts ANCIENT_GONE): so do the mats
    const k = sstep(1000, 1500, t);
    if (k < 1 && fr.deep) push(B[0], 1 - k);
    for (const c of sketchCentres(t, fr.rot)) { c[2] *= k; if (c[2] > 0.01) out.push(c); }
    return out;
  }
  if (t >= B[0][0]) { push(B[0], 1); return out; }
  const L = B.length - 1;
  if (t <= B[L][0]) { push(B[L], 1); return out; }
  let i = 0; while (i < L - 1 && B[i + 1][0] > t) i++;
  const f = (B[i][0] - t) / (B[i][0] - B[i + 1][0]);
  push(B[i], 1 - f); push(B[i + 1], f);
  return out;
}

function groupColor(g: Group, T: Tokens, light: boolean): string {
  const h = HUE[g.id] ?? 200;
  // Homo sapiens wears Habitation's ink, so the hand-off is one colour (maplayers.ts habInk)
  if (h < 0) return mix(catColor('society', T), T.ink, light ? 0.55 : 0.45);
  const L = light ? 0.58 : 0.74;
  return oklchHex(L, Math.min(0.14, maxChroma(L, h) * 0.92), h);
}

interface Drawn { g: Group; col: string; a: number; blobs: number[][] }
const fmtAgo = (ma: number) => fmtYear(YREF - ma * 1e6);
/** "233 – 66 million years ago", "300,000 – 10,000 years ago" */
function span(g: Group): string {
  const one = (ma: number) => ma >= 1000 ? `${parseFloat((ma / 1000).toPrecision(2))} billion`
    : ma >= 1 ? `${parseFloat(ma.toPrecision(3))} million` : `${Math.round(ma * 1e6).toLocaleString('en-US')}`;
  const a = one(g.start), b = one(g.end);
  const tail = ' years ago';
  const sa = a.split(' '), sb = b.split(' ');
  return sa[1] && sa[1] === sb[1] ? `${sa[0]} – ${sb[0]} ${sa[1]}${tail}` : `${a} – ${b}${tail}`;
}

/* ---------------------------------------------------------------------------
   THE LIFE SURFACE. "we could make these less spotty more smoothed out" (owner,
   12. 12. 2026, of Homo sapiens at ~62 ka: each fossil centre a round disc with a
   hard rim and a bullseye, two touching centres two discs, not one population).
   So, as Habitation's map surface did (population.ts § the map's surface):
     · each group's field is a SUM of wide gaussian kernels, one per centre, so
       neighbouring centres of one group rise into one landscape; the sum is
       eased (1 − e^−kF) so a merged ridge does not burn darker than a lone peak;
     · it is drawn as a soft tint (smoothstep on the value: no rim, no disc edge)
       and LIFE_ISO thin contour lines, held to a hairline in screen pixels by
       dividing the distance to the level by the local gradient (maplayers.ts
       habAlpha), so the centre still reads;
     · groups that overlap BLEND: the colour is the alpha-weighted mean of the
       groups there and the coverage their union, so no group paints over another.
   The kernel is separable (e^−(dx²+dy²) = e^−dx² · e^−dy²): one row and one column
   of exponentials per centre, the rest is multiplication, so playback can rebuild
   the world picture every frame and a settled view gets a sharp render.
--------------------------------------------------------------------------- */
/** one group's surface: its ink, its core alpha, and its centres [x, y, R, sx, w] in world px */
interface LField { col: string; maxA: number; blobs: number[][] }
/** the world picture's grid, cells across the world */
const LIFE_NX = 900;
/** σ of a centre's kernel, as a share of its drawn radius R (R_GAIN × the fossil spread) */
const LIFE_SIG = 0.4;
/** the eased sum: v = 1 − e^(−LIFE_K·F); a lone full-weight centre peaks at ~0.7, a merged ridge nearer 1 */
const LIFE_K = 1.2;
/** the tint's ramp on v, and the contour levels on v (outermost first) */
const LIFE_EDGE: [number, number] = [0.04, 0.95];
const LIFE_ISO = [0.2, 0.42, 0.64];
/** a contour's peak alpha (outermost the faintest) */
const LIFE_LINE_A = [0.08, 0.13, 0.17];
interface LBuf { nx: number; ny: number; F: Float32Array; acc: Float32Array; ex: Float32Array; ey: Float32Array; cv: HTMLCanvasElement }
const _lbufs: Record<string, LBuf> = {};
function lbuf(slot: string, nx: number, ny: number): LBuf {
  let B = _lbufs[slot];
  if (!B || B.nx !== nx || B.ny !== ny) {
    const cv = B?.cv || document.createElement('canvas'); cv.width = nx; cv.height = ny;
    B = _lbufs[slot] = { nx, ny, F: new Float32Array(nx * ny), acc: new Float32Array(nx * ny * 5), ex: new Float32Array(nx), ey: new Float32Array(ny), cv };
  }
  return B;
}
/**
 * Every group's surface into an nx × ny grid whose cell (i, j) is centred at world
 * (x0 + (i + .5)·cx, y0 + (j + .5)·cy). `lw` is a contour's half-width in cells.
 * The same function draws the world picture and a settled view's screen render.
 */
function lifeRender(slot: string, fields: LField[], nx: number, ny: number, x0: number, y0: number, cx: number, cy: number, lw: number): HTMLCanvasElement {
  const B = lbuf(slot, nx, ny), { F, acc, ex, ey } = B;
  acc.fill(0);
  const isoD = LIFE_ISO[1] - LIFE_ISO[0], il2 = 1 / (lw * lw);
  for (const f of fields) {
    // the cells any centre reaches (3σ)
    let i0 = nx, i1 = -1, j0 = ny, j1 = -1;
    for (const [x, y, R, sx] of f.blobs) {
      const sg = R * LIFE_SIG, rx = 3 * sg * sx, ry = 3 * sg;
      i0 = Math.min(i0, Math.floor((x - rx - x0) / cx)); i1 = Math.max(i1, Math.ceil((x + rx - x0) / cx));
      j0 = Math.min(j0, Math.floor((y - ry - y0) / cy)); j1 = Math.max(j1, Math.ceil((y + ry - y0) / cy));
    }
    // a cell of margin for the gradient's neighbours
    i0 = Math.max(0, i0 - 1); j0 = Math.max(0, j0 - 1); i1 = Math.min(nx - 1, i1 + 1); j1 = Math.min(ny - 1, j1 + 1);
    if (i0 > i1 || j0 > j1) continue;
    for (let j = j0; j <= j1; j++) F.fill(0, j * nx + i0, j * nx + i1 + 1);
    for (const [x, y, R, sx, w] of f.blobs) {
      if (w < 0.01) continue;
      const sg = R * LIFE_SIG, kx = 1 / (2 * sg * sg * sx * sx), ky = 1 / (2 * sg * sg);
      const a0 = Math.max(i0, Math.floor((x - 3 * sg * sx - x0) / cx)), a1 = Math.min(i1, Math.ceil((x + 3 * sg * sx - x0) / cx));
      const b0 = Math.max(j0, Math.floor((y - 3 * sg - y0) / cy)), b1 = Math.min(j1, Math.ceil((y + 3 * sg - y0) / cy));
      if (a0 > a1 || b0 > b1) continue;
      for (let i = a0; i <= a1; i++) { const d = x0 + (i + 0.5) * cx - x; ex[i] = Math.exp(-d * d * kx); }
      for (let j = b0; j <= b1; j++) { const d = y0 + (j + 0.5) * cy - y; ey[j] = w * Math.exp(-d * d * ky); }
      for (let j = b0; j <= b1; j++) {
        const e = ey[j]; if (e < 1e-4) continue;
        const row = j * nx;
        for (let i = a0; i <= a1; i++) F[row + i] += e * ex[i];
      }
    }
    for (let j = j0; j <= j1; j++) { const row = j * nx; for (let i = i0; i <= i1; i++) F[row + i] = 1 - Math.exp(-LIFE_K * F[row + i]); }
    const m = /^#?([0-9a-f]{6})$/i.exec(f.col), c = m ? parseInt(m[1], 16) : 0x808080;
    const R = (c >> 16) & 255, G = (c >> 8) & 255, Bl = c & 255;
    for (let j = j0; j <= j1; j++) {
      const row = j * nx, up = j > 0 ? row - nx : row, dn = j < ny - 1 ? row + nx : row, dj = (j > 0 ? 1 : 0) + (j < ny - 1 ? 1 : 0);
      for (let i = i0; i <= i1; i++) {
        const p = row + i, v = F[p];
        if (v < 0.03) continue;
        let a = sstep(LIFE_EDGE[0], LIFE_EDGE[1], v) * f.maxA;
        // the nearest contour, its distance in cells = Δvalue / gradient
        const t = (v - LIFE_ISO[0]) / isoD, k = Math.round(t);
        if (k >= 0 && k < LIFE_ISO.length) {
          const il = i > 0 ? p - 1 : p, ir = i < nx - 1 ? p + 1 : p;
          const gx = (F[ir] - F[il]) / Math.max(1, (ir - il)), gy = (F[dn + i] - F[up + i]) / Math.max(1, dj);
          const dv = Math.abs(t - k) * isoD, d = dv / Math.max(Math.sqrt(gx * gx + gy * gy), 1e-5);
          if (d < 2.5 * lw) a += LIFE_LINE_A[k] * Math.min(1, f.maxA * 2) * Math.exp(-d * d * il2);
        }
        if (a <= 0.004) continue;
        if (a > 1) a = 1;
        const q = p * 5;
        acc[q] += R * a; acc[q + 1] += G * a; acc[q + 2] += Bl * a; acc[q + 3] += a;
        acc[q + 4] = 1 - (1 - acc[q + 4]) * (1 - a);
      }
    }
  }
  const g = B.cv.getContext('2d')!, img = g.createImageData(nx, ny), px = img.data;
  for (let p = 0, q = 0, k = 0; p < nx * ny; p++, q += 5, k += 4) {
    const W = acc[q + 3]; if (W <= 0) continue;
    px[k] = acc[q] / W; px[k + 1] = acc[q + 1] / W; px[k + 2] = acc[q + 2] / W; px[k + 3] = acc[q + 4] * 255;
  }
  g.putImageData(img, 0, 0);
  return B.cv;
}
/** a settled view's sharp render: SHARP_MS after the last change, cells within a budget kept near SHARP_BUDGET_MS */
const SHARP_MS = 120, SHARP_BUDGET_MS = 8;
let _sharpCells = 140000;
interface LSharp { key: string; land: HTMLCanvasElement | null; sea: HTMLCanvasElement | null; x: number; y: number; w: number; h: number }
const copyOf = (src: HTMLCanvasElement, prev: HTMLCanvasElement | null) => {
  const cv = prev || document.createElement('canvas');
  if (cv.width !== src.width || cv.height !== src.height) { cv.width = src.width; cv.height = src.height; }
  const g = cv.getContext('2d')!; g.clearRect(0, 0, cv.width, cv.height); g.drawImage(src, 0, 0);
  return cv;
};

export const Life = {
  /** the reader's own choice, once they toggle it (null: by age) */
  explicit: null as boolean | null,
  /** the age (Ma) the map showed last, for the default */
  _t: Infinity,
  _drawn: [] as Drawn[],
  _frame: null as LifeFrame | null,
  _marks: [] as { b: number[]; tip: string }[],
  _cache: null as null | { key: string; land: HTMLCanvasElement | null; sea: HTMLCanvasElement | null },
  _ex: { k: 0, name: '' },
  _sharp: null as LSharp | null,
  _sharpT: 0 as any,
  _sharpGo: false,
  /** The sharp render for this exact view, or null (then one is scheduled for when the view settles). */
  sharp(fr: LifeFrame, key: string, land: LField[], sea: LField[], repaint: () => void): LSharp | null {
    const x0 = Math.max(0, Math.floor(fr.tx)), y0 = Math.max(0, Math.floor(fr.ty));
    const x1 = Math.min(fr.cw, Math.ceil(fr.tx + fr.s * fr.MW)), y1 = Math.min(fr.ch, Math.ceil(fr.ty + fr.s * fr.MH));
    if (x1 <= x0 || y1 <= y0) return null;
    const vk = `${key}|${fr.tx.toFixed(1)},${fr.ty.toFixed(1)},${fr.s.toFixed(5)}|${fr.cw}x${fr.ch}`;
    const have = this._sharp;
    if (have && have.key === vk) return have;
    if (!this._sharpGo) {
      clearTimeout(this._sharpT);
      this._sharpT = setTimeout(() => { this._sharpGo = true; try { repaint(); } finally { this._sharpGo = false; } }, SHARP_MS);
      return null;
    }
    const w = x1 - x0, h = y1 - y0, c = Math.max(1, Math.sqrt(w * h / _sharpCells));
    const nx = Math.ceil(w / c), ny = Math.ceil(h / c), cs = c / fr.s;
    const lw = Math.max(0.75, 0.8 / c);       // ~0.8 CSS px, never under ¾ of a cell (it would alias into dots)
    const t0 = performance.now();
    const run = (slot: string, fs: LField[], prev: HTMLCanvasElement | null) =>
      fs.length ? copyOf(lifeRender(slot, fs, nx, ny, (x0 - fr.tx) / fr.s, (y0 - fr.ty) / fr.s, cs, cs, lw), prev) : null;
    const out: LSharp = { key: vk, land: run('lifeS', land, have?.land || null), sea: run('lifeSM', sea, have?.sea || null), x: x0, y: y0, w: nx * c, h: ny * c };
    const ms = performance.now() - t0;
    _sharpCells = clamp(_sharpCells * clamp(SHARP_BUDGET_MS / Math.max(ms, 0.5), 0.5, 1.5), 40000, 400000);
    (globalThis as any).__sharpMs = { ...((globalThis as any).__sharpMs || {}), life: +ms.toFixed(1), lifeCells: Math.round(_sharpCells) };
    return this._sharp = out;
  },
  /** is Habitation on (maplayers.ts sets it per paint): the hand-off then runs longer */
  habOn: false,

  /** On by default before ~10,000 years ago; the reader's choice wins once made. */
  isOn(ago = (YREF - TimeStore.year) / 1e6): boolean {
    if (this.explicit !== null) return this.explicit;
    const t = Number.isFinite(ago) ? ago : this._t;
    // before ~10,000 years ago, and on through Homo sapiens' hand-off to Habitation, so it never pops off mid-fade
    return t > (this.habOn ? HAB_LONG : HANDOFF[1]);
  },
  /** How visible Habitation may be at an age (Ma): its model starts at 10,000 BCE, and it
   *  takes over from Homo sapiens over the hand-off. 1 in all of history. */
  habitationAlpha(t: number): number { return sstep(HANDOFF[0], HANDOFF[1], t); },

  load(done: () => void) {
    if (DATA || performance.now() - _failAt < 10000) return;
    // every caller is told when it lands (the map and the bottom rail both ask; the second
    // must not be dropped while the first's request is in flight)
    _waiting.add(done);
    if (_req) return;
    _req = fetch('/data/life.json')
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((d: LifeData) => { DATA = d; })
      .catch(() => { _failAt = performance.now(); })
      .finally(() => { _req = null; const w = [..._waiting]; _waiting.clear(); for (const f of w) f(); });
  },

  /**
   * Paint the colonies, the mass-extinction pulse and the milestones, in screen
   * space (no transform), clipped to the frame's land. `repaint` is called when
   * the data lands.
   */
  paint(ctx: CanvasRenderingContext2D, fr: LifeFrame, repaint: () => void) {
    this._t = fr.t; this._drawn = []; this._marks = []; this._frame = fr; this._ex = { k: 0, name: '' };
    if (!this.isOn(fr.t)) return;
    if (fr.t < (this.habOn ? HAB_LONG : HANDOFF[1]) * 0.95 || fr.t > 3600) return;
    if (!DATA) { this.load(repaint); return; }
    const { T, light } = fr;
    const ex = this._ex = extinctionAt(fr.t);
    const latSpan = fr.deep ? 180 : 145, wpk = (fr.MH / latSpan) / 111.32;
    const X = (lon: number) => fr.px(fr.deep ? wrap180(lon - fr.rot) : lon);
    const land: LField[] = [], sea: LField[] = [];
    for (const g of DATA.groups) {
      const e = envelope(g, fr.t); if (e < 0.01) continue;
      const cs = centresAt(g, fr.t, fr); if (!cs.length) continue;
      cs.sort((p, q) => q[2] - p[2]);
      const wMax = cs[0][2];
      if (wMax < 0.02) continue;
      const col = groupColor(g, T, light);
      // Homo sapiens wears Habitation's dark ink: a step lighter, so it reads as people, not a stain
      const a = (g.id === 'sapiens' ? 0.3 : 0.46) * e * (1 - 0.45 * ex.k) * Math.min(1, 0.4 + wMax);
      const blobs = cs.map(([lon, lat, w, r]) => [X(lon), fr.py(lat), Math.max(1.5, R_GAIN * r * wpk), 1 / Math.max(0.35, Math.cos(lat * D)), clamp(w / wMax, 0, 1)]);
      const field: LField = { col, maxA: Math.min(0.66, 0.1 + 1.15 * a), blobs };
      (g.where === 'margin' ? sea : land).push(field);
      this._drawn.push({ g, col, a: e, blobs });
    }
    // ── the colonies: one world picture per age (play rebuilds it per frame), stretched by a
    // gesture; once the view settles, a screen-resolution render swaps in (SHARP_MS), as the
    // other layers do (maplayers.ts § CRISP AT ANY ZOOM)
    const nx = LIFE_NX, ny = Math.round(nx * fr.MH / fr.MW);
    const key = `${fr.t.toFixed(5)}|${fr.rot.toFixed(3)}|${fr.MW}x${fr.MH}|${light}|${T.bg}|${land.length}|${sea.length}|${ex.k.toFixed(3)}`;
    if (!this._cache || this._cache.key !== key) {
      const old = this._cache;
      const keep = (prev: HTMLCanvasElement | null, slot: string, fs: LField[]) => {
        if (!fs.length) return null;
        const src = lifeRender(slot, fs, nx, ny, 0, 0, fr.MW / nx, fr.MH / ny, 0.9);
        const cv = prev && prev.width === nx && prev.height === ny ? prev : document.createElement('canvas');
        cv.width = nx; cv.height = ny;
        const g = cv.getContext('2d')!; g.clearRect(0, 0, nx, ny); g.drawImage(src, 0, 0);
        return cv;
      };
      this._cache = { key, land: keep(old?.land || null, 'life', land), sea: keep(old?.sea || null, 'lifeM', sea) };
    }
    const C = this._cache;
    const sh = this.sharp(fr, key, land, sea, repaint);
    ctx.save();
    ctx.imageSmoothingEnabled = true; (ctx as any).imageSmoothingQuality = sh ? 'high' : 'low';
    const W = fr.MW * fr.s, H = fr.MH * fr.s;
    const put = (world: HTMLCanvasElement | null, crisp: HTMLCanvasElement | null) => {
      if (crisp && sh) ctx.drawImage(crisp, 0, 0, crisp.width, crisp.height, sh.x, sh.y, sh.w, sh.h);
      else if (world) ctx.drawImage(world, fr.tx, fr.ty, W, H);
    };
    put(C.sea, sh?.sea || null);
    if (C.land) {
      ctx.save();
      if (fr.land) { ctx.translate(fr.tx, fr.ty); ctx.scale(fr.s, fr.s); ctx.clip(fr.land); ctx.scale(1 / fr.s, 1 / fr.s); ctx.translate(-fr.tx, -fr.ty); }
      put(C.land, sh?.land || null);
      ctx.restore();
    }
    // ── a mass extinction: the colonies thin out (above) and the map darkens at its edges for a moment
    if (ex.k > 0.02) {
      const g = ctx.createRadialGradient(fr.cw / 2, fr.ch / 2, Math.min(fr.cw, fr.ch) * 0.25, fr.cw / 2, fr.ch / 2, Math.hypot(fr.cw, fr.ch) / 2);
      const ink = light ? '60,20,10' : '0,0,0';
      g.addColorStop(0, `rgba(${ink},0)`); g.addColorStop(1, `rgba(${ink},${(0.16 * ex.k).toFixed(3)})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, fr.cw, fr.ch);
    }
    ctx.restore();
    this.paintMilestones(ctx, fr);
  },

  /** The hand-checked milestones near this age: a ring and a name, a sentence on hover. */
  paintMilestones(ctx: CanvasRenderingContext2D, fr: LifeFrame) {
    if (!DATA) return;
    const { T } = fr, placed: number[][] = [];
    const X = (lon: number) => fr.tx + fr.s * fr.px(fr.deep ? wrap180(lon - fr.rot) : lon), Y = (lat: number) => fr.ty + fr.s * fr.py(lat);
    ctx.save();
    ctx.font = 'italic ' + fontUI(11.5, 600); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    for (const [name, ma, plate, lon10, lat10, text] of DATA.milestones) {
      const w = Math.max(0.09 * ma, 0.0012), d = Math.abs(fr.t - ma) / w;
      if (d >= 1) continue;
      const a = sstep(1, 0.55, d);
      let p: [number, number] | null;
      if (ma > 1000 && fr.t > 1000) {
        const s = sketchCentres(fr.t, fr.rot).sort((q, r) => r[2] - q[2])[0];
        p = s ? [s[0], s[1]] : null;
      } else p = place(plate, lon10 / 10, lat10 / 10, fr);
      if (!p) continue;
      const x = X(p[0]), y = Y(p[1]);
      if (x < 0 || x > fr.cw || y < 0 || y > fr.ch) continue;
      const tw = textW(ctx, name, ctx.font);
      const b = [x - 5, y - 8, x + 9 + tw, y + 8];
      if (placed.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue;
      placed.push(b);
      ctx.globalAlpha = a;
      ctx.lineWidth = 1.6; ctx.strokeStyle = T.ink; ctx.fillStyle = T.bg;
      ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.lineJoin = 'round'; ctx.lineWidth = 3.4; ctx.strokeStyle = T.bg; ctx.strokeText(name, x + 7, y);
      ctx.fillStyle = T.ink2; ctx.fillText(name, x + 7, y);
      this._marks.push({ b, tip: `<div class=t>${name}</div><div>${text}</div><div class=m>${fmtAgo(ma)} · fossil site</div>` });
    }
    ctx.restore();
  },

  /** Nothing of life on this frame (after the hand-off, or another view). */
  clear(t: number) { this._t = t; this._drawn = []; this._marks = []; this._ex = { k: 0, name: '' }; },

  /** The tooltip for a screen point: a milestone, else the strongest colony there ('' for none). */
  tipAt(sx: number, sy: number): string {
    for (const m of this._marks) if (sx >= m.b[0] - 3 && sx <= m.b[2] + 3 && sy >= m.b[1] - 3 && sy <= m.b[3] + 3) return m.tip;
    const fr = this._frame; if (!fr || !this._drawn.length) return '';
    const wx = (sx - fr.tx) / fr.s, wy = (sy - fr.ty) / fr.s;
    let best: Drawn | null = null, bv = 0.25;
    for (const d of this._drawn) {
      let v = 0;
      for (const [x, y, r, s, k] of d.blobs) {
        const dx = (wx - x) / s / r, dy = (wy - y) / r;
        v = Math.max(v, k * Math.exp(-(dx * dx + dy * dy) * 2.2));
      }
      v *= d.a;
      if (v > bv) { bv = v; best = d; }
    }
    if (!best) return '';
    return `<div class=t>${best.g.name}</div><div class=m>${span(best.g)} · from fossil finds</div>`;
  },

  /** The key's rows: the groups on the map now, strongest first; the extinction if one is near. */
  keyRows(): { name: string; col: string }[] {
    const rows = [...this._drawn].sort((p, q) => q.a - p.a).filter(d => d.a > 0.15).map(d => ({ name: d.g.name, col: d.col }));
    return rows;
  },
  extinction(): string { return this._ex.k > 0.35 ? `${this._ex.name} mass extinction` : ''; },
  keyHead(): string { return `Life · ${fmtAgo(this._t)}`.toUpperCase(); },
  info: INFO,
  /** The hand-checked milestones, [name, Ma], for the bottom rail (railevents.ts); empty until the data lands. */
  milestones(): [string, number][] { if (!DATA) { this.load(_railPing); return []; } return DATA.milestones.map(m => [m[0], m[1]]); },
  /** for the key's ⓘ */
  infoTip(): string { return `<div class=t>Life</div><div class=m>${INFO} Plates: Merdith et al. 2021; fossils: the Paleobiology Database (CC BY 4.0).</div>`; },
};
