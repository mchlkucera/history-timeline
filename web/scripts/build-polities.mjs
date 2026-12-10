/**
 * build-polities.mjs — join the curated polity table (../data/polities-*.json)
 * onto the free-text sovereign strings that actually appear in worlds.js.
 *
 * WHY THIS EXISTS
 * ---------------
 * worlds.js labels each patch of territory with whatever string the source map
 * used at that date: "Rome" at 323 BC, "Roman Empire" at 1 BC, "Eastern Roman
 * Empire" at 400, "Byzantine Empire" at 800. Nothing in the file says those are
 * the same polity, so tracing by string gives you a single 6-unit-thick disc.
 * The polity table has stable ids and a lineage graph but no geometry. This
 * script is the join: polity id -> {snapshot year -> [sovereign strings]}.
 *
 * Reads public/data/world-block.json, so build-cube-data.mjs must run first.
 * Emits public/data/polities.json, and public/data/map-polities.json for the
 * map names no curated polity claims (see "the map's own names" below).
 *
 * MATCHING LAYER (three rules, in order, all time-gated)
 *   1. exact  — normalised strings identical
 *   2. core   — token sets identical after dropping {empire, kingdom, dynasty,
 *               of, the, and}. Catches "Empire of Ghana" == "Ghana Empire",
 *               "Song Empire" == "Song Dynasty".
 *   3. alias  — a hand-written table below, because "Persi", "Manchu Empire"
 *               and "USSR" are never going to fall out of an algorithm.
 *
 * TIME GATE. Names are reused across millennia ("Egypt", "Russia", "France",
 * "China"). A match only counts if the snapshot year is inside the polity's
 * own [start, end]. Rules 1-2 get 200 years of slack, because the 18 snapshot
 * dates are arbitrary and often sit just outside a span (the Inca Empire is
 * labelled at the 1600 snapshot though it fell in 1533). Aliases get 60 years
 * by default, or an explicit window when the same string has to be split
 * between two polities ("Russia" -> Russian Empire before 1917, Russian
 * Federation after 1991).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DATA = path.resolve(ROOT, '../data');
const BLOCK = path.resolve(ROOT, 'public/data/world-block.json');
const OUT = path.resolve(ROOT, 'public/data/polities.json');

const FILES = ['polities-eu.json', 'polities-me.json', 'polities-as.json', 'polities-am.json'];
const CORE_SLACK = 200;   // years, rules 1-2
const ALIAS_SLACK = 60;   // years, rule 3 default

// ── the hand-written half of the join ────────────────────────────────────────
// value: 'String'  |  ['String', firstSnapshotYear, lastSnapshotYear]
const ALIAS = {
  // ---- Rome and its heirs (the canonical chain) ----
  'roman-republic': ['Rome', 'Roman Republic'],
  'roman-empire': ['Roman Empire'],
  'western-roman-empire': ['Western Roman Empire', 'Visigoths'],
  'byzantine-empire': ['Eastern Roman Empire', 'Byzantine Empire', 'Trebizond'],
  'ottoman-empire': ['Ottoman Empire'],
  // ---- Europe ----
  'greek-city-states': ['Greek city-states'],
  'macedon': ['Empire of Alexander', 'Macedon'],
  'celtic-culture': ['Celtic kingdoms', 'Celts'],
  'visigothic-kingdom': ['Visigoths'],
  'frankish-empire': ['Carolingian Empire', 'Franks'],
  'holy-roman-empire': ['Holy Roman Empire'],
  'papal-states': ['Papal States'],
  'republic-of-venice': ['Venice'],
  'norse-vikings': ['Northmen', 'Danes', 'Swedes and Goths', 'Swedes'],
  'kievan-rus': ['Kyivan Rus', "Rus' Khaganate", 'Kievan Rus'],
  'england': ['England', 'England and Ireland'],
  'british-empire': ['United Kingdom', 'United Kingdom of Great Britain and Ireland', 'Great Britain', 'UK'],
  'kingdom-of-france': [['France', 987, 1783]],
  'french-empire': [['France', 1815, 1994]],
  'spanish-empire': ['Spain', 'Castille', 'Castile', 'Castilla'],
  'portuguese-empire': ['Portugal'],
  'dutch-empire': ['Netherlands', 'Neterlands', 'Habsburg Netherlands', 'United Provinces'],
  'polish-lithuanian-commonwealth': ['Poland-Lithuania', 'Poland-Llituania', 'Polish–Lithuanian Commonwealth', ['Poland', 1569, 1795]],
  'kingdom-of-poland': [['Poland', 1025, 1569], ['Poland-Lithuania', 1386, 1569]],
  'kingdom-of-hungary': [['Hungary', 1000, 1918]],
  'avar-khaganate': ['Avars'],
  'khazar-khaganate': [['Khazars', 650, 969]],
  'swedish-empire': [['Sweden', 1600, 1783]],
  // ---- Scandinavia: the kingdoms and the unions between them. "Norway",
  // "Denmark", "Sweden–Norway" and "Denmark-Norway" (1524–1814) join on their
  // own names; only the two snapshots where a union string means something
  // else need saying. At 1000 the atlas's "Denmark-Norway" is Sweyn
  // Forkbeard's Denmark ruling Norway after Svolder; at 1492 it is the Kalmar
  // Union. "Sweden" (970-now, named exactly as the map labels it, so a click on
  // Sweden opens Sweden) claims the string by its own name at every snapshot,
  // and the Swedish Empire (1611-1721) by the alias above at 1600-1783. Sweden
  // takes the name bonus everywhere; the Empire wins only INSIDE 1611-1721, by
  // the explicit PRECEDENCE rule below — so 1715 is the Empire, 1600 and 1783
  // are Sweden.
  'denmark': [['Denmark-Norway', 1000, 1000]],
  'kalmar-union': [['Denmark-Norway', 1397, 1523]],
  'golden-horde': ['Khanate of the Golden Horde'],
  // the atlas's spellings of the modern states (round 3, 10. 12. 2026)
  'republic-of-the-congo': [['Congo', 1960, 2026]], 'cote-divoire': ['Ivory Coast'], 'eswatini': ['Swaziland'], 'the-gambia': ['Gambia, The'],
  'north-macedonia': ['Macedonia'], 'belarus': ['Byelarus'], 'sri-lanka': ['Ceylon'],
  'north-korea': ["Korea, Democratic People's Republic of"], 'south-korea': ['Korea, Republic of'],
  'italy': ['Italy', 'Kingfom of Italy'], 'oman': ['Muscat and Oman'],
  'grand-duchy-of-lithuania': [['Lithuania', 1236, 1569]],
  'teutonic-order-state': ['Teutonic Knights', 'Teutonic Order'],
  'sukhothai-kingdom': ['Sukhothai'],
  'pagan-kingdom': ['Kingdom of Pagan', 'Pagan'],
  'habsburg-monarchy': ['Austrian Empire'],
  'austria-hungary': ['Austria Hungary', 'Austro-Hungarian Empire'],
  'prussia': ['Prussia'],
  'german-empire': [['Germany', 1871, 1918], 'German Empire'],
  'nazi-germany': [['Germany', 1933, 1945]],
  'germany': [['Germany', 1949, 2026], ['West Germany', 1949, 2026], ['East Germany', 1949, 1990]],
  'muscovy': ['Tsardom of Muscovy', 'Grand Duchy of Moscow', 'Muscovy'],
  'russian-empire': [['Russia', 1721, 1917], 'Russian Empire'],
  'soviet-union': ['USSR'],
  'russian-federation': [['Russia', 1991, 2026]],
  // ---- Middle East and Africa ----
  'ancient-egypt': [['Egypt', -3100, -30]],
  'assyria': ['Assyria', 'Assyrians'],
  'babylonia': ['Babylonia', 'Babylon'],
  'hittite-empire': ['Hittites'],
  'phoenicia-carthage': ['Carthaginian Empire', 'Carthage', 'Phoenicians'],
  'parthian-empire': ['Parthian Empire', 'Suren Kingdom'],
  'sassanid-persia': ['Persi', 'Sassanid Empire'],
  'safavid-persia': ['Safavid Empire'],
  'iran': [['Persia', 1796, 2026], 'Iran'],
  'seleucid-empire': ['Seleucid Empire', 'Seleucids'],
  'rashidun-caliphate': ['Rashidun Caliphate'],
  'umayyad-caliphate': ['Umayyad Caliphate'],
  'abbasid-caliphate': ['Abbasid Caliphate'],
  'fatimid-caliphate': ['Fatimid Caliphate'],
  'seljuk-empire': ['Seljuk Empire', 'Seljuks', 'Sultanate of Rum'],
  'ayyubid-sultanate': ['Ayyubid Sultanate'],
  'mamluk-sultanate': ['Mamluke Sultanate', 'Mamluk Sultanate'],
  'aksum': ['Axum', 'Aksum'],
  'kingdom-of-kush': ['Kush', 'Meroe'],
  'ghana-empire': ['Ghana', 'Empire of Ghana'],
  'mali-empire': [['Mali', 1235, 1670]],
  'songhai-empire': ['Songhai'],
  'great-zimbabwe': ['Great Zimbabwe', 'Mwenemutapa'],
  'kingdom-of-kongo': [['Congo', 1390, 1914]],
  'ethiopian-empire': ['Ethiopia', 'Shoa', 'Abyssinia'],
  'zulu-kingdom': ['Zulu', 'Zululand'],
  'turkey': ['Turkey'],
  'saudi-arabia': ['Saudi Arabia', 'Arabia (Nejd)'],
  'israel': [['Israel', 1948, 2026]],
  'south-africa': ['South Africa', 'Union of South Africa'],
  'buyid-dynasty': ['Buwayhid Emirates', 'Buyid Emirate'],
  'aq-qoyunlu': ['Emirate of the White Sheep Turks'],
  'zand-dynasty': [['Persia', 1751, 1794]],
  'emirate-of-diriyah': [['Nejd', 1727, 1818]],
  'regency-of-algiers': ['Algiers'],
  'hafsid-sultanate': ['Hafsid Caliphate'],
  'sultanate-of-darfur': ['Darfur'],
  'kanem-bornu-empire': ['Bornu-Kanem', 'Kanem'],
  'sokoto-caliphate': ['Fulani Empire'],
  'asante-empire': ['Asante'],
  'kingdom-of-benin': [['Benin', 1180, 1897]],
  'luba-empire': ['Luba'],
  'lunda-empire': ['Lunda'],
  'democratic-republic-of-the-congo': ['Zaire'],
  'tanzania': ['Tanzania, United Republic of'],
  // ---- Asia ----
  'indus-valley-civilization': ['Indus valley civilization'],
  'shang-dynasty': ['Shang'],
  'zhou-dynasty': ['Zhou', 'Chou', 'Zhoa'],
  'qin-dynasty': ['Qin'],
  'han-dynasty': ['Han'],
  'three-kingdoms': ['Three Kingdoms'],
  'jin-dynasty': ['Jin'],
  'sui-dynasty': ['Sui'],
  'tang-dynasty': ['Tang Empire'],
  'song-dynasty': ['Song Empire'],
  'yuan-dynasty': [['Mongol Empire', 1271, 1368]],
  'ming-dynasty': ['Ming Empire', 'Ming Chinese Empire'],
  'qing-dynasty': ['Qing Empire', 'Manchu Empire'],
  'republic-of-china': ['Chinese warlords', 'Taiwan'],
  'peoples-republic-of-china': [['China', 1949, 2026]],
  'xiongnu': ['Xiongnu'],
  'gokturk-khaganate': ['Turkish Khanate', 'Gokturks'],
  'maurya-empire': ['Maurya Empire', 'Mauryan Empire'],
  'gupta-empire': ['Gupta Empire'],
  'delhi-sultanate': ['Sultanate of Delhi'],
  'mughal-empire': ['Mughal Empire'],
  'british-raj': ['British East India Company', ['India', 1858, 1947]],
  'republic-of-india': [['India', 1947, 2026]],
  'timurid-empire': ['Timurid Emirates', 'Timurid Empire'],
  'mongol-empire': [['Mongol Empire', 1206, 1300]],
  'khmer-empire': ['Khmer Empire'],
  'srivijaya': ['Srivijaya Empire'],
  'majapahit': ['Majapahit'],
  'dai-viet': ['Đại Việt', 'Dai Viet', 'Annam'],
  'goryeo': [['Korea', 918, 1392]],
  'joseon': [['Korea', 1392, 1910]],
  'yamato-japan': [['Japan', 300, 794]],
  'heian-japan': ['Imperial Japan (Fujiwara)'],
  'kamakura-shogunate': ['Shogun Japan (Kamakura)'],
  'ashikaga-shogunate': [['Japan', 1336, 1573]],
  'tokugawa-shogunate': [['Japan', 1603, 1868], 'Japan (Warring States)'],
  'empire-of-japan': ['Empire of Japan', 'Imperial Japan'],
  'japan': [['Japan', 1947, 2026]],
  'rouran-khaganate': ['Ruanruan'],
  'uyghur-khaganate': ['Ouighurs'],
  'western-xia': ['Xixia'],
  'ghaznavid-empire': ['Ghaznavid Emirate'],
  'kazakh-khanate': ['Quazaq Khanate'],
  'konbaung-dynasty': [['Burma', 1752, 1885]],
  'myanmar': [['Burma', 1948, 2026]],
  'thailand': [['Siam', 1932, 2026]],
  'maratha-confederacy': ['Mahratta states'],
  'dutch-east-indies': ['Netherlands Indies'],
  // ---- Americas and Oceania ----
  'olmec-civilization': ['Olmec'],
  'zapotec-civilization': ['Monte Albán', 'Monte Alb�n', 'Zapotec Empire'],
  'teotihuacan': ['Teotihuacán', 'Teotihuac�n'],
  'maya-city-states': ['Maya city-states', 'Maya chiefdoms and states', 'Mayas'],
  'toltec-empire': ['Toltec Empire'],
  'aztec-empire': ['Mexihcah (Triple Alliance)', 'Aztec Empire'],
  'chavin-culture': ['Chavin'],
  'moche-civilization': ['Moche'],
  'tiwanaku-empire': ['Tiahuanaco Empire'],
  'wari-empire': ['Huari Empire'],
  'inca-empire': ['Inca Empire'],
  'ancestral-puebloans': ['Anasazi', 'Pueblos'],
  'mississippian-culture': ['Hopewell Culture', 'Mississippian culture'],
  'iroquois-confederacy': ['Iroquois', 'Ho-de-no-sau-nee-ga (Haudenosaunee)'],
  'comanche-empire': ['Comanche', 'Nʉmʉnʉʉ (Comanche)'],
  'new-spain': ['New Spain', 'Viceroyalty of New Spain', 'Vice Royalty of New Spain', 'Cuba (Spain)', 'Hispaniola (Spain)'],
  'viceroyalty-of-peru': ['Viceroyalty of Peru', 'Vice-Royalty of Peru'],
  'portuguese-brazil': [['Brazil', 1500, 1822], 'Kingdom of Brazil'],
  'new-france': ['New France'],
  'british-america': ['British America', 'Thirteen Colonies'],
  'united-states': ['United States', 'United States of America', ['Philippines', 1898, 1946]],
  'canada': ['Canada'],
  'mexico': ['Mexico'],
  'brazil': [['Brazil', 1822, 2026], 'Kingdom of Brazil'],
  'argentina': ['Argentina'],
  'gran-colombia': ['Gran Colombia'],
  'aboriginal-australian-nations': ['Australian aboriginal hunter-gatherers', 'Aboriginal tribes'],
  'maori-aotearoa': ['Maori', 'Maoris'],
  'australia': ['Australia'],
  'hawaiian-kingdom': ['Hawaii', 'Hawaiian Kingdom']
};

// ── strict windows for rules 1-2 ─────────────────────────────────────────────
// A name the atlas reuses for an older, different state must not slide onto a
// modern one through the 200-year slack: "Egypt" at 1715 is an Ottoman
// province, "Tibet" at 1492 is not the Dalai Lamas' government, "Poland" at
// 1783 is the Commonwealth. For these the exact/core match counts only inside
// [first, last] snapshot year; the older strings go to the right polity by an
// explicit ALIAS window above, or stay honestly unclaimed.
const WINDOW = {
  'tibet': [1642, 1951], 'egypt': [1805, 2026], 'sudan': [1956, 2026], 'libya': [1951, 2026],
  'algeria': [1962, 2026], 'mali': [1960, 2026], 'angola': [1975, 2026], 'mozambique': [1975, 2026],
  'namibia': [1990, 2026], 'somalia': [1960, 2026], 'nepal': [1768, 2026], 'oman': [1650, 2026],
  'morocco': [1666, 2026], 'philippines': [1946, 2026], 'malaysia': [1957, 2026], 'vietnam': [1945, 2026],
  'cambodia': [1431, 2026], 'poland': [1918, 2026], 'hungary': [1918, 2026], 'finland': [1917, 2026],
  'nogai-horde': [1440, 1634], 'dutch-east-indies': [1800, 1949],
  // the medieval kingdoms must not take the modern states' labels (Benin 1960 is
  // the republic, Poland 1000 the Piast duchy), and the modern states must not
  // take their predecessors' (Germany 1880 is the German Empire, Japan 1815 the
  // Tokugawa shogunate) — code review, 10. 12. 2026
  'kingdom-of-benin': [1180, 1897], 'kingdom-of-poland': [1025, 1569], 'kingdom-of-hungary': [1000, 1918],
  'germany': [1949, 2026], 'japan': [1947, 2026],
  // …and the explicit alias windows these names used to override (the build warns now)
  'kingdom-of-france': [987, 1783], 'mali-empire': [1235, 1670], 'israel': [1948, 2026],
  'mongol-empire': [1206, 1300], 'brazil': [1822, 2026],
};

// ── precedence: who wins a shared string, by date ────────────────────────────
// polityForFeature ranks claimants on one (snapshot, string) by: a string that
// IS the polity's name, then a span containing the snapshot, then the narrower
// span. That is right almost everywhere and wrong where a state and one phase
// of it share the map's label: "Sweden" is both Sweden (970-now, the name) and
// the Swedish Empire (1611-1721). An entry here says, in so many years: inside
// [y0, y1] this polity beats every other claimant of any string it claims.
// Outside it the ordinary ranking applies. Emitted as `wins` in polities.json.
// YEARS A STATE DID NOT EXIST in the middle of its record: one record per
// state, the gap in its note, and the snapshots inside the gap left to the
// map's own record ("Lithuania, part of the Soviet Union"). Exclusive bounds:
// sovereign again in the end year. (Round 3, 10. 12. 2026.)
const GAPS = {
  lithuania: [1940, 1990], latvia: [1940, 1991], estonia: [1940, 1991],
  armenia: [1920, 1991], georgia: [1921, 1991], azerbaijan: [1920, 1991],
  serbia: [1918, 2006], montenegro: [1918, 2006], austria: [1938, 1945],
  czechoslovakia: [1939, 1945], syria: [1958, 1961],
};
const PRECEDENCE = {
  'swedish-empire': [1611, 1721],
};

// ── normalisation ────────────────────────────────────────────────────────────
const GENERIC = new Set(['empire', 'kingdom', 'dynasty', 'of', 'the', 'and']);
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();
const coreKey = (s) => norm(s).split(' ').filter(w => w && !GENERIC.has(w)).sort().join(' ');

// ── load ─────────────────────────────────────────────────────────────────────
const block = JSON.parse(fs.readFileSync(BLOCK, 'utf8'));
const YEARS = block.years;

const polities = [];
for (const f of FILES) {
  const p = path.join(DATA, f);
  if (!fs.existsSync(p)) { console.error(`  !! missing ${p}`); continue; }
  polities.push(...JSON.parse(fs.readFileSync(p, 'utf8')).polities);
}
if (!polities.length) throw new Error('no polity table found — expected ' + DATA);

const byId = new Map(polities.map(p => [p.id, p]));
for (const [t, k] of [['ALIAS', ALIAS], ['WINDOW', WINDOW], ['PRECEDENCE', PRECEDENCE], ['GAPS', GAPS]]) {
  for (const id of Object.keys(k)) if (!byId.has(id)) throw new Error(`${t} names an unknown polity: ${id}`);
}

// integrity re-check (the table was audited upstream; verify it here too)
let dangling = 0, asym = 0;
for (const p of polities) {
  for (const t of p.to) { if (!byId.has(t)) dangling++; else if (!byId.get(t).from.includes(p.id)) asym++; }
  for (const f of p.from) { if (!byId.has(f)) dangling++; }
}

// per-snapshot sovereign strings + their area, so we can rank
const yearSovs = YEARS.map(y => {
  const m = new Map();
  for (const f of block.byYear[y]) m.set(f.s, (m.get(f.s) ?? 0) + f.a);
  return m;
});
// …and the NAMES drawn under another sovereign ("Khanate of the Golden Horde"
// under the Mongol Empire, "Vice-Royalty of Peru" under Spain): a sub-unit is
// claimable by a record of its own, which the map then prefers (subject.ts
// polityForFeature resolves the name before the sovereign).
const WORLDS_PATH = path.resolve(ROOT, 'public/data/worlds.json');
const WORLDS = JSON.parse(fs.readFileSync(WORLDS_PATH, 'utf8'));
// (every string the map draws, in fact: world-block leaves the smallest
// territories out — Swaziland, The Gambia — and those are clickable too)
const yearNames = YEARS.map(y => new Set((WORLDS[String(y)] || []).flatMap(f => f[1] !== 0 ? [f[0], f[1]] : [f[0]])));
const universe = new Set();
for (const m of yearSovs) for (const k of m.keys()) universe.add(k);
for (const m of yearNames) for (const k of m) universe.add(k);

// normalised lookup: normalised string -> [actual sovereign strings]
const byNorm = new Map(), byCore = new Map();
for (const s of universe) {
  (byNorm.get(norm(s)) ?? byNorm.set(norm(s), []).get(norm(s))).push(s);
  (byCore.get(coreKey(s)) ?? byCore.set(coreKey(s), []).get(coreKey(s))).push(s);
}

// ── the join ─────────────────────────────────────────────────────────────────
const RULE = { exact: 1, core: 2, alias: 3 };
let nExact = 0, nCore = 0, nAlias = 0;

for (const p of polities) {
  /** sovereign string -> { rule, y0, y1 } */
  const claims = new Map();
  const add = (s, rule, y0, y1) => {
    const prev = claims.get(s);
    if (!prev || prev.rule > rule) claims.set(s, { rule, y0, y1 });
  };

  const [w0, w1] = WINDOW[p.id] ?? [p.start - CORE_SLACK, p.end + CORE_SLACK];
  for (const s of byNorm.get(norm(p.name)) ?? []) { add(s, RULE.exact, w0, w1); nExact++; }
  for (const s of byCore.get(coreKey(p.name)) ?? []) { add(s, RULE.core, w0, w1); nCore++; }
  for (const a of ALIAS[p.id] ?? []) {
    const explicit = Array.isArray(a);
    const [name, y0, y1] = explicit ? a : [a, p.start - ALIAS_SLACK, p.end + ALIAS_SLACK];
    for (const s of byNorm.get(norm(name)) ?? []) {
      // add() keeps the LOWEST rule, so an alias window on a string the polity
      // already claims by its own name is silently ignored. Say so: the fix is
      // a WINDOW entry, which bounds the name match itself.
      const prev = claims.get(s);
      if (explicit && prev && prev.rule < RULE.alias && (prev.y0 !== y0 || prev.y1 !== y1)) {
        console.warn(`  !! ${p.id}: alias window "${s}" ${y0}..${y1} never applies — its name claims ${prev.y0}..${prev.y1}; add a WINDOW`);
      }
      add(s, RULE.alias, y0, y1); nAlias++;
    }
  }

  // resolve against the snapshots
  const match = {};
  let area = 0, span = 0;
  YEARS.forEach((y, i) => {
    // A RECORD MUST CONTAIN THE YEAR IT IS OPENED AT. Mali (ended 1670) is not
    // the "Mali" of the 1715 map, Saudi Arabia (1932) not "Arabia (Nejd)" in
    // 1914; those fall through to the map's own record (visual review, 10. 12. 2026).
    if (y < p.start || y > p.end) return;
    if (GAPS[p.id] && y > GAPS[p.id][0] && y < GAPS[p.id][1]) return;
    const hit = [];
    for (const [s, g] of claims) if (y >= g.y0 && y <= g.y1 && (yearSovs[i].has(s) || yearNames[i].has(s))) hit.push(s);
    if (hit.length) { match[y] = hit; span++; for (const s of hit) area += yearSovs[i].get(s); }
  });
  p.match = match;
  p.span = span;
  p.area = Math.round(area);
  p.possible = YEARS.filter(y => y >= p.start && y <= p.end).length;
  p.claims = [...claims.keys()];
}

