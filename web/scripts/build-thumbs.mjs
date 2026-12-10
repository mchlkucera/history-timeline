/**
 * build-thumbs.mjs — one tiny picture per Timeline bar, decided at build time.
 *
 *   node scripts/build-thumbs.mjs            # resumes from the cache
 *   node scripts/build-thumbs.mjs --fresh    # ignores it
 *
 * Writes public/data/thumbs.json = { [barId]: { src, kind } }, committed. Run by
 * hand when the corpus grows; nothing in `npm run build` calls the network.
 *
 * WHY AT BUILD TIME. The selection card asks Wikipedia for ONE subject when it
 * opens (selcard-icons.ts thumbFor). The Timeline draws dozens of bars and
 * redraws on every pan, so asking per bar at runtime would be a request storm.
 * Here the asking happens once, and the app only fetches the pictures.
 *
 * WHAT PICTURE, BY KIND OF BAR
 *   polity  → its FLAG (Wikidata P41), else its COAT OF ARMS (P94), else the
 *             article's lead image. A flag is the one mark a state chose for
 *             itself, and it stays legible at 16 px where a map would not.
 *   person  → the PORTRAIT (Wikidata P18), else the lead image.
 *   other   → the article's lead image, else Wikidata P18.
 * Only free files on Wikimedia Commons are used (pageimages pilicense=free, and
 * Wikidata only ever points at Commons), so an en.wikipedia fair-use logo can
 * never end up in the app.
 *
 * HOW A BAR FINDS ITS ARTICLE. The WIKI table below names the article for
 * every bar whose own name would land wrong (a disambiguation page, a modern
 * state for a medieval one, a descriptive phrase). Otherwise the bar's name is
 * tried, then the name cut at " — " / ": " / " (", then without a leading
 * "The ". Disambiguation pages never count. For a person, Wikidata's birth year
 * is checked against the bar's start and a mismatch is reported as doubtful.
 *
 * THE URL. Commons thumbnails are only served at standard widths now — 60px
 * answers 200, 64px answers 400 — so every picture is the 60px step
 * (`…/thumb/a/ab/File.svg/60px-File.svg.png`, an SVG flag as its PNG render).
 * That is 3.3x an 18px chip: enough for any screen. Every URL is HEAD-checked
 * before it is written; one that fails falls through to the next candidate.
 *
 * POLITENESS. Batched APIs (50 titles per Wikipedia query, 20 entities per
 * Wikidata call), at most 4 requests in flight, retries with backoff that
 * honours Retry-After, a descriptive User-Agent with no personal data, and a
 * resumable cache at <repo>/.cache/thumbs-cache.json (gitignored) so a re-run
 * costs nothing but the bars that are new.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { collectItems, WEB, DATA } from './thumbs-items.mjs';

const UA = 'history-timeline-build/1.0 (thumbnail manifest)';
const WIDTH = 60;
const CONCURRENCY = 4;
const OUT = path.join(DATA, 'thumbs.json');
const CACHE_FILE = path.resolve(WEB, '../.cache/thumbs-cache.json');

/* ── THE ARTICLE TABLE ────────────────────────────────────────────────────────
   Keys are bar ids (polities by their bare polity id). A value of null means
   "deliberately no picture": the bar keeps the canvas's plain chip. */
