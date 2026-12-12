/* =============================================================================
   build-life.mjs — LIFE ON THE MAP, from the first cells to the first cities.

   "we could add in biology! so that something is happening on the map between
   the old ages and modern history" (owner, 12. 12. 2026)

   Each major group of life becomes a handful of density centres per time step,
   each one tied to the PLATE it sits on, so the map can turn it with the same
   rotation that turns the continents (paleomotion.ts) and the colony rides its
   continent as it glides.

   WHERE THE PLACES COME FROM
     · The Paleobiology Database (paleobiodb.org data service 1.2, CC BY 4.0):
       fossil COLLECTIONS (one record per locality, with its age range and its
       PRESENT-DAY coordinates) for one query per group, e.g.
       https://paleobiodb.org/data1.2/colls/list.json?base_name=Dinosauria^Aves&max_ma=235&min_ma=66&vocab=com
     · Hand-placed, from the literature, where PBDB is thin or the story is
       about a few famous sites: microbial mats, early hominins, Homo erectus and
       its kin, Homo sapiens' spread (see HAND below).

   WHY PRESENT-DAY COORDINATES + A PLATE, NOT PBDB'S PALEOCOORDINATES
     PBDB's paleocoordinates come from its own rotation models (Wright 2013,
     Scotese, Seton …), not from MERDITH2021, which draws the continents here.
     A fossil placed by one model on continents drawn by another lands in the
     sea at many ages. So each centre keeps today's lon/lat and the index of
     the MERDITH2021 plate (public/data/paleo/motion.json) whose present-day
     coastline polygon contains it (or the nearest one within a few degrees);
     the client turns it by that plate's rotation at any age, exactly as it
     turns the coast. A centre is therefore always on its own continent.

   BINNING
     Per group, every `step` Ma between its start and end: the collections whose
     age range overlaps the window (mid-age within ±step, triangular weight,
     wide ranges down-weighted), grouped by plate, clustered on a 6° grid and
     merged within ~14°, the strongest `k` kept: [plate, lon, lat, weight, radius].

   OUTPUT  public/data/life.json (target ≤ 400 KB)
     { source, licence, citation, built, plates,
       groups: [{ id, name, start, end, where: 'margin'|'sea'|'land', bins: [[ma, plate, lon10, lat10, w100, rKm10, …], …] }],
       milestones: [[name, ma, plate, lon10, lat10, sentence], …] }

   Run:  node scripts/build-life.mjs   (network to paleobiodb.org, one request at
         a time with a pause; LIFE_CACHE=<dir> keeps the raw responses)
   ============================================================================= */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PUB = join(HERE, '..', 'public', 'data');
const CACHE = process.env.LIFE_CACHE || '';
const API = 'https://paleobiodb.org/data1.2/colls/list.json';

/* ── THE GROUPS, oldest first. start/end in Ma (start older). `q` is the PBDB
   filter; `step` the bin width; `k` the centres kept per bin. ──────────────── */
const GROUPS = [
  { id: 'mats', name: 'Microbial mats', start: 3500, end: 480, where: 'margin', step: 0, k: 0 },
  { id: 'ediacaran', name: 'Ediacaran biota', start: 575, end: 539, where: 'sea', q: 'interval=Ediacaran', step: 8, k: 6 },
  { id: 'cambrian', name: 'Cambrian explosion', start: 539, end: 445, where: 'sea', q: 'base_name=Trilobita&max_ma=545&min_ma=440', step: 12, k: 9 },
  { id: 'landlife', name: 'Plants & arthropods on land', start: 470, end: 359, where: 'land', q: 'base_name=Embryophyta,Myriapoda,Arachnida&max_ma=475&min_ma=355', step: 12, k: 7 },
  { id: 'tetrapods', name: 'First four-legged animals', start: 375, end: 300, where: 'land', q: 'base_name=Tetrapoda&max_ma=385&min_ma=295', step: 10, k: 6 },
  { id: 'coal', name: 'Coal forests', start: 323, end: 299, where: 'land', q: 'base_name=Tracheophyta&max_ma=330&min_ma=295', step: 6, k: 6 },
  { id: 'reptiles', name: 'Reptiles & mammal ancestors', start: 300, end: 201, where: 'land', q: 'base_name=Amniota^Dinosauria^Mammalia&max_ma=305&min_ma=200', step: 12, k: 7 },
  { id: 'dinosaurs', name: 'Dinosaurs', start: 233, end: 66, where: 'land', q: 'base_name=Dinosauria^Aves&max_ma=235&min_ma=66', step: 8, k: 10 },
  { id: 'flowers', name: 'Flowering plants', start: 130, end: 20, where: 'land', q: 'base_name=Angiospermae&max_ma=135&min_ma=15', step: 8, k: 7 },
  { id: 'mammals', name: 'Mammals & birds', start: 66, end: 2.6, where: 'land', q: 'base_name=Mammalia,Aves&max_ma=66&min_ma=2.5', step: 4, k: 10 },
  { id: 'hominins', name: 'Early hominins', start: 7, end: 1.4, where: 'land', step: 0, k: 0 },
  { id: 'erectus', name: 'Homo erectus & archaic humans', start: 1.9, end: 0.04, where: 'land', step: 0, k: 0 },
  { id: 'sapiens', name: 'Homo sapiens', start: 0.3, end: 0.01, where: 'land', step: 0, k: 0 },
];

