/* =============================================================================
   BEFORE THE OLDEST RECONSTRUCTION — the Borders map's first 3.5 billion years,
   and the geological clock it wears in every deep age.

   No rock survives to say where anything was before about a billion years ago,
   so these ages are DRAWN STATES, not data: a magma ocean, the Theia impact, a
   steaming first ocean, a water world with specks of land, the first small
   continents under spreading ice. Each is one noise texture on the sphere
   (seamless at the antimeridian, calm at the poles), painted once per theme and
   cached, then laid over the map's own pole-to-pole frame. No assets.
============================================================================= */
import { clamp, fontMono, fontUI, hexOklch, mix, oklchHex, textW, type Tokens } from './shared';
import { eraAt, periodAt, stateAt } from './globe/eras';

/** The drawn ages, oldest first; the reconstructions take over at 1000 Ma. */
export const EARLY_MA: readonly number[] = Object.freeze([4540, 4510, 4400, 3700, 2400, 1800]);
export const isEarly = (ma: number) => ma > 1000;

/** What each drawn age shows. The moment's own note (eras.ts MOMENTS) heads the
 *  caption; this line says what is on the map and that it is a sketch. */
export const EARLY_NOTE: Record<number, string> = {
  4540: 'No rock survives from this time. The map is a sketch: a magma ocean from pole to pole.',
  4510: 'The impact melts the planet again. The Moon gathers out of the ring of debris thrown into orbit.',
  4400: 'A sketch: a dark ocean over a thin new crust, wrapped in steam, with volcanoes still breaking the surface.',
  3700: 'A sketch: a water world with no oxygen, dissolved iron in the sea, and only scattered specks of land.',
  2400: 'A sketch: the first small continents, and ice spreading out from the poles.',
  1800: 'Much of the continental crust has formed and gathers into an early supercontinent, Columbia (Nuna). Its shape is unknown; the land here is a sketch.',
};

/** Illustrative names on the drawn ages, in (lon, lat) of the map's own frame. */
export const EARLY_NAMES: { name: string; sea?: boolean; card: string; at: Record<number, [number, number]> }[] = [
  { name: 'Magma ocean', sea: true, card: 'Molten rock covering the whole planet, hundreds of kilometres deep, under a sky of rock vapour. It froze into the first crust within a few hundred million years.',
    at: { 4540: [-95, 22], 4510: [-110, 28] } },
  { name: 'Theia impact', card: 'A body about the size of Mars struck the young Earth a glancing blow. The debris it threw into orbit gathered into the Moon, which then circled far closer than it does today.',
    at: { 4510: [35, -14] } },
];
/** Where Theia strikes on the sketch (lon, lat). */
export const THEIA_AT: [number, number] = [35, 12];

// ── noise: 3D value noise on a permutation table, fbm on the unit sphere ────
const PERM = new Uint8Array(512), VAL = new Float32Array(256);
{
  const p = Array.from({ length: 256 }, (_, i) => i);
  let s = 1234567;
  for (let i = 255; i > 0; i--) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; const j = s % (i + 1); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
  for (let i = 0; i < 256; i++) VAL[i] = PERM[(i * 7 + 3) & 255] / 255;
}
function vnoise(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const P = PERM, V = VAL, X = xi & 255, Y = yi & 255, Z = zi & 255;
  const a = P[X] + Y, aa = P[a] + Z, ab = P[a + 1] + Z, b = P[X + 1] + Y, ba = P[b] + Z, bb = P[b + 1] + Z;
  const x00 = V[P[aa]] + (V[P[ba]] - V[P[aa]]) * u, x10 = V[P[ab]] + (V[P[bb]] - V[P[ab]]) * u;
  const x01 = V[P[aa + 1]] + (V[P[ba + 1]] - V[P[aa + 1]]) * u, x11 = V[P[ab + 1]] + (V[P[bb + 1]] - V[P[ab + 1]]) * u;
  const y0 = x00 + (x10 - x00) * v, y1 = x01 + (x11 - x01) * v;
  return y0 + (y1 - y0) * w;
}
function fbm(x: number, y: number, z: number, oct: number, s: number): number {
  let a = 0.5, f = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) { sum += a * vnoise(x * f + s * 17.3, y * f + s * 5.1, z * f + s * 9.7); norm += a; a *= 0.5; f *= 2.03; }
  return sum / norm;
}
const sstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const lerp3 = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const TW = 512, TH = 256;
/** The picture is painted at twice the fields' resolution, the fields read
 *  bilinearly: a threshold on the smooth field keeps coastlines crisp when the
 *  texture is stretched over a 1440px stage, for one cheap colour pass. */
