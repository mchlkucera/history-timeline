/* eslint-disable @typescript-eslint/no-explicit-any */
// ================= MAP · PEOPLE =================
// Replaces the "breathing cartogram" (one circle per macro-region). A circle over
// "the Americas" tells you nothing about WHERE the people are, so this draws a coarse
// density field over the land instead.
//
// WHAT IS DATA AND WHAT IS MODEL — read this before trusting a pixel.
//   DATA  : the eight macro-region totals per time slice (POPDATA in datasets.json,
//           after McEvedy & Jones / Biraben / UN). Every region's field is normalised
//           so it sums back to exactly that published number. The macro totals on
//           screen are the scholarly estimates, unaltered.
//   MODEL : the distribution INSIDE each region. It is a hand-written table of 101
//           population centres (§ CENTRES) plus a physical-geography field (§ ZONES:
//           deserts, ice, rainforest, altitude, latitude). Nobody measured this. It is
//           an illustration of concentration, drawn to be honest about shape — the
//           Nile as a thread, the Gangetic plain and the North China plain as the two
//           heaviest patches on Earth, the Sahara and Siberia as blanks — not a source.
//   The caption says all of this on screen, every frame. Do not remove that sentence.
//
// The grid is deliberately visible (discrete cells, "Plate") so the reader can see the
// resolution of the claim. "Field" smooths it for legibility; it is the same numbers.
//
// DOM ids: popCanvas / popCap / popYear / popSlider / popPlay / popDetail / popStyle /
// popNames, with the
// legacy carto* ids accepted as a fallback so this survives the shell rewrite either way.

import {
  $, geoExact, POPS, TimeStore, clamp, fitCanvas, fmtYear, fontUI, hideTip, reduceMotion, repaintOnFonts, showTip,
  tokens, type Tokens,
} from './shared';
import { stageHeight } from './frame';
import { bindMapNav, PlateCam, type MapNav } from './mapnav';

// ---------------------------------------------------------------- geography model
// A population centre. `w0` is its weight in the agrarian world (~1 CE), `w1` its
// weight in the industrial one; the view interpolates between them. Weights are
// RELATIVE WITHIN A REGION only — they are normalised away against the published
// regional total, so a "100" in Europe and a "100" in Oceania are not comparable.
// `lo2`/`la2` make a kernel a river reach rather than a blob.
interface Centre { n: string; lo: number; la: number; lo2?: number; la2?: number; r: number; w0: number; w1: number }

const CENTRES: Centre[] = [
  // ---- East Asia
  { n: 'North China plain', lo: 115, la: 35.5, r: 3.2, w0: 100, w1: 88 },
  { n: 'Yellow River', lo: 110, la: 37.5, lo2: 118, la2: 37.5, r: 1.4, w0: 40, w1: 30 },
  { n: 'Yangtze delta', lo: 120, la: 31.3, r: 2.2, w0: 62, w1: 100 },
  { n: 'Yangtze', lo: 106, la: 30, lo2: 120, la2: 31.5, r: 1.2, w0: 30, w1: 42 },
  { n: 'Sichuan basin', lo: 105, la: 30.4, r: 1.9, w0: 36, w1: 46 },
  { n: 'Pearl River delta', lo: 113.3, la: 23.2, r: 1.6, w0: 16, w1: 72 },
  { n: 'Middle Yangtze', lo: 113, la: 30, r: 2.3, w0: 34, w1: 48 },
  { n: 'Wei valley', lo: 109, la: 34.3, r: 1.4, w0: 30, w1: 18 },
  { n: 'Japan', lo: 137, la: 35.5, r: 2.4, w0: 26, w1: 68 },
  { n: 'Korea', lo: 127.5, la: 36.8, r: 1.7, w0: 15, w1: 36 },
  { n: 'Manchuria', lo: 125, la: 44, r: 3, w0: 4, w1: 34 },
  { n: 'Yunnan', lo: 103, la: 25, r: 2.4, w0: 8, w1: 18 },
  { n: 'Taiwan', lo: 121, la: 23.8, r: 0.9, w0: 2, w1: 12 },
  // ---- South Asia
  { n: 'Gangetic plain', lo: 79, la: 27.2, lo2: 87, la2: 25, r: 2.2, w0: 100, w1: 100 },
  { n: 'Bengal delta', lo: 89.5, la: 23.6, r: 1.9, w0: 68, w1: 96 },
  { n: 'Indus valley', lo: 73, la: 32, lo2: 68.5, la2: 25.5, r: 1.5, w0: 46, w1: 58 },
  { n: 'Deccan', lo: 76, la: 18, r: 3, w0: 34, w1: 46 },
  { n: 'Tamil country', lo: 79, la: 11.5, r: 1.9, w0: 34, w1: 40 },
  { n: 'Gujarat', lo: 72.3, la: 22.3, r: 1.6, w0: 20, w1: 30 },
  { n: 'Malabar', lo: 76, la: 10.5, r: 1.3, w0: 16, w1: 20 },
  { n: 'Sri Lanka', lo: 80.7, la: 7.6, r: 1.1, w0: 10, w1: 12 },
  { n: 'Terai', lo: 85, la: 27, r: 1.4, w0: 8, w1: 12 },
  // ---- Southeast Asia
  { n: 'Java', lo: 110, la: -7.2, r: 2.2, w0: 46, w1: 100 },
  { n: 'Red River delta', lo: 105.8, la: 20.8, r: 1.3, w0: 36, w1: 46 },
  { n: 'Mekong delta', lo: 106, la: 10.4, r: 1.3, w0: 15, w1: 46 },
  { n: 'Chao Phraya', lo: 100.4, la: 15, r: 1.8, w0: 21, w1: 40 },
  { n: 'Irrawaddy', lo: 96, la: 19, r: 2.2, w0: 21, w1: 30 },
  { n: 'Luzon & Visayas', lo: 122, la: 13, r: 2, w0: 15, w1: 46 },
  { n: 'Sumatra', lo: 101, la: 0, r: 3, w0: 10, w1: 26 },
  { n: 'Malaya', lo: 102, la: 4, r: 1.4, w0: 6, w1: 18 },
  { n: 'Borneo & Sulawesi', lo: 117, la: -1, r: 3.4, w0: 5, w1: 12 },
  // ---- Europe
  { n: 'Po valley', lo: 10, la: 45.2, r: 1.6, w0: 46, w1: 44 },
  { n: 'Central Italy', lo: 12.6, la: 42, r: 1.4, w0: 30, w1: 26 },
  { n: 'Aegean & S Italy', lo: 20, la: 39, r: 2.8, w0: 36, w1: 24 },
  { n: 'Iberia', lo: -4, la: 39.5, r: 3.2, w0: 30, w1: 42 },
  { n: 'Paris basin', lo: 2.3, la: 48.5, r: 2.3, w0: 30, w1: 56 },
  { n: 'Rhine & Low Countries', lo: 7.5, la: 47, lo2: 4.5, la2: 52, r: 1.5, w0: 26, w1: 82 },
  { n: 'England', lo: -1.4, la: 52.3, r: 1.8, w0: 15, w1: 76 },
  { n: 'Central Germany', lo: 11, la: 51, r: 2.3, w0: 15, w1: 54 },
  { n: 'Danube basin', lo: 22, la: 46, r: 2.8, w0: 18, w1: 34 },
  { n: 'Vistula plain', lo: 20, la: 52, r: 2.4, w0: 12, w1: 40 },
  { n: 'Dnipro & Ukraine', lo: 32, la: 49.5, r: 2.8, w0: 12, w1: 40 },
  { n: 'Volga-Oka', lo: 40, la: 55.5, r: 3.2, w0: 8, w1: 46 },
  { n: 'Volga', lo: 44, la: 48, lo2: 48, la2: 56, r: 1.4, w0: 5, w1: 18 },
  { n: 'S Scandinavia', lo: 14, la: 58, r: 2.4, w0: 6, w1: 18 },
  { n: 'W Balkans', lo: 19, la: 44, r: 1.9, w0: 10, w1: 14 },
  { n: 'Urals', lo: 62, la: 56, r: 3.6, w0: 2, w1: 14 },
  { n: 'Trans-Siberian ribbon', lo: 75, la: 55, lo2: 113, la2: 53, r: 2.2, w0: 1, w1: 8 },
  { n: 'Fergana & Tashkent', lo: 69, la: 41, r: 2.2, w0: 11, w1: 18 },
  { n: 'Caucasus', lo: 45, la: 41.5, r: 1.7, w0: 9, w1: 15 },
  // ---- Middle East & North Africa
  { n: 'Nile delta', lo: 31, la: 30.8, r: 1.1, w0: 62, w1: 94 },
  { n: 'Nile valley', lo: 31.2, la: 30, lo2: 32.9, la2: 24, r: 0.55, w0: 100, w1: 82 },
  { n: 'Nubian Nile', lo: 32.9, la: 24, lo2: 32.6, la2: 15.5, r: 0.6, w0: 26, w1: 34 },
  { n: 'Mesopotamia', lo: 44.5, la: 33.5, lo2: 47, la2: 30.5, r: 1.5, w0: 72, w1: 46 },
  { n: 'Levant', lo: 35.5, la: 33, r: 1.4, w0: 42, w1: 46 },
  { n: 'W Anatolia', lo: 29, la: 39.5, r: 2.3, w0: 36, w1: 54 },
  { n: 'E Anatolia', lo: 39, la: 38.5, r: 2.3, w0: 15, w1: 24 },
  { n: 'Iranian plateau', lo: 51, la: 35, r: 2.4, w0: 30, w1: 56 },
  { n: 'Maghreb coast', lo: 1, la: 35.5, r: 3.4, w0: 30, w1: 56 },
  { n: 'Yemen highlands', lo: 44, la: 15, r: 1.4, w0: 16, w1: 22 },
  { n: 'Gulf coast', lo: 50, la: 26.5, r: 1.5, w0: 4, w1: 22 },
  { n: 'Hejaz', lo: 40, la: 21.5, r: 1.5, w0: 7, w1: 12 },
  { n: 'Khorasan', lo: 61, la: 35, r: 2.3, w0: 13, w1: 24 },
  // ---- Sub-Saharan Africa
  { n: 'Nigeria & Sahel farms', lo: 7.5, la: 9.5, r: 2.8, w0: 46, w1: 100 },
  { n: 'Ethiopian highlands', lo: 38.5, la: 9.5, r: 2.4, w0: 40, w1: 62 },
  { n: 'African Great Lakes', lo: 31, la: -2, r: 2.1, w0: 36, w1: 56 },
  { n: 'Congo & Kasai', lo: 22, la: -5, r: 3, w0: 9, w1: 15 },
  { n: 'Guinea coast', lo: -3, la: 7, r: 2.4, w0: 26, w1: 46 },
  { n: 'Niger bend', lo: -2, la: 14, r: 3.2, w0: 20, w1: 26 },
  { n: 'Kenya highlands', lo: 37, la: -1.5, r: 2.2, w0: 20, w1: 40 },
  { n: 'Zambezi plateau', lo: 29, la: -17, r: 2.8, w0: 15, w1: 26 },
  { n: 'Highveld & Cape', lo: 27, la: -27, r: 2.8, w0: 12, w1: 30 },
  { n: 'Madagascar', lo: 47, la: -19, r: 2.2, w0: 8, w1: 18 },
  { n: 'Angolan highlands', lo: 15, la: -11, r: 2.4, w0: 10, w1: 18 },
  { n: 'Chad & Kordofan', lo: 20, la: 12.5, r: 3, w0: 10, w1: 16 },
  // ---- Americas
  { n: 'Basin of Mexico', lo: -99, la: 19.4, r: 1.8, w0: 100, w1: 74 },
  { n: 'Maya lowlands', lo: -90, la: 16, r: 1.7, w0: 46, w1: 30 },
  { n: 'Central Andes', lo: -73, la: -13, r: 2.4, w0: 92, w1: 40 },
  { n: 'Northern Andes', lo: -75.5, la: 4, r: 2.3, w0: 40, w1: 48 },
  { n: 'Caribbean', lo: -74, la: 19, r: 2.4, w0: 20, w1: 26 },
  { n: 'Mississippi woodlands', lo: -88, la: 34, r: 2.8, w0: 12, w1: 54 },
  { n: 'Northeast seaboard', lo: -74.5, la: 40.6, r: 1.9, w0: 5, w1: 92 },
  { n: 'Great Lakes', lo: -85, la: 42, r: 2.8, w0: 5, w1: 70 },
  { n: 'California', lo: -120, la: 36, r: 2.4, w0: 6, w1: 56 },
  { n: 'Texas & the Gulf', lo: -96.5, la: 30.5, r: 2.4, w0: 4, w1: 42 },
  { n: 'Pacific Northwest', lo: -122, la: 47.5, r: 1.9, w0: 3, w1: 26 },
  { n: 'St Lawrence', lo: -75, la: 45.5, r: 2.3, w0: 3, w1: 34 },
  { n: 'São Paulo & Rio', lo: -46, la: -23, r: 2.3, w0: 8, w1: 92 },
  { n: 'Brazilian northeast', lo: -38, la: -9, r: 2.4, w0: 10, w1: 46 },
  { n: 'Río de la Plata', lo: -58.5, la: -34.5, r: 1.9, w0: 5, w1: 42 },
  { n: 'Central Chile', lo: -71, la: -34, r: 1.4, w0: 8, w1: 26 },
  { n: 'Amazonia', lo: -60, la: -4, r: 3, w0: 3, w1: 5 },
  { n: 'Pueblo southwest', lo: -110, la: 35, r: 1.9, w0: 8, w1: 15 },
  { n: 'Great Plains', lo: -100, la: 42, r: 2.8, w0: 5, w1: 15 },
  // ---- Oceania
  { n: 'Southeast Australia', lo: 148, la: -35, r: 2.4, w0: 8, w1: 100 },
  { n: 'New Guinea highlands', lo: 144, la: -6, r: 1.9, w0: 46, w1: 42 },
  { n: 'New Zealand', lo: 174, la: -40, r: 1.9, w0: 8, w1: 36 },
  { n: 'Southwest Australia', lo: 116, la: -32, r: 1.4, w0: 4, w1: 30 },
  { n: 'Queensland coast', lo: 147, la: -21, r: 2.4, w0: 6, w1: 20 },
  { n: 'Australian north', lo: 133, la: -18, r: 5, w0: 11, w1: 4 },
  { n: 'Pacific islands', lo: 178, la: -18, r: 3, w0: 9, w1: 9 },
];

