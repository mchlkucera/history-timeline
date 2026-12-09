// ================= PINS — "keep this one in sight while I look around" =================
// The founder: "Make it possible to pin one block - e.g. wolfgang amadeus, when i
// click it from timeline and when i scroll up on the timeline it would stay in place
// somehow (sticky at the edge)". And, of Norway: "make it sticky so that i can
// navigate around scrolling zooming seeing norway still there to be able to see what
// existed in world at the same time".
//
// WHAT A PIN IS. A remembered subject — id, name, span, domain — and nothing else.
// It is NOT a second selection: the selection is "the one thing I am reading about",
// a pin is "the thing I am measuring everything else against", and the reader wants
// both at once (pin Mozart, then click around his century). So it is its own little
// store, persisted on its own key, and the renderers read it.
//
// WHY THE SPAN IS STORED AND NOT LOOKED UP. The docked copy has to draw even when the
// real block is not in the layout at all — panned out of the latched window, below
// the rung's tier, or in a lane the reader has since removed. A pin that vanished
// whenever its row did would be exactly the thing it exists to prevent. So the pin
// carries what it needs to draw itself against the time axis on its own.
//
// SEVERAL, NOT ONE. "At least one" was the ask; several costs nothing here and the
// dock stacks them. Capped, because a dock taller than the window is a second sheet.
import { describe } from './subject';

export interface Pin { id: string; name: string; start: number; end: number; cat: string }

const KEY = 'tl.pins.v1';
const MAX = 4;

export const Pins = {
  list: [] as Pin[],
  _loaded: false,
  _subs: new Set<() => void>(),

  load() {
    if (this._loaded) return;
    this._loaded = true;
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
      const j = raw ? JSON.parse(raw) : null;
      if (Array.isArray(j)) {
        this.list = (j as Partial<Pin>[]).filter((p): p is Pin => !!p && typeof p.id === 'string'
          && typeof p.name === 'string' && Number.isFinite(p.start) && Number.isFinite(p.end))
          .map(p => ({ ...p, cat: typeof p.cat === 'string' ? p.cat : 'power' })).slice(0, MAX);
      }
    } catch { /* private mode or a hand-edited value — start with no pins */ }
  },
  save() {
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(this.list)); } catch { /* survives the session only */ }
  },
  subscribe(f: () => void) { this._subs.add(f); return () => { this._subs.delete(f); }; },
  emit() { this.save(); for (const f of [...this._subs]) f(); },

  ids(): string[] { this.load(); return this.list.map(p => p.id); },
  has(id: string | null) { this.load(); return !!id && this.list.some(p => p.id === id); },
  /** Pin a subject by id. Its span is read from describe() NOW and kept. */
  add(id: string, over?: Partial<Pin>) {
    this.load();
    if (this.has(id)) return;
    const s = describe(id);
    if (!s && !over) return;
    const p: Pin = {
      id, name: s ? s.name : id, start: s ? s.start : 0, end: s ? s.end : 0, cat: s ? s.cat : 'power',
      ...(over || {}),
    };
    this.list.push(p);
    while (this.list.length > MAX) this.list.shift();      // the oldest pin yields
    this.emit();
  },
  remove(id: string) {
    this.load();
    const n = this.list.length;
    this.list = this.list.filter(p => p.id !== id);
    if (this.list.length !== n) this.emit();
  },
  toggle(id: string) { if (this.has(id)) this.remove(id); else this.add(id); },
};