/* ── HAND-PLACED: [ma, [[lon, lat, weight, radiusKm], …]] per bin ─────────── */
const HAND = {
  // Neoproterozoic stromatolite and microfossil country, ridden back to 1000 Ma;
  // older than that the client puts the mats on the early-Earth sketch's shallows
  mats: [
    [1000, [[133.5, -24, 0.7, 700], [-116, 36, 0.6, 600], [17, 79, 0.5, 500], [110, 62, 0.6, 700], [117, 40, 0.6, 600], [80, 24.5, 0.5, 600], [-13, 20.5, 0.6, 700]]],
    [750, [[138.6, -32, 0.8, 700], [-116, 36, 0.6, 600], [17, 79, 0.6, 500], [110, 62, 0.6, 700], [117, 40, 0.6, 600], [17, -19.5, 0.7, 700], [-13, 20.5, 0.6, 700]]],
    [540, [[138.6, -32, 0.5, 600], [17, -19.5, 0.5, 600], [110, 62, 0.4, 600], [-60, -20, 0.3, 500]]],
    [480, [[138.6, -32, 0.2, 500], [110, 62, 0.2, 500]]],
  ],
  hominins: [
    [7, [[18.9, 16.0, 0.7, 500]]],
    [6, [[18.9, 16.0, 0.4, 450], [35.8, 0.9, 0.6, 450]]],
    [4.4, [[40.5, 10.5, 1, 550], [35.8, 0.9, 0.6, 500]]],
    [3.2, [[40.6, 11.1, 1, 600], [35.2, -3.2, 0.8, 550], [17, 16, 0.35, 400], [36, 4, 0.7, 500]]],
    [2.5, [[40.6, 11.1, 0.9, 600], [36, 3, 0.9, 600], [27.7, -26, 0.7, 550], [35.2, -3.2, 0.6, 500]]],
    [1.8, [[36, 3, 0.8, 600], [27.7, -26, 0.6, 500]]],
    [1.4, [[36, 3, 0.3, 450], [27.7, -26, 0.3, 450]]],
  ],
  erectus: [
    [1.9, [[36.5, 3, 1, 600]]],
    [1.8, [[36.5, 3, 1, 700], [44.3, 41.3, 0.5, 450]]],
    [1.6, [[36.5, 3, 1, 800], [44.3, 41.3, 0.4, 450], [111, -7.4, 0.5, 500], [109.5, 34, 0.4, 500]]],
    [1.0, [[34, 2, 1, 1100], [111, -7.4, 0.6, 550], [112, 32, 0.5, 700], [-3.5, 42.3, 0.3, 450], [36, 32, 0.4, 450]]],
    [0.5, [[30, 0, 1, 1300], [111, -7.4, 0.5, 550], [116, 39.7, 0.6, 700], [5, 47, 0.6, 800], [78, 22, 0.35, 600]]],
    [0.2, [[30, 0, 0.6, 1200], [111, -7.4, 0.35, 500], [112, 32, 0.4, 700], [10, 48, 0.8, 1000], [60, 42, 0.4, 800]]],
    [0.11, [[111, -7.4, 0.3, 450], [10, 46, 0.8, 1000], [55, 42, 0.5, 900], [95, 50, 0.3, 700]]],
    [0.04, [[10, 44, 0.3, 700]]],
  ],
  sapiens: [
    [0.3, [[-8.9, 31.9, 0.6, 600], [36, 5, 0.8, 800], [25, -28, 0.4, 600]]],
    [0.2, [[36, 5, 1, 1000], [25, -28, 0.7, 800], [0, 28, 0.4, 800], [20, 5, 0.5, 900]]],
    [0.12, [[36, 5, 1, 1100], [25, -28, 0.8, 900], [0, 28, 0.5, 900], [20, 5, 0.6, 1000], [35, 32.6, 0.4, 400]]],
    [0.08, [[36, 5, 1, 1200], [25, -28, 0.8, 900], [5, 25, 0.5, 1000], [20, 5, 0.7, 1100]]],
    [0.065, [[36, 5, 1, 1200], [25, -28, 0.8, 900], [20, 5, 0.7, 1100], [48, 20, 0.5, 700], [78, 20, 0.35, 600]]],
    [0.055, [[36, 5, 1, 1200], [20, 5, 0.7, 1100], [25, -28, 0.7, 900], [50, 25, 0.6, 800], [78, 20, 0.6, 900], [103, 15, 0.5, 800], [110, -2, 0.4, 700]]],
    [0.05, [[36, 5, 1, 1200], [20, 5, 0.7, 1100], [25, -28, 0.7, 900], [50, 28, 0.6, 900], [78, 20, 0.7, 1000], [103, 15, 0.6, 900], [112, -2, 0.5, 800], [133, -15, 0.5, 600]]],
    [0.045, [[36, 5, 1, 1200], [20, 5, 0.7, 1100], [25, -28, 0.7, 900], [50, 30, 0.6, 900], [78, 20, 0.8, 1000], [105, 20, 0.7, 1000], [133, -20, 0.6, 900], [22, 45, 0.5, 700], [112, 32, 0.5, 800]]],
    [0.03, [[30, 3, 1, 1400], [25, -28, 0.7, 900], [50, 30, 0.7, 1000], [78, 22, 0.9, 1100], [108, 25, 0.9, 1200], [135, -25, 0.7, 1200], [10, 47, 0.8, 1000], [70, 45, 0.5, 900], [100, 55, 0.4, 900]]],
    [0.02, [[30, 3, 1, 1400], [25, -28, 0.7, 900], [50, 30, 0.7, 1000], [78, 22, 0.9, 1100], [108, 28, 1, 1300], [135, -25, 0.7, 1200], [10, 45, 0.7, 900], [70, 45, 0.5, 900], [110, 58, 0.4, 900], [-168, 65, 0.3, 600]]],
    [0.016, [[30, 3, 1, 1400], [25, -28, 0.7, 900], [50, 30, 0.8, 1000], [78, 22, 0.9, 1100], [108, 28, 1, 1300], [135, -25, 0.7, 1200], [12, 48, 0.8, 1000], [70, 45, 0.5, 900], [110, 58, 0.4, 900], [-150, 63, 0.4, 700], [-120, 50, 0.3, 600]]],
    [0.013, [[30, 3, 1, 1400], [25, -28, 0.7, 900], [50, 30, 0.8, 1000], [78, 22, 0.9, 1100], [108, 28, 1, 1300], [135, -25, 0.7, 1200], [12, 48, 0.9, 1100], [70, 45, 0.5, 900], [110, 58, 0.4, 900], [-105, 40, 0.6, 1100], [-90, 18, 0.4, 700], [-65, -10, 0.5, 1100], [-72, -40, 0.3, 600]]],
    [0.01, [[30, 3, 1, 1400], [25, -28, 0.8, 900], [45, 33, 1, 1000], [78, 22, 1, 1100], [110, 30, 1, 1300], [135, -25, 0.7, 1200], [12, 48, 0.9, 1100], [70, 45, 0.6, 900], [110, 58, 0.4, 900], [-100, 40, 0.8, 1300], [-90, 18, 0.6, 800], [-62, -12, 0.7, 1300], [-70, -38, 0.5, 800]]],
  ],
};

