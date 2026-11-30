/* HERONHOOD: the intro gate (ES module). The heron in fine dots fills a dark screen; one pill, "Meet Heronhood", plays a short spoken
   hello (assets/audio/heron-intro.mp3, the heron's own voice; the browser's voice only if that can't play), the line is typed under it, then the dots drift away as embers and the site
   opens. The gate stays until the visitor chooses: "Meet Heronhood", or the small "Enter without sound" (Esc or a scroll also enter).
   The heron stands whole in the middle, its reflection below; the pill floats on the water.
   The dots gather in ~1.5 s by the wall clock (a slow frame rate never leaves it half-made).
   Shown once per browser session; ?intro=1 forces it, ?intro=0 skips it; reduced motion skips it.
   Dots: heron-particles.js (mountHeronParticles); the still portrait if that module can't load. */
import { speak, stopSpeaking, typeOut } from './home-type.js?v=b863f3af3d';

const LINE = "I'm Heronhood. Every hour I read Lighter's candles, trade on paper, and write down why. Ask me anything. Let's look at the desk.";

export function mountHeron(el, o = {}) {
  // the mascot agent's particle heron first; ours if that module is missing or throws
  return import('./heron-particles.js?v=76005b0d18').then((m) => {
    if (!m || !m.mountHeronParticles) throw new Error('no module');
    const h = m.mountHeronParticles(el, Object.assign({ quality: new URLSearchParams(location.search).get('q') || 'auto', intro: true, follow: true }, o));
    h.kind = 'mascot';
    return h;
  }).catch(() => {   // no module: the still portrait stands in
    const img = new Image(); img.src = '/assets/img/heron-particles.webp?v=fb9ff3fbd8'; img.alt = ''; img.style.cssText = 'position:absolute;left:50%;top:50%;width:min(100%,150vh);transform:translate(-50%,-50%);pointer-events:none';
    el.appendChild(img);
    return { kind: 'still', ready: Promise.resolve(), setProgress(p) { img.style.opacity = String(1 - Math.min(1, Math.max(0, p))); }, blink() {}, lookAt() {}, setLayout() {}, pause() {}, resume() {}, dispose() { img.remove(); } };
  });
}

export function initIntro(H, onDone) {
  const D = document, DE = D.documentElement, $ = H.$;
  const box = $('#intro'), Q = H.Q;
  const force = Q.get('intro') === '1', skip = Q.get('intro') === '0';
  let seen = false; try { seen = sessionStorage.getItem('heron-intro') === '1'; } catch (e) { /* no storage */ }
  if (!box || skip || H.REDUCE || (seen && !force)) { if (box) box.remove(); return null; }
  box.hidden = false; DE.classList.add('intro-on');
  const go = $('[data-intro-go]', box), skipBtn = $('[data-intro-skip]', box), lineEl = $('[data-intro-line]', box);
  let heron = null, done = false, stillOn = false;
  // if the 3D heron is slow to start (a busy laptop), its still portrait stands in after 1.2 s, framed the same way
  const still = $('.intro__still', box);
  const stillT = setTimeout(() => { if (!heron && still) { still.src = still.dataset.src; still.hidden = false; stillOn = true; } }, 1200);
  // the module frames the heron itself (wings across the width, the head at HEAD_AT of the height): the element is the whole
  // intro viewport, anchor centre. The stand-in still is framed the same way (contain, centred).
  const lay = () => (innerWidth / Math.max(1, innerHeight) < 0.8 ? { fit: 0.9, anchor: [0.5, 0.45] } : { fit: 1, anchor: [0.5, 0.5] });
  const placeStill = () => {};
  mountHeron($('#introHeron'), lay()).then((h) => {
    heron = h; clearTimeout(stillT);
    if (stillOn) { Promise.resolve(h.ready).then(() => { still.classList.add('is-gone'); setTimeout(() => still.remove(), 600); }); if (h.setProgress) h.setProgress(0); return; }
    if (still) still.remove();
    if (!h.setProgress || h.kind !== 'mascot' || H.REDUCE) return;
    // gather by the wall clock: scattered → assembled in 1.5 s, whatever the frame rate
    h.setProgress(1);
    const t0 = performance.now();
    const step = () => { if (done) return; const k = Math.min(1, (performance.now() - t0) / 1500); h.setProgress(Math.pow(1 - k, 3)); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }).catch(() => {});
  function finish(withSound) {
    if (done) return; done = true;
    try { sessionStorage.setItem('heron-intro', '1'); } catch (e) { /* fine */ }
    const out = () => {
      box.classList.add('is-out'); DE.classList.remove('intro-on');
      onDone && onDone(withSound);
      setTimeout(() => { if (heron && heron.dispose) heron.dispose(); box.remove(); }, 1000);
    };
    // the dots drift off like embers, then the site
    if (heron && heron.setProgress && !H.REDUCE) {
      const t0 = performance.now();
      const step = () => { const k = Math.min(1, (performance.now() - t0) / 1100); heron.setProgress(k); if (k < 1) requestAnimationFrame(step); else out(); };
      requestAnimationFrame(step);
    } else out();
  }
  // the heron's own voice: a pre-rendered file, preloaded while the gate is up; the browser voice only if it can't play
  const voice = new Audio('/assets/audio/heron-intro.mp3?v=6980b6195a'); voice.preload = 'auto'; try { voice.load(); } catch (e) { /* fine */ }
  go.addEventListener('click', () => {
    go.classList.add('is-playing'); go.disabled = true;
    if (heron && heron.blink) heron.blink();
    let ended = false;
    const end = () => { if (ended) return; ended = true; setTimeout(() => finish(true), 500); };
    const fallback = () => { typeOut(lineEl, LINE, { cps: 30 }); speak(LINE, { onEnd: end }); setTimeout(end, 9500); };
    voice.onended = end;
    voice.play().then(() => {
      // type at a pace that finishes with the voice
      const dur = Number.isFinite(voice.duration) && voice.duration > 1 ? voice.duration : 8.8;
      typeOut(lineEl, LINE, { cps: LINE.length / Math.max(2, dur - 0.7) });
      setTimeout(end, (dur + 1.5) * 1000);   // never wait on an 'ended' that doesn't come
    }).catch(fallback);
  });
  const hush = () => { stopSpeaking(); try { voice.pause(); } catch (e) { /* fine */ } };
  skipBtn.addEventListener('click', () => { hush(); finish(false); });
  D.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !done) { hush(); finish(false); } });
  addEventListener('wheel', () => { if (!done && !go.disabled) finish(false); }, { passive: true, once: true });
  return { finish };
}
