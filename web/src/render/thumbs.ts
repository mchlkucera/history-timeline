/* =============================================================================
   thumbs.ts — THE BARS' TINY PICTURES: a flag on a state, a portrait on a life,
   a lead image on everything else, decided at build time and fetched here.

   public/data/thumbs.json (scripts/build-thumbs.mjs) maps a bar id — the same
   'polity:…' / 'entity:…' / 'event:…' / 'lane:KEY:id' / 'spread:…' id the
   Timeline already draws by — to one 60px Wikimedia Commons thumbnail. So the
   only runtime traffic is the pictures themselves, never an API call per bar.

   THE CONTRACT WITH THE CANVAS, which is the whole reason this file exists:

     thumbImage(id)   synchronous, every frame, for every visible bar. Returns
                      a decoded image the moment one is ready, else null — and
                      a null also queues the load. It never throws, never
                      blocks, never re-requests a picture that failed.
     onThumbsReady(cb) the canvas's repaint hook. Pictures arrive in bursts;
                      however many land in one frame, cb runs once, on the
                      next animation frame.

   WHY crossOrigin = 'anonymous'. upload.wikimedia.org answers every thumbnail
   with `Access-Control-Allow-Origin: *` (checked 2026-12-10), so a CORS
   request succeeds and the canvas stays untainted — getImageData and toBlob
   keep working for any view that exports a picture of itself.

   A PICTURE THAT CANNOT BE SEEN IS NOT SHOWN (audit D33). A picture that
   fails to load, or that is near-black with no light detail (the Abbasid
   black flag, a black glyph on a transparent field, Saudi Arabia's dark
   green, a dark oil portrait) vanishes on a dark bar. It is judged ONCE, from
   its own pixels, when it loads: a 16px sample of the same centre crop the
   canvas draws, read off a scratch canvas — the image is CORS-clean, so this
   works even though the board's own canvas may not be. Either way the slot
   the board reserved is not left empty: drawThumb paints the category glyph
   (the card's, selcard-icons.ts) in it instead.

   VISIBLE FIRST. The queue is last-asked-first-served and forgets what has not
   been asked for in a while: after a fast pan across three thousand years the
   bars now on screen load first, and the hundred the reader flew past are not
   fetched at all until they come back into view.
   ============================================================================= */

import { GLYPH } from './selcard-icons';

/** 'glyph' has no picture: build-thumbs.mjs found a state mark but not one in
 *  use for most of the bar's span, so the slot shows the category glyph. */
export type ThumbKind = 'flag' | 'coa' | 'portrait' | 'lead' | 'image' | 'glyph';
export interface ThumbInfo { src: string; kind: ThumbKind }

const MANIFEST_URL = '/data/thumbs.json';
const MAX_LOADS = 6;        // pictures in flight at once
const LRU_CAP = 300;        // decoded pictures kept
const STALE_MS = 1500;      // a queued id not asked for in this long is dropped

type Img = HTMLImageElement | ImageBitmap;

let manifest: Map<string, ThumbInfo> | null = null;
let manifestState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
const askedEarly = new Set<string>();             // ids asked before the manifest landed

const decoded = new Map<string, Img>();           // insertion order = LRU order
const failed = new Set<string>();
const loading = new Set<string>();
const queue = new Map<string, number>();          // id -> last asked (ms); last = newest

const subs = new Set<() => void>();
let rafPending = false;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const inBrowser = () => typeof window !== 'undefined' && typeof Image !== 'undefined';

