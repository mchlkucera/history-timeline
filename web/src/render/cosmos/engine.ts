/* =============================================================================
   BEFORE THE EARTH — the WebGL half. Reached ONLY through the dynamic import in
   ../cosmos.ts, like ../globe/engine.ts, so three.js stays out of the first
   paint and a reader who never scrolls past 4.54 Ga never fetches it.

   ONE SCENE, ONE NUMBER. The shell turns the age into a story position `s`
   (0 = the young Earth filling the frame, 9 = the Big Bang) and everything here
   is a pure function of it: which layers are lit, how big each one is, where
   the camera looks. So a scrub is a camera move, never a slide change.

   THE PULL-BACK IS A ZOOM IN LOG SPACE. Earth, the Sun's disk and the galaxy
   are 10⁹ apart in size, which no float depth buffer survives; so each layer
   keeps a comfortable size of its own and is SCALED by 10^(home − Λ(s)), where
   Λ is the camera's log-zoom. Each layer sits at its anchor inside the next one
   (Earth in the disk, the disk at the Sun's place in the galaxy), so the
   camera's target slides from one to the next as it pulls away.

   THE LOOK: soft point sprites with additive blending, a dark sky, nothing
   neon. Rotation and camera drift only when motion is allowed.
============================================================================= */
import * as THREE from 'three';

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const sstep = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** 1 inside [b, c], easing up over [a, b] and down over [c, d] */
const win = (s: number, a: number, b: number, c: number, d: number) => sstep(a, b, s) * (1 - sstep(c, d, s));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** the camera's log10 zoom at story position s, piecewise linear */
const LAMBDA: [number, number][] = [[0, 0], [1, 1.6], [2, 3.4], [3, 3.6], [4, 4.8], [9, 4.95]];
function lambda(s: number): number {
  if (s <= 0) return 0;
  for (let i = 1; i < LAMBDA.length; i++) {
    const [s1, l1] = LAMBDA[i], [s0, l0] = LAMBDA[i - 1];
    if (s <= s1) return lerp(l0, l1, (s - s0) / (s1 - s0));
  }
  return LAMBDA[LAMBDA.length - 1][1];
}
const HOME = { earth: 0, disk: 1.6, galaxy: 3.4, web: 4.8 };
/** where the Sun sits in the galaxy (natural units, radius 5.5): ~27,000 of ~50,000 light-years out */
const SUN_IN_GALAXY = new THREE.Vector3(2.2, 0, 0.75);
/** where Earth sits in the disk (natural units, radius 5) */
const EARTH_IN_DISK = new THREE.Vector3(1.55, 0, 0.5);

// ── one point shader for every particle layer ─────────────────────────────
const VERT = /* glsl */`
  attribute vec3 color;
  attribute float size;
  attribute vec4 polar;      // r, angle, height, angular speed
  attribute vec3 alt;        // the galaxy's younger, clumpier self
  attribute float kind;      // web: 0 gas, 1 star, 2 galaxy
  uniform float uTime, uScale, uPx, uYoung, uPuff, uMaxPx;
  uniform vec3 uKind;        // brightness per kind
  uniform vec3 uOffset;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float th = polar.y + uTime * polar.w;
    vec3 p = vec3(cos(th) * polar.x, polar.z * (1.0 + uPuff * 3.0), sin(th) * polar.x);
    p = mix(p, alt, uYoung);
    vec4 mv = modelViewMatrix * vec4(p * uScale + uOffset, 1.0);
    float px = size * uScale * uPx / max(-mv.z, 1e-3);
    float k = kind < 0.5 ? uKind.x : kind < 1.5 ? uKind.y : uKind.z;
    // below a pixel a sprite fades instead of shimmering
    vAlpha = k * clamp(px * px, 0.0, 1.0);
    gl_PointSize = clamp(px, 1.0, uMaxPx);
    vColor = color;
    gl_Position = projectionMatrix * mv;
  }`;
const FRAG = /* glsl */`
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float d = dot(q, q) * 4.0;
    float a = exp(-d * 3.2) * (1.0 - smoothstep(0.75, 1.0, d));
    gl_FragColor = vec4(vColor, a * vAlpha * uOpacity);
  }`;