// Physical-geography suppressors. `f` is the multiplier at the centre of the ellipse;
// it relaxes to 1 outward. Deserts, ice, high plateau, closed rainforest.
interface Zone { lo: number; la: number; rx: number; ry: number; f: number }
const ZONES: Zone[] = [
  // `f` is roughly (that zone's real people per km2) / (good farmland's), so the ratios
  // are steep on purpose: the deep Sahara is not "a bit emptier" than the Nile bank, it
  // is three orders of magnitude emptier, and a timid multiplier here is what makes a
  // density map lie by inking a whole desert mid-grey.
  // rx/ry are the HALF-WIDTH of the zone, not a Gaussian sigma — the falloff is
  // flat-topped (see zoneG), so the interior is uniformly dead and the shoulder is short.
  { lo: 10, la: 24, rx: 22, ry: 8, f: 0.006 },      // Sahara
  { lo: -8, la: 22, rx: 8, ry: 5, f: 0.008 },       // Mauritania / western Sahara
  { lo: 46, la: 21, rx: 8, ry: 6, f: 0.004 },       // Arabian / Rub al Khali
  { lo: 71, la: 27, rx: 4, ry: 3, f: 0.45 },        // Thar — arid but heavily farmed
  { lo: 57, la: 32, rx: 6, ry: 3, f: 0.02 },        // Dasht-e Lut / Kavir
  { lo: 61, la: 42, rx: 8, ry: 4, f: 0.04 },        // Karakum / Kyzylkum
  { lo: 85, la: 39.5, rx: 8, ry: 3.5, f: 0.006 },   // Taklamakan / Tarim
  { lo: 105, la: 43, rx: 11, ry: 4, f: 0.012 },     // Gobi
  { lo: 88, la: 33, rx: 9, ry: 3.5, f: 0.02 },      // Tibetan plateau
  { lo: 21, la: -23, rx: 7, ry: 6, f: 0.02 },       // Kalahari / Namib
  { lo: 133, la: -25, rx: 12, ry: 7, f: 0.004 },    // Australian interior
  { lo: -69, la: -22, rx: 3, ry: 7, f: 0.01 },      // Atacama
  { lo: -69, la: -46, rx: 6, ry: 5, f: 0.02 },      // Patagonia
  { lo: -115, la: 39, rx: 6, ry: 6, f: 0.04 },      // Great Basin / Sonora
  { lo: -42, la: 73, rx: 20, ry: 8, f: 0.001 },     // Greenland ice
  { lo: -95, la: 66, rx: 24, ry: 6, f: 0.004 },     // Canadian arctic
  { lo: 100, la: 70, rx: 48, ry: 7, f: 0.004 },     // Siberian arctic
  { lo: -63, la: -4, rx: 10, ry: 6, f: 0.012 },     // Amazon rainforest
  { lo: 20, la: -1, rx: 8, ry: 4.5, f: 0.05 },      // Congo rainforest
  { lo: 132, la: -4, rx: 9, ry: 4, f: 0.12 },       // Maluku / inner New Guinea
  { lo: -112, la: 44, rx: 4, ry: 6, f: 0.06 },      // Rockies
  { lo: -60, la: 3, rx: 6, ry: 3, f: 0.05 },        // Guiana shield
];

// Flat-topped ellipse. A plain Gaussian has shoulders so soft that at half a radius out
// it has already given back two thirds of its suppression — which inked the whole Sahara
// grey. Cubing the radial term gives a zone a real, uniformly dead interior and a short
// shoulder, which is how a desert actually behaves.
const zoneG = (q: number) => Math.exp(-(q * q * q));

// Nearest-seed Voronoi maps every land cell to one of the eight POPDATA regions.
// Seeds sit in empty country too (Siberia, the Sahara, the Canadian shield) so the
// boundaries land in the right place rather than being dragged by the dense kernels.
// Judgement calls baked in here: Siberia and Central Asia count as "europe" (the
// dataset's Europe total matches Europe-including-Russia), Turkey and Iran count as
// "mena", western New Guinea as "southeast-asia", Hawaii as "americas".
const SEEDS: [number, number, string][] = [
  [116, 40, 'east-asia'], [121, 31, 'east-asia'], [104, 31, 'east-asia'], [113, 23, 'east-asia'],
  [87, 44, 'east-asia'], [91, 30, 'east-asia'], [127, 46, 'east-asia'], [139, 36, 'east-asia'],
  [127, 37, 'east-asia'], [107, 48, 'east-asia'], [100, 25, 'east-asia'], [121, 24, 'east-asia'],
  [77, 29, 'south-asia'], [73, 19, 'south-asia'], [88, 23, 'south-asia'], [80, 13, 'south-asia'],
  [67, 25, 'south-asia'], [69, 34, 'south-asia'], [80, 7, 'south-asia'], [85, 28, 'south-asia'], [90, 24, 'south-asia'],
  [100, 14, 'southeast-asia'], [107, -6, 'southeast-asia'], [121, 15, 'southeast-asia'], [106, 21, 'southeast-asia'],
  [104, 1, 'southeast-asia'], [96, 17, 'southeast-asia'], [119, -5, 'southeast-asia'], [99, 3, 'southeast-asia'],
  [114, 0, 'southeast-asia'], [126, -9, 'southeast-asia'], [140, -3, 'southeast-asia'],
  [0, 51, 'europe'], [2, 47, 'europe'], [13, 52, 'europe'], [12, 42, 'europe'], [-4, 40, 'europe'],
  [37, 56, 'europe'], [31, 50, 'europe'], [21, 52, 'europe'], [18, 60, 'europe'], [24, 38, 'europe'],
  [-8, 40, 'europe'], [20, 45, 'europe'], [-19, 65, 'europe'], [33, 68, 'europe'], [45, 62, 'europe'],
  [62, 57, 'europe'], [83, 55, 'europe'], [104, 52, 'europe'], [130, 62, 'europe'], [151, 62, 'europe'],
  [132, 44, 'europe'], [71, 48, 'europe'], [66, 41, 'europe'], [50, 46, 'europe'], [90, 66, 'europe'],
  [31, 30, 'mena'], [44, 33, 'mena'], [51, 36, 'mena'], [47, 25, 'mena'], [33, 39, 'mena'],
  [-8, 33, 'mena'], [3, 36, 'mena'], [14, 31, 'mena'], [33, 17, 'mena'], [44, 15, 'mena'],
  [35, 32, 'mena'], [5, 23, 'mena'], [20, 24, 'mena'], [58, 23, 'mena'], [60, 34, 'mena'], [43, 41, 'mena'],
  [3, 6, 'subsaharan-africa'], [15, -4, 'subsaharan-africa'], [37, -1, 'subsaharan-africa'],
  [39, 9, 'subsaharan-africa'], [28, -26, 'subsaharan-africa'], [-16, 15, 'subsaharan-africa'],
  [13, -9, 'subsaharan-africa'], [47, -19, 'subsaharan-africa'], [31, -18, 'subsaharan-africa'],
  [-6, 13, 'subsaharan-africa'], [12, 12, 'subsaharan-africa'], [45, 2, 'subsaharan-africa'],
  [17, -22, 'subsaharan-africa'], [25, 8, 'subsaharan-africa'],
  [-74, 41, 'americas'], [-88, 42, 'americas'], [-118, 34, 'americas'], [-99, 19, 'americas'],
  [-74, 5, 'americas'], [-77, -12, 'americas'], [-47, -24, 'americas'], [-58, -35, 'americas'],
  [-82, 23, 'americas'], [-150, 62, 'americas'], [-97, 50, 'americas'], [-114, 63, 'americas'],
  [-60, -3, 'americas'], [-35, -8, 'americas'], [-71, -33, 'americas'], [-90, 15, 'americas'],
  [-45, 72, 'americas'], [-158, 21, 'americas'], [-105, 40, 'americas'], [-68, -48, 'americas'],
  [151, -34, 'oceania'], [116, -32, 'oceania'], [134, -24, 'oceania'], [175, -37, 'oceania'],
  [147, -9, 'oceania'], [131, -12, 'oceania'], [178, -18, 'oceania'], [145, -20, 'oceania'],
];

// ---------------------------------------------------------------- helpers
const D2R = Math.PI / 180;
// How much weight the thin, everywhere-people residual carries against the named
// centres. Turn it up and the world looks evenly settled; turn it down and only the
// river valleys exist. 1.0 is the calibration that puts ~half of humanity on a few
// percent of the land, which is what the real distribution does.
const BASE_W = 1;
const smooth = (x: number) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
// how "industrial" a year is: 0 in the agrarian world, 1 by the late 20th century.
const modernity = (y: number) => smooth((y - 1650) / 320);
// how "farmed" a year is: 0 deep in the Palaeolithic, 1 by the late Bronze Age.
// Before farming there are no river-valley cities to concentrate into, so the field
// falls back to raw habitability and people read as thinly spread.
const agrarian = (y: number) => smooth((y + 12000) / 11000);

