/* =============================================================================
   build-paleo-motion.mjs — the continents as MOVING plates, not a slideshow.

   "add in more snapshots to make it bit more smooth animation from pangaea to
   the modern" (Michal, 12. 12. 2026)

   A coastline reconstruction is rigid: every coastline polygon GPlates returns
   at an age is one present-day (or once-existing) coastline feature turned by
   its plate's finite rotation. So the same feature comes back at every age with
   the same vertex count, in the same order, at the same distances from each
   other. This script asks the service for the coastlines at ~100 ages, matches
   each polygon to its feature across ages (vertex count + edge lengths, then
   checked by the rotation's residual), works out the ONE rotation that carries
   the feature from its base geometry to each age, and groups features that
   share a rotation at every age into plates. The client then interpolates each
   plate's rotation (quaternion slerp) between neighbouring ages and turns the
   base geometry by it: the continents glide.

   SOURCE  https://gws.gplates.org/reconstruct/coastlines/?time=<Ma>&model=MERDITH2021&wrap=false
           (wrap=false: rings come back whole, never cut at the antimeridian,
           which is what keeps the vertex correspondence)
   MODEL   MERDITH2021, CC BY 4.0 — the same as build-paleo.mjs.

   OUTPUT  public/data/paleo/motion.json
     { ages: [0, 5, …, 1000],
       q:     [[w,x,y,z × ages] per plate],   quaternions × 1e4, 0,0,0,0 where absent
       feats: [[plate, ow, ox, oy, oz, nRuns, k0, k1, …(runs of age indices present), lon10, lat10, …], …] }
   A feature's rotation at an age is its plate's, times its own fixed offset
   (identity for nearly all; see 3b).
   The base ring is in tenths of a degree, in the frame of the YOUNGEST age the
   feature exists at (for nearly all of them: today).

   Run:  node scripts/build-paleo-motion.mjs     (network to gws.gplates.org;
         PALEO_CACHE=<dir> keeps the raw responses, one request at a time)
   ============================================================================= */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', 'public', 'data', 'paleo');
const MODEL = 'MERDITH2021';
const CACHE = process.env.PALEO_CACHE || '';

// Every 5 Ma from today back to 300 Ma (Pangaea), where the map spends most of
// its play time; every 20 Ma beyond, plus every age the snapshots and the notes
// are written for, so a named moment shows exactly its reconstruction.
const NAMED = [340, 380, 420, 460, 500, 540, 600, 650, 700, 750, 800, 900, 1000];
const AGES = [...new Set([
  ...Array.from({ length: 61 }, (_, i) => i * 5),
  ...Array.from({ length: 36 }, (_, i) => 300 + i * 20),
  ...NAMED,
])].sort((a, b) => a - b);

// Base-geometry simplification (degrees) and the smallest polygon kept, in
// cos-weighted square degrees — the same picture the snapshots draw.
const TOL = 0.28;
const MIN_AREA = 0.8;

async function fetchAge(ma) {
  const file = CACHE && join(CACHE, `${ma}.json`);
  if (file && existsSync(file)) return JSON.parse(await readFile(file, 'utf8'));
  const url = `https://gws.gplates.org/reconstruct/coastlines/?time=${ma}&model=${MODEL}&wrap=false`;
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const txt = await r.text();
      if (file) await writeFile(file, txt);
      return JSON.parse(txt);
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise(res => setTimeout(res, 2000 * attempt));
    }
  }
}