const SKIP = null;
const WIKI = {
  // ── polities ──
  'clovis-culture': 'Clovis culture',
  'olmec-civilization': 'Olmecs',
  'zapotec-civilization': 'Zapotec civilization',
  'maya-city-states': 'Maya civilization',
  'toltec-empire': 'Toltec',
  'chavin-culture': 'Chavín culture',
  'moche-civilization': 'Moche culture',
  'tiwanaku-empire': 'Tiwanaku',
  'iroquois-confederacy': 'Haudenosaunee',
  'comanche-empire': 'Comancheria',
  'new-spain': 'New Spain',
  'portuguese-brazil': 'Colonial Brazil',
  'aboriginal-australian-nations': 'Aboriginal Australians',
  'lapita-polynesian-expansion': 'Lapita culture',
  'maori-aotearoa': 'Māori people',
  'shang-dynasty': 'Shang dynasty',
  'zhou-dynasty': 'Zhou dynasty',
  'qin-dynasty': 'Qin dynasty',
  'xiongnu': 'Xiongnu',
  'han-dynasty': 'Han dynasty',
  'three-kingdoms': 'Three Kingdoms',
  'jin-dynasty': 'Jin dynasty (266–420)',          // not the Jurchen Jin (1115–1234)
  'yamato-japan': 'Kofun period',                  // 'Yamato period' has no free picture
  'gokturk-khaganate': 'Göktürks',
  'sui-dynasty': 'Sui dynasty',
  'tang-dynasty': 'Tang dynasty',
  'heian-japan': 'Heian period',
  'dai-viet': 'Đại Việt',
  'song-dynasty': 'Song dynasty',
  'kamakura-shogunate': 'Kamakura shogunate',
  'ashikaga-shogunate': 'Ashikaga shogunate',
  'ming-dynasty': 'Ming dynasty',
  'tokugawa-shogunate': 'Tokugawa shogunate',
  'qing-dynasty': 'Qing dynasty',
  'republic-of-china': 'Republic of China (1912–1949)',
  'republic-of-india': 'India',
  'peoples-republic-of-china': 'China',
  'minoan-civilization': 'Minoan civilization',
  'urnfield-culture': 'Urnfield culture',
  'celtic-culture': 'Celts',
  'greek-city-states': 'Ancient Greece',
  'macedon': 'Macedonia (ancient kingdom)',        // not North Macedonia, not the Greek region
  'frankish-empire': 'Francia',
  'norse-vikings': 'Vikings',
  'kievan-rus': "Kievan Rus'",
  'england': 'Kingdom of England',                  // not the modern constituent country
  'kingdom-of-france': 'Kingdom of France',
  'french-empire': 'French colonial empire',        // 1792–1962: the tricolour's empire, not Napoleon's alone
  'dutch-empire': 'Dutch Empire',
  'polish-lithuanian-commonwealth': 'Polish–Lithuanian Commonwealth',
  'norway': 'Kingdom of Norway (872–1397)',         // the medieval kingdom, not today's state
  'norway-1905': 'Norway',
  'denmark': 'Denmark',
  'sweden': 'Sweden',                               // 970–2026: one kingdom throughout
  'sweden-norway': 'Union between Sweden and Norway',
  'habsburg-monarchy': 'Habsburg monarchy',
  'prussia': 'Kingdom of Prussia',                  // 1701–1871, not the duchy or the Free State
  'nazi-germany': SKIP,                             // its flag and arms are swastikas: owner's call
  'muscovy': 'Grand Duchy of Moscow',
  'russian-federation': 'Russia',
  'hittite-empire': 'Hittites',
  'phoenicia-carthage': 'Phoenicia',
  'achaemenid-persia': 'Achaemenid Empire',
  'kingdom-of-kush': 'Kingdom of Kush',             // not the Hindu Kush, not the biblical Cush
  'nok-culture': 'Nok culture',
  'aksum': 'Kingdom of Aksum',
  'sassanid-persia': 'Sasanian Empire',
  'safavid-persia': 'Safavid Iran',
  'colonial-africa': 'Scramble for Africa',
  'ancient-egypt': 'Ancient Egypt',
  'iran': 'Iran',
  'georgia': 'Georgia (country)',                   // none in the corpus today; kept for when one is
  'congo': 'Kingdom of Kongo',
  'benin': 'Kingdom of Benin',
  // ── people ──
  'entity:Jan Amos Komenský (Comenius)': 'John Amos Comenius',
  'entity:Jesus of Nazareth': 'Jesus',
  'entity:Cleopatra': 'Cleopatra',
  'entity:Charlemagne': 'Charlemagne',
  'lane:RL:jesus-of-nazareth': 'Jesus',
  'lane:RL:saint-augustine': 'Augustine of Hippo',
  'lane:RL:saint-thomas-aquinas': 'Thomas Aquinas',
  'lane:PH:ibn-rushd-averroes': 'Averroes',
  'lane:MD:ibn-sina-avicenna': 'Avicenna',
  'lane:CZ:charles-iv': 'Charles IV, Holy Roman Emperor',
  'lane:FM:georges-melies': 'Georges Méliès',
  'lane:FM:agnes-varda': 'Agnès Varda',
  // ── other bars: phrases and disambiguations ──
  'event:Alexander conquers the East': 'Wars of Alexander the Great',
  'event:Black Death kills a third of Europe': 'Black Death',
  'event:Arab conquests: Spain to Persia': 'Early Muslim conquests',
  'event:Maurya Empire unites India': 'Maurya Empire',
  'event:Gupta golden age of India': 'Gupta Empire',
  "event:Zheng He's treasure fleets": 'Ming treasure voyages',
  'event:Opium War humiliates China': 'First Opium War',
  'event:Olmec — first American civilization': 'Olmecs',
  'event:Maya classic period': 'Maya civilization',
  'event:Cortés destroys the Aztecs': 'Spanish conquest of the Aztec Empire',
  'event:Bolívar & Latin American independence': 'Spanish American wars of independence',
  'event:US Civil War': 'American Civil War',
  'event:Grand tour: Munich, Paris, London': 'Mozart family grand tour',
  'event:Three Italian journeys': 'Mozart in Italy',
  'event:The Cold War': 'Cold War',
  'event:The Silk Road': 'Silk Road',
  'lane:AR:realism': 'Realism (arts)',
  'lane:AR:symbolism': 'Symbolism (movement)',
  'lane:AR:constructivism': 'Constructivism (art)',
  'lane:AR:viennese-classicism': 'Classical period (music)',
  'lane:AR:pop-art': 'Pop art',
  'lane:DS:swiss-style': 'International Typographic Style',
  'lane:DS:mid-century-modern': 'Mid-century modern',
  'lane:DS:postmodern-design': 'Postmodern architecture',
  'lane:DS:digital-product-design': 'User interface design',
  'lane:LT:homeric-epics': 'Homer',
  'lane:LT:golden-age-of-latin-literature': 'Latin literature',
  'lane:LT:sanskrit-epics': 'Mahabharata',
  'lane:LT:medieval-romance': 'Chivalric romance',
  'lane:LT:rise-of-the-novel': 'Novel',
  'lane:LT:romanticism-in-literature': 'Romanticism',
  'lane:LT:literary-naturalism': 'Naturalism (literature)',
  'lane:LT:literary-modernism': 'Modernist literature',
  'lane:FM:silent-film-era': 'Silent film',
  'lane:FM:indian-cinema': 'Cinema of India',
  'lane:FM:german-expressionist-cinema': 'German Expressionism',
  'lane:FM:soviet-montage': 'Soviet montage theory',
  'lane:FM:hollywood-studio-system': 'Studio system',
  'lane:FM:hollywood-production-code': 'Hays Code',
  'lane:FM:japanese-golden-age-cinema': 'Cinema of Japan',
  'lane:FM:blockbuster-era': 'Blockbuster (entertainment)',
  'lane:FM:streaming-era': 'Streaming media',
  'lane:RL:christianisation-of-europe': 'Christianization',
  'lane:RL:latin-christendom': 'Latin Church',
  'lane:RL:secularisation-in-the-west': 'Secularization',
  'lane:RL:modern-missionary-movement': 'Christian mission',
  'lane:PH:british-empiricism': 'Empiricism',
  'lane:PH:phenomenology': 'Phenomenology (philosophy)',
  'lane:RL:buddhist-expansion-across-asia': 'Silk Road transmission of Buddhism',
  'lane:RL:chan-and-zen-buddhism': 'Zen',
  'lane:RL:evangelical-revivalism': 'Evangelicalism',
  'spread:columbian-exchange': 'Columbian exchange',
  'lane:PH:the-enlightenment': 'Age of Enlightenment',
  'lane:PH:german-idealism': 'German idealism',
  'lane:PI:the-enlightenment-in-politics': 'Age of Enlightenment',
  'lane:PI:marxism-leninism': 'Marxism–Leninism',
  'lane:PI:keynesian-consensus': 'Post-war consensus',
  'lane:PI:the-new-left': 'New Left',
  'lane:EC:the-neoliberal-turn': 'Neoliberalism',
  'lane:TE:roman-aqueducts-and-concrete': 'Roman aqueduct',
  'lane:TE:the-waterwheel': 'Water wheel',
  'lane:TE:the-european-windmill': 'Windmill',
  'lane:TE:the-mechanical-clock': 'Clock',
  'lane:TE:steam-power': 'Steam engine',
  'lane:TE:plastics': 'Plastic',
  'lane:TE:the-silicon-age': 'Information Age',
  'lane:TE:containerised-shipping': 'Containerization',
  'lane:MD:humoral-medicine': 'Humorism',
  'lane:MD:medieval-islamic-medicine': 'Medicine in the medieval Islamic world',
  'lane:MD:the-sanitary-movement': 'Sanitation',
  'lane:MD:the-antibiotic-era': 'Antibiotic',
  'lane:EX:out-of-africa-dispersal': 'Recent African origin of modern humans',
  'lane:EX:polynesian-expansion': 'Polynesian navigation',
  'lane:EX:indian-ocean-monsoon-trade': 'Indian Ocean trade',
  'lane:EX:trans-saharan-caravan-trade': 'Trans-Saharan trade',
  'lane:EX:search-for-the-northwest-passage': 'Northwest Passage',
  'lane:EX:manila-galleon-route': 'Manila galleon',
  'lane:CZ:house-of-luxembourg-in-bohemia': 'House of Luxembourg',
  'lane:CZ:kutn-hora-silver-boom': 'Kutná Hora',
  'lane:CZ:habsburg-rule-in-the-czech-lands': 'Kingdom of Bohemia',
  'lane:CZ:bohemian-counter-reformation': 'Counter-Reformation',
  'lane:CZ:germans-in-the-czech-lands': 'German Bohemians',
  'lane:CZ:bohemia-as-austria-s-workshop': SKIP,
  'lane:CZ:communist-czechoslovakia': 'Czechoslovak Socialist Republic',
  'lane:CZ:normalization': 'Normalization (Czechoslovakia)',
  'spread:agriculture': 'Neolithic Revolution',
  'spread:bronze-age': 'Bronze',
  'spread:ironworking': 'Ferrous metallurgy',
  'spread:printing': 'Printing',
  'spread:vaccination': 'Vaccination',
  'spread:railways': 'Rail transport',
  'spread:telecommunications': 'Telegraphy',
  'spread:enlightenment': 'Age of Enlightenment',
  'spread:internet': 'Internet',
};

