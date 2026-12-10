/* =============================================================================
   DEEP TIME GLOBE — the WebGL half. Reached ONLY through the dynamic import in
   ../globe.ts, exactly like ../cube3d/engine.ts, so three.js stays out of the
   first-paint bundle and a session that never opens Deep time never fetches it.

   WHY THE LAND IS A TEXTURE AND NOT A MESH. The coastlines are filled polygons,
   but they are rasterised into an equirectangular canvas and sampled by one
   sphere shader rather than triangulated onto the sphere with earcut. Three
   reasons, all about this view rather than taste:
     1. CROSSFADE. Scrubbing between two reconstructions 25 million years apart
        is a mix() of two textures — and because the land channel is lightly
        blurred, thresholding the mix SLIDES the coastline from one outline to
        the other instead of popping. Two meshes can only dissolve.
     2. THE POLES AND THE DATELINE. Gondwana sat on the South Pole; Pangaea
        straddled the antimeridian. A canvas fill of the unwrapped ring, drawn
        at −360/0/+360 and closed through the pole when it encircles one, is
        right by construction. earcut on a sphere needs all of that AND
        subdivision.
     3. ONE SURFACE FOR EVERY AGE. Before 1 Ga there is no reconstruction, and
        the magma ocean, the water world and Snowball Earth are procedural —
        the same shader, the same sphere, weights from ./eras.stateAt().
   ============================================================================= */
import * as THREE from 'three';
import { stateAt, type GlobeState } from './eras';

interface Snapshot { ma: number; polys: number[][] }
export interface PaleoIndex { ages: number[]; model: string; source: string; licence: string; citation: string }

const TW = 2048, TH = 1024;

/** rasterise one snapshot: R = land (lightly blurred, thresholded in the shader), G = shelf halo */
function rasterise(s: Snapshot): HTMLCanvasElement {
  const cv = document.createElement('canvas'); cv.width = TW; cv.height = TH;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, TW, TH);
  const trace = (c: CanvasRenderingContext2D, w: number, h: number) => {
    c.beginPath();
    for (const flat of s.polys) {
      const n = flat.length / 2;
      const xs: number[] = [], ys: number[] = [];
      let off = 0, prev = flat[0] / 10;
      for (let i = 0; i < n; i++) {
        const x = flat[2 * i] / 10;
        if (i) { const d = x - prev; if (d > 180) off -= 360; else if (d < -180) off += 360; }
        prev = x; xs.push(x + off); ys.push(flat[2 * i + 1] / 10);
      }
      // the closing edge, unwrapped the same way: if the ring has travelled a
      // full turn of longitude it encircles a pole — close it THROUGH that pole
      let close = flat[0] / 10 - prev; if (close > 180) close -= 360; else if (close < -180) close += 360;
      const end = xs[n - 1] + close;
      if (Math.abs(end - xs[0]) > 180) {
        const mean = ys.reduce((p, v) => p + v, 0) / n;
        const pole = mean < 0 ? -90 : 90;
        xs.push(xs[n - 1], end, end); ys.push(pole, pole, pole);
        // and back to the start along the pole
        xs.push(xs[0]); ys.push(pole);
      }
      for (const shift of [-360, 0, 360]) {
        for (let i = 0; i < xs.length; i++) {
          const px = ((xs[i] + shift + 180) / 360) * w, py = ((90 - ys[i]) / 180) * h;
          if (i) c.lineTo(px, py); else c.moveTo(px, py);
        }
        c.closePath();
      }
    }
  };
  // shelf. WHERE THE 2D CANVAS HAS `filter` it is drawn at full size and blurred
  // there (audit D10, 10. 12. 2026: "the coastline outline is offset from the
  // land"): it used to be traced at 256 × 128 and scaled up 8×, and a texel
  // there is 1.4° — the halo sat up to that far off the coast it outlines.
  // Without `filter`, draw small and scale up: the bilinear upscale IS the blur.
  const full = 'filter' in ctx;
  const SW = full ? TW : 256, SH = full ? TH : 128;
  const sh = document.createElement('canvas'); sh.width = SW; sh.height = SH;
  const sc = sh.getContext('2d')!;
  sc.fillStyle = '#000'; sc.fillRect(0, 0, SW, SH);
  sc.fillStyle = '#00ff00'; sc.strokeStyle = '#00ff00'; sc.lineWidth = 3 * SW / 256; sc.lineJoin = 'round';
  if (full) sc.filter = 'blur(6px)';
  trace(sc, SW, SH); sc.fill(); sc.stroke();
  ctx.globalCompositeOperation = 'lighter';
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sh, 0, 0, TW, TH);
  // land
  if ('filter' in ctx) ctx.filter = 'blur(3px)';
  ctx.fillStyle = '#ff0000';
  trace(ctx, TW, TH); ctx.fill();
  if ('filter' in ctx) ctx.filter = 'none';
  ctx.globalCompositeOperation = 'source-over';
  return cv;
}

