/* =============================================================================
   ONE WAY TO MOVE EVERY MAP.

   "Zooming, panning and controls on map should work the same on all maps."
   (owner, 11. 12. 2026)

   Before this file the four Map modes had four different answers:
     Borders     wheel zoom, ctrl-wheel pinch, drag, two-finger pinch,
                 double-click, +/− and reset in the View options panel
     Habitation  nothing at all: no zoom, no pan
     Horizon     nothing at all: no zoom, no pan
     Deep time   its own pointer code inside the WebGL engine: drag to turn,
                 wheel / pinch to dolly at a different rate, no buttons

   So the INPUTS live here, once, and each mode supplies only what an input
   MEANS on its surface — a NavTarget. Same wheel and pinch arithmetic, same
   drag with the same inertia, same double-click / double-tap, same keys, and
   one cluster of buttons in the same corner of every mode.

   The flat maps (Borders, Habitation, Horizon) also share one PLACE: they draw
   the same equirectangular plate, so where you are looking is kept in
   `PlateView` — a centre in degrees and a scale in pixels per degree — and
   each one adopts it on arrival. Deep time is a globe: the nearest equivalent
   of a pan is a turn, of a zoom is a dolly, and its place is its own.
   ============================================================================= */
import { bindPinch, slopFor, armSafariGestureGuard, refuseSafariGestures, type Pinch2, type PointerSet } from './gesture';
import { PLATE_W, PLATE_H, plateScale } from './frame';
import '../styles/mapnav.css';

/** What an input means on one mode's surface. Canvas pixels throughout. */
export interface NavTarget {
  /** Zoom by factor `f` (>1 = in) about the canvas point (sx, sy). */
  zoomAt(sx: number, sy: number, f: number): void;
  /** Move the picture with the hand: dx, dy in canvas px. On a globe, a turn. */
  panBy(dx: number, dy: number): void;
  /** One pinch frame: zoomAt(sx, sy, f) then panBy(dx, dy), PAINTED ONCE. Optional —
   *  without it the two are called in turn, which on a mode that paints in each is two
   *  paints for one frame. */
  pinchAt?(sx: number, sy: number, f: number, dx: number, dy: number): void;
  /** Put the framing back to the mode's home. */
  reset(): void;
  /** Shift-scroll / a sideways swipe moves through time by one step. Returns
   *  true when the step crossed a seam the gesture must not cross twice. */
  stepTime?(dir: 1 | -1): boolean | void;
  /** The same gesture as a continuous move, in wheel px (positive = forward).
   *  When given it replaces stepTime. */
  scrubTime?(px: number): void;
  /** A gesture began (hide tips, close cards, end crossfades). */
  onGesture?(): void;
  /** A gesture ended — the globe uses it to restart its idle clock. */
  onGestureEnd?(): void;
  /** The view's camera as numbers, for the read-only probe below. */
  state?(): Record<string, number>;
}

export interface NavOpts {
  /** A single tap / click that was not part of a double. Delayed DBL_MS so a
   *  double-click can claim it; omitted = no tap action. */
  onTap?(e: { clientX: number; clientY: number; pointerType: string }): void;
  /** Hover (mouse only, no button down) — the mode's tooltip. */
  onHover?(e: PointerEvent): void;
  /** The cluster's corner is inside this element (default: the canvas's parent). */
  host?: HTMLElement | null;
}

// ── THE NUMBERS, ONCE ─────────────────────────────────────────────────────────
/** A wheel pixel: pow(WHEEL, -deltaY). 100px of trackpad ≈ ×0.86. */
export const WHEEL = 1.0015;
/** A ctrl-wheel pixel (trackpad pinch in Chrome / Firefox): finer-grained deltas, steeper base. */
export const PINCH_WHEEL = 1.01;
/** One press of + / − (button or key). */
export const BTN_STEP = 1.6;
/** A double-click / double-tap; shift halves instead. */
export const DBL_STEP = 2;
/** Two taps this close in time and space are a double. */
export const DBL_MS = 260, DBL_PX = 24;
/** Inertia: per-16.7ms friction, and the release speed (px/ms) below which a drag just stops. */
const FRICTION = 0.92, FLING_MIN = 0.25, STOP_V = 0.02;
/** Shift-scroll through time: the Borders rules, now everyone's. */
const STEP_PX = 110, STEP_MS = 70, IDLE_MS = 220, PAD_CAP = 3;

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// ── THE SHARED PLACE OF THE FLAT PLATE ──────────────────────────────────────
/**
 * Where the reader is looking on the equirectangular plate, in terms every flat
 * mode can re-express: the centre of the frame in degrees and the scale in CSS
 * px per degree of longitude (0 = the mode's home framing). `rev` moves on every
 * write so a mode knows whether it has seen the latest.
 */