// ── report ───────────────────────────────────────────────────────────────────
const good = polities.filter(p => p.span >= 2);
const one = polities.filter(p => p.span === 1);
const zeroStructural = polities.filter(p => p.span === 0 && p.possible <= 1);
const zeroMiss = polities.filter(p => p.span === 0 && p.possible >= 2);

console.log('── build-polities ─────────────────────────────');
console.log(`  table        ${polities.length} polities  (dangling links ${dangling}, asymmetric ${asym})`);
console.log(`  forks        ${polities.filter(p => p.to.length > 1).length} polities with >1 successor`);
console.log(`  claims       exact ${nExact}  core ${nCore}  alias ${nAlias}`);
console.log(`  RESOLVED >=2 snapshots : ${good.length}/${polities.length}  (${(100 * good.length / polities.length).toFixed(0)}%)`);
console.log(`  resolved  1 snapshot   : ${one.length}`);
console.log(`  0, span covers <2 snaps: ${zeroStructural.length}  (structural — the 18 dates cannot show it)`);
console.log(`  0, span covers >=2     : ${zeroMiss.length}  (real matching misses)`);
if (zeroMiss.length) console.log('    misses: ' + zeroMiss.map(p => `${p.id}(${p.possible})`).join(', '));
if (one.length) console.log('    single: ' + one.map(p => p.id).join(', '));
const chain = ['roman-republic', 'roman-empire', 'western-roman-empire', 'byzantine-empire', 'ottoman-empire'];
console.log('  canonical chain:');
for (const id of chain) {
  const p = byId.get(id);
  console.log(`    ${id.padEnd(22)} ${String(p.span).padStart(2)} snaps  ${Object.keys(p.match).join(',') || '—'}`);
}