/* ── MILESTONES: [name, ma, lon, lat, one sentence]. Hand-checked dates; where
   the date is debated the sentence says "about". ───────────────────────────── */
const MILESTONES = [
  ['Dresser stromatolites', 3480, 119.4, -21.0, 'Layered mounds built by microbial mats in the Pilbara, Australia, among the oldest widely accepted signs of life.'],
  ['Great Oxidation', 2400, 27.5, -26.0, 'Oxygen made by cyanobacteria begins to build up in the air; rusted iron layers record it.'],
  ['Bangiomorpha', 1047, -94.0, 73.5, 'A red alga from Arctic Canada, the oldest known plant-like organism with a body of many specialised cells.'],
  ['Mistaken Point', 565, -53.2, 46.6, 'Fronds of Ediacaran animals preserved under volcanic ash on the deep sea floor, Newfoundland.'],
  ['Ediacara Hills', 555, 138.6, -30.6, 'Soft-bodied Ediacaran creatures in South Australia, the first large animals, gave the age its name.'],
  ['Chengjiang', 518, 102.9, 24.7, 'Yunnan, China: thousands of Cambrian animals with eyes, guts and legs, preserved to their soft parts.'],
  ['Burgess Shale', 508, -116.5, 51.4, 'A Cambrian sea floor in the Canadian Rockies, full of strange early arthropods and worms.'],
  ['Cooksonia', 430, -3.5, 52.0, 'One of the first plants with a stem, a few centimetres tall, found in Wales.'],
  ['Rhynie chert', 407, -2.85, 57.33, 'Early land plants, fungi and arthropods sealed in hot-spring silica in Scotland.'],
  ['Tiktaalik', 375, -89.0, 78.5, 'A fish with wrists and a neck from Arctic Canada, close to the first four-legged animals.'],
  ['Joggins', 315, -64.4, 45.7, 'Hollow tree stumps of a Nova Scotia coal forest hold some of the earliest reptiles.'],
  ['Ischigualasto', 231, -67.9, -30.0, 'Valley in Argentina with some of the earliest dinosaurs, such as Eoraptor and Herrerasaurus.'],
  ['Archaeopteryx', 150, 11.0, 48.9, 'A feathered dinosaur from a Bavarian lagoon, a link between dinosaurs and birds.'],
  ['Archaefructus', 125, 120.8, 41.6, 'A water plant from Liaoning, China, among the oldest known flowering plants.'],
  ['Chicxulub impact', 66, -89.5, 21.3, 'An asteroid strikes the Yucatán; the dinosaurs other than birds die out.'],
  ['Messel pit', 47, 8.75, 49.92, 'A German lake bed with early horses, primates and birds from the warm Eocene.'],
  ['Toumaï', 7, 18.9, 16.0, 'Sahelanthropus, from Chad, perhaps the oldest known member of the human line.'],
  ['Lucy', 3.2, 40.6, 11.1, 'A skeleton of Australopithecus afarensis from Hadar, Ethiopia: upright walking, a small brain.'],
  ['Dmanisi', 1.8, 44.3, 41.3, 'Skulls in Georgia show early Homo outside Africa by about 1.8 million years ago.'],
  ['Jebel Irhoud', 0.3, -8.87, 31.85, 'Morocco: the oldest known fossils of Homo sapiens, about 300,000 years old.'],
  ['Madjedbebe', 0.065, 132.8, -12.5, 'A rock shelter in northern Australia; people were here by about 50,000–65,000 years ago.'],
  ['Monte Verde', 0.0145, -73.2, -41.5, 'A camp in southern Chile: people had reached the far end of the Americas by about 14,500 years ago.'],
  ['Göbekli Tepe', 0.0115, 38.92, 37.22, 'Stone enclosures built by hunter-gatherers in Anatolia, just before farming and the first towns.'],
];

