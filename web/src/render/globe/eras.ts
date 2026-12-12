/* =============================================================================
   DEEP TIME — the clock the globe runs on. three.js-free on purpose: the shell
   (../globe.ts) reads the eras, the moments and the slider scale from here at
   first paint, and a VALUE import from ./engine would drag WebGL into the
   bundle every other view pays for.

   "Make the map go all the way to the joined continent a long long time ago
   (palathea or something) - include transformations of how earth looked.
   Maybe we could enable 3D of earth (google earth style) going all the way to
   formation of the earth"

   So the axis runs 4,540 million years, and that is the whole design problem:
   a linear slider gives the last 66 million years — every continent anyone
   could recognise — 1.5% of its width, and a log slider fixes that by crushing
   the other end: the magma ocean, Theia and the first oceans got 0.5% between
   them, which is a place you cannot stand on with a finger.

   So the scale is PIECEWISE, one segment per chapter of the story, each given
   the width its pictures deserve rather than the width its duration does —
   the same trick as the timeline's piecewise deep-time zoom. Linear inside a
   segment, so dragging never accelerates under the hand.
   ============================================================================= */

export const MAX_MA = 4540;

/** [Ma, slider position] anchors, oldest first */
const ANCHORS: [number, number][] = [
  [4540, 0], [4400, 0.075], [2500, 0.2], [1000, 0.36], [541, 0.47], [252, 0.62], [66, 0.79], [0, 1],
];
/** slider position 0 (formation, left) … 1 (today, right) */
export function posOf(ma: number): number {
  const m = Math.max(0, Math.min(MAX_MA, ma));
  for (let i = 0; i < ANCHORS.length - 1; i++) {
    const [a, pa] = ANCHORS[i], [b, pb] = ANCHORS[i + 1];
    if (m <= a && m >= b) return pa + (pb - pa) * ((a - m) / (a - b));
  }
  return 1;
}
export function maOf(pos: number): number {
  const p = Math.max(0, Math.min(1, pos));
  for (let i = 0; i < ANCHORS.length - 1; i++) {
    const [a, pa] = ANCHORS[i], [b, pb] = ANCHORS[i + 1];
    if (p >= pa && p <= pb) return a + (b - a) * ((p - pa) / (pb - pa));
  }
  return 0;
}

/** the ICS eons/eras, oldest first. Precambrian as eons, then the three Phanerozoic eras. */
export const ERAS: { name: string; from: number; to: number; tone: number }[] = [
  { name: 'Hadean', from: 4540, to: 4000, tone: 0 },
  { name: 'Archean', from: 4000, to: 2500, tone: 1 },
  { name: 'Proterozoic', from: 2500, to: 538.8, tone: 2 },
  { name: 'Paleozoic', from: 538.8, to: 251.9, tone: 3 },
  { name: 'Mesozoic', from: 251.9, to: 66, tone: 4 },
  { name: 'Cenozoic', from: 66, to: 0, tone: 5 },
];
/** The four eons, the coarsest rung: the three Precambrian ones are ERAS'
 *  own rows, and the Phanerozoic is the span of its three eras. The bottom
 *  rail labels these first and only goes finer where there is room. */
export const EONS: { name: string; from: number; to: number; tone: number }[] = [
  ...ERAS.slice(0, 3),
  { name: 'Phanerozoic', from: ERAS[3].from, to: 0, tone: 3 },
];
export const eraAt = (ma: number) => ERAS.find(e => ma <= e.from && ma >= e.to) ?? ERAS[ERAS.length - 1];
/** BEFORE THE EARTH: the cosmic phases, oldest first, in Ma. The rail wears
 *  them the way it wears the eons (timerail.ts deepLayer); the Map draws them
 *  in 3D (cosmos.ts). Big Bang 13.787 Ga (Planck 2018); the first 380,000
 *  years — the first nuclei and the first atoms — are inside the first band. */