/* Where Wikidata has no fitting mark for the bar's span, the file is named here. */
const FILE = {
  'polity:french-empire': ['Flag of France.svg', 'flag'],
  'polity:holy-roman-empire': ['Banner of the Holy Roman Emperor with haloes (1430-1806).svg', 'flag'],
};

const args = new Set(process.argv.slice(2));

// ── cache ────────────────────────────────────────────────────────────────────
const cache = (!args.has('--fresh') && fs.existsSync(CACHE_FILE))
  ? JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'))
  : {};
cache.wp ??= {};   // title asked → { title, qid, image, disambig, missing }
cache.wd ??= {};   // qid → { P41: [...], P94: [...], P18: [...], born, inception }
cache.head ??= {}; // url → HTTP status
cache.commons ??= {}; // file → { text } (description + visible categories, for the state checks)
const saveCache = () => {
  fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache));
};

// ── polite fetch ─────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function get(url, { method = 'GET', tries = 5 } = {}) {
  let wait = 1000;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { method, headers: { 'user-agent': UA, 'api-user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
      if (r.status === 429 || r.status >= 500) {
        const ra = Number(r.headers.get('retry-after'));
        await sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : wait);
        wait *= 2;
        continue;
      }
      return r;
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(wait); wait *= 2;
    }
  }
  throw new Error(`gave up: ${url}`);
}

