/* EQUUS — application entry point.
   Boots the WebGL stage, loads the skinned horse, wires the controls and
   drives the frame loop. Every interaction is optional: if WebGL or the
   asset fails, the loader shows a clear message instead of a blank page. */

import { createStage, VIEWS, VIEW_LIST } from './app/scene.js';
import { createHorse } from './app/horse.js';
import { COATS, COAT_BY_ID } from './app/coat.js';
import { createGaitController, GAIT_LIST } from './app/gait.js';

const ASSET_URL = './assets/horse.bin';

const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

const VIEW_ICONS = {
  hero: '<path d="M2.5 12s3.4-5.4 9.5-5.4S21.5 12 21.5 12s-3.4 5.4-9.5 5.4S2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.4"/>',
  profile: '<path d="M3 12h18"/><path d="M6.5 8.5v7M17.5 8.5v7"/>',
  head: '<circle cx="12" cy="12" r="4.6"/><path d="M12 3.5v3.4M12 17.1v3.4M3.5 12h3.4M17.1 12h3.4"/>',
  rear: '<circle cx="12" cy="12" r="7.2" stroke-dasharray="2.2 3.4"/><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/>',
  low: '<path d="M3 17h18"/><path d="M12 4v9.5M8.4 10.2 12 13.8l3.6-3.6"/>',
};

const GAIT_ICONS = {
  idle: '<circle cx="8.2" cy="9" r="1.75"/><circle cx="15.8" cy="9" r="1.75"/><circle cx="8.2" cy="15" r="1.75"/><circle cx="15.8" cy="15" r="1.75"/>',
  walk: '<circle cx="6.8" cy="15.6" r="1.75"/><circle cx="10.2" cy="11.4" r="1.75"/><circle cx="13.8" cy="14" r="1.75"/><circle cx="17.2" cy="9" r="1.75"/>',
  trot: '<circle cx="7" cy="16" r="1.9"/><circle cx="17" cy="8" r="1.9"/><circle cx="7" cy="8" r="1.25" opacity=".45"/><circle cx="17" cy="16" r="1.25" opacity=".45"/>',
  gallop: '<circle cx="5.6" cy="15.4" r="1.7"/><circle cx="9.4" cy="10.8" r="1.8"/><circle cx="14.2" cy="12.6" r="1.8"/><circle cx="18.2" cy="8.4" r="1.8"/>',
};

const STATE_LABEL = {
  idle: 'Idle', walk: 'Walk', trot: 'Trot', gallop: 'Gallop',
};

/* ------------------------------------------------------------------ */
/*  DOM references                                                     */
/* ------------------------------------------------------------------ */

const canvas = $('stage');
const loader = $('loader');
const loaderFill = $('loader-fill');
const loaderPct = $('loader-pct');
const loaderSub = $('loader-sub');
const loaderErrorText = $('loader-error-text');
const toastEl = $('toast');
const dock = $('dock');
const btnPlay = $('btn-play');
const btnOrbit = $('btn-orbit');
const btnCapture = $('btn-capture');
const btnRetry = $('btn-retry');
const tempo = $('tempo');
const tempoOut = $('tempo-out');
const swatchWrap = $('swatches');
const viewsWrap = $('views');
const gaitsWrap = $('gaits');
const coatIndex = $('coat-index');
const coatName = $('coat-name');
const coatTagline = $('coat-tagline');
const coatBlurb = $('coat-blurb');

let stage = null;
let horse = null;
let gait = null;
let ready = false;
let currentCoat = 'bay';
let toastTimer = 0;
let clock = null;

/* ------------------------------------------------------------------ */
/*  Loader                                                             */
/* ------------------------------------------------------------------ */

let shown = 0;
function setLoader(p, label) {
  p = clamp(p, 0, 1);
  if (p < shown - 0.02 && label === undefined) return;
  shown = Math.max(shown, p);
  const pc = Math.round(shown * 100);
  loaderFill.style.width = `${pc}%`;
  loaderPct.textContent = `${pc}%`;
  if (label) loaderSub.textContent = label;
}

function fail(title, detail) {
  loader.classList.remove('is-done');
  loader.classList.add('has-error');
  const h = loader.querySelector('.loader-error h2');
  if (h && title) h.textContent = title;
  loaderErrorText.textContent = detail || 'Something interrupted the loading of the horse. Please try again.';
}

/* ------------------------------------------------------------------ */
/*  Toast                                                              */
/* ------------------------------------------------------------------ */

function toast(message, ms = 2200) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), ms);
}

/* ------------------------------------------------------------------ */
/*  UI construction                                                    */
/* ------------------------------------------------------------------ */