// ── shaders ────────────────────────────────────────────────────────────────
const NOISE = /* glsl */`
  vec3 hash3(vec3 p){ p = vec3(dot(p,vec3(127.1,311.7,74.7)), dot(p,vec3(269.5,183.3,246.1)), dot(p,vec3(113.5,271.9,124.6)));
    return -1.0 + 2.0*fract(sin(p)*43758.5453123); }
  float gnoise(vec3 p){ vec3 i=floor(p), f=fract(p); vec3 u=f*f*(3.0-2.0*f);
    return mix(mix(mix(dot(hash3(i+vec3(0,0,0)),f-vec3(0,0,0)), dot(hash3(i+vec3(1,0,0)),f-vec3(1,0,0)),u.x),
                   mix(dot(hash3(i+vec3(0,1,0)),f-vec3(0,1,0)), dot(hash3(i+vec3(1,1,0)),f-vec3(1,1,0)),u.x),u.y),
               mix(mix(dot(hash3(i+vec3(0,0,1)),f-vec3(0,0,1)), dot(hash3(i+vec3(1,0,1)),f-vec3(1,0,1)),u.x),
                   mix(dot(hash3(i+vec3(0,1,1)),f-vec3(0,1,1)), dot(hash3(i+vec3(1,1,1)),f-vec3(1,1,1)),u.x),u.y),u.z); }
  float fbm(vec3 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*gnoise(p); p*=2.03; a*=0.5; } return s; }
`;

