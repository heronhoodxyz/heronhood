/* HERONHOOD — the heron particle portrait for the intro (three.js r169, MIT, /vendor). ES module.

   import { mountHeronParticles } from '/assets/js/heron-particles.js';
   const heron = mountHeronParticles(el, { quality: 'auto' });   // 'auto' | 'high' | 'low' | 'off'
   await heron.ready;           // the dots are on screen (or the still image is in place)
   heron.setProgress(p);        // 0 = the heron, assembled … 1 = dissolved into drifting dust (scrub it with the scroll, both ways)
   heron.blink();               // the eyes dim for a moment (it also does it by itself every 5–9 s)
   heron.lookAt(nx, ny);        // the heron turns a little towards a point, -1..1 over the element (+y down); lookAt(null) = follow the pointer
   heron.setLayout({ fit, anchor }); heron.pause(); heron.resume(); heron.dispose();

   A grey heron standing in profile, drawn in dots: the points were sampled offline from the model "Grey Heron – Standing Rigged
   Bird" by Pigcraft (CC BY 4.0, see heronhood-tools/CREDITS.md; the model itself is not shipped) into
   assets/img/heron-points.bin (position, normal, albedo luminance, eye mask) by heronhood-tools/heron_model_prep.py.
   Each dot is lit live: texture luminance × a key light from the upper left + a rim, in view space, so the feathers read like an
   engraving and the planes turn as the heron turns; dots facing away are hidden; shadows stay dark. Fine dots (~1–1.5 px) in pale
   paper #E7E4FA; the eyes are neon (#FF6F61 → #27E0C6) with a soft glow.
   Life: a slow breath, every dot drifts a hair and twinkles, the eyes dim now and then, the heron turns a
   little towards the pointer (±10°) so the depth shows. On mount the dust gathers into the heron (opts.intro !== false).

   Options: quality, fit (1 = the wings fill the width / the heron the height), anchor ([0.5, 0.5]), intro (true), follow (true),
   count (dots; default: all on strong GPUs, ~60k on integrated, ~35k on phones).
   ?q=high|low|off wins. No WebGL / q=off / context lost / no point file → assets/img/heron-particles.(webp|png) (transparent,
   STILL_SIZE css px, framed like the live canvas at fit 1, anchor centre). prefers-reduced-motion → one still frame.
   Paused off-screen and on a hidden tab. The canvas is transparent (premultiplied: the dots add light on a dark page). */
import { THREE, wantedQuality, stillHandle, makeRenderer, adaptiveDpr, makeLoop, clamp, lerp, damp, sstep, REDUCED } from './heron-runtime.js?v=64e543f281';

export const PARTICLE_COLORS = { dot: '#ECEAFB', neon: '#FFC94D', green: '#FF6F61', violet: '#8E6CFF', teal: '#27E0C6', coral: '#FF6F61', ink: '#0C1024' };
/** css size of the fallback image (fit 1, anchor centre) */
export const STILL_SIZE = [1200, 800];
/** where the head sits in the frame (fraction of the height from the top) */
export const HEAD_AT = 0.38;
const IMG = (n) => new URL('../img/' + n, import.meta.url).href;
const rand = (seed) => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** heron-points.bin → { count, box, eyes, head, pos, nrm, lum, eye, tint } (Float32 / Uint8 arrays) */
export async function loadHeronPoints(url = IMG('heron-points.bin') + '?v=heron2') {
  const buf = await (await fetch(url)).arrayBuffer();
  const dv = new DataView(buf);
  if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'HRNP') throw new Error('heron-points: bad file');
  const n = dv.getUint32(8, true), jl = dv.getUint32(12, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 16, jl)));
  let o = 16 + jl;
  const take = (Ctor, len) => { const a = new Ctor(buf, o, len); o += len * Ctor.BYTES_PER_ELEMENT; o += (4 - (o % 4)) % 4; return a; };
  const q = take(Int16Array, n * 3), nq = take(Int8Array, n * 3), lum = take(Uint8Array, n), flags = take(Uint8Array, n), tint = take(Uint8Array, n);
  const b = meta.box, pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    pos[i * 3 + k] = b[k] + ((q[i * 3 + k] + 32768) / 65535) * (b[k + 3] - b[k]);
    nrm[i * 3 + k] = nq[i * 3 + k] / 127;
  }
  return { count: n, box: b, eyes: meta.eyes || [], head: meta.head || [0, 0.5, 0.3], pos, nrm, lum, eye: flags, tint };
}