function buildSwatches() {
  swatchWrap.innerHTML = '';
  COATS.forEach((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.dataset.coat = c.id;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(c.id === currentCoat));
    b.setAttribute('aria-label', `${c.name} coat`);
    b.title = `${c.name} — ${c.tagline}`;
    b.style.setProperty('--c1', c.swatch);
    b.style.setProperty('--c2', c.swatch2 || c.swatch);
    swatchWrap.appendChild(b);
  });
  swatchWrap.addEventListener('click', (e) => {
    const b = e.target.closest('.swatch');
    if (!b || !ready) return;
    selectCoat(b.dataset.coat);
  });
  // arrow-key roving for the radio group
  swatchWrap.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const ids = COATS.map((c) => c.id);
    const i = ids.indexOf(currentCoat);
    const next = ids[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : ids.length - 1)) % ids.length];
    e.preventDefault();
    selectCoat(next);
    swatchWrap.querySelector(`[data-coat="${next}"]`)?.focus();
  });
}

function syncCoatUI() {
  const c = COAT_BY_ID[currentCoat];
  const idx = COATS.findIndex((x) => x.id === currentCoat);
  swatchWrap.querySelectorAll('.swatch').forEach((b) => {
    const on = b.dataset.coat === currentCoat;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  });
  coatIndex.textContent = `${String(idx + 1).padStart(2, '0')} / ${String(COATS.length).padStart(2, '0')}`;
  coatName.textContent = c.name;
  coatTagline.textContent = c.tagline;
  coatBlurb.textContent = c.blurb;
}

function buildViews() {
  viewsWrap.innerHTML = '';
  VIEW_LIST.forEach((id) => {
    const v = VIEWS[id];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'view-btn';
    b.dataset.view = id;
    b.title = `${v.label} view`;
    b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${VIEW_ICONS[id] || ''}</svg><span>${v.label}</span>`;
    viewsWrap.appendChild(b);
  });
  viewsWrap.addEventListener('click', (e) => {
    const b = e.target.closest('.view-btn');
    if (!b || !ready) return;
    goView(b.dataset.view);
  });
}

function syncViewUI(view) {
  viewsWrap.querySelectorAll('.view-btn').forEach((b) => {
    const on = b.dataset.view === view;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

function buildGaits() {
  gaitsWrap.innerHTML = '';
  GAIT_LIST.forEach((id, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gait-btn';
    b.dataset.gait = id;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', 'false');
    b.title = `${STATE_LABEL[id]} (${i + 1})`;
    b.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${GAIT_ICONS[id]}</svg><span>${STATE_LABEL[id]}</span>`;
    gaitsWrap.appendChild(b);
  });
  gaitsWrap.addEventListener('click', (e) => {
    const b = e.target.closest('.gait-btn');
    if (!b || !ready) return;
    selectGait(b.dataset.gait);
  });
}

function syncGaitUI() {
  if (!gait) return;
  gaitsWrap.querySelectorAll('.gait-btn').forEach((b) => {
    const on = b.dataset.gait === gait.gait;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-checked', String(on));
  });
  const paused = !gait.playing;
  dock.classList.toggle('is-paused', paused);
  btnPlay.setAttribute('aria-pressed', String(paused));
  btnPlay.setAttribute('aria-label', paused ? 'Resume motion' : 'Pause motion');
}

/* ------------------------------------------------------------------ */
/*  Actions                                                            */
/* ------------------------------------------------------------------ */

function selectCoat(id) {
  if (!horse || !COAT_BY_ID[id]) return;
  if (id === currentCoat) return;
  const ok = horse.setCoat(id);
  currentCoat = id;
  syncCoatUI();
  if (ok) toast(`${COAT_BY_ID[id].name} coat · ${COAT_BY_ID[id].tagline}`);
}

function selectGait(id) {
  if (!gait || !GAIT_LIST.includes(id)) return;
  const changed = gait.gait !== id;
  gait.setGait(id);
  if (changed && !gait.playing) {
    gait.setPlaying(true);
  }
  syncGaitUI();
  if (changed) {
    const g = gait.gaits[id];
    toast(`${g.label} — ${g.blurb}`, 2400);
  }
}

function togglePlay() {
  if (!gait) return;
  gait.setPlaying(!gait.playing);
  syncGaitUI();
}

function goView(id) {
  if (!stage) return;
  cancelAutoOrbit();
  stage.setView(id);
  syncViewUI(id);
}

function setOrbit(on) {
  if (!stage) return;
  stage.setAutoOrbit(on);
  btnOrbit.classList.toggle('is-active', on);
  btnOrbit.setAttribute('aria-pressed', String(on));
}

function cancelAutoOrbit() {
  if (stage?.isAutoOrbit) setOrbit(false);
}