const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
type RGB = [number, number, number];
function parseRGB(c: string, fb: RGB): RGB {
  if (!c) return fb;
  if (c[0] === '#') {
    const h = c.slice(1);
    if (h.length === 3) return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
    if (h.length >= 6) return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    return fb;
  }
  const m = c.match(/-?[\d.]+/g);
  return m && m.length >= 3 ? [+m[0], +m[1], +m[2]] : fb;
}
const lum = (c: RGB) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// point-to-segment distance in degrees, longitude scaled by cos(lat) so a kernel is
// round on the ground rather than round on the plate.
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number, kx: number) {
  const dx = (bx - ax) * kx, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = 0;
  if (l2 > 1e-9) t = clamp((((px - ax) * kx) * dx + (py - ay) * dy) / l2, 0, 1);
  const ex = (px - (ax + (bx - ax) * t)) * kx, ey = py - (ay + (by - ay) * t);
  return Math.sqrt(ex * ex + ey * ey);
}

// ---------------------------------------------------------------- land mask
// One high-resolution raster of present-day land (4 px per degree), built once from the
// 1994 border geometry and box-downsampled to whatever grid the reader asks for. Coasts
// come out as partial coverage, which is what we want — a coastal cell is half land.
const MPD = 4, MASK_W = 360 * MPD, MASK_H = 145 * MPD;
let MASK: Uint8Array | null = null;
function buildMask(): Uint8Array | null {
  if (MASK) return MASK;
  const geo = geoExact(1994); if (!geo || !geo.length) return null;
  const c = document.createElement('canvas'); c.width = MASK_W; c.height = MASK_H;
  const x = c.getContext('2d', { willReadFrequently: true }); if (!x) return null;
  x.fillStyle = '#fff';
  const px = (lo: number) => (lo + 180) * MPD, py = (la: number) => (85 - la) * MPD;
  x.beginPath();
  for (const f of geo) for (const r of f.rings) {
    x.moveTo(px(r[0]), py(r[1]));
    for (let i = 2; i < r.length; i += 2) x.lineTo(px(r[i]), py(r[i + 1]));
    x.closePath();
  }
  x.fill();
  const d = x.getImageData(0, 0, MASK_W, MASK_H).data;
  const m = new Uint8Array(MASK_W * MASK_H);
  for (let i = 0, j = 3; i < m.length; i++, j += 4) m[i] = d[j];
  return MASK = m;
}

// ---------------------------------------------------------------- the field
// Everything is computed once on a FIXED 0.5-degree lattice and then box-summed into
// whatever cell size the reader picked. That matters more than it looks: sampling a
// kernel at the centre of a 2-degree cell throws away most of a narrow one — the Nile
// reach is 0.55 degrees wide — and because each region is normalised to a fixed total,
// every person the Nile loses gets handed to the Sahara. Integrating on a fine lattice
// keeps narrow valleys intact and makes Coarse/Medium/Fine show the SAME totals.
const FINE = 0.5;
interface Field {
  nx: number; ny: number;
  lf: Float32Array; reg: Int8Array;
  B: Float32Array; K0: Float32Array; K1: Float32Array;
  SB: Float64Array; SK0: Float64Array; SK1: Float64Array;
}
let FIELD: Field | null = null;

function buildField(): Field | null {
  if (FIELD) return FIELD;
  const mask = buildMask(); if (!mask || !POPS) return null;
  const nx = Math.round(360 / FINE), ny = Math.round(145 / FINE), n = nx * ny;
  const blk = Math.round(FINE * MPD);
  const lf = new Float32Array(n), reg = new Int8Array(n).fill(-1);
  const B = new Float32Array(n), K0 = new Float32Array(n), K1 = new Float32Array(n);
  const clim = new Float32Array(n);

  const rIndex: Record<string, number> = {};
  POPS.regions.forEach((r: any, i: number) => { rIndex[r.id] = i; });
  const seeds = SEEDS.map(s => [s[0], s[1], rIndex[s[2]] ?? -1] as [number, number, number]).filter(s => s[2] >= 0);

  // ---- land fraction + latitude climate, and region on a coarse 2-degree Voronoi
  // that the fine cells inherit (region borders do not need half-degree precision).
  const RS = 4;                                   // 4 fine cells = 2 degrees
  const rnx = Math.ceil(nx / RS), rny = Math.ceil(ny / RS);
  const rgC = new Int8Array(rnx * rny).fill(-1);
  for (let ry = 0; ry < rny; ry++) {
    const la = 85 - (ry + 0.5) * FINE * RS, kx = Math.max(Math.cos(la * D2R), 0.04);
    for (let rx = 0; rx < rnx; rx++) {
      const lo = -180 + (rx + 0.5) * FINE * RS;
      let best = 1e9, br = -1;
      for (const s of seeds) {
        let dl = lo - s[0]; if (dl > 180) dl -= 360; else if (dl < -180) dl += 360;
        const d = (dl * kx) ** 2 + (la - s[1]) ** 2;
        if (d < best) { best = d; br = s[2]; }
      }
      rgC[ry * rnx + rx] = br;
    }
  }

  for (let iy = 0; iy < ny; iy++) {
    const la = 85 - (iy + 0.5) * FINE;
    const al = Math.abs(la);
    const cold = al > 45 ? Math.exp(-(((al - 45) / 13) ** 2)) : 1;
    const y0 = iy * blk;
    for (let ix = 0; ix < nx; ix++) {
      const i = iy * nx + ix;
      let acc = 0, cnt = 0;
      const x0 = ix * blk;
      for (let yy = y0; yy < y0 + blk && yy < MASK_H; yy++) {
        const row = yy * MASK_W;
        for (let xx = x0; xx < x0 + blk && xx < MASK_W; xx++) { acc += mask[row + xx]; cnt++; }
      }
      const f = cnt ? acc / (cnt * 255) : 0;
      if (f < 0.02) continue;
      lf[i] = f;
      clim[i] = cold;
      reg[i] = rgC[((iy / RS) | 0) * rnx + ((ix / RS) | 0)];
    }
  }

  // ---- climate suppressors, zone-outer over their own bounding boxes
  for (const z of ZONES) {
    const laLo = z.la - z.ry * 2, laHi = z.la + z.ry * 2;
    const iy0 = Math.max(0, Math.floor((85 - laHi) / FINE)), iy1 = Math.min(ny - 1, Math.ceil((85 - laLo) / FINE));
    const ix0 = Math.floor((z.lo - z.rx * 2 + 180) / FINE), ix1 = Math.ceil((z.lo + z.rx * 2 + 180) / FINE);
    for (let iy = iy0; iy <= iy1; iy++) {
      const la = 85 - (iy + 0.5) * FINE;
      for (let jx = ix0; jx <= ix1; jx++) {
        const ix = ((jx % nx) + nx) % nx, i = iy * nx + ix;
        if (!lf[i]) continue;
        const lo = -180 + (ix + 0.5) * FINE;
        let dl = lo - z.lo; if (dl > 180) dl -= 360; else if (dl < -180) dl += 360;
        clim[i] *= 1 - (1 - z.f) * zoneG((dl / z.rx) ** 2 + ((la - z.la) / z.ry) ** 2);
      }
    }
  }
  for (let iy = 0; iy < ny; iy++) {
    const kx = Math.max(Math.cos((85 - (iy + 0.5) * FINE) * D2R), 0.04);
    for (let ix = 0; ix < nx; ix++) { const i = iy * nx + ix; if (lf[i]) B[i] = lf[i] * kx * clim[i] * BASE_W; }
  }

  // ---- population centres, kernel-outer over their own bounding boxes
  for (const c of CENTRES) {
    const la2 = c.la2 ?? c.la, lo2 = c.lo2 ?? c.lo;
    const kx = Math.max(Math.cos(((c.la + la2) / 2) * D2R), 0.05);
    const reach = c.r * 3.2, loPad = reach / kx;
    const laLo = Math.min(c.la, la2) - reach, laHi = Math.max(c.la, la2) + reach;
    const loLo = Math.min(c.lo, lo2) - loPad, loHi = Math.max(c.lo, lo2) + loPad;
    const iy0 = Math.max(0, Math.floor((85 - laHi) / FINE)), iy1 = Math.min(ny - 1, Math.ceil((85 - laLo) / FINE));
    const ix0 = Math.floor((loLo + 180) / FINE), ix1 = Math.ceil((loHi + 180) / FINE);
    for (let iy = iy0; iy <= iy1; iy++) {
      const la = 85 - (iy + 0.5) * FINE;
      for (let jx = ix0; jx <= ix1; jx++) {
        const ix = ((jx % nx) + nx) % nx, i = iy * nx + ix;
        if (!lf[i]) continue;
        const lo = -180 + (ix + 0.5) * FINE;
        let dlo = lo - c.lo; if (dlo > 180) dlo -= 360; else if (dlo < -180) dlo += 360;
        const g = Math.exp(-((segDist(c.lo + dlo, la, c.lo, c.la, lo2, la2, kx) / c.r) ** 2));
        if (g < 0.004) continue;
        // A centre keeps its full weight at its core whatever the climate — that is the
        // whole point of the Nile — but its TAIL is damped by the local climate, so a
        // heavy kernel cannot smear a city's worth of people across the next desert.
        const kc = clim[i] + (1 - clim[i]) * g;
        K0[i] += c.w0 * g * lf[i] * kc;
        K1[i] += c.w1 * g * lf[i] * kc;
      }
    }
  }

  // ---- regional sums, taken on the fine lattice so every detail level agrees
  const SB = new Float64Array(8), SK0 = new Float64Array(8), SK1 = new Float64Array(8);
  for (let i = 0; i < n; i++) {
    const r = reg[i]; if (r < 0 || !lf[i]) continue;
    SB[r] += B[i]; SK0[r] += K0[i]; SK1[r] += K1[i];
  }
  return FIELD = { nx, ny, lf, reg, B, K0, K1, SB, SK0, SK1 };
}

// ---------------------------------------------------------------- display grids
interface Grid {
  step: number; nx: number; ny: number;
  reg: Int8Array;
  B: Float32Array; K0: Float32Array; K1: Float32Array;
  cells: Int32Array;       // grid indices worth drawing
  area: Float32Array;      // real land area weight per drawn cell
  dens: Float64Array;      // scratch: people in that cell, this frame
  SB: Float64Array; SK0: Float64Array; SK1: Float64Array;
}
const GRIDS: Record<number, Grid> = {};

function buildGrid(step: number): Grid | null {
  if (GRIDS[step]) return GRIDS[step];
  const F = buildField(); if (!F) return null;
  const k = Math.round(step / FINE);
  const nx = Math.round(360 / step), ny = Math.ceil(145 / step), n = nx * ny;
  const reg = new Int8Array(n).fill(-1);
  const B = new Float32Array(n), K0 = new Float32Array(n), K1 = new Float32Array(n);
  const lfSum = new Float32Array(n);
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const i = iy * nx + ix;
      let b = 0, k0 = 0, k1 = 0, lfs = 0, bestReg = -1, bestLf = -1;
      for (let fy = iy * k; fy < (iy + 1) * k && fy < F.ny; fy++) {
        for (let fx = ix * k; fx < (ix + 1) * k && fx < F.nx; fx++) {
          const j = fy * F.nx + fx;
          if (!F.lf[j]) continue;
          b += F.B[j]; k0 += F.K0[j]; k1 += F.K1[j]; lfs += F.lf[j];
          if (F.lf[j] > bestLf) { bestLf = F.lf[j]; bestReg = F.reg[j]; }
        }
      }
      if (bestReg < 0) continue;
      reg[i] = bestReg; B[i] = b; K0[i] = k0; K1[i] = k1; lfSum[i] = lfs;
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < n; i++) if (reg[i] >= 0) idx.push(i);
  const cells = Int32Array.from(idx);
  const area = new Float32Array(cells.length);
  for (let q = 0; q < cells.length; q++) {
    const i = cells[q];
    const la = 85 - (Math.floor(i / nx) + 0.5) * step;
    area[q] = lfSum[i] * Math.max(Math.cos(la * D2R), 0.04);
  }
  return GRIDS[step] = {
    step, nx, ny, reg, B, K0, K1, cells, area,
    dens: new Float64Array(cells.length), SB: F.SB, SK0: F.SK0, SK1: F.SK1,
  };
}

