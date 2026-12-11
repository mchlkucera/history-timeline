/**
 * build-thumbs.mjs — one tiny picture per Timeline bar, decided at build time.
 *
 *   node scripts/build-thumbs.mjs            # resumes from the cache
 *   node scripts/build-thumbs.mjs --fresh    # ignores it
 *   node scripts/build-thumbs.mjs --cached   # Wikipedia + Wikidata from the cache only;
 *                                            # only Commons is asked (new files, HEAD checks)
 *   node scripts/build-thumbs.mjs --kept     # also list the marks that pass the period rule
 *
 * Writes public/data/thumbs.json = { [barId]: { src, kind } }, committed. Run by
 * hand when the corpus grows; nothing in `npm run build` calls the network.
 * A state whose mark fails the period rule (A FLAG ONLY WHERE IT FLEW, below)
 * gets { kind: 'glyph' } with no src: the bar keeps its slot and shows its
 * category icon.
 *
 * WHY AT BUILD TIME. The selection card asks Wikipedia for ONE subject when it
 * opens (selcard-icons.ts thumbFor). The Timeline draws dozens of bars and
 * redraws on every pan, so asking per bar at runtime would be a request storm.
 * Here the asking happens once, and the app only fetches the pictures.
 *
 * WHAT PICTURE, BY KIND OF BAR
 *   polity  → its FLAG (Wikidata P41), else its COAT OF ARMS (P94), else the
 *             article's lead image. A flag is the one mark a state chose for
 *             itself, and it stays legible at 16 px where a map would not —
 *             but only a flag or arms in use for most of the bar's span.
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

/* Where Wikidata has no fitting mark for the bar's span, the file is named here.
   The SWAPS (owner, 2026-12-11) replace a mark that failed the period rule
   below with the state's own period symbol; the file they replaced is noted. */
const FILE = {
  'polity:french-empire': ['Flag of France.svg', 'flag'],
  'polity:holy-roman-empire': ['Banner of the Holy Roman Emperor with haloes (1430-1806).svg', 'flag'],
  // ── swaps ──
  // the illuminated tughra: a black-ink one (Suleiman's SVG) reads as nothing on a dark bar (thumbs.ts isDim)
  'polity:ottoman-empire': ['Tughra of Murad III (retouched).png', 'coa'],         // was Flag of the Ottoman Empire (1844–1922)
  'polity:russian-empire': ['Lesser coat of arms of the Russian Empire.svg', 'coa'], // was Flag of Russia (today's tricolour)
  'polity:spanish-empire': ['Flag of Cross of Burgundy.svg', 'flag'],               // was Flag of Spain (1785–1873, 1875–1931)
  'polity:rattanakosin-kingdom': ['Flag of Siam (1855).svg', 'flag'],               // was Flag of Thailand (the 1917 Trairanga)
  'polity:republic-of-china': ['Flag of the Republic of China.svg', 'flag'],        // was Flags of the Republic of China (1912–1949 composite)
  'polity:england': ['Flag of England.svg', 'flag'],                                // was Royal Standard of England (1198–1340)
  'polity:kingdom-of-france': ['Royal flag of France.svg', 'flag'],                 // was Royal Standard of the King of France (1638–1790)
  'polity:dutch-empire': ['Flag of the Netherlands.svg', 'flag'],                   // was Prinsenvlag (1572–1652)
  'polity:kingdom-of-bohemia': ['Arms of the Kingdom of Bohemia.svg', 'coa'],       // was Flag of Bohemia (a 19th-century bicolour)
  'polity:kingdom-of-hungary': ['Coat of arms of Hungary.svg', 'coa'],              // was Flag of Hungary (1915-1918, 1919-1946)
  'polity:austria-hungary': ['Ensign of Austro-Hungarian civil fleet (1869-1918).svg', 'flag'], // was Coat of arms of Austria-Hungary (1914)
  'polity:sweden': ['Lesser coat of arms of Sweden.svg', 'coa'],                    // was Flag of Sweden (from 1562, on a bar from 970)
};

