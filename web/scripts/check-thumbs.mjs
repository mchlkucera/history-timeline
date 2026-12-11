/**
 * check-thumbs.mjs — is public/data/thumbs.json still sound?
 *
 *   node scripts/check-thumbs.mjs           # coverage + URL format, offline
 *   node scripts/check-thumbs.mjs --head    # also HEAD 20 random URLs
 *
 * Coverage is counted over the same bar list build-thumbs.mjs uses
 * (thumbs-items.mjs). Every URL must be a 60px Commons thumbnail whose hash
 * directories match the file name's md5, the shape upload.wikimedia.org
 * actually serves. Exits 1 on any malformed URL, any id that is no longer a
 * bar, or any failed HEAD.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { collectItems, DATA } from './thumbs-items.mjs';

const UA = 'history-timeline-build/1.0 (thumbnail manifest)';
const KINDS = new Set(['flag', 'coa', 'portrait', 'lead', 'image', 'glyph']);
const SHAPE = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/thumb\/([0-9a-f])\/([0-9a-f]{2})\/([^/]+)\/(?:lossy-page1-)?60px-([^/]+)$/;

const file = path.join(DATA, 'thumbs.json');
const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
const items = collectItems();
const bars = new Set(items.map(i => i.id));
let bad = 0;

for (const [id, v] of Object.entries(manifest)) {
  const m = SHAPE.exec(v?.src || '');
  const problems = [];
  if (!bars.has(id)) problems.push('not a bar id');
  if (!KINDS.has(v?.kind)) problems.push(`kind "${v?.kind}"`);
  if (v?.kind === 'glyph') { if (v.src) problems.push('a glyph entry carries a src'); }   // the category icon, no picture
  else if (!m) problems.push('not a 60px Commons thumb URL');
  else {
    const name = decodeURIComponent(m[3]);
    const md5 = crypto.createHash('md5').update(name, 'utf8').digest('hex');
    if (m[1] !== md5[0] || m[2] !== md5.slice(0, 2)) problems.push('hash path does not match file name');
    if (!m[4].startsWith(m[3])) problems.push('thumb name does not match file name');
  }
  if (problems.length) { bad++; console.log(`BAD ${id}: ${problems.join(', ')}`); }
}

const n = Object.keys(manifest).length;
console.log(`thumbs.json: ${n} entries, ${(fs.statSync(file).size / 1024).toFixed(1)} KB, ${bad} malformed`);
for (const g of ['polity', 'person', 'other']) {
  const all = items.filter(i => i.group === g);
  const got = all.filter(i => manifest[i.id]).length;
  console.log(`  ${g.padEnd(7)} ${got}/${all.length} (${Math.round(100 * got / all.length)}%)`);
}

if (process.argv.includes('--head')) {
  const urls = Object.values(manifest).filter(v => v.src).map(v => v.src).sort(() => Math.random() - 0.5).slice(0, 20);
  let fails = 0;
  for (const u of urls) {                          // one at a time: this is a spot check
    let status = 0, cors = '';
    try {
      const r = await fetch(u, { method: 'HEAD', headers: { 'user-agent': UA, origin: 'https://example.org' }, signal: AbortSignal.timeout(20000) });
      status = r.status; cors = r.headers.get('access-control-allow-origin') || '';
    } catch { /* status stays 0 */ }
    if (status !== 200 || cors !== '*') { fails++; console.log(`HEAD ${status} cors="${cors}" ${u}`); }
  }
  console.log(`HEAD sample: ${urls.length - fails}/${urls.length} ok (200 + Access-Control-Allow-Origin: *)`);
  if (fails) bad++;
}

process.exit(bad ? 1 : 0);