/** Run fn over items, at most `n` at a time. */
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; await fn(items[k], k); }
  }));
}
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

// ── Wikipedia: titles → page, Wikidata id, free lead image ───────────────────
async function resolveTitles(titles) {
  const todo = [...new Set(titles)].filter(t => !(t in cache.wp));
  await pool(chunk(todo, 50), CONCURRENCY, async (batch) => {
    const u = new URL('https://en.wikipedia.org/w/api.php');
    Object.entries({
      action: 'query', format: 'json', formatversion: '2', redirects: '1',
      prop: 'pageprops|pageimages', ppprop: 'wikibase_item|disambiguation',
      piprop: 'name', pilicense: 'free', pilimit: '50', titles: batch.join('|'),
    }).forEach(([k, v]) => u.searchParams.set(k, v));
    const j = await (await get(u)).json();
    const q = j.query || {};
    const hop = new Map();
    for (const n of q.normalized || []) hop.set(n.from, n.to);
    for (const r of q.redirects || []) hop.set(r.from, r.to);
    const byTitle = new Map((q.pages || []).map(p => [p.title, p]));
    for (const t of batch) {
      let cur = t;
      for (let k = 0; k < 4 && hop.has(cur); k++) cur = hop.get(cur);
      const p = byTitle.get(cur);
      cache.wp[t] = !p || p.missing || p.invalid
        ? { missing: true }
        : { title: p.title, qid: p.pageprops?.wikibase_item || null, image: p.pageimage || null, disambig: p.pageprops?.disambiguation !== undefined };
    }
    saveCache();
  });
}