const D = Math.PI / 180;
const vec = (lon, lat) => [Math.cos(lat * D) * Math.cos(lon * D), Math.cos(lat * D) * Math.sin(lon * D), Math.sin(lat * D)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const chord = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** One polygon as unit vectors, its closing duplicate dropped. */
function ringOf(coords) {
  let r = coords;
  if (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) r = r.slice(0, -1);
  const v = r.map(([lon, lat]) => vec(lon, lat));
  const far = v.reduce((b, p, i) => (chord(p, v[0]) > chord(v[b], v[0]) ? i : b), 0);
  const sig = [];
  for (let i = 0; i < Math.min(v.length, 10); i++) sig.push(chord(v[i], v[(i + 1) % v.length]));
  sig.push(chord(v[0], v[far]));
  return { lonlat: r, v, far, sig };
}

function polysOf(fc) {
  const out = [];
  for (const f of fc.features || []) {
    const g = f.geometry; if (!g) continue;
    const rings = g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map(p => p[0]) : [];
    for (const r of rings) if (r && r.length >= 4) out.push(ringOf(r));
  }
  return out;
}

/** The rotation matrix (rows) carrying ring a onto ring b, from two of its
 *  points; null if b is not a's rotation (a signature collision). */
function rotationBetween(a, b) {
  const frame = (p, q) => { const e2 = norm(cross(p, q)); return [p, e2, cross(p, e2)]; };
  const A = frame(a.v[0], a.v[a.far]), B = frame(b.v[0], b.v[b.far]);
  // R = B^T-columns × A rows: R x = Σ_k B_k (A_k · x)
  const R = [0, 1, 2].map(i => [0, 1, 2].map(j => B[0][i] * A[0][j] + B[1][i] * A[1][j] + B[2][i] * A[2][j]));
  let worst = 0;
  const step = Math.max(1, Math.floor(a.v.length / 40));
  for (let i = 0; i < a.v.length; i += step) {
    const x = a.v[i], y = [dot(R[0], x), dot(R[1], x), dot(R[2], x)];
    worst = Math.max(worst, chord(y, b.v[i]));
  }
  return worst < 0.002 ? R : null;              // ~0.1°: coordinates come rounded to 1e-4°
}

function quatOf(R) {
  const [[m00, m01, m02], [m10, m11, m12], [m20, m21, m22]] = R;
  const t = m00 + m11 + m22;
  let w, x, y, z;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; w = s / 4; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; w = (m21 - m12) / s; x = s / 4; y = (m01 + m10) / s; z = (m02 + m20) / s; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; w = (m02 - m20) / s; x = (m01 + m10) / s; y = s / 4; z = (m12 + m21) / s; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = s / 4; }
  const l = Math.hypot(w, x, y, z);
  return [w / l, x / l, y / l, z / l];
}

const sameSig = (a, b) => a.v.length === b.v.length && a.sig.every((s, i) => Math.abs(s - b.sig[i]) < 2e-5);

/* ---- 1. every age, matched to the features already seen ---------------- */
if (CACHE) await mkdir(CACHE, { recursive: true });
const master = [];        // { base, rot: Map<ageIx, R>, pos }
const byN = new Map();    // vertex count → master features with it
for (let k = 0; k < AGES.length; k++) {
  const polys = polysOf(await fetchAge(AGES[k]));   // one request at a time: a free academic service
  let matched = 0, added = 0;
  polys.forEach((p, i) => {
    // the feature with this shape that was listed nearest this position last
    // time (the service keeps its features in file order; identical specks
    // are told apart by where they sit in the list)
    let best = null, bestR = null, bd = Infinity;
    for (const f of byN.get(p.v.length) || []) {
      if (f.rot.has(k) || !sameSig(f.base, p)) continue;
      const d = Math.abs(f.pos - i); if (d >= bd) continue;
      const R = rotationBetween(f.base, p); if (R) { best = f; bestR = R; bd = d; }
    }
    if (best) { best.rot.set(k, bestR); best.pos = i; matched++; return; }
    // a feature seen for the first time (it existed only before the ages so far)
    const f = { base: p, rot: new Map([[k, [[1, 0, 0], [0, 1, 0], [0, 0, 1]]]]), pos: i };
    master.push(f); added++;
    if (!byN.has(p.v.length)) byN.set(p.v.length, []);
    byN.get(p.v.length).push(f);
  });
  console.log(`${String(AGES[k]).padStart(5)} Ma  ${polys.length} polys  ${matched} matched  ${added} new`);
}

/* ---- 2. simplify the base geometry, drop the specks -------------------- */
function dp(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / L;
      if (d > best) { best = d; bi = i; }
    }
    if (best > tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function unwrap(r) {
  const out = []; let off = 0, prev = r[0][0];
  for (const [x, y] of r) { const d = x - prev; if (d > 180) off -= 360; else if (d < -180) off += 360; prev = x; out.push([x + off, y]); }
  return out;
}
function simplifyRing(open) {
  let far = 0, fd = -1;
  for (let i = 1; i < open.length; i++) { const d = Math.hypot(open[i][0] - open[0][0], open[i][1] - open[0][1]); if (d > fd) { fd = d; far = i; } }
  const a = dp(open.slice(0, far + 1), TOL), b = dp(open.slice(far).concat([open[0]]), TOL);
  return a.concat(b.slice(1, -1));
}
const area = (r) => { let s = 0, c = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { s += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); c += Math.cos(r[i][1] * D); } return Math.abs(s / 2) * c / r.length; };

