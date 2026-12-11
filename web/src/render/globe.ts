/* =============================================================================
   DEEP TIME — the Map group's globe, from today back to the formation of the
   Earth. The shell half: DOM, scrubber, captions, the hand-off into history.
   three.js-free, like ./cube.ts; the WebGL lives in ./globe/engine.ts and is
   reached ONLY through the dynamic import in load().

   "Make the map go all the way to the joined continent a long long time ago
   (palathea or something) - include transformations of how earth looked.
   Maybe we could enable 3D of earth (google earth style) going all the way to
   formation of the earth"

   The flat atlas (./map.ts) starts at 3000 BCE because that is where borders
   start. Before borders there are coastlines, and before coastlines there is
   a magma ocean — and none of that reads on a flat map, because the thing that
   happened to the continents is that they moved over a SPHERE. So the deep
   past is a globe, and the bridge back to the atlas is one button at the
   recent end: "Into history →".

   Lab.tsx owns only the empty #globeBox and three calls (init, render, H);
   everything inside the box is built here, so this view can grow without
   touching the shell that four other agents are editing.
   ============================================================================= */
import { $, gotoTab, tokens } from './shared';
import { ERAS, MOMENTS, posOf, maOf, eraAt, momentNear, fmtMa, DATA_MAX } from './globe/eras';
import type { GlobeEngine } from './globe/engine';
import { bindMapNav } from './mapnav';
import '../styles/globe.css';

// the rail's own Play / Pause glyphs (Lab.tsx I.play / I.pause): one play button app-wide
const PLAY_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.4v9.2a.5.5 0 0 0 .76.43l7.3-4.6a.5.5 0 0 0 0-.86l-7.3-4.6A.5.5 0 0 0 5 3.4z" fill="currentColor"/></svg>';
const PAUSE_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="3.5" width="2.6" height="9" rx=".8" fill="currentColor"/><rect x="9.4" y="3.5" width="2.6" height="9" rx=".8" fill="currentColor"/></svg>';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e;
};

