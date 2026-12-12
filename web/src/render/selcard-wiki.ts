/* eslint-disable @typescript-eslint/no-explicit-any */
// The card's live article: a few lead sentences and a picture from English Wikipedia,
// one query-API request per subject per session (it weighs several candidate titles
// at once), kept in memory and sessionStorage; a page that does not fit shows nothing.

import type { Subject } from './subject';

export interface WikiInfo {
  /** the article's own title, after redirects */
  title: string;
  /** the article, for the attribution link (CC BY-SA) */
  url: string;
  /** two or three sentences of its lead, plain text; '' when it has none */
  extract: string;
  /** a https thumbnail, or null */
  thumb: string | null;
}

/** Names whose own article is the wrong one or missing; '' = no article, do not ask. */
export const OVERRIDE: Readonly<Record<string, string>> = {
  // the map's names
  'bantu': 'Bantu expansion', 'bantou': 'Bantu expansion', 'khoiasan': 'Khoisan',
  'papou': 'Indigenous people of New Guinea', 'papous': 'Indigenous people of New Guinea', 'samis': 'Sámi people', 'saami': 'Sámi people',
  'touareg': 'Tuareg people', 'cimerians': 'Cimmerians', 'semites': 'Semitic people',
  'athabascan': 'Athabaskan languages', 'athabaskan': 'Athabaskan languages',
  'slavonic tribes': 'Early Slavs', 'baltic tribes': 'Balts', 'tungus': 'Tungusic peoples',
  'vedic aryans': 'Indo-Aryan peoples', 'urnfield cultures': 'Urnfield culture', 'magyars': 'Hungarians',
  'japan (warring states)': 'Sengoku period', 'greek city-states': 'Polis',
  'british american colonies': 'Thirteen Colonies', 'burgunds': 'Burgundians', 'paekche': 'Baekje',
  // the corpus's names that are phrases, not titles
  'earth forms': 'History of Earth', 'first life': 'Earliest known life forms',
  'oxygen fills the air': 'Great Oxidation Event',
  'great dying (worst extinction)': 'Permian–Triassic extinction event',
  'dinosaurs wiped out': 'Cretaceous–Paleogene extinction event',
  'out of africa migration': 'Recent African origin of modern humans',
  'stonehenge raised': 'Stonehenge', 'first olympic games': 'Ancient Olympic Games',
  'rome founded (legend)': 'Founding of Rome', 'caesar assassinated': 'Assassination of Julius Caesar',
  'vesuvius buries pompeii': 'Eruption of Mount Vesuvius in 79 AD', 'christianity legalized': 'Edict of Milan',
  'western rome falls': 'Fall of the Western Roman Empire', 'viking age begins (lindisfarne)': 'Viking Age',
  'great schism east/west': 'East–West Schism', 'first crusade launched': 'First Crusade',
  'charles university founded in prague': 'Charles University', 'jan hus burned at konstanz': 'Jan Hus',
  'constantinople falls to ottomans': 'Fall of Constantinople',
  'columbus reaches the americas': 'Voyages of Christopher Columbus',
  "luther's 95 theses — reformation": 'Ninety-five Theses', 'spanish armada defeated': 'Spanish Armada',
  'defenestration of prague': 'Defenestrations of Prague', 'ottomans turned back at vienna': 'Battle of Vienna',
  'great britain formed': 'Acts of Union 1707', 'terror: louis xvi guillotined': 'Execution of Louis XVI',
  'napoleon crowns himself': 'Coronation of Napoleon', 'napoleon freezes in russia': 'French invasion of Russia',
  'waterloo — napoleon done': 'Battle of Waterloo', 'revolutions sweep europe': 'Revolutions of 1848',
  'ussr founded': 'Treaty on the Creation of the USSR', 'hitler takes power': "Adolf Hitler's rise to power",
  'iron curtain descends': 'Iron Curtain', 'prague spring crushed': 'Warsaw Pact invasion of Czechoslovakia',
  'berlin wall falls · velvet revolution': 'Fall of the Berlin Wall',
  'eu founded · czechoslovakia splits': 'Maastricht Treaty', 'russia invades ukraine': 'Russian invasion of Ukraine',
  'egypt unified under one crown': 'Early Dynastic Period (Egypt)', 'great pyramid built': 'Great Pyramid of Giza',
  'hammurabi writes his law code': 'Code of Hammurabi', 'cyrus founds the persian empire': 'Achaemenid Empire',
  "babylon destroys jerusalem's temple": 'Siege of Jerusalem (587 BC)',
  'cleopatra dies — egypt goes roman': 'Death of Cleopatra', 'the hijra — islam begins': 'Hijrah',
  'arab conquests: spain to persia': 'Early Muslim conquests',
  'baghdad founded — islamic golden age': 'Islamic Golden Age', 'saladin rules egypt & syria': 'Saladin',
  'mongols sack baghdad': 'Siege of Baghdad (1258)', "mansa musa's golden hajj": 'Mansa Musa',
  'dutch found cape colony': 'Dutch Cape Colony', 'napoleon invades egypt': 'French invasion of Egypt and Syria',
  'suez canal opens': 'Suez Canal', 'berlin conference carves up africa': 'Berlin Conference',
  'state of israel founded': 'Israeli Declaration of Independence', 'year of africa — 17 nations born': 'Year of Africa',
  'mandela elected president': '1994 South African general election', 'ashoka turns to buddhism': 'Ashoka',
  'qin unifies china': "Qin's wars of unification", 'first shogunate in japan': 'Kamakura shogunate',
  'genghis khan unites the mongols': 'Genghis Khan', 'mongols rule all of china': 'Yuan dynasty',
  'ming dynasty founded': 'Ming dynasty', "zheng he's treasure fleets": 'Ming treasure voyages',
  'mughal empire founded': 'Mughal Empire', 'east india company chartered': 'East India Company',
  'tokugawa shogunate — japan closes': 'Sakoku', 'qing dynasty takes china': 'Transition from Ming to Qing',
  'plassey: british rule in india begins': 'Battle of Plassey', 'opium war humiliates china': 'First Opium War',
  'perry forces japan open': 'Perry Expedition', 'last emperor: qing falls': '1911 Revolution',
  'india independent, partitioned': 'Partition of India', 'deng opens china': 'Reform and opening up',
  'india liberalizes': 'Economic liberalisation in India', 'first peoples reach the americas': 'Settlement of the Americas',
  'maya classic period': 'Maya civilization', 'vikings land in newfoundland': "L'Anse aux Meadows",
  'tenochtitlan founded': 'Tenochtitlan', 'cortés destroys the aztecs': 'Spanish conquest of the Aztec Empire',
  'pizarro seizes the inca': 'Spanish conquest of the Inca Empire', 'jamestown — english america begins': 'Jamestown, Virginia',
  'mayflower lands': 'Mayflower', 'declaration of independence': 'United States Declaration of Independence',
  'treaty of paris: usa recognized': 'Treaty of Paris (1783)', 'us constitution written': 'Constitution of the United States',
  'bolívar & latin american independence': 'Spanish American wars of independence',
  'slavery abolished in the us': 'Thirteenth Amendment to the United States Constitution',
  'canada confederates': 'Canadian Confederation', 'wall street crash — great depression': 'Wall Street crash of 1929',
  'un founded · us superpower era': 'United Nations', 'global financial crisis': '2008 financial crisis',
  'alexander conquers the east': 'Wars of Alexander the Great',
  'gregorian chant codified': 'Gregorian chant', 'guido invents staff notation': 'Guido of Arezzo',
  "opera born (monteverdi's orfeo)": "L'Orfeo", "vivaldi's four seasons": 'The Four Seasons (Vivaldi)',
  'eroica — romanticism opens': 'Symphony No. 3 (Beethoven)', "beethoven's ninth": 'Symphony No. 9 (Beethoven)',
  'smetana begins má vlast': 'Má vlast', 'recorded sound (phonograph)': 'Phonograph',
  'rite of spring riot': 'The Rite of Spring', 'jazz age roars': 'Jazz Age', "rock'n'roll breaks out": 'Rock and roll',
  'hip-hop born in the bronx': 'Hip-hop', 'mtv: video kills the radio star': 'MTV',
  'thales predicts an eclipse': 'Eclipse of Thales', 'plato founds the academy': 'Platonic Academy',
  'archimedes at work': 'Archimedes', 'paper invented in china': 'History of paper',
  'ptolemy maps the cosmos (wrongly)': 'Almagest', 'first university (bologna)': 'University of Bologna',
  'al-khwarizmi writes the algebra book': 'The Compendious Book on Calculation by Completion and Balancing',
  "gutenberg's printing press": 'Printing press', 'copernicus: earth moves': 'De revolutionibus orbium coelestium',
  'galileo points a telescope up': 'Sidereus Nuncius', "newton's principia": 'Philosophiæ Naturalis Principia Mathematica',
  'the encyclopédie — enlightenment engine': 'Encyclopédie', "watt's steam engine goes commercial": 'Watt steam engine',
  "adam smith's wealth of nations": 'The Wealth of Nations', 'first vaccine (smallpox)': 'Smallpox vaccine',
  'faraday: electricity from motion': "Faraday's law of induction", "darwin's origin of species": 'On the Origin of Species',
  "marx's das kapital": 'Das Kapital', 'das kapital volume i': 'Das Kapital', "mendeleev's periodic table": 'Periodic table',
  'electric light bulb': 'Incandescent light bulb', 'first automobile': 'Benz Patent-Motorwagen',
  'first powered flight': 'Wright Flyer', "einstein's miracle year": 'Annus mirabilis papers',
  'penicillin discovered': 'Penicillin', 'turing defines computation': 'Turing machine',
  'transistor invented': 'Transistor', 'sputnik — space age': 'Sputnik 1', 'world wide web proposed': 'World Wide Web',
  'jan amos komenský (comenius)': 'John Amos Comenius', 'homo sapiens appears': 'Early modern human',
  // a lane's own beats (Mozart's life): the head of the phrase names a different thing
  'grand tour: munich, paris, london': '',
};