export const PlateView = {
  lon: 0, lat: 12.5, ppd: 0, rev: 0, by: '',
  save(by: string, lon: number, lat: number, ppd: number) {
    if (by === this.by && Math.abs(lon - this.lon) < 1e-6 && Math.abs(lat - this.lat) < 1e-6 && Math.abs(ppd - this.ppd) < 1e-6) return;
    this.lon = lon; this.lat = lat; this.ppd = ppd; this.by = by; this.rev++;
  },
  home(by: string) { this.ppd = 0; this.lon = 0; this.lat = 12.5; this.by = by; this.rev++; },
};

// ── THE CONTROLLER ─────────────────────────────────────────────────────────────
export interface MapNav {
  readonly P: PointerSet;
  /** a drag (pan) is in progress */
  readonly dragging: boolean;
  /** stop a running fling */
  halt(): void;
  /** the on-screen cluster */
  readonly cluster: HTMLElement;
}

const navs: { cv: HTMLElement; t: NavTarget }[] = [];
// read-only diagnostic handle, like Lab's window.__tl: every map's camera
if (typeof window !== 'undefined') {
  (window as any).__mapnav = { // eslint-disable-line @typescript-eslint/no-explicit-any
    PlateView,
    list: () => navs.map(n => ({ id: n.cv.id, on: n.cv.clientWidth > 0, ...(n.t.state?.() ?? {}) })),
  };
}

/**
 * Wire every map input on `cv` to `t`. Call ONCE per canvas, before the mode
 * registers any pointer listener of its own (bindPinch's ordering rule).
 */
