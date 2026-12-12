/* eslint-disable @typescript-eslint/no-explicit-any */
// ================= ① MAP =================
// Ported from prototypes/partB.html. Only change: `cv` is resolved in init() instead of
// at module load, because in Next the module is evaluated before the DOM exists.
import {
  $, GEO, YEARS, CAPSULES, SelStore, TimeStore, atlasState, clamp, ensureAtlas, fitCanvas,
  fmtRange, fmtYear, featureAt, fontUI, hasAtlas, hexHsl, hexOklch, hslHex, maxChroma, mix, oklchHex,
  onAtlas, reduceMotion, repaintOnFonts, showTip, hideTip, sovColor, textW, tokens, tv, ty, YMIN, YNOW, YREF,
} from './shared';
import { bindMapNav, BTN_STEP, PlateView, type MapNav } from './mapnav';
import { SelCard } from './selcard';
import { plateScale, stageHeight } from './frame';
import { derivedCount, derivedPolity, describe, featureLabel, interiorPoint, polityForFeature, registerSubject, territoryAt } from './subject';
import { MAP_REGIONS, MapLayers, featureOn, plainLand } from './maplayers';
import { anyRegionOff } from './regions';
import { EARLY_MA, EARLY_NAMES, EARLY_NOTE, THEIA_AT, earlyTexture, geoClock, iceLand, iceWash, isEarly, paintImpact } from './earlyearth';
import { momentAt, stateAt } from './globe/eras';
import { loadMotion, motionAt, motionFailed, motionMax, motionReady } from './paleomotion';
import { Life, type LifeFrame } from './life';
import { BIG_BANG_MA, COSMIC_STEP_MA, EARTH_MA, YBB, cosmicW, cosmosLoaded, loadCosmos } from './cosmos';

/* =============================================================================
   THE ATLAS TINT — why 1492 was a soup, and what it is now.

   MEASURED, not guessed. Three faults stacked, and only the first is the one
   everybody sees:

   1. THE POLYGONS GENUINELY OVERLAP, and only in 1492. Sampling the Americas
      on a 1° grid: 1492 runs a mean stack depth of 1.96 with a maximum of 8 —
      the source atlas (aourednik/historical-basemaps) draws indigenous nation
      extents that legitimately nest and cross. 1600 and 1715 measure 1.00 flat
      and 1279 measures 1.00. So the 881-feature year was not adjacent shapes
      bleeding at the seams; it was up to eight translucent fills multiplying
      on top of one another, which is the definition of mud. Alpha could never
      have survived that, so the fills are now OPAQUE and the overlap is
      resolved by Z-ORDER instead — see buildPaths.

   2. THE COLOUR VARIATION WAS FREE JITTER. sovColor() hands an unfamous
      sovereign `hsl(h 34-52% 52-66%)`, and HSL lightness is not lightness:
      across 1492's 830 distinct sovereigns that band spans OKLab L 0.400 →
      0.828 and chroma 0.055 → 0.203. Half the perceptual range and a 3.7×
      chroma spread, at random, on adjacent ground — that is the psychedelia.
      The territory pigment now keeps the sovereign's HUE (so one empire is
      still one hue on the map, in the core sample's swatch and in the cube)
      and BOUNDS the other two axes to a three-rung ladder inside one narrow
      band: ΔL 0.09 total, one chroma. It is the same discipline the timeline's
      catLadder applies, spelled for a field of contiguous fills rather than
      for rectangles floating on whitespace.

   3. THE LABELS NEVER CHECKED EACH OTHER. See labels() below.

   The band is chosen where sRGB actually has room. The tightest hue holds
   C 0.111 at L 0.78 and C 0.088 at the top rung L 0.825, so the 0.086 target
   is reached at EVERY hue: the tint is genuinely uniform, nothing clips, and
   therefore nothing drifts in hue — the one thing a sovereign's colour may not
   lose. Dark ground gets its own band (L 0.395–0.485, C 0.066) for the same
   reason, measured the same way.
============================================================================= */
const TINT = {
  light: { L: [0.735, 0.780, 0.825], C: 0.086, neutral: 0.830 },
  dark: { L: [0.395, 0.440, 0.485], C: 0.066, neutral: 0.375 },
};
/** Chroma for ground the atlas does not attribute to anyone. Not zero — it is
 *  still land and still needs to sit on the sea — but far enough below the
 *  0.086/0.066 the named powers get (ΔE ≈ 7) to read as "nobody said". */
const NEUTRAL_C = 0.010;
/** Which of the three rungs this sovereign takes. Decorrelated from the hue on
 *  purpose: two neighbours that landed on near-identical hues then still have a
 *  2-in-3 chance of differing by ΔL 0.045 (≈ΔE 4.5) as well as by their border. */
const rungOf = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0; h = Math.imul(h, 2246822507) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0; h = Math.imul(h, 3266489909) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) % 3;
};
const _tint = new Map<string, [string, string]>();
/** [fill, dimmed fill] for one sovereign on this ground. The dim is a real
 *  colour mixed toward the sea, NEVER an alpha: alpha over eight stacked
 *  polygons is the bug this whole file just walked away from. */