// ── Wikidata: flags, arms, portraits, birth years ────────────────────────────
const yearOf = (snak) => {
  const t = snak?.datavalue?.value?.time;
  const m = typeof t === 'string' && /^([+-]\d+)-/.exec(t);
  return m ? Number(m[1]) : null;
};
const files = (claims, pid) => (claims[pid] || [])
  .filter(c => c.rank !== 'deprecated' && c.mainsnak?.datavalue?.value)
  .map(c => ({
    file: c.mainsnak.datavalue.value, rank: c.rank,
    from: yearOf(c.qualifiers?.P580?.[0]), to: yearOf(c.qualifiers?.P582?.[0]),
  }));

async function resolveEntities(qids) {
  const todo = [...new Set(qids)].filter(q => q && !(q in cache.wd));
  await pool(chunk(todo, 20), CONCURRENCY, async (batch) => {
    const u = `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${batch.join('|')}`;
    const j = await (await get(u)).json();
    for (const q of batch) {
      const claims = j.entities?.[q]?.claims || {};
      cache.wd[q] = {
        P41: files(claims, 'P41'), P94: files(claims, 'P94'), P18: files(claims, 'P18'),
        born: yearOf(claims.P569?.[0]?.mainsnak), inception: yearOf(claims.P571?.[0]?.mainsnak),
      };
    }
    saveCache();
  });
}