/** the sky shell around the camera: the first atoms' glow, the plasma, the first instant */
const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SKY_FRAG = /* glsl */`
  uniform float uCmb, uHot, uWhite, uTime;
  varying vec3 vDir;
  float h(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float n3(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  void main() {
    vec3 d = normalize(vDir);
    float m = 0.5 * n3(d * 5.0) + 0.3 * n3(d * 11.0 + 3.1) + 0.2 * n3(d * 23.0 + 7.7);
    // the first atoms: a mottled warm glow, low contrast (the CMB's ripples are 1 part in 100,000)
    vec3 cmb = mix(vec3(0.42, 0.16, 0.06), vec3(0.95, 0.52, 0.22), smoothstep(0.3, 0.75, m));
    // the plasma before them: brighter, smoother, yellow-white
    vec3 hot = mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.9, 0.7), m);
    vec3 c = mix(cmb, hot, uHot);
    c = mix(c, vec3(1.0, 0.97, 0.92) * (0.9 + 0.1 * m), uWhite * 0.9);
    float a = max(uCmb, max(uHot, uWhite));
    gl_FragColor = vec4(c * a, 1.0);
  }`;

interface Layer { pts: THREE.Points; mat: THREE.ShaderMaterial }

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
function gauss(r: () => number) { return Math.sqrt(-2 * Math.log(Math.max(1e-9, r()))) * Math.cos(2 * Math.PI * r()); }

function layer(n: number, fill: (i: number, polar: Float32Array, alt: Float32Array, col: Float32Array, size: Float32Array, kind: Float32Array) => void): Layer {
  const polar = new Float32Array(n * 4), alt = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const size = new Float32Array(n), kind = new Float32Array(n);
  for (let i = 0; i < n; i++) fill(i, polar, alt, col, size, kind);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));  // computed in the shader
  g.setAttribute('polar', new THREE.BufferAttribute(polar, 4));
  g.setAttribute('alt', new THREE.BufferAttribute(alt, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1));
  g.setAttribute('kind', new THREE.BufferAttribute(kind, 1));
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 }, uScale: { value: 1 }, uPx: { value: 500 }, uYoung: { value: 0 }, uPuff: { value: 0 },
      uMaxPx: { value: 64 }, uKind: { value: new THREE.Vector3(1, 1, 1) }, uOffset: { value: new THREE.Vector3() },
      uOpacity: { value: 1 },
    },
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  return { pts, mat };
}

const rgb = (r: number, g: number, b: number): [number, number, number] => [r / 255, g / 255, b / 255];
function put(a: Float32Array, i: number, c: [number, number, number], k = 1) { a[i * 3] = c[0] * k; a[i * 3 + 1] = c[1] * k; a[i * 3 + 2] = c[2] * k; }