const PW = TW * 2, PH = TH * 2;
function sample(f: Float32Array, x: number, y: number): number {
  const x0 = Math.floor(x), y0 = Math.max(0, Math.min(TH - 2, Math.floor(y)));
  const fx = x - x0, fy = clamp(y - y0, 0, 1);
  const a = (x0 + TW) % TW, b = (x0 + 1) % TW, r0 = y0 * TW, r1 = r0 + TW;
  const t = f[r0 + a] + (f[r0 + b] - f[r0 + a]) * fx, u = f[r1 + a] + (f[r1 + b] - f[r1 + a]) * fx;
  return t + (u - t) * fy;
}
/**
 * ONE NOISE FIELD PER ROLE, sampled once per session (~60 ms each) and shared
 * by every age that uses it: the specks of 4400 Ma are the same ground that
 * grows into the continents of 1800 Ma, and a later age costs one colour pass.
 */
const _field = new Map<string, Float32Array>();
function field(name: string, k: number, oct: number, seed: number, ridged = false): Float32Array {
  const hit = _field.get(name); if (hit) return hit;
  const f = new Float32Array(TW * TH);
  for (let j = 0; j < TH; j++) {
    const lat = (90 - (j + 0.5) / TH * 180) * Math.PI / 180, cl = Math.cos(lat), z = Math.sin(lat) * k;
    for (let i = 0; i < TW; i++) {
      const lon = ((i + 0.5) / TW * 360 - 180) * Math.PI / 180;
      const n = fbm(cl * Math.cos(lon) * k, cl * Math.sin(lon) * k, z, oct, seed);
      f[j * TW + i] = ridged ? 1 - Math.abs(2 * n - 1) : n;
    }
  }
  _field.set(name, f);
  return f;
}
/** Land fraction per drawn age, as a threshold on the shared land field:
 *  about 1%, 2.5%, 7% and 15% of the surface. */
const LAND_THR: Record<number, number> = { 4400: 0.76, 3700: 0.73, 2400: 0.68, 1800: 0.63 };
const _tex = new Map<string, HTMLCanvasElement>();

/**
 * THE SHALLOWS OF A DRAWN AGE (life.ts): up to `n` places just off the sketch's
 * coasts, in the sea within a hair of the land threshold — where microbial mats
 * would have grown on the first continents' margins. Spread out (at least ~28°
 * apart), away from the ice; cached per age. (lon, lat) in the map's own frame.
 */
const _shallow = new Map<number, [number, number][]>();
export function shallowSites(ma: number, n = 7): [number, number][] {
  const hit = _shallow.get(ma); if (hit) return hit;
  const thr = LAND_THR[ma]; if (thr === undefined) return [];
  const f = field('land', 2.2, 6, 3);
  const cand: [number, number, number][] = [];
  for (let j = 4; j < TH - 4; j += 2) {
    const lat = 90 - (j + 0.5) / TH * 180; if (Math.abs(lat) > 52) continue;
    for (let i = 0; i < TW; i += 2) {
      const v = f[j * TW + i];
      if (v > thr - 0.022 && v < thr - 0.003) cand.push([(i + 0.5) / TW * 360 - 180, lat, v]);
    }
  }
  cand.sort((a, b) => b[2] - a[2] || a[0] - b[0]);
  const out: [number, number][] = [];
  const far = (a: number[], b: number[]) => {
    const dl = Math.abs(((a[0] - b[0]) % 360 + 540) % 360 - 180) * Math.cos((a[1] + b[1]) / 2 * Math.PI / 180);
    return Math.hypot(dl, a[1] - b[1]) >= 28;
  };
  for (const c of cand) { if (out.length >= n) break; if (out.every(o => far(o, c))) out.push([c[0], c[1]]); }
  _shallow.set(ma, out);
  return out;
}

