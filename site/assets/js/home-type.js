/* HERONHOOD: "the heron explains" helpers (ES module): a typewriter with a glowing caret, and the heron's voice.
   typeOut(el, text, { cps, delay }) → Promise (resolves when typed; a newer call on the same element cancels the older one)
   speak(text, { onStart, onEnd }) → stop()   POST /api/tts (the heron's own voice) first, the browser's speechSynthesis when that fails.
   Reduced motion: text appears at once. */

const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function typeOut(el, text, o = {}) {
  if (!el) return Promise.resolve();
  const seq = (el._typeSeq = (el._typeSeq || 0) + 1);
  text = String(text || '');
  el.setAttribute('aria-label', text);
  if (REDUCE || o.instant) { el.textContent = text; return Promise.resolve(); }
  const cps = o.cps || 46;
  el.textContent = '';
  const span = document.createElement('span'), caret = document.createElement('i');
  span.setAttribute('aria-hidden', 'true'); caret.className = 'say__caret'; caret.setAttribute('aria-hidden', 'true');
  el.append(span, caret);
  return new Promise((resolve) => {
    let i = 0, t0 = 0;
    const step = (now) => {
      if (el._typeSeq !== seq) return resolve();
      if (!t0) t0 = now + (o.delay || 0);
      const want = Math.max(0, Math.floor((now - t0) / 1000 * cps));
      if (want > i) {
        // a little pause after punctuation, like someone thinking while they talk
        let j = i; while (j < want && j < text.length) { j++; if (/[.,:;]/.test(text[j - 1])) { t0 += 140; break; } }
        i = j; span.textContent = text.slice(0, i);
      }
      if (i < text.length) requestAnimationFrame(step);
      else { setTimeout(() => { if (el._typeSeq === seq && caret.parentNode && !o.keepCaret) caret.remove(); }, 2400); resolve(); }
    };
    requestAnimationFrame(step);
  });
}

let current = null;
export function stopSpeaking() { if (current) { try { current(); } catch (e) { /* fine */ } current = null; } }
export function speak(text, o = {}) {
  stopSpeaking();
  let stopped = false, audio = null, url = null;
  const end = () => { if (url) URL.revokeObjectURL(url); url = null; if (o.onEnd) o.onEnd(); };
  const stop = () => { stopped = true; if (audio) { audio.pause(); audio = null; } try { speechSynthesis.cancel(); } catch (e) { /* none */ } end(); };
  current = stop;
  const browser = () => {
    if (stopped) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 0.98; u.pitch = 0.92; u.lang = 'en-US';
      const v = speechSynthesis.getVoices().find((x) => /en[-_]US/i.test(x.lang) && /(Samantha|Google US|Aria|Jenny|Daniel|Alex)/i.test(x.name)) || speechSynthesis.getVoices().find((x) => /^en/i.test(x.lang));
      if (v) u.voice = v;
      u.onstart = () => o.onStart && o.onStart('browser');
      u.onend = u.onerror = () => { if (current === stop) current = null; end(); };
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch (e) { end(); }
  };
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 7000);
  fetch('/api/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: String(text).slice(0, 600) }), signal: ctl.signal })
    .then((r) => { clearTimeout(to); if (!r.ok || !/audio/.test(r.headers.get('content-type') || '')) throw new Error('no tts'); return r.blob(); })
    .then((b) => {
      if (stopped) return;
      url = URL.createObjectURL(b); audio = new Audio(url);
      audio.onplay = () => o.onStart && o.onStart('heron');
      audio.onended = () => { if (current === stop) current = null; end(); };
      return audio.play().catch(() => { audio = null; browser(); });
    })
    .catch(() => { clearTimeout(to); browser(); });
  return stop;
}