function territoryFill(sov: string, light: boolean, sea: string): [string, string] {
  const key = (light ? 'L' : 'D') + sov;
  const hit = _tint.get(key); if (hit) return hit;
  const band = light ? TINT.light : TINT.dark;
  const named = (sov || '').trim() && (sov || '').trim() !== '?';
  let L: number, C: number, h: number;
  if (named) {
    const src = sovColor(sov);                       // the sovereign's identity hue
    const m = /^hsl\(([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\)$/.exec(src);
    const hex = m ? hslHex(+m[1], +m[2], +m[3]) : src;
    h = hexOklch(hex)[2];
    L = band.L[rungOf(sov)];
    C = band.C;
  } else {
    // GROUND NOBODY IS NAMED FOR. 51 of 75 features at 3000 BCE, 91 of 617 at
    // 1600 — the source atlas draws the shape and leaves the label blank, and
    // the old palette handed all of it one arbitrary olive, which claimed
    // there was a polity called '?' holding two thirds of the Bronze Age. It
    // gets the sea's own hue at almost no chroma instead: unmistakably land,
    // unmistakably unattributed, and the handful of named powers on those
    // snapshots finally stand out of it.
    h = hexOklch(sea)[2];
    L = band.neutral;
    C = NEUTRAL_C;
  }
  const fill = oklchHex(L, Math.min(C, maxChroma(L, h) * 0.97), h);
  const out: [string, string] = [fill, mix(sea, fill, 0.30)];
  if (_tint.size > 6000) _tint.clear();
  _tint.set(key, out);
  return out;
}

/* =============================================================================
   BACK TO ONE CONTINENT — the map's time axis runs past history into the plate
   reconstructions the Deep time globe already draws.

   "Make it go all the way to the one continent (the map)." The eighteen
   atlas snapshots stop at 3000 BCE; public/data/paleo holds Merdith et al.
   2021 (GPlates) at 28 ages from 10 Ma to 1 Ga. They join into ONE axis, oldest
   first, so a scroll back from 1994 walks out of history, through Gondwana and
   Laurasia, into Pangaea and on to Rodinia. 0 Ma is left out: it is today's
   coastline, and the atlas already draws today.

   These are the STEPS — the slider's stops, the notes, the named moments. What
   is drawn between them is continuous: paleomotion.ts turns the plates to any
   age from one file (motion.json, ~250 KB gzipped, every 5 Ma back to 300 Ma),
   fetched when the map nears deep time and never at boot. The per-age
   snapshots below are only the fallback if that file cannot be had.
   The list is a constant for the same reason ATLAS_YEARS is: the slider and the
   axis need it synchronously. It mirrors public/data/paleo/index.json.
============================================================================= */
export const PALEO_MA: readonly number[] = Object.freeze([
  1000, 900, 800, 750, 700, 650, 600, 540, 500, 460, 420, 380, 340, 300,
  275, 250, 225, 200, 175, 150, 120, 100, 80, 66, 50, 35, 20, 10,
]);
/** A reconstruction's age as a year on the app's one time axis. */
export const maYear = (ma: number) => YREF - ma * 1e6;
interface MapStep { year: number; ma: number | null }
/** The map's whole time axis: the plate reconstructions, then the atlas. */
export const MAP_STEPS: readonly MapStep[] = Object.freeze([
  ...COSMIC_STEP_MA.map(ma => ({ year: maYear(ma), ma })),  // before the Earth: the 3D scene (cosmos.ts)
  ...EARLY_MA.map(ma => ({ year: maYear(ma), ma })),   // drawn states, no data (earlyearth.ts)
  ...PALEO_MA.map(ma => ({ year: maYear(ma), ma })),
  ...YEARS.map(y => ({ year: y, ma: null })),
]);
/** Index of the first historical snapshot (3000 BCE) on MAP_STEPS. */
export const MAP_H0 = COSMIC_STEP_MA.length + EARLY_MA.length + PALEO_MA.length;

/** ["300", "million years ago"] for a deep moment, null inside the last million
 *  years — where an ordinary year (fmtY) still reads better than a fraction. */
export function deepParts(y: number): [string, string] | null {
  const a = YREF - y;
  if (!(a >= 1e6)) return null;
  if (a >= 1e9) return [String(parseFloat((a / 1e9).toPrecision(3))), 'billion years ago'];
  return [String(Math.round(a / 1e6)), 'million years ago'];
}
/**
 * ONE PEOPLE, ONE INK (audit D25, 10. 12. 2026: "Australia is unlabelled
 * confetti of tiny shapes (merge them)"). The atlas tiles Australia in 1600,
 * 1715 and 1783 with ~270 nations of a few square degrees each, every one its
 * own sovereign and so its own colour — far too small to name, so they read
 * as noise. Inside a box listed here, a SMALL SELF-SOVEREIGN territory takes
 * the ink of the people it belongs to and a faint hairline: one region on the
 * map, while hover and click still name the nation under the cursor.
 */
const PEOPLES: { bb: [number, number, number, number]; ink: string }[] = [
  { bb: [112, -44, 154, -10], ink: 'Australian aboriginal hunter-gatherers' },
];
function peopleInk(f: { sov: string; name: string; area: number; bb: number[] }): string | null {
  if (f.area >= 40 || f.sov !== f.name) return null;
  for (const g of PEOPLES) {
    if (f.bb[0] >= g.bb[0] && f.bb[2] <= g.bb[2] && f.bb[1] >= g.bb[1] && f.bb[3] <= g.bb[3]) return g.ink;
  }
  return null;
}
/**
 * CULTURE AREAS ARE NOT STATES. The atlas draws "Bantu", "Khoisan" or "Plain bison
 * hunters" with the same ruler-straight edges as a kingdom's frontier. They are drawn
 * paler, inset from their edges and named in italic, so the edge reads as approximate.
 */
const CULTURE_RE = /hunter|gatherer|forager|fishers|fichers|\bpeoples?\b|\bcultures?\b|nomads|pastoral|herders|farmers|\btribes\b/i;
const CULTURE_NAMES = new Set(['Bantu', 'Khoisan', 'Khoiasan', 'Austronesians', 'Dravidians', 'Semites', 'Berbers', 'Saami', 'Ainu', 'Celtiberians', 'Cimerians', 'Arameans', 'Vedic Aryans']);
function isCulture(f: any, y: number): boolean {
  const n = derivedCount();
  if (f._culN === n) return f._cul;
  const nm = typeof f.name === 'string' ? f.name.trim() : '';
  let c = CULTURE_RE.test(nm) || CULTURE_NAMES.has(nm);
  if (!c && n) { const pid = polityForFeature(f.sov, f.name, y); c = !!pid && derivedPolity(pid)?.kind === 'peoples'; }
  f._culN = n; f._cul = c;
  return c;
}
/** "4.54 billion years ago" — the deep readout's words for an age in Ma. */
const ageWords = (ma: number) => { const p = deepParts(YREF - ma * 1e6); return p ? `${p[0]} ${p[1]}` : fmtYear(YREF - ma * 1e6); };
/** The flat map's own 4.54 Ga picture, which the 3D scene wraps on its sphere. */
const earthTexture = (T: any, light: boolean) => earlyTexture(4540, light, T.sea, plainLand(T, light));
/** The named moment at an age (eras.ts), as the caption's first line. */
const momentLine = (ma: number) => { const m = momentAt(ma); return m ? `<b>${m.label}</b> — ${m.note}<br>` : ''; };
/** px the pointer must travel from a press before the hover tip returns. */
const TIP_QUIET = 48;
/** One moment, written the way the whole app writes it (shared.ts fmtYear,
 *  "one way to write a year", 10. 12. 2026): "500 CE", "1783", "300 million
 *  yrs ago". Kept under this name for its importers. */
export const fmtMapYear = (y: number) => fmtYear(y);

/**
 * WHAT YOU ARE LOOKING AT, ONE OR TWO SENTENCES PER AGE. Supercontinent dates
 * are approximate and debated, so every one of them says "about" or names the
 * process rather than a date; the snapshot's own age is the reconstruction's.
 */
const PALEO_NOTE: Record<number, string> = {
  10: 'The continents sit almost where they are today. India keeps pressing into Asia, and the Himalaya are still rising.',
  20: 'Africa and Arabia are closing on Eurasia, squeezing shut the last of the Tethys Ocean.',
  35: 'Australia and South America are pulling away from Antarctica. With an ocean opening all around it, Antarctica begins to freeze over.',
  50: 'India is meeting Asia — the collision that will raise the Himalaya. The world is far warmer than today, with no ice at the poles.',
  66: 'The end of the age of dinosaurs: an asteroid strikes the Yucatán coast. India is an island, drifting north across the Tethys.',
  80: 'The Atlantic keeps widening, and a shallow sea splits North America in two. India has broken away from Madagascar.',
  100: 'Africa and South America have parted: the South Atlantic is open. High seas flood the low ground of every continent.',
  120: 'Gondwana is breaking up. The South Atlantic is unzipping between Africa and South America, and India is leaving Antarctica and Australia behind.',
  150: 'Pangaea has split in two: Laurasia in the north, Gondwana in the south, with the young Atlantic opening between them.',
  175: 'Pangaea is starting to break apart. The central Atlantic opens as North America pulls away from Africa.',
  200: 'Pangaea is still whole, but it is rifting where the Atlantic will open; the lava that pours out there comes with the end-Triassic extinction.',
  225: 'Pangaea, one supercontinent wrapped around the Tethys Sea, facing a single world ocean, Panthalassa. The first dinosaurs appear about now.',
  250: 'Pangaea, the one continent. The worst extinction in Earth’s history has just wiped out most life in the sea.',
  275: 'Pangaea stretches from pole to pole. Its interior, far from any sea, is turning to desert.',
  300: 'Gondwana and Laurussia have collided into Pangaea, raising a mountain chain across its middle. Coal swamps fill the tropics while ice covers the south.',
  340: 'Gondwana is closing in on Laurussia from the south. The ocean between them is narrowing towards the collision that will make Pangaea.',
  380: 'Laurussia — North America, Greenland and northern Europe — lies on the equator, Gondwana over the South Pole. The first forests are spreading on land.',
  420: 'Laurentia and Baltica have collided into Laurussia, raising the Caledonian mountains. Small plants are starting to colonise the land.',
  460: 'Gondwana, the great southern continent, sits over the South Pole. Laurentia, Baltica and Siberia lie apart, and life is still almost all in the sea.',
  500: 'Gondwana spans the southern hemisphere and Baltica lies far to the south, while Laurentia and Siberia straddle the equator. Trilobites, among the first animals with eyes and hard shells, fill the seas.',
  540: 'Gondwana has come together in the south. The Cambrian explosion, when most animal body plans appear, is about to begin.',
  600: 'Rodinia’s fragments are regrouping into Gondwana. Life is still microscopic or soft-bodied.',
  650: 'Ice sheets may reach the equator — a “Snowball Earth” — while Rodinia’s fragments drift apart.',
  700: 'Rodinia is breaking up, during a glaciation that may have frozen the planet almost to the equator.',
  750: 'Rodinia, the supercontinent before Pangaea, is beginning to rift apart along its edges.',
  800: 'Rodinia, with North America near its heart, is whole. There are no plants or animals on land; the seas hold single cells and simple algae.',
  900: 'Rodinia, assembled by about this time from a long run of continental collisions.',
  1000: 'Rodinia is assembling as continents collide around North America. The reconstruction ends here.',
};

/**
 * WHERE EACH AGE IS CENTRED. A reconstruction's longitudes are its own, and
 * cut at ±180° Rodinia fell off the right edge as a row of islands. Each age is
 * turned so the antimeridian runs down the widest stretch of open ocean
 * (measured on the reconstructions, ±60° of latitude), with as few turns as
 * that allows between neighbouring ages; from 300 Ma on the modern frame
 * already does it.
 */
const PALEO_CENTRE: Record<number, number> = {
  1000: 50, 900: 50, 800: 50, 750: 50, 700: 50, 650: 90, 600: 130, 540: 150,
  500: -160, 460: -160, 420: 40, 380: 10, 340: 30,
};
const centreOf = (ma: number) => PALEO_CENTRE[ma] ?? 0;
/**
 * THE TURN BETWEEN TWO AGES IS A PAN, NOT A JUMP. With the plates moving
 * continuously (paleomotion.ts) the frame has to as well: the centre is eased
 * along the shorter way round between the ages it is set for, so the frame
 * swings with the drift instead of snapping at a snapshot.
 */
function centreAt(t: number): number {
  const ks = PALEO_MA;                              // oldest first
  if (t >= ks[0]) return centreOf(ks[0]);
  for (let i = 1; i < ks.length; i++) {
    const a = ks[i - 1], b = ks[i];                 // a older than b
    if (t > b) {
      const ca = centreOf(a), cb = centreOf(b), f = (a - t) / (a - b);
      return wrap180(ca + wrap180(cb - ca) * (f * f * (3 - 2 * f)));
    }
  }
  return centreOf(ks[ks.length - 1]);
}
const wrap180 = (x: number) => ((x + 180) % 360 + 360) % 360 - 180;

/**
 * THE NAMES BEFORE HISTORY — a dozen a reader may have met, each placed per
 * age in the reconstruction's own coordinates (lon, lat), on the ground (or
 * the water) it names. Places were measured on the reconstructions: a land
 * name on the interior of its landmass, an ocean name far from any coast.
 * Only names whose landmass can be told apart without doubt are drawn; the
 * rest stay off rather than guess. A click opens the short card below.
 */
interface DeepName { name: string; sea?: boolean; card: string; at: Record<number, [number, number]> }
const DEEP_NAMES: DeepName[] = [
  ...EARLY_NAMES,
  { name: 'Rodinia', card: 'A supercontinent that came together by about a billion years ago and began to break apart about 750 million years ago. Its exact shape is still debated; this is one reconstruction.',
    at: { 1000: [126, -30], 900: [104, -44], 800: [130, -50], 750: [120, -42] } },
  { name: 'Mirovia', sea: true, card: 'The world ocean that surrounded Rodinia.',
    at: { 1000: [-100, 35], 900: [-80, 10], 800: [-80, 10], 750: [-80, 10] } },
  { name: 'Gondwana', card: 'The great southern continent: South America, Africa, Arabia, Madagascar, India, Antarctica and Australia. Assembled by about 550 million years ago, it became the southern half of Pangaea and broke apart from about 180 million years ago.',
    at: { 540: [88, -60], 500: [-152, -54], 460: [130, -62], 420: [124, -42], 380: [-88, -62], 340: [-50, -44], 175: [-14, -18], 150: [-16, -16], 120: [-14, -12] } },
  { name: 'Laurentia', card: 'The ancient core of North America, with Greenland. Through the early Paleozoic it lay on the equator, ringed by warm shallow seas.',
    at: { 540: [-166, -2], 500: [-150, 2], 460: [-132, -4] } },
  { name: 'Baltica', card: 'The ancient core of northern Europe, from Scandinavia to the Urals. It drifted north from high southern latitudes and collided with Laurentia about 420 million years ago.',
    at: { 500: [-28, -46], 460: [-44, -34] } },
  { name: 'Siberia', card: 'A continent of its own through most of the Paleozoic, near the equator. It joined the other northern lands near the end of the Paleozoic.',
    at: { 500: [-58, -12], 460: [-14, 0] } },
  { name: 'Laurussia', card: 'North America and northern Europe, joined when Laurentia and Baltica collided about 420 million years ago and raised the Caledonian mountains.',
    at: { 420: [-106, -20], 380: [-78, -22] } },
  { name: 'Pangaea', card: 'Every major continent joined in one, from about 335 to 175 million years ago. Its break-up opened the Atlantic.',
    at: { 300: [18, -36], 275: [22, -28], 250: [-22, -26], 225: [-16, -26], 200: [-12, -22] } },
  { name: 'Panthalassa', sea: true, card: 'The single world ocean around Pangaea, ancestor of the Pacific.',
    at: { 300: [-135, 0], 275: [-150, -5], 250: [-150, -5], 225: [-140, 0], 200: [-140, 0], 175: [-140, 0] } },
  { name: 'Tethys Ocean', sea: true, card: 'The tropical ocean in the crook of Pangaea’s eastern side. As Africa and India moved north it closed; the Mediterranean is what is left of it.',
    at: { 275: [144, -5], 250: [142, -3], 225: [77, -9], 200: [83, 7], 175: [90, 1], 150: [86, -14] } },
  { name: 'Laurasia', card: 'The northern half of Pangaea once it split: North America, Europe and most of Asia.',
    at: { 175: [50, 58], 150: [82, 54], 120: [92, 50] } },
  { name: 'Atlantic Ocean', sea: true, card: 'Opened as Pangaea broke up, first between North America and Africa about 180 million years ago, then between South America and Africa. It is still widening by a few centimetres a year.',
    at: { 66: [-35, 22], 50: [-38, 22], 35: [-40, 22], 20: [-42, 22], 10: [-42, 22] } },
];

/**
 * A NAME RIDES WITH ITS LAND. Between two snapshot ages that both place it, a
 * name moves along the straight line between its two places (the shorter way
 * round), as the continent under it does; otherwise it stays at the place for
 * the step the map is on.
 */
function nameAt(n: DeepName, step: number, t: number): [number, number] | null {
  const i = PALEO_MA.findIndex(a => a <= t);              // PALEO_MA is oldest first
  if (i > 0) {
    const a = n.at[PALEO_MA[i - 1]], b = n.at[PALEO_MA[i]];
    if (a && b) {
      const f = (PALEO_MA[i - 1] - t) / (PALEO_MA[i - 1] - PALEO_MA[i]);
      return [wrap180(a[0] + wrap180(b[0] - a[0]) * f), a[1] + (b[1] - a[1]) * f];
    }
  }
  return n.at[step] || null;
}

/** The reconstructions in hand, as one Path2D each in the deep world's units
 *  (1000 × 500, 90°N to 90°S), and the requests in flight. */
const _paleoPath = new Map<number, Path2D>();
const _paleoReq = new Map<number, Promise<void>>();
/** Ages whose last fetch failed, and when — retried after PALEO_RETRY_MS on the
 *  next paint or visit, never in a loop and never poisoned for the session. */
const _paleoFail = new Map<number, number>();
const PALEO_RETRY_MS = 10000;
const FADE_MS = 280;
const failedRecently = (ma: number) => { const t = _paleoFail.get(ma); return t !== undefined && performance.now() - t < PALEO_RETRY_MS; };
const PALEO_W = 1000, PALEO_H = 500;
/** each drawn age's coasts as one clip for Life (life.ts), built once per frame's path */
const _lifeLand = new WeakMap<Path2D, Path2D>();

/**
 * ONE RECONSTRUCTION AS ONE PATH, the way the globe rasterises it: each ring is
 * unwrapped across the antimeridian (Pangaea straddles it), drawn again a turn
 * east or west only where it actually runs past the edge, and a ring that has
 * travelled a full turn of longitude encircles a pole and is closed THROUGH it
 * (Gondwana sat on the South Pole). Coordinates are tenths of a degree.
 */
function paleoPath(polys: ArrayLike<number>[], rot: number, unit = 10, p = new Path2D()): Path2D {
  const X = (lon: number) => (lon + 180) / 360 * PALEO_W, Y = (lat: number) => (90 - lat) / 180 * PALEO_H;
  for (const flat of polys) {
    const n = flat.length / 2; if (n < 3) continue;
    const xs: number[] = [], ys: number[] = [];
    let off = 0, prev = flat[0] / unit, lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = flat[2 * i] / unit;
      if (i) { const d = x - prev; if (d > 180) off -= 360; else if (d < -180) off += 360; }
      prev = x; xs.push(x + off - rot); ys.push(flat[2 * i + 1] / unit);
    }
    // A RING THAT IS ALL POLE — a scrap of plate within a few degrees of 90° —
    // projects to a hairline the whole width of the frame (the sliver along
    // the top at 250 Ma). It is nothing a reader could see on a globe.
    if (ys.every(v => Math.abs(v) >= 83)) continue;
    let close = flat[0] / unit - prev; if (close > 180) close -= 360; else if (close < -180) close += 360;
    const end = xs[n - 1] + close;
    if (Math.abs(end - xs[0]) > 180) {
      // the pole it encircles is the one it comes NEAREST to — not the side
      // its vertices average on: Gondwana's outline reaches far north of the
      // equator, and closing it through 90°N drew land across the top edge
      let yl = Infinity, yh = -Infinity; for (const v of ys) { if (v < yl) yl = v; if (v > yh) yh = v; }
      const pole = 90 - yh < yl + 90 ? 90 : -90;
      xs.push(xs[n - 1], end, end, xs[0]); ys.push(pole, pole, pole, pole);
    }
    for (const x of xs) { if (x < lo) lo = x; if (x > hi) hi = x; }
    // ONE WINDING FOR EVERY RING. The plate polygons overlap, and the source
    // winds them both ways: under the nonzero rule two overlapping rings of
    // opposite winding cancel, and the overlap drew as a sliver of sea with a
    // coastline across a continent. Each ring is walked the same way round.
    let sa = 0; for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) sa += (xs[j] - xs[i]) * (ys[j] + ys[i]);
    const m = xs.length, rev = sa < 0;
    for (const shift of [-360, 0, 360]) {
      if (lo + shift > 180 || hi + shift < -180) continue;
      for (let k = 0; k < m; k++) {
        const i = rev ? m - 1 - k : k;
        const px = X(xs[i] + shift), py = Y(ys[i]);
        if (k) p.lineTo(px, py); else p.moveTo(px, py);
      }
      p.closePath();
    }
  }
  return p;
}

