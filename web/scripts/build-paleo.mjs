#!/usr/bin/env node
/* =============================================================================
   build-paleo.mjs — reconstructed coastlines for the Deep time globe.

   "Make the map go all the way to the joined continent a long long time ago
   (palathea or something) - include transformations of how earth looked."

   The joined continent is Pangaea, and "how earth looked" before people is a
   question only plate-tectonic reconstructions can answer. This script asks one
   of them for the coastlines at a list of ages and writes them, simplified and
   rounded, to public/data/paleo/. The outputs are committed, like every other
   build script's here: the app never talks to the web service at runtime.

   SOURCE
     GPlates Web Service (EarthByte Group, University of Sydney)
       https://gws.gplates.org/reconstruct/coastlines/?time=<Ma>&model=MERDITH2021
   MODEL
     MERDITH2021 — Merdith, A. S., Williams, S. E., Collins, A. S., et al. (2021).
     "Extending full-plate tectonic models into deep time: Linking the
     Neoproterozoic and the Phanerozoic." Earth-Science Reviews 214, 103477.
     doi:10.1016/j.earscirev.2020.103477
     One model for every snapshot on purpose: it is the one that reaches 1000 Ma
     (Rodinia), and mixing models would make the continents jump between their
     differently drawn outlines at the seam. MULLER2019 / PALEOMAP stop far
     sooner.
   LICENCE
     EarthByte model data is published under CC BY 4.0 — attribution required,
     which the view prints as its credit line.

   OUTPUT  public/data/paleo/<Ma>.json   { ma, polys: [[lon10, lat10, …], …] }
           public/data/paleo/index.json  { ages, model, source, licence, citation, motion }
   The globe reads these snapshots. The flat map draws the MOVING plates from
   motion.json instead (every 5 Ma to 300 Ma, every 20 Ma beyond), which
   scripts/build-paleo-motion.mjs writes — run it after this one.
   Coordinates are integer TENTHS of a degree (±1800, ±900): one character
   shorter than "134.7" and the same 11 km precision, which is already finer
   than the reconstruction's own uncertainty at 250 Ma by orders of magnitude.

   Run:  node scripts/build-paleo.mjs && node scripts/build-paleo-motion.mjs
         (needs network to gws.gplates.org; one request at a time is kinder)
   ============================================================================= */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', 'public', 'data', 'paleo');
const MODEL = 'MERDITH2021';

// Dense where the world changes fastest on the slider (its scale is log-ish, so
// the recent end is stretched) and at the named moments: 66 (the K–Pg
// impact), 250 (Pangaea), 750 (Rodinia breaking up), 1000 (Rodinia).
const AGES = [0, 10, 20, 35, 50, 66, 80, 100, 120, 150, 175, 200, 225, 250, 275, 300,
  340, 380, 420, 460, 500, 540, 600, 650, 700, 750, 800, 900, 1000];

// Douglas–Peucker tolerance in degrees, and the smallest island kept (deg²).
// Tuned so the 29 files together stay under ~2.5 MB.
const TOL = 0.28;
const MIN_AREA = 0.8;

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

// A closed ring starts and ends on the same point, so plain Douglas–Peucker
// sees a zero-length baseline and keeps nothing. Split it at the vertex
// farthest from the start and simplify the two open halves instead.
function simplifyRing(ring) {
  const open = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring.slice();
  let far = 0, fd = -1;
  for (let i = 1; i < open.length; i++) { const d = Math.hypot(open[i][0] - open[0][0], open[i][1] - open[0][1]); if (d > fd) { fd = d; far = i; } }
  const a = dp(open.slice(0, far + 1), TOL), b = dp(open.slice(far).concat([open[0]]), TOL);
  return a.concat(b.slice(1, -1));
}

const area = (r) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(s / 2); };

async function fetchAge(ma) {
  const url = `https://gws.gplates.org/reconstruct/coastlines/?time=${ma}&model=${MODEL}`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise(res => setTimeout(res, 1500 * attempt));
    }
  }
}

function pack(fc) {
  const polys = [];
  for (const f of fc.features || []) {
    const g = f.geometry; if (!g) continue;
    const rings = g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map(p => p[0]) : [];
    for (const ring of rings) {
      if (!ring || ring.length < 4 || area(ring) < MIN_AREA) continue;
      const s = simplifyRing(ring);
      if (s.length < 4) continue;
      const flat = [];
      let px = NaN, py = NaN;
      for (const [x, y] of s) {
        const qx = Math.round(x * 10), qy = Math.round(y * 10);
        if (qx === px && qy === py) continue;
        flat.push(qx, qy); px = qx; py = qy;
      }
      if (flat.length >= 8) polys.push(flat);
    }
  }
  return polys;
}

await mkdir(OUT, { recursive: true });
let total = 0;
const ages = [];
// one at a time — it is a free academic service
for (let i = 0; i < AGES.length; i += 1) {
  const batch = AGES.slice(i, i + 1);
  const res = await Promise.all(batch.map(async ma => [ma, pack(await fetchAge(ma))]));
  for (const [ma, polys] of res) {
    const body = JSON.stringify({ ma, polys });
    await writeFile(join(OUT, `${ma}.json`), body);
    total += body.length; ages.push(ma);
    console.log(`${String(ma).padStart(5)} Ma  ${String(polys.length).padStart(4)} polys  ${(body.length / 1024).toFixed(0)} KB`);
  }
}
ages.sort((a, b) => a - b);
await writeFile(join(OUT, 'index.json'), JSON.stringify({
  ages, model: MODEL,
  source: 'GPlates Web Service (EarthByte), gws.gplates.org',
  licence: 'CC BY 4.0',
  citation: 'Merdith et al. (2021), Earth-Science Reviews 214, 103477',
  motion: 'motion.json',
}));
console.log(`total ${(total / 1024 / 1024).toFixed(2)} MB in ${ages.length} snapshots`);