export class CosmosEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.01, 400);
  private earth: THREE.Mesh;
  private earthMat: THREE.MeshBasicMaterial;
  private earthTex: THREE.CanvasTexture | null = null;
  private sun: Layer; private disk: Layer; private galaxy: Layer; private marker: Layer; private web: Layer;
  private sky: THREE.Mesh; private skyMat: THREE.ShaderMaterial;
  private w = 0; private h = 0;

  constructor(private canvas: HTMLCanvasElement, private reduced: boolean) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.setClearColor(new THREE.Color('#05070c'), 1);
    const few = reduced ? 0.45 : 1;

    // the sky shell, drawn first
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false,
      uniforms: { uCmb: { value: 0 }, uHot: { value: 0 }, uWhite: { value: 0 }, uTime: { value: 0 } },
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(150, 48, 32), this.skyMat);
    this.sky.renderOrder = -10; this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // THE YOUNG EARTH: the flat map's own magma ocean, wrapped on a sphere
    this.earthMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false, depthWrite: false });
    this.earth = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), this.earthMat);
    this.earth.renderOrder = 5;
    this.scene.add(this.earth);

    // THE SOLAR DISK: gas and dust in Keplerian orbits, two cleared lanes
    const r1 = rng(11);
    this.disk = layer(Math.round(16000 * few), (i, polar, alt, col, size) => {
      let r = 0;
      for (;;) {
        r = 0.2 + 4.8 * Math.pow(r1(), 1.25);
        const gap = Math.exp(-((r - 2.3) ** 2) / 0.02) * 0.85 + Math.exp(-((r - 3.7) ** 2) / 0.03) * 0.7;
        if (r1() > gap) break;
      }
      polar[i * 4] = r; polar[i * 4 + 1] = r1() * Math.PI * 2;
      polar[i * 4 + 2] = gauss(r1) * 0.035 * r; polar[i * 4 + 3] = 0.25 * Math.pow(r, -1.5);
      const t = clamp01((r - 0.2) / 4.4);
      const c = [lerp(1, 0.62, t), lerp(0.82, 0.42, t), lerp(0.55, 0.3, t)] as [number, number, number];
      put(col, i, c, lerp(0.55, 0.22, t) * (0.6 + 0.4 * r1()));
      size[i] = 0.05 + 0.08 * r1();
    });
    // the Sun: a hot core and a wide soft glow
    this.sun = layer(3, (i, polar, alt, col, size) => {
      polar[i * 4 + 3] = 0;
      const s = [0.5, 1.3, 3.4][i], k = [1.0, 0.5, 0.16][i];
      put(col, i, i === 0 ? rgb(255, 250, 236) : rgb(255, 214, 150), k); size[i] = s;
    });
    this.sun.mat.uniforms.uMaxPx.value = 512;

    // THE MILKY WAY: a barred spiral, and a clumpier, smaller young self to morph into
    const r2 = rng(23);
    const clumps = Array.from({ length: 14 }, (_, k) => {
      const a = r2() * Math.PI * 2, d = k < 3 ? 0.3 * r2() : 1.6 + 3.2 * r2();
      return [Math.cos(a) * d, gauss(r2) * 0.9, Math.sin(a) * d, k < 3 ? 0.9 : 0.25 + 0.35 * r2()];
    });
    this.galaxy = layer(Math.round(42000 * few), (i, polar, alt, col, size) => {
      const u = r2();
      let r: number, a: number, y: number, c: [number, number, number], br: number;
      const sz = 0.035 + 0.05 * r2();
      if (u < 0.22) {            // bulge and bar
        r = Math.abs(gauss(r2)) * 0.6; a = r2() * Math.PI * 2; y = gauss(r2) * 0.22 * Math.exp(-r);
        c = rgb(255, 214, 160); br = 0.2;
      } else {                   // the arms: two major, two minor, logarithmic
        const arm = Math.floor(r2() * 4), major = arm % 2 === 0;
        r = 0.6 + 3.9 * Math.pow(r2(), 0.9);
        a = arm * Math.PI / 2 + Math.log(r / 0.6) / 0.42 + gauss(r2) * (major ? 0.13 : 0.2) * (1 + 0.25 * r);
        y = gauss(r2) * 0.07;
        const young = r2() < 0.05;
        c = young ? rgb(255, 150, 175) : r2() < 0.5 ? rgb(180, 200, 255) : rgb(235, 232, 250);
        br = (major ? 0.36 : 0.24) * (young ? 1.2 : 1);
        if (r2() < 0.14) { a = r2() * Math.PI * 2; br *= 0.45; }  // the disk between the arms
      }
      polar[i * 4] = r; polar[i * 4 + 1] = a; polar[i * 4 + 2] = y; polar[i * 4 + 3] = -0.05 / (0.6 + r);
      // the younger self: a puffy core and clumps falling in
      const cl = clumps[Math.floor(r2() * clumps.length)], spread = cl[3];
      alt[i * 3] = cl[0] + gauss(r2) * spread; alt[i * 3 + 1] = cl[1] + gauss(r2) * spread; alt[i * 3 + 2] = cl[2] + gauss(r2) * spread;
      put(col, i, c, br * (0.6 + 0.4 * r2())); size[i] = sz;
    });
    this.galaxy.mat.uniforms.uMaxPx.value = 24;
    // where the Sun forms: a small pale ring of points around its place
    this.marker = layer(48, (i, polar, alt, col, size) => {
      polar[i * 4] = 0.22; polar[i * 4 + 1] = i / 48 * Math.PI * 2; polar[i * 4 + 3] = 0;
      put(col, i, rgb(200, 225, 255), 0.5); size[i] = 0.05;
    });

    // THE EARLY UNIVERSE: filaments of gas; stars, then small galaxies, along them
    const r3 = rng(37);
    const nodes = Array.from({ length: 34 }, () => [(r3() - 0.5) * 13, (r3() - 0.5) * 7, (r3() - 0.5) * 13]);
    const edges: [number, number][] = [];
    nodes.forEach((p, a) => {
      const near = nodes.map((q, b) => [b, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])] as [number, number])
        .filter(([b]) => b !== a).sort((x, y) => x[1] - y[1]).slice(0, 3);
      for (const [b] of near) if (a < b) edges.push([a, b]);
    });
    this.web = layer(Math.round(26000 * few), (i, polar, alt, col, size, kind) => {
      const [ea, eb] = edges[Math.floor(r3() * edges.length)], t = r3();
      const pa = nodes[ea], pb = nodes[eb], wob = 0.22 + 0.25 * Math.min(t, 1 - t);
      const x = lerp(pa[0], pb[0], t) + gauss(r3) * wob, y = lerp(pa[1], pb[1], t) + gauss(r3) * wob, z = lerp(pa[2], pb[2], t) + gauss(r3) * wob;
      polar[i * 4 + 3] = 0;
      alt[i * 3] = x; alt[i * 3 + 1] = y; alt[i * 3 + 2] = z;
      const u = r3();
      if (u < 0.02) { kind[i] = 1; put(col, i, rgb(190, 210, 255), 1.0); size[i] = 0.13; }
      else if (u < 0.2) {
        // a small galaxy: points gathered tight around a few seeds on the web
        kind[i] = 2;
        const seed = Math.floor(t * 9) / 9, pc = [lerp(pa[0], pb[0], seed), lerp(pa[1], pb[1], seed), lerp(pa[2], pb[2], seed)];
        alt[i * 3] = pc[0] + gauss(r3) * 0.08; alt[i * 3 + 1] = pc[1] + gauss(r3) * 0.05; alt[i * 3 + 2] = pc[2] + gauss(r3) * 0.08;
        put(col, i, r3() < 0.6 ? rgb(200, 215, 255) : rgb(255, 225, 190), 0.4); size[i] = 0.05;
      } else { kind[i] = 0; put(col, i, rgb(140, 118, 140), 0.09 + 0.06 * r3()); size[i] = 0.1 + 0.08 * r3(); }
    });
    this.web.mat.uniforms.uYoung.value = 1;     // positions are all in `alt`
    this.web.mat.uniforms.uMaxPx.value = 40;

    for (const L of [this.web, this.galaxy, this.marker, this.disk, this.sun]) this.scene.add(L.pts);
  }

  /** the flat map's 4.54 Ga picture, so the sphere and the map are one surface */
  setEarth(tex: HTMLCanvasElement) {
    if (this.earthTex && this.earthTex.image === tex) return;
    this.earthTex?.dispose();
    const t = new THREE.CanvasTexture(tex);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    this.earthTex = t; this.earthMat.map = t; this.earthMat.needsUpdate = true;
  }

  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  /** paint the scene at story position s; `time` in seconds drives the slow motions */
  frame(s: number, time: number) {
    if (!this.w || !this.h) return;
    const t = this.reduced ? 0 : time;
    const L = lambda(s);
    const sc = (home: number) => Math.pow(10, home - L);
    const cam = this.camera;
    const pxK = this.h * this.renderer.getPixelRatio() / (2 * Math.tan(cam.fov * Math.PI / 360));
    const maxPx = (L: Layer, base: number) => { L.mat.uniforms.uMaxPx.value = base * this.renderer.getPixelRatio(); };

    // anchors: galaxy at the origin, the disk at the Sun's place in it, Earth in the disk
    const gS = sc(HOME.galaxy), dS = sc(HOME.disk);
    const sunAt = SUN_IN_GALAXY.clone().multiplyScalar(gS);
    const earthAt = EARTH_IN_DISK.clone().multiplyScalar(dS).add(sunAt);
    // the camera's target slides from Earth to the Sun to the galaxy's heart
    const target = new THREE.Vector3().copy(earthAt).lerp(sunAt, sstep(0.3, 1, s)).lerp(new THREE.Vector3(), sstep(1, 2, s));
    // tilt: straight on to Earth, above the disk, above the galaxy, then level in the web
    const el = lerp(lerp(lerp(0.05, 0.42, sstep(0.2, 1, s)), 0.62, sstep(1, 2, s)), 0.25, sstep(3, 4.5, s));
    const az = 0.25 + (this.reduced ? 0 : 0.05 * Math.sin(time * 0.05)) + 0.6 * sstep(2, 4, s);
    // at s = 0 the sphere fills the frame like the flat map did: radius 7 at 10 units
    // a narrow frame backs off so the galaxy still reads (the Earth close-up does not)
    const D = 10 * lerp(1, Math.min(2.4, Math.max(1, 1.3 / cam.aspect)), sstep(0.3, 1.5, s));
    const dir = new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
    cam.position.copy(target).addScaledVector(dir, D);
    cam.lookAt(target);
    cam.updateMatrixWorld();

    // Earth: shrinks into its orbit, fades by the time the galaxy fills the frame
    // it holds the frame through the cross-fade (s < 0.3), then pulls away
    const eR = 7 * Math.pow(140, -clamp01((s - 0.3) / 0.7));
    this.earth.position.copy(earthAt);
    this.earth.scale.setScalar(eR);
    this.earth.rotation.set(0, -az + t * 0.02, 0);
    this.earthMat.opacity = 1 - sstep(1.1, 1.6, s);
    this.earth.visible = this.earthMat.opacity > 0.003 && !!this.earthTex;

    const set = (Lr: Layer, scale: number, off: THREE.Vector3, op: number, extra?: (u: Record<string, THREE.IUniform>) => void) => {
      const u = Lr.mat.uniforms;
      u.uScale.value = scale; u.uOffset.value.copy(off); u.uPx.value = pxK; u.uTime.value = t; u.uOpacity.value = op;
      Lr.pts.visible = op > 0.003;
      extra?.(u);
    };
    // the disk: in from the Earth close-up, a nebula before the Sun lights, gone into the galaxy
    const diskOp = sstep(0.3, 0.85, s) * (1 - sstep(1.45, 1.9, s));
    set(this.disk, dS, sunAt, diskOp, u => { u.uPuff.value = sstep(1.0, 1.4, s); });
    // the Sun ignites at ~4.57 Ga: dark before that (s > 1)
    const sunOp = sstep(0.1, 0.7, s) * (1 - sstep(1.02, 1.18, s));
    set(this.sun, dS, sunAt, sunOp);
    maxPx(this.sun, 512);
    // the galaxy: in as the disk shrinks, morphing into its younger, clumpier self, then one small blob among many
    const galOp = sstep(1.2, 1.9, s) * (1 - sstep(3.9, 4.6, s));
    set(this.galaxy, gS, new THREE.Vector3(), galOp * lerp(1, 0.55, sstep(3, 4.2, s)), u => { u.uYoung.value = sstep(2.1, 3, s); });
    maxPx(this.galaxy, 24);
    set(this.marker, gS, sunAt, win(s, 1.5, 1.85, 2.2, 2.6) * 0.8);
    // the early universe: galaxies (s 4), stars (5), then only dark gas (6), fading into the first light (7)
    const webOp = sstep(3.3, 4.1, s) * (1 - sstep(6.6, 7.1, s));
    set(this.web, sc(HOME.web), new THREE.Vector3(), webOp, u => {
      u.uKind.value.set(
        lerp(0.35, 1, sstep(3.6, 4.4, s)) * lerp(1, 0.4, sstep(5.3, 6.2, s)),    // gas
        win(s, 4.1, 4.8, 5.2, 5.75),                                                 // first stars
        1 - sstep(4.3, 4.9, s),                                                      // first galaxies
      );
    });
    maxPx(this.web, 40);
    // the sky: the first atoms' glow, the plasma, the first instant
    const su = this.skyMat.uniforms;
    su.uCmb.value = win(s, 6.4, 7.0, 7.4, 8.0);
    su.uHot.value = sstep(7.3, 8.0, s);
    su.uWhite.value = sstep(8.55, 9.0, s);
    this.sky.position.copy(cam.position);
    this.sky.visible = su.uCmb.value + su.uHot.value + su.uWhite.value > 0.003;

    this.renderer.render(this.scene, cam);
  }

  dispose() {
    this.earthTex?.dispose();
    this.scene.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | undefined;
      if (mat) mat.dispose();
    });
    this.renderer.dispose();
  }
}