export const COSMIC: { name: string; from: number; to: number; rgb: [number, number, number] }[] = [
  { name: 'Early universe', from: 13787, to: 13600, rgb: [118, 98, 150] },
  { name: 'Cosmic dawn', from: 13600, to: 13000, rgb: [92, 106, 160] },
  { name: 'Age of galaxies', from: 13000, to: 4600, rgb: [76, 112, 150] },
  { name: 'Solar System forms', from: 4600, to: 4540, rgb: [176, 134, 74] },
];
/** The tones as canvas colours (globe.css paints the same six as rgba). */
export const ERA_RGB: [number, number, number][] = [
  [196, 72, 40], [214, 128, 60], [120, 140, 110], [70, 130, 140], [90, 140, 80], [200, 170, 70],
];
/** One rung below ERAS, oldest first (ICS 2023/09): the Phanerozoic and Proterozoic
 *  periods, and for the Archean, which has no periods, its four eras. The Hadean
 *  has no subdivision, so it has no row. */
export const PERIODS: { name: string; from: number; to: number }[] = [
  { name: 'Eoarchean', from: 4000, to: 3600 }, { name: 'Paleoarchean', from: 3600, to: 3200 },
  { name: 'Mesoarchean', from: 3200, to: 2800 }, { name: 'Neoarchean', from: 2800, to: 2500 },
  { name: 'Siderian', from: 2500, to: 2300 }, { name: 'Rhyacian', from: 2300, to: 2050 },
  { name: 'Orosirian', from: 2050, to: 1800 }, { name: 'Statherian', from: 1800, to: 1600 },
  { name: 'Calymmian', from: 1600, to: 1400 }, { name: 'Ectasian', from: 1400, to: 1200 },
  { name: 'Stenian', from: 1200, to: 1000 }, { name: 'Tonian', from: 1000, to: 720 },
  { name: 'Cryogenian', from: 720, to: 635 }, { name: 'Ediacaran', from: 635, to: 538.8 },
  { name: 'Cambrian', from: 538.8, to: 485.4 }, { name: 'Ordovician', from: 485.4, to: 443.8 },
  { name: 'Silurian', from: 443.8, to: 419.2 }, { name: 'Devonian', from: 419.2, to: 358.9 },
  { name: 'Carboniferous', from: 358.9, to: 298.9 }, { name: 'Permian', from: 298.9, to: 251.9 },
  { name: 'Triassic', from: 251.9, to: 201.4 }, { name: 'Jurassic', from: 201.4, to: 145 },
  { name: 'Cretaceous', from: 145, to: 66 }, { name: 'Paleogene', from: 66, to: 23.03 },
  { name: 'Neogene', from: 23.03, to: 2.58 }, { name: 'Quaternary', from: 2.58, to: 0 },
];
export const periodAt = (ma: number) => PERIODS.find(p => ma <= p.from && ma >= p.to) ?? null;

/**
 * THE NAMED MOMENTS — the ticks on the slider and the caption that appears when
 * you stand near one. `snap` is how close (in slider position) counts as
 * "standing at" it. Kept to the handful a reader has heard of; the timeline
 * view is where the long list lives.
 */
export interface Moment { ma: number; label: string; note: string }
export const MOMENTS: Moment[] = [
  { ma: 4540, label: 'Earth forms', note: 'Dust and rock accrete into a molten world — a magma ocean, no crust, no water.' },
  { ma: 4510, label: 'Theia', note: 'A Mars-sized body strikes the young Earth. The debris becomes the Moon, far closer than today.' },
  { ma: 4400, label: 'First oceans', note: 'The crust cools; steam rains out. The oldest zircon crystals say liquid water by now.' },
  { ma: 3700, label: 'First life', note: 'The earliest traces of life — microbes in a water world with only scattered specks of land.' },
  { ma: 2400, label: 'Great Oxidation', note: 'Cyanobacteria fill the air with oxygen. Iron rusts out of the sea; the methane haze clears; ice follows.' },
  { ma: 1000, label: 'Rodinia', note: 'An early supercontinent. From here on the coastlines are a plate-tectonic reconstruction, not a sketch.' },
  { ma: 680, label: 'Snowball Earth', note: 'Ice reaches the tropics — twice, between about 720 and 635 million years ago.' },
  { ma: 539, label: 'Cambrian', note: 'Animals with shells and eyes appear in a geological instant. Land is still bare rock.' },
  { ma: 250, label: 'Pangaea', note: 'Every continent joined in one, wrapped by a single ocean — Panthalassa. The Great Dying has just happened.' },
  { ma: 66, label: 'Dinosaurs end', note: 'An asteroid hits Chicxulub, Mexico. The non-bird dinosaurs go; mammals inherit the continents.' },
  { ma: 0, label: 'Today', note: 'The continents as we draw them — still moving, a few centimetres a year.' },
];