export function bindMapNav(cv: HTMLCanvasElement, t0: NavTarget, o: NavOpts = {}): MapNav {
  // "away from home": set by any zoom or pan, cleared by reset — drives the Reset view pill
  let away = false, onAway: () => void = () => {};
  const over: Partial<NavTarget> = {
    zoomAt: (sx, sy, f) => { away = true; t0.zoomAt(sx, sy, f); onAway(); },
    panBy: (dx, dy) => { away = true; t0.panBy(dx, dy); onAway(); },
    reset: () => { away = false; t0.reset(); onAway(); },
  };
  if (t0.pinchAt) over.pinchAt = (sx, sy, f, dx, dy) => { away = true; t0.pinchAt!(sx, sy, f, dx, dy); onAway(); };
  // a Proxy, not a spread: some targets are class instances whose methods live on
  // the prototype and read `this`, so everything not overridden is bound to t0
  const t = new Proxy(t0, {
    get(target, prop) {
      if (prop in over) return over[prop as keyof NavTarget];
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  }) as NavTarget;
  armSafariGestureGuard();
  refuseSafariGestures(cv);
  navs.push({ cv, t });
  armKeys();

  let drag: { x: number; y: number; moved: boolean; lx: number; ly: number; lt: number; vx: number; vy: number } | null = null;
  let fling = 0;
  const halt = () => { if (fling) cancelAnimationFrame(fling); fling = 0; };
  const local = (cx: number, cy: number) => { const r = cv.getBoundingClientRect(); return [cx - r.left, cy - r.top]; };
  const startDrag = (p: { clientX: number; clientY: number }) => {
    drag = { x: p.clientX, y: p.clientY, moved: false, lx: p.clientX, ly: p.clientY, lt: performance.now(), vx: 0, vy: 0 };
  };

  // two fingers: zoom about the midpoint and carry the sheet with it — the hand holds the map
  /* ONE PAINT PER FRAME (timeline.ts TL.schedule is the same idea). Each finger is its own
     pointermove, so a pinch handed over two samples a frame and each one painted — zoom
     and carry, so up to four paints for one frame on a phone. The samples are now kept
     and applied once on the next animation frame, from where the fingers were when the
     frame began (`a`) to where they are now (`b`). That is the same move: a zoom about a
     point and a carry compose into a zoom about the first point by the product of the
     ratios and a carry by the sum, so the ground under the hand ends under the hand
     exactly as before (only the k and pan clamps can round it differently). Input is
     dispatched before rAF callbacks, so it lands in the frame the fingers moved in. Lift
     a finger and anything pending is applied at once. */
  let pin: { a: Pinch2; b: Pinch2 } | null = null, pinRaf = 0;
  const flushPinch = () => {
    if (pinRaf) { cancelAnimationFrame(pinRaf); pinRaf = 0; }
    const q = pin; pin = null;
    if (!q) return;
    const [sx, sy] = local(q.a.cx, q.a.cy);
    const f = q.b.d / Math.max(1, q.a.d), dx = q.b.cx - q.a.cx, dy = q.b.cy - q.a.cy;
    if (t.pinchAt) t.pinchAt(sx, sy, f, dx, dy);
    else { t.zoomAt(sx, sy, f); t.panBy(dx, dy); }
  };
  const P = bindPinch(cv, {
    onStart: () => { drag = null; halt(); t.onGesture?.(); },
    onPinch: (now, prev) => {
      if (pin) pin.b = now; else pin = { a: prev, b: now };
      if (!pinRaf) pinRaf = requestAnimationFrame(() => { pinRaf = 0; flushPinch(); });
    },
    onEnd: () => { flushPinch(); t.onGestureEnd?.(); },
    onRebase: p => startDrag(p),
  });

  // ── wheel: scroll / pinch zoom, shift or sideways = time ──
  let acc = 0, lastWheel = 0, lastStep = 0, seamLock = false, padSteps = 0;
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    halt();
    const [sx, sy] = local(e.clientX, e.clientY);
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? cv.clientHeight : 1;
    const dx = e.deltaX * unit, dy = e.deltaY * unit;
    t.onGesture?.();
    if (e.ctrlKey) { t.zoomAt(sx, sy, Math.pow(PINCH_WHEEL, -clamp(dy, -60, 60))); t.onGestureEnd?.(); return; }
    const sideways = Math.abs(dx) > Math.abs(dy);
    if (!e.shiftKey && !sideways) {
      if (dy) t.zoomAt(sx, sy, Math.pow(WHEEL, -clamp(dy, -300, 300)));
      t.onGestureEnd?.();
      return;
    }
    if (t.scrubTime) { const d = sideways ? dx : dy; if (d) t.scrubTime(clamp(d, -300, 300)); return; }
    if (!t.stepTime) return;
    const d = sideways ? dx : dy, raw = sideways ? e.deltaX : e.deltaY;
    if (!d) return;
    const now = performance.now();
    const idle = now - lastWheel > IDLE_MS;
    lastWheel = now;
    if (idle) { acc = 0; seamLock = false; padSteps = 0; }
    // the trackpad's signature: legacy wheelDelta ≈ −3 × delta
    const legacy = (sideways ? (e as any).wheelDeltaX : (e as any).wheelDeltaY) as number | undefined; // eslint-disable-line @typescript-eslint/no-explicit-any
    const pad = !!legacy && Math.abs(legacy + 3 * raw) <= 3;
    const notch = (e.deltaMode === 1 && Math.abs(raw) >= 1) || e.deltaMode === 2
      || (!!legacy && legacy % 120 === 0 && !pad)
      || (idle && !pad && e.deltaMode === 0 && Math.abs(d) >= 3);
    const stepBy = (dir: 1 | -1) => {
      if (seamLock) return;
      lastStep = now;
      if (t.stepTime!(dir)) seamLock = true;
    };
    if (notch) { acc = 0; stepBy(d > 0 ? 1 : -1); return; }
    if (Math.sign(acc) !== Math.sign(d)) acc = 0;
    acc = clamp(acc + d, -STEP_PX * 2, STEP_PX * 2);
    if (Math.abs(acc) >= STEP_PX && now - lastStep >= STEP_MS && padSteps < PAD_CAP) {
      const dir = acc > 0 ? 1 : -1;
      acc -= dir * STEP_PX; padSteps++;
      stepBy(dir);
    }
  }, { passive: false });

  // ── Safari's trackpad pinch arrives as gesture events, not ctrl-wheels ──
  let gs = 1;
  const ge = (n: string, f: (e: any) => void) => cv.addEventListener(n, f as EventListener, { passive: false } as any); // eslint-disable-line @typescript-eslint/no-explicit-any
  ge('gesturestart', e => { if (P.multi) return; e.preventDefault(); gs = 1; });
  ge('gesturechange', e => {
    if (P.multi) return;
    e.preventDefault();
    const r = cv.getBoundingClientRect(), f = (e.scale || 1) / gs; gs = e.scale || 1;
    t.zoomAt((e.clientX ?? r.left + r.width / 2) - r.left, (e.clientY ?? r.top + r.height / 2) - r.top, f);
  });
  // the native dblclick is ours below, from pointerup — for mouse AND finger
  cv.addEventListener('dblclick', e => e.preventDefault());

  // ── one finger / the mouse: drag to pan, with inertia; tap; double-tap ──
  cv.addEventListener('pointerdown', e => {
    halt();
    if (P.multi) { drag = null; return; }
    if (e.button !== undefined && e.button > 0) return;
    startDrag(e);
    try { cv.setPointerCapture(e.pointerId); } catch { /* synthetic or ended: still panning */ }
  });
  cv.addEventListener('pointermove', e => {
    if (P.multi) { drag = null; return; }
    if (!drag) { if (e.pointerType === 'mouse' && !e.buttons) o.onHover?.(e); return; }
    const ddx = e.clientX - drag.lx, ddy = e.clientY - drag.ly;
    if (!drag.moved && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > slopFor(e)) {
      drag.moved = true; t.onGesture?.();
      // the slop is spent, not swallowed: the sheet catches up to the hand
      t.panBy(e.clientX - drag.x - ddx, e.clientY - drag.y - ddy);
    }
    const now = performance.now(), dt = Math.max(1, now - drag.lt);
    // a short exponential average of the hand's speed, for the fling
    drag.vx = drag.vx * 0.6 + (ddx / dt) * 0.4; drag.vy = drag.vy * 0.6 + (ddy / dt) * 0.4;
    drag.lx = e.clientX; drag.ly = e.clientY; drag.lt = now;
    if (drag.moved) t.panBy(ddx, ddy);
  });
  let pend: { t: number; x: number; y: number; timer: number } | null = null;
  const end = (e: PointerEvent, cancelled: boolean) => {
    const d = drag; drag = null;
    if (!d) return;
    if (d.moved) {
      // FLING: carry on at the release speed, decaying — the same feel on every mode
      const idle = performance.now() - d.lt > 60;
      let vx = idle ? 0 : d.vx, vy = idle ? 0 : d.vy;
      if (!cancelled && !reduced() && Math.hypot(vx, vy) > FLING_MIN) {
        let last = performance.now();
        const step = (now: number) => {
          const dt = Math.min(48, now - last); last = now;
          const k = Math.pow(FRICTION, dt / 16.7);
          vx *= k; vy *= k;
          t.panBy(vx * dt, vy * dt);
          if (Math.hypot(vx, vy) < STOP_V) { fling = 0; t.onGestureEnd?.(); return; }
          fling = requestAnimationFrame(step);
        };
        fling = requestAnimationFrame(step);
      } else t.onGestureEnd?.();
      return;
    }
    if (cancelled || P.tapBlocked) return;
    const now = performance.now();
    if (pend && now - pend.t < DBL_MS && Math.hypot(e.clientX - pend.x, e.clientY - pend.y) < DBL_PX) {
      clearTimeout(pend.timer); pend = null;
      const [sx, sy] = local(e.clientX, e.clientY);
      t.onGesture?.();
      t.zoomAt(sx, sy, e.shiftKey ? 1 / DBL_STEP : DBL_STEP);
      t.onGestureEnd?.();
      return;
    }
    if (pend) clearTimeout(pend.timer);
    const ev = { clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType };
    pend = { t: now, x: e.clientX, y: e.clientY, timer: window.setTimeout(() => { pend = null; o.onTap?.(ev); }, o.onTap ? DBL_MS : 0) };
  };
  cv.addEventListener('pointerup', e => end(e, false));
  cv.addEventListener('pointercancel', e => end(e, true));

  // ── the cluster: − ⟲ + in the same corner of every mode ──
  const host = o.host ?? cv.parentElement!;
  const cluster = document.createElement('div');
  cluster.className = 'tl-mapnav';
  cluster.setAttribute('role', 'group');
  cluster.setAttribute('aria-label', 'Map zoom');
  const btn = (label: string, title: string, svg: string, act: () => void) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'tl-iconbtn tl-mapnav__btn';
    b.setAttribute('aria-label', label); b.title = title; b.innerHTML = svg;
    b.addEventListener('click', () => { halt(); act(); });
    return b;
  };
  const centre = () => [cv.clientWidth / 2, cv.clientHeight / 2];
  cluster.append(
    btn('Zoom in', 'Zoom in · or scroll, pinch, double-click, +', ICON_PLUS, () => { const [x, y] = centre(); t.zoomAt(x, y, BTN_STEP); }),
    btn('Zoom out', 'Zoom out · or scroll, pinch, shift-double-click, −', ICON_MINUS, () => { const [x, y] = centre(); t.zoomAt(x, y, 1 / BTN_STEP); }),
    btn('Reset view', 'Reset view — frame the whole world again · R', ICON_RESET, () => t.reset()),
  );
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.append(cluster);

  // A LABELLED "RESET VIEW" WHEN YOU ARE AWAY FROM HOME (owner, 12. 12. 2026:
  // "there shoudl be reset view option on the map"). The ↺ in the cluster was
  // there but read as nothing; this pill appears at the top of the map only
  // once you have zoomed or panned, says what it does, and goes on use.
  const pill = document.createElement('button');
  pill.type = 'button'; pill.className = 'tl-mapnav__reset';
  pill.innerHTML = ICON_RESET + '<span>Reset view</span>';
  pill.title = 'Frame the whole world again · R';
  pill.hidden = true;
  pill.addEventListener('click', () => { halt(); t.reset(); });
  host.append(pill);
  let raf = 0;
  onAway = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { pill.hidden = !away; });
  };

  return {
    P, cluster, halt,
    get dragging() { return !!drag && drag.moved; },
  };
}

