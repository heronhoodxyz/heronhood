/* HERONHOOD — the 3D emblem: a sculpted black-mirror "H" with chrome rims and a light bar burning through its crossbar
   (three.js r169, MIT, /vendor). ES module.

   import { mountEmblem } from '/assets/js/heron-mark.js';
   const c = mountEmblem(el, { quality: 'auto' });   // 'auto' | 'high' | 'low' | 'off'
   await c.ready; c.setSpin(rad); c.lookAt(nx, ny); c.pause(); c.resume(); c.dispose();

   The H: a clean geometric letter, extruded with a deep rounded bevel. Flat faces are black mirror lacquer, every bevel and wall is
   polished cool chrome. Through the crossbar runs a slot: the light bar, teal on the left, violet in the middle, coral on the right
   (the water line the heron watches). Two point lights paint the slot walls, a soft glow and a violet wash sit behind.
   It sways on a ~10 s loop, bobs, and tilts towards the pointer.
   ?q=high|low|off wins. No WebGL / q=off / context lost → assets/img/home/emblem-h.(webp|png). Reduced motion → one still frame. */
import { THREE, wantedQuality, stillHandle, makeRenderer, adaptiveDpr, makeLoop, clamp, damp, sstep, REDUCED, glowTexture } from './heron-runtime.js?v=64e543f281';
import { RoomEnvironment } from '../../vendor/three-addons/RoomEnvironment.js';
import { mergeVertices } from '../../vendor/three-addons/BufferGeometryUtils.js';

export const EMBLEM_COLORS = { lacquer: '#0B0D18', chrome: '#D3D7EA', teal: '#27E0C6', violet: '#8E6CFF', coral: '#FF6F61', heart: '#FFF4EE' };
/** the C: outer radius, inner (counter) radius, thickness, bevel, half-angle of the opening (rad) */
export const C_DIMS = { R: 1.16, r: 0.53, T: 0.42, bev: 0.075, gap: 0.62 };

/* the H: height 2 (y -1..1), stems 0.5 wide, a thick crossbar with a rounded slot (the light bar) running through it */
const H_OUTER = [[-0.86, 1.0], [-0.36, 1.0], [-0.36, 0.3], [0.36, 0.3], [0.36, 1.0], [0.86, 1.0], [0.86, -1.0], [0.36, -1.0], [0.36, -0.3], [-0.36, -0.3], [-0.36, -1.0], [-0.86, -1.0]];
export const SLOT = { hw: 0.5, r: 0.1 };   // half length (to the centres of the round ends) and radius of the slot
export const A_CTR = [0, 0];
function slotPath() {
  const p = new THREE.Path(), { hw, r } = SLOT;
  p.moveTo(-hw, -r); p.lineTo(hw, -r); p.absarc(hw, 0, r, -Math.PI / 2, Math.PI / 2, false); p.lineTo(-hw, r); p.absarc(-hw, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  return p;
}
function rounded(path, pts, r) {
  const n = pts.length, P = (k) => pts[(k + n) % n];
  for (let k = 0; k < n; k++) {
    const [x, y] = P(k), [ax, ay] = P(k - 1), [bx, by] = P(k + 1);
    const la = Math.hypot(ax - x, ay - y), lb = Math.hypot(bx - x, by - y), rr = Math.min(r, la * 0.45, lb * 0.45);
    const p1 = [x + (ax - x) / la * rr, y + (ay - y) / la * rr], p2 = [x + (bx - x) / lb * rr, y + (by - y) / lb * rr];
    if (k === 0) path.moveTo(...p1); else path.lineTo(...p1);
    path.quadraticCurveTo(x, y, ...p2);
  }
  path.closePath(); return path;
}
function cShape() {
  const s = rounded(new THREE.Shape(), H_OUTER, 0.06);
  s.holes.push(slotPath());
  return s;
}
function cGeometry(hi) {
  const { T, bev } = C_DIMS;
  const g0 = new THREE.ExtrudeGeometry(cShape(), { depth: T - 2 * bev, curveSegments: hi ? 120 : 72, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: hi ? 10 : 6, steps: 1 });
  g0.translate(0, 0, -(T - 2 * bev) / 2);
  g0.deleteAttribute('uv'); g0.deleteAttribute('normal');
  const g = mergeVertices(g0, 1e-5); g0.dispose();
  g.computeVertexNormals();
  return g;
}
/** the flame: a teardrop lathe, base at y = 0, tip at y = 1 (scaled in place) */
function flameGeometry(seg) {
  const pts = [];
  for (let i = 0; i <= 28; i++) {
    const t = i / 28;
    const w = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.62)), 0.85) * Math.pow(1 - t, 0.35) * 0.5;
    pts.push(new THREE.Vector2(Math.max(0.0001, w), t));
  }
  return new THREE.LatheGeometry(pts, seg);
}

