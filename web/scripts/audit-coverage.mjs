/**
 * audit-coverage.mjs — which territories on the Map have no place on the Timeline?
 *
 * A territory is a GAP when the Map draws it with a name, but clicking it does
 * not resolve to a curated polity: subject.ts polityForFeature() returns null,
 * so the card is a bare "zone" with no Timeline button. Nameless ground ('?')
 * is not a gap — there is nothing to put on a timeline — and is counted apart.
 *
 * Reads the same two files the browser does: public/data/worlds.json (the
 * drawn geometry, delta-encoded) and public/data/polities.json (the
 * time-gated join). The resolver below is a copy of polityForFeature; keep
 * the two in step.
 *
 * Gaps are grouped by the sovereign string (the name a polity would claim) and
 * ranked by visibility = drawn area summed over the snapshots it appears in,
 * i.e. area × number of snapshots. Area is planar square degrees, which is
 * what the flat Map draws.
 *
 * Run:  node scripts/audit-coverage.mjs [--top N] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.resolve(HERE, '../public/data');
const args = process.argv.slice(2);
const TOP = Number(args[args.indexOf('--top') + 1]) || 60;
const asJson = args.includes('--json');

const WORLDS = JSON.parse(fs.readFileSync(path.join(PUB, 'worlds.json'), 'utf8'));
const POL = JSON.parse(fs.readFileSync(path.join(PUB, 'polities.json'), 'utf8')).polities;
// the map's own names (build-polities "derived"), joined exactly as subject.ts setDerivedPolities does
const DERIVED_PATH = path.join(PUB, 'map-polities.json');
const noDerived = args.includes('--curated-only');
if (!noDerived && fs.existsSync(DERIVED_PATH)) {
  for (const [id, name, , , start, end, seen, x] of JSON.parse(fs.readFileSync(DERIVED_PATH, 'utf8')).rows) {
    const strs = x && (Array.isArray(x) ? x : x.m);
    POL.push({ id, name, start, end, derived: true, match: Object.fromEntries(seen.map(y => [String(y), strs || [name]])) });
  }
}
const nDerived = POL.filter(p => p.derived).length;
// deliberately not territories (keep in step with build-polities NOT_A_TERRITORY)
const EXCLUDED = new Set(['Antarctica']);

// ── the resolver, as subject.ts has it ───────────────────────────────────────
// subject.ts polityForFeature: a name drawn under another sovereign resolves first
function polityForFeature(sov, name, y) {
  const sub = !!(name && sov && name !== sov && name.trim() !== '?');
  return (sub ? bestClaim([name], y) : null) ?? bestClaim([sov, name], y);
}
function bestClaim(strs, y) {
  const key = String(y);
  let best = null, bestScore = -Infinity, bestSpan = Infinity;
  for (const a of POL) {
    const list = a.match[key];
    if (!list || !list.length) continue;
    let hit = '';
    for (const s of list) if (s && strs.includes(s)) { hit = s; break; }
    if (!hit) continue;
    const score = (a.derived ? -16 : 0) + (a.wins && y >= a.wins[0] && y <= a.wins[1] ? 8 : 0)
      + (hit.toLowerCase() === a.name.toLowerCase() ? 4 : 0) + (y >= a.start && y <= a.end ? 2 : 0);
    const span = Math.max(1, a.end - a.start);
    if (score > bestScore || (score === bestScore && span < bestSpan)) { best = a; bestScore = score; bestSpan = span; }
  }
  return best;
}
const known = (s) => { const t = typeof s === 'string' ? s.trim() : ''; return t && t !== '?' ? t : ''; };

// ── geometry: shared.ts decodeSnapshot, plus a shoelace area ─────────────────
function areaOf(rings) {
  let a = 0;
  for (const d of rings) {
    let x = d[0], y = d[1]; const xs = [x / 10], ys = [y / 10];
    for (let i = 2; i < d.length; i += 2) { x += d[i]; y += d[i + 1]; xs.push(x / 10); ys.push(y / 10); }
    let s = 0;
    for (let i = 0; i < xs.length; i++) { const j = (i + 1) % xs.length; s += xs[i] * ys[j] - xs[j] * ys[i]; }
    a += Math.abs(s) / 2;   // holes are rare in this atlas and small; counting them is fine for a ranking
  }
  return a;
}

const years = Object.keys(WORLDS).map(Number).sort((a, b) => a - b);
const gaps = new Map();        // sov -> { area, years:Set, names:Set }
let feats = 0, named = 0, resolved = 0, nameless = 0, aNamed = 0, aResolved = 0, excluded = 0, viaDerived = 0;
const perYear = [];
for (const y of years) {
  let yn = 0, yr = 0;
  for (const f of WORLDS[String(y)]) {
    feats++;
    const name = known(f[0]), sov = known(f[1] === 0 ? f[0] : f[1]);
    const a = areaOf(f[2]);
    if (!name && !sov) { nameless++; continue; }
    if (EXCLUDED.has(sov || name)) { excluded++; continue; }
    named++; yn++; aNamed += a;
    const p = polityForFeature(f[1] === 0 ? f[0] : f[1], f[0], y);
    if (p) { resolved++; yr++; aResolved += a; if (p.derived) viaDerived++; continue; }
    const k = sov || name;
    const g = gaps.get(k) ?? gaps.set(k, { area: 0, years: new Set(), names: new Set() }).get(k);
    g.area += a; g.years.add(y); if (name && name !== k) g.names.add(name);
  }
  perYear.push({ y, named: yn, resolved: yr });
}

const ranked = [...gaps.entries()]
  .map(([sov, g]) => ({ sov, score: Math.round(g.area), snaps: g.years.size, years: [...g.years], names: [...g.names] }))
  .sort((a, b) => b.score - a.score);

if (asJson) process.stdout.write(JSON.stringify({ feats, named, resolved, nameless, gaps: ranked }) + '\n');
else report();

function report() {
const pct = (a, b) => (100 * a / b).toFixed(1) + '%';
console.log('── audit-coverage ─────────────────────────────');
console.log(`  snapshots          ${years.length}`);
console.log(`  drawn features     ${feats}  (${nameless} nameless, not counted)`);
console.log(`  named features     ${named}  (+${excluded} deliberately excluded: ${[...EXCLUDED].join(', ')})`);
console.log(`  resolve to polity  ${resolved}  (${pct(resolved, named)} of features, ${pct(aResolved, aNamed)} of drawn area)`);
console.log(`    curated          ${resolved - viaDerived}`);
console.log(`    map-derived      ${viaDerived}  (${nDerived} derived records${noDerived ? ', ignored: --curated-only' : ''})`);
console.log(`  GAP features       ${named - resolved}  in ${ranked.length} distinct sovereign names`);
console.log(`  per snapshot       ` + perYear.map(p => `${p.y}:${p.named - p.resolved}`).join(' '));
console.log(`\n  top ${Math.min(TOP, ranked.length)} gaps by area × snapshots (sq deg summed over snapshots)`);
ranked.slice(0, TOP).forEach((g, i) => {
  console.log(`  ${String(i + 1).padStart(3)}. ${g.sov.padEnd(34)} ${String(g.score).padStart(6)}  ${String(g.snaps).padStart(2)} snaps  ${g.years.join(',')}`
    + (g.names.length ? `  [names: ${g.names.slice(0, 3).join('; ')}${g.names.length > 3 ? '…' : ''}]` : ''));
});
}