/* ── A FLAG ONLY WHERE IT FLEW (owner, 2026-12-11) ───────────────────────────
   A state's flag or arms shows on its bar only if that mark was in use for
   MOST of the bar's span: the years it flew, inside [start, min(end, 2026)],
   must be more than half of it. Otherwise the bar shows its category glyph
   (manifest kind 'glyph', drawn by thumbs.ts) — not the next candidate, since
   the arms or lead image behind a failed flag are no better dated.

   Where the years come from, first hit wins:
   1. MARK_YEARS below, by file. It wins over the title because a title dates
      one DRAWING (a shade, a star count) and the rule is about the flag a
      reader recognises at 16 px: the same field colours in the same layout.
      Redrawn details and a changed central emblem keep it the same flag (the
      stars and stripes from 1777; Iran's tricolour from 1907, lion and sun or
      not); a new field or layout starts a new one (Canada's maple leaf, 1965).
   2. The file's title: "Flag of X (1844–1922).svg", "(1949–2022, 2026–present)",
      "(2025-)". A single year ("(1896)") is a drawing's date, not a period.
   A mark with neither has NO KNOWN PERIOD and fails: a new flag must be dated
   here before it can show. Ranges are [from, to]; to = null means still in use. */
const RULE_SHARE = 0.5;
const THIS_YEAR = 2026;
const MARK_YEARS = {
  // ── the Americas ──
  'Glyphs for the member States of the Aztec Triple Alliance.svg': [[1428, 1521]], // the alliance's own place glyphs
  'Flag of the Iroquois Confederacy.svg': [[1970, null]],     // a 20th-century flag after the Hiawatha Belt
  'Australian Aboriginal Flag.svg': [[1971, null]],
  'Tino Rangatiratanga Maori Flag.svg': [[1990, null]],
  'Flag of Cross of Burgundy.svg': [[1506, 1843]],            // Spain's war and colonial flag until the army dropped it
  'Flag of the Princes of Brazil.svg': [[1645, 1816]],
  'Royal flag of France.svg': [[1211, 1792]],                 // gold lilies on blue: semé until 1376, three after
  'Flag of Great Britain (1707–1800).svg': [[1606, 1801]],    // the first Union Flag, flown from 1606
  'Flag of the United States (DDD-F-416E specifications).svg': [[1777, null]],
  'Flag of Canada (Pantone).svg': [[1965, null]],
  'Flag of Mexico.svg': [[1821, null]], 'Flag of Brazil.svg': [[1889, null]],
  'Flag of Gran Colombia.svg': [[1821, 1831]], 'Flag of Argentina.svg': [[1818, null]],
  'Flag of Hawaii (1896).svg': [[1816, null]],
  'Flag of Australia (converted).svg': [[1901, null]], 'Flag of New Zealand.svg': [[1902, null]],
  'Flag of Peru.svg': [[1825, null]], 'Flag of Chile.svg': [[1817, null]],
  'Bandera de Bolivia (Estado).svg': [[1851, null]], 'Flag of Paraguay.svg': [[1842, null]],
  'Flag of Uruguay.svg': [[1830, null]], 'Flag of Colombia.svg': [[1861, null]],
  'Flag of Venezuela.svg': [[1836, null]], 'Flag of Ecuador.svg': [[1860, null]],
  'Flag of Haiti.svg': [[1820, 1964], [1986, null]], 'Flag of the Dominican Republic.svg': [[1844, null]],
  'Flag of Guatemala.svg': [[1871, null]],
  'Flag of Honduras (1949–2022, 2026–present).svg': [[1866, null]], // five stars since 1866; the title dates a shade
  'Flag of Nicaragua.svg': [[1908, null]], 'Flag of Costa Rica.svg': [[1848, null]],
  'Flag of El Salvador.svg': [[1912, null]], 'Flag of Cuba.svg': [[1902, null]],
  'Flag of Panama.svg': [[1903, null]], 'Flag of Jamaica.svg': [[1962, null]],
  'Flag of Guyana.svg': [[1966, null]], 'Flag of Suriname.svg': [[1975, null]], 'Flag of Belize.svg': [[1981, null]],
  // ── Asia ──
  'Royal flag of Goryeo (Bong-gi).svg': [[918, 1392]],        // a royal house's own banner counts for its reign
  'Flag of the king of Joseon.svg': [[1392, 1910]],
  'Sasa Rindo.svg': [[1185, 1333]], 'Ashikaga mon.svg': [[1336, 1573]], 'Tokugawa family crest.svg': [[1603, 1868]],
  'Surya Majapahit Gold.svg': [[1293, 1527]], 'Vijayanagar crest.JPG': [[1336, 1646]],
  'Flag of the Maratha Empire.svg': [[1674, 1818]],
  'British Raj Red Ensign.svg': [[1880, 1947]],
  'Flag of Siam (1855).svg': [[1817, 1916]],                  // the white elephant on red; inside a chakra until 1855
  'Flag of Thailand (Ayutthaya period).svg': [[1680, 1855]],  // plain red, from King Narai's time
  'Flag of Thailand.svg': [[1917, null]],
  'Flag of the Republic of China.svg': [[1928, null]],
  'Flag of Japan.svg': [[1870, null]], 'Flag of India.svg': [[1947, null]], 'Flag of Pakistan.svg': [[1947, null]],
  "Flag of the People's Republic of China.svg": [[1949, null]],
  'Flag of Cambodia.svg': [[1948, 1970], [1993, null]], 'Flag of Myanmar.svg': [[2010, null]],
  'Flag of the Taliban.svg': [[1997, 2001], [2021, null]],
  'Flag of Nepal.svg': [[1768, null]],                        // the Shah kings' double pennon, standardised 1962
  'Flag of the Netherlands.svg': [[1630, null]],
  'Flag of Indonesia.svg': [[1945, null]], 'Flag of the Philippines.svg': [[1898, null]],
  'Flag of Malaysia.svg': [[1963, null]], 'Flag of Vietnam.svg': [[1945, null]],
  'Flag of Mongolia.svg': [[1945, null]], 'Flag of Kazakhstan.svg': [[1992, null]],
  'Flag of Laos.svg': [[1975, null]], 'Flag of Bhutan.svg': [[1949, null]], 'Flag of Brunei.svg': [[1906, null]],
  'Flag of Fiji.svg': [[1970, null]], 'Flag of Papua New Guinea.svg': [[1971, null]], 'Flag of Sri Lanka.svg': [[1948, null]],
  'Flag of North Korea (Naenara Oct 2026).svg': [[1948, null]], 'Flag of South Korea.svg': [[1883, null]],
  'Flag of Bangladesh.svg': [[1971, null]], 'Flag of Uzbekistan.svg': [[1991, null]],
  'Flag of Kyrgyzstan.svg': [[1992, null]], 'Flag of Turkmenistan.svg': [[1992, null]], 'Flag of Tajikistan.svg': [[1992, null]],
  // ── Europe ──
  'Banner of the Holy Roman Emperor with haloes (1430-1806).svg': [[1200, 1806]], // black eagle on gold; one head until c. 1430
  'Flag of England.svg': [[1277, null]],
  'Flag of the United Kingdom (3-5).svg': [[1801, null]],
  'Flag of France.svg': [[1794, 1815], [1830, null]],
  'Flag of Portugal (official).svg': [[1910, null]],
  'Flag of Sweden (1562–1650).svg': [[1562, null]],           // the yellow cross on blue; the title dates a shade
  'Flag of Sweden.svg': [[1562, null]], 'Lesser coat of arms of Sweden.svg': [[1336, null]], // three crowns
  'Royal Banner of Norway (14th Century).svg': [[1280, 1397]],
  'Flag of Denmark.svg': [[1219, null]], 'Flag of Norway.svg': [[1821, null]],
  'Flag of the Kingdom of Prussia (1803-1892).svg': [[1701, 1918]], // the black eagle on white since 1701
  'Flag of Germany.svg': [[1919, 1933], [1949, null]],
  'Seal of Ivan 3 (reverse).svg': [[1497, 1721]],             // the double-headed eagle on Muscovy's seals
  'Lesser coat of arms of the Russian Empire.svg': [[1497, 1917]],
  'Flag of Russia.svg': [[1705, 1858], [1883, 1918], [1991, null]],
  'Flag of the Soviet Union.svg': [[1923, 1991]],
  'Flag of Italy.svg': [[1848, null]],                        // the tricolour, with the Savoy arms until 1946
  'Flag of Europe.svg': [[1955, null]],
  'Flag of the Kingdom of Poland.svg': [[1295, 1795]],        // the crowned white eagle on red, from Przemysł II
  'Flag of Poland.svg': [[1919, null]],
  'Coat of arms of Hungary.svg': [[1202, null]],              // the Árpád stripes (1202) beside the double cross
  'Flag of Hungary.svg': [[1848, null]],
  'Arms of the Kingdom of Bohemia.svg': [[1250, 1918]],       // the double-tailed lion
  'Ensign of Austro-Hungarian civil fleet (1869-1918).svg': [[1869, 1918]],
  'Royal banner of the Grand Duchy of Lithuania.svg': [[1366, 1795]],
  'Flag of the State of the Teutonic Order.svg': [[1230, 1525]],
  'Flag of Finland.svg': [[1918, null]], 'Flag of Romania.svg': [[1862, null]], 'Flag of Bulgaria.svg': [[1879, null]],
  'Flag of Greece.svg': [[1822, null]], 'Flag of Belgium.svg': [[1831, null]], 'Flag of Ukraine.svg': [[1991, null]],
  'Flag of Cyprus.svg': [[1960, null]], 'Flag of Serbia.svg': [[1835, null]], 'Flag of Montenegro.svg': [[2004, null]],
  'Flag of Switzerland.svg': [[1840, null]], 'Flag of Iceland.svg': [[1915, null]],
  'Flag of Spain.svg': [[1785, 1931], [1939, null]], 'Flag of Albania.svg': [[1912, null]],
  'Flag of Austria.svg': [[1230, null]],
  'Flag of Estonia.svg': [[1918, 1940], [1990, null]], 'Flag of Latvia.svg': [[1918, 1940], [1990, null]],
  'Flag of Lithuania.svg': [[1918, 1940], [1989, null]],
  'Flag of the Czech Republic.svg': [[1920, null]], 'Flag of Belarus.svg': [[1995, null]],
  'Flag of Moldova.svg': [[1990, null]], 'Flag of Slovenia.svg': [[1991, null]], 'Flag of Croatia.svg': [[1990, null]],
  'Flag of Bosnia and Herzegovina.svg': [[1998, null]], 'Flag of North Macedonia.svg': [[1995, null]],
  'Flag of Slovakia.svg': [[1992, null]],
  // ── the Middle East and Africa ──
  'Tughra of Murad III (retouched).png': [[1324, 1922]],      // every sultan's tughra, from Orhan to Mehmed VI
  'Safavid Flag.svg': [[1576, 1666]],
  'Flag of Iran.svg': [[1907, null]],                         // the tricolour; lion and sun until 1979
  'Flag of Turkey.svg': [[1844, null]], 'Flag of Saudi Arabia.svg': [[1932, null]], 'Flag of Israel.svg': [[1948, null]],
  'Flag of Oman.svg': [[1970, null]], 'Flag of Iraq.svg': [[1963, null]], 'Flag of Egypt.svg': [[1952, null]],
  'Flag of Morocco.svg': [[1915, null]], 'Flag of Algeria.svg': [[1962, null]],
  'Flag of Libya.svg': [[1951, 1969], [2011, null]], 'Flag of Sudan.svg': [[1970, null]],
  'Flag of Lebanon.svg': [[1943, null]], 'Flag of Jordan.svg': [[1928, null]], 'Flag of Yemen.svg': [[1990, null]],
  'Flag of Kuwait.svg': [[1961, null]], 'Flag of Qatar.svg': [[1971, null]],
  'Flag of the United Arab Emirates.svg': [[1971, null]], 'Flag of Tunisia.svg': [[1831, null]],
  'Flag of Armenia.svg': [[1918, 1920], [1990, null]], 'Flag of Georgia.svg': [[2004, null]],
  'Flag of Azerbaijan.svg': [[1918, 1920], [1991, null]],
  'Flag of Ethiopia.svg': [[1897, null]],
  'Flag of South Africa.svg': [[1994, null]],
  'Flag of the Democratic Republic of the Congo.svg': [[1963, 1971], [2006, null]],
  'Flag of Nigeria.svg': [[1960, null]], 'Flag of Mali.svg': [[1961, null]], 'Flag of Chad.svg': [[1959, null]],
  'Flag of Niger.svg': [[1959, null]], 'Flag of Mauritania.svg': [[1959, null]], 'Flag of Angola.svg': [[1975, null]],
  'Flag of Mozambique.svg': [[1975, null]], 'Flag of Namibia.svg': [[1990, null]], 'Flag of Tanzania.svg': [[1964, null]],
  'Flag of Zambia.svg': [[1964, null]], 'Flag of Kenya.svg': [[1963, null]], 'Flag of Somalia.svg': [[1954, null]],
  'Flag of Madagascar.svg': [[1958, null]], 'Flag of Senegal.svg': [[1960, null]], 'Flag of Rwanda.svg': [[2001, null]],
  'Flag of Burundi.svg': [[1967, null]], "Flag of Côte d'Ivoire.svg": [[1959, null]], 'Flag of Gabon.svg': [[1960, null]],
  'Flag of Liberia.svg': [[1847, null]], 'Flag of Sierra Leone.svg': [[1961, null]], 'Flag of Eswatini.svg': [[1968, null]],
  'Flag of Botswana.svg': [[1966, null]], 'Flag of Lesotho.svg': [[2006, null]],
  'Flag of Malawi.svg': [[1964, 2010], [2012, null]], 'Flag of Uganda.svg': [[1962, null]],
  'Flag of Eritrea.svg': [[1995, null]], 'Flag of Djibouti.svg': [[1977, null]], 'Flag of The Gambia.svg': [[1965, null]],
  'Flag of Togo (3-2).svg': [[1960, null]], 'Flag of Guinea-Bissau.svg': [[1973, null]],
  'Flag of Burkina Faso.svg': [[1984, null]], 'Flag of the Central African Republic.svg': [[1958, null]],
  'Flag of Zimbabwe.svg': [[1980, null]], 'Flag of Ghana.svg': [[1957, 1964], [1966, null]],
  'Flag of the Republic of the Congo.svg': [[1959, 1970], [1991, null]], 'Flag of Cameroon.svg': [[1975, null]],
  'Flag of Guinea.svg': [[1958, null]],
  // Left out on purpose — no period known, so they fail: modern or conjectural
  // renderings (Tibetan snow leopard, Kazakh Khanate, Buyid banner, the
  // Sassanid "artist's rendition") and flags known from one chart or chronicle
  // (Golden Horde 1339, Bornu 1439, Kongo after Cavazzi, Aq Qoyunlu, Algiers,
  // Ashanti, Konbaung).
};