/** Fetch one age once; `done` repaints when it lands (or fails). A failure
 *  drops the request so a later visit can try again (see failedRecently). */
function loadPaleo(ma: number, done: () => void): Promise<void> {
  if (isEarly(ma)) return Promise.resolve();       // a drawn age has no file
  const had = _paleoReq.get(ma); if (had) return had;
  const req = fetch(`/data/paleo/${ma}.json`)
    .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
    .then((s: { polys: number[][] }) => { _paleoPath.set(ma, paleoPath(s.polys || [], centreOf(ma))); _paleoFail.delete(ma); })
    .catch(() => { _paleoFail.set(ma, performance.now()); _paleoReq.delete(ma); })
    .finally(done);
  _paleoReq.set(ma, req);
  return req;
}

/**
 * LAND WITH NOBODY ON IT, DRAWN ONE WAY EVERYWHERE — deep time, the years
 * before the first atlas map, and the early Earth's last continents. The
 * modern map's own land token (plainLand) and the coast the atlas draws in the
 * current mode: States on, a T.stroke hairline at .85; off or under a wash,
 * paintLand's soft halo. A land-coloured stroke of ~0.7° closes the slivers of
 * sea between overlapping plate polygons (world units, so it holds at every
 * zoom), and the coast runs just outside it. Every coast is drawn before any
 * land, so one layer's coast never runs across another's continent.
 */
function paintPlain(ctx: CanvasRenderingContext2D, layers: { p: Path2D; alpha: number }[], scale: number, T: any, light: boolean, ice = 0) {
  const plain = plainLand(T, light);
  const land = ice ? mix(plain, iceLand(light), 0.85 * ice) : plain;
  const lines = MapLayers.on.borders && !MapLayers.wash();
  // iced over, the halo would vanish into the ice: it is drawn in ink instead
  const coast = ice ? mix(T.sea, T.ink, 0.12 * ice) : lines ? T.stroke : mix(T.sea, land, 0.45);
  const coastA = ice || !lines ? 1 : 0.85, coastW = (lines && !ice ? 0.7 : 1.1) / scale;
  const seam = Math.max(2, 1.6 / scale);
  const a0 = ctx.globalAlpha;
  ctx.lineJoin = 'round';
  ctx.lineWidth = seam + 2 * coastW; ctx.strokeStyle = coast;
  for (const l of layers) { ctx.globalAlpha = a0 * coastA * l.alpha; ctx.stroke(l.p); }
  for (const l of layers) {
    ctx.globalAlpha = a0 * l.alpha; ctx.fillStyle = land; ctx.fill(l.p);
    ctx.lineWidth = seam; ctx.strokeStyle = land; ctx.stroke(l.p);
  }
  ctx.globalAlpha = a0;
}

/** The first atlas map, and how far before it the states fade in. */
const HIST0 = YEARS[0];
/** Where the last reconstructed continents have dissolved into the sketch. */
const ANCIENT_GONE = 1500;
const sstep = (a: number, b: number, x: number) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const PRE_BAND = 500;