// ---------------------------------------------------------------- the heat
// "Habitation map could look better. The squares are not good enough. Maybe
// heatmap?" (owner, 11. 12. 2026). So the default drawing is a smooth density
// field — the SAME numbers as the grid, shown as people per km² of land:
//
//   1. people per 0.5° lattice cell, straight off the field (data × model);
//   2. summed onto the heat lattice (0.5° for Fine, 1° otherwise) — the
//      reduced resolution, so a phone scrubbing at 60fps does ~50k cells;
//   3. a NORMALISED gaussian blur — blur(people) / blur(land area) — so a
//      coast is not dragged down by the empty sea next to it, and nothing
//      leaks out to sea; the land clip then masks the rest;
//   4. log10 density through a perceptual ramp in OKLab, land → society ochre
//      → ink-ward ochre, which runs light-to-dark on the light plate and
//      dark-to-light on the dark one. t = 0 IS the land colour.
// Cached per (year, detail, theme); the land-area blur per (detail).
const KM_DEG = 111.32;                                  // km per degree at the equator
// The low end sits at 0.2/km², not 0.02: from 0.02 most of the inhabited land
// fell in the mid browns and Siberia read as busy as the Deccan's edge.
const HEAT_LO = Math.log10(0.2), HEAT_HI = Math.log10(1000);   // people per km², the ramp's ends
interface HeatGrid { r: number; nx: number; ny: number; fl: Int32Array; fh: Int32Array; area: Float32Array }
const HEATG: Record<number, HeatGrid> = {};
function heatGrid(r: number): HeatGrid | null {
  if (HEATG[r]) return HEATG[r];
  const F = buildField(); if (!F) return null;
  const nx = Math.ceil(F.nx / r), ny = Math.ceil(F.ny / r);
  const fl: number[] = [], fh: number[] = [];
  const area = new Float32Array(nx * ny), cell = (KM_DEG * FINE) ** 2;
  for (let iy = 0; iy < F.ny; iy++) {
    const kx = Math.max(Math.cos((85 - (iy + 0.5) * FINE) * D2R), 0.04);
    for (let ix = 0; ix < F.nx; ix++) {
      const i = iy * F.nx + ix; if (!F.lf[i] || F.reg[i] < 0) continue;
      const h = ((iy / r) | 0) * nx + ((ix / r) | 0);
      fl.push(i); fh.push(h); area[h] += F.lf[i] * kx * cell;
    }
  }
  return HEATG[r] = { r, nx, ny, fl: Int32Array.from(fl), fh: Int32Array.from(fh), area };
}
function gaussW(sig: number) {
  const R = Math.max(1, Math.ceil(sig * 2.5)), w = new Float32Array(2 * R + 1);
  let t = 0; for (let k = -R; k <= R; k++) { w[k + R] = Math.exp(-(k * k) / (2 * sig * sig)); t += w[k + R]; }
  for (let k = 0; k < w.length; k++) w[k] /= t;
  return w;
}
/** Separable gaussian: longitude wraps, latitude clamps. */
function blur(src: Float32Array, dst: Float32Array, tmp: Float32Array, nx: number, ny: number, w: Float32Array) {
  const R = (w.length - 1) >> 1;
  for (let y = 0; y < ny; y++) {
    const row = y * nx;
    for (let x = 0; x < nx; x++) {
      let a = 0;
      for (let k = -R; k <= R; k++) { let xx = x + k; if (xx < 0) xx += nx; else if (xx >= nx) xx -= nx; a += src[row + xx] * w[k + R]; }
      tmp[row + x] = a;
    }
  }
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      let a = 0;
      for (let k = -R; k <= R; k++) { const yy = y + k < 0 ? 0 : y + k >= ny ? ny - 1 : y + k; a += tmp[yy * nx + x] * w[k + R]; }
      dst[y * nx + x] = a;
    }
  }
}
const AREA_BLUR: Record<string, Float32Array> = {};
const HEAT_CACHE = new Map<string, { cv: HTMLCanvasElement; D: Float32Array; S?: Float32Array; r: number; nx: number; ny: number }>();
let HP: Float32Array | null = null, HPB: Float32Array | null = null, HTMP: Float32Array | null = null;

// OKLab, for a ramp whose steps look like steps
const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const unlin = (c: number) => clamp(Math.round((c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255), 0, 255);
function oklab(c: RGB): RGB {
  const r = lin(c[0]), g = lin(c[1]), b = lin(c[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
function unoklab(c: RGB): RGB {
  const l = (c[0] + 0.3963377774 * c[1] + 0.2158037573 * c[2]) ** 3;
  const m = (c[0] - 0.1055613458 * c[1] - 0.0638541728 * c[2]) ** 3;
  const s = (c[0] - 0.0894841775 * c[1] - 1.2914855480 * c[2]) ** 3;
  return [unlin(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), unlin(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), unlin(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)];
}
let LUT: Uint8ClampedArray | null = null, LUT_SIG = '';
/** 256 steps: land (t 0) → ochre (t .5) → 72% of the way from ochre to ink (t 1). */
function heatLut(land: RGB, ochre: RGB, ink: RGB): Uint8ClampedArray {
  const sig = land.join() + ochre.join() + ink.join();
  if (LUT && sig === LUT_SIG) return LUT;
  const A = oklab(land), B = oklab(ochre), I = oklab(ink);
  const C = mix(B, I, 0.72);
  const out = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255, c = unoklab(t < 0.5 ? mix(A, B, t / 0.5) : mix(B, C, (t - 0.5) / 0.5));
    out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2];
  }
  LUT_SIG = sig; HEAT_CACHE.clear();
  return LUT = out;
}
/** the legend's right margin: clear of the map controls in that corner (mapnav.css) */
const LEGEND_R = 58;
const heatT = (d: number) => clamp((Math.log10(Math.max(d, 1e-9)) - HEAT_LO) / (HEAT_HI - HEAT_LO), 0, 1);

/** The density raster at a fractional slice index, cached: this view's heat and
 *  the Map's Habitation layer (Pop.heatLayer) draw the same pixels. INV is set by the caller. */
function heatRaster(IX: number, r: number, sig: number, a: number, m: number, lut: Uint8ClampedArray) {
  const key = `${IX.toFixed(3)}|${r}|${sig.toFixed(2)}|${LUT_SIG}`;
  let hit = HEAT_CACHE.get(key);
  const F = FIELD, hg = heatGrid(r);
  if (!hit && F && hg) {
    const n = hg.nx * hg.ny, w = gaussW(sig);
    if (!HP || HP.length < n) { HP = new Float32Array(208800); HPB = new Float32Array(208800); HTMP = new Float32Array(208800); }
    const P = HP.subarray(0, n), PB = HPB!.subarray(0, n), TMP = HTMP!.subarray(0, n);
    P.fill(0);
    for (let q = 0; q < hg.fl.length; q++) {
      const i = hg.fl[q];
      P[hg.fh[q]] += (F.B[i] + a * (F.K0[i] * (1 - m) + F.K1[i] * m)) * INV[F.reg[i]];
    }
    blur(P, PB, TMP, hg.nx, hg.ny, w);
    const ak = `${r}|${sig.toFixed(2)}`;
    let AB = AREA_BLUR[ak];
    if (!AB) { AB = AREA_BLUR[ak] = new Float32Array(n); blur(hg.area, AB, new Float32Array(n), hg.nx, hg.ny, w); }
    const cvh = document.createElement('canvas'); cvh.width = hg.nx; cvh.height = hg.ny;
    const hx = cvh.getContext('2d')!;
    const img = hx.createImageData(hg.nx, hg.ny), px = img.data;
    const D = new Float32Array(n);
    const amin = (KM_DEG * FINE * r) ** 2 * 0.004;
    for (let h = 0; h < n; h++) {
      const A = AB[h]; if (A < amin) continue;
      const d = D[h] = PB[h] / A * 1e6;              // people per km² of land
      const li = ((heatT(d) * 255) | 0) * 3, j = h * 4;
      px[j] = lut[li]; px[j + 1] = lut[li + 1]; px[j + 2] = lut[li + 2]; px[j + 3] = 255;
    }
    hx.putImageData(img, 0, 0);
    hit = { cv: cvh, D, r, nx: hg.nx, ny: hg.ny };
    HEAT_CACHE.set(key, hit);
    while (HEAT_CACHE.size > 10) HEAT_CACHE.delete(HEAT_CACHE.keys().next().value as string);
  }
  return hit || null;
}

// ---------------------------------------------------------------- the map's surface
// "Fix the spottiness" (owner, 12. 12. 2026). The heat above is the model as it is:
// 101 point kernels over a thin residual, so on the Map's colony Africa and the
// Americas read as polka dots — each centre a round island, nothing between them.
// The Map's Habitation layer draws a SURFACE made from the same numbers instead:
//   1. log10 of the density (people per km²), so a blur averages ORDERS OF MAGNITUDE:
//      the valley between two centres rises toward them instead of staying at the
//      residual, and neighbouring kernels merge into one landscape;
//   2. a normalised gaussian on the GROUND — sigma SURF_SIG degrees of latitude, the
//      longitude sigma widened by 1/cos(lat) so the kernel is round in km, not on the
//      plate — weighted by land fraction, so the sea neither drags a coast down nor
//      counts as people. It also reaches a little way out to sea, so the colour runs
//      to the vector coast clip instead of fading inside the last 1° cell;
//   3. a share (SURF_RAW) of the unsmoothed field laid back on, so the Nile, the
//      Ganges and the delta cores still stand out of their plains;
//   4. each region rescaled so its people add back up to the published total — by a
//      factor that is itself blurred across the region borders, so no seam shows.
// The Population view keeps the raw heat; this is only how the Map shows it.
const SURF_SIG = 2.6, SURF_RAW = 0.4, SURF_MIN = 0.02;
interface Half { nx: number; ny: number; a: Float32Array; b: Float32Array; t: Float32Array; rows: Float32Array[]; col: Float32Array }
interface Surf { n: number; w: Float32Array; reg: Int8Array; den: Float32Array; regB: Float32Array[]; rows: Float32Array[]; col: Float32Array; tmp: Float32Array; num: Float32Array; half: Half }
/* THE PER-YEAR BLUR AT HALF RESOLUTION (12. 12. 2026: a year step with Habitation on
   cost ~27 ms, ~8 of them this blur). The surface is a σ = 2.6° gaussian of a 1° grid:
   far wider than a cell, so it is taken on a 2° grid (2 × 2 means) with half the σ and
   read back bilinearly. The 2 × 2 mean and the bilinear read widen the kernel by about
   one cell in variance, so σ is taken that much smaller (√(σ² − 1)): the result matches
   the full-resolution blur to well under a contour's width. The land weights' blur (den)
   goes the same way, so the two still divide cleanly at the coasts. */
function halfOf(nx: number, ny: number, deg: number): Half {
  const hx = Math.ceil(nx / 2), hy = Math.ceil(ny / 2), sig = Math.sqrt(SURF_SIG * SURF_SIG / (deg * deg) - 1) / 2;
  const rows: Float32Array[] = [];
  for (let y = 0; y < hy; y++) rows.push(gaussW(sig / Math.max(Math.cos((85 - (2 * y + 1) * deg) * D2R), 0.3)));
  const n = hx * hy;
  return { nx: hx, ny: hy, a: new Float32Array(n), b: new Float32Array(n), t: new Float32Array(n), rows, col: gaussW(sig) };
}
/** blurGround of `src` (nx × ny) taken on the half grid, read back bilinearly into `dst`. */
function blurHalf(src: Float32Array, dst: Float32Array, nx: number, ny: number, H: Half) {
  const { a, b, t } = H, hx = H.nx, hy = H.ny;
  a.fill(0);
  for (let y = 0; y < ny; y++) {
    const r = (y >> 1) * hx, row = y * nx;
    for (let x = 0; x < nx; x++) a[r + (x >> 1)] += src[row + x];
  }
  // a short last row or column holds fewer cells: a mean, not a sum
  for (let y = 0; y < hy; y++) {
    const cy = Math.min(2, ny - 2 * y);
    for (let x = 0; x < hx; x++) a[y * hx + x] /= cy * Math.min(2, nx - 2 * x);
  }
  blurGround(a, b, t, hx, hy, H.rows, H.col);
  for (let y = 0; y < ny; y++) {
    const fy = (y + 0.5) / 2 - 0.5, j0 = Math.max(0, Math.floor(fy)), j1 = Math.min(hy - 1, j0 + 1), ty = Math.max(0, Math.min(1, fy - j0));
    const r0 = j0 * hx, r1 = j1 * hx, row = y * nx;
    for (let x = 0; x < nx; x++) {
      const fx = (x + 0.5) / 2 - 0.5, i0f = Math.floor(fx), tx = fx - i0f;
      const i0 = i0f < 0 ? hx - 1 : i0f, i1 = i0f + 1 >= hx ? 0 : i0f + 1;      // longitude wraps
      dst[row + x] = (b[r0 + i0] * (1 - tx) + b[r0 + i1] * tx) * (1 - ty) + (b[r1 + i0] * (1 - tx) + b[r1 + i1] * tx) * ty;
    }
  }
}
let SURF: Surf | null = null;
/** Separable gaussian per row (longitude wraps, latitude clamps), row y using rows[y]. */
function blurGround(src: Float32Array, dst: Float32Array, tmp: Float32Array, nx: number, ny: number, rows: Float32Array[], col: Float32Array) {
  for (let y = 0; y < ny; y++) {
    const w = rows[y], R = (w.length - 1) >> 1, row = y * nx;
    for (let x = 0; x < nx; x++) {
      let a = 0;
      for (let k = -R; k <= R; k++) { let xx = x + k; if (xx < 0) xx += nx; else if (xx >= nx) xx -= nx; a += src[row + xx] * w[k + R]; }
      tmp[row + x] = a;
    }
  }
  const R = (col.length - 1) >> 1;
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      let a = 0;
      for (let k = -R; k <= R; k++) { const yy = y + k < 0 ? 0 : y + k >= ny ? ny - 1 : y + k; a += tmp[yy * nx + x] * col[k + R]; }
      dst[y * nx + x] = a;
    }
  }
}
/** The land weights, their blur and each region's blurred share: year-independent, once. */
function surfBase(D: Float32Array, nx: number, ny: number, deg: number, r: number): Surf | null {
  if (SURF && SURF.n === nx * ny) return SURF;
  const F = FIELD, hg = heatGrid(r); if (!F || !hg) return null;
  const n = nx * ny, w = new Float32Array(n), reg = new Int8Array(n).fill(-1);
  for (let q = 0; q < hg.fl.length; q++) reg[hg.fh[q]] = F.reg[hg.fl[q]];
  for (let h = 0; h < n; h++) {
    if (!(D[h] > 0)) continue;
    const la = 85 - (((h / nx) | 0) + 0.5) * deg, kx = Math.max(Math.cos(la * D2R), 0.04);
    w[h] = Math.min(1, hg.area[h] / ((KM_DEG * deg) ** 2 * kx));
  }
  const rows: Float32Array[] = [];
  for (let y = 0; y < ny; y++) rows.push(gaussW(SURF_SIG / deg / Math.max(Math.cos((85 - (y + 0.5) * deg) * D2R), 0.3)));
  const col = gaussW(SURF_SIG / deg), tmp = new Float32Array(n), den = new Float32Array(n);
  const half = halfOf(nx, ny, deg);
  blurHalf(w, den, nx, ny, half);
  const regB: Float32Array[] = [], one = new Float32Array(n);
  for (let k = 0; k < 8; k++) {
    one.fill(0);
    for (let h = 0; h < n; h++) if (reg[h] === k) one[h] = w[h];
    const b = new Float32Array(n); blurGround(one, b, tmp, nx, ny, rows, col); regB.push(b);
  }
  return SURF = { n, w, reg, den, regB, rows, col, tmp, num: new Float32Array(n), half };
}
const SURF_LF = new Float32Array(8), SURF_P = new Float64Array(8), SURF_S = new Float64Array(8);
/** The smoothed surface for one heat raster (people per km², defined a little way out to sea). */
function surface(D: Float32Array, nx: number, ny: number, deg: number, r: number): Float32Array | null {
  const B = surfBase(D, nx, ny, deg, r), hg = heatGrid(r); if (!B || !hg) return null;
  const { n, w, reg, den, num } = B, L = new Float32Array(n), out = new Float32Array(n);
  for (let h = 0; h < n; h++) num[h] = w[h] ? w[h] * Math.log10(Math.max(D[h], SURF_MIN)) : 0;
  blurHalf(num, L, nx, ny, B.half);
  SURF_P.fill(0); SURF_S.fill(0);
  for (let h = 0; h < n; h++) {
    const dn = den[h]; if (dn < 1e-3) { L[h] = NaN; continue; }
    let v = L[h] / dn;
    if (D[h] > 0) v += SURF_RAW * (Math.log10(Math.max(D[h], SURF_MIN)) - v);
    L[h] = v;
    const k = reg[h];
    if (k >= 0 && D[h] > 0) { SURF_P[k] += D[h] * hg.area[h]; SURF_S[k] += 10 ** v * hg.area[h]; }
  }
  for (let k = 0; k < 8; k++) SURF_LF[k] = SURF_S[k] > 0 ? Math.log10(SURF_P[k] / SURF_S[k]) : 0;
  for (let h = 0; h < n; h++) {
    const v = L[h]; if (v !== v) continue;
    let c = 0; for (let k = 0; k < 8; k++) c += SURF_LF[k] * B.regB[k][h];
    out[h] = 10 ** (v + c / den[h]);
  }
  return out;
}