const VS = /* glsl */`
attribute vec3 aNrm; attribute float aLum, aEye, aTint, aSeed;
uniform float uTime, uProgress, uBlink, uPx, uBreath, uWing0, uMirror, uFloor;
uniform vec3 uDot, uNeon, uGreen, uKey, uTeal, uViolet, uCoral;
varying vec3 vCol; varying float vA;
void main(){
  vec3 p = position;
  // the reflection: the same dots mirrored in the still water under the feet, rippling, fading with depth
  float dy = 0.0;
  if (uMirror > 0.5) { dy = p.y - uFloor; p.y = uFloor - dy * 0.92; p.x += 0.014 * sin(dy * 30.0 - uTime * 1.4) * (0.3 + dy); }
  float s = aSeed * 6.2831853;
  bool isEye = aEye > 0.5;
  // the wings breathe: the further out along the span, the more they lift and settle
  float span = max(0.0, abs(p.x) - uWing0);
  p.y += uBreath * 0.05 * span * span;
  p.z -= uBreath * 0.02 * span;
  p += 0.0035 * vec3(sin(uTime * 0.71 + s * 3.1), cos(uTime * 0.63 + s * 5.3), sin(uTime * 0.52 + s * 7.7));
  // dissolve / gather: each dot lifts off on its own delay (the wing tips first, the eyes last) and drifts towards the camera
  float delay = aSeed * 0.45 + (1.0 - clamp(abs(p.x) / 2.2, 0.0, 1.0)) * 0.3 + (isEye ? 0.9 : 0.0);
  float k = clamp((uProgress * 1.75 - delay) / 0.6, 0.0, 1.0);
  k = k * k * (3.0 - 2.0 * k);
  vec3 dir = normalize(vec3(p.x * 0.6, 0.45 + 0.4 * sin(s * 3.0), 0.9) + 0.8 * vec3(sin(s * 13.0), cos(s * 7.0), sin(s * 3.7)));
  p += dir * (0.8 + 2.6 * fract(aSeed * 7.13)) * k + 0.3 * vec3(sin(uTime * 0.6 + s * 2.0), cos(uTime * 0.5 + s * 3.0), 0.0) * k;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // light, in view space: texture luminance × (key from the upper left + a little fill) + a rim; dots facing away are hidden
  vec3 n = normalize(normalMatrix * aNrm);
  vec3 v = normalize(-mv.xyz);
  float facing = dot(n, v);
  float lum = pow(aLum / 255.0, 0.85);
  float key = max(0.0, dot(n, uKey));
  float rim = pow(1.0 - clamp(abs(facing), 0.0, 1.0), 2.4);
  float br = lum * (0.16 + 0.95 * key + 0.35 * max(0.0, facing)) + rim * (0.2 + 0.55 * lum);
  br *= smoothstep(-0.12, 0.12, facing);
  float tw = 0.82 + 0.18 * sin(uTime * (0.7 + aSeed * 2.4) + s * 40.0);
  float spark = pow(max(0.0, sin(uTime * (0.21 + aSeed * 0.43) + s * 91.0)), 420.0) * step(0.25, br);
  br = br * tw + spark * 0.7;
  // the mix: pale paper dots washed teal at the feet and the water line, violet through the body, coral up the neck and head
  float hy = clamp((position.y + 1.0) * 0.5, 0.0, 1.0);
  vec3 wash = mix(uTeal, uViolet, smoothstep(0.08, 0.5, hy));
  wash = mix(wash, uCoral, smoothstep(0.62, 0.95, hy));
  vec3 col = mix(uDot, wash, 0.32 + 0.24 * (1.0 - lum));
  if (isEye) { col = mix(uNeon, uGreen, smoothstep(0.35, 1.0, aTint / 255.0)); br = (0.6 + 1.1 * lum) * (1.0 - 0.9 * uBlink) * smoothstep(-0.1, 0.2, facing); }
  float a = clamp(br * 1.3, 0.0, 1.0) * (1.0 - smoothstep(0.55, 1.0, k));
  if (uMirror > 0.5) a *= 0.17 * (1.0 - smoothstep(0.0, 1.1, dy));
  vA = a; vCol = min(col, vec3(1.0));
  gl_PointSize = max(1.0, uPx * (0.75 + 0.45 * min(br, 1.2) + (isEye ? 0.9 : 0.0) + spark * 0.8) * (1.0 + 1.4 * k));
}`;
const FS = /* glsl */`
varying vec3 vCol; varying float vA;
void main(){
  vec2 c = gl_PointCoord - 0.5; float r = length(c);
  float a = smoothstep(0.5, 0.3, r) * vA;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vCol * a, a);
}`;
const ADD = { transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor };

export function mountHeronParticles(el, opts = {}) {
  if (!el) throw new Error('heron-particles: no element');
  const q = wantedQuality(opts);
  const lay = { fit: +opts.fit || 1, anchor: Array.isArray(opts.anchor) ? [+opts.anchor[0], +opts.anchor[1]] : [0.5, 0.5] };
  const toStill = () => {
    const h = stillHandle(el, 'heron-particles', opts.alt || 'Heronhood, a grey heron standing in profile, drawn in points of light');
    const img = el.querySelector('.hd3d-still img');
    const place = () => {
      if (!img) return;
      const w = el.clientWidth || 1, hh = el.clientHeight || 1, ar = STILL_SIZE[0] / STILL_SIZE[1];
      const iw = Math.min(w, hh * ar) * (lay.fit || 1);
      img.style.cssText = `position:absolute;width:${iw.toFixed(1)}px;height:${(iw / ar).toFixed(1)}px;left:${(lay.anchor[0] * 100).toFixed(2)}%;top:${(lay.anchor[1] * 100).toFixed(2)}%;transform:translate(-50%,-50%);max-width:none;display:block;pointer-events:none;user-select:none;transition:opacity .2s`;
    };
    place();
    const ro2 = 'ResizeObserver' in window ? new ResizeObserver(place) : null; if (ro2) ro2.observe(el);
    const ready = img && !img.complete ? new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); }) : Promise.resolve();
    const api = { mode: 'still', still: true, ready, blink: () => {}, lookAt: () => {}, pause: () => {}, resume: () => {},
      setProgress(p) { if (img) img.style.opacity = String(1 - sstep(0.1, 0.8, clamp(+p || 0, 0, 1))); },
      setLayout({ fit, anchor } = {}) { if (fit != null) lay.fit = +fit || 1; if (Array.isArray(anchor)) lay.anchor = [+anchor[0], +anchor[1]]; place(); },
      dispose: () => { if (ro2) ro2.disconnect(); h.destroy(); } };
    api.destroy = api.dispose;
    return api;
  };
  if (q === 'off') return toStill();
  let Rr;
  try { Rr = makeRenderer(el, q); } catch (e) { return toStill(); }
  const { renderer, canvas, tier, maxDpr } = Rr;
  renderer.toneMapping = THREE.NoToneMapping;
  // integrated GPUs on a big canvas: pixel ratio ≤ 1.5 (the dots stay ~1.2 css px; ~44% less fill)
  if (tier !== 'high' && (el.clientWidth || 0) * (el.clientHeight || 0) > 900000 && renderer.getPixelRatio() > 1.5) renderer.setPixelRatio(1.5);
  const STILL = REDUCED || opts.still === true;
  const phone = Math.min(el.clientWidth || 800, el.clientHeight || 800) < 600;
  const WANT = Math.round(+opts.count || (phone ? 40000 : tier === 'high' ? 200000 : 140000));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 100);
  const srgb = (h) => new THREE.Vector3(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);   // raw sRGB: written straight to the canvas
  const U = {
    uTime: { value: 0 }, uProgress: { value: 0 }, uBlink: { value: 0 }, uPx: { value: 1 }, uBreath: { value: 0 }, uWing0: { value: 0.35 },
    uDot: { value: srgb(PARTICLE_COLORS.dot) }, uNeon: { value: srgb(PARTICLE_COLORS.neon) }, uGreen: { value: srgb(PARTICLE_COLORS.green) }, uTeal: { value: srgb(PARTICLE_COLORS.teal) }, uViolet: { value: srgb(PARTICLE_COLORS.violet) }, uCoral: { value: srgb(PARTICLE_COLORS.coral) },
    uKey: { value: new THREE.Vector3(-0.5, 0.6, 0.62).normalize() },
  };
  U.uMirror = { value: 0 }; U.uFloor = { value: -1 };
  const mat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VS, fragmentShader: FS, ...ADD });
  const WATER = opts.water !== false;
  const matR = new THREE.ShaderMaterial({ uniforms: { ...U, uMirror: { value: 1 } }, vertexShader: VS, fragmentShader: FS, ...ADD });   // shares every uniform but uMirror
  const SEA = WATER ? 0.62 : 0;   // how much of the water (below the feet) is framed
  const group = new THREE.Group(); scene.add(group);
  let geo = null, geoR = null, points = null, M = null;
  // a soft neon glow on each eye (premultiplied, additive)
  const glowM = new THREE.ShaderMaterial({ uniforms: { uA: { value: 1 } }, ...ADD,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform float uA;
      void main(){ float r = length(vUv - 0.5) * 2.0; float g = exp(-pow(r / 0.5, 2.0)) * 0.42 * smoothstep(0.12, 0.32, r) * (1.0 - smoothstep(0.8, 1.0, r));
        vec3 c = mix(vec3(1.0, 0.79, 0.3), vec3(1.0, 0.44, 0.38), smoothstep(0.1, 0.7, r)); float a = g * uA; gl_FragColor = vec4(c * a, a); }` });
  const glowGeo = new THREE.PlaneGeometry(1, 1);
  let glows = [];

  let W = 0, H = 0, box = [-2, -1, -0.5, 2, 1, 0.5], headY = 0.5;
  const dprTick = adaptiveDpr(renderer, renderer.getPixelRatio(), () => { W = 0; }, 2);
  function resize() {
    const w = el.clientWidth || 1, h = el.clientHeight || 1;
    if (w === W && h === H) return;
    W = w; H = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // the whole heron, beak tip to toes, with a small margin
    const bw = (box[3] - box[0]) * 1.06, bh = (box[4] - box[1] + SEA) * 1.05, cx = (box[0] + box[3]) / 2, cy = (box[1] - SEA + box[4]) / 2, cz = (box[2] + box[5]) / 2;
    const vh = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dist = Math.max(bh / vh, bw / (vh * camera.aspect)) / (lay.fit || 1) + (box[5] - cz);
    camera.position.set(cx, cy, cz + dist); camera.lookAt(cx, cy, cz);
    camera.updateProjectionMatrix();
    // the head near HEAD_AT of the height, as far as the box allows; then the anchor
    const halfH = (vh / 2) * (dist - (box[5] - cz));
    const headNdc = (headY - cy) / halfH, topNdc = (box[4] - cy) / halfH, botNdc = (box[1] - cy) / halfH;
    const shift = 0 * ((1 - 2 * HEAD_AT) - headNdc);   // a standing heron is framed whole (HEAD_AT kept for the API)
    camera.projectionMatrix.elements[8] = -(lay.anchor[0] - 0.5) * 2; camera.projectionMatrix.elements[9] = (lay.anchor[1] - 0.5) * 2 - shift;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    U.uPx.value = renderer.getPixelRatio() * (1.3 + 0.25 * sstep(700, 380, Math.min(w, h)));
    if (STILL) requestStill();
  }
  const ro = 'ResizeObserver' in window ? new ResizeObserver(() => resize()) : null;
  if (ro) ro.observe(el); else addEventListener('resize', resize);

  const st = { t: 0, prog: opts.intro === false || STILL ? 0 : 1, progT: 0, introT0: opts.intro === false || STILL ? -1 : 0, blinkT0: -10, blinkAt: 3.5, ext: null, px: 0, py: 0, pAct: false, pLast: -10 };
  const ptr = { x: 0, y: 0 };
  const onMove = (e) => { ptr.x = e.clientX; ptr.y = e.clientY; st.pAct = true; st.pLast = st.t; };
  if (opts.follow !== false) addEventListener('pointermove', onMove, { passive: true });

  function draw(t, dt) {
    st.t = t;
    if (st.introT0 >= 0) { const k = clamp((t - st.introT0 - 0.15) / 2.6, 0, 1); st.prog = Math.pow(1 - k, 3); if (k >= 1) st.introT0 = -1; }
    else st.prog = dt > 0 ? damp(st.prog, st.progT, 9, dt) : st.progT;
    U.uProgress.value = st.prog; U.uTime.value = t; U.uBreath.value = Math.sin(t * 1.25);
    if (!STILL && t > st.blinkAt) { st.blinkT0 = t; st.blinkAt = t + 5 + Math.random() * 4; }
    const bx = (t - st.blinkT0) / 0.4; U.uBlink.value = bx >= 0 && bx <= 1 ? Math.pow(Math.sin(Math.PI * bx), 0.7) : 0;
    let lx = 0, ly = 0;
    if (st.ext) { lx = st.ext[0]; ly = st.ext[1]; }
    else if (st.pAct && t - st.pLast < 5) { const r = el.getBoundingClientRect(); lx = clamp(((ptr.x - r.left) / Math.max(1, r.width)) * 2 - 1, -1.2, 1.2); ly = clamp(((ptr.y - r.top) / Math.max(1, r.height)) * 2 - 1, -1.2, 1.2); }
    else { lx = Math.sin(t * 0.17) * 0.35; ly = Math.sin(t * 0.13 + 1) * 0.15; }
    st.px = dt > 0 ? damp(st.px, lx, 2.0, dt) : lx; st.py = dt > 0 ? damp(st.py, ly, 2.0, dt) : ly;
    group.rotation.set(st.py * 0.09, st.px * 0.17, -st.px * 0.03);
    group.position.y = Math.sin(t * 1.1) * 0.03;
    glowM.uniforms.uA.value = (1 - 0.85 * U.uBlink.value) * (1 - sstep(0.38, 0.72, st.prog));
    renderer.render(scene, camera);
  }

  let resolveReady; const ready = new Promise((r) => (resolveReady = r));
  let perf = null, loop = null, stillRaf = 0, dead = false;
  function frame(dt, t) { resize(); draw(t, dt); if (q !== 'high') dprTick(dt, t); if (perf) perf.push(dt); }
  function requestStill() { if (stillRaf || !points) return; stillRaf = requestAnimationFrame(() => { stillRaf = 0; resize(); st.introT0 = -1; draw(3.0, 0); resolveReady(); }); }
  const toStillNow = () => { if (dead) return; teardown(); const h = toStill(); Object.assign(api, { mode: 'still', dispose: h.dispose, destroy: h.dispose, setProgress: h.setProgress, setLayout: h.setLayout, blink: () => {}, lookAt: () => {} }); h.ready.then(resolveReady); };
  loadHeronPoints(opts.src).then((P) => {
    if (dead) return;
    M = P; box = P.box; headY = P.head[1];
    const n = Math.min(P.count, WANT), R = rand(11), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) seed[i] = R();
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P.pos.subarray(0, n * 3), 3));
    geo.setAttribute('aNrm', new THREE.BufferAttribute(P.nrm.subarray(0, n * 3), 3));
    geo.setAttribute('aLum', new THREE.BufferAttribute(new Float32Array(P.lum.subarray(0, n)), 1));
    geo.setAttribute('aEye', new THREE.BufferAttribute(new Float32Array(P.eye.subarray(0, n)), 1));
    geo.setAttribute('aTint', new THREE.BufferAttribute(new Float32Array(P.tint.subarray(0, n)), 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 10);
    points = new THREE.Points(geo, mat); points.frustumCulled = false; group.add(points);
    U.uFloor.value = P.box[1] + 0.012;
    if (WATER) {
      geoR = new THREE.BufferGeometry();
      for (const k of ['position', 'aNrm', 'aLum', 'aEye', 'aTint', 'aSeed']) geoR.setAttribute(k, geo.getAttribute(k));
      geoR.setDrawRange(0, Math.round(n * 0.55)); geoR.boundingSphere = geo.boundingSphere;
      const pr = new THREE.Points(geoR, matR); pr.frustumCulled = false; group.add(pr);
    }
    glows = P.eyes.map(([x, y, z, r]) => { const g = new THREE.Mesh(glowGeo, glowM); g.renderOrder = -1; g.position.set(x, y, z + 0.02); g.scale.setScalar(r * 10); group.add(g); return g; });
    U.uWing0.value = opts.wing0 != null ? +opts.wing0 : 9.0;   // a standing heron: no wings to breathe
    api.count = n; api.eyes = P.eyes; api.box = P.box;
    W = 0; resize();
    if (STILL) requestStill();
    else { draw(0, 0); resolveReady(); loop = makeLoop(el, frame); }
  }).catch(toStillNow);

  const onLost = (e) => { e.preventDefault(); toStillNow(); };
  canvas.addEventListener('webglcontextlost', onLost);
  function teardown() {
    dead = true; loop && loop.destroy(); if (stillRaf) cancelAnimationFrame(stillRaf);
    removeEventListener('pointermove', onMove); canvas.removeEventListener('webglcontextlost', onLost);
    ro ? ro.disconnect() : removeEventListener('resize', resize);
    if (geo) geo.dispose(); if (geoR) geoR.dispose(); mat.dispose(); matR.dispose(); glowM.dispose(); glowGeo.dispose(); renderer.dispose(); canvas.remove();
  }

  const api = {
    mode: 'webgl', tier, gpu: Rr.gpu, still: STILL, count: 0, ready,
    /** 0 = assembled … 1 = dissolved (cancels the intro) */
    setProgress(p) { st.introT0 = -1; st.progT = clamp(+p || 0, 0, 1); if (STILL) { st.prog = st.progT; requestStill(); } else if (loop) loop.kick(); },
    blink() { if (!STILL) { st.blinkT0 = st.t; st.blinkAt = st.t + 5 + Math.random() * 4; } },
    lookAt(nx, ny) { st.ext = nx == null ? null : [clamp(+nx || 0, -1.2, 1.2), clamp(+ny || 0, -1.2, 1.2)]; if (STILL) requestStill(); },
    setLayout({ fit, anchor } = {}) { if (fit != null) lay.fit = +fit || 1; if (Array.isArray(anchor)) lay.anchor = [+anchor[0], +anchor[1]]; W = 0; if (STILL) requestStill(); else if (loop) loop.kick(); },
    pause() { loop && loop.pause(); },
    resume() { loop && loop.resume(); },
    dispose() { if (!dead) teardown(); },
    /** tooling: a deterministic frame → PNG data URL { t, progress, blink, lookX, lookY } (pauses the loop; resume() to go on) */
    _snapshot(s = {}) {
      loop && loop.pause(); W = 0; resize(); st.introT0 = -1;
      st.progT = st.prog = s.progress || 0; st.ext = [s.lookX || 0, s.lookY || 0]; st.px = st.ext[0]; st.py = st.ext[1];
      st.blinkAt = 1e9; st.blinkT0 = s.blink ? (s.t || 3) - 0.2 : -10;
      draw(s.t != null ? s.t : 3, 0); st.ext = null;
      return canvas.toDataURL('image/png');
    },
    _measure(sec = 4) {
      perf = [];
      return new Promise((res) => setTimeout(() => {
        const a = perf.slice(20); perf = null;
        const s = a.slice().sort((x, y) => x - y), avg = a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
        res({ fps: +(1 / avg).toFixed(1), p95ms: +(1000 * (s[Math.floor(s.length * 0.95)] || 0)).toFixed(1), dpr: renderer.getPixelRatio(), frames: a.length, size: [W, H], count: api.count, tier });
      }, sec * 1000));
    },
  };
  api.destroy = api.dispose;
  return api;
}