function notify() {
  if (rafPending || !subs.size) return;
  rafPending = true;
  const run = () => {
    rafPending = false;
    for (const cb of [...subs]) { try { cb(); } catch { /* a subscriber's bug is not ours to spread */ } }
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
  else setTimeout(run, 16);
}

function loadManifest() {
  if (manifestState !== 'idle' || !inBrowser() || typeof fetch !== 'function') return;
  manifestState = 'loading';
  fetch(MANIFEST_URL)
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((j: unknown) => {
      const m = new Map<string, ThumbInfo>();
      if (j && typeof j === 'object') {
        for (const [id, v] of Object.entries(j as Record<string, Partial<ThumbInfo>>)) {
          if (v && typeof v.src === 'string' && /^https:\/\//.test(v.src)) {
            m.set(id, { src: v.src, kind: (v.kind || 'lead') as ThumbKind });
          } else if (v?.kind === 'glyph') {
            m.set(id, { src: '', kind: 'glyph' });
          }
        }
      }
      manifest = m;
      manifestState = 'ready';
      const t = now();
      for (const id of askedEarly) if (m.has(id)) queue.set(id, t);
      askedEarly.clear();
      pump();
    })
    .catch(() => { manifestState = 'failed'; askedEarly.clear(); });
}

/** Take the newest fresh id off the queue; stale ones are dropped as met. */
function nextId(): string | null {
  const t = now();
  const ids = [...queue.keys()];
  for (let i = ids.length - 1; i >= 0; i--) {
    const at = queue.get(ids[i])!;
    queue.delete(ids[i]);
    if (t - at <= STALE_MS) return ids[i];
  }
  return null;
}

function pump() {
  while (loading.size < MAX_LOADS) {
    const id = nextId();
    if (!id) return;
    const info = manifest?.get(id);
    if (!info || decoded.has(id) || failed.has(id) || loading.has(id)) continue;
    loading.add(id);
    load(info.src).then(
      (img) => { remember(id, img); notify(); },
      () => { failed.add(id); },
    ).finally(() => { loading.delete(id); pump(); });
  }
}

/** Mean brightness (HSV value) of the opaque pixels, and the share of them
 *  that are light, over the centre square drawThumb crops. null when the
 *  pixels cannot be read. */
function tone(img: HTMLImageElement): { v: number; light: number } | null {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const x = c.getContext('2d', { willReadFrequently: true });
    if (!x) return null;
    const w = img.naturalWidth, h = img.naturalHeight, side = Math.min(w, h);
    x.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 16, 16);
    const p = x.getImageData(0, 0, 16, 16).data;
    let n = 0, sv = 0, lt = 0;
    for (let i = 0; i < p.length; i += 4) {
      if (p[i + 3] < 128) continue;
      n++;
      const v = Math.max(p[i], p[i + 1], p[i + 2]) / 255;
      sv += v; if (v > 0.6) lt++;
    }
    return n ? { v: sv / n, light: lt / n } : { v: 0, light: 0 };   // all transparent reads as nothing
  } catch { return null; }                                          // tainted after all: keep the picture
}
/** Near-black with no light detail: dark on average AND under 6% light
 *  pixels, so a dark field with a white emblem (Soviet red, the Ottoman
 *  crescent) keeps its picture. Measured over all 611 thumbs (10. 12. 2026). */
const isDim = (t: { v: number; light: number } | null) => !!t && t.v < 0.45 && t.light < 0.06;

async function load(src: string): Promise<Img> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  img.src = src;
  await img.decode();
  if (!img.naturalWidth) throw new Error('empty');
  if (isDim(tone(img))) throw new Error('dim');
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(img); } catch { /* fall back to the element */ }
  }
  return img;
}

function remember(id: string, img: Img) {
  decoded.set(id, img);
  while (decoded.size > LRU_CAP) {
    const oldest = decoded.keys().next().value as string;
    const old = decoded.get(oldest);
    decoded.delete(oldest);
    if (old && 'close' in old) old.close();       // an evicted picture may be asked for again, and reloads
  }
}

/**
 * The decoded picture for a bar, or null. A null starts the load (once), and
 * onThumbsReady's callback fires when it lands. Ids with no entry in the
 * manifest, and pictures that failed, are null for the rest of the session.
 */
export function thumbImage(id: string): CanvasImageSource | null {
  try {
    const hit = decoded.get(id);
    if (hit) { decoded.delete(id); decoded.set(id, hit); return hit; }
    if (manifestState === 'idle') loadManifest();
    if (manifestState === 'loading') { if (askedEarly.size < 2000) askedEarly.add(id); return null; }
    if (!manifest || failed.has(id) || !manifest.has(id)) return null;
    if (manifest.get(id)!.kind === 'glyph') return null;          // nothing to load: drawThumb paints the glyph
    if (!loading.has(id)) { queue.delete(id); queue.set(id, now()); pump(); }
  } catch { /* never throw into a paint */ }
  return null;
}