export const WorldMap = {
  cv: null as unknown as HTMLCanvasElement, ix: MAP_H0 + 11, k: 1, tx: 0, ty: 0, playing: null as any,
  MW: 1000,
  /** THE DEEP WORLD IS TALLER. The atlas stops at 85°N/60°S, but a quarter of
   *  Gondwana lay south of 60°S, so before history the map runs pole to pole —
   *  the same degrees-per-unit on both axes, just more of them (500, not 403). */
  get MH(): number { return this.deep() ? PALEO_H : 403; },
  latN(): number { return this.deep() ? 90 : 85; },
  latSpan(): number { return this.deep() ? 180 : 145; },
  _placed: false,                                  // has the first pan been centred?
  px(lon: number) { return (lon + 180) / 360 * this.MW; },
  py(lat: number) { return (this.latN() - lat) / this.latSpan() * this.MH; },
  ilon(x: number) { return x / this.MW * 360 - 180; },
  ilat(y: number) { return this.latN() - y / this.MH * this.latSpan(); },
  /**
   * BEFORE THE FIRST ATLAS MAP THERE ARE NO STATES (Michal, 12. 12. 2026: "im
   * in -50 000 and its showing 3000 this is wrong"). The 3000 BCE snapshot is
   * the nearest step to every year from ~5 Ma down, but it may only be drawn
   * for its own time: a year more than PRE_BAND older shows today's coasts as
   * plain land, and the states fade in over the last PRE_BAND years. 1 = the
   * atlas in full, 0 = none of it.
   */
  atlasAlpha(): number {
    if (this.ix !== MAP_H0) return 1;
    const y = this.exactYear();
    return y >= HIST0 ? 1 : clamp(1 - (HIST0 - y) / PRE_BAND, 0, 1);
  },
  /** The year block's second line before the first atlas map, or null: the
   *  truth about what is on screen, never "map of 3000 BCE". */
  eraNote(year: number): string | null {
    if (deepParts(year) || year >= HIST0 || this.nearest(year) !== MAP_H0) return null;
    const ago = YREF - year;
    return ago >= 19000 && ago <= 26500 ? 'Ice Age · before written history' : 'before written history';
  },
  /** Is the map before history — a plate reconstruction, no polities? */
  deep(): boolean { return MAP_STEPS[this.ix].ma !== null; },
  /** Every step's age where it has one: 300 for 300 Ma, null in history. */
  ma(): number | null { return MAP_STEPS[this.ix].ma; },
  paths: {} as Record<number, { f: any; p: Path2D }[]>,
  /**
   * THE DRAW ORDER IS BIGGEST FIRST, and that is load-bearing now that the
   * fills are opaque. Where the source genuinely overlaps — 1492's indigenous
   * nations, up to eight deep — the polygon left on top is the SMALLEST one
   * covering the pixel, which is exactly the feature featureAt() returns for a
   * click there. Before this the order was whatever the file happened to list,
   * so the thing you saw and the thing you selected were two different
   * territories about a third of the time in the Americas. Sorted once per
   * snapshot, with the paths, and memoised with them.
   */
  buildPaths(y: number) {
    if (this.paths[y]) return this.paths[y];
    const geo = GEO[y] || [];
    // NOTHING TO MEMOISE YET. Before the atlas lands GEO answers with the empty
    // snapshot, and caching that would leave this year permanently blank after
    // the geometry arrived. init() clears the cache on arrival too; this is the
    // belt to that brace, and it costs one length check per paint.
    if (!geo.length && !hasAtlas()) return [];
    const built = geo.map((f: any) => {
      const p = new Path2D();
      for (const r of f.rings) {
        p.moveTo(this.px(r[0]), this.py(r[1]));
        for (let i = 2; i < r.length; i += 2) p.lineTo(this.px(r[i]), this.py(r[i + 1]));
        p.closePath();
      }
      return { f, p };
    });
    built.sort((a: any, b: any) => b.f.area - a.f.area);
    return this.paths[y] = built;
  },
  /** All of a snapshot's land as one path: the ground under States off and the washes. */
  _landP: {} as Record<number, Path2D>,
  landPath(y: number): Path2D | null {
    if (this._landP[y]) return this._landP[y];
    const paths = this.buildPaths(y);
    if (!paths.length) return null;
    const land = new Path2D();
    for (const { p } of paths) land.addPath(p);
    return this._landP[y] = land;
  },
  year(): number { return MAP_STEPS[this.ix].year; },

  /**
   * THE SELECTED POLITY'S TERRITORY IN THIS SNAPSHOT — or nothing at all.
   *
   * The join runs through the time-gated alias table in public/data/
   * polities.json (subject.ts), the same one the cube traces with: polity id →
   * snapshot year → the sovereign strings the border data actually uses that
   * year. Looked up PER SNAPSHOT and never pooled across them, because the
   * whole value of the table is that "Egypt" means Ancient Egypt in 3000 BCE
   * and nothing whatsoever in 1994.
   *
   * null means "nothing is selected, draw the world as it is". An EMPTY SET
   * means "something is selected and it is honestly not here" — and in that
   * case the map dims nothing and the Reading capsule says so, because dimming
   * the whole world to highlight nothing is a map telling you it found
   * something.
   */
  highlight(): Set<string> | null {
    const s = describe(SelStore.id);
    if (!s || this.deep()) return null;            // no polity is older than history
    // A BARE FEATURE selected by clicking it: no curated polity, so no alias
    // table to join through — it is highlighted under the very strings the
    // border data draws it with, and ONLY while a snapshot still uses them.
    // Verified against this snapshot rather than assumed, because a set that
    // matches nothing would dim the whole world to highlight nothing, which is
    // a map telling you it found something.
    if (s.sovs && s.sovs.length) {
      const want = new Set(s.sovs.filter(Boolean));
      for (const f of (GEO[this.year()] || [])) if (want.has(f.sov) || want.has(f.name)) return want;
      return null;
    }
    if (!s.polity) return null;
    const hit = territoryAt(s.polity, this.year());
    return hit.size ? hit : null;
  },

  /**
   * THE ONE PATCH OF NAMELESS GROUND THAT WAS CLICKED — or nothing.
   *
   * A bare feature is normally highlighted through the sovereign strings the
   * border data draws it with (see above). An UNNAMED one has no such string:
   * its name and its sovereign are both '?', and 51 of the 75 features at 3000
   * BCE share that. Joining on it dimmed the world to highlight two thirds of
   * it, which is not a highlight. So a nameless feature is held by OBJECT
   * IDENTITY instead — GEO's arrays are built once and never replaced — and
   * only while the map is still on the snapshot it was clicked in.
   */
  soloFeature(): any | null {
    const s = describe(SelStore.id);
    if (!s || !s.minimal || !s.feat) return null;
    if (s.sovs && s.sovs.length) return null;        // it has a string; join on it
    return s.fyear === this.year() ? s.feat : null;
  },

  /** Move to the snapshot nearest a year WITHOUT writing TimeStore — the map
   *  follows the global moment here, it does not set it. */
  syncToYear(year: number) { this.setIx(this.nearest(year)); },
  /** The step nearest a year on the whole axis — deep years land on a
   *  reconstruction, anything after the last one on the atlas. */
  nearest(year: number): number {
    let best = 0, bd = Infinity;
    for (let i = 0; i < MAP_STEPS.length; i++) { const d = Math.abs(MAP_STEPS[i].year - year); if (d < bd) { bd = d; best = i; } }
    return best;
  },
  /**
   * MOVE THE INDEX, KEEP THE PLACE. Crossing between history and deep time
   * changes the world's height (403 → 500), so the pan is re-aimed to keep the
   * same longitude and latitude at the centre of the frame — a reader zoomed on
   * the Mediterranean stays on it as Africa drifts. Then the neighbours are
   * asked for, so a scroll never waits on the network.
   */
  setIx(ix: number) {
    ix = clamp(Math.round(ix), 0, MAP_STEPS.length - 1);
    const cross = this.cv && (MAP_STEPS[ix].ma !== null) !== this.deep();
    let c: number[] | null = null;
    const d0 = cross ? this.size() : null;
    if (d0) c = this.screenToLonLat(d0.cw / 2, d0.ch / 2);
    if (ix !== this.ix) this.closeEraCard();
    if (cross) this.cv.style.cursor = '';
    this.ix = ix;
    if (cross && this.deep()) this.dropMapSelection();
    if (c) {
      const d = this.size();
      if (d) {
        // THE SAME SCALE ON BOTH SIDES. The deep world is taller, so its cover
        // scale differs; a reader who has zoomed in keeps the zoom they had
        // (k re-expressed against the new s0). At the default view the new
        // default framing is the better picture, so k stays 1.
        if (d0 && this.k > 1.001) {
          this.k = clamp(this.k * d0.s0 / d.s0, this.kMin(), 9);
          const lat = clamp(c[1], -90, 90);
          this.tx = d.cw / 2 - this.px(c[0]) * this.k * d.s0;
          this.ty = d.ch / 2 - this.py(lat) * this.k * d.s0;
          this.fitPan(d);
        } else { this.k = 1; this.fitPan(d, true); }
      }
    }
    this.prefetch();
  },
  /** Ask for the reconstructions within two steps of here (no-op in history
   *  more than two steps from 3000 BCE). */
  prefetch() {
    // A HIDDEN MAP FETCHES NOTHING. setIx runs on every TimeStore change, so
    // the timeline panning through deep time would otherwise pull the
    // reconstructions for a view nobody is looking at.
    if (!this.cv || !this.cv.clientWidth) return;
    // THE MOVING PLATES FIRST: one file serves every age (paleomotion.ts). The
    // per-age snapshots are only fetched if it cannot be had.
    let near = false;
    for (let j = this.ix - 2; j <= this.ix + 2; j++) { const st = MAP_STEPS[j]; if (st && st.ma !== null && !isEarly(st.ma)) near = true; }
    if (!near || motionReady()) return;
    if (!motionFailed()) { void loadMotion(() => { if (this.deep()) this.render(); }); return; }
    for (let j = this.ix - 2; j <= this.ix + 2; j++) {
      const st = MAP_STEPS[j];
      if (st && st.ma !== null && !_paleoPath.has(st.ma) && !failedRecently(st.ma)) void loadPaleo(st.ma, () => this.onPaleo(st.ma!));
    }
  },
  onPaleo(ma: number) { if (this.ma() === ma) this.render(); },
  /** Two plate-reconstruction steps in a row are one continuous drift once
   *  the motion is in hand: no cross-fade between them, it would ghost. */
  glides(a: number, b: number): boolean {
    const x = MAP_STEPS[a]?.ma, z = MAP_STEPS[b]?.ma;
    // the drawn early Earth blends by the exact age too (paintAncient)
    return x != null && z != null && (motionReady() || (isEarly(x) && isEarly(z)));
  },
  /**
   * NOTHING WITH BORDERS EXISTS BEFORE HISTORY. A polity or territory still
   * selected when the visible map steps into deep time would have its card
   * report "not on the map at 299997974 BCE"; the selection is closed instead,
   * as a click on open ocean would. Only while the map is on screen: the
   * timeline panning into deep time moves this index too, and must not take
   * the reader's selection with it.
   */
  dropMapSelection() {
    if (!this.cv || !this.cv.clientWidth || !SelStore.id) return;
    const s = describe(SelStore.id);
    if (s && (s.polity || s.minimal)) SelCard.select(null, null);
  },
  /**
   * THE ONE WAY THE MAP MOVES ITSELF THROUGH TIME — wheel, arrows, Play, the
   * slider, the rail. STORE FIRST, THEN PAINT: render() writes the readout and
   * the Reading off TimeStore, and the store ignores the map's own writes, so a
   * paint before the write is a readout one move behind. That was the rail's
   * "Nearest snapshot to 487 BCE — The world in 1994".
   */
  go(ix: number): boolean {
    ix = clamp(Math.round(ix), 0, MAP_STEPS.length - 1);
    if (ix === this.ix && TimeStore.year === this.year()) return false;
    if (ix !== this.ix && !this.glides(this.ix, ix)) this.snapFade();
    this.setIx(ix);
    TimeStore.set(this.year(), 'map');
    this.render();
    return true;
  },
  /**
   * The bar, its steps, a typed year, the wheel and Play move the YEAR, so the
   * readout passes through every year between two snapshots; the borders only
   * cross-fade when a different snapshot becomes nearest. Painted once a frame.
   */
  goYear(year: number): boolean {
    year = clamp(year, YBB, YNOW);                  // never past today, never before the Big Bang
    const ix = this.nearest(year);
    if (ix === this.ix && TimeStore.year === Math.round(year)) { this._at = year; return false; }
    if (ix !== this.ix && !this.glides(this.ix, ix)) this.snapFade();
    this.setIx(ix);
    this._at = year;
    TimeStore.set(year, 'map');
    this.readout();
    if (!this._paintRaf) this._paintRaf = requestAnimationFrame(() => { this._paintRaf = 0; this.render(); });
    return true;
  },
  _paintRaf: 0,
  /** where a continuous move has got to, unrounded: TimeStore keeps whole years,
   *  and a slow Play adds a fraction of one per frame */
  _at: NaN,
  exactYear(): number { return Math.round(this._at) === TimeStore.year ? this._at : TimeStore.year; },
  /** Play's speed at a year, in v (shared.ts tv) per second: any gap between two
   *  snapshots takes about 2.5 s however many years it spans, never slower than
   *  20 years a second — 1914 → 1938 can be read, a billion years is a minute.
   *  `back`: the gap behind the year, for a move into the past. */
  pace(year: number, back = false): number {
    const v = tv(year), E = 1e-6;                    // in v: ty(tv(y)) is y only to float precision
    const i = MAP_STEPS.findIndex(st => back ? tv(st.year) >= v - E : tv(st.year) > v + E);
    const lo = i > 0 ? tv(MAP_STEPS[i - 1].year) : i === 0 ? tv(YMIN) : tv(MAP_STEPS[MAP_STEPS.length - 1].year);
    const hi = i >= 0 ? tv(MAP_STEPS[i].year) : tv(YNOW);
    return Math.max(20, (hi - lo) / 2.5);
  },
  /** Move `s` seconds of Play's way along the scale (negative = back): the wheel
   *  and the arrow keys. It stops on a snapshot, so one gap's speed is never
   *  carried into the next (the 10 Ma → 3000 BCE gap is ~70,000 v wide). */
  scrubBy(s: number) {
    const y = this.exactYear(), v0 = tv(y), E = 1e-6, v = v0 + this.pace(y, s < 0) * s;
    const next = MAP_STEPS.find(st => tv(st.year) > v0 + E);
    const prev = [...MAP_STEPS].reverse().find(st => tv(st.year) < v0 - E);
    if (s > 0 && next && v >= tv(next.year)) this.goYear(next.year);
    else if (s < 0 && prev && v <= tv(prev.year)) this.goYear(prev.year);
    else this.goYear(ty(v));
  },
  /**
   * THE MAP COVERS THE STAGE — it does not letterbox inside it.
   *
   * The canvas used to derive its height from its width at the atlas's own
   * 1000:403, which on any stage taller than that left a band of the chart-film
   * graticule above and below the world: "the map does not show for full height
   * of what it can - i can see squares above and below it."
   *
   * So the canvas takes the whole stage height and the projection COVERS it:
   * s0 = max(width/1000, height/403). Whichever axis has spare world runs off
   * the edge and is reached with the pan that was already there — clamped in
   * clampPan() so there is never void beyond ±180° or beyond 85°N/60°S. It is
   * the same equirectangular projection at a different scale, so px/py/ilon/
   * ilat, the click resolution and the highlight all keep working untouched:
   * every one of them goes through s0.
   *
   * The height is read off .tl-view — the stage-sized box the section fills —
   * and NOT off .tl-canvasbox, whose height is the canvas's own and would be
   * circular. A hidden view measures 0 on both axes and size() returns null,
   * which is the no-op every renderer here relies on.
   */
  availH(cw: number) { return stageHeight(this.cv, cw, this.MW, this.MH); },
  size() {
    if (!this.cv) return null;
    const cw = this.cv.clientWidth || this.cv.parentElement!.clientWidth; if (!cw) return null;
    const ch = this.availH(cw);
    const d = fitCanvas(this.cv, ch); if (!d) return null;
    // A PHONE SEES THE WHOLE PLANET, in history as before it (audit N25):
    // covering a tall stage showed Europe and Africa only. frame.ts.
    return { cw: d.cw, ch, ctx: d.ctx, s0: plateScale(d.cw, ch, this.MW, this.MH) };
  },
  /**
   * ONE MAP CHANGING, NOT A SLIDESHOW. Each step crossfades from the frame
   * before it (FADE_MS): borders dissolve into bare land at the 3000 BCE seam.
   * Before history the plates themselves move (paleomotion.ts), so two
   * reconstruction steps in a row do not fade at all (glides()); only the
   * per-age fallback and the drawn early Earth still dissolve. A pan or a zoom
   * ends the fade at once, since the old picture no longer lines up.
   */
  _fade: null as null | { img: HTMLCanvasElement; t0: number },
  snapFade() {
    const cv = this.cv;
    if (!cv || !cv.width || !cv.clientWidth || matchMedia('(prefers-reduced-motion: reduce)').matches) { this._fade = null; return; }
    const img = document.createElement('canvas'); img.width = cv.width; img.height = cv.height;
    img.getContext('2d')!.drawImage(cv, 0, 0);
    this._fade = { img, t0: performance.now() };
  },
  render() {
    this.paint();
    const f = this._fade; if (!f) return;
    const cv = this.cv, ctx = cv.getContext('2d')!;
    const t = (performance.now() - f.t0) / FADE_MS;
    if (t >= 1 || f.img.width !== cv.width || f.img.height !== cv.height) { this._fade = null; return; }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1 - t * t * (3 - 2 * t); ctx.drawImage(f.img, 0, 0);
    ctx.restore();
    if (!this._fadeRaf) this._fadeRaf = requestAnimationFrame(() => { this._fadeRaf = 0; if (this._fade) this.render(); });
  },
  _fadeRaf: 0,
  paint() {
    // A HIDDEN VIEW MEASURES ZERO, and size() returns null for it — which makes
    // this line the one place in the app that knows the map is actually being
    // looked at. So the atlas is demanded HERE and nowhere else: boot()'s
    // unconditional first render on the timeline asks for nothing, `?v=map`
    // asks for it before the reader has seen a frame, and pressing Map long
    // after the idle prefetch finds it already in hand. ensureAtlas() is
    // idempotent, so a repaint per pointer-move costs a promise lookup.
    const dim = this.size(); if (!dim) return;
    if (!hasAtlas()) void ensureAtlas();
    // The world is now bigger than the frame, so the pan is load-bearing: it is
    // re-fitted on every paint (cheap, and idempotent) so a resize or a theme
    // repaint can never leave the viewport parked off the edge of the world.
    if (!this.adoptPlace(dim)) this.fitPan(dim, !this._placed);
    this._placed = true;
    const { cw, ch, ctx, s0 } = dim; const T = tokens(); const y = this.year();
    const hsl = hexHsl(T.sea); const lightGround = (hsl ? hsl[2] : 92) > 50;
    ctx.fillStyle = T.sea; ctx.fillRect(0, 0, cw, ch);
    ctx.save();
    ctx.translate(this.tx, this.ty); ctx.scale(this.k * s0, this.k * s0);
    ctx.lineWidth = 0.6 / (this.k * s0); ctx.strokeStyle = T.line; ctx.globalAlpha = .5;
    ctx.beginPath();
    for (let lon = -180; lon <= 180; lon += 30) { ctx.moveTo(this.px(lon), 0); ctx.lineTo(this.px(lon), this.MH); }
    for (let lat = -60; lat <= 85; lat += 30) { ctx.moveTo(0, this.py(lat)); ctx.lineTo(this.MW, this.py(lat)); }
    ctx.stroke(); ctx.globalAlpha = 1;
    this._dim = dim;
    if (this.deep()) { this.renderDeep(ctx, s0, T, lightGround); return; }
    cosmosLoaded()?.Cosmos.hide();
    const paths = this.buildPaths(y);
    const solo = this.soloFeature();
    const hi = solo ? null : this.highlight();
    const onSel = (f: any) => (solo ? f === solo : !!hi && (hi.has(f.sov) || hi.has(f.name)));
    const dimming = !!solo || !!hi;
    const nSel = solo ? 1 : (hi ? hi.size : 0);   // what the Reading capsule counts
    /**
     * ONE PASS, OPAQUE, IN Z-ORDER. Each territory is filled at full opacity
     * and then hairlined, so adjacency reads as a BORDER instead of as a blend
     * and eight-deep overlap reads as the smallest claim on top instead of as
     * a bruise. Only the hairline still spends alpha — a shared edge stroked
     * twice just comes out a shade firmer, which is what a shared edge is.
     */
    const scale = this.k * s0, states = MapLayers.on.borders, land = this.landPath(y);
    // UNDER A WASH THE STATES ARE LINES: Habitation or Horizon colours the land, the borders draw over it
    const wash = MapLayers.wash();
    if (states && !wash) {
      ctx.lineWidth = 0.7 / scale;
      ctx.strokeStyle = T.stroke;
      const ground = plainLand(T, lightGround);
      // a region the reader switched off: its states go grey, each in its own shape
      const anyOff = anyRegionOff(MAP_REGIONS), offFill = MapLayers.offFill(T, lightGround);
      for (const { f, p } of paths) {
        if (anyOff && !featureOn(f, y)) {
          ctx.globalAlpha = 1; ctx.fillStyle = offFill; ctx.fill(p, 'evenodd');
          ctx.globalAlpha = 0.3; ctx.stroke(p);
          continue;
        }
        const on = !dimming || onSel(f);
        const ink = peopleInk(f);
        const [fill, dimmed] = territoryFill(ink || f.sov, lightGround, T.sea);
        const cul = isCulture(f, y);
        ctx.globalAlpha = 1;
        ctx.fillStyle = cul ? mix(on ? fill : dimmed, ground, 0.5) : on ? fill : dimmed;
        ctx.fill(p, 'evenodd');
        // inset: a band of bare ground inside its own edge, so neighbours get a gap
        if (cul && !ink && f.lw * scale > 36) {
          ctx.save(); ctx.clip(p, 'evenodd');
          ctx.lineWidth = 6 / scale; ctx.strokeStyle = ground; ctx.stroke(p);
          ctx.restore();
          continue;
        }
        ctx.globalAlpha = (on ? .85 : .3) * (ink ? .35 : 1);
        ctx.stroke(p);
      }
    } else if (land) MapLayers.paintLand(ctx, land, scale, T, lightGround);
    ctx.globalAlpha = 1;
    ctx.restore();
    // before the first atlas map the layers go OVER the bare land, below (an opaque cover would hide them)
    const aA = this.atlasAlpha();
    if (aA > 0) MapLayers.paintUnder(ctx, this, dim);   // the wash and the Ideas/Tech fields (maplayers.ts)
    ctx.save();
    ctx.translate(this.tx, this.ty); ctx.scale(scale, scale);
    if (states && wash) {
      ctx.lineWidth = 0.8 / scale; ctx.strokeStyle = T.ink2; ctx.globalAlpha = .55;
      for (const { p } of paths) ctx.stroke(p);
      ctx.globalAlpha = 1;
    }
    // the selection outline, drawn last so it is never cut by a neighbour
    if (states && dimming) {
      ctx.lineWidth = 1.7 / scale;
      ctx.strokeStyle = T.ink;
      for (const { f, p } of paths) if (onSel(f)) ctx.stroke(p);
      ctx.lineWidth = 0.7 / scale;
    }
    if (!states || wash) MapLayers.veil(ctx, paths, y, scale, T, lightGround, states);
    if (states) this.labels(ctx, paths, dim, T); else this._lbl = [];
    ctx.restore(); ctx.textAlign = 'left';
    if (aA > 0) {
      MapLayers.paint(ctx, this, dim);               // people and the fields' names (maplayers.ts)
      MapLayers.paintKeys(ctx, dim);
    }
    // THE BIG NUMBER IS WHERE YOU ARE, NOT WHAT IS DRAWN. Everywhere else the
    // 32px readout is TimeStore — "where you are" app-wide, the same rule the
    // span views state outright about the red index. The map answered with the
    // SNAPSHOT instead, so arriving from a card at 184 put a large "1 BCE"
    // directly under a card that said, correctly, "1 territory shown at 184
    // (nearest snapshot 1 BCE)": two numbers, one question, and the bigger one
    // wrong. Every other way into this view — slider, play, rail drag, arrow
    // keys — writes the snapshot back to TimeStore, so the two already agree
    // there and this changes nothing; only the card's arrival left them apart,
    // and it is the reader's position that is right. The snapshot keeps its own
    // line: the lede below already says "Nearest snapshot to 184 — …".
    if (aA < 1) {
      // BEFORE THE ATLAS: the plain map laid over it, opaque until the last
      // PRE_BAND years, so the states and their names fade in rather than pop
      ctx.save();
      ctx.globalAlpha = 1 - aA;
      ctx.fillStyle = T.sea; ctx.fillRect(0, 0, cw, ch);
      ctx.translate(this.tx, this.ty); ctx.scale(scale, scale);
      ctx.lineWidth = 0.6 / scale; ctx.strokeStyle = T.line; ctx.globalAlpha = .5 * (1 - aA);
      ctx.beginPath();
      for (let lon = -180; lon <= 180; lon += 30) { ctx.moveTo(this.px(lon), 0); ctx.lineTo(this.px(lon), this.MH); }
      for (let lat = -60; lat <= 85; lat += 30) { ctx.moveTo(0, this.py(lat)); ctx.lineTo(this.MW, this.py(lat)); }
      ctx.stroke(); ctx.globalAlpha = 1 - aA;
      if (land) paintPlain(ctx, [{ p: land, alpha: 1 }], scale, T, lightGround);
      ctx.restore();
      // THE LAYERS OVER THE BARE LAND: Life, Habitation from 10,000 BCE, people moving (Flows)
      MapLayers.paintUnder(ctx, this, dim);
      MapLayers.paint(ctx, this, dim);
      MapLayers.paintKeys(ctx, dim);
      if (aA < 0.5) this._lbl = [];
    }
    this.readout();
    if (aA < 1) {
      const ago = YREF - TimeStore.year;
      const ice = ago >= 19000 && ago <= 26500
        ? ' Around now the last Ice Age is at its height: sea level is about 120 m lower than today, a land bridge joins Siberia to Alaska, and ice sheets cover much of North America and northern Europe.' : '';
      $('#capsule')!.innerHTML = `<b>${fmtYear(TimeStore.year)}.</b> Before written history. The first map of states and cultures here is ${fmtYear(HIST0)}, so the land is drawn bare, with today's coasts.${ice}`;
      return;
    }
    const near = TimeStore.year !== y ? `Nearest snapshot to <b>${fmtMapYear(TimeStore.year)}</b> — ` : '';
    // The selection's own line comes FIRST: if you pressed "See on map", the
    // answer to "where is it" outranks the capsule prose about the year.
    const sel = describe(SelStore.id);
    let lede = '';
    if (sel && (sel.polity || sel.minimal)) {
      const when = TimeStore.year === y ? fmtYear(y) : `${fmtYear(TimeStore.year)} (nearest snapshot ${fmtYear(y)})`;
      const n = nSel;
      const span = sel.onMaps ?? fmtRange(sel.start, sel.end);
      const name = SelCard.titleFor(sel);           // the name the reader clicked (selcard owns it)
      lede = n
        ? `<b>${name}</b> · ${span} · ${n} ${n === 1 ? 'territory' : 'territories'} highlighted in ${when}.<br>`
        : `<b>${name}</b> · ${span} · <b>not on the map in ${when}</b>.<br>`;
    }
    // WHAT THE READER IS LOOKING AT WHEN THERE ARE NO BORDERS ON IT. The atlas
    // is a separate download now, so an empty world means one of two things and
    // the capsule has to say which — an unexplained blank sea is the one thing
    // this view may never show. The prose about the year is dropped in both
    // cases: it describes a map that is not on screen.
    const st = atlasState();
    if (st !== 'ready') {
      $('#capsule')!.innerHTML = `${lede}${near}` + (st === 'failed'
        ? `<b>The borders could not be loaded.</b> The atlas is unavailable — everything else still works.`
        : `<b>The world in ${fmtYear(y)}.</b> Drawing the borders…`);
      return;
    }
    $('#capsule')!.innerHTML = `${lede}${near}<b>The world in ${fmtYear(y)}.</b> ${CAPSULES[String(y)] || ''}${MapLayers.note()}`;
  },
  /** The rail's year cell and the keyboard slider — written on every paint, so
   *  every step of the wheel, the arrows and Play shows its year. */
  readout() {
    const d = deepParts(TimeStore.year);
    $('#yearLabel')!.textContent = d ? d[0] : fmtYear(TimeStore.year);
    const sl = $('#yearSlider') as HTMLInputElement | null;
    if (sl) { sl.value = String(this.ix); sl.setAttribute('aria-valuetext', fmtMapYear(this.year())); }
  },
  /** The last reconstruction drawn — held on screen while the next one loads,
   *  so a fast scroll never flashes an empty sea. */
  _lastDeep: null as Path2D | null,
  /** The moving continents' last paths, kept while the age and the frame stay
   *  put (a hover repaints; it must not rebuild 20,000 vertices). */
  _mot: null as null | { t: number; rot: number; solid: Path2D; fade: { p: Path2D; alpha: number }[] },
  /** The age the deep map draws: the reader's own, unrounded, while this step is
   *  the one nearest it — so Play, the wheel and a rail drag move the plates
   *  continuously — and the step's own age otherwise. */
  deepAge(): number {
    const ma = this.ma()!;
    if (this.nearest(TimeStore.year) !== this.ix) return ma;
    const t = (YREF - this.exactYear()) / 1e6;
    return Number.isFinite(t) ? clamp(t, 0, BIG_BANG_MA) : ma;
  },
  /**
   * BEFORE HISTORY: land and sea, nothing else. No polities, no names, no
   * highlight. THE LAND IS THE MODERN MAP'S LAND (Michal, 12. 12. 2026: "why
   * the shift of colors brown for old earth and grey for new?"): plainLand,
   * the very token 3000 BCE gives nameless ground, with the coast drawn the
   * way the atlas draws it in the current mode — so stepping from 10 Ma to
   * 3000 BCE changes the shapes and nothing else. Called with the world
   * transform up; restores it.
   */
  renderDeep(ctx: CanvasRenderingContext2D, s0: number, T: any, lightGround: boolean) {
    this._lbl = [];
    const ma = this.ma()!; const y = this.year();
    // The clock and the moment read the reader's own age while this step is the
    // one nearest it (a rail drag to 680 Ma is Snowball Earth on the 700 Ma map).
    const here = this.nearest(TimeStore.year) === this.ix;
    const at = here ? (YREF - TimeStore.year) / 1e6 : ma;
    const t = this.deepAge();
    // past the band where the last continents dissolve, only the sketch is left
    if (isEarly(ma) && (t >= ANCIENT_GONE || !motionReady())) { this.renderEarly(ctx, s0, T, lightGround, ma, at, here, t); return; }
    const scale = this.k * s0;
    // THE PLATES MOVE (paleomotion.ts): every age is computed, so a step is a
    // glide. The per-age snapshots are the fallback if motion.json fails.
    let solid: Path2D | null = null, fade: { p: Path2D; alpha: number }[] = [];
    const moving = motionReady();
    if (moving) {
      const rot = centreAt(t);
      let m = this._mot;
      if (!m || Math.abs(m.t - t) > 1e-4 || Math.abs(m.rot - rot) > 1e-4) {
        const fr = motionAt(Math.min(t, 1000))!;
        m = this._mot = { t, rot, solid: paleoPath(fr.solid, rot, 1), fade: fr.fade.map(f => ({ p: paleoPath(f.rings, rot, 1), alpha: f.alpha })) };
      }
      solid = m.solid; fade = m.fade;
    } else {
      this.prefetch();
      const have = _paleoPath.get(ma);
      // a failed age draws NO land: the last age's continents under "could not
      // be loaded" would be a map of the wrong time
      solid = have || (_paleoFail.has(ma) ? null : this._lastDeep);
      if (have) this._lastDeep = have;
    }
    const drawn = moving || _paleoPath.has(ma);
    // OLDER THAN THE RECONSTRUCTION (1000 Ma): the sketch of the early Earth
    // comes up underneath while the last continents soften, blur and fade into
    // it — nobody knows their shapes that far back
    const gone = t > 1000 ? sstep(1000, ANCIENT_GONE, t) : 0;
    if (t > 1000) {
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, this.MW, this.MH); ctx.clip();
      this.paintAncient(ctx, t, T, lightGround, scale);
      ctx.restore();
    }
    if (solid && gone < 1) {
      const ice = stateAt(Math.min(t, 1000), []).ice; // Snowball Earth, 720–635 Ma
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, this.MW, this.MH); ctx.clip();
      if (ice) iceWash(ctx, this.MW, this.MH, lightGround, ice);
      if (gone > 0) { ctx.globalAlpha = 1 - gone; ctx.filter = `blur(${(gone * 6).toFixed(1)}px)`; }
      paintPlain(ctx, [{ p: solid, alpha: 1 }, ...fade], scale, T, lightGround, ice);
      ctx.filter = 'none'; ctx.globalAlpha = 1;
      ctx.restore();
      if (Life.isOn(t)) {
        // the colonies clip to every coast drawn, the fading terranes too
        let land = _lifeLand.get(solid);
        if (!land) { land = new Path2D(solid); for (const f of fade) land.addPath(f.p); _lifeLand.set(solid, land); }
        this.paintLife(ctx, scale, T, lightGround, t, centreAt(t), land);
      }
      if (drawn && gone < 0.5) this.deepLabels(ctx, ma, s0, T, false, moving ? Math.min(t, 1000) : ma);
    }
    ctx.restore(); ctx.textAlign = 'left';
    this.deepKeys(ctx);
    geoClock(ctx, T, this.cv.clientWidth, at, ageWords(at));
    this.readout();
    // by STEP, not by year: a deep moment and its snapshot's year are never
    // the same number to the year, and "Nearest snapshot to 250 million years
    // ago — 250 million years ago" says nothing
    const near = !here ? `Nearest snapshot to <b>${fmtMapYear(TimeStore.year)}</b> — ` : '';
    const tail = drawn ? '' : (motionFailed() && _paleoFail.has(ma)) ? ' <b>This reconstruction could not be loaded.</b>' : ' Drawing the continents…';
    const note = t > 1000
      ? 'No plate reconstruction reaches past a billion years ago: the continents fade into a sketch, because their shapes are unknown.'
      : PALEO_NOTE[ma] || '';
    $('#capsule')!.innerHTML = `${near}${momentLine(at)}<b>${t > 1000 ? ageWords(t) : fmtMapYear(y)}.</b> ${note}${tail}`;
  },
  /** The last paint's size (paint() sets it): the deep frame's keys and Life need it. */
  _dim: null as null | { cw: number; ch: number; s0: number },
  /**
   * LIFE ON THE DEEP MAP (life.ts): the colonies ride the plates. Called with the
   * world transform up, under the deep names; draws in screen space. `rot` is
   * the frame's turn (centreAt), `land` the reconstruction to clip to.
   */
  paintLife(ctx: CanvasRenderingContext2D, scale: number, T: any, light: boolean, t: number, rot: number, land: Path2D | null) {
    const d = this._dim; if (!d) return;
    ctx.save();
    ctx.scale(1 / scale, 1 / scale); ctx.translate(-this.tx, -this.ty);
    const fr: LifeFrame = { tx: this.tx, ty: this.ty, s: scale, MW: this.MW, MH: this.MH, px: l => this.px(l), py: l => this.py(l),
      cw: d.cw, ch: d.ch, deep: true, rot, t, land, T, light };
    try { Life.paint(ctx, fr, () => { if (this.deep()) this.render(); }); } catch (e) { console.error(e); }
    ctx.restore();
  },
  /** The map key and the Layers menu before history: MapLayers binds and resets on
   *  the deep frame too (it draws nothing there but Life's section of the key). */
  deepKeys(ctx: CanvasRenderingContext2D) {
    const d = this._dim; if (!d) return;
    MapLayers.paintUnder(ctx, this, d);
    MapLayers.paint(ctx, this, d);
    MapLayers.paintKeys(ctx, d);
  },
  /**
   * BEFORE THE OLDEST RECONSTRUCTION: a drawn state (earlyearth.ts) laid over
   * the same pole-to-pole frame, so the scroll from molten Earth to Rodinia
   * never changes the map's shape. Called with the world transform up.
   */
  renderEarly(ctx: CanvasRenderingContext2D, s0: number, T: any, lightGround: boolean, ma: number, at: number, here: boolean, t = ma) {
    const scale = this.k * s0, molten = ma >= 4500;
    // OLDER THAN THE EARTH the 3D scene takes the frame (cosmos.ts): fetched the
    // first time, drawn under this canvas, which clears itself by the hand-over
    // weight. Until it is in hand (or if WebGL is missing) the magma ocean stays.
    const w = cosmicW(t);
    const sc = t > EARTH_MA ? loadCosmos(() => { if (this.deep()) this.render(); }) : cosmosLoaded();
    const live = w > 0 && !!sc && sc.Cosmos.ready();
    if (!live || w < 1) {
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, this.MW, this.MH); ctx.clip();
      this.paintAncient(ctx, t, T, lightGround, scale);
      ctx.restore();
      this.paintLife(ctx, scale, T, lightGround, t, 0, null);
      this.deepLabels(ctx, ma, s0, T, molten);
    }
    ctx.restore(); ctx.textAlign = 'left';
    if (live) {
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'destination-out'; ctx.globalAlpha = w;
      ctx.fillRect(0, 0, this.cv.width, this.cv.height);
      ctx.restore();
      sc!.Cosmos.show(t, this._dim?.ch ?? this.cv.clientHeight, earthTexture(T, lightGround));
    } else sc?.Cosmos.hide();
    this.deepKeys(ctx);
    const st = sc && t > EARTH_MA ? sc.cosmicStage(t) : null;
    if (st) sc!.cosmicCard(ctx, T, this.cv.clientWidth, st, t);
    else geoClock(ctx, T, this.cv.clientWidth, at, ageWords(at));
    this.readout();
    const pre = at > 4570 ? '<b>Before the Earth.</b><br>'
      : !here ? `Nearest snapshot to <b>${fmtMapYear(TimeStore.year)}</b> — ` : '';
    $('#capsule')!.innerHTML = st
      ? `<b>${st.name}</b> — ${st.line}<br><b>${sc!.cosmicAge(t)}.</b>`
      : `${pre}${momentLine(Math.min(at, 4540))}<b>${ageWords(ma)}.</b> ${EARLY_NOTE[ma] || ''}`;
  },
  /**
   * THE EARLY EARTH AS ONE STORY (Michal, 12. 12. 2026: "the split between the
   * magma appearing out of nowhere is weird - it shoul dbe a smooth
   * transition"). The drawn ages (earlyearth.ts) are keyframes; any age between
   * two of them is the older one laid over the younger at the fraction of the
   * way between them, so land breaks up, the oceans go and the magma glow grows
   * in across the whole gap — never at one year. Below the youngest sketch
   * (1800 Ma) it comes up from bare sea between 1000 and 1400 Ma, under the
   * fading continents. The graticule fades out as the surface melts, and the
   * Theia strike flares and dies around 4510 Ma. World transform up.
   */
  paintAncient(ctx: CanvasRenderingContext2D, t: number, T: any, light: boolean, scale: number) {
    const K = [...EARLY_MA].sort((a, b) => a - b);     // 1800 … 4540
    const land = plainLand(T, light);
    const tex = (ma: number) => earlyTexture(ma, light, T.sea, land);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    const a0 = ctx.globalAlpha;
    if (t <= K[0]) {
      ctx.globalAlpha = a0 * sstep(1000, 1400, t);
      if (ctx.globalAlpha > 0) ctx.drawImage(tex(K[0]), 0, 0, this.MW, this.MH);
    } else if (t >= K[K.length - 1]) {
      ctx.drawImage(tex(K[K.length - 1]), 0, 0, this.MW, this.MH);
    } else {
      let i = 0; while (K[i + 1] < t) i++;
      const w = sstep(K[i], K[i + 1], t);
      ctx.drawImage(tex(K[i]), 0, 0, this.MW, this.MH);
      if (w > 0.002) { ctx.globalAlpha = a0 * w; ctx.drawImage(tex(K[i + 1]), 0, 0, this.MW, this.MH); }
    }
    ctx.globalAlpha = a0;
    // an ocean world is still a map: its graticule stays until the surface melts
    const melt = sstep(4400, 4510, t), grid = 0.3 * (1 - melt) * (t <= K[0] ? sstep(1000, 1400, t) : 1);
    if (grid > 0.01) {
      ctx.lineWidth = 0.6 / scale; ctx.strokeStyle = T.line; ctx.globalAlpha = a0 * grid;
      ctx.beginPath();
      for (let lon = -180; lon <= 180; lon += 30) { ctx.moveTo(this.px(lon), 0); ctx.lineTo(this.px(lon), this.MH); }
      for (let lat = -60; lat <= 85; lat += 30) { ctx.moveTo(0, this.py(lat)); ctx.lineTo(this.MW, this.py(lat)); }
      ctx.stroke(); ctx.globalAlpha = a0;
    }
    const flare = sstep(4470, 4505, t) * (1 - sstep(4515, 4535, t));
    if (flare > 0.01) {
      ctx.globalAlpha = a0 * flare;
      paintImpact(ctx, this.px(THEIA_AT[0]), this.py(THEIA_AT[1]), 150, scale);
      ctx.globalAlpha = a0;
    }
  },
  /** The deep names on the last paint, with their boxes in world units. */
  _deepLbl: [] as { n: DeepName; b: number[] }[],
  deepLabels(ctx: CanvasRenderingContext2D, ma: number, s0: number, T: any, glow = false, t = ma) {
    const scale = this.k * s0, rot = t === ma ? centreOf(ma) : centreAt(t);
    const hits: { n: DeepName; b: number[] }[] = [];
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const n of DEEP_NAMES) {
      const at = t === ma ? n.at[ma] : nameAt(n, ma, t); if (!at) continue;
      const font = n.sea ? fontUI(11 / scale, 500) : fontUI(12.5 / scale, 650);
      ctx.font = font;
      const w = textW(ctx, n.name, font), hh = 8 / scale, m = w / 2 + 6 / scale;
      // never half a name against the frame's edge (Panthalassa on a phone)
      const x = clamp(this.px(wrap180(at[0] - rot)), m, this.MW - m), y = this.py(at[1]);
      hits.push({ n, b: [x - w / 2 - 3 / scale, y - hh, x + w / 2 + 3 / scale, y + hh] });
      // on a molten world the halo goes dark and the name light
      ctx.lineWidth = 3 / scale; ctx.strokeStyle = glow ? '#2a0c06' : n.sea ? T.sea : T.bg; ctx.globalAlpha = .6;
      ctx.strokeText(n.name, x, y);
      ctx.globalAlpha = n.sea ? .62 : .92; ctx.fillStyle = glow ? '#fff1e2' : T.ink;
      ctx.fillText(n.name, x, y);
    }
    ctx.globalAlpha = 1;
    this._deepLbl = hits;
  },
  deepNameAt(sx: number, sy: number): DeepName | null {
    if (!this.deep()) return null;
    const dim = this.size(); if (!dim) return null;
    const s = this.k * dim.s0, mx = (sx - this.tx) / s, my = (sy - this.ty) / s;
    for (const h of this._deepLbl) if (mx >= h.b[0] && mx <= h.b[2] && my >= h.b[1] && my <= h.b[3]) return h.n;
    return null;
  },
  /** THE ERA CARD: a deep name, opened. The tooltip's own box, pinned where
   *  the click was until the next click or step — no polity card, because
   *  there is no polity. */
  _eraPinned: false,
  /** THE TIP IS QUIET WHERE THE CLICK WAS (audit D3, 10. 12. 2026): "the
   *  territory tooltip stays after a click and sits over the card". A press
   *  hides it, and it stays hidden until the pointer has moved TIP_QUIET px
   *  from the press — the card that click opened lands right there. */
  _tipQuiet: null as { x: number; y: number } | null,
  openEraCard(n: DeepName, x: number, y: number) {
    showTip(x, y, `<div class=t>${n.name}</div><div>${n.card}</div><div class=m>${fmtMapYear(this.year())} · ${isEarly(this.ma() ?? 0) ? 'illustrative: no rock survives to map' : 'reconstruction: Merdith et al. 2021'}</div>`);
    this._eraPinned = true;
  },
  closeEraCard() { if (this._eraPinned) { this._eraPinned = false; hideTip(); } },
  /**
   * PLACE NAMES — and the four rules that stop 881 of them from becoming a
   * second kind of noise.
   *
   * The old pass took the 60 largest features in the WORLD, drew a name on any
   * whose label box cleared 52px, and stopped after 14 + 10k of them. Nothing
   * in that ever asked whether a name was on screen or whether it landed on
   * top of another one, so 1279's North America carried "Desert hunter-
   * gatherers", "Great Basin hunters" and "Eastern North American hunter-
   * gatherers" stacked into one illegible smear — and at any zoom most of the
   * budget was spent on names outside the viewport that were never painted.
   *
   *   1. ON SCREEN FIRST. Candidates are clipped to the visible world rect
   *      before they are ranked, so zooming into the Andes spends the whole
   *      budget on the Andes.
   *   2. BIGGEST FIRST. Ranked by extent, so when two names cannot both be
   *      drawn the larger territory keeps its name — the graceful degradation
   *      a reader can predict.
   *   3. THE NAME MUST FIT THE GROUND. A territory has to be worth ~30px and
   *      the name may not run more than 2.4× its width; an unnamed feature
   *      ('?' in the source atlas) is never labelled at all, and a name is
   *      never painted twice (1600 draws "Ottoman Empire" as two features).
   *   4. NOTHING COLLIDES, EVER. Every accepted label reserves its box; a
   *      candidate that intersects one already placed is dropped, not nudged.
   *      Dropping is honest — a nudged label points at the wrong ground.
   *
   * All of it in world units, because that is the space the canvas is in while
   * the transform is up; the font is 11/scale so its metrics are too.
   */
  /** The names drawn on the last paint, each with its box in world units.
   *  A CLICK ON A NAME SELECTS THAT NAME'S COUNTRY (review round 2, #7): the
   *  word "Norway" sits on Norway's interior point but runs out over Sweden,
   *  so asking only the polygon under the cursor opened Sweden from Norway's
   *  own label. labelAt() answers first; the polygon answers everywhere else. */
  _lbl: [] as { f: any; b: number[] }[],
  labelAt(sx: number, sy: number): any {
    const dim = this.size(); if (!dim) return null;
    const s = this.k * dim.s0, mx = (sx - this.tx) / s, my = (sy - this.ty) / s;
    for (const h of this._lbl) if (mx >= h.b[0] && mx <= h.b[2] && my >= h.b[1] && my <= h.b[3]) return h.f;
    return null;
  },
  labels(ctx: CanvasRenderingContext2D, paths: { f: any; p: Path2D }[], dim: { cw: number; ch: number; s0: number }, T: any) {
    const hits: { f: any; b: number[] }[] = [];
    this._lbl = hits;
    const scale = this.k * dim.s0;
    const font = fontUI(11 / scale, 600);            // a place name is language
    ctx.font = font;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const x0 = -this.tx / scale, x1 = (dim.cw - this.tx) / scale;
    const y0 = -this.ty / scale, y1 = (dim.ch - this.ty) / scale;
    const cand: { f: any; nm: string; cx: number; cy: number }[] = [];
    for (const { f } of paths) {
      // '?' is the atlas's "no name"; so is a run of spaces, which is what one
      // feature actually carries — drawn, it would spend a slot on nothing.
      const nm = typeof f.name === 'string' ? f.name.trim() : '';
      if (!f.lc || !nm || nm === '?') continue;
      // ON ITS OWN GROUND. The bounding-box centre of a crescent is not in it:
      // Norway's lands in the middle of Sweden, so "Norway" was painted on
      // Sweden, Sweden's own name collided with it and was dropped, and a click
      // on the word opened Sweden. The tested interior point (subject.ts, the
      // one the core sample drills) is cached on the decoded feature.
      const lp = f._lp === undefined ? (f._lp = interiorPoint(f)) : f._lp;
      if (!lp) continue;
      const cx = this.px(lp[0]), cy = this.py(lp[1]);
      if (cx < x0 || cx > x1 || cy < y0 || cy > y1) continue;
      cand.push({ f, nm, cx, cy });
    }
    cand.sort((a, b) => b.f.area - a.f.area);
    const pad = 3 / scale, halfH = 7 / scale;
    const boxes: number[][] = [];
    const seen = new Set<string>();
    for (const c of cand) {
      if (boxes.length >= 44) break;                 // a ceiling on the ink, not on the truth
      if (seen.has(c.nm)) continue;
      const fw = c.f.lw / 360 * this.MW;             // the ground's own width, world units
      if (fw * scale < 30) continue;                 // too small on screen to own a name
      const w = textW(ctx, c.nm, font);
      if (w > fw * 2.4) continue;                    // the name would swamp the ground
      const hw = w / 2 + pad, hh = halfH + pad;
      const b = [c.cx - hw, c.cy - hh, c.cx + hw, c.cy + hh];
      // A HALF-LABEL IS A COLLISION WITH THE FRAME. The centre test above only
      // says the anchor is on screen; a long name anchored two pixels inside
      // the left edge still runs off it, which is how "Madagascar" came to be
      // painted as "adagascar" against the bezel.
      if (b[0] < x0 || b[2] > x1 || b[1] < y0 || b[3] > y1) continue;
      let clash = false;
      for (const o of boxes) if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) { clash = true; break; }
      if (clash) continue;
      boxes.push(b); seen.add(c.nm); hits.push({ f: c.f, b });
      const lit = featureOn(c.f, this.year()) ? 1 : 0.4;   // a greyed region keeps its names, quieter
      const cul = isCulture(c.f, this.year());
      ctx.font = cul ? 'italic ' + fontUI(11 / scale, 500) : font;
      ctx.lineWidth = 3 / scale; ctx.strokeStyle = T.bg; ctx.globalAlpha = .55 * lit;
      ctx.strokeText(c.nm, c.cx, c.cy);
      ctx.globalAlpha = .95 * lit; ctx.fillStyle = cul ? T.ink2 : T.ink;
      ctx.fillText(c.nm, c.cx, c.cy);
    }
    ctx.globalAlpha = 1;
  },
  /**
   * WHERE THE SELECTION IS ON SCREEN, for the card to dodge (selcard place()):
   * a small box at the interior point of the selection's biggest highlighted
   * patch, or null when it is off-screen or not on this snapshot. Without it a
   * card held over from another view could sit on the very territory it names.
   */
  anchorOf(id: string): DOMRect | null {
    if (!this.cv || id !== SelStore.id) return null;
    let f = this.soloFeature();
    const hi = f ? null : this.highlight();
    if (!f && hi) for (const g of (GEO[this.year()] || [])) if ((hi.has(g.sov) || hi.has(g.name)) && (!f || g.area > f.area)) f = g;
    const lp = f ? (f._lp === undefined ? (f._lp = interiorPoint(f)) : f._lp) : null;
    const dim = this.size();
    if (!lp || !dim) return null;
    const r = this.cv.getBoundingClientRect();
    const x = r.left + this.tx + this.k * dim.s0 * this.px(lp[0]);
    const y = r.top + this.ty + this.k * dim.s0 * this.py(lp[1]);
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
    return new DOMRect(x - 16, y - 10, 32, 20);
  },
  screenToLonLat(sx: number, sy: number) {
    const dim = this.size()!; const s0 = dim.s0;
    const mx = (sx - this.tx) / (this.k * s0), my = (sy - this.ty) / (this.k * s0);
    return [this.ilon(mx), this.ilat(my)];
  },
  init() {
    const cv = this.cv = $<HTMLCanvasElement>('#mapCanvas')!;
    // THE ATLAS ARRIVING IS A REPAINT. Path2Ds built before it landed describe
    // an empty world, so the memo is dropped whole — cheap, once, and it also
    // covers the failure case, where the capsule has a new sentence to print.
    onAtlas(() => { this.paths = {}; this._landP = {}; this.render(); });
    TimeStore.subscribe(() => {
      if (TimeStore.source === 'map') return;          // our own write — no-op (anti-loop)
      this.stop();
      this.syncToYear(TimeStore.year);
      this.render();
    });
    // SelStore is global, so the map has to answer it too — this is what makes
    // a selection made on the timeline still mean something over here.
    SelStore.subscribe(() => this.render());
    // TimeStore FIRST, then render. render() paints #yearLabel from the global
    // year, so setting it afterwards left the label one gesture behind: drag to
    // 1815 and the map drew 1815 under a headline still reading 184. The store
    // ignores its own 'map' source, so this cannot loop back.
    const sl = $('#yearSlider') as HTMLInputElement;
    sl.max = String(MAP_STEPS.length - 1);
    sl.addEventListener('input', () => { this.stop(); this.go(+sl.value); });
    // THE FRAMING IS THE SHARED CLUSTER'S (mapnav.ts): +, −, reset on the
    // stage, the same three on every Map mode. The old View options trio is
    // still honoured if the shell renders it.
    $('#btnReset')?.addEventListener('click', () => this.resetView());
    const zoomBtn = (id: string, f: number) => $(id)?.addEventListener('click', () => {
      const d = this.size(); if (d) this.zoomAt(d.cw / 2, d.ch / 2, f);
    });
    zoomBtn('#mapZoomIn', BTN_STEP); zoomBtn('#mapZoomOut', 1 / BTN_STEP);
    $('#btnPlay')!.addEventListener('click', () => { this.playing ? this.stop() : this.play(); });
    this.setPlayLabel(false);                        // strips the shell's placeholder glyph on mount
    repaintOnFonts(() => this.render());
    /**
     * EVERY INPUT IS THE SHARED CONTROLLER'S (mapnav.ts) — scroll and pinch
     * zoom, drag pans with inertia, double-click / double-tap zooms (shift:
     * out), + − 0 R and Shift-arrows on the keyboard, Shift-scroll or a
     * sideways swipe steps time. What stays here is what those inputs MEAN on
     * the atlas, and the one rule only this mode has: ONE GESTURE, ONE SIDE OF
     * THE SEAM — a Shift-scroll stops on the first step across 3000 BCE / 10 Ma.
     */
    this.nav = bindMapNav(cv, {
      zoomAt: (sx, sy, f) => this.zoomAt(sx, sy, f),
      panBy: (dx, dy) => this.panBy(dx, dy),
      pinchAt: (sx, sy, f, dx, dy) => this.pinchAt(sx, sy, f, dx, dy),
      reset: () => this.resetView(),
      stepTime: dir => {
        const was = this.deep();
        this.stop(); this.go(this.ix + dir);
        return this.deep() !== was;
      },
      // ~120px of shift-scroll or sideways swipe = one second of Play, continuous
      scrubTime: px => { this.stop(); this.scrubBy(px / 120); },
      onGesture: () => { this.closeEraCard(); hideTip(); this._fade = null; },
      state: () => ({ k: this.k, tx: this.tx, ty: this.ty, ix: this.ix }),
    }, {
      onTap: e => this.clickAt(e),
      onHover: e => this.hoverAt(e),
    });
    cv.addEventListener('pointerdown', e => {
      if (this.nav!.P.multi) { hideTip(); return; }
      if (!this._eraPinned) { hideTip(); this._tipQuiet = { x: e.clientX, y: e.clientY }; }
    });
    cv.addEventListener('pointerleave', () => { if (!this._eraPinned) hideTip(); });
    // a pinned era card closes on the next press anywhere else
    document.addEventListener('pointerdown', e => { if (this._eraPinned && e.target !== cv) this.closeEraCard(); }, true);
  },
  nav: null as MapNav | null,
  /** The mouse's hover: the tooltip naming what a click would select. */
  hoverAt(e: PointerEvent) {
    const cv = this.cv;
    const q = this._tipQuiet;
    if (q) { if (Math.hypot(e.clientX - q.x, e.clientY - q.y) < TIP_QUIET) return; this._tipQuiet = null; }
    if (this.deep() || this.atlasAlpha() < 0.5) {   // before history: only the deep names
      if (this._eraPinned) return;
      const r0 = cv.getBoundingClientRect();
      const dn = this.deepNameAt(e.clientX - r0.left, e.clientY - r0.top);
      const lt = dn ? '' : MapLayers.hitAt(e.clientX - r0.left, e.clientY - r0.top)?.tip || Life.tipAt(e.clientX - r0.left, e.clientY - r0.top);
      if (dn) showTip(e.clientX, e.clientY, `<div class=t>${dn.name}</div><div class=m>${fmtMapYear(this.year())} · click to read</div>`);
      else if (lt) showTip(e.clientX, e.clientY, lt);
      else hideTip();
      cv.style.cursor = dn ? 'pointer' : '';
      return;
    }
    const r = cv.getBoundingClientRect();
    const [lon, lat] = this.screenToLonLat(e.clientX - r.left, e.clientY - r.top);
    // over a name, the tip names what a click will select: that name's country
    const f = this.labelAt(e.clientX - r.left, e.clientY - r.top)
      || ((lon >= -180 && lon <= 180 && lat >= -60 && lat <= 85) ? featureAt(this.year(), lon, lat) : null);
    // The hover name is the SAME name the card will show — nameless ground
    // says so here too rather than hovering a bare "?".
    if (f) {
      const nm = featureLabel(f, this.year());
      const of = nm.named && f.sov !== f.name && f.sov && f.sov !== '?' ? `<div class=m>part of <b>${f.sov}</b></div>` : '';
      showTip(e.clientX, e.clientY, `<div class=t>${nm.title}</div>${of}<div class=m>${fmtYear(this.year())}${nm.named ? ' · click to select' : ''}</div>${MapLayers.hoverExtra(lon, lat)}`);
    } else hideTip();
  },
  /** What a single click on the map selects — a tap the controller did not
   *  claim for a double (mapnav.ts onTap). */
  clickAt(e: { clientX: number; clientY: number }) {
    const cv = this.cv;
    {
      // BEFORE HISTORY THERE IS NOTHING TO SELECT, so a click is open ocean:
      // it clears, by the same rule.
      if (this.deep() || this.atlasAlpha() < 0.5) {
        const r0 = cv.getBoundingClientRect();
        const dn = this.deepNameAt(e.clientX - r0.left, e.clientY - r0.top);
        this.closeEraCard();
        if (dn) { this.openEraCard(dn, e.clientX, e.clientY); return; }
        SelCard.select(null, null); return;
      }
      if (MapLayers.click(this, e)) return;          // a person, an idea, a spread — asked first
      const r = cv.getBoundingClientRect();
      let [lon, lat] = this.screenToLonLat(e.clientX - r.left, e.clientY - r.top);
      const inWorld = lon >= -180 && lon <= 180 && lat >= -60 && lat <= 85;
      // A NAME FIRST: a click on "Norway" is Norway, wherever its letters run.
      // The place it stands for is the name's own anchor (its interior point),
      // so "Drill down here" drills Norway, not the Sweden under the last letter.
      const lf = this.labelAt(e.clientX - r.left, e.clientY - r.top);
      if (lf && lf._lp) [lon, lat] = lf._lp;
      const f = lf || (inWorld ? featureAt(this.year(), lon, lat) : null);
      if (!f) { SelCard.select(null, null); return; }
      const y = this.year();
      const nm = featureLabel(f, y);
      // NAMELESS GROUND IS NOT A POLITY (visual review, 10. 12. 2026): it gets
      // the hover line "Unclaimed or unnamed in the 1715 atlas" and no card —
      // a click there clears, like open ocean.
      if (!nm.named) { SelCard.select(null, null); return; }
      // The PLACE label is a place ("this point" where the atlas has no name),
      // never the subject's sentence — Core.drill prints it as "Drilling at …".
      const pt = { lon, lat, label: nm.where };
      // The card dodges its anchor, so a point anchor is a small box AT the
      // cursor: the card lands beside the click, never under it.
      const rect = new DOMRect(e.clientX - 7, e.clientY - 7, 14, 14);
      const pid = nm.named ? polityForFeature(f.sov, f.name, y) : null;
      if (pid) { SelCard.select('polity:' + pid, rect, pt); return; }
      // No curated record for this ground. Mint the minimal subject the core
      // sample would show anyway: what it is called, whose it is, and the
      // stratum of years this snapshot stands for. NAMELESS ground gets an id
      // of its own per patch — '?' is not an identity, and two clicks on two
      // different anonymous polygons are two different subjects.
      const i = YEARS.indexOf(y);
      const id = nm.named
        ? `feature:${y}:${f.sov}|${f.name}`
        : `feature:${y}:@${lon.toFixed(2)},${lat.toFixed(2)}`;
      registerSubject({
        id, name: nm.title, start: y, end: (i >= 0 && i < YEARS.length - 1) ? YEARS[i + 1] : 2026,
        cat: 'power', type: 'zone',
        note: nm.named && f.sov && f.sov !== f.name ? `Part of ${f.sov}.` : '',
        lvl: 4, peakYear: y, hasCurve: false, polity: null, band: null,
        place: pt, sovs: nm.sovs, minimal: true, feat: f, fyear: y,
      });
      SelCard.select(id, rect, pt);
    }
  },
  /**
   * NO VOID BEYOND THE WORLD. The drawn world is MW×MH at k·s0, which under
   * cover is at least as big as the canvas on one axis and usually on both — so
   * the pan is clamped to keep the frame inside it. When it is NOT (the user
   * has zoomed out past the cover scale, which the wheel now allows so a phone
   * can still see the whole planet), there is no clamp that helps and the world
   * is centred instead.
   */
  fitPan(dim: { cw: number; ch: number; s0: number }, centre = false) {
    const ww = this.MW * dim.s0 * this.k, wh = this.MH * dim.s0 * this.k;
    this.tx = (centre || ww <= dim.cw) ? (dim.cw - ww) / 2 : clamp(this.tx, dim.cw - ww, 0);
    this.ty = (centre || wh <= dim.ch) ? (dim.ch - wh) / 2 : clamp(this.ty, dim.ch - wh, 0);
  },
  clampPan() { const d = this.size(); if (d) this.fitPan(d); },
  /** Zoom by f about a canvas point — the one zoom path for pinch, buttons and
   *  double-click. In canvas pixels, independent of s0, so it survives the
   *  cover scale unchanged. */
  zoomAt(sx: number, sy: number, f: number, paint = true) {
    const nk = clamp(this.k * f, this.kMin(), 9);
    if (nk === this.k) return false;
    this.tx = sx - (sx - this.tx) * (nk / this.k); this.ty = sy - (sy - this.ty) * (nk / this.k);
    this.k = nk; this._fade = null; this.clampPan(); this.savePlace();
    if (paint) this.render();
    return true;
  },
  /** Move the sheet with the hand — the one pan path for drag, fling, pinch and keys. */
  panBy(dx: number, dy: number, paint = true) {
    if (!dx && !dy) return false;
    this.tx += dx; this.ty += dy; this._fade = null; this.clampPan(); this.savePlace();
    if (paint) this.render();
    return true;
  },
  /** A pinch frame (mapnav.ts): the zoom and the carry, then ONE paint. */
  pinchAt(sx: number, sy: number, f: number, dx: number, dy: number) {
    const z = this.zoomAt(sx, sy, f, false), p = this.panBy(dx, dy, false);
    if (z || p) this.render();
  },
  resetView() { this.k = 1; this.centrePan(); PlateView.home('map'); this._plateRev = PlateView.rev; this.render(); },
  /**
   * ONE PLACE FOR THE FLAT MAPS. Borders, Habitation and Horizon draw the same
   * plate, so the place you were looking at travels between them (mapnav.ts
   * PlateView): saved after every move here, adopted on the next paint after
   * another mode moved it.
   */
  _plateRev: -1,
  savePlace() {
    const d = this.size(); if (!d) return;
    const [lon, lat] = this.screenToLonLat(d.cw / 2, d.ch / 2);
    // saved at k = 1 too: on a wide stage the home zoom still pans
    PlateView.save('map', lon, lat, this.k * d.s0 * this.MW / 360);
    this._plateRev = PlateView.rev;
  },
  adoptPlace(d: { cw: number; ch: number; s0: number }) {
    if (this._plateRev === PlateView.rev) return false;
    this._plateRev = PlateView.rev;
    if (PlateView.by === 'map') return false;
    if (!PlateView.ppd) { this.k = 1; this.fitPan(d, true); return true; }
    this.k = clamp(PlateView.ppd / (d.s0 * this.MW / 360), this.kMin(), 9);
    const lat = clamp(PlateView.lat, -90, 90);
    this.tx = d.cw / 2 - this.px(PlateView.lon) * this.k * d.s0;
    this.ty = d.ch / 2 - this.py(lat) * this.k * d.s0;
    this.fitPan(d);
    return true;
  },
  centrePan() { const d = this.size(); if (d) this.fitPan(d, true); },
  /** The scale at which the whole world fits: 1 under a square-ish stage, less
   *  under a tall one — the floor the wheel may zoom out to. */
  kMin() {
    const d = this.size(); if (!d) return 1;
    return Math.min(1, Math.min(d.cw / this.MW, d.ch / this.MH) / d.s0);
  },
  // The transport button is a TOGGLE, so its state is carried by aria-pressed — the ▶/⏸
  // glyphs are gone: they were a second icon language sitting next to the shell's real
  // icon buttons, and a glyph swap says nothing to a screen reader. Same contract as
  // population.ts's #popPlay: the label text is ours only while the button is a text
  // button. If the shell ever puts an <svg> in there, leave the icon alone and let
  // aria-pressed do the talking.
  setPlayLabel(on: boolean) {
    const pl = $('#btnPlay'); if (!pl) return;
    pl.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (!pl.firstElementChild) pl.textContent = on ? 'Pause' : 'Play';
  },
  _playRaf: 0, _playIv: 0 as any,
  play() {
    this.stop();
    this.setPlayLabel(true);
    this.playing = true;
    // forward through the axis and STOP AT TODAY (YNOW, "2026 at max"). Play
    // pressed at today starts history again at 3000 BCE rather than replaying a
    // billion years of geology before it.
    const first = MAP_STEPS[MAP_H0].year, last = YNOW;
    if (this.exactYear() >= last) this.goYear(first);
    if (reduceMotion()) {                            // no gliding: one cut per snapshot, then today
      this._playIv = setInterval(() => {
        if (this.ix + 1 < MAP_STEPS.length) this.go(this.ix + 1);
        else if (this.exactYear() < last) this.goYear(last);
        else this.stop();
      }, 1400);
      return;
    }
    /* THE JOURNEY SETS THE SPEED. "When Im playing the map it should slow down
       at the end - the speed of playing should be different if im going from
       2gya or from 500bce" (owner, 12. 12. 2026). pace() is the speed of one
       gap (~2.5 s each); natLeft() adds those up to today. A long journey
       cruises: it starts up to many times faster and eases back to pace() as
       it nears the end (cruise, quadratic in the share still ahead), so two
       billion years take about a minute and history still reads. Every journey
       then lands: the last ~3 s of pace slow to a third. */
    const vEnd = tv(last), E = 1e-6;
    const natLeft = (y: number) => {
      let s = 0, v = tv(y);
      for (let n = 0; v < vEnd - E && n < 400; n++) {
        const st = MAP_STEPS.find(m => tv(m.year) > v + E);
        const hi = st ? Math.min(vEnd, tv(st.year)) : vEnd;
        s += (hi - v) / this.pace(ty(v));
        v = hi;
      }
      return s;
    };
    const D0 = Math.max(1e-3, natLeft(this.exactYear()));
    const B = Math.max(1, Math.pow(D0 / 40, 1.5));
    let t0 = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - t0) / 1000); t0 = now;
      const y = this.exactYear();
      if (y >= last) { this.stop(); return; }
      const R = natLeft(y), u = Math.min(1, R / D0), l = Math.min(1, R / 3);
      const speed = this.pace(y) * (1 + (B - 1) * u * u) * (0.35 + 0.65 * l * l * (3 - 2 * l));
      this.goYear(Math.min(last, ty(tv(y) + speed * dt)));
      this._playRaf = requestAnimationFrame(tick);
    };
    this._playRaf = requestAnimationFrame(tick);
  },
  stop() {
    this.setPlayLabel(false);
    cancelAnimationFrame(this._playRaf); clearInterval(this._playIv);
    this._playRaf = 0; this._playIv = 0; this.playing = null;
  },
};