// ── keys: + / − zoom, 0 or R reset, Shift + arrows pan ─────────────────────────
// Plain arrows stay the time rail's (Lab.tsx), on every mode. One document
// listener for all the maps; it acts on whichever map canvas is on screen.
let keysArmed = false;
function armKeys() {
  if (keysArmed || typeof document === 'undefined') return;
  keysArmed = true;
  document.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    const tg = e.target as HTMLElement | null;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT' || tg.isContentEditable)) return;
    if (document.querySelector('[role="menu"]:not([hidden]), [role="dialog"][aria-modal="true"]:not([hidden])')) return;
    const n = navs.find(x => x.cv.clientWidth > 0 && x.cv.isConnected);
    if (!n) return;
    const { cv, t } = n;
    const cx = cv.clientWidth / 2, cy = cv.clientHeight / 2;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); t.zoomAt(cx, cy, BTN_STEP); return; }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); t.zoomAt(cx, cy, 1 / BTN_STEP); return; }
    // R is the shell's "Reset view" key everywhere; on a map it is this reset
    if (e.key === '0' || e.key === 'r' || e.key === 'R') { t.reset(); return; }
    if (e.shiftKey && e.key.startsWith('Arrow')) {
      const step = Math.round(Math.min(cv.clientWidth, cv.clientHeight) * 0.15);
      const dx = e.key === 'ArrowLeft' ? step : e.key === 'ArrowRight' ? -step : 0;
      const dy = e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0;
      if (!dx && !dy) return;
      e.preventDefault();
      // Shift + arrows MOVE THE VIEW, not time: the rail's own arrow handler
      // (window, bubble) must not also step the year.
      e.stopPropagation();
      t.panBy(dx, dy);
    }
  }, true);
}