/* ── PBDB, gently ──────────────────────────────────────────────────────────── */
async function pbdb(g) {
  const file = CACHE && join(CACHE, `${g.id}.json`);
  if (file && existsSync(file)) return JSON.parse(await readFile(file, 'utf8')).records || [];
  const url = `${API}?${g.q}&vocab=com`;
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'history-timeline build-life (open data)' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const txt = await r.text();
      if (file) await writeFile(file, txt);
      await new Promise(res => setTimeout(res, 1500));
      return JSON.parse(txt).records || [];
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise(res => setTimeout(res, 3000 * attempt));
    }
  }
}

/* ── THE PLATES: today's coastline polygons from motion.json ───────────────── */
const motion = JSON.parse(await readFile(join(PUB, 'paleo', 'motion.json'), 'utf8'));
const polys = [];
for (const f of motion.feats) {
  const nr = f[5]; let at0 = false;
  for (let r = 0; r < nr; r++) if (f[6 + 2 * r] === 0) at0 = true;
  if (!at0) continue;
  const q = motion.q[f[0]]; if (!(q[0] === 10000 && q[1] === 0 && q[2] === 0 && q[3] === 0)) continue;
  const o = 6 + 2 * nr, xs = [], ys = [];
  let prev = null, off = 0;
  for (let i = o; i < f.length; i += 2) {
    let x = f[i] / 10; if (prev !== null) { if (x - prev > 180) off -= 360; else if (x - prev < -180) off += 360; } prev = x;
    xs.push(x + off); ys.push(f[i + 1] / 10);
  }
  let a = 0; for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) a += (xs[j] - xs[i]) * (ys[j] + ys[i]);
  polys.push({ plate: f[0], xs, ys, bb: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], area: Math.abs(a / 2) });
}
polys.sort((p, q) => p.area - q.area);                // the smallest polygon that holds a point wins
function inside(P, x, y) {
  let c = false;
  for (let i = 0, j = P.xs.length - 1; i < P.xs.length; j = i++) {
    const yi = P.ys[i], yj = P.ys[j];
    if ((yi > y) !== (yj > y) && x < (P.xs[j] - P.xs[i]) * (y - yi) / (yj - yi) + P.xs[i]) c = !c;
  }
  return c;
}
const _plate = new Map();
/** The plate under a present-day point, or the nearest coast's within 4°; -1 if none. */
function plateOf(lon, lat) {
  const key = `${Math.round(lon * 2)},${Math.round(lat * 2)}`;
  if (_plate.has(key)) return _plate.get(key);
  let best = -1;
  for (const P of polys) {
    for (const x of [lon, lon - 360, lon + 360]) {
      if (x < P.bb[0] || x > P.bb[2] || lat < P.bb[1] || lat > P.bb[3]) continue;
      if (inside(P, x, lat)) { best = P.plate; break; }
    }
    if (best >= 0) break;
  }
  if (best < 0) {
    let bd = 4 * 4;
    const cl = Math.cos(lat * Math.PI / 180);
    for (const P of polys) {
      if (lat < P.bb[1] - 4 || lat > P.bb[3] + 4) continue;
      for (let i = 0; i < P.xs.length; i++) {
        let dx = ((P.xs[i] - lon) % 360 + 540) % 360 - 180; dx *= cl;
        const dy = P.ys[i] - lat, d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = P.plate; }
      }
    }
  }
  _plate.set(key, best);
  return best;
}