// ── Commons thumbnail URL ────────────────────────────────────────────────────
/** The 60px Commons thumbnail of a file, or null for a type with no simple thumb. */
export function commonsThumb(file) {
  const name = String(file).trim().replace(/ /g, '_');
  const ext = (/\.([a-z0-9]+)$/i.exec(name)?.[1] || '').toLowerCase();
  const md5 = crypto.createHash('md5').update(name, 'utf8').digest('hex');
  const enc = encodeURIComponent(name);
  const base = `https://upload.wikimedia.org/wikipedia/commons/thumb/${md5[0]}/${md5.slice(0, 2)}/${enc}/`;
  if (ext === 'svg') return `${base}${WIDTH}px-${enc}.png`;
  if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) return `${base}${WIDTH}px-${enc}`;
  if (ext === 'tif' || ext === 'tiff') return `${base}lossy-page1-${WIDTH}px-${enc}.jpg`;
  return null;                                     // pdf, djvu, video: no picture worth a chip
}

/** Files Wikidata carries that are not a state's own mark: labelled inventions,
 *  the "16 Great Turkic Empires" set (a 20th-century fantasy), a bare black field. */
const BAD_FILE = /fictitious|conjectural|16_Great_Turkic|^Black_flag\.svg$/i;

/**
 * Pick one file from a Wikidata property for a bar spanning [s, e]. The mark in
 * use at the bar's END wins — the Ottoman crescent of 1844–1922, not its
 * founding banner; today's flag for a state that runs to the present — then a
 * preferred rank, then an undated statement, then the longest overlap. A dated
 * statement that misses the bar entirely is never used (the French colonial
 * empire's only P41 is the pre-1790 royal standard).
 */
