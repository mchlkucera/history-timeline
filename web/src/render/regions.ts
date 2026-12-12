// ================= THE REGION FILTER — one set, every view =================
// Which parts of the world are on. One list, one stored set, one subscribe():
// Flow reads it now; Timeline and Map join later through the same three calls.
// The keys and names are the Timeline's lane groups (layers.ts REGION_NAME), in its order.
import { REGION_NAME } from './layers';

export type RegionKey = 'EU' | 'ME' | 'AS' | 'AM' | 'CO';

export interface Region { key: RegionKey; name: string }

/** Every region, in the Timeline's order. Deep time is last: only the Timeline has a lane for it. */
export const REGIONS: readonly Region[] = (['EU', 'ME', 'AS', 'AM', 'CO'] as const)
  .map(key => ({ key, name: REGION_NAME[key] || key }));

/** A polity's region as the Timeline files it: Africa rides in the Middle East & Africa lanes. */
export function regionOfPolity(p: { region?: string } | null | undefined): RegionKey | null {
  const r = p && p.region;
  if (!r) return null;
  if (r === 'AF') return 'ME';
  return (REGIONS.some(x => x.key === r) ? r : null) as RegionKey | null;
}

const KEY = 'tl-regions-off';
const off = new Set<RegionKey>();
const subs = new Set<() => void>();
let loaded = false;

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (Array.isArray(raw)) for (const k of raw) if (REGIONS.some(r => r.key === k)) off.add(k);
  } catch { /* no storage (private mode, SSR): everything on */ }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify([...off])); } catch { /* storage full or blocked */ }
}
function emit() { save(); for (const f of [...subs]) f(); }

/** Is this region shown? Unknown keys (and null) always are. */
export function regionOn(k: string | null | undefined): boolean {
  load();
  return !k || !off.has(k as RegionKey);
}
/** The regions switched off, as a fresh set. */
export function regionsOff(): Set<RegionKey> { load(); return new Set(off); }
/** True while any region is off. `among` limits the question to the regions a view draws. */
export function anyRegionOff(among?: readonly RegionKey[]): boolean {
  load();
  return among ? among.some(k => off.has(k)) : off.size > 0;
}

export function setRegion(k: RegionKey, on: boolean) {
  load();
  if (on === !off.has(k)) return;
  if (on) off.delete(k); else off.add(k);
  emit();
}
export function toggleRegion(k: RegionKey) { setRegion(k, off.has(k)); }
/** Every region back on. */
export function allRegions() { load(); if (!off.size) return; off.clear(); emit(); }
/** Only this one of `among` (default: all regions) stays on; asked again, everything comes back. */
export function soloRegion(k: RegionKey, among: readonly RegionKey[] = REGIONS.map(r => r.key)) {
  load();
  const solo = among.every(x => (x === k) !== off.has(x));
  off.clear();
  if (!solo) for (const x of among) if (x !== k) off.add(x);
  emit();
}

/** Called after every change. Returns the unsubscribe. */
export function subscribeRegions(f: () => void): () => void {
  subs.add(f);
  return () => { subs.delete(f); };
}