// ── the map's own names, for everything the table does not cover ────────────
// The owner (10. 12. 2026): "when I click from map - all should be available on
// timeline - they exist on map already anyways!" So every NAMED territory the
// Map draws that no curated polity claims (the same ranking subject.ts
// polityForFeature applies) gets a DERIVED record, built here from the atlas
// and nothing else:
//   name    the string the map draws (its sovereign, else its own name)
//   span    one record per run of CONSECUTIVE snapshots it appears in; a name
//           that returns after a gap is a second record, because the atlas
//           says nothing about the years between
//   start   the first snapshot of the run; end the snapshot after the last
//           (a snapshot stands for the years until the next one, as map.ts
//           already counts for a bare feature), or 2026
//   seen    the snapshot years themselves — the card prints these, never the
//           bar's ends: "On our maps 1 BCE – 1000", not a founding date
//   region  relations.ts regionOf() at the area-weighted centre of its patches
//   kind    'peoples' for culture zones (hunter-gatherers, farmers, cultures…),
//           else 'state' — a heuristic on the name, used only for the card's
//           category word
// No note is written: nothing is known about these but that the map draws them.
// Excluded on purpose: nameless ground ('?') and the names in NOT_A_TERRITORY.
const NOT_A_TERRITORY = new Set(['Antarctica']);   // unclaimed by treaty since 1959; a continent, not a polity
// …plus the ethnonyms the atlas uses for peoples rather than states
const ETHNONYMS = new Set(['Khoisan', 'Khoiasan', 'Bantu', 'Bantou', 'Thule', 'Dorset', 'Inuit', 'Inupiaq', 'Inupiat',
  'Saami', 'Sámi', 'Samis', 'Ainu', 'Tungus', 'Chukchi', 'Koryaks', 'Nganasan', 'Siberians', 'Tibetans', 'Semites',
  'Arabs', 'Berbers', 'Touareg', 'Austronesians', 'Dravidians', 'Papou', 'Papous', 'Papu', 'Malagasy', 'Finns',
  'Karelians', 'Permians', 'Bashkirs', 'Tupis', 'Athabaskan', 'Athabascan', 'Cimerians', 'Arameans', 'Celtiberians',
  'Magyars', 'Vedic Aryans', 'Burmese', 'Malay', 'Celts', 'Germans', 'Slavs', 'Huns', 'Ouighurs']);