/** studio for polished metal: a paper softbox, strip lights (the bevel lines), a terracotta card low behind, a cool kicker */
function studio(renderer, size = 256) {
  const env = new RoomEnvironment(), extra = [];
  const panel = (w, h, x, y, z, ry, rx, k, color) => {
    const g = new THREE.PlaneGeometry(w, h), m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, 0); env.add(mesh); extra.push(g, m);
  };
  panel(8, 6, -7, 8, 9, -0.6, -0.5, 9, '#F4F3EE');
  panel(1.0, 20, 13, 3, 4, -Math.PI / 2 + 0.3, 0, 14, '#FBF6EE');
  panel(0.6, 20, -12, 2, 6, Math.PI / 2 - 0.4, 0, 10, '#FFFFFF');
  panel(20, 0.8, 0, 16, 2, 0, Math.PI / 2, 10, '#FFFFFF');
  panel(12, 5, 0, -9, -6, 0, -0.6, 5, '#8E6CFF');
  panel(6, 6, 9, -2, -10, 0.6, 0, 2.4, '#FF6F61');
  panel(5, 8, -12, -2, 2, Math.PI / 2, 0, 1.6, '#27E0C6');
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(env, 0, 0.1, 100, { size });
  pm.dispose(); env.dispose(); extra.forEach((x) => x.dispose());
  return rt;
}

const FLAME_VS = /* glsl */`
uniform float uTime, uLick;
varying vec3 vN; varying vec3 vV; varying float vY;
void main(){
  vec3 p = position; float y = p.y;
  // sway and lick: more towards the tip, two slow waves and a quick shiver
  float k = y * y;
  p.x += k * (0.10 * sin(uTime * 1.9) + 0.05 * sin(uTime * 4.7 + 1.3) + 0.02 * sin(uTime * 11.0)) * uLick;
  p.z += k * (0.06 * cos(uTime * 1.6 + 0.7) + 0.03 * sin(uTime * 5.3)) * uLick;
  p.y *= 1.0 + 0.06 * sin(uTime * 3.1) * uLick + 0.03 * sin(uTime * 8.3);
  p.xz *= 1.0 - 0.06 * sin(uTime * 3.1 + 0.5) * uLick;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vY = y;
  gl_Position = projectionMatrix * mv;
}`;
const FLAME_FS = /* glsl */`
uniform vec3 uHeart, uNeon, uGreen, uLight; uniform float uK, uTime;
varying vec3 vN; varying vec3 vV; varying float vY;
void main(){
  float f = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
  float core = pow(f, 2.0) * (1.0 - smoothstep(0.5, 0.98, vY));
  // molten: bands of heat roll up the flame
  float band = 0.5 + 0.5 * sin(vY * 13.0 - uTime * 5.5 + sin(uTime * 1.7) * 2.0);
  vec3 c = mix(uGreen, uNeon, smoothstep(0.05, 0.55, f));
  c = mix(c, uLight, smoothstep(0.45, 0.85, f) * (0.55 + 0.45 * band));
  c = mix(c, uHeart, core);
  float a = (0.25 + 0.75 * smoothstep(0.0, 0.7, f)) * (1.0 - smoothstep(0.82, 1.0, vY) * 0.7) * smoothstep(0.0, 0.08, vY) * uK;
  gl_FragColor = vec4(c * a, a);
}`;
const SPARK_VS = /* glsl */`
attribute float aSeed; uniform float uTime, uPx, uK;
varying float vA;
void main(){
  float life = fract(uTime * (0.22 + 0.16 * fract(aSeed * 7.1)) + aSeed);
  vec3 p = vec3(sin(aSeed * 40.0 + uTime * 1.3) * 0.05 * life, life * 0.95, cos(aSeed * 23.0 + uTime) * 0.05 * life);
  p.x += sin(uTime * 2.0 + aSeed * 9.0) * 0.04 * life * life;
  vA = sin(3.14159 * life) * (1.0 - life) * 1.6 * uK;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uPx * (2.2 - 1.2 * life);
}`;
const SPARK_FS = /* glsl */`
varying float vA;
void main(){ float r = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, r) * vA; if (a < 0.003) discard; gl_FragColor = vec4(vec3(1.0, 0.74, 0.52) * a, a); }`;