/* ── BINNING: weighted points → a few centres ──────────────────────────────── */
const D = Math.PI / 180;
const km = (a, b) => {
  const s = Math.sin((b[1] - a[1]) * D / 2) ** 2 + Math.cos(a[1] * D) * Math.cos(b[1] * D) * Math.sin((b[0] - a[0]) * D / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(s)));
};
function centres(pts, k) {
  // grid → cells per plate
  const cells = new Map();
  for (const p of pts) {
    const key = `${p.plate}|${Math.floor(p.lon / 6)}|${Math.floor(p.lat / 6)}`;
    let c = cells.get(key);
    if (!c) cells.set(key, c = { plate: p.plate, w: 0, sx: 0, sy: 0, sz: 0, pts: [] });
    const cl = Math.cos(p.lat * D);
    c.w += p.w; c.sx += p.w * cl * Math.cos(p.lon * D); c.sy += p.w * cl * Math.sin(p.lon * D); c.sz += p.w * Math.sin(p.lat * D);
    c.pts.push(p);
  }
  let list = [...cells.values()].sort((a, b) => b.w - a.w);
  // greedy merge within ~1500 km on the same plate
  const pos = c => [Math.atan2(c.sy, c.sx) / D, Math.atan2(c.sz, Math.hypot(c.sx, c.sy)) / D];
  const out = [];
  for (const c of list) {
    const here = pos(c);
    const m = out.find(o => o.plate === c.plate && km(pos(o), here) < 1500);
    if (m) { m.w += c.w; m.sx += c.sx; m.sy += c.sy; m.sz += c.sz; m.pts.push(...c.pts); }
    else out.push({ ...c, pts: [...c.pts] });
  }
  list = out.sort((a, b) => b.w - a.w).slice(0, k);
  // the record is lopsided (North America and Europe were dug most): weights are
  // compressed so a well-dug basin does not hide every other place life was
  const wMax = list.length ? list[0].w : 1;
  for (const c of list) c.w = (c.w / wMax) ** 0.55;
  return list.filter(c => c.w >= 0.12).map(c => {
    const p = pos(c);
    let s = 0, ws = 0;
    for (const q of c.pts) { s += q.w * km(p, [q.lon, q.lat]) ** 2; ws += q.w; }
    const r = Math.max(380, Math.min(1500, 320 + 1.15 * Math.sqrt(s / Math.max(ws, 1e-9))));
    return [c.plate, p[0], p[1], c.w, r];
  });
}