/**
 * THE RAIL'S MARKED EVENTS — the handful of deep-time moments the bottom rail
 * ticks and names when it shows the planet's past ("also we could mark some
 * events and most basic deep time phases when we zoom out", owner, 12. 12.
 * 2026). Short names, because they share a 1,200px ruler; `rank` is who keeps
 * its label when two would collide (lower wins). MOMENTS above stay the map's
 * captions; where a moment is the same event its age is read from there.
 */
const momentMa = (label: string, fallback: number) => MOMENTS.find(m => m.label === label)?.ma ?? fallback;
export const MARKS: { ma: number; name: string; rank: number }[] = [
  // before the Earth (cosmos.ts): the Big Bang (Planck 2018), the first atoms
  // and the cosmic microwave background 380,000 years after it
  { ma: 13787, name: 'Big Bang', rank: -1 },
  { ma: 13787 - 0.38, name: 'First atoms (CMB)', rank: 14 },
  { ma: 13600, name: 'First stars', rank: 2.5 },
  { ma: 13000, name: 'Milky Way forms', rank: 4.5 },
  { ma: 4600, name: 'Sun forms', rank: 3.5 },
  { ma: momentMa('Earth forms', 4540), name: 'Earth forms', rank: 0 },
  { ma: momentMa('Theia', 4510), name: 'Moon-forming impact', rank: 5 },
  { ma: 3800, name: 'First life', rank: 2 },
  { ma: momentMa('Great Oxidation', 2400), name: 'Great Oxidation', rank: 4 },
  { ma: 1800, name: 'First complex cells', rank: 8 },
  { ma: 700, name: 'Snowball Earth', rank: 7 },
  { ma: momentMa('Cambrian', 539), name: 'Cambrian explosion', rank: 3 },
  { ma: 470, name: 'First land plants', rank: 9 },
  { ma: 252, name: 'Great Dying', rank: 6 },
  { ma: momentMa('Dinosaurs end', 66), name: 'Dinosaurs out', rank: 1 },
  { ma: 2.8, name: 'First Homo', rank: 10 },
  // the other three of the big five mass extinctions (life.ts pulses the map at each)
  { ma: 445, name: 'Ordovician extinction', rank: 12 },
  { ma: 372, name: 'Devonian extinction', rank: 13 },
  { ma: 201, name: 'Triassic extinction', rank: 11 },
];

/** The moment a flat map standing at `ma` is at: the nearest one within 6% of
 *  the age, so 650 Ma is still Snowball Earth and 10 Ma is not "Today". */
export function momentAt(ma: number): Moment | null {
  let best: Moment | null = null, bd = Infinity;
  for (const m of MOMENTS) { const d = Math.abs(m.ma - ma); if (d <= 0.06 * ma && d < bd) { bd = d; best = m; } }
  return best;
}

export function momentNear(ma: number): Moment | null {
  const p = posOf(ma);
  let best: Moment | null = null, bd = 0.022;
  for (const m of MOMENTS) { const d = Math.abs(posOf(m.ma) - p); if (d < bd) { bd = d; best = m; } }
  return best;
}