const PEOPLES = /hunter|gatherer|forag|fisher|ficher|farmer|pastoral|nomad|herder|peoples|tribes|culture|cultures|complex|tradition|chiefdoms|cereal|manioc|maize|neolithic|horticultur|aboriginal|shellfish|marine mammal|\bbison\b|settlers/i;
// THE ATLAS'S OWN SPELLING, cleaned for display — keep in step with subject.ts
// atlasName(). "Tanzania, United Republic of" is an index entry, not a name;
// "Egyption" and "Neterlands" are typos in the border data.
// AUDIT D17: one spelling of an office, and a name starts with a capital —
// "Vice-Royalty of Peru" reads as Viceroyalty everywhere else, and the
// atlas's "central Asian khanates" is a label, not a sentence fragment.
const TYPOS = [[/\bEgyption\b/g, 'Egyptian'], [/\bNeterlands\b/g, 'Netherlands'], [/\bKingfom\b/g, 'Kingdom'],
  [/\bVice-Royalty\b/g, 'Viceroyalty'], [/^central Asian khanates$/, 'Central Asian khanates']];
const readable = (s0) => {
  let s = s0; for (const [re, to] of TYPOS) s = s.replace(re, to);
  const m = /^(.+?),\s*(.+\bof|The)$/.exec(s); return m ? `${m[2]} ${m[1]}` : s;
};
// A COLONY, PROVINCE OR VASSAL the atlas draws as its own sovereign carries
// no ruler in the data, so the ones we know are listed here, each with the
// years it held: [ruler id, from, to, relation word]. Sub-units the atlas DOES
// draw under a sovereign take that sovereign (resolved like a click) instead.
const PART_OF = {
  'Egypt': [['ottoman-empire', 1517, 1804]],                 // Ottoman Egypt until Muhammad Ali
  'Philippines': [['spanish-empire', 1565, 1898]],
  'Angola': [['portuguese-empire', 1575, 1975]],
  'Mozambique': [['portuguese-empire', 1505, 1975]],
  'Dutch East Indies': [['dutch-empire', 1602, 1799]],       // the VOC's; the colony proper from 1800
  'German South-West Africa': [['german-empire', 1884, 1915]],
  'Kamerun': [['german-empire', 1884, 1916]],
  'Greenland': [['denmark', 1814, 2026]],
  'Namibia': [['south-africa', 1915, 1990, 'Administered by']],
  'Sudan': [['british-empire', 1899, 1956, 'Ruled by']],     // the Anglo-Egyptian condominium
  'Finland': [['russian-empire', 1809, 1917]],               // the Grand Duchy
  'Hejaz': [['saudi-arabia', 1932, 2026]],
  'Xinjiang': [['republic-of-china', 1912, 1949]],
  'Novgorod': [['golden-horde', 1259, 1478, 'Tributary to']],
  'Ryazan': [['golden-horde', 1237, 1480, 'Tributary to']],
};
for (const [n, l] of Object.entries(PART_OF)) for (const [id] of l) if (!byId.has(id)) throw new Error(`PART_OF ${n} names an unknown polity: ${id}`);
const known = (s) => { const t = typeof s === 'string' ? s.trim() : ''; return t && t !== '?' ? t : ''; };
function regionOf(lat, lon) {                       // relations.ts regionOf, verbatim
  if (lon >= -25 && lon <= 45 && lat >= 34 && lat <= 72) return 'EU';
  if (lon < -25) return 'AM';
  if (lon <= 62 && lat < 34) return 'ME';
  return 'AS';
}
/** subject.ts polityForFeature over the curated rows only: the id, or null */
const curatedFor = (strs, y) => {
  let best = null, bs = -Infinity, bsp = Infinity;
  for (const p of polities) {
    const l = p.match[y]; if (!l) continue;
    const hit = strs.find(s => s && l.includes(s)); if (!hit) continue;
    const w = PRECEDENCE[p.id];
    const sc = (w && y >= w[0] && y <= w[1] ? 8 : 0) + (hit.toLowerCase() === p.name.toLowerCase() ? 4 : 0) + 2;
    const sp = Math.max(1, p.end - p.start);
    if (sc > bs || (sc === bs && sp < bsp)) { best = p; bs = sc; bsp = sp; }
  }
  return best ? best.id : null;
};
const slug = (s) => norm(s).replace(/ /g, '-').slice(0, 48) || 'x';
const seenBy = new Map();     // key -> { idx:Set<number>, raws, parts: Map<"y|ruler", n>, cx, cy, w }
let nNamed = 0, nCurated = 0, nExcluded = 0;
YEARS.forEach((y, i) => {
  for (const f of WORLDS[String(y)] || []) {
    const name = known(f[0]), sov = known(f[1] === 0 ? f[0] : f[1]);
    if (!name && !sov) continue;
    nNamed++;
    const rawSov = f[1] === 0 ? f[0] : f[1];
    // A SUB-UNIT (a name drawn under another sovereign) is its OWN record —
    // never its ruler's: "Angola" in 1715 is not the Portuguese Empire,
    // 1139–1999. The ruler becomes the card's "Part of" line instead.
    const sub = !!(name && sov && name !== sov);
    if (sub ? curatedFor([f[0]], y) : curatedFor([rawSov, f[0]], y)) { nCurated++; continue; }
    const key = sub ? name : (sov || name);
    if (NOT_A_TERRITORY.has(key)) { nExcluded++; continue; }
    // the RAW string is what the map compares (map.ts passes f.sov / f.name
    // untrimmed — "Pomeranian culture " carries a trailing space)
    const raw = sub ? f[0] : (sov ? rawSov : f[0]);
    // who it belonged to that year: the known table first, else the atlas's sovereign
    const known1 = (PART_OF[key] || []).find(([, a, b]) => y >= a && y <= b);
    const part = known1 ? `${y}|id:${known1[0]}|${known1[3] || ''}`
      : sub && !/^\d+$/.test(sov) ? `${y}|${curatedFor([rawSov], y) ? 'id:' + curatedFor([rawSov], y) : 'key:' + sov}|` : '';
    // the bbox centre of each ring, weighted by bbox area — decodeSnapshot's own measure
    let cx = 0, cy = 0, w = 0;
    for (const d of f[2]) {
      let x = d[0], yy = d[1], x0 = x, x1 = x, y0 = yy, y1 = yy;
      for (let k = 2; k < d.length; k += 2) { x += d[k]; yy += d[k + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
      const a = Math.max(1e-6, (x1 - x0) * (y1 - y0));
      cx += a * (x0 + x1) / 20; cy += a * (y0 + y1) / 20; w += a;
    }
    const g = seenBy.get(key) ?? seenBy.set(key, { idx: new Set(), raws: new Set(), parts: [], cx: 0, cy: 0, w: 0 }).get(key);
    g.raws.add(raw);
    if (part) g.parts.push(part);
    g.idx.add(i); g.cx += cx; g.cy += cy; g.w += w;
  }
});
const derived = [];
const usedIds = new Set(polities.map(p => p.id));
for (const [key, g] of seenBy) {
  const idx = [...g.idx].sort((a, b) => a - b);
  const runs = [];
  for (const i of idx) { const r = runs[runs.length - 1]; if (r && i === r[r.length - 1] + 1) r.push(i); else runs.push([i]); }
  const region = regionOf(g.cy / g.w, g.cx / g.w);
  const kind = PEOPLES.test(key) || ETHNONYMS.has(key) ? 'peoples' : 'state';
  for (const r of runs) {
    const start = YEARS[r[0]], last = r[r.length - 1];
    const end = last + 1 < YEARS.length ? YEARS[last + 1] : 2026;
    let id = 'map-' + slug(key) + '-' + (start < 0 ? 'b' + -start : String(start));
    while (usedIds.has(id)) id += 'x';
    usedIds.add(id);
    const shown = readable(key), strs = [...g.raws], seen = r.map(i => YEARS[i]);
    // optional 8th slot: { m: the strings the map draws when they differ from
    // the name, p: the ruler (resolved below), r: the relation word }
    const extra = {};
    if (strs.some(x => x !== shown)) extra.m = strs;
    // the ruler named most often over this run (the latest wins a tie)
    const tally = new Map();
    for (const pt of g.parts) { const [yy, who, rel] = pt.split('|'); if (seen.includes(+yy)) tally.set(who + '|' + rel, (tally.get(who + '|' + rel) || 0) + 1); }
    if (tally.size) { const [who, rel] = [...tally].sort((a, b) => b[1] - a[1])[0][0].split('|'); extra.p = who; if (rel) extra.r = rel; extra.py = seen[seen.length - 1]; }
    derived.push([id, shown, region, kind, start, end, seen, ...(Object.keys(extra).length ? [extra] : [])]);
  }
}
// a ruler that is itself only on the map ("key:Neterlands") links to its derived
// record for that year, else keeps just its (cleaned) name
for (const d of derived) {
  const x = d[7]; if (!x || !x.p) continue;
  if (x.p.startsWith('id:')) { x.p = x.p.slice(3); delete x.py; continue; }
  const k = x.p.slice(4);
  const hit = derived.find(e => e[0].startsWith('map-' + slug(k) + '-') && readable(k) === e[1] && e[6].includes(x.py));
  if (hit) x.p = hit[0]; else { x.pn = readable(k); delete x.p; }
  delete x.py;
}
console.log(`  derived      ${derived.length} records from ${seenBy.size} map names `
  + `(${derived.filter(d => d[3] === 'peoples').length} peoples/culture zones)`);
console.log(`  map coverage ${nNamed} named features: ${nCurated} curated, ${nNamed - nCurated - nExcluded} derived, `
  + `${nExcluded} excluded (${[...NOT_A_TERRITORY].join(', ')})`);

const payload = {
  years: YEARS,
  polities: polities.map(p => ({
    id: p.id, name: p.name, note: p.note, region: p.region,
    start: p.start, end: p.end, from: p.from, to: p.to,
    weight: Math.max(0, ...p.weight.map(w => w[1])),
    span: p.span, area: p.area, possible: p.possible, match: p.match,
    ...(PRECEDENCE[p.id] ? { wins: PRECEDENCE[p.id] } : {})
  })),
  stats: {
    derived: derived.length,
    total: polities.length, resolved2: good.length, resolved1: one.length,
    zeroStructural: zeroStructural.length, zeroMiss: zeroMiss.length,
    misses: zeroMiss.map(p => p.id)
  }
};
fs.writeFileSync(OUT, JSON.stringify(payload));
// OFF THE CRITICAL PATH: polities.json is awaited before first paint; these
// 1,700-odd rows are only needed once someone clicks the map or searches, so
// they ship as their own file and subject.ts fetches it after boot. Rows are
// tuples [id, name, region, kind, start, end, seen[], extra?] to keep it small;
// extra = { m?: strings the map draws, p?: ruler id, pn?: ruler name, r?: relation }.
const OUT_DERIVED = path.resolve(ROOT, 'public/data/map-polities.json');
fs.writeFileSync(OUT_DERIVED, JSON.stringify({ years: YEARS, rows: derived }));
console.log(`  wrote        ${OUT_DERIVED}  ${(fs.statSync(OUT_DERIVED).size / 1024).toFixed(0)} KB`);
console.log(`  wrote        ${OUT}  ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