const round = (x, n = 10) => Math.round(x * n);
const out = {
  source: 'Paleobiology Database (paleobiodb.org, data service 1.2, fossil collections) and hand-placed sites from the literature',
  licence: 'PBDB data CC BY 4.0; plates MERDITH2021 (CC BY 4.0)',
  citation: 'The Paleobiology Database, https://paleobiodb.org; Merdith et al. (2021), Earth-Science Reviews 214, 103477',
  note: 'From fossil finds — where life is known to have lived, not every place it did.',
  built: new Date().toISOString().slice(0, 10),
  plates: motion.q.length,
  groups: [],
  milestones: [],
};
let miss = 0, total = 0;
for (const g of GROUPS) {
  const bins = [];
  if (HAND[g.id]) {
    for (const [ma, cs] of HAND[g.id]) {
      const row = [ma];
      for (const [lon, lat, w, r] of cs) {
        const pl = plateOf(lon, lat); if (pl < 0) { console.warn('  no plate for', g.id, lon, lat); continue; }
        row.push(pl, round(lon), round(lat), Math.round(w * 100), Math.round(r / 10));
      }
      bins.push(row);
    }
  } else {
    const recs = await pbdb(g);
    const pts = [];
    for (const r of recs) {
      const lon = +r.lng, lat = +r.lat, eag = +r.eag, lag = +r.lag;
      if (!Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(eag)) continue;
      total++;
      const pl = plateOf(lon, lat); if (pl < 0) { miss++; continue; }
      pts.push({ lon, lat, mid: (eag + (Number.isFinite(lag) ? lag : eag)) / 2, span: Math.max(1, eag - (lag || eag)), plate: pl, n: +r.noc || 1 });
    }
    console.log(`${g.id}: ${recs.length} collections, ${pts.length} placed`);
    const ages = [];
    for (let a = g.start; a > g.end - 1e-9; a -= g.step) ages.push(+a.toFixed(3));
    if (ages[ages.length - 1] !== g.end) ages.push(g.end);
    for (const a of ages) {
      const win = [];
      for (const p of pts) {
        const d = Math.abs(p.mid - a) / (g.step * 1.5 + p.span / 2);
        if (d >= 1) continue;
        // a collection with a tight date counts fully, a 40-Ma smear a little
        win.push({ ...p, w: (1 - d) * Math.sqrt(Math.min(p.n, 20)) / Math.sqrt(Math.max(1, p.span / g.step)) });
      }
      const cs = centres(win, g.k);
      const row = [a];
      for (const [pl, lon, lat, w, r] of cs) row.push(pl, round(lon), round(lat), Math.round(w * 100), Math.round(r / 10));
      bins.push(row);
    }
  }
  out.groups.push({ id: g.id, name: g.name, start: g.start, end: g.end, where: g.where, bins });
}
for (const [name, ma, lon, lat, text] of MILESTONES) {
  out.milestones.push([name, ma, plateOf(lon, lat), round(lon), round(lat), text]);
}
await mkdir(PUB, { recursive: true });
const txt = JSON.stringify(out);
await writeFile(join(PUB, 'life.json'), txt);
console.log(`life.json: ${(txt.length / 1024).toFixed(1)} KB · ${total} collections, ${miss} off every plate`);