// ---------------------------------------------------------------- the view
const NB = 32;                       // colour buckets, so playback is not a fillStyle storm
// Per-frame scratch, hoisted: a 60fps scrub should not hand the GC 200 objects a second.
const POPV = new Float64Array(8), INV = new Float64Array(8);
const HIST = new Float64Array(64), HAREA = new Float64Array(64);
let CREG: Int8Array | null = null;                       // region of each centre, fixed
const CMASS = new Float64Array(CENTRES.length);
const CORDER = new Int32Array(CENTRES.length);
const bucketIdx: Int32Array[] = [];
const bucketLen = new Int32Array(NB);

export const Pop = {
  cv: null as unknown as HTMLCanvasElement,
  H: 440,
  ix: 13,
  step: 2,
  /** 'heat' (default): the smooth density field. 'plate': the cell grid, which
   *  shows the resolution of the claim. Same numbers in both. */
  style: 'heat' as 'heat' | 'plate',
  /** zoom and pan — the camera every flat Map mode shares (mapnav.ts) */
  cam: new PlateCam('pop'),
  nav: null as MapNav | null,
  /** the slice index the field is DRAWN at: eases to `ix` across a jump */
  _shown: -1, _tw: 0,
  _heat: null as null | { D: Float32Array; r: number; nx: number; ny: number },
  names: true,
  playing: null as any,
  _init: false,
  _path: null as Path2D | null, _pg: null as any[] | null,
  _wantYear: null as number | null,
  proj: { ox: 0, oy: 0, mw: 1, mh: 1 },
  _capAt: 0, _capNamed: true,
  _hover: null as { lo: number; la: number } | null,

  slices(): any[] { return POPS ? POPS.slices : []; },
  year(): number { return this.yearAt(this.ix); },
  yearAt(ix: number): number {
    const S = this.slices(); if (!S.length) return 2025;
    const i0 = clamp(Math.floor(ix), 0, S.length - 1), i1 = clamp(i0 + 1, 0, S.length - 1);
    return S[i0].year + (S[i1].year - S[i0].year) * (ix - i0);
  },
  /** year() in reverse: the fractional slice index whose interpolated year is y,
   *  clamped to the range the data can actually stand in. */
  ixForYear(y: number): number {
    const S = this.slices();
    if (y <= S[0].year) return 0;
    if (y >= S[S.length - 1].year) return S.length - 1;
    let i = 0;
    while (i < S.length - 2 && S[i + 1].year < y) i++;
    const d = S[i + 1].year - S[i].year;
    return d ? i + (y - S[i].year) / d : i;
  },
  /** Adopt the global moment WITHOUT writing back — WorldMap and Horizon's
   *  contract, same name. The slices may not have landed yet (POPDATA loads
   *  late); remember the year and render() applies it on the first frame that
   *  has data, so an arrival before the payload still lands on the moment. */
  syncToYear(y: number) {
    const S = this.slices();
    if (!S.length) { this._wantYear = y; return; }
    this._wantYear = null;
    this.ix = this.ixForYear(y);
  },
  /** The heat field at a year, for the Map's Habitation layer (maplayers.ts): the
   *  same model, ramp and cache as this view at its default detail, in degrees
   *  (x = lon + 180, y = 85 − lat), one pixel per `FINE * r` degrees. */
  heatLayer(year: number): null | { cv: HTMLCanvasElement; D: Float32Array; S: Float32Array; r: number; nx: number; ny: number; deg: number; lut: Uint8ClampedArray } {
    const S = this.slices();
    if (!POPS || !S.length) return null;
    const g = buildGrid(2); if (!g) return null;
    const T = tokens();
    const dark = lum(parseRGB(T.bg, [245, 247, 246])) < 0.4;
    const land = parseRGB(css('--tl-land') || css('--land'), dark ? [30, 42, 44] : [237, 239, 233]);
    const lut = heatLut(land, parseRGB(T.s[3], dark ? [210, 166, 60] : [138, 107, 21]), parseRGB(T.ink, dark ? [222, 230, 228] : [18, 24, 26]));
    const IX = this.ixForYear(year), yr = this.yearAt(IX);
    const i0 = clamp(Math.floor(IX), 0, S.length - 1), i1 = clamp(i0 + 1, 0, S.length - 1), fr = IX - i0;
    const m = modernity(yr), a = agrarian(yr);
    POPS.regions.forEach((rg: any, k: number) => {
      POPV[k] = (S[i0].pop[rg.id] || 0) + ((S[i1].pop[rg.id] || 0) - (S[i0].pop[rg.id] || 0)) * fr;
    });
    for (let r = 0; r < 8; r++) {
      const sm = g.SB[r] + a * (g.SK0[r] * (1 - m) + g.SK1[r] * m);
      INV[r] = sm > 0 ? POPV[r] / sm : 0;
    }
    const hit = heatRaster(IX, 2, 1.2, a, m, lut);
    if (!hit) return null;
    // the Map draws the smoothed surface (§ the map's surface); kept on the cache entry
    const surf = hit.S || (hit.S = surface(hit.D, hit.nx, hit.ny, FINE * hit.r, hit.r) || hit.D);
    return { ...hit, S: surf, deg: FINE * hit.r, lut };
  },
  /** People per km² at a point off the last heatLayer raster — the smoothed surface the
   *  Map draws, when there is one — or null off the land. */
  densityIn(h: { D: Float32Array; S?: Float32Array; nx: number; ny: number; deg: number }, lon: number, lat: number): number | null {
    const x = Math.floor((lon + 180) / h.deg), y = Math.floor((85 - lat) / h.deg);
    if (x < 0 || y < 0 || x >= h.nx || y >= h.ny) return null;
    const p = y * h.nx + x, d = h.D[p];
    return d > 0 ? (h.S ? h.S[p] : d) : null;
  },

  // -------------------------------------------------- DOM (new ids, legacy fallback)
  // Everything is resolved lazily and re-checked until wired, because the shell may
  // mount #popSlider / #popPlay (they live in the shared time rail) after the canvas.
  el(a: string, b: string) { return $<HTMLElement>(a) || $<HTMLElement>(b); },
  _wired: { cv: false, slider: false, sliderEvt: false, play: false, panel: false },
  ensureDom() {
    const w = this._wired;
    if (w.cv && this.cv.isConnected && w.slider && w.play && w.panel) return true;
    if (!w.cv || !this.cv || !this.cv.isConnected) {
      const cv = this.el('#popCanvas', '#cartoCanvas') as HTMLCanvasElement | null;
      if (!cv) return false;
      if (cv !== this.cv) {
        this.cv = cv; this._path = null;
        const dims = () => [cv.clientWidth, cv.clientHeight] as const;
        this.nav = bindMapNav(cv, {
          zoomAt: (sx, sy, f) => { const [w, h] = dims(); if (this.cam.zoomAt(w, h, sx, sy, f)) this.render(); },
          panBy: (dx, dy) => { const [w, h] = dims(); this.cam.panBy(w, h, dx, dy); this.render(); },
          pinchAt: (sx, sy, f, dx, dy) => { const [w, h] = dims(); this.cam.zoomAt(w, h, sx, sy, f); this.cam.panBy(w, h, dx, dy); this.render(); },
          reset: () => { this.cam.reset(); this.render(); },
          // Shift-scroll moves a whole slice, like the rail's ‹ ›
          stepTime: dir => {
            const n = this.slices().length; if (!n) return;
            this.stop(); this.ix = clamp(Math.round(this.ix) + dir, 0, n - 1);
            TimeStore.set(Math.round(this.year()), 'pop'); this.render();
          },
          onGesture: () => { this._hover = null; hideTip(); },
          state: () => ({ k: this.cam.k, lon: this.cam.lon, lat: this.cam.lat, ix: this.ix }),
        }, { onHover: e => this.onMove(e) });
        cv.addEventListener('mouseleave', () => { this._hover = null; hideTip(); });
      }
      w.cv = true;
    }
    if (!w.slider) {
      const sl = this.el('#popSlider', '#cartoSlider') as HTMLInputElement | null;
      if (sl) {
        if (!w.sliderEvt) {
          sl.setAttribute('aria-label', 'Year');
          sl.addEventListener('input', (e: any) => { this.stop(); this.ix = +e.target.value; TimeStore.set(Math.round(this.year()), 'pop'); this.render(); });
          w.sliderEvt = true;
        }
        // The range depends on POPDATA, which may not have landed yet. Do not latch the
        // slider as wired until the slice count is real, or an early render pins max=1
        // and the reader can never scrub past the second slice.
        const S = this.slices();
        if (S.length > 1) {
          sl.min = '0'; sl.max = String(S.length - 1); sl.step = '0.02';
          sl.value = String(this.ix);
          w.slider = true;
        }
      }
    }
    if (!w.play) {
      const pl = this.el('#popPlay', '#cartoPlay');
      if (pl) {
        pl.setAttribute('aria-pressed', 'false');
        pl.addEventListener('click', () => (this.playing ? this.stop() : this.play()));
        w.play = true;
      }
    }
    if (!w.panel) w.panel = this.bindPanel();
    return true;
  },
  // The label text of #popPlay is ours, but only if it is a text button. If the shell
  // ever puts an <svg> in there, leave the icon alone and speak through aria-pressed.
  setPlayLabel(on: boolean) {
    const pl = this.el('#popPlay', '#cartoPlay'); if (!pl) return;
    pl.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (!pl.firstElementChild) pl.textContent = on ? 'Pause' : 'Play';
  },
  /* THE PANEL IS DECLARED, NOT MINTED.
     This used to appendChild() three rows of its own into #popPanel, built from
     `display:flex;gap:6px;align-items:center` and a .note masquerading as a
     field label — which is why Detail, Style and Names sat out of step with
     every declared row above them and in an order no file stated. Lab.tsx
     declares them now, in the two spine groups they belong to (Detail and Style
     under HOW IT IS DRAWN, Names under WHAT IS IN IT), wearing .tl-field-group
     and .tl-seg like every other control in the app.

     What is left here is what genuinely lives here: the STATE. `step`, `style`
     and `names` are this object's, so this object binds the switches and paints
     them — the same division of labour cube.ts has always had. Both helpers are
     null-safe, so the view still boots if a control is ever taken away. */
  bindPanel(): boolean {
    const seg = (sel: string, set: (v: string) => void) => {
      const el = $(sel); if (!el) return false;
      el.querySelectorAll<HTMLElement>('[data-v]').forEach(b => {
        b.addEventListener('click', () => { set(b.dataset.v!); this.paintPanel(); this.render(); });
      });
      return true;
    };
    const ok = seg('#popDetail', v => { this.step = +v; })
      && seg('#popStyle', v => { this.style = v === 'plate' ? 'plate' : 'heat'; });
    const names = $<HTMLInputElement>('#popNames');
    names?.addEventListener('change', () => { this.names = names.checked; this.render(); });
    this.paintPanel();
    return ok;
  },
  /** aria-pressed carries which item of a .tl-seg is live — nothing else does. */
  paintPanel() {
    const mark = (sel: string, value: string) => {
      $(sel)?.querySelectorAll<HTMLElement>('[data-v]')
        .forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === value)));
    };
    mark('#popDetail', String(this.step));
    mark('#popStyle', this.style);
    const names = $<HTMLInputElement>('#popNames'); if (names) names.checked = this.names;
  },

  // Read-only probe: no repaint, so hovering a 15,000-cell field stays free.
  onMove(e: PointerEvent) {
    const r = this.cv.getBoundingClientRect();
    const { ox, oy, mw, mh } = this.proj;
    const kx = r.width / (this.cv.clientWidth || r.width);
    const mx = (e.clientX - r.left) / kx - ox, my = (e.clientY - r.top) / kx - oy;
    if (mx < 0 || my < 0 || mx > mw || my > mh) { this._hover = null; hideTip(); return; }
    this._hover = { lo: mx / mw * 360 - 180, la: 85 - my / mh * 145 };
    const H = this._heat;
    if (this.style === 'heat' && H) {
      const x = clamp(Math.floor((this._hover.lo + 180) / (FINE * H.r)), 0, H.nx - 1);
      const y = clamp(Math.floor((85 - this._hover.la) / (FINE * H.r)), 0, H.ny - 1);
      const d = H.D[y * H.nx + x];
      const rr = regionAt(this._hover.lo, this._hover.la);
      if (!(d > 0) || rr < 0 || !POPS) { hideTip(); return; }
      const per = d >= 100 ? Math.round(d).toLocaleString() : d >= 1 ? d.toFixed(1) : d.toFixed(2);
      showTip(e.clientX, e.clientY,
        `<div class="t">≈ ${per} people per km²</div>` +
        `<div class="m">${fmtDeg(this._hover.la, 'NS')} ${fmtDeg(this._hover.lo, 'EW')} · ${POPS.regions[rr].name}</div>` +
        `<div class="m">modelled, not measured</div>`);
      return;
    }
    const g = GRIDS[this.step];
    if (!g) return;
    const ix = clamp(Math.floor((this._hover.lo + 180) / g.step), 0, g.nx - 1);
    const iy = clamp(Math.floor((85 - this._hover.la) / g.step), 0, g.ny - 1);
    const i = iy * g.nx + ix;
    const k = g.cells.indexOf(i);
    const rg = g.reg[i] >= 0 && POPS ? POPS.regions[g.reg[i]].name : null;
    if (k < 0 || !rg) { hideTip(); return; }
    const p = g.dens[k] * 1e6;
    showTip(e.clientX, e.clientY,
      `<div class="t">${fmtPeople(p)} people</div>` +
      `<div class="m">${g.step}° cell · ${fmtDeg(this._hover.la, 'NS')} ${fmtDeg(this._hover.lo, 'EW')}</div>` +
      `<div class="m">${rg} · modelled, not measured</div>`);
  },

  // -------------------------------------------------- paint
  render() {
    if (!this.ensureDom()) return;
    if (this._wantYear != null && this.slices().length) this.syncToYear(this._wantYear);
    // SMOOTH BETWEEN YEARS: a jump of a slice or more (the rail's ‹ ›, a click
    // on the rail, another view moving the moment) eases over 380ms instead of
    // cutting. Scrubbing and Play already move in small steps and are drawn as is.
    if (this._shown < 0 || this.playing || reduceMotion() || Math.abs(this.ix - this._shown) < 0.3) {
      if (this._tw) { cancelAnimationFrame(this._tw); this._tw = 0; }
      this._shown = this.ix;
    } else if (!this._tw) {
      const from = this._shown, t0 = performance.now();
      const tick = () => {
        const t = Math.min(1, (performance.now() - t0) / 380), e = 1 - (1 - t) ** 3;
        this._shown = from + (this.ix - from) * e;
        this._tw = t < 1 ? requestAnimationFrame(tick) : 0;
        if (t >= 1) this._shown = this.ix;
        this.paint();
      };
      this._tw = requestAnimationFrame(tick);
    }
    this.paint();
  },
  paint() {
    // THE STAGE, NOT A BAND (audit D25): the canvas takes the whole stage
    // height and the plate is framed exactly as Borders frames it (frame.ts).
    // this.H (Lab's 1000:403 band) is only the fallback for a hidden view.
    const cw0 = this.cv.clientWidth || this.cv.parentElement!.clientWidth;
    const d = fitCanvas(this.cv, cw0 ? stageHeight(this.cv, cw0) : this.H); if (!d) return;
    const { cw, ctx } = d; const H = d.ch; const T = tokens();
    const dark = lum(parseRGB(T.bg, [245, 247, 246])) < 0.4;
    const land = parseRGB(css('--tl-land') || css('--land'), dark ? [30, 42, 44] : [237, 239, 233]);
    const lowC = parseRGB(T.s[3], dark ? [210, 166, 60] : [138, 107, 21]);   // society ochre
    const hiC = parseRGB(T.ink, dark ? [222, 230, 228] : [18, 24, 26]);

    ctx.fillStyle = T.sea; ctx.fillRect(0, 0, cw, H);

    const S = this.slices();
    if (!POPS || !S.length) {
      ctx.fillStyle = T.ink3; ctx.font = fontUI(13);
      ctx.fillText('Population data not loaded.', 20, H / 2);
      return;
    }

    // The plate keeps the 360x145 equirectangular aspect — stretching it would put
    // Siberia and the Sahara at the wrong shape, which is precisely what this view is
    // read for — and is framed by the one rule every map mode shares (frame.ts):
    // covering the stage, or on a portrait phone fitting the land.
    const { mw, mh, ox, oy } = this.cam.frame(cw, H);
    this.proj = { ox, oy, mw, mh };

    // land silhouette (present-day coastline; coastlines are the one thing that barely moves)
    //
    // KEYED ON THE GEOMETRY AS WELL AS THE PLATE. The path is a function of both, but
    // the memo used to be keyed on the size alone. Habitation paints before the atlas
    // lands (Lab warms it after first paint and repaints every view through onAtlas),
    // and on that first pass GEO answers with the empty snapshot — so an EMPTY Path2D
    // was latched and, the size being unchanged when the geometry arrived, never
    // rebuilt. Plate only fills and strokes this path, and filling nothing is a silent
    // no-op, so it merely lost its coastline; Field CLIPS to it, and an empty clip
    // discards the entire density raster, leaving the blank plate with the place names
    // still on it (they are drawn after the clip is restored). Same failure map.ts
    // documents at buildPaths(); GEO's arrays are built once and never replaced, so
    // identity is the honest key.
    const geo = geoExact(1994) || [];
    // In DEGREES (x = lon + 180, y = 85 − lat) and drawn under a scale, so a
    // zoom or a pan never rebuilds it.
    if (!this._path || this._pg !== geo) {
      const p = new Path2D();
      const px = (lo: number) => lo + 180, py = (la: number) => 85 - la;
      for (const f of geo) for (const r of f.rings) {
        p.moveTo(px(r[0]), py(r[1]));
        for (let i = 2; i < r.length; i += 2) p.lineTo(px(r[i]), py(r[i + 1]));
        p.closePath();
      }
      this._path = p; this._pg = geo;
    }
    const DX = mw / 360, DY = mh / 145;
    const inDegrees = (f: () => void) => { ctx.save(); ctx.scale(DX, DY); f(); ctx.restore(); };
    ctx.save();
    ctx.translate(ox, oy);
    ctx.beginPath(); ctx.rect(0, 0, mw, mh); ctx.clip();
    ctx.strokeStyle = T.line; ctx.globalAlpha = .45; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let lo = -180; lo <= 180; lo += 30) { const x = (lo + 180) / 360 * mw; ctx.moveTo(x, 0); ctx.lineTo(x, mh); }
    for (let la = -60; la <= 85; la += 30) { const y = (85 - la) / 145 * mh; ctx.moveTo(0, y); ctx.lineTo(mw, y); }
    ctx.stroke(); ctx.globalAlpha = 1;
    ctx.fillStyle = `rgb(${land[0]},${land[1]},${land[2]})`;
    inDegrees(() => ctx.fill(this._path!));
    const coast = () => inDegrees(() => {
      ctx.strokeStyle = T.stroke; ctx.globalAlpha = .55; ctx.lineWidth = .7 / DX; ctx.stroke(this._path!);
      ctx.globalAlpha = 1;
    });
    if (this.style !== 'heat') coast();

    const g = buildGrid(this.step);
    const IX = this._shown >= 0 ? this._shown : this.ix;
    const yr = this.yearAt(IX);
    if (!g) { ctx.restore(); return; }

    // ---- the field: regional totals (data) x within-region shape (model)
    const i0 = clamp(Math.floor(IX), 0, S.length - 1), i1 = clamp(i0 + 1, 0, S.length - 1);
    const fr = IX - i0;
    const m = modernity(yr), a = agrarian(yr);
    let total = 0;
    POPS.regions.forEach((rg: any, k: number) => {
      const p = (S[i0].pop[rg.id] || 0) + ((S[i1].pop[rg.id] || 0) - (S[i0].pop[rg.id] || 0)) * fr;
      POPV[k] = p; total += p;
    });
    for (let r = 0; r < 8; r++) {
      const sm = g.SB[r] + a * (g.SK0[r] * (1 - m) + g.SK1[r] * m);
      INV[r] = sm > 0 ? POPV[r] / sm : 0;
    }
    const { cells, dens, reg, B, K0, K1, nx, step } = g;
    for (let k = 0; k < cells.length; k++) {
      const i = cells[k];
      dens[k] = (B[i] + a * (K0[i] * (1 - m) + K1[i] * m)) * INV[reg[i]];
    }

    // absolute log scale, rebased so a 4° cell is not four times "denser" than a 1° one
    const sc = (step / 2) ** 2;
    const LO = Math.log10(1000 * sc), SPAN = 4.5;
    const cellW = step / 360 * mw, cellH = step / 145 * mh;

    const lut = heatLut(land, lowC, hiC);
    if (this.style === 'heat') {
      const r = this.step >= 2 ? 2 : 1;                 // the reduced lattice: 1° unless Fine
      const sig = (this.step * 0.6) / (FINE * r);       // smoothing radius follows Detail
      const hit = heatRaster(IX, r, sig, a, m, lut);
      if (hit) {
        this._heat = hit;
        inDegrees(() => {
          ctx.clip(this._path!);                         // land-masked: nothing reaches the sea
          ctx.imageSmoothingEnabled = true; (ctx as any).imageSmoothingQuality = 'high';
          ctx.drawImage(hit!.cv, 0, 0, hit!.nx * FINE * hit!.r, hit!.ny * FINE * hit!.r);
        });
      }
      coast();
    } else {
      // bucketed so we set fillStyle 32 times, not 15,000 times
      for (let b = 0; b < NB; b++) { if (!bucketIdx[b]) bucketIdx[b] = new Int32Array(0); bucketLen[b] = 0; }
      for (let b = 0; b < NB; b++) if (bucketIdx[b].length < cells.length) bucketIdx[b] = new Int32Array(cells.length);
      for (let k = 0; k < cells.length; k++) {
        const t = clamp((Math.log10(Math.max(dens[k] * 1e6, 1)) - LO) / SPAN, 0, 1);
        const b = Math.min(NB - 1, (t * NB) | 0);
        bucketIdx[b][bucketLen[b]++] = k;
      }
      // One path + one fill per bucket, not one fillRect per cell. At 1-degree detail
      // that is 32 draw calls instead of 17,000, and it is the difference between a
      // 2ms frame and a 20ms one whenever the canvas flushes its command buffer.
      for (let b = 0; b < NB; b++) {
        const len = bucketLen[b]; if (!len) continue;
        const t = (b + 0.5) / NB;
        const c = mix(lowC, hiC, t);
        ctx.fillStyle = `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${(0.16 + 0.84 * t).toFixed(3)})`;
        const sz = (0.13 + 0.87 * t);
        const w = Math.max(cellW * sz, 0.6), h = Math.max(cellH * sz, 0.6);
        const cx = (cellW - w) / 2, cy = (cellH - h) / 2;
        const arr = bucketIdx[b];
        ctx.beginPath();
        for (let q = 0; q < len; q++) {
          const i = cells[arr[q]];
          ctx.rect(((i % nx) * cellW) + cx, (((i / nx) | 0) * cellH) + cy, w, h);
        }
        ctx.fill();
      }
    }

    // ---- concentration statistic (a real property of the field on screen)
    HIST.fill(0); HAREA.fill(0);
    let areaTot = 0;
    for (let k = 0; k < cells.length; k++) {
      const t = clamp((Math.log10(Math.max(dens[k] * 1e6, 1)) - LO) / SPAN, 0, 1);
      const b = Math.min(63, (t * 64) | 0);
      HIST[b] += dens[k]; HAREA[b] += g.area[k]; areaTot += g.area[k];
    }
    let acc = 0, accA = 0, half = 0;
    for (let b = 63; b >= 0; b--) {
      if (acc + HIST[b] >= total / 2) { const need = (total / 2 - acc) / (HIST[b] || 1); accA += HAREA[b] * need; half = accA / areaTot * 100; break; }
      acc += HIST[b]; accA += HAREA[b];
    }

    // ---- named clusters, ranked by how many people the model puts under them.
    // Mass ~ peak weight x kernel footprint; river reaches are long, so their length
    // counts as well as their width or the Ganges never outranks a compact city blob.
    if (!CREG) {
      CREG = new Int8Array(CENTRES.length);
      for (let q = 0; q < CENTRES.length; q++) CREG[q] = regionAt(CENTRES[q].lo, CENTRES[q].la);
    }
    for (let q = 0; q < CENTRES.length; q++) {
      const c = CENTRES[q], rr = CREG[q];
      const w = a * (c.w0 * (1 - m) + c.w1 * m);
      const kx = Math.max(Math.cos(((c.la + (c.la2 ?? c.la)) / 2) * D2R), 0.05);
      const len = Math.hypot(((c.lo2 ?? c.lo) - c.lo) * kx, (c.la2 ?? c.la) - c.la);
      CMASS[q] = rr < 0 ? 0 : w * c.r * (c.r * 1.77 + len) * INV[rr];
      CORDER[q] = q;
    }
    CORDER.sort((p, q) => CMASS[q] - CMASS[p]);

    // Before farming the centre table is switched almost all the way off (see `agrarian`),
    // so the field is habitability alone and there are no dense places to point at. Naming
    // "the Gangetic plain" over a Mesolithic map would be the model claiming something it
    // is not saying, so the labels and the "heaviest ground" line both stand down.
    const named = a >= 0.35;
    if (this.names && named) {
      // A small cartouche, not bare text — these labels sit on top of the darkest
      // squares on the plate, where plain ink would be invisible.
      // Sentence case at 12px (audit D14): "RHINE & LOW COUNTRIES" read as a
      // shout and sat off the type scale. The names are proper nouns as written.
      ctx.font = fontUI(12, 600);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      const placed: number[][] = [];
      let shown = 0;
      for (let q = 0; q < CORDER.length; q++) {
        const c = CENTRES[CORDER[q]];
        if (shown >= 7 || CMASS[CORDER[q]] <= 0) break;
        const midLo = (c.lo + (c.lo2 ?? c.lo)) / 2, midLa = (c.la + (c.la2 ?? c.la)) / 2;
        const ax = (midLo + 180) / 360 * mw, ay = (85 - midLa) / 145 * mh;
        const label = c.n;
        const tw = ctx.measureText(label).width;
        const x = clamp(ax - tw / 2 - 4, Math.max(2, -ox + 2), Math.min(mw, cw - ox) - tw - 10);
        let y = ay - 20;
        if (y < Math.max(4, -oy + 4)) y = ay + 8;
        const box = [x, y, tw + 10, 17];
        if (placed.some(p => box[0] < p[0] + p[2] + 4 && p[0] < box[0] + box[2] + 4 && box[1] < p[1] + p[3] + 3 && p[1] < box[1] + box[3] + 3)) continue;
        placed.push(box); shown++;
        ctx.fillStyle = T.panel; ctx.globalAlpha = .9;
        ctx.fillRect(box[0], box[1], box[2], box[3]);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = T.line; ctx.lineWidth = 1;
        ctx.strokeRect(box[0] + .5, box[1] + .5, box[2] - 1, box[3] - 1);
        ctx.fillStyle = T.ink;
        ctx.fillText(label, box[0] + 5, box[1] + 13);
        // leader from the cartouche to the actual ground it names
        ctx.strokeStyle = T.ink3; ctx.globalAlpha = .7;
        ctx.beginPath(); ctx.moveTo(ax, y > ay ? y : y + 17); ctx.lineTo(ax, ay); ctx.stroke();
        ctx.fillStyle = T.ink3; ctx.fillRect(ax - 1, ay - 1, 2, 2);
        ctx.globalAlpha = 1;
      }
    }

    ctx.restore();   // out of the map's translate + clip, back into canvas space
    if (this.style === 'heat') this.legendHeat(ctx, Math.min(ox + mw, cw), Math.min(oy + mh, H), T, lut);
    else this.legend(ctx, Math.min(ox + mw, cw), Math.min(oy + mh, H), T, lowC, hiC, sc);

    // ---- rail / readout / caption
    const yEl = this.el('#popYear', '#cartoYear'); if (yEl) yEl.textContent = fmtYear(yr);
    const sl = this.el('#popSlider', '#cartoSlider') as HTMLInputElement | null;
    if (sl && Math.abs(+sl.value - this.ix) > 1e-6) sl.value = String(this.ix);
    if (sl) sl.setAttribute('aria-valuetext', fmtYear(yr));

    // The caption is a paragraph of prose in a floating panel. Rewriting its innerHTML
    // every animation frame costs a full parse plus a layout pass for text nobody can
    // read at that speed, and it measured as ~85% of the frame. So it is split in three:
    // the standing warning is built once, the headline number is a textContent write
    // every frame (cheap, and it must never disagree with the year on the rail), and the
    // two derived statistics are throttled because they are prose, not a readout.
    const cap = this.el('#popCap', '#cartoCap');
    if (cap) {
      let live = cap.querySelector('.popcap-live') as HTMLElement | null;
      if (!live) {
        cap.innerHTML =
          `<b class="popcap-live"></b> <span class="popcap-read"></span> ` +
          `<b>Illustrative distribution, not measured data.</b> The eight regional totals are scholarly estimates ` +
          `(McEvedy &amp; Jones · Biraben · UN; the error bars before 1500 are wide, and the Americas figure for 1500 is itself an argument), ` +
          `and each region's field sums back to exactly that published number. Where the people sit <i>inside</i> a region is a model: ` +
          `a hand-written table of ${CENTRES.length} population centres plus desert, ice, altitude and latitude rules. ` +
          `Read it for shape and concentration. Never read a local figure off it.`;
        live = cap.querySelector('.popcap-live') as HTMLElement;
      }
      const shown = total >= 1000 ? (total / 1000).toFixed(2) + ' billion'
        : (total >= 10 ? Math.round(total) : total.toFixed(1)) + ' million';
      live.textContent = `World population ≈ ${shown} in ${fmtYear(yr)}.`;

      // The throttle must not be allowed to straddle the pre-agrarian boundary, or the
      // canvas shows named centres for a moment while the caption still says there are none.
      const now = performance.now();
      if (!this.playing || named !== this._capNamed || now - this._capAt > 200) {
        this._capAt = now; this._capNamed = named;
        const read = cap.querySelector('.popcap-read') as HTMLElement | null;
        if (read) {
          const top: string[] = [];
          if (named) for (let q = 0; q < CORDER.length && top.length < 3; q++) {
            if (CMASS[CORDER[q]] > 0) top.push(CENTRES[CORDER[q]].n);
          }
          read.textContent =
            (named
              ? (top.length ? `Heaviest ground: ${top.join(', ')}. ` : '')
              : 'Before farming there are no dense centres to name: the model spreads people by habitability alone, along coasts, rivers and savanna. ') +
            (half > 0 ? `Half of everyone alive is on ${half < 1 ? half.toFixed(1) : Math.round(half)}% of the inhabited land. ` : '');
        }
      }
    }
  },

  /** The heat's key: the ramp itself, on the log scale it is drawn with. It
   *  says "modelled" because the shape inside each region is. */
  legendHeat(ctx: CanvasRenderingContext2D, cw: number, H: number, T: Tokens, lut: Uint8ClampedArray, isos?: number[]) {
    const w = 196, h = 52, x = cw - w - LEGEND_R, y = H - h - 12;
    ctx.fillStyle = T.panel; ctx.globalAlpha = .93; ctx.fillRect(x, y, w, h); ctx.globalAlpha = 1;
    ctx.strokeStyle = T.line; ctx.lineWidth = 1; ctx.strokeRect(x + .5, y + .5, w - 1, h - 1);
    this.heatKeyBody(ctx, x, y, w, T, lut, isos);
  },
  /** The heat key's contents (title, ramp, ticks) in a w × 52 box at x, y, with
   *  no card: maplayers.ts stacks it as one section of a shared key card. */
  heatKeyBody(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, T: Tokens, lut: Uint8ClampedArray, isos?: number[]) {
    ctx.fillStyle = T.ink2; ctx.font = fontUI(12, 600); ctx.textAlign = 'left';
    ctx.fillText('People per km² · modelled', x + 11, y + 16);
    const bx = x + 11, bw = w - 22, by = y + 23, bh = 9;
    for (let i = 0; i < bw; i++) {
      const li = ((i / (bw - 1) * 255) | 0) * 3;
      ctx.fillStyle = `rgb(${lut[li]},${lut[li + 1]},${lut[li + 2]})`;
      ctx.fillRect(bx + i, by, 1, bh);
    }
    ctx.strokeStyle = T.line; ctx.strokeRect(bx - .5, by - .5, bw + 1, bh + 1);
    ctx.fillStyle = T.ink3; ctx.font = fontUI(12);
    const at = (d: number) => bx + heatT(d) * bw;
    if (isos) {
      // the Map's contour lines, marked where they sit on the ramp and labelled: the
      // rings on the ground are these numbers
      ctx.strokeStyle = T.panel; ctx.lineWidth = 1;
      for (const d of isos) { const xx = Math.round(at(d)) + .5; ctx.beginPath(); ctx.moveTo(xx, by); ctx.lineTo(xx, by + bh); ctx.stroke(); }
      ctx.textAlign = 'center';
      for (const d of isos) if (d < 1000) ctx.fillText(d.toLocaleString(), at(d), y + 45);
      ctx.textAlign = 'right'; ctx.fillText('1k+', bx + bw, y + 45);
      ctx.textAlign = 'left';
      return;
    }
    ctx.fillText('0.2', bx, y + 45);
    ctx.textAlign = 'center'; ctx.fillText('10', at(10), y + 45);
    ctx.textAlign = 'right'; ctx.fillText('1,000+', bx + bw, y + 45);
    ctx.textAlign = 'left';
  },
  // anchored to the bottom-right corner of the map plate, which is not the canvas corner
  legend(ctx: CanvasRenderingContext2D, cw: number, H: number, T: Tokens, lowC: RGB, hiC: RGB, sc: number) {
    // SENTENCE CASE, ON THE TYPE SCALE (audit D14, 10. 12. 2026): the header
    // was "PEOPLE PER 2° CELL" in 9px caps. One sans, 12px, like every meta line.
    const n = 7, sw = 17, sh = 9, w = n * sw + 22, h = 50;
    const x = cw - w - LEGEND_R, y = H - h - 12;
    ctx.fillStyle = T.panel; ctx.globalAlpha = .93; ctx.fillRect(x, y, w, h); ctx.globalAlpha = 1;
    ctx.strokeStyle = T.line; ctx.lineWidth = 1; ctx.strokeRect(x + .5, y + .5, w - 1, h - 1);
    ctx.fillStyle = T.ink2; ctx.font = fontUI(12, 600);
    ctx.fillText(`People per ${this.step}° cell`, x + 11, y + 16);
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), c = mix(lowC, hiC, t);
      ctx.fillStyle = `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${(0.3 + 0.7 * t).toFixed(3)})`;
      ctx.fillRect(x + 11 + i * sw, y + 23, sw - 2, sh);
    }
    ctx.fillStyle = T.ink3; ctx.font = fontUI(12);
    ctx.fillText(fmtPeople(1000 * sc), x + 11, y + 45);
    ctx.textAlign = 'right';
    ctx.fillText(fmtPeople(1000 * sc * 10 ** 4.5), x + 11 + n * sw - 2, y + 45);
    ctx.textAlign = 'left';
  },

  // -------------------------------------------------- lifecycle
  init() {
    if (this._init) return;
    this._init = true;
    this.ensureDom();
    this.render();
    repaintOnFonts(() => this.render());
    TimeStore.subscribe(() => {
      if (TimeStore.source === 'pop') return;         // our own write — no-op (anti-loop)
      this.stop();
      this.syncToYear(TimeStore.year);
      this.render();
    });
  },
  play() {
    const S = this.slices(); if (!S.length) return;
    this.setPlayLabel(true);
    if (this.ix >= S.length - 1) this.ix = 0;
    // Time-based, not frame-based: the old cartogram advanced a fixed amount per frame,
    // so the same run took half as long on a 120Hz screen. RATE is slices per second.
    const RATE = (S.length - 1) / 8;
    const stepped = reduceMotion();
    let last = performance.now(), acc = 0;
    const tick = () => {
      const now = performance.now(), dt = Math.min(now - last, 100); last = now;
      if (stepped) {
        // Reduced motion means no continuous movement, so hold each slice and then cut
        // to the next. (The version this replaced advanced a whole slice per FRAME,
        // which made "reduce motion" the fastest and most violent setting in the app.)
        acc += dt;
        if (acc < 900) { this.playing = requestAnimationFrame(tick); return; }
        acc = 0; this.ix = Math.floor(this.ix) + 1;
      } else {
        this.ix += dt / 1000 * RATE;
      }
      if (this.ix >= S.length - 1) { this.ix = S.length - 1; TimeStore.set(Math.round(this.year()), 'pop'); this.render(); this.stop(); return; }
      TimeStore.set(Math.round(this.year()), 'pop');
      this.render();
      this.playing = requestAnimationFrame(tick);
    };
    this.playing = requestAnimationFrame(tick);
  },
  stop() {
    this.setPlayLabel(false);
    if (this.playing) cancelAnimationFrame(this.playing);
    this.playing = null;
  },
};