async function capture() {
  if (!ready || !stage) return;
  try {
    const blob = await stage.captureBlob();
    if (!blob) throw new Error('empty image');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
    a.href = url;
    a.download = `equus-${currentCoat}-${stage.currentView}-${stamp}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    btnCapture.classList.remove('is-flashing');
    void btnCapture.offsetWidth;
    btnCapture.classList.add('is-flashing');
    toast('Snapshot saved as PNG', 1800);
  } catch (err) {
    console.warn('Capture failed', err);
    toast('Could not create the PNG — please try again', 2600);
  }
}

function setTempo(v) {
  if (!gait) return;
  gait.setTempo(v);
  tempoOut.textContent = `${v.toFixed(2)}×`;
  const min = Number(tempo.min), max = Number(tempo.max);
  const pct = ((v - min) / (max - min)) * 100;
  tempo.style.setProperty('--fill', `${pct}%`);
}

/* ------------------------------------------------------------------ */
/*  Events                                                             */
/* ------------------------------------------------------------------ */

btnPlay.addEventListener('click', togglePlay);
btnOrbit.addEventListener('click', () => {
  if (!ready) return;
  setOrbit(!stage.isAutoOrbit);
  if (stage.isAutoOrbit) toast('Auto orbit on', 1400);
});
btnCapture.addEventListener('click', capture);
btnRetry.addEventListener('click', () => {
  btnRetry.disabled = true;
  loader.classList.remove('has-error');
  window.location.reload();
});
$('btn-reset').addEventListener('click', () => {
  if (!ready) return;
  goView('hero');
});
tempo.addEventListener('input', () => setTempo(Number(tempo.value)));

window.addEventListener('keydown', (e) => {
  if (!ready) return;
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) {
    if (e.code === 'Space' && t === tempo) { e.preventDefault(); togglePlay(); }
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k >= '1' && k <= '4') {
    e.preventDefault();
    selectGait(GAIT_LIST[Number(k) - 1]);
  } else if (e.code === 'Space') {
    e.preventDefault();
    togglePlay();
  } else if (k === 'c') {
    e.preventDefault();
    capture();
  } else if (k === 'o') {
    e.preventDefault();
    setOrbit(!stage.isAutoOrbit);
  } else if (k === 'h' || k === 'r') {
    e.preventDefault();
    goView('hero');
  }
});

/* ------------------------------------------------------------------ */
/*  Frame loop                                                         */
/* ------------------------------------------------------------------ */

let last = 0;
function frame(now) {
  const rawDt = Math.max(0, (now - last) / 1000 || 0);
  const dt = Math.min(0.05, rawDt);
  last = now;
  if (gait) gait.update(dt);
  if (stage) {
    stage.update(dt, rawDt);
    stage.render();
  }
}

/* ------------------------------------------------------------------ */
/*  Boot                                                               */
/* ------------------------------------------------------------------ */

async function boot() {
  buildSwatches();
  syncCoatUI();
  buildViews();
  buildGaits();
  setTempo(Number(tempo.value) || 1);
  setLoader(0.01, 'Preparing the atelier');

  try {
    stage = createStage(canvas);
  } catch (err) {
    console.error(err);
    fail('WebGL is unavailable', 'This browser could not start a WebGL context. Enable hardware acceleration or try a current browser, then reload.');
    return;
  }

  stage.controls.addEventListener('start', () => {
    if (ready) syncViewUI('');
  });

  // Draw the empty stage behind the loader so the first reveal is instant.
  stage.render();
  if (!clock) {
    clock = requestAnimationFrame((t) => {
      last = t;
      const loop = (now) => { frame(now); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    });
  }

  try {
    const h = await createHorse(ASSET_URL, currentCoat, {
      onProgress: (p) => setLoader(0.02 + 0.14 * p, 'Fetching the sculpt'),
      onStage: (label, frac) => setLoader(frac, label),
    });
    horse = h;
    stage.scene.add(horse.group);

    gait = createGaitController(horse.rig, horse.ears.pivots);
    gait.setGait('idle');
    gait.update(0);
    gait.update(0.016);

    setLoader(0.97, 'Finishing touches');
    // Compile shaders and upload the first frame before lifting the curtain.
    stage.update(0);
    stage.render();

    setLoader(1, 'Ready');
    ready = true;
    btnPlay.disabled = false;
    btnOrbit.disabled = false;
    btnCapture.disabled = false;
    syncGaitUI();
    syncViewUI(stage.currentView);
    if (new URLSearchParams(window.location.search).has('debug')) {
      window.__equus = { stage, horse, gait, selectCoat, selectGait, goView, togglePlay, setOrbit, capture };
    }

    await new Promise((r) => setTimeout(r, 260));
    loader.classList.add('is-done');
    document.body.classList.add('is-ready');
    // Take the curtain out of the layout once its fade should be over. CSS
    // handles the animation; this guarantees it can never linger if
    // transitions are starved (e.g. software WebGL running at ~1 fps).
    setTimeout(() => { if (ready) loader.style.display = 'none'; }, 1100);

    // Warm the remaining coat caches during idle time so switching is instant.
    // Start after the reveal has finished so it never competes with the fade.
    const queue = COATS.map((c) => c.id).filter((id) => id !== currentCoat);
    const warm = () => {
      if (!horse) return;
      const id = queue.shift();
      if (!id) return;
      try { horse.prewarm(id); } catch (err) { console.warn(err); }
      setTimeout(warm, 120);
    };
    setTimeout(warm, 1600);
  } catch (err) {
    console.error(err);
    const msg = err && err.message ? err.message : String(err);
    fail('The atelier could not open', `The horse asset could not be prepared (${msg}). Check that assets/horse.bin is present next to index.html, then try again.`);
  }
}

boot();
