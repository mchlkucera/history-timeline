/* =============================================================================
   PLATES THAT MOVE — the deep map's continents at ANY age, not only at the
   ages a snapshot was drawn for.

   "add in more snapshots to make it bit more smooth animation from pangaea to
   the modern" (Michal, 12. 12. 2026)

   public/data/paleo/motion.json (scripts/build-paleo-motion.mjs) holds every
   coastline feature of the reconstruction ONCE, in its own base frame, and for
   each plate one rotation (a quaternion) per age: every 5 Ma back to 300 Ma,
   every 20 Ma beyond. An age between two of them turns each plate by the
   slerp of its two rotations, so a continent glides instead of being swapped
   for the next picture. A feature that exists at only one of the two ages (a
   terrane not yet accreted, an island not yet risen) fades over the step.

   One file of ~1 MB, fetched once when the map nears deep time, then cached
   for the session — every age is computed from it, there is nothing per age
   left to fetch ahead of Play.
============================================================================= */

interface Feat { plate: number; at: Uint8Array; v: Float32Array }
interface Motion { ages: number[]; q: Float32Array[]; feats: Feat[] }

let _m: Motion | null = null;
let _req: Promise<void> | null = null;
let _failAt = -Infinity;
const RETRY_MS = 10000;

export const motionReady = () => !!_m;
export const motionFailed = () => !_m && performance.now() - _failAt < RETRY_MS;
/** The oldest age the motion reaches (1000 Ma). */
export const motionMax = () => (_m ? _m.ages[_m.ages.length - 1] : 0);

/** Fetch motion.json once; `done` repaints when it lands or fails. */
export function loadMotion(done: () => void): Promise<void> {
  if (_m) return Promise.resolve();
  if (_req) return _req;
  if (motionFailed()) return Promise.resolve();
  _req = fetch('/data/paleo/motion.json')
    .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
    .then((d: { ages: number[]; q: number[][]; feats: number[][] }) => {
      const D = Math.PI / 180;
      const feats: Feat[] = d.feats.map(f => {
        // [plate, ow, ox, oy, oz, nRuns, k0, k1, …, lon10, lat10, …]. The
        // fixed offset is folded into the base vectors here, once.
        const nr = f[5], at = new Uint8Array(d.ages.length), o = 6 + 2 * nr;
        for (let r = 0; r < nr; r++) for (let k = f[6 + 2 * r]; k <= f[7 + 2 * r]; k++) at[k] = 1;
        const ow = f[1] / 1e4, ox = f[2] / 1e4, oy = f[3] / 1e4, oz = f[4] / 1e4;
        const O = [1 - 2 * (oy * oy + oz * oz), 2 * (ox * oy - ow * oz), 2 * (ox * oz + ow * oy),
          2 * (ox * oy + ow * oz), 1 - 2 * (ox * ox + oz * oz), 2 * (oy * oz - ow * ox),
          2 * (ox * oz - ow * oy), 2 * (oy * oz + ow * ox), 1 - 2 * (ox * ox + oy * oy)];
        const n = (f.length - o) / 2, v = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          const lon = f[o + 2 * i] / 10 * D, lat = f[o + 1 + 2 * i] / 10 * D, c = Math.cos(lat);
          const x = c * Math.cos(lon), y = c * Math.sin(lon), z = Math.sin(lat);
          v[3 * i] = O[0] * x + O[1] * y + O[2] * z; v[3 * i + 1] = O[3] * x + O[4] * y + O[5] * z; v[3 * i + 2] = O[6] * x + O[7] * y + O[8] * z;
        }
        return { plate: f[0], at, v };
      });
      _m = { ages: d.ages, q: d.q.map(r => Float32Array.from(r, x => x / 1e4)), feats };
    })
    .catch(() => { _failAt = performance.now(); })
    .finally(() => { _req = null; done(); });
  return _req;
}

/** The rings at one age, in degrees (lon, lat, lon, lat, …), in three sets:
 *  features present at both neighbouring ages (drawn solid), and those present
 *  at only the younger or only the older one, with the alpha each fades by. */
export interface MotionFrame { solid: Float32Array[]; fade: { rings: Float32Array[]; alpha: number }[] }