// nearest-seed region for an arbitrary point, used to rank the named clusters
let SEEDCACHE: [number, number, number][] | null = null;
function regionAt(lo: number, la: number) {
  if (!POPS) return -1;
  if (!SEEDCACHE) {
    const rIndex: Record<string, number> = {};
    POPS.regions.forEach((r: any, i: number) => { rIndex[r.id] = i; });
    SEEDCACHE = SEEDS.map(s => [s[0], s[1], rIndex[s[2]] ?? -1] as [number, number, number]).filter(s => s[2] >= 0);
  }
  const kx = Math.max(Math.cos(la * D2R), 0.04);
  let best = 1e9, br = -1;
  for (const s of SEEDCACHE) {
    let dl = lo - s[0]; if (dl > 180) dl -= 360; else if (dl < -180) dl += 360;
    const d = (dl * kx) ** 2 + (la - s[1]) ** 2;
    if (d < best) { best = d; br = s[2]; }
  }
  return br;
}

function fmtPeople(p: number) {
  if (p >= 1e6) return (p / 1e6 >= 10 ? Math.round(p / 1e6) : (p / 1e6).toFixed(1)) + 'M';
  if (p >= 1e3) return Math.round(p / 1e3) + 'k';
  return String(Math.max(Math.round(p), 0));
}
function fmtDeg(v: number, ax: string) {
  const h = v >= 0 ? ax[0] : ax[1];
  return Math.abs(v).toFixed(1) + '°' + h;
}