const API = 'https://en.wikipedia.org/w/api.php';
const STORE = 'tl-wiki:1:';
/** a note shorter than this is a single fact, not a description */
export const SHORT_NOTE = 40;

const MEM = new Map<string, WikiInfo | null>();
const PENDING = new Map<string, Promise<WikiInfo | null>>();

/** Does this subject want the live article's TEXT? (The picture is always welcome.) */
export const wantsWikiText = (s: Subject) => !s.minimal && (s.note || '').trim().length < SHORT_NOTE;

/** What is already known for this id, without asking: info, null (none), or undefined (not asked). */
export function wikiKnown(id: string): WikiInfo | null | undefined {
  if (MEM.has(id)) return MEM.get(id)!;
  try {
    const raw = sessionStorage.getItem(STORE + id);
    if (raw !== null) {
      const v = raw === '0' ? null : (JSON.parse(raw) as WikiInfo);
      MEM.set(id, v);
      return v;
    }
  } catch { /* private mode, or a malformed entry: ask again */ }
  return undefined;
}

/** A thumbnail that 404s or will not decode is a miss, and stays one. */
export function wikiThumbFailed(id: string) {
  const v = MEM.get(id);
  if (v && v.thumb) MEM.set(id, { ...v, thumb: null });
}

/** The article for this subject, once per session. Never rejects; null for every flavour of "no". */
export function wikiFor(s: Subject): Promise<WikiInfo | null> {
  const id = s.id;
  const known = wikiKnown(id);
  if (known !== undefined) return Promise.resolve(known);
  const p = PENDING.get(id);
  if (p) return p;
  const titles = candidates(s);
  const req = (async () => {
    let info: WikiInfo | null = null, sure = false;
    try {
      if (!titles.length || typeof fetch !== 'function') { sure = true; throw 0; }
      const q = new URLSearchParams({
        action: 'query', format: 'json', formatversion: '2', origin: '*', redirects: '1',
        prop: 'extracts|pageimages|pageprops|info', inprop: 'url',
        exintro: '1', explaintext: '1', exlimit: 'max',
        piprop: 'thumbnail', pithumbsize: '160', pilimit: 'max',
        ppprop: 'disambiguation', titles: titles.join('|'),
      });
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), 8000) : 0;
      const r = await fetch(`${API}?${q}`, { headers: { accept: 'application/json' }, signal: ctl?.signal });
      clearTimeout(timer);
      if (r.ok) { info = pick(s, titles, await r.json()); sure = true; }
    } catch { /* offline, blocked, aborted — the card stays as it was */ }
    MEM.set(id, info);
    if (sure) { try { sessionStorage.setItem(STORE + id, info ? JSON.stringify(info) : '0'); } catch { /* full or private */ } }
    PENDING.delete(id);
    return info;
  })();
  PENDING.set(id, req);
  return req;
}

