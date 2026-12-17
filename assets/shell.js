/* Production shell: model picker + fullscreen stage.
   The registry (models.json) is the only thing to edit when a new model is
   added — this file builds the picker from it at runtime, and only the
   selected model's files are ever fetched. */

const $ = (id) => document.getElementById(id);
const seg = $('modelSeg');
const desc = $('modelDesc');
const direct = $('directLink');
const stage = $('stage');
const stageWrap = $('stageWrap');
const loader = $('stageLoader');
const loaderText = $('stageLoaderText');
const stageError = $('stageError');

const STORAGE_KEY = 'horse3d:model';
let models = [];
let currentId = null;
let loadedFor = null;
let canvasTimer = 0;

/* Same-origin iframe navigation via location.replace(): no joint-history
   entries, so Back/Forward step only through model selections (pushState). */
function loadStage(m) {
  loadedFor = m.id;
  try { stage.contentWindow.location.replace(modelUrl(m)); }
  catch { stage.src = modelUrl(m); }
}

function modelUrl(m) {
  return './' + m.path.split('/').map(encodeURIComponent).join('/') + '/' +
    m.entry.split('/').map(encodeURIComponent).join('/');
}

function validModel(id) {
  return models.find((m) => m.id === id) || null;
}

function storedModel() {
  try { return validModel(localStorage.getItem(STORAGE_KEY))?.id || null; }
  catch { return null; }
}

/* Operator-set featured model from the Cloudflare Worker Durable Object,
   injected as a <meta> into this page by the Worker. Absent on hosts
   without the Worker (e.g. GitHub Pages) -> null, no extra request made. */
function featuredModel() {
  const id = document.querySelector('meta[name="featured-model"]')?.content;
  return validModel(id)?.id || null;
}

function select(id, { push = false } = {}) {
  const m = validModel(id);
  if (!m) return;
  if (m.id === currentId && loadedFor === m.id) return;
  currentId = m.id;

  for (const b of seg.querySelectorAll('.model-btn')) {
    b.setAttribute('aria-pressed', String(b.dataset.model === m.id));
  }
  desc.textContent = m.description || '';
  direct.href = modelUrl(m);
  document.title = `${m.name} — Horse 3D (${m.builder})`;
  try { localStorage.setItem(STORAGE_KEY, m.id); } catch { /* private mode */ }

  const url = new URL(location.href);
  url.searchParams.set('model', m.id);
  if (push) history.pushState(null, '', url);
  else history.replaceState(null, '', url);

  /* Load ONLY the selected build. */
  stageError.hidden = true;
  loaderText.textContent = `Loading ${m.name}…`;
  loader.classList.remove('hide');
  loadStage(m);
  stage.title = `${m.name} interactive 3D horse (${m.builder})`;
}

stage.addEventListener('load', () => {
  loader.classList.add('hide');
  clearTimeout(canvasTimer);
  /* Both builds mount a <canvas>; if none appears, surface a retry instead
     of a silent blank (e.g. hard 404s still fire iframe load). */
  canvasTimer = setTimeout(() => {
    let canvas = null;
    try { canvas = stage.contentDocument?.querySelector('canvas'); } catch { canvas = null; }
    if (!canvas) stageError.hidden = false;
  }, 3000);
});

$('retryBtn').addEventListener('click', () => {
  const m = validModel(currentId);
  if (!m) return;
  stageError.hidden = true;
  loader.classList.remove('hide');
  loadedFor = null;
  loadStage(m);
});

$('fsBtn').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await stageWrap.requestFullscreen();
  } catch { /* fullscreen unavailable; the stage is already full-size */ }
});

window.addEventListener('popstate', () => {
  const id = new URLSearchParams(location.search).get('model');
  if (validModel(id)) select(id);
});

async function init() {
  let registry;
  try {
    const res = await fetch('./models.json');
    if (!res.ok) throw new Error(`registry ${res.status}`);
    registry = await res.json();
  } catch {
    $('registryError').hidden = false;
    return;
  }
  if (!Array.isArray(registry.models) || registry.models.length === 0) {
    $('registryError').hidden = false;
    return;
  }
  models = registry.models;

  for (const m of models) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'model-btn';
    b.dataset.model = m.id;
    b.setAttribute('aria-pressed', 'false');
    b.setAttribute('aria-label', `Show the ${m.name} model by ${m.builder}`);
    const name = document.createElement('span');
    name.className = 'm-name';
    name.textContent = m.name;
    const builder = document.createElement('span');
    builder.className = 'm-builder';
    builder.textContent = m.builder;
    b.append(name, builder);
    b.addEventListener('click', () => select(m.id, { push: true }));
    seg.append(b);
  }

  /* Priority: shared ?model= link > this visitor's last choice >
     operator featured model (Durable Object) > registry default > first. */
  const fromUrl = new URLSearchParams(location.search).get('model');
  const initial =
    validModel(fromUrl)?.id ||
    storedModel() ||
    featuredModel() ||
    validModel(registry.defaultModel)?.id ||
    models[0].id;
  select(initial);
}

init();