// Contract: SHELL calls this at boot and it must never reject, exactly like loadRelations().
//
// There is no separate population dataset today. The regional totals ride along in
// datasets.json (POPDATA, loaded by initData) and the centre table above is compiled in,
// so there is nothing to fetch and this resolves immediately. Fetching /data/population.json
// "just in case" was tried and removed: the file does not exist, so every boot logged a
// 404 in the console, and a renderer that cries wolf on every page load is worse than one
// that is honest about shipping its model in the bundle.
//
// When a build script starts generating web/public/data/population.json — a finer-grained
// centre table, or per-slice centre weights instead of the two-point w0/w1 interpolation —
// flip EXTERNAL_DATASET to true and this picks it up with no change anywhere else.
const EXTERNAL_DATASET = false;

export async function loadPopulation(): Promise<void> {
  if (!EXTERNAL_DATASET) return;
  try {
    const r = await fetch('/data/population.json', { cache: 'force-cache' });
    if (!r.ok) return;
    const j = await r.json();
    if (Array.isArray(j?.centres) && j.centres.length) { CENTRES.length = 0; CENTRES.push(...j.centres); }
    if (Array.isArray(j?.zones) && j.zones.length) { ZONES.length = 0; ZONES.push(...j.zones); }
    CREG = null; FIELD = null;
    for (const k of Object.keys(GRIDS)) delete GRIDS[+k];
  } catch { /* the compiled-in table stays the source */ }
}