// ── which titles to ask ──────────────────────────────────────────────────────

const PEOPLE_WORD = /\b(culture|complex|tribes?|farmers|hunters?|gatherers|nomads|pastoralists|states|chiefdoms|peoples?|foraging)\b/i;

const overrideOf = (name: string): string | undefined => {
  const k = name.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(OVERRIDE, k) ? OVERRIDE[k] : undefined;
};

/** At most five titles: the override alone, else the name and its kind-shaped variants. */
export function candidates(s: Subject): string[] {
  if (s.minimal) return [];
  const name = s.name.normalize('NFC').replace(/[#<>[\]{}|_]/g, ' ').replace(/\s+/g, ' ').trim();
  const o = overrideOf(name);
  if (o !== undefined) return o ? [o] : [];
  const bare = name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const paren = /\(([^)]+)\)/.exec(name)?.[1]?.trim() || '';
  const head = bare.split(/\s+[—–·]\s+|:\s+/)[0].trim();
  const out = [name, bare, head];
  if (s.type === 'zone' && !PEOPLE_WORD.test(bare)) out.push(`${bare} people`, `${bare} culture`);
  if (s.type === 'polity' && !/\s/.test(bare)) out.push(`${bare} dynasty`, `Kingdom of ${bare}`);
  if (paren && /^[\p{L}\s'’-]+$/u.test(paren)) out.push(paren);
  const seen = new Set<string>();
  return out.filter(t => {
    const k = t.toLowerCase();
    if (!t || t.length > 200 || !/\p{L}/u.test(t) || seen.has(k)) return false;
    seen.add(k); return true;
  }).slice(0, 5);
}

// ── which answer to believe ──────────────────────────────────────────────────

const NOT_IT = /^[^.]{0,160}?\b(?:is|was) an? (?:[\w-]+ ){0,3}(?:city|town|village|municipality|commune|river|lake|mountain|island|surname|given name|family name|genus|species|album|song|film|band|novel)\b/i;
const POLITY_WORD = /\b(people|peoples|tribe|tribes|tribal|nations?|ethnic|ethnolinguistic|culture|cultures|civili[sz]ation|state|states|kingdom|empire|dynasty|country|confedera(?:cy|tion)|sultanate|khanate|khaganate|emirate|caliphate|duchy|principality|republic|colony|colonies|protectorate|territory|province|chiefdom|realm|polity|shogunate|monarchy|clan|federation|league|society|speakers|languages?|migrations?|expansion|archaeological|horizon|period|dominion|county|electorate|mandate|viceroyalty|reservation|community|communities|group)\b/i;
const REGION: Record<string, RegExp> = {
  EU: /\b(Europe|European|Brit|England|English|France|French|German|Ital|Spain|Spanish|Portug|Greek|Greece|Roman|Rome|Scandinavia|Norse|Pol(?:and|ish)|Russia|Baltic|Balkan|Celt|Gaul|Iberia|Slav|Hungar|Bohemia|Czech|Austria|Dutch|Netherlands|Ireland|Irish|Scot|Fin(?:land|nish|nic)|Swed|Norw|Den(?:mark|ish)|Ukrain|Lithuan|Byzant|Mediterranean)/i,
  ME: /\b(Africa|Middle East|Near East|Arab|Egypt|Persia|Iran|Iraq|Mesopotamia|Anatolia|Turk|Levant|Syria|Israel|Jud|Sahara|Nile|Ethiopia|Maghreb|Berber|Ottoman|Yemen|Caucas|Armenia|Mediterranean)/i,
  AS: /\b(Asia|China|Chinese|India|Japan|Korea|Mongol|Siberia|Tibet|Vietnam|Burm|Myanmar|Thai|Khmer|Cambodia|Indonesia|Malay|Philippin|Pacific|Oceania|Australia|Aborig|Papua|Melanesia|Polynesia|Steppe|Turkic|Persia|Afghan|Pakistan|Bengal|Sri Lanka|Nepal|Kazakh|Uzbek)/i,
  AM: /\b(America|Native|Indigenous|Canad|Mexic|Mesoamerica|And(?:es|ean)|Inca|Maya|Aztec|Brazil|Argentin|Peru|Chile|Colombia|Venezuel|Caribbean|Amazon|Patagonia|Alaska|Arctic|Inuit|Greenland|First Nations|Pueblo|Mississippi|California|Texas|Florida|Oregon|Washington|Wisconsin)/i,
};

/** Every year or span the text names, as [from, to]; BCE negative. */
function spansIn(text: string): [number, number][] {
  const out: [number, number][] = [];
  const bc = (m: string | undefined) => !!m && /B\.?C/i.test(m);
  let t = text.replace(/\b(\d{1,2})(?:st|nd|rd|th)[\s-]+(centur(?:y|ies)|millenni(?:um|a))(\s+B\.?C\.?E?\.?)?/gi, (_, n, unit, era) => {
    const size = /centur/i.test(unit) ? 100 : 1000, k = Number(n);
    out.push(bc(era) ? [-k * size, -(k - 1) * size] : [(k - 1) * size, k * size]);
    return ' ';
  });
  t = t.replace(/\b(\d{1,5})\s*(B\.?C\.?E?\.?)/g, (_, n) => { out.push([-Number(n), -Number(n)]); return ' '; });
  t = t.replace(/\b(?:AD|CE)\s*(\d{1,4})\b|\b(\d{1,4})\s*(?:AD|CE)\b/g, (_, a, b) => { const y = Number(a ?? b); out.push([y, y]); return ' '; });
  for (const m of t.matchAll(/\b(1\d{3}|20\d{2})\b/g)) { const y = Number(m[1]); out.push([y, y]); }
  return out;
}

function periodHit(s: Subject, text: string): boolean {
  if (!Number.isFinite(s.start) || s.start < -20000) return false;
  const end = Math.max(s.start, s.end);
  const pad = Math.max(100, (end - s.start) * 0.2);
  return spansIn(text).some(([a, b]) => b >= s.start - pad && a <= end + pad);
}

const regionHit = (s: Subject, text: string) => !!(s.band && REGION[s.band]?.test(text));

/** Two or three sentences of the lead, at most ~300 characters, IPA debris removed. */
export function trimExtract(raw: string): string {
  const para = (raw || '').split(/\n+/).map(x => x.trim()).find(x => x.length > 40) || '';
  const clean = para
    .replace(/\s*\([^()]*\b[a-zə]*[A-Z]{2,}[a-zə]*-[^()]*\)/g, '')   // "( KOY-sahn)": a respelled pronunciation
    .replace(/\(\s*(?:[;,]\s*)*\)/g, '')               // "( )" and "( ; )" left by stripped pronunciations
    .replace(/\(\s*[;,]\s*/g, '(')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!clean) return '';
  // a stop ends a sentence unless it ends an initial, "c." or a common abbreviation
  const parts = clean.split(/(?<=[.!?])\s+(?=[A-Z"“(])/);
  const sents: string[] = [];
  for (const p of parts) {
    const prev = sents[sents.length - 1];
    if (prev && /(?:\b[A-Z]|\bc|\bca|\bSt|\bMt|\bDr|\bMr|\bMrs|\bvs|\be\.g|\bi\.e|\bNo|\bJr|\bSr)\.$/.test(prev)) sents[sents.length - 1] = prev + ' ' + p;
    else sents.push(p);
  }
  let out = '';
  for (const x of sents) {
    if (out && (out.length + 1 + x.length > 300 || sents.indexOf(x) >= 3)) break;
    out = out ? out + ' ' + x : x;
  }
  if (out.length > 420) out = out.slice(0, 400).replace(/\s+\S*$/, '') + '…';
  return out;
}

/** The best page among the answers, or null. */
function pick(s: Subject, titles: string[], j: any): WikiInfo | null {
  const q = j?.query; if (!q) return null;
  const hop = new Map<string, string>();
  for (const m of [...(q.normalized || []), ...(q.redirects || [])]) if (m?.from && m?.to) hop.set(m.from, m.to);
  const pages = new Map<string, any>();
  for (const p of (q.pages || [])) if (p?.title) pages.set(p.title, p);
  const isOverride = !!overrideOf(s.name);
  const statey = s.type === 'polity' || s.type === 'zone';
  let best: WikiInfo | null = null, bestScore = -1;
  titles.forEach((t, i) => {
    let at = t;
    for (let n = 0; n < 4 && hop.has(at); n++) at = hop.get(at)!;
    const p = pages.get(at);
    if (!p || p.missing || p.invalid || p.pageprops?.disambiguation !== undefined) return;
    const raw = String(p.extract || '');
    const lead = raw.slice(0, 900);
    if (lead.length < 40 || NOT_IT.test(lead)) return;
    if (statey && !isOverride && !POLITY_WORD.test(lead.slice(0, 400))) return;
    const ph = periodHit(s, lead), rh = regionHit(s, lead);
    // a guess (a variant, or a name only the map vouches for) must show it is about this time or place
    if (!isOverride && (i > 0 || s.onMaps) && !ph && !rh) return;
    const score = (ph ? 2 : 0) + (rh ? 1 : 0) + (i === 0 ? 0.5 : 0);
    if (score <= bestScore) return;
    const src = p.thumbnail?.source;
    bestScore = score;
    best = {
      title: p.title,
      url: typeof p.fullurl === 'string' && /^https:\/\//.test(p.fullurl)
        ? p.fullurl : `https://en.wikipedia.org/wiki/${encodeURIComponent(String(p.title).replace(/ /g, '_'))}`,
      extract: trimExtract(raw),
      thumb: typeof src === 'string' && /^https:\/\//.test(src) ? src : null,
    };
  });
  return best;
}