/* ---- 3. plates: features that turn together at every age they share ---- */
const plates = [];        // Map<ageIx, quat>
const feats = [];
for (const f of master) {
  const ring = unwrap(f.base.lonlat);
  if (area(ring) < MIN_AREA) continue;
  const s = simplifyRing(ring);
  if (s.length < 3) continue;
  const flat = []; let px = NaN, py = NaN;
  for (const [x, y] of s) {
    const qx = Math.round((((x + 180) % 360 + 360) % 360 - 180) * 10), qy = Math.round(y * 10);
    if (qx === px && qy === py) continue;
    flat.push(qx, qy); px = qx; py = qy;
  }
  if (flat.length < 6) continue;
  const ks = [...f.rot.keys()].sort((a, b) => a - b);
  // the runs of ages it is present at: a feature can miss an age where the
  // service returned it a vertex short (a point on the antimeridian), and the
  // variant then stands in for it as a feature of its own
  const runs = [];
  for (const k of ks) { if (runs.length && runs[runs.length - 1] === k - 1) runs[runs.length - 1] = k; else runs.push(k, k); }
  const q = new Map(); for (const k of ks) q.set(k, quatOf(f.rot.get(k)));
  // the base must be the feature at its youngest age, so q is relative to that
  let pi = plates.findIndex(P => {
    for (const [k, a] of q) { const b = P.get(k); if (b && Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]) < 1 - 2e-8) return false; }
    for (const k of q.keys()) if (P.has(k)) return true;
    return false;
  });
  if (pi < 0) { plates.push(new Map()); pi = plates.length - 1; }
  for (const [k, a] of q) if (!plates[pi].has(k)) plates[pi].set(k, a);
  feats.push({ pi, runs, flat, f, ks, off: [1, 0, 0, 0] });
}

/* ---- 3b. A SHAPE THE SERVICE REDRAWS AT EVERY AGE rides with its land --
   Some coastlines come back with a different outline at each age (Europe's
   does: the service cuts it where plates meet), so they match at one age
   only. Left alone, each would sit still for its step and jump at the next.
   Instead each one is carried by the plate of the nearest long-lived
   feature at its own age: R(k) = R_host(k) · R_host(kb)ᵀ, stored as the host's
   plate plus a fixed offset quaternion. */
const apply = (R, v) => [dot(R[0], v), dot(R[1], v), dot(R[2], v)];
const anchors = feats.filter(e => e.ks.length >= 6);
let hosted = 0;
for (const e of feats) {
  if (e.ks.length >= 6) continue;
  const kb = e.ks[0];
  const c = norm(e.f.base.v.reduce((a, v) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]], [0, 0, 0]));
  let best = null, bd = Infinity;
  for (const h of anchors) {
    const R = h.f.rot.get(kb); if (!R) continue;
    const vs = h.f.base.v, step = Math.max(1, Math.floor(vs.length / 60));
    for (let i = 0; i < vs.length; i += step) { const d = chord(apply(R, vs[i]), c); if (d < bd) { bd = d; best = h; } }
  }
  if (!best || bd > 0.35) continue;                // ~20°: nothing close enough to ride with
  const Rh = best.f.rot.get(kb);
  e.pi = best.pi; e.off = quatOf([0, 1, 2].map(i => [0, 1, 2].map(j => Rh[j][i])));   // R_host(kb)ᵀ
  hosted++;
}
console.log(`${hosted} short-lived outlines ride with a host plate`);
const featOut = feats.map(e => [e.pi, ...e.off.map(x => Math.round(x * 1e4)), e.runs.length / 2, ...e.runs, ...e.flat]);

/* ---- 4. one continuous sign per plate, so a slerp never takes the long way */
const qOut = plates.map(P => {
  const row = new Array(AGES.length * 4).fill(0);
  let prev = null;
  for (let k = 0; k < AGES.length; k++) {
    let a = P.get(k); if (!a) continue;
    if (prev && a[0] * prev[0] + a[1] * prev[1] + a[2] * prev[2] + a[3] * prev[3] < 0) a = a.map(x => -x);
    prev = a;
    for (let c = 0; c < 4; c++) row[k * 4 + c] = Math.round(a[c] * 1e4);
  }
  return row;
});

const body = JSON.stringify({ ages: AGES, model: MODEL, q: qOut, feats: featOut });
await writeFile(join(OUT, 'motion.json'), body);
const verts = feats.reduce((s, e) => s + e.flat.length / 2, 0);
console.log(`motion.json: ${feats.length} features (${verts} vertices) on ${plates.length} plates over ${AGES.length} ages — ${(body.length / 1024).toFixed(0)} KB`);