// ── THE FLAT PLATE'S CAMERA, for the modes that had none ─────────────────────
/**
 * Zoom and pan over the 1000 × 403 equirectangular plate (180°W–180°E,
 * 85°N–60°S), with Borders' rules: k = 1 is the stage's home framing
 * (frame.ts), k never goes below "the whole world fits" nor above 9, and the
 * pan is clamped so there is never void beyond the world's edge. State is a
 * centre in degrees, so a resize keeps the place.
 */
export class PlateCam {
  k = 1; lon = 0; lat = 12.5; private seen = -1;
  constructor(readonly id: string) {}
  /** Plate px per plate unit at home, for this canvas. */
  s0(cw: number, ch: number) { return plateScale(cw, ch); }
  kMin(cw: number, ch: number) { return Math.min(1, Math.min(cw / PLATE_W, ch / PLATE_H) / this.s0(cw, ch)); }
  /** The zoomed plate on a cw × ch canvas — the same shape plateFrame() returns. */
  frame(cw: number, ch: number) {
    this.adopt(cw, ch);
    const s = this.s0(cw, ch) * this.k, mw = PLATE_W * s, mh = PLATE_H * s;
    let ox = cw / 2 - (this.lon + 180) / 360 * mw, oy = ch / 2 - (85 - this.lat) / 145 * mh;
    ox = mw <= cw ? (cw - mw) / 2 : clamp(ox, cw - mw, 0);
    oy = mh <= ch ? (ch - mh) / 2 : clamp(oy, ch - mh, 0);
    // write the clamped centre back, so a pan into the wall does not bank travel
    this.lon = (cw / 2 - ox) / mw * 360 - 180; this.lat = 85 - (ch / 2 - oy) / mh * 145;
    return { s, mw, mh, ox, oy };
  }
  /** Take up the place another flat mode left, once per change. */
  private adopt(cw: number, ch: number) {
    if (this.seen === PlateView.rev) return;
    this.seen = PlateView.rev;
    if (PlateView.by === this.id) return;
    if (!PlateView.ppd) { this.k = 1; this.lon = 0; this.lat = 12.5; return; }
    const s0 = this.s0(cw, ch);
    this.k = clamp(PlateView.ppd / (s0 * PLATE_W / 360), this.kMin(cw, ch), 9);
    this.lon = PlateView.lon; this.lat = clamp(PlateView.lat, -60, 85);
  }
  private save(cw: number, ch: number) {
    const f = this.frame(cw, ch);
    if (this.k === 1 && Math.abs(this.lon) < 1e-3) { PlateView.home(this.id); this.seen = PlateView.rev; return; }
    PlateView.save(this.id, this.lon, this.lat, f.mw / 360);
    this.seen = PlateView.rev;
  }
  zoomAt(cw: number, ch: number, sx: number, sy: number, f: number) {
    const a = this.frame(cw, ch);
    const lon = (sx - a.ox) / a.mw * 360 - 180, lat = 85 - (sy - a.oy) / a.mh * 145;
    const nk = clamp(this.k * f, this.kMin(cw, ch), 9);
    if (nk === this.k) return false;
    this.k = nk;
    const mw = a.mw / a.s * this.s0(cw, ch) * nk, mh = a.mh / a.s * this.s0(cw, ch) * nk;
    // the point under the hand stays under the hand
    this.lon = lon - (sx - cw / 2) / mw * 360; this.lat = lat + (sy - ch / 2) / mh * 145;
    this.save(cw, ch);
    return true;
  }
  panBy(cw: number, ch: number, dx: number, dy: number) {
    const a = this.frame(cw, ch);
    this.lon -= dx / a.mw * 360; this.lat += dy / a.mh * 145;
    this.save(cw, ch);
  }
  reset() { this.k = 1; this.lon = 0; this.lat = 12.5; PlateView.home(this.id); this.seen = PlateView.rev; }
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

const ICON_PLUS = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>';
const ICON_MINUS = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3.5 8h9"/></svg>';
const ICON_RESET = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 6.2A5 5 0 1 1 3 9.5"/><path d="M2.8 2.8v3.6h3.6"/></svg>';