export function fmtMa(ma: number): { big: string; sub: string } {
  if (ma < 0.05) return { big: 'Today', sub: 'present day' };
  if (ma >= 1000) return { big: (ma / 1000).toFixed(ma >= 4000 ? 2 : 1) + ' Ga', sub: (ma / 1000).toFixed(2).replace(/\.?0+$/, '') + ' billion years ago' };
  const r = ma >= 100 ? Math.round(ma) : ma >= 10 ? Math.round(ma) : Math.round(ma * 10) / 10;
  return { big: r + ' Ma', sub: r + ' million years ago' };
}

// ── what the planet looks like at a given age ───────────────────────────────
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** 0 at `a`, 1 at `b` (either order), smooth */
const ramp = (ma: number, a: number, b: number) => { const t = clamp01((ma - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** the oldest age the reconstruction reaches (Merdith 2021) */
export const DATA_MAX = 1000;
/** how far past it the data fades into the illustrative continents */
const DATA_FADE = 160;

export interface GlobeState {
  /** the two bracketing snapshots (Ma) and the crossfade between them */
  a: number; b: number; mix: number;
  /** weight of reconstructed coastlines vs the procedural, illustrative land */
  data: number;
  /** procedural land threshold on fbm noise: high → specks, low → continents */
  landThr: number;
  magma: number;      // molten surface, 0..1
  ice: number;        // global (snowball) ice cover, 0..1
  polar: number;      // polar caps, 0..1
  anoxic: number;     // iron-green, oxygen-poor ocean, 0..1
  green: number;      // land plants, 0..1
  haze: [number, number, number];  // atmosphere tint
  moon: number;       // 0 before Theia, 1 after
  moonDist: number;   // scene units — the young Moon was much closer
}

export function stateAt(ma: number, ages: number[]): GlobeState {
  // bracketing snapshots
  let a = ages[0] ?? 0, b = a, mix = 0;
  if (ages.length) {
    const m = Math.min(ma, ages[ages.length - 1]);
    for (let i = 0; i < ages.length - 1; i++) {
      if (m >= ages[i] && m <= ages[i + 1]) { a = ages[i]; b = ages[i + 1]; mix = (m - a) / (b - a || 1); break; }
    }
    if (m >= ages[ages.length - 1]) { a = b = ages[ages.length - 1]; mix = 0; }
  }
  const data = ages.length ? 1 - ramp(ma, DATA_MAX, DATA_MAX + DATA_FADE) : 0;
  // illustrative land grows from specks (first cratons) to continent-sized
  const landThr = ma > 4420 ? 0.9 : lerp(0.34, 0.07, ramp(ma, 4380, 1150));
  const magma = 1 - ramp(ma, 4470, 4380);
  // Snowball (Sturtian + Marinoan, ~720–635) and the Huronian at the GOE
  const snowball = ramp(ma, 728, 712) * (1 - ramp(ma, 645, 630));
  const huronian = 0.85 * ramp(ma, 2420, 2380) * (1 - ramp(ma, 2240, 2200));
  const ice = Math.max(snowball, huronian);
  // Antarctic ice from ~34 Ma; the Late Paleozoic Ice Age ~340–260
  const polar = Math.max(1 - ramp(ma, 30, 40), 0.75 * ramp(ma, 350, 330) * (1 - ramp(ma, 270, 255)));
  const anoxic = ramp(ma, 2000, 2450);
  const green = 1 - ramp(ma, 380, 470);
  // haze: magma red → Archean methane orange → blue sky after oxygen
  const blue: [number, number, number] = [0.42, 0.66, 1.0];
  const orange: [number, number, number] = [1.0, 0.62, 0.32];
  const red: [number, number, number] = [1.0, 0.4, 0.18];
  const t1 = ramp(ma, 2000, 2450);
  let haze = blue.map((v, i) => lerp(v, orange[i], t1)) as [number, number, number];
  haze = haze.map((v, i) => lerp(v, red[i], magma)) as [number, number, number];
  const moon = 1 - ramp(ma, 4490, 4505);
  const moonDist = lerp(3.4, 2.05, ramp(ma, 600, 4500));
  return { a, b, mix, data, landThr, magma, ice, polar, anoxic, green, haze, moon, moonDist };
}