function pickFile(list, s, e) {
  const end = Math.min(e, 2026), span = Math.max(1, end - s);
  const scored = (list || []).flatMap((f) => {
    if (BAD_FILE.test(String(f.file).replace(/ /g, '_'))) return [];
    const dated = f.from != null || f.to != null;
    const lo = f.from ?? -Infinity, hi = f.to ?? Infinity;
    const overlap = Math.max(0, Math.min(hi, end) - Math.max(lo, s));
    if (dated && overlap <= 0 && !(lo <= end && hi >= end)) return [];
    const atEnd = dated && lo <= end && hi >= end;
    return [{ f, score: (atEnd ? 4 : 0) + (f.rank === 'preferred' ? 2 : 0) + (dated ? 0 : 1) + Math.min(1, overlap / span) * 0.9 }];
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.f.file ?? null;
}

/* ── STATES: NO MAPS, NO INVENTED FLAGS (coordinator, 2026-12-10) ────────────
   A state's chip is its own mark or nothing. Two rules, read off the file's
   name, its Commons description and its visible categories:
   · a lead image that is a MAP (map, locator, location, extent, territory,
     borders, orthographic) is dropped — at 16 px a map is an unreadable blob,
     and no picture beats that; a lead image is kept only when it reads as an
     emblem, seal, coin, monument, artefact or portrait;
   · a flag or arms described as a reconstruction, conjectural, hypothetical,
     "attributed" or a modern design is dropped, as are four named ones.
   Nazi Germany stays pictureless (WIKI table). */
const INVENTED_FILES = new Set([
  'Flag of Tang Dynasty (China).svg', 'Flag of the Mongol Empire 3.svg',
  'Flag of the Göktürks Khaganate.svg', 'Flag of Zulu.png',
].map(f => f.replace(/ /g, '_')));
const INVENTED = /reconstruct|conjectur|hypothetic|\battributed\b|modern design|fictitious|fantasy/i;
const MAP_NAME = /map|locator|location|extent|territor|borders|orthographic|mapa|carte|karte/i;
const MAP_DESC = /\bmaps?\b|locator|orthographic|\bextent\b|territor/i;
const EMBLEM = /emblem|seal|coat of arms|\barms\b|coin|tetradrachm|drachm|statue|sculpture|relief|monument|temple|pyramid|tower|ruin|palace|portrait|mask|banner|symbol|artefact|artifact|stele|stela|\bdisc\b|spear|cliff dwelling|parthenon|enclosure|puerta|gate|manuscript|illuminat/i;

async function resolveCommons(fileList) {
  const todo = [...new Set(fileList.filter(Boolean).map(f => String(f).replace(/ /g, '_')))].filter(f => !(f in cache.commons));
  await pool(chunk(todo, 20), CONCURRENCY, async (batch) => {
    const text = new Map(batch.map(f => [f, '']));
    const back = new Map(batch.map(f => [`File:${f}`.replace(/_/g, ' '), f]));
    let cont = {};
    for (let round = 0; round < 6 && cont; round++) {
      const u = new URL('https://commons.wikimedia.org/w/api.php');
      Object.entries({
        action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo|categories',
        iiprop: 'extmetadata', iiextmetadatafilter: 'ImageDescription|ObjectName',
        clshow: '!hidden', cllimit: 'max', titles: batch.map(f => `File:${f}`).join('|'), ...cont,
      }).forEach(([k, v]) => u.searchParams.set(k, v));
      const j = await (await get(u)).json();
      for (const pg of j.query?.pages || []) {
        const f = back.get(pg.title);
        if (!f) continue;
        const md = pg.imageinfo?.[0]?.extmetadata || {};
        const desc = [md.ImageDescription?.value, md.ObjectName?.value].filter(Boolean).join(' ').replace(/<[^>]+>/g, ' ');
        const cats = (pg.categories || []).map(c => c.title.replace(/^Category:/, '')).join(' | ');
        text.set(f, `${text.get(f)} ${desc} | ${cats}`);
      }
      cont = j.continue || null;
    }
    for (const [f, t] of text) cache.commons[f] = { text: t.replace(/\s+/g, ' ').trim() };
    saveCache();
  });
}

/** Why a state's candidate picture is refused, or null when it may be used. */
function stateReject(c) {
  const f = String(c.file).replace(/ /g, '_');
  const meta = cache.commons[f]?.text || '';
  if (c.kind === 'flag' || c.kind === 'coa') {
    if (INVENTED_FILES.has(f)) return 'invented (named)';
    const m = INVENTED.exec(`${f} ${meta}`);
    return m ? `invented ("${m[0]}")` : null;
  }
  if (c.kind === 'lead') {
    const name = f.replace(/\.[a-z]+$/i, '');
    const cats = meta.split(' | ').slice(1).join(' | ');
    const m = MAP_NAME.exec(name) || MAP_NAME.exec(cats) || MAP_DESC.exec(meta);
    if (m) return `map ("${m[0]}")`;
    return EMBLEM.test(`${name} ${meta}`) ? null : 'not clearly an emblem';
  }
  return null;
}

async function headOk(url) {
  if (!(url in cache.head)) {
    try { cache.head[url] = (await get(url, { method: 'HEAD' })).status; }
    catch { cache.head[url] = 0; }
  }
  return cache.head[url] === 200;
}

// ── the run ──────────────────────────────────────────────────────────────────
const stripTitle = (n) => {
  const out = [];
  const cut = n.split(/ — |: | \(/)[0].trim();
  if (cut && cut !== n) out.push(cut);
  for (const t of [n, cut]) if (/^The /.test(t)) out.push(t.slice(4));
  return out;
};

const items = collectItems();
const keyOf = (it) => it.group === 'polity' ? it.id.slice('polity:'.length) : it.id;
const candidatesOf = (it) => {
  const k = keyOf(it);
  if (k in WIKI) return WIKI[k] === SKIP ? [] : [WIKI[k]];
  return [it.name, ...stripTitle(it.name)];
};

// Every candidate title is asked up front, in batches; the first usable one wins.
await resolveTitles(items.flatMap(candidatesOf));
const pageOf = new Map();
for (const it of items) {
  for (const t of candidatesOf(it)) {
    const p = cache.wp[t];
    if (p && !p.missing && !p.disambig) { pageOf.set(it.id, p); break; }
  }
}
await resolveEntities([...pageOf.values()].map(p => p.qid));

function picturesOf(it, p) {
  const wd = (p.qid && cache.wd[p.qid]) || {};
  const s = it.start, e = it.end;
  const lead = p.image ? [{ file: p.image, kind: 'lead' }] : [];
  return (FILE[it.id] ? [{ file: FILE[it.id][0], kind: FILE[it.id][1] }] : []).concat(
    it.group === 'polity' ? [{ file: pickFile(wd.P41, s, e), kind: 'flag' }, { file: pickFile(wd.P94, s, e), kind: 'coa' }, ...lead]
    : it.group === 'person' ? [{ file: pickFile(wd.P18, s, e), kind: 'portrait' }, ...lead]
    : [...lead, { file: pickFile(wd.P18, s, e), kind: 'image' }]).filter(c => c.file);
}
await resolveCommons(items.filter(it => it.group === 'polity' && pageOf.has(it.id))
  .flatMap(it => picturesOf(it, pageOf.get(it.id)).map(c => c.file)));

const manifest = {};
const misses = [], doubtful = [], refused = [];
await pool(items, CONCURRENCY, async (it) => {
  const p = pageOf.get(it.id);
  if (!p) { misses.push(`${it.id}  (${candidatesOf(it).length ? 'no article' : 'skipped by WIKI table'})`); return; }
  const wd = (p.qid && cache.wd[p.qid]) || {};
  for (const c of picturesOf(it, p)) {
    const why = it.group === 'polity' ? stateReject(c) : null;
    if (why) { refused.push(`${it.id}  ${c.kind} ${c.file}: ${why}`); continue; }
    const src = commonsThumb(c.file);
    if (!src || !(await headOk(src))) continue;
    manifest[it.id] = { src, kind: c.kind };
    break;
  }
  if (!manifest[it.id]) misses.push(`${it.id}  (article "${p.title}": no usable free image)`);
  if (it.group === 'person' && wd.born != null) {
    const slack = it.start < 0 ? 40 : 3;
    if (Math.abs(wd.born - it.start) > slack) doubtful.push(`${it.id} → "${p.title}" born ${wd.born}, bar starts ${it.start}`);
  }
  if (it.group === 'polity' && wd.inception != null && Math.abs(wd.inception - it.start) > 300) {
    doubtful.push(`${it.id} → "${p.title}" inception ${wd.inception}, bar starts ${it.start}`);
  }
});
saveCache();

// One entry per line, in corpus order, so a re-run's diff reads.
const order = items.map(i => i.id).filter(id => manifest[id]);
fs.writeFileSync(OUT, '{\n' + order.map(id => `${JSON.stringify(id)}:${JSON.stringify(manifest[id])}`).join(',\n') + '\n}\n');

// ── report ───────────────────────────────────────────────────────────────────
const groups = ['polity', 'person', 'other'];
console.log(`thumbs.json: ${order.length}/${items.length} bars, ${(fs.statSync(OUT).size / 1024).toFixed(1)} KB`);
for (const g of groups) {
  const all = items.filter(i => i.group === g), got = all.filter(i => manifest[i.id]);
  const kinds = {};
  for (const i of got) kinds[manifest[i.id].kind] = (kinds[manifest[i.id].kind] || 0) + 1;
  console.log(`  ${g.padEnd(7)} ${got.length}/${all.length} (${Math.round(100 * got.length / all.length)}%)  ${JSON.stringify(kinds)}`);
}
if (misses.length) console.log(`\nno picture (${misses.length}):\n  ` + misses.sort().join('\n  '));
if (refused.length) console.log(`\nrefused state pictures (${refused.length}):\n  ` + refused.sort().join('\n  '));
if (doubtful.length) console.log(`\ndoubtful (${doubtful.length}):\n  ` + doubtful.sort().join('\n  '));
