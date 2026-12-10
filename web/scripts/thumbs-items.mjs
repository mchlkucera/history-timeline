/**
 * thumbs-items.mjs — every BAR the Timeline can draw, under the id the
 * Timeline draws it by. Shared by build-thumbs.mjs and check-thumbs.mjs so the
 * two can never disagree about what "coverage" is counted over.
 *
 * The ids are the selection ids timeline.ts already uses (shared.ts evId and
 * Timeline.ensureCorpus), so the canvas can call thumbImage(it.id) as is:
 *
 *   polity:<id>          POLIS in datasets.json (= polities.json)
 *   entity:<title>       an EVENTS / LIVES row whose CATMAP type is 'life'
 *   event:<title>        any other EVENTS / LIVES row with an end
 *   lane:<KEY>:<id>      a curated lane member (lanes.json)
 *   spread:<id>          relations.json spreads
 *
 * A row with no end (`!e[1]`) is a moment — a tick, not a bar — and is left
 * out, exactly as ensureCorpus leaves it out.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const WEB = path.resolve(HERE, '..');
export const DATA = path.join(WEB, 'public/data');

const readJson = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));

/** The hand-editable EVENTS array out of src/data/events.ts: a plain array
 *  literal, so it is sliced out and evaluated as one (it is our own source). */
function readEventsTs() {
  const src = fs.readFileSync(path.join(WEB, 'src/data/events.ts'), 'utf8');
  const at = src.indexOf('export const EVENTS');
  const open = src.indexOf('[', src.indexOf('=', at));
  const close = src.indexOf('\n];', open);
  if (at < 0 || open < 0 || close < 0) throw new Error('events.ts: EVENTS array not found');
  return new Function(`return ${src.slice(open, close + 2)}`)();
}

/**
 * @returns {{ id: string, name: string, start: number, end: number,
 *             type: string, group: 'polity' | 'person' | 'other' }[]}
 */
export function collectItems() {
  const ds = readJson('datasets.json');
  const lanes = readJson('lanes.json').lanes || [];
  const rel = readJson('relations.json');
  const CATMAP = ds.CATMAP || {};
  const out = [];
  const seen = new Set();
  const add = (it) => { if (!seen.has(it.id)) { seen.add(it.id); out.push(it); } };

  for (const p of ds.POLIS || []) {
    add({ id: 'polity:' + p.id, name: p.name, start: p.start, end: p.end, type: 'polity', group: 'polity' });
  }
  for (const e of [...readEventsTs(), ...(ds.LIVES || [])]) {
    if (!e[1]) continue;
    const type = (CATMAP[e[2]] || [])[1] || 'episode';
    const life = type === 'life';
    add({ id: (life ? 'entity:' : 'event:') + e[2], name: e[2], start: e[0], end: e[1], type, group: life ? 'person' : 'other' });
  }
  for (const L of lanes) {
    const key = String(L.key || '').toUpperCase();
    for (const m of L.members || []) {
      if (!m.end) continue;
      const type = m.type === 'spread' ? 'movement' : (m.type || 'movement');
      add({ id: `lane:${key}:${m.id}`, name: m.name, start: m.start, end: m.end, type, group: type === 'life' ? 'person' : 'other' });
    }
  }
  for (const s of rel.spreads || []) {
    add({ id: 'spread:' + s.id, name: s.name, start: s.start, end: s.end, type: 'spread', group: 'other' });
  }
  return out;
}