export function mountEmblem(el, opts = {}) {
  if (!el) throw new Error('heron-mark: no element');
  const q = wantedQuality(opts);
  const FIT = 0.8 * (+opts.fit || 1);
  const toStill = () => {
    const h = stillHandle(el, 'home/emblem-h', opts.alt || 'Heronhood');
    const img = el.querySelector('.hd3d-still img');
    const ready = img && !img.complete ? new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); }) : Promise.resolve();
    const api = { mode: 'still', still: true, ready, setSpin() {}, lookAt() {}, pause() {}, resume() {}, dispose: () => h.destroy() };
    api.destroy = api.dispose;
    return api;
  };
  if (q === 'off') return toStill();
  let Rr;
  try { Rr = makeRenderer(el, q); } catch (e) { return toStill(); }
  const { renderer, canvas, tier, maxDpr } = Rr;
  const hi = tier === 'high';
  const STILL = REDUCED || opts.still === true;
  if (opts.dpr && renderer.getPixelRatio() > opts.dpr) renderer.setPixelRatio(opts.dpr);
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const envRT = studio(renderer, 512);
  scene.environment = envRT.texture; scene.environmentIntensity = 0.95;
  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 60);
  const L = (c, i, x, y, z) => { const l = new THREE.DirectionalLight(c, i); l.position.set(x, y, z); scene.add(l); return l; };
  L(0xf4f3ee, 1.6, -3, 4, 5);
  const rim = L(0xff8a7e, 2.6, 3.5, 1.5, -4);
  L(0xeef0ff, 1.5, 4.5, 3.5, 3.0);
  L(0x8e6cff, 1.6, -3.5, -2.5, -3);
  scene.add(new THREE.HemisphereLight(0x23263a, 0x07080f, 0.5));

  const C = EMBLEM_COLORS;
  const geo = cGeometry(hi);
  const mC = new THREE.MeshPhysicalMaterial({ color: '#ffffff', metalness: 1, roughness: 0.1, ior: 1.85, specularIntensity: 1, envMapIntensity: 1.8,
    ...(hi ? { clearcoat: 1, clearcoatRoughness: 0.02 } : {}) });
  const UO = { uLacq: { value: new THREE.Color(C.lacquer) }, uChrome: { value: new THREE.Color(C.chrome) }, uGlowC: { value: new THREE.Color(C.coral) }, uGlowT: { value: new THREE.Color(C.teal) }, uGlowV: { value: new THREE.Color(C.violet) }, uHw: { value: SLOT.hw }, uSr: { value: SLOT.r },
    uGlowK: { value: 1 }, uRin: { value: C_DIMS.r }, uBev: { value: C_DIMS.bev }, uT: { value: C_DIMS.T }, uCtr: { value: new THREE.Vector2(A_CTR[0], A_CTR[1]) } };
  mC.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, UO);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP;\nvarying vec3 vON;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vOP; varying vec3 vON; uniform vec3 uLacq, uChrome, uGlowC, uGlowT, uGlowV; uniform float uGlowK, uRin, uBev, uT, uHw, uSr; uniform vec2 uCtr;
      float gFace, gCr, gRR;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { vec2 q = abs(vOP.xy - uCtr) - vec2(uHw, 0.0); gRR = length(max(q, 0.0)); }   // distance to the slot's spine
        gFace = smoothstep(0.93, 0.988, abs(normalize(vON).z));
        gCr = 1.0 - gFace;
        diffuseColor.rgb = mix(uLacq, uChrome, gCr);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = gCr;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.06, 0.11, gCr);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float inner = 1.0 - smoothstep(uSr + 0.02, uSr + 0.1, gRR);   // the slot walls + their bevels
          float dk = 1.0 - 0.35 * abs(vOP.z) / (uT * 0.5);
          float u = clamp(vOP.x / (2.0 * (uHw + uSr)) + 0.5, 0.0, 1.0);
          vec3 gc = u < 0.5 ? mix(uGlowT, uGlowV, u * 2.0) : mix(uGlowV, uGlowC, u * 2.0 - 1.0);
          totalEmissiveRadiance += gc * inner * uGlowK * gCr * dk * 2.4; }`);
  };
  mC.customProgramCacheKey = () => 'heronhood-h-' + tier;
  const letter = new THREE.Mesh(geo, mC);
  const spin = new THREE.Group(); spin.add(letter);
  const tilt = new THREE.Group(); tilt.add(spin); scene.add(tilt);

  const ADD = { premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor };
  // the flame, its wick, its light, its glow
  const flameRoot = new THREE.Group(); flameRoot.position.set(A_CTR[0], A_CTR[1], 0); spin.add(flameRoot);   // the ember's home: the counter
  const srgbC = (h) => new THREE.Color(h);
  const FU = { uTime: { value: 0 }, uLick: { value: 1 }, uK: { value: 1 }, uHeart: { value: srgbC(C.heart) }, uNeon: { value: srgbC(C.coral) }, uGreen: { value: srgbC(C.violet) }, uLight: { value: srgbC(C.teal) } };
  const flameM = new THREE.ShaderMaterial({ uniforms: FU, vertexShader: FLAME_VS, fragmentShader: FLAME_FS, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, ...ADD });
  const flameGeo = flameGeometry(hi ? 48 : 32);
  const flame = new THREE.Mesh(flameGeo, flameM); flame.visible = false;   // no candle: the light bar glows instead
  
  const wickM = new THREE.MeshStandardMaterial({ color: '#120E0B', roughness: 0.6, metalness: 0.2, emissive: new THREE.Color('#5a2410'), emissiveIntensity: 0.6 });
  const wickGeo = new THREE.CylinderGeometry(0.008, 0.012, 0.11, 10);
  
  const light = new THREE.PointLight(0xff6f61, 2.6, 0, 2); light.position.set(0.32, 0, 0); flameRoot.add(light);
  const lightT = new THREE.PointLight(0x27e0c6, 2.6, 0, 2); lightT.position.set(-0.32, 0, 0); flameRoot.add(lightT);
  const barTex = (() => {   // a horizontal light bar: white-hot spine, teal → violet → coral along it, soft falloff above and below
    const cw = 512, ch = 128, cv = document.createElement('canvas'); cv.width = cw; cv.height = ch; const x = cv.getContext('2d');
    const gx = x.createLinearGradient(0, 0, cw, 0); gx.addColorStop(0, 'rgba(39,224,198,0)'); gx.addColorStop(0.14, 'rgba(39,224,198,1)'); gx.addColorStop(0.5, 'rgba(142,108,255,1)'); gx.addColorStop(0.86, 'rgba(255,111,97,1)'); gx.addColorStop(1, 'rgba(255,111,97,0)');
    x.fillStyle = gx; x.fillRect(0, 0, cw, ch);
    x.globalCompositeOperation = 'destination-in';
    const gy = x.createLinearGradient(0, 0, 0, ch); gy.addColorStop(0, 'rgba(0,0,0,0)'); gy.addColorStop(0.5, 'rgba(0,0,0,1)'); gy.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gy; x.fillRect(0, 0, cw, ch);
    x.globalCompositeOperation = 'lighter';
    const gs = x.createLinearGradient(0, ch * 0.4, 0, ch * 0.6); gs.addColorStop(0, 'rgba(255,244,238,0)'); gs.addColorStop(0.5, 'rgba(255,244,238,.85)'); gs.addColorStop(1, 'rgba(255,244,238,0)');
    x.fillStyle = gs; x.fillRect(cw * 0.12, ch * 0.4, cw * 0.76, ch * 0.2);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const glowTex = barTex;
  const glowM = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, toneMapped: false, opacity: 0.9, ...ADD });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), glowM); glow.scale.set(1.36, 0.3, 1); glow.position.set(0, 0, 0); glow.renderOrder = 1; flameRoot.add(glow);
  const bleedM = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, opacity: 0.32, ...ADD });
  const bleed = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), bleedM); bleed.scale.set(1.75, 0.62, 1); bleed.position.set(0, 0, 0.24); bleed.renderOrder = 6; flameRoot.add(bleed);   // the light spills over the face
  const haloTex = glowTexture(256, [[0, 'rgba(142,108,255,.22)'], [0.45, 'rgba(110,80,220,.08)'], [1, 'rgba(110,80,220,0)']]);   // a soft violet wash, no ring
  const haloM = new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, depthWrite: false, toneMapped: false, opacity: 0.75, ...ADD });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloM); halo.position.z = -0.6; halo.scale.setScalar(2.6); halo.renderOrder = -1; tilt.add(halo);
  // sparks off the tip
  const NS = 0;   // no sparks (no flame)
  const sparkGeo = new THREE.BufferGeometry(), seeds = new Float32Array(NS);
  for (let i = 0; i < NS; i++) seeds[i] = (i * 0.618034) % 1;
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NS * 3), 3)); sparkGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  const SU = { uTime: { value: 0 }, uPx: { value: 2 }, uK: { value: 1 } };
  const sparkM = new THREE.ShaderMaterial({ uniforms: SU, vertexShader: SPARK_VS, fragmentShader: SPARK_FS, transparent: true, depthWrite: false, depthTest: false, ...ADD });
  const sparks = new THREE.Points(sparkGeo, sparkM); sparks.frustumCulled = false; sparks.position.y = 0.6; sparks.renderOrder = 5; if (NS) flameRoot.add(sparks);

  // ---------------------------------------------------------------- layout
  let W = 0, H = 0;
  const dprTick = adaptiveDpr(renderer, maxDpr, () => { W = 0; }, 2);
  function resize() {
    const w = el.clientWidth || 1, h = el.clientHeight || 1;
    if (w === W && h === H) return;
    W = w; H = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const vh = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), side = Math.min(1, camera.aspect);
    camera.position.set(0, 0, (2 * C_DIMS.R) / (vh * side * FIT)); camera.lookAt(0, 0, 0); camera.updateProjectionMatrix();
    SU.uPx.value = renderer.getPixelRatio() * Math.max(1.5, Math.min(w, h) / 160);
    if (STILL) requestStill();
  }
  const ro = 'ResizeObserver' in window ? new ResizeObserver(() => resize()) : null;
  if (ro) ro.observe(el); else addEventListener('resize', resize);

  const st = { t: 0, ext: null, px: 0, py: 0, pAct: false, pLast: -10, extra: 0 };
  const ptr = { x: 0, y: 0 };
  const onMove = (e) => { ptr.x = e.clientX; ptr.y = e.clientY; st.pAct = true; st.pLast = st.t; };
  if (opts.follow !== false) addEventListener('pointermove', onMove, { passive: true });

  function draw(t, dt) {
    st.t = t;
    let lx = 0, ly = 0;
    if (st.ext) { lx = st.ext[0]; ly = st.ext[1]; }
    else if (st.pAct && t - st.pLast < 6) { const r = el.getBoundingClientRect(); lx = clamp(((ptr.x - r.left) / Math.max(1, r.width)) * 2 - 1, -1.5, 1.5); ly = clamp(((ptr.y - r.top) / Math.max(1, r.height)) * 2 - 1, -1.5, 1.5); }
    st.px = dt > 0 ? damp(st.px, lx, 3, dt) : lx; st.py = dt > 0 ? damp(st.py, ly, 3, dt) : ly;
    const ph = (t / 10) * Math.PI * 2;
    spin.rotation.set(0.1 * Math.sin(ph + 1.2), 0.56 * Math.sin(ph) + 0.06 * Math.sin(2.3 * ph + 1) + st.extra, 0.03 * Math.sin(ph * 0.7));
    tilt.rotation.set(st.py * 0.3, st.px * 0.4, 0);
    tilt.position.y = Math.sin(t * 0.8) * 0.025;
    scene.environmentRotation.set(0, 0.55 * Math.sin(ph * 2 + 0.4), 0);   // the studio glides back and forth: highlights travel over the black faces, and the loop stays seamless
    // the flame keeps upright while the letter turns (it is fire), flickers, and lights the inner walls
    const flick = st.pulse != null ? st.pulse : 0.9 + 0.1 * Math.sin(t * 1.6);   // the core breathes (no flicker: it is not a candle)
    FU.uTime.value = t; SU.uTime.value = t;
    light.intensity = 2.6 * flick; lightT.intensity = 2.6 * flick; UO.uGlowK.value = 1.15 * flick;
    glowM.opacity = clamp(1.0 * flick, 0, 1); bleedM.opacity = 0.3 * flick; haloM.opacity = 0.7 * (0.9 + 0.1 * flick);
    rim.intensity = 3.0 * (0.9 + 0.1 * flick);
    renderer.render(scene, camera);
  }

  let resolveReady; const ready = new Promise((r) => (resolveReady = r));
  let perf = null, loop = null, stillRaf = 0, dead = false;
  function frame(dt, t) { resize(); draw(t, dt); if (q !== 'high') dprTick(dt, t); if (perf) perf.push(dt); }
  function requestStill() { if (stillRaf) return; stillRaf = requestAnimationFrame(() => { stillRaf = 0; resize(); draw(2.4, 0); resolveReady(); }); }
  resize();
  try { renderer.compile(scene, camera); } catch (e) { /* warm-up only */ }
  if (STILL) requestStill();
  else { draw(0, 0); resolveReady(); loop = makeLoop(el, frame); }

  const onLost = (e) => { e.preventDefault(); if (dead) return; teardown(); const h = toStill(); Object.assign(api, { mode: 'still', dispose: h.dispose, destroy: h.dispose, lookAt: () => {}, setSpin: () => {} }); };
  canvas.addEventListener('webglcontextlost', onLost);
  function teardown() {
    dead = true; loop && loop.destroy(); if (stillRaf) cancelAnimationFrame(stillRaf);
    removeEventListener('pointermove', onMove); canvas.removeEventListener('webglcontextlost', onLost);
    ro ? ro.disconnect() : removeEventListener('resize', resize);
    [geo, mC, flameM, flameGeo, wickM, wickGeo, glowTex, glowM, bleedM, bleed.geometry, haloTex, haloM, glow.geometry, halo.geometry, sparkGeo, sparkM, envRT].forEach((x) => x.dispose());
    renderer.dispose(); canvas.remove();
  }

  const api = {
    mode: 'webgl', tier, gpu: Rr.gpu, still: STILL, ready,
    setSpin(rad) { st.extra = +rad || 0; },
    lookAt(nx, ny) { st.ext = nx == null ? null : [clamp(+nx || 0, -1.5, 1.5), clamp(+ny || 0, -1.5, 1.5)]; if (STILL) requestStill(); },
    pause() { loop && loop.pause(); },
    resume() { loop && loop.resume(); },
    dispose() { if (!dead) teardown(); },
    /** tooling: a deterministic frame → PNG data URL { t, lookX, lookY, spin (yaw override), pulse, clean (no halo) } */
    _snapshot(s = {}) {
      loop && loop.pause(); W = 0; resize();
      st.ext = [s.lookX || 0, s.lookY || 0]; st.px = st.ext[0]; st.py = st.ext[1]; st.pulse = s.pulse != null ? s.pulse : null;
      const hv = halo.visible; if (s.clean) halo.visible = false;
      draw(s.t != null ? s.t : 2.4, 0);
      if (s.spin != null) { spin.rotation.y = s.spin; renderer.render(scene, camera); }
      halo.visible = hv; st.pulse = null; st.ext = null;
      return canvas.toDataURL('image/png');
    },
    _measure(sec = 4) {
      perf = [];
      return new Promise((res) => setTimeout(() => {
        const a = perf.slice(20); perf = null;
        const s = a.slice().sort((x, y) => x - y), avg = a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
        res({ fps: +(1 / avg).toFixed(1), p95ms: +(1000 * (s[Math.floor(s.length * 0.95)] || 0)).toFixed(1), dpr: renderer.getPixelRatio(), frames: a.length, size: [W, H], tier });
      }, sec * 1000));
    },
  };
  api.destroy = api.dispose;
  return api;
}