const fileKey = (f) => String(f).replace(/_/g, ' ').trim();
/** Year ranges written in a file's own title, or null. */
function titleYears(file) {
  const paren = /\(([^)]*\d{3,4}\s*[–-][^)]*)\)/.exec(fileKey(file));
  if (!paren) return null;
  const out = [...paren[1].matchAll(/(\d{3,4})\s*[–-]\s*(\d{3,4}|present)?/g)]
    .map(m => [Number(m[1]), m[2] && m[2] !== 'present' ? Number(m[2]) : null]);
  return out.length ? out : null;
}
/** How a mark fares on a bar: its years, their source, and the share of the bar they cover. */
function periodFit(file, s, e) {
  const k = fileKey(file);
  const years = MARK_YEARS[k] ?? titleYears(k);
  const src = k in MARK_YEARS ? 'table' : years ? 'title' : 'none';
  const end = Math.min(e, THIS_YEAR), span = Math.max(1, end - s);
  let used = 0;
  for (const [a, b] of years || []) used += Math.max(0, Math.min(b ?? THIS_YEAR, end) - Math.max(a, s));
  const share = used / span;
  return { ok: share > RULE_SHARE, share, src, years };
}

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
  if (args.has('--cached')) return;                // a title not cached is a miss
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
  if (args.has('--cached')) return;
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
const misses = [], doubtful = [], refused = [], dropped = [], kept = [];
const fmtYears = (ys) => (ys || []).map(([a, b]) => `${a}–${b ?? 'now'}`).join(', ') || 'no years';
await pool(items, CONCURRENCY, async (it) => {
  const p = pageOf.get(it.id);
  if (!p) { misses.push(`${it.id}  (${candidatesOf(it).length ? 'no article' : 'skipped by WIKI table'})`); return; }
  const wd = (p.qid && cache.wd[p.qid]) || {};
  for (const c of picturesOf(it, p)) {
    const why = it.group === 'polity' ? stateReject(c) : null;
    if (why) { refused.push(`${it.id}  ${c.kind} ${c.file}: ${why}`); continue; }
    if (it.group === 'polity' && (c.kind === 'flag' || c.kind === 'coa')) {
      const fit = periodFit(c.file, it.start, it.end);
      const line = `${it.id} [${it.start}–${it.end}]  ${c.kind} ${fileKey(c.file)}: ${fmtYears(fit.years)} (${fit.src}) = ${Math.round(fit.share * 100)}%`;
      if (!fit.ok) { dropped.push(line); manifest[it.id] = { kind: 'glyph' }; break; }
      kept.push(line);
    }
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
console.log(`\nperiod rule: ${kept.length} marks pass, ${dropped.length} dropped to the category glyph`);
if (dropped.length) console.log(`\ndropped by the period rule (${dropped.length}):\n  ` + dropped.sort().join('\n  '));
if (args.has('--kept')) console.log(`\npassed the period rule (${kept.length}):\n  ` + kept.sort().join('\n  '));
if (doubtful.length) console.log(`\ndoubtful (${doubtful.length}):\n  ` + doubtful.sort().join('\n  '));