/** luminance of a CSS colour string — rgb() or #hex — to tell the themes apart */
function isDark(c: string): boolean {
  let r = 0, g = 0, b = 0;
  const m = c.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  if (m) { r = +m[1]; g = +m[2]; b = +m[3]; }
  else if (/^#[0-9a-f]{6}/i.test(c)) { r = parseInt(c.slice(1, 3), 16); g = parseInt(c.slice(3, 5), 16); b = parseInt(c.slice(5, 7), 16); }
  else return true;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.5;
}

export const Globe = {
  /** sizeRenderers() writes this */
  H: 600,
  box: null as HTMLElement | null,
  cv: null as HTMLCanvasElement | null,
  engine: null as GlobeEngine | null,
  loading: false,
  error: null as string | null,
  /** slider position, 0 = formation … 1 = today */
  pos: 1,
  playing: false,
  playRaf: 0,
  themeSig: '',
  ui: {} as Record<string, HTMLElement>,
  range: null as HTMLInputElement | null,

  init() {
    const box = this.box = $<HTMLElement>('#globeBox');
    if (!box) return;
    const cv = this.cv = el('canvas', 'tl-globe__cv') as HTMLCanvasElement;
    cv.id = 'globeCanvas'; cv.width = 1200; cv.height = 760;
    cv.setAttribute('aria-label', 'Globe of the Earth at the chosen age — drag to turn, scroll or pinch to zoom');
    box.append(cv);
    // THE SAME CONTROLS AS EVERY MAP (mapnav.ts). A globe has no pan, so the
    // nearest equivalent stands in: a drag TURNS it under the hand, a zoom is
    // a dolly about the centre, reset puts Europe and Africa back in front.
    // The engine arrives later (dynamic import); until then the inputs no-op.
    bindMapNav(cv, {
      zoomAt: (_x, _y, f) => this.engine?.zoomBy(f),
      panBy: (dx, dy) => this.engine?.rotateBy(dx, dy),
      reset: () => this.engine?.home(),
      stepTime: dir => { this.stopPlay(); this.setPos(this.pos + dir * 0.005); },
      onGesture: () => this.engine?.hold(true),
      onGestureEnd: () => this.engine?.hold(false),
      state: () => ({ pos: this.pos, ...(this.engine?.cam() ?? {}) }),
    }, { host: box });

    // readout — top left, a readout never a control
    const ro = el('div', 'tl-globe__readout');
    const big = el('div', 'tl-globe__age'), sub = el('div', 'tl-globe__sub');
    const mo = el('div', 'tl-globe__moment'), moT = el('div', 'tl-globe__mtitle'), moN = el('div', 'tl-globe__mnote');
    mo.append(moT, moN); ro.append(mo);
    // ONE BAR: the age is the bar's readout, in the same cell, type and
    // padding as every other view's year (timerail.css); the moment's note
    // stays on the film, top left.
    const busy = el('div', 'tl-globe__busy'); busy.setAttribute('role', 'status'); busy.hidden = true;

    // the deep-time scrubber
    const bar = el('div', 'tl-globe__bar');
    const play = el('button', 'tl-globe__play') as HTMLButtonElement;
    play.type = 'button'; play.title = 'Play 4.5 billion years'; play.setAttribute('aria-label', 'Play through time');
    play.innerHTML = PLAY_SVG;
    const track = el('div', 'tl-globe__track');
    const bands = el('div', 'tl-globe__bands');
    for (const e of ERAS) {
      const b = el('div', 'tl-globe__band');
      b.dataset.tone = String(e.tone);
      const l = posOf(e.from), r = posOf(e.to);
      b.style.left = (l * 100) + '%'; b.style.width = ((r - l) * 100) + '%';
      b.title = `${e.name} · ${fmtMa(e.from).big} – ${e.to ? fmtMa(e.to).big : 'today'}`;
      b.append(el('span', 'tl-globe__bandname', e.name));
      bands.append(b);
    }
    const ticks = el('div', 'tl-globe__ticks');
    for (const m of MOMENTS) {
      const t = el('button', 'tl-globe__tick') as HTMLButtonElement;
      t.type = 'button'; t.style.left = (posOf(m.ma) * 100) + '%'; t.title = `${m.label} — ${fmtMa(m.ma).sub}`;
      t.append(el('span', 'tl-globe__ticklabel', m.label));
      t.addEventListener('click', () => this.tweenTo(posOf(m.ma)));
      ticks.append(t);
    }
    const range = this.range = el('input', 'tl-globe__range') as HTMLInputElement;
    range.type = 'range'; range.min = '0'; range.max = '1000'; range.step = '1';
    range.setAttribute('aria-label', 'Age of the Earth shown');
    range.addEventListener('input', () => { this.stopPlay(); this.setPos(+range.value / 1000); });
    track.append(bands, ticks, range);
    const into = el('button', 'tl-globe__into', 'Into history →') as HTMLButtonElement;
    into.type = 'button'; into.title = 'Open the historical map — borders from 3000 BCE';
    into.addEventListener('click', () => { this.stopPlay(); gotoTab('map'); });
    const read = el('div', 'tl-globe__read');
    read.append(big, sub);
    bar.append(read, play, track, into);

    const credit = el('div', 'tl-globe__credit');
    credit.textContent = `Coastlines to ${DATA_MAX / 1000} Ga: Merdith et al. 2021 via GPlates Web Service (EarthByte), CC BY 4.0. Older worlds are illustrative.`;
    box.append(ro, busy, bar, credit);
    this.ui = { big, sub, mo, moT, moN, busy, play, ticks, into };

    play.addEventListener('click', () => (this.playing ? this.stopPlay() : this.startPlay()));

    // THE FRAME LOOP STOPS OFF SCREEN — the same contract as the cube: Lab's
    // renderTab() never calls the view you LEFT, so only this can stop it.
    if (typeof IntersectionObserver !== 'undefined') {
      new IntersectionObserver((es) => {
        for (const e of es) { if (e.isIntersecting) this.render(); else { this.engine?.stop(); this.stopPlay(); } }
      }).observe(cv);
    }
    this.setPos(1);
  },

  // ── time ─────────────────────────────────────────────────────────────────
  setPos(p: number) {
    this.pos = Math.max(0, Math.min(1, p));
    const ma = this.pos > 0.9995 ? 0 : maOf(this.pos);
    if (this.range && document.activeElement !== this.range) this.range.value = String(Math.round(this.pos * 1000));
    else if (this.range) this.range.value = String(Math.round(this.pos * 1000));
    this.engine?.setAge(ma);
    this.paint(ma);
  },

  paint(ma: number) {
    const u = this.ui; if (!u.big) return;
    const f = fmtMa(ma), era = eraAt(ma);
    u.big.textContent = f.big;
    u.sub.textContent = ma < 0.05 ? era.name + ' · present day' : `${f.sub} · ${era.name}`;
    const m = momentNear(ma);
    u.mo.hidden = !m;
    u.moT.hidden = !!m && m.label === f.big;     // "Today" once, not twice
    if (m) { u.moT.textContent = m.label; u.moN.textContent = m.note; }
    // the bridge to history lights up as you arrive at the recent end
    u.into.dataset.near = String(ma < 5);
    this.box?.style.setProperty('--globe-pos', String(this.pos));
    this.range?.setAttribute('aria-valuetext', `${f.sub}, ${era.name}${m ? ', ' + m.label : ''}`);
  },

  tweenTo(target: number) {
    this.stopPlay();
    const from = this.pos, t0 = performance.now(), dur = 900;
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / dur), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      this.setPos(from + (target - from) * e);
      if (t < 1) this.playRaf = requestAnimationFrame(step); else this.playRaf = 0;
    };
    this.playRaf = requestAnimationFrame(step);
  },

  /** the whole story in ~40 s, at constant SLIDER speed — so each chapter gets the time its width does */
  startPlay() {
    if (this.pos > 0.995) this.setPos(0);
    this.playing = true;
    if (this.ui.play) { this.ui.play.innerHTML = PAUSE_SVG; this.ui.play.setAttribute('aria-pressed', 'true'); }
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const next = this.pos + dt / 40;
      this.setPos(next);
      if (next >= 1) { this.stopPlay(); return; }
      this.playRaf = requestAnimationFrame(step);
    };
    this.playRaf = requestAnimationFrame(step);
  },
  stopPlay() {
    if (this.playRaf) cancelAnimationFrame(this.playRaf);
    this.playRaf = 0;
    if (!this.playing) return;
    this.playing = false;
    if (this.ui.play) { this.ui.play.innerHTML = PLAY_SVG; this.ui.play.setAttribute('aria-pressed', 'false'); }
  },

  // ── the frame the shell calls ─────────────────────────────────────────────
  render() {
    const cv = this.cv; if (!cv) return;
    const w = cv.clientWidth || cv.parentElement?.clientWidth || 0;
    if (!w) { this.engine?.stop(); return; }
    const h = Math.max(320, Math.round(this.H));
    cv.style.height = h + 'px';
    this.layoutTicks();
    if (this.engine) {
      this.engine.resize(w, h);
      const sig = this.themeSignature();
      if (sig !== this.themeSig) { this.themeSig = sig; this.engine.retheme(isDark(tokens().bg)); }
      this.engine.start();
      return;
    }
    if (this.loading || this.error) return;
    void this.load(w, h);
  },

  /** moment labels that would collide are hidden, nearest-to-today first wins */
  layoutTicks() {
    const ticks = this.ui.ticks; if (!ticks) return;
    const W = ticks.clientWidth; if (!W) return;
    let lastX = Infinity;
    const els = [...ticks.children].reverse() as HTMLElement[];
    for (const t of els) {
      const x = parseFloat(t.style.left) / 100 * W;
      const ok = lastX - x > 74;
      t.dataset.label = String(ok);
      if (ok) lastX = x;
    }
  },

  themeSignature() { const T = tokens(); return T.bg + T.ink; },

  async load(w: number, h: number) {
    this.loading = true;
    this.themeSig = this.themeSignature();
    this.cv!.style.height = h + 'px';
    const busy = this.ui.busy; if (busy) { busy.hidden = false; busy.textContent = 'Loading 4.5 billion years…'; }
    try {
      // THE dynamic import — three.js lives behind exactly this line
      const mod = await import('./globe/engine');
      this.engine = await mod.GlobeEngine.create(this.cv!);
      this.engine.retheme(isDark(tokens().bg));
      this.engine.resize(w, h);
      this.engine.setAge(this.pos > 0.9995 ? 0 : maOf(this.pos));
      this.engine.start();
      if (busy) busy.hidden = true;
    } catch (e) {
      this.error = String((e as Error)?.message || e);
      console.error('[globe] ' + this.error);
      if (busy) busy.textContent = 'The globe could not start — ' + this.error;
    } finally {
      this.loading = false;
    }
    // THE SIZE IT HAS NOW, NOT THE ONE IT HAD WHEN THE IMPORT STARTED (audit
    // D10, 10. 12. 2026: "the texture is blurry"). load() captured w × h
    // before sizeRenderers ran — Globe.H was still its 600 default — and every
    // render() during the import returned early, so a 1440 × 855 canvas kept a
    // 1440 × 600 drawing buffer, stretched into an egg and blurred by the
    // stretch. One render() here resizes the engine to the canvas as it stands.
    if (this.engine) this.render();
  },
};