/** One drawn age as a PW×PH equirectangular texture (90°N to 90°S). */
export function earlyTexture(ma: number, light: boolean, sea: string, land: string): HTMLCanvasElement {
  const key = `${ma}|${light ? 'L' : 'D'}|${sea}|${land}`;
  const hit = _tex.get(key); if (hit) return hit;
  const cv = document.createElement('canvas'); cv.width = PW; cv.height = PH;
  const c = cv.getContext('2d')!;
  const img = c.createImageData(PW, PH), d = img.data;
  const st = stateAt(ma, []);
  const molten = ma >= 4500;
  // the sea before oxygen leans green (dissolved iron), after it the map's own
  const [sL, sC] = hexOklch(sea);
  const anox = oklchHex(clamp(sL + (light ? 0 : 0.02), 0, 1), Math.max(sC, light ? 0.03 : 0.025), 172);
  const deep = rgb(mix(sea, anox, st.anoxic));
  const shelf = lerp3(deep, rgb(land), 0.4);
  const landA = rgb(land);
  const [lL, lC, lh] = hexOklch(land);
  const landB = rgb(oklchHex(clamp(lL - (light ? 0.05 : 0.04), 0, 1), lC, lh));
  const ice = rgb(light ? oklchHex(0.965, 0.01, 230) : oklchHex(0.64, 0.015, 230));
  const haze = rgb(light ? '#ffffff' : oklchHex(0.42, 0.01, 230));
  const glowC = [255, 122, 42];
  const crust = [30, 12, 8], ember = [98, 24, 10], lava = [226, 84, 28], hot = [255, 207, 110];
  const thr = LAND_THR[ma] ?? 0.7;
  const iceLat = 90 - st.ice * 60;
  const volcanic = ma >= 4300, steam = ma >= 4300;
  const fN = molten ? field('pool', 2.6, 5, 11) : field('land', 2.2, 6, 3);
  const fR = molten ? field('vein', 3.2, 4, 23, true) : null;
  const fG = !molten && volcanic ? field('glow', 6, 3, 41) : null;
  const fI = !molten && st.ice > 0 ? field('ice', 4, 3, 57) : null;
  const fH = !molten && steam ? field('haze', 3.4, 4, 71) : null;
  for (let j = 0; j < PH; j++) {
    const latA = Math.abs(90 - (j + 0.5) / PH * 180), fy = (j + 0.5) / 2 - 0.5;
    for (let i = 0; i < PW; i++) {
      const fx = (i + 0.5) / 2 - 0.5, n = sample(fN, fx, fy);
      const at = (f: Float32Array) => sample(f, fx, fy);
      let col: number[];
      if (fR) {
        let heat = sstep(0.965, 0.997, at(fR)) * 0.85 + sstep(0.56, 0.74, n) * 0.7 + n * 0.12;
        if (ma < 4520) heat = heat * 1.15 + 0.08;      // re-melted by the impact
        heat = clamp(heat, 0, 1);
        col = heat < 0.3 ? lerp3(crust, ember, heat / 0.3)
          : heat < 0.7 ? lerp3(ember, lava, (heat - 0.3) / 0.4) : lerp3(lava, hot, (heat - 0.7) / 0.3);
      } else {
        const isLand = sstep(thr - 0.004, thr + 0.004, n);
        const sw = lerp3(deep, shelf, sstep(thr - 0.012, thr, n) * 0.7);
        const lc = lerp3(landA, landB, sstep(thr + 0.02, thr + 0.14, n) * 0.5);
        col = lerp3(sw, lc, isLand);
        if (fG) col = lerp3(col, glowC, sstep(0.68, 0.75, at(fG)) * 0.85 * isLand);
        if (fI) col = lerp3(col, ice, sstep(iceLat - 3, iceLat + 3, latA + (at(fI) - 0.5) * 16) * 0.92);
        if (fH) col = lerp3(col, haze, sstep(0.5, 0.74, at(fH)) * 0.5);
      }
      const o = (j * PW + i) * 4;
      d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  if (_tex.size > 16) _tex.clear();
  _tex.set(key, cv);
  return cv;
}

/** Land under a Snowball Earth: the reconstruction's own shapes, iced over. */
export const iceLand = (light: boolean) => light ? oklchHex(0.975, 0.01, 230) : oklchHex(0.66, 0.018, 230);
/** Sea ice over a reconstruction, `ice` 0..1 (eras.ts stateAt): thickest at the
 *  poles, thinner at the equator, never hiding the coastlines. */
export function iceWash(ctx: CanvasRenderingContext2D, W: number, H: number, light: boolean, ice: number) {
  const [r, g, b] = rgb(light ? oklchHex(0.975, 0.008, 230) : oklchHex(0.5, 0.02, 230));
  const c = (a: number) => `rgba(${r},${g},${b},${a * ice})`;
  const gr = ctx.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, c(0.7)); gr.addColorStop(0.5, c(0.25)); gr.addColorStop(1, c(0.7));
  ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
}

/** The Theia strike, in world units at (x, y) with world radius R — a glow and
 *  two shock rings, screened onto the molten surface. */
export function paintImpact(ctx: CanvasRenderingContext2D, x: number, y: number, R: number, scale: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const g = ctx.createRadialGradient(x, y, 0, x, y, R);
  g.addColorStop(0, 'rgba(255,248,228,0.98)');
  g.addColorStop(0.1, 'rgba(255,222,150,0.9)');
  g.addColorStop(0.32, 'rgba(255,140,60,0.5)');
  g.addColorStop(1, 'rgba(255,90,30,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 1.4 / scale;
  for (const [f, a] of [[0.55, 0.45], [0.85, 0.28]] as const) {
    ctx.strokeStyle = `rgba(255,205,150,${a})`;
    ctx.beginPath(); ctx.arc(x, y, R * f, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

/**
 * THE GEOLOGICAL CLOCK, top left: the period and era you are standing in and
 * the age. A small panel, out of Europe's way, in screen pixels.
 *
 * Its own eon ribbon is gone: "the timeline here should instead show on the
 * map down below" (owner, 12. 12. 2026). The eons, eras and periods are drawn
 * on the bottom rail now (timerail.ts railPaint), on the same scale as the
 * needle, so the card keeps only its words.
 */
export function geoClock(ctx: CanvasRenderingContext2D, T: Tokens, cw: number, ma: number, age: string) {
  ma = clamp(ma, 0, 4540);
  const era = eraAt(ma), per = periodAt(ma);
  const head = per ? per.name : era.name;
  const tail = per ? ` · ${era.name}` : ' eon';
  const fH = fontUI(13, 650), fT = fontUI(13, 450), fA = fontMono(11, 500);
  const pad = 10, x0 = 12, y0 = 12;
  ctx.font = fH; const wH = textW(ctx, head, fH);
  ctx.font = fT; const wT = textW(ctx, tail, fT);
  ctx.font = fA; const wA = textW(ctx, age, fA);
  const w = Math.max(wH + wT, wA) + pad * 2, h = 48;
  ctx.save();
  ctx.setLineDash([]);
  ctx.globalAlpha = 0.9; ctx.fillStyle = T.panel;
  ctx.beginPath(); ctx.roundRect(x0, y0, w, h, 6); ctx.fill();
  ctx.globalAlpha = 1; ctx.lineWidth = 1; ctx.strokeStyle = T.line; ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.font = fH; ctx.fillStyle = T.ink; ctx.fillText(head, x0 + pad, y0 + 9);
  ctx.font = fT; ctx.fillStyle = T.ink2; ctx.fillText(tail, x0 + pad + wH, y0 + 9);
  ctx.font = fA; ctx.fillStyle = T.ink2; ctx.fillText(age, x0 + pad, y0 + 28);
  ctx.restore();
}