const _mat = new Float32Array(9);
/** quaternion slerp of plate p between age rows k and k+1, as a rotation matrix */
function plateMatrix(q: Float32Array, k: number, f: number, useA: boolean, useB: boolean): Float32Array {
  let aw = q[4 * k], ax = q[4 * k + 1], ay = q[4 * k + 2], az = q[4 * k + 3];
  const k2 = Math.min(k + 1, q.length / 4 - 1);
  let bw = q[4 * k2], bx = q[4 * k2 + 1], by = q[4 * k2 + 2], bz = q[4 * k2 + 3];
  if (!useB) { bw = aw; bx = ax; by = ay; bz = az; }
  if (!useA) { aw = bw; ax = bx; ay = by; az = bz; }
  let d = aw * bw + ax * bx + ay * by + az * bz;
  if (d < 0) { bw = -bw; bx = -bx; by = -by; bz = -bz; d = -d; }
  let sa = 1 - f, sb = f;
  if (d < 0.9995) {
    const th = Math.acos(Math.min(1, d)), s = Math.sin(th);
    sa = Math.sin((1 - f) * th) / s; sb = Math.sin(f * th) / s;
  }
  let w = sa * aw + sb * bw, x = sa * ax + sb * bx, y = sa * ay + sb * by, z = sa * az + sb * bz;
  const l = Math.hypot(w, x, y, z) || 1; w /= l; x /= l; y /= l; z /= l;
  const m = _mat;
  m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y - w * z); m[2] = 2 * (x * z + w * y);
  m[3] = 2 * (x * y + w * z); m[4] = 1 - 2 * (x * x + z * z); m[5] = 2 * (y * z - w * x);
  m[6] = 2 * (x * z - w * y); m[7] = 2 * (y * z + w * x); m[8] = 1 - 2 * (x * x + y * y);
  return m;
}

/** The continents at `ma` million years ago (clamped to the data's range). */
export function motionAt(ma: number): MotionFrame | null {
  const M = _m; if (!M) return null;
  const A = M.ages, last = A.length - 1;
  ma = Math.max(A[0], Math.min(A[last], ma));
  let k = 0; while (k < last - 1 && A[k + 1] <= ma) k++;
  const f = last === 0 ? 0 : Math.max(0, Math.min(1, (ma - A[k]) / (A[k + 1] - A[k])));
  const R = 180 / Math.PI;
  const solid: Float32Array[] = [], onlyA: Float32Array[] = [], onlyB: Float32Array[] = [];
  for (const ft of M.feats) {
    const inA = ft.at[k] === 1, inB = ft.at[k + 1] === 1;
    if (!inA && !inB) continue;
    if (!inB && f >= 0.999) continue;
    if (!inA && f <= 0.001) continue;
    const q = M.q[ft.plate], hasA = q[4 * k] !== 0 || q[4 * k + 1] !== 0, hasB = k + 1 < A.length && (q[4 * k + 4] !== 0 || q[4 * k + 5] !== 0);
    const m = plateMatrix(q, k, f, hasA || !hasB, hasB);
    const v = ft.v, n = v.length / 3, out = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const x = v[3 * i], y = v[3 * i + 1], z = v[3 * i + 2];
      const X = m[0] * x + m[1] * y + m[2] * z, Y = m[3] * x + m[4] * y + m[5] * z, Z = m[6] * x + m[7] * y + m[8] * z;
      out[2 * i] = Math.atan2(Y, X) * R; out[2 * i + 1] = Math.asin(Math.max(-1, Math.min(1, Z))) * R;
    }
    (inA && inB ? solid : inA ? onlyA : onlyB).push(out);
  }
  const fade: MotionFrame['fade'] = [];
  // each side holds full strength over half the step: where a feature and the
  // variant standing in for it overlap, the pair is opaque at every moment,
  // and a terrane that is really arriving still fades in
  if (onlyA.length) fade.push({ rings: onlyA, alpha: Math.min(1, 2 * (1 - f)) });
  if (onlyB.length) fade.push({ rings: onlyB, alpha: Math.min(1, 2 * f) });
  return { solid, fade };
}

/**
 * ONE PLATE'S TURN AT AN AGE, for anything else that rides the plates (life.ts:
 * a fossil site kept in today's coordinates and the index of the plate under
 * it). The same slerp the coastlines get, as a 3×3 rotation matrix (a fresh
 * copy), or null when the plate does not exist at either neighbouring age.
 */
export function plateMatrixAt(plate: number, ma: number): Float32Array | null {
  const M = _m; if (!M) return null;
  const q = M.q[plate]; if (!q) return null;
  const A = M.ages, last = A.length - 1;
  ma = Math.max(A[0], Math.min(A[last], ma));
  let k = 0; while (k < last - 1 && A[k + 1] <= ma) k++;
  const f = last === 0 ? 0 : Math.max(0, Math.min(1, (ma - A[k]) / (A[k + 1] - A[k])));
  const hasA = q[4 * k] !== 0 || q[4 * k + 1] !== 0, hasB = k + 1 < A.length && (q[4 * k + 4] !== 0 || q[4 * k + 5] !== 0);
  if (!hasA && !hasB) return null;
  return Float32Array.from(plateMatrix(q, k, f, hasA || !hasB, hasB));
}