const VERT = /* glsl */`
  varying vec2 vUv; varying vec3 vP; varying vec3 vN; varying vec3 vV;
  void main(){
    vUv = uv; vP = position;
    vec4 wp = modelMatrix * vec4(position,1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vV = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

const FRAG = /* glsl */`
  uniform sampler2D uA; uniform sampler2D uB; uniform float uMix; uniform float uData;
  uniform float uThr; uniform float uMagma; uniform float uIce; uniform float uPolar;
  uniform float uAnoxic; uniform float uGreen; uniform vec3 uHaze; uniform float uTime; uniform vec3 uSun;
  varying vec2 vUv; varying vec3 vP; varying vec3 vN; varying vec3 vV;
  ${NOISE}
  void main(){
    vec3 p = normalize(vP);
    float lat = p.y;                       // sin(latitude)
    vec4 ta = texture2D(uA, vUv), tb = texture2D(uB, vUv);
    float landD = mix(ta.r, tb.r, uMix), shelfD = mix(ta.g, tb.g, uMix);
    float n = fbm(p*2.2 + vec3(3.1,1.7,0.4));
    float landP = smoothstep(uThr-0.015, uThr+0.015, n);
    float shelfP = smoothstep(uThr-0.16, uThr, n);
    float land = mix(landP, smoothstep(0.42, 0.58, landD), uData);
    float shelf = mix(shelfP, shelfD, uData);
    float detail = fbm(p*9.0);

    // ocean — iron-green before oxygen, blue after
    vec3 deep = mix(vec3(0.035,0.11,0.25), vec3(0.04,0.15,0.13), uAnoxic);
    vec3 shallow = mix(vec3(0.09,0.36,0.50), vec3(0.20,0.36,0.24), uAnoxic);
    vec3 col = mix(deep, shallow, smoothstep(0.0, 0.9, shelf));
    // land — bare rock before plants; green/desert belts after
    vec3 bare = mix(vec3(0.46,0.36,0.29), vec3(0.58,0.47,0.36), detail*0.5+0.5);
    float desert = smoothstep(0.22, 0.38, abs(lat)) * (1.0 - smoothstep(0.5, 0.62, abs(lat)));
    vec3 veg = mix(vec3(0.20,0.34,0.15), vec3(0.64,0.55,0.37), desert*0.8);
    veg = mix(veg, vec3(0.30,0.36,0.22), smoothstep(0.62, 0.8, abs(lat)));
    veg *= 0.85 + 0.3*detail;
    vec3 landC = mix(bare, veg, uGreen);
    col = mix(col, landC, land);
    // polar caps, then global ice
    float capEdge = 0.93 - 0.06*uPolar + 0.03*detail;
    float cap = uPolar * smoothstep(capEdge, capEdge+0.025, abs(lat));
    float iceLine = 1.0 - uIce*1.15 + 0.08*n;
    float glob = uIce * smoothstep(iceLine, iceLine+0.05, abs(lat)*0.9+0.1);
    vec3 iceC = vec3(0.90,0.94,0.97) - 0.05*detail;
    col = mix(col, iceC, max(cap, glob));

    // light: a fixed sun over the viewer's shoulder, never a black night side
    vec3 N = normalize(vN);
    float diff = max(dot(N, uSun), 0.0);
    float lightK = 0.38 + 0.75*diff;
    vec3 H = normalize(uSun + vV);
    float spec = pow(max(dot(N,H),0.0), 60.0) * (1.0-land) * (1.0-max(cap,glob)) * 0.22;
    col = col*lightK + spec;

    // magma: dark crust plates over glowing cracks, slowly churning — emissive
    float m1 = fbm(p*3.0 + vec3(0.0, uTime*0.02, 0.0));
    float cracks = 1.0 - abs(fbm(p*6.0 + m1*1.5 + vec3(uTime*0.015)));
    float glow = pow(cracks, 6.0);
    vec3 lava = mix(vec3(0.10,0.03,0.02)*(0.5+diff), vec3(1.0,0.38,0.06), glow);
    lava += vec3(1.0,0.75,0.3) * pow(glow, 3.0) * 0.8;
    col = mix(col, lava, uMagma);

    // atmosphere haze at the limb
    float fr = pow(1.0 - max(dot(N, normalize(vV)), 0.0), 2.6);
    col = mix(col, uHaze*(0.6+0.6*diff), fr*0.55);
    gl_FragColor = vec4(col, 1.0);
  }`;

const ATMO_VERT = /* glsl */`
  varying vec3 vN; varying vec3 vV;
  void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix*viewMatrix*wp; }`;
const ATMO_FRAG = /* glsl */`
  uniform vec3 uHaze; uniform float uStrength;
  varying vec3 vN; varying vec3 vV;
  void main(){
    // BackSide: the far hemisphere, so d runs 0 at the outer rim to about −0.45
    // where the planet's own limb is — fade to nothing outward, no hard ring
    float d = -dot(normalize(vN), normalize(vV));
    float a = pow(smoothstep(0.0, 0.46, d), 2.2) * uStrength;
    gl_FragColor = vec4(uHaze * a, a);              // premultiplied: right on light AND dark grounds
  }`;

// ── engine ──────────────────────────────────────────────────────────────────
export class GlobeEngine {
  ages: number[] = [];
  index: PaleoIndex | null = null;
  private snaps = new Map<number, Snapshot>();
  private texCache = new Map<number, THREE.CanvasTexture>();
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  private tilt = new THREE.Group();
  private spin = new THREE.Group();
  private globe: THREE.Mesh;
  private atmo: THREE.Mesh;
  private moon: THREE.Mesh;
  private uni: Record<string, THREE.IUniform>;
  private atmoUni: Record<string, THREE.IUniform>;
  private raf = 0;
  private last = 0;
  private t0 = performance.now();
  private ma = 0;
  private st: GlobeState;
  // orbit
  private yaw = 0; private pitch = 0.32; private vYaw = 0; private vPitch = 0;
  private dist = 6.2; private distGoal = 6.2;
  private idleAt = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch0 = 0; private dist0 = 0;
  private dark = true;
  private blank: THREE.DataTexture;
  private cleanup: (() => void)[] = [];

  static async create(canvas: HTMLCanvasElement, base = '/data/paleo/'): Promise<GlobeEngine> {
    const eng = new GlobeEngine(canvas);
    try {
      const r = await fetch(base + 'index.json');
      if (r.ok) {
        eng.index = await r.json() as PaleoIndex;
        const all = await Promise.all(eng.index.ages.map(a => fetch(base + a + '.json').then(x => x.json() as Promise<Snapshot>)));
        for (const s of all) eng.snaps.set(s.ma, s);
        eng.ages = [...eng.snaps.keys()].sort((a, b) => a - b);
      }
    } catch (e) {
      console.warn('[globe] coastlines unavailable — procedural only', e);
    }
    eng.setAge(eng.ma);
    return eng;
  }

  private constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.blank.needsUpdate = true;

    this.uni = {
      uA: { value: this.blank }, uB: { value: this.blank }, uMix: { value: 0 }, uData: { value: 0 },
      uThr: { value: 0.3 }, uMagma: { value: 0 }, uIce: { value: 0 }, uPolar: { value: 1 },
      uAnoxic: { value: 0 }, uGreen: { value: 1 }, uHaze: { value: new THREE.Color(0.42, 0.66, 1) },
      uTime: { value: 0 }, uSun: { value: new THREE.Vector3(-0.55, 0.45, 0.75).normalize() },
    };
    this.globe = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96),
      new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader: VERT, fragmentShader: FRAG }));
    this.atmoUni = { uHaze: this.uni.uHaze, uStrength: { value: 0.9 } };
    this.atmo = new THREE.Mesh(new THREE.SphereGeometry(1.12, 64, 48), new THREE.ShaderMaterial({
      uniforms: this.atmoUni, vertexShader: ATMO_VERT, fragmentShader: ATMO_FRAG,
      side: THREE.BackSide, transparent: true, depthWrite: false, premultipliedAlpha: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    const moonMat = new THREE.MeshLambertMaterial({ color: 0xb9b5ae });
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 48, 32), moonMat);
    const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(-3, 2.4, 4);
    this.scene.add(sun, new THREE.AmbientLight(0xffffff, 0.35));

    this.spin.add(this.globe);
    this.tilt.add(this.spin, this.atmo);
    this.scene.add(this.tilt, this.moon);
    // Europe and Africa at the front: also where Pangaea sits in this frame
    const lon = 15, phi = ((lon + 180) / 360) * Math.PI * 2;
    this.yaw = Math.atan2(Math.cos(phi), Math.sin(phi));
    this.st = stateAt(0, []);
    this.bind();
  }

  // ── input: drag to orbit, wheel / pinch to zoom ───────────────────────────
  private bind() {
    const cv = this.canvas;
    const down = (e: PointerEvent) => {
      cv.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2) { const [a, b] = [...this.pointers.values()]; this.pinch0 = Math.hypot(a.x - b.x, a.y - b.y); this.dist0 = this.distGoal; }
      this.idleAt = performance.now() + 4000;
    };
    const move = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (this.pointers.size === 1) {
        const k = 0.0052 * (this.dist / 6.2);
        this.vYaw = dx * k; this.vPitch = dy * k;
        this.yaw += this.vYaw; this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch + this.vPitch));
      } else if (this.pointers.size === 2 && this.pinch0) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.distGoal = Math.max(2.3, Math.min(9, this.dist0 * this.pinch0 / Math.max(1, d)));
      }
      this.idleAt = performance.now() + 4000;
      this.kick();
    };
    const up = (e: PointerEvent) => { this.pointers.delete(e.pointerId); if (this.pointers.size < 2) this.pinch0 = 0; };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      this.distGoal = Math.max(2.3, Math.min(9, this.distGoal * Math.exp(e.deltaY * 0.0012)));
      this.idleAt = performance.now() + 4000;
      this.kick();
    };
    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', wheel, { passive: false });
    cv.style.touchAction = 'none';
    this.cleanup.push(() => {
      cv.removeEventListener('pointerdown', down); cv.removeEventListener('pointermove', move);
      cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up);
      cv.removeEventListener('wheel', wheel);
    });
  }

  // ── time ─────────────────────────────────────────────────────────────────
  private tex(ma: number): THREE.Texture {
    let t = this.texCache.get(ma);
    if (t) { this.texCache.delete(ma); this.texCache.set(ma, t); return t; }   // LRU touch
    const s = this.snaps.get(ma);
    if (!s) return this.blank;
    t = new THREE.CanvasTexture(rasterise(s));
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 4;
    t.wrapS = THREE.RepeatWrapping;
    this.texCache.set(ma, t);
    while (this.texCache.size > 6) {
      const [k, old] = this.texCache.entries().next().value as [number, THREE.CanvasTexture];
      old.dispose(); this.texCache.delete(k);
    }
    return t;
  }

  setAge(ma: number) {
    this.ma = ma;
    const s = this.st = stateAt(ma, this.ages);
    const u = this.uni;
    if (s.data > 0) { u.uA.value = this.tex(s.a); u.uB.value = this.tex(s.b); }
    u.uMix.value = s.mix; u.uData.value = s.data; u.uThr.value = s.landThr;
    u.uMagma.value = s.magma; u.uIce.value = s.ice; u.uPolar.value = s.polar;
    u.uAnoxic.value = s.anoxic; u.uGreen.value = s.green;
    (u.uHaze.value as THREE.Color).setRGB(s.haze[0], s.haze[1], s.haze[2]);
    this.kick();
  }

  retheme(dark: boolean) {
    this.dark = dark;
    this.atmoUni.uStrength.value = dark ? 0.95 : 0.7;
    this.kick();
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    // lift the globe a little: the scrubber owns the bottom ~90px
    this.camera.setViewOffset(w, h, 0, Math.round(Math.min(48, h * 0.05)), w, h);
    this.camera.updateProjectionMatrix();
    this.kick();
  }

  start() { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); } }
  stop() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; }
  /** nudge a stopped-but-visible loop (the loop itself never sleeps while on screen) */
  private kick() { /* the loop runs continuously while visible; nothing to do */ }

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    const dragging = this.pointers.size > 0;
    if (!dragging) {
      // inertia, then the slow idle spin once the hand has been gone a while
      this.vYaw *= 0.92; this.vPitch *= 0.92;
      this.yaw += this.vYaw; this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch + this.vPitch));
      if (now > this.idleAt) this.yaw += dt * 0.06;
    }
    this.dist += (this.distGoal - this.dist) * Math.min(1, dt * 8);
    const fit = this.camera.aspect < 1 ? 1 / Math.max(0.55, this.camera.aspect) : 1;
    this.camera.position.set(0, 0, this.dist * fit);
    this.camera.lookAt(0, 0, 0);
    this.tilt.rotation.set(this.pitch, 0, 0);
    this.spin.rotation.set(0, this.yaw, 0);
    this.uni.uTime.value = (now - this.t0) / 1000;
    // the Moon: absent before Theia, closer the further back you go
    const s = this.st;
    this.moon.visible = s.moon > 0.02;
    const ang = (now - this.t0) / 1000 * 0.05 + 2.2;
    // a flattened orbit kept behind the globe's front, so it never swells over the readout.
    // INSIDE THE FRAME (audit D10: "the moon is cut by the left edge"): the orbit's
    // radius is capped at the half-width the camera sees at the Moon's depth, less
    // the Moon's own radius, so on a narrow stage it swings in rather than off.
    const mz = Math.sin(ang) * s.moonDist * 0.35 - 1.2;
    const halfW = Math.tan(this.camera.fov * Math.PI / 360) * (this.camera.position.z - mz) * this.camera.aspect;
    const r = Math.max(0, Math.min(s.moonDist, halfW * 0.9 - 0.2 * s.moon));
    this.moon.position.set(Math.cos(ang) * r, 0.55, Math.sin(ang) * r * 0.35 - 1.2);
    this.moon.scale.setScalar(Math.max(0.001, s.moon));
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    this.stop();
    for (const f of this.cleanup) f();
    for (const t of this.texCache.values()) t.dispose();
    this.renderer.dispose();
  }
}