/** What the manifest says about a bar's picture (its URL and kind), without
 *  loading it: undefined while the manifest is still on its way, null when the
 *  bar has no picture. A flag is usually 3:2 and a portrait about 3:4, so the
 *  canvas may want to crop them differently. */
export function thumbInfo(id: string): ThumbInfo | null | undefined {
  if (manifestState === 'idle') loadManifest();
  if (manifestState === 'loading' || manifestState === 'idle') return undefined;
  return manifest?.get(id) ?? null;
}

/** Repaint hook: cb runs at most once per animation frame after pictures
 *  arrive. Returns the unsubscribe. */
export function onThumbsReady(cb: () => void): () => void {
  subs.add(cb);
  return () => { subs.delete(cb); };
}

/**
 * Convenience for the canvas: draw a bar's picture as a `size` px square chip
 * with corner radius `r`, cover-cropped from the centre (a portrait is nudged
 * up a little so the crop keeps the face). Returns false — and draws nothing —
 * when the picture is not ready, so the caller can lay out the name either way.
 */
export function drawThumb(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, size: number, r = 3): boolean {
  const img = thumbImage(id);
  if (!img) return failed.has(id) || manifest?.get(id)?.kind === 'glyph' ? drawGlyph(ctx, id, x, y, size) : false;
  const w = (img as ImageBitmap).width || (img as HTMLImageElement).naturalWidth;
  const h = (img as ImageBitmap).height || (img as HTMLImageElement).naturalHeight;
  if (!w || !h) return false;
  const side = Math.min(w, h);
  const sx = (w - side) / 2;
  const sy = manifest?.get(id)?.kind === 'portrait' ? Math.max(0, (h - side) * 0.2) : (h - side) / 2;
  ctx.save();
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, size, size, r);
  else ctx.rect(x, y, size, size);
  ctx.clip();
  ctx.drawImage(img, sx, sy, side, side, x, y, size, size);
  ctx.restore();
  return true;
}

/* ── THE FALLBACK: the category glyph in the reserved slot (audit D33) ──────
   Which glyph, from what the manifest knows: a flag or arms is a state's, a
   portrait a life's, a curated lane's code names its topic; anything else is
   the plain event leaf. A 'glyph' entry (a state whose flag failed the
   period rule) is drawn here from the start. Each glyph is rasterised once, in white — it sits on
   a coloured bar, like the bar's own name. */
const LANE_GLYPH: Record<string, string> = {
  RL: 'belief', PH: 'idea', PI: 'idea', TE: 'tech', SC: 'tech', MD: 'tech',
  AR: 'culture', LT: 'culture', MU: 'culture', FM: 'culture', DS: 'culture', MZ: 'person',
  EX: 'reach', EC: 'society', GE: 'nature',
};
function glyphKeyOf(id: string): string {
  const k = manifest?.get(id)?.kind;
  if (k === 'flag' || k === 'coa' || id.startsWith('polity:')) return 'polity';
  if (k === 'portrait') return 'person';
  const lane = /^lane:([A-Z]{2}):/.exec(id);
  if (lane && LANE_GLYPH[lane[1]]) return LANE_GLYPH[lane[1]];
  return 'event';
}
const glyphs = new Map<string, HTMLImageElement | null>();   // null = loading
function glyphImage(key: string): HTMLImageElement | null {
  const hit = glyphs.get(key);
  if (hit !== undefined) return hit;
  glyphs.set(key, null);
  const svg = (GLYPH[key] || GLYPH.event).replace('stroke="currentColor"', 'stroke="#fff"').replace(/fill="currentColor"/g, 'fill="#fff"')
    .replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" ');
  const im = new Image();
  im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  im.decode().then(() => { glyphs.set(key, im); notify(); }, () => { /* no glyph: the slot stays empty */ });
  return null;
}
function drawGlyph(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, size: number): boolean {
  const g = glyphImage(glyphKeyOf(id));
  if (!g) return false;
  const a = ctx.globalAlpha;
  ctx.globalAlpha = a * 0.9;
  ctx.drawImage(g, x, y, size, size);
  ctx.globalAlpha = a;
  return true;
}
